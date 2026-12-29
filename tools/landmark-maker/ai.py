# Monuments nobody has in 3D yet. Claude looks at one free photo and the exact outline and answers with a short list of simple shapes.
import base64, hashlib, io, json, math, os, re, sys, threading, time, urllib.error, urllib.parse, urllib.request
import numpy as np, shapely
from shapely.affinity import rotate, translate
from shapely.geometry import Point, box
import clay, front, glb, hill, make, osm, parts

PRICE = {'claude-opus-5-6': (4, 20), 'claude-sonnet-5-6': (2, 10), 'claude-haiku-5-5': (0.1, 0.5)}  # dollars per million tokens in, out
WINDS = 'north north-east east south-east south south-west west north-west'.split()
wind = lambda d: WINDS[round(d % 360 / 45) % 8]
ONE = threading.Semaphore(2)  # two at a time: the photo server is free and shared by everybody


def nearby(i, r=130):
    """for a building without a photo of its own: a free one taken close by, best one whose title names it -> (address, whether it surely shows it)"""
    a, b = i['at']
    u = 'https://commons.wikimedia.org/w/api.php?' + urllib.parse.urlencode(
        dict(
            action='query',
            format='json',
            generator='geosearch',
            ggsprimary='all',
            ggsnamespace=6,
            ggsradius=r,
            ggscoord=f'{a:.6f}|{b:.6f}',
            ggslimit=50,
            prop='coordinates|imageinfo',
            iiprop='mime|size',
            colimit=50,
        )
    )

    def get():
        for k in range(7):
            try:
                with ONE:
                    d = json.load(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': osm.AGENT}), timeout=40))
                    time.sleep(0.6)
                return [
                    [
                        p['title'],
                        (p.get('coordinates') or [{}])[0].get('lat') or a,
                        (p.get('coordinates') or [{}])[0].get('lon') or b,
                        p['imageinfo'][0],
                    ]
                    for p in d.get('query', {}).get('pages', {}).values()
                    if p.get('imageinfo')
                ]
            except urllib.error.HTTPError as e:
                if e.code not in (429, 503) or k == 6:
                    raise
                time.sleep(min(60, float(e.headers.get('Retry-After') or 0) or 5 * 2**k))

    import pick

    F = osm.Flat(a, b)
    L = [
        (
            max(pick.like(n, re.sub(r'[\d_()-]+', ' ', t[5:].rsplit('.', 1)[0])) for n in (i['en'], i.get('el') or '')),
            -np.hypot(*shapely.get_coordinates(F(Point(lo, la)))[0]),
            t,
            (la, lo),
        )
        for t, la, lo, m in osm.kept('photos ' + u, get)
        if m['mime'] == 'image/jpeg'
        and m['width'] > 700
        and not re.search(
            r'\b(map|plan|logo|interior|inside|fresco|mosaic|inscription|icon|panorama|aerial|statue|bust|detail|exhibit|coin|vase)',
            t,
            re.I,
        )
    ]
    if not L:
        return None, False
    s, d, t, i['own'] = max(L, key=lambda x: (x[0] >= 0.7, x[0] if x[0] >= 0.7 else 0, x[1]))
    return (t[5:], s >= 0.7) if s >= 0.7 or d > -70 else (None, False)


SHUT = []  # when the photo server last refused for good


def address(n, width):
    """where Commons keeps a picture ready in one of its usual sizes: one request instead of three"""
    u = n.strip().replace(' ', '_')
    u = u[:1].upper() + u[1:]
    h = hashlib.md5(u.encode()).hexdigest()
    q = urllib.parse.quote(u)
    return f'https://upload.wikimedia.org/wikipedia/commons/thumb/{h[0]}/{h[:2]}/{q}/{width}px-{q}'


def fetch(n, width):
    """the picture n of Wikimedia Commons, or None if the server does not give it now"""
    U = ([address(n, width), address(n, 500)] if n.lower().endswith(('.jpg', '.jpeg')) else []) + [
        'https://commons.wikimedia.org/wiki/Special:FilePath/' + urllib.parse.quote(n) + f'?width={width}'
    ]
    for u in U:
        tries = 1 if SHUT and time.time() - SHUT[-1] < 600 else 4
        for k in range(tries):
            try:
                with ONE:
                    b = urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': osm.AGENT}), timeout=60).read()
                    time.sleep(0.25)
                return b
            except urllib.error.HTTPError as e:
                if e.code not in (429, 503):
                    break  # not in this size
                if k < tries - 1:
                    time.sleep(min(30, float(e.headers.get('Retry-After') or 0) or 4 * 2**k))
                else:
                    SHUT.append(time.time())
            except OSError:
                time.sleep(2)
    return None


def photo(i, width=960):
    """the picture Wikidata shows for it, from Wikimedia Commons. None if there is none, or if the server gives none now: then the building is made without it"""
    if not i.get('photo') and i.get('n', 9) < 8 and 'sure' not in i:
        try:
            i['photo'], i['sure'] = nearby(i)
        except Exception as e:
            i['sure'] = False
            print('    no photo search for', i['en'], repr(e)[:80], flush=True)
    if not i.get('photo'):
        return None
    n = urllib.parse.unquote(i['photo'].split('FilePath/')[-1])
    os.makedirs(osm.KEEP, exist_ok=True)
    f = f'{osm.KEEP}/photo-{hashlib.sha1(n.encode()).hexdigest()[:12]}.jpg'
    if not os.path.exists(f):
        b = fetch(n, width)
        if not b:
            i['photo'], i['sure'] = None, False
            print('    the photo server gives none now for', i['en'], '(made without; run it again later for a better one)', flush=True)
            return None
        from PIL import Image

        m = Image.open(io.BytesIO(b)).convert('RGB')
        m.thumbnail((width, width))
        m.save(f, quality=88)
    return f


def frame(i):
    """the building's own axes: x along its long side"""
    make.prepare(i)
    g = i['g']
    R = [np.array(p.exterior.coords)[:-1] for p in shapely.get_parts(g)]
    a = clay.outline_axis(R)
    q = rotate(g, -a, origin=(0, 0))
    b = q.bounds
    if b[3] - b[1] > b[2] - b[0]:
        a += 90
        q = rotate(g, -a, origin=(0, 0))
        b = q.bounds
    m = ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)
    return a, m, translate(q, -m[0], -m[1])


