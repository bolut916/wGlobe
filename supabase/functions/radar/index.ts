// wGlobe · radar — "Radar · Günün Yayını" oyununun sunucusu.
//
// Akış (tek uç nokta, POST JSON { a: eylem, … }):
//   today  → günün numarası, bir sonraki yayına kalan süre, sıralamanın ilk 5'i, oyuncunun durumu ve serisi
//   start  → günün oyununu açar (oyuncu başına günde bir; varsa kaldığı yerden döner)
//   hand   → i. eli başlatır: yalnız o elin 3 yayın adresi (asıl + 2 yedek) döner; ad, ülke, koordinat ASLA dönmez
//   play   → i. elde ses başladı: 45 sn bu andan ölçülür (en geç el başlangıcı + 40 sn; bağlantı yavaşsa süre kaybolmaz)
//   guess  → i. elin tahmini: mesafe WGS84 elipsoidinde (geo.ts), puan iki ondalıklı; cevap ancak şimdi döner
//   d_*    → canlı düello (duel.ts): d_find (rakip bul) · d_invite / d_join (davet kodu) · d_poll · d_play · d_guess · d_leave
//   d_home → (v98) Oyna sekmesi: haftanın düello liderleri, düello karnem, son rakiplerim, bu hafta oynadığım günler
//
// Hile koruması: günün yayınları ve cevapları yalnız sunucuda (radar_days; istemcinin tabloya erişimi yok).
// Bir el iki kez başlatılamaz / tahmin edilemez (atomik SQL); sıra atlanamaz; süre sunucu saatiyle ölçülür
// (45 sn + bağlanma payı; geç gelen tahmin 0 puan). Oyuncu: üye ise hesabı, değilse cihazı (ikisi de günde bir;
// aynı cihaz çıkış yapıp misafir olarak yeniden oynayamaz). Misafir kimliği ve IP yalnız tuzlanmış özet olarak saklanır.
//
// Kimlik: uygulamanın herkese açık anahtarı (apikey) beklenir; üye ise Authorization: Bearer <oturum>.
// Dağıtım: verify_jwt = false (kimliği fonksiyon kendisi denetler).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { geodesicMeters, handPoints, sphereMeters } from "./geo.ts";
import { advance, D, type Duel, inviteCode, markGuess, markReady, pickFromPool, type Player, type Station, view as duelView } from "./duel.ts";

const KEYS = new Set([
  "sb_publishable_C4Tm9rFGLt-y9I1WIig4Kg_gEdXloFn",
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRvcm9kamtwZXZua2xoYXFhb3l0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU3MTM0NDMsImV4cCI6MjExMTI4OTQ0M30.VN_Ojb5YK6Mj52JmRIlv64c3XzJyEu85L7giTm3n-SY",
]);
const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

// ── Oyun kuralları ──
export const HANDS = 5;
export const HAND_MS = 45_000;          // istemcideki geri sayım
const GRACE_MS = 10_000;                // ağ payı: sesin başlamasından 45 + 10 sn sonra gelen tahmin 0 puan
const CONNECT_MAX_MS = 40_000;          // ses en geç bu kadar sonra başlamış sayılır (play hiç gelmese de)
const EPOCH_DAY = 20787;                // 2026-11-30 (UTC) → "Günün Yayını #1"
const DAY_MS = 86_400_000;
const GUEST_PLAYS_PER_IP = 15;          // aynı ağdan günde en çok bu kadar yeni misafir oyunu (betik koruması)
const RATE_MAX = 90, RATE_WINDOW = 60_000;

/** Kaba mesafe (km, küre): yalnız konum doğrulaması gibi hassasiyet gerektirmeyen işler için */
export const kmBetween = (aLat: number, aLng: number, bLat: number, bLng: number) => sphereMeters(aLat, aLng, bLat, bLng) / 1000;
export { geodesicMeters, handPoints };

// ── Yardımcılar ──
type Json = Record<string, unknown>;
function reply(body: Json, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}
const fail = (code: string, status = 400) => reply({ error: code }, status);

const SALT = Deno.env.get("RADAR_SALT") || ("radar|" + (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || ""));
async function sha256(s: string): Promise<string> {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
const tagOf = (hex: string) => 1000 + (parseInt(hex.slice(0, 8), 16) % 9000);

const hits = new Map<string, number[]>();
function limited(ip: string, max = RATE_MAX): boolean {
  const now = Date.now(), arr = (hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW);
  arr.push(now); hits.set(ip, arr);
  if (hits.size > 5000) { const first = hits.keys().next().value; if (first !== undefined) hits.delete(first); }
  return arr.length > max;
}
const DUEL_RATE_MAX = 400;   // düelloda istemci saniyede 1–2 kez yoklar; aynı ağda iki oyuncu da sığsın

function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });

// ── Günün yayınlarını seçme ──
type Opt = { uuid: string; url: string; name: string; country: string; cc: string; state: string; lat: number; lng: number; tier?: number };
type Hand = { opts: Opt[] };

