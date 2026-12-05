const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const DB_FILE = process.env.VERCEL
  ? path.join(os.tmpdir(), 'cinestream.json')
  : path.join(__dirname, 'cinestream.json');

class Database {
  constructor() {
    this.data = {
      users: [],
      movies: [],
      categories: [],
      watchlist: [],
      watch_history: [],
      downloads: [],
      reviews: []
    };
    this.init();
  }

  init() {
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf8');
        this.data = JSON.parse(raw);
      } else {
        this.save();
      }
    } catch (err) {
      console.error('Error loading database, initializing fresh state:', err);
      this.save();
    }
  }

  save() {
    try {
      const dir = path.dirname(DB_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const tempPath = `${DB_FILE}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(this.data, null, 2), 'utf8');
      fs.renameSync(tempPath, DB_FILE);
    } catch (err) {
      console.error('Error saving database:', err);
    }
  }

  // User operations
  findUserByEmail(email) {
    if (!email) return null;
    return this.data.users.find(u => u.email.toLowerCase() === email.toLowerCase()) || null;
  }

  findUserById(id) {
    return this.data.users.find(u => u.id === id) || null;
  }

  createUser(userData) {
    const user = {
      id: crypto.randomUUID(),
      name: userData.name,
      email: userData.email.toLowerCase(),
      password_hash: userData.password_hash,
      role: userData.role || 'user',
      avatar: userData.avatar || `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(userData.name)}`,
      created_at: new Date().toISOString()
    };
    this.data.users.push(user);
    this.save();
    return user;
  }

  updateUser(id, updates) {
    const idx = this.data.users.findIndex(u => u.id === id);
    if (idx === -1) return null;
    this.data.users[idx] = { ...this.data.users[idx], ...updates, updated_at: new Date().toISOString() };
    this.save();
    return this.data.users[idx];
  }

  getAllUsers() {
    return this.data.users.map(({ password_hash, ...u }) => u);
  }

  // Movie operations
  getAllMovies(filter = {}) {
    let list = [...this.data.movies];

    if (filter.category) {
      const cat = filter.category.toLowerCase();
      list = list.filter(m => 
        m.genres && m.genres.some(g => g.toLowerCase() === cat)
      );
    }

    if (filter.featured !== undefined) {
      list = list.filter(m => Boolean(m.featured) === Boolean(filter.featured));
    }

    if (filter.trending !== undefined) {
      list = list.filter(m => Boolean(m.trending) === Boolean(filter.trending));
    }

    if (filter.search) {
      const q = filter.search.toLowerCase().trim();
      list = list.filter(m => 
        m.title.toLowerCase().includes(q) ||
        (m.director && m.director.toLowerCase().includes(q)) ||
        (m.cast && m.cast.some(actor => actor.toLowerCase().includes(q))) ||
        (m.genres && m.genres.some(g => g.toLowerCase().includes(q)))
      );
    }

    if (filter.sortBy === 'rating') {
      list.sort((a, b) => (b.rating || 0) - (a.rating || 0));
    } else if (filter.sortBy === 'year') {
      list.sort((a, b) => (b.release_year || 0) - (a.release_year || 0));
    } else if (filter.sortBy === 'views') {
      list.sort((a, b) => (b.view_count || 0) - (a.view_count || 0));
    } else {
      // Default: newly added first
      list.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
    }

    if (filter.limit) {
      list = list.slice(0, Number(filter.limit));
    }

    return list;
  }

  searchMovies(query) {
    if (!query) return [];
    return this.getAllMovies({ search: query });
  }

  getMovieById(id) {
    return this.data.movies.find(m => m.id === id) || null;
  }

  createMovie(movieData) {
    const movie = {
      id: crypto.randomUUID(),
      title: movieData.title,
      slug: (movieData.title || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''),
      description: movieData.description,
      release_year: Number(movieData.release_year) || new Date().getFullYear(),
      rating: Number(movieData.rating) || 7.5,
      imdb_rating: Number(movieData.imdb_rating) || 7.8,
      duration: movieData.duration || '1h 45m',
      duration_minutes: Number(movieData.duration_minutes) || 105,
      genres: Array.isArray(movieData.genres) ? movieData.genres : (movieData.genres || '').split(',').map(s => s.trim()).filter(Boolean),
      quality: movieData.quality || '4K Ultra HD',
      content_rating: movieData.content_rating || 'PG-13',
      poster_url: movieData.poster_url,
      backdrop_url: movieData.backdrop_url,
      video_url: movieData.video_url,
      trailer_url: movieData.trailer_url || '',
      director: movieData.director || 'Visionary Director',
      cast: Array.isArray(movieData.cast) ? movieData.cast : (movieData.cast || '').split(',').map(s => s.trim()).filter(Boolean),
      featured: Boolean(movieData.featured),
      trending: Boolean(movieData.trending),
      popular: Boolean(movieData.popular),
      view_count: Number(movieData.view_count) || 0,
      created_at: new Date().toISOString()
    };
    this.data.movies.push(movie);
    this.save();
    return movie;
  }

  updateMovie(id, updates) {
    const idx = this.data.movies.findIndex(m => m.id === id);
    if (idx === -1) return null;
    
    if (updates.genres && typeof updates.genres === 'string') {
      updates.genres = updates.genres.split(',').map(s => s.trim()).filter(Boolean);
    }
    if (updates.cast && typeof updates.cast === 'string') {
      updates.cast = updates.cast.split(',').map(s => s.trim()).filter(Boolean);
    }
    if (updates.release_year) updates.release_year = Number(updates.release_year);
    if (updates.rating) updates.rating = Number(updates.rating);
    if (updates.featured !== undefined) updates.featured = Boolean(updates.featured);
    if (updates.trending !== undefined) updates.trending = Boolean(updates.trending);
    if (updates.popular !== undefined) updates.popular = Boolean(updates.popular);

    this.data.movies[idx] = { 
      ...this.data.movies[idx], 
      ...updates, 
      updated_at: new Date().toISOString() 
    };
    this.save();
    return this.data.movies[idx];
  }

  deleteMovie(id) {
    const initialLen = this.data.movies.length;
    this.data.movies = this.data.movies.filter(m => m.id !== id);
    // Cleanup watchlists & histories
    this.data.watchlist = this.data.watchlist.filter(w => w.movie_id !== id);
    this.data.watch_history = this.data.watch_history.filter(h => h.movie_id !== id);
    this.save();
    return this.data.movies.length < initialLen;
  }

  incrementMovieViews(id) {
    const movie = this.data.movies.find(m => m.id === id);
    if (movie) {
      movie.view_count = (movie.view_count || 0) + 1;
      this.save();
    }
    return movie;
  }

  getSimilarMovies(movieId, limit = 6) {
    const movie = this.getMovieById(movieId);
    if (!movie) return [];

    const genres = movie.genres || [];
    return this.data.movies
      .filter(m => m.id !== movieId)
      .map(m => {
        const commonGenres = (m.genres || []).filter(g => genres.includes(g));
        return { movie: m, score: commonGenres.length };
      })
      .sort((a, b) => b.score - a.score || (b.movie.rating || 0) - (a.movie.rating || 0))
      .slice(0, limit)
      .map(item => item.movie);
  }

  // Category operations
  getAllCategories() {
    return this.data.categories;
  }

  addCategory(cat) {
    if (this.data.categories.some(c => c.name.toLowerCase() === cat.name.toLowerCase())) {
      return null;
    }
    const newCat = {
      id: crypto.randomUUID(),
      name: cat.name,
      slug: (cat.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-'),
      icon: cat.icon || 'film',
      description: cat.description || ''
    };
    this.data.categories.push(newCat);
    this.save();
    return newCat;
  }

  // Watchlist operations
  getWatchlist(userId) {
    const items = this.data.watchlist.filter(w => w.user_id === userId);
    return items
      .map(w => {
        const movie = this.getMovieById(w.movie_id);
        return movie ? { ...movie, added_to_watchlist_at: w.created_at } : null;
      })
      .filter(Boolean);
  }

  isInWatchlist(userId, movieId) {
    return this.data.watchlist.some(w => w.user_id === userId && w.movie_id === movieId);
  }

  addToWatchlist(userId, movieId) {
    if (this.isInWatchlist(userId, movieId)) {
      return false;
    }
    this.data.watchlist.push({
      id: crypto.randomUUID(),
      user_id: userId,
      movie_id: movieId,
      created_at: new Date().toISOString()
    });
    this.save();
    return true;
  }

  removeFromWatchlist(userId, movieId) {
    const initLen = this.data.watchlist.length;
    this.data.watchlist = this.data.watchlist.filter(
      w => !(w.user_id === userId && w.movie_id === movieId)
    );
    this.save();
    return this.data.watchlist.length < initLen;
  }

  // Continue Watching / Watch History
  getWatchHistory(userId) {
    const history = this.data.watch_history
      .filter(h => h.user_id === userId && !h.completed && h.progress_seconds > 5)
      .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));

    return history.map(h => {
      const movie = this.getMovieById(h.movie_id);
      if (!movie) return null;
      const progressPercent = Math.min(100, Math.round((h.progress_seconds / (h.duration_seconds || 1)) * 100));
      return {
        ...movie,
        progress_seconds: h.progress_seconds,
        duration_seconds: h.duration_seconds,
        progress_percent: progressPercent,
        last_watched_at: h.updated_at
      };
    }).filter(Boolean);
  }

  getMovieProgress(userId, movieId) {
    const record = this.data.watch_history.find(h => h.user_id === userId && h.movie_id === movieId);
    return record ? { progress_seconds: record.progress_seconds, duration_seconds: record.duration_seconds } : { progress_seconds: 0 };
  }

  updateWatchProgress(userId, movieId, progressSeconds, durationSeconds) {
    const completed = durationSeconds > 0 && (progressSeconds / durationSeconds) >= 0.95;
    const existing = this.data.watch_history.find(h => h.user_id === userId && h.movie_id === movieId);
    
    if (existing) {
      existing.progress_seconds = Math.round(progressSeconds);
      existing.duration_seconds = Math.round(durationSeconds);
      existing.completed = completed;
      existing.updated_at = new Date().toISOString();
    } else {
      this.data.watch_history.push({
        id: crypto.randomUUID(),
        user_id: userId,
        movie_id: movieId,
        progress_seconds: Math.round(progressSeconds),
        duration_seconds: Math.round(durationSeconds),
        completed: completed,
        updated_at: new Date().toISOString()
      });
    }
    this.save();
    return true;
  }

  clearWatchHistoryItem(userId, movieId) {
    this.data.watch_history = this.data.watch_history.filter(
      h => !(h.user_id === userId && h.movie_id === movieId)
    );
    this.save();
    return true;
  }

  // Download operations
  getDownloads(userId) {
    if (!this.data.downloads) this.data.downloads = [];
    return this.data.downloads
      .filter(d => d.user_id === userId)
      .map(d => {
        const movie = this.getMovieById(d.movie_id);
        return movie ? { ...movie, ...d } : null;
      })
      .filter(Boolean);
  }

  addDownload(userId, data) {
    if (!this.data.downloads) this.data.downloads = [];
    const existing = this.data.downloads.find(d => d.user_id === userId && d.movie_id === data.movie_id);
    if (existing) {
      existing.quality = data.quality || existing.quality;
      existing.status = data.status || 'completed';
      existing.size = data.size || existing.size;
      existing.updated_at = new Date().toISOString();
      this.save();
      return existing;
    }

    const download = {
      id: crypto.randomUUID(),
      user_id: userId,
      movie_id: data.movie_id,
      quality: data.quality || '4K Ultra HD',
      size: data.size || '2.8 GB',
      status: data.status || 'completed',
      downloaded_at: new Date().toISOString()
    };
    this.data.downloads.push(download);
    this.save();
    return download;
  }

  removeDownload(userId, downloadId) {
    if (!this.data.downloads) return false;
    const initLen = this.data.downloads.length;
    this.data.downloads = this.data.downloads.filter(
      d => !(d.user_id === userId && (d.id === downloadId || d.movie_id === downloadId))
    );
    this.save();
    return this.data.downloads.length < initLen;
  }

  // Reviews & Community Ratings
  getReviews(movieId) {
    if (!this.data.reviews) this.data.reviews = [];
    return this.data.reviews.filter(r => r.movie_id === movieId);
  }

  addReview(userId, userName, userAvatar, movieId, rating, comment) {
    if (!this.data.reviews) this.data.reviews = [];
    const review = {
      id: crypto.randomUUID(),
      user_id: userId,
      user_name: userName || 'CineStream Member',
      user_avatar: userAvatar || `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(userName || 'User')}`,
      movie_id: movieId,
      rating: parseFloat(rating) || 5.0,
      comment: (comment || '').trim(),
      created_at: new Date().toISOString()
    };
    this.data.reviews.unshift(review);
    this.save();
    return review;
  }

  // Admin Stats
  getStats() {
    return {
      totalMovies: this.data.movies.length,
      totalUsers: this.data.users.length,
      totalWatchlists: this.data.watchlist.length,
      totalViews: this.data.movies.reduce((acc, m) => acc + (m.view_count || 0), 0),
      categoriesCount: this.data.categories.length,
      featuredMoviesCount: this.data.movies.filter(m => m.featured).length,
      trendingMoviesCount: this.data.movies.filter(m => m.trending).length
    };
  }
}

const db = new Database();
module.exports = db;
