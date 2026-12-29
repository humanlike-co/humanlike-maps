# Which side is the front? A photo does not say it. Four free hints for Claude: where volunteers marked the main entrance, where the photo was taken,
# from where other people photographed the building, and which streets and squares run along which of its sides.
import math, re, urllib.parse
import numpy as np, shapely
import osm, tiles

DB = 'https://qlever.dev/api/wikimedia-commons'
HEAD = (
    'PREFIX wdt: <http://www.wikidata.org/prop/direct/> PREFIX wd: <http://www.wikidata.org/entity/> PREFIX schema: <http://schema.org/> '
)
WINDS = 'north north-east east south-east south south-west west north-west'.split()
wind = lambda d: WINDS[round(d % 360 / 45) % 8]


def know(I):
    """four questions for all buildings together -> i['doors'] (place, kind) and i['road'] from OpenStreetMap; i['stood'], from where people photographed it, and i['own'], from where its own photo was taken, from an open copy of the database of Wikimedia Commons. Places are (lat, lon)"""
    at = lambda t: (lambda m: m and (float(m[2]), float(m[1])))(re.match(r'POINT\s*\(([-\d.]+) ([-\d.]+)\)', t, re.I))
    values = lambda v, L: f'VALUES ?{v} {{ ' + ' '.join(sorted(set(L))) + ' }'
    full = lambda u: (
        u
        if u.startswith('http')
        else 'http://commons.wikimedia.org/wiki/Special:FilePath/'
        + urllib.parse.quote(urllib.parse.unquote(u.split('FilePath/')[-1]), safe='')
    )
    S = [i for i in I if i.get('shape')]
    O = {i['q']: 'https://www.openstreetmap.org/' + i['shape']['o'] for i in S if re.fullmatch(r'(way|relation)/\d+', i['shape']['o'])}
    U = {i['q']: full(i['photo']) for i in I if 'FilePath/' in (i.get('photo') or '')}
    Q = [i['q'] for i in I if re.fullmatch(r'Q\d+', i['q'])]

    def rows(what, L, f):
        try:
            return f() if L else []
        except Exception as e:
            print(f'    {what} not known:', repr(e)[:120], flush=True)
            return []

    box = lambda: shapely.to_wkt(shapely.union_all([shapely.box(*i['shape']['s'].buffer(3e-5).bounds) for i in S]), rounding_precision=6)
    road = {
        r['o']: r['s']
        for r in rows(
            'addresses',
            O,
            lambda: osm.osm('SELECT ?o ?s WHERE { ' + values('o', [f'<{o}>' for o in O.values()]) + ' ?o osmkey:addr:street ?s }'),
        )
    }
    door = [
        (at(r['w']), r['e'])
        for r in rows(
            'entrances',
            S,
            lambda: osm.osm(
                f'SELECT ?e ?w WHERE {{ ?n osmkey:entrance ?e . ?n geo:hasGeometry/geo:asWKT ?w . FILTER(geof:sfWithin(?w, "{box()}"^^geo:wktLiteral)) }}'
            ),
        )
    ]
    many, own = (
        {},
        {
            r['u']: at(r['c'])
            for r in rows(
                'places of the photos',
                U,
                lambda: osm.ask(
                    DB,
                    HEAD + 'SELECT ?u ?c WHERE { ' + values('u', [f'<{u}>' for u in U.values()]) + ' ?f schema:url ?u . ?f wdt:P1259 ?c }',
                ),
            )
        },
    )
    for r in rows(
        'places of photographers',
        Q,
        lambda: osm.ask(DB, HEAD + 'SELECT ?q ?c WHERE { ' + values('q', ['wd:' + q for q in Q]) + ' ?f wdt:P180 ?q . ?f wdt:P1259 ?c }'),
    ):
        many.setdefault(r['q'].rsplit('/', 1)[-1], []).append(at(r['c']))
    for i in I:
        i['stood'] = [p for p in many.get(i['q'], []) if p]
        i['own'] = own.get(U.get(i['q']))
        i['road'] = road.get(O.get(i['q']))
        w = i['shape']['s'].buffer(3e-5) if i.get('shape') else None
        i['doors'] = [(p, e) for p, e in door if p and w is not None and w.intersects(shapely.Point(p[1], p[0]))]


def entrances(i):
    """its main entrances on the outer wall: [(place in metres, direction the wall looks in)]; any entrance where none is called the main one and there are only one or two"""
    g = i['g']
    E = [r for p in shapely.get_parts(g) for r in [p.exterior]]
    D = [(i['F'](shapely.Point(p[1], p[0])), e) for p, e in i.get('doors') or []]
    D = [p for p, e in D if e == 'main'] or (lambda L: L if len(L) < 3 else [])([p for p, e in D if e == 'yes'])
    out = []
    for p in D:
        r = min(E, key=p.distance)
        s = r.project(p)
        u, v = r.interpolate(max(s - 0.6, 0)), r.interpolate(min(s + 0.6, r.length))
        n = np.array([v.y - u.y, u.x - v.x])
        l = np.hypot(*n)
        q = r.interpolate(s)
        if r.distance(p) > 2.5 or l < 0.1:
            continue
        n = n / l * (-1 if g.contains(shapely.Point(q.x + 0.7 * n[0] / l, q.y + 0.7 * n[1] / l)) else 1)
        out.append(((q.x, q.y), math.degrees(math.atan2(*n)) % 360))
    return out[:3]


