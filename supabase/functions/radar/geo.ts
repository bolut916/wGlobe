// wGlobe · radar — milimetre hassasiyetinde mesafe ve kesintisiz puan.
//
// Mesafe: Dünya küre değil, kutuplardan basık bir elipsoittir (WGS84; GPS'in kullandığı model). Küre formülü (haversine)
// uzun mesafede %0,5'e (≈ onlarca km) varan hata yapar. Burada Vincenty'nin ters çözümü kullanılır: WGS84 üzerinde iki
// nokta arasındaki en kısa yol (jeodezik), ≈0,5 mm doğrulukla. Neredeyse karşıt (antipodal) noktalarda yöntem
// yakınsamayabilir; o zaman elipsoidin ortalama yarıçapıyla küre hesabına düşülür (fark birkaç km'yi geçmez ve
// bu kadar uzak bir tahmin zaten 0 puandır).
//
// Puan: el başına 0–20, iki ondalıklı (ör. 17,84). Yakınlıkta "yeterince yakın" düzlüğü YOK: her metre puanı etkiler.
//   p(d) = 20 · e^(−d/2000) · (1 − (d/6000)^6),  d km, d ≥ 6000 → 0
//   0 km → 20,00 · 1 km → 19,99 · 10 km → 19,90 · 50 km → 19,51 · 500 km → 15,58 · 1.500 km → 9,45
//   3.000 km → 4,39 · 5.000 km → 1,08 · 6.000 km → 0,00   (eğri hep azalır; sınır değerleri test edilir)

const A = 6378137.0, F = 1 / 298.257223563, B = A * (1 - F);   // WGS84
const R = Math.PI / 180;

/** İki nokta arası jeodezik mesafe, metre (WGS84, Vincenty ters çözümü) */
export function geodesicMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  if (lat1 === lat2 && lng1 === lng2) return 0;
  const L = (lng2 - lng1) * R;
  const U1 = Math.atan((1 - F) * Math.tan(lat1 * R)), U2 = Math.atan((1 - F) * Math.tan(lat2 * R));
  const sinU1 = Math.sin(U1), cosU1 = Math.cos(U1), sinU2 = Math.sin(U2), cosU2 = Math.cos(U2);
  let lambda = L, prev = 0, iter = 0;
  let sinSigma = 0, cosSigma = 0, sigma = 0, cosSqAlpha = 0, cos2SigmaM = 0;
  do {
    const sinL = Math.sin(lambda), cosL = Math.cos(lambda);
    sinSigma = Math.sqrt((cosU2 * sinL) ** 2 + (cosU1 * sinU2 - sinU1 * cosU2 * cosL) ** 2);
    if (sinSigma === 0) return 0;   // çakışık noktalar
    cosSigma = sinU1 * sinU2 + cosU1 * cosU2 * cosL;
    sigma = Math.atan2(sinSigma, cosSigma);
    const sinAlpha = cosU1 * cosU2 * sinL / sinSigma;
    cosSqAlpha = 1 - sinAlpha * sinAlpha;
    cos2SigmaM = cosSqAlpha !== 0 ? cosSigma - 2 * sinU1 * sinU2 / cosSqAlpha : 0;   // ekvator üstü çizgi
    const C = F / 16 * cosSqAlpha * (4 + F * (4 - 3 * cosSqAlpha));
    prev = lambda;
    lambda = L + (1 - C) * F * sinAlpha * (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM ** 2)));
  } while (Math.abs(lambda - prev) > 1e-12 && ++iter < 200);
  if (iter >= 200 || !Number.isFinite(lambda)) return sphereMeters(lat1, lng1, lat2, lng2);
  const uSq = cosSqAlpha * (A * A - B * B) / (B * B);
  const Ak = 1 + uSq / 16384 * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq)));
  const Bk = uSq / 1024 * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)));
  const dSigma = Bk * sinSigma * (cos2SigmaM + Bk / 4 * (cosSigma * (-1 + 2 * cos2SigmaM ** 2) - Bk / 6 * cos2SigmaM * (-3 + 4 * sinSigma ** 2) * (-3 + 4 * cos2SigmaM ** 2)));
  return B * Ak * (sigma - dSigma);
}

/** Yedek: ortalama yarıçaplı (6371008,8 m) küre üzerinde büyük daire */
export function sphereMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = (lat2 - lat1) * R, dLng = (lng2 - lng1) * R;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * R) * Math.cos(lat2 * R) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** El puanı, 0–20, iki ondalık. d: metre */
export function handPoints(meters: number): number {
  if (!Number.isFinite(meters) || meters < 0) return 0;
  const d = meters / 1000;
  if (d >= 6000) return 0;
  const p = 20 * Math.exp(-d / 2000) * (1 - Math.pow(d / 6000, 6));
  return Math.max(0, Math.round(p * 100) / 100);
}
