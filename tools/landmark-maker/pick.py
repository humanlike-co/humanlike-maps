# The famous buildings of any city, by themselves: Wikidata says what is famous (in how many languages it has an article), OpenStreetMap has the shape.
import difflib, hashlib, json, math, os, re, sys, time, unicodedata, urllib.parse, urllib.request
import numpy as np, shapely
import osm
from osm import metres


def best(D):
    """of several places with that name the best known one, and the town itself before the wide district or island around it"""
    w = lambda x: x.get('importance') or 0
    t = max(D, key=w)
    b = [float(v) for v in t['boundingbox']]
    c = max(
        (
            x
            for x in D
            if x.get('addresstype') in ('city', 'town', 'village') and b[0] <= float(x['lat']) <= b[1] and b[2] <= float(x['lon']) <= b[3]
        ),
        key=w,
        default=t,
    )
    return c if w(c) >= 0.5 * w(t) else t


flat = lambda s: re.sub(r'[\W_]+', '', unicodedata.normalize('NFKD', s or '').lower())
called = lambda s: flat(
    re.sub(
        r'\b(greater|city of|municipality( of)?|municipal unit( of)?|metropolitan( borough| city| area)?( of)?|district( of)?|province( of)?|urban area)\b',
        '',
        (s or '').lower(),
    )
)  # Greater London is London, New York is not York


def asked(name):
    """what the free map knows under that name; only places really called so, if there are any (New York is on the list for Amsterdam: it was New Amsterdam once)"""
    os.makedirs(osm.KEEP, exist_ok=True)
    k = re.sub(r'[^a-z]', '', name.lower())
    k = k if len(k) == len(flat(name)) else hashlib.sha1(flat(name).encode()).hexdigest()[:12]
    f = f'{osm.KEEP}/place-{k}.json'
    if not os.path.exists(f):
        d = json.load(
            urllib.request.urlopen(
                urllib.request.Request(
                    'https://nominatim.openstreetmap.org/search?'
                    + urllib.parse.urlencode({'q': name, 'format': 'jsonv2', 'limit': 10, 'extratags': 1, 'accept-language': 'en'}),
                    headers={'User-Agent': osm.AGENT},
                ),
                timeout=30,
            )
        )
        json.dump(d, open(f, 'w'))
    D = json.load(open(f))
    if not D:
        raise SystemExit(f'The free map knows no place called {name}.')
    return [x for x in D if called(x.get('name')) == called(name)] or D


def place(name):
    """where a city is: the best known place of that name, at the point Wikidata gives for its middle"""
    d = best(asked(name))
    la, lo = float(d['lat']), float(d['lon'])
    q = (d.get('extratags') or {}).get('wikidata')
    if q and (r := osm.wiki(f'SELECT ?p WHERE {{ wd:{q} wdt:P625 ?p }}')):
        m = re.match(r'Point\(([-+\d.eE]+) ([-+\d.eE]+)\)', r[0]['p'], re.I)
        a, o = float(m[2]), float(m[1])
        la, lo = (a, o) if abs(a - la) + abs(o - lo) < 0.5 else (la, lo)
    return la, lo, d['name']


def home(name):
    """its country: number in Wikidata (the north of Cyprus counts as Cyprus, the Vatican as Italy) and two letters"""
    q = (best(asked(name)).get('extratags') or {}).get('wikidata')
    r = osm.wiki(f'SELECT ?c ?l WHERE {{ wd:{q} wdt:P17 ?c . OPTIONAL {{ ?c wdt:P297 ?l }} }}') if q else []
    return {LAND.get(c, c) for c in (x['c'].split('/')[-1] for x in r)}, next((x['l'] for x in r if x.get('l')), None)


LAND = {'Q23681': 'Q229', 'Q237': 'Q38'}  # the Vatican lies inside Rome


def reach(name):
    """how far from the middle to look, in km: as far as the city itself goes, at least 8 and at most 20"""
    b = [float(v) for v in best(asked(name))['boundingbox']]
    return round(min(20, max(8, math.hypot((b[1] - b[0]) * 111.2, (b[3] - b[2]) * 111.2 * math.cos(math.radians(b[0]))) / 2)), 1)


