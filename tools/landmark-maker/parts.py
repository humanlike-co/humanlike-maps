# OpenStreetMap's 3D parts with their real roof shapes -> the same clay solids [base, top or tops per corner, rings], plus wall and roof colour of each.
import math, re
import numpy as np, shapely
from shapely.geometry import LineString, Polygon, box
from shapely.affinity import rotate, scale, translate
from osm import metres

WIND = {n: i * 22.5 for i, n in enumerate('N NNE NE ENE E ESE SE SSE S SSW SW WSW W WNW NW NNW'.split())}


def compass(v):
    v = str(v or '').strip().upper()
    if v in WIND:
        return WIND[v]
    try:
        return float(v.rstrip('°')) % 360
    except ValueError:
        return None


def polygons(g):
    return (
        [p for p in shapely.get_parts(shapely.make_valid(g) if not g.is_valid else g) if p.geom_type == 'Polygon']
        if g.geom_type != 'Polygon'
        else [g]
    )


def rings(p):
    p = shapely.orient_polygons(p) if hasattr(shapely, 'orient_polygons') else shapely.geometry.polygon.orient(p)
    return [np.array(p.exterior.coords)[:-1]] + [np.array(r.coords)[:-1] for r in p.interiors]


def solid(p, b, z):
    """one polygon with a height function -> solid"""
    R = rings(p)
    t = np.asarray(z(np.concatenate(R)), float)
    return [b, float(t[0]) if np.ptp(t) < 0.06 else [float(v) for v in t], R]


def long_side(p):
    """compass-free angle of the longer side of the tightest box, and its two lengths"""
    c = np.array(shapely.minimum_rotated_rectangle(p).exterior.coords)[:4]
    a, b = c[1] - c[0], c[2] - c[1]
    la, lb = np.hypot(*a), np.hypot(*b)
    d = a if la >= lb else b
    return math.atan2(d[1], d[0]), max(la, lb), min(la, lb)


def strips(p, b, ang, prof):
    """roof that changes only across one direction: prof = [(share across 0..1, height)]"""
    c = p.centroid
    q = rotate(p, -math.degrees(ang), origin=c)
    x0, y0, x1, y1 = q.bounds
    U = [y0 + (y1 - y0) * u for u, _ in prof]
    H = [h for _, h in prof]
    out = []
    for k in range(len(U) - 1):
        for s in polygons(q.intersection(box(x0 - 1, U[k], x1 + 1, U[k + 1]))) if U[k + 1] - U[k] > 0.02 else []:
            if s.area > 0.05:
                s2 = rotate(s, math.degrees(ang), origin=c)
                R0 = rings(s)
                z = np.interp(np.concatenate(R0)[:, 1], U, H)
                R = [np.array(rotate(LineString(np.vstack([r, r[:1]])), math.degrees(ang), origin=c).coords)[:-1] for r in R0]
                out.append([b, float(z[0]) if np.ptp(z) < 0.06 else [float(v) for v in z], R])
    return out


def inset(p, b, eave, prof):
    """roof that rises from all sides: prof = [(share of the way in 0..1, height above the eave)]"""
    D = shapely.maximum_inscribed_circle(p).length
    lv = [(0, prof[0][1], p)]
    out = []
    for u, h in prof[1:]:
        q = p.buffer(-D * min(u, 0.985), join_style='mitre', mitre_limit=8)
        q = q if not q.is_empty else p.buffer(-D * 0.9, join_style='mitre')
        lv.append((min(u, 0.985), h, q))
    U = [u for u, _, _ in lv]
    H = [h for _, h, _ in lv]
    z = lambda c: eave + np.interp(shapely.distance(shapely.points(c), p.boundary) / D, U, H)
    for (u, h, a), (v, k, c) in zip(lv, lv[1:]):
        for s in polygons(a.difference(c)):
            s.area > 0.02 and out.append(solid(s, b, z))
    for s in polygons(lv[-1][2]):
        s.area > 0.01 and out.append(solid(s, b, lambda c: np.full(len(c), eave + H[-1])))
    return out


