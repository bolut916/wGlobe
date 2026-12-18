// App Store önizleme videosu · kurgu: sahne kareleri + başlıklar + çapraz geçişler + kapanış → mp4
//   node scripts/magaza-v2/preview-compose.cjs <kayıt-klasörü> <tr|en> <çıktı.mp4> [ses.wav]
// 886×1920, 30 fps, H.264 High 4.0, AAC 256k (ses verilmezse sessiz iz). Toplam ≤ 30 sn (App Store sınırı).
//
// Hareket dili (ekran görüntüleriyle aynı): başlık satırları 400 ms'de alttan 40 px kayarak, ease-out-expo ile girer,
// satırlar arası 80 ms; çıkış 250 ms ease-in. Sahneler 350 ms çapraz geçişle bağlanır. Başlığın arkasında
// yukarıdan inen koyu bir perde okunurluğu sağlar (uygulama arayüzünün üst kısmı görünür kalır).
const { chromium } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const [src, lang = 'tr', out, wav] = process.argv.slice(2);
if (!src || !out) { console.error('kullanım: node preview-compose.cjs <kayıt> <tr|en> <çıktı.mp4> [ses.wav]'); process.exit(2); }
const ROOT = path.resolve(__dirname, '..', '..'), FPS = 30, XF = 0.35;

// [sahne klasörü, başlangıç (sn), süre (sn), kayıttaki ilk kare, başlık satırları, vurgu rengi]
const CAP = {
  tr: [['Dünyayı çevir,', '50.000 radyo dinle'], ['Bir şehre dokun,', 'o an çalsın'], ['Kulağına güven:', 'Radyo Düellosu'],
    ['Deprem, fırtına, ISS:', 'Dünya canlı'], ['Gezegenleri gez,', 'Satürn’ü dinle'], ['Ay’da', 'yürü']],
  en: [['Spin the world.', '50,000 live stations.'], ['Tap a city.', 'Hear it live.'], ['Trust your ears:', 'Radio Duel'],
    ['Quakes, storms, the ISS:', 'Earth, live'], ['Tour the planets.', 'Hear Saturn.'], ['Walk', 'on the Moon']],
}[lang];
const END = { tr: 'Dünyayı dinle.', en: 'Listen to the world.' }[lang];
const AC = ['#FFA14A', '#FFB860', '#FFE14D', '#FFE07A', '#FFD36B', '#FFD86B'];
const SC = [['s1-globe', 4.6], ['s2-city', 5.0], ['s3-duel', 3.6], ['s4-watch', 4.3], ['s5-planets', 5.0], ['s6-moon', 2.6]];
const ENDLEN = 2.2;
let t = 0; const SCENES = SC.map(([d, len], i) => { const s = { dir: path.join(src, d), t0: t, len, cap: CAP[i], ac: AC[i] }; t += len; return s; });
const TOTAL = t + ENDLEN;
if (TOTAL > 30) throw new Error('süre 30 sn’yi aşıyor: ' + TOTAL);
const frames = (d) => fs.readdirSync(d).filter((x) => x.endsWith('.jpg')).sort();
SCENES.forEach((s) => { s.files = frames(s.dir); });

const easeOut = (x) => x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);       // ease-out-expo
const easeIn = (x) => x * x * x;
const clamp = (x) => Math.max(0, Math.min(1, x));

