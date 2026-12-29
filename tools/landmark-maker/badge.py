# A photograph of the finished model for its round badge: sun from the left, real shadows, blue sky or night, white ring.
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
import clay

rgb = lambda h: np.array([int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)])
STONE = '#ecdcb8'


def triangles(P, paint):
    """solids -> triangles, the way they look, wall or top, colour (-1 = none of its own)"""
    V, C, K = [], [], []
    for p, c in zip(P, paint):
        t = clay.mesh([p])
        n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
        l = np.linalg.norm(n, axis=1)
        t = t[l > 1e-6]
        flat = np.abs(n[l > 1e-6, 2]) / l[l > 1e-6] < 0.05
        w, r = (rgb(x) if x else np.full(3, -1.0) for x in c)
        V.append(t)
        K.append(flat)
        C.append(np.where(flat[:, None], w, r))
    V = np.concatenate(V)
    n = np.cross(V[:, 1] - V[:, 0], V[:, 2] - V[:, 0])
    return V, n / np.linalg.norm(n, axis=1)[:, None], np.concatenate(K), np.concatenate(C)


def draw(S, near, N):
    """nearest triangle at every spot. S = corners in the picture (n, 3, 2), near = plane of nearness per triangle (a, b, c): a*x + b*y + c, nan = looks away"""
    D = np.full((N, N), -np.inf)
    I = np.full((N, N), -1, int)
    ok = np.isfinite(near).all(1)
    lo, hi = np.floor(S.min(1)).astype(int), np.ceil(S.max(1)).astype(int) + 1
    for k in np.nonzero(ok & (hi > 0).all(1) & (lo < N).all(1))[0]:
        (i0, j0), (i1, j1) = np.maximum(lo[k], 0), np.minimum(hi[k], N)
        if i1 <= i0 or j1 <= j0:
            continue
        im = Image.new('1', (int(i1 - i0), int(j1 - j0)))
        ImageDraw.Draw(im).polygon([(x - i0 - 0.5, y - j0 - 0.5) for x, y in S[k]], fill=1)
        a, b, c = near[k]
        q = a * (np.arange(i0, i1) + 0.5)[None] + b * (np.arange(j0, j1) + 0.5)[:, None] + c
        cut = (slice(j0, j1), slice(i0, i1))
        up = np.asarray(im) & (q > D[cut])
        D[cut] = np.where(up, q, D[cut])
        I[cut] = np.where(up, k, I[cut])
    np.seterr(invalid='ignore')
    for ax in (0, 1, 0, 1):  # closes gaps of one pixel between neighbouring triangles
        l, r = np.roll(D, 1, ax), np.roll(D, -1, ax)
        m = np.minimum(l, r)
        ok = np.isfinite(m)
        e = np.where(ok, np.abs(m), 0) * 0.003 + 1e-9
        gap = ok & (m > np.where(np.isfinite(D), D, -1e9) + e) & (np.abs(np.where(ok, l - r, 1e9)) < e)
        D, I = np.where(gap, m, D), np.where(gap, np.where(l > r, np.roll(I, 1, ax), np.roll(I, -1, ax)), I)
    return D, I


def soft(a, r):
    for ax in (0, 1):
        for _ in range(2):
            p = np.pad(a, [(r + 1, r) if x == ax else (0, 0) for x in (0, 1)], mode='edge').cumsum(ax)
            a = (np.take(p, range(2 * r + 1, p.shape[ax]), ax) - np.take(p, range(0, p.shape[ax] - 2 * r - 1), ax)) / (2 * r + 1)
    return a


def closer(A, most=7):
    """a long low thing would be a line in its badge: the picture shows only the stretch around its highest point"""
    lo, hi = A.min(0), A.max(0)
    L, H = max(hi[0] - lo[0], hi[1] - lo[1]), hi[2] - lo[2]
    if L <= most * H:
        return np.ones(len(A), bool)
    top = A[A[:, 2] > hi[2] - 0.12 * H]
    c = top[np.argmin(((top[:, :2] - (lo[:2] + hi[:2]) / 2) ** 2).sum(1)), :2]
    near = np.hypot(*(A[:, :2] - c).T) < max(most / 2 * H, 12)
    return near if near.sum() > 8 else np.ones(len(A), bool)