# What Claude answers with, one line per solid (short lines cost less than half of the same thing in JSON): name -> its numbers
LINES = dict(
    outline='a z',
    box='x y w d a z',
    gable='x y w d a e z',
    hip='x y w d a e z',
    pyramid='x y w d a e z',
    cylinder='x y w a z',
    cone='x y w a e z',
    dome='x y w a e z',
    onion='x y w a e z',
    ball='x y w a z',
    arch='x y w d a z',
    row='x y x2 y2 n w a z',
    ring='x y R n w a z',
    wheel='x y w d a z',
    bow='x y w d a z',
)
ROUND = ('cylinder', 'cone', 'dome', 'onion', 'ball')
SYSTEM = """You build small clay models of famous buildings for a city map, like the landmarks on Apple Maps: few simple solids in true size, recognised at first sight from above and from the side.

You get the exact outline of the building on the ground in metres, often a photo, and what is known of its heights. Answer with these lines only, one solid per line:

front <where the main front looks and where it is, for example: south-west, at x = -40>
wall #rrggbb
roof #rrggbb
outline a z                       the exact outline itself, from height a to z; in=2 shrinks it by 2 m on all sides
box x y w d a z                   flat top
gable x y w d a e z ridge=x       walls up to e, ridge at z, running along x or y
hip x y w d a e z                 slopes on all four sides
pyramid x y w d a e z
cylinder x y D a z                n=8 for an octagon
cone x y D a e z
dome x y D a e z                  round wall from a to e, dome from e to z
onion x y D a e z
ball x y D a z                    a sphere from a to z
arch x y w d a z o=14 h=29 way=x  block with a round-arched passage o wide and h high that runs through along x
row x1 y1 x2 y2 n D a z           n round columns in a line
ring x y R n D a z                n round columns in a circle
wheel x y w d a z                 an upright round frame like a big wheel at a fair, w wide along x, d thick, from a to z; r=3 is the width of its rim
bow x y w d a z                   a free-standing arch like a rainbow, w from foot to foot along x, d thick, from a at its feet to z at its top; r=4 is its own width

x, y = its middle, w = size along x, d = size along y, D = diameter, R = radius, a = height where it begins, z = its highest point; metres above the ground. If needed at the end of a line: t=30 (turned counter-clockwise by so many degrees), wall=#rrggbb roof=#rrggbb (if not the usual colours; as they look in daylight), mx=5 (also its mirror image across x = 5), my=0 (also its mirror image across y = 0; with both, all four).

Where solids overlap the taller one is seen, so domes and towers may run down into the body; but an arch stays open only if no outline or box fills it. What stands on something begins where that ends. The outline already is the outer edge: nothing sticks out of it by more than a metre or two, except steps.

Find out first where things are: match the outline (apse, transept, portico, towers, courts) and the heights with what you know of this building and with the photo. Then write 10 to 45 lines, the large ones first, then what makes it recognisable: domes with drum and lantern, towers with their spires, gables, porticoes, minarets. Use the real measurements of the building where you know them. Leave out what a map never shows: windows, doors, railings, statues below 3 m."""
ASKED = 'lines 1'  # a new number asks everything again


def read(text):
    """Claude's lines -> list of shapes"""
    out, say = [], {}
    for l in text.splitlines():
        p = l.strip().strip('`*-').split()
        if not p:
            continue
        if p[0].strip(':') in ('front', 'wall', 'roof'):
            say[p[0].strip(':')] = ' '.join(p[1:])
            continue
        if p[0] not in LINES:
            continue
        names = LINES[p[0]].split()
        s = dict(k=p[0])
        for x in p[1:]:
            if '=' in x:
                k, q = x.split('=', 1)
                k = {'D': 'w'}.get(k, k)
                s[k] = q if k in ('ridge', 'way', 'wall', 'roof') else float(q) if re.fullmatch(r'-?[\d.]+', q) else None
        v, n = (
            [re.sub(r'^[A-Za-z]{1,2}(?=-?[\d.])', '', x) for x in p[1:] if '=' not in x],
            [n for n in names if n not in s],
        )  # now and then it writes a0 z4 for 0 4
        if 'e' in n and len(v) == len(n) - 1:
            n.remove('e')  # a cone given only by its foot and its tip
        try:
            s.update({n: float(x) for n, x in zip(n, v)})
        except ValueError:
            continue
        if 'e' in names:
            s.setdefault('e', s.get('a'))
        if any(s.get(n) is None for n in names):
            continue
        out.append({k: v for k, v in s.items() if v is not None})
    return out, say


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
            [np.array(i['big'].exterior.coords)[:-1]]
            + [np.array(q.coords)[:-1] for q in i['big'].interiors if shapely.Polygon(q).area > 6],
        )
    dx, dy = i['snap']
    c, s = math.cos(math.radians(a)), math.sin(math.radians(a))

    def at(X, Y):
        x, y = X + m[0], Y + m[1]
        e, o = x * c - y * s + dx, x * s + y * c + dy
        return Z[np.clip(((half - o) / r).astype(int), 0, n - 1), np.clip(((e + half) / r).astype(int), 0, n - 1)]

    return at, (dx, dy)


