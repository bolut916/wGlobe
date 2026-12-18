// Mağaza v2 kurgusu: App Store 6,9" (1320×2868) ekran görüntüleri.
//   node scripts/magaza-v2/compose.cjs <ham-klasör> <tr|en> <çıktı-klasörü>
// <ham-klasör>: capture.cjs çıktısı (globe, city, duel, watch, mars, saturn, cal, moon .png) + mock.mjs çıktısı (lock, widgets .png)
//
// Tasarım: her kare tek bir vaat. Doygun renk zemini (kareye özgü), büyük iki satır başlık (ikinci satır vurgu rengi),
// üstte küçük bir etiket, gerçekçi iPhone çerçevesi ve çerçeveden taşan eğik "çıkartma"lar. İlk üç kare kancadır:
// arama sonuçlarında yalnız onlar görünür.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const f = (p) => 'file://' + path.resolve(p);
const [inDir, lang = 'tr', outDir] = process.argv.slice(2);
if (!inDir || !outDir) { console.error('kullanım: node compose.cjs <ham> <tr|en> <çıktı>'); process.exit(2); }

// bg: [üst renk, alt renk, ışık lekesi 1, ışık lekesi 2]; ac: vurgu rengi
const TH = {
  blue:   { bg: ['#4A7BFF', '#0B1260', '#7FB2FF', '#FF8A33'], ac: '#FFA14A' },
  ocean:  { bg: ['#2D9BFF', '#061C46', '#6FE0FF', '#2D5BFF'], ac: '#FFB860' },
  duel:   { bg: ['#2B5BFF', '#FF3D8B', '#FFC94D', '#8A3DFF'], ac: '#FFE14D', split: true },
  teal:   { bg: ['#16B9A3', '#032A33', '#9FE6D6', '#1E6BFF'], ac: '#FFE07A' },
  saturn: { bg: ['#A8561C', '#1C0A2C', '#FFB55C', '#8A3DFF'], ac: '#FFD36B' },
  mars:   { bg: ['#FF5A2E', '#3A0A1C', '#FFB070', '#C2185B'], ac: '#FFE0B0' },
  moon:   { bg: ['#3C4660', '#05060C', '#AEB8D6', '#3A4A8A'], ac: '#FFD86B' },
  violet: { bg: ['#7A55FF', '#140A44', '#B99CFF', '#2DD4BF'], ac: '#9FF5E0' },
  night:  { bg: ['#2C4BB0', '#050A1E', '#6F9BFF', '#FF8A33'], ac: '#FFA14A' },
  plum:   { bg: ['#9A4BFF', '#26083F', '#FF7AC6', '#4A7BFF'], ac: '#FFC46B' },
};