// Tüm alfabeler korunur (Arapça, Kiril, Yunan, CJK…); Latin harflerde aksan atılır
const norm = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/ł/g, "l").replace(/ø/g, "o").replace(/ß/g, "ss")
  .replace(/æ/g, "ae").replace(/đ/g, "d").replace(/ı/g, "i").replace(/[’']/g, "").replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
// ── Yer adları ve konum doğrulaması: GeoNames cities1000 (CC-BY 4.0) + birinci düzey bölgeler, npm 'cities.json' paketinin
//    sabit sürümünden (günde bir, yalnız günün yayınları seçilirken indirilir). İnemezse seçim yine yapılır (yalnız ülke adı süzgeci).
const GEO_URL = "https://cdn.jsdelivr.net/npm/cities.json@1.1.66/";
type Geo = { names: Map<string, Set<string>>; grid: Map<string, number[]> };
const cell = (cc: string, lat: number, lng: number) => `${cc}:${Math.floor(lat / 2)}:${Math.floor(lng / 2)}`;
export async function loadGeo(fetcher: (u: string) => Promise<unknown> = async (u) => {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 30_000);
  try { const r = await fetch(u, { signal: ctrl.signal }); if (!r.ok) throw new Error(String(r.status)); return await r.json(); } finally { clearTimeout(t); }
}): Promise<Geo | null> {
  try {
    const [cities, admin1] = await Promise.all([fetcher(GEO_URL + "cities.json"), fetcher(GEO_URL + "admin1.json")]) as [{ name: string; lat: string; lng: string; country: string }[], { code: string; name: string }[]];
    const names = new Map<string, Set<string>>(), grid = new Map<string, number[]>();
    const add = (cc: string, n: string) => { const x = norm(n); if (x.length < 4) return; let s = names.get(cc); if (!s) names.set(cc, s = new Set()); s.add(x); };
    for (const c of cities) {
      const lat = +c.lat, lng = +c.lng; add(c.country, c.name);
      const k = cell(c.country, lat, lng); let g = grid.get(k); if (!g) grid.set(k, g = []); g.push(lat, lng);
    }
    for (const a of admin1) add(a.code.split(".")[0], a.name);
    return names.size > 100 ? { names, grid } : null;
  } catch (e) { console.error("radar geo:", e instanceof Error ? e.message : e); return null; }
}
/** Koordinat inandırıcı mı: kendi ülkesinde 300 km içinde bir yerleşim olmalı (okyanus ortası, yanlış ülke elenir). */
export function plausible(geo: Geo | null, cc: string, lat: number, lng: number): boolean {
  if (!geo) return true;
  const la = Math.floor(lat / 2), lo = Math.floor(lng / 2);
  for (let i = -2; i <= 2; i++) for (let j = -3; j <= 3; j++) {
    const g = geo.grid.get(`${cc}:${la + i}:${lo + j}`); if (!g) continue;
    for (let k = 0; k < g.length; k += 2) if (kmBetween(lat, lng, g[k], g[k + 1]) <= 300) return true;
  }
  return false;
}
const LANGS = ["en", "fr", "es", "pt", "de", "it", "tr", "nl", "pl", "ro", "id", "ar", "fa", "he", "ru", "uk", "el", "zh", "ja", "ko", "hi", "th", "sw", "vi"];
const DN = LANGS.map((l) => { try { return new Intl.DisplayNames([l], { type: "region" }); } catch { return null; } }).filter(Boolean) as Intl.DisplayNames[];
const DN_BY = new Map<string, Intl.DisplayNames | null>();
const dnFor = (l: string) => { if (!DN_BY.has(l)) { try { DN_BY.set(l, new Intl.DisplayNames([l], { type: "region" })); } catch { DN_BY.set(l, null); } } return DN_BY.get(l) || null; };
/** Ülkenin birçok dildeki adı (Liban, Lebanon, Libano…) + istasyonun kendi dil(ler)indeki adı (Sverige, Deutschland…) */
function countryNames(cc: string, country: string, langs: string[] = []): string[] {
  const out = new Set<string>([norm(country)]);
  const extra = langs.filter((l) => /^[a-z]{2,3}$/.test(l)).map(dnFor).filter(Boolean) as Intl.DisplayNames[];
  if (/^[A-Z]{2}$/.test(cc)) for (const d of [...DN, ...extra]) { try { const n = d.of(cc); if (n) out.add(norm(n)); } catch { /* bilinmeyen kod */ } }
  return [...out].filter((x) => x.length >= 4 || (x.length >= 2 && !/^[a-z0-9 ]+$/.test(x)));   // CJK ülke adları kısa olabilir (日本, 中国)
}
/** Adda yer adı geçiyor mu: ülke adları ve eyalet kelimeleri ÖNEK olarak (Malaysia's, Brasileira), şehir/bölge adları
 *  1–4 kelimelik tam eşleşme olarak (istasyonun kendi ülkesindeki yerleşimler ve bölgeler). */
export function namesPlace(geo: Geo | null, name: string, cc: string, country: string, state: string, langs: string[] = []): boolean {
  const w = norm(name).split(" ").filter(Boolean);
  const pre = [...countryNames(cc, country, langs), ...norm(state).split(" ").filter((x) => x.length >= 4)];
  // Önek + çekim: 6+ harfli adlarda son harf esner (Россия → России, Canada → Canadian, Brasil → Brasileira)
  for (const word of w) for (const p of pre) { if (word.startsWith(p) || (p.length >= 6 && word.startsWith(p.slice(0, -1))) || (word.length >= 5 && p.startsWith(word) && p.length - word.length <= 2)) return true; }
  const joined = w.join("");
  for (const p of pre) if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u.test(p) && joined.includes(p.replace(/ /g, ""))) return true;
  if (norm(state).length >= 4 && (" " + w.join(" ") + " ").includes(" " + norm(state) + " ")) return true;
  const local = geo && geo.names.get(cc);
  if (local) for (let i = 0; i < w.length; i++) for (let k = 1; k <= 4 && i + k <= w.length; k++) {
    const g = w.slice(i, i + k).join(" ");
    if (g.length >= 4 && local.has(g)) return true;
  }
  return false;
}
/** Yer bilgisi taşımayan tür/akış kanalları (tahmin edilemez): ad ya da etiketlerde geçerse seçilmez */
const NO_PLACE = /christmas|xmas|navidad|natal\b|weihnacht|\bchill|lounge|ambient|lo-?fi|meditat|relax|sleep|somafm|\bvinyl\b|non-?stop|white noise|\bnature sounds?\b|\btest\b/i;

/** Gerçek bir yayın gibi mi (frekans, çağrı işareti, haber/yerel): tür kanallarından önce seçilir. */
const BROADCAST = /\b(fm|am|mhz|khz)\b|\d{2,3}[.,]\d\b|^[KWC][A-Z]{2,3}\b|\b(news|talk|community|public|regional|local|nacional|national|universi)/i;
const ONLINE_GENRE = /\b(\d0'?s|oldies|dnb|drum.?n.?bass|techno|trance|house|edm|anime|8.?bit|remix|hits radio|dance|smooth|jazz|lofi|synthwave|metal|classic rock)\b/i;

/** Kıta kovası (yalnız dengeli dağıtım için; kaba sınırlar yeterli). */
export function zone(lat: number, lng: number): string {
  if (lng >= -170 && lng <= -50 && lat >= 12) return "NA";
  if (lng >= -92 && lng <= -30 && lat < 12) return lat > 7 && lng < -77 ? "NA" : "SA";
  if (lat < -10 && lng >= 110) return "OC";
  if (lng > 150 || lng < -150) return "OC";
  if (lat >= 35 && lng >= -25 && lng <= 45) return "EU";
  if (lat < 37 && lat > -36 && lng >= -20 && lng <= 52 && !(lng > 34 && lat > 12)) return "AF";
  return "AS";
}

const MIRRORS = ["de1", "de2", "fi1", "nl1", "at1"];
async function fetchStations(): Promise<Json[]> {
  const q = "/json/stations/search?has_geo_info=true&is_https=true&hidebroken=true&order=clickcount&reverse=true&limit=4000";
  let last: unknown = null;
  for (const m of MIRRORS) {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 20_000);
    try {
      const r = await fetch(`https://${m}.api.radio-browser.info${q}`, { headers: { "User-Agent": "wGlobe/1.0 (radar)" }, signal: ctrl.signal });
      if (r.ok) { const j = await r.json(); if (Array.isArray(j) && j.length > 200) return j as Json[]; }
      last = r.status;
    } catch (e) { last = e; } finally { clearTimeout(t); }
  }
  throw new Error("radio-browser: " + String(last));
}

