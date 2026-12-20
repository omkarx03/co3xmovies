const express = require('express');
const router = express.Router();
const https = require('https');
const http = require('http');
const url = require('url');
const scraper = require('../scraper/hdhub4u_scraper');

// Fresh HTTP agents without long-lived broken keep-alive sockets against CDN edge nodes
const httpsAgent = new https.Agent({
  keepAlive: false,
  maxSockets: 24,
  timeout: 8000,
  rejectUnauthorized: false
});

const httpAgent = new http.Agent({
  keepAlive: false,
  maxSockets: 24,
  timeout: 8000
});

// High-Throughput RAM Caches (bounded LRU)
const PLAYLIST_CACHE = new Map(); // url -> { text: string, time: number }
const MAX_PLAYLISTS = 100;
const SEGMENT_CACHE = new Map();  // url -> { buffer: Buffer, mime: string, time: number }
const MAX_SEGMENTS = 120;
const MAX_CACHEABLE_SEGMENT_BYTES = 6 * 1024 * 1024;
const IN_FLIGHT_PREFETCH = new Map(); // url -> Promise<{ buffer: Buffer, mime: string } | null>
const MAX_CONCURRENT_PREFETCH = 1;

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade'
]);

function sanitizeUpstreamHeaders(headersObj) {
  const clean = {};
  for (const [k, v] of Object.entries(headersObj || {})) {
    if (!HOP_BY_HOP_HEADERS.has(k.toLowerCase())) {
      clean[k] = v;
    }
  }
  return clean;
}

function cachePlaylist(targetUrl, text) {
  if (!targetUrl || !text) return;
  if (PLAYLIST_CACHE.has(targetUrl)) {
    PLAYLIST_CACHE.delete(targetUrl);
  } else if (PLAYLIST_CACHE.size >= MAX_PLAYLISTS) {
    const oldestKey = PLAYLIST_CACHE.keys().next().value;
    PLAYLIST_CACHE.delete(oldestKey);
  }
  PLAYLIST_CACHE.set(targetUrl, { text, time: Date.now() });
}

function cacheSegment(targetUrl, buffer, mime) {
  if (!buffer || buffer.length <= 1024 || buffer.length > MAX_CACHEABLE_SEGMENT_BYTES) return;
  if (SEGMENT_CACHE.has(targetUrl)) {
    SEGMENT_CACHE.delete(targetUrl);
  } else if (SEGMENT_CACHE.size >= MAX_SEGMENTS) {
    const oldestKey = SEGMENT_CACHE.keys().next().value;
    SEGMENT_CACHE.delete(oldestKey);
  }
  SEGMENT_CACHE.set(targetUrl, {
    buffer,
    mime: mime || 'video/MP2T',
    time: Date.now()
  });
}

function isLikelyPlaylistUrl(target) {
  const lower = target.toLowerCase();
  return (
    lower.includes('.m3u8') ||
    lower.includes('mpegurl') ||
    lower.includes('.urlset/') ||
    /\/(?:master|index-[^/?]+|[va]\d+p?)\.txt(?:$|\?)/i.test(lower)
  );
}

function resolveAutoReferer(target, explicitRef = '') {
  if (explicitRef) return explicitRef;
  if (/uprising|play4u|hdplay4u|furiosamedia|neopulse|gothamnet/i.test(target)) {
    return 'https://hdplay4u.tv/';
  }
  if (/playdrive/i.test(target)) {
    return 'https://playdrive.vip/';
  }
  if (/vidaraa|s1q2105|97bf1/i.test(target)) {
    return 'https://vidaraa.cc/';
  }
  if (/oafsuwb/i.test(target)) {
    return 'https://oafsuwb.com/';
  }
  if (/silveroakgrowthmedia|harmonyshoreventures|turboembed|turbovio/i.test(target)) {
    return 'https://turboembed.com/';
  }
  if (/hubstream|harmonynest|sldx|shky|sjt9/i.test(target)) {
    return 'https://hubstream.art/';
  }
  if (/hdstream4u|mediacorevia/i.test(target)) {
    return 'https://hdstream4u.com/';
  }
  if (/multidownload|multicloudlinks/i.test(target)) {
    return 'https://new3.multicloudlinks.com/';
  }
  return '';
}

function getNextSegmentUrl(targetUrl) {
  const m = targetUrl.match(/(seg-|segment-|chunk-|frag-|\b)(\d+)(-[^/?&]+|\.[a-zA-Z0-9]+)/i);
  if (m) {
    const prefix = m[1];
    const numStr = m[2];
    const suffix = m[3];
    const nextNum = parseInt(numStr, 10) + 1;
    let nextNumStr = String(nextNum);
    if (numStr.length > 1 && numStr.startsWith('0')) {
      nextNumStr = nextNumStr.padStart(numStr.length, '0');
    }
    return targetUrl.replace(`${prefix}${numStr}${suffix}`, `${prefix}${nextNumStr}${suffix}`);
  }
  return null;
}