# what may stand on the map as a monument, and what never does although it has an address
YES = 'Q811979 Q4989906 Q839954 Q33506'
NO = 'Q644371 Q94993988 Q62447 Q57178953 Q34442 Q79007 Q54114 Q7543083 Q3257686 Q123705 Q174782 Q22698 Q39614 Q4022 Q23397 Q8502 Q23442 Q1248784 Q928830 Q515 Q15324 Q486972 Q728937 Q44782 Q12323 Q44377 Q2354973 Q1311958'.split()
BELOW = re.compile(r'\b(cistern|catacombs?|tunnel|bunker|crypt|metro|sewer|cloaca)\b', re.I)
TALL = (
    'Q4817 Q170980 Q12518 Q48356 Q39715 Q179700 Q1778846 Q1440300 Q860861'.split()
)  # column, obelisk, tower, minaret, lighthouse, statue: small on the ground, but seen from far
DULL = set(
    'Q16917 Q11315 Q740326 Q3914 Q9842 Q159334 Q27686 Q1195942 Q861951 Q40357 Q13402009 Q655686 Q1021645 Q11755880 Q3918 Q274153 Q494829 Q55488 Q1248784 Q283202 Q483110 Q1154710 Q1076486 Q641226 Q2310214 Q860861'.split()
)  # hospital, mall, school, hotel, offices, flats: only if the whole world knows them
RAIL = set(
    'Q55488 Q55678 Q1335652 Q4663385 Q22808403 Q928830 Q18543139 Q27996466'.split()
)  # stations: small ones have articles in many languages, but no face
CAMPUS = set(
    'Q3918 Q875538 Q62078547 Q23002039 Q902104 Q15936437 Q38723 Q4671277'.split()
)  # universities: a monument only if they are one house
FIRM = set(
    'Q157031 Q79913 Q163740 Q4830453 Q6881511 Q783794 Q891723 Q484652 Q48204 Q955824 Q117531692 Q7278 Q1616075 Q15265344'.split()
)  # foundation, charity, company, party, broadcaster: where the map has only a point for one, the house there is just its address


def kinds():
    """every kind of building, monument, museum or ruin Wikidata knows (asked once, then kept)"""
    out = set()
    for q in YES.split():
        out |= {x['c'].split('/')[-1] for x in osm.wiki(f'SELECT DISTINCT ?c WHERE {{ ?c wdt:P279* wd:{q} }}')}
    return out


def famous(lat, lon, km=8, least=8, most=140, home=()):
    r = osm.wiki(
        f"""SELECT ?i ?p ?n WHERE {{ SERVICE wikibase:around {{ ?i wdt:P625 ?p . bd:serviceParam wikibase:center "Point({lon} {lat})"^^geo:wktLiteral ; wikibase:radius "{km}" . }} ?i wikibase:sitelinks ?n . FILTER(?n >= {least}) }}"""
    )
    I = {}
    for x in r:
        m = re.match(r'Point\(([-+\d.eE]+) ([-+\d.eE]+)\)', x['p'], re.I)
        I.setdefault(x['i'].split('/')[-1], (int(x['n']), (float(m[2]), float(m[1]))))
    ids = sorted(I, key=lambda q: -I[q][0])[:450]
    r = osm.wiki(
        f"""SELECT ?i ?c ?e ?g ?h ?f ?gone ?land WHERE {{ VALUES ?i {{ {' '.join('wd:' + q for q in ids)} }} ?i wdt:P31 ?c . OPTIONAL {{ ?i rdfs:label ?e FILTER(LANG(?e) = "en") }} OPTIONAL {{ ?i rdfs:label ?g FILTER(LANG(?g) = "el") }} OPTIONAL {{ ?i wdt:P2048 ?h }} OPTIONAL {{ ?i wdt:P18 ?f }} OPTIONAL {{ ?i wdt:P576 ?gone }} OPTIONAL {{ ?i wdt:P17 ?land }} }}"""
    )
    K = kinds()
    D = {}
    for x in r:
        d = D.setdefault(x['i'].split('/')[-1], dict(kinds=set(), land=set(), high=None))
        d['kinds'].add(x['c'].split('/')[-1])
        x.get('land') and d['land'].add(LAND.get(l := x['land'].split('/')[-1], l))
        d['en'], d['el'] = x.get('e'), x.get('g')
        d['photo'] = (
            x['f'] if re.search(r'\.(jpe?g|tiff?|webp)$', x.get('f') or '', re.I) else d.get('photo')
        )  # a drawing or a map of the country shows no building
        d['high'] = max(d['high'] or 0, metres(x.get('h')) or 0) or None
        d['gone'] = 'gone' in x
    return [
        dict(q=q, n=I[q][0], at=I[q][1], en=d['en'], el=d['el'], high=d['high'], photo=d['photo'], gone=d['gone'], kinds=sorted(d['kinds']))
        for q in ids
        if (d := D.get(q))
        and d['en']
        and d['kinds'] & K
        and not d['kinds'] & set(NO)
        and not BELOW.search(d['en'])
        and (I[q][0] >= 5 or not d['kinds'] & DULL)
        and (I[q][0] >= 15 or not d['kinds'] & RAIL)
        and (I[q][0] or d['photo'])
        and (not d['land'] or not home or d['land'] & set(home))
    ][:most]


