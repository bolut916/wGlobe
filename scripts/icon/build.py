#!/usr/bin/env python3
"""Uygulama simgesi (v2): turuncu kulaklık takmış Dünya, elektrik mavisi zemin (bold.py → icon_c).
Çalıştır: python3 scripts/icon/build.py
  → assets/images/{icon,adaptive-icon,splash,favicon}.png, docs/magaza/simge-512.png,
    prototype/{favicon,icon-192,icon-512,apple-touch-icon}.png
"""
import pathlib, sys
from PIL import Image, ImageDraw, ImageFilter
HERE = pathlib.Path(__file__).resolve().parent; ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
import bold
A = ROOT / 'assets' / 'images'; W = ROOT / 'prototype'
big = bold.icon_c().convert('RGB')                                           # 2048
icon = big.resize((1024, 1024), Image.LANCZOS)
icon.save(A / 'icon.png', optimize=True)                                    # iOS: 1024, şeffaflık yok
# Android uyarlanabilir simge: içerik iç %66'lık güvenli alana sığar, zemin tüm katmanı doldurur
bg = bold.icon_c(bg_only=True).convert('RGB').resize((1024, 1024), Image.LANCZOS)
k = 0.70; inner = big.resize((int(1024 * k), int(1024 * k)), Image.LANCZOS)
m = Image.new('L', inner.size, 0); e = inner.size[0] * 0.08; ImageDraw.Draw(m).ellipse((e, e, inner.size[0] - e, inner.size[1] - e), fill=255)
m = m.filter(ImageFilter.GaussianBlur(inner.size[0] * 0.04))
ad = bg.copy(); off = (1024 - inner.size[0]) // 2; ad.paste(inner, (off, off), m); ad.save(A / 'adaptive-icon.png', optimize=True)
icon.resize((64, 64), Image.LANCZOS).save(A / 'favicon.png', optimize=True)
icon.resize((512, 512), Image.LANCZOS).save(ROOT / 'docs' / 'magaza' / 'simge-512.png', optimize=True)
sp = icon.resize((600, 600), Image.LANCZOS).convert('RGBA'); m = Image.new('L', (600, 600), 0)
ImageDraw.Draw(m).rounded_rectangle((0, 0, 599, 599), radius=135, fill=255); sp.putalpha(m); sp.save(A / 'splash.png', optimize=True)
# web sitesi (wglobe.app) simgeleri
for name, s in (('favicon.png', 32), ('icon-192.png', 192), ('icon-512.png', 512), ('apple-touch-icon.png', 180)):
    icon.resize((s, s), Image.LANCZOS).save(W / name, optimize=True)
print('simgeler yazıldı')
