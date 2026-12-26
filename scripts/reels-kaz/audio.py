# "Evinin altını kazsan" · ses: konuşma + tamamı sentetik efektler.  python3 audio.py <çalışma klasörü>
import sys, json, os, wave, numpy as np
from scipy.signal import butter, sosfilt, fftconvolve
W = sys.argv[1]; P = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'plan.json'))); SR = 44100
N = int(P['dur'] * SR); t = np.arange(N) / SR; rng = np.random.default_rng(3); fx = np.zeros((N, 2)); vo = np.zeros(N)
def bp(x, lo, hi): return sosfilt(butter(2, [lo, hi], 'band', fs=SR, output='sos'), x)
def lp(x, f): return sosfilt(butter(2, f, 'low', fs=SR, output='sos'), x)
def nz(d): return rng.standard_normal(int(d * SR))
def add(s, at, g=1., pan=0.):
    i = int(at * SR); s = s[:max(0, N - i)]; fx[i:i + len(s), 0] += s * g * np.sqrt((1 - pan) / 2); fx[i:i + len(s), 1] += s * g * np.sqrt((1 + pan) / 2)
def x(d): return np.arange(int(d * SR)) / SR
def norm(s): return s / (abs(s).max() + 1e-9)
def boom(at, g, f0=95, f1=32, d=1.4): q = x(d); add(np.sin(2 * np.pi * np.cumsum(f1 + (f0 - f1) * np.exp(-q * 9)) / SR) * np.exp(-q * 3.2) * np.minimum(1, q / .004), at, g)
def crack(at, g): q = x(.35); s = norm(bp(nz(.35), 500, 6000)) * np.exp(-q * 45) + .6 * norm(bp(nz(.35), 120, 500)) * np.exp(-q * 18); add(s, at, g, rng.uniform(-.6, .6))
# Zemin: ilk karede çatırdama, giderek sıklaşan kırıklar
for at, g in [(0, .75), (.12, .4), (.8, .3), (1.35, .35), (1.8, .4), (2.2, .4), (2.6, .45), (2.95, .45), (3.2, .5), (3.38, .55), (3.52, .6)]: crack(at, g)
boom(0, .55); boom(3.72, 1.0); [crack(3.72 + k * .05, .5) for k in range(5)]
# Düşüş rüzgârı + gürleme: hız eğrisi sese bağlı; merkezde çekilir
sp = np.interp(t, [0, 3.7, 4.0, 6.8, 9.2, 10.1, 11.6, 12.0, 13.2, 13.4, 13.5], [0, 0, .6, .85, 1, .08, .08, .7, 1.15, 1.1, 0])
wnd = norm(bp(nz(P['dur']), 300, 2600)) * .55 + norm(bp(nz(P['dur']), 90, 400)) * .6; n2 = np.roll(wnd, 4000)
fx[:, 0] += wnd[:N] * sp * .34; fx[:, 1] += n2[:N] * sp * .34
heat = np.interp(t, [4.6, 8.4, 10, 11.7, 12.6], [0, 1, .5, .5, 0]); fl = norm(lp(nz(P['dur']), 110))[:N]; fx += (fl * heat * .5)[:, None]
# Gerilim: yükselen alçak tel + kalp atışı
dr = np.zeros(N); f = np.interp(t, [0, 3.7, 9.8, 10.1], [55, 58.3, 82.4, 82.4]); ph = 2 * np.pi * np.cumsum(f) / SR
for k, a in [(1, 1), (2, .5), (3, .3), (4, .14), (6.02, .08)]: dr += a * np.sin(ph * k + k)
fx += (dr * np.interp(t, [0, .3, 3.5, 3.7, 4.2, 9.9, 10.1], [0, .1, .16, .05, .13, .2, 0]))[:, None]
b = 4.2
while b < 9.9: boom(b, .34, 120, 45, .35); b += np.interp(b, [4.2, 9.9], [.62, .34])
# Merkez: neredeyse sessizlik, cam gibi uğultu, iki kalp atışı
q = x(2.4); add(sum(np.sin(2 * np.pi * fr * q + i) * (.6 + .4 * np.sin(2 * np.pi * (.4 + .13 * i) * q)) for i, fr in enumerate([329.6, 493.9, 659.3, 987.8])) * np.minimum(1, q / .3) * np.clip((2.4 - q) / .8, 0, 1), 9.95, .045)
boom(10.05, .5, 70, 36, 1.2); boom(11.0, .4, 70, 36, 1.0)
# Çıkış: yükseliş → su
q = x(1.75); add(norm(bp(nz(1.75), 700, 7000)) * (q / 1.75) ** 2.6, 11.65, .5); add(np.sin(2 * np.pi * np.cumsum(90 * 2 ** (q * 2.1)) / SR) * (q / 1.75) ** 2, 11.65, .13)
boom(13.4, .9, 80, 38, 1.2); q = x(1.9); add(norm(bp(nz(1.9), 250, 8000)) * np.exp(-q * 3) * np.minimum(1, q / .01), 13.4, .65, -.2); add(norm(bp(nz(1.9), 900, 5000)) * np.exp(-q * 2.2) * np.minimum(1, q / .08), 13.45, .35, .3)
for k in range(16): q = x(.09); fr = rng.uniform(500, 1500); add(np.sin(2 * np.pi * (fr * q + fr * 3 * q * q)) * np.exp(-q * 45), 13.7 + k * .075 + rng.uniform(0, .04), .09, rng.uniform(-.8, .8))
sea = norm(lp(bp(nz(P['dur']), 200, 1800), 1500))[:N] * np.interp(t, [13.4, 13.8, 15.1, 15.5], [0, .16, .16, 0]); fx += sea[:, None]
# Uygulama ekranı: geçiş + merak uyandıran küçük motif (120 BPM)
q = x(.4); add(norm(bp(nz(.4), 800, 5000)) * np.sin(np.pi * q / .4) ** 2, 15.05, .28); boom(15.25, .5, 110, 50, .4)
for k, fr in enumerate([440, 659.3, 587.3, 880, 440, 659.3, 587.3, 987.8, 440, 659.3, 587.3, 880, 1318.5]):
    q = x(.6); add((np.sin(2 * np.pi * fr * q) + .25 * np.sin(4 * np.pi * fr * q)) * np.exp(-q * 8) * np.minimum(1, q / .003), 15.25 + k * .25, .085, (-1) ** k * .35)
