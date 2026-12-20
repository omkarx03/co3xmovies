/**
 * CO3XMOVIES (CO3XHDMOVIES) — Lightweight Frontend Application
 * Connects directly to the existing HDForu backend & scraper APIs.
 * Zero fake movie data • Built-in HTML5/HLS player • IndexedDB offline downloads
 */

(() => {
  'use strict';

  const API_BASE =
    window.location.protocol === 'file:' ||
    (window.location.port && !['3000', '8085'].includes(window.location.port))
      ? 'http://127.0.0.1:3000'
      : '';
  const WATCHLIST_KEY = 'co3x_watchlist_v1';
  const VOLUME_KEY = 'co3x_player_volume';
  const BRIGHTNESS_KEY = 'co3x_player_brightness';
  const SPEED_KEY = 'co3x_player_speed';
  const PROGRESS_KEY = 'co3x_playback_progress_v1';
  const SETTINGS_KEY = 'co3x_settings_v1';
  const PROFILE_KEY = 'co3x_profile_v1';
  const WATCH_HISTORY_KEY = 'co3x_watch_history_v1';
  const SEARCH_HISTORY_KEY = 'co3x_search_history_v1';

  const t = (key, vars = null) => (window.CO3X_I18N ? window.CO3X_I18N.t(key, vars) : key);

  const AVATAR_GRADIENTS = {
    blue: 'linear-gradient(135deg,#2563eb,#0ea5e9)',
    indigo: 'linear-gradient(135deg,#4f46e5,#2563eb)',
    emerald: 'linear-gradient(135deg,#059669,#14b8a6)',
    violet: 'linear-gradient(135deg,#7c3aed,#ec4899)',
    slate: 'linear-gradient(135deg,#334155,#0f172a)'
  };

  // Inline SVG placeholder for missing/broken posters (zero external requests)
  const POSTER_FALLBACK =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 450">' +
        '<rect width="300" height="450" fill="#0f172a"/>' +
        '<rect x="12" y="12" width="276" height="426" rx="10" fill="none" stroke="#3b82f6" stroke-opacity="0.35"/>' +
        '<text x="150" y="218" text-anchor="middle" fill="#60a5fa" font-family="system-ui,sans-serif" font-weight="800" font-size="24">COX</text>' +
        '<text x="150" y="246" text-anchor="middle" fill="#94a3b8" font-family="system-ui,sans-serif" font-size="13">NO POSTER</text>' +
      '</svg>'
    );

  // ========================================================================
  // DOM & UTILITY HELPERS
  // ========================================================================
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBytes(bytes) {
    const n = Number(bytes);
    if (!n || n <= 0 || !Number.isFinite(n)) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
    return `${(n / Math.pow(1024, i)).toFixed(i >= 2 ? 2 : 0)} ${units[i]}`;
  }

  function formatSpeed(bps) {
    if (!bps || bps <= 0 || !Number.isFinite(bps)) return '0 KB/s';
    return `${formatBytes(bps)}/s`;
  }

  function formatTime(secs) {
    if (!Number.isFinite(secs) || secs < 0) return '00:00';
    const total = Math.floor(secs);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const mm = m < 10 ? `0${m}` : String(m);
    const ss = s < 10 ? `0${s}` : String(s);
    if (h > 0) {
      return `${h}:${mm}:${ss}`;
    }
    return `${mm}:${ss}`;
  }

  function showToast(message) {
    const container = $('#toast-container');
    if (!container) return;
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(6px)';
      setTimeout(() => toast.remove(), 260);
    }, 3000);
  }

  function normalizeMovieKey(item) {
    const raw = typeof item === 'string' ? item : (item?.slug || item?.detail_url || item?.id || item?.title || '');
    return String(raw)
      .replace(/^https?:\/\/[^/]+\//i, '')
      .replace(/^\/+|\/+$/g, '')
      .toLowerCase();
  }

  // ========================================================================
  // DEDUPLICATED API CLIENT
  // ========================================================================
  const inflightRequests = new Map();
  const responseCache = new Map();
  const CACHE_TTL_MS = 300 * 1000;
  const MAX_RESPONSE_CACHE = 150;

  async function apiGet(path, { timeout = 14000, signal = null, cacheKey = null } = {}) {
    if (cacheKey && responseCache.has(cacheKey)) {
      const cached = responseCache.get(cacheKey);
      if (Date.now() - cached.ts < CACHE_TTL_MS) {
        return cached.data;
      }
      responseCache.delete(cacheKey);
    }

    if (cacheKey && inflightRequests.has(cacheKey)) {
      return inflightRequests.get(cacheKey);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('Request timeout')), timeout);
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        throw new DOMException('Aborted', 'AbortError');
      }
      signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true });
    }

    const promise = fetch(`${API_BASE}${path}`, { signal: controller.signal })
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (!res.ok) {
          throw new Error(json?.message || json?.error || `HTTP ${res.status}`);
        }
        if (cacheKey && json) {
          if (responseCache.has(cacheKey)) {
            responseCache.delete(cacheKey);
          } else if (responseCache.size >= MAX_RESPONSE_CACHE) {
            const oldestKey = responseCache.keys().next().value;
            responseCache.delete(oldestKey);
          }
          responseCache.set(cacheKey, { ts: Date.now(), data: json });
        }
        return json;
      })
      .finally(() => {
        clearTimeout(timer);
        if (cacheKey) inflightRequests.delete(cacheKey);
      });

    if (cacheKey) inflightRequests.set(cacheKey, promise);
    return promise;
  }

  // ========================================================================
  // NORMALIZATION (ONLY REAL SCRAPED METADATA — NO FAKE DEFAULTS)
  // ========================================================================
  function parseLanguagesFromText(text, fallbackArr = []) {
    const known = [
      'Hindi', 'English', 'Tamil', 'Telugu', 'Malayalam', 'Kannada', 'Punjabi',
      'Bengali', 'Marathi', 'Gujarati', 'Urdu', 'Korean', 'Japanese',
      'Spanish', 'French', 'Turkish', 'Chinese', 'Dual Audio', 'Multi Audio'
    ];
    const lower = String(text || '').toLowerCase();
    const found = known.filter((lang) => lower.includes(lang.toLowerCase()));
    if (found.length > 0) return found;
    return Array.isArray(fallbackArr) ? fallbackArr.filter(Boolean) : [];
  }

  function parseQualitiesFromText(text, fallbackArr = []) {
    const known = ['4K', '2160p', '1080p', '720p', '480p', 'WEB-DL', 'BluRay', 'HDR', 'HEVC'];
    const lower = String(text || '').toLowerCase();
    const found = known.filter((q) => lower.includes(q.toLowerCase()));
    if (found.length > 0) return found;
    return Array.isArray(fallbackArr) ? fallbackArr.filter(Boolean) : [];
  }

  const posterLookupCache = new Map();

  function sanitizePosterUrl(rawUrl) {
    let s = String(rawUrl || '').trim();
    if (!s || s === POSTER_FALLBACK) return '';
    if (/^data:image\//i.test(s)) return '';
    if (/wp-content\/themes\/|\/assets\/nav-|hdhub4ulogo|joinwhatsapp|join-?tg|telegram|whatsapp|download\.gif|emoji|sharethis|histats|favicon|avatar|placeholder|loading\.gif/i.test(s)) {
      return '';
    }
    if (/(?:^|\/)(?:logo|icon|button|banner|badge|spacer|nav-[^/]*)[^/]*\.(?:png|jpg|jpeg|gif|webp|svg)(?:[?#]|$)/i.test(s)) {
      return '';
    }
    if (/vlcsnap|\.th\.(?:jpg|jpeg|png|webp)(?:[?#]|$)|[-_]frame\d+/i.test(s)) {
      return '';
    }
    if (s.startsWith('//')) s = `https:${s}`;
    s = s.replace(
      /^https?:\/\/(?:www\.|media\.)?themoviedb\.org\/t\/p\/[^/]+\/(.*)$/i,
      'https://image.tmdb.org/t/p/w500/$1'
    );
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

  function toBackdropUrl(rawUrl) {
    const clean = sanitizePosterUrl(rawUrl);
    if (!clean) return '';
    if (/image\.tmdb\.org\/t\/p\//i.test(clean)) {
      return clean.replace(/\/t\/p\/[^/]+\//i, '/t/p/w780/');
    }
    if (/m\.media-amazon\.com\/images\//i.test(clean)) {
      return clean.replace(/\._V1_[^.]*\.jpg$/i, '._V1_SX1000.jpg');
    }
    return clean;
  }

  function resolveOfficialArtworkClient(movie) {
    if (!movie) return Promise.resolve({ poster: '', backdrop: '' });
    const key = normalizeMovieKey(movie) || (movie.title || '').toLowerCase();
    if (posterLookupCache.has(key)) {
      const entry = posterLookupCache.get(key);
      return entry instanceof Promise ? entry : Promise.resolve(entry);
    }
    const params = new URLSearchParams();
    if (movie.title) params.set('title', movie.title);
    if (movie.year) params.set('year', String(movie.year));
    if (movie.media_type) params.set('type', movie.media_type);
    if (movie.slug && !String(movie.slug).startsWith('search:')) params.set('url', movie.slug);

    const p = apiGet(`/api/poster?${params.toString()}`, { timeout: 9000 })
      .then((res) => {
        const out = {
          poster: sanitizePosterUrl(res?.poster || ''),
          backdrop: sanitizePosterUrl(res?.backdrop || '') || toBackdropUrl(res?.poster || '')
        };
        posterLookupCache.set(key, out);
        return out;
      })
      .catch(() => {
        const empty = { poster: '', backdrop: '' };
        posterLookupCache.set(key, empty);
        return empty;
      });
    posterLookupCache.set(key, p);
    return p;
  }

  function applyResilientPoster(imgEl, movie, { bgEl = null, isBackdrop = false } = {}) {
    if (!imgEl || !movie) return;
    const reqToken = String((Number(imgEl.dataset.posterReqToken || '0')) + 1);
    imgEl.dataset.posterReqToken = reqToken;
    imgEl.referrerPolicy = 'no-referrer';

    const shimmerWrap = imgEl.closest('.card-poster-box, .hero-poster-frame, .hero-backdrop-wrap');
    imgEl.classList.remove('is-loaded');
    if (shimmerWrap) shimmerWrap.classList.remove('is-loaded');

    const rawCandidate = isBackdrop ? (movie.backdrop || movie.poster) : movie.poster;
    const cleanInitial = isBackdrop ? toBackdropUrl(rawCandidate) : sanitizePosterUrl(rawCandidate);
    if (cleanInitial && !isBackdrop) movie.poster = cleanInitial;
    if (cleanInitial && isBackdrop) movie.backdrop = cleanInitial;

    const markLoaded = () => {
      if (imgEl.dataset.posterReqToken !== reqToken) return;
      imgEl.classList.add('is-loaded');
      if (shimmerWrap) shimmerWrap.classList.add('is-loaded');
    };

    const updateBg = (src) => {
      if (bgEl && src && src !== POSTER_FALLBACK && bgEl.tagName !== 'IMG') {
        bgEl.style.backgroundImage = `url("${src}")`;
      }
    };

    imgEl.onload = () => markLoaded();

    const tryOfficialLookup = () => {
      imgEl.dataset.posterStage = 'api';
      resolveOfficialArtworkClient(movie).then((art) => {
        if (imgEl.dataset.posterReqToken !== reqToken) return;
        const resolved = isBackdrop ? (art.backdrop || toBackdropUrl(art.poster)) : art.poster;
        if (!resolved || resolved === imgEl.dataset.directSrc) {
          imgEl.dataset.posterStage = 'fallback';
          if (!isBackdrop) imgEl.src = POSTER_FALLBACK;
          markLoaded();
          return;
        }
        if (art.poster && !movie.poster) movie.poster = art.poster;
        if (art.backdrop) movie.backdrop = art.backdrop;
        imgEl.dataset.directSrc = resolved;
        imgEl.dataset.posterStage = 'resolved-direct';
        imgEl.src = resolved;
        updateBg(resolved);
      });
    };

    imgEl.onerror = () => {
      if (imgEl.dataset.posterReqToken !== reqToken) return;
      const stage = imgEl.dataset.posterStage || '';
      const orig = imgEl.dataset.directSrc || '';
      if (stage === 'direct' && orig && !orig.includes('/api/proxy')) {
        imgEl.dataset.posterStage = 'proxy';
        const proxied = `${API_BASE}/api/proxy?url=${encodeURIComponent(orig)}`;
        imgEl.src = proxied;
        updateBg(proxied);
        return;
      }
      if (stage === 'resolved-direct' && orig && !orig.includes('/api/proxy')) {
        imgEl.dataset.posterStage = 'fallback';
        const proxied = `${API_BASE}/api/proxy?url=${encodeURIComponent(orig)}`;
        imgEl.src = proxied;
        updateBg(proxied);
        return;
      }
      if (stage === 'direct' || stage === 'proxy') {
        tryOfficialLookup();
        return;
      }
      imgEl.dataset.posterStage = 'fallback';
      if (!isBackdrop) imgEl.src = POSTER_FALLBACK;
      markLoaded();
    };

    if (cleanInitial) {
      imgEl.dataset.directSrc = cleanInitial;
      imgEl.dataset.posterStage = 'direct';
      if (imgEl.getAttribute('src') !== cleanInitial) {
        imgEl.src = cleanInitial;
      }
      updateBg(cleanInitial);
      if (imgEl.complete && imgEl.naturalWidth > 0) {
        markLoaded();
      }
    } else {
      imgEl.dataset.directSrc = '';
      imgEl.dataset.posterStage = 'api';
      if (!isBackdrop) imgEl.src = POSTER_FALLBACK;
      tryOfficialLookup();
    }
  }

  function normalizeItem(raw) {
    if (!raw) return null;
    const title = raw.title || raw.name || raw.full_title || '';
    if (!title) return null;

    const fullTitle = raw.full_title || title;
    const slug = raw.slug || raw.detail_url || raw.url || String(raw.id || '');
    const poster = sanitizePosterUrl(raw.poster || raw.image || raw.poster_path || '');
    const backdrop = sanitizePosterUrl(raw.backdrop || '') || toBackdropUrl(poster);
    const year = raw.year || (raw.release_year ? String(raw.release_year) : '') || '';
    const rawRating = raw.rating ?? raw.imdb_rating ?? raw.vote_average;
    const rating = rawRating && String(rawRating).toUpperCase() !== 'N/A' ? String(rawRating) : '';

    const audio = Array.isArray(raw.audio) && raw.audio.length
      ? raw.audio
      : parseLanguagesFromText(fullTitle, []);
    const qualities = Array.isArray(raw.qualities) && raw.qualities.length
      ? raw.qualities
      : parseQualitiesFromText(fullTitle, []);

    const isSeries =
      raw.media_type === 'tv' ||
      /season|series|episode|s\d{1,2}/i.test(fullTitle);

    return {
      id: slug || title,
      slug,
      title,
      full_title: fullTitle,
      poster,
      backdrop,
      year: year ? String(year) : '',
      release_date: raw.release_date || raw.released || raw.date || raw.published_at || raw.added_at || '',
      duration: raw.duration || raw.runtime || '',
      genre: raw.genre || (Array.isArray(raw.genres) ? raw.genres.join(' • ') : ''),
      rating,
      audio,
      qualities,
      caption: raw.caption || raw.category || '',
      media_type: isSeries ? 'tv' : 'movie',
      is_database: Boolean(raw.is_database),
      download_links: Array.isArray(raw.download_links) ? raw.download_links : []
    };
  }

  function deduplicateItems(list) {
    const seen = new Set();
    const out = [];
    for (const item of list) {
      if (!item) continue;
      const key = normalizeMovieKey(item) || item.title.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
    return out;
  }

  // ========================================================================
  // APPLICATION STATE
  // ========================================================================
  const state = {
    currentPage: 'home',
    previousPage: 'home',
    profileTab: 'watchlist',
    moviesCat: 'all',
    moviesPage: 1,
    seriesCat: 'web-series',
    seriesPage: 1,
    currentDetail: null,
    searchDebounce: null,
    searchAbort: null,
    lastSearchQuery: '',
    searchFilter: 'all',
    searchRawResults: [],
    searchBrowsePool: [],
    trendingPool: [],
    searchReturnPage: 'home',
    dlFilter: 'all',
    watchlist: loadWatchlist(),
    watchHistory: loadJsonArray(WATCH_HISTORY_KEY),
    searchHistory: loadJsonArray(SEARCH_HISTORY_KEY),
    settings: loadSettings(),
    profile: loadProfile()
  };

  function loadJsonArray(key) {
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function loadSettings() {
    const defaults = {
      language: 'en',
      theme: 'dark',
      familySafeMode: false,
      ageRating: '18+',
      autoPlayNext: true,
      preferredQuality: 'auto',
      wifiOnlyDownload: false,
      subtitlePref: 'off',
      defaultSpeed: 1,
      notifications: false
    };
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
      return { ...defaults, ...(saved && typeof saved === 'object' ? saved : {}) };
    } catch {
      return defaults;
    }
  }

  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings)); } catch {}
  }

  function loadProfile() {
    const defaults = { username: 'COX Viewer', avatar: 'blue', loggedIn: true };
    try {
      const saved = JSON.parse(localStorage.getItem(PROFILE_KEY) || '{}');
      return { ...defaults, ...(saved && typeof saved === 'object' ? saved : {}) };
    } catch {
      return defaults;
    }
  }

  function saveProfile() {
    try { localStorage.setItem(PROFILE_KEY, JSON.stringify(state.profile)); } catch {}
  }

  function getReleaseSortValue(item) {
    if (!item) return 0;
    const rawDate = String(item.release_date || '').trim();
    if (rawDate) {
      const ts = Date.parse(rawDate);
      if (!Number.isNaN(ts) && ts > 0) return ts;
    }
    const yrStr = String(item.year || '').match(/\b(19|20)\d{2}\b/)?.[0]
      || String(item.full_title || item.title || '').match(/\b(19|20)\d{2}\b/)?.[0];
    if (yrStr) {
      return Date.UTC(parseInt(yrStr, 10), 0, 1);
    }
    return 0;
  }

  function sortByReleaseDateDesc(items) {
    return (items || [])
      .map((item, idx) => ({ item, idx, score: getReleaseSortValue(item) }))
      .sort((a, b) => (b.score - a.score) || (a.idx - b.idx))
      .map((x) => x.item);
  }

  function passesParentalFilter(item) {
    if (!item) return false;
    const safe = Boolean(state.settings.familySafeMode);
    const age = state.settings.ageRating || '18+';
    if (!safe && age === '18+') return true;

    const hay = `${item.title || ''} ${item.full_title || ''} ${item.caption || ''} ${item.slug || ''} ${item.genre || ''}`.toLowerCase();
    const isAdult = /\b(18\+|xxx|erotic|softcore|adult\s*only|nc-17|ullu|kooku|altbalaji|brazzers|pornhub|uncut|bold\s*scene|a-rated|porn|sex\s*comedy)\b/i.test(hay);
    if (isAdult) return false;

    if (age === '16+') return true;
    const is16Plus = /\b(rated\s*r|tv-ma|slasher|gore|nudity|extreme\s*violence)\b/i.test(hay);
    if (is16Plus) return false;

    if (age === 'U') {
      const isMature = /\b(horror|crime|thriller|murder|gangster|mafia|psychopath|violent)\b/i.test(hay);
      if (isMature) return false;
    }
    return true;
  }

  function filterCatalogItems(list) {
    return (list || []).filter(passesParentalFilter);
  }

  function loadWatchlist() {
    try {
      const parsed = JSON.parse(localStorage.getItem(WATCHLIST_KEY) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveWatchlist() {
    localStorage.setItem(WATCHLIST_KEY, JSON.stringify(state.watchlist));
    updateWatchlistBadge();
  }

  function isInWatchlist(movie) {
    const key = normalizeMovieKey(movie);
    return state.watchlist.some((w) => normalizeMovieKey(w) === key);
  }

  function toggleWatchlist(movie) {
    if (!movie) return false;
    const key = normalizeMovieKey(movie);
    const idx = state.watchlist.findIndex((w) => normalizeMovieKey(w) === key);
    let added = false;

    if (idx >= 0) {
      state.watchlist.splice(idx, 1);
      showToast(`Removed "${movie.title}" from Watchlist`);
    } else {
      state.watchlist.unshift({
        id: movie.id || movie.slug,
        slug: movie.slug || movie.id,
        title: movie.title,
        full_title: movie.full_title || movie.title,
        poster: movie.poster || '',
        year: movie.year || '',
        rating: movie.rating || '',
        audio: movie.audio || [],
        qualities: movie.qualities || [],
        caption: movie.caption || '',
        media_type: movie.media_type || 'movie'
      });
      added = true;
      showToast(`Added "${movie.title}" to Watchlist`);
    }

    saveWatchlist();
    syncDetailWatchlistBtn();
    updateHeroWatchlistBtn();
    updateCardWatchlistButtons();
    if (state.currentPage === 'profile' && state.profileTab === 'watchlist') {
      renderWatchlistPage();
    }
    updateProfileStats();
    return added;
  }

  function updateCardWatchlistButtons() {
    $$('.movie-card[data-movie-key]').forEach((card) => {
      const key = card.dataset.movieKey;
      const btn = card.querySelector('.card-wl-btn');
      if (!btn || !key) return;
      const saved = state.watchlist.some((w) => normalizeMovieKey(w) === key);
      btn.classList.toggle('saved', saved);
      btn.textContent = saved ? '✓' : '+';
      btn.title = saved ? 'In Watchlist (click to remove)' : 'Add to Watchlist';
    });
  }

  function updateWatchlistBadge() {
    const badge = $('#nav-wl-badge');
    if (!badge) return;
    const count = state.watchlist.length;
    badge.textContent = String(count);
    const targetBadge = $('#nav-wl-badge');
    if (targetBadge) {
      targetBadge.textContent = String(count);
      targetBadge.hidden = count === 0;
    }
    const statWl = $('#profile-stat-watchlist');
    if (statWl) statWl.textContent = String(count);
  }

  // Watch History & Search History Persistence
  const WatchHistory = {
    record(movie, epName = '') {
      if (!movie) return;
      const key = normalizeMovieKey(movie);
      if (!key) return;
      const entry = {
        ...movie,
        watchedAt: Date.now(),
        lastEpisode: epName || ''
      };
      const next = [entry, ...state.watchHistory.filter((x) => normalizeMovieKey(x) !== key)].slice(0, 60);
      state.watchHistory = next;
      try { localStorage.setItem(WATCH_HISTORY_KEY, JSON.stringify(next)); } catch {}
      updateProfileStats();
      if (state.currentPage === 'profile' && state.profileTab === 'history') {
        renderHistoryTab();
      }
    },

    clear() {
      state.watchHistory = [];
      try {
        localStorage.removeItem(WATCH_HISTORY_KEY);
        localStorage.removeItem(PROGRESS_KEY);
      } catch {}
      updateProfileStats();
      if (state.currentPage === 'profile' && state.profileTab === 'history') {
        renderHistoryTab();
      }
    }
  };

  const SearchHistory = {
    record(query) {
      const clean = String(query || '').trim();
      if (clean.length < 2) return;
      const lower = clean.toLowerCase();
      const next = [clean, ...state.searchHistory.filter((q) => String(q).toLowerCase() !== lower)].slice(0, 12);
      state.searchHistory = next;
      try { localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next)); } catch {}
      renderSearchDiscovery();
    },

    clear() {
      state.searchHistory = [];
      try { localStorage.removeItem(SEARCH_HISTORY_KEY); } catch {}
      renderSearchDiscovery();
    }
  };

  // ========================================================================
  // PLAYBACK POSITION PERSISTENCE (SAVE & RESTORE LAST POSITION)
  // ========================================================================
  const PlaybackProgress = {
    readAll() {
      try {
        const raw = JSON.parse(localStorage.getItem(PROGRESS_KEY) || '{}');
        return raw && typeof raw === 'object' ? raw : {};
      } catch {
        return {};
      }
    },

    writeAll(map) {
      try {
        const entries = Object.entries(map)
          .sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0))
          .slice(0, 80);
        localStorage.setItem(PROGRESS_KEY, JSON.stringify(Object.fromEntries(entries)));
      } catch {}
    },

    getKey(movie, epIdx = 0) {
      return `${normalizeMovieKey(movie)}::${Number(epIdx) || 0}`;
    },

    get(movie, epIdx = 0) {
      if (!movie) return null;
      const map = this.readAll();
      return map[this.getKey(movie, epIdx)] || null;
    },

    getLatestForTitle(movie) {
      if (!movie) return null;
      const prefix = `${normalizeMovieKey(movie)}::`;
      const map = this.readAll();
      let best = null;
      for (const [k, v] of Object.entries(map)) {
        if (k.startsWith(prefix) && (!best || (v?.updatedAt || 0) > (best.updatedAt || 0))) {
          best = v;
        }
      }
      return best;
    },

    save(movie, epIdx, time, duration, episodeName = '') {
      if (!movie || !Number.isFinite(time) || time < 5) return;
      const dur = Number.isFinite(duration) ? duration : 0;
      const key = this.getKey(movie, epIdx);
      const map = this.readAll();
      if (dur > 60 && (time >= dur - 12 || time / dur >= 0.96)) {
        delete map[key];
      } else {
        map[key] = {
          epIdx: Number(epIdx) || 0,
          episodeName: episodeName || '',
          time: Math.floor(time),
          duration: Math.floor(dur),
          updatedAt: Date.now()
        };
      }
      this.writeAll(map);
    },

    clear(movie, epIdx = 0) {
      if (!movie) return;
      const map = this.readAll();
      delete map[this.getKey(movie, epIdx)];
      this.writeAll(map);
    }
  };

  // ========================================================================
  // NAVIGATION & ROUTING
  // ========================================================================
  function showPage(pageName, updateHash = true) {
    if (pageName === 'watchlist') {
      openProfileTab('watchlist', updateHash);
      return;
    }
    if (state.currentPage !== pageName) {
      state.previousPage = state.currentPage;
      if (pageName === 'search' && state.currentPage !== 'search') {
        state.searchReturnPage = state.currentPage || 'home';
      }
      state.currentPage = pageName;
    }

    if (updateHash && !['details', 'search'].includes(pageName)) {
      const targetHash = pageName === 'profile' && state.profileTab === 'settings' ? '#settings' : `#${pageName}`;
      if (window.location.hash !== targetHash) {
        try { history.pushState({ page: pageName }, '', targetHash); } catch {}
      }
    }

    document.body.classList.toggle('search-open', pageName === 'search');

    $$('.page-view').forEach((el) => el.classList.remove('active'));
    const target = $(`#view-${pageName}`);
    if (target) target.classList.add('active');

    $$('.nav-btn').forEach((btn) => btn.classList.toggle('active', btn.dataset.page === pageName));
    $$('.bottom-btn').forEach((btn) => btn.classList.toggle('active', btn.dataset.page === pageName));

    // Close mobile drawer
    const navLinks = $('#nav-links');
    const menuBtn = $('#mobile-menu-btn');
    if (navLinks && navLinks.classList.contains('open')) {
      navLinks.classList.remove('open');
      if (menuBtn) menuBtn.setAttribute('aria-expanded', 'false');
    }

    if (pageName !== 'search') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      const searchEl = $('#view-search');
      if (searchEl) searchEl.scrollTop = 0;
    }

    if (pageName === 'movies' && $('#grid-movies').children.length === 0) {
      loadMoviesCatalog(state.moviesCat, true);
    } else if (pageName === 'series' && $('#grid-series').children.length === 0) {
      loadSeriesCatalog(state.seriesCat, true);
    } else if (pageName === 'downloads') {
      DownloadEngine.renderDashboard();
    } else if (pageName === 'profile') {
      updateProfileStats();
      setProfileTab(state.profileTab || 'watchlist');
    }
  }

  // ========================================================================
  // POSTER CARDS & SKELETON RENDERERS
  // ========================================================================
  function renderSkeletons(container, count = 8) {
    if (!container) return;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < count; i++) {
      const sk = document.createElement('div');
      sk.className = 'skeleton-card';
      sk.innerHTML =
        '<div class="skeleton-poster"></div>' +
        '<div class="skeleton-line"></div>' +
        '<div class="skeleton-line short"></div>';
      frag.appendChild(sk);
    }
    container.innerHTML = '';
    container.appendChild(frag);
  }

  function createPosterCard(movie) {
    const card = document.createElement('article');
    card.className = 'movie-card';
    card.tabIndex = 0;
    card.dataset.movieKey = normalizeMovieKey(movie);
    card.setAttribute('role', 'button');
    card.setAttribute('aria-label', movie.title);

    const posterSrc = sanitizePosterUrl(movie.poster) || POSTER_FALLBACK;
    const primaryQuality = (movie.qualities && movie.qualities[0]) || 'HD';
    const languageText = (movie.audio && movie.audio.slice(0, 2).join(' • ')) || 'Multi Audio';
    const yearText = movie.year || 'New';
    const typeLabel = movie.media_type === 'tv' ? t('series') : t('movie');
    const genreLabel = movie.genre ? String(movie.genre).split(/[•,/]/)[0].trim() : '';
    const subMeta = [yearText, genreLabel || typeLabel].filter(Boolean).join(' • ');
    const ratingBadge = movie.rating
      ? `<span class="card-rating-badge">★ ${escapeHtml(movie.rating)}</span>`
      : '';
    const saved = isInWatchlist(movie);
    const prog = PlaybackProgress.getLatestForTitle(movie);
    const progPct = prog && prog.duration > 30
      ? Math.min(96, Math.max(0, Math.round((prog.time / prog.duration) * 100)))
      : 0;
    const progBarHtml = progPct >= 2
      ? `<div class="card-progress-track" title="${escapeHtml(t('resumeAt', { time: formatTime(prog.time) }))}"><div class="card-progress-fill" style="width:${progPct}%"></div></div>`
      : '';

    card.innerHTML = `
      <div class="card-poster-box">
        <img class="card-poster-img" src="${escapeHtml(posterSrc)}" alt="${escapeHtml(movie.title)}" referrerpolicy="no-referrer" loading="lazy" decoding="async">
        <div class="card-poster-scrim"></div>
        <span class="card-quality-badge">${escapeHtml(primaryQuality)}</span>
        ${ratingBadge}
        <div class="card-hover-play" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
        </div>
        <span class="card-lang-overlay" title="${escapeHtml(languageText)}">${escapeHtml(languageText)}</span>
        <button type="button" class="card-wl-btn ${saved ? 'saved' : ''}" title="${escapeHtml(saved ? t('inWatchlist') : t('addWatchlist'))}" aria-label="Toggle Watchlist">${saved ? '✓' : '+'}</button>
        ${progBarHtml}
      </div>
      <div class="card-body">
        <h3 class="card-title">${escapeHtml(movie.title)}</h3>
        <div class="card-meta-line">
          <span>${escapeHtml(subMeta)}</span>
          <span class="card-q-chip">${escapeHtml(primaryQuality)}</span>
        </div>
      </div>
    `;

    const img = card.querySelector('.card-poster-img');
    applyResilientPoster(img, movie);

    card.querySelector('.card-wl-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      toggleWatchlist(movie);
    });

    const open = () => openMovieDetails(movie);
    card.addEventListener('click', open);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });

    return card;
  }

  function renderPosterCollection(container, movies, { append = false, emptyMsg = 'No movies available.', onRetry = null } = {}) {
    if (!container) return;
    if (!append) container.innerHTML = '';

    const filtered = filterCatalogItems(movies || []);
    if (filtered.length === 0) {
      if (!append) {
        const notice = document.createElement('div');
        notice.className = 'card-inline-error';
        notice.innerHTML = `<span>${escapeHtml(emptyMsg)}</span>`;
        if (onRetry) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn btn-blue-outline btn-sm';
          btn.textContent = t('retry');
          btn.addEventListener('click', onRetry);
          notice.appendChild(btn);
        }
        container.appendChild(notice);
      }
      return;
    }

    const frag = document.createDocumentFragment();
    filtered.forEach((m) => frag.appendChild(createPosterCard(m)));
    container.appendChild(frag);
  }

  // ========================================================================
  // HOMEPAGE DATA LOADING (REAL SCRAPER ENDPOINTS ONLY — SINGLE HDHUB4U SERVER)
  // ========================================================================
  let heroMovie = null;
  let heroSlides = [];
  let heroIndex = 0;
  let heroTimer = null;

  function updateHeroWatchlistBtn() {
    const btn = $('#hero-watchlist-btn');
    if (!btn || !heroMovie) return;
    btn.textContent = isInWatchlist(heroMovie) ? t('inWatchlist') : t('addWatchlist');
  }

  function renderHeroDots() {
    const dotsWrap = $('#hero-dots');
    const navWrap = $('#hero-nav-controls');
    if (!dotsWrap) return;
    dotsWrap.innerHTML = '';

    if (heroSlides.length <= 1) {
      if (navWrap) navWrap.hidden = true;
      return;
    }

    if (navWrap) navWrap.hidden = false;
    heroSlides.forEach((slide, idx) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = `hero-dot${idx === heroIndex ? ' active' : ''}`;
      dot.setAttribute('aria-label', `Featured slide ${idx + 1}: ${slide.title}`);
      dot.addEventListener('click', () => {
        heroIndex = idx;
        renderHeroSpotlight(heroSlides[heroIndex]);
        restartHeroAutoplay();
      });
      dotsWrap.appendChild(dot);
    });
  }

  function stepHeroSlide(delta) {
    if (heroSlides.length <= 1) return;
    heroIndex = (heroIndex + delta + heroSlides.length) % heroSlides.length;
    renderHeroSpotlight(heroSlides[heroIndex]);
    restartHeroAutoplay();
  }

  function restartHeroAutoplay() {
    if (heroTimer) {
      clearInterval(heroTimer);
      heroTimer = null;
    }
    if (heroSlides.length <= 1) return;
    heroTimer = setInterval(() => {
      if (state.currentPage !== 'home' || !$('#player-modal')?.hidden) return;
      heroIndex = (heroIndex + 1) % heroSlides.length;
      renderHeroSpotlight(heroSlides[heroIndex]);
    }, 7500);
  }

  const prewarmedStreamKeys = new Set();
  const enrichedHeroSlugs = new Set();

  function prewarmMovieStream(movie) {
    if (!movie) return;
    const key = normalizeMovieKey(movie);
    if (!key || prewarmedStreamKeys.has(key)) return;
    prewarmedStreamKeys.add(key);
    resolveMovieStreams(movie)
      .then((res) => {
        const srv = res?.servers?.[0];
        if (!srv || !srv.proxy_m3u8) return;
        fetch(`${API_BASE}${srv.proxy_m3u8}`, { priority: 'low' })
          .then((r) => (r.ok ? r.text() : ''))
          .then((m3u8Text) => {
            if (!m3u8Text || !m3u8Text.includes('#EXTM3U')) return;
            // Soft-warm lowest bitrate video variant + default audio playlist so Watch Now starts rapidly
            const lines = m3u8Text.split(/\r?\n/);
            const variants = [];
            let audioPath = '';
            for (let i = 0; i < lines.length; i++) {
              const line = lines[i];
              if (line.startsWith('#EXT-X-MEDIA:') && /TYPE=AUDIO/i.test(line)) {
                const uriM = line.match(/URI="([^"]+)"/i);
                if (uriM && !audioPath) {
                  audioPath = uriM[1].startsWith('/') ? `${API_BASE}${uriM[1]}` : uriM[1];
                }
              }
              if (line.startsWith('#EXT-X-STREAM-INF')) {
                const nxt = (lines[i + 1] || '').trim();
                if (nxt && !nxt.startsWith('#')) {
                  const bwMatch = line.match(/BANDWIDTH=(\d+)/i);
                  variants.push({
                    bw: bwMatch ? parseInt(bwMatch[1], 10) : 9999999,
                    url: nxt.startsWith('/') ? `${API_BASE}${nxt}` : nxt
                  });
                }
              }
            }
            if (variants.length > 0) {
              variants.sort((a, b) => a.bw - b.bw);
              fetch(variants[0].url, { priority: 'low' }).catch(() => {});
            }
            if (audioPath) {
              fetch(audioPath, { priority: 'low' }).catch(() => {});
            }
          })
          .catch(() => {});
      })
      .catch(() => {});
  }

  function setHeroSlides(items) {
    const candidates = deduplicateItems((items || []).filter(Boolean));
    if (!candidates.length) return;
    heroSlides = candidates.slice(0, 6);
    if (heroIndex >= heroSlides.length) heroIndex = 0;
    renderHeroSpotlight(heroSlides[heroIndex]);
    renderHeroDots();
    restartHeroAutoplay();
  }

  function renderHeroSpotlight(movie) {
    const hero = $('#hero-spotlight');
    if (!hero || !movie) return;
    heroMovie = movie;

    const bgImg = $('#hero-bg-img');
    const posterImg = $('#hero-poster-img');
    if (bgImg) {
      bgImg.alt = `${movie.title} backdrop`;
      applyResilientPoster(bgImg, movie, { isBackdrop: true });
    }
    if (posterImg) {
      posterImg.alt = `${movie.title} poster`;
      applyResilientPoster(posterImg, movie, { isBackdrop: false });
    }

    const tags = [];
    tags.push(`<span class="tag-pill tag-pill-purple">✦ ${movie.media_type === 'tv' ? 'Web Series' : 'New Movie'}</span>`);
    if (movie.qualities && movie.qualities[0]) {
      tags.push(`<span class="tag-pill">${escapeHtml(movie.qualities[0])}</span>`);
    } else {
      tags.push('<span class="tag-pill">1080p</span>');
    }
    if (movie.audio && movie.audio.length) {
      tags.push(`<span class="tag-pill tag-pill-blue">🔊 ${escapeHtml(movie.audio.slice(0, 2).join(' • '))}</span>`);
    }
    $('#hero-tags').innerHTML = tags.join('');
    $('#hero-title').textContent = movie.title;

    const metaParts = [];
    if (movie.rating) metaParts.push(`★ ${movie.rating}`);
    if (movie.year) metaParts.push(movie.year);
    if (movie.duration) metaParts.push(movie.duration);
    metaParts.push(movie.genre ? String(movie.genre).split(/[•,/]/).slice(0, 2).join(' / ') : (movie.media_type === 'tv' ? t('webSeries') : t('movie')));
    $('#hero-meta').textContent = metaParts.join('  •  ');

    $('#hero-desc').textContent = movie.storyline || movie.caption || movie.full_title || '';
    updateHeroWatchlistBtn();

    $$('#hero-dots .hero-dot').forEach((d, idx) => {
      d.classList.toggle('active', idx === heroIndex);
    });

    $('#hero-watch-btn').onclick = () => playFromScraper(movie);
    $('#hero-details-btn').onclick = () => openMovieDetails(movie);
    $('#hero-watchlist-btn').onclick = () => toggleWatchlist(movie);

    hero.hidden = false;

    // Enrich hero synopsis/artwork + softly pre-warm stream for rapid Watch Now startup
    const heroSlug = movie.slug || movie.id;
    if (heroSlug && !enrichedHeroSlugs.has(heroSlug)) {
      enrichedHeroSlugs.add(heroSlug);
      setTimeout(() => {
        if (!heroMovie || (heroMovie.slug || heroMovie.id) !== heroSlug) return;
        apiGet(
          `/api/details?url=${encodeURIComponent(heroSlug)}&title=${encodeURIComponent(movie.title || '')}`,
          { timeout: 12000, cacheKey: `details_${normalizeMovieKey(heroSlug)}` }
        ).then((data) => {
          const det = data?.details || data?.data;
          if (!det) return;
          if (det.storyline) movie.storyline = det.storyline;
          if (det.year && !movie.year) movie.year = String(det.year);
          if (det.rating && det.rating !== 'N/A' && !movie.rating) movie.rating = String(det.rating);
          const cleanP = sanitizePosterUrl(det.poster);
          if (cleanP && (!movie.poster || !/image\.tmdb\.org/i.test(movie.poster))) {
            movie.poster = cleanP;
            movie.backdrop = toBackdropUrl(cleanP);
          }
          if (heroMovie && (heroMovie.slug || heroMovie.id) === heroSlug) {
            if (movie.storyline) $('#hero-desc').textContent = movie.storyline;
            if (bgImg && bgImg.dataset.posterStage === 'fallback') {
              applyResilientPoster(bgImg, movie, { isBackdrop: true });
            }
          }
        }).catch(() => {});
        prewarmMovieStream(movie);
      }, 650);
    }
  }

  async function fetchScraperSection(endpoint, cacheKey, filterMoviesOnly = false) {
    const data = await apiGet(endpoint, { cacheKey });
    let list = (data?.results || []).map(normalizeItem).filter(Boolean);
    if (filterMoviesOnly) {
      const onlyMovies = list.filter((m) => m.media_type === 'movie');
      if (onlyMovies.length > 0) list = onlyMovies;
    }
    return deduplicateItems(list);
  }

  async function loadHomeSection(rowId, endpoint, cacheKey, { filterMoviesOnly = false, sortNewest = false, onResults = null } = {}) {
    const container = $(`#${rowId}`);
    if (!container) return;
    renderSkeletons(container, 7);

    const run = async () => {
      try {
        let items = await fetchScraperSection(endpoint, cacheKey, filterMoviesOnly);
        if (sortNewest) items = sortByReleaseDateDesc(items);
        if (onResults && items.length > 0) onResults(items);
        renderPosterCollection(container, items.slice(0, 16), {
          emptyMsg: 'No titles available for this section.',
          onRetry: () => {
            responseCache.delete(cacheKey);
            loadHomeSection(rowId, endpoint, cacheKey, { filterMoviesOnly, sortNewest, onResults });
          }
        });
      } catch (err) {
        renderPosterCollection(container, [], {
          emptyMsg: `Could not reach server (${err.message}).`,
          onRetry: () => {
            responseCache.delete(cacheKey);
            loadHomeSection(rowId, endpoint, cacheKey, { filterMoviesOnly, sortNewest, onResults });
          }
        });
      }
    };

    return run();
  }

  function loadWorldwideSection(cat = 'worldwide') {
    const seeAll = $('#worldwide-see-all-btn');
    if (seeAll) seeAll.dataset.cat = cat;
    loadHomeSection(
      'row-worldwide',
      `/api/category?cat=${encodeURIComponent(cat)}&page=1`,
      `home_world_${cat}`,
      { filterMoviesOnly: false }
    );
  }

  async function checkPingStatus() {
    const dot = $('#live-status-dot');
    const pill = $('#live-status-pill');
    try {
      const res = await apiGet('/api/ping', { timeout: 7000, cacheKey: 'ping' });
      const domain = 'Connected';
      if (dot) {
        dot.classList.remove('offline');
        dot.classList.add('online');
        dot.title = domain;
      }
      if (pill) {
        pill.hidden = true;
        pill.title = domain;
        const label = pill.querySelector('.server-pill-label');
        if (label) label.textContent = '';
      }
    } catch {
      if (dot) {
        dot.classList.remove('online');
        dot.classList.add('offline');
        dot.title = 'Reconnecting';
      }
      if (pill) {
        pill.hidden = true;
        pill.title = 'Reconnecting';
        const label = pill.querySelector('.server-pill-label');
        if (label) label.textContent = '';
      }
    }
  }

  function loadHomeData() {
    checkPingStatus();
    loadHomeSection('row-latest', '/api/category?cat=all&page=1', 'home_latest', {
      filterMoviesOnly: true,
      sortNewest: true,
      onResults: (items) => {
        if (!heroSlides.length) setHeroSlides(items);
      }
    });
    loadHomeSection('row-trending', '/api/trending?limit=24', 'home_trending', {
      filterMoviesOnly: true,
      onResults: (items) => {
        state.trendingPool = items.slice(0, 12);
        renderSearchDiscovery();
        if (!heroSlides.length) setHeroSlides(items);
      }
    });
    loadHomeSection('row-popular', '/api/category?cat=top_rated&page=1', 'home_popular', {
      filterMoviesOnly: true
    });
    loadHomeSection('row-featured', '/api/featured?limit=24', 'home_featured', {
      filterMoviesOnly: true,
      onResults: (items) => {
        setHeroSlides(items);
      }
    });
    loadHomeSection('row-latest-series', '/api/category?cat=web-series&page=1', 'home_latest_series', {
      filterMoviesOnly: false,
      sortNewest: true
    });
    loadWorldwideSection('worldwide');
  }

  // ========================================================================
  // MOVIES & WEB SERIES CATALOG PAGES
  // ========================================================================
  async function loadMoviesCatalog(category = 'all', reset = true) {
    state.moviesCat = category;
    if (reset) {
      state.moviesPage = 1;
      state.moviesLoadedCount = 0;
    }

    const grid = $('#grid-movies');
    const emptyEl = $('#movies-empty');
    const moreWrap = $('#movies-load-more-wrap');
    const moreBtn = $('#movies-load-more-btn');
    const countBadge = $('#movies-count-badge');

    if (emptyEl) emptyEl.hidden = true;
    if (reset) {
      if (moreWrap) moreWrap.hidden = true;
      if (countBadge) countBadge.textContent = 'Loading...';
      renderSkeletons(grid, 12);
    } else if (moreBtn) {
      moreBtn.disabled = true;
      moreBtn.textContent = 'Loading...';
    }

    try {
      let endpoint = `/api/category?cat=${encodeURIComponent(category)}&page=${state.moviesPage}`;
      if (category === 'featured') endpoint = '/api/featured?limit=40';
      else if (category === 'trending') endpoint = '/api/trending?limit=30';

      const data = await apiGet(endpoint, { cacheKey: `cat_${category}_${state.moviesPage}` });
      let items = deduplicateItems((data?.results || []).map(normalizeItem).filter(Boolean));
      if (category === 'all') items = sortByReleaseDateDesc(items);

      if (reset && items.length === 0) {
        grid.innerHTML = '';
        if (emptyEl) emptyEl.hidden = false;
        if (countBadge) countBadge.textContent = '0 titles';
      } else {
        renderPosterCollection(grid, items, { append: !reset });
        state.moviesLoadedCount = (state.moviesLoadedCount || 0) + items.length;
        if (countBadge) countBadge.textContent = `${state.moviesLoadedCount} titles`;
        const canPaginate = category !== 'featured' && category !== 'trending' && items.length >= 12;
        if (moreWrap) moreWrap.hidden = !canPaginate;
      }
    } catch {
      if (reset) {
        grid.innerHTML = '';
        if (emptyEl) emptyEl.hidden = false;
        if (countBadge) countBadge.textContent = 'Unavailable';
      } else {
        showToast('Failed to load more movies.');
      }
    } finally {
      if (moreBtn) {
        moreBtn.disabled = false;
        moreBtn.textContent = 'Load More';
      }
    }
  }

  async function loadSeriesCatalog(category = 'web-series', reset = true) {
    state.seriesCat = category;
    if (reset) {
      state.seriesPage = 1;
      state.seriesLoadedCount = 0;
    }

    const grid = $('#grid-series');
    const emptyEl = $('#series-empty');
    const moreWrap = $('#series-load-more-wrap');
    const moreBtn = $('#series-load-more-btn');
    const countBadge = $('#series-count-badge');

    if (emptyEl) emptyEl.hidden = true;
    if (reset) {
      if (moreWrap) moreWrap.hidden = true;
      if (countBadge) countBadge.textContent = 'Loading...';
      renderSkeletons(grid, 12);
    } else if (moreBtn) {
      moreBtn.disabled = true;
      moreBtn.textContent = 'Loading...';
    }

    try {
      const endpoint = `/api/category?cat=${encodeURIComponent(category)}&page=${state.seriesPage}`;
      const data = await apiGet(endpoint, { cacheKey: `series_${category}_${state.seriesPage}` });
      const items = deduplicateItems((data?.results || []).map(normalizeItem).filter(Boolean));

      if (reset && items.length === 0) {
        grid.innerHTML = '';
        if (emptyEl) emptyEl.hidden = false;
        if (countBadge) countBadge.textContent = '0 series';
      } else {
        renderPosterCollection(grid, items, { append: !reset });
        state.seriesLoadedCount = (state.seriesLoadedCount || 0) + items.length;
        if (countBadge) countBadge.textContent = `${state.seriesLoadedCount} series`;
        if (moreWrap) moreWrap.hidden = items.length < 12;
      }
    } catch {
      if (reset) {
        grid.innerHTML = '';
        if (emptyEl) emptyEl.hidden = false;
        if (countBadge) countBadge.textContent = 'Unavailable';
      } else {
        showToast('Failed to load more series.');
      }
    } finally {
      if (moreBtn) {
        moreBtn.disabled = false;
        moreBtn.textContent = 'Load More';
      }
    }
  }

  // ========================================================================
  // FULL-SCREEN SEARCH PAGE & LIVE FILTERING (ALL / MOVIES / SERIES / ANIME)
  // ========================================================================
  function itemMatchesSearchFilter(item, filter) {
    if (!item || !filter || filter === 'all') return true;
    const hay = `${item.title || ''} ${item.full_title || ''} ${item.caption || ''} ${item.slug || ''}`.toLowerCase();
    const isSeriesItem = item.media_type === 'tv' || /\b(season\s*\d+|s\d{1,2}\b|web[\s-]*series|episode|ep\s*\d+|kdrama|k-drama)\b/i.test(hay);
    const isAnimeItem = /\b(anime|crunchyroll|donghua|sub[\s+]*dub|naruto|one piece|jujutsu|demon slayer|attack on titan|solo leveling|dragon ball|bleach|chainsaw man|death note|my hero|tokyo revengers|black clover|hunter x hunter)\b/i.test(hay)
      || /anime/i.test(item.slug || '')
      || /anime/i.test(item.caption || '');
    if (filter === 'movies') return !isSeriesItem;
    if (filter === 'series') return isSeriesItem;
    if (filter === 'anime') return isAnimeItem;
    return true;
  }

  function renderSearchView() {
    const query = ($('#search-input')?.value || '').trim();
    const filter = state.searchFilter || 'all';
    const titleEl = $('#search-results-title');
    const subEl = $('#search-results-subtitle');
    const grid = $('#grid-search');
    const emptyEl = $('#search-empty');
    const emptyTitle = $('#search-empty-title');
    const emptyText = $('#search-empty-text');
    const retryBtn = $('#search-retry-btn');

    const sourceList = query ? state.searchRawResults : state.searchBrowsePool;
    const filtered = filterCatalogItems(sourceList).filter((item) => itemMatchesSearchFilter(item, filter));
    const disc = $('#search-discovery');
    if (disc) disc.hidden = Boolean(query);

    if (emptyEl) emptyEl.hidden = true;
    if (retryBtn) retryBtn.hidden = true;

    const filterTitles = {
      all: query ? t('searchResults') : t('trendingTitles'),
      movies: query ? t('searchResults') : t('popularMovies'),
      series: query ? t('searchResults') : t('latestSeries'),
      anime: query ? t('searchResults') : t('animeAnimated')
    };
    if (titleEl) titleEl.textContent = filterTitles[filter] || t('searchResults');
    if (subEl) subEl.textContent = t('foundCount', { count: filtered.length });

    if (filtered.length === 0) {
      if (grid) grid.innerHTML = '';
      if (emptyTitle) {
        emptyTitle.textContent = query
          ? `No matching ${filter === 'all' ? 'titles' : filter} found`
          : `No ${filter === 'all' ? 'titles' : filter} loaded yet`;
      }
      if (emptyText) {
        emptyText.textContent = query
          ? 'Try another filter tab or search with a different title.'
          : 'Type a movie, web series, or anime name above to search.';
      }
      if (emptyEl) emptyEl.hidden = false;
      return;
    }

    renderPosterCollection(grid, filtered);
  }

  async function loadDefaultSearchBrowse() {
    const filter = state.searchFilter || 'all';
    const loadingEl = $('#search-loading');
    const grid = $('#grid-search');
    const emptyEl = $('#search-empty');
    if (emptyEl) emptyEl.hidden = true;

    let endpoint = '/api/featured?limit=24';
    if (filter === 'series') endpoint = '/api/category?cat=web-series&page=1';
    else if (filter === 'anime') endpoint = '/api/category?cat=anime&page=1';

    let spinnerTimer = null;
    if (grid && grid.children.length === 0) {
      spinnerTimer = setTimeout(() => {
        if (loadingEl) loadingEl.hidden = false;
        renderSkeletons(grid, 6);
      }, 150);
    }

    try {
      const data = await apiGet(endpoint, { cacheKey: `search_browse_${filter}`, timeout: 15000 });
      clearTimeout(spinnerTimer);
      if (loadingEl) loadingEl.hidden = true;
      const items = deduplicateItems((data?.results || []).map(normalizeItem).filter(Boolean));
      state.searchBrowsePool = items;
      if (!($('#search-input')?.value || '').trim()) {
        renderSearchView();
      }
    } catch {
      clearTimeout(spinnerTimer);
      if (loadingEl) loadingEl.hidden = true;
      if (!($('#search-input')?.value || '').trim()) {
        renderSearchView();
      }
    }
  }

  function openSearchPage() {
    if (state.currentPage !== 'search') {
      state.searchReturnPage = state.currentPage || 'home';
    }
    showPage('search');

    const searchInput = $('#search-input');
    const clearBtn = $('#search-clear-btn');
    const curVal = searchInput?.value || '';
    if (clearBtn) clearBtn.hidden = !curVal.trim();

    if (curVal.trim().length >= 2 && state.searchRawResults.length > 0) {
      renderSearchView();
    } else if (curVal.trim().length >= 2) {
      executeSearch(curVal.trim());
    } else {
      loadDefaultSearchBrowse();
    }
    renderSearchDiscovery();

    requestAnimationFrame(() => {
      searchInput?.focus();
    });
  }

  function closeSearchPage() {
    if (state.searchAbort) state.searchAbort.abort();
    const target = state.searchReturnPage && !['search', 'details'].includes(state.searchReturnPage)
      ? state.searchReturnPage
      : 'home';
    showPage(target);
  }

  async function executeSearch(query) {
    const clean = query.trim();
    if (!clean) {
      state.searchRawResults = [];
      loadDefaultSearchBrowse();
      return;
    }

    state.lastSearchQuery = clean;
    SearchHistory.record(clean);
    const sugBox = $('#search-suggestions');
    if (sugBox) sugBox.hidden = true;
    if (state.searchAbort) {
      state.searchAbort.abort();
    }
    state.searchAbort = new AbortController();

    if (state.currentPage !== 'search') {
      showPage('search');
    }

    const titleEl = $('#search-results-title');
    const subEl = $('#search-results-subtitle');
    const loadingEl = $('#search-loading');
    const grid = $('#grid-search');
    const emptyEl = $('#search-empty');
    const emptyTitle = $('#search-empty-title');
    const emptyText = $('#search-empty-text');
    const retryBtn = $('#search-retry-btn');

    if (titleEl) titleEl.textContent = 'Search Results';
    if (subEl) subEl.textContent = 'Searching...';
    if (emptyEl) emptyEl.hidden = true;
    if (retryBtn) retryBtn.hidden = true;

    let spinnerTimer = setTimeout(() => {
      if (loadingEl) loadingEl.hidden = false;
      renderSkeletons(grid, 6);
    }, 150);

    try {
      const data = await apiGet(`/api/search?q=${encodeURIComponent(clean)}`, {
        signal: state.searchAbort.signal,
        cacheKey: `search_${clean.toLowerCase()}`
      });

      clearTimeout(spinnerTimer);
      if (loadingEl) loadingEl.hidden = true;

      const qLower = clean.toLowerCase();
      const rawTokens = qLower.split(/\s+/).filter((t) => t.length >= 2);
      const qTokensFiltered = rawTokens.filter((t) => !/^(4k|2160p|ds4k|uhd|hd|movie|movies)$/.test(t));
      const qTokens = qTokensFiltered.length > 0 ? qTokensFiltered : rawTokens;
      const matchesTokens = (item) => {
        const hay = `${item.title} ${item.full_title} ${item.caption} ${item.slug}`.toLowerCase();
        if (qTokens.length === 0) return hay.includes(qLower);
        return qTokens.some((tok) => hay.includes(tok));
      };

      const rawResults = (data?.results || []).map(normalizeItem).filter(Boolean);
      let validResults = deduplicateItems(
        rawResults.filter((item) => {
          if (!item.is_database) return true;
          return matchesTokens(item);
        })
      );

      if (validResults.length > 24 && !validResults.some(matchesTokens)) {
        validResults = [];
      }

      state.searchRawResults = validResults;
      renderSearchView();
    } catch (err) {
      clearTimeout(spinnerTimer);
      if (loadingEl) loadingEl.hidden = true;
      if (err.name === 'AbortError') return;

      state.searchRawResults = [];
      if (grid) grid.innerHTML = '';
      if (subEl) subEl.textContent = 'Found: 0';
      if (emptyTitle) emptyTitle.textContent = 'Unable to complete search';
      if (emptyText) emptyText.textContent = `Scraper request error: ${err.message}`;
      if (retryBtn) {
        retryBtn.hidden = false;
        retryBtn.onclick = () => {
          responseCache.delete(`search_${clean.toLowerCase()}`);
          executeSearch(clean);
        };
      }
      if (emptyEl) emptyEl.hidden = false;
    }
  }

  function onSearchInput(value) {
    clearTimeout(state.searchDebounce);
    const clearBtn = $('#search-clear-btn');
    if (clearBtn) clearBtn.hidden = !value.trim();

    const clean = value.trim();
    renderLiveSuggestions(clean);
    if (!clean) {
      if (state.searchAbort) state.searchAbort.abort();
      state.searchRawResults = [];
      loadDefaultSearchBrowse();
      return;
    }

    if (clean.length < 2) {
      return;
    }

    state.searchDebounce = setTimeout(() => {
      executeSearch(clean);
    }, 280);
  }

  // ========================================================================
  // MOVIE DETAILS PAGE
  // ========================================================================
  function syncDetailWatchlistBtn() {
    const btn = $('#detail-watchlist-btn');
    if (!btn || !state.currentDetail) return;
    btn.textContent = isInWatchlist(state.currentDetail) ? '✓ In Watch List' : '+ Watch List';
  }

  function populateDetailView(movie, detailsData) {
    const cleanDetailPoster = detailsData ? sanitizePosterUrl(detailsData.poster) : '';
    const cleanCardPoster = sanitizePosterUrl(movie.poster);
    const merged = {
      ...movie,
      poster: cleanDetailPoster || cleanCardPoster,
      ...(detailsData ? {
        title: detailsData.title || movie.title,
        full_title: detailsData.full_title || movie.full_title || movie.title,
        poster: cleanDetailPoster || cleanCardPoster,
        year: detailsData.year ? String(detailsData.year) : movie.year,
        rating: (detailsData.rating && detailsData.rating !== 'N/A') ? String(detailsData.rating) : movie.rating,
        storyline: detailsData.storyline || '',
        stream_players: detailsData.stream_players || [],
        download_links: detailsData.download_links || [],
        media_type: detailsData.media_type || movie.media_type
      } : {})
    };

    const parsedLangs = parseLanguagesFromText(merged.full_title, merged.audio);
    const parsedQuals = parseQualitiesFromText(merged.full_title, merged.qualities);
    if (merged.download_links?.length) {
      merged.download_links.forEach((dl) => {
        if (dl.quality && dl.quality !== 'Unknown' && !parsedQuals.includes(dl.quality)) {
          parsedQuals.push(dl.quality);
        }
      });
    }

    merged.audio = parsedLangs;
    merged.qualities = parsedQuals;
    state.currentDetail = merged;

    const heroBg = $('#detail-hero-bg');
    const posterImg = $('#detail-poster');
    if (heroBg) {
      heroBg.style.backgroundImage = merged.poster ? `url("${merged.poster}")` : 'none';
    }
    if (posterImg) {
      posterImg.alt = merged.title;
      applyResilientPoster(posterImg, merged, { bgEl: heroBg });
    }

    $('#detail-title').textContent = merged.title;
    const fullTitleEl = $('#detail-full-title');
    if (merged.full_title && merged.full_title !== merged.title) {
      fullTitleEl.textContent = merged.full_title;
      fullTitleEl.hidden = false;
    } else {
      fullTitleEl.hidden = true;
    }

    // Release Year, Rating, Language, Genre, and Available Quality cards removed per user request
    $('#detail-description').textContent =
      merged.storyline || merged.caption || 'No synopsis was provided by the source for this release.';

    $('#detail-watch-btn').onclick = () => playFromScraper(merged);
    $('#detail-watchlist-btn').onclick = () => toggleWatchlist(merged);
    $('#detail-download-btn').onclick = () => initiateMovieDownload(merged);
    syncDetailWatchlistBtn();

    // Strict Single-Server Rule:
    // For movies, only one direct HDHub4u stream runs via "Watch Now" — no extra server mirrors list.
    // For Web Series, render clean episode rows here when available.
    const sourcesBox = $('#detail-sources');
    const sourcesList = $('#detail-sources-list');
    const sourcesTitle = $('#detail-sources-title');
    sourcesList.innerHTML = '';

    const players = merged.stream_players || [];
    if (merged.media_type === 'tv' && players.length > 0) {
      if (sourcesTitle) sourcesTitle.textContent = 'Episodes';

      players.forEach((p, idx) => {
        const row = document.createElement('div');
        row.className = 'source-row';
        row.innerHTML = `
          <div class="source-row-meta">
            <span class="source-row-title">${escapeHtml(p.name || p.label || `Episode ${idx + 1}`)}</span>
            <span class="source-row-sub">Direct HD Stream</span>
          </div>
          <button type="button" class="btn btn-red btn-sm">Play Episode</button>
        `;
        row.querySelector('button').addEventListener('click', () => playFromScraper(merged, idx));
        sourcesList.appendChild(row);
      });

      sourcesBox.hidden = false;
    } else {
      sourcesBox.hidden = true;
    }
  }

  async function openMovieDetails(movie) {
    if (!movie) return;
    const targetSlug = movie.slug || movie.id;
    showPage('details');

    const skeleton = $('#detail-skeleton');
    const errorEl = $('#detail-error');
    const contentEl = $('#detail-content');

    contentEl.hidden = true;
    errorEl.hidden = true;
    skeleton.hidden = false;

    try {
      const data = await apiGet(
        `/api/details?url=${encodeURIComponent(targetSlug)}&title=${encodeURIComponent(movie.title || '')}`,
        { timeout: 16000, cacheKey: `details_${normalizeMovieKey(targetSlug)}` }
      );
      const details = data?.details || data?.data;
      if (!details) {
        throw new Error('Title details not found on scraper.');
      }
      skeleton.hidden = true;
      populateDetailView(movie, details);
      contentEl.hidden = false;
      // Pre-warm single-server stream + playlists immediately so "Watch Movie" starts fast
      if (state.currentPage === 'details' && state.currentDetail) {
        prewarmMovieStream(state.currentDetail);
      }
    } catch (err) {
      skeleton.hidden = true;
      // If we already have core metadata from the card, still allow viewing & playing via scraper streams
      if (movie.slug && movie.title) {
        populateDetailView(movie, null);
        contentEl.hidden = false;
        if (state.currentPage === 'details' && state.currentDetail) {
          prewarmMovieStream(state.currentDetail);
        }
      } else {
        $('#detail-error-msg').textContent = err.message || 'Could not load details.';
        errorEl.hidden = false;
        $('#detail-retry-btn').onclick = () => openMovieDetails(movie);
      }
    }
  }

  // ========================================================================
  // BUILT-IN HTML5 + HLS.JS VIDEO PLAYER (CINEMA OVERLAY + SINGLE SERVER)
  // ========================================================================
  const Player = {
    hls: null,
    servers: [],
    currentServerIdx: 0,
    isSeries: false,
    currentMovie: null,
    activeObjectUrl: null,
    subObjectUrl: null,
    watchdogTimer: null,
    controlsHideTimer: null,
    loadingDelayTimer: null,
    seekFeedbackTimer: null,
    resumeChipTimer: null,
    upNextTimer: null,
    unlockHintTimer: null,
    CONTROLS_HIDE_MS: 3500,
    lastMouseX: -1,
    lastMouseY: -1,
    lastSubMode: 'en',
    subMode: 'off',
    playbackRate: 1,
    brightness: 1,
    preferredQualityHeight: -1,
    openPopoverId: null,
    isLocked: false,
    hasVideoFrame: false,
    lastProgressSavedAt: 0,
    isSeeking: false,
    touchTapHandledAt: 0,
    bound: false,

    saveCurrentProgress(force = false) {
      const video = $('#video-player');
      if (!video || !this.currentMovie) return;
      const now = Date.now();
      if (!force && now - this.lastProgressSavedAt < 3000) return;
      const cur = video.currentTime || 0;
      const dur = Number.isFinite(video.duration) ? video.duration : 0;
      if (cur < 3) return;
      this.lastProgressSavedAt = now;
      const epName = this.servers[this.currentServerIdx]?.name || '';
      PlaybackProgress.save(this.currentMovie, this.currentServerIdx, cur, dur, epName);
    },

    showFeedback(text, side = 'center') {
      const el = $('#player-seek-feedback');
      if (!el) return;
      el.textContent = text;
      el.classList.remove('left', 'right');
      if (side === 'left' || side === 'right') el.classList.add(side);
      el.hidden = false;
      clearTimeout(this.seekFeedbackTimer);
      this.seekFeedbackTimer = setTimeout(() => {
        el.hidden = true;
      }, 720);
    },

    showResumeChip(sec) {
      const chip = $('#player-resume-chip');
      const txt = $('#player-resume-text');
      if (!chip || !txt || sec < 5) return;
      txt.textContent = `Resumed at ${formatTime(sec)}`;
      chip.hidden = false;
      clearTimeout(this.resumeChipTimer);
      this.resumeChipTimer = setTimeout(() => {
        chip.hidden = true;
      }, 6500);
    },

    hideResumeChip() {
      clearTimeout(this.resumeChipTimer);
      this.resumeChipTimer = null;
      const chip = $('#player-resume-chip');
      if (chip) chip.hidden = true;
    },

    closePopovers() {
      const ids = ['player-speed-menu', 'player-quality-menu', 'player-audio-sub-menu', 'player-episodes-menu'];
      ids.forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.hidden = true;
      });
      ['player-speed-btn', 'player-quality-btn', 'player-audio-sub-btn', 'player-episodes-btn'].forEach((id) => {
        const btn = document.getElementById(id);
        if (btn) {
          btn.classList.remove('active');
          btn.setAttribute('aria-expanded', 'false');
        }
      });
      this.openPopoverId = null;
    },

    openPopover(menuId, triggerBtnId) {
      if (this.isLocked) {
        this.flashUnlockPill();
        return;
      }
      const wasOpen = this.openPopoverId === menuId;
      this.closePopovers();
      if (wasOpen) {
        this.showControls(true);
        return;
      }
      const menu = document.getElementById(menuId);
      const trigger = document.getElementById(triggerBtnId);
      if (!menu) return;
      if (menuId === 'player-episodes-menu') this.renderEpisodesMenu();
      menu.hidden = false;
      this.openPopoverId = menuId;
      if (trigger) {
        trigger.classList.add('active');
        trigger.setAttribute('aria-expanded', 'true');
      }
      this.showControls(false);
    },

    flashUnlockPill() {
      const wrap = $('#player-unlock-wrap');
      if (!wrap || !this.isLocked) return;
      wrap.hidden = false;
      clearTimeout(this.unlockHintTimer);
      this.unlockHintTimer = setTimeout(() => {
        if (this.isLocked) wrap.hidden = true;
      }, 2600);
    },

    setLocked(locked) {
      const modal = $('#player-modal');
      const wrap = $('#player-unlock-wrap');
      this.isLocked = Boolean(locked);
      clearTimeout(this.unlockHintTimer);
      this.unlockHintTimer = null;
      if (modal) modal.classList.toggle('is-locked', this.isLocked);
      if (this.isLocked) {
        this.closePopovers();
        this.hideControls();
        this.flashUnlockPill();
        this.showFeedback('Screen Locked');
      } else {
        if (wrap) wrap.hidden = true;
        this.showControls(true);
        this.showFeedback('Unlocked');
      }
    },

    setBrightness(val, showToastFeedback = true) {
      const video = $('#video-player');
      const fill = $('#player-brightness-fill');
      const track = $('#player-brightness-track');
      const clamped = Math.max(0.3, Math.min(1.5, Number(val) || 1));
      this.brightness = clamped;
      if (video) {
        video.style.filter = Math.abs(clamped - 1) < 0.01 ? '' : `brightness(${clamped.toFixed(2)})`;
      }
      const pct = Math.max(0, Math.min(100, ((clamped - 0.3) / 1.2) * 100));
      if (fill) fill.style.height = `${pct.toFixed(1)}%`;
      if (track) track.setAttribute('aria-valuenow', String(Math.round(clamped * 100)));
      try { localStorage.setItem(BRIGHTNESS_KEY, clamped.toFixed(2)); } catch {}
      if (showToastFeedback) {
        this.showFeedback(`Brightness ${Math.round(clamped * 100)}%`, 'left');
      }
    },

    setVolume(v, showToastFeedback = true) {
      const video = $('#video-player');
      const vol = $('#player-vol');
      const fill = $('#player-vol-fill');
      const track = $('#player-vol-track');
      if (!video) return;
      const clamped = Math.max(0, Math.min(1, Number(v)));
      video.volume = clamped;
      video.muted = clamped <= 0.01;
      if (vol) vol.value = String(clamped.toFixed(2));
      try { localStorage.setItem(VOLUME_KEY, String(clamped)); } catch {}
      const displayPct = video.muted ? 0 : Math.round(clamped * 100);
      if (fill) {
        fill.style.height = `${displayPct}%`;
        fill.classList.toggle('is-muted', video.muted);
      }
      if (track) track.setAttribute('aria-valuenow', String(displayPct));
      this.updateVolumeIcon();
      if (showToastFeedback) {
        this.showFeedback(video.muted ? 'Muted' : `Vol ${displayPct}%`, 'right');
      }
    },

    syncVolumeVisual() {
      const video = $('#video-player');
      const vol = $('#player-vol');
      const fill = $('#player-vol-fill');
      const track = $('#player-vol-track');
      if (!video) return;
      const pct = video.muted ? 0 : Math.round((video.volume ?? 1) * 100);
      if (vol) vol.value = String((video.volume ?? 1).toFixed(2));
      if (fill) {
        fill.style.height = `${pct}%`;
        fill.classList.toggle('is-muted', video.muted || pct === 0);
      }
      if (track) track.setAttribute('aria-valuenow', String(pct));
      this.updateVolumeIcon();
    },

    bindVerticalTrack(hitEl, onRatio, onDone) {
      if (!hitEl) return;
      let activePointerId = null;

      const calcRatio = (clientY) => {
        const rect = hitEl.getBoundingClientRect();
        if (rect.height <= 0) return 0.5;
        return Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
      };

      hitEl.addEventListener('pointerdown', (e) => {
        if (this.isLocked) return;
        e.preventDefault();
        e.stopPropagation();
        activePointerId = e.pointerId;
        hitEl.classList.add('dragging');
        hitEl.setPointerCapture?.(e.pointerId);
        this.showControls(false);
        onRatio(calcRatio(e.clientY));
      });

      hitEl.addEventListener('pointermove', (e) => {
        if (activePointerId !== e.pointerId) return;
        e.preventDefault();
        e.stopPropagation();
        onRatio(calcRatio(e.clientY));
      });

      const finish = (e) => {
        if (activePointerId !== e.pointerId) return;
        e.stopPropagation();
        activePointerId = null;
        hitEl.classList.remove('dragging');
        if (onDone) onDone();
        this.showControls(true);
      };

      hitEl.addEventListener('pointerup', finish);
      hitEl.addEventListener('pointercancel', finish);
      hitEl.addEventListener('keydown', (e) => {
        if (this.isLocked) return;
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const cur = Number(hitEl.getAttribute('aria-valuenow') || '50');
          const min = Number(hitEl.getAttribute('aria-valuemin') || '0');
          const max = Number(hitEl.getAttribute('aria-valuemax') || '100');
          const step = e.key === 'ArrowUp' ? 5 : -5;
          const ratio = Math.max(0, Math.min(1, (cur + step - min) / Math.max(1, max - min)));
          onRatio(ratio);
          this.showControls(true);
        }
      });
    },

    setSpeed(rate, showMsg = true) {
      const video = $('#video-player');
      const label = $('#player-speed-label');
      const r = [0.5, 0.75, 1, 1.25, 1.5, 2].includes(Number(rate)) ? Number(rate) : 1;
      this.playbackRate = r;
      if (video) video.playbackRate = r;
      if (label) label.textContent = `${r}x`;
      try { localStorage.setItem(SPEED_KEY, String(r)); } catch {}
      document.querySelectorAll('#player-speed-list [data-speed]').forEach((btn) => {
        btn.classList.toggle('active', Math.abs(parseFloat(btn.dataset.speed) - r) < 0.01);
      });
      if (showMsg) this.showFeedback(`${r}x`);
    },

    updateEpisodeNav() {
      const epBtn = $('#player-episodes-btn');
      const nextBtn = $('#player-next-ep-btn');
      const hasEpisodes = this.isSeries && this.servers.length > 0;
      const hasNext = this.isSeries && (this.currentServerIdx + 1 < this.servers.length);
      if (epBtn) epBtn.hidden = !hasEpisodes;
      if (nextBtn) {
        nextBtn.hidden = !hasNext;
        if (hasNext) {
          const nextTitle = this.servers[this.currentServerIdx + 1]?.name || `Episode ${this.currentServerIdx + 2}`;
          nextBtn.title = `Next: ${nextTitle} (N)`;
        }
      }
    },

    renderEpisodesMenu() {
      const list = $('#player-episodes-list');
      if (!list) return;
      list.innerHTML = '';
      if (!this.isSeries || this.servers.length === 0) {
        list.innerHTML = '<div class="player-opt">Single Movie Stream</div>';
        return;
      }
      this.servers.forEach((srv, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `player-opt${idx === this.currentServerIdx ? ' active' : ''}`;
        const epTitle = srv.name || `Episode ${idx + 1}`;
        const saved = this.currentMovie ? PlaybackProgress.get(this.currentMovie, idx) : null;
        const tagText = idx === this.currentServerIdx
          ? 'Playing'
          : (saved && saved.time > 10 ? formatTime(saved.time) : '');
        btn.innerHTML = `<span>${escapeHtml(epTitle)}</span>${tagText ? `<span class="player-opt-tag">${escapeHtml(tagText)}</span>` : ''}`;
        btn.addEventListener('click', () => {
          this.closePopovers();
          if (idx !== this.currentServerIdx) {
            this.saveCurrentProgress(true);
            this.loadServerAt(idx, null);
          }
          this.showControls(true);
        });
        list.appendChild(btn);
      });
    },

    hideUpNext() {
      clearInterval(this.upNextTimer);
      this.upNextTimer = null;
      const box = $('#player-upnext');
      if (box) box.hidden = true;
    },

    showUpNext() {
      if (!state.settings.autoPlayNext) return;
      if (!this.isSeries || this.currentServerIdx + 1 >= this.servers.length) return;
      const box = $('#player-upnext');
      const titleEl = $('#player-upnext-title');
      if (!box || !titleEl) return;

      const nextIdx = this.currentServerIdx + 1;
      const nextName = this.servers[nextIdx]?.name || `Episode ${nextIdx + 1}`;
      let secs = 5;
      titleEl.textContent = `${nextName} in ${secs}s`;
      box.hidden = false;

      clearInterval(this.upNextTimer);
      this.upNextTimer = setInterval(() => {
        secs--;
        if (secs <= 0) {
          this.hideUpNext();
          this.nextEpisode();
          return;
        }
        titleEl.textContent = `${nextName} in ${secs}s`;
      }, 1000);
    },

    nextEpisode() {
      if (!this.isSeries || this.currentServerIdx + 1 >= this.servers.length) return;
      this.closePopovers();
      this.saveCurrentProgress(true);
      this.hideUpNext();
      this.loadServerAt(this.currentServerIdx + 1, 0);
    },

    seekRelative(deltaSecs, side = 'center') {
      if (this.isLocked) {
        this.flashUnlockPill();
        return;
      }
      const video = $('#video-player');
      if (!video) return;
      const dur = Number.isFinite(video.duration) ? video.duration : Infinity;
      const nextTime = Math.max(0, Math.min(dur, (video.currentTime || 0) + deltaSecs));
      video.currentTime = nextTime;
      const label = deltaSecs < 0 ? `↺ ${Math.abs(deltaSecs)}s` : `${deltaSecs}s ↻`;
      this.showFeedback(label, side);
      this.showControls();
    },

    stepSpeed(delta) {
      if (this.isLocked) {
        this.flashUnlockPill();
        return;
      }
      const rates = [0.5, 0.75, 1, 1.25, 1.5, 2];
      let idx = rates.findIndex((r) => Math.abs(r - this.playbackRate) < 0.05);
      if (idx < 0) idx = 2;
      idx = Math.max(0, Math.min(rates.length - 1, idx + delta));
      this.setSpeed(rates[idx], true);
      this.showControls();
    },

    toggleSubtitles() {
      if (this.isLocked) {
        this.flashUnlockPill();
        return;
      }
      if (this.subMode === 'off') {
        const nextMode = this.lastSubMode && this.lastSubMode !== 'off' ? this.lastSubMode : 'en';
        this.applySubtitleMode(nextMode);
        this.showFeedback('CC: On');
      } else {
        this.lastSubMode = this.subMode;
        this.applySubtitleMode('off');
        this.showFeedback('CC: Off');
      }
      this.showControls();
    },

    async triggerCast() {
      const video = $('#video-player');
      if (!video) return;
      this.showControls();
      if (video.remote && typeof video.remote.prompt === 'function') {
        try {
          await video.remote.prompt();
          return;
        } catch (err) {
          if (err?.name === 'AbortError') return;
        }
      }
      if (typeof video.webkitShowPlaybackTargetPicker === 'function') {
        try {
          video.webkitShowPlaybackTargetPicker();
          return;
        } catch {}
      }
      showToast('Use your browser Cast menu (⋮ -> Cast) or AirPlay to stream on TV.');
    },

    async togglePiP() {
      const video = $('#video-player');
      const pipBtn = $('#player-pip-btn');
      if (!video) return;
      this.showControls();
      try {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
          pipBtn?.classList.remove('active');
          return;
        }
        if (document.pictureInPictureEnabled && typeof video.requestPictureInPicture === 'function') {
          await video.requestPictureInPicture();
          pipBtn?.classList.add('active');
          return;
        }
        if (typeof video.webkitSetPresentationMode === 'function') {
          const nextMode = video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture';
          video.webkitSetPresentationMode(nextMode);
          pipBtn?.classList.toggle('active', nextMode === 'picture-in-picture');
          return;
        }
      } catch {}
      showToast('Picture-in-Picture is unavailable once video has not started or is unsupported.');
    },

    hideControls() {
      clearTimeout(this.controlsHideTimer);
      this.controlsHideTimer = null;
      this.closePopovers();
      const modal = $('#player-modal');
      if (modal) modal.classList.remove('is-controls-visible');
    },

    showControls(autoHide = true) {
      const modal = $('#player-modal');
      const video = $('#video-player');
      if (!modal || modal.hidden) return;
      if (this.isLocked) {
        this.flashUnlockPill();
        return;
      }
      modal.classList.add('is-controls-visible');
      clearTimeout(this.controlsHideTimer);
      this.controlsHideTimer = null;
      if (
        autoHide &&
        !this.openPopoverId &&
        video &&
        !video.paused &&
        !this.isSeeking &&
        $('#player-error').hidden &&
        $('#player-loading').hidden
      ) {
        this.controlsHideTimer = setTimeout(() => {
          this.controlsHideTimer = null;
          if (
            this.isLocked ||
            this.openPopoverId ||
            !video ||
            video.paused ||
            this.isSeeking ||
            !$('#player-error').hidden ||
            !$('#player-loading').hidden
          ) {
            return;
          }
          modal.classList.remove('is-controls-visible');
        }, this.CONTROLS_HIDE_MS);
      }
    },

    updateBufferBar() {
      const video = $('#video-player');
      const fill = $('#player-buffer-fill');
      if (!video || !fill) return;
      const dur = Number.isFinite(video.duration) ? video.duration : 0;
      if (dur <= 0 || !video.buffered || video.buffered.length === 0) {
        fill.style.width = '0%';
        return;
      }
      try {
        const cur = video.currentTime || 0;
        let maxEnd = 0;
        for (let i = 0; i < video.buffered.length; i++) {
          const s = video.buffered.start(i);
          const e = video.buffered.end(i);
          if (cur >= s - 1 && e > maxEnd) maxEnd = e;
          else if (e > maxEnd && i === video.buffered.length - 1) maxEnd = e;
        }
        const pct = Math.max(0, Math.min(100, (maxEnd / dur) * 100));
        fill.style.width = `${pct.toFixed(1)}%`;
      } catch {}
    },

    updateFullscreenIcon() {
      const icon = $('#player-fs-icon');
      const btn = $('#player-fullscreen-btn');
      if (!icon) return;
      const isFs = Boolean(document.fullscreenElement);
      btn?.classList.toggle('active', isFs);
      icon.innerHTML = isFs
        ? '<rect x="3" y="4" width="18" height="16" rx="2"/><polyline points="17 11 14 11 14 8"/><line x1="18" y1="7" x2="14" y2="11"/><polyline points="7 13 10 13 10 16"/><line x1="6" y1="17" x2="10" y2="13"/>'
        : '<rect x="3" y="4" width="18" height="16" rx="2"/><polyline points="14 8 17 8 17 11"/><line x1="13" y1="12" x2="17" y2="8"/><polyline points="10 16 7 16 7 13"/><line x1="11" y1="12" x2="7" y2="16"/>';
    },

    toggleFullscreen() {
      const modal = $('#player-modal');
      const video = $('#video-player');
      if (!document.fullscreenElement) {
        if (modal?.requestFullscreen) {
          modal.requestFullscreen().catch(() => {
            video?.webkitEnterFullscreen?.();
          });
        } else if (video?.webkitEnterFullscreen) {
          video.webkitEnterFullscreen();
        }
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    },

    init() {
      if (this.bound) return;
      this.bound = true;

      const video = $('#video-player');
      const modal = $('#player-modal');
      const stage = $('#player-stage');
      const seek = $('#player-seek');
      const seekWrap = $('#player-seek-wrap');
      const seekFill = $('#player-seek-fill');
      const seekTip = $('#player-seek-tooltip');

      const savedVol = parseFloat(localStorage.getItem(VOLUME_KEY));
      if (!Number.isNaN(savedVol) && savedVol >= 0 && savedVol <= 1) {
        this.setVolume(savedVol, false);
      } else {
        this.syncVolumeVisual();
      }

      const savedBright = parseFloat(localStorage.getItem(BRIGHTNESS_KEY));
      if (!Number.isNaN(savedBright) && savedBright >= 0.3 && savedBright <= 1.5) {
        this.setBrightness(savedBright, false);
      } else {
        this.setBrightness(1, false);
      }

      const savedSpeed = parseFloat(localStorage.getItem(SPEED_KEY));
      if ([0.5, 0.75, 1, 1.25, 1.5, 2].includes(savedSpeed)) {
        this.setSpeed(savedSpeed, false);
      } else {
        this.setSpeed(1, false);
      }

      // Header buttons
      $('#player-close-btn')?.addEventListener('click', () => this.close());
      $('#player-close-err-btn')?.addEventListener('click', () => this.close());
      $('#player-speed-btn')?.addEventListener('click', () => this.openPopover('player-speed-menu', 'player-speed-btn'));
      $('#player-quality-btn')?.addEventListener('click', () => this.openPopover('player-quality-menu', 'player-quality-btn'));
      $('#player-fullscreen-btn')?.addEventListener('click', () => {
        this.toggleFullscreen();
        this.showControls();
      });
      $('#player-cast-btn')?.addEventListener('click', () => this.triggerCast());
      $('#player-pip-btn')?.addEventListener('click', () => this.togglePiP());

      document.addEventListener('fullscreenchange', () => this.updateFullscreenIcon());
      video.addEventListener('enterpictureinpicture', () => $('#player-pip-btn')?.classList.add('active'));
      video.addEventListener('leavepictureinpicture', () => $('#player-pip-btn')?.classList.remove('active'));

      // Center transport buttons
      $('#player-play-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.isLocked) {
          this.flashUnlockPill();
          return;
        }
        this.togglePlay();
        this.showControls();
      });
      $('#player-back10-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.seekRelative(-10, 'left');
      });
      $('#player-fwd10-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.seekRelative(10, 'right');
      });

      // Vertical Brightness & Volume bars
      this.bindVerticalTrack(
        $('#player-brightness-track'),
        (ratio) => this.setBrightness(0.3 + ratio * 1.2, true)
      );
      $('#player-brightness-reset')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setBrightness(1, true);
        this.showControls();
      });

      this.bindVerticalTrack(
        $('#player-vol-track'),
        (ratio) => this.setVolume(ratio, true)
      );
      $('#player-mute-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.isLocked) return;
        video.muted = !video.muted;
        if (!video.muted && video.volume <= 0.01) video.volume = 0.7;
        this.syncVolumeVisual();
        this.showFeedback(video.muted ? 'Muted' : `Vol ${Math.round((video.volume || 1) * 100)}%`, 'right');
        this.showControls();
      });

      // Bottom action bar & drawers
      $('#player-episodes-btn')?.addEventListener('click', () => this.openPopover('player-episodes-menu', 'player-episodes-btn'));
      $('#player-audio-sub-btn')?.addEventListener('click', () => this.openPopover('player-audio-sub-menu', 'player-audio-sub-btn'));
      $('#player-lock-btn')?.addEventListener('click', () => this.setLocked(true));
      $('#player-unlock-btn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setLocked(false);
      });
      $('#player-next-ep-btn')?.addEventListener('click', () => this.nextEpisode());
      $('#player-upnext-play-btn')?.addEventListener('click', () => this.nextEpisode());
      $('#player-upnext-cancel-btn')?.addEventListener('click', () => this.hideUpNext());

      $('#player-restart-btn')?.addEventListener('click', () => {
        if (video) {
          video.currentTime = 0;
          if (this.currentMovie) PlaybackProgress.clear(this.currentMovie, this.currentServerIdx);
          this.hideResumeChip();
          this.showFeedback('Restarted');
          video.play().catch(() => {});
        }
      });

      // Popover close buttons
      document.querySelectorAll('.player-popover [data-close-popover]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.closePopovers();
          this.showControls(true);
        });
      });

      // Speed options list
      document.querySelectorAll('#player-speed-list [data-speed]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.setSpeed(parseFloat(btn.dataset.speed), true);
          this.closePopovers();
          this.showControls(true);
        });
      });

      // Subtitles options list
      document.querySelectorAll('#player-sub-list [data-sub]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = btn.dataset.sub;
          if (val === 'custom') {
            $('#player-sub-file')?.click();
            return;
          }
          if (val !== 'off') this.lastSubMode = val;
          this.applySubtitleMode(val);
          this.showFeedback(val === 'off' ? 'Subtitles: Off' : 'Subtitles: English');
          this.closePopovers();
          this.showControls(true);
        });
      });

      $('#player-sub-file')?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const text = await file.text();
        const vttText = file.name.toLowerCase().endsWith('.srt')
          ? 'WEBVTT\n\n' + text.replace(/\r+/g, '').replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2')
          : text;

        if (this.subObjectUrl) URL.revokeObjectURL(this.subObjectUrl);
        this.subObjectUrl = URL.createObjectURL(new Blob([vttText], { type: 'text/vtt' }));
        const track = $('#player-vtt-track');
        track.src = this.subObjectUrl;
        this.lastSubMode = 'en';
        this.applySubtitleMode('en');
        this.closePopovers();
        this.showControls(true);
        showToast(`Loaded subtitle: ${file.name}`);
      });

      // Tap / Touch / Double-tap / Mouse stage interactions
      let lastTapTime = 0;
      let lastTapSide = '';
      const chromeSelector = '.player-controls, .player-header, .player-overlay, .player-upnext, .player-resume-chip, .player-popover, .player-vslider-box, .player-center-transport, .player-unlock-wrap';

      stage?.addEventListener('touchstart', (e) => {
        if (e.target.closest(chromeSelector)) return;
        const now = Date.now();
        this.touchTapHandledAt = now;

        if (this.isLocked) {
          this.flashUnlockPill();
          return;
        }
        if (this.openPopoverId) {
          this.closePopovers();
          this.showControls(true);
          return;
        }

        const rect = stage.getBoundingClientRect();
        const touchX = e.touches?.[0]?.clientX ?? rect.width / 2;
        const side = touchX < rect.left + rect.width * 0.42 ? 'left' : (touchX > rect.left + rect.width * 0.58 ? 'right' : 'center');
        if (side !== 'center' && now - lastTapTime < 300 && side === lastTapSide) {
          lastTapTime = 0;
          this.seekRelative(side === 'left' ? -10 : 10, side);
          return;
        }
        lastTapTime = now;
        lastTapSide = side;

        if (!modal.classList.contains('is-controls-visible')) {
          this.showControls(true);
        } else if (!video.paused) {
          this.hideControls();
        } else {
          this.showControls(false);
        }
      }, { passive: true });

      stage?.addEventListener('click', (e) => {
        if (e.target.closest(chromeSelector)) return;
        if (Date.now() - this.touchTapHandledAt < 500) return;

        if (this.isLocked) {
          this.flashUnlockPill();
          return;
        }
        if (this.openPopoverId) {
          this.closePopovers();
          this.showControls(true);
          return;
        }
        if (!modal.classList.contains('is-controls-visible')) {
          this.showControls(true);
        } else {
          this.togglePlay();
          this.showControls(true);
        }
      });

      stage?.addEventListener('dblclick', (e) => {
        if (this.isLocked || Date.now() - this.touchTapHandledAt < 650) return;
        if (e.target.closest(chromeSelector)) return;
        this.toggleFullscreen();
      });

      stage?.addEventListener('mousemove', (e) => {
        if (this.isLocked) return;
        if (e.sourceCapabilities?.firesTouchEvents) return;
        if (e.clientX === this.lastMouseX && e.clientY === this.lastMouseY) return;
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
        this.showControls(true);
      });

      // Seekbar scrub & tooltip
      seek.addEventListener('input', () => {
        if (this.isLocked) return;
        this.isSeeking = true;
        this.showControls(false);
        const pct = Math.max(0, Math.min(100, parseFloat(seek.value) || 0));
        if (seekFill) seekFill.style.width = `${pct}%`;
        if (Number.isFinite(video.duration) && video.duration > 0) {
          const targetTime = (pct / 100) * video.duration;
          $('#player-time-cur').textContent = formatTime(targetTime);
          if (seekTip) {
            seekTip.textContent = formatTime(targetTime);
            seekTip.style.left = `${pct}%`;
            seekTip.hidden = false;
          }
        }
      });

      seek.addEventListener('change', () => {
        this.isSeeking = false;
        if (seekTip) seekTip.hidden = true;
        if (Number.isFinite(video.duration) && video.duration > 0) {
          video.currentTime = (parseFloat(seek.value) / 100) * video.duration;
          this.saveCurrentProgress(true);
        }
        this.showControls(true);
      });

      seekWrap?.addEventListener('mousemove', (e) => {
        if (!seekTip || !Number.isFinite(video.duration) || video.duration <= 0) return;
        const rect = seekWrap.getBoundingClientRect();
        if (rect.width <= 0) return;
        const pct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
        seekTip.textContent = formatTime((pct / 100) * video.duration);
        seekTip.style.left = `${pct.toFixed(1)}%`;
        seekTip.hidden = false;
      });
      seekWrap?.addEventListener('mouseleave', () => {
        if (seekTip && !this.isSeeking) seekTip.hidden = true;
      });

      // Native video lifecycle events
      video.addEventListener('loadstart', () => {
        this.showLoading('Loading stream...');
        if (!this.isLocked) this.showControls(false);
      });
      video.addEventListener('waiting', () => {
        if (this.hasVideoFrame) {
          this.showLoadingDelayed('Buffering...', 350);
        } else {
          this.showLoading('Buffering stream...');
        }
      });
      video.addEventListener('playing', () => {
        this.hasVideoFrame = true;
        this.hideLoading();
        this.updatePlayIcon(false);
        this.showControls(true);
      });
      video.addEventListener('loadeddata', () => {
        this.hasVideoFrame = true;
        this.hideLoading();
      });
      video.addEventListener('canplay', () => this.hideLoading());
      video.addEventListener('canplaythrough', () => this.hideLoading());
      video.addEventListener('progress', () => this.updateBufferBar());
      video.addEventListener('pause', () => {
        this.updatePlayIcon(true);
        this.saveCurrentProgress(true);
        if (!this.isLocked) this.showControls(false);
      });
      video.addEventListener('play', () => {
        this.updatePlayIcon(false);
        this.hideUpNext();
        this.showControls(true);
      });
      video.addEventListener('ended', () => {
        this.updatePlayIcon(true);
        if (this.currentMovie) {
          PlaybackProgress.clear(this.currentMovie, this.currentServerIdx);
        }
        if (this.isSeries && this.currentServerIdx + 1 < this.servers.length) {
          if (this.isLocked) this.setLocked(false);
          this.showUpNext();
        } else if (!this.isLocked) {
          this.showControls(false);
        }
      });
      video.addEventListener('timeupdate', () => {
        if (!video.paused && video.readyState >= 3) {
          this.hasVideoFrame = true;
          this.hideLoading();
        }
        const cur = video.currentTime || 0;
        const dur = Number.isFinite(video.duration) ? video.duration : 0;
        $('#player-time-cur').textContent = formatTime(cur);
        $('#player-time-dur').textContent = formatTime(dur);
        if (!this.isSeeking && dur > 0) {
          const pct = Math.max(0, Math.min(100, (cur / dur) * 100));
          seek.value = String(pct);
          if (seekFill) seekFill.style.width = `${pct.toFixed(2)}%`;
        }
        this.updateBufferBar();
        if (!video.paused) this.saveCurrentProgress(false);
      });

      window.addEventListener('beforeunload', () => {
        if (!modal.hidden) this.saveCurrentProgress(true);
      });

      // Keyboard shortcuts when player is open
      document.addEventListener('keydown', (e) => {
        if (modal.hidden) return;
        if (e.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) return;

        if (e.key === 'Escape') {
          if (this.openPopoverId) {
            this.closePopovers();
            this.showControls(true);
          } else if (this.isLocked) {
            this.setLocked(false);
          } else if (document.fullscreenElement) {
            document.exitFullscreen?.().catch(() => {});
          } else {
            this.close();
          }
          return;
        }

        if (this.isLocked) {
          this.flashUnlockPill();
          return;
        }

        const keyLower = e.key.toLowerCase();
        if (e.key === ' ' || keyLower === 'k') {
          e.preventDefault();
          this.togglePlay();
          this.showControls();
        } else if (e.key === 'ArrowLeft' || keyLower === 'j') {
          e.preventDefault();
          this.seekRelative(-10, 'left');
        } else if (e.key === 'ArrowRight' || keyLower === 'l') {
          e.preventDefault();
          this.seekRelative(10, 'right');
        } else if (e.key === 'ArrowUp') {
          if (document.activeElement === $('#player-brightness-track')) return;
          e.preventDefault();
          this.setVolume((video.volume || 0) + 0.1, true);
          this.showControls();
        } else if (e.key === 'ArrowDown') {
          if (document.activeElement === $('#player-brightness-track')) return;
          e.preventDefault();
          this.setVolume((video.volume || 0) - 0.1, true);
          this.showControls();
        } else if (keyLower === 'm') {
          video.muted = !video.muted;
          this.syncVolumeVisual();
          this.showFeedback(video.muted ? 'Muted' : `Vol ${Math.round((video.volume || 1) * 100)}%`, 'right');
          this.showControls();
        } else if (keyLower === 'f') {
          this.toggleFullscreen();
          this.showControls();
        } else if (keyLower === 'c') {
          this.toggleSubtitles();
        } else if (keyLower === 'n') {
          this.nextEpisode();
        } else if (e.key === '>') {
          this.stepSpeed(1);
        } else if (e.key === '<') {
          this.stepSpeed(-1);
        }
      });
    },

    togglePlay() {
      if (this.isLocked) {
        this.flashUnlockPill();
        return;
      }
      const video = $('#video-player');
      if (video.paused) {
        video.play().catch(() => {
          this.updatePlayIcon(true);
          this.showControls(false);
        });
      } else {
        video.pause();
      }
    },

    updatePlayIcon(isPaused) {
      const icon = $('#player-play-icon');
      if (!icon) return;
      icon.innerHTML = isPaused
        ? '<path d="M8 5v14l11-7z"/>'
        : '<rect x="6" y="4" width="4" height="16" rx="1.2"/><rect x="14" y="4" width="4" height="16" rx="1.2"/>';
    },

    updateVolumeIcon() {
      const video = $('#video-player');
      const icon = $('#player-vol-icon');
      if (!icon || !video) return;
      if (video.muted || video.volume === 0) {
        icon.innerHTML =
          '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>' +
          '<line x1="23" y1="9" x2="17" y2="15"></line>' +
          '<line x1="17" y1="9" x2="23" y2="15"></line>';
      } else {
        icon.innerHTML =
          '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>' +
          '<path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path>';
      }
    },

    showLoading(msg = 'Loading...') {
      clearTimeout(this.loadingDelayTimer);
      this.loadingDelayTimer = null;
      const loadingEl = $('#player-loading');
      if (!loadingEl) return;
      loadingEl.classList.toggle('is-buffering', this.hasVideoFrame);
      $('#player-loading-text').textContent = msg;
      loadingEl.hidden = false;
      $('#player-error').hidden = true;
      if (!this.hasVideoFrame && !this.isLocked) this.showControls(false);
    },

    showLoadingDelayed(msg = 'Buffering...', delayMs = 280) {
      clearTimeout(this.loadingDelayTimer);
      this.loadingDelayTimer = setTimeout(() => {
        this.loadingDelayTimer = null;
        const video = $('#video-player');
        if (video && !video.paused && video.readyState < 3 && $('#player-error').hidden) {
          this.showLoading(msg);
        }
      }, delayMs);
    },

    hideLoading() {
      clearTimeout(this.loadingDelayTimer);
      this.loadingDelayTimer = null;
      const loadingEl = $('#player-loading');
      if (!loadingEl || loadingEl.hidden) return;
      loadingEl.hidden = true;
      loadingEl.classList.remove('is-buffering');
      const modal = $('#player-modal');
      const video = $('#video-player');
      if (modal && modal.classList.contains('is-controls-visible') && video && !video.paused && !this.controlsHideTimer) {
        this.showControls(true);
      }
    },

    showError(msg, onRetry) {
      clearTimeout(this.loadingDelayTimer);
      this.loadingDelayTimer = null;
      if (this.isLocked) this.setLocked(false);
      const loadingEl = $('#player-loading');
      if (loadingEl) {
        loadingEl.hidden = true;
        loadingEl.classList.remove('is-buffering');
      }
      $('#player-error-text').textContent = msg;
      $('#player-error').hidden = false;
      $('#player-retry-btn').onclick = onRetry;
      this.showControls(false);
    },

    applySubtitleMode(mode) {
      const video = $('#video-player');
      const track = $('#player-vtt-track');
      const btn = $('#player-audio-sub-btn');
      this.subMode = mode || 'off';
      document.querySelectorAll('#player-sub-list [data-sub]').forEach((item) => {
        item.classList.toggle('active', item.dataset.sub === this.subMode);
      });

      if (this.subMode === 'off') {
        for (let i = 0; i < video.textTracks.length; i++) {
          video.textTracks[i].mode = 'disabled';
        }
        btn?.classList.remove('active');
        return;
      }

      if (!track.src && this.currentMovie) {
        const key = this.currentMovie.id || this.currentMovie.slug || '1';
        track.src = `${API_BASE}/api/stream/subtitles/${encodeURIComponent(key)}`;
      }
      for (let i = 0; i < video.textTracks.length; i++) {
        video.textTracks[i].mode = 'showing';
      }
      btn?.classList.add('active');
    },

    setupQualityMenu(hls = null) {
      const list = $('#player-quality-list');
      const labelEl = $('#player-quality-label');
      if (!list) return;
      list.innerHTML = '';

      const levels = hls && Array.isArray(hls.levels) ? hls.levels : [];
      const presets = [1080, 720, 480];
      const detectedHeights = new Map();
      levels.forEach((lvl, idx) => {
        if (lvl?.height && !detectedHeights.has(lvl.height)) {
          detectedHeights.set(lvl.height, idx);
        }
      });

      const addQualityOpt = (text, keyHeight, hlsIdx, tag = '') => {
        const btn = document.createElement('button');
        btn.type = 'button';
        const isActive = this.preferredQualityHeight === keyHeight;
        btn.className = `player-opt${isActive ? ' active' : ''}`;
        btn.innerHTML = `<span>${escapeHtml(text)}</span>${tag ? `<span class="player-opt-tag">${escapeHtml(tag)}</span>` : ''}`;
        btn.addEventListener('click', () => {
          this.preferredQualityHeight = keyHeight;
          if (hls && levels.length > 1) {
            if (keyHeight === -1) {
              hls.currentLevel = -1;
              if (labelEl) labelEl.textContent = 'Auto';
              this.showFeedback('Quality: Auto');
            } else {
              let targetIdx = hlsIdx;
              if (targetIdx === null) {
                let bestIdx = 0;
                let bestDiff = Infinity;
                levels.forEach((lvl, i) => {
                  const h = lvl.height || 0;
                  const diff = Math.abs(h - keyHeight);
                  if (diff < bestDiff) {
                    bestDiff = diff;
                    bestIdx = i;
                  }
                });
                targetIdx = bestIdx;
              }
              hls.currentLevel = targetIdx;
              const chosenH = levels[targetIdx]?.height;
              if (labelEl) labelEl.textContent = `${keyHeight}p`;
              this.showFeedback(chosenH && chosenH !== keyHeight ? `Closest: ${chosenH}p` : `Quality: ${keyHeight}p`);
            }
          } else {
            const actualH = levels[0]?.height ? `${levels[0].height}p` : 'HD';
            if (labelEl) labelEl.textContent = keyHeight === -1 ? 'Auto' : `${keyHeight}p`;
            this.showFeedback(keyHeight === -1 ? `Quality: Auto (${actualH})` : `Source fixed: ${actualH}`);
          }
          this.setupQualityMenu(hls);
          this.closePopovers();
          this.showControls(true);
        });
        list.appendChild(btn);
      };

      addQualityOpt('Auto (Recommended)', -1, -1, levels.length > 1 ? 'ABR' : '');
      const shownHeights = new Set(presets);
      levels.forEach((lvl) => {
        if (lvl?.height && !shownHeights.has(lvl.height) && lvl.height >= 240) {
          shownHeights.add(lvl.height);
        }
      });

      Array.from(shownHeights).sort((a, b) => b - a).forEach((h) => {
        const idx = detectedHeights.has(h) ? detectedHeights.get(h) : null;
        const tag = idx !== null ? 'Available' : (levels.length <= 1 ? 'Source HD' : 'Closest');
        addQualityOpt(`${h}p`, h, idx, tag);
      });

      if (labelEl && this.preferredQualityHeight === -1) {
        labelEl.textContent = 'Auto';
      }
    },

    setupAudioMenu(hls, video) {
      const list = $('#player-audio-list');
      if (!list) return;
      list.innerHTML = '';

      if (hls && hls.audioTracks && hls.audioTracks.length > 1) {
        hls.audioTracks.forEach((t, idx) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `player-opt${idx === hls.audioTrack ? ' active' : ''}`;
          btn.textContent = t.name || t.lang || `Track ${idx + 1}`;
          btn.addEventListener('click', () => {
            hls.audioTrack = idx;
            this.setupAudioMenu(hls, video);
            this.showFeedback(`Audio: ${btn.textContent}`);
            this.closePopovers();
            this.showControls(true);
          });
          list.appendChild(btn);
        });
        return;
      }

      if (video && video.audioTracks && video.audioTracks.length > 1) {
        for (let i = 0; i < video.audioTracks.length; i++) {
          const t = video.audioTracks[i];
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `player-opt${t.enabled ? ' active' : ''}`;
          btn.textContent = t.label || t.language || `Track ${i + 1}`;
          btn.addEventListener('click', () => {
            for (let j = 0; j < video.audioTracks.length; j++) {
              video.audioTracks[j].enabled = j === i;
            }
            this.setupAudioMenu(null, video);
            this.showFeedback(`Audio: ${btn.textContent}`);
            this.closePopovers();
            this.showControls(true);
          });
          list.appendChild(btn);
        }
        return;
      }

      const defBtn = document.createElement('button');
      defBtn.type = 'button';
      defBtn.className = 'player-opt active';
      defBtn.innerHTML = '<span>Original Audio</span><span class="player-opt-tag">Active</span>';
      list.appendChild(defBtn);
    },

    stopWatchdog() {
      if (this.watchdogTimer) {
        clearInterval(this.watchdogTimer);
        this.watchdogTimer = null;
      }
    },

    startWatchdog() {
      this.stopWatchdog();
      const video = $('#video-player');
      let lastTime = video ? video.currentTime : 0;
      let stallTicks = 0;
      let continuousStallTicks = 0;

      this.watchdogTimer = setInterval(() => {
        if (!video || $('#player-modal').hidden || video.paused || video.ended || video.seeking) {
          lastTime = video ? video.currentTime : 0;
          stallTicks = 0;
          continuousStallTicks = 0;
          return;
        }

        const cur = video.currentTime || 0;
        if (Math.abs(cur - lastTime) < 0.04) {
          stallTicks++;
          continuousStallTicks++;
          try {
            for (let i = 0; i < video.buffered.length; i++) {
              const start = video.buffered.start(i);
              const end = video.buffered.end(i);
              if (start > cur && start - cur <= 1.8 && end > start + 0.5) {
                video.currentTime = start + 0.05;
                stallTicks = 0;
                continuousStallTicks = 0;
                return;
              }
            }
          } catch {}

          if (stallTicks >= 3) {
            if (this.hls) {
              if (this.hls.autoLevelEnabled && this.hls.currentLevel > 0) {
                this.hls.nextAutoLevel = 0;
              }
              this.hls.startLoad(Math.max(0, cur));
            } else if (video.readyState >= 2) {
              video.currentTime = cur + 0.08;
              video.play().catch(() => {});
            }
            stallTicks = 0;
          }

          if (continuousStallTicks >= 16) {
            continuousStallTicks = 0;
            if (this.hls) {
              this.hls.recoverMediaError();
              this.hls.startLoad(Math.max(0, cur));
            }
          }
        } else {
          lastTime = cur;
          stallTicks = 0;
          continuousStallTicks = 0;
        }
      }, 750);
    },

    fragPrefetchCache: new Map(),
    fragIndexMap: new Map(),
    activeFragPrefetches: 0,

    clearFragPrefetch() {
      this.fragPrefetchCache.forEach((entry) => {
        if (entry && entry.ctrl) {
          try { entry.ctrl.abort(); } catch {}
        }
      });
      this.fragPrefetchCache.clear();
      this.fragIndexMap.clear();
      this.activeFragPrefetches = 0;
    },

    registerPlaylistFrags(fragments) {
      if (!Array.isArray(fragments) || fragments.length === 0) return;
      const urls = fragments.map((f) => f && f.url).filter(Boolean);
      urls.forEach((u, idx) => {
        this.fragIndexMap.set(u, { list: urls, idx });
      });
    },

    prefetchFragUrl(targetUrl) {
      if (!targetUrl || typeof fetch !== 'function') return;
      // Keep max 1 background lookahead in flight so total CDN connections stay <= 2 (respects CDN limit_conn)
      if (this.fragPrefetchCache.has(targetUrl) || this.activeFragPrefetches >= 1) return;
      while (this.fragPrefetchCache.size >= 4) {
        const oldestKey = this.fragPrefetchCache.keys().next().value;
        const old = this.fragPrefetchCache.get(oldestKey);
        if (old && old.ctrl) {
          try { old.ctrl.abort(); } catch {}
        }
        this.fragPrefetchCache.delete(oldestKey);
      }

      const ctrl = new AbortController();
      const timeoutId = setTimeout(() => {
        try { ctrl.abort(); } catch {}
      }, 6500);
      this.activeFragPrefetches += 1;
      const promise = fetch(targetUrl, {
        method: 'GET',
        credentials: 'omit',
        signal: ctrl.signal
      })
        .then(async (r) => {
          if (!r.ok) return null;
          const ab = await r.arrayBuffer();
          if (!ab || ab.byteLength === 0 || ab.byteLength > 12 * 1024 * 1024) return null;
          return { url: r.url || targetUrl, data: ab };
        })
        .catch(() => null)
        .finally(() => {
          clearTimeout(timeoutId);
          this.activeFragPrefetches = Math.max(0, this.activeFragPrefetches - 1);
        });

      this.fragPrefetchCache.set(targetUrl, { promise, ctrl });
    },

    scheduleFragLookahead(fragUrl) {
      const info = this.fragIndexMap.get(fragUrl);
      if (!info) return;
      // Prefetch strictly 1 segment ahead so CDN rate/connection limits never drop active playback
      const next1 = info.list[info.idx + 1];
      if (next1) this.prefetchFragUrl(next1);
    },

    createSmartHlsLoader() {
      const playerRef = this;
      const BaseLoader = Hls.DefaultConfig.loader;
      return class SmartLookaheadLoader extends BaseLoader {
        constructor(config) {
          super(config);
          this._abortedByPlayer = false;
        }
        abort() {
          this._abortedByPlayer = true;
          super.abort();
        }
        destroy() {
          this._abortedByPlayer = true;
          super.destroy();
        }
        load(context, config, callbacks) {
          const isWholeFrag = Boolean(
            context &&
            context.url &&
            context.responseType === 'arraybuffer' &&
            !Number.isFinite(context.rangeEnd) &&
            !context.rangeStart
          );
          if (!isWholeFrag) {
            return super.load(context, config, callbacks);
          }

          playerRef.scheduleFragLookahead(context.url);
          const cached = playerRef.fragPrefetchCache.get(context.url);
          if (!cached) {
            return super.load(context, config, callbacks);
          }

          // Claim entry synchronously so duplicate requests cannot share a transferred ArrayBuffer
          playerRef.fragPrefetchCache.delete(context.url);
          const tStart = performance.now();
          this.context = context;
          this.callbacks = callbacks;
          cached.promise.then((res) => {
            if (this._abortedByPlayer || !this.callbacks) return;
            if (res && res.data && res.data.byteLength > 0) {
              const tEnd = performance.now();
              this.stats.loading = { start: tStart, first: tStart, end: tEnd };
              this.stats.loaded = res.data.byteLength;
              this.stats.total = res.data.byteLength;
              this.stats.chunkCount = 1;
              callbacks.onSuccess({ url: res.url || context.url, data: res.data }, this.stats, context, null);
            } else {
              super.load(context, config, callbacks);
            }
          });
        }
      };
    },

    cleanupMedia() {
      this.stopWatchdog();
      this.clearFragPrefetch();
      clearTimeout(this.loadingDelayTimer);
      this.loadingDelayTimer = null;
      this.hideUpNext();
      this.hideResumeChip();
      this.closePopovers();
      this.hasVideoFrame = false;
      const loadingEl = $('#player-loading');
      if (loadingEl) {
        loadingEl.hidden = true;
        loadingEl.classList.remove('is-buffering');
      }
      const video = $('#video-player');
      if (this.hls) {
        this.hls.destroy();
        this.hls = null;
      }
      if (this.activeObjectUrl) {
        URL.revokeObjectURL(this.activeObjectUrl);
        this.activeObjectUrl = null;
      }
      if (video) {
        video.onloadedmetadata = null;
        video.onerror = null;
        video.pause();
        video.removeAttribute('src');
        video.load();
      }
      this.preferredQualityHeight = state.settings.preferredQuality === 'auto'
        ? -1
        : (parseInt(state.settings.preferredQuality, 10) || -1);
      this.setupQualityMenu(null);
      this.setupAudioMenu(null, null);
      this.updatePlayIcon(true);
      $('#player-error').hidden = true;
      $('#player-time-cur').textContent = '00:00';
      $('#player-time-dur').textContent = '00:00';
      $('#player-seek').value = '0';
      const seekFill = $('#player-seek-fill');
      if (seekFill) seekFill.style.width = '0%';
      const bufFill = $('#player-buffer-fill');
      if (bufFill) bufFill.style.width = '0%';
      const seekTip = $('#player-seek-tooltip');
      if (seekTip) seekTip.hidden = true;
    },

    openModal(movieTitle, badgeText = '', subtitleText = 'CO3XMOVIES') {
      this.init();
      const modal = $('#player-modal');
      this.lastMouseX = -1;
      this.lastMouseY = -1;
      this.hasVideoFrame = false;
      this.lastProgressSavedAt = 0;
      this.isLocked = false;
      modal.classList.remove('is-locked');
      $('#player-unlock-wrap').hidden = true;
      $('#player-title').textContent = movieTitle || 'Now Playing';
      const subEl = $('#player-subtitle');
      if (subEl) subEl.textContent = subtitleText || 'CO3XMOVIES';
      $('#player-quality-badge').textContent = badgeText;
      $('#player-quality-badge').hidden = !badgeText;
      const serverTag = $('#player-server-tag');
      if (serverTag) { serverTag.hidden = true; serverTag.textContent = ''; }
      this.updateEpisodeNav();
      const prefSpeed = Number(state.settings.defaultSpeed) || 1;
      this.setSpeed(prefSpeed, false);
      const prefSub = state.settings.subtitlePref || 'off';
      this.applySubtitleMode(prefSub);
      if (this.currentMovie) {
        WatchHistory.record(this.currentMovie, this.servers[this.currentServerIdx]?.name || '');
      }
      modal.hidden = false;
      this.showControls(false);
      document.body.style.overflow = 'hidden';
    },

    close() {
      this.saveCurrentProgress(true);
      clearTimeout(this.controlsHideTimer);
      this.controlsHideTimer = null;
      clearTimeout(this.unlockHintTimer);
      this.unlockHintTimer = null;
      this.isLocked = false;
      this.cleanupMedia();
      $('#player-episodes-btn')?.setAttribute('hidden', '');
      $('#player-next-ep-btn')?.setAttribute('hidden', '');
      $('#player-unlock-wrap')?.setAttribute('hidden', '');
      if (this.subObjectUrl) {
        URL.revokeObjectURL(this.subObjectUrl);
        this.subObjectUrl = null;
      }
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
      const modal = $('#player-modal');
      if (modal) {
        modal.classList.remove('is-controls-visible', 'is-locked');
        modal.hidden = true;
      }
      document.body.style.overflow = '';
    },

    isHlsSource(urlStr, streamType = '') {
      if (streamType === 'mp4') return false;
      const raw = String(urlStr || '');
      let checkTarget = raw;
      const proxyMatch = raw.match(/[?&]url=([^&]+)/i);
      if (proxyMatch) {
        try { checkTarget = decodeURIComponent(proxyMatch[1]); } catch {}
      }
      const lower = checkTarget.toLowerCase();
      if (/\.(mp4|mkv|webm|mov)(\?|$)/i.test(lower) || /action=watch|multidownload/i.test(lower)) {
        return false;
      }
      return (
        lower.includes('.m3u8') ||
        lower.includes('master.txt') ||
        lower.includes('.urlset') ||
        lower.includes('mpegurl') ||
        lower.includes('/range/') ||
        lower.includes('/hls')
      );
    },

    playUrl(streamUrl, { badge = '', streamType = '', customHlsLoader = null, onRetry = null, onFailover = null, fastFailover = false, resumeTime = 0 } = {}) {
      this.cleanupMedia();
      const video = $('#video-player');
      const badgeEl = $('#player-quality-badge');
      if (badge) {
        badgeEl.textContent = badge;
        badgeEl.hidden = false;
      }

      const needHls = Boolean(customHlsLoader) || this.isHlsSource(streamUrl, streamType);
      const targetRate = this.playbackRate || 1;

      if (!needHls) {
        video.src = streamUrl;
        video.preload = 'auto';
        video.playbackRate = targetRate;

        video.onloadedmetadata = () => {
          this.hideLoading();
          if (resumeTime > 2 && Number.isFinite(video.duration) && resumeTime < video.duration - 2) {
            video.currentTime = resumeTime;
          }
          this.setupQualityMenu(null);
          this.setupAudioMenu(null, video);
          this.startWatchdog();
          video.play().catch(() => {
            this.hideLoading();
            this.updatePlayIcon(true);
            this.showControls(false);
          });
        };

        video.onerror = () => {
          if (onFailover) {
            const curPos = Number.isFinite(video.currentTime) ? video.currentTime : resumeTime;
            onFailover(curPos);
            return;
          }
          this.showError('Playback error on stream.', onRetry || (() => this.playUrl(streamUrl)));
        };
        return;
      }

      if (typeof Hls !== 'undefined' && Hls.isSupported()) {
        const hlsOpts = {
          enableWorker: true,
          lowLatencyMode: false,
          startLevel: -1,
          autoStartLoad: true,
          startPosition: resumeTime > 4 ? resumeTime : -1,
          startFragPrefetch: true,
          capLevelToPlayerSize: true,
          progressive: true,
          abrEwmaDefaultEstimate: 300000,
          abrEwmaFastVoD: 4,
          abrEwmaSlowVoD: 12,
          abrBandWidthFactor: 0.70,
          abrBandWidthUpFactor: 0.45,
          abrMaxWithRealBitrate: true,
          maxBufferLength: 45,
          maxMaxBufferLength: 100,
          maxBufferSize: 80 * 1024 * 1024,
          backBufferLength: 18,
          highBufferWatchdogPeriod: 1.5,
          maxBufferHole: 1.0,
          maxSeekHole: 2.5,
          nudgeOffset: 0.25,
          nudgeMaxRetry: 10,
          fragLoadPolicy: {
            default: {
              maxTimeToFirstByteMs: 12000,
              maxLoadTimeMs: 45000,
              timeoutRetry: { maxNumRetry: 2, retryDelayMs: 250, maxRetryDelayMs: 1200 },
              errorRetry: { maxNumRetry: 2, retryDelayMs: 250, maxRetryDelayMs: 1200 }
            }
          },
          manifestLoadPolicy: {
            default: {
              maxTimeToFirstByteMs: 12000,
              maxLoadTimeMs: 20000,
              timeoutRetry: { maxNumRetry: 2, retryDelayMs: 250, maxRetryDelayMs: 1200 },
              errorRetry: { maxNumRetry: 1, retryDelayMs: 250, maxRetryDelayMs: 1000 }
            }
          },
          playlistLoadPolicy: {
            default: {
              maxTimeToFirstByteMs: 12000,
              maxLoadTimeMs: 20000,
              timeoutRetry: { maxNumRetry: 2, retryDelayMs: 250, maxRetryDelayMs: 1200 },
              errorRetry: { maxNumRetry: 1, retryDelayMs: 250, maxRetryDelayMs: 1000 }
            }
          }
        };
        hlsOpts.loader = customHlsLoader || this.createSmartHlsLoader();

        const hls = new Hls(hlsOpts);
        this.hls = hls;
        hls.on(Hls.Events.LEVEL_LOADED, (_, data) => {
          if (data && data.details && data.details.fragments) {
            this.registerPlaylistFrags(data.details.fragments);
          }
        });
        hls.on(Hls.Events.AUDIO_TRACK_LOADED, (_, data) => {
          if (data && data.details && data.details.fragments) {
            this.registerPlaylistFrags(data.details.fragments);
          }
        });
        hls.loadSource(streamUrl);
        hls.attachMedia(video);

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          this.hideLoading();
          video.playbackRate = targetRate;
          if (this.preferredQualityHeight > 0 && Array.isArray(hls.levels) && hls.levels.length > 1) {
            let bestIdx = 0;
            let bestDiff = Infinity;
            hls.levels.forEach((lvl, i) => {
              const diff = Math.abs((lvl.height || 0) - this.preferredQualityHeight);
              if (diff < bestDiff) { bestDiff = diff; bestIdx = i; }
            });
            hls.currentLevel = bestIdx;
            const qLabel = $('#player-quality-label');
            if (qLabel) qLabel.textContent = `${this.preferredQualityHeight}p`;
          }
          if (resumeTime > 2) {
            try { video.currentTime = resumeTime; } catch {}
          }
          this.setupQualityMenu(hls);
          this.setupAudioMenu(hls, video);
          this.startWatchdog();
          video.play().catch(() => {
            this.hideLoading();
            this.updatePlayIcon(true);
            this.showControls(false);
          });
        });

        hls.on(Hls.Events.LEVEL_SWITCHED, (_, data) => {
          const lvl = hls.levels[data.level];
          if (lvl && lvl.height) {
            badgeEl.textContent = `${lvl.height}p`;
            badgeEl.hidden = false;
            const labelEl = $('#player-quality-label');
            if (labelEl && this.preferredQualityHeight === -1) {
              labelEl.textContent = `Auto (${lvl.height}p)`;
            }
          }
        });

        let recovered = 0;
        let fragStallCount = 0;
        let lastFragTimeoutDownshift = 0;
        let failoverTriggered = false;

        hls.on(Hls.Events.FRAG_BUFFERED, () => {
          recovered = 0;
          fragStallCount = 0;
          this.hideLoading();
        });

        hls.on(Hls.Events.ERROR, (_, data) => {
          if (failoverTriggered) return;

          if (!data.fatal) {
            if (data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR) {
              try {
                const cur = video.currentTime || 0;
                for (let i = 0; i < video.buffered.length; i++) {
                  const start = video.buffered.start(i);
                  if (start > cur && start - cur <= 1.8) {
                    video.currentTime = start + 0.05;
                    return;
                  }
                }
              } catch {}
              fragStallCount++;
            } else if (
              data.details === Hls.ErrorDetails.FRAG_LOAD_TIMEOUT ||
              data.details === Hls.ErrorDetails.FRAG_LOAD_ERROR
            ) {
              fragStallCount++;
              if (
                hls.autoLevelEnabled &&
                hls.currentLevel > 0 &&
                Date.now() - lastFragTimeoutDownshift > 4000
              ) {
                lastFragTimeoutDownshift = Date.now();
                hls.nextAutoLevel = 0;
              }
            } else if (data.details === Hls.ErrorDetails.BUFFER_FULL_ERROR) {
              hls.config.maxBufferLength = Math.max(15, Math.floor(hls.config.maxBufferLength / 2));
            }

            if (fragStallCount >= 4 && hls.autoLevelEnabled && hls.currentLevel > 0) {
              hls.nextAutoLevel = 0;
              fragStallCount = 0;
            }
            return;
          }

          const httpStatus = data.response?.code || 0;
          if ([400, 401, 403, 404, 410].includes(httpStatus)) {
            this.cleanupMedia();
            this.showError(`Stream unavailable (HTTP ${httpStatus}).`, onRetry || (() => this.playUrl(streamUrl)));
            return;
          }

          const maxNetRecoveries = 2;
          if (recovered < maxNetRecoveries && data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            recovered++;
            if (hls.autoLevelEnabled && hls.currentLevel > 0) {
              hls.nextAutoLevel = 0;
            }
            hls.startLoad();
          } else if (recovered < 3 && data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            recovered++;
            hls.recoverMediaError();
          } else {
            this.cleanupMedia();
            this.showError('Stream playback failed or timed out. Tap Retry.', onRetry || (() => this.playUrl(streamUrl)));
          }
        });
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = streamUrl;
        video.onloadedmetadata = () => {
          this.hideLoading();
          if (resumeTime > 2 && Number.isFinite(video.duration) && resumeTime < video.duration - 2) {
            video.currentTime = resumeTime;
          }
          video.play().catch(() => {
            this.hideLoading();
            this.updatePlayIcon(true);
            this.showControls(false);
          });
        };
        video.onerror = () => {
          this.showError('Native HLS playback failed on stream.', onRetry || (() => this.playUrl(streamUrl)));
        };
      } else {
        this.showError('HLS playback is not supported in this browser.', onRetry || (() => {}));
      }
    },

    async loadServerAt(idx, explicitResumeTime = null) {
      let server = this.servers[idx];
      if (!server) return;
      const loadToken = (this._loadToken = (this._loadToken || 0) + 1);
      this.currentServerIdx = idx;
      this.updateEpisodeNav();

      const titleEl = $('#player-title');
      const subEl = $('#player-subtitle');
      if (this.isSeries && server.name) {
        if (titleEl) titleEl.textContent = server.name;
        if (subEl) subEl.textContent = this.currentMovie?.title || 'Web Series';
      } else {
        if (titleEl) titleEl.textContent = this.currentMovie?.title || 'Now Playing';
        if (subEl) subEl.textContent = 'CO3XMOVIES';
      }

      const serverTag = $('#player-server-tag');
      if (serverTag) {
        serverTag.textContent = this.isSeries && server.name
          ? `${server.name}`
          : 'CO3XMOVIES';
      }

      if (server.lazy_resolve && !server.direct_m3u8) {
        this.cleanupMedia();
        this.showLoading(`Resolving ${server.name || `Episode ${idx + 1}`}...`);
        if (!this.currentMovie) {
          this.showError('Movie metadata unavailable for this episode.');
          return;
        }
        try {
          const hydrated = await resolveMovieStreams(this.currentMovie, { epIdx: idx });
          const modalEl = document.getElementById('player-modal');
          if (loadToken !== this._loadToken || this.currentServerIdx !== idx || (modalEl && modalEl.hidden)) {
            return;
          }
          if (Array.isArray(hydrated?.servers)) {
            hydrated.servers.forEach((hSrv, hIdx) => {
              if (hSrv && hSrv.direct_m3u8 && this.servers[hIdx] && !this.servers[hIdx].direct_m3u8) {
                this.servers[hIdx] = hSrv;
              }
            });
          }
          const matched = (hydrated?.servers || []).find((s, sIdx) =>
            (sIdx === idx || (server.name && s.name === server.name)) && s.direct_m3u8
          );
          if (matched) {
            this.servers[idx] = matched;
          }
          server = this.servers[idx];
        } catch (err) {
          const modalEl = document.getElementById('player-modal');
          if (loadToken !== this._loadToken || this.currentServerIdx !== idx || (modalEl && modalEl.hidden)) {
            return;
          }
          this.showError(
            `Could not load ${server.name || `Episode ${idx + 1}`}: ${err.message}`,
            () => this.loadServerAt(idx, explicitResumeTime)
          );
          return;
        }
      }

      if (!server || (!server.direct_m3u8 && !server.proxy_m3u8)) {
        this.cleanupMedia();
        this.showError(
          `No playable stream found for ${server?.name || `Episode ${idx + 1}`}.`,
          () => this.loadServerAt(idx, explicitResumeTime)
        );
        return;
      }

      let resumeTime = Number.isFinite(explicitResumeTime) ? explicitResumeTime : 0;
      if (explicitResumeTime === null && this.currentMovie) {
        const saved = PlaybackProgress.get(this.currentMovie, idx);
        if (saved && saved.time > 5) {
          resumeTime = saved.time;
        }
      }

      this.showLoading(`Loading ${this.isSeries ? (server.name || 'Episode') : 'stream'}...`);
      const proxyUrl = server.proxy_m3u8
        ? `${API_BASE}${server.proxy_m3u8}`
        : server.direct_m3u8;
      const directUrl = server.direct_m3u8 || '';
      const failoverUrl = server.backup_proxy_m3u8 ? `${API_BASE}${server.backup_proxy_m3u8}` : '';
      const badgeLabel = this.isSeries ? (server.name || 'HD Stream') : 'HD';
      const retryFn = () => playFromScraper(this.currentMovie, idx, { forceRefresh: true });

      const startProxyStream = (atPos) => {
        // Strict single-source playback: stay on the primary Direct Server without silent server switching
        this.playUrl(proxyUrl, {
          badge: badgeLabel,
          streamType: server.stream_type || '',
          resumeTime: atPos ?? resumeTime,
          onFailover: null,
          onRetry: retryFn
        });
      };

      if (resumeTime > 5) {
        this.showResumeChip(resumeTime);
      }

      // Direct progressive Range MP4/MKV streams (e.g., Pixeldrain CORS CDN) play directly without proxy overhead
      if (server.stream_type === 'mp4' && /pixeldrain\./i.test(directUrl)) {
        this.playUrl(directUrl, {
          badge: badgeLabel,
          streamType: 'mp4',
          resumeTime,
          onFailover: null,
          onRetry: retryFn
        });
        return;
      }

      // Start proxied HLS immediately with zero pre-probe delay so Watch Now connects without stalling
      startProxyStream(resumeTime);
    }
  };

  async function resolveMovieStreams(movie, { forceRefresh = false, epIdx = null } = {}) {
    const slug = movie.slug || movie.id;
    const title = movie.title || '';
    const hasEp = typeof epIdx === 'number' && Number.isInteger(epIdx) && epIdx >= 0;
    const cacheKey = hasEp
      ? `streams_${normalizeMovieKey(slug || title)}_ep${epIdx}`
      : `streams_${normalizeMovieKey(slug || title)}`;
    if (forceRefresh) {
      responseCache.delete(cacheKey);
    }

    const data = await apiGet(
      `/api/streams?url=${encodeURIComponent(slug)}&title=${encodeURIComponent(title)}${hasEp ? `&ep=${epIdx}` : ''}`,
      { timeout: 16000, cacheKey }
    );

    const rawServers = Array.isArray(data?.servers) ? data.servers : [];
    const valid = rawServers.filter((s) =>
      (s.direct_m3u8 && !s.direct_m3u8.includes('/api/downloads/stream'))
      || (s.lazy_resolve && s.embed_url)
    );

    if (valid.length === 0 && data?.primary_m3u8 && !data.primary_m3u8.includes('/api/downloads/stream')) {
      valid.push({
        name: 'CO3XMOVIES Server',
        direct_m3u8: data.primary_m3u8,
        proxy_m3u8: data.primary_proxy_m3u8 || `/api/proxy?url=${encodeURIComponent(data.primary_m3u8)}`,
        backup_proxy_m3u8: data.backup_proxy_m3u8 || '',
        referer: data.primary_referer || ''
      });
    } else if (valid.length > 0 && valid[0].direct_m3u8 && data?.backup_proxy_m3u8 && !valid[0].backup_proxy_m3u8) {
      valid[0].backup_proxy_m3u8 = data.backup_proxy_m3u8;
    }

    if (!valid.some((s) => s.direct_m3u8)) {
      responseCache.delete(cacheKey);
    }

    return {
      servers: valid,
      mediaType: data?.media_type || movie.media_type || 'movie',
      downloadLinks: Array.isArray(data?.download_links) ? data.download_links : []
    };
  }

  async function playFromScraper(movie, preferredIdx = null, { forceRefresh = false } = {}) {
    if (!movie) return;
    const playReqId = (playFromScraper._reqId = (playFromScraper._reqId || 0) + 1);
    Player.currentMovie = movie;
    Player.servers = [];
    Player.currentServerIdx = 0;
    Player.isSeries = movie.media_type === 'tv';

    const epBtn = $('#player-episodes-btn');
    if (epBtn) epBtn.hidden = true;
    const nextBtn = $('#player-next-ep-btn');
    if (nextBtn) nextBtn.hidden = true;

    const track = $('#player-vtt-track');
    track.removeAttribute('src');
    Player.lastSubMode = 'en';

    Player.openModal(movie.title, 'HD', Player.isSeries ? 'Web Series' : 'CO3XMOVIES');
    Player.applySubtitleMode('off');
    Player.showLoading(`Loading "${movie.title}"...`);

    try {
      let hintedEpIdx = null;
      if (typeof preferredIdx === 'number' && !Number.isNaN(preferredIdx) && preferredIdx >= 0) {
        hintedEpIdx = Math.floor(preferredIdx);
      } else if (movie.media_type === 'tv') {
        const latestSaved = PlaybackProgress.getLatestForTitle(movie);
        if (latestSaved && typeof latestSaved.epIdx === 'number' && latestSaved.epIdx >= 0) {
          hintedEpIdx = latestSaved.epIdx;
        }
      }

      const resolved = await resolveMovieStreams(movie, { forceRefresh, epIdx: hintedEpIdx });
      const modalEl = document.getElementById('player-modal');
      if (playReqId !== playFromScraper._reqId || (modalEl && modalEl.hidden)) {
        return;
      }
      if (!resolved.servers.length) {
        const msg = 'No direct playable stream is currently available for this title.';
        Player.showError(msg, () => playFromScraper(movie, preferredIdx, { forceRefresh: true }));
        return;
      }

      const isSeries = resolved.mediaType === 'tv' || movie.media_type === 'tv';
      Player.isSeries = isSeries;
      // Strict Single-Server Rule: movies get 1 verified HDHub4u server; Web Series expose episodes
      Player.servers = isSeries ? resolved.servers : resolved.servers.slice(0, 1);
      Player.updateEpisodeNav();

      let startIdx = 0;
      if (typeof preferredIdx === 'number' && !Number.isNaN(preferredIdx)) {
        startIdx = Math.max(0, Math.min(preferredIdx, Player.servers.length - 1));
      } else if (isSeries) {
        const latest = PlaybackProgress.getLatestForTitle(movie);
        if (latest && typeof latest.epIdx === 'number' && latest.epIdx < Player.servers.length) {
          startIdx = latest.epIdx;
        }
      }

      Player.loadServerAt(startIdx, null);
    } catch (err) {
      const modalEl = document.getElementById('player-modal');
      if (playReqId !== playFromScraper._reqId || (modalEl && modalEl.hidden)) {
        return;
      }
      Player.showError(
        `Could not connect to server: ${err.message}`,
        () => playFromScraper(movie, preferredIdx, { forceRefresh: true })
      );
    }
  }

  // ========================================================================
  // OFFLINE DOWNLOAD MANAGER (INDEXEDDB APPLICATION-PRIVATE STORAGE)
  // Supports both Range-resumable MP4 files AND HLS (.m3u8) streams!
  // ========================================================================
  const IDB_NAME = 'CO3XOfflineDB';
  const IDB_VERSION = 1;
  const META_STORE = 'downloads_meta';
  const CHUNK_STORE = 'media_chunks';

  const OfflineDB = {
    promise: null,

    open() {
      if (this.promise) return this.promise;
      this.promise = new Promise((resolve, reject) => {
        const req = indexedDB.open(IDB_NAME, IDB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains(META_STORE)) {
            db.createObjectStore(META_STORE, { keyPath: 'id' });
          }
          if (!db.objectStoreNames.contains(CHUNK_STORE)) {
            const store = db.createObjectStore(CHUNK_STORE, { keyPath: 'id' });
            store.createIndex('byDownloadId', 'downloadId', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      return this.promise;
    },

    async putMeta(record) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(META_STORE, 'readwrite');
        tx.objectStore(META_STORE).put(record);
        tx.oncomplete = () => resolve(record);
        tx.onerror = () => reject(tx.error);
      });
    },

    async getAllMeta() {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(META_STORE, 'readonly');
        const req = tx.objectStore(META_STORE).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    },

    async putChunk(chunkRecord) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(CHUNK_STORE, 'readwrite');
        tx.objectStore(CHUNK_STORE).put(chunkRecord);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    },

    async getChunk(id) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(CHUNK_STORE, 'readonly');
        const req = tx.objectStore(CHUNK_STORE).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    },

    async getChunksForDownload(downloadId) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction(CHUNK_STORE, 'readonly');
        const idx = tx.objectStore(CHUNK_STORE).index('byDownloadId');
        const req = idx.getAll(downloadId);
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    },

    async deleteDownloadData(downloadId) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction([META_STORE, CHUNK_STORE], 'readwrite');
        tx.objectStore(META_STORE).delete(downloadId);

        const chunkStore = tx.objectStore(CHUNK_STORE);
        const idx = chunkStore.index('byDownloadId');
        const cursorReq = idx.openKeyCursor(IDBKeyRange.only(downloadId));
        cursorReq.onsuccess = (e) => {
          const cursor = e.target.result;
          if (cursor) {
            chunkStore.delete(cursor.primaryKey);
            cursor.continue();
          }
        };

        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    }
  };

  function createOfflineHlsLoader(downloadId, offlinePlaylistText) {
    if (typeof Hls === 'undefined') return null;
    const BaseLoader = Hls.DefaultConfig.loader;

    return class OfflineHlsLoader extends BaseLoader {
      load(context, config, callbacks) {
        const urlStr = context.url || '';
        if (!urlStr.startsWith('co3x-offline://')) {
          super.load(context, config, callbacks);
          return;
        }

        const now = performance.now();
        if (urlStr === 'co3x-offline://playlist.m3u8') {
          this.stats.loading = { start: now, first: now, end: now };
          this.stats.loaded = offlinePlaylistText.length;
          this.stats.total = offlinePlaylistText.length;
          setTimeout(() => {
            callbacks.onSuccess(
              { url: urlStr, data: offlinePlaylistText },
              this.stats,
              context,
              null
            );
          }, 0);
          return;
        }

        const chunkId = urlStr.replace('co3x-offline://chunk/', '');
        OfflineDB.getChunk(chunkId)
          .then((record) => {
            if (!record || !record.buffer) {
              callbacks.onError({ code: 404, text: 'Offline segment missing' }, context, null);
              return;
            }
            const tEnd = performance.now();
            this.stats.loading = { start: now, first: tEnd, end: tEnd };
            this.stats.loaded = record.buffer.byteLength;
            this.stats.total = record.buffer.byteLength;
            callbacks.onSuccess(
              { url: urlStr, data: record.buffer },
              this.stats,
              context,
              null
            );
          })
          .catch(() => {
            callbacks.onError({ code: 500, text: 'Offline storage read failed' }, context, null);
          });
      }
    };
  }

  function parseM3u8Variants(text, baseUrl) {
    const lines = text.split(/\r?\n/);
    const variants = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;
      const bwMatch = line.match(/BANDWIDTH=(\d+)/i);
      const resMatch = line.match(/RESOLUTION=(\d+x\d+)/i);
      const nextLine = (lines[i + 1] || '').trim();
      if (nextLine && !nextLine.startsWith('#')) {
        const abs = nextLine.startsWith('/') || nextLine.startsWith('http')
          ? nextLine
          : new URL(nextLine, baseUrl).href;
        const height = resMatch ? resMatch[1].split('x')[1] + 'p' : '';
        const bw = bwMatch ? parseInt(bwMatch[1], 10) : 0;
        variants.push({
          label: height || (bw ? `${Math.round(bw / 1000)} kbps` : `Stream ${variants.length + 1}`),
          bandwidth: bw,
          url: abs
        });
      }
    }
    return variants.sort((a, b) => b.bandwidth - a.bandwidth);
  }

  function parseM3u8Segments(text, baseUrl, downloadId) {
    const lines = text.split(/\r?\n/);
    const segmentTasks = [];
    const offlineLines = [];
    let segIdx = 0;

    for (let i = 0; i < lines.length; i++) {
      let line = lines[i].trim();
      if (!line) {
        offlineLines.push('');
        continue;
      }
      if (line.startsWith('#EXT-X-KEY:')) {
        const uriMatch = line.match(/URI="([^"]+)"/);
        if (uriMatch) {
          const absKey = uriMatch[1].startsWith('/') || uriMatch[1].startsWith('http')
            ? uriMatch[1]
            : new URL(uriMatch[1], baseUrl).href;
          const chunkKey = `key_${segIdx}`;
          segmentTasks.push({ kind: 'key', chunkKey, url: absKey });
          line = line.replace(uriMatch[1], `co3x-offline://chunk/${downloadId}::${chunkKey}`);
        }
        offlineLines.push(line);
        continue;
      }
      if (line.startsWith('#EXT-X-MAP:')) {
        const uriMatch = line.match(/URI="([^"]+)"/);
        if (uriMatch) {
          const absMap = uriMatch[1].startsWith('/') || uriMatch[1].startsWith('http')
            ? uriMatch[1]
            : new URL(uriMatch[1], baseUrl).href;
          const chunkKey = `map_${segIdx}`;
          segmentTasks.push({ kind: 'map', chunkKey, url: absMap });
          line = line.replace(uriMatch[1], `co3x-offline://chunk/${downloadId}::${chunkKey}`);
        }
        offlineLines.push(line);
        continue;
      }
      if (line.startsWith('#')) {
        offlineLines.push(line);
        continue;
      }

      const absSeg = line.startsWith('/') || line.startsWith('http')
        ? line
        : new URL(line, baseUrl).href;
      const chunkKey = `seg_${segIdx++}`;
      segmentTasks.push({ kind: 'seg', chunkKey, url: absSeg });
      offlineLines.push(`co3x-offline://chunk/${downloadId}::${chunkKey}`);
    }

    return {
      segmentTasks,
      offlinePlaylistText: offlineLines.join('\n')
    };
  }

  const DownloadEngine = {
    tasks: new Map(), // id -> task meta + runtime { abortController, speedBps }
    initialized: false,

    async init() {
      if (this.initialized) return;
      this.initialized = true;

      try {
        const saved = await OfflineDB.getAllMeta();
        for (const item of saved) {
          // Any interrupted download on restart becomes paused so user can resume cleanly
          if (item.status === 'downloading') {
            item.status = 'paused';
            item.speedBps = 0;
            await OfflineDB.putMeta(item);
          }
          this.tasks.set(item.id, {
            ...item,
            speedBps: 0,
            abortController: null
          });
        }
      } catch (err) {
        console.warn('OfflineDB init warning:', err);
      }

      this.updateNavBadges();
      if (state.currentPage === 'downloads') {
        this.renderDashboard();
      }
    },

    findDuplicate(movieKey, quality) {
      const targetId = `${movieKey}::${quality}`;
      if (this.tasks.has(targetId)) return this.tasks.get(targetId);
      for (const task of this.tasks.values()) {
        if (task.movieKey === movieKey && task.quality === quality) {
          return task;
        }
      }
      return null;
    },

    async startHlsDownload(movie, playlistUrl, qualityLabel = 'HD') {
      await this.init();
      const movieKey = normalizeMovieKey(movie);
      const dup = this.findDuplicate(movieKey, qualityLabel);
      if (dup) {
        if (dup.status === 'completed') {
          showToast(`"${movie.title}" (${qualityLabel}) is already downloaded.`);
          return;
        }
        if (dup.status === 'downloading') {
          showToast(`"${movie.title}" (${qualityLabel}) is already downloading.`);
          return;
        }
        if (dup.status === 'paused' || dup.status === 'failed') {
          this.resume(dup.id);
          return;
        }
      }

      const id = `${movieKey}::${qualityLabel}`;
      const task = {
        id,
        movieKey,
        slug: movie.slug || movie.id,
        title: movie.title,
        poster: movie.poster || '',
        quality: qualityLabel,
        kind: 'hls',
        streamUrl: playlistUrl,
        status: 'downloading',
        downloadedBytes: 0,
        totalBytes: 0,
        progress: 0,
        speedBps: 0,
        completedSegments: 0,
        totalSegments: 0,
        segmentTasks: null,
        offlinePlaylistText: '',
        errorMessage: '',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        abortController: null
      };

      this.tasks.set(id, task);
      await OfflineDB.putMeta(this.stripRuntime(task));
      this.updateNavBadges();
      this.renderDashboard();
      showToast(`Started downloading "${movie.title}" (${qualityLabel})`);
      this.runHlsTask(task);
    },

    async startDirectFileDownload(movie, fileUrl, qualityLabel = 'HD') {
      await this.init();
      const movieKey = normalizeMovieKey(movie);
      const dup = this.findDuplicate(movieKey, qualityLabel);
      if (dup) {
        if (dup.status === 'completed') {
          showToast(`"${movie.title}" (${qualityLabel}) is already downloaded.`);
          return;
        }
        if (dup.status === 'downloading') {
          showToast(`"${movie.title}" (${qualityLabel}) is already downloading.`);
          return;
        }
        if (dup.status === 'paused' || dup.status === 'failed') {
          this.resume(dup.id);
          return;
        }
      }

      const proxiedUrl = fileUrl.startsWith('/api/')
        ? `${API_BASE}${fileUrl}`
        : `${API_BASE}/api/downloads/stream?url=${encodeURIComponent(fileUrl)}`;

      const id = `${movieKey}::${qualityLabel}`;
      const task = {
        id,
        movieKey,
        slug: movie.slug || movie.id,
        title: movie.title,
        poster: movie.poster || '',
        quality: qualityLabel,
        kind: 'mp4',
        streamUrl: proxiedUrl,
        status: 'downloading',
        downloadedBytes: 0,
        totalBytes: 0,
        progress: 0,
        speedBps: 0,
        partIndex: 0,
        errorMessage: '',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        abortController: null
      };

      this.tasks.set(id, task);
      await OfflineDB.putMeta(this.stripRuntime(task));
      this.updateNavBadges();
      this.renderDashboard();
      showToast(`Started downloading "${movie.title}" (${qualityLabel})`);
      this.runDirectFileTask(task);
    },

    stripRuntime(task) {
      const { abortController, speedBps, ...meta } = task;
      return meta;
    },

    async runHlsTask(task) {
      const controller = new AbortController();
      task.abortController = controller;
      task.status = 'downloading';
      task.errorMessage = '';
      this.updateTaskRowUI(task);

      try {
        if (!task.segmentTasks || task.segmentTasks.length === 0) {
          const res = await fetch(task.streamUrl, { signal: controller.signal });
          if (!res.ok) throw new Error(`Playlist error HTTP ${res.status}`);
          let text = await res.text();
          let activeUrl = task.streamUrl;

          // If master playlist, select best/matching variant automatically
          const variants = parseM3u8Variants(text, new URL(activeUrl, window.location.origin).href);
          if (variants.length > 0) {
            const match = variants.find((v) => v.label === task.quality) || variants[0];
            activeUrl = match.url.startsWith('/') ? `${API_BASE}${match.url}` : match.url;
            const vRes = await fetch(activeUrl, { signal: controller.signal });
            if (!vRes.ok) throw new Error(`Variant playlist HTTP ${vRes.status}`);
            text = await vRes.text();
          }

          const parsed = parseM3u8Segments(text, new URL(activeUrl, window.location.origin).href, task.id);
          if (parsed.segmentTasks.length === 0) {
            throw new Error('No media segments found in stream playlist.');
          }
          task.segmentTasks = parsed.segmentTasks;
          task.offlinePlaylistText = parsed.offlinePlaylistText;
          task.totalSegments = parsed.segmentTasks.length;
          await OfflineDB.putMeta(this.stripRuntime(task));
        }

        let windowStart = Date.now();
        let windowBytes = 0;

        for (let i = task.completedSegments; i < task.segmentTasks.length; i++) {
          if (controller.signal.aborted) return;

          const seg = task.segmentTasks[i];
          const segUrl = seg.url.startsWith('/') ? `${API_BASE}${seg.url}` : seg.url;
          const segRes = await fetch(segUrl, { signal: controller.signal });
          if (!segRes.ok) {
            throw new Error(`Segment ${i + 1} failed (HTTP ${segRes.status})`);
          }

          const buffer = await segRes.arrayBuffer();
          await OfflineDB.putChunk({
            id: `${task.id}::${seg.chunkKey}`,
            downloadId: task.id,
            index: i,
            buffer
          });

          task.completedSegments = i + 1;
          task.downloadedBytes += buffer.byteLength;
          windowBytes += buffer.byteLength;

          const avgSegSize = task.downloadedBytes / task.completedSegments;
          task.totalBytes = Math.round(avgSegSize * task.totalSegments);
          task.progress = Math.min(99, Math.round((task.completedSegments / task.totalSegments) * 100));

          const elapsed = (Date.now() - windowStart) / 1000;
          if (elapsed >= 0.45) {
            task.speedBps = windowBytes / elapsed;
            windowStart = Date.now();
            windowBytes = 0;
            task.updatedAt = Date.now();
            await OfflineDB.putMeta(this.stripRuntime(task));
            this.updateTaskRowUI(task);
          }
        }

        task.status = 'completed';
        task.progress = 100;
        task.speedBps = 0;
        task.totalBytes = task.downloadedBytes;
        task.updatedAt = Date.now();
        await OfflineDB.putMeta(this.stripRuntime(task));
        this.updateNavBadges();
        this.renderDashboard();
        showToast(`Download complete: "${task.title}"`);
      } catch (err) {
        if (err.name === 'AbortError') return;
        task.status = 'failed';
        task.speedBps = 0;
        task.errorMessage = err.message || 'Network interruption';
        task.updatedAt = Date.now();
        await OfflineDB.putMeta(this.stripRuntime(task));
        this.updateNavBadges();
        this.renderDashboard();
        showToast(`Download failed for "${task.title}": ${task.errorMessage}`);
      }
    },

    async runDirectFileTask(task) {
      const controller = new AbortController();
      task.abortController = controller;
      task.status = 'downloading';
      task.errorMessage = '';
      this.updateTaskRowUI(task);

      const headers = {};
      if (task.downloadedBytes > 0) {
        headers.Range = `bytes=${task.downloadedBytes}-`;
      }

      try {
        const res = await fetch(task.streamUrl, { headers, signal: controller.signal });
        if (!res.ok && res.status !== 206) {
          throw new Error(`HTTP ${res.status}`);
        }

        // If server ignored Range and sent 200 full body, reset partial offset cleanly
        if (res.status === 200 && task.downloadedBytes > 0) {
          await OfflineDB.deleteDownloadData(task.id);
          task.downloadedBytes = 0;
          task.partIndex = 0;
          await OfflineDB.putMeta(this.stripRuntime(task));
        }

        const contentRange = res.headers.get('content-range');
        const contentLen = res.headers.get('content-length');
        if (contentRange) {
          const m = contentRange.match(/\/(\d+)/);
          if (m) task.totalBytes = parseInt(m[1], 10);
        } else if (contentLen && task.downloadedBytes === 0) {
          task.totalBytes = parseInt(contentLen, 10);
        }

        const reader = res.body.getReader();
        let bufferAcc = [];
        let bufferAccBytes = 0;
        const FLUSH_THRESHOLD = 1024 * 512; // Persist 512 KB chunks cleanly to IndexedDB
        let speedStart = Date.now();
        let speedBytes = 0;

        const flushChunks = async () => {
          if (bufferAccBytes === 0) return;
          const merged = new Uint8Array(bufferAccBytes);
          let offset = 0;
          for (const part of bufferAcc) {
            merged.set(part, offset);
            offset += part.byteLength;
          }
          await OfflineDB.putChunk({
            id: `${task.id}::part_${task.partIndex++}`,
            downloadId: task.id,
            index: task.partIndex,
            buffer: merged.buffer
          });
          bufferAcc = [];
          bufferAccBytes = 0;
          await OfflineDB.putMeta(this.stripRuntime(task));
        };

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          bufferAcc.push(value);
          bufferAccBytes += value.byteLength;
          task.downloadedBytes += value.byteLength;
          speedBytes += value.byteLength;

          if (task.totalBytes > 0) {
            task.progress = Math.min(99, Math.round((task.downloadedBytes / task.totalBytes) * 100));
          }

          const elapsed = (Date.now() - speedStart) / 1000;
          if (elapsed >= 0.45) {
            task.speedBps = speedBytes / elapsed;
            speedStart = Date.now();
            speedBytes = 0;
            this.updateTaskRowUI(task);
          }

          if (bufferAccBytes >= FLUSH_THRESHOLD) {
            await flushChunks();
          }
        }

        await flushChunks();

        task.status = 'completed';
        task.progress = 100;
        task.speedBps = 0;
        task.totalBytes = task.downloadedBytes;
        task.updatedAt = Date.now();
        await OfflineDB.putMeta(this.stripRuntime(task));
        this.updateNavBadges();
        this.renderDashboard();
        showToast(`Download complete: "${task.title}"`);
      } catch (err) {
        if (err.name === 'AbortError') return;
        task.status = 'failed';
        task.speedBps = 0;
        task.errorMessage = err.message || 'Network error';
        task.updatedAt = Date.now();
        await OfflineDB.putMeta(this.stripRuntime(task));
        this.updateNavBadges();
        this.renderDashboard();
        showToast(`Download failed for "${task.title}": ${task.errorMessage}`);
      }
    },

    async pause(id) {
      const task = this.tasks.get(id);
      if (!task || task.status !== 'downloading') return;
      if (task.abortController) {
        task.abortController.abort();
        task.abortController = null;
      }
      task.status = 'paused';
      task.speedBps = 0;
      task.updatedAt = Date.now();
      await OfflineDB.putMeta(this.stripRuntime(task));
      this.updateNavBadges();
      this.renderDashboard();
      showToast(`Paused "${task.title}"`);
    },

    resume(id) {
      const task = this.tasks.get(id);
      if (!task || task.status === 'completed' || task.status === 'downloading') return;
      if (task.kind === 'hls') {
        this.runHlsTask(task);
      } else {
        this.runDirectFileTask(task);
      }
      this.updateNavBadges();
      this.renderDashboard();
    },

    async cancelOrDelete(id, isCancel = false) {
      const task = this.tasks.get(id);
      if (!task) return;
      if (task.abortController) {
        task.abortController.abort();
        task.abortController = null;
      }
      this.tasks.delete(id);
      await OfflineDB.deleteDownloadData(id);
      this.updateNavBadges();
      this.renderDashboard();
      showToast(isCancel ? `Cancelled "${task.title}"` : `Deleted "${task.title}"`);
    },

    async clearCompleted() {
      const toRemove = Array.from(this.tasks.values()).filter((t) => t.status === 'completed');
      if (toRemove.length === 0) {
        showToast('No completed downloads to clear.');
        return;
      }
      for (const item of toRemove) {
        this.tasks.delete(item.id);
        await OfflineDB.deleteDownloadData(item.id);
      }
      this.updateNavBadges();
      this.renderDashboard();
      showToast(`Cleared ${toRemove.length} completed downloads.`);
    },

    async playOffline(id) {
      const task = this.tasks.get(id);
      if (!task || task.status !== 'completed') return;

      Player.currentMovie = { id: task.slug, slug: task.slug, title: task.title };
      Player.servers = [];
      Player.isSeries = false;
      Player.openModal(`${task.title} (Offline)`, `${task.quality} • Offline`, 'Saved Offline Storage');
      Player.showLoading('Loading from offline storage...');

      try {
        if (task.kind === 'hls') {
          const Loader = createOfflineHlsLoader(task.id, task.offlinePlaylistText);
          if (!Loader) {
            Player.showError('HLS playback library unavailable for offline HLS.', () => this.playOffline(id));
            return;
          }
          Player.playUrl('co3x-offline://playlist.m3u8', {
            badge: `${task.quality} • Offline`,
            customHlsLoader: Loader,
            onRetry: () => this.playOffline(id)
          });
          return;
        }

        const chunks = await OfflineDB.getChunksForDownload(task.id);
        chunks.sort((a, b) => (a.index || 0) - (b.index || 0));
        if (chunks.length === 0) {
          Player.showError('Offline video file not found in storage.', () => this.playOffline(id));
          return;
        }
        const blob = new Blob(chunks.map((c) => c.buffer), { type: 'video/mp4' });
        const objectUrl = URL.createObjectURL(blob);
        Player.activeObjectUrl = objectUrl;
        Player.playUrl(objectUrl, {
          badge: `${task.quality} • Offline`,
          onRetry: () => this.playOffline(id)
        });
      } catch (err) {
        Player.showError(`Offline playback failed: ${err.message}`, () => this.playOffline(id));
      }
    },

    updateNavBadges() {
      let activeCount = 0;
      this.tasks.forEach((t) => {
        if (t.status === 'downloading') activeCount++;
      });
      const badge = $('#nav-dl-badge');
      if (badge) {
        badge.textContent = String(activeCount);
        badge.hidden = activeCount === 0;
      }
    },

    updateTaskRowUI(task) {
      const row = document.getElementById(`dl-row-${task.id}`);
      if (!row) {
        if (state.currentPage === 'downloads') this.renderDashboard();
        return;
      }
      const fill = row.querySelector('.dl-progress-fill');
      if (fill) fill.style.width = `${task.progress}%`;
      const pct = row.querySelector('.dl-pct');
      if (pct) pct.textContent = `${task.progress}%`;
      const sizeEl = row.querySelector('.dl-size');
      if (sizeEl) {
        sizeEl.textContent = task.totalBytes > 0
          ? `${formatBytes(task.downloadedBytes)} / ${formatBytes(task.totalBytes)}`
          : formatBytes(task.downloadedBytes);
      }
      const speedEl = row.querySelector('.dl-speed');
      if (speedEl) {
        speedEl.textContent = task.status === 'downloading' ? formatSpeed(task.speedBps) : '';
      }
    },

    async updateStorageSummary() {
      const el = $('#downloads-storage-info');
      if (!el) return;
      let usedByTasks = 0;
      this.tasks.forEach((t) => { usedByTasks += (t.downloadedBytes || 0); });

      if (navigator.storage?.estimate) {
        try {
          const est = await navigator.storage.estimate();
          el.textContent = `${formatBytes(usedByTasks)} saved offline • ${formatBytes(est.usage || 0)} used of ${formatBytes(est.quota || 0)} browser quota`;
          return;
        } catch {}
      }
      el.textContent = `${formatBytes(usedByTasks)} saved in offline private storage`;
    },

    renderDashboard() {
      if (state.currentPage !== 'downloads') return;

      const all = Array.from(this.tasks.values()).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      const counts = { all: all.length, downloading: 0, paused: 0, completed: 0, failed: 0 };
      all.forEach((t) => {
        if (counts[t.status] !== undefined) counts[t.status]++;
      });

      $('#stat-all').textContent = String(counts.all);
      $('#stat-downloading').textContent = String(counts.downloading);
      $('#stat-paused').textContent = String(counts.paused);
      $('#stat-completed').textContent = String(counts.completed);
      $('#stat-failed').textContent = String(counts.failed);

      this.updateStorageSummary();

      const filtered = state.dlFilter === 'all'
        ? all
        : all.filter((t) => t.status === state.dlFilter);

      const listEl = $('#downloads-list');
      const emptyEl = $('#downloads-empty');
      listEl.innerHTML = '';

      if (filtered.length === 0) {
        emptyEl.hidden = false;
        return;
      }

      emptyEl.hidden = true;
      const frag = document.createDocumentFragment();

      filtered.forEach((task) => {
        const item = document.createElement('div');
        item.className = 'dl-item';
        item.id = `dl-row-${task.id}`;

        const sizeStr = task.totalBytes > 0
          ? `${formatBytes(task.downloadedBytes)} / ${formatBytes(task.totalBytes)}`
          : (task.downloadedBytes > 0 ? formatBytes(task.downloadedBytes) : 'Calculating...');

        const statusLabel = task.status.charAt(0).toUpperCase() + task.status.slice(1);

        item.innerHTML = `
          <img class="dl-item-poster" src="${escapeHtml(task.poster || POSTER_FALLBACK)}" alt="${escapeHtml(task.title)}" loading="lazy">
          <div class="dl-item-info">
            <div class="dl-item-top">
              <span class="dl-item-title">${escapeHtml(task.title)}</span>
              <span class="tag-pill">${escapeHtml(task.quality)}</span>
              <span class="dl-status-badge dl-status-${escapeHtml(task.status)}">${escapeHtml(statusLabel)}</span>
            </div>
            <div class="dl-progress-track">
              <div class="dl-progress-fill" style="width:${task.progress || 0}%"></div>
            </div>
            <div class="dl-item-metrics">
              <span class="dl-size">${escapeHtml(sizeStr)}</span>
              <span class="dl-pct">${task.progress || 0}%</span>
              <span class="dl-speed">${task.status === 'downloading' ? escapeHtml(formatSpeed(task.speedBps)) : ''}</span>
              ${task.status === 'failed' && task.errorMessage ? `<span class="text-red">${escapeHtml(task.errorMessage)}</span>` : ''}
            </div>
          </div>
          <div class="dl-item-actions"></div>
        `;

        const img = item.querySelector('.dl-item-poster');
        img.addEventListener('error', () => { img.src = POSTER_FALLBACK; });

        const actions = item.querySelector('.dl-item-actions');
        if (task.status === 'downloading') {
          const pauseBtn = document.createElement('button');
          pauseBtn.type = 'button';
          pauseBtn.className = 'btn btn-dark btn-sm';
          pauseBtn.textContent = 'Pause';
          pauseBtn.addEventListener('click', () => this.pause(task.id));

          const cancelBtn = document.createElement('button');
          cancelBtn.type = 'button';
          cancelBtn.className = 'btn btn-dark btn-sm text-red';
          cancelBtn.textContent = 'Cancel';
          cancelBtn.addEventListener('click', () => this.cancelOrDelete(task.id, true));

          actions.append(pauseBtn, cancelBtn);
        } else if (task.status === 'paused') {
          const resumeBtn = document.createElement('button');
          resumeBtn.type = 'button';
          resumeBtn.className = 'btn btn-yellow btn-sm';
          resumeBtn.textContent = 'Resume';
          resumeBtn.addEventListener('click', () => this.resume(task.id));

          const cancelBtn = document.createElement('button');
          cancelBtn.type = 'button';
          cancelBtn.className = 'btn btn-dark btn-sm text-red';
          cancelBtn.textContent = 'Cancel';
          cancelBtn.addEventListener('click', () => this.cancelOrDelete(task.id, true));

          actions.append(resumeBtn, cancelBtn);
        } else if (task.status === 'failed') {
          const retryBtn = document.createElement('button');
          retryBtn.type = 'button';
          retryBtn.className = 'btn btn-yellow-outline btn-sm';
          retryBtn.textContent = 'Retry';
          retryBtn.addEventListener('click', () => this.resume(task.id));

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'btn btn-dark btn-sm text-red';
          delBtn.textContent = 'Delete';
          delBtn.addEventListener('click', () => this.cancelOrDelete(task.id, false));

          actions.append(retryBtn, delBtn);
        } else if (task.status === 'completed') {
          const playBtn = document.createElement('button');
          playBtn.type = 'button';
          playBtn.className = 'btn btn-red btn-sm';
          playBtn.textContent = 'Play Offline';
          playBtn.addEventListener('click', () => this.playOffline(task.id));

          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'btn btn-dark btn-sm';
          delBtn.textContent = 'Delete';
          delBtn.addEventListener('click', () => this.cancelOrDelete(task.id, false));

          actions.append(playBtn, delBtn);
        }

        frag.appendChild(item);
      });

      listEl.appendChild(frag);
    }
  };

  async function initiateMovieDownload(movie) {
    if (!movie) return;
    if (state.settings.wifiOnlyDownload) {
      const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      if (conn && conn.type === 'cellular') {
        showToast(t('toastWifiBlocked'));
        return;
      }
    }
    showToast(`Checking authorized download streams for "${movie.title}"...`);

    try {
      const resolved = await resolveMovieStreams(movie);
      const options = [];

      // Direct video files from download links if any
      (resolved.downloadLinks || []).forEach((dl) => {
        if (/\.(mp4|mkv|webm)(\?|$)/i.test(dl.url || '')) {
          options.push({
            type: 'mp4',
            label: dl.quality && dl.quality !== 'Unknown' ? `${dl.quality} Direct` : (dl.label || 'Direct File'),
            sub: [dl.provider, dl.size].filter(Boolean).join(' • ') || 'Direct Video File',
            url: dl.url
          });
        }
      });

      // Authorized HLS streams from scraper
      for (const srv of resolved.servers) {
        if (!srv?.direct_m3u8) continue;
        const proxyUrl = srv.proxy_m3u8
          ? `${API_BASE}${srv.proxy_m3u8}`
          : `${API_BASE}/api/proxy?url=${encodeURIComponent(srv.direct_m3u8)}`;

        try {
          const m3u8Res = await fetch(proxyUrl);
          if (!m3u8Res.ok) continue;
          const text = await m3u8Res.text();
          const variants = parseM3u8Variants(text, new URL(proxyUrl, window.location.origin).href);
          if (variants.length > 0) {
            variants.forEach((v) => {
              options.push({
                type: 'hls',
                label: v.label,
                sub: `${srv.name || 'Authorized Stream'} • HLS Offline`,
                url: v.url.startsWith('/') ? `${API_BASE}${v.url}` : v.url
              });
            });
          } else {
            options.push({
              type: 'hls',
              label: `${srv.name || 'HD Stream'}`,
              sub: 'Authorized HLS Offline Stream',
              url: proxyUrl
            });
          }
          break;
        } catch {
          // Try next resolved server
        }
      }

      if (options.length === 0) {
        showToast('No direct downloadable video stream found for this title. Check external mirrors below.');
        return;
      }

      if (options.length === 1) {
        const opt = options[0];
        if (opt.type === 'mp4') {
          DownloadEngine.startDirectFileDownload(movie, opt.url, opt.label);
        } else {
          DownloadEngine.startHlsDownload(movie, opt.url, opt.label);
        }
        return;
      }

      openDownloadQualityModal(movie, options);
    } catch (err) {
      showToast(`Unable to prepare download: ${err.message}`);
    }
  }

  function openDownloadQualityModal(movie, options) {
    const modal = $('#download-modal');
    const list = $('#dl-modal-options');
    $('#dl-modal-sub').textContent = `Choose an authorized quality for "${movie.title}":`;
    list.innerHTML = '';

    options.forEach((opt) => {
      const row = document.createElement('div');
      row.className = 'modal-opt-row';
      row.innerHTML = `
        <div>
          <div style="font-weight:700; font-size:0.9rem;">${escapeHtml(opt.label)}</div>
          <div style="font-size:0.76rem; color:var(--text-muted);">${escapeHtml(opt.sub)}</div>
        </div>
        <button type="button" class="btn btn-yellow btn-sm">Download</button>
      `;
      row.querySelector('button').addEventListener('click', () => {
        modal.hidden = true;
        if (opt.type === 'mp4') {
          DownloadEngine.startDirectFileDownload(movie, opt.url, opt.label);
        } else {
          DownloadEngine.startHlsDownload(movie, opt.url, opt.label);
        }
      });
      list.appendChild(row);
    });

    modal.hidden = false;
  }

  // ========================================================================
  // WATCHLIST PAGE
  // ========================================================================
  function renderWatchlistPage() {
    const grid = $('#grid-watchlist');
    const empty = $('#watchlist-empty');
    const clearBtn = $('#watchlist-clear-btn');
    const sub = $('#watchlist-subtitle');

    const items = state.watchlist;
    if (sub) {
      sub.textContent = items.length === 0
        ? 'Your saved movies and web series'
        : `${items.length} saved ${items.length === 1 ? 'title' : 'titles'}`;
    }
    if (clearBtn) clearBtn.hidden = items.length === 0;

    grid.innerHTML = '';
    if (items.length === 0) {
      empty.hidden = false;
      return;
    }

    empty.hidden = true;
    const frag = document.createDocumentFragment();
    items.forEach((movie) => {
      const card = createPosterCard(movie);
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn btn-dark btn-sm';
      removeBtn.style.marginTop = '6px';
      removeBtn.textContent = t('remove');
      removeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleWatchlist(movie);
      });
      card.querySelector('.card-body').appendChild(removeBtn);
      frag.appendChild(card);
    });
    grid.appendChild(frag);
  }

  // ========================================================================
  // SEARCH DISCOVERY & LIVE SUGGESTIONS
  // ========================================================================
  const POPULAR_SEARCH_KEYWORDS = [
    'Action', 'Thriller', 'Comedy', 'Sci-Fi', 'Horror', 'Drama',
    'Crime', 'Korean', 'Anime', 'Hollywood', 'Bollywood', '4K'
  ];

  const BROWSE_CATEGORIES_LIST = [
    { key: 'hollywood', labelKey: 'hollywood', page: 'movies' },
    { key: 'bollywood', labelKey: 'bollywood', page: 'movies' },
    { key: 'south', labelKey: 'southIndian', page: 'movies' },
    { key: 'korean', labelKey: 'korean', page: 'movies' },
    { key: 'anime', labelKey: 'animeAnimated', page: 'movies' },
    { key: 'netflix', labelKey: 'netflix', page: 'movies' },
    { key: 'amazon-prime', labelKey: 'primeVideo', page: 'movies' },
    { key: 'web-series', labelKey: 'webSeries', page: 'series' }
  ];

  function triggerSearchChip(term) {
    const input = $('#search-input');
    if (input) input.value = term;
    const clearBtn = $('#search-clear-btn');
    if (clearBtn) clearBtn.hidden = false;
    executeSearch(term);
  }

  function renderSearchDiscovery() {
    const recentWrap = $('#search-recent-wrap');
    const recentRow = $('#search-recent-chips');
    if (recentWrap && recentRow) {
      recentRow.innerHTML = '';
      if (state.searchHistory.length > 0) {
        state.searchHistory.slice(0, 8).forEach((q) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'chip-btn';
          btn.textContent = q;
          btn.addEventListener('click', () => triggerSearchChip(q));
          recentRow.appendChild(btn);
        });
        recentWrap.hidden = false;
      } else {
        recentWrap.hidden = true;
      }
    }

    const trendWrap = $('#search-trending-wrap');
    const trendRow = $('#search-trending-chips');
    if (trendWrap && trendRow) {
      trendRow.innerHTML = '';
      const trendItems = filterCatalogItems(state.trendingPool).slice(0, 8);
      if (trendItems.length > 0) {
        trendItems.forEach((m) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'chip-btn';
          btn.textContent = m.title;
          btn.addEventListener('click', () => openMovieDetails(m));
          trendRow.appendChild(btn);
        });
        trendWrap.hidden = false;
      } else {
        trendWrap.hidden = true;
      }
    }

    const popRow = $('#search-popular-chips');
    if (popRow) {
      popRow.innerHTML = '';
      POPULAR_SEARCH_KEYWORDS.forEach((kw) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chip-btn';
        btn.textContent = kw;
        btn.addEventListener('click', () => triggerSearchChip(kw));
        popRow.appendChild(btn);
      });
    }

    const catGrid = $('#search-category-chips');
    if (catGrid) {
      catGrid.innerHTML = '';
      BROWSE_CATEGORIES_LIST.forEach((cat) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'category-chip';
        btn.innerHTML = `<span>${escapeHtml(t(cat.labelKey))}</span><span>→</span>`;
        btn.addEventListener('click', () => {
          showPage(cat.page);
          if (cat.page === 'movies') {
            $$('#movies-filter-bar .filter-pill').forEach((p) => p.classList.toggle('active', p.dataset.cat === cat.key));
            loadMoviesCatalog(cat.key, true);
          } else {
            $$('#series-filter-bar .filter-pill').forEach((p) => p.classList.toggle('active', p.dataset.cat === cat.key));
            loadSeriesCatalog(cat.key, true);
          }
        });
        catGrid.appendChild(btn);
      });
    }
  }

  function renderLiveSuggestions(rawQuery) {
    const box = $('#search-suggestions');
    const list = $('#search-suggestions-list');
    if (!box || !list) return;
    const q = String(rawQuery || '').trim().toLowerCase();
    if (q.length < 1) {
      box.hidden = true;
      return;
    }

    const suggestions = [];
    const seen = new Set();
    const push = (label, meta, action) => {
      const k = label.toLowerCase();
      if (seen.has(k) || suggestions.length >= 6) return;
      seen.add(k);
      suggestions.push({ label, meta, action });
    };

    state.searchHistory
      .filter((h) => h.toLowerCase().includes(q))
      .forEach((h) => push(h, t('recentSearches'), () => triggerSearchChip(h)));

    filterCatalogItems([...state.trendingPool, ...state.searchBrowsePool, ...state.searchRawResults])
      .filter((m) => String(m.title || '').toLowerCase().includes(q))
      .forEach((m) => push(m.title, m.year || (m.media_type === 'tv' ? t('series') : t('movie')), () => openMovieDetails(m)));

    if (suggestions.length === 0) {
      box.hidden = true;
      return;
    }

    list.innerHTML = '';
    suggestions.forEach((s) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'suggestion-item';
      btn.innerHTML = `<span>${escapeHtml(s.label)}</span><span class="suggestion-meta">${escapeHtml(s.meta)}</span>`;
      btn.addEventListener('click', () => {
        box.hidden = true;
        s.action();
      });
      list.appendChild(btn);
    });
    box.hidden = false;
  }

  // ========================================================================
  // PROFILE, HISTORY, SETTINGS, THEME & i18n
  // ========================================================================
  const systemDarkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

  function applyTheme(pref = state.settings.theme) {
    const mode = pref === 'light' || pref === 'system' ? pref : 'dark';
    const resolved = mode === 'system'
      ? (systemDarkQuery && !systemDarkQuery.matches ? 'light' : 'dark')
      : mode;
    document.documentElement.dataset.theme = resolved;
    $$('#set-theme [data-theme-pref]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.themePref === mode);
    });
  }

  function applyLanguage(code = state.settings.language) {
    const active = window.CO3X_I18N ? window.CO3X_I18N.setLanguage(code) : 'en';
    state.settings.language = active;
    $$('#set-language-grid [data-lang]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.lang === active);
    });
    renderSearchDiscovery();
    updateHeroWatchlistBtn();
    syncDetailWatchlistBtn();
    updateProfileStats();
    if (state.currentPage === 'profile') {
      if (state.profileTab === 'watchlist') renderWatchlistPage();
      if (state.profileTab === 'history') renderHistoryTab();
    }
    if (state.currentPage === 'search') renderSearchView();
    if (state.currentPage === 'downloads') DownloadEngine.renderDashboard();
  }

  function getInitials(name) {
    const parts = String(name || 'COX Viewer').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'CV';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }

  function updateProfileUI() {
    const p = state.profile;
    const displayName = (p.username || '').trim() || t('guestUser');
    const initials = getInitials(displayName);
    const bg = AVATAR_GRADIENTS[p.avatar] || AVATAR_GRADIENTS.blue;

    const headerAv = $('#header-profile-btn');
    const headerTx = $('#header-avatar-text');
    const lgAv = $('#profile-avatar-btn');
    const lgTx = $('#profile-avatar-initials');
    if (headerAv) headerAv.style.background = bg;
    if (headerTx) headerTx.textContent = initials;
    if (lgAv) lgAv.style.background = bg;
    if (lgTx) lgTx.textContent = initials;
    if ($('#profile-username')) $('#profile-username').textContent = displayName;
    if ($('#acc-username-sub')) $('#acc-username-sub').textContent = displayName;
    updateProfileStats();
  }

  function updateProfileStats() {
    const wlEl = $('#profile-stat-watchlist');
    const wEl = $('#profile-stat-watched');
    const stEl = $('#profile-stat-storage');
    if (wlEl) wlEl.textContent = String(state.watchlist.length);
    if (wEl) wEl.textContent = String(state.watchHistory.length);
    if (stEl) {
      let bytes = 0;
      if (DownloadEngine?.tasks) {
        DownloadEngine.tasks.forEach((tsk) => { bytes += (tsk.downloadedBytes || 0); });
      }
      stEl.textContent = formatBytes(bytes);
    }
  }

  function renderHistoryTab() {
    const grid = $('#grid-history');
    const empty = $('#history-empty');
    const clearBtn = $('#history-clear-btn');
    const sub = $('#history-subtitle');
    if (!grid || !empty) return;

    const items = state.watchHistory;
    if (sub) {
      sub.textContent = items.length === 0
        ? t('historyEmptyTitle')
        : `${items.length} ${t('watchedLabel')}`;
    }
    if (clearBtn) clearBtn.hidden = items.length === 0;

    grid.innerHTML = '';
    if (items.length === 0) {
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    const frag = document.createDocumentFragment();
    items.forEach((m) => frag.appendChild(createPosterCard(m)));
    grid.appendChild(frag);
  }

  function setProfileTab(tabName) {
    const valid = ['watchlist', 'history', 'settings'].includes(tabName) ? tabName : 'watchlist';
    state.profileTab = valid;
    $$('.profile-tab').forEach((btn) => {
      const isAct = btn.dataset.profileTab === valid;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-selected', String(isAct));
    });
    ['watchlist', 'history', 'settings'].forEach((name) => {
      const panel = $(`#profile-panel-${name}`);
      if (panel) panel.hidden = name !== valid;
    });
    if (valid === 'watchlist') renderWatchlistPage();
    if (valid === 'history') renderHistoryTab();
    if (valid === 'settings') syncSettingsUI();
  }

  function openProfileTab(tabName = 'watchlist', updateHash = true) {
    state.profileTab = tabName;
    showPage('profile', updateHash);
    setProfileTab(tabName);
  }

  function syncSettingsUI() {
    const s = state.settings;
    if ($('#set-family-safe')) $('#set-family-safe').checked = Boolean(s.familySafeMode);
    if ($('#set-autoplay-next')) $('#set-autoplay-next').checked = Boolean(s.autoPlayNext);
    if ($('#set-wifi-only')) $('#set-wifi-only').checked = Boolean(s.wifiOnlyDownload);
    if ($('#set-notifications')) $('#set-notifications').checked = Boolean(s.notifications);

    $$('#set-age-rating [data-age]').forEach((b) => b.classList.toggle('active', b.dataset.age === s.ageRating));
    $$('#set-video-quality [data-quality]').forEach((b) => b.classList.toggle('active', b.dataset.quality === String(s.preferredQuality)));
    $$('#set-subtitle-pref [data-sub-pref]').forEach((b) => b.classList.toggle('active', b.dataset.subPref === s.subtitlePref));
    $$('#set-playback-speed [data-speed-pref]').forEach((b) => b.classList.toggle('active', Math.abs(parseFloat(b.dataset.speedPref) - Number(s.defaultSpeed)) < 0.01));
    $$('#set-theme [data-theme-pref]').forEach((b) => b.classList.toggle('active', b.dataset.themePref === s.theme));
    $$('#set-language-grid [data-lang]').forEach((b) => b.classList.toggle('active', b.dataset.lang === s.language));
  }

  function refreshFilteredViews() {
    loadHomeData();
    if (state.currentPage === 'movies') loadMoviesCatalog(state.moviesCat, true);
    if (state.currentPage === 'series') loadSeriesCatalog(state.seriesCat, true);
    if (state.currentPage === 'search') renderSearchView();
    renderSearchDiscovery();
  }

  let confirmCallback = null;
  function openConfirmModal(title, message, onConfirm) {
    $('#confirm-modal-title').textContent = title;
    $('#confirm-modal-msg').textContent = message;
    confirmCallback = onConfirm;
    $('#confirm-modal').hidden = false;
  }

  function closeConfirmModal() {
    $('#confirm-modal').hidden = true;
    confirmCallback = null;
  }

  function openInfoModal(title, htmlParagraphs) {
    $('#info-modal-title').textContent = title;
    $('#info-modal-body').innerHTML = htmlParagraphs.map((p) => `<p>${p}</p>`).join('');
    $('#info-modal').hidden = false;
  }

  let draftAvatar = 'blue';
  function openEditProfileModal(focusName = false) {
    draftAvatar = state.profile.avatar || 'blue';
    const inp = $('#profile-name-input');
    if (inp) inp.value = state.profile.username || t('guestUser');
    $$('#avatar-preset-row [data-avatar]').forEach((b) => b.classList.toggle('active', b.dataset.avatar === draftAvatar));
    $('#profile-edit-modal').hidden = false;
    if (focusName && inp) requestAnimationFrame(() => inp.focus());
  }

  async function checkForAppUpdates() {
    const desc = $('#update-status-desc');
    showToast(t('toastCheckingUpdates'));
    if (desc) desc.textContent = t('toastCheckingUpdates');
    try {
      const [pingRes, apkHead] = await Promise.all([
        fetch(`${API_BASE}/api/ping`).then((r) => r.ok).catch(() => false),
        fetch('/downloads/CO3XMOVIES-v2.2.0-release.apk', { method: 'HEAD' }).then((r) => ({ ok: r.ok, len: r.headers.get('content-length') })).catch(() => ({ ok: false, len: null }))
      ]);
      const apkInfo = apkHead.ok
        ? `Android APK v2.2.0 ready (${apkHead.len ? formatBytes(apkHead.len) : '4.4 MB'})`
        : 'Android APK v2.2.0 check unavailable';
      const srvInfo = pingRes ? 'Backend Online' : 'Backend Offline';
      const msg = `Web v2.3.0 active • ${apkInfo} • ${srvInfo}`;
      if (desc) desc.textContent = msg;
      showToast(msg);
    } catch {
      if (desc) desc.textContent = t('toastUpToDate');
      showToast(t('toastUpToDate'));
    }
  }

  // ========================================================================
  // EVENT WIRING & BOOTSTRAP
  // ========================================================================
  const SERIES_CATS = new Set([
    'web-series', 'shows', 'netflix-series', 'prime-series',
    'kdrama', 'anime-series', 'english-series', 'hindi-series'
  ]);

  function applyHashRoute() {
    const raw = (window.location.hash || '').replace(/^#/, '').trim().toLowerCase();
    if (!raw || raw === 'home') return;
    if (raw === 'settings') {
      openProfileTab('settings', false);
    } else if (raw === 'history') {
      openProfileTab('history', false);
    } else if (raw === 'watchlist') {
      openProfileTab('watchlist', false);
    } else if (raw === 'search') {
      openSearchPage();
    } else if (['movies', 'series', 'downloads', 'profile'].includes(raw)) {
      if (state.currentPage !== raw) showPage(raw, false);
    }
  }

  function bindEvents() {
    // Logo & nav buttons
    $('#logo-link')?.addEventListener('click', (e) => {
      e.preventDefault();
      showPage('home');
    });

    $$('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.page === 'search') openSearchPage();
        else showPage(btn.dataset.page);
      });
    });

    $('#header-search-btn')?.addEventListener('click', () => openSearchPage());
    $('#header-settings-btn')?.addEventListener('click', () => openProfileTab('settings'));
    $('#header-profile-btn')?.addEventListener('click', () => openProfileTab('watchlist'));

    $('#search-clear-recent-btn')?.addEventListener('click', () => {
      openConfirmModal(t('clearSearchHistory'), t('confirmClearSearch'), () => {
        SearchHistory.clear();
        showToast(t('toastSearchCleared'));
      });
    });

    // Profile Tabs & Stat Jumps
    $$('.profile-tab').forEach((btn) => {
      btn.addEventListener('click', () => setProfileTab(btn.dataset.profileTab));
    });
    $$('[data-profile-jump]').forEach((btn) => {
      btn.addEventListener('click', () => setProfileTab(btn.dataset.profileJump));
    });
    $('#profile-stat-storage-btn')?.addEventListener('click', () => showPage('downloads'));
    $('#profile-edit-btn')?.addEventListener('click', () => openEditProfileModal(true));
    $('#profile-avatar-btn')?.addEventListener('click', () => openEditProfileModal(false));

    // History clear
    $('#history-clear-btn')?.addEventListener('click', () => {
      openConfirmModal(t('clearWatchHistory'), t('confirmClearHistory'), () => {
        WatchHistory.clear();
        showToast(t('toastHistoryCleared'));
      });
    });

    // Settings Switches
    $('#set-family-safe')?.addEventListener('change', (e) => {
      state.settings.familySafeMode = Boolean(e.target.checked);
      saveSettings();
      refreshFilteredViews();
      showToast(t('toastSaved'));
    });

    $('#set-autoplay-next')?.addEventListener('change', (e) => {
      state.settings.autoPlayNext = Boolean(e.target.checked);
      saveSettings();
      showToast(t('toastSaved'));
    });

    $('#set-wifi-only')?.addEventListener('change', (e) => {
      state.settings.wifiOnlyDownload = Boolean(e.target.checked);
      saveSettings();
      showToast(t('toastSaved'));
    });

    $('#set-notifications')?.addEventListener('change', async (e) => {
      const want = Boolean(e.target.checked);
      if (want && typeof Notification !== 'undefined' && Notification.permission === 'default') {
        try { await Notification.requestPermission(); } catch {}
      }
      state.settings.notifications = want;
      saveSettings();
      showToast(t('toastSaved'));
    });

    // Settings Segmented Buttons
    $$('#set-age-rating [data-age]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.settings.ageRating = btn.dataset.age;
        saveSettings();
        syncSettingsUI();
        refreshFilteredViews();
        showToast(t('toastSaved'));
      });
    });

    $$('#set-video-quality [data-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.settings.preferredQuality = btn.dataset.quality;
        saveSettings();
        syncSettingsUI();
        showToast(t('toastSaved'));
      });
    });

    $$('#set-subtitle-pref [data-sub-pref]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.settings.subtitlePref = btn.dataset.subPref;
        saveSettings();
        syncSettingsUI();
        showToast(t('toastSaved'));
      });
    });

    $$('#set-playback-speed [data-speed-pref]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sp = parseFloat(btn.dataset.speedPref) || 1;
        state.settings.defaultSpeed = sp;
        try { localStorage.setItem(SPEED_KEY, String(sp)); } catch {}
        saveSettings();
        syncSettingsUI();
        showToast(t('toastSaved'));
      });
    });

    $$('#set-theme [data-theme-pref]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.settings.theme = btn.dataset.themePref;
        saveSettings();
        applyTheme(state.settings.theme);
        showToast(t('toastSaved'));
      });
    });

    if (systemDarkQuery && systemDarkQuery.addEventListener) {
      systemDarkQuery.addEventListener('change', () => {
        if (state.settings.theme === 'system') applyTheme('system');
      });
    }

    // 7-Language Full App Switcher
    $$('#set-language-grid [data-lang]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const code = btn.dataset.lang;
        state.settings.language = code;
        saveSettings();
        applyLanguage(code);
        const langObj = (window.CO3X_I18N?.LANGUAGES || []).find((l) => l.code === code);
        showToast(t('toastLangChanged', { lang: langObj ? langObj.nativeName : code }));
      });
    });

    // App Management Actions
    $('#act-clear-cache')?.addEventListener('click', () => {
      openConfirmModal(t('clearCache'), t('confirmClearCache'), async () => {
        responseCache.clear();
        posterLookupCache.clear();
        prewarmedStreamKeys.clear();
        if (window.caches?.keys) {
          try {
            const keys = await window.caches.keys();
            await Promise.all(keys.map((k) => window.caches.delete(k)));
          } catch {}
        }
        showToast(t('toastCacheCleared'));
      });
    });

    $('#act-clear-search')?.addEventListener('click', () => {
      openConfirmModal(t('clearSearchHistory'), t('confirmClearSearch'), () => {
        SearchHistory.clear();
        showToast(t('toastSearchCleared'));
      });
    });

    $('#act-clear-history')?.addEventListener('click', () => {
      openConfirmModal(t('clearWatchHistory'), t('confirmClearHistory'), () => {
        WatchHistory.clear();
        showToast(t('toastHistoryCleared'));
      });
    });

    $('#act-check-updates')?.addEventListener('click', () => checkForAppUpdates());

    // Community & Support (Real configured links only — zero invented URLs)
    $('#act-telegram')?.addEventListener('click', () => {
      showToast(t('toastNotConfigured'));
      openInfoModal(t('telegramCommunity'), [
        'No Telegram Community URL is configured in this build yet.',
        'Provide your official Telegram channel URL to link this button directly.'
      ]);
    });

    $('#act-support')?.addEventListener('click', () => {
      showToast(t('toastNotConfigured'));
      openInfoModal(t('contactSupport'), [
        'No Contact Support email or URL is configured in this build yet.',
        'Provide your official support email or help link to enable direct contact.'
      ]);
    });

    $('#act-privacy')?.addEventListener('click', () => {
      openInfoModal(t('privacyPolicy'), [
        '<strong>Local Device Storage:</strong> COX MOVIES stores your Watchlist, Watch History, Search History, Theme, Language, Playback Preferences, and Profile name exclusively inside your browser\'s <code>localStorage</code>.',
        '<strong>Offline Downloads:</strong> Downloaded videos reside inside origin-private <code>IndexedDB</code> storage on your device.',
        '<strong>No External Tracking Profile:</strong> Changing settings or profile info does not create a cloud account or upload personal data to external servers.'
      ]);
    });

    $('#act-terms')?.addEventListener('click', () => {
      openInfoModal(t('termsConditions'), [
        'Use COX MOVIES solely to browse and play content sources you are authorized to access and stream.',
        'Do not use this application to bypass copyright protections, DRM, or third-party access controls.',
        'Browser storage quotas and offline availability depend on your browser and device settings.'
      ]);
    });

    $('#act-about')?.addEventListener('click', () => {
      openInfoModal(t('aboutApp'), [
        '<strong>COX MOVIES</strong> — Web Frontend v2.3.0 • Companion Android APK v2.2.0.',
        'Built with a dark navy &amp; blue OTT interface, centralized 7-language translation engine, full-screen theatre video player, offline IndexedDB downloads, and direct integration with existing streaming APIs.'
      ]);
    });

    // User Account Settings
    $('#act-edit-profile')?.addEventListener('click', () => openEditProfileModal(true));
    $('#act-change-username')?.addEventListener('click', () => openEditProfileModal(true));
    $('#act-change-avatar')?.addEventListener('click', () => openEditProfileModal(false));
    $('#act-account-prefs')?.addEventListener('click', () => {
      let bytes = 0;
      if (DownloadEngine?.tasks) DownloadEngine.tasks.forEach((tsk) => { bytes += (tsk.downloadedBytes || 0); });
      openInfoModal(t('accountPrefs'), [
        `<strong>${escapeHtml(t('usernameLabel'))}:</strong> ${escapeHtml(state.profile.username || t('guestUser'))}`,
        `<strong>${escapeHtml(t('statWatchlist'))}:</strong> ${state.watchlist.length}`,
        `<strong>${escapeHtml(t('statWatched'))}:</strong> ${state.watchHistory.length}`,
        `<strong>${escapeHtml(t('statStorage'))}:</strong> ${formatBytes(bytes)}`
      ]);
    });

    $('#act-logout')?.addEventListener('click', () => {
      openConfirmModal(t('logout'), t('confirmLogout'), () => {
        state.profile = { username: 'COX Viewer', avatar: 'blue', loggedIn: false };
        saveProfile();
        updateProfileUI();
        showToast(t('toastLoggedOut'));
      });
    });

    // Edit Profile Modal
    $$('#avatar-preset-row [data-avatar]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draftAvatar = btn.dataset.avatar;
        $$('#avatar-preset-row [data-avatar]').forEach((b) => b.classList.toggle('active', b.dataset.avatar === draftAvatar));
      });
    });
    const closeProfileModal = () => { $('#profile-edit-modal').hidden = true; };
    $('#profile-edit-close')?.addEventListener('click', closeProfileModal);
    $('#profile-edit-cancel')?.addEventListener('click', closeProfileModal);
    $('#profile-edit-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'profile-edit-modal') closeProfileModal();
    });
    $('#profile-edit-save')?.addEventListener('click', () => {
      const val = ($('#profile-name-input')?.value || '').trim();
      state.profile.username = val || 'COX Viewer';
      state.profile.avatar = draftAvatar;
      state.profile.loggedIn = true;
      saveProfile();
      updateProfileUI();
      closeProfileModal();
      showToast(t('toastProfileSaved'));
    });

    // Confirm Modal
    $('#confirm-modal-close')?.addEventListener('click', closeConfirmModal);
    $('#confirm-modal-cancel')?.addEventListener('click', closeConfirmModal);
    $('#confirm-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'confirm-modal') closeConfirmModal();
    });
    $('#confirm-modal-ok')?.addEventListener('click', () => {
      const fn = confirmCallback;
      closeConfirmModal();
      if (typeof fn === 'function') fn();
    });

    // Info Modal
    const closeInfoModal = () => { $('#info-modal').hidden = true; };
    $('#info-modal-close')?.addEventListener('click', closeInfoModal);
    $('#info-modal-ok')?.addEventListener('click', closeInfoModal);
    $('#info-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'info-modal') closeInfoModal();
    });

    $$('.bottom-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.page === 'search') {
          openSearchPage();
        } else {
          showPage(btn.dataset.page);
        }
      });
    });

    // Hero carousel prev/next & hover pause
    $('#hero-prev-btn')?.addEventListener('click', () => stepHeroSlide(-1));
    $('#hero-next-btn')?.addEventListener('click', () => stepHeroSlide(1));
    $('#hero-spotlight')?.addEventListener('mouseenter', () => {
      if (heroTimer) {
        clearInterval(heroTimer);
        heroTimer = null;
      }
    });
    $('#hero-spotlight')?.addEventListener('mouseleave', () => restartHeroAutoplay());

    // Worldwide quick filter tabs on Home
    $$('#home-worldwide-tabs [data-world-cat]').forEach((pill) => {
      pill.addEventListener('click', () => {
        $$('#home-worldwide-tabs [data-world-cat]').forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');
        loadWorldwideSection(pill.dataset.worldCat || 'worldwide');
      });
    });

    $$('[data-scroll]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const row = document.getElementById(btn.dataset.scroll);
        const dir = parseInt(btn.dataset.dir, 10) || 1;
        if (row) {
          row.scrollBy({ left: dir * 560, behavior: 'smooth' });
        }
      });
    });

    // Horizontal wheel scroll assist on desktop poster shelves
    $$('.poster-row').forEach((row) => {
      row.addEventListener('wheel', (e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.deltaY !== 0) {
          const canScrollH = row.scrollWidth > row.clientWidth + 4;
          if (!canScrollH) return;
          if ((e.deltaY > 0 && row.scrollLeft + row.clientWidth < row.scrollWidth - 2) ||
              (e.deltaY < 0 && row.scrollLeft > 2)) {
            e.preventDefault();
            row.scrollLeft += e.deltaY * 1.4;
          }
        }
      }, { passive: false });
    });

    $$('[data-nav]').forEach((el) => {
      el.addEventListener('click', () => {
        const cat = el.dataset.cat;
        const page = (cat && SERIES_CATS.has(cat)) ? 'series' : el.dataset.nav;
        showPage(page);
        if (page === 'movies' && cat) {
          $$('#movies-filter-bar .filter-pill').forEach((p) => {
            p.classList.toggle('active', p.dataset.cat === cat);
          });
          loadMoviesCatalog(cat, true);
        } else if (page === 'series' && cat) {
          $$('#series-filter-bar .filter-pill').forEach((p) => {
            p.classList.toggle('active', p.dataset.cat === cat);
          });
          loadSeriesCatalog(cat, true);
        }
      });
    });

    // Mobile drawer toggle
    $('#mobile-menu-btn')?.addEventListener('click', () => {
      const nav = $('#nav-links');
      const expanded = nav.classList.toggle('open');
      $('#mobile-menu-btn').setAttribute('aria-expanded', String(expanded));
    });

    // Full-screen Search Page controls, filters & live debounced search
    const searchInput = $('#search-input');
    $('#search-back-btn')?.addEventListener('click', () => closeSearchPage());
    $('#search-close-btn')?.addEventListener('click', () => closeSearchPage());
    $('#search-empty-back-btn')?.addEventListener('click', () => closeSearchPage());

    $('#search-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      clearTimeout(state.searchDebounce);
      const q = (searchInput?.value || '').trim();
      if (q) executeSearch(q);
      else loadDefaultSearchBrowse();
    });

    searchInput?.addEventListener('input', (e) => onSearchInput(e.target.value));
    $('#search-clear-btn')?.addEventListener('click', () => {
      if (searchInput) searchInput.value = '';
      onSearchInput('');
      searchInput?.focus();
    });

    $$('#search-filter-bar .search-filter-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        $$('#search-filter-bar .search-filter-pill').forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');
        state.searchFilter = pill.dataset.searchFilter || 'all';
        const q = (searchInput?.value || '').trim();
        if (q) {
          renderSearchView();
        } else {
          loadDefaultSearchBrowse();
        }
      });
    });

    // Keyboard shortcut '/' opens full-screen search, 'Escape' closes full-screen search
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.currentPage === 'search' && $('#player-modal').hidden) {
        closeSearchPage();
        return;
      }
      if (e.key === '/' && $('#player-modal').hidden) {
        const tag = e.target?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
          e.preventDefault();
          openSearchPage();
        }
      }
    });

    // Movies & Series filters + pagination
    $$('#movies-filter-bar .filter-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        $$('#movies-filter-bar .filter-pill').forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');
        loadMoviesCatalog(pill.dataset.cat, true);
      });
    });

    $('#movies-load-more-btn')?.addEventListener('click', () => {
      state.moviesPage++;
      loadMoviesCatalog(state.moviesCat, false);
    });

    $('#movies-retry-btn')?.addEventListener('click', () => {
      responseCache.delete(`cat_${state.moviesCat}_1`);
      loadMoviesCatalog(state.moviesCat, true);
    });

    $$('#series-filter-bar .filter-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        $$('#series-filter-bar .filter-pill').forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');
        loadSeriesCatalog(pill.dataset.cat, true);
      });
    });

    $('#series-load-more-btn')?.addEventListener('click', () => {
      state.seriesPage++;
      loadSeriesCatalog(state.seriesCat, false);
    });

    $('#series-retry-btn')?.addEventListener('click', () => {
      responseCache.delete(`series_${state.seriesCat}_1`);
      loadSeriesCatalog(state.seriesCat, true);
    });

    // Details back buttons
    const goBack = () => {
      const prev = state.previousPage && state.previousPage !== 'details' ? state.previousPage : 'home';
      showPage(prev);
    };
    $('#detail-back-btn')?.addEventListener('click', goBack);
    $('#detail-error-back-btn')?.addEventListener('click', goBack);

    // Downloads dashboard filters & clear
    $$('.dl-stat-card').forEach((card) => {
      card.addEventListener('click', () => {
        $$('.dl-stat-card').forEach((c) => c.classList.remove('active'));
        card.classList.add('active');
        state.dlFilter = card.dataset.dlFilter || 'all';
        DownloadEngine.renderDashboard();
      });
    });

    $('#downloads-clear-btn')?.addEventListener('click', () => DownloadEngine.clearCompleted());

    // Download quality modal close
    $('#dl-modal-close')?.addEventListener('click', () => {
      $('#download-modal').hidden = true;
    });
    $('#download-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'download-modal') e.target.hidden = true;
    });

    // Watchlist clear
    $('#watchlist-clear-btn')?.addEventListener('click', () => {
      openConfirmModal(t('tabWatchlist'), t('confirmClearWatchlist'), () => {
        state.watchlist = [];
        saveWatchlist();
        renderWatchlistPage();
        updateCardWatchlistButtons();
        updateProfileStats();
        showToast('Watchlist cleared');
      });
    });

    window.addEventListener('hashchange', applyHashRoute);
  }

  document.addEventListener('DOMContentLoaded', () => {
    applyTheme(state.settings.theme);
    applyLanguage(state.settings.language);
    syncSettingsUI();
    updateProfileUI();
    bindEvents();
    updateWatchlistBadge();
    DownloadEngine.init();
    renderSearchDiscovery();
    loadHomeData();
    applyHashRoute();
  });
})();