export function candidates(raw: Json[], used: Set<string>, geo: Geo | null): Opt[] {
  const out: Opt[] = [], seenUrl = new Set<string>(), seenName = new Set<string>();
  // Aynı koordinatı paylaşan 3+ istasyon: çoğu zaman bir internet zincirinin (ya da ülke merkezinin) yer tutucusu
  const at = new Map<string, number>();
  for (const s of raw) { const k = `${s.geo_lat},${s.geo_long}`; at.set(k, (at.get(k) || 0) + 1); }
  for (const s of raw) {
    const lat = Number(s.geo_lat), lng = Number(s.geo_long), url = String(s.url_resolved || ""), name = String(s.name || "").trim();
    if (s.lastcheckok !== 1 || s.hls !== 0 || s.geo_lat === null || s.geo_long === null) continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 85 || Math.abs(lng) > 180) continue;
    if (Number.isInteger(lat) && Number.isInteger(lng)) continue;                 // kaba konum (yalnız ülke merkezi olabilir)
    if (Math.abs(lat) < 0.5 && Math.abs(lng) < 0.5) continue;
    if ((at.get(`${s.geo_lat},${s.geo_long}`) || 0) >= 3) continue;
    if (!/^https:\/\/[^\s]+$/i.test(url) || url.length > 1000 || /\.m3u8(\?|$)/i.test(url)) continue;
    if (!/^(MP3|AAC|AAC\+|OGG)$/i.test(String(s.codec || ""))) continue;
    if (!name || name.length > 80 || used.has(String(s.stationuuid)) || seenUrl.has(url)) continue;
    const country = String(s.country || ""), state = String(s.state || ""), cc = String(s.countrycode || "").toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc) || !String(s.language || "").trim()) continue;                      // dil bilinmiyorsa ipucu da yok
    if (NO_PLACE.test(name) || NO_PLACE.test(String(s.tags || ""))) continue;
    if (namesPlace(geo, name, cc, country, state, String(s.languagecodes || "").toLowerCase().split(/[,\s]+/))) continue;
    if (!plausible(geo, cc, lat, lng)) continue;
    const nameKey = cc + "|" + norm(name).replace(/\d+([.,]\d+)?/g, "#");   // aynı istasyonun farklı akışları tek sayılır
    if (seenName.has(nameKey)) continue;
    const tags = String(s.tags || "");
    const tier = (BROADCAST.test(name) || /news|talk|community|public|local|regional/i.test(tags)) && !ONLINE_GENRE.test(name) ? 0 : ONLINE_GENRE.test(name) ? 2 : 1;
    seenUrl.add(url); seenName.add(nameKey);
    out.push({ uuid: String(s.stationuuid), url, name: name.slice(0, 80), country: country.slice(0, 80), cc, state: state.slice(0, 80), lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5, tier });
  }
  return out;
}

/** 5 el: 5 farklı kıta kovası (6'dan). Her kovada havuz: önce gerçek yayınlar (tier 0), sonra diğerleri; popülerlik
 *  sırası korunur, bir ülkeden en çok 6 istasyon (tek ülke kovayı doldurmasın), ilk 60. Asıl + 2 yedek (mümkünse aynı ülkeden). */
export function pickHands(cands: Opt[], day: number): Hand[] {
  const r = rng(day * 2654435761);
  const byZone = new Map<string, Opt[]>();
  for (const c of cands) { const z = zone(c.lat, c.lng); if (!byZone.has(z)) byZone.set(z, []); byZone.get(z)!.push(c); }
  const zones = ["EU", "AS", "NA", "SA", "AF", "OC"].filter((z) => (byZone.get(z) || []).length >= 6);
  for (let i = zones.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [zones[i], zones[j]] = [zones[j], zones[i]]; }
  const chosen = zones.slice(0, HANDS);
  while (chosen.length < HANDS) chosen.push(chosen[chosen.length % Math.max(1, zones.length)] || "EU");   // çok nadir: aynı kovadan ikinci el
  const taken = new Set<string>(), countries = new Set<string>();
  return chosen.map((z) => {
    const perCC = new Map<string, number>();
    const pool = (byZone.get(z) || cands).filter((c) => !taken.has(c.uuid))
      .map((c, k) => ({ c, k })).sort((a, b) => ((a.c.tier ?? 1) - (b.c.tier ?? 1)) || a.k - b.k).map((x) => x.c)
      .filter((c) => { const n = (perCC.get(c.cc) || 0) + 1; perCC.set(c.cc, n); return n <= 6; }).slice(0, 60);
    const fresh = pool.filter((c) => !countries.has(c.cc));
    const base = fresh.length >= 3 ? fresh : pool;
    // Asıl yayın önce yalnız gerçek yayınlardan (tier 0); yetmezse tür kanalları hariç; o da yetmezse tümü
    const t0 = base.filter((c) => (c.tier ?? 1) === 0), t1 = base.filter((c) => (c.tier ?? 1) <= 1);
    const from = t0.length >= 3 ? t0 : t1.length >= 3 ? t1 : base;
    const main = from[Math.floor(r() * Math.min(from.length, 25))];   // havuzun başından (gerçek yayınlar, popüler)
    taken.add(main.uuid); countries.add(main.cc);
    const same = pool.filter((c) => !taken.has(c.uuid) && c.cc === main.cc), rest = pool.filter((c) => !taken.has(c.uuid) && c.cc !== main.cc);
    const backups: Opt[] = [];
    for (const list of [same, rest]) while (backups.length < 2 && list.length) { const k = Math.floor(r() * list.length); const b = list.splice(k, 1)[0]; taken.add(b.uuid); backups.push(b); }
    return { opts: [main, ...backups] };
  });
}

