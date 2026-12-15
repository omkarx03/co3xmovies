/**
 * HDHub4u Live Scraper & Video Streaming Resolver Engine (Node.js)
 * Dynamic domain auto-discovery via official CDN ping nodes, live Pingora catalog/search,
 * resilient HTTP/HTTPS transport, and direct multi-host M3U8 stream extraction
 * (HDStream4u + HubStream/TurboEmbed).
 */

const https = require('https');
const http = require('http');
const url = require('url');
const crypto = require('crypto');

const API_PING_NODES = [
  'https://cdn.hub4u.cloud/v2',
  'https://dns.pingora.fyi/v2',
  'https://srv-1.cdndot.fans/v2'
];

const PINGORA_SEARCH_URL = 'https://search.pingora.fyi/collections/post/documents/search';
const FALLBACK_SITE_DOMAIN = 'https://new17.hdhub4u.cl';

const DEFAULT_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9'
};

const API_HEADERS = {
  'User-Agent': 'okhttp/4.12.0',
  'Accept': 'application/json'
};

const httpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 40,
  rejectUnauthorized: false
});

const httpAgent = new http.Agent({
  keepAlive: true,
  maxSockets: 40
});

const _DOMAIN_CACHE = {
  active_domain: FALLBACK_SITE_DOMAIN,
  telegram: 'https://t.me/+cZ6hHWh5rtMzNzll',
  timestamp: 0,
  expires_at: 0
};

let tmdbService = null;
try {
  tmdbService = require('../services/tmdb');
} catch { }

const _POSTER_CACHE = new Map();
const POSTER_CACHE_TTL = 12 * 3600 * 1000; // 12h

const _CACHE = new Map();
const CACHE_TTL = 300 * 1000; // 5 min

function cacheGet(key) {
  const item = _CACHE.get(key);
  if (item && (Date.now() - item.ts < CACHE_TTL)) {
    return item.val;
  }
  return null;
}

function cacheSet(key, val) {
  _CACHE.set(key, { ts: Date.now(), val });
}

function decodeHtmlEntities(str) {
  if (!str) return '';
  return String(str)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return (code >= 0xE000 && code <= 0xF8FF) ? '' : String.fromCodePoint(code);
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return (code >= 0xE000 && code <= 0xF8FF) ? '' : String.fromCodePoint(code);
    })
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&ndash;/g, '–')
    .replace(/&mdash;/g, '—')
    .replace(/&rsquo;/g, '’')
    .replace(/&lsquo;/g, '‘')
    .replace(/[\uE000-\uF8FF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function singleHttpRequest(targetUrl, options = {}, redirectCount = 0) {
  return new Promise((resolve) => {
    let settled = false;
    let hardTimer = null;
    let req = null;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      if (hardTimer) { clearTimeout(hardTimer); hardTimer = null; }
      resolve(val);
    };

    try {
      const parsed = new url.URL(targetUrl);
      const isHttps = parsed.protocol === 'https:';
      const client = isHttps ? https : http;
      const agent = options.fresh ? false : (isHttps ? httpsAgent : httpAgent);
      const isJson = options.isJson || false;
      const reqTimeout = options.timeout || 10000;

      const bodyData = options.body
        ? (typeof options.body === 'string' ? options.body : JSON.stringify(options.body))
        : null;
      const reqHeaders = Object.assign(
        {},
        isJson ? API_HEADERS : DEFAULT_HEADERS,
        options.fresh ? { Connection: 'close' } : {},
        options.headers || {}
      );
      if (bodyData) {
        if (!reqHeaders['Content-Type']) reqHeaders['Content-Type'] = 'application/json';
        reqHeaders['Content-Length'] = Buffer.byteLength(bodyData);
      }

      const reqOpts = {
        hostname: parsed.hostname,
        port: parsed.port || (isHttps ? 443 : 80),
        path: parsed.pathname + parsed.search,
        method: options.method || (bodyData ? 'POST' : 'GET'),
        headers: reqHeaders,
        agent,
        rejectUnauthorized: false,
        timeout: reqTimeout
      };
      const reqFamily = options.family !== undefined ? options.family : 4;
      if (reqFamily) reqOpts.family = reqFamily;

      // Hard wall-clock deadline so trickling/hanging sockets never exceed reqTimeout
      hardTimer = setTimeout(() => {
        if (req) {
          try { req.destroy(); } catch { }
        }
        finish(null);
      }, reqTimeout + 300);

      req = client.request(reqOpts, (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirectCount < 5) {
          res.resume();
          const nextUrl = new url.URL(res.headers.location, targetUrl).href;
          if (hardTimer) { clearTimeout(hardTimer); hardTimer = null; }
          settled = true;
          return resolve(singleHttpRequest(nextUrl, options, redirectCount + 1));
        }

        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('error', () => finish(null));
        res.on('end', () => {
          const data = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode >= 400 && !options.returnHeaders) {
            return finish(null);
          }
          if (options.returnHeaders) {
            return finish({ status: res.statusCode, headers: res.headers, body: data, finalUrl: targetUrl });
          }
          if (isJson) {
            try {
              finish(JSON.parse(data));
            } catch {
              finish(null);
            }
          } else {
            finish(data);
          }
        });
      });

      req.on('error', () => finish(null));
      req.on('timeout', () => {
        try { req.destroy(); } catch { }
        finish(null);
      });
      if (bodyData) req.write(bodyData);
      req.end();
    } catch {
      finish(null);
    }
  });
}

async function httpRequest(targetUrl, options = {}) {
  const retries = options.retries !== undefined ? options.retries : 1;
  let result = await singleHttpRequest(targetUrl, options);

  // If HTTPS to an HDHub4u site domain fails (e.g. SNI TCP reset on some ISPs),
  // fall back to standard HTTP on port 80 before retrying.
  if (!result && targetUrl.startsWith('https://') && /hdhub4u/i.test(targetUrl)) {
    const httpFallbackUrl = 'http://' + targetUrl.slice('https://'.length);
    result = await singleHttpRequest(httpFallbackUrl, options);
  }

  if (!result && retries > 0) {
    result = await singleHttpRequest(targetUrl, { ...options, family: 0 });
  }

  return result;
}

async function fetchPingData() {
  const cached = cacheGet('ping_data');
  if (cached) return cached;

  // Race all ping nodes concurrently so any slow/unreachable node never adds sequential 6-12s delays
  const data = await new Promise((resolve) => {
    let pending = API_PING_NODES.length;
    let settled = false;
    API_PING_NODES.forEach(async (node) => {
      try {
        const res = await httpRequest(`${node}/ping`, { isJson: true, timeout: 3200, retries: 0 });
        if (!settled && res && res.info) {
          settled = true;
          resolve(res);
          return;
        }
      } catch { }
      pending -= 1;
      if (!settled && pending <= 0) {
        settled = true;
        resolve(null);
      }
    });
  });

  if (data && data.info) {
    if (data.info.c) {
      try {
        const decoded = Buffer.from(data.info.c, 'base64').toString('utf8').trim().replace(/\/+$/, '');
        if (decoded.startsWith('http')) {
          _DOMAIN_CACHE.active_domain = decoded;
        }
      } catch { }
    }
    if (data.info.x) {
      try {
        _DOMAIN_CACHE.telegram = Buffer.from(data.info.x, 'base64').toString('utf8').trim();
      } catch { }
    }
    _DOMAIN_CACHE.timestamp = data.info.t || Math.floor(Date.now() / 1000);
    _DOMAIN_CACHE.expires_at = Date.now() + 900000;

    cacheSet('ping_data', data);
    return data;
  }

  return {
    info: { c: Buffer.from(FALLBACK_SITE_DOMAIN).toString('base64') },
    tr: [],
    fb: [],
    message: { message: 'Welcome to HDHub4u Scraper' }
  };
}

async function getActiveDomain() {
  if (_DOMAIN_CACHE.active_domain && Date.now() < _DOMAIN_CACHE.expires_at) {
    return _DOMAIN_CACHE.active_domain;
  }
  await fetchPingData();
  return _DOMAIN_CACHE.active_domain || FALLBACK_SITE_DOMAIN;
}

async function getNotifications() {
  const cached = cacheGet('notifications');
  if (cached) return cached;

  for (const node of API_PING_NODES) {
    const data = await httpRequest(`${node}/notifications`, { isJson: true, timeout: 6000 });
    if (Array.isArray(data)) {
      cacheSet('notifications', data);
      return data;
    }
  }
  return [];
}

