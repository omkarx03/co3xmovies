const express = require('express');
const router = express.Router();
const https = require('https');
const http = require('http');
const path = require('path');
const fs = require('fs');
const url = require('url');
const db = require('../db/database');
const { requireAuth } = require('../middleware/auth');

// High-performance agent pool for download chunks
const httpsAgent = new https.Agent({ keepAlive: true, maxSockets: 50, timeout: 60000, rejectUnauthorized: false });
const httpAgent = new http.Agent({ keepAlive: true, maxSockets: 50, timeout: 60000 });

// Helper: Stream local video file with Range requests
function streamLocalFile(filePath, req, res) {
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;

    if (start >= fileSize) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`);
      return res.end();
    }

    const chunksize = (end - start) + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunksize,
      'Content-Type': 'video/mp4',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges'
    });

    if (req.method === 'HEAD') return res.end();

    const file = fs.createReadStream(filePath, { start, end });
    file.pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': 'video/mp4',
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges'
    });

    if (req.method === 'HEAD') return res.end();

    fs.createReadStream(filePath).pipe(res);
  }
}

// Helper: Proxy Range Stream for external or CDN URLs
function proxyRangeStream(targetUrl, req, res) {
  try {
    const parsed = new url.URL(targetUrl);
    const isHttps = parsed.protocol === 'https:';
    const client = isHttps ? https : http;
    const agent = isHttps ? httpsAgent : httpAgent;

    const headers = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Accept': '*/*',
      'Connection': 'keep-alive'
    };

    if (req.headers.range) {
      headers['Range'] = req.headers.range;
    }

    let ref = req.query.ref || '';
    if (!ref && /hubstream|harmonynest/i.test(targetUrl)) {
      ref = 'https://hubstream.art/';
    } else if (!ref && /hdstream4u/i.test(targetUrl)) {
      ref = 'https://hdstream4u.com/';
    }
    if (ref) {
      headers['Referer'] = ref;
      headers['Origin'] = ref.replace(/\/+$/, '');
    }

    const proxyReq = client.request({
      hostname: parsed.hostname,
      port: parsed.port || (isHttps ? 443 : 80),
      path: parsed.pathname + parsed.search,
      method: req.method,
      headers,
      agent,
      rejectUnauthorized: false,
      timeout: 30000
    }, (proxyRes) => {
      const responseHeaders = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
        'Access-Control-Allow-Headers': 'Range, Content-Type, Accept',
        'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
        'Accept-Ranges': 'bytes'
      };

      if (proxyRes.headers['content-range']) responseHeaders['Content-Range'] = proxyRes.headers['content-range'];
      if (proxyRes.headers['content-length']) responseHeaders['Content-Length'] = proxyRes.headers['content-length'];
      if (proxyRes.headers['content-type']) responseHeaders['Content-Type'] = proxyRes.headers['content-type'];

      res.writeHead(proxyRes.statusCode, responseHeaders);

      if (req.method === 'HEAD') {
        return res.end();
      }

      proxyRes.pipe(res);
    });

    proxyReq.on('error', (err) => {
      if (!res.headersSent) {
        res.status(502).json({ success: false, error: 'Download stream gateway error', message: err.message });
      }
    });

    proxyReq.on('timeout', () => {
      proxyReq.destroy();
      if (!res.headersSent) {
        res.status(504).json({ success: false, error: 'Download stream timeout' });
      }
    });

    proxyReq.end();
  } catch (err) {
    if (!res.headersSent) {
      res.status(400).json({ success: false, error: 'Invalid URL format', message: err.message });
    }
  }
}

// 1. Direct file download redirect endpoint (backward compatible)
router.get('/file/:movieId', (req, res) => {
  try {
    const movie = db.getMovieById(req.params.movieId);
    if (!movie) {
      return res.status(404).json({ success: false, error: 'Movie not found.' });
    }

    const safeTitle = (movie.title || 'Movie').replace(/[^a-zA-Z0-9_\- ]/g, '');
    res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}.mp4"`);
    res.setHeader('Content-Type', 'video/mp4');

    return res.redirect(movie.video_url);
  } catch (err) {
    console.error('Error initiating file download:', err);
    return res.status(500).json({ success: false, error: 'Failed to initiate download.' });
  }
});