async function ensureDay(day: number): Promise<{ day: number; num: number; hands: Hand[] }> {
  const { data } = await db.from("radar_days").select("day, num, hands").eq("day", day).maybeSingle();
  if (data) return data as { day: number; num: number; hands: Hand[] };
  const { data: recent } = await db.from("radar_days").select("hands").gte("day", day - 45).lt("day", day);
  const used = new Set<string>();
  (recent || []).forEach((row: { hands: Hand[] }) => row.hands.forEach((h) => h.opts.forEach((o) => used.add(o.uuid))));
  const [raw, geo] = await Promise.all([fetchStations(), loadGeo()]);
  const hands = pickHands(candidates(raw, used, geo), day);
  if (hands.length !== HANDS || hands.some((h) => h.opts.length < 1)) throw new Error("not enough stations");
  await db.from("radar_days").upsert({ day, num: day - EPOCH_DAY + 1, hands }, { onConflict: "day", ignoreDuplicates: true });
  const { data: again, error } = await db.from("radar_days").select("day, num, hands").eq("day", day).single();
  if (error || !again) throw new Error("day insert failed");
  return again as { day: number; num: number; hands: Hand[] };
}

// ── Oyuncu ──
type Who = { key: string; userId: string | null; deviceHash: string; kind: "g" | "m"; tag: number };
async function identify(req: Request, device: unknown): Promise<Who | Response> {
  if (typeof device !== "string" || !/^[A-Za-z0-9-]{16,64}$/.test(device)) return fail("device");
  const deviceHash = await sha256(SALT + "|d|" + device);
  const auth = req.headers.get("authorization") || "";
  const jwt = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (jwt && !KEYS.has(jwt) && jwt.split(".").length === 3) {
    const { data, error } = await db.auth.getUser(jwt);
    if (error || !data || !data.user) return fail("session", 401);
    const uh = await sha256(SALT + "|u|" + data.user.id);
    return { key: "u:" + data.user.id, userId: data.user.id, deviceHash, kind: "m", tag: tagOf(uh) };
  }
  return { key: "g:" + deviceHash, userId: null, deviceHash, kind: "g", tag: tagOf(deviceHash) };
}

/** Üye oldu: bu cihazın misafir oyunları hesaba taşınır (o gün hesapta zaten oyun varsa misafirinki kalır). */
async function claimGuest(who: Who) {
  if (!who.userId) return;
  const gkey = "g:" + who.deviceHash;
  const { data: guest } = await db.from("radar_plays").select("id, day").eq("player_key", gkey).is("user_id", null).limit(400);
  if (!guest || !guest.length) return;
  const { data: mine } = await db.from("radar_plays").select("day").eq("player_key", who.key).in("day", guest.map((g: { day: number }) => g.day));
  const busy = new Set((mine || []).map((m: { day: number }) => m.day));
  for (const g of guest as { id: string; day: number }[]) {
    if (busy.has(g.day)) continue;
    await db.from("radar_plays").update({ player_key: who.key, user_id: who.userId, kind: "m", tag: who.tag }).eq("id", g.id).is("user_id", null);
  }
}

type Play = { id: string; day: number; player_key: string; device_hash: string; kind: string; tag: number; hand_at: string[]; play_at: (string | null)[]; n_done: number; guesses: Json[]; score: number | string; dist_m: number | string; finished_at: string | null };
const PLAY_COLS = "id, day, player_key, device_hash, kind, tag, hand_at, play_at, n_done, guesses, score, dist_m, finished_at";
const num = (v: unknown) => Math.round(Number(v) * 100) / 100;   // numeric sütunlar metin olarak gelebilir

async function findPlay(who: Who, day: number): Promise<Play | null> {
  const { data } = await db.from("radar_plays").select(PLAY_COLS).eq("day", day).eq("player_key", who.key).maybeSingle();
  if (data) return data as Play;
  // Aynı cihaz o gün başka bir kimlikle (ör. hesapla) oynadıysa misafir olarak yeniden oynayamaz
  if (!who.userId) {
    const { data: dev } = await db.from("radar_plays").select(PLAY_COLS).eq("day", day).eq("device_hash", who.deviceHash).limit(1);
    if (dev && dev.length) return dev[0] as Play;
  }
  return null;
}
const owns = (who: Who, p: Play) => p.player_key === who.key || (!who.userId && p.device_hash === who.deviceHash);

async function rankOf(p: Play): Promise<{ rank: number; players: number }> {
  const [{ count: better }, { count: players }] = await Promise.all([
    db.from("radar_plays").select("id", { count: "exact", head: true }).eq("day", p.day).not("finished_at", "is", null)
      .or(`score.gt.${num(p.score)},and(score.eq.${num(p.score)},dist_m.lt.${Number(p.dist_m)}),and(score.eq.${num(p.score)},dist_m.eq.${Number(p.dist_m)},finished_at.lt."${p.finished_at}")`),
    db.from("radar_plays").select("id", { count: "exact", head: true }).eq("day", p.day).not("finished_at", "is", null),
  ]);
  return { rank: (better || 0) + 1, players: players || 0 };
}

