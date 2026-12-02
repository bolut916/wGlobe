# Karttaki dalga çubukları için şarkının gerçek spektrumu: 30 fps, 34 bant (320–3400 Hz, logaritmik), 0..1
#   python3 scripts/oyna-video/song-env.py <çıkış klasörü> [başlangıç sn]   →  env.json  (globe-audio.py ile aynı SEEK)
import sys, os, json, wave, numpy as np
out = sys.argv[1]; SEEK = float(sys.argv[2]) if len(sys.argv) > 2 else 0.0
SR, FPS, NB, T0, T1 = 48000, 30, 34, 0.6, 7.8
with wave.open(os.path.join(out, 'song.wav')) as w: x = np.frombuffer(w.readframes(w.getnframes()), '<i2').astype(float) / 32768
x = x[int(SEEK * SR):]; edges = np.geomspace(320, 3400, NB + 1); win = np.hanning(4096); fq = np.fft.rfftfreq(4096, 1 / SR)
frames, prev = [], np.zeros(NB)
for f in range(int((T1 - T0) * FPS)):
    t = T0 + f / FPS; i = int((t - T0) * SR); seg = x[i:i + 4096]
    seg = np.pad(seg, (0, 4096 - len(seg))) * win; sp = np.abs(np.fft.rfft(seg))
    b = np.array([sp[(fq >= edges[k]) & (fq < edges[k + 1])].mean() for k in range(NB)])
    b = np.log1p(b * 40); prev = np.where(b > prev, b, prev * 0.8 + b * 0.2); frames.append(prev.copy())
a = np.array(frames); lo, hi = np.percentile(a, 15, axis=0), np.percentile(a, 99, axis=0)
a = np.clip((a - lo) / (hi - lo + 1e-9), 0, 1) ** 1.3   # bant başına normalize: çubuklar sesle gerçekten dalgalansın
tt = T0 + np.arange(len(a)) / FPS; a *= np.clip((tt - 0.6) / 1.4, 0, 1)[:, None]   # parazitten şarkıya geçiş (globe-audio.py ile aynı)
json.dump(np.round(np.clip(a, 0, 1), 3).tolist(), open(os.path.join(out, 'env.json'), 'w'), separators=(',', ':'))
print('yazıldı', len(a), 'kare')