const FONT = (n, file, w) => `@font-face { font-family: '${n}'; font-weight: ${w}; src: url(file://${ROOT}/prototype/lib/fonts/${file}) format('woff2'); }`;
const HTML = `<!doctype html><meta charset=utf-8><style>
${FONT('Bricolage Grotesque', 'bricolage-grotesque-latin-opsz-normal.woff2', '200 800')}
${FONT('BG2', 'bricolage-grotesque-latin-ext-opsz-normal.woff2', '200 800')}
${FONT('Geist', 'geist-latin-wght-normal.woff2', '100 900')}
* { margin: 0; box-sizing: border-box; }
html, body { width: 886px; height: 1920px; overflow: hidden; background: #050B19; }
img.f { position: absolute; inset: 0; width: 886px; height: 1920px; }
.scrim { position: absolute; left: 0; right: 0; top: 0; height: 760px; background: linear-gradient(180deg, rgba(3,6,18,.82) 0%, rgba(3,6,18,.55) 45%, rgba(3,6,18,0) 100%); }
.cap { position: absolute; left: 40px; right: 40px; top: 250px; text-align: center; font: 800 96px/1.0 'Bricolage Grotesque', 'BG2'; letter-spacing: -0.045em; color: #fff; text-shadow: 0 6px 30px rgba(0,0,0,.45); }
.cap div { white-space: nowrap; will-change: transform, opacity; }
.end { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 46px;
  background: radial-gradient(70% 45% at 50% 46%, #3D6BFF 0%, #16248F 55%, #070B2E 100%); }
.end img { width: 340px; height: 340px; border-radius: 76px; box-shadow: 0 40px 100px rgba(0,0,30,.6); }
.end b { font: 800 120px/1 'Bricolage Grotesque'; letter-spacing: -0.05em; color: #fff; }
.end span { font: 600 54px/1 Geist; color: #FFA14A; letter-spacing: -0.02em; }
</style><body><img class="f" id="a"><img class="f" id="b"><div class="scrim" id="scrim"></div><div class="cap" id="cap"><div id="l1"></div><div id="l2"></div></div>
<div class="end" id="end" style="opacity:0"><img src="file://${ROOT}/assets/images/icon.png"><b>wGlobe</b><span>${END}</span></div></body>`;

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wglobe-pv-'));
  fs.writeFileSync(path.join(tmp, 'k.html'), HTML);
  const b = await chromium.launch({ args: ['--allow-file-access-from-files'] });
  const p = await b.newPage({ viewport: { width: 886, height: 1920 }, deviceScaleFactor: 1 });
  await p.goto('file://' + path.join(tmp, 'k.html')); await p.evaluate(() => document.fonts.ready);
  const N = Math.round(TOTAL * FPS);
  for (let f = 0; f < N; f++) {
    const tt = f / FPS;
    const i = SCENES.findIndex((s) => tt < s.t0 + s.len); const s = SCENES[i];
    const st = {};
    if (s) {
      const fr = (sc, lt) => 'file://' + path.join(sc.dir, sc.files[Math.min(sc.files.length - 1, Math.max(0, Math.round(lt * FPS)))]);
      const lt = tt - s.t0;
      st.a = fr(s, lt); st.aO = 1; st.b = null;
      const nx = SCENES[i + 1];
      if (nx && lt > s.len - XF) { st.b = fr(nx, 0); st.bO = (lt - (s.len - XF)) / XF; }
      // başlık: giriş 0,15 sn'de, çıkış sahne bitmeden 0,3 sn önce
      const tin = 0.15, tout = s.len - 0.3;
      const line = (k) => {
        const e = lt < tout ? easeOut(clamp((lt - tin - k * 0.08) / 0.4)) : 1 - easeIn(clamp((lt - tout) / 0.25));
        const y = lt < tout ? (1 - e) * 40 : (1 - e) * -24;
        return { o: e, y };
      };
      st.l1 = s.cap[0]; st.l2 = s.cap[1]; st.ac = s.ac; st.c1 = line(0); st.c2 = line(1);
      st.scrim = Math.max(st.c1.o, 0.0) * 1;
      st.end = 0;
    } else {
      const last = SCENES[SCENES.length - 1], lt = tt - (last.t0 + last.len);
      st.a = 'file://' + path.join(last.dir, last.files[last.files.length - 1]); st.aO = 1; st.b = null;
      st.l1 = ''; st.l2 = ''; st.c1 = { o: 0, y: 0 }; st.c2 = { o: 0, y: 0 }; st.scrim = 0;
      st.end = easeOut(clamp(lt / 0.4)); st.endS = 0.92 + 0.08 * easeOut(clamp(lt / 0.6));
    }
    await p.evaluate(async (st) => {
      const A = document.getElementById('a'), B = document.getElementById('b');
      const load = (img, src) => new Promise((r) => { if (img.dataset.s === src) return r(); img.onload = r; img.onerror = r; img.dataset.s = src; img.src = src; });
      await load(A, st.a); A.style.opacity = st.aO;
      if (st.b) { await load(B, st.b); B.style.opacity = st.bO; } else B.style.opacity = 0;
      const l1 = document.getElementById('l1'), l2 = document.getElementById('l2');
      if (l1.textContent !== st.l1 || l2.textContent !== st.l2) {
        l1.textContent = st.l1; l2.textContent = st.l2;
        // satır 806 px'e sığmazsa iki satır birlikte küçülür
        const cap = document.getElementById('cap'); let px = 96; cap.style.fontSize = px + 'px';
        while ([l1, l2].some((d) => d.scrollWidth > 806) && px > 60) { px -= 2; cap.style.fontSize = px + 'px'; }
      }
      l2.style.color = st.ac || '#fff';
      l1.style.opacity = st.c1.o; l1.style.transform = `translateY(${st.c1.y}px)`;
      l2.style.opacity = st.c2.o; l2.style.transform = `translateY(${st.c2.y}px)`;
      document.getElementById('scrim').style.opacity = st.scrim;
      const E = document.getElementById('end'); E.style.opacity = st.end; E.style.transform = `scale(${st.endS || 1})`;
    }, st);
    await p.screenshot({ path: path.join(tmp, `o${String(f).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 93 });
    if (f % 90 === 0) console.log(`kurgu ${f}/${N}`);
  }
  await b.close();
  const audio = wav ? ['-i', wav] : ['-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100'];
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(tmp, 'o%04d.jpg'), ...audio,
    '-vf', 'format=yuv420p', '-c:v', 'libx264', '-profile:v', 'high', '-level', '4.0', '-r', String(FPS), '-b:v', '10M', '-maxrate', '12M', '-bufsize', '20M',
    '-c:a', 'aac', '-b:a', '256k', '-ar', '44100', '-ac', '2', '-t', String(TOTAL), '-movflags', '+faststart', out]);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('yazıldı:', out, TOTAL.toFixed(2) + ' sn');
})();