/** Oyuncunun geçmişi: süren seri, en uzun seri, oynanan gün sayısı, en iyi puan (ödüller ve unvanlar bunlardan hesaplanır) */
async function historyOf(key: string, today: number): Promise<{ streak: number; best: number; games: number; bestStreak: number }> {
  const { data } = await db.from("radar_plays").select("day, score").eq("player_key", key).not("finished_at", "is", null).lte("day", today).order("day", { ascending: false }).limit(400);
  const rows = (data || []) as { day: number; score: number | string }[], days = rows.map((d) => d.day);
  const best = rows.reduce((m, r) => Math.max(m, num(r.score)), 0);
  if (!days.length) return { streak: 0, best: 0, games: 0, bestStreak: 0 };
  let expect = days[0] === today ? today : today - 1, n = 0;
  for (const d of days) { if (d === expect) { n++; expect--; } else if (d < expect) break; }
  let run = 1, top = 1;
  for (let i = 1; i < days.length; i++) { run = days[i] === days[i - 1] - 1 ? run + 1 : 1; if (run > top) top = run; }
  return { streak: n, best, games: days.length, bestStreak: top };
}
/** Haftalık sıralama: son 7 günün (bugün dahil) puan toplamı; ilk 5 ve benim sıram */
async function weekBoard(day: number, key: string) {
  const { data } = await db.from("radar_plays").select("player_key, kind, tag, score").gte("day", day - 6).lte("day", day).not("finished_at", "is", null).limit(5000);
  const by = new Map<string, { kind: string; tag: number; score: number; days: number }>();
  for (const r of (data || []) as { player_key: string; kind: string; tag: number; score: number | string }[]) {
    const e = by.get(r.player_key) || { kind: r.kind, tag: r.tag, score: 0, days: 0 };
    e.score += num(r.score); e.days++; by.set(r.player_key, e);
  }
  const all = [...by.entries()].sort((a, b) => b[1].score - a[1].score || b[1].days - a[1].days);
  const top = all.slice(0, 5).map(([k, e], i) => ({ rank: i + 1, kind: e.kind, tag: e.tag, score: Math.round(e.score * 10) / 10, me: k === key }));
  const i = all.findIndex(([k]) => k === key);
  return { top, players: all.length, me: i < 0 ? null : { rank: i + 1, score: Math.round(all[i][1].score * 10) / 10 } };
}

async function board(day: number, me: Play | null) {
  const { data } = await db.from("radar_plays").select("id, kind, tag, score, dist_m").eq("day", day).not("finished_at", "is", null)
    .order("score", { ascending: false }).order("dist_m", { ascending: true }).order("finished_at", { ascending: true }).limit(5);
  return (data || []).map((r: { id: string; kind: string; tag: number; score: number | string }, i: number) => ({ rank: i + 1, kind: r.kind, tag: r.tag, score: num(r.score), me: !!me && r.id === me.id }));
}

const answerOf = (o: Opt) => ({ name: o.name, country: o.country, cc: o.cc, state: o.state, lat: o.lat, lng: o.lng });
/** Oynanmış ellerin özeti (cevaplar dahil — tahmin zaten gönderilmiş) */
function doneHands(p: Play, hands: Hand[]) {
  return p.guesses.map((g, i) => { const o = hands[i].opts[Number(g.opt) || 0] || hands[i].opts[0]; return { pts: num(g.pts), km: g.km == null ? null : Number(g.km), late: !!g.late, lat: g.lat, lng: g.lng, answer: answerOf(o) }; });
}
async function playView(p: Play, hands: Hand[], who: Who) {
  const v: Json = { play: p.id, n: p.n_done, score: num(p.score), km: Number(p.dist_m) / 1000, done: !!p.finished_at, hands: doneHands(p, hands), mine: p.player_key === who.key };
  if (p.finished_at) Object.assign(v, await rankOf(p));
  return v;
}

// ── Eylemler ──
async function today(req: Request, body: Json) {
  const who = await identify(req, body.device); if (who instanceof Response) return who;
  const day = Math.floor(Date.now() / DAY_MS);
  await claimGuest(who);
  const d = await ensureDay(day);
  const p = await findPlay(who, day);
  const [top, hist, week] = await Promise.all([board(day, p), historyOf(who.key, day), weekBoard(day, who.key)]);
  const { count: players } = await db.from("radar_plays").select("id", { count: "exact", head: true }).eq("day", day).not("finished_at", "is", null);
  return reply({ day, num: d.num, now: Date.now(), next: (day + 1) * DAY_MS, hands: HANDS, handMs: HAND_MS, me: { kind: who.kind, tag: who.tag }, streak: hist.streak, players: players || 0, top, week,
    mine: { games: hist.games, best: hist.best, bestStreak: hist.bestStreak }, play: p ? await playView(p, d.hands, who) : null });
}

async function start(req: Request, body: Json, ip: string) {
  const who = await identify(req, body.device); if (who instanceof Response) return who;
  const day = Math.floor(Date.now() / DAY_MS);
  const d = await ensureDay(day);
  let p = await findPlay(who, day);
  if (!p) {
    const ipHash = await sha256(SALT + "|ip|" + day + "|" + ip);
    if (!who.userId) {
      const { count } = await db.from("radar_plays").select("id", { count: "exact", head: true }).eq("day", day).eq("ip_hash", ipHash);
      if ((count || 0) >= GUEST_PLAYS_PER_IP) return fail("limit", 429);
    }
    const { error } = await db.from("radar_plays").insert({ day, player_key: who.key, user_id: who.userId, device_hash: who.deviceHash, ip_hash: ipHash, kind: who.kind, tag: who.tag });
    if (error && error.code !== "23505") throw new Error("insert: " + error.message);   // 23505: aynı anda ikinci istek
    p = await findPlay(who, day);
    if (!p) throw new Error("play missing");
  }
  return reply({ day, num: d.num, now: Date.now(), handMs: HAND_MS, ...(await playView(p, d.hands, who)) });
}

async function loadOwned(req: Request, body: Json): Promise<{ who: Who; p: Play; hands: Hand[] } | Response> {
  const who = await identify(req, body.device); if (who instanceof Response) return who;
  if (typeof body.play !== "string" || !/^[0-9a-f-]{36}$/i.test(body.play)) return fail("play");
  const { data } = await db.from("radar_plays").select(PLAY_COLS).eq("id", body.play).maybeSingle();
  if (!data) return fail("play", 404);
  const p = data as Play;
  if (!owns(who, p)) return fail("owner", 403);
  const { data: d } = await db.from("radar_days").select("hands").eq("day", p.day).single();
  if (!d) return fail("day", 404);
  return { who, p, hands: (d as { hands: Hand[] }).hands };
}

async function hand(req: Request, body: Json) {
  const o = await loadOwned(req, body); if (o instanceof Response) return o;
  const { p, hands } = o, i = Number(body.i);
  if (!Number.isInteger(i) || i < 0 || i >= HANDS) return fail("index");
  if (p.finished_at) return fail("finished", 409);
  if (i !== p.n_done) return fail("order", 409);
  const { data: at, error } = await db.rpc("radar_hand_start", { p_play: p.id, p_i: i });
  if (error || !at) return fail("order", 409);
  const pa = p.play_at && p.play_at[i] ? Date.parse(String(p.play_at[i])) : null;
  return reply({ i, urls: hands[i].opts.map((x) => x.url), startedAt: Date.parse(String(at)), playAt: pa, now: Date.now(), handMs: HAND_MS, connectMs: CONNECT_MAX_MS });
}