TAGS = '3dmr building leisure man_made height building:levels min_height roof:shape roof:height roof:levels roof:direction roof:orientation building:colour roof:colour building:material roof:material historic tourism amenity railway shop boundary place landuse natural'.split()


def numbered(items):
    """the same from Overpass"""
    Q = {i['q'] for i in items}
    e = 0.03
    return [
        dict(
            {'q': q, 'o': 'https://www.openstreetmap.org/' + o, 'g': shapely.to_wkt(g, rounding_precision=7)},
            **{f't{k}': T[t] for k, t in enumerate(TAGS) if t in T},
        )
        for o, g, T in osm.over(
            ''.join(
                f'nwr["wikidata"="{i["q"]}"]({i["at"][0] - e:.4f},{i["at"][1] - e:.4f},{i["at"][0] + e:.4f},{i["at"][1] + e:.4f});'
                for i in items
            )
        )
        if (q := T.get('wikidata')) in Q
    ]


def shapes(items):
    """OpenStreetMap shape of each: the largest building with that Wikidata number, with all its tags that matter"""
    r = osm.osm(
        'SELECT ?q ?o ?g '
        + ' '.join(f'?t{k}' for k in range(len(TAGS)))
        + ' WHERE { VALUES ?q { '
        + ' '.join(f'"{i["q"]}"' for i in items)
        + ' } ?o osmkey:wikidata ?q . ?o geo:hasGeometry/geo:asWKT ?g . '
        + ' '.join(f'OPTIONAL {{ ?o osmkey:{t} ?t{k} }}' for k, t in enumerate(TAGS))
        + ' }',
        lambda: numbered(items),
    )
    by, dots = {}, {}
    at = {i['q']: osm.Flat(*i['at']) for i in items}
    for x in r:
        c = at[x['q']](shapely.from_wkt(x['g']).centroid)
        if math.hypot(c.x, c.y) > 3000:
            continue  # the Pergamon Altar stands in Berlin, its ruins in Turkey have the same number
        if 'POLYGON' in x['g']:
            s = shapely.from_wkt(x['g'])
            t = {TAGS[int(k[1:])]: v for k, v in x.items() if k[0] == 't'}
            by.setdefault(x['q'], []).append(
                dict(
                    o=x['o'].split('.org/')[-1],
                    s=s if s.is_valid else shapely.make_valid(s),
                    tags=t,
                    h=metres(t.get('height')),
                    m=t.get('3dmr'),
                    b=t.get('building'),
                )
            )
        elif x['g'].startswith('POINT'):
            dots[x['q']] = shapely.from_wkt(x['g'])
    for i in items:
        L = by.get(i['q'], [])
        B = [x for x in L if x['b'] and x['b'] not in ('no', 'roof')] or (L if not i.get('gone') else [])
        i['shape'] = whole(B, at[i['q']]) if B else None  # what burnt down once and stands again counts, what is only a memory does not
    named([i for i in items if not i['shape'] and not i.get('gone')])
    return sites(items, dots)


