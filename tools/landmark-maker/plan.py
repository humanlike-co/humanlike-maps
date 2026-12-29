# A laser height picture + the outline of a building -> few, straight, clean solids.
# Domes and round towers are found by their symmetry and turned as on a lathe; the rest becomes the smallest number of flat or sloping planes that still fits (greedy Mumford-Shah);
# walls are pulled straight along the building's own axes; the outer wall is the outline itself.
import heapq, math, time
import numpy as np, shapely
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.sparse import coo_matrix, diags
from scipy.sparse.csgraph import connected_components
from scipy.sparse.linalg import spsolve
from shapely.geometry import Polygon
import clay


def crisp(Z, times=2, jump=1.0):
    """walls in a scan are smeared over a pixel or two: every such pixel goes to the roof above or the roof below"""
    for _ in range(times):
        D, E = ndimage.maximum_filter(Z, 3), ndimage.minimum_filter(Z, 3)
        Z = np.where(D - E > jump, np.where(D - Z < Z - E, D, E), Z)
    return Z


def bend(P, tol):
    """fewest points of a profile (r, z) that stay within tol"""
    if len(P) < 3:
        return P
    (x0, y0), (x1, y1) = P[0], P[-1]
    q = np.array(P)
    d = np.abs((q[:, 1] - y0) * (x1 - x0) - (q[:, 0] - x0) * (y1 - y0)) / max(1e-9, math.hypot(x1 - x0, y1 - y0))
    k = int(d.argmax())
    return [P[0], P[-1]] if d[k] < tol else bend(P[: k + 1], tol)[:-1] + bend(P[k:], tol)


