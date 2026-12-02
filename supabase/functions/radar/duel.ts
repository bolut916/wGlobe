// wGlobe · radar — canlı düello (1'e 1). Sunucu otoriterdir: zaman, puan, hasar, kazanan burada hesaplanır.
//
// Akış: eşleşme (rastgele kuyruk ya da davet kodu) → maç: eller → biri canı bitince ya da 5 el sonunda biter (canı çok kalan kazanır).
// Bir el: startAt'te iki istemci de yayını SESSİZ yükler ve "hazır" bildirir (d_play). İkisi de hazır olunca (ya da
// startAt + 20 sn'de) clockAt belirlenir; iki telefon da sesi clockAt'te açar, 45 sn o an başlar. Biri tahmin edince
// diğerinin süresi en fazla 15 sn'ye iner. İkisi de tahmin edince ya da süre (+2 sn ağ payı) dolunca el çözülür:
// puanlar (geo.ts, mm hassasiyet) hesaplanır; İKİ oyuncu da kendi hatası kadar can kaybeder: (20 − puan) × 0,75 × çarpan.
// Yakın bilen az, uzak bilen çok yıpranır. İkisi aynı elde biterse canı daha az eksiye düşen kazanır. Sonraki el REVEAL_MS sonra.
// Gizlilik: rakibin tahmini ve elin cevabı el çözülene kadar gönderilmez; yayın adresleri ancak el başladığında.
// Kopma: 25 sn haber alınamayan oyuncu hükmen kaybeder. Kuyrukta 15 sn haber vermeyen bekleyen düşer.

import { geodesicMeters, handPoints } from "./geo.ts";

export const D = {
  START_DELAY: 3500,     // eşleşmeden ilk ele (3-2-1)
  CONNECT_MAX: 20000,    // yayın en geç bu kadar sürede hazır sayılır
  UNMUTE_LEAD: 900,      // ikisi de hazır olunca sesin açılacağı an (iki telefon aynı anda açsın)
  HAND: 45000,           // el süresi
  AFTER_FIRST: 15000,    // biri tahmin edince diğerine kalan en fazla süre
  GRACE: 2000,           // ağ payı
  REVEAL: 10000,         // el sonucu gösterimi; sonraki el bundan sonra başlar
  MAX_ROUNDS: 5,         // maç en fazla bu kadar el; sonunda canı çok kalan kazanır
  LEFT: 25000,           // bu kadar sessiz kalan oyuncu hükmen kaybeder
  QUEUE_STALE: 15000,    // kuyrukta bekleyenin canlılık süresi
  BOT_AFTER: 20000,      // rastgele kuyrukta bu kadar kimse gelmezse rakip Radar botu olur (davetlerde bot yok)
  BOT_NOW: 1200,         // "Radar botuyla oyna": bot bu kadar sonra gelir (eşleşme sahnesi okunacak kadar)
  INVITE_TTL: 600000,    // davet kodu 10 dk geçerli
};
export const MULT = (n: number) => n < 2 ? 1 : 1 + 0.5 * (n - 1);   // 1 · 1 · 1,5 · 2 · 2,5 · 3 …
const r2 = (x: number) => Math.round(x * 100) / 100;
export const HIT = 0.75;   // hasar katsayısı: (20 − puan) × HIT × çarpan
export const handDamage = (pts: number, mult: number) => r2(Math.max(0, 20 - pts) * HIT * mult);

export type Station = { uuid: string; url: string; name: string; country: string; cc: string; state: string; lat: number; lng: number; tier?: number };
export type Guess = { lat: number; lng: number; m: number; pts: number; at: number };
export type Round = {
  n: number; startAt: number; opts: Station[];
  ready: (number | null)[]; opt: number[]; clockAt: number | null; deadline: number | null;
  g: (Guess | null)[]; bot?: { at: number; react: number; lat: number; lng: number } | null; res: null | { pts: number[]; m: (number | null)[]; dmg: number; loser: number; mult: number; dmgs?: number[] }; resolvedAt: number | null;
};
export type Player = { key: string; kind: string; tag: number; dh: string; skill?: number; bots?: boolean; botNow?: boolean };   // kind 'b': Radar botu · skill: botun tipik hatası (km) · bots: istemci botu tanıyor (v90+)
export type Duel = {
  id: string; code: string | null; mode: "random" | "invite"; status: "waiting" | "active" | "done" | "abandoned"; v: number;
  p1: Player; p2: Player | null; seen1: string; seen2: string | null; hp1: number | string; hp2: number | string;
  round: number; rounds: Round[]; winner: number | null; reason: string | null; created_at: string;
};

