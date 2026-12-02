# Oyna tanıtım videosu · ses (tamamı sentetik; telifli yayın yok). Olay anları kayıt günlüklerinden (log.json) okunur.
#   python3 scripts/oyna-video/audio.py <kareler klasörü> <tr|en>   →  <klasör>/audio-<dil>.wav (48 kHz stereo)
# Katmanlar: radyo ayarlama paraziti (açılış) · alçak pad (gerilim, nefes alan) · saniye tıkı (dinleme) · iğne "plop" ·
# açılışta yükselen fısıltı + üç notalı arpej (puan) · kesmede alçak darbe · 3-2-1 bip · kapanışta açılan akor.
import json, sys, os, numpy as np, wave
src, lang = sys.argv[1], sys.argv[2]
SR, DUR, FPS, OFF1, OFF2, CUT, END = 48000, 22.0, 30, 0.2, 0.4, 12.0, 18.6
N = int(SR * DUR); L = np.zeros(N); R = np.zeros(N); t = np.arange(N) / SR
rng = np.random.default_rng(7)
def add(sig, at, pan=0.0, gain=1.0):
    i = int(at * SR); j = min(N, i + len(sig))
    if i >= N or j <= i: return
    s = sig[: j - i] * gain
    L[i:j] += s * np.sqrt(0.5 * (1 - pan)); R[i:j] += s * np.sqrt(0.5 * (1 + pan))
def env(n, a, d):  # atak / sönüm (s)
    x = np.arange(n) / SR; return np.minimum(1, x / max(a, 1e-4)) * np.exp(-x / max(d, 1e-4))
def lowpass(x, fc):   # tek kutuplu alçak geçiren; fc sabit ya da örnek başına dizi
    a = np.exp(-2 * np.pi * np.broadcast_to(np.asarray(fc, float), x.shape) / SR); y = np.zeros_like(x); acc = 0.0
    for k in range(len(x)): acc = (1 - a[k]) * x[k] + a[k] * acc; y[k] = acc
    return y
log1 = json.load(open(os.path.join(src, f'{lang}-seg1', 'log.json'))); log2 = json.load(open(os.path.join(src, f'{lang}-seg2', 'log.json')))
v1 = lambda f: f / FPS - OFF1; v2 = lambda f: f / FPS - OFF2 + CUT
pin_f = next((f for f, e in enumerate(log1) if e['pin']), None)
km_f = next((f for f, e in enumerate(log1) if e['km'] not in ('', '0')), None)
live_f = next((f for f, e in enumerate(log1) if e['st'] and ('Canlı' in e['st'] or 'Live' in e['st'])), 30)
counts = [(f, e['c']) for f, e in enumerate(log2) if e['c'] and (f == 0 or log2[f - 1]['c'] != e['c'])]
print('olaylar', {'pin': pin_f and round(v1(pin_f), 2), 'km': km_f and round(v1(km_f), 2), 'live': round(v1(live_f), 2), 'sayım': [(round(v2(f), 2), c) for f, c in counts]})

# 1) Açılış: radyo ayarlama paraziti 0–1,1 sn (bant geçiren gürültü + kayan ıslık), dinleme başlayınca kapanır
n = int(1.3 * SR); noise = rng.standard_normal(n); x = np.arange(n) / SR
whistle = 0.25 * np.sin(2 * np.pi * np.cumsum(900 + 1400 * np.sin(x * 3.1)) / SR)
st = (lowpass(noise, 3500) - lowpass(noise, 600)) * 0.9 + whistle
add(st * np.minimum(1, x / 0.05) * np.clip((1.3 - x) / 0.4, 0, 1), 0.0, gain=0.22)
# 2) Pad: A minör (A2 E3 C4) yavaş açılır, dinleme ve açılış boyunca nefes alır, kesmede ve kapanışta yön değiştirir
def pad(freqs, at, dur, gain):
    n = int(dur * SR); x = np.arange(n) / SR; s = np.zeros(n)
    for k, f in enumerate(freqs):
        for det in (-0.12, 0.12): s += np.sin(2 * np.pi * (f + det) * x + k)
    s *= (0.75 + 0.25 * np.sin(2 * np.pi * 0.22 * x)) * np.minimum(1, x / 1.2) * np.clip((dur - x) / 1.0, 0, 1)
    add(lowpass(s / len(freqs), 1800), at, gain=gain)
