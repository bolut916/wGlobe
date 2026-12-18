#!/usr/bin/env python3
"""App Store önizleme videosu · ses (sentetik; tek gerçek kayıt NASA'nın Satürn radyosu, uygulamanın kendi dosyası).
  python3 scripts/magaza-v2/preview-audio.py <çıktı.wav>
Sahne zamanları preview-compose.cjs ile aynı (SC). Katmanlar:
  · sıcak pad: dört akor (Dm9 → B♭maj7 → F → C/E → Dm9 → Gsus → Fadd9), yavaş atak, sahne geçişinde akor değişir
  · nabız: 100 BPM yumuşak davul + hafif tıkırtı (enerji; ilk sahnede yükselir)
  · geçiş hışırtısı: her kesmeye 0,5 sn kala yükselen süzgeçli gürültü
  · radyo ayar paraziti: şehir çalarken (sahne 2, +1,33 sn) kısa cızırtı + ıslık
  · Satürn'ün kutup ışıklarının radyosu (Cassini/RPWS, NASA/JPL/Univ. of Iowa): sahne 5'te, pad bastırılır
  · kapanış: açılan Fadd9 + üç notalı arpej
"""
import sys, subprocess, wave, pathlib
import numpy as np
ROOT = pathlib.Path(__file__).resolve().parents[2]
SR = 44100
SC = [4.6, 5.0, 3.6, 4.3, 5.0, 2.6]; ENDLEN = 2.2
T0 = np.cumsum([0] + SC)[:-1]; DUR = sum(SC) + ENDLEN
N = int(SR * DUR); t = np.arange(N) / SR
L = np.zeros(N); R = np.zeros(N)
rng = np.random.default_rng(11)

def add(sig, at, pan=0.0, gain=1.0):
    i = int(at * SR); j = min(N, i + len(sig))
    if i >= N or j <= i: return
    s = sig[: j - i] * gain
    L[i:j] += s * np.sqrt(0.5 * (1 - pan)); R[i:j] += s * np.sqrt(0.5 * (1 + pan))

def hz(n): return 440.0 * 2 ** ((n - 69) / 12)
def env_adsr(n, a, r):
    x = np.arange(n) / SR; e = np.minimum(1, x / a); tail = np.clip((n / SR - x) / r, 0, 1); return e * tail
def onepole(x, fc):   # vektörel tek kutuplu alçak geçiren (sabit fc), lfilter yerine
    a = np.exp(-2 * np.pi * fc / SR)
    from itertools import accumulate
    return np.array(list(accumulate(x * (1 - a), lambda acc, v: acc * a + v)))

# ── pad ──
CH = [[50, 57, 60, 64, 65], [46, 53, 57, 62, 65], [41, 48, 57, 60, 64], [40, 48, 55, 60, 67], [50, 57, 62, 64, 65], [43, 50, 55, 60, 62], [41, 48, 55, 57, 67]]
starts = list(T0) + [DUR - ENDLEN]
for k, notes in enumerate(CH):
    a0 = starts[k] - (0.25 if k else 0); a1 = (starts[k + 1] if k + 1 < len(starts) else DUR) + 0.35
    n = int((min(DUR, a1) - a0) * SR); x = np.arange(n) / SR
    sig = np.zeros(n)
    for j, m in enumerate(notes):
        f = hz(m)
        for det in (-0.12, 0.0, 0.11):
            sig += np.sin(2 * np.pi * f * (1 + det / 100) * x + j) * (0.9 if m < 52 else 0.5)
            sig += 0.18 * np.sin(2 * np.pi * 2 * f * (1 + det / 100) * x)
    sig *= env_adsr(n, 0.6 if k else 1.2, 0.5) * (1 + 0.08 * np.sin(2 * np.pi * 0.25 * x))
    g = 0.022 if k != 6 else 0.03
    add(sig, a0, pan=-0.15 if k % 2 else 0.15, gain=g)

# Satürn sahnesinde pad bastırılır (ducking)
duck = np.ones(N); s5 = T0[4]
duck *= 1 - 0.65 * np.clip((t - (s5 + 0.6)) / 0.6, 0, 1) * np.clip((s5 + SC[4] + 0.2 - t) / 0.5, 0, 1)