/** Yeni el (istasyon seçimi dışarıdan verilir) */
export function newRound(n: number, startAt: number, opts: Station[]): Round {
  return { n, startAt, opts, ready: [null, null], opt: [0, 0], clockAt: null, deadline: null, g: [null, null], res: null, resolvedAt: null };
}

/**
 * Elin çözümü: puanlar ve hasar. İki oyuncu da kendi hatası kadar can kaybeder (dmgs).
 * loser: daha az puan alan (eşitse 0) · dmg: en büyük hasar (dmgs'i tanımayan eski istemciler için).
 */
export function resolveRound(d: Duel, r: Round, now: number) {
  const pts = [0, 1].map((i) => r.g[i] ? r.g[i]!.pts : 0);
  const m = [0, 1].map((i) => r.g[i] ? r.g[i]!.m : null);
  const mult = MULT(r.n);
  const loser = pts[0] === pts[1] ? 0 : pts[0] < pts[1] ? 1 : 2;
  const dmgs = pts.map((p) => handDamage(p, mult));
  r.res = { pts, m, dmg: Math.max(dmgs[0], dmgs[1]), loser, mult, dmgs }; r.resolvedAt = now;
  const raw1 = r2(Number(d.hp1) - dmgs[0]), raw2 = r2(Number(d.hp2) - dmgs[1]);
  d.hp1 = Math.max(0, raw1); d.hp2 = Math.max(0, raw2);
  if (raw1 <= 0 || raw2 <= 0) { d.status = "done"; d.winner = raw1 === raw2 ? 0 : raw1 > raw2 ? 1 : 2; d.reason = "ko"; }
  else if (r.n + 1 >= D.MAX_ROUNDS) { d.status = "done"; d.winner = raw1 === raw2 ? 0 : raw1 > raw2 ? 1 : 2; d.reason = "rounds"; }
}

/**
 * Zamana bağlı ilerleme (saf): kopma, saat başlangıcı, süre dolması, sonraki el. Değiştiyse true.
 * pick(n, used) yeni elin istasyonlarını verir.
 */
export function advance(d: Duel, now: number, pick: (n: number, d: Duel) => Station[], rnd: () => number = Math.random): boolean {
  let changed = false;
  if (d.status === "waiting") {
    const stale = d.mode === "random" ? now - Date.parse(d.seen1) > D.QUEUE_STALE : now - Date.parse(d.created_at) > D.INVITE_TTL;
    if (stale) { d.status = "abandoned"; d.reason = "stale"; return true; }
    if (d.mode !== "random" || !d.p1.bots || now - Date.parse(d.created_at) < (d.p1.botNow ? D.BOT_NOW : D.BOT_AFTER)) return false;
    attachBot(d, now, rnd);
    changed = true;
  }
  if (d.status !== "active") return false;
  const bot = isBot(d);
  const gone1 = now - Date.parse(d.seen1) > D.LEFT, gone2 = !bot && (!d.seen2 || now - Date.parse(d.seen2) > D.LEFT);
  if (gone1 || gone2) { d.status = "done"; d.winner = gone1 && gone2 ? 0 : gone1 ? 2 : 1; d.reason = "left"; return true; }
  if (d.round < 0) { d.round = 0; d.rounds = [newRound(0, now + D.START_DELAY, pick(0, d))]; if (bot) botReady(d.rounds[0], rnd); return true; }
  const r = d.rounds[d.round];
  if (!r.res && bot) changed = botStep(d, r, now, rnd) || changed;
  if (!r.res) {
    if (!r.clockAt && now >= r.startAt + D.CONNECT_MAX) { r.clockAt = r.startAt + D.CONNECT_MAX; r.deadline = r.clockAt + D.HAND; changed = true; }
    if (r.clockAt && ((r.g[0] && r.g[1]) || now > (r.deadline as number) + D.GRACE)) { resolveRound(d, r, now); changed = true; }
  }
  if (r.res && d.status === "active" && d.round === r.n) {
    d.round = r.n + 1; d.rounds.push(newRound(r.n + 1, (r.resolvedAt as number) + D.REVEAL, pick(r.n + 1, d))); changed = true;
    if (bot) botReady(d.rounds[d.round], rnd);
  }
  return changed;
}

/** Oyuncu i (0|1) yayını hazır (sessiz çalıyor) bildirdi */
export function markReady(d: Duel, i: number, n: number, opt: number, now: number): boolean {
  const r = d.rounds[d.round];
  if (d.status !== "active" || !r || r.n !== n || r.res || now < r.startAt) return false;
  if (r.ready[i] === null) { r.ready[i] = now; r.opt[i] = opt; }
  if (!r.clockAt && r.ready[0] !== null && r.ready[1] !== null) { r.clockAt = now + D.UNMUTE_LEAD; r.deadline = r.clockAt + D.HAND; }
  return true;
}