def heights(i, a, m, g, across=26):
    """the laser's heights as a small table in the building's own axes"""
    at, by = laser(i, a, m)
    b = g.bounds
    c = max(1.5, (b[2] - b[0]) / across, (b[3] - b[1]) / 18)
    c = round(c * 2) / 2
    nx, ny = max(1, math.ceil((b[2] - b[0]) / c)), max(1, math.ceil((b[3] - b[1]) / c))
    X, Y = (np.arange(nx) - (nx - 1) / 2) * c + (b[0] + b[2]) / 2, ((ny - 1) / 2 - np.arange(ny)) * c + (b[1] + b[3]) / 2
    o = (np.arange(5) - 2) / 5 * c
    U, V = np.meshgrid((X[:, None] + o).ravel(), (Y[:, None] + o[::-1]).ravel())
    Z = np.where(shapely.contains_xy(g, U, V), at(U, V), np.nan).reshape(ny, 5, nx, 5)
    import warnings

    warnings.simplefilter('ignore')
    H = np.nanmedian(np.moveaxis(Z, 2, 1).reshape(ny, nx, 25), 2)
    T = np.nanmax(np.moveaxis(Z, 2, 1).reshape(ny, nx, 25), 2)
    H = np.where(T - H > 6, T, H)
    return (
        f'Heights above the ground measured by a laser from above, in metres, one number per cell of {c:g} x {c:g} m, a dot outside the outline. They are exact for roofs, domes and towers; glass and lattice read too low. A laser does not see below roofs: arches, columns and porticoes you add yourself.\nx: '
        + ' '.join(f'{v:.0f}' for v in X)
        + '\n'
        + '\n'.join(f'y {y:.0f}: ' + ' '.join('.' if np.isnan(v) else f'{v:.0f}' for v in r) for y, r in zip(Y, H))
    )


def drawn(i, a, m, most=36):
    """the 3D parts volunteers drew, in the building's own axes"""
    c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
    L = []
    for t, p in i.get('parts') or []:
        q = shapely.transform(i['F'](p), lambda r: np.stack([r[:, 0] * c + r[:, 1] * s - m[0], -r[:, 0] * s + r[:, 1] * c - m[1]], -1))
        b = q.bounds
        z = osm.metres(t.get('height')) or (osm.metres(t.get('building:levels')) or 0) * 3.5
        if z:
            L.append(
                (
                    q.area,
                    f'{(b[0] + b[2]) / 2:.0f} {(b[1] + b[3]) / 2:.0f} {b[2] - b[0]:.0f} {b[3] - b[1]:.0f} {osm.metres(t.get("min_height")) or 0:g} {z:g} {t.get("roof:shape") or "flat"}',
                )
            )
    return (
        'Parts of it that volunteers drew on the map, as x y w d a z roof. Mostly right, sometimes rough or not complete:\n'
        + '\n'.join(l for _, l in sorted(L, key=lambda q: -q[0])[:most])
        if len(L) > 2
        else ''
    )


def trust(i):
    """a laser looks through glass and lattice and has not seen what was built later: use it only if it reaches the known height"""
    if not i.get('Z') or i['Z'][0] is None:
        return False
    make.prepare(i)
    Z = i['Z'][0]
    n = len(Z)
    h = i['half'] + 8
    r = 2 * h / n
    X = (np.arange(n) + 0.5) * r - h
    U, V = np.meshgrid(X, -X)
    q = Z[shapely.contains_xy(i['g'].buffer(2), U, V)]
    z = make.high(i)
    return len(q) > 30 and float((q > 2.5).mean()) > 0.55 and (not z or np.percentile(q, 99.7) > 0.62 * z and np.median(q) > 0.09 * z)


HILL = '\n\nIt stands on a rock or a hill. The script builds that from a height map and lifts every one of your solids to the ground where it stands. So build only walls, towers and houses, as if the ground were level at height 0: no rock, no platform, no outline line; long walls as several pieces of at most 25 m each.'


def Lonlat(p, F):
    return Point(F.lon + p[0] / F.kx, F.lat + p[1] / F.ky)