def whole(B, F):
    """the largest building with the monument's number, and with it every other one close by that carries the same number (an old tower beside the new house)"""
    m = max(B, key=lambda x: x['s'].area)
    g = F(m['s'])
    W = [
        x
        for x in B
        if x is not m and x['b'] and m['b'] and F(x['s']).distance(g) < 60 and F(x['s']).intersection(g).area < 0.3 * F(x['s']).area
    ]
    H = [x['h'] for x in (m, *W) if x['h']]
    return (
        dict(
            m,
            s=shapely.union_all([m['s'], *(x['s'] for x in W)]),
            h=max(H) if H else None,
            m=m['m'] or next((x['m'] for x in W if x['m']), None),
            site=1 + len(W),
        )
        if W
        else m
    )


def words(s):
    return {
        w
        for w in re.findall(
            r'[^\W\d_]{2,}',
            unicodedata.normalize('NFKD', s or '').encode('utf8').decode().translate({k: None for k in range(0x300, 0x370)}).lower(),
        )
        if w
        not in (
            'the',
            'of',
            'and',
            'in',
            'at',
            'de',
            'la',
            'le',
            'du',
            'des',
            'les',
            'st',
            'saint',
            'του',
            'της',
            'των',
            'και',
            'ο',
            'η',
            'το',
            'στο',
        )
    }


def like(a, b):
    """how much two names mean the same, 0 to 1"""
    A, B = words(a), words(b)
    if not A or not B:
        return 0
    c = A & B
    return max(
        difflib.SequenceMatcher(None, ' '.join(sorted(A)), ' '.join(sorted(B))).ratio(),
        len(c) / min(len(A), len(B)) if sum(map(len, c)) >= 7 and len(c) >= min(2, len(A), len(B)) else 0,
    )


KINDS = {
    'station': r'\bgare\b|station|bahnhof|stazione|estaci|σταθμ',
    'parking': r'parking|parkhaus|car ?park|garage|πάρκινγκ',
    'hotel': r'h[oô]tel\b(?! de| d.)|hostel|ξενοδοχ',
    'school': r'school|[ée]cole|lyc[ée]e|coll[èe]ge|σχολε|γυμν[άα]σιο|λύκειο',
    'shop': r'pharmac|supermar|φαρμακ',
}


def sort(T, *names):
    """what a name or the tags of a building say it is: only the kinds that are often named after a monument close by"""
    s = ' '.join(n for n in names if n).lower()
    K = {k for k, p in KINDS.items() if re.search(p, s)}
    return K | {
        k
        for k, ok in (
            ('station', T.get('building') == 'train_station' or T.get('railway') == 'station'),
            ('parking', T.get('amenity') in ('parking', 'parking_space') or T.get('building') in ('parking', 'garage', 'garages')),
            ('hotel', T.get('tourism') in ('hotel', 'hostel', 'guest_house')),
            ('school', T.get('amenity') in ('school', 'kindergarten')),
            ('shop', bool(T.get('shop'))),
        )
        if ok
    }


CALLED = 'name name:en name:el name:fr name:tr int_name alt_name old_name official_name short_name'.split()


def shape(o, g, T):
    s = g if g.is_valid else shapely.make_valid(g)
    return dict(o=o, s=s, tags={t: T[t] for t in TAGS if t in T}, h=metres(T.get('height')), m=T.get('3dmr'), b=T.get('building'))


def named(items):
    """no outline carries the monument's number: one close by that has its name"""
    if not items:
        return
    q = ''.join(
        f'nwr["name"]["building"](around:170,{a:.5f},{b:.5f});nwr["name"]["historic"](around:260,{a:.5f},{b:.5f});nwr["name"]["tourism"~"museum|attraction"](around:170,{a:.5f},{b:.5f});nwr["name"]["leisure"="stadium"](around:260,{a:.5f},{b:.5f});'
        for a, b in (i['at'] for i in items)
    )
    try:
        R = [
            (o, shapely.from_wkt(g), T)
            for o, g, T in osm.kept(
                'named ' + q,
                lambda: [(o, shapely.to_wkt(g, rounding_precision=7), T) for o, g, T in osm.over(q) if 'olygon' in g.geom_type],
            )
        ]
    except Exception as e:
        print('    names', repr(e)[:120], flush=True)
        return
    for i in items:
        F = osm.Flat(*i['at'])
        L = [
            (max(like(n, T.get(k)) for n in (i['en'], i.get('el')) for k in CALLED), bool(T.get('building')), o, g, T)
            for o, g, T in R
            if abs(g.centroid.y - i['at'][0]) < 0.004
            and F(g).distance(shapely.Point(0, 0)) < 260
            and not (Q := sort(T, T.get('name'), T.get('official_name'))) - (Y := sort({}, i['en'], i.get('el')))
            and not ('station' in Y and 'station' not in Q)
        ]
        if L and (m := max(L, key=lambda x: (x[0] >= 0.8, x[1], x[0])))[0] >= 0.8:
            i['shape'] = shape(*m[2:])


