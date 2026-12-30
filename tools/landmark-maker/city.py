# One command, any city: python3 city.py Istanbul
# Finds the most famous buildings by itself, makes a clay model of each in the cheapest way that is good enough, checks it (against a free laser scan where the country has one) and writes the files the map shows.
# --pack landmarks   also write them as the folder that Humanlike Maps reads
# --most 30   how many      --free   without AI      --all   AI for every monument      --half   AI at half the price, but with a wait      --model / --effort   which Claude      --ask   only fetch and ask, build later (or on another machine: everything fetched is kept in cache/)
import argparse, base64, io, json, math, multiprocessing as mp, os, re, sys, time, unicodedata, warnings

warnings.filterwarnings('ignore', category=RuntimeWarning)  # shapely mutters about lines without a width
import numpy as np, shapely
import ai, clay, front, hill, make, parts, pick, scans, windows

HERE = os.path.dirname(os.path.abspath(__file__))
STONE = '#e2d8c3'


def top(P):
    return max((max(p[1]) if isinstance(p[1], list) else p[1]) for p in P)


def good(i, P, info, made=False):
    """may a free model go on the map without a look from Claude? made = somebody modelled it by hand"""
    make.prepare(i)
    h, d = make.high(i), make.truth(i, P) if ai.trust(i) else None
    g = i['g']
    plan = shapely.union_all([shapely.make_valid(shapely.Polygon(p[2][0])).buffer(0.05) for p in P])
    cover = plan.intersection(g).area / g.area
    info.update(cover=round(cover, 2), error=d and d['median'], rough=d and d['mean'])
    fits = plan.difference(g.buffer(4)).area < 0.35 * g.area and (
        not h or abs(top(P) / h - 1) < 0.16 or bool(d) and not made and d['median'] < 1.6
    )
    if made and fits and cover > 0.3 and h:
        d and d['median'] > 3 and info.update(error=None, rough=None)
        return True  # a laser sees through lattice and glass, a modeller does not
    if d and (d['median'] > 3 or made and not (d['median'] < 1.6 and d['mean'] < 3.5)):
        return False  # whether it looks truer than Claude's is for the look at both to say
    return (
        36 <= len(P) <= 1500 and cover > 0.82 and fits and len({round(p[1] if not isinstance(p[1], list) else max(p[1])) for p in P}) >= 6
    )  # ten boxes are true, but look poor; thousands are too heavy for a phone


def scan(i):
    make.prepare(i)
    if 'Z' not in i:
        try:
            i['Z'] = scans.scan(*i['at0'], i['half'] + 8, g=i['g'])
        except Exception as e:
            i['Z'] = (None, None)
    return i


def fitted(i, r):
    """volunteers' parts, their heights straightened by the laser"""
    P, d = make.stretch(i, r[0]) if ai.trust(i) else (r[0], None)
    return P, dict(r[1], source=r[1]['source'] + ', laser') if d and 'line' in d else r[1]


def free(i):
    """a free 3D model or the parts volunteers drew, if they are good enough"""
    for way, f in (('model', make.from_model), ('parts', make.from_parts)):
        try:
            r = f(i)
            r = fitted(i, r) if r and way == 'parts' else r
        except Exception as e:
            r = None
        if r and good(i, *r, made=way == 'model'):
            return way, *r
    return None


def claude(i, o, medium=False):
    """asked once; asked again with more thought if the answer does not fit the building"""
    P, info = ai.from_claude(i, model=o.model, effort='medium' if medium else o.effort, city=o.name)
    g = i['g']
    h = make.high(i)
    plan = shapely.union_all([shapely.make_valid(shapely.Polygon(p[2][0])).buffer(0.05) for p in P])
    cover = plan.intersection(g).area / g.area
    air = windows.openwork(P, info['paint']) if {'wheel', 'bow'} & set(info['real']) else ()
    d = make.truth(i, [p for k, p in enumerate(P) if k not in air]) if ai.trust(i) and 'wheel' not in info['real'] else None
    info.update(cover=round(cover, 2), error=d and d['median'], rough=d and d['mean'])
    roofed = i['shape']['tags'].get('building') not in (None, 'no', 'ruins')
    told = d and info['known'] == 'laser'
    bad = (
        (roofed and cover < 0.6) or (not told and h and not 0.75 < top(P) / h < 4) or (told and d['median'] > 4)
    )  # ruins and ring walls are open by nature; the map often knows the height of the roof only, not of the tower or dome
    return P, info, bad


