# Windows for bare walls. One short question to Claude for a whole city (what do the walls of each building look like?), the rest is drawn by rule with walls.py.
# At night the painted windows shine: the map layer reads the light from the picture's alpha.
import hashlib, json, math, os, re
import numpy as np, shapely
from PIL import Image
import osm, walls

FIELDS = 'z0 z1 storey bay w h'.split()


def small(i):
    return (
        i.get('n', 9) < 8 and bool(i.get('photo')) and i.get('sure', True)
    )  # little known, but with a photo that shows it: then Claude looks at it


def key(i):
    return i['q'] + ('|seen' if small(i) else '')


def note(q, city):
    return f'{osm.KEEP}/walls-{hashlib.sha1((q + city).encode()).hexdigest()[:14]}.json'


def pictures(items):
    """a small photo of every little known building, each with its number"""
    import ai, base64, io

    out = []
    for k, i in enumerate(items):
        if not small(i):
            continue
        try:
            m = Image.open(ai.photo(i)).convert('RGB')
            m.thumbnail((420, 420))
            f = io.BytesIO()
            m.save(f, 'JPEG', quality=80)
            out += [
                {'type': 'text', 'text': f'Photo of number {k + 1}:'},
                {
                    'type': 'image',
                    'source': {'type': 'base64', 'media_type': 'image/jpeg', 'data': base64.b64encode(f.getvalue()).decode()},
                },
            ]
        except Exception:
            pass
    return out


def ask(items, city, high, model='claude-sonnet-5-6', prices=(2, 10)):
    """the pattern on the walls of each building; asked once for all, kept for each. high(i) = its height if the map knows it"""
    new = [i for i in items if not os.path.exists(note(key(i), city))]
    if new:
        import anthropic

        r = anthropic.Anthropic().messages.create(
            model=model,
            max_tokens=9000,
            output_config={'effort': 'low'},
            messages=[
                {
                    'role': 'user',
                    'content': pictures(new)
                    + [
                        {
                            'type': 'text',
                            'text': f"""Small 3D models of buildings in {city} for a city map. A script paints one regular pattern on their bare outer walls, so that each is recognised and looks true. For each building answer one line, nothing else:
number pattern z0 z1 storey bay width height top
pattern: windows (rows of windows), strips (upright window strips, as on old skyscrapers), glass (glass wall with bars), arches (rows of open arches, as on an arena or an aqueduct), columns (columns or slim piers standing close together all around), none (bare, sculpted or open walls: fortress walls, gates, obelisks, bridges, lattice towers, ruins, roofs down to the ground).
z0 z1: from which to which height above the ground the pattern runs, in metres. storey: metres from one row to the next. bay: metres from axis to axis. width height: of one opening in metres (for columns: of one column). top: flat, round or pointed.
Use the real values of the building as you know it or as its photo shows it, and the pattern that covers most of its walls. For none only the number and the word.
"""
                            + '\n'.join(
                                f'{k + 1} {i["en"]}'
                                + (' (as it stands today, the old one is gone)' if i.get('gone') else '')
                                + (f', {high(i):.0f} m high' if high(i) else '')
                                for k, i in enumerate(new)
                            ),
                        }
                    ],
                }
            ],
        )
        t = ''.join(b.text for b in r.content if b.type == 'text')
        cost = (r.usage.input_tokens * prices[0] + r.usage.output_tokens * prices[1]) / 1e6
        got = {}
        for m in re.finditer(r'(?m)^\W*(\d+)\W+(windows|strips|glass|arches|columns|none)\b([^\n]*)', t):
            v = [float(x) for x in re.findall(r'(?<![\w.])\d+(?:\.\d+)?', m[3])]
            k = int(m[1]) - 1
            if 0 <= k < len(new) and (m[2] == 'none' or len(v) >= 6):
                got[k] = dict(
                    kind=m[2],
                    **(dict(zip(FIELDS, v), top=(re.findall('flat|round|pointed', m[3]) or ['flat'])[-1]) if m[2] != 'none' else {}),
                )
        for k, i in enumerate(new):
            json.dump(
                dict(got.get(k, {'kind': 'none', 'missing': True}), name=i['en'], dollars=cost / len(new)), open(note(key(i), city), 'w')
            )
    return {i['q']: json.load(open(note(key(i), city))) for i in items}