def known(la, lo, km, items, most=60, land=None):
    """what the free map itself calls a sight, for towns too small for Wikipedia: castles, towers, old bridges, museums, town halls, the larger churches"""
    a = km / 111.2
    b = a / math.cos(math.radians(la))
    B = f'({la - a:.4f},{lo - b:.4f},{la + a:.4f},{lo + b:.4f})'
    F = osm.Flat(la, lo)
    old = 'castle fort fortress tower city_gate bridge aqueduct monastery church mosque temple manor monument lighthouse'.split()
    have = {i['q'] for i in items if i.get('shape')}
    out = []
    churches = 0
    q = ''.join(
        f'nwr{k}{B};'
        for k in (
            f'["historic"~"^({"|".join(old)})$"]["name"]',
            '["tourism"~"^(museum|attraction)$"]["name"]["building"]',
            '["man_made"~"^(lighthouse|windmill)$"]["name"]',
            '["amenity"~"^(townhall|theatre|courthouse|place_of_worship)$"]["name"]["building"]',
            '["building"~"^(cathedral|church|monastery|mosque|temple|castle|museum|stadium|train_station)$"]["name"]',
        )
    )
    first = f'area["ISO3166-1"="{land}"][admin_level=2]->.c;' if land else ''
    q = q.replace(B, B + '(area.c)') if land else q
    for o, g, T in osm.kept(
        'known ' + q, lambda: [(o, shapely.to_wkt(g, rounding_precision=7), T) for o, g, T in osm.over(q, first) if 'olygon' in g.geom_type]
    ):
        s = shape(o, shapely.from_wkt(g), T)
        f = F(s['s'])
        h, t, m = T.get('historic'), T.get('tourism'), T.get('amenity')
        c = f.centroid
        holy = m == 'place_of_worship' or s['b'] in ('church', 'chapel', 'monastery', 'mosque')
        if T.get('wikidata') in have or s['b'] in ('no', 'roof') or f.area < 15:
            continue
        v = (
            (
                5
                if s['b'] == 'cathedral' or h == 'monastery'
                else 6
                if h in old and h != 'church' or T.get('man_made')
                else 1 + min(3, f.area / 250)
                if holy
                else 5
                if t == 'museum'
                else 4
            )
            + 2 * bool(T.get('wikidata') or T.get('wikipedia'))
            - math.hypot(c.x, c.y) / 8000
        )
        out.append((v, holy, s, T))
    L = []
    for v, holy, s, T in sorted(out, key=lambda x: -x[0]):
        churches += holy
        if holy and churches > most / 6 or v < 1:
            continue
        s['b'] = s['b'] or T.get('historic') or T.get('man_made')
        c = s['s'].centroid
        w = T.get('wikimedia_commons') or ''
        tell = ', '.join(
            f'{k}={T[k]}'
            for k in 'building historic castle_type man_made tourism amenity religion denomination ruins start_date material'.split()
            if k in T
        )
        L.append(
            dict(
                q='osm-' + s['o'].replace('/', '-'),
                n=-len(L) - 1,
                at=(c.y, c.x),
                en=T.get('name:en') or T.get('int_name') or T['name'],
                el=T.get('name:el') or T['name'],
                high=s['h'],
                photo='FilePath/' + w[5:] if w.startswith('File:') else None,
                gone=False,
                kinds=[],
                tell=tell,
                shape=s,
            )
        )
    return L[:most]


