const http = require('http');

function getJson(p) {
  return new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:3000${p}`, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        try { resolve({ status: res.statusCode, json: JSON.parse(text), text }); }
        catch { resolve({ status: res.statusCode, json: null, text }); }
      });
    }).on('error', reject);
  });
}

function getRaw(p) {
  return new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:3000${p}`, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, buf: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
}

async function checkTitle(label, slug, title) {
  const { status, json } = await getJson(`/api/streams?url=${encodeURIComponent(slug)}&title=${encodeURIComponent(title)}`);
  const valid = (json?.servers || []).filter(s => s.direct_m3u8);
  let proxyCheck = 'SKIP';
  if (valid.length > 0 && valid[0].proxy_m3u8) {
    if (valid[0].stream_type === 'mp4') {
      proxyCheck = 'MP4';
    } else {
      const m = await getRaw(valid[0].proxy_m3u8);
      proxyCheck = m.status === 200 && m.buf.toString('utf8').includes('#EXTM3U')
        ? `M3U8_OK(${m.buf.length}B)`
        : `M3U8_ERR(${m.status})`;
    }
  }
  console.log(`${valid.length > 0 ? '[PASS]' : '[FAIL]'} ${label}: "${title}" | http=${status} valid=${valid.length}/${json?.servers?.length || 0} | primary=${(valid[0]?.direct_m3u8 || '').slice(0, 65)} | proxy=${proxyCheck}`);
  return valid.length > 0;
}

(async () => {
  console.log('=== 1. Re-testing previously failing titles via live /api/search + /api/streams ===');
  let targetedPass = 0;
  for (const name of ['Vaazha II', 'The Man with the Bag', 'In a Holidaze', 'Gothika', 'Before I Go to Sleep']) {
    const s = await getJson(`/api/search?q=${encodeURIComponent(name)}`);
    const hit = s.json?.results?.[0];
    if (hit && await checkTitle('SearchFix', hit.slug, hit.title)) targetedPass++;
  }
  console.log(`Targeted previously-failing fixes: ${targetedPass}/5\n`);

  console.log('=== 2. Testing dynamic catalog sections ===');

  // Dynamically pull exact slugs from categories first so slugs never drift
  const [tr, pop, rec, feat, lat, ser] = await Promise.all([
    getJson('/api/trending?limit=5'),
    getJson('/api/category?cat=top_rated&page=1'),
    getJson('/api/category?cat=hollywood&page=1'),
    getJson('/api/featured?limit=5'),
    getJson('/api/category?cat=all&page=1'),
    getJson('/api/category?cat=web-series&page=1')
  ]);

  const dynamicItems = [
    ['Featured', feat.json.results.slice(0, 3)],
    ['Trending', tr.json.results.slice(0, 3)],
    ['Latest', lat.json.results.slice(0, 3)],
    ['Popular', pop.json.results.slice(0, 3)],
    ['Recommended', rec.json.results.slice(0, 3)],
    ['Series', ser.json.results.slice(0, 3)]
  ];

  let pass = 0, total = 0;
  for (const [sec, items] of dynamicItems) {
    for (const item of items) {
      total++;
      if (await checkTitle(sec, item.slug, item.title)) pass++;
    }
  }
  console.log(`\nSummary: ${pass}/${total} catalog sample items resolved direct playable streams!`);
})();
