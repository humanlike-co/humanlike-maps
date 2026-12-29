# Any 3D model, laser scan or height picture becomes a few clean solids in the clay look of the map, by itself.
# Idea: look straight down through the model, note where stone begins and ends under every point, join points that lie on one face, draw each face as one block.
import math, time
import numpy as np, shapely
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
from shapely.geometry import Polygon


def hits(t, x0, y1, res, w, h, chunk=3_000_000):
    """every crossing of the triangles with a vertical line through each pixel: pixel, height, slope east, slope north, +1 seen from above"""
    n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    X = (t[..., 0] - x0) / res - 0.5
    Y = (y1 - t[..., 1]) / res - 0.5
    i0 = np.maximum(np.ceil(X.min(1)), 0).astype(int)
    i1 = np.minimum(np.floor(X.max(1)), w - 1).astype(int)
    j0 = np.maximum(np.ceil(Y.min(1)), 0).astype(int)
    j1 = np.minimum(np.floor(Y.max(1)), h - 1).astype(int)
    ok = (i1 >= i0) & (j1 >= j0) & (np.abs(n[:, 2]) > 1e-3 * np.linalg.norm(n, axis=1))
    k = np.flatnonzero(ok)
    out = []
    if not len(k):
        return [np.zeros(0)] * 5
    W = i1[k] - i0[k] + 1
    C = W * (j1[k] - j0[k] + 1)
    cut = np.concatenate([[0], np.flatnonzero(np.diff(np.cumsum(C) // chunk)) + 1, [len(k)]])
    for a, b in zip(cut[:-1], cut[1:]):
        q = k[a:b]
        c = C[a:b]
        r = np.repeat(np.arange(len(q)), c)
        m = np.arange(c.sum()) - np.repeat(np.cumsum(c) - c, c)
        i = i0[q][r] + m % W[a:b][r]
        j = j0[q][r] + m // W[a:b][r]
        s = np.sign(n[q, 2])[r]
        inside = np.ones(len(r), bool)
        px, py = i + 1.3e-4, j - 1.7e-4
        for e in range(3):
            f = (e + 1) % 3
            xe, ye, xf, yf = X[q, e][r], Y[q, e][r], X[q, f][r], Y[q, f][r]
            inside &= -((xf - xe) * (py - ye) - (yf - ye) * (px - xe)) * s >= 0
        r, i, j = r[inside], i[inside], j[inside]
        g = q[r]
        gx, gy = -n[g, 0] / n[g, 2], -n[g, 1] / n[g, 2]
        z = t[g, 0, 2] + gx * (x0 + (i + 0.5) * res - t[g, 0, 0]) + gy * (y1 - (j + 0.5) * res - t[g, 0, 1])
        out.append((j * w + i, z, gx, gy, np.sign(n[g, 2])))
    return [np.concatenate(v) for v in zip(*out)]


def stone(P, gap=0.45, thin=0.2):
    """turns the crossings of each pixel into pieces of stone: pixel, top, slopes, bottom (0 = stands on the ground)"""
    p, z, gx, gy, s = P
    o = np.lexsort((-z, p))
    p, z, gx, gy, s = p[o], z[o], gx[o], gy[o], s[o]
    first = np.r_[True, p[1:] != p[:-1]]
    if s[first].mean() < 0:
        s = -s  # a model turned inside out
    w = np.cumsum(s)
    start = np.flatnonzero(first)
    n = np.diff(np.r_[start, len(p)])
    w = w - np.repeat(w[start] - s[start], n)
    last = start + n - 1
    good = float(np.mean((w[last] == 0) & (s[start] > 0)))
    if good < 0.8:
        q = start
        return p[q], z[q], gx[q], gy[q], np.zeros(len(q)), good  # not a closed body: everything under the top surface counts as stone
    b = w - s
    a = np.flatnonzero((b <= 0) & (w > 0))
    c = np.flatnonzero((b > 0) & (w <= 0))
    k = np.minimum(np.searchsorted(c, a), len(c) - 1)
    e = c[k]
    B = np.where((e > a) & (p[e] == p[a]), z[e], -99.0)
    p, T, gx, gy = p[a], z[a], gx[a], gy[a]
    for _ in range(2):
        same = np.r_[False, (p[1:] == p[:-1]) & (B[:-1] - T[1:] < gap)]
        g = np.cumsum(~same) - 1
        f = np.flatnonzero(~same)
        B = np.minimum.reduceat(B, f)
        p, T, gx, gy = p[f], T[f], gx[f], gy[f]
    keep = (T - B > thin) | (B < 0.4)
    return p[keep], T[keep], gx[keep], gy[keep], np.where(B[keep] < 0.4, 0, B[keep]), good


def axis(t):
    """main direction of the walls, so that they run along the pixels"""
    n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    a = np.linalg.norm(n, axis=1)
    k = np.abs(n[:, 2]) < 0.1 * a
    if not k.any():
        return 0.0
    f = np.arctan2(n[k, 1], n[k, 0])
    return float(np.degrees(np.angle((a[k] * np.exp(4j * f)).sum()) / 4))


turn = lambda t, deg: np.concatenate(
    [
        t[..., :2]
        @ np.array(
            [[math.cos(math.radians(deg)), math.sin(math.radians(deg))], [-math.sin(math.radians(deg)), math.cos(math.radians(deg))]]
        ),
        t[..., 2:],
    ],
    -1,
)


def faces(p, T, gx, gy, B, w, h, res, detail, bend=24, flat=4, deep=4):
    """gives every piece of stone the number of the face it belongs to; a roof of a few flat sides keeps its sides, a dome of many small ones becomes one"""
    first = np.r_[True, p[1:] != p[:-1]]
    layer = np.arange(len(p)) - np.repeat(np.flatnonzero(first), np.diff(np.r_[np.flatnonzero(first), len(p)]))
    ok = layer < deep
    I = np.full((deep, h * w), -1)
    I[layer[ok], p[ok]] = np.flatnonzero(ok)
    I = I.reshape(deep, h, w)
    N = np.stack([-gx, -gy, np.ones_like(gx)], 1)
    N /= np.linalg.norm(N, axis=1)[:, None]
    A = []
    C = []
    D = []
    cb, cf = math.cos(math.radians(bend)), math.cos(math.radians(flat))
    for sx, sy in ((1, 0), (0, 1)):
        for a in range(deep):
            for b in range(deep):
                u = I[a, : h - sy, : w - sx].ravel()
                v = I[b, sy:, sx:].ravel()
                k = (u >= 0) & (v >= 0)
                u, v = u[k], v[k]
                d = ((gx[u] + gx[v]) * sx - (gy[u] + gy[v]) * sy) / 2 * res
                slope = np.abs(d) / res
                dot = (N[u] * N[v]).sum(1)
                k = (np.abs(T[v] - T[u] - d) < 0.1 + 0.12 * detail + 0.25 * slope * res) & (dot > cb) & (np.abs(B[u] - B[v]) < 0.7)
                A.append(u[k])
                C.append(v[k])
                D.append(dot[k] > cf)
    A, C, D = np.concatenate(A), np.concatenate(C), np.concatenate(D)
    one = lambda k: connected_components(coo_matrix((np.ones(k.sum(), bool), (A[k], C[k])), (len(p), len(p))), False)[1]
    loose = one(np.ones(len(A), bool))
    strict = one(D) if flat else loose
    if flat:  # how much of each loose face its own big flat sides cover
        n = loose.max() + 1
        al = np.bincount(loose)
        a2 = np.bincount(strict)
        of = np.zeros(len(a2), int)
        of[strict] = loose
        big = a2 >= np.maximum(0.045 * al[of], 3 * detail / res**2 * detail)
        cover = np.bincount(of, np.where(big, a2, 0), n) / al
        keep = cover > 0.72
        L = np.where(keep[loose], strict + n, loose)
        return np.unique(L, return_inverse=True)[1], I
    return loose, I


def calm(V, times=2):
    """every pixel takes the face most of its neighbours have: removes notches thinner than a pixel or two"""
    h, w = V.shape
    for _ in range(times):
        S = np.sort(np.stack([np.roll(V, (a, b), (0, 1)) for a in (-1, 0, 1) for b in (-1, 0, 1)]), 0)
        best = S[0].copy()
        n = np.ones((h, w), 'int8')
        run = n.copy()
        for k in range(1, 9):
            run = np.where(S[k] == S[k - 1], run + 1, 1).astype('int8')
            up = run > n
            best[up] = S[k][up]
            n[up] = run[up]
        V = np.where(n >= 5, best, V)
    return V


def solids(t, detail=0.5, res=None, most=620, keep_axis=None, log=None):
    """triangles in metres -> [base, top per corner, rings] in metres, plus what was measured on the way"""
    t0 = time.time()
    deg = axis(t) if keep_axis is None else keep_axis
    r = turn(t, -deg)
    lo, hi = r.reshape(-1, 3).min(0), r.reshape(-1, 3).max(0)
    size = max(hi[0] - lo[0], hi[1] - lo[1])
    res = res or max(0.12, size / most)
    x0, y1 = lo[0] - 2 * res, hi[1] + 2 * res
    w, h = int((hi[0] - lo[0]) / res) + 5, int((hi[1] - lo[1]) / res) + 5
    p, T, gx, gy, B, good = stone(hits(r, x0, y1, res, w, h))
    k = T > 0.12
    p, T, gx, gy, B = p[k], T[k], gx[k], gy[k], B[k]
    parts, info = blocks(p, T, gx, gy, B, w, h, res, x0, y1, detail)
    parts = [[b, tops, [turn(np.c_[np.array(q), np.zeros(len(q))], deg)[:, :2] for q in rings]] for b, tops, rings in parts]
    return parts, dict(
        info, triangles=len(t), closed=round(good, 2), axis=round(deg, 1), res=round(res, 3), seconds=round(time.time() - t0, 1)
    )


def absorb(V, TT, BB, res, small, detail, n):
    """faces smaller than the wanted detail join the neighbour closest in height; thin towers stay"""
    h, w = V.shape
    for _ in range(5):
        a = np.bincount(V[V >= 0], minlength=n) * res * res
        E = []
        for sx, sy in ((1, 0), (0, 1)):
            u, v = V[: h - sy, : w - sx].ravel(), V[sy:, sx:].ravel()
            d = (TT[sy:, sx:] - TT[: h - sy, : w - sx]).ravel()
            k = (u != v) & (u >= 0) & (v >= 0)
            u, v, d = u[k], v[k], d[k]
            e = np.abs(d) + 0.3 * np.abs(BB[sy:, sx:] - BB[: h - sy, : w - sx]).ravel()[k]
            E += [(u, v, e, d), (v, u, e, -d)]
        u, v, e, up = [np.concatenate(z) for z in zip(*E)]
        k = a[u] < small
        u, v, e, up = u[k], v[k], e[k], up[k]
        if not len(u):
            break
        o = np.argsort(u * (n + 1) + v, kind='stable')
        q = u[o] * (n + 1) + v[o]
        f = np.flatnonzero(np.r_[True, q[1:] != q[:-1]])
        c = np.diff(np.r_[f, len(o)])
        e, up, U, W = np.add.reduceat(e[o], f) / c, np.add.reduceat(up[o], f) / c, u[o][f], v[o][f]
        o = np.lexsort((e - 0.02 * np.minimum(c, 20), U))
        f = o[np.r_[True, U[o][1:] != U[o][:-1]]]
        U, W, e, up = U[f], W[f], e[f], up[f]
        tower = (e > 2.2) & (up < 0) & (a[U] > 0.3 * detail)
        U, W = U[~tower], W[~tower]
        M = np.arange(n)
        M[U] = np.where((a[W] >= small) | (W < U), W, U)
        for _ in range(4):
            M = M[M]
        if (M == np.arange(n)).all():
            break
        V = np.where(V >= 0, M[V], -1)
    return V


def shape(m):
    """pixel exact outline of a mask"""
    q = np.pad(m, ((0, 0), (1, 1))).astype('int8')
    d = np.diff(q, axis=1)
    j, a = np.nonzero(d > 0)
    _, b = np.nonzero(d < 0)
    return shapely.union_all(shapely.box(a, j, b, j + 1))


def within(ring, w, h):
    c = np.array(ring.coords)
    i0, j0 = np.floor(c.min(0)).astype(int)
    i1, j1 = np.ceil(c.max(0)).astype(int)
    im = Image.new('1', (int(i1 - i0) + 1, int(j1 - j0) + 1))
    ImageDraw.Draw(im).polygon([(x - i0 - 0.5, y - j0 - 0.5) for x, y in c], fill=1)
    j, i = np.nonzero(np.asarray(im))
    j, i = j + j0, i + i0
    k = (i >= 0) & (i < w) & (j >= 0) & (j < h)
    return j[k], i[k]


def blocks(p, T, gx, gy, B, w, h, res, x0, y1, detail, flat=4):
    L, I = faces(p, T, gx, gy, B, w, h, res, detail, flat=flat)
    top = I[0].ravel()
    on = top >= 0
    at = lambda q, none: np.where(on, q[top], none).reshape(h, w)
    V, TT, BB = at(L, -1), at(T, 0.0), at(B, 0.0)
    n = int(L.max()) + 1
    small = detail * detail * 3.2
    V = calm(absorb(V, TT, BB, res, small, detail, n))
    yy, xx = np.mgrid[0:h, 0:w]
    PX, PY = x0 + (xx + 0.5) * res, y1 - (yy + 0.5) * res
    plane = {}
    base = {}
    nxt = n
    # each face: flat (one sloping plane) or curved (cut into rings of equal height)
    for c, sl in enumerate(ndimage.find_objects(V + 1)):
        if sl is None:
            continue
        m = V[sl] == c
        z, x, y = TT[sl][m], PX[sl][m], PY[sl][m]
        b = float(np.median(BB[sl][m]))
        base[c] = 0 if b < 0.4 else b
        md = np.median(z)
        if b > 0.4 and m.sum() * res * res < 2 * small:
            big = (slice(max(0, sl[0].start - 2), sl[0].stop + 2), slice(max(0, sl[1].start - 2), sl[1].stop + 2))
            q = V[big] == c
            q = ndimage.binary_dilation(q, iterations=2) & ~q & (V[big] >= 0)
            base[c] = min(b, float(np.percentile(TT[big][q], 30)) - 0.3) if q.any() else 0
        far = np.abs(z - md) > max(4 * np.median(np.abs(z - md)), detail) + 1.5
        if far.mean() < 0.25:
            z, x, y = z[~far], x[~far], y[~far]
        mx, my = x.mean(), y.mean()
        G = np.c_[np.ones(len(z)), x - mx, y - my]
        q = np.linalg.lstsq(G, z, rcond=0.02)[0] if len(z) > 8 else np.array([md, 0, 0])
        e = np.abs(G @ q - z)
        if np.percentile(e, 92) < 0.1 + 0.3 * detail or np.ptp(z) < 0.8 * detail or m.sum() * res * res < 2 * small:
            plane[c] = (
                np.array([md, 0, 0]) if math.hypot(q[1], q[2]) < 0.035 or m.sum() * res * res < small else q,
                mx,
                my,
                z.min(),
                z.max(),
            )
            continue
        lo, hi = np.percentile(z, [1, 99.5])
        k = int(np.clip(round((hi - lo) / (1.6 * detail)), 2, 14))
        r = np.digitize(TT[sl][m], lo + (hi - lo) * np.sin(np.linspace(0, 1, k + 1) * math.pi / 2)[1:-1])
        sub = V[sl].copy()
        sub[m] = np.where(r > 0, nxt + r - 1, c)
        V[sl] = sub
        for i in range(k - 1):
            base[nxt + i] = base[c]
        nxt += k - 1
    box = ndimage.find_objects(V + 1)
    ids = [c for c, sl in enumerate(box) if sl is not None]
    G = []
    for c in ids:
        sl = box[c]
        G.append(shapely.transform(shape(V[sl] == c), lambda q, sl=sl: q + [sl[1].start, sl[0].start]))
    G = shapely.coverage_simplify(np.array(G, object), max(1.45, 0.62 * detail / res))
    hidden = {}
    parts = []
    for a in range(1, I.shape[0]):  # what a face hides under others (a floor under a roof) belongs to it too
        k = I[a] >= 0
        y, x = np.nonzero(k)
        l = L[I[a][k]]
        o = np.argsort(l, kind='stable')
        u, f = np.unique(l[o], return_index=True)
        for c, q in zip(u, np.split(o, f[1:])):
            hidden.setdefault(int(c), []).append((x[q], y[q], I[a][k][q]))

    def under(hid):
        x, y = np.concatenate([q[0] for q in hid]), np.concatenate([q[1] for q in hid])
        m = np.zeros((y.max() - y.min() + 1, x.max() - x.min() + 1), bool)
        m[y - y.min(), x - x.min()] = True
        return shapely.transform(shape(m), lambda q: q + [x.min(), y.min()]), len(x) * res * res

    def add(g, c, b, height, mid, ring=False):
        for q in shapely.get_parts(g):
            if (
                q.geom_type != 'Polygon'
                or q.area * res * res < 0.25 * detail
                or (2 * q.area / q.length * res < 0.3 * detail and q.area * res * res < 6 * small)
            ):
                continue  # crumbs and slivers
            keep = [q.exterior]
            for r in q.interiors:  # a hole filled by something taller is no hole: the floor runs on under columns and walls
                if Polygon(r).area * res * res > 0.5 * detail:
                    j, i = within(r, w, h)
                    (ring or not len(j) or ((V[j, i] < 0) | (TT[j, i] < mid - 0.2)).mean() > 0.1) and keep.append(r)
            k = [np.array(r.coords)[:-1] for r in keep]
            z = np.maximum(height(np.concatenate(k)), b + 0.1)
            parts.append(
                [b, float(z[0]) if np.ptp(z) < 0.06 else [float(v) for v in z], [np.c_[x0 + q[:, 0] * res, y1 - q[:, 1] * res] for q in k]]
            )

    for c, g in zip(ids, G):
        if c in hidden:
            u, a = under(hidden.pop(c))
            a > small and (g := shapely.union(g, shapely.simplify(shapely.buffer(u, 0.02, join_style='mitre'), 1.2)))
        if c in plane:
            f, mx, my, zl, zh = plane[c]
            add(
                g,
                c,
                base[c],
                lambda q: np.clip(f[0] + f[1] * (x0 + q[:, 0] * res - mx) + f[2] * (y1 - q[:, 1] * res - my), zl - 0.3, zh + 0.3),
                f[0],
            )
            continue
        sl = box[c]
        pad = (slice(max(0, sl[0].start - 2), sl[0].stop + 2), slice(max(0, sl[1].start - 2), sl[1].stop + 2))
        i = ndimage.distance_transform_edt(V[pad] != c, return_distances=False, return_indices=True)
        Z = ndimage.uniform_filter(TT[pad][i[0], i[1]], 2, mode='nearest')
        add(
            g,
            c,
            base[c],
            lambda q: ndimage.map_coordinates(Z, [q[:, 1] - 0.5 - pad[0].start, q[:, 0] - 0.5 - pad[1].start], order=1, mode='nearest'),
            float(np.median(Z)),
            True,
        )
    for c, hid in hidden.items():  # floors nobody sees from above, but that carry columns
        g, a = under(hid)
        i = np.concatenate([q[2] for q in hid])
        b, z = float(np.median(B[i])), float(np.median(T[i]))
        a > 3 * small and z > 0.3 and add(shapely.simplify(g, 1.4), c, 0 if b < 0.4 else b, lambda q: np.full(len(q), z), z)
    return parts, dict(parts=len(parts), corners=sum(len(r) for q in parts for r in q[2]))


def mesh(parts, walls=True):
    """the solids as triangles again, for looking and measuring"""
    out = []
    for b, top, rings in parts:
        z = np.full(sum(map(len, rings)), top) if np.isscalar(top) else np.array(top)
        P = shapely.make_valid(Polygon(rings[0], rings[1:]))
        C = np.concatenate(rings)
        at = {(round(x, 6), round(y, 6)): v for (x, y), v in zip(C, z)}
        mean = float(z.mean())
        try:
            T = shapely.get_parts(shapely.constrained_delaunay_triangles(P))
        except shapely.errors.GEOSException:
            T = []  # a crumb of a few centimetres, the tip of a dome: only its walls
        for g in T:
            c = np.array(g.exterior.coords)[:3]
            v = np.array([[x, y, at.get((round(x, 6), round(y, 6)), mean)] for x, y in c])
            out.append(v if (v[1, 0] - v[0, 0]) * (v[2, 1] - v[0, 1]) - (v[1, 1] - v[0, 1]) * (v[2, 0] - v[0, 0]) > 0 else v[::-1])
        if walls:
            i = 0
            for r in rings:
                k = len(r)
                zz = z[i : i + k]
                i += k
                ccw = Polygon(r).exterior.is_ccw
                for a in range(k):
                    e = (a + 1) % k
                    q = np.array([[*r[a], b], [*r[e], b], [*r[e], zz[e]], [*r[a], zz[a]]])
                    q = q if ccw == (r is rings[0]) else q[[1, 0, 3, 2]]
                    out += [q[[0, 1, 2]], q[[0, 2, 3]]]
    return np.array(out)


def height(t, box, res):
    """height picture straight from above; -9 where there is nothing"""
    x0, _, x1, y1 = box
    w, h = int(round((x1 - x0) / res)), int(round((y1 - box[1]) / res))
    p, z, *_ = hits(t, x0, y1, res, w, h)
    Z = np.full(w * h, -9.0)
    np.maximum.at(Z, p.astype(int), z)
    return Z.reshape(h, w)


def compare(t, parts, res=None):
    """how far the solids are from the model they came from, seen from above: mean and 90 % difference in metres, shared ground"""
    m = mesh(parts, False)
    q = np.concatenate([t.reshape(-1, 3), m.reshape(-1, 3)])
    lo, hi = q.min(0) - 1, q.max(0) + 1
    res = res or max(0.15, (hi - lo)[:2].max() / 500)
    box = (lo[0], lo[1], hi[0], hi[1])
    a, b = height(t, box, res), height(m, box, res)
    A, C = a > 0.12, b > 0.12
    both = A & C
    d = np.abs(a - b)[both]
    return dict(
        mean=round(float(d.mean()), 2),
        p90=round(float(np.percentile(d, 90)), 2),
        shared=round(float(both.sum() / max(1, (A | C).sum())), 3),
        top=(round(float(a.max()), 1), round(float(b.max()), 1)),
    )


def widest(Z, r):
    for ax in (0, 1):
        n = 1
        out = Z
        while n < 2 * r + 1:
            s = min(n, 2 * r + 1 - n)
            out = np.maximum(out, np.roll(out, s, ax))
            n += s
        Z = np.roll(out, -r, ax)
    return Z


def sky(Z, res, reach, dirs=28, grow=1.3):
    """how much of the sky each spot sees: soft shade where walls and ground meet"""
    Z = Z.astype('float32')
    pad = int(reach / res) + 4
    P = np.pad(Z, pad, mode='minimum')
    h, w = Z.shape
    his = [np.zeros_like(Z) for _ in range(dirs)]
    d = 1.0
    while d * res <= reach:
        r = int(d * (grow - 1) / 2.4)
        Q = widest(P, r) if r else P
        for k in range(dirs):
            a = 2 * math.pi * (k + 0.5) / dirs
            dx, dy = int(round(math.cos(a) * d)), int(round(math.sin(a) * d))
            np.maximum(his[k], (Q[pad + dy : pad + dy + h, pad + dx : pad + dx + w] - Z) / (max(1, math.hypot(dx, dy)) * res), out=his[k])
        d = max(d + 1, d * grow)
    return sum(1 / (1 + q * q) for q in his) / dirs


def tone(vis):
    x = np.clip((1 - vis) / 0.97, 0, 1)
    return 0.937 - 0.365 * x * x * (3 - 2 * x)


def picture(t, box, res, ground=None):
    """the clay miniature from straight above: colours and mask, two samples per side"""
    Z = height(t, box, res / 2)
    h, w = Z.shape[0] // 2 * 2, Z.shape[1] // 2 * 2
    Z = Z[:h, :w]
    inside = Z > 0.05
    Q = np.where(inside, Z, 0)
    top = float(np.percentile(Q[inside], 97))
    size = max(h, w) * res / 2
    L = tone(sky(Q, res / 2, min(max(5, top * 2.2), size * 0.6)))
    gy, gx = np.gradient(Q, res / 2)
    s = np.hypot(gx, gy)
    L = L * (1 - 0.12 * np.where(s < 2.2, (gx * 0.7 + gy * 0.7) / np.sqrt(1 + s * s), 0))
    rgb = np.clip(L, 0.3, 1)[..., None] * np.array([1, 0.988, 0.955])
    a = inside[..., None].astype('float32')
    q = lambda v: v.reshape(h // 2, 2, w // 2, 2, -1).mean((1, 3))
    al = q(a)
    rgb = q(rgb * a) / np.maximum(al, 1e-3)
    return np.where(al > 0.001, rgb, 0.9), al[..., 0]


def view(t, az=215, tilt=32, px=560, ground=(0.957, 0.941, 0.922), pad=1.06, light=(0.45, 0.75)):
    """a look from the side: az = where the camera stands (180 south), tilt = degrees above the horizon; same clay"""
    a, e = math.radians(az), math.radians(tilt)
    f = np.array([-math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), -math.sin(e)])
    r = np.array([-f[1], f[0], 0]) * -1
    r /= np.linalg.norm(r)
    u = np.cross(r, f)
    M = np.stack([r, u, -f])
    c = t @ M.T
    lo, hi = c.reshape(-1, 3).min(0), c.reshape(-1, 3).max(0)
    size = max(hi[0] - lo[0], hi[1] - lo[1]) * pad
    res = size / px / 2
    x0, y1 = (lo[0] + hi[0]) / 2 - size / 2, (lo[1] + hi[1]) / 2 + size / 2
    px = px // 2 * 2
    n = px * 2
    p, z, gx, gy, s = hits(c, x0, y1, res, n, n)
    o = np.lexsort((z, p))
    p, z, gx, gy = p[o].astype(int), z[o], gx[o], gy[o]
    last = np.r_[p[1:] != p[:-1], True]
    Z = np.full(n * n, np.nan)
    Z[p[last]] = z[last]
    G = np.zeros((n * n, 3))
    G[p[last]] = np.stack([-gx[last], -gy[last], np.ones(last.sum())], 1)
    Z, G = Z.reshape(n, n), G.reshape(n, n, 3)
    G /= np.maximum(np.linalg.norm(G, axis=2), 1e-6)[..., None]
    W = G @ M
    have = ~np.isnan(Z)
    Q = np.where(have, Z, np.nanmin(Z) - 3)
    ao = np.kron(sky(Q[::4, ::4], res * 4, size * 0.12, 16), np.ones((4, 4)))[:n, :n]
    sun = np.array([-0.55, -0.45, 0.7])
    sun = M[0] * -0.45 + M[1] * 0.55 + M[2] * 0.7
    sun /= np.linalg.norm(sun)
    L = np.clip(0.52 + 0.30 * np.clip(W @ sun, 0, 1) + 0.14 * W[..., 2], 0.2, 1) * (0.62 + 0.38 * ao**0.8)
    if ground is None:
        c = np.clip(L, 0, 1)[..., None] * np.array([1, 0.985, 0.945]) * have[..., None]
        al = have.reshape(px, 2, px, 2).mean((1, 3))
        c = c.reshape(px, 2, px, 2, 3).mean((1, 3)) / np.maximum(al, 1e-3)[..., None]
        return Image.fromarray(
            (np.clip(np.dstack([c, al]), 0, 1) * 255 + 0.5).astype('uint8'), 'RGBA'
        )  # nothing behind it: for pages in light and dark
    rgb = np.where(have[..., None], np.clip(L, 0, 1)[..., None] * np.array([1, 0.985, 0.945]), np.array(ground))
    return Image.fromarray((np.clip(rgb.reshape(px, 2, px, 2, 3).mean((1, 3)), 0, 1) * 255).astype('uint8'))


def top_view(t, px=560, ground=(0.957, 0.941, 0.922), size=None, mid=None):
    lo, hi = t.reshape(-1, 3).min(0), t.reshape(-1, 3).max(0)
    mid = (lo + hi)[:2] / 2 if mid is None else mid
    size = size or max(hi[0] - lo[0], hi[1] - lo[1]) * 1.06
    b = (mid[0] - size / 2, mid[1] - size / 2, mid[0] + size / 2, mid[1] + size / 2)
    c, a = picture(t, b, size / px)
    return Image.fromarray((np.clip(c * a[..., None] + np.array(ground) * (1 - a[..., None]), 0, 1) * 255).astype('uint8'))


def outline_axis(rings):
    e = np.concatenate([np.diff(np.asarray(r), axis=0) for r in rings])
    n = np.hypot(*e.T)
    f = np.arctan2(e[:, 1], e[:, 0])
    return float(np.degrees(np.angle((n * np.exp(4j * f)).sum()) / 4))


def smooth(Z, m, step=0.55, times=5):
    """evens out scan noise on roofs and leaves the edges between them sharp"""
    for _ in range(times):
        s = np.zeros_like(Z)
        n = np.zeros_like(Z)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                q = np.roll(Z, (dy, dx), (0, 1))
                k = np.roll(m, (dy, dx), (0, 1)) & (np.abs(q - Z) < step)
                s += np.where(k, q, 0)
                n += k
        Z = np.where(m & (n > 0), s / np.maximum(n, 1), Z)
    return Z


def scan(Z, box, rings, detail=0.8, res=0.25, low=1.5, flat=0):
    """a height picture (metres above ground, north up) and the outline of the building -> solids"""
    t0 = time.time()
    deg = outline_axis(rings)
    R = [turn(np.c_[np.asarray(r), np.zeros(len(r))], -deg)[:, :2] for r in rings]
    lo, hi = R[0].min(0) - 1, R[0].max(0) + 1
    res = max(res, (hi - lo).max() / 620)
    w, h = int((hi[0] - lo[0]) / res) + 1, int((hi[1] - lo[1]) / res) + 1
    x0, y1 = lo[0], hi[1]
    yy, xx = np.mgrid[0:h, 0:w]
    P = turn(np.stack([x0 + (xx + 0.5) * res, y1 - (yy + 0.5) * res, 0 * xx], -1).reshape(-1, 3), deg)
    rz = (box[2] - box[0]) / Z.shape[1]
    q = [(box[3] - P[:, 1]) / rz - 0.5, (P[:, 0] - box[0]) / rz - 0.5]
    H = ndimage.map_coordinates(Z, q, order=0, mode='nearest').reshape(h, w)
    H = ndimage.median_filter(H, 2 * int(round(rz / res / 2)) + 3)
    im = Image.new('1', (w, h))
    D = ImageDraw.Draw(im)
    [D.polygon([((x - x0) / res - 0.5, (y1 - y) / res - 0.5) for x, y in r], fill=int(k == 0)) for k, r in enumerate(R)]
    m = np.asarray(im) & (H > low)
    H = smooth(H, m)

    def slope(ax):
        d = np.diff(H, axis=ax, prepend=np.nan)
        f = np.diff(H, axis=ax, append=np.nan)
        ok = lambda v, s: ~np.isnan(v) & (np.roll(m, s, ax))
        a, b = np.where(ok(d, 1), d, 9e9), np.where(ok(f, -1), f, 9e9)
        g = np.where(np.abs(a) < np.abs(b), a, b)
        return np.where(np.abs(g) > 8e9, 0, g) / res

    gx, gy = slope(1), -slope(0)
    gx, gy = smooth(gx, m, 0.5, 3), smooth(gy, m, 0.5, 3)
    p = np.flatnonzero(m.ravel())
    parts, info = blocks(p, H.ravel()[p], gx.ravel()[p], gy.ravel()[p], np.zeros(len(p)), w, h, res, x0, y1, detail, flat)
    parts = [[b, tops, [turn(np.c_[q, np.zeros(len(q))], deg)[:, :2] for q in K]] for b, tops, K in parts]
    return parts, dict(info, axis=round(deg, 1), res=round(float(res), 3), seconds=round(time.time() - t0, 1))
