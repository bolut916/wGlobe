// Oyna tanıtım videosu · kurgu: uygulama kareleri + yazılar + kapanış (1080×1920, 30 fps) → mp4 (ses: audio.py)
//   node scripts/oyna-video/compose.cjs <tr|en> <kareler klasörü> <çıktı.mp4> [--test]
// Kurgu sayfası, yazı tipleri ve kareler sunucusuz verilir (sahte köken; dosyalar istek yakalanarak okunur).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const [lang, src, out, flag] = process.argv.slice(2);
const FPS = 30, TEST = flag === '--test', ROOT = path.resolve(__dirname, '..', '..');
const T = {
  tr: { caps: [
      { t0: 0.15, t1: 2.55, s: 'Dünyanın bir yerinde', b: [['bir radyo'], ['çalıyor.', 1]] },
      { t0: 2.75, t1: 4.85, s: '45 saniye · tek ipucu: ses', b: [['Ama'], ['nerede?', 1]] },
      { t0: 5.0, t1: 7.45, s: 'Küreye iğneni bırak.', b: [['Kulağına'], ['güven.', 1]] },
      { t0: 7.65, t1: 11.7, s: 'Ne kadar yakın,', b: [['o kadar'], ['puan.', 1]] },
      { t0: 12.05, t1: 15.0, s: 'Canlı düello · aynı yayın, aynı an', b: [['Ya da'], ['rakibine', 1], ['karşı.']], sm: true },
      { t0: 15.2, t1: 18.35, s: 'Radar botu ya da bir arkadaşın', b: [['Kim daha'], ['yakın?', 1]] }],
    end: { e1: 'Oyna · Günün Yayını', e2: 'Her gün 5 yeni gizemli yayın', e3: 'Ücretsiz · App Store', e4: 'WGLOBE.APP' } },
  en: { caps: [
      { t0: 0.15, t1: 2.55, s: 'Somewhere in the world', b: [['a radio is'], ['playing.', 1]] },
      { t0: 2.75, t1: 4.85, s: '45 seconds · one clue: sound', b: [['But'], ['where?', 1]] },
      { t0: 5.0, t1: 7.45, s: 'Drop your pin on the globe.', b: [['Trust your'], ['ears.', 1]] },
      { t0: 7.65, t1: 11.7, s: 'The closer you get,', b: [['the more you'], ['score.', 1]] },
      { t0: 12.05, t1: 15.0, s: 'Live duel · same broadcast, same moment', b: [['Or take on a'], ['rival.', 1]], sm: true },
      { t0: 15.2, t1: 18.35, s: 'The Radar bot or a friend', b: [['Who gets'], ['closer?', 1]] }],
    end: { e1: 'Play · Daily Broadcast', e2: '5 new mystery broadcasts every day', e3: 'Free · App Store', e4: 'WGLOBE.APP' } },
}[lang];
const END = 18.6, TOTAL = 22.0, CUT = 12.0, X = 0.3;     // kapanış anı, kesme anı, çapraz geçiş süresi
const OFF1 = 0.2, OFF2 = 0.4;                             // kayıtların başından atılan süre
const lists = {};
const fr = (seg, s) => { const k = `${lang}-${seg}`; const files = lists[k] || (lists[k] = fs.readdirSync(path.join(src, k)).filter(f => f.endsWith('.jpg')).sort()); return `/frames/${k}/${files[Math.min(files.length - 1, Math.max(0, Math.round(s * FPS)))]}`; };
(async () => {
  const tmp = path.join(src, `comp-${lang}`); fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  await p.route('http://compose.local/**', r => {
    const u = new URL(r.request().url()).pathname;
    if (u === '/') return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(__dirname, 'compose.html')) });
    if (u.startsWith('/frames/')) return r.fulfill({ status: 200, contentType: 'image/jpeg', body: fs.readFileSync(path.join(src, decodeURIComponent(u.slice(8)))) });
    if (/^\/prototype\/lib\/fonts\/[\w.-]+\.woff2$/.test(u)) return r.fulfill({ status: 200, contentType: 'font/woff2', body: fs.readFileSync(path.join(ROOT, u)) });
    return r.fulfill({ status: 404, body: '' });
  });
  await p.goto('http://compose.local/');
  await p.evaluate(s => setup(s), Object.assign({ endAt: END }, T));
  await p.evaluate(() => document.fonts.ready);
  const total = Math.round(TOTAL * FPS);
  for (let f = 0; f < total; f++) {
    if (TEST && f % 20) continue;
    const t = f / FPS;
    let fa, fb = null, mix = 0;
    if (t < CUT - X / 2) fa = fr('seg1', t + OFF1);
    else if (t < CUT + X / 2) { fa = fr('seg1', t + OFF1); fb = fr('seg2', t - CUT + OFF2); mix = (t - (CUT - X / 2)) / X; }
    else fa = fr('seg2', Math.min(t, END + 0.4) - CUT + OFF2);
    await p.evaluate(([t, a, b, m]) => render(t, a, b, m), [t, fa, fb, mix]);
    await p.screenshot({ path: path.join(tmp, `c${String(f).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 93 });
    if (f % 90 === 0) console.log(lang, 'kurgu', f, '/', total);
  }
  await b.close();
  if (TEST) return;
  const wav = path.join(src, `audio-${lang}.wav`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(tmp, 'c%04d.jpg'), ...(fs.existsSync(wav) ? ['-i', wav] : ['-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000']),
    '-vf', 'format=yuv420p', '-c:v', 'libx264', '-profile:v', 'high', '-crf', '17', '-preset', 'slow', '-r', String(FPS), '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out]);
  console.log('yazıldı', out);
})();