# ── nabız: 100 BPM ──
beat = 60 / 100
def kick():
    n = int(0.35 * SR); x = np.arange(n) / SR; f = 46 + 70 * np.exp(-x * 28)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-x * 9)
def tick():
    n = int(0.06 * SR); w = rng.standard_normal(n); w = w - onepole(w, 6000); return w * np.exp(-np.arange(n) / SR * 70)
pulse_end = T0[5] + 0.3
bt = 0.0; i = 0
while bt < pulse_end:
    rise = min(1, 0.35 + bt / 3.5)
    if not (T0[4] + 0.4 < bt < T0[4] + SC[4] - 0.3):       # Satürn'de nabız susar
        add(kick(), bt, gain=0.34 * rise)
        add(tick(), bt + beat / 2, pan=0.3, gain=0.05 * rise)
    bt += beat; i += 1

# ── geçiş hışırtısı ──
for c in list(T0[1:]) + [DUR - ENDLEN]:
    n = int(0.7 * SR); x = np.arange(n) / SR; w = rng.standard_normal(n)
    sw = onepole(w, 900) + 0.5 * onepole(w, 3000) - onepole(w, 300)
    e = (x / 0.55) ** 2 * (x < 0.55) + np.exp(-(x - 0.55) * 14) * (x >= 0.55)
    add(sw * e, c - 0.55, pan=0.0, gain=0.09)

# ── radyo ayar paraziti (şehir) ──
c2 = T0[1] + 1.33; n = int(0.9 * SR); x = np.arange(n) / SR; w = rng.standard_normal(n)
st = (onepole(w, 3500) - onepole(w, 700)) * (0.6 + 0.4 * np.sin(2 * np.pi * 13 * x))
wh = np.sin(2 * np.pi * np.cumsum(1800 - 1300 * x / 0.9) / SR) * 0.25
add((st + wh) * np.exp(-x * 3.2) * np.minimum(1, x / 0.03), c2, gain=0.16)

# ── NASA: Satürn'ün kutup ışıklarının radyosu ──
mp3 = ROOT / 'prototype' / 'sounds' / 'sat-radio.mp3'
raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-ss', '6', '-t', '6', '-i', str(mp3), '-f', 's16le', '-ac', '2', '-ar', str(SR), '-'], capture_output=True, check=True).stdout
sat = np.frombuffer(raw, np.int16).reshape(-1, 2).astype(np.float64) / 32768
sat /= max(1e-6, np.abs(sat).max())
ns = len(sat); x = np.arange(ns) / SR; e = np.minimum(1, x / 0.5) * np.clip((SC[4] + 0.1 - x) / 0.6, 0, 1)
a = int((s5 + 0.5) * SR); j = min(N, a + ns)
L[a:j] += sat[: j - a, 0] * e[: j - a] * 0.6; R[a:j] += sat[: j - a, 1] * e[: j - a] * 0.6

# ── kapanış arpeji ──
ce = DUR - ENDLEN + 0.1
for k, m in enumerate([77, 81, 84, 89]):
    n = int(1.6 * SR); x = np.arange(n) / SR; f = hz(m)
    s = (np.sin(2 * np.pi * f * x) + 0.3 * np.sin(2 * np.pi * 2 * f * x) + 0.1 * np.sin(2 * np.pi * 3 * f * x)) * np.exp(-x * 2.6) * np.minimum(1, x / 0.005)
    add(s, ce + k * 0.11, pan=-0.3 + 0.2 * k, gain=0.06)

# ── toplam: ducking, yumuşak sınırlayıcı, giriş/çıkış ──
L *= duck; R *= duck
fade = np.minimum(1, t / 0.15) * np.clip((DUR - t) / 0.6, 0, 1)
mix = np.stack([L, R], 1) * fade[:, None]
mix = np.tanh(mix * 1.6) / np.tanh(1.6)
mix *= 0.89 / max(1e-6, np.abs(mix).max())
out = sys.argv[1] if len(sys.argv) > 1 else 'preview.wav'
with wave.open(out, 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype(np.int16).tobytes())
print('yazıldı', out, f'{DUR:.2f} sn')
