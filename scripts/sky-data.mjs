// Gökyüzü verisi: Dünya'ya yakın geçecek asteroitler ve parlak kuyruklu yıldızlar (NASA/JPL SSD API'leri).
// JPL tarayıcıdan okunmaya izin vermediği (CORS yok) için yayın sırasında burada çekilir ve sitenin içine
// data/sky.json olarak konur; uygulama onu kendi sitesinden okur. Günlük yayınla tazelenir.
//
//   node scripts/sky-data.mjs dist/data/sky.json
//
// Kuyruklu yıldızlar: JPL'in yörünge öğelerinden iki cisim hesabıyla 180 günlük günlük konum (Güneş merkezli,
// tutulum J2000, AU) ve toplam parlaklık m = M1 + 5·log10(Δ) + K1·log10(r). Bir hata olursa çıkış kodu 1,
// yayın adımı eski dosyayı korur.
import fs from 'node:fs';
import path from 'node:path';

const OUT = process.argv[2] || 'sky.json';
const API = 'https://ssd-api.jpl.nasa.gov';
const AU = 149597870.7, D2R = Math.PI / 180, K = 0.01720209895;   // Gauss sabiti (AU^1.5 / gün)
const now = Date.now(), jdNow = now / 86400000 + 2440587.5;

async function get(url) {
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(url, { headers: { 'user-agent': 'wglobe-sky-data' } }); if (r.ok) return await r.json(); } catch (e) { /* yeniden dene */ }
    await new Promise(r => setTimeout(r, 2000 * (i + 1)));
  }
  throw new Error('fetch failed: ' + url);
}

// ── Asteroitler: 60 gün içinde 0,05 AU'dan (Ay'ın ~19 katı) yakın her şey + 0,2 AU'dan yakın büyükler (H ≤ 22, ≳140 m)
const cadQ = q => `${API}/cad.api?date-min=now&date-max=%2B60&sort=date&diameter=true&fullname=true&${q}`;
const [near, big] = await Promise.all([get(cadQ('dist-max=0.05')), get(cadQ('dist-max=0.2&h-max=22'))]);
const idx = f => Object.fromEntries(f.fields.map((n, i) => [n, i]));
const neo = new Map();
for (const res of [near, big]) {
  const I = idx(res);
  for (const r of res.data || []) {
    const h = +r[I.h], dm = r[I.diameter] ? +r[I.diameter] * 1000 : null;
    const t = Date.parse(r[I.cd].replace(/^(\d{4})-(\w{3})-(\d{2}) (\d{2}:\d{2})$/, '$2 $3 $1 $4 UTC'));
    neo.set(r[I.des] + '|' + r[I.cd], {
      des: r[I.des], name: (r[I.fullname] || r[I.des]).trim(), t, km: Math.round(+r[I.dist] * AU), kmMin: Math.round(+r[I.dist_min] * AU), v: +(+r[I.v_rel]).toFixed(2), h,
      // Çap bilinmiyorsa parlaklıktan: yansıtma 0,05–0,25 aralığı (iki uç); m cinsinden
      d: dm ? [Math.round(dm), Math.round(dm)] : [0.25, 0.05].map(p => Math.round(1329 / Math.sqrt(p) * 10 ** (-h / 5) * 1000)),
    });
  }
}
const neoList = [...neo.values()].filter(a => Number.isFinite(a.t)).sort((a, b) => a.t - b.t).slice(0, 60);

// ── Kuyruklu yıldızlar
const cq = encodeURIComponent(JSON.stringify({ AND: ['q|LT|4'] }));
const com = await get(`${API}/sbdb_query.api?fields=full_name,pdes,q,e,i,om,w,tp,M1,K1&sb-kind=c&sb-cdata=${cq}`);
const C = idx(com);

