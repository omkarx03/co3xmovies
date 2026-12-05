const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { requireAuth } = require('../middleware/auth');

// All watchlist routes require user authentication
router.use(requireAuth);

// GET /api/watchlist - Get user's saved watchlist
router.get('/', (req, res) => {
  try {
    const watchlist = db.getWatchlist(req.user.id);
    return res.json({
      success: true,
      count: watchlist.length,
      watchlist
    });
  } catch (err) {
    console.error('Error fetching watchlist:', err);
    return res.status(500).json({ success: false, error: 'Failed to retrieve watchlist.' });
  }
});

// POST /api/watchlist - Add movie to watchlist
router.post('/', (req, res) => {
  try {
    const { movieId } = req.body;
    if (!movieId) {
      return res.status(400).json({ success: false, error: 'movieId is required.' });
    }

    const movie = db.getMovieById(movieId);
    if (!movie) {
      return res.status(404).json({ success: false, error: 'Movie not found.' });
    }

    const added = db.addToWatchlist(req.user.id, movieId);
    return res.json({
      success: true,
      message: added ? `"${movie.title}" added to your Watchlist!` : `"${movie.title}" is already in your Watchlist.`,
      added
    });
  } catch (err) {
    console.error('Error adding to watchlist:', err);
    return res.status(500).json({ success: false, error: 'Failed to add to watchlist.' });
  }
});

// DELETE /api/watchlist/:movieId - Remove movie from watchlist
router.delete('/:movieId', (req, res) => {
  try {
    const { movieId } = req.params;
    const removed = db.removeFromWatchlist(req.user.id, movieId);
    return res.json({
      success: true,
      message: removed ? 'Removed from Watchlist.' : 'Item not found in your Watchlist.',
      removed
    });
  } catch (err) {
    console.error('Error removing from watchlist:', err);
    return res.status(500).json({ success: false, error: 'Failed to remove from watchlist.' });
  }
});

module.exports = router;
