"""The link-preview image for https://ledsec.dev/bullet-shell/ : 1200x630, drawn with the game's own
sprite recipes (BootScene.ts): the white core, ember enemies, bolts, gems, a damage number.
Usage: python tools/og-card.py public/og.png [wordmark|plain]  (needs numpy and Pillow; Windows fonts)
"""
import math
import random
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

OUT = sys.argv[1]
MODE = sys.argv[2] if len(sys.argv) > 2 else 'wordmark'
SS = 2
W, H = 1200, 630
random.seed(7)


def hexrgb(h):
    return np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255], np.float32) / 255


def css(s):
    if s.startswith('#'):
        return (*hexrgb(int(s[1:], 16)), 1.0)
    p = s[s.index('(') + 1:s.rindex(')')].split(',')
    return (float(p[0]) / 255, float(p[1]) / 255, float(p[2]) / 255, float(p[3]) if len(p) > 3 else 1.0)


def interp(t, stops):
    out = np.zeros(t.shape + (4,), np.float32)
    cols = [css(c) for _, c in stops]
    for ch in range(4):
        out[..., ch] = np.interp(t, [p for p, _ in stops], [c[ch] for c in cols])
    return out


def over(dst, src):
    sa, da = src[..., 3:4], dst[..., 3:4]
    oa = sa + da * (1 - sa)
    rgb = (src[..., :3] * sa + dst[..., :3] * da * (1 - sa)) / np.maximum(oa, 1e-6)
    return np.concatenate([rgb, oa], -1)


def coords(units, u):
    px = max(2, int(round(units * u)))
    k = units / px
    y, x = np.mgrid[0:px, 0:px].astype(np.float32)
    return (x + 0.5) * k, (y + 0.5) * k, k


def ember(u):
    x, y, k = coords(32, u)
    d = np.hypot(x - 16, y - 16)
    img = interp(np.clip((d - 10) / 6, 0, 1), [(0, 'rgba(255,90,40,0.5)'), (1, 'rgba(255,60,30,0)')])
    body = interp(np.clip(np.hypot(x - 14, y - 17) / 12, 0, 1),
                  [(0, '#2a0806'), (0.6, '#5c0f0a'), (0.86, '#c2321a'), (1, '#ff7a3d')])
    body[..., 3] *= np.clip((12 - d) / k + 0.5, 0, 1)
    img = over(img, body)
    for ex in (12, 20):
        de = np.hypot(x - ex, y - 13)
        eye = interp(np.clip(de / 3.2, 0, 1), [(0, 'rgba(255,240,190,1)'), (0.55, 'rgba(255,190,90,1)'), (1, 'rgba(255,120,40,0)')])
        eye[..., 3] *= de <= 3.2
        img = over(img, eye)
    return img


def glow(units, u, stops):
    x, y, _ = coords(units, u)
    return interp(np.clip(np.hypot(x - units / 2, y - units / 2) / (units / 2), 0, 1), stops)


