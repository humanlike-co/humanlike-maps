# What the free map (OpenFreeMap) already draws where a monument stands: its plain blocks and pins step back. Reads vector tiles without any library.
import gzip, json, math, os, struct, urllib.request
import numpy as np, shapely
import osm

N = 2**14
world = lambda la, lo: (
    (lo + 180) / 360 * N,
    (0.5 - math.log((1 + math.sin(math.radians(la))) / (1 - math.sin(math.radians(la)))) / (4 * math.pi)) * N,
)
SIGHTS = set(
    'attraction monument castle museum art_gallery place_of_worship theatre stadium town_hall library historic information music'.split()
)


def get(x, y, src={}):
    os.makedirs(osm.KEEP + '/tiles', exist_ok=True)
    f = f'{osm.KEEP}/tiles/{x}-{y}.pbf'
    if not os.path.exists(f):
        go = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': osm.AGENT}), timeout=30).read()
        if not src:
            src['u'] = json.loads(go('https://tiles.openfreemap.org/planet'))['tiles'][0]
        d = go(src['u'].format(z=14, x=x, y=y))
        d = gzip.decompress(d) if d[:2] == b'\x1f\x8b' else d
        q = f'{f}.{os.getpid()}'
        open(q, 'wb').write(d)
        os.replace(q, f)
    return open(f, 'rb').read()


def fields(b):
    """protocol buffer -> (number, value)"""
    i, n = 0, len(b)

    def num():
        nonlocal i
        v = s = 0
        while True:
            c = b[i]
            i += 1
            v |= (c & 127) << s
            s += 7
            if c < 128:
                return v

    while i < n:
        k = num()
        t = k & 7
        if t == 0:
            yield k >> 3, num()
        elif t == 2:
            l = num()
            yield k >> 3, b[i : i + l]
            i += l
        else:
            l = 8 if t == 1 else 4
            yield k >> 3, b[i : i + l]
            i += l


def packed(b):
    out, v, s = [], 0, 0
    for c in b:
        v |= (c & 127) << s
        s += 7
        if c < 128:
            out.append(v)
            v = s = 0
    return out


def value(b):
    for k, v in fields(b):
        return v.decode() if k == 1 else struct.unpack('<f', v)[0] if k == 2 else struct.unpack('<d', v)[0] if k == 3 else v


def layer(b, want):
    """-> [(id, properties, rings or points in tile units)], extent"""
    for k, l in fields(b):
        if k != 3:
            continue
        L = list(fields(l))
        name = next(v.decode() for q, v in L if q == 1)
        if name != want:
            continue
        keys = [v.decode() for q, v in L if q == 3]
        vals = [value(v) for q, v in L if q == 4]
        out = []
        for q, v in L:
            if q != 2:
                continue
            f = dict(fields(v))
            t = packed(f.get(2, b''))
            g = packed(f.get(4, b''))
            x = y = i = 0
            R = []
            while i < len(g):
                c, n = g[i] & 7, g[i] >> 3
                i += 1
                if c == 7:
                    continue
                for _ in range(n):
                    x += (g[i] >> 1) ^ -(g[i] & 1)
                    y += (g[i + 1] >> 1) ^ -(g[i + 1] & 1)
                    i += 2
                    R.append([(x, y)]) if c == 1 else R[-1].append((x, y))
            out.append((f.get(1), {keys[a]: vals[b] for a, b in zip(t[::2], t[1::2])}, R))
        return out, next((v for q, v in L if q == 5), 4096)
    return [], 4096


