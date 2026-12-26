// Uygulamanın gerçek "Dünya'nın içinden" ekranını sahte saatle kare kare kaydeder.  node app.cjs <çıkış klasörü> <ilk kare> <son kare>
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '../../prototype'), [out, A, Z] = [process.argv[2], +process.argv[3], +process.argv[4]], PORT = 8765 + A;
const T = { html: 'text/html', js: 'text/javascript', webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png', woff2: 'font/woff2', json: 'application/json' };
const srv = http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u.endsWith('/')) u += 'index.html'; const f = path.join(ROOT, u); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': T[f.split('.').pop()] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(PORT);
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const c = await b.newContext({ viewport: { width: 440, height: 950 }, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' });
  const p = await c.newPage(); await p.goto(`http://localhost:${PORT}/`, { waitUntil: 'domcontentloaded' });
  await p.addStyleTag({ content: '*{user-select:none!important;-webkit-user-select:none!important;outline:none!important}' });
  await p.waitForTimeout(4000); await p.evaluate(() => document.querySelector('#btnGuest')?.click()); await p.waitForTimeout(3500);
  await p.evaluate(() => document.querySelector('[data-sky-ar-open]').click()); await p.waitForTimeout(3500);
  const ease = x => x < .5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
  await p.evaluate(() => { const e = [...document.querySelectorAll('*')].find(x => x.querySelector && x.querySelector(':scope > .sar-lb')) || document.querySelector('.sar-lb').parentElement; window.__sar = e;
    window.__mv = (type, cy) => e.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: 220, clientY: cy, bubbles: true, isPrimary: true })); });
  await p.evaluate(() => { try { window.__sar.setPointerCapture = () => {}; } catch (e) {} window.__mv('pointerdown', 900); });
  // Sanal saat: uygulamanın kendi animasyonları (cam açılması 900 ms) kare başına tam 1/30 sn ilerler
  await p.evaluate(() => { const d0 = Date.now(), p0 = performance.now(); window.__v = 0; Date.now = () => d0 + window.__v; performance.now = () => p0 + window.__v; });
  for (let f = Math.max(0, A - 1); f < Z; f++) {
    const y = 1010 * ease(Math.min(1, f / 62));
    await p.evaluate(([v, ms]) => new Promise(r => { window.__v = ms; window.__mv('pointermove', v); requestAnimationFrame(() => requestAnimationFrame(r)); }), [900 - y, f * 1000 / 30]);
    if (f === A - 1) await p.waitForTimeout(1500);   // etiketlerin CSS geçişi otursun
    if (f >= A) await p.screenshot({ path: `${out}/a${String(f).padStart(3, '0')}.jpg`, type: 'jpeg', quality: 92 });
  }
  await b.close(); srv.close(); process.exit();
})();