/** Ses başladı (ya da hiçbir yayın açılmadı ve istemci süreyi başlattı): 45 sn bu andan ölçülür */
async function play(req: Request, body: Json) {
  const o = await loadOwned(req, body); if (o instanceof Response) return o;
  const { p } = o, i = Number(body.i);
  if (!Number.isInteger(i) || i < 0 || i >= HANDS) return fail("index");
  if (p.finished_at || i !== p.n_done || !p.hand_at || p.hand_at.length !== i + 1) return fail("order", 409);
  const { data: at, error } = await db.rpc("radar_hand_play", { p_play: p.id, p_i: i });
  if (error || !at) return fail("order", 409);
  return reply({ i, playAt: Date.parse(String(at)), now: Date.now(), handMs: HAND_MS });
}

async function guess(req: Request, body: Json) {
  const o = await loadOwned(req, body); if (o instanceof Response) return o;
  const { who, p, hands } = o, i = Number(body.i);
  if (!Number.isInteger(i) || i < 0 || i >= HANDS) return fail("index");
  if (p.finished_at) return fail("finished", 409);
  if (i !== p.n_done || !p.hand_at || p.hand_at.length !== i + 1) return fail("order", 409);
  const opt = Number(body.opt);
  if (!Number.isInteger(opt) || opt < 0 || opt >= hands[i].opts.length) return fail("opt");
  const has = body.lat !== null && body.lat !== undefined;
  const lat = Number(body.lat), lng = Number(body.lng);
  if (has && (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)) return fail("coords");
  // Süre sesin başladığı andan; ses anı hiç bildirilmediyse el başlangıcı + 40 sn
  const begin = p.play_at && p.play_at[i] ? Date.parse(String(p.play_at[i])) : Date.parse(p.hand_at[i]) + CONNECT_MAX_MS;
  const late = Date.now() - begin > HAND_MS + GRACE_MS;
  const ans = hands[i].opts[opt];
  const m = has ? Math.round(geodesicMeters(lat, lng, ans.lat, ans.lng) * 1000) / 1000 : null;   // metre, mm hassasiyet
  const km = m == null ? null : Math.round(m) / 1000;
  const pts = has && !late ? handPoints(m!) : 0;
  const g = { lat: has ? Math.round(lat * 1e6) / 1e6 : null, lng: has ? Math.round(lng * 1e6) / 1e6 : null, opt, m, km, pts, late };
  const { data, error } = await db.rpc("radar_guess_commit", { p_play: p.id, p_i: i, p_guess: g, p_pts: pts, p_dist: m == null ? 20_000_000 : Math.round(m) });
  if (error || !data || !(data as Play[]).length) return fail("order", 409);
  const np = (data as Play[])[0];
  const out: Json = { i, pts, km, m, late, answer: answerOf(ans), score: num(np.score), n: np.n_done, done: !!np.finished_at };
  if (np.finished_at) {
    const [r, hist, top] = await Promise.all([rankOf(np), historyOf(np.player_key, np.day), board(np.day, np)]);
    Object.assign(out, r, { streak: hist.streak, top, mine: { games: hist.games, best: hist.best, bestStreak: hist.bestStreak }, hands: doneHands(np, hands) });
  }
  return reply(out);
}

// ═══ Canlı düello ═══
/** Düello havuzu: günün istasyonları (Günün Yayını'nın 15 istasyonu hariç), gerçek yayınlar önce. Günde bir kurulur. */
let poolCache: { day: number; items: Station[] } | null = null;
async function ensurePool(day: number): Promise<Station[]> {
  if (poolCache && poolCache.day === day) return poolCache.items;
  const { data } = await db.from("radar_pool").select("items").eq("day", day).maybeSingle();
  if (data) { poolCache = { day, items: (data as { items: Station[] }).items }; return poolCache.items; }
  const daily = await ensureDay(day), used = new Set<string>();
  daily.hands.forEach((h) => h.opts.forEach((o) => used.add(o.uuid)));
  const [raw, geo] = await Promise.all([fetchStations(), loadGeo()]);
  const items = candidates(raw, used, geo).map((c, k) => ({ c, k })).sort((a, b) => ((a.c.tier ?? 1) - (b.c.tier ?? 1)) || a.k - b.k).map((x) => x.c).slice(0, 400);
  if (items.length < 30) throw new Error("pool too small");
  await db.from("radar_pool").upsert({ day, items }, { onConflict: "day", ignoreDuplicates: true });
  const { data: again } = await db.from("radar_pool").select("items").eq("day", day).single();
  poolCache = { day, items: (again as { items: Station[] }).items };
  return poolCache.items;
}
const DUEL_COLS = "id, code, mode, status, v, p1, p2, seen1, seen2, hp1, hp2, round, rounds, winner, reason, created_at";
const playerOf = (who: Who): Player => ({ key: who.key, kind: who.kind, tag: who.tag, dh: who.deviceHash.slice(0, 16) });
const seatOf = (who: Who, d: Duel) => d.p1.key === who.key ? 0 : d.p2 && d.p2.key === who.key ? 1 : -1;
async function loadDuel(id: unknown): Promise<Duel | null> {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await db.from("radar_duels").select(DUEL_COLS).eq("id", id).maybeSingle();
  return data as Duel | null;
}
/** Oku → değiştir → sürüm koşuluyla yaz; araya başka bir yazma girdiyse baştan (en çok 5 kez). */
async function mutate(id: string, fn: (d: Duel, now: number) => { save: boolean; out: string }): Promise<{ d: Duel; out: string } | null> {
  for (let k = 0; k < 5; k++) {
    const d = await loadDuel(id); if (!d) return null;
    const now = Date.now(), v0 = d.v, res = fn(d, now);
    if (!res.save) return { d, out: res.out };
    const { data } = await db.from("radar_duels").update({ status: d.status, p2: d.p2, seen1: d.seen1, seen2: d.seen2, hp1: d.hp1, hp2: d.hp2, round: d.round, rounds: d.rounds,
      winner: d.winner, reason: d.reason, v: v0 + 1, updated_at: new Date(now).toISOString() }).eq("id", id).eq("v", v0).select("id");
    if (data && data.length) { d.v = v0 + 1; return { d, out: res.out }; }
  }
  throw new Error("duel busy");
}
/** Bir oyuncu çağrısı: görülme anı + zamana bağlı ilerleme (+ isteğe bağlı eylem). Her çağrı yazılır (görülme anı). */
async function stepDuel(id: string, seat: number, act?: (d: Duel, now: number) => string) {
  const pool = await ensurePool(Math.floor(Date.now() / DAY_MS));
  const pick = (_n: number, d: Duel) => pickFromPool(pool, d, zone);
  return await mutate(id, (d, now) => {
    if (d.status === "done" || d.status === "abandoned") return { save: false, out: "over" };
    if (seat === 0) d.seen1 = new Date(now).toISOString(); else d.seen2 = new Date(now).toISOString();
    advance(d, now, pick);
    let out = "ok";
    if (act) { out = act(d, now); advance(d, now, pick); }
    return { save: true, out };
  });
}
/** (v98) Oyna sekmesi: bu haftanın düello liderleri (pazartesi 00:00 UTC'den beri galibiyet), düello karnem, son rakiplerim
 *  ve bu hafta düello yaptığım günler. Bot bir oyuncu değildir: sıralamaya girmez, ama bota karşı maç karneye sayılır. */
