const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { requireAuth } = require('../middleware/auth');

router.use(requireAuth);

// GET /api/history - Continue watching items
router.get('/', (req, res) => {
  try {
    const history = db.getWatchHistory(req.user.id);
    return res.json({
      success: true,
      count: history.length,
      history
    });
  } catch (err) {
    console.error('Error fetching watch history:', err);
    return res.status(500).json({ success: false, error: 'Failed to fetch watch history.' });
  }
});

// POST /api/history/progress - Update watch progress
router.post('/progress', (req, res) => {
  try {
    const { movieId, progressSeconds, durationSeconds } = req.body;

    if (!movieId) {
      return res.status(400).json({ success: false, error: 'movieId is required.' });
    }

    const movie = db.getMovieById(movieId);
    if (!movie) {
      return res.status(404).json({ success: false, error: 'Movie not found.' });
    }

    const pSec = Number(progressSeconds) || 0;
    const dSec = Number(durationSeconds) || (movie.duration_minutes * 60) || 6000;

    db.updateWatchProgress(req.user.id, movieId, pSec, dSec);

    return res.json({
      success: true,
      message: 'Watch progress updated.'
    });
  } catch (err) {
    console.error('Error saving progress:', err);
    return res.status(500).json({ success: false, error: 'Failed to save watch progress.' });
  }
});

// DELETE /api/history/:movieId - Remove from continue watching
router.delete('/:movieId', (req, res) => {
  try {
    const { movieId } = req.params;
    db.clearWatchHistoryItem(req.user.id, movieId);
    return res.json({
      success: true,
      message: 'Item cleared from Continue Watching.'
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to clear watch history item.' });
  }
});

module.exports = router;
