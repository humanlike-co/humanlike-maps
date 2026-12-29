# Open laser scans, no key: height above ground around any point, in metres, north up. One small reader per country.
import io, math, os, re, sys, threading, time, hashlib, urllib.parse, urllib.request
import numpy as np
from PIL import Image
from scipy import ndimage
import osm

Image.MAX_IMAGE_PIXELS = None
DOOR, SHUT = {}, set()  # one queue per service: England closes the door, for hours, when it is asked several things at once


def get(u, t=60):
    os.makedirs(osm.KEEP, exist_ok=True)
    f = f'{osm.KEEP}/{hashlib.sha1(u.encode()).hexdigest()[:16]}.bin'
    if os.path.exists(f):
        return open(f, 'rb').read()
    host = u.split('/')[2]
    shy = 'data.gov.uk' in host
    door = DOOR.setdefault(host, threading.Semaphore(1 if shy else 4))
    for n in range(4):
        with door:
            if host in SHUT:
                raise RuntimeError('closed for now')
            try:
                b = urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': osm.AGENT}), timeout=t).read()
                time.sleep(1.2 if shy else 0)
                break
            except urllib.error.HTTPError as e:
                if shy and n == 3:
                    SHUT.add(host)
                if e.code not in (429, 502, 503) or n == 3:
                    raise RuntimeError(f'{e.code} {re.sub("<[^>]*>|[^ -~]+", " ", e.read().decode(errors="ignore"))[:80]}')
                time.sleep(5 * 2**n if shy else 0)
        time.sleep(0 if shy else 6 * (n + 1))
    open(f, 'wb').write(b)
    return b


# --- map projections, by hand: transverse Mercator (Krueger) for most countries
def tm(lat, lon, lon0, k0, fe, fn, lat0=0, a=6378137.0, f=1 / 298.257222101):
    n = f / (2 - f)
    A = a / (1 + n) * (1 + n**2 / 4 + n**4 / 64)
    al = [n / 2 - 2 / 3 * n**2 + 5 / 16 * n**3, 13 / 48 * n**2 - 3 / 5 * n**3, 61 / 240 * n**3]
    q = 2 * math.sqrt(n) / (1 + n)

    def xy(p, l):
        t = np.sinh(np.arctanh(np.sin(p)) - q * np.arctanh(q * np.sin(p)))
        xi, et = np.arctan2(t, np.cos(l)), np.arctanh(np.sin(l) / np.sqrt(1 + t * t))
        return A * (et + sum(v * np.cos(2 * (j + 1) * xi) * np.sinh(2 * (j + 1) * et) for j, v in enumerate(al))), A * (
            xi + sum(v * np.sin(2 * (j + 1) * xi) * np.cosh(2 * (j + 1) * et) for j, v in enumerate(al))
        )

    x, y = xy(np.radians(lat), np.radians(np.asarray(lon) - lon0))
    y0 = xy(np.radians(np.float64(lat0)), np.float64(0))[1] if lat0 else 0
    return fe + k0 * x, fn + k0 * (y - y0)


def shift(lat, lon, T, a2, f2):
    """WGS84 -> an older ellipsoid (7 numbers)"""
    p, l = np.radians(lat), np.radians(lon)
    a, f = 6378137.0, 1 / 298.257223563
    e = f * (2 - f)
    v = a / np.sqrt(1 - e * np.sin(p) ** 2)
    x, y, z = v * np.cos(p) * np.cos(l), v * np.cos(p) * np.sin(l), v * (1 - e) * np.sin(p)
    tx, ty, tz, s, rx, ry, rz = T
    s = 1 + s * 1e-6
    rx, ry, rz = [math.radians(r / 3600) for r in (rx, ry, rz)]
    X, Y, Z = tx + s * x - rz * y + ry * z, ty + rz * x + s * y - rx * z, tz - ry * x + rx * y + s * z
    e2 = f2 * (2 - f2)
    r = np.hypot(X, Y)
    P = np.arctan2(Z, r * (1 - e2))
    for _ in range(4):
        V = a2 / np.sqrt(1 - e2 * np.sin(P) ** 2)
        P = np.arctan2(Z + e2 * V * np.sin(P), r)
    return np.degrees(P), np.degrees(np.arctan2(Y, X))


def merc(lat, lon):
    R = 6378137
    return R * np.radians(lon), R * np.log(np.tan(math.pi / 4 + np.radians(lat) / 2))