def poor(x):
    try:
        return claude(*x)[2]
    except Exception as e:
        return False


def answer(i, o):
    return os.path.basename(ai.question(i, o.model, o.effort, o.name)[1])


def duel(x):
    """pictures of both candidates, small, from the same side"""
    i, o = x
    try:
        r = free(i)
        P = claude(i, o)[0]
        return [clay.view(clay.mesh(p), 215, 34, 420) for p in (r[1], P)]
    except Exception as e:
        print('   ', i['en'], repr(e)[:160], flush=True)
        return None


def model(x):
    """-> way, solids, what is known about them"""
    i, o = x
    t = time.time()
    r = None if o.all else free(i)
    cost = wait = 0
    if r and r[0] == 'parts' and not o.free:  # two candidates: whichever looked truer beside the photo
        try:
            P, info, bad = claude(i, o)
            w = ai.better(i, answer(i, o))
            cost = info['dollars'] + (w or {}).get('dollars', 0)
            wait = info['wait']
            r = (
                ('claude', P, info)
                if w and w['claude'] and not bad
                else (*r[:2], dict(r[2], **{k: info.get(k) for k in ('front', 'look', 'wall', 'roof')}))
            )
        except Exception as e:
            pass
    if not r and not o.free:
        for more in (False, True):
            try:
                P, info, bad = claude(i, o, more)
                cost += info['dollars']
                wait += info['wait']
                r = (
                    ('claude', P, info) if not r or not bad and (info['error'] or 0) <= 0.85 * (r[2]['error'] or 99) else r
                )  # the second one has to be clearly better
            except Exception as e:
                bad = True
                print('   ', i['en'], repr(e)[:160], flush=True)
                break
            if not bad:
                break
    if not r:
        r = free(i)
    if not r and ai.trust(i):
        s = make.from_scan(i)
        r = ('laser', *s) if s else None
    if not r:
        s = make.from_parts(i)
        s = s and fitted(i, s)
        r = ('parts', *s) if s and s[1].get('covered', 0) > 0.5 else ('block', *make.from_block(i))
    way, P, info = r
    try:
        P, paint, n = hill.lift(i, P, info.get('paint'))
        info = dict(info, paint=paint, rock=n) if n else info
    except Exception as e:
        print('    rock of', i['en'], repr(e)[:160], flush=True)
    return way, P, dict(info, dollars=cost, wait=wait, work=round(time.time() - t - 0, 2))


WINDS = {w: k * 45 for k, w in enumerate(ai.WINDS)}


def side(i, info):
    """where the photographer stands: a little beside the main front"""
    if info.get('look') is not None:
        return (info['look'] + 24) % 360
    m = re.match(r'(north|south|east|west)(?:-(north|south|east|west))*', (info.get('front') or i.get('front') or '').lower())
    if m:
        w = m.group(0).split('-')
        v = sum(
            np.array({'north': (0, 1), 'south': (0, -1), 'east': (1, 0), 'west': (-1, 0)}[x]) * (1 if k < 1 else 0.8)
            for k, x in enumerate(w)
        )
        return (math.degrees(math.atan2(v[0], v[1])) + 24) % 360
    return 292 if i['shape']['tags'].get('building') in ('church', 'cathedral', 'chapel', 'basilica') else 205


def levels(P):
    """how high a model reaches where: four outlines, each with the height that everything in it has at least"""
    h = top(P)
    T = [
        (max(p[1]) if isinstance(p[1], list) else p[1], shapely.make_valid(shapely.Polygon(p[2][0], [r for r in p[2][1:] if len(r) > 2])))
        for p in P
    ]
    return [(shapely.union_all([g for t, g in T if t >= f * h - 0.01]).simplify(0.5), f * h) for f in (0.2, 0.4, 0.65, 0.9)]


def steps(P, E, most=2.2):
    """which solids show no real wall, only the small steps between the slices of a dome or a roof (those take the colour of the roof)"""
    h = top(P)
    out = []
    for own, low, L in E:
        seen = own - low > 0.1
        step = seen & (own - low < most) & (low > 0.25 * h)
        out.append(bool(L[step].sum() > 0 and L[seen & ~step].sum() < 0.04 * L.sum()))
    return out


