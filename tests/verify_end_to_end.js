const assert = require('assert');
const http = require('http');

function get(urlPath) {
  return new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:3000${urlPath}`, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        resolve({ status: res.statusCode, headers: res.headers, body: buf.toString('utf8'), buf });
      });
    }).on('error', reject);
  });
}

async function main() {
  // 1. Verify frontend static assets served by live server
  const htmlRes = await get('/');
  assert.strictEqual(htmlRes.status, 200, '/ should return 200');
  assert.ok(htmlRes.body.includes('<title>CO3XMOVIES</title>'), 'Title must be CO3XMOVIES');
  assert.ok(htmlRes.body.includes('id="video-player"') && !htmlRes.body.includes('<iframe'), 'Built-in video player with zero iframes');
  const cssRes = await get('/style.css');
  assert.strictEqual(cssRes.status, 200, '/style.css should return 200');
  assert.ok(cssRes.body.includes('--bg-dark-yellow:') && cssRes.body.includes('--red:'), 'Dark yellow & subtle red tokens present');
  const jsRes = await get('/app.js');
  assert.strictEqual(jsRes.status, 200, '/app.js should return 200');
  assert.ok(jsRes.body.includes('CO3XOfflineDB') && jsRes.body.includes('createOfflineHlsLoader'), 'Offline DB & HLS loader present');
  console.log('✓ Static frontend assets (/, /style.css, /app.js) verified live on :3000');

  // 2. Verify all 5 Homepage sections return real scraped data
  const sections = [
    ['Featured Movies', '/api/featured?limit=24'],
    ['Trending Movies', '/api/trending?limit=24'],
    ['Latest Movies', '/api/category?cat=all&page=1'],
    ['Popular Movies', '/api/category?cat=top_rated&page=1'],
    ['Recommended Movies', '/api/category?cat=hollywood&page=1'],
    ['Web Series', '/api/category?cat=web-series&page=1']
  ];
  for (const [label, ep] of sections) {
    const r = await get(ep);
    assert.strictEqual(r.status, 200, `${label} HTTP 200`);
    const json = JSON.parse(r.body);
    assert.strictEqual(json.status, 'success', `${label} status success`);
    assert.ok(Array.isArray(json.results) && json.results.length > 0, `${label} should return real items`);
    console.log(`✓ ${label}: ${json.results.length} real items (sample: "${json.results[0].title}")`);
  }

  // 3. Verify Search -> Details -> Streams -> M3U8 Proxy -> First Segment end-to-end
  const searchRes = await get('/api/search?q=Mirzapur');
  assert.strictEqual(searchRes.status, 200);
  const searchJson = JSON.parse(searchRes.body);
  assert.ok(searchJson.results && searchJson.results.length > 0);
  const target = searchJson.results[0];
  console.log(`✓ Search found "${target.title}" (${target.slug})`);

  const detRes = await get(`/api/details?url=${encodeURIComponent(target.slug)}&title=${encodeURIComponent(target.title)}`);
  assert.strictEqual(detRes.status, 200);
  const detJson = JSON.parse(detRes.body);
  const det = detJson.details || detJson.data;
  assert.ok(det && det.title, 'Details must include title');
  console.log(`✓ Details fetched: "${det.title}" | Year: ${det.year} | Rating: ${det.rating}`);

  const strRes = await get(`/api/streams?url=${encodeURIComponent(target.slug)}&title=${encodeURIComponent(target.title)}`);
  assert.strictEqual(strRes.status, 200);
  const strJson = JSON.parse(strRes.body);
  assert.ok(strJson.primary_proxy_m3u8, 'Streams must include primary_proxy_m3u8');
  console.log(`✓ Streams resolved (${strJson.servers.length} server/episode options)`);

  // Probe the rewritten M3U8 playlist through /api/proxy
  const m3u8Res = await get(strJson.primary_proxy_m3u8);
  assert.strictEqual(m3u8Res.status, 200, 'Proxied M3U8 must return 200');
  assert.ok(m3u8Res.body.includes('#EXTM3U'), 'Proxied playlist must start with #EXTM3U');
  console.log(`✓ Proxied M3U8 playlist valid (${m3u8Res.body.length} bytes, rewritten to /api/proxy)`);

  // Find first non-comment line in playlist (could be variant playlist or direct media segment)
  const firstMediaLine = m3u8Res.body.split(/\r?\n/).find((l) => l.trim() && !l.trim().startsWith('#'));
  assert.ok(firstMediaLine && firstMediaLine.startsWith('/api/proxy'), 'Rewritten M3U8 entry must route through /api/proxy');
  const childRes = await get(firstMediaLine.trim());
  assert.strictEqual(childRes.status, 200, 'Proxied child playlist/segment must return 200');
  assert.ok(childRes.buf.length > 0, 'Proxied child resource must contain bytes');
  console.log(`✓ Proxied child stream resource verified (${childRes.buf.length} bytes)`);

  console.log('\n🎉 END-TO-END BACKEND + SCRAPER + STREAM PROXY VERIFIED!');
}

main().catch((err) => {
  console.error('END-TO-END VERIFICATION FAILED:', err);
  process.exit(1);
});