def rounds(H, m, res, detail, most=24):
    """domes, cones and round towers: [(row, column, radius, [(r, z)...])], highest first"""
    S = ndimage.gaussian_filter(H, 0.6 / res)
    n = int(3 / res) | 1
    low = ndimage.percentile_filter(S[::2, ::2], 20, size=max(3, int(9 / res / 2) | 1))
    low = np.repeat(np.repeat(low, 2, 0), 2, 1)[: H.shape[0], : H.shape[1]]
    pk = (S == ndimage.maximum_filter(S, n)) & m & (S - low > 1.6)
    J, I = np.nonzero(pk)
    o = np.argsort(-S[J, I])[:90]
    J, I = J[o], I[o]
    A = np.linspace(0, 2 * math.pi, 40, endpoint=False)
    ca, sa = np.cos(A), np.sin(A)
    out = []
    used = np.zeros_like(m)
    step = max(res, 0.3)
    X = np.where(m, H, 0)

    def polar(y, x, R):
        r = np.arange(0, R, step) / res
        q = ndimage.map_coordinates(X, [(y + r[:, None] * sa).ravel(), (x + r[:, None] * ca).ravel()], order=0, mode='constant').reshape(
            len(r), -1
        )
        return q

    def judge(Q):
        """how far out the shape is the same all around"""
        med = np.median(Q, 1)
        g = np.abs(np.gradient(med)) / step
        ok = (np.abs(Q - med[:, None]) < 0.45 + 0.25 * detail + 0.3 * np.minimum(g, 3)[:, None]).mean(1)
        R = 0
        bad = 0
        for k in range(len(med)):
            if ok[k] > 0.68:
                R = k
                bad = 0
            else:
                bad += 1
                if bad * step > 0.55 + 0.10 * k * step:
                    break
        return R, med, ok

    for y, x in zip(J, I):
        if used[y, x]:
            continue
        best = None
        for rad, st in ((1.5, 0.5), (0.4, 0.2)):
            c = best[1:3] if best else (y, x)
            g = np.arange(-rad, rad + 1e-6, st) / res
            for dy in g:
                for dx in g:
                    Q = polar(c[0] + dy, c[1] + dx, 32 if rad > 1 else min(32, best[0] * 1.3 + 3))
                    R, med, ok = judge(Q)
                    s = R * step + ok[: R + 1].mean() - 0.15 * math.hypot(dy, dx) * res
                    if best is None or s > best[3]:
                        best = (R * step, c[0] + dy, c[1] + dx, s, med, ok)
        R, cy, cx, _, med, ok = best
        k = int(round(R / step))
        z = np.maximum.accumulate(med[: k + 1][::-1])[::-1]  # a lathe shape only falls towards the outside
        if k < 3:
            continue
        rim = polar(cy, cx, R + 3)
        lo = np.median(rim[k + 2 : k + 5]) if len(rim) > k + 4 else 0
        hi = float(np.percentile(med[: max(2, k // 6)], 80))
        drop = hi - z[k]
        edge = z[k] - lo
        if drop < max(1.6, 0.30 * R):  # flat inside: a round tower only if its edge is a circle
            Q = polar(cy, cx, min(32, R * 1.5 + 3))
            e = np.where((Q < hi - 2.5).any(1 - 1), (Q < hi - 2.5).argmax(0), 0) * step
            if (e == 0).mean() > 0.1 or np.percentile(e, 90) - np.percentile(e, 10) > 0.16 * np.median(e) + 0.3 or np.median(e) < 1.2:
                continue
            R = float(np.median(e))
            k = max(2, int(round(R / step)))
            z = z[: k + 1] if len(z) > k else z
        cir = []  # contours at four heights must be circles, or it is a ridge, a hip or a square tower
        Q = polar(cy, cx, R + 2.5)
        top_, bot = z[0], max(z[-1], lo)
        for u in (0.2, 0.4, 0.6, 0.8):
            lev = top_ - (top_ - bot) * u
            e = np.where((Q < lev).any(0), (Q < lev).argmax(0), len(Q)) * step
            e = e[e > 0]
            len(e) > 20 and cir.append((np.percentile(e, 88) - np.percentile(e, 12)) < 0.17 * np.median(e) + 1.3 * res + 0.25)
        if sum(cir) < max(2, len(cir) - 1):
            continue
        # cut where the wall of the thing ends and the common roof around it begins: the outermost flat stretch that is wider than the drop above it is not part of it
        P = [(i * step, float(v)) for i, v in enumerate(z)]
        P = bend(P, 0.22 + 0.28 * detail)
        while len(P) > 2 and abs(P[-1][1] - P[-2][1]) < 0.12 * (P[-1][0] - P[-2][0]) and P[-1][0] - P[-2][0] > 0.16 * P[-1][0] + 0.5:
            P = P[:-1]
        R = P[-1][0]
        if R < 1.1 or P[0][1] - P[-1][1] < 1.2 and edge < 2:
            continue
        yy, xx = np.ogrid[: H.shape[0], : H.shape[1]]
        disc = (yy - cy) ** 2 + (xx - cx) ** 2 <= (R / res) ** 2
        if (disc & m).sum() < 0.8 * disc.sum() or (used & disc).sum() > 0.15 * disc.sum():
            continue
        used |= disc
        out.append((cy, cx, R, P))
        if len(out) >= most:
            break
    return out, used


def merge(V, Z, res, lam):
    """joins neighbours for as long as one plane for both costs less than the wall between them: lam = how much a metre of edge must earn"""
    h, w = V.shape
    n = int(V.max()) + 1
    k = V >= 0
    l = V[k]
    yy, xx = np.nonzero(k)
    x, y, z = xx * res, yy * res, Z[k]
    f = lambda v: np.bincount(l, v, n)
    st = np.stack(
        [np.bincount(l, minlength=n).astype(float), f(x), f(y), f(z), f(x * x), f(x * y), f(y * y), f(x * z), f(y * z), f(z * z)], 1
    )
    E = {}
    for sx, sy in ((1, 0), (0, 1)):
        u, v = V[: h - sy, : w - sx].ravel(), V[sy:, sx:].ravel()
        q = (u != v) & (u >= 0) & (v >= 0)
        a, b = np.minimum(u[q], v[q]), np.maximum(u[q], v[q])
        key, c = np.unique(a.astype(np.int64) * n + b, return_counts=True)
        for K, C in zip(key.tolist(), c.tolist()):
            E[K] = E.get(K, 0) + C * res
    S = [tuple(r) for r in st.tolist()]
    N = [dict() for _ in range(n)]
    for K, L in E.items():
        a, b = divmod(K, n)
        N[a][b] = L
        N[b][a] = L

    def sse(s):
        c, X, Y, Zs, xx_, xy, yy_, xz, yz, zz = s
        if c < 1:
            return 0.0
        a, b, d = xx_ - X * X / c, xy - X * Y / c, yy_ - Y * Y / c
        e, g, t = xz - X * Zs / c, yz - Y * Zs / c, zz - Zs * Zs / c
        det = a * d - b * b
        if c < 12 or det < 1e-6 * (a * d + 1e-12):
            return max(0.0, t)
        p, q = (e * d - g * b) / det, (g * a - e * b) / det
        if p * p + q * q > 9:
            return max(0.0, t)  # steeper than 72 degrees is a wall, not a roof
        return max(0.0, t - p * e - q * g)

    err = [sse(s) for s in S]
    A = res * res
    ver = [0] * n
    par = list(range(n))
    H = []

    def push(a, b):
        m = tuple(p + q for p, q in zip(S[a], S[b]))
        e = sse(m)
        H.append(((e - err[a] - err[b]) * A / N[a][b], a, b, ver[a], ver[b], e))

    for a in range(n):
        for b in N[a]:
            if a < b:
                push(a, b)
    heapq.heapify(H)
    left = n
    while H:
        c, a, b, va, vb, e = heapq.heappop(H)
        if c > lam:
            break
        if ver[a] != va or ver[b] != vb:
            continue
        if len(N[a]) < len(N[b]):
            a, b = b, a
        S[a] = tuple(p + q for p, q in zip(S[a], S[b]))
        err[a] = e
        ver[a] += 1
        ver[b] = -1
        par[b] = a
        del N[a][b]
        for o, L in N[b].items():
            if o != a:
                N[a][o] = N[a].get(o, 0) + L
                N[o][a] = N[a][o]
                del N[o][b]
        N[b] = {}
        q = []
        for o in N[a]:
            m = tuple(p + r for p, r in zip(S[a], S[o]))
            e2 = sse(m)
            heapq.heappush(H, ((e2 - err[a] - err[o]) * A / N[a][o], a, o, ver[a], ver[o], e2))
        left -= 1
    par = np.array(par)
    while (par[par] != par).any():
        par = par[par]
    return np.where(V >= 0, np.unique(par[np.maximum(V, 0)], return_inverse=True)[1].reshape(h, w), -1), left


def seams(V, H, stands, res, x0, y1, times=3, hold=1.1):
    """each spot goes to the plane that fits it best, as long as its neighbours agree: ridges and valleys become straight lines"""
    h, w = V.shape
    for _ in range(times):
        best = np.full((h, w), 9e9)
        W = V.copy()
        sg = 0.75 / res
        pad = int(2.2 * sg) + 1
        for c, sl in enumerate(ndimage.find_objects(V + 1)):
            if sl is None:
                continue
            m = V[sl] == c
            z = H[sl][m]
            j, i = np.nonzero(m)
            md = np.median(z)
            k = np.abs(z - md) < 3 * np.median(np.abs(z - md)) + 1
            f = np.array([md, 0, 0])
            my, mx = j[k].mean(), i[k].mean()
            if k.sum() > 12:
                G = np.c_[np.ones(k.sum()), i[k] - mx, j[k] - my]
                f = np.linalg.lstsq(G, z[k], rcond=0.02)[0]
                f = np.array([md, 0, 0]) if math.hypot(f[1], f[2]) / res > 3 else f
            a = (max(0, sl[0].start - pad), min(h, sl[0].stop + pad))
            b = (max(0, sl[1].start - pad), min(w, sl[1].stop + pad))
            q = (slice(*a), slice(*b))
            M = V[q] == c
            near = ndimage.gaussian_filter(M.astype('float32'), sg, mode='nearest', truncate=2.2)
            yy, xx = np.mgrid[a[0] : a[1], b[0] : b[1]]
            d = np.abs(H[q] - f[0] - f[1] * (xx - sl[1].start - mx) - f[2] * (yy - sl[0].start - my))
            s = np.minimum(d, 1.6) - hold * near
            k = (near > 0.08) & (s < best[q]) & (V[q] >= 0)
            best[q] = np.where(k, s, best[q])
            W[q] = np.where(k, c, W[q])
        V = W
    return V


def straighten(G, tol=14, pull=40.0):
    """moves the shared corners of a set of touching shapes so that walls close to the main axes run exactly along them"""
    C = [np.array(r.coords)[:-1] for g in G for p in shapely.get_parts(g) for r in [p.exterior, *p.interiors]]
    P = np.concatenate(C)
    U, inv = np.unique(np.round(P, 4), axis=0, return_inverse=True)
    inv = inv.ravel()
    n = len(U)
    i = 0
    a = []
    b = []
    for c in C:
        k = np.arange(i, i + len(c))
        a.append(inv[k])
        b.append(inv[np.roll(k, -1)])
        i += len(c)
    a, b = np.concatenate(a), np.concatenate(b)
    d = U[b] - U[a]
    L = np.hypot(*d.T)
    out = U.copy()
    t = math.tan(math.radians(tol))
    for ax in (0, 1):
        k = (np.abs(d[:, ax]) < t * np.abs(d[:, 1 - ax])) & (L > 0.5)
        w = pull * L[k]
        I, J = a[k], b[k]
        W = coo_matrix((np.r_[-w, -w], (np.r_[I, J], np.r_[J, I])), (n, n)).tocsr()
        M = diags(1 + np.asarray(-W.sum(1)).ravel()) + W
        out[:, ax] = spsolve(M.tocsc(), U[:, ax]) if k.any() else U[:, ax]
    tab = {tuple(u): v for u, v in zip(U.tolist(), out.tolist())}
    f = lambda q: np.array([tab[tuple(v)] for v in np.round(q, 4).tolist()])
    return [shapely.transform(g, f) for g in G]


def scan(Z, box, rings, detail=1.0, res=None, low=1.6, most=620, lam=None, round_=True):
    """height picture (metres above the ground, north up, covering box) and outline -> solids in metres"""
    t0 = time.time()
    deg = clay.outline_axis(rings[:1])
    R = [clay.turn(np.c_[np.asarray(r), np.zeros(len(r))], -deg)[:, :2] for r in rings]
    O = shapely.make_valid(Polygon(R[0], R[1:]))
    lo, hi = R[0].min(0) - 3, R[0].max(0) + 3
    rz = (box[2] - box[0]) / Z.shape[1]
    res = max(res or max(0.25, rz / 2), (hi - lo).max() / most)
    w, h = int((hi[0] - lo[0]) / res) + 1, int((hi[1] - lo[1]) / res) + 1
    x0, y1 = lo[0], hi[1]
    Z = crisp(ndimage.median_filter(np.nan_to_num(Z, nan=0.0), 3))
    yy, xx = np.mgrid[0:h, 0:w]
    P = clay.turn(np.stack([x0 + (xx + 0.5) * res, y1 - (yy + 0.5) * res, 0 * xx], -1).reshape(-1, 3), deg)
    q = [(box[3] - P[:, 1]) / rz - 0.5, (P[:, 0] - box[0]) / rz - 0.5]
    H = ndimage.map_coordinates(Z, q, order=0, mode='nearest').reshape(h, w)
    H = ndimage.median_filter(H, 2 * int(round(rz / res / 2)) + 1) if rz > res * 1.2 else H
    im = Image.new('1', (w, h))
    D = ImageDraw.Draw(im)
    [D.polygon([((x - x0) / res - 0.5, (y1 - y) / res - 0.5) for x, y in r], fill=int(k == 0)) for k, r in enumerate(R)]
    inn = np.asarray(im).copy()
    stands = inn & (H > low)
    stands = ndimage.binary_opening(stands, iterations=1)
    H = clay.smooth(H, stands, 0.3 + 0.2 * detail, 4)
    H0 = np.where(stands, H, 0)
    D, used = rounds(H0, stands, res, detail) if round_ else ([], np.zeros_like(stands))
    rest = inn & ~used
    # the first fine pieces: neighbours of nearly the same height and slope
    HH = np.where(stands, H, 0)
    idx = np.where(rest, np.arange(h * w).reshape(h, w), -1)
    a = []
    b = []
    for sx, sy in ((1, 0), (0, 1)):
        u, v = idx[: h - sy, : w - sx], idx[sy:, sx:]
        d = np.abs(HH[sy:, sx:] - HH[: h - sy, : w - sx])
        k = (u >= 0) & (v >= 0) & (d < 0.10 + 0.05 * detail) & (stands[: h - sy, : w - sx] == stands[sy:, sx:])
        a.append(u[k])
        b.append(v[k])
    a, b = np.concatenate(a), np.concatenate(b)
    L = connected_components(coo_matrix((np.ones(len(a), bool), (a, b)), (h * w, h * w)), False)[1].reshape(h, w)
    tile = (yy // max(1, int(round(3 / res)))) * 10000 + xx // max(1, int(round(3 / res)))
    L = np.unique(L.astype(np.int64) * 100_000_000 + tile, return_inverse=True)[1].reshape(h, w)
    V = np.where(rest, L, -1)
    V = np.where(
        V >= 0, np.unique(V, return_inverse=True)[1].reshape(h, w) - int((V < 0).any()), -1
    )  # large sloping roofs start as 3 m tiles, so that a ridge can fall between them
    n = int(V.max()) + 1
    V = clay.absorb(V, HH, np.zeros_like(HH), res, 0.30 * detail, detail, n)
    V = np.where(V >= 0, np.unique(V, return_inverse=True)[1].reshape(h, w) - int((V < 0).any()), -1)
    V, left = merge(V, HH, res, lam or 1.1 * detail**2)
    V = clay.calm(V, 3)
    n = int(V.max()) + 1
    V = clay.absorb(V, HH, np.zeros_like(HH), res, 1.6 * detail**2, detail, n)
    V = seams(V, HH, stands, res, x0, y1)
    # planes, then clean borders; the pieces are grown a little over the outline and cut with it, so the outer wall stays the mapped one
    full = ndimage.distance_transform_edt(V < 0, return_distances=False, return_indices=True)
    near = ndimage.binary_dilation(inn, iterations=int(2.5 / res))
    W = np.where(near, V[full[0], full[1]], -1)
    plane = {}
    for c in np.unique(V[V >= 0]).tolist():
        j, i = np.nonzero((V == c) & ~used)
        z = HH[j, i]
        if not len(z):
            continue
        x, y = x0 + (i + 0.5) * res, y1 - (j + 0.5) * res
        md = float(np.median(z))
        k = np.abs(z - md) < 3 * np.median(np.abs(z - md)) + 1
        mx, my = x[k].mean(), y[k].mean()
        G = np.c_[np.ones(k.sum()), x[k] - mx, y[k] - my]
        f = np.linalg.lstsq(G, z[k], rcond=0.02)[0] if k.sum() > 12 else np.array([md, 0, 0])
        s = math.hypot(f[1], f[2])
        f = np.array([md, 0, 0]) if s < 0.06 or s > 3 else f
        plane[c] = (f, mx, my, float(np.percentile(z, 2)), float(np.percentile(z, 98)))
    ids = [c for c in np.unique(W[W >= 0]).tolist() if c in plane]
    W = np.where(np.isin(W, ids), W, -1)
    sl = ndimage.find_objects(W + 1)
    G = [shapely.transform(clay.shape(W[sl[c]] == c), lambda q, s=sl[c]: q + [s[1].start, s[0].start]) for c in ids]
    G = shapely.coverage_simplify(np.array(G, object), max(1.6, 0.75 * detail / res))
    G = [shapely.transform(g, lambda q: np.c_[x0 + q[:, 0] * res, y1 - q[:, 1] * res]) for g in G]
    G = straighten(G)
    discs = [
        Polygon(
            [
                (x0 + (cx + 0.5) * res + r * math.cos(t), y1 - (cy + 0.5) * res + r * math.sin(t))
                for t in np.linspace(0, 2 * math.pi, sides(r), endpoint=False)
            ]
        )
        for cy, cx, r, _ in D
    ]
    cut = shapely.intersection(O, shapely.difference(O, shapely.union_all(discs))) if discs else O
    parts = []
    corner = {}
    todo = []
    for c, g in zip(ids, G):
        f, mx, my, zl, zh = plane[c]
        for q in shapely.get_parts(shapely.intersection(shapely.make_valid(g), cut)):
            if q.geom_type != 'Polygon' or f[0] < low or q.area < 0.3 * detail or 2 * q.area / q.length < 0.16 * detail:
                continue
            q = shapely.simplify(q, 0.12)
            K = [np.array(q.exterior.coords)[:-1]] + [np.array(r.coords)[:-1] for r in q.interiors if Polygon(r).area > 0.4 * detail]
            v = np.concatenate(K)
            z = np.clip(f[0] + f[1] * (v[:, 0] - mx) + f[2] * (v[:, 1] - my), zl - 0.2, zh + 0.2)
            todo.append((K, z))
            [
                corner.setdefault((round(a, 2), round(b, 2)), []).append((len(todo) - 1, e, t))
                for e, ((a, b), t) in enumerate(zip(v.tolist(), z.tolist()))
            ]
    for L in corner.values():  # where roofs meet, they meet at one height
        L.sort(key=lambda t: t[2])
        g = [L[0]]
        for t in L[1:] + [(0, 0, 9e9)]:
            if t[2] - g[-1][2] < 0.45 + 0.25 * detail:
                g.append(t)
                continue
            m = sum(q[2] for q in g) / len(g)
            [todo[i][1].__setitem__(e, m) for i, e, _ in g]
            g = [t]
    for K, z in todo:
        parts.append([0, float(z[0]) if np.ptp(z) < 0.12 else [float(v) for v in z], K])
    for (cy, cx, r, P), d in zip(D, discs):
        X, Y = x0 + (cx + 0.5) * res, y1 - (cy + 0.5) * res
        n = sides(r)
        an = np.linspace(0, 2 * math.pi, n, endpoint=False)
        ring = lambda r: np.c_[X + r * np.cos(an), Y + r * np.sin(an)]
        for (a, za), (b, zb) in zip(P, P[1:]):
            a > 0.05 and parts.append([0, [zb] * n + [za] * n, [ring(b), ring(a)[::-1]]]) or a <= 0.05 and parts.append(
                [
                    0,
                    [zb] * n + [za] * 6,
                    [ring(b), (np.c_[X + 0.12 * np.cos(an[:: max(1, n // 6)][:6]), Y + 0.12 * np.sin(an[:: max(1, n // 6)][:6])])[::-1]],
                ]
            )
    parts = [[b, tops, [clay.turn(np.c_[q, np.zeros(len(q))], deg)[:, :2] for q in K]] for b, tops, K in parts]
    return parts, dict(
        parts=len(parts),
        corners=sum(len(r) for p in parts for r in p[2]),
        rounds=len(D),
        planes=left,
        axis=round(deg, 1),
        res=round(float(res), 2),
        seconds=round(time.time() - t0, 1),
    )


sides = lambda r: 12 if r < 1.6 else 16 if r < 4 else 24 if r < 10 else 32