/** Oyuncu i tahmin etti. pts/m dışarıda (cevap oyuncunun duyduğu yayın) hesaplanır. */
export function markGuess(d: Duel, i: number, n: number, g: Guess, now: number): "ok" | "order" | "early" | "late" | "dup" {
  const r = d.rounds[d.round];
  if (d.status !== "active" || !r || r.n !== n || r.res) return "order";
  if (!r.clockAt || now < r.clockAt - 300) return "early";
  if (now > (r.deadline as number) + D.GRACE) return "late";
  if (r.g[i]) return "dup";
  r.g[i] = g;
  const o = 1 - i;
  if (!r.g[o]) { r.deadline = Math.min(r.deadline as number, now + D.AFTER_FIRST); if (r.bot && o === 1) r.bot.at = Math.min(r.bot.at, now + r.bot.react); }
  else resolveRound(d, r, now);
  return "ok";
}

/** İstemciye giden görünüm (i: 0|1). Gizli bilgiler (cevap, rakip tahmini, gelecek elin adresleri) çıkarılır. */
export function view(d: Duel, i: number, now: number) {
  const pl = (p: Player | null, hp: number | string, seen: string | null) => p ? { kind: p.kind, tag: p.tag, hp: Number(hp), online: p.kind === "b" || (!!seen && now - Date.parse(seen) < 6000) } : null;
  const players = [pl(d.p1, d.hp1, d.seen1), pl(d.p2, d.hp2, d.seen2)];
  const r = d.rounds[d.round];
  const ans = (o: Station) => ({ name: o.name, country: o.country, cc: o.cc, state: o.state, lat: o.lat, lng: o.lng });
  let round = null;
  if (r) {
    round = {
      n: r.n, startAt: r.startAt, clockAt: r.clockAt, deadline: r.deadline, mult: MULT(r.n),
      urls: now >= r.startAt && !r.res ? r.opts.map((o) => o.url) : null,
      ready: r.ready.map((x) => x !== null), guessed: r.g.map((x) => !!x), myGuess: r.g[i] ? { lat: r.g[i]!.lat, lng: r.g[i]!.lng } : null,
    };
  }
  // Son çözülmüş el (gösterim için): bu el ya da bir önceki
  const last = [...d.rounds].reverse().find((x) => x.res);
  const result = last ? {
    n: last.n, dmg: last.res!.dmg, dmgs: last.res!.dmgs || null, loser: last.res!.loser, mult: last.res!.mult, pts: last.res!.pts, m: last.res!.m, resolvedAt: last.resolvedAt,
    answers: [0, 1].map((k) => ans(last.opts[last.opt[k]] || last.opts[0])),
    guesses: last.g.map((g) => g ? { lat: g.lat, lng: g.lng } : null),
  } : null;
  const history = d.rounds.filter((x) => x.res).map((x) => ({ n: x.n, pts: x.res!.pts, m: x.res!.m, dmg: x.res!.dmg, dmgs: x.res!.dmgs || null, loser: x.res!.loser, name: (x.opts[x.opt[i]] || x.opts[0]).name }));
  return { id: d.id, code: d.code, mode: d.mode, status: d.status, me: i + 1, players, round, result, history, winner: d.winner, reason: d.reason, now, revealMs: D.REVEAL, handMs: D.HAND, maxRounds: D.MAX_ROUNDS };
}

/** Bu elin istasyonları: havuzdan, düelloda kullanılmamış ve önceki ellerden farklı bir kıtadan; asıl + 2 yedek */
export function pickFromPool(pool: Station[], d: Duel, zoneOf: (lat: number, lng: number) => string, rnd = Math.random): Station[] {
  const used = new Set<string>(); const usedZones: string[] = [];
  for (const r of d.rounds) for (const o of r.opts) used.add(o.uuid);
  for (const r of d.rounds.slice(-3)) if (r.opts[0]) usedZones.push(zoneOf(r.opts[0].lat, r.opts[0].lng));
  const free = pool.filter((s) => !used.has(s.uuid));
  const fresh = free.filter((s) => !usedZones.includes(zoneOf(s.lat, s.lng)));
  const base = (fresh.length >= 3 ? fresh : free.length >= 3 ? free : pool);
  const t0 = base.filter((s) => (s.tier ?? 1) === 0);
  const from = t0.length >= 3 ? t0 : base;
  const main = from[Math.floor(rnd() * from.length)];
  const same = base.filter((s) => s.uuid !== main.uuid && s.cc === main.cc), near = base.filter((s) => s.uuid !== main.uuid && s.cc !== main.cc && zoneOf(s.lat, s.lng) === zoneOf(main.lat, main.lng));
  const backups: Station[] = [];
  for (const list of [same, near, base.filter((s) => s.uuid !== main.uuid)]) {
    const l = list.filter((s) => !backups.some((b) => b.uuid === s.uuid));
    while (backups.length < 2 && l.length) backups.push(l.splice(Math.floor(rnd() * l.length), 1)[0]);
  }
  return [main, ...backups];
}