def houses(at, reach):
    """the plain blocks around a point: (id, outline in metres around it, height)"""
    cx, cy = world(*at)
    m = 40075016.686 * math.cos(math.radians(at[0])) / N
    r = reach / m
    out = []
    for tx in range(int(cx - r), int(cx + r) + 1):
        for ty in range(int(cy - r), int(cy + r) + 1):
            L, k = layer(get(tx, ty), 'building')
            put = lambda p: ((tx + p[0] / k - cx) * m, -(ty + p[1] / k - cy) * m)
            for i, t, R in L:
                h = float(t.get('render_height') or 6)
                for q in R:
                    if len(q) > 2:
                        q = np.array([put(p) for p in q])
                        d = np.hypot(*np.clip(0, q.min(0), q.max(0)))
                        d < reach and out.append((i, shapely.make_valid(shapely.Polygon(q)), h))
    return out


LOOKS = {60: 0.577, 48: 0.9, 36: 1.376}  # tilt of the map -> how steeply it looks down
CAMERA = {
    60: (1.23, (1.55, 1.75, 1.95, 2.13)),
    48: (1.65, (1.35, 1.55, 1.7, 1.83)),
    36: (1.99, (1.1, 1.25, 1.45)),
}  # where the eye is, measured in the size of the monument: how high, how far


def side(at, g, high, want, own=(), more=()):
    """compass direction and tilt to look from: the wanted ones, or the nearest to them with no house in the way"""
    x0, y0, x1, y1 = g.bounds
    size = max(x1 - x0, y1 - y0)
    far = max(60, min(700, 2.2 * max(size, 1.25 * high, 38)))
    mid = np.array([(x0 + x1) / 2, (y0 + y1) / 2])
    H = []
    F = osm.Flat(*at)
    for q, L in more:  # the other monuments, with the heights of their models
        dx, dy = (q[1] - at[1]) * F.kx, (q[0] - at[0]) * F.ky
        if q != at and math.hypot(dx, dy) < 900:
            H += [(shapely.transform(p, lambda c: c + [dx, dy]).difference(g), h) for p, h in L if h > 3]
    gone = shapely.union_all([g, *(p for p, _ in H)])
    H += [
        (p, h) for i, p, h in houses(at, size * 0.7 + far) if i not in set(own) and h > 3 and p.intersection(gone).area < 0.4 * p.area
    ]  # no plain block stands where a model stands
    H = [(p, h) for p, h in H if not p.is_empty]
    hull = shapely.convex_hull(g)
    best = (9e9, want, 60)
    if not H:
        return want, 60
    P = np.array([p for p, _ in H], object)
    Z = np.array([h for _, h in H])
    T = shapely.STRtree(P)
    for o in (0, 20, -20, 40, -40, 60, -60, 85, -85, 110, -110, 140, -140, 180):
        a = math.radians(want + o)
        u, r = np.array([math.sin(a), math.cos(a)]), np.array([math.cos(a), -math.sin(a)])
        c = np.array(hull.exterior.coords) - mid
        w0, w1 = (c @ r).min(), (c @ r).max()
        hid = []
        for t in np.linspace(w0 * 0.85, w1 * 0.85, 9):
            s = mid + r * t
            line = shapely.LineString([s, s + u * (size + far)])
            inside = line.intersection(hull)
            e = inside.length and max(float(np.dot(np.array(q) - s, u)) for q in shapely.get_coordinates(inside))
            line = shapely.LineString([s + u * e, s + u * (e + far)])
            k = T.query(line, 'intersects')
            x = np.array([shapely.distance(shapely.Point(s + u * e), P[j].intersection(line)) for j in k])
            hid.append(
                [
                    float(np.clip((Z[k] - x * v) / (max(high, 6) + 0.35 * inside.length * v), 0, 1).max()) if len(k) else 0
                    for v in LOOKS.values()
                ]
            )  # of the front and, with less weight, of the roof behind it
        for v, tilt in zip(np.mean(hid, 0), LOOKS):
            e = max(size, 1.25 * high, 38)
            eye = shapely.points([mid + u * d * e for d in CAMERA[tilt][1]])
            inside = any(Z[j] > CAMERA[tilt][0] * e - 4 for j in T.query(eye, 'within')[1])  # an eye inside a house sees nothing
            best = min(
                best, (2 * inside + float(v) + (abs(o) / 180 * 0.6 + (60 - tilt) / 12 * 0.07) * (1 - 0.8 * float(v)), want + o, tilt)
            )  # hemmed in from all sides, every bit that shows counts
    return best[1] % 360, best[2]