def little(i, T, f):
    """what is said in addition about a building the world hardly knows, so that nothing is made up"""
    if i.get('n', 9) >= 8:
        return ''
    tell = i.get('tell') or ', '.join(
        f'{k}={T[k]}' for k in ('building', 'historic', 'tourism', 'amenity', 'man_made', 'leisure') if T.get(k)
    )
    return (
        (f'\n\nOn the map: {tell}.' if tell else '')
        + (
            '\n\nThe photo was taken close by and may show something else: use it only where it fits the outline.'
            if f and i.get('sure') is False
            else ''
        )
        + '\n\nThis is a small place that few people know. Build what the photo, the outline and the data show. Where they show nothing, give the plain form that is usual for such a building there, in 3 to 12 lines, and make nothing up.'
    )


PAID = {}
LIST = threading.Lock()


def paid(i, about, model, notes, f):
    """an answer that was bought already for the same building: the free servers draw an outline a few centimetres differently, which is no reason to ask again. -> its file and its axes"""
    with LIST:  # several ask at the same time: the list has to be whole before the second one looks
        if not PAID:
            import glob

            all = {'': []}
            for n in sorted(glob.glob(osm.KEEP + '/lines-*.json'), key=os.path.getmtime):
                d = json.load(open(n))
                d.get('q') and all.setdefault(d['q'], []).append(dict(d, file=n))
            PAID.update(all)
    frame(i)
    area = i['g'].area
    near = lambda p: math.hypot((p[0] - i['at0'][0]) * 111200, (p[1] - i['at0'][1]) * 111200 * math.cos(math.radians(p[0]))) < 1.5
    for d in sorted(
        PAID.get(i['q'], []), key=lambda d: d['known'] != about['known']
    ):  # one that was bought while the scan was closed serves too; it keeps the heights it was drawn with
        if (
            d['model'] == model
            and d['effort'] == about['effort']
            and (d['known'] == about['known'] or about['known'] == 'laser')
            and d['notes'] == notes
            and d['seen'] == (f and os.path.basename(f) or '')
            and near(d['at'])
            and abs(d['area'] / area - 1) < 0.015
        ):
            q = rotate(i['g'], -d['a'], origin=(0, 0))
            return d['file'], (d['a'], tuple(d['m']), shapely.simplify(translate(q, -d['m'][0], -d['m'][1]), 0.4))


def question(i, model='claude-sonnet-5-6', effort='low', city='', laser=True):
    """everything Claude gets to see about one building, and the file its answer is kept in"""
    a, m, g = frame(i)
    g = shapely.simplify(g, 0.4)
    b = g.bounds
    R = [
        [[round(float(x), 1), round(float(y), 1)] for x, y in np.array(r.coords)[:-1]]
        for p in shapely.get_parts(g)
        for r in [p.exterior, *p.interiors]
        if shapely.Polygon(r).area > 6
    ]
    h = make.high(i)
    T = i['shape']['tags']
    f = photo(i)
    more = heights(i, a, m, g) if laser and trust(i) else drawn(i, a, m)
    ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
    own = lambda p: (lambda q: (q.x * ca + q.y * sa - m[0], -q.x * sa + q.y * ca - m[1]))(i['F'](p))
    say = (
        f"""Building: {i['en']}{', ' + city if city else ''}.
{f'Height of its highest point: {h:g} m.' if h else ''}{f' Levels: {T['building:levels']}.' if T.get('building:levels') else ''}
x points to the {wind(90 - a)} (compass {round((90 - a) % 360)} degrees), y points to the {wind(-a)} (compass {round(-a % 360)} degrees). The outline reaches from x = {b[0]:.0f} to {b[2]:.0f} and from y = {b[1]:.0f} to {b[3]:.0f}.
{'Outlines of its ' + str(len(shapely.get_parts(g))) + ' buildings, courts as rings of their own' if i['shape'].get('site') else 'Outline, outer ring first, then courts'}:
{json.dumps(R, separators=(',', ':'))}
{chr(10).join('One of them, around x = %.0f, y = %.0f: %s.' % (*own(p), n) for n, p in i['shape'].get('names') or [])}

{more}""".replace('\n\n\n', '\n\n').strip()
        + (
            '\n\nCareful: this building came to an end once (destroyed, closed or rebuilt), but the outline is what stands there today. If that is a later building, build the one of today in its plain form and not the old one of the photo; if it was rebuilt as it was, build that.'
            if i.get('gone')
            else ''
        )
        + (
            ''.join(
                f'\n\n{n}, around x = {own(Q)[0]:.0f}, y = {own(Q)[1]:.0f}, stands there as a model of its own: leave it out completely.'
                for n, p, F in i.get('leave') or []
                for Q in [Lonlat(p, F)]
            )
        )
        + (HILL if hill.rises(i) is not None else '')
        + front.hint(i, a, m, g)
        + little(i, T, f)
    )
    content = (
        [
            {
                'type': 'image',
                'source': {'type': 'base64', 'media_type': 'image/jpeg', 'data': base64.standard_b64encode(open(f, 'rb').read()).decode()},
            }
        ]
        if f
        else []
    ) + [{'type': 'text', 'text': say}]
    key = hashlib.sha1((model + effort + ASKED + say + (f and os.path.basename(f) or '')).encode()).hexdigest()[:14]
    notes = hashlib.sha1(
        (
            say.split('\n\n', 1)[0].split('\n')[0]
            + '|'
            + ''.join(n for n, _, _ in i.get('leave') or [])
            + ('|hill' if hill.rises(i) is not None else '')
            + ('|gone' if i.get('gone') else '')
            + ('|little' if i.get('n', 9) < 8 else '')
        ).encode()
    ).hexdigest()[:8]
    kind = 'laser' if more.startswith('Heights') else 'parts' if more else ''
    old = paid(i, dict(effort=effort, known=kind), model, notes, f)
    sign = dict(
        q=i['q'],
        at=[float(v) for v in i['at0']],
        a=a,
        m=[float(v) for v in m],
        area=float(i['g'].area),
        notes=notes,
        seen=f and os.path.basename(f) or '',
    )
    return (
        dict(
            model=model, max_tokens=24000, system=SYSTEM, messages=[{'role': 'user', 'content': content}], output_config={'effort': effort}
        ),
        old[0] if old else f'{osm.KEEP}/lines-{key}.json',
        dict(name=i['en'], photo=bool(f), known=kind, effort=effort, **sign),
        old[1] if old else (a, m, g),
    )


