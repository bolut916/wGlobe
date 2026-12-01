// wGlobe · radar — canlı düello (1'e 1). Sunucu otoriterdir: zaman, puan, hasar, kazanan burada hesaplanır.
//
// Akış: eşleşme (rastgele kuyruk ya da davet kodu) → maç: eller → biri canı bitince ya da 15 el sonunda biter.
// Bir el: startAt'te iki istemci de yayını SESSİZ yükler ve "hazır" bildirir (d_play). İkisi de hazır olunca (ya da
// startAt + 20 sn'de) clockAt belirlenir; iki telefon da sesi clockAt'te açar, 45 sn o an başlar. Biri tahmin edince
// diğerinin süresi en fazla 15 sn'ye iner. İkisi de tahmin edince ya da süre (+2 sn ağ payı) dolunca el çözülür:
// puanlar (geo.ts, mm hassasiyet) karşılaştırılır, kaybeden (fark × 2,5 × çarpan) can kaybeder. Sonraki el REVEAL_MS sonra.
// Gizlilik: rakibin tahmini ve elin cevabı el çözülene kadar gönderilmez; yayın adresleri ancak el başladığında.
// Kopma: 25 sn haber alınamayan oyuncu hükmen kaybeder. Kuyrukta 15 sn haber vermeyen bekleyen düşer.

export const D = {
  START_DELAY: 3500,     // eşleşmeden ilk ele (3-2-1)
  CONNECT_MAX: 20000,    // yayın en geç bu kadar sürede hazır sayılır
  UNMUTE_LEAD: 900,      // ikisi de hazır olunca sesin açılacağı an (iki telefon aynı anda açsın)
  HAND: 45000,           // el süresi
  AFTER_FIRST: 15000,    // biri tahmin edince diğerine kalan en fazla süre
  GRACE: 2000,           // ağ payı
  REVEAL: 10000,         // el sonucu gösterimi; sonraki el bundan sonra başlar
  MAX_ROUNDS: 15,
  LEFT: 25000,           // bu kadar sessiz kalan oyuncu hükmen kaybeder
  QUEUE_STALE: 15000,    // kuyrukta bekleyenin canlılık süresi
  INVITE_TTL: 600000,    // davet kodu 10 dk geçerli
};
export const MULT = (n: number) => n < 2 ? 1 : 1 + 0.5 * (n - 1);   // 1 · 1 · 1,5 · 2 · 2,5 · 3 …
const r2 = (x: number) => Math.round(x * 100) / 100;

export type Station = { uuid: string; url: string; name: string; country: string; cc: string; state: string; lat: number; lng: number; tier?: number };
export type Guess = { lat: number; lng: number; m: number; pts: number; at: number };
export type Round = {
  n: number; startAt: number; opts: Station[];
  ready: (number | null)[]; opt: number[]; clockAt: number | null; deadline: number | null;
  g: (Guess | null)[]; res: null | { pts: number[]; m: (number | null)[]; dmg: number; loser: number; mult: number }; resolvedAt: number | null;
};
export type Player = { key: string; kind: string; tag: number; dh: string };
export type Duel = {
  id: string; code: string | null; mode: "random" | "invite"; status: "waiting" | "active" | "done" | "abandoned"; v: number;
  p1: Player; p2: Player | null; seen1: string; seen2: string | null; hp1: number | string; hp2: number | string;
  round: number; rounds: Round[]; winner: number | null; reason: string | null; created_at: string;
};

/** Yeni el (istasyon seçimi dışarıdan verilir) */
export function newRound(n: number, startAt: number, opts: Station[]): Round {
  return { n, startAt, opts, ready: [null, null], opt: [0, 0], clockAt: null, deadline: null, g: [null, null], res: null, resolvedAt: null };
}

