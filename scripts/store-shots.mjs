// Mağaza ekran görüntüleri (App Store 6,9": 1320×2868), mevcut setin tasarım diliyle:
// gece mavisi zemin, iki satır Bricolage Grotesque başlık (beyaz + buz mavisi), alt kenara taşan telefon çerçevesi.
//
//   node scripts/store-shots.mjs
//
// Üretir (tr/ ve en/ altında):
//   appstore-6.9-1.jpg  → mevcut görselin başlığı "50.000 radyo" ile yenilenir (alt kısım aynen korunur)
//   appstore-6.9-8.jpg  → telefon kilitli: "Şu an çalıyor" (ufuk kapağı) + uyku zamanlayıcısı canlı kartı
//   appstore-6.9-9.jpg  → ana ekran widget'ları + Siri kestirmesi
// Kapak ve widget görselleri uygulamanın kendi çizdiği görsellerdir (docs/magaza/onizleme/kaynak/).
// Not: 1 numaralı görsel ilk kez yenilenirken eski başlıklı hâli appstore-6.9-1.orig.jpg olarak saklanır ve sonraki
// çalıştırmalar hep o özgün görselden başlar (başlık üst üste binmez).
import { createRequire } from 'node:module';
import { existsSync, copyFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

// Playwright genel kurulu olabilir (NODE_PATH): ESM import bulamaz, require bulur
const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = (p) => pathToFileURL(path.join(ROOT, p)).href;
const SRC = 'docs/magaza/onizleme/kaynak';

const T = {
  tr: {
    h1: ['Küreyi çevir,', '50.000 radyoyu dinle'],
    h8: ['Telefon kilitli,', 'radyo seninle'],
    h9: ['Ana ekranda,', 'Siri’de bir cümle'],
    time: '22:41', date: '29 Kasım Pazar',
    np: { title: 'Radyo Eksen', sub: 'İstanbul · Türkiye' },
    sleep: { label: 'UYKU ZAMANLAYICISI', city: 'İstanbul', st: 'Radyo Eksen · Türkiye', left: '18:42' },
    w: { eyebrow: '● SON İSTASYON', listen: 'Dinle', country: 'Türkiye', clock: '22:41' },
    siri: '“wGlobe ile gün doğumunu çal”', siriAns: 'Varşova’da güneş doğuyor · Radio Kampus',
  },
  en: {
    h1: ['Spin the globe.', 'Hear 50,000 stations.'],
    h8: ['Phone locked,', 'radio still on.'],
    h9: ['On your home screen,', 'one phrase to Siri.'],
    time: '22:41', date: 'Sunday, November 29',
    np: { title: 'Radyo Eksen', sub: 'Istanbul · Türkiye' },
    sleep: { label: 'SLEEP TIMER', city: 'Istanbul', st: 'Radyo Eksen · Türkiye', left: '18:42' },
    w: { eyebrow: '● LAST STATION', listen: 'Listen', country: 'Türkiye', clock: '22:41' },
    siri: '“Play the sunrise in wGlobe”', siriAns: 'The sun is rising in Warsaw · Radio Kampus',
  },
};

const FONTS = `
@font-face { font-family: 'Bricolage Grotesque'; font-weight: 200 800; src: url(${url('prototype/lib/fonts/bricolage-grotesque-latin-opsz-normal.woff2')}) format('woff2'); unicode-range: U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F; }
@font-face { font-family: 'Bricolage Grotesque'; font-weight: 200 800; src: url(${url('prototype/lib/fonts/bricolage-grotesque-latin-ext-opsz-normal.woff2')}) format('woff2'); unicode-range: U+0100-02BA,U+02BD-02C5,U+1E00-1E9F; }
@font-face { font-family: 'Geist'; font-weight: 100 900; src: url(${url('prototype/lib/fonts/geist-latin-wght-normal.woff2')}) format('woff2'); unicode-range: U+0000-00FF,U+0131,U+0152-0153,U+2000-206F; }
@font-face { font-family: 'Geist'; font-weight: 100 900; src: url(${url('prototype/lib/fonts/geist-latin-ext-wght-normal.woff2')}) format('woff2'); unicode-range: U+0100-02BA,U+1E00-1E9F; }
@font-face { font-family: 'Geist Mono'; font-weight: 100 900; src: url(${url('prototype/lib/fonts/geist-mono-latin-wght-normal.woff2')}) format('woff2'); unicode-range: U+0000-00FF,U+0131,U+2000-206F; }
@font-face { font-family: 'Geist Mono'; font-weight: 100 900; src: url(${url('prototype/lib/fonts/geist-mono-latin-ext-wght-normal.woff2')}) format('woff2'); unicode-range: U+0100-02BA; }
`;

const BASE = `
${FONTS}
* { box-sizing: border-box; margin: 0; }
html, body { width: 1320px; height: 2868px; overflow: hidden; background: #050B19; color: #F2F6FF; font-family: Geist, system-ui, sans-serif; }
.head { position: absolute; left: 0; right: 0; top: 0; height: 520px; display: flex; flex-direction: column; align-items: center; justify-content: center; padding-top: 30px;
  font: 800 112px/1.0 'Bricolage Grotesque'; letter-spacing: -0.04em; text-align: center; }
.head > div { white-space: nowrap; }
.head .a { color: #F2F6FF; } .head .b { color: #9CCBFF; }
.glow { position: absolute; left: -10%; right: -10%; top: 380px; height: 600px; background: radial-gradient(50% 50% at 50% 60%, rgba(120,170,255,0.10), rgba(120,170,255,0) 70%); }
.phone { position: absolute; left: 152px; top: 585px; width: 1016px; height: 2400px; border-radius: 96px; overflow: hidden; box-shadow: inset 0 0 0 3px rgba(232,240,255,0.13), 0 -30px 120px rgba(80,140,255,0.08); }
.screen { position: absolute; inset: 3px; border-radius: 93px; overflow: hidden; }
`;

const fit = (lines) => `<div class="head"><div class="a">${lines[0]}</div><div class="b">${lines[1]}</div></div>`;

// ── 1: mevcut görselin başlığını yenile ──
function shot1(lang, t) {
  const orig = `docs/magaza/ekran/${lang}/appstore-6.9-1.orig.jpg`;
  return `<style>${BASE}
  .bg { position: absolute; inset: 0; background: url(${url(orig)}) 0 0 / 1320px 2868px no-repeat; }
  .cover { position: absolute; left: 0; right: 0; top: 0; height: 500px; background: linear-gradient(#050B19 0, #050B19 440px, rgba(5,11,25,0) 500px); }
  </style><div class="bg"></div><div class="cover"></div>${fit(t.h1)}`;
}

// ── 8: kilit ekranı ──
function shot8(lang, t) {
  return `<style>${BASE}
  .wall { position: absolute; inset: 0; background: radial-gradient(120% 70% at 50% 0%, #13254F 0%, #0A1631 45%, #050B19 100%); }
  .stars { position: absolute; inset: 0; background-image: radial-gradient(1.6px 1.6px at 12% 18%, rgba(220,235,255,.55), transparent 60%), radial-gradient(1.4px 1.4px at 78% 9%, rgba(220,235,255,.5), transparent 60%), radial-gradient(1.8px 1.8px at 64% 27%, rgba(220,235,255,.4), transparent 60%), radial-gradient(1.2px 1.2px at 30% 33%, rgba(220,235,255,.45), transparent 60%), radial-gradient(1.5px 1.5px at 88% 41%, rgba(220,235,255,.35), transparent 60%), radial-gradient(1.3px 1.3px at 6% 46%, rgba(220,235,255,.4), transparent 60%); }
  .island { position: absolute; left: 50%; top: 34px; width: 330px; height: 98px; margin-left: -165px; border-radius: 60px; background: #000; display: flex; align-items: center; justify-content: space-between; padding: 0 30px; }
  .island img { width: 50px; height: 50px; border-radius: 14px; object-fit: cover; }
  .island .t { font: 600 34px/1 Geist; color: #A9D3FF; font-variant-numeric: tabular-nums; }
  .clock { position: absolute; left: 0; right: 0; top: 170px; text-align: center; }
  .clock .d { font: 600 44px/1 Geist; color: rgba(232,240,255,.82); }
  .clock .h { margin-top: 6px; font: 300 250px/1 Geist; letter-spacing: -0.03em; color: rgba(236,244,255,.95); font-variant-numeric: tabular-nums; }
  .np { position: absolute; left: 44px; right: 44px; top: 900px; border-radius: 64px; padding: 40px; background: rgba(40,52,84,.55); backdrop-filter: blur(30px); box-shadow: inset 0 0 0 2px rgba(232,240,255,.08); }
  .np .row { display: flex; gap: 34px; align-items: center; }
  .np img { width: 200px; height: 200px; border-radius: 30px; object-fit: cover; box-shadow: 0 10px 40px rgba(0,0,0,.45); }
  .np .tt { font: 700 50px/1.15 Geist; } .np .ss { font: 500 40px/1.3 Geist; color: rgba(232,240,255,.62); }
  .np .bar { margin: 40px 6px 0; height: 12px; border-radius: 6px; background: rgba(232,240,255,.16); position: relative; }
  .np .live { position: absolute; right: 0; top: -60px; font: 700 26px/1 'Geist Mono'; letter-spacing: .12em; color: #FF6B6B; }
  .np .ctl { display: flex; justify-content: center; gap: 150px; margin-top: 46px; }
  .np .ctl svg { width: 86px; height: 86px; fill: #EEF4FF; }
  .la { position: absolute; left: 44px; right: 44px; top: 1570px; border-radius: 64px; padding: 44px 48px; background: #0A1428; box-shadow: 0 20px 60px rgba(0,0,0,.45), inset 0 0 0 2px rgba(169,211,255,.08); display: flex; align-items: center; gap: 34px; }
  .moon { flex: none; width: 128px; height: 128px; border-radius: 50%; background: rgba(169,211,255,.16); display: grid; place-items: center; }
  .moon svg { width: 62px; height: 62px; fill: #A9D3FF; }
  .la .tx { flex: 1; min-width: 0; }
  .la .eb { font: 600 28px/1.3 'Geist Mono'; letter-spacing: .1em; color: #A9D3FF; }
  .la .c { font: 700 52px/1.2 Geist; color: #EAF4FF; }
  .la .s { font: 500 36px/1.3 Geist; color: rgba(232,240,255,.66); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .la .left { font: 600 92px/1 Geist; letter-spacing: -0.02em; color: #EAF4FF; font-variant-numeric: tabular-nums; }
  .home { position: absolute; left: 50%; bottom: 40px; width: 360px; height: 13px; margin-left: -180px; border-radius: 7px; background: rgba(255,255,255,.85); }
  </style>
  <div class="glow"></div>${fit(t.h8)}
  <div class="phone"><div class="screen">
    <div class="wall"></div><div class="stars"></div>
    <div class="island"><img src="${url(SRC + '/kapak-istanbul.jpg')}"><span class="t">${t.sleep.left}</span></div>
    <div class="clock"><div class="d">${t.date}</div><div class="h">${t.time}</div></div>
    <div class="np"><div class="row"><img src="${url(SRC + '/kapak-istanbul.jpg')}"><div><div class="tt">${t.np.title}</div><div class="ss">${t.np.sub}</div></div></div>
      <div class="bar"><span class="live">LIVE</span></div>
      <div class="ctl">
        <svg viewBox="0 0 24 24"><path d="M11 6v12L2.5 12zM21 6v12l-8.5-6z"/></svg>
        <svg viewBox="0 0 24 24"><rect x="5" y="4" width="4.5" height="16" rx="1.2"/><rect x="14.5" y="4" width="4.5" height="16" rx="1.2"/></svg>
        <svg viewBox="0 0 24 24"><path d="M13 6v12l8.5-6zM3 6v12l8.5-6z"/></svg>
      </div></div>
    <div class="la"><div class="moon"><svg viewBox="0 0 24 24"><path d="M20.5 14.6A8.6 8.6 0 0 1 9.4 3.5 8.7 8.7 0 1 0 20.5 14.6z"/></svg></div>
      <div class="tx"><div class="eb">${t.sleep.label}</div><div class="c">${t.sleep.city}</div><div class="s">${t.sleep.st}</div></div>
      <div class="left">${t.sleep.left}</div></div>
    <div class="home"></div>
  </div></div>`;
}

// ── 9: ana ekran widget'ları + Siri ──
function shot9(lang, t) {
  const small = (img, city, st) => `<div class="ws"><img src="${url(SRC + '/' + img)}"><div class="tx"><div class="eb">${t.w.eyebrow}</div><div class="c">${city}</div><div class="s">${st}</div></div></div>`;
  return `<style>${BASE}
  .wall { position: absolute; inset: 0; background: radial-gradient(90% 60% at 20% 10%, #2B3D6B 0%, rgba(43,61,107,0) 60%), radial-gradient(80% 60% at 90% 80%, #4B3A5E 0%, rgba(75,58,94,0) 60%), linear-gradient(170deg, #17223F, #0B1226 60%, #120E22); }
  .status { position: absolute; left: 90px; right: 80px; top: 52px; display: flex; justify-content: space-between; align-items: center; font: 600 44px/1 Geist; color: #fff; }
  .status .ic { display: flex; gap: 14px; align-items: center; }
  .wm { position: absolute; left: 60px; right: 60px; top: 190px; height: 440px; border-radius: 64px; overflow: hidden; display: flex; background: linear-gradient(135deg, #0E1C3A, #050B18); box-shadow: 0 24px 70px rgba(0,0,0,.45); }
  .wm img { width: 440px; height: 440px; object-fit: cover; }
  .wm .tx { flex: 1; padding: 40px 38px; display: flex; flex-direction: column; gap: 6px; }
  .eb { font: 600 24px/1.3 'Geist Mono'; letter-spacing: .12em; color: #A9D3FF; }
  .wm .c { font: 700 58px/1.15 Geist; color: #EAF4FF; }
  .wm .r { display: flex; gap: 18px; font: 500 34px/1.3 Geist; color: rgba(232,240,255,.64); }
  .wm .r .k { font-family: 'Geist Mono'; }
  .wm .a { font: 500 38px/1.3 Geist; color: #A9D3FF; margin-top: 6px; }
  .wm .pill { margin-top: auto; align-self: flex-start; background: #EAF4FF; color: #0B1A33; font: 700 36px/1 Geist; padding: 22px 38px; border-radius: 99px; }
  .row2 { position: absolute; left: 60px; right: 60px; top: 690px; display: flex; gap: 56px; }
  .ws { position: relative; width: 420px; height: 420px; border-radius: 64px; overflow: hidden; box-shadow: 0 24px 70px rgba(0,0,0,.45); }
  .ws img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .ws .tx { position: absolute; left: 34px; right: 30px; bottom: 30px; }
  .ws .c { font: 700 48px/1.15 Geist; color: #EAF4FF; } .ws .s { font: 500 31px/1.3 Geist; color: rgba(232,240,255,.66); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lbl { position: absolute; top: 1135px; font: 500 30px/1 Geist; color: rgba(255,255,255,.7); }
  .siri { position: absolute; left: 60px; right: 60px; top: 1420px; border-radius: 64px; padding: 46px 50px; background: rgba(18,26,50,.72); backdrop-filter: blur(30px); box-shadow: inset 0 0 0 2px rgba(232,240,255,.08), 0 24px 70px rgba(0,0,0,.4); }
  .siri .q { font: 600 54px/1.25 Geist; color: #F2F6FF; }
  .siri .ans { margin-top: 30px; display: flex; align-items: center; gap: 26px; font: 500 36px/1.3 Geist; color: rgba(232,240,255,.72); }
  .siri .dot { flex: none; width: 74px; height: 74px; border-radius: 50%; background: radial-gradient(circle at 35% 35%, #CFE6FF, #6FA8FF 55%, #3956C8); box-shadow: 0 0 40px rgba(111,168,255,.55); }
  .siri .wave { display: flex; gap: 10px; align-items: center; margin-top: 34px; }
  .siri .wave i { display: block; width: 10px; border-radius: 5px; background: #A9D3FF; opacity: .8; }
  .home { position: absolute; left: 50%; bottom: 40px; width: 360px; height: 13px; margin-left: -180px; border-radius: 7px; background: rgba(255,255,255,.85); }
  </style>
  <div class="glow"></div>${fit(t.h9)}
  <div class="phone"><div class="screen">
    <div class="wall"></div>
    <div class="status"><span>${t.time}</span><span class="ic"><svg viewBox="0 0 34 22" width="58" height="38"><rect x="0" y="14" width="6" height="8" rx="1.5" fill="#fff"/><rect x="9" y="10" width="6" height="12" rx="1.5" fill="#fff"/><rect x="18" y="5" width="6" height="17" rx="1.5" fill="#fff"/><rect x="27" y="0" width="6" height="22" rx="1.5" fill="#fff"/></svg><svg viewBox="0 0 50 24" width="86" height="40"><rect x="1" y="1" width="42" height="22" rx="7" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="2"/><rect x="4.5" y="4.5" width="31" height="15" rx="4" fill="#fff"/><rect x="45" y="8" width="4" height="8" rx="2" fill="rgba(255,255,255,.55)"/></svg></span></div>
    <div class="wm"><img src="${url(SRC + '/widget-istanbul.jpg')}"><div class="tx"><div class="eb">${t.w.eyebrow}</div><div class="c">${lang === 'tr' ? 'İstanbul' : 'Istanbul'}</div><div class="r"><span>${t.w.country}</span><span class="k">${t.w.clock}</span></div><div class="a">Radyo Eksen</div><div class="pill">▶&nbsp; ${t.w.listen}</div></div></div>
    <div class="row2">${small('widget-nairobi.jpg', 'Nairobi', 'Capital FM')}${small('widget-reykjavik.jpg', 'Reykjavík', 'Rás 2')}</div>
    <div class="siri"><div class="q">${t.siri}</div>
      <div class="wave">${[18, 34, 52, 30, 64, 40, 22, 48, 70, 36, 20, 44, 58, 26, 16].map((h) => `<i style="height:${h}px"></i>`).join('')}</div>
      <div class="ans"><span class="dot"></span><span>${t.siriAns}</span></div></div>
    <div class="home"></div>
  </div></div>`;
}

const TMP = mkdtempSync(path.join(os.tmpdir(), 'wglobe-shots-'));
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1320, height: 2868 }, deviceScaleFactor: 1 });
for (const lang of ['tr', 'en']) {
  const t = T[lang], dir = path.join(ROOT, 'docs/magaza/ekran', lang);
  const one = path.join(dir, 'appstore-6.9-1.jpg'), orig = path.join(dir, 'appstore-6.9-1.orig.jpg');
  if (!existsSync(orig)) copyFileSync(one, orig);
  for (const [n, html] of [[1, shot1(lang, t)], [8, shot8(lang, t)], [9, shot9(lang, t)]]) {
    // file:// sayfası: yerel yazı tipleri ve görseller aynı kökenden yüklenir (about:blank file:// okuyamaz)
    const tmp = path.join(TMP, `shot-${lang}-${n}.html`);
    writeFileSync(tmp, `<!doctype html><html><head><meta charset="utf-8"></head><body>${html}</body></html>`);
    await page.goto(pathToFileURL(tmp).href, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    // Başlık satırı 1160 px'i aşarsa yazı boyutu küçültülür (iki satır aynı boyutta kalır)
    await page.evaluate(() => { const h = document.querySelector('.head'); if (!h) return; let px = 112; const wide = () => [...h.children].some((d) => d.scrollWidth > 1160); while (wide() && px > 80) { px -= 2; h.style.fontSize = px + 'px'; } });
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(dir, `appstore-6.9-${n}.jpg`), type: 'jpeg', quality: 92 });
    console.log(lang, n, 'ok');
  }
}
await browser.close();
