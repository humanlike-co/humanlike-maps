# Outlines, 3D parts and fame of a city's monuments from free databases, no key: OpenStreetMap through QLever (ODbL), Wikidata (CC0).
import json, math, os, re, time, urllib.parse, urllib.request
import shapely
from shapely.geometry import Polygon

P = 'PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:> PREFIX geo: <http://www.opengis.net/ont/geosparql#> PREFIX geof: <http://www.opengis.net/def/function/geosparql/> '
KEEP = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cache')  # every answer is kept here, so nothing is asked twice
AGENT = os.environ.get(
    'MAKER_AGENT', 'landmark-maker/1.0'
)  # the free servers want to know which program asks: put your own project's name here


class Busy(RuntimeError):
    pass


def ask(url, q, other=None, patience=70):
    """answers are kept on disk: the free servers allow only so much per hour. other = the same question to another free server, for when this one wants a long pause or is away"""
    import hashlib

    os.makedirs(KEEP, exist_ok=True)
    f = f'{KEEP}/{hashlib.sha1((url + q).encode()).hexdigest()[:16]}.json'
    if os.path.exists(f):
        return json.load(open(f))
    if other:
        try:
            return ask(url, q, patience=3) if time.time() > REST[0] else other(f)
        except (Busy, OSError) as e:
            REST[0] = time.time() + 600
            print('   the first free map server is busy, the second one answers', flush=True)
            return other(f)
    for n in range(6):
        try:
            d = json.load(
                urllib.request.urlopen(
                    urllib.request.Request(
                        url,
                        data=urllib.parse.urlencode({'query': q}).encode(),
                        headers={
                            'Accept': 'application/sparql-results+json',
                            'User-Agent': AGENT,
                            'Content-Type': 'application/x-www-form-urlencoded',
                        },
                    ),
                    timeout=70,
                )
            )
            break
        except urllib.error.HTTPError as e:
            t = e.read().decode(errors='ignore')
            s = re.search(r'retry in (\d+)s', t)
            if e.code in (502, 503, 504) and n < 5:
                time.sleep(4 + 5 * n)
                continue  # a hiccup of the server
            if e.code != 429 or n == 5:
                raise RuntimeError(f'{e.code} ' + (re.search(r'java\.util[\w.]*Exception|Timeout\w*', t) or [t[:200]])[0])
            w = int(s.group(1)) + 1 if s else 15
            if w > patience and 'qlever' in url:
                raise Busy(f'pause of {w} s')
            print(f'   the free server asks for a pause of {w} s', flush=True)
            time.sleep(min(w, 300))
    r = [{k: v['value'] for k, v in b.items()} for b in d['results']['bindings']]
    json.dump(r, open(f, 'w'))
    return r


REST = [0]
AWAY = [0]  # when the first server asked for a long pause, and when the second one last gave no answer at all
osm = lambda q, other=None: ask('https://qlever.dev/api/osm-planet', P + q, other and (lambda f: keep(f, other())))


def keep(f, r):
    json.dump(r, open(f, 'w'))
    return r


def kept(q, make):
    """an answer that is asked only once: q = what it is about"""
    import hashlib

    os.makedirs(KEEP, exist_ok=True)
    f = f'{KEEP}/{hashlib.sha1(q.encode()).hexdigest()[:16]}.json'
    return json.load(open(f)) if os.path.exists(f) else keep(f, make())


def over(q, first=''):
    """OpenStreetMap through Overpass: everything the filters find, with its shape"""
    U = ('https://overpass.private.coffee/api/interpreter', 'https://overpass-api.de/api/interpreter')
    out = []
    if time.time() - AWAY[0] < 300:
        raise OSError('the free map server was away a moment ago')
    for n in range(5):
        try:
            d = json.load(
                urllib.request.urlopen(
                    urllib.request.Request(
                        U[n % 2],
                        data=urllib.parse.urlencode({'data': f'[out:json][timeout:60];{first}({q});out geom;'}).encode(),
                        headers={'User-Agent': AGENT, 'Accept': '*/*'},
                    ),
                    timeout=80,
                )
            )
            break
        except Exception as e:
            if n == 4:
                AWAY[0] = time.time()
                raise
            time.sleep(3 + 4 * n)
    for e in d['elements']:
        line = lambda m: [(p['lon'], p['lat']) for p in m.get('geometry') or [] if p]
        if e['type'] == 'node':
            g = shapely.Point(e['lon'], e['lat'])
        elif e['type'] == 'way':
            c = line(e)
            g = Polygon(c) if len(c) > 3 and c[0] == c[-1] else None
        elif (e.get('tags') or {}).get('type') not in ('multipolygon', 'boundary'):
            continue
        else:  # a relation: closed rings from its outer lines, less those from the inner ones
            R = [
                shapely.union_all(
                    [
                        shapely.make_valid(p)
                        for p in shapely.get_parts(
                            shapely.polygonize(
                                [
                                    shapely.LineString(line(m))
                                    for m in e.get('members', [])
                                    if m['type'] == 'way' and len(line(m)) > 1 and (m['role'] == 'inner') == inner
                                ]
                            )
                        )
                        if p.area
                    ]
                )
                for inner in (False, True)
            ]
            g = R[0].difference(R[1]) if not R[0].is_empty else None
            g = R[1].difference(R[0]) if g is not None and g.is_empty and not R[1].is_empty else g  # some have inside and outside mixed up
        if g is not None and not g.is_empty:
            out.append((f'{e["type"]}/{e["id"]}', g, e.get('tags') or {}))
    return out


