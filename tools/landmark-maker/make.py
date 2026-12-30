# One monument, every way: a free model, OpenStreetMap's 3D parts, a laser scan, a plain block. Each gives the same clay solids around the middle of the outline.
import json, math, os, time, urllib.request
import numpy as np, shapely
from shapely.geometry import Polygon
import clay, glb, osm, parts, plan, scans
from osm import metres

HERE = os.path.dirname(os.path.abspath(__file__))


def get(what, k):
    return urllib.request.urlopen(
        urllib.request.Request(f'https://3dmr.eu/api/{what}/{k}', headers={'User-Agent': osm.AGENT}), timeout=60
    ).read()


def known(k):
    """what 3dmr.eu says about a model; only those that are free of all rights (licence 0 there, CC0) are used"""
    m = osm.kept(f'3dmr {k}', lambda: json.loads(get('info', k))) if k.isdigit() else None
    return m if m and m.get('license') == 0 else None


def prepare(i):
    """outline of a picked monument in metres around its own middle"""
    if 'g' in i:
        return i
    s = i['shape']['s']
    P = [p for p in shapely.get_parts(s) if p.geom_type == 'Polygon']
    c = shapely.multipolygons(P).envelope.centroid
    i['F'] = F = osm.Flat(c.y, c.x)
    i['at0'] = (round(c.y, 7), round(c.x, 7))
    g = F(shapely.multipolygons(P))
    i['g'] = g if g.is_valid else shapely.make_valid(g)
    b = i['g'].bounds
    i['half'] = max(-b[0], -b[1], b[2], b[3]) + 6
    i['big'] = max(shapely.get_parts(i['g']), key=lambda p: p.area)
    return i


high = lambda i: i['shape']['h'] or i.get('high')


def tidy(P, most=520):
    """no crumbs: solids thinner than 2 cm or lying fully inside a taller one say nothing"""
    return [p for p in P if (max(p[1]) if isinstance(p[1], list) else p[1]) - p[0] > 0.02]


def fit_detail(f, first, most=480):
    d = first
    for _ in range(5):
        P, info = f(d)
        if len(P) <= most:
            break
        d *= 1.45
    return P, dict(info, detail=round(d, 2))


def from_model(i, detail=0.6):
    k = str(i['shape']['m'] or '').split(';')[0].strip()
    m = known(k)
    if not m:
        return None
    f = f'{HERE}/models/{k}.glb'
    os.makedirs(HERE + '/models', exist_ok=True)
    if not os.path.exists(f):
        b = get('model', k)
        open(f, 'wb').write(b)
    prepare(i)
    t = glb.load(f)
    s = float(m.get('scale') or 1)
    a = math.radians(float(m.get('rotation') or 0))
    tr = m.get('translation') or [0, 0, 0]
    t = t * s
    t = (
        np.stack(
            [
                t[..., 0] * math.cos(a) + t[..., 1] * math.sin(a) + tr[0],
                -t[..., 0] * math.sin(a) + t[..., 1] * math.cos(a) - tr[2],
                t[..., 2] + tr[1],
            ],
            -1,
        )
        if a or any(tr)
        else t
    )
    at = i['F'](shapely.Point(float(m['lon']), float(m['lat'])))
    if math.hypot(at.x, at.y) > 25:
        at = shapely.Point(0, 0)
    P, info = fit_detail(lambda d: clay.solids(t, d), detail)
    P = [[b, z, [r + [at.x, at.y] for r in R]] for b, z, R in P]
    return P, dict(
        info,
        source=f'3dmr.eu/{k}',
        by=m.get('author'),
        licence=m.get('license'),
        **{'err_' + a: v for a, v in clay.compare(t + np.array([at.x, at.y, 0]), P).items()},
    )


