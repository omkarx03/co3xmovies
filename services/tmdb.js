/**
 * TMDB (The Movie Database) Integration Engine
 * Connects to TMDB API v3 to fetch authentic movie metadata, high-res posters,
 * 4K backdrops, descriptions, ratings, release years, cast, directors and official trailers.
 */

const https = require('https');

class TmdbService {
  constructor() {
    this.baseUrl = 'https://api.themoviedb.org/3';
    this.imageBaseUrl = 'https://image.tmdb.org/t/p';
    this.apiKey = process.env.TMDB_API_KEY || '';
  }

  setApiKey(key) {
    this.apiKey = key ? key.trim() : '';
  }

  getApiKey() {
    return this.apiKey;
  }

  hasApiKey() {
    return !!this.apiKey && this.apiKey.length > 5;
  }

  /**
   * Helper to perform HTTPS GET requests to TMDB
   */
  request(path, params = {}) {
    return new Promise((resolve, reject) => {
      const apiKey = this.apiKey;
      if (!apiKey) {
        return reject(new Error('TMDB API Key is not configured. Please set TMDB_API_KEY in .env or via Admin Dashboard.'));
      }

      const queryParams = new URLSearchParams({
        api_key: apiKey,
        language: 'en-US',
        ...params
      }).toString();

      const url = `${this.baseUrl}${path}${path.includes('?') ? '&' : '?'}${queryParams}`;

      https.get(url, (res) => {
        let rawData = '';
        res.on('data', chunk => { rawData += chunk; });
        res.on('end', () => {
          try {
            const parsedData = JSON.parse(rawData);
            if (res.statusCode >= 400) {
              const msg = parsedData.status_message || `TMDB API error ${res.statusCode}`;
              return reject(new Error(msg));
            }
            resolve(parsedData);
          } catch (e) {
            reject(new Error(`Failed to parse TMDB response: ${e.message}`));
          }
        });
      }).on('error', (err) => {
        reject(err);
      });
    });
  }

  /**
   * Search movies on TMDB
   */
  async searchMovies(query, page = 1) {
    if (!query || !query.trim()) {
      return { results: [], total_results: 0 };
    }

    const data = await this.request('/search/movie', {
      query: query.trim(),
      page,
      include_adult: false
    });

    const movies = (data.results || []).map(m => this.formatBriefMovie(m));
    return {
      page: data.page,
      totalPages: data.total_pages,
      totalResults: data.total_results,
      movies
    };
  }

  /**
   * Fetch Trending Movies from TMDB
   */
  async getTrending(timeWindow = 'week', page = 1) {
    const data = await this.request(`/trending/movie/${timeWindow}`, { page });
    const movies = (data.results || []).map(m => this.formatBriefMovie(m));
    return {
      page: data.page,
      totalPages: data.total_pages,
      movies
    };
  }

  /**
   * Fetch Full Movie Details with Videos, Credits & Similar
   */
  async getMovieDetails(tmdbId) {
    const data = await this.request(`/movie/${tmdbId}`, {
      append_to_response: 'videos,credits,similar'
    });

    return this.formatFullMovie(data);
  }

  /**
   * Fetch Movies by Genre Name or TMDB Genre ID
   */
  async getMoviesByGenre(genreNameOrId, page = 1) {
    const genreMap = {
      'action': 28,
      'adventure': 12,
      'animation': 16,
      'comedy': 35,
      'crime': 80,
      'documentary': 99,
      'drama': 18,
      'family': 10751,
      'fantasy': 14,
      'history': 36,
      'horror': 27,
      'music': 10402,
      'mystery': 9648,
      'romance': 10749,
      'science fiction': 878,
      'sci-fi': 878,
      'scifi': 878,
      'tv movie': 10770,
      'thriller': 53,
      'war': 10752,
      'western': 37
    };

    let genreId = genreNameOrId;
    if (typeof genreNameOrId === 'string' && isNaN(genreNameOrId)) {
      const lower = genreNameOrId.toLowerCase().trim();
      genreId = genreMap[lower] || 28;
    }

    const data = await this.request('/discover/movie', {
      with_genres: genreId,
      page,
      sort_by: 'popularity.desc',
      include_adult: false
    });

    const movies = (data.results || []).map(m => this.formatBriefMovie(m));
    return {
      genreId,
      page: data.page,
      totalPages: data.total_pages,
      movies
    };
  }

  /**
   * Formats a TMDB brief result into clean CineStream entity
   */
  formatBriefMovie(m) {
    const year = m.release_date ? new Date(m.release_date).getFullYear() : 2024;
    return {
      tmdb_id: m.id,
      title: m.title,
      original_title: m.original_title,
      description: m.overview || 'No synopsis available.',
      release_year: year,
      release_date: m.release_date,
      rating: m.vote_average ? Math.round(m.vote_average * 10) / 10 : 8.0,
      vote_count: m.vote_count,
      popularity: m.popularity,
      poster_url: m.poster_path ? `${this.imageBaseUrl}/w500${m.poster_path}` : 'https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=800',
      backdrop_url: m.backdrop_path ? `${this.imageBaseUrl}/original${m.backdrop_path}` : 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?w=1600'
    };
  }

  /**
   * Formats a complete TMDB movie object with cast, director, trailer
   */
  formatFullMovie(m) {
    const year = m.release_date ? new Date(m.release_date).getFullYear() : 2024;
    const durationMinutes = m.runtime || 120;
    const hours = Math.floor(durationMinutes / 60);
    const mins = durationMinutes % 60;
    const durationFormatted = hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;

    const genres = (m.genres || []).map(g => g.name);

    // Find Director from credits
    let director = 'Cinema Studio Director';
    let cast = [];
    if (m.credits) {
      if (m.credits.crew) {
        const dir = m.credits.crew.find(c => c.job === 'Director');
        if (dir) director = dir.name;
      }
      if (m.credits.cast) {
        cast = m.credits.cast.slice(0, 5).map(c => c.name);
      }
    }

    // Find official trailer video
    let trailerUrl = '';
    let videoUrl = 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4';
    if (m.videos && m.videos.results) {
      const trailer = m.videos.results.find(v => (v.type === 'Trailer' || v.type === 'Teaser') && v.site === 'YouTube');
      if (trailer && trailer.key) {
        trailerUrl = `https://www.youtube.com/embed/${trailer.key}?autoplay=1`;
      }
    }

    return {
      tmdb_id: m.id,
      title: m.title,
      description: m.overview || 'Masterpiece cinema experience.',
      release_year: year,
      release_date: m.release_date,
      rating: m.vote_average ? Math.round(m.vote_average * 10) / 10 : 8.5,
      imdb_rating: m.vote_average ? Math.round(m.vote_average * 10) / 10 : 8.5,
      duration: durationFormatted,
      duration_minutes: durationMinutes,
      genres: genres.length > 0 ? genres : ['Cinema', 'Drama'],
      quality: '4K Ultra HD',
      content_rating: m.adult ? 'R' : 'PG-13',
      poster_url: m.poster_path ? `${this.imageBaseUrl}/w500${m.poster_path}` : 'https://images.unsplash.com/photo-1536440136628-849c177e76a1?w=800',
      backdrop_url: m.backdrop_path ? `${this.imageBaseUrl}/original${m.backdrop_path}` : 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?w=1600',
      video_url: videoUrl,
      trailer_url: trailerUrl || 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4',
      director,
      cast,
      featured: m.popularity > 80,
      trending: true,
      popular: m.vote_count > 1000
    };
  }
}

module.exports = new TmdbService();