def british(lat, lon):
    p, l = shift(lat, lon, (-446.448, 125.157, -542.060, 20.4894, -0.1502, -0.2470, -0.8421), 6377563.396, 1 / 299.3249646)
    return tm(p, l, -2, 0.9996012717, 400000, -100000, 49, 6377563.396, 1 / 299.3249646)


def dutch(lat, lon):
    p, l = 0.36 * (np.asarray(lat) - 52.1551744), 0.36 * (np.asarray(lon) - 5.38720621)
    R = {
        (0, 1): 190094.945,
        (1, 1): -11832.228,
        (2, 1): -114.221,
        (0, 3): -32.391,
        (1, 0): -0.705,
        (3, 1): -2.340,
        (1, 3): -0.608,
        (0, 2): -0.008,
        (2, 3): 0.148,
    }
    S = {
        (1, 0): 309056.544,
        (0, 2): 3638.893,
        (2, 0): 73.077,
        (1, 2): -157.984,
        (3, 0): 59.788,
        (0, 1): 0.433,
        (2, 2): -6.439,
        (1, 1): -0.032,
        (0, 4): 0.092,
        (1, 4): -0.054,
    }
    return 155000 + sum(v * p**i * l**j for (i, j), v in R.items()), 463000 + sum(v * p**i * l**j for (i, j), v in S.items())


utm32 = lambda la, lo: tm(la, lo, 9, 0.9996, 500000, 0)
utm33 = lambda la, lo: tm(la, lo, 15, 0.9996, 500000, 0)
polish = lambda la, lo: tm(la, lo, 19, 0.9993, 500000, -5300000)


# --- the services
def tiff(b):
    if b[:2] not in (b'II', b'MM'):
        k = b.find(b'II*\x00')
        k = k if k >= 0 else b.find(b'MM\x00*')
        if k < 0:
            raise RuntimeError(f'no picture: {b[:200]}')
        b = b[k:]
    a = np.asarray(Image.open(io.BytesIO(b)), 'float32')
    return np.where((a < -400) | (a > 9000) | ~np.isfinite(a), np.nan, a)


def wcs(base, cov, x='x', y='y', fmt='image/tiff', extra=''):
    return lambda e0, n0, e1, n1: tiff(
        get(
            f'{base}?service=WCS&version=2.0.1&request=GetCoverage&coverageId={cov}&format={urllib.parse.quote(fmt)}&subset={x}({e0},{e1})&subset={y}({n0},{n1}){extra}'
        )
    )


def ign(layer):
    return lambda e0, n0, e1, n1: np.frombuffer(
        get(
            'https://data.geopf.fr/wms-r?'
            + urllib.parse.urlencode(
                dict(
                    SERVICE='WMS',
                    VERSION='1.3.0',
                    REQUEST='GetMap',
                    LAYERS=f'IGNF_LIDAR-HD_{layer}_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93',
                    STYLES='',
                    CRS='EPSG:3857',
                    BBOX=f'{e0},{n0},{e1},{n1}',
                    WIDTH=int((e1 - e0) / 0.75),
                    HEIGHT=int((n1 - n0) / 0.75),
                    FORMAT='image/x-bil;bits=32',
                    EXCEPTIONS='text/xml',
                )
            )
        ),
        '<f4',
    ).reshape(int((n1 - n0) / 0.75), int((e1 - e0) / 0.75))


E = 'https://environment.data.gov.uk/spatialdata/'
LAND = {  # box lat0, lon0, lat1, lon1; projection; surface; ground (None: the surface already is height above ground, False: taken from the streets around); name, licence
    'france': ((41.3, -5.2, 51.1, 9.6), merc, ign('MNH'), None, 'IGN LiDAR HD', 'Licence Ouverte 2.0'),
    'netherlands': (
        (50.7, 3.3, 53.6, 7.25),
        dutch,
        wcs('https://service.pdok.nl/rws/ahn/wcs/v1_0', 'dsm_05m'),
        wcs('https://service.pdok.nl/rws/ahn/wcs/v1_0', 'dtm_05m'),
        'AHN',
        'CC0',
    ),
    'england': (
        (49.9, -5.8, 55.8, 1.8),
        british,
        wcs(
            E + 'lidar-composite-digital-surface-model-last-return-dsm-1m/wcs',
            '9ba4d5ac-d596-445a-9056-dae3ddec0178__Lidar_Composite_Elevation_LZ_DSM_1m',
            'E',
            'N',
        ),
        False,
        'Environment Agency LIDAR',
        'Open Government Licence 3.0',
    ),
    'westgermany': (
        (50.3, 5.8, 52.6, 9.5),
        utm32,
        wcs('https://www.wcs.nrw.de/geobasis/wcs_nw_ndom', 'nw_ndom'),
        None,
        'Geobasis NRW',
        'Datenlizenz Deutschland Zero 2.0',
    ),
}