def gem(u, tint):
    px = int(round(16 * u))
    halo = glow(16, u, [(0, 'rgba(255,255,255,0.6)'), (0.6, 'rgba(255,255,255,0.25)'), (1, 'rgba(255,255,255,0)')])
    im = Image.new('RGBA', (px, px), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    for col, pts in (('#ffffff', [(8, 3), (13, 5.5), (8, 8), (3, 5.5)]),
                     ('#bfbfbf', [(3, 5.5), (8, 8), (8, 13.5), (3, 11)]),
                     ('#737373', [(8, 8), (13, 5.5), (13, 11), (8, 13.5)])):
        d.polygon([(x * u, y * u) for x, y in pts], fill=col)
    faces = np.asarray(im, np.float32) / 255
    out = over(halo, faces)
    out[..., :3] *= tint
    return out


def blit(cv, spr, cx, cy, alpha=1.0, add=False, tint=None):
    h, w = spr.shape[:2]
    x0, y0 = int(round(cx - w / 2)), int(round(cy - h / 2))
    sx0, sy0 = max(0, -x0), max(0, -y0)
    x1, y1 = min(cv.shape[1], x0 + w), min(cv.shape[0], y0 + h)
    if x1 <= max(x0, 0) or y1 <= max(y0, 0):
        return
    s = spr[sy0:sy0 + (y1 - max(y0, 0)), sx0:sx0 + (x1 - max(x0, 0))]
    rgb = s[..., :3] if tint is None else s[..., :3] * tint
    a = s[..., 3:4] * alpha
    region = cv[max(y0, 0):y1, max(x0, 0):x1]
    if add:
        region += rgb * a
    else:
        region *= 1 - a
        region += rgb * a


def text_sprite(s, size, path, top=(1, 1, 1), bottom=None, angle=0.0, variation=None):
    f = ImageFont.truetype(path, size)
    if variation:
        try:
            f.set_variation_by_name(variation)
        except Exception:
            pass
    l, t, r, b = f.getbbox(s)
    im = Image.new('L', (r - l + 8, b - t + 8), 0)
    ImageDraw.Draw(im).text((4 - l, 4 - t), s, font=f, fill=255)
    if angle:
        im = im.rotate(angle, resample=Image.BICUBIC, expand=True)
    a = np.asarray(im, np.float32) / 255
    spr = np.ones(a.shape + (4,), np.float32)
    bottom = top if bottom is None else bottom
    g = np.linspace(0, 1, a.shape[0])[:, None, None]
    spr[..., :3] = np.array(top) * (1 - g) + np.array(bottom) * g
    spr[..., 3] = a
    return spr


# --- compose -------------------------------------------------------------------
cv = np.empty((H * SS, W * SS, 3), np.float32)
cv[:] = hexrgb(0x0b1222)
line = hexrgb(0x16213a)
for x in range(40 * SS, W * SS, 96 * SS):
    cv[:, x:x + SS] = line
for y in range(27 * SS, H * SS, 96 * SS):
    cv[y:y + SS, :] = line

U = 2.4 * SS
core = (360 * SS, 330 * SS)
GEM_TINT = np.array([0.42, 0.88, 0.6], np.float32)

# gems lying about, mostly between the core and the swarm
for _ in range(26):
    gx = random.uniform(150, 1120) * SS
    gy = random.uniform(70, 590) * SS
    if math.hypot(gx - core[0], gy - core[1]) < 90 * SS or (gx < 650 * SS and gy > 455 * SS):
        continue
    blit(cv, gem(U * random.uniform(0.85, 1.05), GEM_TINT), gx, gy)

# the swarm, closing in from the right
embers = []
for i in range(34):
    a = random.uniform(-1.25, 1.25)
    r = random.uniform(250, 820)
    ex = core[0] + math.cos(a) * r * SS
    ey = core[1] + math.sin(a) * r * 0.62 * SS
    if 40 * SS < ey < (H - 40) * SS and ex < (W + 30) * SS and not (ex < 690 * SS and ey > 430 * SS):
        if all(math.hypot(ex - x, ey - y) > 62 * SS for x, y, _ in embers):
            embers.append((ex, ey, random.uniform(0.85, 1.2)))
for ex, ey, sc in embers:
    blit(cv, ember(U * sc), ex, ey)

# bolts in flight toward the nearest few
CORE = glow(32, U * 1.15, [(0, 'rgba(255,255,255,1)'), (0.55, 'rgba(250,250,252,1)'), (0.74, 'rgba(232,234,242,1)'),
                         (0.82, 'rgba(214,218,232,0.85)'), (0.9, 'rgba(200,206,226,0.3)'), (1, 'rgba(200,206,226,0)')])
HEAD = glow(10, U, [(0, 'rgba(255,255,255,1)'), (0.45, 'rgba(255,255,255,0.85)'), (1, 'rgba(255,255,255,0)')])
DOT = glow(8, U, [(0, 'rgba(255,255,255,0.55)'), (1, 'rgba(255,255,255,0)')])
targets = sorted(embers, key=lambda e: math.hypot(e[0] - core[0], e[1] - core[1]))[:4]
for n, (ex, ey, _) in enumerate(targets):
    dx, dy = ex - core[0], ey - core[1]
    dist = math.hypot(dx, dy)
    ux, uy = dx / dist, dy / dist
    for f in (0.35, 0.72):
        d = 40 * SS + (dist - 70 * SS) * (f + 0.08 * n)
        hx, hy = core[0] + ux * d, core[1] + uy * d
        for j in range(1, 10):
            blit(cv, DOT, hx - ux * j * 2.4 * U, hy - uy * j * 2.4 * U, alpha=0.8 * (1 - j / 10), add=True)
        blit(cv, HEAD, hx, hy, add=True)

# damage numbers off the two nearest, as the game draws them: white fading to warm yellow
FONT_UI = 'C:/Windows/Fonts/segoeuib.ttf'
for (ex, ey, _), num, ang in zip(targets[:2], ('10', '20'), (6, -7)):
    hot = (1, 0.9, 0.54) if num == '10' else (0.98, 0.55, 0.2)
    spr = text_sprite(num, int(22 * SS * (1.25 if num == '20' else 1)), FONT_UI, top=(1, 1, 1), bottom=hot, angle=ang)
    blit(cv, spr, ex + 6 * SS, ey - 44 * SS, alpha=0.95)

# the core, with its soft glow
blit(cv, glow(32, U * 2.6, [(0, 'rgba(255,255,255,0.16)'), (1, 'rgba(255,255,255,0)')]), *core, add=True)
blit(cv, CORE, *core)

if MODE == 'wordmark':
    mark = text_sprite('bullet shell', 92 * SS, 'C:/Windows/Fonts/bahnschrift.ttf', top=(0.89, 0.91, 0.94), variation='SemiBold')
    blit(cv, mark, 70 * SS + mark.shape[1] / 2, 560 * SS - mark.shape[0] / 2)

img = Image.fromarray((np.clip(cv, 0, 1) * 255).astype(np.uint8)).resize((W, H), Image.LANCZOS)
img.save(OUT, optimize=True)
print('ok', OUT, img.size)