def store(r, keep, about, seconds, half=False):
    """answer -> file, with its price"""
    if r.stop_reason != 'end_turn':
        raise RuntimeError(f'no usable answer: {r.stop_reason}')
    u = r.usage
    p = PRICE[about['model']]
    json.dump(
        dict(
            about,
            text=''.join(b.text for b in r.content if b.type == 'text'),
            seconds=round(seconds, 1),
            dollars=round((u.input_tokens * p[0] + u.output_tokens * p[1]) / 1e6 / (2 if half else 1), 5),
            tokens=(u.input_tokens, u.output_tokens),
        ),
        open(keep, 'w'),
    )


CLAUDE, DOOR = [], threading.Lock()


def no(e):
    """no key, a wrong one or an empty account: going on would only make poor models, so one sentence and the end. Everything else (a busy server) may pass"""
    s = str(e)
    why = (
        'there is no key'
        if 'authentication method' in s
        else 'the key is not accepted'
        if getattr(e, 'status_code', 0) in (401, 403)
        else 'the account has no credit left'
        if 'credit balance' in s
        else ''
    )
    if why:
        raise SystemExit(
            f'\nClaude does not open: {why}. Sign in with "ant auth login" or set ANTHROPIC_API_KEY, or add --free to go without Claude.\nWhat was fetched is kept: the next start goes on from here.'
        )


def claude():
    """the way to Claude, opened once and only when something new is asked. A free question first shows whether the key fits"""
    with DOOR:
        if not CLAUDE:
            import anthropic

            c = anthropic.Anthropic()
            try:
                c.models.list(limit=1)
            except Exception as e:
                no(e)
            CLAUDE.append(c)
    return CLAUDE[0]


def ask(i, *a, **k):
    q, keep, about, F = question(i, *a, **k)
    if not os.path.exists(keep):
        t = time.time()
        with claude().messages.stream(**q) as s:
            r = s.get_final_message()
        store(r, keep, dict(about, model=q['model']), time.time() - t)
    d = json.load(open(keep))
    if 'q' not in d and 'q' in about:
        t = os.path.getmtime(keep)
        d.update({k: about[k] for k in ('q', 'at', 'a', 'm', 'area', 'notes', 'seen')})
        json.dump(d, open(keep, 'w'))
        os.utime(keep, (t, t))  # an older answer learns which building it is for
    S, say = read(d['text'])
    if len(S) < (3 if i.get('n', 9) >= 8 else 1):
        raise RuntimeError('no usable answer: ' + d['text'][:200])
    return dict(d, shapes=S, **say), *F


def looks(names, city, model='claude-sonnet-5-6'):
    """what a free model does not tell: where the postcard side looks and the two colours. One small question for all of them"""
    keep = f'{osm.KEEP}/looks-{hashlib.sha1((city + "|".join(names)).encode()).hexdigest()[:14]}.json'
    if names and not os.path.exists(keep):
        r = claude().messages.create(
            model=model,
            max_tokens=6000,
            output_config={'effort': 'low'},
            messages=[
                {
                    'role': 'user',
                    'content': f'Buildings in {city}. For each: which way does its main front look, the side seen on postcards, and what colour are its walls and its roof (the same twice where it is all of one material)? One line each, only: number, one of north, north-east, east, south-east, south, south-west, west, north-west, then #rrggbb #rrggbb.\n'
                    + '\n'.join(f'{k + 1} {n}' for k, n in enumerate(names)),
                }
            ],
        )
        p = PRICE[model]
        W = {
            names[int(m[1]) - 1]: dict(front=m[2], wall=m[3], roof=m[4])
            for m in re.finditer(
                r'(?m)^\W*(\d+)\W+((?:north|south|east|west)(?:-(?:east|west))?)\W+(#[0-9a-fA-F]{6})\W+(#[0-9a-fA-F]{6})',
                ''.join(b.text for b in r.content if b.type == 'text'),
            )
            if 0 < int(m[1]) <= len(names)
        }
        json.dump(dict(looks=W, dollars=(r.usage.input_tokens * p[0] + r.usage.output_tokens * p[1]) / 1e6), open(keep, 'w'))
    return json.load(open(keep))['looks'] if names else {}