def find(name, most=30, km=None):
    """the list for a place: first what the whole world knows; in a small town the bar of fame sinks until there are enough, and at last the free map itself is asked"""
    la, lo, _ = place(name)
    km = km or reach(name)
    land, two = home(name)
    I = []
    for least in (8, 4, 2, 1, 0):
        S = shapes(F[: 110 if least == 8 else 190]) if (F := famous(la, lo, km, least, 110 if least == 8 else 190, land)) else []
        I = choose(S, most) if S else []
        if len(I) >= most:
            return I
    S = shapes(F) if F else []
    try:
        L = [*S, *known(la, lo, km, S, land=two)]
    except Exception as e:
        L = S
        print(
            f'    the free map server is away: only the {len(I)} best known places for now, run it again later for the rest',
            repr(e)[:90],
            flush=True,
        )
    return choose(L, most) if L else []


def sites(items, dots):
    """a palace with its grounds, or a mere point on the map: the real buildings that stand there"""
    ask = []
    if not items:
        return items
    F = osm.Flat(*items[0]['at'])
    for i in items:
        s = i['shape']
        t = s['tags'] if s else {}
        if s and (
            s['b']
            or t.get('man_made')
            or t.get('leisure') in ('park', 'garden', 'nature_reserve', 'pitch')
            or any(t.get(k) for k in ('boundary', 'place', 'landuse', 'natural'))
            or F(s['s']).area < 3000
        ):
            continue
        if s:
            ask.append((i, s['s']))
        elif i['q'] in dots and not i.get('gone'):
            ask.append((i, dots[i['q']].buffer(2e-6)))
    if not ask:
        return items
    A = shapely.multipolygons(
        [p for _, g in ask for p in shapely.get_parts(shapely.make_valid(g).simplify(1e-6)) if p.geom_type == 'Polygon']
    )
    W = shapely.to_wkt(A, rounding_precision=7)
    K = ['building', *[t for t in TAGS if t != 'building']]
    r = osm.osm(
        'SELECT ?o ?g '
        + ' '.join(f'?t{k}' for k in range(len(K)))
        + f' WHERE {{ ?o osmkey:building ?t0 . ?o geo:hasGeometry/geo:asWKT ?g . FILTER(geof:sfIntersects(?g, "{W}"^^geo:wktLiteral)) '
        + ' '.join(f'OPTIONAL {{ ?o osmkey:{t} ?t{k} }}' for k, t in enumerate(K) if k)
        + ' }',
        lambda: osm.near(['["building"]'], A, {f't{k}': t for k, t in enumerate(K)}),
    )
    B = []
    for x in r:
        if 'POLYGON' in x['g']:
            s = shapely.from_wkt(x['g'])
            s = s if s.is_valid else shapely.make_valid(s)
            t = {K[int(k[1:])]: v for k, v in x.items() if k[0] == 't'}
            t['building'] not in ('no', 'roof') and B.append(
                dict(o=x['o'].split('.org/')[-1], s=s, a=F(s).area, tags=t, h=metres(t.get('height')), m=t.get('3dmr'), b=t['building'])
            )
    for i, g in ask:
        if not i['shape']:
            L = [x for x in B if x['s'].intersects(g) and x['a'] > 100]
            i['shape'] = dict(min(L, key=lambda x: x['a']), dot=True) if L else None
            continue
        g = shapely.make_valid(g)
        L = sorted((x for x in B if g.contains(x['s'].representative_point())), key=lambda x: -x['a'])
        L = [x for x in L if x['a'] > max(60, 0.04 * L[0]['a'])][:24]
        a = sum(x['a'] for x in L)
        if L and (a > 2500 or a > 0.08 * F(g).area):
            i['shape'] = dict(
                i['shape'],
                ground=g,
                s=shapely.union_all([x['s'] for x in L]),
                h=i['shape']['h'] or (L[0]['h'] if len(L) == 1 else None),
                b='site',
                site=len(L),
                tags=dict(L[0]['tags'] if len(L) == 1 else {}, **{k: v for k, v in i['shape']['tags'].items() if v}),
            )
    return items


