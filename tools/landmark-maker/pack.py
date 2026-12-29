# The finished monuments as the folder `landmarks/` of Humanlike Maps: index.json, houses.json, models/, badges/, drawings/ and sources.json (who made what, and its licence).
# usage: python3 pack.py <landmarks folder> <folder> [<folder> ...] [--only <file with ids>] [--names <{id: better English name} as JSON>]
# A folder is a city that city.py made, or another landmarks folder, which is joined to the first one. What is there already stays: a monument with
# the same id is replaced, and one on whose ground another one stands already is left out.
import base64, io, json, math, os, re, shutil, sys
import numpy as np
from shapely.affinity import translate
from shapely.geometry import Polygon
from shapely.ops import unary_union
import badge, osm, tiles

CC0 = 'CC0 1.0'
ODBL = 'ODbL 1.0'
ENGLISH = 'Q30 Q145 Q27 Q16 Q408 Q664'.split()  # countries where the English name is the local one


def read(f):
    """the files of a page without a server are scripts: this takes the data out"""
    s = open(f).read()
    return json.loads(s[s.index(']={') + 2 :] if s.startswith('(') else s[s.index(',...') + 4 : -1])


def solids(d):
    """5 cm steps -> metres"""
    m = lambda v: [x / 20 for x in v] if isinstance(v, list) else v / 20
    return [[m(b), m(z), [np.array(r, float).reshape(-1, 2) / 20 for r in R]] for b, z, *R in d['parts']]


def spoken(Q):
    """the names people use there: {number in Wikidata: {language: name}}, from the official languages of its country"""
    if not Q:
        return {}
    R = osm.ask(
        'https://query.wikidata.org/sparql',
        'SELECT ?q ?c ?l WHERE { VALUES ?q { '
        + ' '.join('wd:' + q for q in sorted(Q))
        + ' } ?q wdt:P17 ?n . ?n wdt:P37/wdt:P424 ?c . ?q rdfs:label ?l . FILTER(lang(?l) = ?c) FILTER(?n NOT IN ('
        + ', '.join('wd:' + n for n in ENGLISH)
        + ')) }',
    )
    out = {}
    for r in R:
        out.setdefault(r['q'].rsplit('/', 1)[-1], {})[r['c']] = r['l']
    return out


def source(way, l):
    """who made it and under which licence it may be used"""
    if way == 'model':
        k = str(l.get('source') or '').split('/')[-1]
        return dict(way='a free model', by=l.get('by'), page=f'https://3dmr.eu/model/{k}', licence=CC0)
    heights = {'heights': 'open laser scan'} if 'laser' in (l.get('source') or '') else {}
    if way == 'parts':
        return dict(
            way='3D parts drawn by volunteers of OpenStreetMap', page='https://www.openstreetmap.org/copyright', licence=ODBL, **heights
        )
    if way == 'claude':
        return dict(
            way='simple shapes written by Claude for the outline in OpenStreetMap',
            page='https://www.openstreetmap.org/copyright',
            licence=ODBL,
            **heights,
        )
    return dict(
        way={'laser': 'open laser scan inside the outline in OpenStreetMap'}.get(way, 'outline in OpenStreetMap'),
        page='https://www.openstreetmap.org/copyright',
        licence=ODBL,
    )


def ground(parts):
    """the ground it covers, in metres from its point"""
    r = lambda v: np.reshape(v, (-1, 2)) / 20
    return unary_union([Polygon(r(o), [r(h) for h in H if len(h) > 5]).buffer(0) for _, _, o, *H in parts if len(o) > 5])


def twin(parts, at, size, out, there):
    """the id of what stands on the same ground already"""
    k = 111319.49
    mine = None
    for o in there:
        x, y = (o['at'][0] - at[0]) * k * math.cos(math.radians(at[1])), (o['at'][1] - at[1]) * k
        if math.hypot(x, y) > size + o['size']:
            continue
        mine = mine or ground(parts)
        b = translate(ground(json.load(open(f'{out}/models/{o["id"]}.json'))['parts']), x, y)
        if mine.intersection(b).area > 0.3 * min(mine.area, b.area):
            return o['id']


def neat(n):
    """without brackets, and without the town behind a comma"""
    n = re.sub(r'\s*\([^)]*\)', '', n).strip() or n
    a, *b = n.split(', ')
    n = a if b and not any(w[0].islower() for t in b for w in t.split()) else n
    return n[0].upper() + n[1:]