def local(A, e0, n0, e1, n1, proj, F, half, res):
    n = int(round(2 * half / res))
    x = (np.arange(n) + 0.5) * res - half
    X, Y = np.meshgrid(x, -x)
    e, m = proj(F.lat + Y / F.ky, F.lon + X / F.kx)
    return ndimage.map_coordinates(
        A, [(n1 - m) / (n1 - n0) * A.shape[0] - 0.5, (e - e0) / (e1 - e0) * A.shape[1] - 0.5], order=0, mode='nearest'
    )


def scan(lat, lon, half, res=0.5, only=None):
    """-> height above ground (metres, north up, 2*half wide), name of the source; None where no open scan is known"""
    F = osm.Flat(lat, lon)
    for k, (b, proj, top, ground, name, lic) in LAND.items():
        if only and k != only or not (b[0] < lat < b[2] and b[1] < lon < b[3]):
            continue
        h = half * 1.06 + 4
        c = [proj(lat + s * h / F.ky, lon + t * h / F.kx) for s in (-1, 1) for t in (-1, 1)]
        e0, e1, n0, n1 = [int(v) for v in (min(q[0] for q in c), max(q[0] for q in c) + 1, min(q[1] for q in c), max(q[1] for q in c) + 1)]
        e1 += (e0 - e1) % 3
        n1 += (n0 - n1) % 3
        try:
            A = local(top(e0, n0, e1, n1), e0, n0, e1, n1, proj, F, half, res)
        except Exception as x:
            'closed for now' in str(x) or print(f'   no scan from {k}: {str(x)[:110]}\n', end='', flush=True)
            continue
        if np.isnan(A).mean() > 0.5 or np.nanmax(A) - np.nanmin(A) < 3:
            continue
        if ground:
            g = local(ground(e0, n0, e1, n1), e0, n0, e1, n1, proj, F, half, res)
            i = ndimage.distance_transform_edt(np.isnan(g), return_distances=False, return_indices=True)
            g = ndimage.gaussian_filter(g[i[0], i[1]], 4 / res)
            A = A - g
        elif ground is False:
            q = np.where(np.isnan(A), np.nanmedian(A), A)
            low = ndimage.minimum_filter(ndimage.median_filter(q, 5), int(60 / res))
            A = A - ndimage.gaussian_filter(low, 18 / res)
        return np.clip(np.nan_to_num(A, nan=0.0), 0, 900), k
    return None, None


def snap(Z, box, rings, reach=5):
    """an outline drawn from pictures can lie a few metres off: moves it to where the roof edges of the scan are"""
    from PIL import ImageDraw

    r = (box[2] - box[0]) / Z.shape[1]
    h, w = Z.shape
    im = Image.new('1', (w, h))
    D = ImageDraw.Draw(im)
    [D.polygon([((x - box[0]) / r - 0.5, (box[3] - y) / r - 0.5) for x, y in R], fill=int(k == 0)) for k, R in enumerate(rings)]
    m = np.asarray(im)
    ins = m & ~ndimage.binary_erosion(m, iterations=max(1, int(2 / r)))
    out = ndimage.binary_dilation(m, iterations=max(1, int(2 / r))) & ~m
    H = np.minimum(Z, 12)
    best = (-9e9, 0, 0)
    n = int(reach / r)
    ji, jo = np.nonzero(ins), np.nonzero(out)
    for dy in range(-n, n + 1):
        for dx in range(-n, n + 1):
            s = (
                H[np.clip(ji[0] + dy, 0, h - 1), np.clip(ji[1] + dx, 0, w - 1)].mean()
                - H[np.clip(jo[0] + dy, 0, h - 1), np.clip(jo[1] + dx, 0, w - 1)].mean()
                - 0.012 * math.hypot(dx, dy) * r
            )
            best = max(best, (s, dx * r, -dy * r))
    return best[1], best[2]