def spot(i, p):
    """a place -> how far from the middle of the building in metres, in which direction; None if it is no place to photograph it from"""
    x, y = shapely.get_coordinates(i['F'](shapely.Point(p[1], p[0])))[0]
    b = i['g'].bounds
    x, y = x - (b[0] + b[2]) / 2, y - (b[1] + b[3]) / 2
    d = math.hypot(x, y)
    half = max(b[2] - b[0], b[3] - b[1]) / 2
    return (d, math.degrees(math.atan2(x, y)) % 360, x, y) if d > max(8, 0.55 * half) and d < max(160, 3.2 * half) else None


def crowd(i):
    """the side most photographers stand on: direction, number of different spots, how much they agree (0 to 1)"""
    C = {}
    for s in filter(None, (spot(i, p) for p in i.get('stood') or [])):
        k = (round(s[2] / 8), round(s[3] / 8))
        C[k] = C.get(k, 0) + 1
    C = {k: min(n, 3) ** 0.5 for k, n in C.items() if any(k)}
    x, y = (sum(k[j] / math.hypot(*k) * w for k, w in C.items()) for j in (0, 1))
    return (math.degrees(math.atan2(x, y)) % 360, len(C), math.hypot(x, y) / sum(C.values())) if C else (0, 0, 0)


def streets(i, reach=45):
    """names along its sides: [(name, direction, metres of it that run there)], the longest first"""
    g = i['g']
    hull = g.convex_hull
    near = hull.buffer(reach)
    cx, cy = tiles.world(*i['at0'])
    m = 40075016.686 * math.cos(math.radians(i['at0'][0])) / tiles.N
    x0, y0, x1, y1 = near.bounds
    N = {}
    for tx in range(int(cx + x0 / m), int(cx + x1 / m) + 1):
        for ty in range(int(cy - y1 / m), int(cy - y0 / m) + 1):
            L, k = tiles.layer(tiles.get(tx, ty), 'transportation_name')
            for _, t, R in L:
                n = t.get('name')
                if not n or t.get('class') in ('service', 'rail', 'transit', 'ferry'):
                    continue
                for r in R:
                    if len(r) < 2:
                        continue
                    q = (
                        shapely.LineString([((tx + a / k - cx) * m, -(ty + b / k - cy) * m) for a, b in r])
                        .intersection(near)
                        .difference(hull)
                    )
                    if q.length < 6:
                        continue
                    for l in shapely.get_parts(q):
                        for s in np.arange(2, l.length, 4):
                            p = l.interpolate(s)
                            o = hull.exterior.interpolate(hull.exterior.project(p))
                            v = np.array([p.x - o.x, p.y - o.y])
                            d = np.hypot(*v)
                            w = N.setdefault(n, [0, 0, 0, 1e9])
                            u = v / max(d, 0.1)
                            w[0] += u[0]
                            w[1] += u[1]
                            w[2] += 1
                            w[3] = min(w[3], d)
    return sorted(
        ((n, math.degrees(math.atan2(x, y)) % 360, 4 * c) for n, (x, y, c, d) in N.items() if math.hypot(x, y) > 0.45 * c),
        key=lambda q: -q[2],
    )[:7]


def hint(i, a, m, g):
    """what Claude is told, in the building's own axes"""
    b = g.bounds
    ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
    turn = lambda x, y: f'x = {x * ca + y * sa - m[0]:.0f}, y = {-x * sa + y * ca - m[1]:.0f}'

    def where(d):
        t = math.radians(90 - a - d)
        x, y = math.cos(t), math.sin(t)
        return f'{wind(d)}, ' + (
            f'where x is {"above" if x > 0 else "below"} {b[2] if x > 0 else b[0]:.0f}'
            if abs(x) * (b[3] - b[1]) > abs(y) * (b[2] - b[0])
            else f'where y is {"above" if y > 0 else "below"} {b[3] if y > 0 else b[1]:.0f}'
        )

    out = []
    S = streets(i)
    own = i.get('photo') and i.get('own') and spot(i, i['own'])
    d, n, r = crowd(i)
    E = entrances(i)
    if E:
        out.append(
            ('Its main entrance on the map: ' if len(E) == 1 else 'Its main entrances on the map: ')
            + '; '.join(f'at {turn(*p)}, in a wall that looks {wind(w)}' for p, w in E)
            + '.'
        )
    if S:
        out.append('Streets and squares along its sides: ' + '; '.join(f'{n} ({where(w)})' for n, w, _ in S) + '.')
    if i.get('road'):
        out.append(f'Its address is {i["road"]}.')
    if own:
        out.append(f'The photo was taken from the {where(own[1])}, about {own[0]:.0f} m from the middle.')
    if n >= 4 and r > 0.35:
        out.append(f'Most people photograph it from the {where(d)}.')
    return '\n\n' + '\n'.join(out) + '\nUse this to find out on which side its front and everything in the photo belongs.' if out else ''