const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";   // karışan karakterler (0/O, 1/I) yok
export function inviteCode(rnd = Math.random): string { let s = ""; for (let k = 0; k < 6; k++) s += ALPHA[Math.floor(rnd() * ALPHA.length)]; return s; }

// ═══ Radar botu ═══
// Rastgele kuyrukta 20 sn kimse gelmezse ikinci koltuğa oturur. Her zaman "Radar botu" olarak görünür (kind 'b').
// Oyuncuya uyum sağlar: her elde hedef hatası, oyuncunun son 3 tahmininin ortanca hatasıdır (henüz yoksa 2.500 km).
// Böylece eller yaklaşık yarı yarıya paylaşılır. Can farkı küçük bir denge katsayısıyla yumuşatılır: bot öndeyse biraz
// açılır, gerideyse biraz toparlanır. Her elde hata bu hedefin çevresinde log-normal dağılır. Oyuncunun o elki
// tahminine asla bakmaz. Yayını hep hazır sayılır; tahminini saat başladıktan 7–30 sn sonra yapar, insan önce tahmin
// ederse 3–11 sn içinde.
export const isBot = (d: Duel) => !!d.p2 && d.p2.kind === "b";
export function attachBot(d: Duel, now: number, _rnd: () => number = Math.random) {
  d.p2 = { key: "bot:" + d.id, kind: "b", tag: 0, dh: "" };
  d.seen2 = new Date(now).toISOString(); d.status = "active";
}
function botReady(r: Round, rnd: () => number) { r.ready[1] = r.startAt + 300 + Math.round(rnd() * 1200); r.opt[1] = 0; }
const gauss = (rnd: () => number) => Math.sqrt(-2 * Math.log(Math.max(1e-9, rnd()))) * Math.cos(2 * Math.PI * rnd());
/** Küre üzerinde bir noktadan belli yön ve uzaklıkta varılan nokta */
export function destination(lat: number, lng: number, km: number, bearingDeg: number) {
  const R = Math.PI / 180, d = km / 6371.0088, b = bearingDeg * R, p1 = lat * R, l1 = lng * R;
  const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
  return { lat: Math.round(p2 / R * 1e6) / 1e6, lng: Math.round(((l2 / R + 540) % 360 - 180) * 1e6) / 1e6 };
}
/** Botun bu elki hedef hatası (km): oyuncunun son 3 tahmininin ortancası × can farkı dengesi */
export function botTarget(d: Duel): number {
  const ms = d.rounds.filter((x) => x.res && x.g[0]).map((x) => x.g[0]!.m / 1000).slice(-3).sort((a, b) => a - b);
  const typical = ms.length ? (ms.length % 2 ? ms[(ms.length - 1) / 2] : (ms[ms.length / 2 - 1] + ms[ms.length / 2]) / 2) : 2500;
  const lead = Number(d.hp2) - Number(d.hp1);   // + : bot önde
  const balance = Math.exp(Math.max(-0.4, Math.min(0.4, lead / 50)));
  return Math.max(250, Math.min(9000, typical * balance));
}
function botStep(d: Duel, r: Round, now: number, rnd: () => number): boolean {
  if (!r.clockAt) return false;
  let changed = false;
  if (!r.bot) {
    const st = r.opts[r.opt[1]] || r.opts[0];
    const km = Math.min(12000, Math.max(150, botTarget(d) * Math.exp(0.55 * gauss(rnd))));
    const at = destination(st.lat, st.lng, km, rnd() * 360);
    r.bot = { at: r.clockAt + 7000 + Math.round(rnd() * 23000), react: 3000 + Math.round(rnd() * 8000), lat: at.lat, lng: at.lng };
    if (r.g[0]) r.bot.at = Math.min(r.bot.at, (r.g[0].at || now) + r.bot.react);
    changed = true;
  }
  if (!r.g[1] && now >= Math.min(r.bot.at, (r.deadline as number) - 1000)) {
    const st = r.opts[r.opt[1]] || r.opts[0], m = Math.round(geodesicMeters(r.bot.lat, r.bot.lng, st.lat, st.lng) * 1000) / 1000;
    markGuess(d, 1, r.n, { lat: r.bot.lat, lng: r.bot.lng, m, pts: handPoints(m), at: now }, now);
    changed = true;
  }
  return changed;
}