function prefetchSegment(nextUrl, headers) {
  if (
    !nextUrl ||
    typeof fetch !== 'function' ||
    SEGMENT_CACHE.has(nextUrl) ||
    IN_FLIGHT_PREFETCH.has(nextUrl) ||
    IN_FLIGHT_PREFETCH.size >= MAX_CONCURRENT_PREFETCH
  ) {
    return;
  }

  const p = (async () => {
    try {
      const fetchHeaders = sanitizeUpstreamHeaders(headers);
      const r = await fetch(nextUrl, {
        headers: fetchHeaders,
        redirect: 'follow',
        signal: AbortSignal.timeout(4500)
      });
      if (!r.ok) return null;
      const cl = parseInt(r.headers.get('content-length') || '0', 10) || 0;
      if (cl > MAX_CACHEABLE_SEGMENT_BYTES) return null;
      const ab = await r.arrayBuffer();
      if (!ab || ab.byteLength <= 1024 || ab.byteLength > MAX_CACHEABLE_SEGMENT_BYTES) return null;
      const buf = Buffer.from(ab);
      const mime = r.headers.get('content-type') || 'video/MP2T';
      cacheSegment(nextUrl, buf, mime);
      return { buffer: buf, mime };
    } catch {
      return null;
    } finally {
      IN_FLIGHT_PREFETCH.delete(nextUrl);
    }
  })();

  IN_FLIGHT_PREFETCH.set(nextUrl, p);
}

function scheduleNextPrefetch() {
  // Disabled server-side lookahead prefetch: video CDNs (e.g. redwooddigitalventures.shop, summitlightcreative.sbs)
  // enforce strict per-origin limit_conn (~2-3 concurrent requests) and tar-pit extra parallel fetches.
  // Lookahead prefetch is handled cleanly 1-ahead on the client (SmartLookaheadLoader).
}

// M3U8 Playlist Rewriter: rewrites all chunk and variant URLs to route through /api/proxy
function rewriteM3u8(content, baseUrl, referer) {
  const lines = content.split(/\r?\n/);
  const out = [];
  const quotedRef = referer ? encodeURIComponent(referer) : '';

  function toProxyUrl(raw) {
    const s = raw.trim();
    if (!s) return s;
    let absUrl = s;
    try {
      if (s.startsWith('http://') || s.startsWith('https://')) {
        absUrl = s;
      } else {
        absUrl = new url.URL(s, baseUrl).href;
      }
    } catch {
      absUrl = s;
    }
    const refParam = quotedRef ? `&ref=${quotedRef}` : '';
    return `/api/proxy?url=${encodeURIComponent(absUrl)}${refParam}`;
  }

  for (let line of lines) {
    const stripped = line.trim();
    if (!stripped) {
      out.push(line);
      continue;
    }

    if (stripped.startsWith('#')) {
      if (line.includes('URI="')) {
        line = line.replace(/URI="([^"]+)"/g, (m, uri) => `URI="${toProxyUrl(uri)}"`);
      }
      out.push(line);
    } else {
      out.push(toProxyUrl(stripped));
    }
  }

  return out.join('\n');
}