/** Elin çözümü: puanlar ve hasar. Eşit puanda hasar yok. */
export function resolveRound(d: Duel, r: Round, now: number) {
  const pts = [0, 1].map((i) => r.g[i] ? r.g[i]!.pts : 0);
  const m = [0, 1].map((i) => r.g[i] ? r.g[i]!.m : null);
  const mult = MULT(r.n);
  const diff = Math.abs(pts[0] - pts[1]);
  const loser = pts[0] === pts[1] ? 0 : pts[0] < pts[1] ? 1 : 2;
  const dmg = loser ? r2(diff * 2.5 * mult) : 0;
  r.res = { pts, m, dmg, loser, mult }; r.resolvedAt = now;
  if (loser === 1) d.hp1 = Math.max(0, r2(Number(d.hp1) - dmg));
  if (loser === 2) d.hp2 = Math.max(0, r2(Number(d.hp2) - dmg));
  const h1 = Number(d.hp1), h2 = Number(d.hp2);
  if (h1 <= 0 || h2 <= 0) { d.status = "done"; d.winner = h1 <= 0 ? 2 : 1; d.reason = "ko"; }
  else if (r.n + 1 >= D.MAX_ROUNDS) { d.status = "done"; d.winner = h1 === h2 ? 0 : h1 > h2 ? 1 : 2; d.reason = "rounds"; }
}

/**
 * Zamana bağlı ilerleme (saf): kopma, saat başlangıcı, süre dolması, sonraki el. Değiştiyse true.
 * pick(n, used) yeni elin istasyonlarını verir.
 */
export function advance(d: Duel, now: number, pick: (n: number, d: Duel) => Station[]): boolean {
  let changed = false;
  if (d.status === "waiting") {
    const stale = d.mode === "random" ? now - Date.parse(d.seen1) > D.QUEUE_STALE : now - Date.parse(d.created_at) > D.INVITE_TTL;
    if (stale) { d.status = "abandoned"; d.reason = "stale"; return true; }
    return false;
  }
  if (d.status !== "active") return false;
  const gone1 = now - Date.parse(d.seen1) > D.LEFT, gone2 = !d.seen2 || now - Date.parse(d.seen2) > D.LEFT;
  if (gone1 || gone2) { d.status = "done"; d.winner = gone1 && gone2 ? 0 : gone1 ? 2 : 1; d.reason = "left"; return true; }
  if (d.round < 0) { d.round = 0; d.rounds = [newRound(0, now + D.START_DELAY, pick(0, d))]; return true; }
  const r = d.rounds[d.round];
  if (!r.res) {
    if (!r.clockAt && now >= r.startAt + D.CONNECT_MAX) { r.clockAt = r.startAt + D.CONNECT_MAX; r.deadline = r.clockAt + D.HAND; changed = true; }
    if (r.clockAt && ((r.g[0] && r.g[1]) || now > (r.deadline as number) + D.GRACE)) { resolveRound(d, r, now); changed = true; }
  }
  if (r.res && d.status === "active" && d.round === r.n) {
    d.round = r.n + 1; d.rounds.push(newRound(r.n + 1, (r.resolvedAt as number) + D.REVEAL, pick(r.n + 1, d))); changed = true;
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
  if (!r.g[o]) r.deadline = Math.min(r.deadline as number, now + D.AFTER_FIRST);
  else resolveRound(d, r, now);
  return "ok";
}

/** İstemciye giden görünüm (i: 0|1). Gizli bilgiler (cevap, rakip tahmini, gelecek elin adresleri) çıkarılır. */
export function view(d: Duel, i: number, now: number) {
  const pl = (p: Player | null, hp: number | string, seen: string | null) => p ? { kind: p.kind, tag: p.tag, hp: Number(hp), online: !!seen && now - Date.parse(seen) < 6000 } : null;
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
    n: last.n, dmg: last.res!.dmg, loser: last.res!.loser, mult: last.res!.mult, pts: last.res!.pts, m: last.res!.m, resolvedAt: last.resolvedAt,
    answers: [0, 1].map((k) => ans(last.opts[last.opt[k]] || last.opts[0])),
    guesses: last.g.map((g) => g ? { lat: g.lat, lng: g.lng } : null),
  } : null;
  const history = d.rounds.filter((x) => x.res).map((x) => ({ n: x.n, pts: x.res!.pts, m: x.res!.m, dmg: x.res!.dmg, loser: x.res!.loser, name: (x.opts[x.opt[i]] || x.opts[0]).name }));
  return { id: d.id, code: d.code, mode: d.mode, status: d.status, me: i + 1, players, round, result, history, winner: d.winner, reason: d.reason, now, revealMs: D.REVEAL, handMs: D.HAND };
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
