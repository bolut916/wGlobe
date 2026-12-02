// Oyna tanıtım videosu · uygulama kaydı (kare kare, sahte saat; CSS/WAAPI animasyonları da aynı sanal zamanla ilerler).
// Radar sunucusu sayfa içinde taklit edilir: gerçek sıralamaya kayıt düşmez. Ses kabuğu taklit edilir (yayın "çalar").
//   node scripts/oyna-video/record.cjs <site> <tr|en> <seg1|seg2> <çıkış klasörü> [--test]
const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
const [site, lang, seg, out, flag] = process.argv.slice(2);
const FPS = 30, DT = 1000 / FPS, TEST = flag === '--test';
fs.mkdirSync(out, { recursive: true });

// Sayfa içi sahte Radar sunucusu (sayfanın sahte Date.now'unu kullanır)
const MOCK = () => {
  // Cevap: iğneye 300–900 km uzaklıktaki en yakın şehir (gerçek bir yer; istasyon adı genel)
  const PLACES = [['Tehran', 'Iran', 'IR', 35.6892, 51.389], ['Baghdad', 'Iraq', 'IQ', 33.3152, 44.3661], ['Beirut', 'Lebanon', 'LB', 33.8938, 35.5018], ['Athens', 'Greece', 'GR', 37.9838, 23.7275],
    ['Cairo', 'Egypt', 'EG', 30.0444, 31.2357], ['Baku', 'Azerbaijan', 'AZ', 40.4093, 49.8671], ['Riyadh', 'Saudi Arabia', 'SA', 24.7136, 46.6753], ['Bucharest', 'Romania', 'RO', 44.4268, 26.1025],
    ['Tbilisi', 'Georgia', 'GE', 41.7151, 44.8271], ['Amman', 'Jordan', 'JO', 31.9454, 35.9284], ['Sofia', 'Bulgaria', 'BG', 42.6977, 23.3219], ['Kyiv', 'Ukraine', 'UA', 50.4501, 30.5234],
    ['Rome', 'Italy', 'IT', 41.9028, 12.4964], ['Tunis', 'Tunisia', 'TN', 36.8065, 10.1815], ['Khartoum', 'Sudan', 'SD', 15.5007, 32.5599], ['Kuwait City', 'Kuwait', 'KW', 29.3759, 47.9774]];
  let ANS = null;
  const R = Math.PI / 180;
  const km = (a, b, c, d) => { const h = Math.sin((c - a) * R / 2) ** 2 + Math.cos(a * R) * Math.cos(c * R) * Math.sin((d - b) * R / 2) ** 2; return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h))); };
  const pts = d => d >= 6000 ? 0 : Math.round(20 * Math.exp(-d / 2000) * (1 - Math.pow(d / 6000, 6)) * 100) / 100;
  const day = Math.floor(Date.now() / 864e5);
  let duelAt = 0;
  const player = { kind: 'g', tag: 4821, hp: 100, online: true }, bot = { kind: 'b', tag: 0, hp: 100, online: true };
  const duel = (st) => ({ id: '0d0e0000-0000-4000-8000-000000000001', code: null, mode: 'random', status: st, me: 1, players: [player, st === 'active' ? bot : null],
    round: st === 'active' ? { n: 0, startAt: duelAt + 4700, clockAt: null, deadline: null, mult: 1, urls: null, ready: [false, false], guessed: [false, false], myGuess: null } : null,
    result: null, history: [], winner: null, reason: null, now: Date.now(), revealMs: 10000, handMs: 45000, maxRounds: 5 });
  const H = {
    today: () => ({ day, num: 4, now: Date.now(), next: (day + 1) * 864e5, hands: 5, handMs: 45000, me: { kind: 'g', tag: 4821 }, streak: 0, players: 0, top: [], week: { top: [], players: 0, me: null }, mine: { games: 0, best: 0, bestStreak: 0 }, play: null }),
    start: () => ({ day, num: 4, now: Date.now(), handMs: 45000, play: '0a0e0000-0000-4000-8000-000000000001', n: 0, score: 0, km: 0, done: false, hands: [], mine: true }),
    hand: () => ({ i: 0, urls: ['https://example.invalid/a', 'https://example.invalid/b', 'https://example.invalid/c'], startedAt: Date.now(), playAt: null, now: Date.now(), handMs: 45000, connectMs: 40000 }),
    play: () => ({ i: 0, playAt: Date.now(), now: Date.now(), handMs: 45000 }),
    guess: (b) => { const c = PLACES.map(x => ({ x, d: km(b.lat, b.lng, x[3], x[4]) })).filter(o => o.d >= 300 && o.d <= 900).sort((a, z) => a.d - z.d)[0] || { x: PLACES[0] };
      ANS = { name: 'Radio 107.3', country: c.x[1], cc: c.x[2], state: '', lat: c.x[3], lng: c.x[4] }; const d = km(b.lat, b.lng, ANS.lat, ANS.lng), p = pts(d); return { i: 0, pts: p, km: Math.round(d * 1000) / 1000, m: d * 1000, late: false, answer: ANS, score: p, n: 1, done: false }; },
    d_find: () => { duelAt = Date.now(); return duel('waiting'); },
    d_poll: () => duel(Date.now() - duelAt >= 1200 ? 'active' : 'waiting'),
    d_leave: () => duel('waiting'),
  };
  const real = window.fetch.bind(window);
  window.fetch = (u, o) => {
    const url = String(u && u.url || u);
    if (url.includes('/functions/v1/radar')) {
      const b = JSON.parse((o && o.body) || '{}'), f = H[b.a];
      const body = f ? f(b) : { error: 'action' };
      return new Promise(res => setTimeout(() => res(new Response(JSON.stringify(body), { status: f ? 200 : 400, headers: { 'Content-Type': 'application/json' } })), 180));
    }
    if (url.includes('supabase.co')) return Promise.reject(new TypeError('offline'));
    return real(u, o);
  };
};

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ ...devices['iPhone 15 Pro Max'], viewport: { width: 400, height: 780 }, deviceScaleFactor: TEST ? 1 : 2, locale: lang === 'en' ? 'en-US' : 'tr-TR' });
  await ctx.addInitScript(() => {
    window.__wglobeShell = Object.freeze({ v: 4, httpAudio: true, hls: true, sleep: true, shortcuts: true, review: false });
    window.__wglobeInsets = Object.freeze({ top: 0, bottom: 0 });
    window.ReactNativeWebView = { postMessage: (raw) => { try { const m = JSON.parse(raw); if (m.type === 'audio:load' || m.type === 'audio:skipTo') setTimeout(() => window.wglobeNative && window.wglobeNative(JSON.stringify({ type: 'audio:state', loadId: m.loadId, index: m.index, playing: true, buffering: false, failed: false })), 900); } catch (e) {} } };
    try { localStorage.setItem('wglobe-prototype-v2', JSON.stringify({ prefs: { badge: false, haptics: false }, auth: 'guest', theme: 'classic', unlocked: ['classic'], visits: [], favorites: [], cotd: {} })); localStorage.setItem('wglobe-coach', '1'); localStorage.setItem('wglobe-cx-tip', '1'); } catch (e) {}
  });
  await ctx.addInitScript(MOCK);
  await ctx.route(/radio-browser\.info|example\.invalid/, r => r.abort());
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  const cdp = await ctx.newCDPSession(p);
  await p.clock.install();
  await p.goto(site, { waitUntil: 'load' });
  // Isınma (gerçek zamanlı değil, sanal): küre ve harita hazırlansın
  const run = async (ms) => { for (let t = 0; t < ms; t += 100) { await p.clock.runFor(100); } };
  await run(4000);
  await p.evaluate(() => document.getElementById('btnGuest') && document.getElementById('btnGuest').click());
  await run(9000);
  // Günün şehri kartı kendiliğinden açılır ve küreyi Antalya'ya çevirir; kapatılır (küre orada kalır)
  for (let k = 0; k < 40; k++) { const open = await p.evaluate(() => { const c = document.getElementById('cotd'); return !!c && !c.hidden; }); if (open) break; await run(500); }
  await run(2500);
  await p.evaluate(() => { const c = document.getElementById('cotd'); if (c && !c.hidden) document.getElementById('cotdLater').click(); });
  await run(1500);
  await p.evaluate(() => document.querySelector('.tab[data-tab="play"]').click());
  await run(3000);
  if (seg === 'seg2') { await p.evaluate(() => { const s = document.getElementById('rdScroll'); const d = document.querySelector('.pl-duel'); s.scrollTop = d.offsetTop - 120; }); await run(1200); }

  // Sahte saat gerçek zamanda akmasın: yalnız kare başına 1/30 sn ilerler (yoksa yavaş kare çekimi hareketi hızlandırır)
  const fakeNow = await p.evaluate(() => Date.now()); await p.clock.pauseAt(fakeNow + 50);
  // Animasyon zaman çizelgesini dondur: her karede tüm animasyonlar elle 1/30 sn ilerletilir
  await cdp.send('Animation.enable');
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 0 });
  const step = () => p.evaluate((dt) => { for (const a of document.getAnimations()) { if (a.playState === 'idle') continue; const t = Number(a.currentTime) || 0; a.currentTime = t + dt; } }, DT);

  let pinXY = null, drag = null;
  const S1 = [
    [0.4, async () => p.evaluate(() => document.getElementById('rdStart').click())],
    [2.9, async () => { drag = { t0: 2.9, t1: 3.9, x0: 250, y0: 300, dx: -46, dy: -6 }; await p.mouse.move(250, 300); await p.mouse.down(); }],
    [5.2, async () => { // iğne: oyun kadrajının ortasının biraz sağ altı
      pinXY = await p.evaluate(() => { const top = document.getElementById('rdTop').getBoundingClientRect().bottom + 20, card = document.getElementById('rdCard').offsetHeight + 40, H = innerHeight; return { x: innerWidth / 2 + 22, y: top + (H - card - top) / 2 + 9 }; });
      await p.mouse.click(pinXY.x, pinXY.y);
    }],
    [6.6, async () => p.evaluate(() => document.getElementById('rdGuess').click())],
  ];
  const S2 = [
    [0.6, async () => p.evaluate(() => document.getElementById('dzBot').click())],
  ];
  const acts = seg === 'seg1' ? S1 : S2, SEC = seg === 'seg1' ? 13 : 7.6, log = [];
  const total = Math.round(SEC * FPS), done = new Set();
  for (let f = 0; f < total; f++) {
    const t = f / FPS;
    for (const [at, fn] of acts) if (!done.has(at) && t >= at) { done.add(at); await fn(); }
    if (drag) { const k = Math.min(1, (t - drag.t0) / (drag.t1 - drag.t0)), e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      await p.mouse.move(drag.x0 + drag.dx * e, drag.y0 + drag.dy * e); if (k >= 1) { await p.mouse.up(); drag = null; } }
    await p.clock.runFor(DT); await step();
    log.push(await p.evaluate(() => ({ c: (document.getElementById('dzCount') || {}).textContent || '', km: (document.getElementById('rdKm') || {}).textContent || '', pin: !!document.querySelector('.mfx-pin:not([hidden])'), st: (document.getElementById('rdStat') || {}).textContent || '' })));
    if (!TEST || f % 15 === 0) await p.screenshot({ path: path.join(out, `f${String(f).padStart(4, '0')}.jpg`), type: 'jpeg', quality: 92 });
    if (f % 60 === 0) console.log(seg, 'kare', f, '/', total);
  }
  fs.writeFileSync(path.join(out, 'log.json'), JSON.stringify(log));
  console.log('pin', JSON.stringify(pinXY), 'hatalar', JSON.stringify(errs.slice(0, 5)));
  await b.close();
})();