for k in range(8): boom(15.25 + k * .5, .3, 110, 48, .25)
ir = rng.standard_normal((int(1.3 * SR), 2)) * np.exp(-x(1.3) * 4.5)[:, None]; wet = np.stack([fftconvolve(fx[:, c], ir[:, c])[:N] for c in (0, 1)], 1); fx += wet / (abs(wet).max() + 1e-9) * .16
for i, at in enumerate(P['at']):
    with wave.open(f'{W}/M1-{i}.wav') as w: v = np.frombuffer(w.readframes(w.getnframes()), '<i2') / 32768
    v = v / np.sqrt(np.mean(v[abs(v) > .02] ** 2)) * .17; j = int(at * SR); v = v[:N - j]; vo[j:j + len(v)] += v
vo = sosfilt(butter(2, 75, 'high', fs=SR, output='sos'), vo); vo = np.tanh(vo * 1.5) / 1.5
env = lp(np.convolve(abs(vo), np.ones(2205) / 2205, 'same'), 6); duck = 1 - .68 * np.clip(env / .05, 0, 1)
mix = np.tanh(fx * 1.05) * .55 * duck[:, None] + vo[:, None] * 1.25
f = int(.05 * SR); mix[-f:] *= np.linspace(1, 0, f)[:, None]; mix = mix / abs(mix).max() * .9
with wave.open(f'{W}/mix.wav', 'wb') as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype('<i2').tobytes())
v = vo * 1.25; m = v != 0; act = env > .02; print('konuşma/efekt oranı (dB):', round(20 * np.log10(np.sqrt(np.mean(v[act] ** 2)) / np.sqrt(np.mean((np.tanh(fx[act] * 1.05) * .55 * duck[act, None]) ** 2))), 1))
