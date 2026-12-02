# "Bir yayın, iki tahmin" · ses (şarkı kamu malı; geri kalanı sentetik). Zamanlar globe.html ile eşleşir.
#   python3 scripts/oyna-video/globe-audio.py <çıkış klasörü> <tr|en> [song.wav] [başlangıç sn]   →  audio-<dil>.wav
import sys, os, wave, numpy as np
out, lang = sys.argv[1], sys.argv[2]
SR, DUR = 48000, 28.0; N = int(SR * DUR); L = np.zeros(N); R = np.zeros(N); rng = np.random.default_rng(11)
def add(sig, at, pan=0.0, gain=1.0):
    i = int(at * SR); j = min(N, i + len(sig))
    if i >= N or j <= i: return
    s = sig[: j - i] * gain; L[i:j] += s * np.sqrt(0.5 * (1 - pan)); R[i:j] += s * np.sqrt(0.5 * (1 + pan))
def env(n, a, d): x = np.arange(n) / SR; return np.minimum(1, x / max(a, 1e-4)) * np.exp(-x / max(d, 1e-4))
def lp(x, fc):
    a = np.exp(-2 * np.pi * np.broadcast_to(np.asarray(fc, float), x.shape) / SR); y = np.zeros_like(x); acc = 0.0
    for k in range(len(x)): acc = (1 - a[k]) * x[k] + a[k] * acc; y[k] = acc
    return y
def tone(f, d, a=0.004, dec=0.2, h=0.3):
    n = int(d * SR); x = np.arange(n) / SR; return (np.sin(2 * np.pi * f * x) + h * np.sin(4 * np.pi * f * x)) * env(n, a, dec)
# 1) Bilinmeyen kanal: gerçek bir şarkı radyodan çalar — "Rah Wilfy" (Badria Anwar, Irak, y. 1928; kamu malı,
#    Wikimedia Commons). song.wav: 48 kHz mono, ffmpeg ile hazırlanır (bkz. globe-render.cjs başlığı).
#    0,6 sn'de parazitten belirir → kart boyunca net → küre sahnesinde geri plana çekilir → cevapta (12,8) söner.
SONG = sys.argv[3] if len(sys.argv) > 3 else os.path.join(out, 'song.wav')
SEEK = float(sys.argv[4]) if len(sys.argv) > 4 else 0.0
with wave.open(SONG) as w: song = np.frombuffer(w.readframes(w.getnframes()), '<i2').astype(float) / 32768
song = song[int(SEEK * SR):]; T0, T1 = 0.6, 13.8; n = int((T1 - T0) * SR); song = np.pad(song, (0, max(0, n - len(song))))[:n]
x = np.arange(n) / SR; t = x + T0
song = lp(song - lp(song, 320), 3400)                       # AM radyo bandı
song = np.tanh(song / (np.max(np.abs(song)) + 1e-9) * 2.2)   # hafif doygunluk
nz = rng.standard_normal(n); static = lp(nz, 3600) - lp(nz, 700)
tune = np.clip((t - 0.6) / 1.4, 0, 1)                        # istasyon bulunuyor: parazit → şarkı
lvl = np.interp(t, [0.6, 2.0, 6.8, 8.4, 12.2, 12.8, 13.8], [0, 1, 1, 0.42, 0.42, 0.18, 0])
fade_st = 1 - 0.85 * tune
add((song * tune * (0.96 + 0.04 * np.sin(t * 2.1)) + static * 0.5 * fade_st) * lvl, T0, gain=0.62)
# 2) Küre girişi: yükselen fısıltı (4,4 sn) + alçak pad (küre sahnesi boyunca)
n = int(2.2 * SR); x = np.arange(n) / SR; nz = rng.standard_normal(n)
add((lp(nz, 200 + 4000 * (x / 2.2) ** 2) - lp(nz, 150)) * (x / 2.2) ** 1.4 * np.clip((2.2 - x) / 0.5, 0, 1), 4.2, gain=0.3)
n = int(14.8 * SR); x = np.arange(n) / SR; pad = np.zeros(n)
for k, f in enumerate([110.0, 164.81, 220.0, 277.18]):
    for det in (-0.15, 0.15): pad += np.sin(2 * np.pi * (f + det) * x + k)
pad *= (0.8 + 0.2 * np.sin(2 * np.pi * 0.18 * x)) * np.minimum(1, x / 1.5) * np.clip((14.8 - x) / 1.4, 0, 1)
add(lp(pad / 8, 1500), 4.6, gain=0.5)
# 3) İstasyon noktaları yanarken parıltı (5,8 – 7,0)
for k in range(12): add(tone(1760 * 2 ** ((k % 5) / 12 * 2), 0.3, dec=0.08, h=0), 5.8 + k * 0.09, pan=-0.6 + 0.1 * k, gain=0.05)
# 4) Dokunuşlar: iğne "plop" (Oyuncu 1 solda, Oyuncu 2 sağda)
def plop(at, pan, f0):
    n = int(0.18 * SR); x = np.arange(n) / SR; f = f0 * np.exp(-x * 5)
    add(np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, 0.002, 0.05), at, pan, 0.6)
plop(8.6, -0.35, 640); plop(10.4, 0.35, 540)
# 5) Cevap: "?" (12,0) kısa iki tık; açılış (12,8) parlak çan + yaylar için fısıltı
for k in range(2): add(tone(1320, 0.1, dec=0.03, h=0), 12.0 + k * 0.16, gain=0.15)
add(tone(987.77, 1.2, dec=0.45) + 0.6 * tone(1479.98, 1.2, dec=0.4), 12.8, gain=0.25)
# 6) Skor sayacı (14,3 – 15,1): hızlanan tıklar
tt = 14.3
for k in range(16): add(tone(2200, 0.03, a=0.001, dec=0.008, h=0), tt, gain=0.08); tt += 0.05 + 0.02 * (k / 16)
# 7) Kazanan (16,0): yükselen arpej + parıltı
for k, f in enumerate([523.25, 659.25, 783.99, 1046.5, 1318.5]): add(tone(f, 0.9, dec=0.35), 16.0 + k * 0.08, pan=-0.4, gain=0.22)
for k in range(10): add(tone(2637 + 200 * (k % 3), 0.25, dec=0.07, h=0), 16.3 + k * 0.07, pan=-0.6 + 0.12 * k, gain=0.05)
# 8) Kapanış: kelimeler (19,8) için yumuşak darbe; logo (23,4) açılan akor
n = int(0.7 * SR); x = np.arange(n) / SR; add(np.sin(2 * np.pi * np.cumsum(60 * np.exp(-x * 2) + 42) / SR) * env(n, 0.003, 0.25), 19.7, gain=0.45)
n = int(4.6 * SR); x = np.arange(n) / SR; s = np.zeros(n)
for f in (130.81, 196.0, 261.63, 329.63, 493.88, 587.33): s += np.sin(2 * np.pi * f * x) + 0.2 * np.sin(4 * np.pi * f * x)
add(lp(s / 6 * np.minimum(1, x / 0.4) * np.clip((4.6 - x) / 1.6, 0, 1), 3000), 23.4, gain=0.4)
mix = np.stack([L, R], 1); mix = np.tanh(mix / max(np.max(np.abs(mix)), 1e-6) * 1.4) * 0.85
fn = int(0.006 * SR); mix[:fn] *= np.linspace(0, 1, fn)[:, None]; mix[-fn:] *= np.linspace(1, 0, fn)[:, None]
p = os.path.join(out, f'audio-{lang}.wav')
with wave.open(p, 'wb') as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype('<i2').tobytes())
print('yazıldı', p)
