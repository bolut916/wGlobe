// Mağaza ekran görüntüleri (App Store 6,9": 1320×2868): uygulamanın gerçek ekranı + iki satır başlık.
//   node scripts/magaza-ekran/compose.cjs <ekran-klasörü> <çıktı-klasörü>
// Ekranlar scripts/magaza-ekran/capture.cjs ile çekilir (440×950 @2,31 → 1016×2194).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const f = (p) => 'file://' + path.resolve(p);
const [inDir, outDir] = process.argv.slice(2);
const SETS = [
  ['s1.png', ['Küreyi çevir,', '50.000 radyoyu dinle']],
  ['s2.png', ['Bir şehre dokun,', 'radyosu çalsın']],
  ['s4.png', ['Bir yayın dinle,', 'dünyada yerini bul']],
  ['s5.png', ['Ruh hâline göre', 'dünyayı sırayla dinle']],
  ['s6.png', ['Ülke ülke,', 'şehir şehir keşfet']],
];
const FONTS = `@font-face { font-family: 'Bricolage Grotesque'; font-weight: 200 800; src: url(${f(ROOT + '/prototype/lib/fonts/bricolage-grotesque-latin-opsz-normal.woff2')}) format('woff2'); unicode-range: U+0000-00FF,U+0131,U+2000-206F; }
@font-face { font-family: 'Bricolage Grotesque'; font-weight: 200 800; src: url(${f(ROOT + '/prototype/lib/fonts/bricolage-grotesque-latin-ext-opsz-normal.woff2')}) format('woff2'); unicode-range: U+0100-02BA,U+1E00-1E9F; }`;
const CSS = `${FONTS}
* { box-sizing: border-box; margin: 0; }
html, body { width: 1320px; height: 2868px; overflow: hidden; background: #050B19; }
.head { position: absolute; left: 0; right: 0; top: 0; height: 520px; display: flex; flex-direction: column; align-items: center; justify-content: center; padding-top: 30px;
  font: 800 112px/1.0 'Bricolage Grotesque'; letter-spacing: -0.04em; text-align: center; }
.head > div { white-space: nowrap; } .a { color: #F2F6FF; } .b { color: #9CCBFF; }
.glow { position: absolute; left: -10%; right: -10%; top: 380px; height: 600px; background: radial-gradient(50% 50% at 50% 60%, rgba(120,170,255,0.10), rgba(120,170,255,0) 70%); }
.phone { position: absolute; left: 152px; top: 585px; width: 1016px; height: 2196px; border-radius: 96px; overflow: hidden; box-shadow: inset 0 0 0 3px rgba(232,240,255,0.13), 0 -30px 120px rgba(80,140,255,0.08); }
.screen { position: absolute; inset: 3px; border-radius: 93px; overflow: hidden; background-size: cover; background-position: top center; }`;
(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const b = await chromium.launch({ args: ['--allow-file-access-from-files'] });
  const p = await b.newPage({ viewport: { width: 1320, height: 2868 }, deviceScaleFactor: 1 });
  for (let i = 0; i < SETS.length; i++) {
    const [img, [l1, l2]] = SETS[i];
    const html = `<!doctype html><meta charset=utf-8><style>${CSS}</style><div class="glow"></div>
      <div class="head"><div class="a">${l1}</div><div class="b">${l2}</div></div>
      <div class="phone"><div class="screen" style="background-image:url('${f(path.join(inDir, img))}')"></div></div>`;
    const tmp = path.join(outDir, `_tmp${i}.html`); fs.writeFileSync(tmp, html);
    await p.goto(f(tmp)); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300);
    await p.screenshot({ path: path.join(outDir, `appstore-6.9-${i + 1}.jpg`), type: 'jpeg', quality: 92 }); fs.unlinkSync(tmp);
    console.log('yazıldı', i + 1);
  }
  await b.close();
})();
