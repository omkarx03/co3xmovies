const http = require('http');

function getJson(path) {
  return new Promise((resolve, reject) => {
    const req = http.get(`http://127.0.0.1:3000${path}`, { timeout: 35000 }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        try {
          resolve({ status: res.statusCode, json: JSON.parse(text) });
        } catch {
          resolve({ status: res.statusCode, json: null, text });
        }
      });
    });
    req.on('timeout', () => { req.destroy(new Error('HTTP timeout')); });
    req.on('error', reject);
  });
}

(async () => {
  const worldwideCats = [
    'worldwide', 'hollywood', 'bollywood', 'south', 'dual-audio', 'hindi-dubbed',
    'korean', 'japanese', 'spanish', 'french', 'punjabi', 'anime', 'netflix', 'amazon-prime',
    'web-series', 'shows', 'netflix-series', 'prime-series', 'kdrama', 'anime-series',
    'hindi-series', 'english-series'
  ];

  console.log('=== 1. Worldwide Categories Audit (HDHub4u only) ===');
  const catResults = [];
  for (const cat of worldwideCats) {
    const { status, json } = await getJson(`/api/category?cat=${encodeURIComponent(cat)}&page=1`);
    const list = json?.results || [];
    const sample = list[0]?.title || '(none)';
    const anyDb = list.some((i) => i.is_database);
    const ok = status === 200 && list.length > 0 && !anyDb;
    catResults.push({ cat, count: list.length, ok, sample });
    console.log(`${ok ? '[PASS]' : '[FAIL]'} cat=${cat.padEnd(15)} count=${String(list.length).padStart(2)} anyDb=${anyDb} sample="${sample}"`);
  }

  console.log('\n=== 2. Single-Server HDHub4u Enforcement ===');
  const sampleMovies = [];
  for (const cat of ['hollywood', 'korean', 'bollywood']) {
    const { json } = await getJson(`/api/category?cat=${cat}&page=1`);
    const movie = (json?.results || []).find((m) => m.media_type === 'movie') || json?.results?.[0];
    if (movie) sampleMovies.push({ cat, movie });
  }

  let streamPass = 0;
  for (const { cat, movie } of sampleMovies) {
    const { status, json } = await getJson(`/api/streams?url=${encodeURIComponent(movie.slug)}&title=${encodeURIComponent(movie.title)}`);
    const servers = json?.servers || [];
    const singleOk = status === 200
      && json?.source === 'HDHub4u'
      && (json?.media_type === 'tv' ? servers.length >= 1 : (servers.length === 1 && servers[0]?.name === 'HDHub4u Server'));
    if (singleOk) streamPass++;
    console.log(`${singleOk ? '[PASS]' : '[WARN]'} ${cat}: "${movie.title}" -> source=${json?.source} type=${json?.media_type} servers=${servers.length} first="${servers[0]?.name || 'none'}"`);
  }

  const passedCats = catResults.filter((r) => r.ok).length;
  console.log(`\nSummary: Worldwide Categories ${passedCats}/${worldwideCats.length} non-empty & non-DB | Stream Checks ${streamPass}/${sampleMovies.length}`);
  if (passedCats < worldwideCats.length - 1 || streamPass === 0) process.exit(1);
})();