pad([110.0, 164.81, 261.63], 0.4, CUT - 0.2, 0.10)
pad([98.0, 146.83, 233.08], CUT - 0.1, END - CUT + 0.4, 0.11)
# 3) Saniye tıkı: dinleme başladıktan iğneye kadar (sol-sağ hafif salınım), 1,2 kHz kısa vuruş
tick = np.sin(2 * np.pi * 1200 * np.arange(int(0.05 * SR)) / SR) * env(int(0.05 * SR), 0.001, 0.012)
t0 = v1(live_f) + 0.1; end_tick = v1(pin_f) if pin_f else 5.0; k = 0
while t0 + k < end_tick: add(tick, t0 + k, pan=0.25 if k % 2 else -0.25, gain=0.16); k += 1
# 4) İğne: 620 → 280 Hz düşen "plop"
if pin_f:
    n = int(0.16 * SR); x = np.arange(n) / SR; f = 620 * np.exp(-x * 5.5)
    add(np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, 0.002, 0.05), v1(pin_f), gain=0.5)
# 5) Açılış: mesafe saymadan 0,9 sn önce yükselen fısıltı (kamera + yay), sonra puan arpeji (E5 A5 C#6)
if km_f:
    n = int(1.0 * SR); x = np.arange(n) / SR; nz = rng.standard_normal(n)
    sw = (lowpass(nz, 300 + 5000 * (x / 1.0) ** 2) - lowpass(nz, 200)) * (x / 1.0) ** 1.5 * np.clip((1.0 - x) / 0.15, 0, 1)
    add(sw, v1(km_f) - 0.95, gain=0.28)
    for j, fq in enumerate([659.25, 880.0, 1108.73]):
        m = int(0.6 * SR); y = np.arange(m) / SR
        add((np.sin(2 * np.pi * fq * y) + 0.3 * np.sin(4 * np.pi * fq * y)) * env(m, 0.004, 0.18), v1(km_f) + 0.55 + j * 0.09, pan=-0.3 + 0.3 * j, gain=0.2)
# 6) Kesme: alçak darbe (55 Hz, 0,5 sn)
n = int(0.6 * SR); x = np.arange(n) / SR
add(np.sin(2 * np.pi * np.cumsum(70 * np.exp(-x * 3) + 45) / SR) * env(n, 0.003, 0.18), CUT - 0.05, gain=0.55)
# 7) 3-2-1: 880 Hz bip, son sayı (1) ardından 1320 Hz "başla"
for f, c in counts:
    m = int(0.14 * SR); y = np.arange(m) / SR
    add(np.sin(2 * np.pi * 880 * y) * env(m, 0.003, 0.05), v2(f), gain=0.24)
if counts:
    m = int(0.35 * SR); y = np.arange(m) / SR
    add(np.sin(2 * np.pi * 1320 * y) * env(m, 0.003, 0.12), v2(counts[-1][0]) + 1.0, gain=0.24)
# 8) Kapanış: açılan akor (C maj9) + parıltı
n = int((DUR - END) * SR); x = np.arange(n) / SR; s = np.zeros(n)
for f in (130.81, 196.0, 261.63, 329.63, 493.88, 587.33): s += np.sin(2 * np.pi * f * x) + 0.2 * np.sin(4 * np.pi * f * x)
s *= np.minimum(1, x / 0.35) * np.clip((DUR - END - x) / 1.2, 0, 1)
add(lowpass(s / 6, 3000), END, gain=0.28)
for j in range(6):
    m = int(0.5 * SR); y = np.arange(m) / SR
    add(np.sin(2 * np.pi * (1567.98 * 2 ** (j / 12 * 2)) * y) * env(m, 0.002, 0.15), END + 0.4 + j * 0.07, pan=-0.5 + 0.2 * j, gain=0.06)
# Son: yumuşak sınırlayıcı + 6 ms giriş/çıkış
mix = np.stack([L, R], 1); peak = np.max(np.abs(mix)); mix = np.tanh(mix / max(peak, 1e-6) * 1.4) * 0.85
fade = np.ones(N); fn = int(0.006 * SR); fade[:fn] = np.linspace(0, 1, fn); fade[-fn:] = np.linspace(1, 0, fn); mix *= fade[:, None]
out = os.path.join(src, f'audio-{lang}.wav')
with wave.open(out, 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype('<i2').tobytes())
print('yazıldı', out)
