# The rock under a castle. The map is flat, but some castles are nothing without their rock: a free height map (Mapterhorn, open data) becomes a few sloping solids,
# and everything that stands there is lifted onto it.
import functools, math, os, threading, urllib.request
import numpy as np, shapely
from PIL import Image
from scipy import ndimage
import osm

Z = 12
ROCK = ('#a2967f', '#b9c09f')  # its faces like stone, its tops like the land around it, so that the walls on it stand out
CLIFF = 0.75  # this much of every step is a steep face, the rest slopes


@functools.lru_cache(96)
def tile(x, y, z):
    f = f'{osm.KEEP}/tiles/dem-{z}-{x}-{y}.webp'
    os.makedirs(os.path.dirname(f), exist_ok=True)
    if not os.path.exists(f):
        b = urllib.request.urlopen(
            urllib.request.Request(f'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp', headers={'User-Agent': osm.AGENT}), timeout=40
        ).read()
        t = f'{f}.{threading.get_ident()}'
        open(t, 'wb').write(b)
        os.replace(t, f)
    a = np.asarray(Image.open(f).convert('RGB')).astype('float32')
    return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768


def heights(at, X, Y, z=Z):
    """metres above the sea at points given in metres around at; z = 16 asks for one value every metre, which only some countries have"""
    F = osm.Flat(*at)
    lat, lon = at[0] + Y / F.ky, at[1] + X / F.kx
    n = 2**z
    s = tile(int((at[1] + 180) / 360 * n), int((1 - math.asinh(math.tan(math.radians(at[0]))) / math.pi) / 2 * n), z).shape[0]
    u, v = (lon + 180) / 360 * n * s - 0.5, (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * n * s - 0.5
    u0, v0 = int(u.min()) - 2, int(v.min()) - 2
    w, h = int(u.max()) - u0 + 4, int(v.max()) - v0 + 4
    P = np.block([[tile(x, y, z) for x in range(u0 // s, (u0 + w - 1) // s + 1)] for y in range(v0 // s, (v0 + h - 1) // s + 1)])[
        v0 % s :, u0 % s :
    ][:h, :w]
    return ndimage.map_coordinates(P.astype(float), [v - v0, u - u0], order=3, mode='nearest')


def rises(i):
    """a castle or fort whose own ground climbs so much that a flat model would be wrong -> its ground in metres, else None"""
    s = i['shape']
    if s['tags'].get('historic') not in ('castle', 'fort', 'fortress'):
        return None
    g = i['F'](shapely.make_valid(s.get('ground') or s['s'])).buffer(2, join_style='mitre').simplify(1.5)
    g = max(shapely.get_parts(g), key=lambda p: p.area)
    g = shapely.Polygon(g.exterior)
    if g.area < 4000 or not s['b'] in (None, 'site', 'castle', 'yes'):
        return None
    b = g.bounds
    X, Y = np.meshgrid(np.linspace(b[0], b[2], 40), np.linspace(b[1], b[3], 40))
    m = shapely.contains_xy(g, X, Y)
    try:
        e = heights(i['at0'], X, Y)[m]
    except Exception as x:
        print('    no height map', repr(x)[:90], flush=True)
        return None
    return (
        g if np.percentile(e, 96) - np.percentile(e, 4) >= max(18, min(30, 0.075 * math.sqrt(g.area))) else None
    )  # over a wide ground 18 m are a gentle slope and no rock (Topkapı, Agra, the palaces of Seoul)


def rock(g, at):
    """-> solids of the ground g (steep steps with sloping tops), and how high the ground is at points of it"""
    b = g.bounds
    r = max(2.0, max(b[2] - b[0], b[3] - b[1]) / 160)
    X, Y = np.meshgrid(np.arange(b[0] - 14 * r, b[2] + 15 * r, r), np.arange(b[1] - 14 * r, b[3] + 15 * r, r))
    E = heights(at, X, Y)
    E = ndimage.gaussian_filter(
        E + 1.2 * (E - ndimage.gaussian_filter(E, 30 / r)), 5 / r
    )  # one value every 15 to 30 metres makes a soft hill of a cliff: this gives a good part of it back (1.2 fits known summits best)
    inside = shapely.contains_xy(g, X, Y)
    E = np.maximum(E - np.percentile(E[inside], 2), 0) + 0.6
    top = np.percentile(E[inside], 99.7)
    n = int(np.clip(round(top / 14), 2, 6))
    step = top / (n + 0.5)
    g = shapely.segmentize(g, 14)
    R = [g]
    for k in range(1, n + 1):  # everything above a level, as rounded outlines
        M = E > k * step
        row = []
        for j in range(len(M)):
            d = np.flatnonzero(np.diff(np.r_[0, M[j].astype(int), 0]))
            for a, c in zip(d[::2], d[1::2]):
                row.append(shapely.box(X[j, a] - r / 2, Y[j, 0] - r / 2, X[j, c - 1] + r / 2, Y[j, 0] + r / 2 + 0.01))
        q = (
            shapely.union_all(row).buffer(2.2 * r).buffer(-4 * r).buffer(1.8 * r).simplify(0.7 * r).intersection(R[-1]).buffer(0)
            if row
            else shapely.Polygon()
        )
        q = shapely.union_all([p for p in shapely.get_parts(q) if p.geom_type == 'Polygon' and p.area > 40 * r])
        R.append(q)

    def high(x, y):
        x, y = np.asarray(x, float), np.asarray(y, float)
        e = ndimage.map_coordinates(E, [(y - Y[0, 0]) / r, (x - X[0, 0]) / r], order=1, mode='nearest')
        k = sum(shapely.contains_xy(q, x, y).astype(int) for q in R[1:])
        return (k + CLIFF + (1 - CLIFF) * np.clip(e / step - k, 0, 1)) * step

    out = []
    for k, q in enumerate(R):
        up = R[k + 1] if k + 1 < len(R) else shapely.Polygon()
        lo = (k + CLIFF) * step
        for p in shapely.get_parts(q.difference(up).buffer(0)):
            if p.geom_type != 'Polygon' or p.area < 6:
                continue
            p = shapely.geometry.polygon.orient(p)
            rings = [np.array(p.exterior.coords)[:-1]] + [np.array(c.coords)[:-1] for c in p.interiors if shapely.Polygon(c).area > 1]
            z = []
            for c in rings:
                on = shapely.distance(shapely.points(c), up.boundary) < 0.02 if not up.is_empty else np.zeros(len(c), bool)
                z += [(k + 1) * step if o else lo for o in on]
            out.append([0, z, rings])
    return out, high


def lift(i, P, paint):
    """the model on its rock -> solids, colours, how many of them are rock"""
    g = rises(i)
    if g is None:
        return P, paint, 0
    R, high = rock(g, i['at0'])
    Q, C = [], []
    for (b, z, r), c in zip(P, paint or [(None, None)] * len(P)):
        a = shapely.Polygon(r[0])
        t = max(z) if isinstance(z, list) else z
        if a.area > 0.3 * g.area and (min(b) if isinstance(b, list) else b) < 1:
            continue  # a platform over the whole ground: the rock takes its place
        o = np.asarray(r[0])
        h = high(np.r_[o[:, 0], o[:, 0].mean()], np.r_[o[:, 1], o[:, 1].mean()])
        d = float(0.5 * h.mean() + 0.5 * h.max())
        Q.append([b if b < 0.3 else b + d, [v + d for v in z] if isinstance(z, list) else z + d, r])
        C.append(c)
    return R + Q, [ROCK] * len(R) + C, len(R)