def lathe(p, b, prof, tops=True):
    """roof that turns around the middle: prof = [(share of the size, height)] from outside in"""
    c = p.centroid
    hull = p.convex_hull
    P = lambda s: scale(hull, s, s, origin=c)
    out = []
    for (r0, z0), (r1, z1) in zip(prof, prof[1:]):
        if r1 < 0.02:
            R = rings(P(r0))[0]
            if len(R) <= 8:  # a pyramid keeps its flat sides
                out += [[b, [z0, z0, z1], [np.array([R[i], R[(i + 1) % len(R)], [c.x, c.y]])]] for i in range(len(R))]
                continue
            r1 = 0.06
        a, i = rings(P(r0))[0], rings(P(r1))[0]
        out.append([b, [float(z0)] * len(a) + [float(z1)] * len(i), [a, i[::-1]]])
    r, z = prof[-1]
    r = max(r, 0.06) if len(rings(hull)[0]) > 8 or r > 0.02 else 0
    if r and tops:
        out.append([b, float(z), [rings(P(r))[0]]])
    return out


def roof(p, b, top, shape='flat', rh=None, direction=None, across=False):
    """one building part -> solids. b = where it begins, top = its highest point, rh = height of the roof alone"""
    shape = (shape or 'flat').lower()
    high = top - b
    if high <= 0.05 or p.area < 0.01 or not all(len(r) for r in rings(p)):
        return []  # slivers left over from cutting
    if shape in ('flat', 'no', 'yes', 'many', 'unknown'):
        return [solid(p, b, lambda c: np.full(len(c), top))]
    ang, L, W = long_side(p)
    r = math.sqrt(p.area / math.pi)
    if rh is None:
        rh = {'dome': r, 'onion': 2.2 * r, 'cone': high, 'conical': high}.get(
            shape, high if W < 6 and high / max(W, 0.1) > 0.9 and shape in ('pyramidal', 'hipped', 'spherical') else 0.36 * W
        )
        rh = min(rh, high if W < 12 or b > 0 else 0.8 * high)
    rh = float(np.clip(rh, 0, high))
    e = top - rh
    if rh < 0.15:
        return [solid(p, b, lambda c: np.full(len(c), top))]
    if direction is not None:
        ang = math.radians(90 - direction) - math.pi / 2  # tag = where the slope looks; the ridge runs across it
    elif across:
        ang += math.pi / 2
    round_ = shape in ('dome', 'onion', 'cone', 'conical', 'pyramidal', 'spherical', 'bellcast_gable', 'round_dome')
    if shape == 'skillion':
        return strips(p, b, ang, [(0, e), (1, top)]) if direction is not None else [solid(p, b, lambda c: np.full(len(c), top - rh / 2))]
    if shape in ('gabled', 'half-hipped', 'half_hipped', 'crosspitched', 'dutch', 'gabled_row'):
        return strips(p, b, ang, [(0, e), (0.5, top), (1, e)])
    if shape in ('gambrel', 'mansard_gable'):
        return strips(p, b, ang, [(0, e), (0.18, e + 0.62 * rh), (0.5, top), (0.82, e + 0.62 * rh), (1, e)])
    if shape in ('round', 'barrel', 'vault'):
        u = np.linspace(-1, 1, 9)
        return strips(p, b, ang, [((v + 1) / 2, e + rh * math.sqrt(max(0, 1 - v * v))) for v in u])
    if shape == 'saltbox':
        return strips(p, b, ang, [(0, e), (0.3, top), (1, e)])
    if shape == 'sawtooth':
        n = max(2, round(W / 8))
        return strips(p, b, ang, [(k / n + d, z) for k in range(n) for d, z in ((0, e), (0.95 / n, top))] + [(1, e)])
    hole = sum(Polygon(r).area for r in p.interiors) / p.convex_hull.area
    convex = p.area > 0.82 * p.convex_hull.area and hole < 0.12
    if convex and hole and shape == 'dome':
        return lathe(
            p, b, [(math.cos(v), e + rh * math.sin(v)) for v in np.linspace(0, math.acos(math.sqrt(hole)), 9)], tops=False
        )  # open at the top, like the Pantheon
    convex = convex and not p.interiors
    if not round_ or not convex:
        return inset(
            p,
            b,
            e,
            [(0, 0), (0.22, 0.72 * rh), (0.6, rh)]
            if shape == 'mansard'
            else [(0, 0), (0.3, 0.55 * rh), (0.6, 0.83 * rh), (1, rh)]
            if shape in ('dome', 'round_dome', 'onion')
            else [(0, 0), (0.5, 0.5 * rh), (1, rh)],
        )
    if shape in ('dome', 'round_dome', 'spherical'):
        f = np.linspace(0, math.pi / 2, 9 if r > 6 else 7 if r > 2 else 5)
        return lathe(p, b, [(math.cos(v), e + rh * math.sin(v)) for v in f])
    if shape == 'onion':  # belly wider than its foot: stacked rings, then a sloping cap
        f = [
            (0.80, 0),
            (0.98, 0.10),
            (1.12, 0.22),
            (1.16, 0.33),
            (1.05, 0.46),
            (0.80, 0.58),
            (0.52, 0.68),
            (0.29, 0.78),
            (0.13, 0.89),
            (0, 1),
        ]
        k = 3
        low = [
            [
                max(b, e + f[i][1] * rh - 0.02),
                e + f[i + 1][1] * rh,
                [rings(scale(p.convex_hull, f[i + 1][0], f[i + 1][0], origin=p.centroid))[0]],
            ]
            for i in range(k)
        ]
        return ([[b, e, rings(p)]] if e - b > 0.1 else []) + low + lathe(p, e + f[k - 1][1] * rh, [(s, e + z * rh) for s, z in f[k:]])
    return lathe(p, b, [(1, e), (0, top)])