function isInvalidPosterUrl(rawUrl, forPoster = true) {
  const s = String(rawUrl || '').trim();
  if (!s) return true;
  if (/^data:image\//i.test(s)) return true;
  if (/wp-content\/themes\/|\/assets\/nav-|hdhub4ulogo|joinwhatsapp|join-?tg|telegram|whatsapp|download\.gif|emoji|sharethis|histats|favicon|avatar|placeholder|loading\.gif/i.test(s)) {
    return true;
  }
  if (/(?:^|\/)(?:logo|icon|button|banner|badge|spacer|nav-[^/]*)[^/]*\.(?:png|jpg|jpeg|gif|webp|svg)(?:[?#]|$)/i.test(s)) {
    return true;
  }
  if (forPoster && /vlcsnap|\.th\.(?:jpg|jpeg|png|webp)(?:[?#]|$)|[-_]frame\d+/i.test(s)) {
    return true;
  }
  return false;
}

function normalizePosterUrl(rawUrl, activeDom = FALLBACK_SITE_DOMAIN) {
  let s = String(rawUrl || '').trim();
  if (!s) return '';
  if (s.startsWith('//')) s = `https:${s}`;
  if (!s.startsWith('http') && !s.startsWith('data:')) {
    try { s = new url.URL(s, activeDom || FALLBACK_SITE_DOMAIN).href; } catch { return ''; }
  }
  if (isInvalidPosterUrl(s, true)) return '';

  // Rewrite blocked/slow www.themoviedb.org or media.themoviedb.org -> fast image.tmdb.org CDN
  s = s.replace(
    /^https?:\/\/(?:www\.|media\.)?themoviedb\.org\/t\/p\/[^/]+\/(.*)$/i,
    'https://image.tmdb.org/t/p/w500/$1'
  );
  // Ensure image.tmdb.org uses HTTPS and upgrade tiny face thumbnails to w500
  s = s.replace(
    /^http:\/\/image\.tmdb\.org\/t\/p\/(.*)$/i,
    'https://image.tmdb.org/t/p/$1'
  );
  s = s.replace(
    /^https:\/\/image\.tmdb\.org\/t\/p\/(?:w92|w154|w185|w188_and_h282_face|w200|w220|w300|w342)\/(.*)$/i,
    'https://image.tmdb.org/t/p/w500/$1'
  );
  return s;
}

function toBackdropUrl(rawUrl, activeDom = FALLBACK_SITE_DOMAIN) {
  const clean = normalizePosterUrl(rawUrl, activeDom);
  if (!clean) return '';
  if (/image\.tmdb\.org\/t\/p\//i.test(clean)) {
    return clean.replace(/\/t\/p\/[^/]+\//i, '/t/p/w780/');
  }
  if (/m\.media-amazon\.com\/images\//i.test(clean)) {
    return clean.replace(/\._V1_[^.]*\.jpg$/i, '._V1_SX1000.jpg');
  }
  return clean;
}

function extractImgUrlsFromTag(imgTag, activeDom, forPoster = true) {
  const attrs = ['data-lazy-src', 'data-src', 'data-original', 'src'];
  for (const attr of attrs) {
    const m = imgTag.match(new RegExp(`\\b${attr}=["']([^"']+)["']`, 'i'));
    if (!m || !m[1]) continue;
    let candidate = m[1].trim();
    if (!candidate) continue;
    if (candidate.startsWith('//')) candidate = `https:${candidate}`;
    if (!candidate.startsWith('http') && !candidate.startsWith('data:')) {
      try { candidate = new url.URL(candidate, activeDom).href; } catch { continue; }
    }
    if (forPoster) {
      const normalized = normalizePosterUrl(candidate, activeDom);
      if (normalized) return normalized;
    } else if (!isInvalidPosterUrl(candidate, false)) {
      return candidate;
    }
  }
  return '';
}

function cleanMovieTitleForLookup(rawTitle) {
  let clean = decodeHtmlEntities(String(rawTitle || ''))
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\|.*$/g, ' ')
    .replace(/\((?:19\d\d|20\d\d)[^)]*\)/g, ' ')
    .replace(/\((?:Season|S\d{1,2})[^)]*\)/gi, ' ')
    .replace(/\b(?:4K|2160p|DS4K|UHD|1080p|720p|480p|WEB-?DL|WEBRip|BluRay|BRRip|HDRip|HDTC|HEVC|10Bit|x264|x265|ESubs|Dual\s*Audio|Multi\s*Audio|Full\s*Movie|Full\s*Series|Complete|Season\s*\d+|Uncut|Extended|Hindi|English|Tamil|Telugu|Malayalam|Kannada|Punjabi|Korean|Dubbed|DD\s*5\.1|DD5\.1|DD2\.0)\b[\s\S]*/gi, ' ')
    .replace(/[:\-–|]+$/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean;
}

async function lookupOfficialArtwork({ title = '', year = null, mediaType = '' } = {}) {
  const cleanTitle = cleanMovieTitleForLookup(title);
  if (!cleanTitle || cleanTitle.length < 2) return { poster: '', backdrop: '' };

  const cacheKey = `art|${cleanTitle.toLowerCase()}|${year || ''}|${mediaType || ''}`;
  const cached = _POSTER_CACHE.get(cacheKey);
  if (cached && (Date.now() - cached.ts < POSTER_CACHE_TTL)) {
    return cached.val;
  }

  let poster = '';
  let backdrop = '';

  if (tmdbService && tmdbService.hasApiKey()) {
    try {
      const res = await tmdbService.searchMovies(cleanTitle, 1);
      const hit = (res?.movies || []).find((m) => m.poster_url && !m.poster_url.includes('unsplash.com'));
      if (hit?.poster_url) poster = normalizePosterUrl(hit.poster_url);
      if (hit?.backdrop_url && !hit.backdrop_url.includes('unsplash.com')) {
        backdrop = hit.backdrop_url.replace(/\/original\//i, '/w1280/');
      }
    } catch { }
  }

  if (!poster) {
    try {
      const imdbData = await httpRequest(
        `https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(cleanTitle)}.json`,
        { isJson: true, timeout: 4200, retries: 0 }
      );
      const list = Array.isArray(imdbData?.d) ? imdbData.d : [];
      const candidates = list.filter((x) => x?.i?.imageUrl && (!x.qid || /movie|tvSeries|tvMiniSeries|tvMovie|short/i.test(x.qid)));
      let best = year ? candidates.find((x) => String(x.y || '') === String(year)) : null;
      if (!best) best = candidates[0];
      if (best?.i?.imageUrl) {
        poster = best.i.imageUrl.replace(/\._V1_.*\.jpg$/i, '._V1_SX500.jpg');
        if (!backdrop) {
          backdrop = best.i.imageUrl.replace(/\._V1_.*\.jpg$/i, '._V1_SX1000.jpg');
        }
      }
    } catch { }
  }

  if (!poster && mediaType === 'tv') {
    try {
      const tv = await httpRequest(
        `https://api.tvmaze.com/singlesearch/shows?q=${encodeURIComponent(cleanTitle)}`,
        { isJson: true, timeout: 4000, retries: 0 }
      );
      if (tv?.image?.original || tv?.image?.medium) {
        poster = tv.image.medium || tv.image.original;
        if (!backdrop) backdrop = tv.image.original || poster;
      }
    } catch { }
  }

  if (!poster) {
    try {
      const it = await httpRequest(
        `https://itunes.apple.com/search?term=${encodeURIComponent(cleanTitle)}&media=movie&limit=3`,
        { isJson: true, timeout: 4000, retries: 0 }
      );
      const art = it?.results?.[0]?.artworkUrl100;
      if (art) {
        poster = art.replace(/100x100bb/i, '600x900bb');
        if (!backdrop) backdrop = art.replace(/100x100bb/i, '1200x1200bb');
      }
    } catch { }
  }

  if (!backdrop && poster) {
    backdrop = toBackdropUrl(poster);
  }

  const out = { poster, backdrop };
  if (poster || backdrop) {
    _POSTER_CACHE.set(cacheKey, { ts: Date.now(), val: out });
  }
  return out;
}

async function lookupOfficialPoster(opts = {}) {
  const art = await lookupOfficialArtwork(opts);
  return art.poster || '';
}

async function enrichMissingPosters(items, maxLookups = 10) {
  if (!Array.isArray(items) || items.length === 0) return items;
  const missing = items.filter((r) => r && !r.poster).slice(0, maxLookups);
  if (missing.length > 0) {
    await Promise.allSettled(
      missing.map(async (item) => {
        const art = await lookupOfficialArtwork({
          title: item.title || item.full_title,
          year: item.year,
          mediaType: item.media_type
        });
        if (art.poster) {
          item.poster = art.poster;
          item.image = art.poster;
          item.backdrop = art.backdrop || toBackdropUrl(art.poster);
        }
      })
    );
  }
  return items;
}

function formatMediaItem(raw, currentDomain) {
  const name = decodeHtmlEntities(raw.name || raw.title || raw.post_title || 'Untitled');

  let slug = String(raw.slug || raw.url || raw.permalink || '');
  if (slug) {
    try {
      const parsedSlug = new url.URL(slug, currentDomain);
      // Preserve search intent if ping featured item links to /search.html?q=...
      if (parsedSlug.pathname.includes('search.html') && parsedSlug.searchParams.get('q')) {
        slug = `search:${parsedSlug.searchParams.get('q')}`;
      } else {
        slug = `${currentDomain}/${parsedSlug.pathname.replace(/^\/|\/$/g, '')}/`;
      }
    } catch {
      slug = `${currentDomain}/${slug.replace(/^\/|\/$/g, '')}/`;
    }
  }

  const titleMatch = name.match(/^(.*?)\s*\((\d{4})\)/);
  const displayTitle = titleMatch ? titleMatch[1].trim() : name.split('[')[0].trim();

  let year = raw.year;
  if (!year) {
    const ym = name.match(/\b(19\d\d|20\d\d)\b/);
    year = ym ? parseInt(ym[1], 10) : null;
  }

  const caption = String(raw.caption || (Array.isArray(raw.category) ? raw.category.join(' • ') : '') || '');
  const lowerName = name.toLowerCase();
  const catsLower = Array.isArray(raw.category) ? raw.category.join(' ').toLowerCase() : '';
  const isShow = lowerName.includes('season') || caption.toLowerCase().includes('s0') || lowerName.includes('series') || lowerName.includes('episodes') || catsLower.includes('web-series') || catsLower.includes('tv-shows');

  const qualities = [];
  ['4K', '2160p', '1080p', '720p', '480p', 'WEB-DL', 'BluRay', 'HDR', 'HEVC', '10Bit', 'DS4K', 'HDTC'].forEach(q => {
    if (lowerName.includes(q.toLowerCase())) qualities.push(q);
  });

  const audio = [];
  [
    'Hindi', 'English', 'Korean', 'Japanese', 'Spanish', 'French', 'Turkish',
    'Chinese', 'Tamil', 'Telugu', 'Malayalam', 'Kannada', 'Punjabi', 'Bengali',
    'Marathi', 'Gujarati', 'Urdu', 'Dual Audio', 'Multi Audio'
  ].forEach(lang => {
    if (lowerName.includes(lang.toLowerCase())) audio.push(lang);
  });

  const poster = normalizePosterUrl(raw.image || raw.poster || raw.post_thumbnail || '', currentDomain);
  const backdrop = poster ? toBackdropUrl(poster, currentDomain) : '';

  return {
    title: displayTitle,
    full_title: name,
    slug,
    detail_url: slug,
    image: poster,
    poster,
    backdrop,
    year,
    caption,
    media_type: isShow ? 'tv' : 'movie',
    qualities: qualities.length > 0 ? qualities : ['1080p', '720p', '480p'],
    audio: audio.length > 0 ? audio : ['Global / Multi Audio']
  };
}

async function queryPingora(params, activeDom) {
  const u = new url.URL(PINGORA_SEARCH_URL);
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') {
      u.searchParams.set(k, String(v));
    }
  });

  const data = await httpRequest(u.href, {
    isJson: true,
    timeout: 8000,
    headers: {
      'User-Agent': DEFAULT_HEADERS['User-Agent'],
      'Accept': 'application/json',
      'Origin': activeDom,
      'Referer': `${activeDom}/`
    }
  });

  if (!data || !Array.isArray(data.hits)) return [];
  return data.hits
    .map(hit => hit.document)
    .filter(doc => doc && doc.post_title)
    .map(doc => formatMediaItem(doc, activeDom));
}

function parseCategoryOrSearchHtml(html, activeDom) {
  if (!html) return [];
  const results = [];
  const cardRegex = /<li[^>]*class=["'][^"']*thumb[^"']*["'][^>]*>([\s\S]*?)<\/li>/gi;
  let cardMatch;

  while ((cardMatch = cardRegex.exec(html)) !== null) {
    const card = cardMatch[1];
    const linkMatch = card.match(/<a[^>]+href=["']([^"']+)["']/i);
    if (!linkMatch) continue;

    let itemLink = linkMatch[1].trim();
    if (!itemLink || itemLink === '#' || itemLink.startsWith('javascript:')) continue;
    try {
      itemLink = new url.URL(itemLink, activeDom).href;
    } catch {
      continue;
    }

    if (/\/category\/|\/genre\/|\/tag\/|disclaimer|how-to|dmca|privacy|search\.html/i.test(itemLink)) continue;

    let titleRaw = '';
    const pMatch = card.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    if (pMatch) {
      titleRaw = pMatch[1].replace(/<[^>]+>/g, '').trim();
    }
    if (!titleRaw) {
      const ariaMatch = card.match(/aria-label=["']([^"']+)["']/i);
      if (ariaMatch) titleRaw = ariaMatch[1];
    }
    if (!titleRaw) {
      const altMatch = card.match(/alt=["']([^"']+)["']/i);
      if (altMatch) titleRaw = altMatch[1];
    }
    if (!titleRaw) continue;

    let imgUrl = '';
    const imgTags = card.match(/<img\b[^>]*>/gi) || [];
    for (const tag of imgTags) {
      imgUrl = extractImgUrlsFromTag(tag, activeDom, true);
      if (imgUrl) break;
    }

    results.push(formatMediaItem({ name: titleRaw, image: imgUrl, slug: itemLink }, activeDom));
  }

  return results;
}

async function getTrending(limit = 20) {
  const ping = await fetchPingData();
  const rawTrending = ping.tr || [];
  const dom = await getActiveDomain();
  const list = rawTrending.map(item => formatMediaItem(item, dom)).slice(0, limit);
  return await enrichMissingPosters(list, 8);
}

async function getFeatured(limit = 30) {
  const ping = await fetchPingData();
  const rawFeatured = ping.fb || [];
  const dom = await getActiveDomain();
  const list = rawFeatured.map(item => formatMediaItem(item, dom)).slice(0, limit);
  return await enrichMissingPosters(list, 10);
}

async function search(query, page = 1) {
  if (!query || !query.trim()) return [];

  const cleanQ = query.trim();
  const cacheKey = `search_${cleanQ.toLowerCase()}_${page}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const activeDom = await getActiveDomain();

  // 1. Primary: Official HDHub4u Pingora Fast JSON Search
  let results = await queryPingora({
    q: cleanQ,
    query_by: 'post_title,category,stars,director,imdb_id',
    query_by_weights: '4,2,2,2,4',
    sort_by: 'sort_by_date:desc',
    limit: 24,
    per_page: 24,
    highlight_fields: 'none',
    use_cache: 'true',
    page
  }, activeDom);

  // 2. Fallback: Retry stripped title when query includes 4K / quality keywords (e.g. "Dune 4K" -> "Dune")
  if (results.length === 0) {
    const strippedQ = cleanQ
      .replace(/\b(?:4k|uhd|ds4k|2160p|1080p|720p|480p|web-?dl|bluray|hdr|movies?|hd|full)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (strippedQ && strippedQ.toLowerCase() !== cleanQ.toLowerCase()) {
      results = await queryPingora({
        q: strippedQ,
        query_by: 'post_title,category,stars,director,imdb_id',
        query_by_weights: '4,2,2,2,4',
        sort_by: 'sort_by_date:desc',
        limit: 24,
        per_page: 24,
        highlight_fields: 'none',
        use_cache: 'true',
        page
      }, activeDom);
    }
  }

  // 3. Fallback: Direct HTML search if Pingora returned empty
  if (results.length === 0) {
    const encodedQ = encodeURIComponent(cleanQ);
    const searchUrl = page > 1
      ? `${activeDom}/page/${page}/?s=${encodedQ}`
      : `${activeDom}/?s=${encodedQ}`;
    const html = await httpRequest(searchUrl, { timeout: 9000 });
    results = parseCategoryOrSearchHtml(html, activeDom);
  }

  // 4. Fallback: Search cached trending & featured feeds
  if (results.length === 0) {
    try {
      const ping = await fetchPingData();
      const allItems = [...(ping.tr || []), ...(ping.fb || [])];
      const qLower = cleanQ.toLowerCase();
      allItems.forEach(item => {
        const n = String(item.name || item.title || '').toLowerCase();
        if (n.includes(qLower)) {
          results.push(formatMediaItem(item, activeDom));
        }
      });
    } catch { }
  }

  // 5. Enrich any missing posters cleanly using official poster lookup (IMDb/TMDB/TVMaze)
  const missingPosterItems = results.filter(r => !r.poster).slice(0, 10);
  if (missingPosterItems.length > 0) {
    await Promise.allSettled(
      missingPosterItems.map(async (item) => {
        const resolved = await lookupOfficialPoster({
          title: item.title || item.full_title,
          year: item.year,
          mediaType: item.media_type
        });
        if (resolved) {
          item.poster = resolved;
          item.image = resolved;
        }
      })
    );
  }

  if (results.length > 0) {
    cacheSet(cacheKey, results);
  }
  return results;
}

async function getCategory(category = 'web-series', page = 1) {
  const cleanCat = (category || 'web-series').trim().toLowerCase();
  const cacheKey = `category_${cleanCat}_${page}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const activeDom = await getActiveDomain();

  // Map UI categories to exact Pingora facet filter names (Worldwide + OTT + Genres)
  const pingoraFacetMap = {
    'web-series': 'WEB-Series',
    'series': 'WEB-Series',
    'shows': 'TV-Shows',
    'tv': 'TV-Shows',
    'bollywood': 'BollyWood',
    'hindi': 'BollyWood',
    'hollywood': 'HollyWood',
    'dual-audio': 'Dual Audio',
    'hindi-dubbed': 'Hindi Dubbed',
    'south': 'South Hindi Movies',
    'south-hindi': 'South Hindi Movies',
    'punjabi': 'Punjabi',
    'gujarati': 'Gujarati',
    'marathi': 'Marathi',
    'netflix': 'Netflix',
    'amazon-prime': 'Amazon Prime Video',
    'prime': 'Amazon Prime Video',
    'hotstar': 'JioHotstar',
    'jiohotstar': 'JioHotstar',
    'zee5': 'ZEE5',
    'sonyliv': 'SonyLIV',
    'apple-tv': 'Apple TV+',
    'disney': 'Disney+',
    'hbo': 'HBO Max',
    '4k': 'TRUE WEB-DL',
    'bluray': 'BluRay',
    'hd-movies': 'HD Movies',
    'action': 'Action',
    'adventure': 'Adventure',
    'animation': 'Animated',
    'animated': 'Animated',
    'anime': 'Animated',
    'biography': 'Biography',
    'comedy': 'Comedy',
    'crime': 'Crime',
    'documentary': 'Documentary',
    'drama': 'Drama',
    'family': 'Family',
    'fantasy': 'Fantasy',
    'history': 'History',
    'horror': 'Horror',
    'music': 'Music',
    'mystery': 'Mystery',
    'romance': 'Romance',
    'scifi': 'Sci-Fi',
    'sci-fi': 'Sci-Fi',
    'science fiction': 'Sci-Fi',
    'sport': 'Sport',
    'thriller': 'Thriller',
    'war': 'War',
    'top_rated': 'HD Movies',
    'recommended': 'Dual Audio'
  };

  // Compound Pingora filters for worldwide regions & OTT series
  const compoundQueries = {
    'worldwide': { q: '*', query_by: 'post_title', filter_by: 'category:=`Dual Audio` || category:=`HollyWood` || category:=`Hindi Dubbed`' },
    'netflix-series': { q: '*', query_by: 'category', filter_by: 'category:=`Netflix` && category:=`WEB-Series`' },
    'prime-series': { q: '*', query_by: 'category', filter_by: 'category:=`Amazon Prime Video` && category:=`WEB-Series`' },
    'kdrama': { q: 'Korean', query_by: 'post_title,category', filter_by: 'category:=`WEB-Series`' },
    'anime-series': { q: '*', query_by: 'post_title,category', filter_by: 'category:=`Animated` && category:=`WEB-Series`' },
    'hindi-series': { q: 'Hindi', query_by: 'post_title,category', filter_by: 'category:=`WEB-Series`' },
    'english-series': { q: 'English', query_by: 'post_title,category', filter_by: 'category:=`WEB-Series`' }
  };

  // Worldwide language/region keyword queries sorted newest first
  const keywordCatQueries = {
    'korean': 'Korean',
    'japanese': 'Japanese',
    'spanish': 'Spanish',
    'french': 'French',
    'turkish': 'Turkish',
    'chinese': 'Chinese',
    'tamil': 'Tamil',
    'telugu': 'Telugu',
    'malayalam': 'Malayalam',
    'kannada': 'Kannada',
    'english': 'English',
    'urdu': 'Urdu'
  };

  let results = [];
  const facet = pingoraFacetMap[cleanCat];
  const compound = compoundQueries[cleanCat];
  const kwQuery = keywordCatQueries[cleanCat];

  // 1. Primary: Query Pingora for fast, complete worldwide category listings
  if (cleanCat === 'all' || cleanCat === 'popular') {
    results = await queryPingora({
      q: '*',
      query_by: 'post_title',
      sort_by: 'sort_by_date:desc',
      per_page: 24,
      page
    }, activeDom);
  } else if (compound) {
    results = await queryPingora({
      q: compound.q,
      query_by: compound.query_by,
      filter_by: compound.filter_by,
      sort_by: 'sort_by_date:desc',
      per_page: 24,
      page
    }, activeDom);
    if (results.length === 0 && cleanCat === 'kdrama') {
      results = await queryPingora({ q: 'Korean Season', query_by: 'post_title,category', sort_by: 'sort_by_date:desc', per_page: 24, page }, activeDom);
    }
  } else if (kwQuery) {
    results = await queryPingora({
      q: kwQuery,
      query_by: 'post_title,category',
      sort_by: 'sort_by_date:desc',
      per_page: 24,
      page
    }, activeDom);
  } else if (facet) {
    results = await queryPingora({
      q: '*',
      query_by: 'category',
      filter_by: `category:=\`${facet}\``,
      sort_by: 'sort_by_date:desc',
      per_page: 24,
      page
    }, activeDom);
  }

  // 2. Site HTML scrape fallback/enrichment for classic category paths
  if (results.length === 0) {
    const htmlCatMap = {
      'web-series': 'category/web-series',
      'series': 'category/web-series',
      'tv': 'category/web-series',
      'shows': 'category/web-series',
      'bollywood': 'category/bollywood-movies',
      'hindi': 'category/bollywood-movies',
      'hollywood': 'category/hollywood-movies',
      'dual-audio': 'category/hollywood-movies',
      'south': 'category/south-hindi-movies',
      'south-hindi': 'category/south-hindi-movies'
    };

    const catPath = htmlCatMap[cleanCat];
    const fetchUrl = catPath
      ? (page <= 1 ? `${activeDom}/${catPath}/` : `${activeDom}/${catPath}/page/${page}/`)
      : (page <= 1 ? `${activeDom}/` : `${activeDom}/page/${page}/`);

    const html = await httpRequest(fetchUrl, { timeout: 10000 });
    results = parseCategoryOrSearchHtml(html, activeDom);
  }

  // 3. Final fallback: search Pingora by keyword or filter ping trending/featured
  if (results.length === 0 && cleanCat !== 'all') {
    results = await search(cleanCat.replace(/-/g, ' '), page);
  }

  await enrichMissingPosters(results, 8);

  if (results.length > 0) {
    cacheSet(cacheKey, results);
  }
  return results;
}

function normalizeDetailTarget(slugOrUrl, activeDom) {
  let raw = String(slugOrUrl || '').trim();
  if (!raw) return { isSearch: false, url: '' };

  if (raw.startsWith('search:')) {
    return { isSearch: true, query: raw.slice(7).trim() };
  }

  if (raw.includes('search.html')) {
    try {
      const parsed = new url.URL(raw, activeDom);
      const q = parsed.searchParams.get('q') || parsed.searchParams.get('s');
      if (q) return { isSearch: true, query: q };
    } catch { }
    return { isSearch: true, query: '' };
  }

  if (raw.startsWith('/movie/')) {
    return { isSearch: true, query: raw.replace(/^\/movie\//, '').replace(/-/g, ' ').trim() };
  }

  // Non-URL DB slug without slash (e.g. "chronos-rift" or UUID) -> search by title/words
  if (!raw.startsWith('http') && !raw.includes('/')) {
    return { isSearch: true, query: raw.replace(/-/g, ' ').trim() };
  }

  try {
    if (raw.startsWith('http')) {
      const parsed = new url.URL(raw);
      return { isSearch: false, url: `${activeDom}/${parsed.pathname.replace(/^\/|\/$/g, '')}/` };
    }
    return { isSearch: false, url: `${activeDom}/${raw.replace(/^\/|\/$/g, '')}/` };
  } catch {
    return { isSearch: false, url: `${activeDom}/${raw.replace(/^\/|\/$/g, '')}/` };
  }
}

async function getDetails(slugOrUrl, fallbackTitle = '', options = {}) {
  if (!slugOrUrl && !fallbackTitle) return null;

  const activeDom = await getActiveDomain();
  const normalized = normalizeDetailTarget(slugOrUrl, activeDom);

  if (normalized.isSearch || !normalized.url) {
    const queryToUse = fallbackTitle || normalized.query;
    if (queryToUse) {
      const matches = await search(queryToUse);
      if (matches && matches.length > 0) {
        const directMatch = matches.find(m => m.slug && !m.slug.startsWith('search:')) || matches[0];
        if (directMatch && directMatch.slug && !directMatch.slug.startsWith('search:')) {
          return getDetails(directMatch.slug, fallbackTitle, options);
        }
      }
    }
    return null;
  }

  const itemUrl = normalized.url;
  const cacheKey = `details_${itemUrl}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const html = await httpRequest(itemUrl, {
    timeout: options.fast ? 9500 : 12000,
    retries: 1
  });
  if (!html) {
    const slugQuery = fallbackTitle || slugOrUrl.replace(/^https?:\/\/[^\/]+\//, '').replace(/-/g, ' ').replace(/^\/|\/$/g, '');
    if (slugQuery) {
      const searchRes = await search(slugQuery);
      if (searchRes && searchRes.length > 0) {
        const topUrl = searchRes[0].detail_url || searchRes[0].slug;
        if (topUrl && !topUrl.startsWith('search:') && topUrl !== itemUrl) {
          return getDetails(topUrl, fallbackTitle, options);
        }
      }
    }
    return null;
  }

  const titleMatch = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  let fullTitle = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/<[^>]+>/g, ' ')) : '';
  if (!fullTitle) {
    const metaTitle = html.match(/<title>([\s\S]*?)<\/title>/i);
    fullTitle = metaTitle ? decodeHtmlEntities(metaTitle[1].split('– HDHub4u')[0].replace(/<[^>]+>/g, ' ')) : 'Movie Stream';
  }

  const titleClean = fullTitle.split('[')[0].trim();
  const yearMatch = fullTitle.match(/\b(19\d\d|20\d\d)\b/);
  const year = yearMatch ? parseInt(yearMatch[1], 10) : null;

  let imdbRating = 'N/A';
  let imdbUrl = '';
  const imdbMatch = html.match(/<a[^>]+href=["'](https?:\/\/(?:www\.)?imdb\.com\/title\/tt\d+\/?)["'][^>]*>([\s\S]*?)<\/a>/i);
  if (imdbMatch) {
    imdbUrl = imdbMatch[1];
    const rNum = imdbMatch[2].match(/([\d\.]+)\s*\/\s*10/);
    if (rNum) imdbRating = rNum[1];
  }

  let trailerUrl = '';
  const ytMatch = html.match(/(?:youtube\.com\/embed\/|youtu\.be\/)([a-zA-Z0-9_\-]+)/i);
  if (ytMatch) {
    trailerUrl = `https://www.youtube.com/embed/${ytMatch[1]}`;
  }

  // Extract og:image / twitter:image meta tag first (avoids header nav icons like nav-4k.png)
  const ogMatch = html.match(/<meta[^>]+(?:property=["']og:image["']|name=["']twitter:image["'])[^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property=["']og:image["']|name=["']twitter:image["'])/i);
  const metaPoster = ogMatch ? normalizePosterUrl(ogMatch[1], activeDom) : '';

  // Prefer post body content when scanning <img> tags
  const articleMatch = html.match(/<(?:main|article)[\s\S]*$/i)
    || html.match(/<div[^>]+class=["'][^"']*entry-content[^"']*["'][\s\S]*$/i);
  const scanHtml = articleMatch ? articleMatch[0] : html;

  const imgTagRegex = /<img\b[^>]*>/gi;
  let imgMatch;
  let poster = '';
  const screenshots = [];
  while ((imgMatch = imgTagRegex.exec(scanHtml)) !== null) {
    const tag = imgMatch[0];
    const cleanPosterUrl = extractImgUrlsFromTag(tag, activeDom, true);
    if (cleanPosterUrl) {
      if (!poster) {
        poster = cleanPosterUrl;
        continue;
      }
      // Upgrade poster if previous candidate was non-TMDB and this one is official TMDB/IMDb artwork
      if (/image\.tmdb\.org|m\.media-amazon\.com/i.test(cleanPosterUrl) && !/image\.tmdb\.org|m\.media-amazon\.com/i.test(poster)) {
        screenshots.push(poster);
        poster = cleanPosterUrl;
        continue;
      }
    }
    const shotUrl = extractImgUrlsFromTag(tag, activeDom, false);
    if (shotUrl && shotUrl !== poster && screenshots.length < 6 && !screenshots.includes(shotUrl)) {
      screenshots.push(shotUrl);
    }
  }

  if (!poster && metaPoster) {
    poster = metaPoster;
  } else if (metaPoster && !/image\.tmdb\.org|m\.media-amazon\.com/i.test(poster) && /image\.tmdb\.org|m\.media-amazon\.com/i.test(metaPoster)) {
    poster = metaPoster;
  }

  const isSeriesGuess = /season|series|episode/i.test(fullTitle);
  if (!poster && !options.skipPosterLookup) {
    poster = await lookupOfficialPoster({
      title: titleClean || fallbackTitle,
      year,
      mediaType: isSeriesGuess ? 'tv' : 'movie'
    });
  }

  let storyline = '';
  const storyMatch = html.match(/Storyline:?([\s\S]*?)(?:<h[1-6]|Screenshots|Download|<hr|$)/i);
  if (storyMatch) {
    storyline = decodeHtmlEntities(storyMatch[1].replace(/<[^>]+>/g, ' '));
  }

  const downloadLinks = [];
  const streamPlayers = [];
  const activeNetloc = new url.URL(activeDom).hostname.toLowerCase();

  const linkRegex = /<a[^>]+href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let aMatch;

  while ((aMatch = linkRegex.exec(html)) !== null) {
    const href = aMatch[1];
    const cleanText = decodeHtmlEntities(aMatch[2].replace(/<[^>]+>/g, ' '));
    if (!cleanText) continue;

    let parsedHref;
    let linkHost = '';
    try {
      parsedHref = new url.URL(href);
      linkHost = parsedHref.hostname.toLowerCase();
    } catch { continue; }

    const lowerHref = href.toLowerCase();
    const lowerText = cleanText.toLowerCase();

    // Ignore bare homepage banners like https://hdplay4u.tv (no video path, hash, or query)
    const isBareHomepage = (!parsedHref.pathname || parsedHref.pathname === '/') && !parsedHref.hash && !parsedHref.search;

    // Stream players
    if (
      !isBareHomepage &&
      (
        /watch|player|stream/i.test(lowerText) ||
        /hdstream4u|hubstream|turboembed|turbovio|vidhide|play4u|playdrive|vidaraa|oafsuwb/i.test(lowerHref)
      )
    ) {
      const isPrimary = /hdstream4u|play4u|playdrive/i.test(lowerHref) || /^watch$/i.test(lowerText);
      let playerName = 'Stream Server';
      if (/play4u|playdrive/i.test(lowerHref)) playerName = 'Play4u (Primary)';
      else if (/vidaraa|oafsuwb/i.test(lowerHref)) playerName = 'Vidaraa (Mirror)';
      else if (/hubstream|turboembed|turbovio/i.test(lowerHref)) playerName = 'HubStream (Server 2)';
      else if (/hdstream4u/i.test(lowerHref) || isPrimary) playerName = 'HDStream4u (Primary)';

      let embedUrl = href;
      if (href.includes('hdstream4u.com/file/')) {
        embedUrl = href.replace('/file/', '/embed/');
      }

      if (!streamPlayers.some(sp => sp.file_url === href)) {
        streamPlayers.push({
          name: playerName,
          label: cleanText,
          file_url: href,
          embed_url: embedUrl
        });
      }
      continue;
    }

    // Ignore internal site links
    if (linkHost === activeNetloc || /hdhub4u|hdforu|imdb\.com|youtube\.com|t\.me/i.test(linkHost)) continue;

    let isDl = false;
    let quality = 'Unknown';
    let size = '';

    ['4K', '2160p', '1080p', '720p', '480p'].forEach(q => {
      if (lowerText.includes(q.toLowerCase()) || lowerHref.includes(q.toLowerCase())) {
        quality = q;
        isDl = true;
      }
    });

    const sizeMatch = cleanText.match(/\[([\d\.]+\s*(?:GB|MB))\]/i);
    if (sizeMatch) {
      size = sizeMatch[1];
      isDl = true;
    }

    if (/hubdrive|hubcloud|hubcdn|gdtot|drive|file|gofile|buzz|download/i.test(lowerHref) || isDl) {
      let provider = 'HubDrive';
      if (/hubcloud/i.test(lowerHref)) provider = 'HubCloud';
      else if (/hubcdn/i.test(lowerHref)) provider = 'HubCDN';
      else if (/gdtot/i.test(lowerHref)) provider = 'GDToT';
      else if (/gofile/i.test(lowerHref)) provider = 'GoFile';
      else if (/drive\.google/i.test(lowerHref)) provider = 'Google Drive';

      if (!downloadLinks.some(dl => dl.url === href)) {
        downloadLinks.push({
          label: cleanText,
          quality,
          size,
          url: href,
          provider
        });
      }
    }
  }

  const isSeries = /season|series|episode/i.test(fullTitle);

  if (isSeries && streamPlayers.length > 1) {
    // Keep clean labels while avoiding labeling Player 2 of a movie as Episode
    streamPlayers.forEach((sp, idx) => {
      sp.episode = idx + 1;
      if (!/player/i.test(sp.label)) {
        sp.name = `Episode ${idx + 1}`;
      }
    });
  }

  const details = {
    title: titleClean,
    full_title: fullTitle,
    year,
    rating: imdbRating,
    imdb_url: imdbUrl,
    trailer_url: trailerUrl,
    media_type: isSeries ? 'tv' : 'movie',
    slug: itemUrl,
    poster,
    screenshots,
    storyline,
    stream_players: streamPlayers,
    download_links: downloadLinks,
    total_downloads: downloadLinks.length,
    total_players: streamPlayers.length
  };

  if (poster || !options.skipPosterLookup) {
    cacheSet(cacheKey, details);
  }
  return details;
}

function unpackDeanEdwards(packedJs) {
  const match = packedJs.match(/eval\(function\(p,a,c,k,e,d\)\{[\s\S]*?\}\('([\s\S]*?)',(\d+),(\d+),'([\s\S]*?)'\.split\('\|'\)/);
  if (!match) return '';

  const p = match[1];
  const a = parseInt(match[2], 10);
  const k = match[4].split('|');

  const chars = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  function decodeBase(num, base) {
    if (num === 0) return chars[0];
    let res = '';
    while (num > 0) {
      res = chars[num % base] + res;
      num = Math.floor(num / base);
    }
    return res;
  }

  const lookup = {};
  k.forEach((token, idx) => {
    const key = decodeBase(idx, a);
    if (token) lookup[key] = token;
  });

  return p.replace(/\b\w+\b/g, w => lookup[w] || w);
}

const HUBSTREAM_LEGACY_KEY = Buffer.from('kiemtienmua911ca');
const HUBSTREAM_LEGACY_IV = Buffer.from('1234567890oiuytr');

function decryptLegacyHubstream(hexStr) {
  try {
    const decipher = crypto.createDecipheriv('aes-128-cbc', HUBSTREAM_LEGACY_KEY, HUBSTREAM_LEGACY_IV);
    let dec = decipher.update(Buffer.from(hexStr.trim(), 'hex'));
    dec = Buffer.concat([dec, decipher.final()]);
    return JSON.parse(dec.toString('utf8'));
  } catch {
    return null;
  }
}

// TurboEmbed / Turbovio AES-128-CBC key & IV generator
function buildTurboEmbedCipherParams(hostname) {
  const keyChars = ['𝕊', '𝔼', '𝕮', '𝚁', '𝔼', '𝚃', '𝓚', '𝓔', '𝓨', '𝟙', '𝟚', '𝟛'];
  const saltChars = ['🔐', '🗝️', '🔑', '🚪', '🛡️', '⚡'];

  let keyHex = '';
  keyChars.forEach(ch => { keyHex += ch.codePointAt(0).toString(16); });
  keyHex += Math.floor(Date.now() / 864e5).toString(16);
  keyHex = keyHex.slice(0, 32).padEnd(32, '0');

  let ivHex = '';
  saltChars.forEach(ch => { ivHex += ch.codePointAt(0).toString(16); });
  if (hostname) {
    ivHex += Buffer.from(hostname, 'utf8').toString('hex');
  }
  ivHex = ivHex.length > 32 ? ivHex.slice(0, 32) : ivHex.padEnd(32, '0');

  return {
    key: Buffer.from(keyHex, 'hex'),
    iv: Buffer.from(ivHex, 'hex')
  };
}

async function resolveTurboEmbedUrl(embedUrl, { fast = false } = {}) {
  try {
    const parsed = new url.URL(embedUrl);
    const slug = parsed.pathname.split('/').filter(Boolean).pop();
    if (!slug) return null;

    const { key, iv } = buildTurboEmbedCipherParams(parsed.hostname);
    const cipher = crypto.createCipheriv('aes-128-cbc', key, iv);
    const encryptedSlug = cipher.update(slug, 'utf8', 'hex') + cipher.final('hex');

    const trackingUrl = `${parsed.origin}/api/stream/tracking?c=${encryptedSlug}`;
    const resp = await httpRequest(trackingUrl, {
      returnHeaders: true,
      timeout: fast ? 5200 : 8500,
      retries: 0,
      headers: {
        'User-Agent': DEFAULT_HEADERS['User-Agent'],
        'Accept': 'application/json, text/plain, */*',
        'Referer': embedUrl,
        'Origin': parsed.origin
      }
    });

    if (!resp || !resp.headers) return null;
    const encryptedPayload = resp.headers['x-tracking'];
    if (!encryptedPayload) return null;

    const decipher = crypto.createDecipheriv('aes-128-cbc', key, iv);
    const plain = decipher.update(encryptedPayload.trim(), 'hex', 'utf8') + decipher.final('utf8');
    const json = JSON.parse(plain);

    const streamObj = json.stream || {};
    const m3u8Url = streamObj.hls || streamObj.tiktok || '';
    if (!m3u8Url) return null;

    return {
      m3u8: m3u8Url,
      referer: `${parsed.origin}/`,
      title: ''
    };
  } catch {
    return null;
  }
}

async function extractHubstreamM3u8(targetUrl, { fast = false } = {}) {
  // If direct turboembed/turbovio URL
  if (/turboembed|turbovio/i.test(targetUrl)) {
    return resolveTurboEmbedUrl(targetUrl, { fast });
  }

  let videoId = '';
  if (targetUrl.includes('#')) {
    videoId = targetUrl.split('#').pop().split('&')[0].trim();
  } else if (/\/(?:v|e|file|d)\//.test(targetUrl)) {
    videoId = targetUrl.split('/').pop().split('?')[0].trim();
  } else {
    try {
      const u = new url.URL(targetUrl);
      videoId = u.searchParams.get('id') || u.searchParams.get('file1') || '';
    } catch { }
  }
  if (!videoId) return null;

  // 1. Current HubStream API: /api/public/resolve?file1=<id> -> turboembed/turbovio
  const resolveJson = await httpRequest(`https://hubstream.art/api/public/resolve?file1=${encodeURIComponent(videoId)}`, {
    isJson: true,
    timeout: fast ? 4800 : 7000,
    retries: 0,
    headers: {
      'User-Agent': DEFAULT_HEADERS['User-Agent'],
      'Accept': 'application/json',
      'Referer': `https://hubstream.art/#${videoId}`,
      'Origin': 'https://hubstream.art'
    }
  });

  if (resolveJson && resolveJson.ok && (resolveJson.url || resolveJson.link2)) {
    const turboResult = await resolveTurboEmbedUrl(resolveJson.url || resolveJson.link2, { fast });
    if (turboResult && turboResult.m3u8) {
      return turboResult;
    }
  }

  // 2. Legacy HubStream fallback API: /api/v1/video?id=<id>
  const hexData = await httpRequest(`https://hubstream.art/api/v1/video?id=${encodeURIComponent(videoId)}`, {
    timeout: fast ? 4000 : 6000,
    retries: 0,
    headers: {
      'User-Agent': DEFAULT_HEADERS['User-Agent'],
      'Accept': '*/*',
      'Referer': `https://hubstream.art/#${videoId}`,
      'Origin': 'https://hubstream.art'
    }
  });

  if (hexData && hexData.length >= 32) {
    const dec = decryptLegacyHubstream(hexData);
    if (dec) {
      const m3u8 = dec.cfNative || dec.source || '';
      if (m3u8) {
        return { m3u8, referer: 'https://hubstream.art/', title: dec.title || '' };
      }
    }
  }

  return null;
}

function unsealPlay4uValue(enc, sealKey) {
  if (!enc || typeof enc !== 'string') return '';
  if (!enc.startsWith('pa!~') || !sealKey) return enc;
  const b64 = enc.slice(4).replace(/-/g, '+').replace(/_/g, '/');
  const buf = Buffer.from(b64, 'base64');
  let out = '';
  for (let i = 0; i < buf.length; i++) {
    out += String.fromCharCode(buf[i] ^ sealKey.charCodeAt(i % sealKey.length));
  }
  return out;
}

function extractPlay4uFromHtml(html, targetUrl) {
  if (!html) return null;
  try {
    const parsed = new url.URL(targetUrl);
    const sealMatch = html.match(/window\.__PA_SEAL_KEY__\s*=\s*"([^"]+)"/);
    const playMatch = html.match(/window\.__PA_PLAY__\s*=\s*(\{[\s\S]*?\});\s*(?:window\.|<\/script>)/);
    if (!playMatch) return null;

    const sealKey = sealMatch ? sealMatch[1] : '';
    const playJson = JSON.parse(playMatch[1]);
    const list = Array.isArray(playJson.streams) ? playJson.streams : [];
    for (const s of list) {
      let m3u8 = unsealPlay4uValue(s.m3u8_url || '', sealKey);
      if (m3u8) {
        if (m3u8.startsWith('/')) m3u8 = `${parsed.origin}${m3u8}`;
        if (m3u8.startsWith('http')) {
          return {
            m3u8,
            referer: `${parsed.origin}/`,
            title: (playJson.movie && playJson.movie.title) || ''
          };
        }
      }
    }
  } catch { }
  return null;
}

async function extractPlay4uM3u8(targetUrl, activeDom, { fast = false } = {}) {
  try {
    const resp = await httpRequest(targetUrl, {
      returnHeaders: true,
      headers: {
        'User-Agent': DEFAULT_HEADERS['User-Agent'],
        'Referer': `${activeDom || FALLBACK_SITE_DOMAIN}/`
      },
      timeout: fast ? 5800 : 9000,
      retries: 0
    });
    if (!resp || !resp.body) return null;
    return extractPlay4uFromHtml(resp.body, resp.finalUrl || targetUrl);
  } catch { }
  return null;
}

async function extractVidaraaM3u8(embedUrl, { fast = false } = {}) {
  try {
    const parsed = new url.URL(embedUrl);
    const filecode = parsed.pathname.split('/').filter(Boolean).pop();
    if (!filecode) return null;

    const queryPost = async (origin) => {
      const resp = await httpRequest(`${origin}/api/stream`, {
        method: 'POST',
        isJson: true,
        body: { filecode, device: 'web', codecs: ['h264'] },
        timeout: fast ? 5200 : 8500,
        retries: 0,
        headers: {
          'User-Agent': DEFAULT_HEADERS['User-Agent'],
          'Accept': 'application/json',
          'Referer': `${origin}/e/${filecode}`,
          'Origin': origin
        }
      });
      if (resp && resp.streaming_url && String(resp.streaming_url).startsWith('http')) {
        return {
          m3u8: resp.streaming_url,
          referer: `${origin}/`,
          title: resp.title || ''
        };
      }
      return null;
    };

    const primaryResult = await queryPost(parsed.origin);
    if (primaryResult) return primaryResult;

    // Fallback to MIRROR_ORIGIN declared in embed HTML (e.g., oafsuwb.com)
    const html = await httpRequest(embedUrl, { timeout: fast ? 4500 : 7000, retries: 0 });
    const mirrorMatch = (html || '').match(/MIRROR_ORIGIN\s*=\s*['"](https?:\/\/[^'"]+)['"]/i);
    if (mirrorMatch && mirrorMatch[1] !== parsed.origin) {
      return await queryPost(mirrorMatch[1]);
    }
  } catch { }
  return null;
}

function decodeGadgetWebToken(token) {
  try {
    const b1 = Buffer.from(token, 'base64').toString('utf8');
    const b2 = Buffer.from(b1, 'base64').toString('utf8');
    const rot13 = b2.replace(/[a-zA-Z]/g, (c) =>
      String.fromCharCode((c <= 'Z' ? 90 : 122) >= (c.charCodeAt(0) + 13) ? c.charCodeAt(0) + 13 : c.charCodeAt(0) - 13)
    );
    const b3 = Buffer.from(rot13, 'base64').toString('utf8');
    const json = JSON.parse(b3);
    if (json && json.o) {
      const decodedUrl = Buffer.from(json.o, 'base64').toString('utf8').trim();
      if (decodedUrl.startsWith('http')) return decodedUrl;
    }
  } catch { }
  return '';
}

async function resolveGadgetWebUrl(wrappedUrl, { fast = false } = {}) {
  try {
    const html = await httpRequest(wrappedUrl, { timeout: fast ? 5200 : 8500, retries: 0 });
    if (!html) return '';
    const m = html.match(/s\(['"]o['"]\s*,\s*['"]([^'"]+)['"]/);
    if (m && m[1]) {
      return decodeGadgetWebToken(m[1]);
    }
  } catch { }
  return '';
}

async function extractMulticloudLinks(watchUrl, { fast = false } = {}) {
  try {
    const html = await httpRequest(watchUrl, { timeout: fast ? 5200 : 8500, retries: 0 });
    if (!html) return null;
    const m1 = html.match(/(?:const|var|let)\s+streamSrc1\s*=\s*["']([^"']+)["']/);
    const m2 = html.match(/(?:const|var|let)\s+streamSrc2\s*=\s*["']([^"']+)["']/);
    const candidates = [m1 && m1[1], m2 && m2[1]].filter(Boolean);
    if (!candidates.length) return null;
    const checks = await Promise.all(candidates.map(async (candidate) => {
      const probe = await httpRequest(candidate, {
        returnHeaders: true,
        timeout: fast ? 3200 : 4500,
        retries: 0,
        fresh: true,
        headers: {
          'User-Agent': DEFAULT_HEADERS['User-Agent'],
          'Referer': watchUrl,
          'Range': 'bytes=0-1023'
        }
      });
      return (probe && probe.status >= 200 && probe.status < 300)
        ? { m3u8: candidate, referer: `${new url.URL(watchUrl).origin}/`, streamType: 'mp4' }
        : null;
    }));
    const hit = checks.find(Boolean);
    if (hit) return hit;
  } catch { }
  return null;
}

function extractHdstream4uFromHtml(scanTarget, origin) {
  const unpacked = unpackDeanEdwards(scanTarget);
  const body = unpacked || scanTarget;

  const linksMatch = body.match(/var\s+links\s*=\s*(\{[\s\S]*?\})\s*;/i);
  if (linksMatch) {
    try {
      const linksObj = JSON.parse(linksMatch[1]);
      const normUrl = (raw) => {
        if (!raw || typeof raw !== 'string') return '';
        return raw.startsWith('/') ? `${origin}${raw}` : raw;
      };
      const hls2 = normUrl(linksObj.hls2);
      const hls3 = normUrl(linksObj.hls3);
      const hls4 = normUrl(linksObj.hls4);
      const chosen = hls2 || hls3 || hls4 || '';
      const backup = (hls2 && hls3 && hls3 !== hls2) ? hls3 : '';
      if (chosen) {
        return { m3u8: chosen, backupM3u8: backup, referer: `${origin}/` };
      }
    } catch { }
  }

  const m3u8Matches = body.match(/https?:\/\/[^\s"'<>]+(?:\.m3u8|master\.txt)[^\s"'<>]*/gi);
  if (m3u8Matches && m3u8Matches.length > 0) {
    return { m3u8: m3u8Matches[0], referer: `${origin}/` };
  }

  return null;
}

async function extractHdstream4uM3u8(embedUrl, fileUrl, { fast = false } = {}) {
  const targetUrl = embedUrl.includes('/embed/') ? embedUrl : fileUrl.replace('/file/', '/embed/');
  const embedOrigin = new url.URL(targetUrl).origin;

  const resp = await httpRequest(targetUrl, {
    returnHeaders: true,
    headers: {
      'User-Agent': DEFAULT_HEADERS['User-Agent'],
      'Referer': fileUrl || `${embedOrigin}/`
    },
    timeout: fast ? 5200 : 9000,
    retries: 0
  });

  if (!resp || !resp.body) return null;
  const finalUrl = resp.finalUrl || targetUrl;
  const finalOrigin = new url.URL(finalUrl).origin;

  // Handle 302 redirects from hdstream4u to TurboEmbed / HubStream / Play4u / Vidaraa
  if (/turboembed|turbovio|hubstream/i.test(finalUrl)) {
    return await extractHubstreamM3u8(finalUrl, { fast });
  }
  if (/vidaraa|oafsuwb/i.test(finalUrl)) {
    return await extractVidaraaM3u8(finalUrl, { fast });
  }
  if (/play4u|playdrive/i.test(finalUrl) || resp.body.includes('__PA_PLAY__')) {
    return extractPlay4uFromHtml(resp.body, finalUrl);
  }

  return extractHdstream4uFromHtml(resp.body, finalOrigin);
}

async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let idx = 0;

  async function worker() {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await fn(items[current], current);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

async function resolvePlayerStream(embedUrl, fileUrl, activeDom, { fast = false } = {}) {
  let target = embedUrl || fileUrl;
  if (!target) return null;

  // Unwrap GadgetWeb / GreenMotors ?id= wrappers (e.g., "WATCH Online" links)
  if (/greenmotors|gadgetsweb|techyboy/i.test(target) || /[?&]id=[A-Za-z0-9+/=]{24,}/i.test(target)) {
    const unwrapped = await resolveGadgetWebUrl(target, { fast });
    if (unwrapped) target = unwrapped;
  }

  if (/play4u|playdrive/i.test(target)) {
    return await extractPlay4uM3u8(target, activeDom, { fast });
  }
  if (/vidaraa|oafsuwb/i.test(target)) {
    return await extractVidaraaM3u8(target, { fast });
  }
  if (/multicloudlinks/i.test(target)) {
    return await extractMulticloudLinks(target, { fast });
  }
  if (/hubstream|turboembed|turbovio/i.test(target) || target.includes('#')) {
    return await extractHubstreamM3u8(target, { fast });
  }
  if (/hdstream4u/i.test(target)) {
    return await extractHdstream4uM3u8(target, fileUrl, { fast });
  }

  // Generic HTML fallback for aliased/mirrored player domains
  try {
    const resp = await httpRequest(target, { returnHeaders: true, timeout: fast ? 5200 : 8500, retries: 0 });
    if (!resp || !resp.body) return null;
    const finalUrl = resp.finalUrl || target;
    const origin = new url.URL(finalUrl).origin;
    if (/vidaraa|oafsuwb/i.test(finalUrl)) return await extractVidaraaM3u8(finalUrl, { fast });
    if (/turboembed|turbovio|hubstream/i.test(finalUrl)) return await extractHubstreamM3u8(finalUrl, { fast });
    if (/multicloudlinks/i.test(finalUrl)) return await extractMulticloudLinks(finalUrl, { fast });
    if (resp.body.includes('__PA_PLAY__')) return extractPlay4uFromHtml(resp.body, finalUrl);
    const hs4u = extractHdstream4uFromHtml(resp.body, origin);
    if (hs4u) return hs4u;
  } catch { }
  return null;
}

function classifyCdnTier(streamUrl, name = '') {
  const lowerUrl = String(streamUrl || '').toLowerCase();
  if (!/acek-cdn\.com|dramiyos-cdn\.com/i.test(lowerUrl) && !name.includes('HDStream4u')) {
    return 3; // Prefer HubStream / TurboEmbed / Play4u / Vidaraa CDNs
  }
  if (/dramiyos-cdn\.com/i.test(lowerUrl) || /\/hls3\//i.test(lowerUrl)) {
    return 2; // Alternate CDN / HLS3 mirror
  }
  if (/m5qqjwpatpzb\.acek-cdn\.com/i.test(lowerUrl)) {
    return 0; // Known throttled edge node — fallback only
  }
  if (/acek-cdn\.com/i.test(lowerUrl)) {
    return 1;
  }
  return 2;
}

async function verifyHlsCandidate(streamUrl, referer = '', streamType = 'hls', name = '') {
  const tier = classifyCdnTier(streamUrl, name);
  const isS8Edge = /^https?:\/\/s8\./i.test(streamUrl || '');
  if (!streamUrl) return { healthy: false, variantHealthy: false, segHealthy: false, adaptive: false, isS8Edge, tier: -1, latency: 99999 };
  if (streamType === 'mp4') return { healthy: true, variantHealthy: true, segHealthy: true, adaptive: true, isS8Edge: false, tier: 2, latency: 100 };

  const headers = Object.assign(
    { 'User-Agent': DEFAULT_HEADERS['User-Agent'], 'Accept': '*/*' },
    referer ? { 'Referer': referer } : {}
  );
  const t0 = Date.now();
  try {
    let masterText = '';
    if (typeof fetch === 'function') {
      const r = await fetch(streamUrl, { headers, signal: AbortSignal.timeout(3600) });
      if (!r.ok) return { healthy: false, variantHealthy: false, segHealthy: false, adaptive: false, isS8Edge, tier, latency: Date.now() - t0 };
      masterText = await r.text();
    } else {
      masterText = await httpRequest(streamUrl, { timeout: 3600, retries: 0, fresh: true, headers }) || '';
    }
    if (!masterText.includes('#EXTM3U')) {
      return { healthy: false, variantHealthy: false, segHealthy: false, adaptive: false, isS8Edge, tier, latency: Date.now() - t0 };
    }

    // Parse variants sorted lowest-bandwidth first so startup variant responds fast & edge warms up
    const lines = masterText.split(/\r?\n/);
    const variants = [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].startsWith('#EXT-X-STREAM-INF')) {
        const nextLine = (lines[i + 1] || '').trim();
        if (nextLine && !nextLine.startsWith('#')) {
          const bwMatch = lines[i].match(/BANDWIDTH=(\d+)/i);
          variants.push({
            bw: bwMatch ? parseInt(bwMatch[1], 10) : 9999999,
            url: new url.URL(nextLine, streamUrl).href
          });
        }
      }
    }

    const adaptive = variants.length >= 2;
    let variantHealthy = false;
    let firstSegUrl = '';
    if (variants.length > 0) {
      variants.sort((a, b) => a.bw - b.bw);
      try {
        let vText = '';
        if (typeof fetch === 'function') {
          const vr = await fetch(variants[0].url, { headers, signal: AbortSignal.timeout(3200) });
          if (vr.ok) vText = await vr.text();
        } else {
          vText = await httpRequest(variants[0].url, { timeout: 3200, retries: 0, fresh: true, headers }) || '';
        }
        if (vText.includes('#EXTM3U')) {
          variantHealthy = true;
          const segRel = vText.split(/\r?\n/).find(l => l.trim() && !l.startsWith('#'));
          if (segRel) firstSegUrl = new url.URL(segRel.trim(), variants[0].url).href;
        }
      } catch {
        variantHealthy = false;
      }
    } else {
      const segRel = lines.find(l => l.trim() && !l.startsWith('#'));
      if (segRel) {
        variantHealthy = true;
        firstSegUrl = new url.URL(segRel.trim(), streamUrl).href;
      }
    }

    // Verify first media segment actually delivers bytes so broken/stalled edge CDNs never rank #1
    let segHealthy = false;
    if (variantHealthy && firstSegUrl && typeof fetch === 'function') {
      const segCtrl = new AbortController();
      const segTimer = setTimeout(() => { try { segCtrl.abort(); } catch { } }, 3200);
      try {
        const sr = await fetch(firstSegUrl, { headers, signal: segCtrl.signal });
        if (sr.ok && sr.body) {
          const reader = sr.body.getReader();
          const { value } = await reader.read();
          if (value && value.byteLength > 0) {
            segHealthy = true;
          }
          try { await reader.cancel(); } catch { }
        }
      } catch {
        segHealthy = false;
      } finally {
        clearTimeout(segTimer);
      }
    }

    return { healthy: true, variantHealthy, segHealthy, adaptive, isS8Edge, tier, latency: Date.now() - t0 };
  } catch {
    return { healthy: false, variantHealthy: false, segHealthy: false, adaptive: false, isS8Edge, tier, latency: Date.now() - t0 };
  }
}

async function getStreams(slugOrUrl, fallbackTitle = '') {
  const cacheKey = `streams_${slugOrUrl || fallbackTitle}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const details = await getDetails(slugOrUrl, fallbackTitle, { fast: true, skipPosterLookup: true });
  if (!details) {
    return null;
  }

  const players = details.stream_players || [];
  const activeDom = players.some(p => /play4u|playdrive/i.test(p.embed_url || p.file_url || ''))
    ? await getActiveDomain()
    : FALLBACK_SITE_DOMAIN;

  const orderedPlayers = details.media_type === 'tv'
    ? players
    : [...players].sort((a, b) => {
        const rank = (p) => {
          const u = `${p.embed_url || ''} ${p.file_url || ''}`.toLowerCase();
          if (/play4u|playdrive/i.test(u)) return 4;
          if (/hubstream|turboembed|turbovio/i.test(u)) return 3;
          if (/vidaraa|oafsuwb/i.test(u)) return 2;
          if (/hdstream4u/i.test(u)) return 1;
          return 0;
        };
        return rank(b) - rank(a);
      });

  const isTvSeries = details.media_type === 'tv';

  const buildPlayerEntries = (p, idx, info) => {
    const fileUrl = p.file_url || '';
    const embedUrl = p.embed_url || '';
    let m3u8Url = '';
    let backupM3u8 = '';
    let referer = '';
    let streamType = 'hls';
    let resolvedTitle = p.label || (players.length > 1 ? `Episode ${idx + 1}` : 'Primary Player');

    if (info && info.m3u8) {
      m3u8Url = info.m3u8;
      backupM3u8 = info.backupM3u8 || '';
      referer = info.referer || '';
      streamType = info.streamType || 'hls';
      if (info.title) {
        const epMatch = info.title.match(/\b(S\d+E\d+|EP-?\d+)\b/i);
        if (epMatch) resolvedTitle = epMatch[1].toUpperCase();
        else resolvedTitle = info.title;
      }
    }

    let serverName = p.name || 'Stream Player';
    if (players.length > 1 && isTvSeries) {
      serverName = `Episode ${idx + 1} (${resolvedTitle})`;
    } else if (players.length > 1) {
      serverName = p.label || `Server ${idx + 1}`;
    }

    const mkProxy = (u) => u
      ? `/api/proxy?url=${encodeURIComponent(u)}${referer ? '&ref=' + encodeURIComponent(referer) : ''}`
      : '';

    const entries = [{
      name: serverName,
      episode: isTvSeries ? idx + 1 : null,
      embed_url: embedUrl,
      direct_m3u8: m3u8Url,
      proxy_m3u8: mkProxy(m3u8Url),
      referer,
      stream_type: streamType,
      file_page: fileUrl,
      has_direct_stream: Boolean(m3u8Url)
    }];

    // For movies, also expose HDStream4u's HLS3 alternate CDN mirror for automatic fast failover
    if (backupM3u8 && !isTvSeries) {
      entries.push({
        name: `${serverName} (Fast Mirror)`,
        episode: null,
        embed_url: embedUrl,
        direct_m3u8: backupM3u8,
        proxy_m3u8: mkProxy(backupM3u8),
        referer,
        stream_type: 'hls',
        file_page: fileUrl,
        has_direct_stream: true
      });
    }

    return entries;
  };

  let resolvedServers = [];

  if (isTvSeries) {
    // TV episodes: resolve concurrently in batches of 6 with fast per-embed deadlines
    const rawResolved = await mapWithConcurrency(orderedPlayers, 6, async (p, idx) => {
      let info = null;
      try {
        info = await resolvePlayerStream(p.embed_url || '', p.file_url || '', activeDom, { fast: true });
      } catch { }
      return buildPlayerEntries(p, idx, info);
    });
    resolvedServers = rawResolved.flat();
  } else if (orderedPlayers.length > 0) {
    // Movies: race all embeds concurrently + inline-verify master & lowest variant; return quickly once a verified CDN wins
    resolvedServers = await new Promise((resolveRace) => {
      const buckets = new Array(orderedPlayers.length).fill(null);
      let completedPlayers = 0;
      let settled = false;
      let graceTimer = null;

      const finishRace = () => {
        if (settled) return;
        settled = true;
        if (graceTimer) { clearTimeout(graceTimer); graceTimer = null; }
        resolveRace(buckets.filter(Boolean).flat());
      };

      const checkReady = () => {
        if (settled) return;
        const flat = buckets.filter(Boolean).flat();
        // Prefer an adaptive non-s8 CDN before early-ending the race so HubStream/Play4u aren't cut off by single-1080p s8
        const hasBestAdaptive = flat.some(
          s => s._health && s._health.healthy && s._health.variantHealthy && s._health.segHealthy && s._health.adaptive && !s._health.isS8Edge
        );
        if (completedPlayers >= orderedPlayers.length) {
          finishRace();
          return;
        }
        if (hasBestAdaptive && !graceTimer) {
          graceTimer = setTimeout(finishRace, 900);
        }
      };

      orderedPlayers.forEach(async (p, idx) => {
        let entries = [];
        try {
          const info = await resolvePlayerStream(p.embed_url || '', p.file_url || '', activeDom, { fast: true });
          entries = buildPlayerEntries(p, idx, info);
          await Promise.all(entries.map(async (s) => {
            s._health = await verifyHlsCandidate(s.direct_m3u8, s.referer, s.stream_type, s.name);
          }));
        } catch {
          entries = buildPlayerEntries(p, idx, null);
        } finally {
          buckets[idx] = entries;
          completedPlayers += 1;
          checkReady();
        }
      });
    });
  }

  // If no embed link yielded a stream, check hdplay4u.tv/watch/<imdbId> fallback when IMDb ID is known
  if (resolvedServers.every(s => !s.direct_m3u8) && details.imdb_url) {
    const imdbMatch = String(details.imdb_url).match(/tt\d+/i);
    if (imdbMatch) {
      const imdbWatchUrl = `https://hdplay4u.tv/watch/${imdbMatch[0]}`;
      const p4uFallback = await extractPlay4uM3u8(imdbWatchUrl, activeDom, { fast: true });
      if (p4uFallback && p4uFallback.m3u8) {
        const fbRef = p4uFallback.referer || 'https://hdplay4u.tv/';
        const fbEntry = {
          name: 'HDPlay4u (IMDb Direct)',
          episode: null,
          embed_url: imdbWatchUrl,
          direct_m3u8: p4uFallback.m3u8,
          proxy_m3u8: `/api/proxy?url=${encodeURIComponent(p4uFallback.m3u8)}&ref=${encodeURIComponent(fbRef)}`,
          referer: fbRef,
          stream_type: 'hls',
          file_page: imdbWatchUrl,
          has_direct_stream: true
        };
        if (!isTvSeries) {
          fbEntry._health = await verifyHlsCandidate(fbEntry.direct_m3u8, fbEntry.referer, 'hls', fbEntry.name);
        }
        resolvedServers.push(fbEntry);
      }
    }
  }

  // Rank verified, adaptive non-s8 lowest-latency CDNs first for single movies
  if (!isTvSeries && resolvedServers.some(s => s.direct_m3u8)) {
    const scored = resolvedServers.map((s, origIdx) => {
      const h = s._health || { healthy: false, variantHealthy: false, segHealthy: false, adaptive: false, isS8Edge: false, tier: classifyCdnTier(s.direct_m3u8, s.name), latency: 99999 };
      return {
        s,
        origIdx,
        segHealthy: Boolean(h.segHealthy),
        variantHealthy: Boolean(h.variantHealthy),
        healthy: Boolean(h.healthy),
        adaptivePreferred: Boolean(h.adaptive && !h.isS8Edge),
        notS8: !h.isS8Edge,
        tier: h.tier,
        latency: h.latency
      };
    });

    scored.sort((a, b) => {
      if (a.segHealthy !== b.segHealthy) return a.segHealthy ? -1 : 1;
      if (a.variantHealthy !== b.variantHealthy) return a.variantHealthy ? -1 : 1;
      if (a.healthy !== b.healthy) return a.healthy ? -1 : 1;
      if (!a.s.direct_m3u8 && b.s.direct_m3u8) return 1;
      if (a.s.direct_m3u8 && !b.s.direct_m3u8) return -1;
      if (a.adaptivePreferred !== b.adaptivePreferred) return a.adaptivePreferred ? -1 : 1;
      if (a.notS8 !== b.notS8) return a.notS8 ? -1 : 1;
      if (a.tier !== b.tier) return b.tier - a.tier;
      return a.latency - b.latency;
    });

    resolvedServers = scored.map(x => x.s);
  }

  // Strip internal health metadata before returning or caching
  let validStreams = resolvedServers
    .filter(s => s.direct_m3u8)
    .map(({ _health, ...clean }) => clean);

  // Strict Single-Server Policy:
  // - For Movies: return ONLY the single healthiest verified direct HDHub4u stream (no multi-server list)
  // - For Web Series: deduplicate so each episode maps to ONLY 1 verified direct stream
  let finalServers = [];
  if (details.media_type === 'tv') {
    const seenEpisodes = new Set();
    validStreams.forEach((srv, idx) => {
      const epKey = String(srv.episode || srv.name || idx + 1);
      if (!seenEpisodes.has(epKey)) {
        seenEpisodes.add(epKey);
        finalServers.push({
          ...srv,
          name: srv.name || `Episode ${idx + 1}`
        });
      }
    });
  } else if (validStreams.length > 0) {
    finalServers = [{
      ...validStreams[0],
      name: 'HDHub4u Server'
    }];
  }

  const primaryM3u8 = finalServers.length > 0 ? finalServers[0].direct_m3u8 : '';
  const primaryProxyM3u8 = finalServers.length > 0 ? finalServers[0].proxy_m3u8 : '';
  const primaryReferer = finalServers.length > 0 ? finalServers[0].referer : '';
  const backupServer = details.media_type !== 'tv' && validStreams.length > 1 ? validStreams[1] : null;
  const backupProxyM3u8 = backupServer ? backupServer.proxy_m3u8 : '';
  const backupM3u8 = backupServer ? backupServer.direct_m3u8 : '';
  const primaryEmbed = finalServers[0]?.embed_url || resolvedServers[0]?.embed_url || '';

  const result = {
    status: 'success',
    source: 'HDHub4u',
    media_type: details.media_type,
    title: details.title,
    full_title: details.full_title,
    year: details.year,
    rating: details.rating,
    trailer_url: details.trailer_url,
    poster: details.poster,
    backdrop: toBackdropUrl(details.poster),
    primary_embed: primaryEmbed,
    primary_m3u8: primaryM3u8,
    primary_proxy_m3u8: primaryProxyM3u8,
    primary_referer: primaryReferer,
    backup_m3u8: backupM3u8,
    backup_proxy_m3u8: backupProxyM3u8,
    servers: finalServers,
    download_links: details.download_links || []
  };

  if (finalServers.length > 0) {
    cacheSet(cacheKey, result);
  }
  return result;
}

module.exports = {
  fetchPingData,
  getActiveDomain,
  getNotifications,
  getTrending,
  getFeatured,
  getCategory,
  search,
  getDetails,
  getStreams,
  normalizePosterUrl,
  toBackdropUrl,
  isInvalidPosterUrl,
  cleanMovieTitleForLookup,
  lookupOfficialPoster,
  lookupOfficialArtwork
};

if (require.main === module) {
  const args = process.argv.slice(2);
  const cmd = (args[0] || '').toLowerCase();

  (async () => {
    if (cmd === 'ping') {
      const p = await fetchPingData();
      const dom = await getActiveDomain();
      console.log(`Active Domain: ${dom}`);
      console.log(`Telegram:      ${_DOMAIN_CACHE.telegram}`);
      console.log(`Trending:      ${p.tr?.length || 0} items`);
    } else if (cmd === 'trending') {
      const items = await getTrending();
      console.log(`Found ${items.length} trending items:`);
      items.forEach((it, i) => console.log(`${i + 1}. [${it.year || '----'}] ${it.title} (${it.slug})`));
    } else if (cmd === 'search') {
      const q = args[1];
      if (!q) { console.log('Query required'); process.exit(1); }
      const results = await search(q);
      console.log(`Search results for "${q}":`, results.slice(0, 5));
    } else if (cmd === 'details') {
      const res = await getDetails(args[1]);
      console.log(JSON.stringify(res, null, 2));
    } else if (cmd === 'stream') {
      const res = await getStreams(args[1]);
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log('Usage: node hdhub4u_scraper.js [ping|trending|featured|search|details|stream]');
    }
  })();
}