def finish(x):
    """solids -> the file of the map layer, both badges, its line in the list"""
    i, (way, P, info), o = x
    import badge, tiles
    from PIL import Image

    E = windows.edges(P)
    q = lambda v: int(round(v * 20))
    K, paint, out = [], [], []
    num = lambda c: K.index(c) if c in K else K.append(c) or len(K) - 1
    wall, roof = [parts.colour(info.get(k) or i.get(k)) for k in ('wall', 'roof')]
    tint = [(quiet(w or wall or STONE), quiet(r or w or roof or wall or STONE)) for w, r in info.get('paint') or [(None, None)] * len(P)]
    tint = (
        [(r, r) if small else (w, r) for (w, r), small in zip(tint, steps(P, E))]
        if way == 'model' and any(w != r for w, r in tint)
        else tint
    )
    air = windows.openwork(P, tint)
    air = air if {'wheel', 'bow'} & set(info.get('real') or []) or len(air) > 0.6 * len(P) else set()
    tint = [(steel(w), steel(r)) if k in air else (w, r) for k, (w, r) in enumerate(tint)]
    for (b, z, R), c in zip(P, tint):
        out.append([q(b), [q(v) for v in z] if isinstance(z, list) else q(z), *[[q(v) for p in r for v in p] for r in R]])
        paint += [num(c[0]), num(c[1])]
    A = np.concatenate([np.asarray(r) for _, _, R in P for r in R])
    x0, y0 = A.min(0)
    x1, y1 = A.max(0)
    size = max(x1 - x0, y1 - y0)
    res = max(0.12, size / 420)
    e = 2 * res
    box = (x0 - e, y0 - e, x1 + e, y1 + e)
    rgb, al = clay.picture(clay.mesh(P), box, res)
    box = (box[0], box[3] - rgb.shape[0] * res, box[0] + rgb.shape[1] * res, box[3])
    url = lambda im, **k: (
        lambda f: (im.save(f, 'WEBP', method=6, **k), 'data:image/webp;base64,' + base64.b64encode(f.getvalue()).decode())[1]
    )(io.BytesIO())
    tex = url(Image.fromarray((np.clip(np.where(al[..., None] > 0.02, rgb, 0.9), 0, 1) * 255 + 0.5).astype('uint8')), quality=80)
    id = i['id']
    name = json.dumps(id)
    d = dict(box=[round(float(v), 2) for v in box], tex=tex, parts=out, colors=K, paint=paint)
    peak = max(P, key=lambda p: max(p[1]) if isinstance(p[1], list) else p[1])
    c = np.asarray(peak[2][0]).mean(0)
    h = top(P)
    d['top'] = [round(float(v), 1) for v in ((*c, h) if size < 2.4 * h else ((x0 + x1) / 2, (y0 + y1) / 2, h))]
    w = i.get('walls')
    w = None if w and w['kind'] in (info.get('real') or []) else w  # real arches or columns are not painted once more
    try:
        skin = windows.paint(P, tint, w, E, bare=air | set(range(info.get('rock', 0))))
    except Exception as x:
        print('    walls of', i['en'], repr(x)[:160], flush=True)
        skin = None
    if skin:
        d.update(skin=url(skin[0], quality=66, alpha_quality=30), faces=skin[1], wear=skin[2])
    open(f'{o.out}/{id}.js', 'w').write(f'(window.MONUMENTS??={{}})[{name}]=' + json.dumps(d, separators=(',', ':')))
    s = side(i, info)
    day, night = badge.both(P, tint, s)
    foot = shapely.union_all([shapely.make_valid(shapely.Polygon(p[2][0])).buffer(0.6) for p in P])
    try:
        skip, also = tiles.near(
            i['at0'], shapely.union_all([foot, i['g']]) if i['shape']['b'] else foot
        )  # inside an open ruin or an arcade no plain block may stand either
    except Exception as x:
        skip, also = [], []
    try:
        eye, tilt = tiles.side(i['at0'], foot, h, s, skip, o.around)
    except Exception as x:
        eye, tilt = s, 60
    en, el = short(i['en']), short(i.get('el') or i['en'])
    if o.pictures:
        clay.view(clay.mesh(P), 215, 34, 420).save(f'{o.out}/{id}.jpg', quality=86)
    return (
        dict(
            id=id,
            city=o.id,
            en=en,
            el=el,
            **({} if tilt == 60 else dict(pitch=tilt)),
            at=list(i['at0']),
            rank=i['rank'],
            size=round(size),
            high=round(h),
            bearing=round((eye + 180) % 360),
            skip=skip,
            also=[n for n in also if n not in (i['en'], i.get('el'))],
        ),
        {id: url(day, quality=88), id + '|dark': url(night, quality=88)},
        dict(
            id=id,
            q=i['q'],
            en=i['en'],
            way=way,
            solids=len(P),
            kb=os.path.getsize(f'{o.out}/{id}.js') // 1024,
            **{k: info.get(k) for k in ('source', 'by', 'error', 'rough', 'cover', 'dollars', 'wait', 'work', 'front')},
        ),
    )


