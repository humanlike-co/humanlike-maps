# Painted walls: the front and the side of a monument drawn in metres, with stone from photographs, windows, arches, doors. x from the middle, z from the ground up.
import math, os, random
import numpy as np
from PIL import Image, ImageDraw, ImageFont

KIT = os.path.dirname(os.path.abspath(__file__))
GLASS = '#46535f'
DARK = '#4b4439'
SIZE = {
    'blocks': 1.5,
    'rubble': 2,
    'byzantine': 2,
    'oldblocks': 2,
    'sandstone': 3,
    'brick': 2,
    'rough': 2,
    'plaster': 2,
    'planks': 1.57,
    'granite': 1.9,
    'panels': 8,
}
FORCE = {
    'blocks': 1,
    'rubble': 0.75,
    'byzantine': 0.7,
    'oldblocks': 0.7,
    'brick': 0.8,
    'rough': 0.7,
    'granite': 0.7,
    'planks': 0.6,
    'panels': 0.7,
}
NAMED = {'water': '#5b9fd6', 'lawn': '#9db56c'}
rgb = lambda h: tuple(int(NAMED.get(h, h)[i : i + 2], 16) for i in (1, 3, 5))
S = 2


class Canvas:
    def __init__(s, w, h, px, color, stone, big, seed=1):
        s.w, s.h, s.px, s.rnd = w, h, px * S, random.Random(seed)
        W, H = max(4, round(w * s.px)), max(4, round(h * s.px))
        base = np.ones((H, W, 3), 'float32') * np.array(rgb(color), 'float32')
        if stone and stone != 'plain':
            for more, force in (
                ((1, 1), (2.73, 0.45)) if stone in ('rough', 'rubble', 'byzantine', 'oldblocks', 'sandstone') else ((1, 1),)
            ):  # a second, larger layer hides the repeat
                t = max(4, round(SIZE[stone] * big * more * s.px))
                q = np.asarray(Image.open(f'{KIT}/stone/{stone}.jpg').resize((t, t), Image.LANCZOS), 'float32')
                q = (q / q.mean((0, 1))) ** (FORCE.get(stone, 1) * force)
                q = np.roll(q, (t // 3, t // 5), (0, 1))
                base *= np.tile(q, (H // t + 1, W // t + 1, 1))[:H, :W]
        s.im = Image.fromarray(np.clip(base, 0, 255).astype('uint8'))
        s.sh = Image.new('L', (W, H), 128)
        s.gl = Image.new('L', (W, H), 0)
        s.H = H
        s.W = W
        s.d, s.ds, s.dg = ImageDraw.Draw(s.im), ImageDraw.Draw(s.sh), ImageDraw.Draw(s.gl)

    def p(s, x, z):
        return (x + s.w / 2) * s.px, s.H - z * s.px

    def box(s, x0, z0, x1, z1):
        a, b = s.p(min(x0, x1), max(z0, z1))
        c, d = s.p(max(x0, x1), min(z0, z1))
        return [a, b, max(a, c - 1), max(b, d - 1)]

    def span(s, x0, x1):
        return (-s.w / 2 if x0 is None else x0), (s.w / 2 if x1 is None else x1)

    def hole(s, d, x, z, w, h, arch, fill, more=0):  # a window or door shape, round or pointed at the top
        w, h, z = w + 2 * more, h + 2 * more, z - more
        if not arch:
            d.rectangle(s.box(x - w / 2, z, x + w / 2, z + h), fill=fill)
            return
        r = min(w / 2, h * 0.8)
        d.rectangle(s.box(x - w / 2, z, x + w / 2, z + h - r), fill=fill)
        if arch == 'pointed':
            n = 7
            L = [
                (
                    x - w / 2 + w * (1 - math.cos(math.radians(a))),
                    z + h - r * 1.15 + r * 1.15 * math.sin(math.radians(a)) / math.sin(math.radians(60)),
                )
                for a in np.linspace(0, 60, n)
            ]
            R = [(2 * x - a, b) for a, b in L[::-1]]
            d.polygon([s.p(*q) for q in [(x - w / 2, z + h - r * 1.2)] + L + R + [(x + w / 2, z + h - r * 1.2)]], fill=fill)
        else:
            a, b = s.p(x - w / 2, z + h), s.p(x + w / 2, z + h - 2 * r)
            d.pieslice([a[0], a[1], b[0] - 1, b[1]], 180, 360, fill=fill)

    # single things
    def window(s, x, z, w=1.2, h=2, arch=False, glass=GLASS, frame=1.14):  # z = lower edge
        if frame:
            s.hole(s.ds, x, z, w, h, arch, int(128 * frame), min(0.28, 0.16 * w))
            s.ds.rectangle(s.box(x - w * 0.62, z - 0.22, x + w * 0.62, z), fill=int(128 * 1.2))
        s.hole(s.d, x, z, w, h, arch, rgb(glass))
        s.hole(s.ds, x, z, w, h, arch, 128)
        s.ds.rectangle(s.box(x - w / 2, z + h * (0.72 if arch else 0.84), x + w / 2, z + h), fill=100) if not arch else None
        s.hole(s.dg, x, z, w, h, arch, s.rnd.choice([235, 235, 170, 60, 40]))
        if w * s.px > 9:
            s.d.line([s.p(x, z), s.p(x, z + h * 0.97)], fill=tuple(int(v * 1.5) for v in rgb(glass)), width=max(1, int(0.09 * s.px)))

    def door(s, x, w=2, h=3.5, arch=True, color='#5b452f', frame=1.16):
        s.hole(s.ds, x, 0, w, h, arch, int(128 * frame), 0.3)
        s.hole(s.d, x, 0, w, h, arch, rgb(color))
        s.hole(s.ds, x, 0, w, h, arch, 128)
        s.hole(s.dg, x, 0, w, h, arch, 90)

    def panel(s, x0, z0, x1, z1, color):
        s.d.rectangle(s.box(x0, z0, x1, z1), fill=rgb(color))
        s.ds.rectangle(s.box(x0, z0, x1, z1), fill=128)

    def poly(s, pts, color):
        s.d.polygon([s.p(*q) for q in pts], fill=rgb(color))
        s.ds.polygon([s.p(*q) for q in pts], fill=128)

    def disc(s, x, z, r, color):
        a, b = s.p(x - r, z + r), s.p(x + r, z - r)
        s.d.ellipse([*a, *b], fill=rgb(color))
        s.ds.ellipse([*a, *b], fill=128)

    def shade(s, x0, z0, x1, z1, light):
        s.ds.rectangle(s.box(x0, z0, x1, z1), fill=int(min(255, 128 * light)))

    def line(s, pts, color, w=0.2):
        s.d.line([s.p(*q) for q in pts], fill=rgb(color), width=max(1, round(w * s.px)))

    def rose(s, x, z, r, color='#39445a'):
        s.disc(x, z, r * 1.14, '#d9cfb8')
        s.disc(x, z, r, color)
        a, b = s.p(x - r, z + r), s.p(x + r, z - r)
        s.dg.ellipse([*a, *b], fill=210)
        for k in range(12):
            s.line([(x, z), (x + r * math.cos(k * math.pi / 6), z + r * math.sin(k * math.pi / 6))], '#cfc4ab', 0.035 * r + 0.05)
        s.disc(x, z, r * 0.3, '#cfc4ab')
        s.disc(x, z, r * 0.2, color)

    def clock(s, x, z, r):
        s.disc(x, z, r * 1.12, '#3c3a36')
        s.disc(x, z, r, '#f6f2e6')
        s.line([(x, z), (x, z + r * 0.78)], '#2c2a28', 0.10 * r + 0.05)
        s.line([(x, z), (x + r * 0.5, z + r * 0.3)], '#2c2a28', 0.12 * r + 0.05)
        a, b = s.p(x - r, z + r), s.p(x + r, z - r)
        s.dg.ellipse([*a, *b], fill=230)

    def text(s, x, z, h, words, color='#4a4a48'):
        for f in ('/System/Library/Fonts/Supplemental/Arial Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'):
            if os.path.exists(f):
                s.d.text(s.p(x, z + h / 2), words, font=ImageFont.truetype(f, max(6, int(h * s.px * 1.3))), fill=rgb(color), anchor='mm')
                break

    # things that repeat over a width: they spread themselves evenly
    def cells(s, x0, x1, bay):
        x0, x1 = s.span(x0, x1)
        n = max(1, round((x1 - x0) / bay))
        c = (x1 - x0) / n
        return [x0 + c * (i + 0.5) for i in range(n)], c

    def windows(
        s, z0, z1, bay=4, storey=4, w=1.4, h=2.2, arch=False, x0=None, x1=None, glass=GLASS, frame=1.14, chance=1
    ):  # rows of windows from z0 to z1; chance below 1 leaves some out
        X, _ = s.cells(x0, x1, bay)
        n = max(1, round((z1 - z0) / storey))
        c = (z1 - z0) / n
        for r in range(n):
            for x in X:
                if chance >= 1 or s.rnd.random() < chance:
                    s.window(x, z0 + c * r + max(0, c - h) * 0.45, w, h, arch, glass, frame)

    def strips(
        s, z0, z1, bay=3, w=1.4, storey=3.8, glass=GLASS, bar=1.3, x0=None, x1=None
    ):  # window strips from bottom to top with a bar at every storey, as on skyscrapers
        X, _ = s.cells(x0, x1, bay)
        for x in X:
            s.d.rectangle(s.box(x - w / 2, z0, x + w / 2, z1), fill=rgb(glass))
            s.ds.rectangle(s.box(x - w / 2, z0, x + w / 2, z1), fill=128)
            z = z0
            while z < z1 - 0.5:
                s.dg.rectangle(s.box(x - w / 2, z + bar, x + w / 2, min(z1, z + storey)), fill=s.rnd.choice([230, 200, 60, 40, 30]))
                s.ds.rectangle(s.box(x - w / 2, z, x + w / 2, z + bar), fill=172)
                z += storey

    def curtain(s, z0, z1, bay=1.6, storey=4, color='#8ea9bf', x0=None, x1=None, bars='#5d7183', vary=1):  # glass wall
        x0, x1 = s.span(x0, x1)
        X, c = s.cells(x0, x1, bay)
        s.panel(x0, z0, x1, z1, color)
        z = z0
        while z < z1 - 0.3:
            for x in X:
                s.ds.rectangle(
                    s.box(x - c / 2, z, x + c / 2, min(z1, z + storey)),
                    fill=int(128 * s.rnd.uniform(1 - 0.1 * vary, 1 + 0.12 * vary) * (0.88 + 0.24 * (z - z0) / max(1, z1 - z0))),
                )
                s.dg.rectangle(s.box(x - c / 2, z, x + c / 2, min(z1, z + storey)), fill=s.rnd.choice([190, 120, 40, 30, 20]))
            s.d.rectangle(s.box(x0, z, x1, z + 0.35), fill=rgb(bars))
            z += storey
        for x in X:
            s.d.line([s.p(x - c / 2, z0), s.p(x - c / 2, z1)], fill=rgb(bars), width=max(1, int(0.12 * s.px)))

    def band(s, z, h=0.6, light=1.16):
        s.shade(-s.w / 2, z, s.w / 2, z + h, light)
        s.shade(-s.w / 2, z - h * 0.55, s.w / 2, z, 0.84)  # ledge with its shadow

    def piers(s, z0, z1, bay=4, w=0.9, light=1.12, x0=None, x1=None):  # upright ribs between the windows
        x0, x1 = s.span(x0, x1)
        n = max(1, round((x1 - x0) / bay))
        [s.shade(x0 + (x1 - x0) * i / n - w / 2, z0, x0 + (x1 - x0) * i / n + w / 2, z1, light) for i in range(n + 1)]

    def arches(s, z, bay=5, w=3, h=5, dark=DARK, arch=True, x0=None, x1=None):  # row of open arches, z = foot
        for x in s.cells(x0, x1, bay)[0]:
            s.hole(s.ds, x, z, w, h, arch, 150, 0.35)
            s.hole(s.d, x, z, w, h, arch, rgb(dark))
            s.hole(s.ds, x, z, w, h, arch, 128)
            s.hole(s.dg, x, z, w, h, arch, 110)

    def columns(s, z0, z1, bay=3, w=1.1, dark=DARK, color=None, x0=None, x1=None):  # columns before a dark hall
        x0, x1 = s.span(x0, x1)
        X, c = s.cells(x0, x1, bay)
        keep = s.im.copy()
        s.panel(x0, z0, x1, z1, dark)
        s.dg.rectangle(s.box(x0, z0, x1, z1), fill=100)
        for x in X:
            b = [int(v) for v in s.box(x - w / 2, z0, x + w / 2, z1)]
            if b[2] > b[0] and b[3] > b[1]:
                s.im.paste(rgb(color) if color else keep.crop(b), b) if not color else s.d.rectangle(b, fill=rgb(color))
                s.dg.rectangle(b, fill=0)
                s.shade(x - w / 2, z0, x - w * 0.1, z1, 1.16)
                s.shade(x + w * 0.25, z0, x + w / 2, z1, 0.82)
                s.shade(x - w * 0.7, z1 - w * 0.5, x + w * 0.7, z1, 1.18)

    def finish(s):
        q = np.asarray(s.im, 'float32') * (np.asarray(s.sh, 'float32')[..., None] / 128)
        g = np.asarray(s.gl, 'float32')
        H, W = s.H // S * S, s.W // S * S
        q = np.dstack([np.clip(q, 0, 255), 255 - g])[:H, :W].reshape(H // S, S, W // S, S, 4).mean((1, 3))
        return Image.fromarray(np.clip(q + 0.5, 0, 255).astype('uint8'), 'RGBA')


class Face:
    """what the walls look like: .front, .side, or both at once when called on the face itself (on='front' or 'side' picks one)"""

    def __init__(s, frame, w, d, h, stone, color, big, round_, px, seed):
        s.frame, s.w, s.d, s.h, s.r = frame, w, d, h, round_
        W = 2 * math.pi * round_ if round_ else w
        k = min(px, 1500 / max(W, h, 1), 1500 / max(1, d or 1))
        s.k = k
        s.front = Canvas(W, h, k, color, stone, big, seed)
        s.side = None if round_ or not d else Canvas(d, h, k, color, stone, big, seed + 1)

    def __getattr__(s, name):
        if name.startswith('_') or not hasattr(Canvas, name):
            raise AttributeError(name)

        def go(*a, on='both', **o):
            [getattr(c, name)(*a, **o) for c in ((s.front,) if on == 'front' else (s.side,) if on == 'side' else (s.front, s.side)) if c]
            return s

        return go

    def where(s, x, y, nx, ny):  # arrays: place on the wall and the way it looks -> which picture, metres from its middle
        cx, cy, deg = s.frame
        a = math.radians(deg)
        c, q = math.cos(a), math.sin(a)
        X, Y = (x - cx) * c + (y - cy) * q, -(x - cx) * q + (y - cy) * c
        NX, NY = nx * c + ny * q, -nx * q + ny * c
        if s.r:
            return np.zeros(np.shape(X), bool), np.arctan2(X, -Y) * s.r
        side = np.abs(NX) > np.abs(NY) * 1.001 if s.side else np.zeros(np.shape(X), bool)
        u, w = NX * Y - NY * X, np.where(side, s.d or 1, s.w)
        return side, np.where(np.abs(u) > w / 2 + 0.3, (u + w / 2) % w - w / 2, u)  # along the wall, from its middle


def atlas(faces):  # all pictures of a monument in one, and where each one lies
    pics = [(f, k, getattr(f, k).finish()) for f in faces for k in ('front', 'side') if getattr(f, k)]
    pad = 4
    W = max(p.width for *_, p in pics) + 2 * pad
    rows, x, y, high, spot = [], 0, 0, 0, {}
    W = max(W, min(2048, int(math.sqrt(sum((p.width + 2 * pad) * (p.height + 2 * pad) for *_, p in pics)) * 1.15)))
    for f, k, p in sorted(pics, key=lambda q: -q[2].height):
        if x + p.width + 2 * pad > W:
            x, y, high = 0, y + high, 0
        spot[id(f), k] = (x + pad, y + pad, p)
        x += p.width + 2 * pad
        high = max(high, p.height + 2 * pad)
    A = np.zeros((y + high, W, 4), 'uint8')
    A[...] = 255
    for sx, sy, p in spot.values():
        q = np.pad(np.asarray(p), ((pad, pad), (pad, pad), (0, 0)), 'edge')
        A[sy - pad : sy - pad + q.shape[0], sx - pad : sx - pad + q.shape[1]] = q
    H = A.shape[0]
    out = []
    for f in faces:
        e = {'at': [round(v, 4) for v in f.frame], 'round': round(f.r or 0, 3), 'h': f.h}
        for k in ('front', 'side'):
            c = getattr(f, k)
            if c:
                sx, sy, p = spot[id(f), k]
                e[k] = [
                    round((sx + 0.5) / W, 5),
                    round((sy + 0.5) / H, 5),
                    round((sx + p.width - 0.5) / W, 5),
                    round((sy + p.height - 0.5) / H, 5),
                    round(c.w, 3),
                ]
        out.append(e)
    return Image.fromarray(A, 'RGBA'), out