def from_parts(i, least=2, fill=None):
    """fill = height picture for what the parts leave open"""
    L = i.get('parts') or []
    prepare(i)
    F = i['F']
    P = []
    paint = []
    T = i['shape']['tags']
    wall, top = [parts.colour(T.get(k + ':colour'), T.get(k + ':material')) for k in ('building', 'roof')]
    H = []
    for t, s in L:
        g = F(s)
        S = parts.one(t, g, high(i))
        P += S
        c = (
            parts.colour(t.get('building:colour'), t.get('building:material')) or wall,
            parts.colour(t.get('roof:colour'), t.get('roof:material')) or top,
        )
        paint += [c] * len(S)
        S and H.append((g, max(max(p[1]) if isinstance(p[1], list) else p[1] for p in S), min(p[0] for p in S)))
    if len(H) < least:
        return None
    rest = (
        shapely.make_valid(i['g'].difference(shapely.union_all([g.buffer(0.25, join_style='mitre') for g, _, _ in H])))
        .buffer(-0.3, join_style='mitre')
        .buffer(0.3, join_style='mitre')
    )
    low = [(g.area, h) for g, h, b in H if b < 2]
    lv = metres(T.get('building:levels'))
    a = rest.area / i['g'].area
    h = None
    if a > 0.04 and rest.area > 8:
        h = lv * 3.6 if lv else (sorted(low, key=lambda q: q[1])[len(low) // 3][1] if low else None)
        h = min(h, max(q[1] for q in H)) if h else None
    if h:
        N = [s for q in parts.polygons(rest) if q.area > 4 for s in parts.roof(q.simplify(0.15), 0, h)]
        P += N
        paint += [(wall, top)] * len(N)
    return P, dict(parts=len(P), source=f'{len(L)} OpenStreetMap parts', rest=round(a, 2), covered=round(1 - a, 2), paint=paint)


def from_scan(i, detail=1.2, Z=None):
    prepare(i)
    half = i['half'] + 8
    if Z is None:
        if 'Z' not in i:
            i['Z'] = scans.scan(*i['at0'], half, g=i['g'])
        Z = i['Z'][0]
    if Z is None:
        return None
    box = (-half, -half, half, half)
    P = []
    info = {}
    for g in shapely.get_parts(i['g']):
        if g.area < 0.05 * i['g'].area or g.area < 12:
            continue
        R = [np.array(g.exterior.coords)[:-1]] + [np.array(r.coords)[:-1] for r in g.interiors if Polygon(r).area > 6]
        dx, dy = scans.snap(Z, box, R)
        q, info = fit_detail(lambda d: plan.scan(Z, (box[0] - dx, box[1] - dy, box[2] - dx, box[3] - dy), R, d), detail, 330)
        P += q
        info['moved'] = (dx, dy)
    return (P, dict(info, parts=len(P), source='laser scan ' + str(i.get('Z', (0, '?'))[1]))) if P else None


def from_block(i):
    """outline, height and roof shape as far as the map knows them"""
    prepare(i)
    T = i['shape']['tags']
    lv = metres(T.get('building:levels'))
    w = math.sqrt(i['big'].area)
    h = high(i) or (lv * 3.6 + 2 if lv else float(np.clip(w * 0.45, 5, 16)))
    sh = T.get('roof:shape')
    P = []
    for g in parts.polygons(i['g']):
        if g.area > 0.03 * i['g'].area:
            P += parts.roof(
                g.simplify(0.1),
                metres(T.get('min_height')) or 0,
                h,
                sh,
                metres(T.get('roof:height')),
                parts.compass(T.get('roof:direction')),
                T.get('roof:orientation') == 'across',
            )
    c = (parts.colour(T.get('building:colour'), T.get('building:material')), parts.colour(T.get('roof:colour'), T.get('roof:material')))
    return P, dict(parts=len(P), source='outline and height', known=bool(high(i) or lv), paint=[c] * len(P))


def against(i, P, res=0.5, reach=4):
    """solids and laser scan as two height pictures, the best small shift between them taken out -> model, laser, where the outline is, metres per point, the shift"""
    prepare(i)
    half = i['half'] + 8
    if 'Z' not in i:
        i['Z'] = scans.scan(*i['at0'], half, g=i['g'])
    Z = i['Z'][0]
    if Z is None:
        return None
    n = Z.shape[0]
    r = 2 * half / n
    H = clay.height(clay.mesh(P, False), (-half, -half, half, half), r)[:n, :n]
    H = np.where(H < 0, 0, H)
    from PIL import Image, ImageDraw

    im = Image.new('1', (n, n))
    D = ImageDraw.Draw(im)
    [
        D.polygon([((x + half) / r - 0.5, (half - y) / r - 0.5) for x, y in np.array(g.exterior.coords)], fill=1)
        for g in shapely.get_parts(i['g'])
    ]
    m = np.asarray(im)
    best = None
    k = int(reach / r)
    m = m[k:-k, k:-k]
    q = H[k:-k, k:-k]
    for dy in range(-k, k + 1):
        for dx in range(-k, k + 1):
            d = np.abs(q - Z[k + dy : n - k + dy, k + dx : n - k + dx])[m]
            s = float(np.minimum(d, 15).mean())
            best = min(best, (s, dx, dy)) if best else (s, dx, dy)
    s, dx, dy = best
    return q, Z[k + dy : n - k + dy, k + dx : n - k + dx], m, r, (dx, dy)


def truth(i, P):
    """how far solids are from the laser scan inside the outline: mean difference in metres, share of the ground within a metre"""
    a = against(i, P)
    if not a:
        return None
    q, Z, m, r, (dx, dy) = a
    d = np.abs(q - Z)[m]
    return dict(
        mean=round(float(d.mean()), 2),
        median=round(float(np.median(d)), 2),
        within1=round(float((d < 1).mean()), 3),
        within2=round(float((d < 2).mean()), 3),
        moved=(round(dx * r, 1), round(-dy * r, 1)),
        top=(round(float(q[m].max()), 1), round(float(np.percentile(Z[m], 99.9)), 1)),
    )


def curve(h, t, w, top, lo=0.6, hi=1.7, far=12.0):
    """a rising line through 0 with as few bends as possible that brings the heights h nearest to t -> its corners. Stretching costs a little too, so what the laser says nothing about only moves along"""
    cost = lambda X, Y: float(
        (w * np.minimum(np.abs(np.interp(h, X, Y) - t), far)).sum() / w.sum() + 0.02 * np.abs(np.diff(Y) - np.diff(X)).sum()
    )
    o = np.argsort(h)
    c = np.cumsum(w[o]) / w.sum()
    bend = sorted(
        {round(float(h[o][np.searchsorted(c, q)]) * 2) / 2 for q in (0.03, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.88, 0.94, 0.98)}
    )

    def settle(X, Y):
        now = cost(X, Y)
        for step in (4.0, 2.0, 1.0, 0.5, 0.25):
            for _ in range(12):
                was = now
                for k in range(1, len(X)):
                    for up in (True, False):
                        for s in (step, -step):
                            N = list(Y)
                            N[k:] = [y + s for y in N[k:]] if up else [N[k] + s, *N[k + 1 :]]
                            g = np.diff(N) / np.diff(X)
                            if g.min() < lo or g.max() > hi:
                                continue
                            c = cost(X, N)
                            if c < now - 0.001:
                                Y, now = N, c
                if now == was:
                    break
        return Y, now

    X = [0.0, top]
    Y, now = settle(X, [0.0, top])
    for _ in range(4):
        T = []
        for x in bend:
            if min(abs(x - v) for v in X) < 1.5:
                continue
            N = sorted([*X, x])
            T.append((*settle(N, [float(np.interp(v, X, Y)) for v in N])[::-1], N))
        if not T:
            break
        c, y, N = min(T, key=lambda q: q[0])
        if now - c < max(0.06, 0.03 * now):
            break
        now, X, Y = c, N, y
    return X, Y, now


def stretch(i, P, air=()):
    """The laser sets the heights, gently: one rising line for the whole building, old height -> height the laser saw. What touches keeps touching, nothing sinks, floats or moves sideways, so no detail is lost. air = solids that stay as they are, because a laser looks through them"""
    from scipy import ndimage

    a = against(i, [p for k, p in enumerate(P) if k not in air])
    big = lambda v: max(v) if isinstance(v, list) else v
    if not a:
        return P, None
    H, Z, m, r, _ = a
    ok = m & (H > 2.5) & (Z > 2.5)
    n = int(ok.sum())
    if n * r * r < 60 or n < 0.35 * m.sum():
        return P, None
    # the roofs first: all the ground but the highest few percent
    h, t = H[ok], Z[ok]
    roof = float(np.quantile(h, 0.97))
    q = h <= roof + 0.01
    h, t = h[q], t[q]
    s = np.random.default_rng(0).choice(len(h), 5000, False) if len(h) > 5000 else slice(None)
    X, Y, _ = curve(h[s], t[s], np.ones(len(h[s])), roof)
    # then towers and domes, which are small, and what one knows a building by: only tops are compared, within three metres, because a tower that stands a little aside is no lower for that; the highest one with the highest thing the laser saw anywhere
    k = 2 * max(1, round(3 / r)) + 1
    C = ndimage.median_filter(Z, 3)
    Hm, Cm = ndimage.maximum_filter(np.where(m, H, 0), k), ndimage.maximum_filter(np.where(m, C, 0), k)
    up = m & (H > roof + 2) & (H > Hm - 1.2)
    top = max(big(p[1]) for k, p in enumerate(P) if k not in air)
    peak = float(C[m].max())
    like = lambda a, b: 0.74 < b / a < 1.35
    T = []
    for v in sorted({round(float(v) / 4) for v in Hm[up]}):
        on = up & (np.round(Hm / 4) == v)
        x, y = float(np.median(Hm[on])), float(np.median(Cm[on]))
        on.sum() * r * r > 3 and like(x, y) and T.append((x, y))
    if top > roof + 2 and like(top, peak) and peak < 1.12 * top:
        T = [q for q in T if q[0] < top - 2] + [
            (top, top if 0.85 * top < peak < top and (m & (H > 0.92 * top)).sum() * r * r < 14 else peak)
        ]  # a laser hardly meets the thin tip of a spire: if it saw nearly as much, the tip stays
    for x, y in T:
        if x > X[-1] + 1.5:
            Y.append(min(max(y, Y[-1] + 0.6 * (x - X[-1])), Y[-1] + 1.7 * (x - X[-1])))
            X.append(x)
    f = lambda v: float(np.interp(v, X, Y)) if v <= X[-1] else v + Y[-1] - X[-1]
    g = lambda v: [round(f(q), 3) for q in v] if isinstance(v, list) else round(f(v), 3)
    N = [p if k in air else [g(p[0]), g(p[1]), *p[2:]] for k, p in enumerate(P)]
    G = np.where(H <= X[-1], np.interp(H, X, Y), H + Y[-1] - X[-1])
    d0, d1 = [float(np.minimum(np.abs(q - Z)[m], 12).mean()) for q in (H, G)]
    return (
        (N, dict(before=round(d0, 2), after=round(d1, 2), line=[[round(v, 1) for v in q] for q in (X, Y)]))
        if d1 < d0 - max(0.1, 0.05 * d0) or d1 < d0 and abs(f(top) - top) > 2
        else (P, dict(before=round(d0, 2), after=round(d0, 2)))
    )
