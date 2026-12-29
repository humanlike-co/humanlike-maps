# Claude names the shapes, the laser sets their sizes: every shape is moved, raised and stretched until the clay lies on the height picture.
# The building stays in one piece: what stands on something goes with it, columns reach what they carry, mirror images stay mirror images, small things only follow.
import math, time
from copy import deepcopy
import numpy as np, shapely
from scipy import ndimage
from shapely.geometry import Polygon

ROUND = ('cylinder', 'cone', 'dome', 'onion')
BENT = ('gable', 'hip', 'pyramid', 'cone', 'dome', 'onion')


def one(s, X, Y, inner):
    k, a, z = s['k'], s['a'], s['z']
    if k == 'outline':
        return np.where(inner >= abs(s.get('in') or 0), z, 0.0)
    if k in ('row', 'ring'):
        return np.zeros_like(X)
    w = max(abs(s['w']), 0.3)
    d = max(abs(s.get('d') or w), 0.3)
    e = min(max(s.get('e', z), a), z)
    h = z - e
    t = math.radians(s.get('t') or 0)
    u, v = X - s['x'], Y - s['y']
    u, v = u * math.cos(t) + v * math.sin(t), v * math.cos(t) - u * math.sin(t)
    if k in ROUND:
        q = np.hypot(u / (w / 2), v / (d / 2))
        f = (
            z
            if k == 'cylinder'
            else e + h * (1 - q)
            if k == 'cone'
            else e + h * np.sqrt(np.clip(1 - q * q, 0, 1))
            if k == 'dome'
            else e + h * np.clip(1 - q, 0, 1) ** 0.8
        )
        return np.where(q <= 1, f, 0.0)
    p, q = np.abs(u) / (w / 2), np.abs(v) / (d / 2)
    r = s.get('ridge') or ('x' if w >= d else 'y')
    f = (
        z
        if k in ('box', 'arch')
        else e + h * (1 - (q if r == 'x' else p))
        if k == 'gable'
        else e + h * (1 - np.maximum(p, q))
        if k == 'pyramid'
        else e + h * np.minimum(1, np.minimum(w / 2 - np.abs(u), d / 2 - np.abs(v)) / (min(w, d) / 2))
    )
    return np.where((p <= 1) & (q <= 1), f, 0.0)


def rise(s, X, Y, inner):
    """height of a shape with its mirror images at every point, 0 where it is not"""
    import ai

    return np.max([one(c, X, Y, inner) for c in ai.copies(s)], 0)


def spot(s):
    return ((s['x'] + s['x2']) / 2, (s['y'] + s['y2']) / 2) if s['k'] == 'row' else (s.get('x', 0), s.get('y', 0))


def tree(S, H, X, Y):
    """who stands on whom, and which columns carry what"""
    up = [None] * len(S)
    load = [None] * len(S)
    for j, s in enumerate(S):
        x, y = spot(s)
        near = (
            (H[j] > 0)
            if s['k'] not in ('row', 'ring')
            else np.hypot(X - x, Y - y) < max(1.5, s.get('R', 0))
            if s['k'] == 'ring'
            else (np.abs(X - x) <= abs(s['x2'] - s['x']) / 2 + 1) & (np.abs(Y - y) <= abs(s['y2'] - s['y']) / 2 + 1)
        )
        if not near.any():
            continue
        if s['a'] > 0.5:
            c = [
                (float((H[i][near] > 0).mean()) - 0.08 * abs(o['z'] - s['a']), i)
                for i, o in enumerate(S)
                if i != j and o['k'] not in ('row', 'ring') and (o['a'], i) < (s['a'], j) and o['z'] > s['a'] - 1.3
            ]
            c = max(c, default=(0, None))
            up[j] = c[1] if c[0] > 0.3 else None
        if s['k'] in ('row', 'ring'):
            c = [
                (float((H[i][near] > 0).mean()) - 0.2 * abs(o['a'] - s['z']), i)
                for i, o in enumerate(S)
                if o['k'] not in ('row', 'ring', 'outline') and abs(o['a'] - s['z']) < 1.6
            ]
            c = max(c, default=(0, None))
            load[j] = c[1] if c[0] > 0.2 else None
    kids = [[j for j in range(len(S)) if up[j] == i] for i in range(len(S))]

    def below(i, seen):
        for j in kids[i]:
            if j not in seen:
                seen.append(j)
                below(j, seen)
        return seen

    return up, load, [below(i, []) for i in range(len(S))]