def steel(c):
    return '#a3b0bd' if min(int(c[k : k + 2], 16) for k in (1, 3, 5)) > 175 else c


def quiet(c, most=0.42):
    """no colour louder or darker than stone, brick, copper and slate in soft light"""
    import colorsys

    h, l, s = colorsys.rgb_to_hls(*(int(c[k : k + 2], 16) / 255 for k in (1, 3, 5)))
    l = l if l > 0.5 else 0.42 + 0.16 * l
    l += 0.12 * (1 - l)
    return '#%02x%02x%02x' % tuple(
        round(v * 255) for v in colorsys.hls_to_rgb(h, min(l, 0.88), min(s, 0.15 if 0.5 < h < 0.75 and l < 0.65 else most))
    )


def short(n):
    """a name that fits under a badge: no brackets, no second half after a dash"""
    n = re.sub(r'\s*\([^)]*\)', '', n)
    n = n.split(' - ')[0] if len(n) > 32 else n
    return n[0].upper() + n[1:]


def slug(s, used):
    s = re.sub(r'[^a-z0-9]+', '', unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode().lower())[:28] or 'place'
    n = s
    k = 2
    while n in used:
        n = f'{s}{k}'
        k += 1
    used.add(n)
    return n


CREW = []


def crew(o):
    """the helpers that share the work, started once and fresh (a copy of a process with open threads can hang)"""
    if not CREW:
        CREW.append(mp.get_context('spawn').Pool(o.jobs))
    return CREW[0]


