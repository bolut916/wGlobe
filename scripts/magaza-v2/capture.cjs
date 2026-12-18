// Mağaza v2: uygulamanın gerçek ekranları, App Store 6,9" çözünürlüğünde (440×956 @3 = 1320×2868).
//   node scripts/magaza-v2/capture.cjs <site> <tr|en> <çıktı-klasörü> [adım...]
//   ör. node scripts/magaza-v2/capture.cjs http://localhost:8765/ tr /tmp/ham-tr
// Uygulama kabuğu taklit edilir (yayın "çalıyor" görünür). Radio Browser'a tarayıcı yerine curl ile gidilir.
// Gerekenler: Playwright + Chromium (yazılımsal WebGL: swiftshader).
const { chromium, devices } = require('playwright');
const { execFile } = require('child_process');
const fs = require('fs');
const curl = (u) => new Promise((res) => execFile('curl', ['-s', '-m', '20', '-A', 'wGlobe/1.0 (store)', u], { maxBuffer: 64 << 20, encoding: 'buffer' }, (e, o) => res(e ? null : o)));
const [site, lang = 'tr', out, ...only] = process.argv.slice(2);
if (!site || !out) { console.error('kullanım: node capture.cjs <site> <tr|en> <çıktı> [adım...]'); process.exit(2); }
const want = (n) => !only.length || only.includes(n);
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ ...devices['iPhone 15 Pro Max'], viewport: { width: 440, height: 956 }, deviceScaleFactor: 3,
    locale: lang === 'en' ? 'en-US' : 'tr-TR', timezoneId: 'Europe/Istanbul' });
  await ctx.addInitScript(() => {
    window.__wglobeShell = Object.freeze({ v: 4, httpAudio: true, hls: true, sleep: true, shortcuts: true, review: false, issNotify: true });
    window.__wglobeInsets = Object.freeze({ top: 59, bottom: 34 });
    window.ReactNativeWebView = { postMessage: (raw) => { try { const m = JSON.parse(raw); if (m.type === 'audio:load' || m.type === 'audio:skipTo') setTimeout(() => window.wglobeNative && window.wglobeNative(JSON.stringify({ type: 'audio:state', loadId: m.loadId, index: m.index, playing: true, buffering: false, failed: false })), 900); } catch (e) {} } };
    try { localStorage.setItem('wglobe-prototype-v2', JSON.stringify({ prefs: { badge: false } })); } catch (e) {}
  });
  await ctx.route(/radio-browser\.info/, async (r) => { const body = await curl(r.request().url()); if (!body) return r.abort(); r.fulfill({ status: 200, contentType: 'application/json', body, headers: { 'Access-Control-Allow-Origin': '*' } }); });
  await ctx.route(/supabase\.co/, (r) => r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('sayfa hatası:', e.message));
  const wait = (s) => p.waitForTimeout(s * 1000);
  const click = (sel) => p.evaluate((s) => { const e = document.querySelector(s); if (e) e.click(); return !!e; }, sel);
  const clickText = (re) => p.evaluate((src) => { const r = new RegExp(src); const x = [...document.querySelectorAll('button,[role=button]')].find((e) => e.offsetParent && r.test(e.textContent)); if (x) x.click(); return !!x; }, re.source);
  const shot = async (n) => { if (!want(n)) return; await p.screenshot({ path: `${out}/${n}.png` }); console.log('çekildi', n); };

  await p.goto(site, { waitUntil: 'load' }); await wait(4);
  await click('#btnGuest'); await wait(14);
  await shot('globe');
  await clickText(/Günün şehri|City of the day/); await wait(4);
  await click('#cotdPlay'); await wait(12);
  await shot('city');
  await p.keyboard.press('Escape'); await wait(1.5);
  await click('.tab[data-tab="play"]'); await wait(6);
  await shot('duel');
  await click('.tab[data-tab="explore"]'); await wait(6);
  await shot('explore');
  await click('.tab[data-tab="globe"]'); await wait(3);
  await click('.gm-opt[data-mode="watch"]'); await wait(16);
  await shot('watch');
  await click('[data-planet-open]'); await wait(16);
  await shot('mars');
  await clickText(/Satürn|Saturn/); await wait(14);
  await p.evaluate(() => { const x = [...document.querySelectorAll('button')].find((b) => b.offsetParent && /sesleri|Sounds/i.test(b.getAttribute('aria-label') || '')); x && x.click(); });
  await wait(4);
  await shot('saturn');
  await p.evaluate(() => { const x = [...document.querySelectorAll('button')].find((b) => b.offsetParent && /Dünya|Earth/.test(b.textContent) && b.closest('[class*=pv]')); x && x.click(); });
  await wait(4);
  await click('.tab[data-tab="cal"]'); await wait(8);
  await shot('cal');
  await click('.tab[data-tab="sky"]'); await wait(50);
  await shot('moon');
  await b.close();
})();