async function duelHome(req: Request, body: Json) {
  const who = await identify(req, body.device); if (who instanceof Response) return who;
  const now = Date.now(), dayN = Math.floor(now / DAY_MS), dow = (new Date(now).getUTCDay() + 6) % 7, weekStart = (dayN - dow) * DAY_MS;
  type Row = { p1: Json; p2: Json | null; winner: number | null; updated_at: string };
  const { data: wk } = await db.from("radar_duels").select("p1, p2, winner, updated_at").eq("status", "done").gte("updated_at", new Date(weekStart).toISOString()).limit(5000);
  const by = new Map<string, { kind: string; tag: number; w: number; l: number }>();
  const days = [false, false, false, false, false, false, false];
  for (const r of (wk || []) as Row[]) {
    [r.p1, r.p2].forEach((p, i) => {
      if (!p || typeof p.key !== "string" || p.kind === "b") return;
      const e = by.get(p.key) || { kind: String(p.kind), tag: Number(p.tag) || 0, w: 0, l: 0 };
      if (r.winner === i + 1) e.w++; else if (r.winner && r.winner !== i + 1) e.l++;
      by.set(p.key, e);
      if (p.key === who.key) days[Math.min(6, Math.max(0, Math.floor((Date.parse(r.updated_at) - weekStart) / DAY_MS)))] = true;
    });
  }
  const all = [...by.entries()].filter(([, e]) => e.w > 0).sort((a, b) => b[1].w - a[1].w || a[1].l - b[1].l);
  const top = all.slice(0, 10).map(([k, e], i) => ({ rank: i + 1, kind: e.kind, tag: e.tag, w: e.w, l: e.l, me: k === who.key }));
  const mi = all.findIndex(([k]) => k === who.key), mine = by.get(who.key);
  // Karne ve son rakipler: oturduğum iki koltuktan biten maçlar
  const rows: (Row & { seat: number })[] = [];
  for (const [col, seat] of [["p1->>key", 0], ["p2->>key", 1]] as [string, number][]) {
    const { data } = await db.from("radar_duels").select("p1, p2, winner, updated_at").eq(col, who.key).eq("status", "done").order("updated_at", { ascending: false }).limit(1000);
    for (const r of (data || []) as Row[]) rows.push(Object.assign(r, { seat }));
  }
  rows.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  const rec = { w: 0, l: 0, d: 0 };
  for (const r of rows) { if (!r.winner) rec.d++; else if (r.winner === r.seat + 1) rec.w++; else rec.l++; }
  const recent = rows.slice(0, 8).map((r) => { const o = (r.seat === 0 ? r.p2 : r.p1) || {}; return { kind: String(o.kind || "g"), tag: Number(o.tag) || 0, res: !r.winner ? "d" : r.winner === r.seat + 1 ? "w" : "l", at: Date.parse(r.updated_at) }; });
  return reply({ now, me: { kind: who.kind, tag: who.tag }, week: { top, players: all.length, me: mi < 0 ? (mine ? { rank: null, w: mine.w, l: mine.l } : null) : { rank: mi + 1, w: all[mi][1].w, l: all[mi][1].l }, start: weekStart, next: weekStart + 7 * DAY_MS }, days, rec, recent });
}

