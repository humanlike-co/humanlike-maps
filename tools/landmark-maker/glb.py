# Reads any .glb into plain triangles in metres, x east, y north, z up. No other library than numpy.
import json, struct
import numpy as np

T = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
N = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def parts(path):
    b = open(path, 'rb').read()
    assert b[:4] == b'glTF', 'not a glb'
    n = struct.unpack('<I', b[12:16])[0]
    J = json.loads(b[20 : 20 + n])
    return J, memoryview(b)[20 + n + 8 :]


def accessor(J, B, i):
    a = J['accessors'][i]
    k = N[a['type']]
    t = T[a['componentType']]
    if 'bufferView' not in a:
        return np.zeros((a['count'], k), 'float32')
    v = J['bufferViews'][a['bufferView']]
    o = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    s = v.get('byteStride') or 0
    w = np.dtype(t).itemsize * k
    x = np.frombuffer(B, np.uint8, count=(a['count'] - 1) * (s or w) + w, offset=o)
    x = np.lib.stride_tricks.as_strided(x, (a['count'], w), (s or w, 1)).copy().view(t).reshape(-1, k)
    return x / np.iinfo(t).max if a.get('normalized') else x


def matrix(n):
    if 'matrix' in n:
        return np.array(n['matrix'], float).reshape(4, 4).T
    m = np.eye(4)
    x, y, z, w = n.get('rotation', [0, 0, 0, 1])
    R = np.array(
        [
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
        ]
    )
    m[:3, :3] = R * np.array(n.get('scale', [1, 1, 1]))
    m[:3, 3] = n.get('translation', [0, 0, 0])
    return m


def load(path, colours=False):
    J, B = parts(path)
    out = []
    col = []
    bad = [e for e in J.get('extensionsRequired', []) if e in ('KHR_draco_mesh_compression', 'EXT_meshopt_compression')]
    if bad:
        raise ValueError(f'packed with {bad}')

    def walk(i, M):
        n = J['nodes'][i]
        M = M @ matrix(n)
        for p in J['meshes'][n['mesh']]['primitives'] if 'mesh' in n else []:
            mode = p.get('mode', 4)
            if mode not in (4, 5, 6):
                continue
            v = accessor(J, B, p['attributes']['POSITION']).astype(float)
            v = v @ M[:3, :3].T + M[:3, 3]
            k = accessor(J, B, p['indices']).ravel().astype(int) if 'indices' in p else np.arange(len(v))
            k = (
                k[: len(k) // 3 * 3].reshape(-1, 3)
                if mode == 4
                else np.array([(k[j], k[j + 1], k[j + 2]) if j % 2 == 0 else (k[j + 1], k[j], k[j + 2]) for j in range(len(k) - 2)])
                if mode == 5
                else np.array([(k[0], k[j], k[j + 1]) for j in range(1, len(k) - 1)])
            )
            t = v[k]
            t = t if np.linalg.det(M[:3, :3]) > 0 else t[:, ::-1]
            out.append(t)
            c = (
                J.get('materials', [{}])[p.get('material', 0)].get('pbrMetallicRoughness', {}).get('baseColorFactor', [1, 1, 1, 1])
                if J.get('materials')
                else [1, 1, 1, 1]
            )
            col.append(np.tile(c[:3], (len(t), 1)))
        for c in n.get('children', []):
            walk(c, M)

    s = J['scenes'][J.get('scene', 0)] if 'scenes' in J else {'nodes': range(len(J['nodes']))}
    for i in s['nodes']:
        walk(i, np.eye(4))
    t = np.concatenate(out)
    t = np.stack([t[..., 0], -t[..., 2], t[..., 1]], -1)  # glTF: y up, -z north
    return (t, np.concatenate(col)) if colours else t