def better(i, about, made=None, city='', model='claude-sonnet-5-6'):
    """does Claude's clay model beat the one from volunteers' parts? A look at both beside the photo, asked in both orders; the free one stays unless it loses twice. made = the two pictures (free, Claude); without them only what was answered before"""
    keep = f'{osm.KEEP}/better-{hashlib.sha1((i["q"] + about).encode()).hexdigest()[:14]}.json'
    if not os.path.exists(keep) and made:
        from PIL import Image
        from concurrent.futures import ThreadPoolExecutor

        def pic(m, n):
            m = m.convert('RGB')
            m.thumbnail((n, n))
            f = io.BytesIO()
            m.save(f, 'JPEG', quality=85)
            return {
                'type': 'image',
                'source': {'type': 'base64', 'media_type': 'image/jpeg', 'data': base64.b64encode(f.getvalue()).decode()},
            }

        def go(swap):
            A, B = made[::-1] if swap else made
            say = lambda t: {'type': 'text', 'text': t}
            f = photo(i)
            r = claude().messages.create(
                model=model,
                max_tokens=3000,
                output_config={'effort': 'low'},
                messages=[
                    {
                        'role': 'user',
                        'content': [
                            say(f'{i["en"]}{", " + city if city else ""}.' + (' A photo of it:' if f else '')),
                            *([pic(Image.open(f), 500)] if f else []),
                            say('Clay model A, seen from the south-west and above:'),
                            pic(A, 420),
                            say('Clay model B, the same view:'),
                            pic(B, 420),
                            say(
                                'Both are small models for a city map. Which one is truer to the real building and recognised sooner: its towers, domes, roofs and front in the right shape and place? Pieces that float in the air or are plainly wrong count heavily against a model, small details count little. Answer with one line: A, B or SAME, then in at most 12 words why.'
                            ),
                        ],
                    }
                ],
            )
            t = ''.join(b.text for b in r.content if b.type == 'text').strip()
            m = re.match(r'\W*(A|B|SAME)\b', t, re.I)
            p = PRICE[model]
            return m and m[1].upper() == ('A' if swap else 'B'), t[:160], (r.usage.input_tokens * p[0] + r.usage.output_tokens * p[1]) / 1e6

        with ThreadPoolExecutor(2) as x:
            R = list(x.map(go, (False, True)))
        json.dump(dict(claude=all(r[0] for r in R), why=[r[1] for r in R], dollars=round(sum(r[2] for r in R), 5)), open(keep, 'w'))
    return json.load(open(keep)) if os.path.exists(keep) else None


def ask_half(items, *a, most=3600, **k):
    """many at once at half the price: Anthropic answers when it has room, usually within minutes. -> seconds it took.
    An order is written down until its answers are kept: a run that was stopped picks it up again and pays nothing twice"""
    import glob
    from concurrent.futures import ThreadPoolExecutor

    def put(i):
        try:
            return question(i, *a, **k)
        except Exception as e:
            print('    no question for', i['en'], repr(e)[:160], flush=True)  # one building that fails must not stop the others

    with ThreadPoolExecutor(6) as x:
        Q = [q for q in x.map(put, items) if q]
    Q = {os.path.basename(x[1])[:-5]: x for x in Q if not os.path.exists(x[1])}
    t = time.time()
    note = lambda id: f'{osm.KEEP}/order-{id}.json'
    if not Q:
        return 0
    c = claude()
    old = {n: os.path.basename(f)[6:-5] for f in glob.glob(note('*')) for n in json.load(open(f))}
    new = [n for n in Q if n not in old]
    orders = {old[n] for n in Q if n in old}
    if new:
        try:
            b = c.messages.batches.create(requests=[dict(custom_id=n, params=Q[n][0]) for n in new])
        except Exception as e:
            no(e)
            raise
        json.dump(new, open(note(b.id), 'w'))
        orders.add(b.id)
    print(
        f'   {len(new)} questions at half price' + (f', {len(Q) - len(new)} already on their way' if len(Q) > len(new) else ''), flush=True
    )
    for id in orders:
        while c.messages.batches.retrieve(id).processing_status != 'ended':
            if time.time() - t > most:
                raise RuntimeError(f'still waiting for {id}: start again later')
            time.sleep(5)
        for r in c.messages.batches.results(id):
            if r.custom_id not in Q:
                continue
            q, keep, about, _ = Q[r.custom_id]
            try:
                store(
                    r.result.message, keep, dict(about, model=q['model']), time.time() - t, True
                ) if r.result.type == 'succeeded' else print('   ', about['name'], r.result.type, flush=True)
            except Exception as e:
                print('   ', about['name'], repr(e)[:160], flush=True)
        if os.path.exists(note(id)):
            os.remove(note(id))
    return time.time() - t


def copies(s):
    """a shape and its mirror images"""
    L = [s]
    for ax, o in (('mx', 'x'), ('my', 'y')):
        if ax in s:
            L += [
                dict(q, **{o: 2 * s[ax] - q[o], 't': -(q.get('t') or 0)}, **({o + '2': 2 * s[ax] - q[o + '2']} if o + '2' in q else {}))
                for q in L
                if abs(2 * s[ax] - 2 * q[o]) > 0.2 or q.get('t') or q['k'] == 'row'
            ]
    return L