// 1. GET /api/ping
router.get('/ping', async (req, res) => {
  try {
    const data = await scraper.fetchPingData();
    const dom = await scraper.getActiveDomain();
    res.json({
      status: 'success',
      active_domain: dom,
      data
    });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

// 2. GET /api/trending
router.get('/trending', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit, 10) || 30;
    const posts = await scraper.getTrending(limit);
    if (posts.length > 0) {
      res.set('Cache-Control', 'public, s-maxage=90, stale-while-revalidate=300');
    }
    res.json({
      status: 'success',
      count: posts.length,
      results: posts
    });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

// 3. GET /api/featured
router.get('/featured', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit, 10) || 40;
    const posts = await scraper.getFeatured(limit);
    if (posts.length > 0) {
      res.set('Cache-Control', 'public, s-maxage=90, stale-while-revalidate=300');
    }
    res.json({
      status: 'success',
      count: posts.length,
      results: posts
    });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

// 4. GET & POST /api/search and /api/scraper/search (Strict HDHub4u Server Only)
router.all(['/search', '/scraper/search'], async (req, res) => {
  try {
    const q = req.query.q || req.query.query || (req.body && (req.body.query || req.body.q)) || '';
    const page = parseInt(req.query.page || (req.body && req.body.page), 10) || 1;
    if (!q) {
      return res.status(400).json({ status: 'error', message: "Missing 'q' query parameter" });
    }
    const results = await scraper.search(q, page);
    const list = Array.isArray(results) ? results : [];

    res.json({
      status: 'success',
      query: q,
      page,
      count: list.length,
      results: list
    });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

// 5. GET /api/category
router.get('/category', async (req, res) => {
  try {
    const cat = req.query.cat || 'web-series';
    const page = parseInt(req.query.page, 10) || 1;
    const results = await scraper.getCategory(cat, page);
    if (results.length > 0) {
      res.set('Cache-Control', 'public, s-maxage=90, stale-while-revalidate=300');
    }
    res.json({
      status: 'success',
      category: cat,
      page,
      count: results.length,
      results
    });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

// 6. GET /api/details
router.get('/details', async (req, res) => {
  try {
    const urlParam = req.query.url || req.query.id || req.query.slug || '';
    const titleParam = req.query.title || '';
    if (!urlParam && !titleParam) {
      return res.status(400).json({ status: 'error', message: "Missing 'url' parameter" });
    }
    const details = await scraper.getDetails(urlParam, titleParam);
    if (!details) {
      return res.status(404).json({ status: 'error', message: 'Title details not found' });
    }
    res.set('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300');
    res.json({
      status: 'success',
      details,
      data: details
    });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

// 6b. GET /api/poster (Automatic genuine movie poster resolver for missing/broken 4K posters)
router.get('/poster', async (req, res) => {
  try {
    const title = String(req.query.title || '').trim();
    const year = req.query.year ? String(req.query.year).trim() : null;
    const type = String(req.query.type || '').trim();
    const urlParam = String(req.query.url || '').trim();
    if (!title && !urlParam) {
      return res.status(400).json({ status: 'error', message: "Missing 'title' or 'url' parameter" });
    }

    let artwork = { poster: '', backdrop: '' };
    if (title) {
      artwork = await scraper.lookupOfficialArtwork({ title, year, mediaType: type });
    }
    if (!artwork.poster && urlParam) {
      const det = await scraper.getDetails(urlParam, title);
      if (det?.poster) {
        artwork.poster = det.poster;
        artwork.backdrop = artwork.backdrop || scraper.toBackdropUrl(det.poster);
      }
    }

    if (artwork.poster || artwork.backdrop) {
      res.set('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=1800');
    }
    res.json({
      status: 'success',
      poster: artwork.poster || '',
      backdrop: artwork.backdrop || ''
    });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

// 7. GET & POST /api/streams and /api/scraper/streams
// Single-Server Flow: User -> HDHub4u Scraper -> Best Verified Stream -> /api/proxy -> Built-in Player
router.all(['/streams', '/scraper/streams'], async (req, res) => {
  try {
    const urlParam = req.query.url || req.query.slug || req.query.id || (req.body && (req.body.url || req.body.slug || req.body.id)) || '';
    const titleParam = req.query.title || (req.body && req.body.title) || '';
    const epRaw = req.query.ep ?? (req.body && req.body.ep);
    const epIdx = epRaw !== undefined && epRaw !== '' && !Number.isNaN(Number(epRaw))
      ? parseInt(String(epRaw), 10)
      : null;
    if (!urlParam && !titleParam) {
      return res.status(400).json({ status: 'error', message: "Missing 'url' or 'title' parameter" });
    }

    // 1. Primary: Resolve live stream strictly from HDHub4u Scraper
    let streams = await scraper.getStreams(urlParam, titleParam, { epIdx });

    // 2. If initial slug didn't yield direct streams, retry resolving via HDHub4u search for clean title
    if ((!streams || !streams.primary_m3u8) && titleParam && !String(urlParam).startsWith('search:')) {
      const cleanTitle = titleParam.split('(')[0].split('[')[0].split(':')[0].trim();
      if (cleanTitle) {
        const altStreams = await scraper.getStreams(`search:${cleanTitle}`, cleanTitle, { epIdx });
        if (altStreams && altStreams.primary_m3u8) {
          streams = altStreams;
        }
      }
    }

    if (!streams) {
      return res.status(404).json({ status: 'error', message: 'Stream not found on HDHub4u server' });
    }

    return res.json({
      status: 'success',
      source: 'HDHub4u',
      data: streams,
      ...streams
    });
  } catch (err) {
    res.status(500).json({ status: 'error', message: err.message });
  }
});

// 8. GET /api/proxy (High-Speed Streaming Proxy with IPv4 Fast-Path, Single-Flight Dedupe, & M3U8 Rewriter)
function sendCachedSegment(res, req, buffer, mime) {
  const range = req.headers.range;
  if (range) {
    const m = range.match(/bytes=(\d+)-(\d*)/);
    if (m) {
      const start = parseInt(m[1], 10);
      const end = m[2] ? Math.min(buffer.length - 1, parseInt(m[2], 10)) : buffer.length - 1;
      if (start < buffer.length && start <= end) {
        const slice = buffer.subarray(start, end + 1);
        res.writeHead(206, {
          'Content-Type': mime || 'video/MP2T',
          'Content-Range': `bytes ${start}-${end}/${buffer.length}`,
          'Content-Length': slice.length,
          'Accept-Ranges': 'bytes',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'Access-Control-Allow-Headers': '*',
          'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
          'Cache-Control': 'public, max-age=86400, immutable'
        });
        return res.end(slice);
      }
    }
  }

  res.writeHead(200, {
    'Content-Type': mime || 'video/MP2T',
    'Content-Length': buffer.length,
    'Accept-Ranges': 'bytes',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
    'Cache-Control': 'public, max-age=86400, immutable'
  });
  return res.end(buffer);
}

router.get('/proxy', async (req, res) => {
  const target = req.query.url;
  if (!target) {
    return res.status(400).send('Missing target URL');
  }

  const ref = resolveAutoReferer(target, req.query.ref || '');
  const isPlaylistUrl = isLikelyPlaylistUrl(target);

  const upstreamHeaders = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept': '*/*',
    'Accept-Encoding': 'identity',
    'Accept-Language': 'en-US,en;q=0.9',
    'Connection': 'close'
  };
  if (ref) {
    upstreamHeaders['Referer'] = ref;
    upstreamHeaders['Origin'] = ref.replace(/\/+$/, '');
  }

  // 1. Instant RAM Cache Check for Playlists
  if (PLAYLIST_CACHE.has(target)) {
    const item = PLAYLIST_CACHE.get(target);
    if (Date.now() - item.time < 300000) {
      res.writeHead(200, {
        'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
        'Content-Length': Buffer.byteLength(item.text),
        'Accept-Ranges': 'bytes',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
        'Cache-Control': 'public, max-age=300'
      });
      return res.end(item.text);
    }
    PLAYLIST_CACHE.delete(target);
  }

  // 2. Instant RAM Cache & Single-Flight In-Flight Deduplication for Media Segments
  if (!isPlaylistUrl) {
    if (SEGMENT_CACHE.has(target)) {
      const seg = SEGMENT_CACHE.get(target);
      // Refresh LRU entry
      SEGMENT_CACHE.delete(target);
      SEGMENT_CACHE.set(target, seg);
      sendCachedSegment(res, req, seg.buffer, seg.mime);
      scheduleNextPrefetch(target, upstreamHeaders);
      return;
    }

    if (IN_FLIGHT_PREFETCH.has(target)) {
      const prefetched = await IN_FLIGHT_PREFETCH.get(target);
      if (prefetched && prefetched.buffer && !res.headersSent) {
        sendCachedSegment(res, req, prefetched.buffer, prefetched.mime);
        scheduleNextPrefetch(target, upstreamHeaders);
        return;
      }
      if (res.writableEnded || res.destroyed) return;
    }
  }

  const parsed = (() => {
    try { return new url.URL(target); } catch { return null; }
  })();
  if (!parsed) {
    return res.status(400).send('Invalid URL');
  }

  const isHttps = parsed.protocol === 'https:';
  const client = isHttps ? https : http;
  const agent = isHttps ? httpsAgent : httpAgent;

  const isRangeTestProbe = req.headers.range === 'bytes=0-1024' && (/\/range\//i.test(target) || /\.(m3u8|txt|css)(\?|$)/i.test(target));
  if (req.headers.range && !isPlaylistUrl && !isRangeTestProbe) {
    upstreamHeaders['Range'] = req.headers.range;
  }

  let clientClosed = false;
  let activeProxyReq = null;
  let activeFetchCtrl = null;
  let activeHeaderTimer = null;
  let activeStallTimer = null;

  function clearActiveTimers() {
    if (activeHeaderTimer) { clearTimeout(activeHeaderTimer); activeHeaderTimer = null; }
    if (activeStallTimer) { clearTimeout(activeStallTimer); activeStallTimer = null; }
  }

  res.on('close', () => {
    if (!res.writableFinished) {
      clientClosed = true;
      clearActiveTimers();
      if (activeFetchCtrl) {
        try { activeFetchCtrl.abort(); } catch { }
      }
      if (activeProxyReq && !activeProxyReq.destroyed) {
        activeProxyReq.destroy();
      }
    }
  });

  async function tryFetchProxy(currentTarget, timeoutOverrideMs = null) {
    if (clientClosed || res.headersSent || typeof fetch !== 'function') return { handled: false, tlsError: false };
    const ctrl = new AbortController();
    activeFetchCtrl = ctrl;
    let headerTimedOut = false;
    let bodyStallTimer = null;
    const hdrTimeoutMs = timeoutOverrideMs || (
      process.env.VERCEL
        ? ((isPlaylistUrl || /\/range\//i.test(target)) ? 4800 : 4200)
        : ((isPlaylistUrl || /\/range\//i.test(target)) ? 9500 : 9000)
    );
    const hdrTimer = setTimeout(() => {
      headerTimedOut = true;
      try { ctrl.abort(); } catch { }
    }, hdrTimeoutMs);

    try {
      const fetchHeaders = sanitizeUpstreamHeaders(upstreamHeaders);
      const upRes = await fetch(currentTarget, {
        method: 'GET',
        headers: fetchHeaders,
        redirect: 'follow',
        signal: ctrl.signal
      });
      clearTimeout(hdrTimer);

      if (clientClosed || res.headersSent) {
        try { await upRes.body?.cancel(); } catch { }
        return { handled: true, tlsError: false };
      }

      if (upRes.status >= 500 || upRes.status === 429) {
        try { await upRes.body?.cancel(); } catch { }
        return { handled: false, tlsError: false };
      }

      const finalUrl = upRes.url || currentTarget;
      const upstreamHdrs = Object.fromEntries(upRes.headers.entries());
      const contentLengthNum = parseInt(upstreamHdrs['content-length'] || '0', 10) || 0;
      const isProgressive = /\.(mp4|mkv|webm|mov)(\?|$)/i.test(finalUrl) ||
        /action=watch|multidownload/i.test(finalUrl) ||
        contentLengthNum > 12 * 1024 * 1024;
      const upstreamCt = (upstreamHdrs['content-type'] || '').toLowerCase();
      const shouldSniff = upRes.status === 200 && !isProgressive && (
        isPlaylistUrl ||
        isLikelyPlaylistUrl(finalUrl) ||
        upstreamCt.includes('mpegurl') ||
        /\/range\//i.test(finalUrl) ||
        /\.(txt|css|html|js)(\?|$)/i.test(finalUrl) ||
        (upstreamCt.startsWith('image/') && contentLengthNum < 1536 * 1024)
      );

      // Avoid buffering massive files via sniff/reader if upstream turned out to be >12MB progressive media
      if (isProgressive && !shouldSniff) {
        try { await upRes.body?.cancel(); } catch { }
        return { handled: false, tlsError: false, progressive: true };
      }

      const cleanHdrs = sanitizeUpstreamHeaders(upstreamHdrs);
      if (cleanHdrs['content-encoding']) {
        delete cleanHdrs['content-encoding'];
        delete cleanHdrs['content-length'];
      }

      const reader = upRes.body ? upRes.body.getReader() : null;
      if (!reader) {
        if (!res.headersSent) {
          res.writeHead(upRes.status, {
            ...cleanHdrs,
            'Access-Control-Allow-Origin': '*'
          });
        }
        res.end();
        return { handled: true, tlsError: false };
      }

      let headChunks = [];
      let headLen = 0;
      const armFetchStall = () => {
        if (bodyStallTimer) clearTimeout(bodyStallTimer);
        bodyStallTimer = setTimeout(() => {
          bodyStallTimer = null;
          try { ctrl.abort(); } catch { }
          try { reader.cancel().catch(() => {}); } catch { }
          if (!res.writableEnded) res.destroy();
        }, 11000);
      };

      let mode = shouldSniff ? 'sniffing' : 'stream'; // 'sniffing' -> 'playlist' | 'stream'
      let streamStarted = false;
      const segChunks = [];
      let segLen = 0;
      const shouldCacheBase = !isPlaylistUrl && upRes.status === 200 && !upstreamHeaders['Range'];

      const flushStreamHeaders = (overrideCt = null) => {
        if (streamStarted || res.headersSent) return;
        streamStarted = true;
        const hdrsOut = {
          ...cleanHdrs,
          'Accept-Ranges': upstreamHdrs['accept-ranges'] || 'bytes',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'Access-Control-Allow-Headers': '*',
          'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
          'Cache-Control': isPlaylistUrl ? 'no-cache' : 'public, max-age=86400, immutable'
        };
        if (overrideCt) hdrsOut['Content-Type'] = overrideCt;
        res.writeHead(upRes.status, hdrsOut);
      };

      if (mode === 'stream') {
        flushStreamHeaders();
      }

      armFetchStall();
      while (true) {
        const { value, done } = await reader.read();
        if (clientClosed) {
          try { await reader.cancel(); } catch { }
          break;
        }
        if (done) {
          if (mode !== 'stream') {
            const fullBuf = Buffer.concat(headChunks);
            const fullText = fullBuf.toString('utf8');
            if (fullText.trimStart().startsWith('#EXTM3U')) {
              const rewritten = rewriteM3u8(fullText, finalUrl, ref);
              cachePlaylist(target, rewritten);
              res.writeHead(200, {
                'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
                'Content-Length': Buffer.byteLength(rewritten),
                'Accept-Ranges': 'bytes',
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
                'Access-Control-Allow-Headers': '*',
                'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
                'Cache-Control': 'public, max-age=300'
              });
              res.end(rewritten);
              if (bodyStallTimer) { clearTimeout(bodyStallTimer); bodyStallTimer = null; }
              return { handled: true, tlsError: false };
            }
            let ct = upstreamHdrs['content-type'] || 'application/octet-stream';
            if (fullText.trimStart().startsWith('WEBVTT')) ct = 'text/vtt; charset=utf-8';
            else if (fullBuf.length > 0 && fullBuf[0] === 0x47) ct = 'video/MP2T';
            delete cleanHdrs['content-length'];
            res.writeHead(upRes.status, {
              ...cleanHdrs,
              'Content-Type': ct,
              'Content-Length': fullBuf.length,
              'Accept-Ranges': upstreamHdrs['accept-ranges'] || 'bytes',
              'Access-Control-Allow-Origin': '*',
              'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
              'Access-Control-Allow-Headers': '*',
              'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges'
            });
            res.end(fullBuf);
            if (bodyStallTimer) { clearTimeout(bodyStallTimer); bodyStallTimer = null; }
            return { handled: true, tlsError: false };
          }
          break;
        }

        armFetchStall();
        const bufChunk = Buffer.from(value);

        if (mode === 'playlist') {
          headChunks.push(bufChunk);
          headLen += bufChunk.length;
          // Guard: if a playlist unexpectedly grows beyond 2MB, flush as binary stream cleanly
          if (headLen > 2 * 1024 * 1024) {
            mode = 'stream';
            flushStreamHeaders();
            for (const c of headChunks) {
              if (!res.writableEnded) res.write(c);
            }
            headChunks = [];
          }
          continue;
        }

        if (mode === 'sniffing') {
          headChunks.push(bufChunk);
          headLen += bufChunk.length;
          if (headLen < 12) continue;

          const headMerged = Buffer.concat(headChunks);
          const headStr = headMerged.slice(0, 32).toString('utf8').trimStart();
          if (headStr.startsWith('#EXTM3U')) {
            mode = 'playlist';
            headChunks = [headMerged];
            continue;
          }

          mode = 'stream';
          let overrideCt = null;
          if (headStr.startsWith('WEBVTT')) overrideCt = 'text/vtt; charset=utf-8';
          else if (headMerged[0] === 0x47) overrideCt = 'video/MP2T';
          flushStreamHeaders(overrideCt);
          if (shouldCacheBase) {
            segLen += headMerged.length;
            if (segLen <= MAX_CACHEABLE_SEGMENT_BYTES) segChunks.push(headMerged);
          }
          if (!res.writableEnded) {
            const ok = res.write(headMerged);
            if (!ok) await new Promise((r) => res.once('drain', r));
          }
          headChunks = [];
          continue;
        }

        // Streaming binary chunk
        if (shouldCacheBase) {
          segLen += bufChunk.length;
          if (segLen <= MAX_CACHEABLE_SEGMENT_BYTES) segChunks.push(bufChunk);
        }
        if (!res.writableEnded) {
          const ok = res.write(bufChunk);
          if (!ok) {
            await new Promise((r) => res.once('drain', r));
          }
        }
      }

      if (bodyStallTimer) { clearTimeout(bodyStallTimer); bodyStallTimer = null; }
      if (!res.writableEnded) res.end();
      if (!clientClosed && shouldCacheBase && segLen > 1024 && segLen <= MAX_CACHEABLE_SEGMENT_BYTES) {
        cacheSegment(target, Buffer.concat(segChunks), upstreamHdrs['content-type'] || 'video/MP2T');
      }
      if (!clientClosed && !isPlaylistUrl && upRes.status === 200) {
        scheduleNextPrefetch(target, upstreamHeaders);
      }
      return { handled: true, tlsError: false };
    } catch (err) {
      clearTimeout(hdrTimer);
      if (bodyStallTimer) { clearTimeout(bodyStallTimer); bodyStallTimer = null; }
      if (res.headersSent) {
        if (!res.writableEnded) res.destroy();
        return { handled: true, tlsError: false };
      }
      const msg = `${err?.message || ''} ${err?.cause?.code || ''}`;
      const tlsError = /CERT|SSL|TLS|UNABLE_TO_VERIFY|SELF_SIGNED/i.test(msg);
      return { handled: false, tlsError };
    } finally {
      if (activeFetchCtrl === ctrl) activeFetchCtrl = null;
    }
  }

  function attemptProxy(useIpv4Only, retryCount, currentTarget = target, redirectCount = 0) {
    if (clientClosed || res.headersSent) return;

    const looksProgressive = /\.(mp4|mkv|webm|mov)(\?|$)/i.test(currentTarget) ||
      /action=watch|multidownload|pixeldrain\.(?:dev|com|net)\/api\/file\//i.test(currentTarget);

    if (retryCount === 0 && redirectCount === 0 && !looksProgressive && typeof fetch === 'function') {
      tryFetchProxy(currentTarget).then(async (r0) => {
        if (r0.handled || clientClosed || res.headersSent) return;
        if (!r0.tlsError && !r0.progressive) {
          // Single tight fetch retry stays strictly inside Vercel 10s serverless deadline (4.2s + 3.8s = 8.0s)
          const r1 = await tryFetchProxy(currentTarget, 3800);
          if (r1.handled || clientClosed || res.headersSent) return;
          if (!r1.tlsError && !r1.progressive) {
            if (!res.headersSent) {
              res.status(504).json({ error: 'Upstream stream gateway timeout' });
            }
            return;
          }
        }
        attemptProxy(useIpv4Only, 1, currentTarget, redirectCount);
      });
      return;
    }

    const reqParsed = (() => {
      try { return new url.URL(currentTarget); } catch { return null; }
    })();
    if (!reqParsed) {
      if (!res.headersSent) res.status(400).send('Invalid target URL');
      return;
    }

    const reqIsHttps = reqParsed.protocol === 'https:';
    const reqClient = reqIsHttps ? https : http;
    const reqAgent = reqIsHttps ? httpsAgent : httpAgent;

    const reqOpts = {
      hostname: reqParsed.hostname,
      port: reqParsed.port || (reqIsHttps ? 443 : 80),
      path: reqParsed.pathname + reqParsed.search,
      method: 'GET',
      headers: upstreamHeaders,
      agent: reqAgent,
      rejectUnauthorized: false,
      timeout: 9000
    };
    if (useIpv4Only) {
      reqOpts.family = 4;
    }

    clearActiveTimers();
    let settled = false;

    const proxyReq = reqClient.request(reqOpts, (proxyRes) => {
      if (settled || clientClosed) {
        proxyRes.resume();
        return;
      }
      if (activeHeaderTimer) { clearTimeout(activeHeaderTimer); activeHeaderTimer = null; }

      // Follow upstream HTTP redirects cleanly with headers intact
      if (
        proxyRes.statusCode >= 300 &&
        proxyRes.statusCode < 400 &&
        proxyRes.headers.location &&
        redirectCount < 3
      ) {
        settled = true;
        proxyRes.resume();
        try {
          const nextUrl = new url.URL(proxyRes.headers.location, currentTarget).href;
          return attemptProxy(true, 0, nextUrl, redirectCount + 1);
        } catch {
          if (!res.headersSent) return res.status(502).json({ error: 'Invalid upstream redirect' });
          return;
        }
      }

      // Retry transient 5xx/429 once before writing headers to client
      if ((proxyRes.statusCode >= 500 || proxyRes.statusCode === 429) && retryCount < 1 && !res.headersSent) {
        settled = true;
        proxyRes.resume();
        return attemptProxy(useIpv4Only, retryCount + 1, currentTarget, redirectCount);
      }

      const contentLengthNum = parseInt(proxyRes.headers['content-length'] || '0', 10) || 0;
      const isProgressiveMedia = /\.(mp4|mkv|webm|mov)(\?|$)/i.test(currentTarget) ||
        /action=watch|multidownload/i.test(currentTarget) ||
        contentLengthNum > 12 * 1024 * 1024;

      const armStallWatchdog = () => {
        if (isProgressiveMedia) return;
        if (activeStallTimer) clearTimeout(activeStallTimer);
        activeStallTimer = setTimeout(() => {
          activeStallTimer = null;
          if (!proxyReq.destroyed) proxyReq.destroy(new Error('Upstream stream stalled mid-transfer'));
          if (!res.writableEnded) res.destroy();
        }, 5500);
      };

      const upstreamCt = (proxyRes.headers['content-type'] || '').toLowerCase();
      const shouldSniff = proxyRes.statusCode === 200 && !isProgressiveMedia && (
        isPlaylistUrl ||
        isLikelyPlaylistUrl(currentTarget) ||
        upstreamCt.includes('mpegurl') ||
        /\/range\//i.test(currentTarget) ||
        /\.(txt|css|html|js)(\?|$)/i.test(currentTarget) ||
        (upstreamCt.startsWith('image/') && contentLengthNum < 1536 * 1024)
      );

      if (shouldSniff) {
        let mode = 'sniffing'; // 'sniffing' -> 'playlist' | 'stream'
        const sniffChunks = [];
        armStallWatchdog();

        proxyRes.on('data', (chunk) => {
          armStallWatchdog();
          const bufChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          if (mode === 'playlist') {
            sniffChunks.push(bufChunk);
            return;
          }
          if (mode === 'stream') return;

          sniffChunks.push(bufChunk);
          const headBuf = Buffer.concat(sniffChunks);
          if (headBuf.length < 8) return;

          const headStr = headBuf.slice(0, 32).toString('utf8').trimStart();
          if (headStr.startsWith('#EXTM3U')) {
            mode = 'playlist';
          } else {
            mode = 'stream';
            let contentType = proxyRes.headers['content-type'] || 'application/octet-stream';
            if (headStr.startsWith('WEBVTT')) {
              contentType = 'text/vtt; charset=utf-8';
            } else if (headBuf[0] === 0x47) {
              contentType = 'video/MP2T';
            }
            if (!res.headersSent) {
              const outHeaders = sanitizeUpstreamHeaders(proxyRes.headers);
              delete outHeaders['content-type'];
              res.writeHead(200, {
                ...outHeaders,
                'Content-Type': contentType,
                'Accept-Ranges': proxyRes.headers['accept-ranges'] || 'bytes',
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
                'Access-Control-Allow-Headers': '*',
                'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
                'Cache-Control': 'public, max-age=86400, immutable'
              });
            }
            if (!res.writableEnded) res.write(headBuf);
            sniffChunks.length = 0;
            proxyRes.pipe(res);
          }
        });

        proxyRes.on('end', () => {
          clearActiveTimers();
          if (mode === 'stream') {
            if (!clientClosed) scheduleNextPrefetch(target, upstreamHeaders);
            return;
          }
          const fullBuf = Buffer.concat(sniffChunks);
          const fullText = fullBuf.toString('utf8');
          if (fullText.trimStart().startsWith('#EXTM3U')) {
            const rewritten = rewriteM3u8(fullText, currentTarget, ref);
            cachePlaylist(target, rewritten);
            if (!res.headersSent) {
              res.writeHead(200, {
                'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
                'Content-Length': Buffer.byteLength(rewritten),
                'Accept-Ranges': 'bytes',
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
                'Access-Control-Allow-Headers': '*',
                'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
                'Cache-Control': 'public, max-age=300'
              });
            }
            if (!res.writableEnded) res.end(rewritten);
            return;
          }

          let contentType = proxyRes.headers['content-type'] || 'application/octet-stream';
          if (fullText.trimStart().startsWith('WEBVTT')) contentType = 'text/vtt; charset=utf-8';
          else if (fullBuf.length > 0 && fullBuf[0] === 0x47) contentType = 'video/MP2T';
          if (!res.headersSent) {
            const outHeaders = sanitizeUpstreamHeaders(proxyRes.headers);
            delete outHeaders['content-type'];
            res.writeHead(200, {
              ...outHeaders,
              'Content-Type': contentType,
              'Accept-Ranges': proxyRes.headers['accept-ranges'] || 'bytes',
              'Access-Control-Allow-Origin': '*',
              'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
              'Access-Control-Allow-Headers': '*',
              'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges'
            });
          }
          if (!res.writableEnded) res.end(fullBuf);
        });

        proxyRes.on('error', () => { clearActiveTimers(); if (!res.writableEnded) res.destroy(); });
        return;
      }

      if (!res.headersSent) {
        const cleanHeaders = sanitizeUpstreamHeaders(proxyRes.headers);
        res.writeHead(proxyRes.statusCode, {
          ...cleanHeaders,
          'Accept-Ranges': proxyRes.headers['accept-ranges'] || 'bytes',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
          'Access-Control-Allow-Headers': '*',
          'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
          'Cache-Control': isPlaylistUrl ? 'no-cache' : 'public, max-age=86400, immutable'
        });
      }

      // Buffer completed non-range media segments into RAM cache for instant replays/seeks
      const segChunks = [];
      let segLen = 0;
      const shouldCache = !isPlaylistUrl && !isProgressiveMedia && proxyRes.statusCode === 200 && !upstreamHeaders['Range'];
      armStallWatchdog();

      proxyRes.on('data', (c) => {
        armStallWatchdog();
        if (shouldCache) {
          segLen += c.length;
          if (segLen <= MAX_CACHEABLE_SEGMENT_BYTES) {
            segChunks.push(c);
          }
        }
      });

      proxyRes.on('end', () => {
        clearActiveTimers();
        if (shouldCache && segLen > 1024 && segLen <= MAX_CACHEABLE_SEGMENT_BYTES) {
          cacheSegment(target, Buffer.concat(segChunks), proxyRes.headers['content-type'] || 'video/MP2T');
        }
        if (!isPlaylistUrl && proxyRes.statusCode === 200 && !clientClosed) {
          scheduleNextPrefetch(target, upstreamHeaders);
        }
      });

      proxyRes.on('error', () => { clearActiveTimers(); if (!res.writableEnded) res.destroy(); });
      proxyRes.pipe(res);
    });

    activeProxyReq = proxyReq;

    // Fast TTFB deadline before headers arrive (total failover time stays bounded <= 8.5s)
    activeHeaderTimer = setTimeout(() => {
      activeHeaderTimer = null;
      if (settled || clientClosed || res.headersSent) return;
      settled = true;
      proxyReq.destroy();
      if (retryCount < 1) {
        return attemptProxy(useIpv4Only, retryCount + 1, currentTarget, redirectCount);
      }
      if (!res.headersSent) res.status(504).json({ error: 'Stream gateway header timeout' });
    }, looksProgressive ? 7500 : 4200);

    proxyReq.on('error', (err) => {
      clearActiveTimers();
      if (settled || clientClosed) return;
      settled = true;
      if (!res.headersSent && retryCount < 1) {
        // Keep IPv4 fast-path unless the host specifically failed IPv4 resolution/reachability
        const v4Fatal = /ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|EAFNOSUPPORT/i.test(err.code || '');
        const nextIpv4 = v4Fatal ? false : useIpv4Only;
        return attemptProxy(nextIpv4, retryCount + 1, currentTarget, redirectCount);
      }
      if (!res.headersSent) {
        res.status(502).json({ error: 'Stream chunk unavailable', details: err.message });
      } else if (!res.writableEnded) {
        res.destroy();
      }
    });

    proxyReq.on('timeout', () => {
      clearActiveTimers();
      if (settled) return;
      settled = true;
      proxyReq.destroy();
      if (clientClosed) return;
      if (!res.headersSent && retryCount < 1) {
        return attemptProxy(useIpv4Only, retryCount + 1, currentTarget, redirectCount);
      }
      if (!res.headersSent) {
        res.status(504).json({ error: 'Stream gateway timeout' });
      } else if (!res.writableEnded) {
        res.destroy();
      }
    });

    proxyReq.end();
  }

  attemptProxy(true, 0, target, 0);
});

module.exports = router;