HEX = re.compile(r'^#?([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$')
STUFF = {
    'limestone': '#ddd2b8',
    'sandstone': '#d3b98e',
    'marble': '#ece8df',
    'stone': '#cfc6b4',
    'granite': '#b9b4ab',
    'brick': '#b0694c',
    'red_brick': '#b0694c',
    'plaster': '#e8e0d0',
    'concrete': '#c9c7c1',
    'glass': '#a9bccb',
    'metal': '#a7adb0',
    'copper': '#7fa88f',
    'wood': '#a98460',
    'roof_tiles': '#b9603f',
    'slate': '#6e7479',
    'lead': '#8d9396',
    'gold': '#d2a83e',
    'tile': '#b9603f',
    'zinc': '#9aa3a8',
    'steel': '#a7adb0',
    'mirror': '#a9bccb',
    'bronze': '#7a6a4a',
    'gravel': '#bdb7a8',
    'tar_paper': '#77756f',
    'eternit': '#8f8f8c',
    'grass': '#8fa86a',
}


def colour(v, stuff=None):
    v = str(v or '').strip().lower().split(';')[0].replace(' ', '')
    if m := HEX.match(v):
        h = m.group(1)
        return '#' + (h if len(h) == 6 else ''.join(c * 2 for c in h))
    if v:
        try:
            from PIL import ImageColor

            r = ImageColor.getrgb(v.replace('_', '').replace('grey', 'gray'))
            return '#%02x%02x%02x' % tuple(int(c * 0.82 + 40) for c in r[:3])  # colour names are too loud for a map
        except ValueError:
            pass
    return STUFF.get(str(stuff or '').lower())


KEYS = 'building:part height min_height building:levels building:min_level roof:shape roof:height roof:levels roof:direction roof:orientation building:colour roof:colour building:material roof:material location layer roof:angle name'.split()


def one(tags, p, whole=None, level=3.4):
    """tags and polygon in metres of one part -> solids and the two colours"""
    g = tags.get
    rl = metres(g('roof:levels'))
    rh = metres(g('roof:height'))
    shape = g('roof:shape') or 'flat'
    rh = rh if rh is not None else rl * 2.8 if rl else None
    lv, ml = metres(g('building:levels')), metres(g('building:min_level'))
    top = metres(g('height'))
    b = metres(g('min_height'))
    b = b if b is not None else (ml or 0) * level
    if top is None:
        top = lv * level + (rh if rh is not None else 0 if shape == 'flat' else 2) if lv else whole
    if top is None or g('location') == 'underground' or g('building:part') == 'no':
        return []
    if g('building:part') == 'roof' and g('min_height') is None:
        b = max(b, top - (rh or 0) - 0.5)
    return [s for q in polygons(p) for s in roof(q, b, top, shape, rh, compass(g('roof:direction')), g('roof:orientation') == 'across')]