const T = {
  tr: [
    ['globe',   'blue',   '50.000+ CANLI RADYO', ['Dünyayı çevir,', 'her şehri dinle'], [['220+ ülke', 'l', 1450, -5], ['Reklamsız', 'r', 2080, 4]]],
    ['city',    'ocean',  'TEK DOKUNUŞ',         ['Bir şehre dokun,', 'o an çalsın'], [['● CANLI · Barselona', 'r', 1300, 4]]],
    ['duel',    'duel',   'YENİ · OYUN',         ['Kulağına güven:', 'Radyo Düellosu'], [['Arkadaşına meydan oku', 'l', 2210, -4]]],
    ['watch',   'teal',   'GÖZLEM MODU',         ['Deprem, fırtına, ISS:', 'Dünya canlı'], [['USGS · NASA verisi', 'r', 1240, 5], ['Uzay İstasyonu', 'l', 1980, -4]]],
    ['saturn',  'saturn', 'NASA KAYITLARI',      ['Satürn’ün sesini', 'duy'], [['Gerçek uzay sesleri', 'r', 1180, 5]]],
    ['mars',    'mars',   'GEZEGENLER',          ['Mars’a, Jüpiter’e:', 'gezegenleri gez'], [['Güneş Sistemi elinde', 'l', 1980, -4]]],
    ['moon',    'moon',   'APOLLO 11',           ['Ay’da', 'yürü'], [['Huzur Üssü · gerçek arazi', 'r', 1760, 4]]],
    ['cal',     'violet', 'GÖKYÜZÜ TAKVİMİ',     ['Tutulma, meteor yağmuru:', 'hiçbirini kaçırma'], [['Bulunduğun yere göre', 'r', 1260, 4]]],
    ['lock',    'night',  'ARKA PLANDA ÇALAR',   ['Telefon kilitli,', 'radyo çalıyor'], [['Uyku zamanlayıcısı', 'l', 2010, -4]]],
    ['widgets', 'plum',   'WİDGET · SİRİ',       ['Ana ekranda,', 'Siri’de bir cümle'], [['Son istasyon tek dokunuşta', 'r', 1300, 4]]],
  ],
  en: [
    ['globe',   'blue',   '50,000+ LIVE STATIONS', ['Spin the world.', 'Hear every city.'], [['220+ countries', 'l', 1450, -5], ['No ads', 'r', 2080, 4]]],
    ['city',    'ocean',  'ONE TAP',               ['Tap a city.', 'Hear it live.'], [['● LIVE · Barcelona', 'r', 1300, 4]]],
    ['duel',    'duel',   'NEW · GAME',            ['Trust your ears:', 'Radio Duel'], [['Challenge a friend', 'l', 2210, -4]]],
    ['watch',   'teal',   'WATCH MODE',            ['Quakes, storms, the ISS:', 'Earth, live'], [['USGS · NASA data', 'r', 1240, 5], ['Space Station', 'l', 1980, -4]]],
    ['saturn',  'saturn', 'NASA RECORDINGS',       ['Hear the sound', 'of Saturn'], [['Real space sounds', 'r', 1180, 5]]],
    ['mars',    'mars',   'PLANETS',               ['Mars, Jupiter & more:', 'tour the planets'], [['The solar system in your hand', 'l', 1980, -4]]],
    ['moon',    'moon',   'APOLLO 11',             ['Walk', 'on the Moon'], [['Tranquility Base · real terrain', 'r', 1760, 4]]],
    ['cal',     'violet', 'SKY CALENDAR',          ['Eclipses, meteor showers:', 'never miss one'], [['For where you are', 'r', 1260, 4]]],
    ['lock',    'night',  'PLAYS IN THE BACKGROUND', ['Phone locked.', 'Radio still on.'], [['Sleep timer', 'l', 2010, -4]]],
    ['widgets', 'plum',   'WIDGET · SIRI',         ['On your home screen.', 'One phrase to Siri.'], [['Last station, one tap', 'r', 1300, 4]]],
  ],
}[lang];

const FONT = (n, file, w, ur) => `@font-face { font-family: '${n}'; font-weight: ${w}; src: url(${f(ROOT + '/prototype/lib/fonts/' + file)}) format('woff2'); unicode-range: ${ur}; }`;
const FONTS = [
  FONT('Bricolage Grotesque', 'bricolage-grotesque-latin-opsz-normal.woff2', '200 800', 'U+0000-00FF,U+0131,U+2000-206F'),
  FONT('Bricolage Grotesque', 'bricolage-grotesque-latin-ext-opsz-normal.woff2', '200 800', 'U+0100-02BA,U+1E00-1E9F'),
  FONT('Geist', 'geist-latin-wght-normal.woff2', '100 900', 'U+0000-00FF,U+0131,U+2000-206F'),
  FONT('Geist', 'geist-latin-ext-wght-normal.woff2', '100 900', 'U+0100-02BA,U+1E00-1E9F'),
  FONT('Geist Mono', 'geist-mono-latin-wght-normal.woff2', '100 900', 'U+0000-00FF,U+0131,U+2000-206F'),
  FONT('Geist Mono', 'geist-mono-latin-ext-wght-normal.woff2', '100 900', 'U+0100-02BA'),
].join('\n');

// Telefon: 940 genişlik, ekran 904 (uygulama 440 pt → 2,055 px/pt)
const PH = { x: 190, y: 790, w: 940, bez: 18 };
PH.sw = PH.w - 2 * PH.bez; PH.sh = Math.round(PH.sw * 2868 / 1320); PH.h = PH.sh + 2 * PH.bez;
const PT = PH.sw / 440;