def stand(P, G, tol=0.7):
    """nothing floats: what has nothing below or beside it reaches down to what is there. G: kind, base and solids of every shape"""
    if any(k in ('wheel', 'bow') for k, *_ in G):
        return 0  # cabins hang on a wheel
    top = [max(z) if isinstance(z, list) else z for _, z, _ in P]
    plan = [shapely.make_valid(shapely.Polygon(R[0], R[1:])) for _, _, R in P]
    T = shapely.STRtree(plan)
    n = 0
    for k, lo, i, j in sorted(G, key=lambda q: q[1]):
        if lo < tol or k == 'arch' or i == j:
            continue
        q = shapely.union_all(plan[i:j]).buffer(0.4)
        near = [x for x in T.query(q, 'intersects') if not i <= x < j]
        if any(P[x][0] <= lo + tol and top[x] >= lo - tol for x in near):
            continue
        q = q.buffer(-0.5) if q.area > 9 else q
        to = max((top[x] for x in near if P[x][0] < lo and plan[x].intersection(q).area > 0.2 * min(q.area, plan[x].area)), default=0.0)
        n += 1
        for x in range(i, j):
            if P[x][0] <= lo + 0.05:
                P[x][0] = to
    return n


def one(s, g, room):
    """one line -> its height above the ground, its solids"""
    k, x, y, w = s['k'], s.get('x', 0), s.get('y', 0), abs(s.get('w', 1))
    d = abs(s.get('d') or w)
    lo, z = max(0, s['a']), s['z']
    e = min(max(s.get('e', z), lo), z)
    t = s.get('t') or 0
    S = []
    put = lambda q: translate(rotate(q, t, origin=(0, 0)), x, y)
    if z - lo < 0.05:
        return lo, S
    if k == 'outline':
        S = [r for p in parts.polygons(g.buffer(-abs(s.get('in') or 0), join_style='mitre')) if p.area > 1 for r in parts.roof(p, lo, z)]
    elif k in ('row', 'ring'):
        n = int(max(1, min(90, s['n'])))
        C = (
            [(x + (s['x2'] - x) * j / max(1, n - 1), y + (s['y2'] - y) * j / max(1, n - 1)) for j in range(n)]
            if k == 'row'
            else [
                (x + s['R'] * math.cos(2 * math.pi * (j + 0.5) / n), y + s['R'] * math.sin(2 * math.pi * (j + 0.5) / n)) for j in range(n)
            ]
        )
        S = [r for c in C for r in parts.roof(Point(c).buffer(max(0.25, w / 2), 2 if n > 24 else 3), lo, z)]
    elif k in ('wheel', 'bow'):  # upright slices of a rim: smooth outside, small steps inside
        A = w / 2
        c = (lo + z) / 2 if k == 'wheel' else lo
        B = z - c
        r = min(s.get('r') or max(1.2, 0.035 * w), 0.4 * A)
        n = 44
        X = [-A * math.cos(math.pi * j / n) for j in range(n + 1)]
        up = lambda x, a, b: b * math.sqrt(max(0, 1 - (x / a) ** 2))
        o = [up(x, A, B) for x in X]
        i = [up(x, A - r, B - r) for x in X]
        for j in range(n):
            R = np.array(put(shapely.Polygon([(X[j], -d / 2), (X[j + 1], -d / 2), (X[j + 1], d / 2), (X[j], d / 2)])).exterior.coords)[:-1]
            S.append([c + min(i[j], i[j + 1]), [c + o[j] + 0.02, c + o[j + 1] + 0.02, c + o[j + 1] + 0.02, c + o[j] + 0.02], [R]])
            if k == 'wheel':
                S.append([c - max(o[j], o[j + 1]), [c - i[j], c - i[j + 1], c - i[j + 1], c - i[j]], [R]])
        S = [q for q in S if max(q[1]) > q[0] + 0.05]
    elif k == 'arch':
        thru = s.get('way') or ('y' if w >= d else 'x')
        L, D = (w, d) if thru == 'y' else (d, w)
        o = min(s.get('o') or L / 3, 0.9 * L)
        h = min(s.get('h') or 0.7 * (z - lo), 0.97 * (z - lo))
        r = o / 2
        v = int(np.clip(o / 1.5, 5, 12))
        u = [r * math.sin(math.pi / 2 * j / v) for j in range(v + 1)]
        B = [(-L / 2, -r, lo), (r, L / 2, lo)] + [
            (
                sg * p if sg > 0 else -q,
                q if sg > 0 else -p,
                lo + max(h - r, 0) + math.sqrt(max(0, r * r - ((p + q) / 2) ** 2)) * min(1, h / r),
            )
            for sg in (1, -1)
            for p, q in zip(u, u[1:])
        ]
        for p, q, c in B:
            S += [
                r
                for b in parts.polygons(put(box(p, -D / 2, q, D / 2) if thru == 'y' else box(-D / 2, p, D / 2, q)).intersection(room))
                for r in parts.roof(b, c, z)
            ]
    else:
        n = int(s.get('n') or 0)
        q = (
            shapely.Polygon(
                [(w / 2 * math.cos(2 * math.pi * (j + 0.5) / n), d / 2 * math.sin(2 * math.pi * (j + 0.5) / n)) for j in range(n)]
            )
            if k in ROUND and 3 <= n <= 16
            else shapely.affinity.scale(Point(0, 0).buffer(1, 7), w / 2, d / 2)
            if k in ROUND
            else box(-w / 2, -d / 2, w / 2, d / 2)
        )
        q = put(q)
        cut = q.intersection(room)
        q = q if cut.area > (0.8 if k in ROUND else 0.99) * q.area else cut
        r = s.get('ridge')  # a dome stays round although it reaches a little over the edge
        r = r or ('x' if w >= d else 'y')
        turn = t + (0 if r == 'x' else 90)
        if k == 'ball':  # the lower half in steps, the upper half smooth
            q = max((p for p in parts.polygons(q) if p.area > 0.05), key=lambda p: p.area, default=None)
            if q is None:
                return lo, S
            c = q.centroid
            mid = (lo + z) / 2
            f = np.linspace(-math.pi / 2, 0, 7)
            S = [
                [
                    mid + (mid - lo) * math.sin(u),
                    mid + (mid - lo) * math.sin(v),
                    [parts.rings(shapely.affinity.scale(q, math.cos(v), math.cos(v), origin=c))[0]],
                ]
                for u, v in zip(f, f[1:])
            ] + parts.lathe(q, mid - 0.05, [(math.cos(v), mid + (z - mid) * math.sin(v)) for v in np.linspace(0, math.pi / 2, 8)])
            q = shapely.Polygon()
        for p in parts.polygons(q):
            p.area > 0.05 and S.extend(
                parts.roof(
                    p,
                    lo,
                    z,
                    {'gable': 'gabled', 'hip': 'hipped', 'pyramid': 'pyramidal'}.get(k, k if k in ('cone', 'dome', 'onion') else 'flat'),
                    z - e if k not in ('box', 'cylinder') else None,
                    -turn if k == 'gable' else None,
                )
            )
    return lo, S