def choose(items, most=30, lat=0):
    """the most famous first; nothing twice, nothing that is a whole quarter, nothing too small to see"""
    out = []
    F = osm.Flat(items[0]['at'][0], items[0]['at'][1])
    own = shapely.union_all(
        [F(i['shape']['s']).buffer(0) for i in items if i.get('shape') and i['shape']['b'] and not i['shape'].get('dot')]
    )
    for i in sorted(items, key=lambda i: -i['n']):
        s = i.get('shape')
        if not s:
            continue
        g = F(s['s'])
        i['area'] = a = g.area
        w = max(s['h'] or 0, i['high'] or 0)
        b = g.bounds
        tall = set(i['kinds']) & set(TALL) or s['tags'].get('man_made') in ('obelisk', 'tower', 'column', 'lighthouse', 'minaret')
        if a > 90_000 or (a > 30_000 and not s['b']) or (a < 40 and w < 9 and not tall) or a < 1 or max(b[2] - b[0], b[3] - b[1]) > 1500:
            continue
        if set(i['kinds']) & CAMPUS and s.get('site', 1) > 3:
            continue
        m = max(b[2] - b[0], b[3] - b[1])
        p = max(max(p.bounds[2] - p.bounds[0], p.bounds[3] - p.bounds[1]) for p in shapely.get_parts(g))
        if s['b'] in (None, 'site') and (m > 500 and p < 0.2 * m or m > 200 and p < 0.15 * m):
            continue  # houses scattered over a wide ground (a prison, a campus, a castle that is a quarter today): nothing to recognise
        if not s['b'] and (
            any(s['tags'].get(k) for k in ('boundary', 'place', 'landuse', 'natural'))
            or s['tags'].get('leisure') in ('park', 'garden', 'nature_reserve', 'pitch')
        ):
            continue
        if s.get('dot') and (set(i['kinds']) & FIRM or own.intersection(g).area > 0.3 * a):
            continue  # an institute inside a famous house: the house itself is on the list
        if any(g.intersection(o['flat']).area > 0.6 * min(a, o['area']) for o in out):
            continue
        i['flat'] = g
        out.append(i)
        if len(out) >= most:
            break
    for i in out:  # a tower with a model of its own that stands at a larger one (Big Ben at the Palace of Westminster) is not built twice
        i['leave'] = [
            (j['en'], j['flat'].centroid.coords[0], F)
            for j in out
            if j is not i
            and j['area'] < min(700, 0.1 * i['area'])
            and max(j['shape']['h'] or 0, j['high'] or 0) >= 40
            and i['flat'].distance(j['flat']) < 1.5
        ]
    return join(out, own, F)


HOLY = set('church cathedral chapel basilica mosque temple monastery synagogue'.split())
GRAND = HOLY | {'museum', 'palace', 'castle'}
TOWER = re.compile(r'tower|turm\b|\btour\b|\btorre|kule(si)?\b|campanile|clocher|beffroi|minaret|věž|wieża|πύργος|башня|塔', re.I)
BELL = re.compile(r'glocken|campan|\bbell|clocher|klok|dzwon|zvon|колокол|καμπαν', re.I)