def edges(P):
    """for every edge of every solid's outer ring: height of its top, height up to which something else covers it, length"""
    G = [shapely.make_valid(shapely.Polygon(p[2][0], [r for r in p[2][1:] if len(r) > 2])) for p in P]
    T = shapely.STRtree(G)
    C = [(np.concatenate([np.asarray(r) for r in R]), np.asarray(z)) if isinstance(z, list) else (None, z) for _, z, R in P]
    foot = [min(p[0]) if isinstance(p[0], list) else p[0] for p in P]
    out = []
    for k, (_, z, R) in enumerate(P):
        r = np.asarray(R[0])
        n = len(r)
        e = np.roll(r, -1, 0) - r
        L = np.hypot(*e.T) + 1e-9
        turn = 1 if (r[:, 0] * np.roll(r[:, 1], -1) - np.roll(r[:, 0], -1) * r[:, 1]).sum() > 0 else -1
        q = r + e / 2 + 0.12 * turn * np.stack([e[:, 1], -e[:, 0]], 1) / L[:, None]
        own = (np.asarray(z[:n]) + np.roll(z[:n], -1)) / 2 if isinstance(z, list) else np.full(n, float(z))
        low = np.full(n, max(0.0, foot[k]))
        for a, c in zip(*T.query(shapely.points(q), predicate='within')):
            if c != k and foot[c] < foot[k] + 0.3:
                low[a] = max(low[a], C[c][1] if C[c][0] is None else C[c][1][np.hypot(*(C[c][0] - q[a]).T).argmin()])
        out.append((own, low, L))
    return out


def openwork(P, tint):
    """wheels, free arches: thin things with real air below them -> their numbers. They get no windows, and steel instead of white, which nobody would see on a pale map"""
    G = [shapely.make_valid(shapely.Polygon(p[2][0], [r for r in p[2][1:] if len(r) > 2])) for p in P]
    T = shapely.STRtree(G)
    foot = [min(p[0]) if isinstance(p[0], list) else p[0] for p in P]
    top = [max(p[1]) if isinstance(p[1], list) else p[1] for p in P]
    L = {}
    solid = set()
    for k, g in enumerate(G):
        if g.is_empty:
            continue
        x = g.minimum_rotated_rectangle
        side = min(np.hypot(*np.diff(np.array(x.exterior.coords), axis=0)[:2].T)) if x.geom_type == 'Polygon' else 0
        if side >= 10 and top[k] - foot[k] > 3:
            solid.add(tint[k][0])  # the colour of a real wall: its thin things are pinnacles
        if side < 10:
            under = max(
                (min(top[c], foot[k]) for c in T.query(g.representative_point(), predicate='within') if c != k and foot[c] < foot[k] - 0.5),
                default=0,
            )
            L.setdefault(tint[k][0], []).append((k, foot[k] - under > 5))
    return {
        k
        for c, v in L.items()
        if c not in solid
        and len(v) > 7
        and sum(a for _, a in v) >= 0.4 * sum(foot[k] > 2 for k, _ in v) > 0
        and max(top[k] for k, _ in v) - min(foot[k] for k, _ in v) > 20
        for k, _ in v
    }


def middle(v, w, part=0.5):
    o = np.argsort(v)
    c = np.cumsum(w[o])
    return float(v[o][min(len(v) - 1, np.searchsorted(c, c[-1] * part))])


