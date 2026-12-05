const express = require('express');
const router = express.Router();
const https = require('https');
const http = require('http');
const path = require('path');
const fs = require('fs');
const { URL } = require('url');
const db = require('../db/database');

// GET /api/stream/subtitles/:id - Return WebVTT subtitle track
router.get('/subtitles/:id', (req, res) => {
  const movie = db.getMovieById(req.params.id);
  const title = movie ? movie.title : 'Movie';

  res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
  res.setHeader('Access-Control-Allow-Origin', '*');

  const vtt = `WEBVTT - ${title} (English Closed Captions)

1
00:00:02.000 --> 00:00:06.500
[Cinematic Orchestra Playing]

2
00:00:07.000 --> 00:00:11.200
CINESTREAM LUXE PRESENTS

3
00:00:12.500 --> 00:00:18.000
${title.toUpperCase()}

4
00:00:19.000 --> 00:00:24.000
- Are all systems calibrated for full power?
- Everything is green. Commencing sequence now.

5
00:00:25.500 --> 00:00:30.000
- Keep your eyes on the horizon.
- Whatever happens... don't look back.

6
00:00:32.000 --> 00:00:38.000
[Thrilling Synthesizer Crescendo]

7
00:00:40.000 --> 00:00:46.000
- There's no turning back from this horizon.
- Then let's make history.
`;

  return res.send(vtt);
});

// GET /api/stream/file/:filename - HTTP 206 Range Request Video Streaming
// Streams licensed video files directly from local storage with instant scrubbing
router.get('/file/:filename', (req, res) => {
  const filename = req.params.filename;
  // Prevent directory traversal
  const safeFilename = path.basename(filename);
  const filePath = path.join(__dirname, '..', 'public', 'uploads', 'videos', safeFilename);

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ success: false, error: 'Video file not found in storage.' });
  }

  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const range = req.headers.range;

  if (range) {
    // Parse Range header e.g. "bytes=32324-" or "bytes=0-1000"
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;

    if (start >= fileSize) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`);
      return res.end();
    }

    const chunksize = (end - start) + 1;
    const file = fs.createReadStream(filePath, { start, end });

    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${fileSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunksize,
      'Content-Type': 'video/mp4',
      'Access-Control-Allow-Origin': '*'
    });

    file.pipe(res);
  } else {
    // Non-range request: stream full file
    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': 'video/mp4',
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*'
    });

    fs.createReadStream(filePath).pipe(res);
  }
});

// GET /api/stream/proxy - Streaming video proxy with Range requests (HTTP 206) for external URLs
router.get('/proxy', (req, res) => {
  const videoUrl = req.query.url;
  if (!videoUrl) {
    return res.status(400).send('Video URL is required.');
  }

  try {
    const parsed = new URL(videoUrl);
    const client = parsed.protocol === 'https:' ? https : http;

    const headers = { ...req.headers };
    delete headers['host'];
    delete headers['cookie'];

    const proxyReq = client.request(parsed, {
      method: req.method,
      headers
    }, (proxyRes) => {
      // Forward status and headers
      res.writeHead(proxyRes.statusCode, proxyRes.headers);
      proxyRes.pipe(res);
    });

    proxyReq.on('error', (err) => {
      console.error('Video proxy stream error:', err.message);
      if (!res.headersSent) {
        res.status(502).send('Error streaming media.');
      }
    });

    req.pipe(proxyReq);
  } catch (err) {
    return res.status(400).send('Invalid video URL');
  }
});

module.exports = router;
