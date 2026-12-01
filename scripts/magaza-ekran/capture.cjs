const { chromium, devices } = require('playwright');
const { execFile } = require('child_process');
const curl = (u) => new Promise((res) => execFile('curl', ['-s', '-m', '20', '-A', 'wGlobe/1.0 (shots)', u], { maxBuffer: 64 << 20, encoding: 'buffer' }, (e, o) => res(e ? null : o)));
(async () => {
  const [out, lang = 'tr'] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ ...devices['iPhone 15 Pro Max'], viewport: { width: 440, height: 950 }, deviceScaleFactor: 2.31, locale: lang === 'en' ? 'en-US' : 'tr-TR' });
  await ctx.addInitScript(() => {
    window.__wglobeShell = Object.freeze({ v: 4, httpAudio: true, hls: true, sleep: true, shortcuts: true, review: false });
    window.__wglobeInsets = Object.freeze({ top: 59, bottom: 34 });
    window.ReactNativeWebView = { postMessage: (raw) => { try { const m = JSON.parse(raw); if (m.type === 'audio:load' || m.type === 'audio:skipTo') setTimeout(() => window.wglobeNative && window.wglobeNative(JSON.stringify({ type: 'audio:state', loadId: m.loadId, index: m.index, playing: true, buffering: false, failed: false })), 900); } catch (e) {} } };
    try { localStorage.setItem('wglobe-prototype-v2', JSON.stringify({ prefs: { badge: false } })); } catch (e) {}
  });
  await ctx.route(/radio-browser\.info/, async (r) => { const body = await curl(r.request().url()); if (!body) return r.abort(); r.fulfill({ status: 200, contentType: 'application/json', body, headers: { 'Access-Control-Allow-Origin': '*' } }); });
  const p = await ctx.newPage();
  p.on('pageerror', e => console.log('err', e.message));
  const shot = async (n) => { await p.screenshot({ path: `${out}/s${n}.png` }); console.log('shot', n); };
  const click = (sel) => p.evaluate((s) => document.querySelector(s)?.click(), sel);
  await p.goto('http://localhost:8765/', { waitUntil: 'load' });
  await p.waitForTimeout(6000);
  await click('#btnGuest'); await p.waitForTimeout(12000); await shot(1);
  await click('#cotdPlay'); await p.waitForTimeout(10000); await shot(2);
  // zaman kaydırıcısı: kartı kapat, saat düğmesi
  await p.keyboard.press('Escape').catch(() => {}); await p.waitForTimeout(1500);
  await click('#timeBtn'); await p.waitForTimeout(2500);
  await p.evaluate(() => { const t = document.getElementById('tsTrack'); if (t) { t.scrollLeft += 210; t.dispatchEvent(new Event('scroll')); } });
  await p.waitForTimeout(6000); await shot(3);
  await click('#tsClose'); await p.waitForTimeout(1500);
  await click('.tab[data-tab="play"]'); await p.waitForTimeout(6000); await shot(4);
  await click('.tab[data-tab="themes"]'); await p.waitForTimeout(4000); await shot(5);
  await click('.tab[data-tab="explore"]'); await p.waitForTimeout(5000); await shot(6);
  await click('.tab[data-tab="profile"]'); await p.waitForTimeout(4000); await shot(7);
  await b.close();
})();
