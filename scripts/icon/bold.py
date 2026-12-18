#!/usr/bin/env python3
"""Yeni simge adayları (v2): küçük boyutta da okunan, tek bir güçlü siluet.
  A 'yayin'   : ortada parlak küre + iki yana turuncu yayın dalgaları, elektrik mavisi zemin
  B 'oynat'   : küre + üstünde beyaz oynat üçgeni
  C 'kulaklik': turuncu kulaklık takmış Dünya (Düello'nun karakteri, yüzsüz)
Çalıştır: python3 scripts/icon/bold.py <çıktı-klasörü> [a b c]
"""
import math, sys, pathlib
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import render

S = 2048
ORANGE = (255, 138, 51); ORANGE_HI = (255, 196, 120); ORANGE_LO = (214, 78, 22)
WHITE = (255, 255, 255)

def bg(c_in='#3B6BFF', c_mid='#1A2FA8', c_out='#0A0E3A', cx=0.5, cy=0.42):
    y, x = np.mgrid[0:S, 0:S].astype(np.float32) / S
    d = np.sqrt((x - cx) ** 2 + (y - cy) ** 2) / 0.78
    a, m, o = render.hexc(c_in), render.hexc(c_mid), render.hexc(c_out)
    t = np.clip(d, 0, 1)[..., None]
    col = np.where(t < 0.5, a + (m - a) * (t / 0.5), m + (o - m) * ((t - 0.5) / 0.5))
    return Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8)).convert('RGBA')

def globe(R, cx, cy, lon0=20, lat0=18, light=(-0.45, 0.55, 0.7), lights=1.6):
    render.LIGHT = list(light); render.LIGHTS = lights
    return render.render(S=S, R=R, lon0=lon0, lat0=lat0, rings=False, bg=False, cx=cx, cy=cy, halo=True)

def glow_layer(shape_fn, blur, color, alpha):
    L = Image.new('RGBA', (S, S)); shape_fn(ImageDraw.Draw(L), color + (alpha,))
    return L.filter(ImageFilter.GaussianBlur(blur))

def comp(*layers):
    out = layers[0]
    for l in layers[1:]: out = Image.alpha_composite(out, l)
    return out

def arcs(d, cx, cy, radii, side_deg, span, width, colors):
    for r, col in zip(radii, colors):
        for base in side_deg:
            d.arc((cx - r, cy - r, cx + r, cy + r), base - span, base + span, fill=col, width=width)

def icon_a():
    B = bg()
    cx, cy, R = 0.5, 0.5, 0.30
    g = globe(R, cx, cy, lon0=15, lat0=22)
    px, py = cx * S, cy * S
    radii = [R * S * 1.30, R * S * 1.58]
    def waves(d, col):
        arcs(d, px, py, radii, (0, 180), 34, int(S * 0.045), [col, col[:3] + (int(col[3] * 0.6),)])
    W = Image.new('RGBA', (S, S)); dw = ImageDraw.Draw(W)
    arcs(dw, px, py, radii, (0, 180), 34, int(S * 0.045), [ORANGE + (255,), ORANGE + (150,)])
    # dalga uçlarını yuvarlat
    for r, a in zip(radii, (255, 150)):
        for base in (0, 180):
            for s in (-34, 34):
                ang = math.radians(base + s); x, y = px + r * math.cos(ang), py + r * math.sin(ang); w = S * 0.0225
                dw.ellipse((x - w, y - w, x + w, y + w), fill=ORANGE + (a,))
    wg = W.filter(ImageFilter.GaussianBlur(S * 0.03))
    return comp(B, wg, wg, W, g)

def icon_b():
    B = bg('#4A7BFF', '#1C2FB0', '#090C36')
    cx, cy, R = 0.5, 0.5, 0.40
    g = globe(R, cx, cy, lon0=10, lat0=20, light=(-0.6, 0.5, 0.62), lights=1.9)
    # koyu cam disk + oynat üçgeni
    px, py = cx * S, cy * S; r = S * 0.17
    tri = [(px - r * 0.42, py - r * 0.62), (px - r * 0.42, py + r * 0.62), (px + r * 0.68, py)]
    shadow = glow_layer(lambda d, c: d.polygon([(x + S * 0.01, y + S * 0.02) for x, y in tri], fill=c), S * 0.025, (0, 0, 30), 170)
    T = Image.new('RGBA', (S, S)); ImageDraw.Draw(T).polygon(tri, fill=WHITE + (255,))
    T = T.filter(ImageFilter.GaussianBlur(S * 0.004))
    halo = glow_layer(lambda d, c: d.polygon(tri, fill=c), S * 0.05, ORANGE, 220)
    return comp(B, g, halo, shadow, T)

def vgrad(top, bot, y0=0, y1=S):
    y = np.clip((np.arange(S, dtype=np.float32) - y0) / max(1, (y1 - y0)), 0, 1)[:, None, None]
    a, b = np.array(top, np.float32) / 255, np.array(bot, np.float32) / 255
    col = a + (b - a) * y
    return np.broadcast_to(col, (S, S, 3))

