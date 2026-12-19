require('dotenv').config();
const express = require('express');
const path = require('path');
const cookieParser = require('cookie-parser');
const cors = require('cors');

const db = require('./db/database');
const { seedDatabase } = require('./db/seed_data');
const { authenticateToken } = require('./middleware/auth');

// Lazily seed JSON database only when DB-backed routes are accessed so streaming/proxy lambdas boot fast
let _dbSeeded = false;
function ensureDbSeeded(req, res, next) {
  if (!_dbSeeded) {
    _dbSeeded = true;
    try {
      seedDatabase(db);
    } catch (err) {
      console.error('[Seed Error]:', err);
    }
  }
  next();
}

const app = express();
const PORT = process.env.PORT || 3000;

// Core Middleware
app.use(cors({
  origin: true,
  credentials: true
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use((req, res, next) => {
  // High-throughput HLS proxy & public catalog endpoints skip auth header parsing/DB lookups
  if (req.path.startsWith('/api/proxy') || req.path === '/api/health') {
    return next();
  }
  return authenticateToken(req, res, next);
});

// Static assets
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders(res, filePath) {
    if (filePath.endsWith('.apk')) {
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', `attachment; filename="${path.basename(filePath)}"`);
    }
  }
}));

// API Routes (scraper routes stay free of cold DB seeding I/O)
app.use('/api/auth', ensureDbSeeded, require('./routes/auth'));
app.use('/api/wealth', ensureDbSeeded, require('./routes/wealth'));
app.use('/api/movies', ensureDbSeeded, require('./routes/movies'));
app.use('/api/watchlist', ensureDbSeeded, require('./routes/watchlist'));
app.use('/api/history', ensureDbSeeded, require('./routes/history'));
app.use('/api/downloads', ensureDbSeeded, require('./routes/downloads'));
app.use('/api/admin', ensureDbSeeded, require('./routes/admin'));
app.use('/api/stream', ensureDbSeeded, require('./routes/stream'));
app.use('/api', require('./routes/scraper'));

// Health check endpoint
app.get('/api/health', (req, res) => {
  res.json({
    status: 'online',
    platform: 'CineStream Luxe',
    timestamp: new Date().toISOString(),
    user: req.user ? { name: req.user.name, role: req.user.role } : null
  });
});

// Single-page application entry point for all front-end routing
app.get('*', (req, res) => {
  if (req.path.startsWith('/api')) {
    return res.status(404).json({ success: false, error: 'API endpoint not found' });
  }
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Global process error resilience for long-running streaming proxy
process.on('uncaughtException', (err) => {
  if (err.code === 'ERR_HTTP_HEADERS_SENT' || err.code === 'ECONNRESET' || err.code === 'EPIPE') {
    console.warn(`[Stream Warning]: Suppressed client stream disconnect: ${err.message}`);
  } else {
    console.error(`[Process Error]: Uncaught Exception:`, err);
  }
});

process.on('unhandledRejection', (reason) => {
  console.warn(`[Stream Warning]: Unhandled Rejection:`, reason);
});

// Start server when run directly (Vercel imports Express `app` without binding a port)
let server = null;
if (!process.env.VERCEL && require.main === module) {
  const host = process.env.HOST || '0.0.0.0';
  server = app.listen(PORT, host, () => {
    const os = require('os');
    const lanUrls = [];
    for (const entries of Object.values(os.networkInterfaces())) {
      for (const info of entries || []) {
        if (info.family === 'IPv4' && !info.internal) {
          lanUrls.push(`http://${info.address}:${PORT}`);
        }
      }
    }
    console.log(`=======================================================`);
    console.log(`✨ CINESTREAM LUXE — Master Streaming Platform Active`);
    console.log(`🎬 Local URL:   http://localhost:${PORT}`);
    console.log(`🌐 Network:     http://127.0.0.1:${PORT}`);
    if (lanUrls.length) {
      console.log(`📱 Phone Wi-Fi: ${lanUrls.join(', ')}`);
    }
    console.log(`👤 Admin:       admin@cinestream.com (Admin@123)`);
    console.log(`👥 Demo User:   user@cinestream.com (User@123)`);
    console.log(`=======================================================`);
  });
}

module.exports = app;
module.exports.app = app;
module.exports.server = server;
