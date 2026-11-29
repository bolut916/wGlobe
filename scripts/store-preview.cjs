// App Store önizleme videosu (6,9": 886×1920, 30 fps, ~22 sn, H.264 + sessiz stereo AAC).
// Uygulamanın kendi arayüzü kare kare kaydedilir: sahte saat (Playwright clock) her karede tam 1/30 sn ilerler,
// böylece yavaş bir makinede bile hareket akıcıdır. Uygulama kabuğu taklit edilir (yayın "çalıyor" olur).
//
//   node scripts/store-preview.cjs <site-adresi> <tr|en> <çıktı.mp4>
//   ör. node scripts/store-preview.cjs http://localhost:8765/ tr docs/magaza/ekran/tr/appstore-onizleme.mp4
// Gerekenler: Playwright + Chromium, ffmpeg. Radio Browser'a tarayıcı yerine curl ile gidilir (vekil ortamlar için).
const { chromium, devices } = require('playwright');
const { execFile, execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');

const [site, lang = 'tr', out] = process.argv.slice(2);
if (!site || !out) { console.error('kullanım: node scripts/store-preview.cjs <site> <tr|en> <çıktı.mp4>'); process.exit(2); }
const FPS = 30, SECONDS = 22;
const curl = (u) => new Promise((res) => execFile('curl', ['-s', '-m', '20', '-A', 'wGlobe/1.0 (preview)', u], { maxBuffer: 64 << 20, encoding: 'buffer' }, (e, o) => res(e ? null : o)));

// Kare numarası → eylem
const at = (s) => Math.round(s * FPS);
const ACTIONS = new Map([
  [at(4.2), () => document.getElementById('btnGuest')?.click()],
  [at(6.4), () => document.getElementById('shuffle')?.click()],
  [at(11.4), () => document.getElementById('nextBtn')?.click()],
  [at(16.2), () => document.querySelector('.tab[data-tab="explore"]')?.click()],
  [at(18.6), () => document.querySelector('.tab[data-tab="themes"]')?.click()],
  [at(20.6), () => document.querySelector('.tab[data-tab="globe"]')?.click()],
]);

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wglobe-preview-'));
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  // 1,5x: 665×1440 kaydedilip 886×1920'ye lanczos ile büyütülür (2x, yazılımsal WebGL'de kare başına ~15 sn sürer)
  const ctx = await b.newContext({ ...devices['iPhone 15 Pro Max'], viewport: { width: 443, height: 960 }, deviceScaleFactor: 1.5, locale: lang === 'en' ? 'en-US' : 'tr-TR' });
  // Uygulama kabuğu: yayın yüklenince 0,9 sn sonra "çalıyor" bildirilir (gerçek ses yok; arayüz çalan hâlini gösterir)
  await ctx.addInitScript(() => {
    window.__wglobeShell = Object.freeze({ v: 4, httpAudio: true, hls: true, sleep: true, shortcuts: true, review: false });
    window.ReactNativeWebView = { postMessage: (raw) => { try { const m = JSON.parse(raw); if (m.type === 'audio:load' || m.type === 'audio:skipTo') setTimeout(() => window.wglobeNative && window.wglobeNative(JSON.stringify({ type: 'audio:state', loadId: m.loadId, index: m.index, playing: true, buffering: false, failed: false })), 900); } catch (e) {} } };
    try { localStorage.setItem('wglobe-prototype-v2', JSON.stringify({ prefs: { badge: false } })); } catch (e) {}
  });
  await ctx.route(/radio-browser\.info/, async (r) => { const body = await curl(r.request().url()); if (!body) return r.abort(); r.fulfill({ status: 200, contentType: 'application/json', body, headers: { 'Access-Control-Allow-Origin': '*' } }); });
  await ctx.route(/supabase\.co/, (r) => r.abort());
  const p = await ctx.newPage();
  await p.clock.install();
  await p.goto(site, { waitUntil: 'load' });
  const total = SECONDS * FPS;
  for (let f = 0; f < total; f++) {
    const act = ACTIONS.get(f); if (act) await p.evaluate(act);
    await p.clock.runFor(1000 / FPS);
    await p.screenshot({ path: path.join(dir, `f${String(f).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 90 });
    if (f % 60 === 0) console.log(`kare ${f}/${total}`);
  }
  await b.close();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(dir, 'f%04d.jpg'),
    '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
    '-vf', 'scale=886:1920:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.0', '-r', String(FPS), '-b:v', '10M', '-maxrate', '12M', '-bufsize', '20M',
    '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', out]);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('yazıldı:', out);
})();