// 2. High-Speed Range-Resumable Stream Endpoint for Private In-App Download Manager
router.all('/stream', (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  let targetUrl = req.query.url;
  const movieId = req.query.movieId;

  // Case A: Local Database Movie with local video file
  if (movieId) {
    const movie = db.getMovieById(movieId);
    if (movie) {
      if (movie.video_url && movie.video_url.startsWith('/api/stream/file/')) {
        const filename = path.basename(movie.video_url);
        const filePath = path.join(__dirname, '..', 'public', 'uploads', 'videos', filename);
        if (fs.existsSync(filePath)) {
          return streamLocalFile(filePath, req, res);
        }
      }
      if (!targetUrl && movie.video_url) {
        targetUrl = movie.video_url;
      }
    }
  }

  // Check if any local video files exist in storage as fallback
  const videosDir = path.join(__dirname, '..', 'public', 'uploads', 'videos');
  if (fs.existsSync(videosDir)) {
    const files = fs.readdirSync(videosDir).filter(f => f.endsWith('.mp4'));
    if (files.length > 0 && (!targetUrl || movieId === '1')) {
      return streamLocalFile(path.join(videosDir, files[0]), req, res);
    }
  }

  // Case B: External / CDN Video Stream URL
  if (!targetUrl) {
    return res.status(400).json({ success: false, error: 'Missing media URL or movieId' });
  }

  return proxyRangeStream(targetUrl, req, res);
});

// 3. GET /api/downloads/media/:movieId - Media streaming with Range requests
router.all('/media/:movieId', (req, res) => {
  let movie = db.getMovieById(req.params.movieId);
  if (!movie && !isNaN(req.params.movieId)) {
    const idx = parseInt(req.params.movieId, 10) - 1;
    if (idx >= 0 && idx < db.data.movies.length) {
      movie = db.data.movies[idx];
    }
  }
  if (!movie && db.data.movies.length > 0) {
    movie = db.data.movies[0];
  }
  if (!movie) {
    return res.status(404).json({ success: false, error: 'Movie not found' });
  }

  if (movie.video_url && movie.video_url.startsWith('/api/stream/file/')) {
    const filename = path.basename(movie.video_url);
    const filePath = path.join(__dirname, '..', 'public', 'uploads', 'videos', filename);
    if (fs.existsSync(filePath)) {
      return streamLocalFile(filePath, req, res);
    }
  }

  // Check if any local video files exist in storage as fallback
  const videosDir = path.join(__dirname, '..', 'public', 'uploads', 'videos');
  if (fs.existsSync(videosDir)) {
    const files = fs.readdirSync(videosDir).filter(f => f.endsWith('.mp4'));
    if (files.length > 0) {
      return streamLocalFile(path.join(videosDir, files[0]), req, res);
    }
  }

  return proxyRangeStream(movie.video_url, req, res);
});

// Authenticated routes
router.use(requireAuth);

// GET /api/downloads - List user offline downloads
router.get('/', (req, res) => {
  try {
    const downloads = db.getDownloads(req.user.id);
    return res.json({
      success: true,
      count: downloads.length,
      downloads
    });
  } catch (err) {
    console.error('Error fetching downloads:', err);
    return res.status(500).json({ success: false, error: 'Failed to retrieve downloads.' });
  }
});

// POST /api/downloads - Register offline download
router.post('/', (req, res) => {
  try {
    const { movieId, quality, size, status } = req.body;
    if (!movieId) {
      return res.status(400).json({ success: false, error: 'movieId is required.' });
    }

    const movie = db.getMovieById(movieId);
    if (!movie) {
      return res.status(404).json({ success: false, error: 'Movie not found.' });
    }

    const download = db.addDownload(req.user.id, {
      movie_id: movieId,
      quality: quality || '4K Ultra HD',
      size: size || (quality === '4K Ultra HD' ? '2.8 GB' : quality === '1080p Full HD' ? '1.4 GB' : '850 MB'),
      status: status || 'completed'
    });

    return res.status(201).json({
      success: true,
      message: `"${movie.title}" downloaded and ready for offline streaming!`,
      download
    });
  } catch (err) {
    console.error('Error adding download:', err);
    return res.status(500).json({ success: false, error: 'Failed to register download.' });
  }
});

// DELETE /api/downloads/clear/all - Clear all offline downloads for user
router.delete('/clear/all', (req, res) => {
  try {
    const userDownloads = db.getDownloads(req.user.id);
    userDownloads.forEach(d => {
      db.removeDownload(req.user.id, d.id || d.movie_id);
    });
    return res.json({
      success: true,
      message: 'All offline downloads cleared from device.',
      cleared: userDownloads.length
    });
  } catch (err) {
    console.error('Error clearing downloads:', err);
    return res.status(500).json({ success: false, error: 'Failed to clear downloads.' });
  }
});

// DELETE /api/downloads/:id - Remove single offline download
router.delete('/:id', (req, res) => {
  try {
    const removed = db.removeDownload(req.user.id, req.params.id);
    return res.json({
      success: true,
      message: removed ? 'Download deleted from device.' : 'Download not found.',
      removed
    });
  } catch (err) {
    console.error('Error deleting download:', err);
    return res.status(500).json({ success: false, error: 'Failed to remove download.' });
  }
});

module.exports = router;