def pattern(c, s, lo, H, free, tall):
    """draws the pattern on a canvas that shows the wall from height lo up, H metres; below free metres most of it is hidden"""
    k, bay, storey = s['kind'], min(max(s['bay'], 1.2), 14), min(max(s['storey'], 2.6), 30)
    arch = {'round': True, 'pointed': 'pointed'}.get(s['top'], False)
    w = min(max(s['w'], 0.5), 0.8 * bay)
    a, b = s['z0'] - lo, s['z1'] - lo
    if k == 'glass':
        c.curtain(0, H, bay, storey, walls_hex(c), bars=dark(walls_hex(c), 0.72))
        return
    a = a if free + 0.4 < a < H - 2.4 else free + min(1.0, 0.12 * (H - free))
    b = b if a + 2.2 < b < H - 0.3 else H - min(1.0, 0.1 * H)
    glass = mix(walls.GLASS, walls_hex(c), 0.34 if k == 'strips' else 0.2)  # softened with the colour of the wall: clay, not a photograph
    if k == 'strips':
        c.strips(a if tall else 0.3, H - 0.6, bay, min(w, 0.55 * bay), storey, glass=glass)
        return
    if k == 'columns':
        c.columns(a, b, bay, w, dark=mix(walls.DARK, walls_hex(c), 0.25))
        c.band(min(b + 0.1, H - 0.6), 0.5)
        return
    n = max(1, round((b - a) / storey))
    cell = (b - a) / n
    h = min(max(s['h'], 0.7), 0.8 * cell)
    w = min(w, 1.6 * h)
    if k == 'arches':
        [c.arches(a + cell * r + 0.06 * cell, bay, w, h, dark=mix(walls.DARK, walls_hex(c), 0.2), arch=arch or True) for r in range(n)]
        [c.band(a + cell * (r + 1) - 0.3, 0.4) for r in range(n) if cell > 5]
        return
    c.windows(a, b, bay, cell, w, h, arch, glass=glass)
    H < 60 and c.band(H - 0.55, 0.45)


walls_hex = lambda c: c.colour


def mix(a, b, t):
    return '#%02x%02x%02x' % tuple(round(int(a[k : k + 2], 16) * (1 - t) + int(b[k : k + 2], 16) * t) for k in (1, 3, 5))


def dark(h, f):
    return '#%02x%02x%02x' % tuple(int(int(h[k : k + 2], 16) * f) for k in (1, 3, 5))