def near(at, g, reach=9):
    """at = (lat, lon) of the middle, g = ground plan in metres around it -> ids of the houses under it, names of the pins on it"""
    cx, cy = world(*at)
    m = 40075016.686 * math.cos(math.radians(at[0])) / N
    w = g.buffer(reach)
    x0, y0, x1, y1 = w.bounds
    ids, names = set(), set()
    for tx in range(int(cx + x0 / m), int(cx + x1 / m) + 1):
        for ty in range(int(cy - y1 / m), int(cy - y0 / m) + 1):
            b = get(tx, ty)
            L, k = layer(b, 'building')
            put = lambda p: ((tx + p[0] / k - cx) * m, -(ty + p[1] / k - cy) * m)
            for i, _, R in L:
                P = [shapely.make_valid(shapely.Polygon([put(p) for p in r])) for r in R if len(r) > 2]
                if i and any(p.area and p.intersection(g).area > 0.5 * p.area for p in P):
                    ids.add(i)
            L, k = layer(b, 'poi')
            for _, t, R in L:
                if t.get('name') and t.get('class') in SIGHTS and w.contains(shapely.Point(put(R[0][0]))):
                    names.add(t['name'])
    return sorted(ids), sorted(names)


def under(at, P, skip=()):
    """at = (lat, lon), P = solids in metres around it, skip = ids already known -> a point in every house of the map a model stands in for, and the ids of those that share their object in the tiles with few others"""
    cx, cy = world(*at)
    m = 40075016.686 * math.cos(math.radians(at[0])) / N
    low = [(min(p[0]) if isinstance(p[0], list) else p[0], shapely.make_valid(shapely.Polygon(p[2][0]))) for p in P]
    foot = shapely.union_all([g.buffer(0.6) for _, g in low])
    hull = foot.convex_hull
    x0, y0, x1, y1 = hull.buffer(40).bounds
    skip = set(skip)
    points, few = [], {}
    for tx in range(int(cx + x0 / m), int(cx + x1 / m) + 1):
        for ty in range(int(cy - y1 / m), int(cy - y0 / m) + 1):
            L, k = layer(get(tx, ty), 'building')
            put = lambda p: ((tx + p[0] / k - cx) * m, -(ty + p[1] / k - cy) * m)
            for i, t, R in L:
                R = [np.array([put(p) for p in r]) for r in R if len(r) > 2]
                turn = [((r[:, 0] * np.roll(r[:, 1], -1) - np.roll(r[:, 0], -1) * r[:, 1]).sum()) for r in R]
                R = [shapely.make_valid(shapely.Polygon(r)) for r, a in zip(R, turn) if a * turn[0] > 0]
                high = float(t.get('render_height') or 5)  # a courtyard turns the other way
                if i in skip:
                    few[i] = max(few.get(i, 0), len(R))
                for g in R:
                    if not g.area or not g.intersects(hull):
                        continue
                    on = shapely.union_all([q for z, q in low if z < high - 1 and q.intersects(g)]).buffer(0.6)
                    share = g.intersection(on).area / g.area  # what stands under a bridge stays
                    if share <= 0.5 and not (i in skip and (len(R) == 1 or g.intersection(hull).area > 0.5 * g.area)):
                        continue
                    c = shapely.get_coordinates(shapely.maximum_inscribed_circle(max(shapely.get_parts(g), key=lambda q: q.area), 0.2))[0]
                    if not any(g.contains(shapely.Point(q)) for q in points):
                        points.append([round(float(v), 1) for v in c])
    return points, [i for i in sorted(skip) if 0 < few.get(i, 0) <= 12]
