// "Bir yayın, iki tahmin" tanıtım videosu · kare kare çizim (1080×1920, 30 fps) → mp4 (ses: globe-audio.py)
//   node scripts/oyna-video/globe-render.cjs <tr|en> <çıkış klasörü> [--keys 3,9,15 | --video]
// Şarkı: ffmpeg -i 'Rah_Wilfy_(c.1928).ogg' -ac 1 -ar 48000 <çıkış>/song.wav; spektrum: python3 song-env.py <çıkış> <başlangıç sn> → env.json
// Sayfa, three.js ve dokular sunucusuz verilir (sahte köken; yalnız gerekli dosyalar okunur).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const [lang, out, mode, arg] = process.argv.slice(2);
const ROOT = path.resolve(__dirname, '..', '..'), FPS = 30, TOTAL = 28;
const PTS = fs.existsSync(path.join(__dirname, 'pts.json')) ? fs.readFileSync(path.join(__dirname, 'pts.json'), 'utf8') : '[]';
const ENV = fs.existsSync(path.join(out, 'env.json')) ? fs.readFileSync(path.join(out, 'env.json'), 'utf8') : '[]';
const ALLOW = /^\/prototype\/(lib\/three\.min\.js|earth-day\.webp|earth-lights\.jpg|lib\/fonts\/[\w.-]+\.woff2)$/;
const TYPES = { js: 'text/javascript', webp: 'image/webp', jpg: 'image/jpeg', woff2: 'font/woff2' };
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.route('http://compose.local/**', r => {
    const u = new URL(r.request().url()).pathname;
    if (u === '/') return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: fs.readFileSync(path.join(__dirname, 'globe.html'), 'utf8').replace('__PTS__', PTS).replace('__ENV__', ENV) });
    if (ALLOW.test(u)) return r.fulfill({ status: 200, contentType: TYPES[u.split('.').pop()], body: fs.readFileSync(path.join(ROOT, u)) });
    return r.fulfill({ status: 404, body: '' });
  });
  await p.addInitScript(l => { window.LANG = l; }, lang);
  await p.goto('http://compose.local/');
  await p.evaluate(() => document.fonts.ready); await p.evaluate(() => ready()); await p.waitForTimeout(500);
  if (mode === '--keys') {
    for (const t of arg.split(',').map(Number)) { await p.evaluate(t => render(t), t); await p.screenshot({ path: path.join(out, `${lang}-k${t}.png`) }); }
  } else {
    const dir = path.join(out, `frames-${lang}`); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
    for (let f = 0; f < TOTAL * FPS; f++) {
      await p.evaluate(t => render(t), f / FPS);
      await p.screenshot({ path: path.join(dir, `f${String(f).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 93 });
      if (f % 90 === 0) console.log(lang, 'kare', f);
    }
    const wav = path.join(out, `audio-${lang}.wav`);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(dir, 'f%04d.jpg'), ...(fs.existsSync(wav) ? ['-i', wav] : ['-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000']),
      '-vf', 'format=yuv420p', '-c:v', 'libx264', '-profile:v', 'high', '-crf', '17', '-preset', 'slow', '-r', String(FPS), '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', path.join(out, `wglobe-duello-${lang}.mp4`)]);
    console.log('yazıldı', path.join(out, `wglobe-duello-${lang}.mp4`));
  }
  console.log('hatalar', JSON.stringify(errs.slice(0, 5)));
  await b.close();
})();
