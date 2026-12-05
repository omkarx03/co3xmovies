require('dotenv').config();
const express = require('express');
const path = require('path');
const cookieParser = require('cookie-parser');
const cors = require('cors');

const db = require('./db/database');
const { seedDatabase } = require('./db/seed_data');
const { authenticateToken } = require('./middleware/auth');

// Initialize database with premium seeds
seedDatabase(db);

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
app.use(authenticateToken);

// Static assets
app.use(express.static(path.join(__dirname, 'public')));

// API Routes
app.use('/api/auth', require('./routes/auth'));
app.use('/api/wealth', require('./routes/wealth'));
app.use('/api/movies', require('./routes/movies'));
app.use('/api/watchlist', require('./routes/watchlist'));
app.use('/api/history', require('./routes/history'));
app.use('/api/downloads', require('./routes/downloads'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/stream', require('./routes/stream'));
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
  server = app.listen(PORT, () => {
    console.log(`=======================================================`);
    console.log(`✨ CINESTREAM LUXE — Master Streaming Platform Active`);
    console.log(`🎬 Local URL:   http://localhost:${PORT}`);
    console.log(`🌐 Network:     http://127.0.0.1:${PORT}`);
    console.log(`👤 Admin:       admin@cinestream.com (Admin@123)`);
    console.log(`👥 Demo User:   user@cinestream.com (User@123)`);
    console.log(`=======================================================`);
  });
}

module.exports = app;
module.exports.app = app;
module.exports.server = server;
