const express = require('express');
const router = express.Router();
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const db = require('../db/database');
const tmdb = require('../services/tmdb');
const { requireAdmin } = require('../middleware/auth');

// All admin routes require admin role
router.use(requireAdmin);

// ====================================================================
// Multer Disk Storage Configuration for Posters, Banners and Videos
// Videos are stored in dedicated file storage, not inside SQL Server.
// ====================================================================

const posterStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(__dirname, '..', 'public', 'uploads', 'posters');
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.jpg';
    const unique = `poster_${Date.now()}_${Math.round(Math.random() * 1E6)}${ext}`;
    cb(null, unique);
  }
});

const bannerStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(__dirname, '..', 'public', 'uploads', 'banners');
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.jpg';
    const unique = `banner_${Date.now()}_${Math.round(Math.random() * 1E6)}${ext}`;
    cb(null, unique);
  }
});

const videoStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = path.join(__dirname, '..', 'public', 'uploads', 'videos');
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.mp4';
    const unique = `video_${Date.now()}_${Math.round(Math.random() * 1E6)}${ext}`;
    cb(null, unique);
  }
});

const uploadPoster = multer({
  storage: posterStorage,
  limits: { fileSize: 15 * 1024 * 1024 } // 15 MB
});

const uploadBanner = multer({
  storage: bannerStorage,
  limits: { fileSize: 25 * 1024 * 1024 } // 25 MB
});

const uploadVideo = multer({
  storage: videoStorage,
  limits: { fileSize: 1024 * 1024 * 1024 } // 1 GB video upload
});

// ====================================================================
// File Upload Endpoints
// ====================================================================

// POST /api/admin/upload/poster
router.post('/upload/poster', uploadPoster.single('poster'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No poster image file provided.' });
    }
    const publicUrl = `/uploads/posters/${req.file.filename}`;
    return res.json({
      success: true,
      message: 'Poster uploaded successfully!',
      url: publicUrl,
      filename: req.file.filename,
      size: req.file.size
    });
  } catch (err) {
    console.error('Poster upload error:', err);
    return res.status(500).json({ success: false, error: 'Failed to upload poster image.' });
  }
});

// POST /api/admin/upload/banner
router.post('/upload/banner', uploadBanner.single('banner'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No banner image file provided.' });
    }
    const publicUrl = `/uploads/banners/${req.file.filename}`;
    return res.json({
      success: true,
      message: 'Banner uploaded successfully!',
      url: publicUrl,
      filename: req.file.filename,
      size: req.file.size
    });
  } catch (err) {
    console.error('Banner upload error:', err);
    return res.status(500).json({ success: false, error: 'Failed to upload banner image.' });
  }
});

// POST /api/admin/upload/video
router.post('/upload/video', uploadVideo.single('video'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'No movie video file provided.' });
    }
    const publicUrl = `/uploads/videos/${req.file.filename}`;
    const streamUrl = `/api/stream/file/${req.file.filename}`;
    return res.json({
      success: true,
      message: 'Licensed video uploaded to file storage successfully!',
      url: publicUrl,
      streamUrl: streamUrl,
      filename: req.file.filename,
      size: req.file.size
    });
  } catch (err) {
    console.error('Video upload error:', err);
    return res.status(500).json({ success: false, error: 'Failed to upload video file.' });
  }
});

// ====================================================================
// TMDB API Key & Auto-Sync Endpoints
// ====================================================================

// GET /api/admin/tmdb/config
router.get('/tmdb/config', (req, res) => {
  const key = tmdb.getApiKey();
  const hasKey = tmdb.hasApiKey();
  const maskedKey = hasKey ? `${key.substring(0, 4)}••••••••••••${key.substring(key.length - 4)}` : '';
  return res.json({
    success: true,
    hasKey,
    maskedKey
  });
});