def one(x):
    """one monument -> its files, its line in the list, the houses it stands in for, its source"""
    d, s, l, pics, names, area, out = x
    P = solids(d)
    K = d['colors']
    paint = [(K[a], K[b]) for a, b in zip(d['paint'][::2], d['paint'][1::2])]
    id = s['id']
    w = lambda f, b: open(f'{out}/{f}', 'wb').write(b)
    w(
        f'models/{id}.json',
        json.dumps(
            dict(
                box=d['box'],
                top=d['top'],
                parts=d['parts'],
                colors=K,
                paint=d['paint'],
                **({'faces': d['faces'], 'wear': d['wear']} if 'faces' in d else {}),
                **({'inner': d['inner']} if d.get('inner') else {}),
                roof=d['tex'],
                **({'walls': d['skin']} if 'skin' in d else {}),
            ),
            separators=(',', ':'),
        ).encode(),
    )
    for end, p in (('', pics[id]), ('-dark', pics[id + '|dark'])):
        w(f'badges/{id}{end}.webp', base64.b64decode(p.split(',', 1)[1]))
    day, night = badge.signs(P, paint, (s['bearing'] + 180) % 360)
    for end, im in (('', day), ('-dark', night)):
        f = io.BytesIO()
        im.save(f, 'PNG', optimize=True)
        w(f'drawings/{id}{end}.png', f.getvalue())
    points, ids = tiles.under(s['at'], P, s['skip'])
    la, lo = s['at']
    A = np.concatenate([r for _, _, R in P for r in R])
    mx, my = (A.min(0) + A.max(0)) / 2
    k = 111319.49
    names = {c: neat(n) for c, n in names.items() if c != 'en'}
    if s['el'] != s['en'] and re.search('[\u0370-\u03ff\u1f00-\u1fff]', s['el']):
        names['el'] = names.get('el') or s['el']
    name = neat(s['en'])
    also = [n for n in s.get('also') or [] if n and n != name and n not in names.values()]
    e = dict(
        id=id,
        name=name,
        **({'names': names} if names else {}),
        area=area,
        at=[round(lo, 6), round(la, 6)],
        **({'middle': [round(lo + mx / (k * math.cos(math.radians(la))), 6), round(la + my / k, 6)]} if math.hypot(mx, my) > 1 else {}),
        rank=s['rank'],
        size=s['size'],
        height=math.floor(max(max(z) if isinstance(z, list) else z for _, z, _ in P) + 0.5),
        view=[s['bearing'], s.get('pitch', 60)],
        drawing=list(day.size),
        **({'aliases': also} if also else {}),
    )
    return e, (dict(points=points, **({'ids': ids} if ids else {})) if points else None), dict(source(l['way'], l), wikidata=l['q'])


def pack(out, folders, only=None, run=map, names={}):
    """only = the ids to take, all of them without it; names = {id: better English name} -> the list, and what was left out: {id: id of what stands there}"""
    for f in ('models', 'badges', 'drawings'):
        os.makedirs(f'{out}/{f}', exist_ok=True)
    load = lambda f, e: json.load(open(f)) if os.path.exists(f) else e
    I, H, S = load(f'{out}/index.json', []), load(f'{out}/houses.json', {}), load(f'{out}/sources.json', {})
    first = list(I)
    X, left = [], {}

    def add(e, h, s):
        if e['id'] in names:
            e = dict(e, name=names[e['id']])
        I[:] = [i for i in I if i['id'] != e['id']] + [e]
        H.pop(e['id'], None)
        S[e['id']] = s
        if h:
            H[e['id']] = h

    def free(id, parts, at, size):
        o = twin(parts, at, size, out, [i for i in first if i['id'] != id])
        left.update({id: o} if o else {})
        return not o

    for f in folders:
        if os.path.exists(f + '/index.json'):
            h, s = load(f + '/houses.json', {}), load(f + '/sources.json', {})
            for e in load(f + '/index.json', []):
                id = e['id']
                if (only and id not in only) or not free(id, load(f'{f}/models/{id}.json', {})['parts'], e['at'], e['size']):
                    continue
                for g in (
                    f'models/{id}.json',
                    *(f'{d}/{id}{n}' for d, t in (('badges', 'webp'), ('drawings', 'png')) for n in ('.' + t, '-dark.' + t)),
                ):
                    shutil.copyfile(f'{f}/{g}', f'{out}/{g}')
                add(e, h.get(id), s.get(id))
            continue
        r = load(f + '/report.json', None)
        L = {l['id']: l for l in r['list']}
        B = read(f + '/badges.js')
        sites = [s for s in read(f + '/sites.js') if not only or s['id'] in only]
        D = {s['id']: read(f'{f}/{s["id"]}.js') for s in sites}
        sites = [s for s in sites if free(s['id'], D[s['id']]['parts'], s['at'][::-1], s['size'])]
        N = spoken({L[s['id']]['q'] for s in sites if re.fullmatch(r'Q\d+', L[s['id']]['q'] or '')})
        count = {}
        for v in N.values():
            [count.__setitem__(c, count.get(c, 0) + 1) for c in v if c != 'en']
        most = max(count, key=lambda c: (count[c], c == 'el')) if count else None
        X += [(D[s['id']], s, L[s['id']], B, {c: n for c, n in N.get(L[s['id']]['q'], {}).items()}, r['name'], out, most) for s in sites]
    for x, (e, h, s) in zip(X, run(one, [x[:-1] for x in X])):
        if x[-1] and x[-1] in e.get('names', {}):
            e = {k: v for a, b in e.items() for k, v in ([(a, b), ('local', x[-1])] if a == 'names' else [(a, b)])}
        add(e, h, s)
    j = lambda v: json.dumps(v, ensure_ascii=False, separators=(',', ':'))
    lines = lambda d: '{\n' + ',\n'.join(f'{json.dumps(k)}:{j(v)}' for k, v in d.items()) + '\n}\n'
    open(f'{out}/index.json', 'w').write('[\n' + ',\n'.join(map(j, I)) + '\n]\n')
    open(f'{out}/houses.json', 'w').write(lines(H))
    open(f'{out}/sources.json', 'w').write(lines(S))
    return I, left


if __name__ == '__main__':
    import multiprocessing as mp

    a = sys.argv[1:]
    take = lambda k: open(a.pop(a.index(k) + 1)).read() if k in a else None
    only, names = take('--only'), take('--names')
    a = [x for x in a if x not in ('--only', '--names')]
    with mp.get_context('spawn').Pool(min(8, os.cpu_count() or 1)) as p:
        I, left = pack(a[0], [f.rstrip('/') for f in a[1:]], only and set(re.findall(r'\w+', only)), p.imap, json.loads(names or '{}'))
    print(len(I), 'landmarks in', a[0])
    [print('left out:', i, 'stands on the ground of', o) for i, o in left.items()]