def city(name, o):
    from concurrent.futures import ThreadPoolExecutor

    T = [time.time()]
    tick = lambda: T.append(time.time()) or round(T[-1] - T[-2], 1)
    la, lo, nm = pick.place(name)
    o.name = nm
    show = name if name.lower() in nm.lower() else nm
    o.id = slug(show, set())  # London, not Greater London
    o.out = o.to or f'{HERE}/out/{o.id}'
    used = set()
    I = pick.find(name, o.most, o.km)
    pick.parts(I)
    front.know(I)
    find = tick()
    for k, i in enumerate(I):
        i['id'] = o.id[:3] + slug(i['en'], used)
        i['rank'] = k + 1
        i['flat'] = None
    if o.blind:
        [i.update(Z=(None, None)) for i in I]
    with ThreadPoolExecutor(12) as x:
        list(x.map(scan, I))
    look = tick()
    if o.ask or o.judge or not o.free:  # every answer that is needed, all at once; they are kept, so nothing is paid twice
        kept = f'{ai.osm.KEEP}/free-{o.id}-{o.most}.json'
        J = json.load(open(kept)) if os.path.exists(kept) else {}
        if not o.all and any(i['q'] not in J for i in I):
            J = {i['q']: r and r[0] for i, r in zip(I, crew(o).map(free, I, chunksize=1))}
            json.dump(J, open(kept, 'w'))
        need = I if o.all else [i for i in I if J[i['q']] != 'model']
        both = [] if o.all else [i for i in need if J[i['q']]]
        judge = tick()
        try:
            W = {} if o.judge else ai.looks([i['en'] for i in I if i not in need], nm)
            [i.update(W.get(i['en']) or {}) for i in I]
        except Exception as e:
            print('    looks', repr(e)[:160], flush=True)
        try:
            A = {} if o.judge else windows.ask(I, nm, make.high)
            [i.update(walls=A.get(i['q'])) for i in I]
        except Exception as e:
            A = {}
            print('    windows', repr(e)[:160], flush=True)

        def go(i, effort=o.effort):
            try:
                return ai.ask(i, o.model, effort, nm)[0]['dollars']
            except Exception as e:
                ai.no(e)
                print('   ', i['en'], repr(e)[:200], flush=True)
                return 0

        if not o.judge:
            if o.half:
                ai.ask_half(need, o.model, o.effort, nm)
            with ThreadPoolExecutor(12) as x:
                paid = sum(x.map(go, need))
            again = [i for i, b in zip(need, crew(o).map(poor, [(i, o) for i in need], chunksize=1)) if b]
            with ThreadPoolExecutor(12) as x:
                paid += sum(x.map(lambda i: go(i, 'medium'), again))  # an answer that does not fit gets a second try with more thought
            new = [i for i in both if not ai.better(i, answer(i, o))]
            if new:  # volunteers' parts or Claude? a look at both
                V = crew(o).map(duel, [(i, o) for i in new], chunksize=1)
                with ThreadPoolExecutor(6) as x:
                    list(x.map(lambda q: q[1] and ai.better(q[0], answer(q[0], o), q[1], nm), zip(new, V)))
            paid += sum((ai.better(i, answer(i, o)) or {}).get('dollars', 0) for i in both) + sum(a['dollars'] for a in A.values())
        print(
            f'{nm}: {len(I)} monuments, {len(need)} for Claude'
            + (f', ${paid:.2f}' if not o.judge else '')
            + f'; seconds: find {find}, scans {look}, judge {judge}, ask {tick()}',
            flush=True,
        )
        if o.ask or o.judge:
            return
    os.makedirs(o.out, exist_ok=True)
    M = crew(o).map(model, [(i, o) for i in I], chunksize=1)
    fit = tick()
    [make.prepare(i) for i in I]
    o.around = [(i['at0'], levels(m[1])) for i, m in zip(I, M)]
    R = crew(o).map(finish, [(i, m, o) for i, m in zip(I, M)], chunksize=1)
    draw = tick()
    S, B, L = zip(*R)
    B = {k: v for b in B for k, v in b.items()}
    J = lambda v: json.dumps(v, ensure_ascii=False, separators=(',', ':'))
    open(f'{o.out}/badges.js', 'w').write('window.MONUMENT_BADGES={...window.MONUMENT_BADGES,...' + J(B) + '}')
    open(f'{o.out}/sites.js', 'w').write('window.MONUMENT_SITES=[...(window.MONUMENT_SITES??[]),...' + J(S) + ']')
    ways = {w: sum(l['way'] == w for l in L) for w in ('model', 'parts', 'claude', 'laser', 'block')}
    err = [l['error'] for l in L if l['error'] is not None]
    r = dict(
        id=o.id,
        name=show,
        at=[la, lo],
        monuments=len(L),
        ways=ways,
        dollars=round(sum(l['dollars'] or 0 for l in L), 3),
        seconds=dict(find=find, scans=look, models=fit, pictures=draw),
        error=round(float(np.median(err)), 2) if err else None,
        kb=sum(l['kb'] for l in L),
        list=L,
    )
    json.dump(r, open(f'{o.out}/report.json', 'w'), ensure_ascii=False, indent=0, default=float)
    print(
        f'{nm}: {len(L)} monuments, {", ".join(f"{v} {k}" for k, v in ways.items() if v)}; ${r["dollars"]:.2f}; '
        + (f'middle difference to the laser {r["error"]} m; ' if err else '')
        + f'{r["kb"] // 1024 or 1} MB; seconds {r["seconds"]}',
        flush=True,
    )
    for l in L:
        print(
            '   ',
            l['en'][:34].ljust(35),
            l['way'].ljust(7),
            str(l['solids']).rjust(4),
            'solids',
            f'{l["error"]} m' if l['error'] is not None else '',
            f'cover {l["cover"]}' if l['cover'] else '',
            flush=True,
        )
    if o.pack:
        import pack

        print(len(pack.pack(o.pack, [o.out], run=crew(o).imap)[0]), 'landmarks in', o.pack, flush=True)
    return r


if __name__ == '__main__':
    a = argparse.ArgumentParser()
    a.add_argument('cities', nargs='+')
    a.add_argument('--most', type=int, default=30)
    a.add_argument('--km', type=float)
    a.add_argument('--model', default='claude-sonnet-5-6')
    a.add_argument('--effort', default='low')
    a.add_argument('--free', action='store_true')
    a.add_argument('--all', action='store_true')
    a.add_argument('--ask', action='store_true')
    a.add_argument('--blind', action='store_true')
    a.add_argument('--pictures', action='store_true')
    a.add_argument('--half', action='store_true')
    a.add_argument('--judge', action='store_true')
    a.add_argument('--to')
    a.add_argument('--pack', default='landmarks')
    a.add_argument('--jobs', type=int, default=min(8, os.cpu_count() or 4))
    o = a.parse_args()
    for c in o.cities:
        city(c, o)
