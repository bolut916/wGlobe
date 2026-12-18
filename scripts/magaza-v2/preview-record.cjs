// App Store önizleme videosu · kayıt: uygulamanın kendi arayüzü, sahne sahne, kare kare (sahte saat).
//   node scripts/magaza-v2/preview-record.cjs <site> <tr|en> <çıktı-klasörü> [sahne...] [--test]
// Her sahne: önce gerçek zamanda kurulur (ağ, dokular yüklenir), sonra saat durdurulur ve her karede tam 1/30 sn
// ilerletilir; böylece yazılımsal WebGL'de bile hareket akıcıdır. Çıktı: <klasör>/<sahne>/f0000.jpg … (886×1920)
// Uygulama kabuğu taklit edilir (yayın "çalar", ses yok). Radio Browser'a tarayıcı yerine curl ile gidilir.
const { chromium, devices } = require('playwright');
const { execFile } = require('child_process');
const fs = require('fs'), path = require('path');
const curl = (u) => new Promise((res) => execFile('curl', ['-s', '-m', '20', '-A', 'wGlobe/1.0 (preview)', u], { maxBuffer: 64 << 20, encoding: 'buffer' }, (e, o) => res(e ? null : o)));
const args = process.argv.slice(2), TEST = args.includes('--test');
const [site, lang = 'tr', out, ...only] = args.filter((a) => a !== '--test');
if (!site || !out) { console.error('kullanım: node preview-record.cjs <site> <tr|en> <çıktı> [sahne...]'); process.exit(2); }
const FPS = 30, DT = 1000 / FPS;

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ ...devices['iPhone 15 Pro Max'], viewport: { width: 443, height: 960 }, deviceScaleFactor: 2,
    locale: lang === 'en' ? 'en-US' : 'tr-TR', timezoneId: 'Europe/Istanbul' });
  await ctx.addInitScript(() => {
    window.__wglobeShell = Object.freeze({ v: 4, httpAudio: true, hls: true, sleep: true, shortcuts: true, review: false, issNotify: true });
    window.__wglobeInsets = Object.freeze({ top: 59, bottom: 34 });
    window.ReactNativeWebView = { postMessage: (raw) => { try { const m = JSON.parse(raw); if (m.type === 'audio:load' || m.type === 'audio:skipTo') setTimeout(() => window.wglobeNative && window.wglobeNative(JSON.stringify({ type: 'audio:state', loadId: m.loadId, index: m.index, playing: true, buffering: false, failed: false })), 900); } catch (e) {} } };
    try { localStorage.setItem('wglobe-prototype-v2', JSON.stringify({ prefs: { badge: false } })); } catch (e) {}
    // Kamera hareketleri için küre haritasını yakala (MapLibre yüklenirken Map sınıfı sarılır)
    let lib; Object.defineProperty(window, 'maplibregl', { configurable: true, get: () => lib, set: (v) => {
      // paket önce boş nesneyi atar, Map'i sonra ekler: Map atanırken sar
      let W; try { Object.defineProperty(v, 'Map', { configurable: true, enumerable: true, get: () => W,
        set: (M) => { W = class extends M { constructor(...a) { super(...a); window.__wgMap = this; } }; } }); } catch (e) {}
      lib = v; } });
  });
  await ctx.route(/radio-browser\.info/, async (r) => { const body = await curl(r.request().url()); if (!body) return r.abort(); r.fulfill({ status: 200, contentType: 'application/json', body, headers: { 'Access-Control-Allow-Origin': '*' } }); });
  await ctx.route(/supabase\.co/, (r) => r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', (e) => console.log('sayfa hatası:', e.message));
  const T0 = Date.now(); await p.clock.install({ time: T0 }); await p.clock.pauseAt(T0 + 2000);
  // Kurulum beklemesi: saat durdurulduktan sonra gerçek zamanla birlikte elle ilerletilir (ağ + zamanlayıcılar akar)
  const paused = true;
  const real = async (s) => { if (!paused) return p.waitForTimeout(s * 1000); for (let i = 0; i < s * 2; i++) { await p.waitForTimeout(500); await p.clock.fastForward(500); } };
  const click = (sel) => p.evaluate((s) => { const e = document.querySelector(s); if (e) e.click(); return !!e; }, sel);
  const clickText = (src, scope) => p.evaluate(([s, sc]) => { const r = new RegExp(s); const x = [...document.querySelectorAll((sc || '') + ' button, ' + (sc || '') + ' [role=button]')].find((e) => e.offsetParent && r.test(e.textContent)); if (x) x.click(); return !!x; }, [src, scope]);
  const W = 443, H = 960;

  // Sahne kaydı: sec saniye; acts = { kare: async () => … }
  async function record(name, sec, acts = {}) {
    if (only.length && !only.includes(name)) return false;
    const dir = path.join(out, name); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    const n = Math.round((TEST ? Math.min(sec, 1) : sec) * FPS), t0 = Date.now();
    for (let f = 0; f < n; f++) {
      if (acts[f]) await acts[f]();
      await p.clock.runFor(DT);
      await p.screenshot({ path: path.join(dir, `f${String(f).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 92 });
      if (f % 30 === 0) console.log(`${name} ${f}/${n} · ${((Date.now() - t0) / 1000 / (f + 1)).toFixed(2)} sn/kare`);
    }
    return true;
  }
  const want = (n) => !only.length || only.includes(n);
  // Kare kare sürükleme: (x0,y0) → (x1,y1), f0'dan başlayıp k karede
  const drag = (acts, f0, k, x0, y0, x1, y1) => {
    acts[f0] = async () => { await p.mouse.move(x0, y0); await p.mouse.down(); };
    const ease = (t) => 1 - Math.pow(1 - t, 2);
    for (let i = 1; i <= k; i++) { const t = ease(i / k); acts[f0 + i] = async () => p.mouse.move(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t); }
    const prev = acts[f0 + k]; acts[f0 + k] = async () => { await prev(); await p.mouse.up(); };
    return acts;
  };

  await p.goto(site, { waitUntil: 'domcontentloaded' }); await real(6);
  // Kazanım bildirimi ("Yeni küre açıldı") sahnelerin önüne düşmesin
  await p.addStyleTag({ content: '#unlock { display: none !important; }' });
  await click('#btnGuest'); await real(14);

  // 1 · Küre: Avrupa/Afrika'dan Asya'ya sakin bir dönüş (sinüs giriş-çıkış, 4,6 sn)
  if (want('s1-globe')) {
    await p.evaluate(() => { const m = window.__wgMap; m.jumpTo({ center: [-8, 6] }); });
    await real(3);
    await record('s1-globe', 4.9, { 2: () => p.evaluate(() => { const m = window.__wgMap; m.easeTo({ center: [118, 8], duration: 4600, easing: (x) => -(Math.cos(Math.PI * x) - 1) / 2 }); }) });
  }

  // 2 · Günün şehri: kart açılır, Dinle → şehre uçuş, yayın başlar
  if (want('s2-city')) {
    await record('s2-city', 5.4, {
      4: () => clickText('Günün şehri|City of the day'),
      40: () => click('#cotdPlay'),
    });
    await p.keyboard.press('Escape'); await real(1);
  }

  // 3 · Düello
  if (want('s3-duel')) {
    await record('s3-duel', 3.9, { 3: () => click('.tab[data-tab="play"]') });
    await click('.tab[data-tab="globe"]'); await real(3);
  }

  // 4 · Gözlem: veriyi önceden yükle, radyoya dön; kayıtta anahtar Gözlem'e geçer
  if (want('s4-watch')) {
    await click('.gm-opt[data-mode="watch"]'); await real(16);
    await click('.gm-opt[data-mode="radio"]'); await real(4);
    await p.evaluate(() => window.__wgMap.jumpTo({ center: [130, 5] }));
    const a = { 6: () => click('.gm-opt[data-mode="watch"]'),
      40: () => p.evaluate(() => window.__wgMap.easeTo({ center: [175, 10], duration: 3200, easing: (x) => -(Math.cos(Math.PI * x) - 1) / 2 })) };
    await record('s4-watch', 4.6, a);
  }

  // 5 · Gezegenler: dokuları önceden yükle (Mars, Satürn), Mars'tan başla; kayıtta Satürn'e yolculuk + sesleri
  if (want('s5-planets')) {
    if (!(await p.evaluate(() => !!document.querySelector('.gm-opt[data-mode="watch"].on')))) { await click('.gm-opt[data-mode="watch"]'); await real(10); }
    await click('[data-planet-open]'); await real(14);
    await clickText('Satürn|Saturn'); await real(14);
    await clickText('^\\s*Mars\\s*$'); await real(10);
    await record('s5-planets', 5.4, {
      18: () => clickText('Satürn|Saturn'),
      120: () => p.evaluate(() => { const x = [...document.querySelectorAll('button')].find((b) => b.offsetParent && /sesleri|Sounds/i.test(b.getAttribute('aria-label') || '')); x && x.click(); }),
    });
    await p.evaluate(() => { const x = [...document.querySelectorAll('button')].find((b) => b.offsetParent && /Dünya|Earth/.test(b.textContent) && b.closest('[class*=pv]')); x && x.click(); });
    await real(4);
  }

  // 6 · Ay yüzeyi: LRO verisi yüklenir; kayıtta yere dokunup yürünür
  if (want('s6-moon')) {
    await click('.tab[data-tab="sky"]'); await real(50);
    await record('s6-moon', 5.0, { 6: () => p.mouse.click(W * 0.42, H * 0.72) });
  }
  await b.close();
  console.log('bitti');
})();