const CSS = `${FONTS}
* { box-sizing: border-box; margin: 0; }
html, body { width: 1320px; height: 2868px; overflow: hidden; }
.bg { position: absolute; inset: 0; }
.blob { position: absolute; border-radius: 50%; filter: blur(140px); opacity: .55; }
.grain { position: absolute; inset: 0; opacity: .07; mix-blend-mode: overlay; background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='300' height='300' filter='url(%23n)'/></svg>"); }
.head { position: absolute; left: 70px; right: 70px; top: 150px; text-align: center; color: #fff; }
.kick { display: inline-flex; align-items: center; gap: 14px; padding: 16px 30px 15px; border-radius: 99px; background: rgba(255,255,255,.14); box-shadow: inset 0 0 0 2px rgba(255,255,255,.22);
  font: 700 32px/1 'Geist Mono'; letter-spacing: .14em; color: #fff; backdrop-filter: blur(8px); }
.kick i { width: 14px; height: 14px; border-radius: 50%; background: var(--ac); box-shadow: 0 0 18px var(--ac); }
.h { margin-top: 44px; font: 800 132px/0.98 'Bricolage Grotesque'; letter-spacing: -0.045em; text-shadow: 0 8px 40px rgba(0,0,0,.25); }
.h > div { white-space: nowrap; } .h .b { color: var(--ac); }
.phone { position: absolute; left: ${PH.x}px; top: ${PH.y}px; width: ${PH.w}px; height: ${PH.h}px; border-radius: 132px;
  background: linear-gradient(145deg, #4A4D57, #15161B 30%, #0A0A0D 60%, #3A3C44);
  box-shadow: 0 60px 140px rgba(0,0,0,.55), 0 20px 50px rgba(0,0,0,.35), inset 0 0 0 3px rgba(255,255,255,.18); }
.phone::before { content: ''; position: absolute; inset: 7px; border-radius: 126px; background: #000; }
.screen { position: absolute; left: ${PH.bez}px; top: ${PH.bez}px; width: ${PH.sw}px; height: ${PH.sh}px; border-radius: 114px; overflow: hidden; background: #050B19 center top / cover no-repeat; }
.sb { position: absolute; left: 0; right: 0; top: 0; height: ${Math.round(54 * PT)}px; display: flex; align-items: center; justify-content: space-between; padding: ${Math.round(6 * PT)}px ${Math.round(34 * PT)}px 0 ${Math.round(44 * PT)}px;
  font: 600 ${Math.round(17 * PT)}px/1 Geist; color: #fff; letter-spacing: -0.01em; }
.sb .ic { display: flex; gap: ${Math.round(6 * PT)}px; align-items: center; }
.island { position: absolute; left: 50%; top: ${Math.round(11 * PT)}px; width: ${Math.round(125 * PT)}px; height: ${Math.round(37 * PT)}px; margin-left: -${Math.round(62.5 * PT)}px; border-radius: 99px; background: #000; }
.stk { position: absolute; z-index: 5; padding: 26px 40px 25px; border-radius: 30px; background: #fff; color: #0B1030; font: 800 46px/1 Geist; letter-spacing: -0.02em; white-space: nowrap;
  box-shadow: 0 24px 60px rgba(0,0,0,.35), 0 0 0 6px rgba(255,255,255,.18); }
.stk.ac { background: var(--ac); }
.pop { position: absolute; z-index: 4; border-radius: 50%; background-repeat: no-repeat;
  box-shadow: 0 50px 120px rgba(0,0,20,.55), 0 0 160px rgba(120,170,255,.45); }
.pop::after { content: ''; position: absolute; inset: 0; border-radius: 50%; box-shadow: inset 0 0 40px rgba(140,190,255,.55), inset 0 0 6px rgba(200,225,255,.6); }
`;

const ICONS = `<span class="ic"><svg viewBox="0 0 34 22" width="${Math.round(18 * PT)}" height="${Math.round(12 * PT)}"><rect x="0" y="14" width="6" height="8" rx="1.5" fill="#fff"/><rect x="9" y="10" width="6" height="12" rx="1.5" fill="#fff"/><rect x="18" y="5" width="6" height="17" rx="1.5" fill="#fff"/><rect x="27" y="0" width="6" height="22" rx="1.5" fill="#fff"/></svg><svg viewBox="0 0 24 18" width="${Math.round(16 * PT)}" height="${Math.round(12 * PT)}"><path d="M12 17.5l3.6-4.2a5.4 5.4 0 0 0-7.2 0zM12 1C7.6 1 3.6 2.7.6 5.5l2.4 2.8a13.4 13.4 0 0 1 18 0l2.4-2.8A17.4 17.4 0 0 0 12 1zm0 6.2c-2.9 0-5.6 1.1-7.6 3l2.4 2.8a7.4 7.4 0 0 1 10.4 0l2.4-2.8a11.3 11.3 0 0 0-7.6-3z" fill="#fff"/></svg><svg viewBox="0 0 50 24" width="${Math.round(27 * PT)}" height="${Math.round(13 * PT)}"><rect x="1" y="1" width="42" height="22" rx="7" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="2"/><rect x="4.5" y="4.5" width="31" height="15" rx="4" fill="#fff"/><rect x="45" y="8" width="4" height="8" rx="2" fill="rgba(255,255,255,.55)"/></svg></span>`;

