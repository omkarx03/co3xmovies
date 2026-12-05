# CO3XMOVIES (CO3XHDMOVIES)

Lightweight, fast, responsive movie & web series streaming web application powered by a single direct **HDHub4u Server** backend and built-in HTML5 / HLS.js video player.

## Highlights
- **Dark Gold & Subtle Red Theme**: Clean minimalist UI styled in black (`#070709`), dark yellow/gold (`#1a1405` / `#facc15`), and subtle crimson accents (`#e11d48`).
- **Single-Server HDHub4u Streaming**: Every movie resolves directly to a single verified HDHub4u stream without cluttered mirror lists; multi-episode Web Series expose clean episode selectors.
- **Worldwide Catalog**: Filter movies and series across global regions, languages, and OTT platforms (`Hollywood`, `Bollywood`, `South Indian`, `Korean` / `K-Drama`, `Japanese` / `Anime`, `Spanish`, `French`, `Punjabi`, `Netflix`, `Prime Video`, `Dual Audio`, `Hindi Dubbed`, `4K / WEB-DL`).
- **Built-In Player**: Native `<video>` + adaptive `HLS.js` playback with buffered progress indicator, auto-hiding controls, quality/audio/speed selectors, WebVTT/SRT subtitles, keyboard shortcuts, and resilient stream proxy (`/api/proxy`).
- **Instant Quick Search, Watchlist & Offline Downloads**: Debounced live search dropdown, `localStorage` watchlist persistence, and IndexedDB (`CO3XOfflineDB`) pause/resume/cancel offline downloads.

## Quick Start

```bash
npm install
npm start
```

Open **http://localhost:3000** in your browser.
*(Optionally copy `.env.example` to `.env` to customize `PORT` or `JWT_SECRET`.)*