def paint(P, tint, s, E, most=6, budget=200_000, bare=()):
    """-> picture of all wall pieces, where each lies (faces), which solid wears which (wear), as the map layer wants them; None if the walls stay bare"""
    if not s or s['kind'] == 'none':
        return None
    big = max(P, key=lambda p: shapely.Polygon(p[2][0]).area)
    r = np.array(shapely.Polygon(big[2][0]).minimum_rotated_rectangle.exterior.coords)
    e = np.diff(r, axis=0)[:2]
    e = e[np.hypot(*e.T).argmax()]
    deg = math.degrees(math.atan2(e[1], e[0]))
    a = math.radians(deg)
    M = np.array([[math.cos(a), -math.sin(a)], [math.sin(a), math.cos(a)]])
    G = {}
    W = []  # what shows of the walls: solid, from, to, square metres, ring
    for n, ((b, z, R), (own, low, L)) in enumerate(zip(P, E)):
        m = own - low > 2.4
        q = np.asarray(R[0])
        x = shapely.Polygon(q).minimum_rotated_rectangle
        side, wide = sorted(np.hypot(*np.diff(np.array(x.exterior.coords), axis=0)[:2].T)) if x.geom_type == 'Polygon' else (0, 0)
        if n in bare or wide < 6 or side < 4 and wide < 10 or L[m].sum() < 6:
            continue
        lo, hi = middle(low[m], L[m], 0.12), middle(own[m], L[m])  # from where most of it shows; base = the lowest spot that shows
        if wide < 9 and hi - lo > 2.6 * wide and s['kind'] != 'glass':
            continue  # a minaret, a slim turret, a chimney
        c = (q.min(0) + q.max(0)) / 2
        d = np.hypot(*(q - c).T)
        W.append(
            (
                n,
                lo,
                hi,
                float(low[m].min()),
                float((L * (own - low))[m].sum()),
                (*c, d.mean()) if len(q) >= 14 and d.max() < 1.13 * d.min() and L.max() < 0.55 * d.max() else None,
            )
        )
    if not W:
        return None
    top = max(w[2] for w in W)
    tall = s['kind'] in ('strips', 'glass') or top > 45 and s['kind'] == 'windows' and s['z1'] > 35
    for n, lo, hi, base, area, ring in W:
        if not tall and hi < s['z0'] + 0.6 * s['h']:
            continue  # a base below the first row stays bare
        key = (tint[n][0], ring and tuple(round(v) for v in ring), 0 if tall else round(lo), 0 if tall else round(hi))
        g = G.setdefault(key, dict(n=[], lo=1e9, base=1e9, hi=0, area=0, ring=ring))
        g['n'].append(n)
        g['lo'] = min(g['lo'], 0 if tall else lo)
        g['base'] = min(g['base'], 0 if tall else base)
        g['hi'] = max(g['hi'], hi, float(max(E[n][0])) if tall else 0)
        g['area'] += area
    if not G:
        return None
    G = sorted(G.values(), key=lambda g: -g['area'])
    G = [g for g in G if g['area'] > 0.025 * sum(g['area'] for g in G)][:most]
    for g in G:
        if g['ring']:
            g['at'] = (*g['ring'][:2], 0)
            g['w'] = 2 * math.pi * g['ring'][2]
            continue
        q = np.concatenate([np.asarray(P[n][2][0]) for n in g['n']]) @ M
        c = (q.min(0) + q.max(0)) / 2
        g['at'] = (*(M @ c), deg)
        far = 0
        for n in g['n']:
            for r in P[n][2]:
                q = np.asarray(r) @ M - c
                v = np.roll(q, -1, 0) - q
                l = np.hypot(*v.T) + 1e-9
                u = v / l[:, None]
                far = max(far, np.abs((q * u).sum(1)).max(), np.abs(((q + v) * u).sum(1)).max())
        g['w'] = 2 * far + 0.2
    px = min(9, math.sqrt((budget * (1.5 if tall else 1)) / sum(g['w'] * (g['hi'] - g['base']) for g in G)))
    pics = []
    for k, g in enumerate(G):
        c = walls.Canvas(g['w'], g['hi'] - g['base'], min(px, 1800 / g['w']), tint[g['n'][0]][0], None, 1, k + 3)
        c.colour = tint[g['n'][0]][0]
        pattern(c, s, g['base'], g['hi'] - g['base'], g['lo'] - g['base'], tall)
        pics.append(c.finish())
    pad = 3
    width = max(max(p.width for p in pics) + 2 * pad, int(1.12 * math.sqrt(sum((p.width + 2 * pad) * (p.height + 2 * pad) for p in pics))))
    spot = {}
    x = y = row = 0
    for k in sorted(range(len(pics)), key=lambda k: -pics[k].height):  # side by side, the high ones first
        w, h = pics[k].width + 2 * pad, pics[k].height + 2 * pad
        if x + w > width:
            x, y, row = 0, y + row, 0
        spot[k] = (x, y)
        x += w
        row = max(row, h)
    height = max(
        y + row,
        *(math.ceil(spot[k][1] + pad + 1 + (p.height - 1) / (1 - min(g['base'] / g['hi'], 0.8))) for k, (g, p) in enumerate(zip(G, pics))),
    )
    width = max(x + pics[k].width + 2 * pad for k, (x, _) in spot.items())
    A = np.empty((height, width, 4), 'uint8')
    A[:] = np.asarray(pics[0])[-1, 0]
    A[..., 3] = 255
    faces = []
    wear = [-1] * len(P)  # gaps in the colour of the wall, so nothing white bleeds in from far away
    for k, (g, p) in enumerate(zip(G, pics)):
        x, y = spot[k]
        q = np.pad(np.asarray(p), ((pad, pad), (pad, pad), (0, 0)), 'edge')
        A[y : y + q.shape[0], x : x + q.shape[1]] = q
        u0, u1, v0, v1 = (
            (x + pad + 0.5) / width,
            (x + pad + p.width - 0.5) / width,
            (y + pad + 0.5) / height,
            (y + pad + p.height - 0.5) / height,
        )
        box = [round(v, 5) for v in (u0, v0, u1, min(1, v0 + (v1 - v0) / (1 - g['base'] / g['hi'])))] + [round(g['w'], 2)]
        faces.append(
            dict(
                at=[round(float(v), 2) for v in g['at']],
                round=round(float(g['ring'][2]), 2) if g['ring'] else 0,
                h=round(g['hi'], 2),
                front=box,
                **({} if g['ring'] else dict(side=box)),
            )
        )
        for n in g['n']:
            wear[n] = k
    return Image.fromarray(A, 'RGBA'), faces, wear