def build(shapes, a, m, g, wall=None, roof=None):
    """the short list -> clay solids around the middle of the outline, and their colours"""
    P, paint, G = [], [], []
    room = g.buffer(3, join_style='mitre')
    for s in (c for s in shapes for c in copies(s)):
        try:
            lo, S = one(s, g, room)
        except Exception as x:
            print('    left out:', {k: v for k, v in s.items() if v is not None}, repr(x)[:90], flush=True)
            continue  # one odd line must not cost the whole building
        if not S:
            continue
        G.append((s['k'], lo, len(P), len(P) + len(S)))
        P += S
        paint += [(parts.colour(s.get('wall') or wall), parts.colour(s.get('roof') or roof))] * len(S)
    stand(P, G)
    c, si = math.cos(math.radians(a)), math.sin(math.radians(a))
    M = np.array([[c, si], [-si, c]])
    return [[b, z, [(np.asarray(r) + m) @ M for r in R]] for b, z, R in P], paint


SIXTEEN = {
    w: k * 22.5
    for k, w in enumerate(
        'north north-north-east north-east east-north-east east east-south-east south-east south-south-east south south-south-west south-west west-south-west west west-north-west north-west north-north-west'.split()
    )
}


def compass(t):
    """west-north-west, at x = -67 -> 292.5"""
    m = re.match(r'(north|south|east|west)(-(north|south|east|west)){0,2}', (t or '').lower())
    return m and SIXTEEN.get(m[0])


def faces(front, a):
    """which way the front looks, in degrees. The side of the outline it names (at x = -40) is exact; the compass word decides where it names two, and alone where the two do not agree"""
    w = compass(front)
    D = [
        ((90 - a if k == 'x' else -a) + (0 if float(v) > 0 else 180)) % 360
        for k, v in re.findall(r'\b([xy]) = \+?(-?\d+(?:\.\d+)?)', front or '')
        if float(v)
    ]
    off = lambda d: 0 if w is None else abs((d - w + 540) % 360 - 180)
    d = min(D, key=off, default=None)
    return w if d is None or off(d) > 75 else d


def from_claude(i, fitted=True, **k):
    """fitted = the laser straightens the heights afterwards (its picture has to be in i['Z']), but only if Claude knew them while drawing. What was drawn from the photo alone keeps its proportions: stretched later it looked worse to neutral judges"""
    r, a, m, g = ask(i, **k)
    S = r['shapes']
    more = {}
    P, paint = build(S, a, m, g, r.get('wall'), r.get('roof'))
    thin = {'wheel', 'bow'} & {s['k'] for s in S}
    if fitted and r['known'] == 'laser' and k.get('laser', True) and trust(i) and 'wheel' not in thin:
        import windows

        P, d = make.stretch(i, P, windows.openwork(P, paint) if thin else ())
        more = dict(line=d and d.get('line'))
    return P, dict(
        look=faces(r.get('front'), a),
        parts=len(P),
        known=r['known'],
        source=f'{r["model"]} from {"a photo and " if r["photo"] else ""}the outline'
        + (', laser' if r['known'] == 'laser' else ', drawn parts' if r['known'] else ''),
        paint=paint,
        front=r.get('front'),
        wall=r.get('wall'),
        roof=r.get('roof'),
        shapes=len(S),
        real=[k for k, w in (('arches', 'arch'), ('columns', 'row')) if sum(q.get('n') or 1 for q in S if q['k'] == w) >= 4]
        + [q['k'] for q in S if q['k'] in ('wheel', 'bow')],
        dollars=r['dollars'],
        wait=r['seconds'],
        tokens=r['tokens'],
        **more,
    )