function bg(th) {
  const [a, b, c, d] = th.bg;
  if (th.split) return `<div class="bg" style="background: linear-gradient(118deg, ${a} 0%, #1A2FA8 49.6%, #C21F6A 50.4%, ${b} 100%)"></div>
    <div class="blob" style="left:-200px; top:1500px; width:900px; height:900px; background:${a}"></div>
    <div class="blob" style="right:-250px; top:300px; width:900px; height:900px; background:${b}"></div>
    <div class="blob" style="left:400px; top:2300px; width:700px; height:700px; background:${d}; opacity:.4"></div>`;
  return `<div class="bg" style="background: linear-gradient(170deg, ${a} 0%, ${b} 78%)"></div>
    <div class="blob" style="left:-260px; top:-200px; width:1000px; height:900px; background:${c}; opacity:.45"></div>
    <div class="blob" style="right:-300px; top:1700px; width:1000px; height:1000px; background:${d}; opacity:.38"></div>`;
}

function stickers(list) {
  return list.map(([text, side, y, rot], i) => {
    const pos = side === 'l' ? 'left: 54px' : 'right: 54px';
    return `<div class="stk ${i === 0 ? 'ac' : ''}" style="${pos}; top: ${y}px; transform: rotate(${rot}deg)">${text}</div>`;
  }).join('');
}

// Ham görüntüde küre: merkez (656, 1478), yarıçap ~600 px. Ekrandaki yerinin üstüne 1,35 kat büyütülüp konur.
function pop(src, cx = 656, cy = 1478, r = 596, k = 1.5) {
  const sc = PH.sw / 1320;                                  // ham → ekran
  const X = PH.x + PH.bez + cx * sc, Y = PH.y + PH.bez + cy * sc;
  const R = r * sc * k, z = sc * k;                          // büyütülmüş yarıçap ve ölçek
  return `<div class="pop" style="left:${X - R}px; top:${Y - R}px; width:${2 * R}px; height:${2 * R}px;
    background-image:url('${f(src)}'); background-size:${1320 * z}px ${2868 * z}px; background-position:${-(cx - r) * z}px ${-(cy - r) * z}px"></div>`;
}

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const b = await chromium.launch({ args: ['--allow-file-access-from-files'] });
  const p = await b.newPage({ viewport: { width: 1320, height: 2868 }, deviceScaleFactor: 1 });
  for (let i = 0; i < T.length; i++) {
    const [img, thk, kick, [l1, l2], stk] = T[i];
    const th = TH[thk];
    const mock = img === 'lock' || img === 'widgets';
    const html = `<!doctype html><meta charset=utf-8><style>${CSS}</style>
      <body style="--ac:${th.ac}">${bg(th)}<div class="grain"></div>
      <div class="head"><span class="kick"><i></i>${kick}</span><div class="h"><div class="a">${l1}</div><div class="b">${l2}</div></div></div>
      <div class="phone"><div class="screen" style="background-image:url('${f(path.join(inDir, img + '.png'))}')">
        ${mock ? '' : `<div class="sb"><span>9:41</span>${ICONS}</div><div class="island"></div>`}
      </div></div>${img === 'globe' ? pop(path.join(inDir, img + '.png')) : ''}${stickers(stk)}</body>`;
    const tmp = path.join(outDir, `_tmp${i}.html`); fs.writeFileSync(tmp, html);
    await p.goto(f(tmp)); await p.evaluate(() => document.fonts.ready);
    // Başlık 1180 px'e sığmazsa küçült (iki satır aynı boyutta)
    await p.evaluate(() => { const h = document.querySelector('.h'); let px = 132; const wide = () => [...h.children].some((d) => d.scrollWidth > 1180); while (wide() && px > 84) { px -= 2; h.style.fontSize = px + 'px'; } });
    await p.waitForTimeout(200);
    await p.screenshot({ path: path.join(outDir, `appstore-6.9-${i + 1}.jpg`), type: 'jpeg', quality: 92 }); fs.unlinkSync(tmp);
    console.log(lang, i + 1, img);
  }
  await b.close();
})();
