// node render.cjs <çalışma klasörü> <keys t1,t2,…>  |  <çalışma klasörü> <ilk kare> <son kare>
const { chromium } = require('playwright'), fs = require('fs'), path = require('path'); const [W, a, z] = process.argv.slice(2), ROOT = path.resolve(__dirname, '../..');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: 1080, height: 1920 } });
  p.on('pageerror', e => console.log('HATA', e.message)); p.on('console', m => m.type() === 'error' && console.log('HATA', m.text()));
  await p.route('http://c.local/**', r => { const u = new URL(r.request().url()).pathname; let f;
    if (u === '/') return r.fulfill({ contentType: 'text/html; charset=utf-8', body: fs.readFileSync(__dirname + '/scene.html', 'utf8').replace('__PLAN__', () => fs.readFileSync(__dirname + '/plan.json', 'utf8')).replace('__WORDS__', () => JSON.stringify(JSON.parse(fs.readFileSync(W + '/words-M1.json', 'utf8')).M1)) });
    f = u.startsWith('/w/app/') ? path.join(W, 'app', path.basename(u)) : /^\/prototype\/lib\/fonts\/[\w.-]+$/.test(u) ? ROOT + u : null; return f && fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' }); });
  await p.goto('http://c.local/'); await p.evaluate(() => ready());
  if (z === undefined) for (const t of a.split(',')) { await p.evaluate(t => render(t), +t); await p.screenshot({ path: `${W}/k${t}.jpg`, type: 'jpeg' }); }
  else { fs.mkdirSync(W + '/f', { recursive: true }); for (let f = +a; f < +z; f++) { await p.evaluate(t => render(t), f / 30); await p.screenshot({ path: `${W}/f/${String(f).padStart(4, '0')}.jpg`, type: 'jpeg', quality: 94 }); } }
  await b.close();
})();