def painted(mask_fn, top, bot, y0, y1):
    M = Image.new('L', (S, S), 0); mask_fn(ImageDraw.Draw(M))
    col = Image.fromarray((vgrad(top, bot, y0, y1) * 255).astype(np.uint8)).convert('RGBA'); col.putalpha(M); return col, M

def icon_c(bg_only=False):
    # zemin: üstte parlak elektrik mavisi, altta lacivert; küre arkasında hafif ışıma
    y, x = np.mgrid[0:S, 0:S].astype(np.float32) / S
    top, bot = render.hexc('#4F86FF'), render.hexc('#0E1A7A')
    col = top + (bot - top) * np.clip(y * 1.05, 0, 1)[..., None]
    d = np.sqrt((x - 0.5) ** 2 + (y - 0.56) ** 2)
    col = col + render.hexc('#7FB2FF') * (np.clip(1 - d / 0.42, 0, 1) ** 2 * 0.35)[..., None]
    col = col * (1 - 0.28 * np.clip((d - 0.45) / 0.35, 0, 1) ** 1.5)[..., None]
    B = Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8)).convert('RGBA')
    if bg_only: return B
    cx, cy, R = 0.5, 0.56, 0.305
    g = globe(R, cx, cy, lon0=16, lat0=22, light=(-0.22, 0.38, 0.9), lights=1.3)
    px, py, r = cx * S, cy * S, R * S
    br = r * 1.20; bw = int(S * 0.066)
    cw, ch = S * 0.145, S * 0.275
    ey = py - r * 0.02
    def band(d):
        d.arc((px - br, py - br, px + br, py + br), 196, 344, fill=255, width=bw)
        for ang in (196, 344):
            a = math.radians(ang); xx, yy = px + (br - bw / 2) * math.cos(a), py + (br - bw / 2) * math.sin(a); w = bw / 2
            d.ellipse((xx - w, yy - w, xx + w, yy + w), fill=255)
        # bandı kulaklığa bağlayan kollar
        for sgn in (-1, 1):
            a = math.radians(196 if sgn < 0 else 344); xx = px + (br - bw / 2) * math.cos(a); yy = py + (br - bw / 2) * math.sin(a)
            ex = px + sgn * (r * 1.04)
            d.line(((xx, yy), (ex, ey - ch * 0.35)), fill=255, width=int(bw * 0.8))
    def cups(d):
        for sgn in (-1, 1):
            ex = px + sgn * (r * 1.04)
            d.rounded_rectangle((ex - cw / 2, ey - ch / 2, ex + cw / 2, ey + ch / 2), radius=cw * 0.48, fill=255)
    def cushions(d):
        for sgn in (-1, 1):
            ex = px + sgn * (r * 1.04) - sgn * cw * 0.30
            d.rounded_rectangle((ex - cw * 0.24, ey - ch * 0.43, ex + cw * 0.24, ey + ch * 0.43), radius=cw * 0.22, fill=255)
    top_y, bot_y = int(py - br - bw), int(ey + ch / 2)
    Lb, Mb = painted(band, (255, 182, 92), (255, 112, 38), top_y, bot_y)
    Lc, Mc = painted(cups, (255, 170, 80), (226, 84, 24), int(ey - ch / 2), int(ey + ch / 2))
    Lk, Mk = painted(cushions, (58, 30, 22), (24, 12, 10), int(ey - ch / 2), int(ey + ch / 2))
    allm = Image.new('L', (S, S)); allm.paste(255, mask=Mb); allm.paste(255, mask=Mc)
    shd = Image.new('RGBA', (S, S), (4, 8, 40, 0)); shd.putalpha(allm.filter(ImageFilter.GaussianBlur(S * 0.022)).point(lambda v: int(v * 0.6)))
    shd = shd.transform((S, S), Image.AFFINE, (1, 0, 0, 0, 1, -S * 0.012))
    glo = Image.new('RGBA', (S, S), ORANGE + (0,)); glo.putalpha(allm.filter(ImageFilter.GaussianBlur(S * 0.06)).point(lambda v: int(v * 0.45)))
    # parlak yansımalar (yumuşak)
    Hh = Image.new('RGBA', (S, S)); dh = ImageDraw.Draw(Hh)
    for sgn in (-1, 1):
        ex = px + sgn * (r * 1.04) + sgn * cw * 0.12
        dh.ellipse((ex - cw * 0.16, ey - ch * 0.42, ex + cw * 0.10, ey - ch * 0.14), fill=(255, 236, 205, 95))
    dh.arc((px - br + bw * 0.25, py - br + bw * 0.25, px + br - bw * 0.25, py + br - bw * 0.25), 236, 276, fill=(255, 236, 205, 90), width=int(bw * 0.26))
    Hh = Hh.filter(ImageFilter.GaussianBlur(S * 0.009))
    return comp(B, glo, g, shd, Lb, Lk, Lc, Hh)

if __name__ == '__main__':
    out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
    which = sys.argv[2:] or ['a', 'b', 'c']
    for k in which:
        im = {'a': icon_a, 'b': icon_b, 'c': icon_c}[k]().convert('RGB').resize((1024, 1024), Image.LANCZOS)
        im.save(out / f'icon-{k}.png'); print('ok', k)