def photos(P, paint, side=200, tilt=9, N=512, stone=STONE, ground='#9db56c', seed=3, light=False):
    """side = compass direction the camera stands in -> picture by day, picture by night"""
    V, n, wall, own = triangles(P, paint)
    w3 = np.ptp(V.reshape(-1, 3), 0)
    wide = w3[2] < 10 and max(w3[:2]) > 9 * w3[2] and min(w3[:2]) > 0.35 * max(w3[:2])
    tilt = 34 if wide else tilt  # ruins and ring walls: whole, from higher up
    az, el = math.radians(90 - side), math.radians(tilt)
    back = np.array([math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)])
    right = np.array([-math.sin(az), math.cos(az), 0])
    up = np.cross(back, right)
    A = V.reshape(-1, 3)
    A = (
        A
        if np.ptp(A[:, :2], 0).max() <= 7 * np.ptp(A[:, 2])
        else np.concatenate([V + (np.roll(V, -1, 1) - V) * t for t in np.arange(8) / 8]).reshape(-1, 3)
    )  # a long wall has points between its corners too
    A = A if wide else A[closer(A, 9)]
    X = V.reshape(-1, 3)
    mid = (A.min(0) + A.max(0)) / 2
    size = float(np.linalg.norm(A.max(0) - A.min(0)))
    C = mid + back * size * 2.4
    X = X - C
    z = np.maximum(-(X @ back), 0.05 * size)
    U, W_ = X @ right / z, X @ up / z
    X = A - C
    z = -(X @ back)
    u, v = X @ right / z, X @ up / z
    w, h = np.ptp(u), np.ptp(v)
    D = N * 0.89
    k = min(0.90 * D / w, 0.76 * D / h)
    foot = lambda: D * (0.33 if h * k > 0.6 * D else 0.25 if h * k > 0.35 * D else 0.17)
    um = (u.max() + u.min()) / 2
    for _ in range(12):  # nothing but wide feet may touch the ring
        far = np.hypot(k * (u - um), foot() - k * (v - v.min()))
        far = far[v > v.min() + 0.35 * h].max()
        if far <= 0.462 * D:
            break
        k *= max(0.9, 0.46 * D / far)
    cx = N / 2 - k * um
    cy = N / 2 + foot() + k * v.min()
    S = np.stack([cx + k * U, cy - k * W_], 1).reshape(-1, 3, 2)
    a, b, c, d = n @ right, n @ up, -(n @ back), (n * (V[:, 0] - C)).sum(1)
    d = np.where(d > -1e-6 * size, np.nan, d)
    near, I = draw(S, np.stack([a / k / d, -b / k / d, (c - a * cx / k + b * cy / k) / d], 1), N)
    hit = I >= 0
    zz = 1 / np.where(hit, near, 1)
    gx, gy = np.meshgrid((np.arange(N) + 0.5 - cx) / k, (cy - np.arange(N) - 0.5) / k)
    ray = right[None, None] * gx[..., None] + up[None, None] * gy[..., None] - back
    g = ray[..., 2] < -1e-4
    tg = np.where(g, -C[2] / np.where(g, ray[..., 2], -1), 0)
    W = C + ray * np.where(hit, zz, tg)[..., None]
    nn = np.where(hit[..., None], n[I], [0, 0, 1.0])
    sa = az - math.radians(52)
    se = math.radians(38)
    sun = np.array([math.cos(sa) * math.cos(se), math.sin(sa) * math.cos(se), math.sin(se)])
    r2 = np.array([-math.sin(sa), math.cos(sa), 0])
    u2 = np.cross(sun, r2)
    M = 900
    ks = M * 0.98 / size
    B = V.reshape(-1, 3) - mid
    S2 = np.stack([M / 2 + ks * (B @ r2), M / 2 - ks * (B @ u2)], 1).reshape(-1, 3, 2)
    c = n @ sun
    c = np.where(c < 1e-3, np.nan, c)
    a, b, d = n @ r2, n @ u2, (n * (V[:, 0] - mid)).sum(1)
    F, _ = draw(S2, np.stack([-a / ks / c, b / ks / c, (d + a * M / 2 / ks - b * M / 2 / ks) / c], 1), M)
    q = W - mid
    a, b, c = M / 2 + ks * (q @ r2), M / 2 - ks * (q @ u2), q @ sun
    ia, ib = np.clip(a, 0, M - 1).astype(int), np.clip(b, 0, M - 1).astype(int)
    lit = soft(((F[ib, ia] < c + size * 0.006) | (a < 0) | (a >= M) | (b < 0) | (b >= M)).astype(float), 2)
    L = 0.50 + 0.13 * (0.5 + 0.5 * nn[..., 2]) + 0.56 * np.clip(nn @ sun, 0, 1) * lit
    dz = np.where(hit, zz, zz[hit].max())
    dark = np.clip((dz - soft(dz, N // 40)) / size * 7, 0, 0.42) * hit
    L = L * (1 - dark)
    if light:
        return hit, np.where(hit, L, 0)  # only the light, for the flat drawings
    col = np.where(own[I][..., :1] >= 0, own[I], rgb(stone))
    warm = np.clip((L - 0.55) / 0.5, 0, 1)[..., None]
    pic = col * L[..., None] * ((1 - warm) * np.array([0.90, 0.93, 1.06]) + warm * np.array([1.04, 1.02, 0.97]))
    yy = np.arange(N)[:, None] / N
    hor = (S[V[..., 2] < A[:, 2].min() + 0.02 * size][:, 1].min() - 0.012 * N) / N if el < math.radians(16) else 0
    zf = np.clip((W[..., 2] - A[:, 2].min()) / max(1e-6, np.ptp(A[:, 2])), 0, 1)
    out = []
    for night in (False, True):
        top, low = (rgb('#4a97f0'), rgb('#d6ecfd')) if not night else (rgb('#071226'), rgb('#33557f'))
        x = np.clip((yy - 0.05) / max(0.05, hor - 0.05), 0, 1) if hor else yy
        sky = (top * (1 - x[..., None]) + low * x[..., None]) * np.ones((N, N, 1))
        gr = rgb(ground) * (0.78 + 0.22 * lit[..., None]) * (0.92 + 0.12 * np.clip(yy * 1.6 - 0.6, 0, 1))[..., None]
        floor = (yy > hor) & np.ones((N, N), bool)
        far = np.where(floor[..., None], gr, sky)
        trees = np.zeros((N, N), bool)
        if hor:
            T = Image.new('L', (N, N))
            t = ImageDraw.Draw(T)
            R = np.random.RandomState(seed)
            xs = 0
            while xs < N:
                r = R.uniform(0.018, 0.042) * N
                t.ellipse([xs - r, hor * N - r * R.uniform(0.7, 1.25), xs + r, hor * N + r], fill=int(R.choice([150, 200, 255])))
                xs += r * 1.15
            T = np.asarray(T) / 255.0
            trees = (T > 0) & ~floor
            far = np.where(trees[..., None], np.stack([0.36 + 0.16 * T, 0.52 + 0.14 * T, 0.33 + 0.10 * T], -1), far)
        if night:
            glow = (
                col
                * np.array([1.12, 0.85, 0.53])
                * (
                    (0.38 + 0.64 * (0.5 + 0.5 * np.abs(nn[..., :2] @ np.array([math.cos(az), math.sin(az)]))))
                    * (1 - 1.35 * dark)
                    * (1.12 - 0.42 * zf)
                    * (0.80 + 0.20 * lit)
                )[..., None]
            )
            far = np.where(floor[..., None], far * [0.20, 0.27, 0.36], np.where(trees[..., None], far * [0.16, 0.26, 0.30], far))
            im = np.where(hit[..., None], glow, far)
        else:
            im = np.where(hit[..., None], pic, far)
        out.append(Image.fromarray((np.clip(im, 0, 1) * 255 + 0.5).astype('uint8')))
    return out


def badge(im, n=128, ring=2.4 / 64, size=57 / 64, big=4, edge='white'):
    """round cut, white ring, soft shadow"""
    N = n * big
    im = im.resize((N, N), Image.LANCZOS)
    c, r = N / 2, N * size / 2
    disc = lambda R, dy=0: (lambda q: (ImageDraw.Draw(q).ellipse([c - R, c - R + dy, c + R, c + R + dy], fill=255), q)[1])(
        Image.new('L', (N, N))
    )
    sh = disc(r, N * 0.016).filter(ImageFilter.GaussianBlur(N * 0.018))
    out = Image.new('RGBA', (N, N), (30, 34, 40, 0))
    out.putalpha(sh.point(lambda v: int(v * 0.34)))
    out.alpha_composite(Image.merge('RGBA', [*Image.new('RGB', (N, N), edge).split(), disc(r)]))
    inner = im.convert('RGBA')
    inner.putalpha(disc(r - N * ring))
    out.alpha_composite(inner)
    a = np.asarray(out).astype(float)
    al = a[..., 3:] / 255
    p = np.dstack([a[..., :3] * al, al * 255]).reshape(n, big, n, big, 4).mean((1, 3))
    return Image.fromarray(
        np.clip(np.dstack([p[..., :3] / np.maximum(p[..., 3:] / 255, 1e-3), p[..., 3:]]) + 0.5, 0, 255).astype('uint8'), 'RGBA'
    )


def both(P, paint, side=200, **k):
    d, n = photos(P, paint, side, **k)
    return badge(d), badge(n, edge='#c5d3f7')


def signs(P, paint, side=200, px=2):
    """the same monument as a small flat drawing in three greys with a white rim, for light and for dark maps"""
    hit, L = photos(P, paint, side, N=720, light=True)
    ys, xs = np.where(hit)
    hit, L = [a[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1] for a in (hit, L)]
    h, w = hit.shape
    k = min(46 / w, 38 / h, math.sqrt(1150 / (w * h)))
    W, H = max(1, round(w * k * px)), max(1, round(h * k * px))
    big = 6
    m = Image.fromarray((hit * 255).astype('uint8')).resize((W * big, H * big), Image.BILINEAR)
    l = (
        np.asarray(
            Image.fromarray((np.clip(np.where(hit, L, L[hit].mean()), 0, 1.3) / 1.3 * 255).astype('uint8'))
            .filter(ImageFilter.MedianFilter(5))
            .resize((W * big, H * big), Image.BILINEAR)
        )
        / 255
        * 1.3
    )
    v = l[np.asarray(m) > 127]
    a, c = np.percentile(v, 22), np.percentile(v, 60)
    r = int(1.5 * px * big)
    pad = r + big
    Wb, Hb = W * big + 2 * pad, H * big + 2 * pad
    Wb += -Wb % big
    Hb += -Hb % big
    mask = Image.new('L', (Wb, Hb))
    mask.paste(m, (pad, pad))
    rim = np.asarray(mask.filter(ImageFilter.GaussianBlur(r * 0.55)).point(lambda v: 255 if v > 26 else 0))
    body = np.asarray(mask) > 127
    out = []
    for tones, edge in ((('#3c4043', '#80868b', '#bdc1c6'), (255, 255, 255)), (('#7d8389', '#b4b9be', '#eceef0'), (38, 44, 54))):
        full = np.zeros((Hb, Wb, 3))
        full[pad : pad + H * big, pad : pad + W * big] = np.array([rgb(t) * 255 for t in tones])[(l > a).astype(int) + (l > c)]
        im = np.zeros((Hb, Wb, 4))
        im[..., :3] = edge
        im[..., 3] = rim
        im[body, :3] = full[body]
        al = im[..., 3:] / 255
        p = np.dstack([im[..., :3] * al, al * 255]).reshape(Hb // big, big, Wb // big, big, 4).mean((1, 3))
        out.append(
            Image.fromarray(
                np.clip(np.dstack([p[..., :3] / np.maximum(p[..., 3:] / 255, 1e-3), p[..., 3:]]) + 0.5, 0, 255).astype('uint8'), 'RGBA'
            )
        )
    return out