/** Dünya: Standish (1992) J2000 ortalama öğeleri, tutulum J2000 */
function earth(jd) {
  const T = (jd - 2451545) / 36525, a = 1.00000261, e = 0.01671123, L = 100.46457166 + 35999.37244981 * T, wb = 102.93768193 + 0.32327364 * T;
  const M = ((L - wb) % 360) * D2R; let E = M; for (let k = 0; k < 8; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const x = a * (Math.cos(E) - e), y = a * Math.sqrt(1 - e * e) * Math.sin(E), c = Math.cos(wb * D2R), s = Math.sin(wb * D2R);
  return [x * c - y * s, x * s + y * c, 0];
}
/** İki cisim konumu (q, e, i, Ω, ω, tp): elips, parabol ve hiperbol */
function kep(o, jd) {
  const { q, e } = o, dt = jd - o.tp; let nu, r;
  if (Math.abs(e - 1) < 1e-6) {                                     // parabol (Barker)
    const W = 3 * K * dt / Math.sqrt(2 * q ** 3), Y = Math.cbrt(W + Math.sqrt(W * W + 1)), s = Y - 1 / Y;
    nu = 2 * Math.atan(s); r = q * (1 + s * s);
  } else if (e < 1) {
    const a = q / (1 - e), M0 = K * dt / a ** 1.5, M = M0 - 2 * Math.PI * Math.round(M0 / (2 * Math.PI)); let E = M + 0.85 * e * Math.sign(Math.sin(M) || 1);   // Danby başlangıcı: yüksek dış merkezlikte de yakınsar
    for (let k = 0; k < 60; k++) { const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E)); E -= d; if (Math.abs(d) < 1e-12) break; }
    nu = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2)); r = a * (1 - e * Math.cos(E));
  } else {
    const a = q / (e - 1), M = K * dt / a ** 1.5; let H = Math.asinh(M / e);
    for (let k = 0; k < 80; k++) { const d = (e * Math.sinh(H) - H - M) / (e * Math.cosh(H) - 1); H -= d; if (Math.abs(d) < 1e-12) break; }
    nu = 2 * Math.atan2(Math.sqrt(e + 1) * Math.sinh(H / 2), Math.sqrt(e - 1) * Math.cosh(H / 2)); r = a * (e * Math.cosh(H) - 1);
  }
  const u = nu + o.w * D2R, N = o.om * D2R, i = o.i * D2R;
  return [r * (Math.cos(N) * Math.cos(u) - Math.sin(N) * Math.sin(u) * Math.cos(i)), r * (Math.sin(N) * Math.cos(u) + Math.cos(N) * Math.sin(u) * Math.cos(i)), r * Math.sin(u) * Math.sin(i)];
}
const DAYS = 180, jd0 = Math.floor(jdNow - 0.5) + 0.5;            // bugünün 0h UT'si
/** Bugünün oskülatör öğeleri JPL Horizons'tan (SBDB'deki öğeler eski bir döneme ait olabiliyor: 332P'de 0,2 AU fark) */
async function horizonsEl(pdes) {
  const q = new URLSearchParams({ format: 'json', COMMAND: `'DES=${pdes};CAP;NOFRAG'`, EPHEM_TYPE: 'ELEMENTS', CENTER: "'500@10'", REF_PLANE: 'ECLIPTIC',
    START_TIME: `'JD ${jd0}'`, STOP_TIME: `'JD ${jd0 + 1}'`, STEP_SIZE: "'1d'", OUT_UNITS: 'AU-D', CSV_FORMAT: 'YES', OBJ_DATA: 'NO' });
  const res = (await get('https://ssd.jpl.nasa.gov/api/horizons.api?' + q)).result || '', i = res.indexOf('$$SOE');
  if (i < 0) return null;
  const f = res.slice(i + 6).split('\n')[0].split(',').map(x => x.trim());   // JD, tarih, EC, QR, IN, OM, W, Tp, ...
  const o = { e: +f[2], q: +f[3], i: +f[4], om: +f[5], w: +f[6], tp: +f[7] };
  return Object.values(o).every(Number.isFinite) ? o : null;
}
function track(o) {
  const pos = [], mag = [], elo = [];
  for (let k = 0; k <= DAYS; k++) {
    const jd = jd0 + k, p = kep(o, jd), E = earth(jd), rr = Math.hypot(...p), g = [p[0] - E[0], p[1] - E[1], p[2] - E[2]], dl = Math.hypot(...g);
    const el = Math.acos(Math.max(-1, Math.min(1, -(g[0] * E[0] + g[1] * E[1] + g[2] * E[2]) / (dl * Math.hypot(...E))))) / D2R;   // Güneş'ten açı
    pos.push(p.map(v => +v.toFixed(4))); mag.push(+(o.M1 + 5 * Math.log10(dl) + o.K1 * Math.log10(rr)).toFixed(1)); elo.push(Math.round(el));
  }
  const seen = mag.filter((m, k) => elo[k] >= 25);   // Güneş'e 25°'den yakınken görülmez
  return { pos, mag, elo, best: seen.length ? Math.min(...seen) : 99 };
}
const cand = [];
for (const r of com.data || []) {
  const o = { name: r[C.full_name].trim(), pdes: r[C.pdes], q: +r[C.q], e: +r[C.e], i: +r[C.i], om: +r[C.om], w: +r[C.w], tp: +r[C.tp], M1: +r[C.M1], K1: +r[C.K1] };
  if (!Number.isFinite(o.M1) || !Number.isFinite(o.K1) || !Number.isFinite(o.tp) || r[C.M1] == null) continue;
  if (/^\s*\d*[DX]\//.test(o.name) || /^[DX]\//.test(o.pdes)) continue;   // kayıp ya da yok olmuş
  // Tek geçişli (e ≥ 0,98 ya da C/) bir kuyruklu yıldızın günberi geçişi 1,5 yıldan eskiyse artık uzakta ve sönüktür
  if ((o.e >= 0.98 || /^C\//.test(o.name)) && Math.abs(o.tp - jdNow) > 550) continue;
  if (track(o).best <= 14) cand.push(o);   // kaba eleme (eski öğelerle); kesin hesap Horizons öğeleriyle
}
const comets = [];
for (const o of cand.slice(0, 30)) {
  const h = await horizonsEl(o.pdes).catch(() => null); if (!h) continue;   // doğrulanamayan kuyruklu yıldız gösterilmez
  Object.assign(o, h); const tr = track(o);
  if (tr.best > 12) continue;
  comets.push({ name: o.name, pdes: o.pdes, q: +o.q.toFixed(3), tp: Math.round((o.tp - 2440587.5) * 86400000), ...tr });
}
comets.sort((a, b) => a.best - b.best);

const out = { v: 1, made: now, t0: Math.round((jd0 - 2440587.5) * 86400000), days: DAYS, src: 'NASA/JPL SSD (cad.api, sbdb_query.api)', neo: neoList, comets: comets.slice(0, 8) };
fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out));
console.log(`sky.json: ${neoList.length} asteroids, ${out.comets.length} comets (${out.comets.map(c => c.name + ' ' + c.best).join(', ')}), ${fs.statSync(OUT).size} bytes`);