// POST /api/admin/tmdb/config - Update TMDB API Key
router.post('/tmdb/config', (req, res) => {
  try {
    const { apiKey } = req.body;
    if (!apiKey || !apiKey.trim()) {
      return res.status(400).json({ success: false, error: 'TMDB API key cannot be empty.' });
    }

    tmdb.setApiKey(apiKey.trim());

    // Persist to .env if available
    try {
      const envPath = path.join(__dirname, '..', '.env');
      if (fs.existsSync(envPath)) {
        let envContent = fs.readFileSync(envPath, 'utf8');
        if (envContent.includes('TMDB_API_KEY=')) {
          envContent = envContent.replace(/TMDB_API_KEY=.*/g, `TMDB_API_KEY=${apiKey.trim()}`);
        } else {
          envContent += `\nTMDB_API_KEY=${apiKey.trim()}`;
        }
        fs.writeFileSync(envPath, envContent, 'utf8');
      }
    } catch (e) {
      console.warn('Could not update .env file:', e.message);
    }

    return res.json({
      success: true,
      message: 'TMDB API Key updated and activated successfully!'
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to update TMDB API key.' });
  }
});

// POST /api/admin/tmdb/sync - Auto-sync trending titles from TMDB into the catalog
router.post('/tmdb/sync', async (req, res) => {
  try {
    if (!tmdb.hasApiKey()) {
      return res.status(400).json({
        success: false,
        error: 'TMDB API key is required. Configure in Admin Dashboard Settings.'
      });
    }

    const trending = await tmdb.getTrending('week');
    const imported = [];
    const existingMovies = db.getAllMovies();

    for (const brief of (trending.movies || []).slice(0, 8)) {
      const alreadyExists = existingMovies.some(m => m.title.toLowerCase() === brief.title.toLowerCase());
      if (!alreadyExists) {
        try {
          const full = await tmdb.getMovieDetails(brief.tmdb_id);
          const created = db.createMovie(full);
          imported.push(created);
        } catch (e) {
          console.warn(`Could not sync ${brief.title}:`, e.message);
        }
      }
    }

    return res.json({
      success: true,
      message: `Synchronized ${imported.length} new titles from TMDB!`,
      importedCount: imported.length,
      movies: imported
    });
  } catch (err) {
    console.error('TMDB sync error:', err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ====================================================================
// Standard Admin Movie & Stats Operations
// ====================================================================

// GET /api/admin/stats - KPI Overview
router.get('/stats', (req, res) => {
  try {
    const stats = db.getStats();
    return res.json({ success: true, stats });
  } catch (err) {
    console.error('Admin stats error:', err);
    return res.status(500).json({ success: false, error: 'Failed to retrieve admin stats.' });
  }
});

// GET /api/admin/movies - Full movie list for management table
router.get('/movies', (req, res) => {
  try {
    const movies = db.getAllMovies();
    return res.json({ success: true, movies });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to retrieve movies.' });
  }
});

// POST /api/admin/movies - Add new movie
router.post('/movies', (req, res) => {
  try {
    const {
      title,
      description,
      release_year,
      rating,
      imdb_rating,
      duration,
      duration_minutes,
      genres,
      quality,
      content_rating,
      poster_url,
      backdrop_url,
      video_url,
      trailer_url,
      director,
      cast,
      featured,
      trending,
      popular
    } = req.body;

    if (!title || !description || !poster_url || !backdrop_url || !video_url) {
      return res.status(400).json({
        success: false,
        error: 'Title, description, poster, banner/backdrop, and video stream URL are required.'
      });
    }

    const movie = db.createMovie({
      title,
      description,
      release_year,
      rating,
      imdb_rating,
      duration,
      duration_minutes,
      genres,
      quality,
      content_rating,
      poster_url,
      backdrop_url,
      video_url,
      trailer_url,
      director,
      cast,
      featured,
      trending,
      popular
    });

    return res.status(201).json({
      success: true,
      message: `Movie "${movie.title}" created successfully!`,
      movie
    });
  } catch (err) {
    console.error('Add movie error:', err);
    return res.status(500).json({ success: false, error: 'Failed to create movie.' });
  }
});

// PUT /api/admin/movies/:id - Edit existing movie
router.put('/movies/:id', (req, res) => {
  try {
    const updated = db.updateMovie(req.params.id, req.body);
    if (!updated) {
      return res.status(404).json({ success: false, error: 'Movie not found.' });
    }
    return res.json({
      success: true,
      message: `Movie "${updated.title}" updated successfully!`,
      movie: updated
    });
  } catch (err) {
    console.error('Update movie error:', err);
    return res.status(500).json({ success: false, error: 'Failed to update movie.' });
  }
});

// DELETE /api/admin/movies/:id - Delete movie
router.delete('/movies/:id', (req, res) => {
  try {
    const deleted = db.deleteMovie(req.params.id);
    if (!deleted) {
      return res.status(404).json({ success: false, error: 'Movie not found.' });
    }
    return res.json({
      success: true,
      message: 'Movie permanently removed.'
    });
  } catch (err) {
    console.error('Delete movie error:', err);
    return res.status(500).json({ success: false, error: 'Failed to delete movie.' });
  }
});

// GET /api/admin/users - User management list
router.get('/users', (req, res) => {
  try {
    const users = db.getAllUsers();
    return res.json({ success: true, users });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to retrieve users.' });
  }
});

// PUT /api/admin/users/:id/role - Toggle user role
router.put('/users/:id/role', (req, res) => {
  try {
    const { role } = req.body;
    if (!['user', 'admin'].includes(role)) {
      return res.status(400).json({ success: false, error: 'Invalid role.' });
    }

    if (req.user.id === req.params.id && role !== 'admin') {
      return res.status(400).json({ success: false, error: 'You cannot revoke your own admin rights.' });
    }

    const updated = db.updateUser(req.params.id, { role });
    if (!updated) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }

    return res.json({
      success: true,
      message: `User role updated to ${role}.`,
      user: updated
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to update user role.' });
  }
});

// POST /api/admin/categories - Add category
router.post('/categories', (req, res) => {
  try {
    const { name, icon, description } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, error: 'Category name is required.' });
    }

    const created = db.addCategory({ name: name.trim(), icon, description });
    if (!created) {
      return res.status(409).json({ success: false, error: 'Category already exists.' });
    }

    return res.status(201).json({
      success: true,
      message: `Category "${created.name}" created!`,
      category: created
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to add category.' });
  }
});

module.exports = router;