def near(kinds, W, tags, id='o'):
    """rows like those of the first server: all elements of these kinds that touch the shapes W; tags: name in the row -> tag"""
    W = shapely.union_all(shapely.make_valid(shapely.get_parts(W)))
    wide = lambda b: b if max(b[2] - b[0], b[3] - b[1]) > 2e-4 else (b[0] - 1.6e-3, b[1] - 1.1e-3, b[2] + 1.6e-3, b[3] + 1.1e-3)
    B = [wide(shapely.bounds(p)) for p in shapely.get_parts(W)]
    shapely.prepare(W)  # this server only finds lines that cross a box, never the building around a point: so it looks 120 m around
    return [
        dict(
            {id: 'https://www.openstreetmap.org/' + o, 'g': shapely.to_wkt(g, rounding_precision=7)},
            **{
                n: v
                for n, t in tags.items()
                if (v := next((T[k] for k, _, w in (x.partition('=') for x in t.split('|')) if k in T and w in ('', T[k])), None))
            },
        )
        for o, g, T in over(
            ''.join(f'nwr{k}({b[1] - 1e-6:.6f},{b[0] - 1e-6:.6f},{b[3] + 1e-6:.6f},{b[2] + 1e-6:.6f});' for k in kinds for b in B)
        )
        if W.intersects(g)
    ]


wiki = lambda q: ask('https://query.wikidata.org/sparql', q)


class Flat:
    """metres around a point, x east, y north"""

    def __init__(s, lat, lon):
        s.lat, s.lon = lat, lon
        a = math.radians(lat)
        s.ky = 111132.954 - 559.822 * math.cos(2 * a) + 1.175 * math.cos(4 * a)
        s.kx = 111412.84 * math.cos(a) - 93.5 * math.cos(3 * a)

    def __call__(s, g):
        return shapely.transform(g, lambda q: (q - [s.lon, s.lat]) * [s.kx, s.ky])


def metres(v, none=None):
    m = re.match(r'\s*([\d.,]+)\s*(m|ft|\')?', str(v or ''))
    try:
        return float(m.group(1).replace(',', '.')) * (0.3048 if m.group(2) in ('ft', "'") else 1) if m else none
    except ValueError:
        return none


def outline(q):
    """the building of a Wikidata number: largest shape with that number, its tags that matter"""
    r = osm(
        f'SELECT ?o ?g ?h ?m WHERE {{ ?o osmkey:wikidata "{q}" . ?o geo:hasGeometry/geo:asWKT ?g . OPTIONAL {{ ?o osmkey:height ?h }} OPTIONAL {{ ?o osmkey:3dmr ?m }} }}'
    )
    r = [dict(x, s=shapely.from_wkt(x['g'])) for x in r if 'POLYGON' in x['g']]
    return max(r, key=lambda x: x['s'].area) if r else None


KEYS = 'building:part height min_height building:levels building:min_level roof:shape roof:height roof:levels roof:direction roof:orientation building:colour roof:colour building:material roof:material location'.split()


def parts(o, pad=3e-5):
    """all 3D parts inside an outline: [(tags, shape in degrees)]"""
    e = shapely.make_valid(o['s']).buffer(pad, join_style='mitre').simplify(1e-5)
    w = shapely.to_wkt(e, rounding_precision=6)
    r = osm(
        f'SELECT ?p ?g {" ".join("?k%d" % i for i in range(len(KEYS)))} WHERE {{ ?p osmkey:building:part ?k0 . ?p geo:hasGeometry/geo:asWKT ?g . FILTER(geof:sfWithin(?g, "{w}"^^geo:wktLiteral)) '
        + ' '.join(f'OPTIONAL {{ ?p osmkey:{k} ?k{i} }}' for i, k in enumerate(KEYS) if i)
        + ' }'
    )
    return [
        (dict({KEYS[int(k[1:])]: v for k, v in x.items() if k[0] == 'k'}, osm=x['p'].split('.org/')[1]), shapely.from_wkt(x['g']))
        for x in r
        if 'POLYGON' in x['g']
    ]