def tune(S, g, at, cap=12.0, reach=4.0):
    """S = Claude's shapes in the building's own axes, g = outline in the same axes, at(X, Y) = laser height there -> new shapes, mean difference before and after"""
    S = deepcopy(S)
    b = g.bounds
    r = max(0.5, math.sqrt((b[2] - b[0]) * (b[3] - b[1]) / 22000))
    X, Y = np.meshgrid(np.arange(b[0] + r / 2, b[2], r), np.arange(b[1] + r / 2, b[3], r))
    inn = shapely.contains_xy(g, X, Y)
    X, Y = X[inn], Y[inn]
    inner = shapely.distance(shapely.points(X, Y), g.boundary)
    H = np.array([rise(s, X, Y, inner) for s in S])
    full = H.max(0)
    up, load, sub = tree(S, H, X, Y)
    start = deepcopy(S)
    # the scan and the outline may lie a few metres apart
    cost = lambda h, T: float(np.minimum(np.abs(h - T), cap).mean())
    c0 = cost(full, at(X, Y))
    best = (c0, 0, 0)
    for st in (2.0, 1.0, 0.5):
        x0, y0 = best[1:]
        best = min(
            [best]
            + [
                (cost(full, at(X + x0 + i * st, Y + y0 + j * st)) + 0.01 * math.hypot(x0 + i * st, y0 + j * st), x0 + i * st, y0 + j * st)
                for i in range(-2, 3)
                for j in range(-2, 3)
                if max(abs(x0 + i * st), abs(y0 + j * st)) <= reach
            ]
        )
    T = at(X + best[1], Y + best[2])
    c1 = now = cost(full, T)
    n = len(X)
    share = [float((h > 0).mean()) for h in H]
    big = [
        i
        for i, s in enumerate(S)
        if s['k'] not in ('row', 'ring')
        and s['z'] > 4
        and share[i] * g.area > max(8, 0.012 * g.area)
        and min(s.get('w', 9), s.get('d', 9)) > 2.4
    ]
    if g.area < 250 or c1 < 0.7:
        return S, round(c0, 2), round(now, 2)

    def move(j, a, q):
        """-> the shapes that change, already changed; None if it goes too far"""
        s, o = S[j], start[j]
        ch = {j: dict(s)}
        c = ch[j]
        k = s['k']
        lift = 0
        if a in 'xy':
            for i in sub[j] + [i for i in range(len(S)) if load[i] == j or load[i] in sub[j]]:
                ch.setdefault(i, dict(S[i]))
            for i, c in ch.items():
                if a in c:
                    c[a] += q
                if a + '2' in c:
                    c[a + '2'] += q
                if 'm' + a in c and 'm' + a not in s and i != j:
                    c['m' + a] += q
            if abs(ch[j][a] - o[a]) > max(3, 0.25 * o['w']):
                return None
            return ch
        if a == 'z':
            c['z'] += q
            lift = q
        elif a == 'up':
            c['z'] += q
            c['e'] = c.get('e', s['z']) + q
            lift = q
        elif a == 'e':
            c['e'] = min(c['e'] + q, c['z'])
        elif a == 'r':
            c['w'] += q
        elif a == 'in':
            c['in'] = (c.get('in') or 0) + q
        elif a not in c:
            return None  # a row of columns has no depth
        else:
            c[a] += q
        if a in 'wdr' and k != 'outline':
            for x, w in (('x', 'w'), ('y', 'd')) if a == 'r' else (('x', 'w'),) if a == 'w' else (('y', 'd'),):
                f = 1 + q / max(1, s.get(w) or s['w'])
                for i in sub[j]:
                    if s.get('t') or S[i]['k'] in ('row', 'ring'):
                        continue
                    v = ch.setdefault(i, dict(S[i]))
                    v[x] = s[x] + (v[x] - s[x]) * f
                    if (v.get(w) or v['w']) > 0.6 * (s.get(w) or s['w']) and S[i]['k'] not in ROUND:
                        v[w] = v[w] * f
        if 'e' in c and k not in BENT:
            c.pop('e')
        if c['z'] < c['a'] + 0.3 and c['a'] > 0:
            c['a'] = max(0, c['z'] - 0.5)
        if c['z'] < c['a'] + 0.3 or ('e' in c and c['e'] < min(c['a'], o['e'])) or c.get('in', 0) < 0:
            return None
        for x in ('w', 'd'):
            if x in c and k != 'outline' and (abs(c[x] - o[x]) > max(2.5, 0.3 * o[x]) or c[x] < 1):
                return None
        if 'e' in o and c['z'] - c['e'] > 2.2 * max(o['z'] - o['e'], 1.5):
            return None
        if lift:
            for i in sub[j]:
                ch.setdefault(i, dict(S[i]))
                [ch[i].__setitem__(x, ch[i][x] + lift) for x in ('a', 'e', 'z') if x in ch[i]]
            for i, l in enumerate(load):
                if l in ch and l != j and S[i]['k'] in ('row', 'ring') and ch[l]['a'] != S[l]['a']:
                    v = ch.setdefault(i, dict(S[i]))
                    v['z'] += lift if i not in sub[j] else 0
            if any(v['z'] < v['a'] + 0.2 for v in ch.values()):
                return None
        return ch

    for step in (3.0, 1.5, 0.8, 0.4):
        for _ in range(2):
            was = now
            for j in sorted(big, key=lambda j: -share[j]):
                k = S[j]['k']
                for a in [
                    'up' if k in BENT else 'z',
                    *(['z', 'e'] if k in BENT else []),
                    *(['x', 'y'] if k != 'outline' else ['in'] if S[j].get('in') else []),
                    *(['r'] if k in ROUND else ['w', 'd'] if k != 'outline' else []),
                ]:
                    for sg in (1, -1):
                        while True:
                            ch = move(j, a, step * sg)
                            if ch is None:
                                break
                            N = {i: rise(c, X, Y, inner) for i, c in ch.items() if c['k'] not in ('row', 'ring')}
                            rest = [i for i in range(len(S)) if i not in N]
                            c = cost(np.maximum(H[rest].max(0) if rest else 0, np.max(list(N.values()), 0)), T)
                            if now - c < max(0.0015, 0.1 * share[j] * step * (1 if a in ('z', 'up', 'e') else 0.5)):
                                break
                            now = c
                            [S.__setitem__(i, q) for i, q in ch.items()]
                            for i, h in N.items():
                                H[i] = h
            if was - now < 0.01:
                break
    # what lost its footing is left out: better nothing than something in the air
    high = H.max(0)
    last = [
        i
        for i, s in enumerate(S)
        if s['k'] != 'outline'
        and s['a'] > 1
        and up[i] is not None
        and H[i].any()
        and float((np.max(np.delete(H, i, 0), 0)[H[i] > 0] > s['a'] - 1.2).mean()) < 0.25
    ]
    return [s for i, s in enumerate(S) if i not in last], round(c0, 2), round(now, 2)


def laser(i, a, m):
    """the scan of a prepared monument as a function in the building's own axes; its outline shift taken from the roof edges"""
    import scans

    Z = i['Z'][0]
    n = Z.shape[0]
    half = i['half'] + 8
    r = 2 * half / n
    if 'snap' not in i:
        i['snap'] = scans.snap(
            Z,
            (-half, -half, half, half),
            [np.array(i['big'].exterior.coords)[:-1]] + [np.array(q.coords)[:-1] for q in i['big'].interiors if Polygon(q).area > 6],
        )
    dx, dy = i['snap']
    c, s = math.cos(math.radians(a)), math.sin(math.radians(a))

    def at(X, Y):
        x, y = X + m[0], Y + m[1]
        e, o = x * c - y * s + dx, x * s + y * c + dy
        return Z[np.clip(((half - o) / r).astype(int), 0, n - 1), np.clip(((e + half) / r).astype(int), 0, n - 1)]

    return at, (dx, dy)