async function duelFind(req: Request, body: Json) {
  const who = await identify(req, body.device); if (who instanceof Response) return who;
  const now = Date.now(), since = new Date(now - 3600_000).toISOString();
  // Açık maçım varsa ona dön (süren maç ya da rastgele kuyrukta bekleyişim; kendi davetim değil)
  for (const col of ["p1->>key", "p2->>key"]) {
    const { data } = await db.from("radar_duels").select("id").eq(col, who.key).in("status", ["waiting", "active"]).gte("created_at", since).order("created_at", { ascending: false }).limit(3);
    for (const row of (data || []) as { id: string }[]) {
      const d = await loadDuel(row.id);
      if (!d || !(d.status === "active" || d.mode === "random")) continue;
      const seat = seatOf(who, d), st = await stepDuel(d.id, seat);
      if (st && (st.d.status === "active" || st.d.status === "waiting")) return reply(duelView(st.d, seat, Date.now()));
    }
  }
  await ensurePool(Math.floor(now / DAY_MS));
  const { data: q } = await db.from("radar_duels").select("id, v").eq("status", "waiting").eq("mode", "random").gte("seen1", new Date(now - D.QUEUE_STALE).toISOString()).neq("p1->>key", who.key).order("created_at", { ascending: true }).limit(5);
  for (const c of (q || []) as { id: string; v: number }[]) {
    const { data: got } = await db.from("radar_duels").update({ p2: playerOf(who), seen2: new Date(now).toISOString(), status: "active", v: c.v + 1, updated_at: new Date(now).toISOString() }).eq("id", c.id).eq("v", c.v).eq("status", "waiting").select("id");
    if (got && got.length) { const s = await stepDuel(c.id, 1); return reply(duelView(s!.d, 1, Date.now())); }
  }
  // Botu tanıyan istemci (v90+) 20 sn sonra Radar botuyla eşleşebilir; eski sürümler botu insan gibi gösterirdi, onlara bot yok.
  // bots: 2 (v97+, "Radar botuyla oyna"): bekleyen bir insan yoksa bot hemen (BOT_NOW) gelir.
  const { data: made, error } = await db.from("radar_duels").insert({ mode: "random", status: "waiting", p1: Object.assign(playerOf(who), body.bots === 1 ? { bots: true } : body.bots === 2 ? { bots: true, botNow: true } : {}) }).select(DUEL_COLS).single();
  if (error || !made) throw new Error("duel insert: " + (error && error.message));
  return reply(duelView(made as Duel, 0, Date.now()));
}
async function duelInvite(req: Request, body: Json) {
  const who = await identify(req, body.device); if (who instanceof Response) return who;
  await ensurePool(Math.floor(Date.now() / DAY_MS));
  for (let k = 0; k < 5; k++) {
    const { data, error } = await db.from("radar_duels").insert({ mode: "invite", status: "waiting", code: inviteCode(), p1: playerOf(who) }).select(DUEL_COLS).single();
    if (data) return reply(duelView(data as Duel, 0, Date.now()));
    if (error && error.code !== "23505") throw new Error("invite: " + error.message);
  }
  throw new Error("invite code");
}
async function duelJoin(req: Request, body: Json) {
  const who = await identify(req, body.device); if (who instanceof Response) return who;
  const code = String(body.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/^[A-Z2-9]{6}$/.test(code)) return fail("code");
  const { data } = await db.from("radar_duels").select(DUEL_COLS).eq("code", code).maybeSingle();
  const d = data as Duel | null;
  if (!d) return fail("code", 404);
  const seat = seatOf(who, d);
  if (seat >= 0) { const s = await stepDuel(d.id, seat); return reply(duelView(s!.d, seat, Date.now())); }
  if (d.status !== "waiting" || Date.now() - Date.parse(d.created_at) > D.INVITE_TTL) return fail("gone", 410);
  const now = Date.now();
  const { data: got } = await db.from("radar_duels").update({ p2: playerOf(who), seen2: new Date(now).toISOString(), status: "active", v: d.v + 1, updated_at: new Date(now).toISOString() }).eq("id", d.id).eq("v", d.v).eq("status", "waiting").select("id");
  if (!got || !got.length) return fail("gone", 410);
  const s = await stepDuel(d.id, 1); return reply(duelView(s!.d, 1, Date.now()));
}
async function duelOwned(req: Request, body: Json): Promise<{ who: Who; d: Duel; seat: number } | Response> {
  const who = await identify(req, body.device); if (who instanceof Response) return who;
  const d = await loadDuel(body.duel); if (!d) return fail("duel", 404);
  const seat = seatOf(who, d); if (seat < 0) return fail("owner", 403);
  return { who, d, seat };
}
async function duelPoll(req: Request, body: Json) {
  const o = await duelOwned(req, body); if (o instanceof Response) return o;
  if (o.d.status === "done" || o.d.status === "abandoned") return reply(duelView(o.d, o.seat, Date.now()));
  const s = await stepDuel(o.d.id, o.seat); return reply(duelView(s!.d, o.seat, Date.now()));
}
async function duelPlay(req: Request, body: Json) {
  const o = await duelOwned(req, body); if (o instanceof Response) return o;
  const n = Number(body.n), opt = Number(body.opt);
  if (!Number.isInteger(n) || !Number.isInteger(opt) || opt < 0 || opt > 2) return fail("args");
  const s = await stepDuel(o.d.id, o.seat, (d, now) => markReady(d, o.seat, n, opt, now) ? "ok" : "order");
  return reply(duelView(s!.d, o.seat, Date.now()));
}
async function duelGuess(req: Request, body: Json) {
  const o = await duelOwned(req, body); if (o instanceof Response) return o;
  const n = Number(body.n), lat = Number(body.lat), lng = Number(body.lng);
  if (!Number.isInteger(n) || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return fail("args");
  const s = await stepDuel(o.d.id, o.seat, (d, now) => {
    const r = d.rounds[d.round]; if (!r || r.n !== n) return "order";
    const st = r.opts[r.opt[o.seat]] || r.opts[0];
    const m = Math.round(geodesicMeters(lat, lng, st.lat, st.lng) * 1000) / 1000;
    return markGuess(d, o.seat, n, { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6, m, pts: handPoints(m), at: now }, now);
  });
  if (s && s.out !== "ok") return fail(s.out, 409);
  return reply(duelView(s!.d, o.seat, Date.now()));
}
async function duelLeave(req: Request, body: Json) {
  const o = await duelOwned(req, body); if (o instanceof Response) return o;
  const s = await mutate(o.d.id, (d) => {
    if (d.status === "waiting") { d.status = "abandoned"; d.reason = "cancel"; return { save: true, out: "ok" }; }
    if (d.status === "active") { d.status = "done"; d.winner = o.seat === 0 ? 2 : 1; d.reason = "quit"; return { save: true, out: "ok" }; }
    return { save: false, out: "over" };
  });
  return reply(duelView(s!.d, o.seat, Date.now()));
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return fail("method", 405);
  const key = req.headers.get("apikey") || "";
  if (!KEYS.has(key)) return fail("key", 401);
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "?";
  let body: Json;
  try { const t = await req.text(); if (t.length > 2000) return fail("size", 413); body = JSON.parse(t); } catch { return fail("json"); }
  if (!body || typeof body !== "object") return fail("json");
  const isDuel = typeof body.a === "string" && body.a.startsWith("d_");
  if (limited((isDuel ? "d|" : "") + ip, isDuel ? DUEL_RATE_MAX : RATE_MAX)) return fail("rate", 429);
  try {
    switch (body.a) {
      case "today": return await today(req, body);
      case "start": return await start(req, body, ip);
      case "hand": return await hand(req, body);
      case "play": return await play(req, body);
      case "guess": return await guess(req, body);
      case "d_home": return await duelHome(req, body);
      case "d_find": return await duelFind(req, body);
      case "d_invite": return await duelInvite(req, body);
      case "d_join": return await duelJoin(req, body);
      case "d_poll": return await duelPoll(req, body);
      case "d_play": return await duelPlay(req, body);
      case "d_guess": return await duelGuess(req, body);
      case "d_leave": return await duelLeave(req, body);
      default: return fail("action");
    }
  } catch (e) {
    console.error("radar:", e instanceof Error ? e.message : e);
    return fail("server", 500);
  }
});