def join(items, own, F):
    """some monuments are two houses on the map: the golden dome beside the Invalides, the ruin beside the new church, the new wing of a museum"""
    M = [i for i in items if i['shape']['b'] and not i['shape']['m'] and not i['shape'].get('dot') and i['area'] > 200]
    if not M:
        return items
    A = shapely.union_all([shapely.make_valid(i['shape']['s']).buffer(7e-4).simplify(5e-5) for i in M])
    W = shapely.to_wkt(A, rounding_precision=6)
    B, names = [], {}
    for x in osm.osm(
        f'SELECT ?o ?g ?b ?n ?h WHERE {{ {{ ?o osmkey:building ?b }} UNION {{ ?o osmkey:man_made ?b . ?o osmkey:height ?t . FILTER(?b = "tower") }} ?o geo:hasGeometry/geo:asWKT ?g . FILTER(geof:sfIntersects(?g, "{W}"^^geo:wktLiteral)) FILTER NOT EXISTS {{ ?o osmkey:location "underground" }} OPTIONAL {{ ?o osmkey:name ?n }} OPTIONAL {{ ?o osmkey:height ?h }} }}',
        lambda: osm.near(
            ['["building"]["location"!="underground"]', '["man_made"="tower"]["height"]'],
            A,
            dict(b='man_made=tower|building', n='name', h='height'),
        ),
    ):
        if 'POLYGON' not in x['g'] or x['b'] in ('no', 'roof'):
            continue
        s = shapely.from_wkt(x['g'])
        s = s if s.is_valid else shapely.make_valid(s)
        g = F(s)
        o = x['o'].split('.org/')[-1]
        names[o] = x.get('n')
        k = 'tower' if TOWER.search(x.get('n') or '') and g.area < 500 else x['b']
        g.area > (20 if k == 'tower' else 60) and B.append((o, s, g, k, x.get('n') or '', metres(x.get('h'))))
    for i in M:
        i['all'] = i['flat']
    for _ in range(2):  # twice: the bell tower stands beside the ruin, the ruin beside the church
        for x in [x for x in B if own.intersection(x[2]).area < 0.3 * x[2].area]:
            o, s, g, b, n, h = x
            low = n.lower()
            for i in M:
                d = i['all'].distance(g)
                t = i['shape']['b']
                bell = t in HOLY and (b in ('bell_tower', 'campanile') or BELL.search(n))
                if d > 20 or (g.area < 0.04 * i['area'] and b != 'tower' and not bell):
                    continue
                high = (
                    i['shape']['h'] and i['high'] and i['high'] > 1.2 * i['shape']['h'] and h and abs(h / i['high'] - 1) < 0.05
                )  # the tower that Wikidata's height speaks of has its own outline
                if (
                    bell
                    or (d < 1 and (b == 'tower' or high))
                    or (b in GRAND and b == t and d < 15)
                    or (b in HOLY and t not in HOLY and (d < 1 or i['flat'].convex_hull.contains(g.representative_point())))
                    or any(len(w or '') > 9 and w.lower() in low for w in (i['en'], names.get(i['shape']['o'])))
                ):
                    i.setdefault('with', []).append((o, s, n, h))
                    i['all'] = shapely.union_all([i['all'], g])
                    B.remove(x)
                    break
    for i in M:
        if L := i.pop('with', None):
            q = i['shape']
            H = [v for v in [q['h'], *(x[3] for x in L)] if v]
            i['shape'] = dict(
                q,
                s=shapely.union_all([q['s'], *(x[1] for x in L)]),
                h=max(H) if H and (q['h'] or i['high'] or max(H) > 60) else None,
                site=q.get('site', 1) + len(L),
                names=sorted([(n, s.centroid) for _, s, n, _ in L if n], key=lambda q: (len(q[0]), q[0])),
            )
            i['flat'] = F(i['shape']['s'])
            i['area'] = i['flat'].area
    return items


def parts(items, pad=3e-5):
    """all 3D parts of all chosen monuments in one question"""
    G = [shapely.make_valid(i['shape']['s']).buffer(pad, join_style='mitre').simplify(1e-5) for i in items]
    K = osm.KEYS
    A = shapely.multipolygons([p for g in G for p in shapely.get_parts(g) if p.geom_type == 'Polygon'])
    W = shapely.to_wkt(A, rounding_precision=6)
    r = osm.osm(
        f'SELECT ?p ?g {" ".join("?k%d" % i for i in range(len(K)))} WHERE {{ ?p osmkey:building:part ?k0 . ?p geo:hasGeometry/geo:asWKT ?g . FILTER(geof:sfIntersects(?g, "{W}"^^geo:wktLiteral)) '
        + ' '.join(f'OPTIONAL {{ ?p osmkey:{k} ?k{i} }}' for i, k in enumerate(K) if i)
        + ' }',
        lambda: osm.near(['["building:part"]'], A, {f'k{i}': k for i, k in enumerate(K)}, 'p'),
    )
    L = [
        (dict({K[int(k[1:])]: v for k, v in x.items() if k[0] == 'k'}, osm=x['p'].split('.org/')[1]), shapely.from_wkt(x['g']))
        for x in r
        if 'POLYGON' in x['g']
    ]
    for i, g in zip(items, G):
        shapely.prepare(g)
        i['parts'] = [(t, p if p.is_valid else shapely.make_valid(p)) for t, p in L if g.contains(p.representative_point())]
    return items
