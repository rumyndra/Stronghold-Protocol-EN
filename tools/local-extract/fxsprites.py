"""[CUSTOM 2026-12-13] (owner: "do whatever it takes for the repo to have the tools needed for a fresh install to match the
game, one to one") The five pictures of public/assets/fx that render/drones.js draws — until now made once, by hand, on
one computer, with nothing kept:

  chen3_dragon_head.png / _body.png / _hit.png   赤刃明霄陈 S3's dragon: the parts of three textures of
                                                 battle/prefabs/effects/chen3.ab the drawing uses (CROPS: exact pixels)
  whitw2_slash.png                               荒芜拉普兰德's drone slash: one frame of whitw2.ab's flipbook_227
  whitw2_wolf.png                                her S3 drone: the game's small 3D wolf head (whitw2.ab mesh `langtou`,
                                                 texture `lap_wolftexture`) baked into a 32-direction atlas — 8 × 4
                                                 cells of 128 px, cell k = heading k·360°/32 counter-clockwise from +col
                                                 in the board plane, seen under the board camera, the model 0.85 of a
                                                 cell long (the layout drones.js reads)

  python tools/local-extract/fxsprites.py --game <an AB root of the install> [--out public/assets/fx] [--jobs N]

The crops are the same pixels as the pictures made by hand (checked 2026-12-13). The wolf is drawn here by a small
rasteriser with the orientation and light fitted to the hand-made atlas (outline overlap 0.97, colours within a few
levels): the same picture to the eye, not the same bytes.
"""
import argparse
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
sys.path.insert(0, str(HERE))

# picture → (effect bundle, texture, x, y, width, height)
CROPS = {
    'chen3_dragon_head': ('chen3', 'chen3_10', 31, 55, 205, 123),
    'chen3_dragon_hit': ('chen3', 'chen3_05', 33, 9, 190, 109),
    'chen3_dragon_body': ('chen3', 'chen3_02', 15, 169, 448, 54),
    'whitw2_slash': ('whitw2', 'flipbook_227', 1, 27, 254, 73),
}
CELL, COLS, ROWS, FRAC, SS = 128, 8, 4, 0.85, 3
# the fit (2026-12-13, against the hand-made atlas): the mesh's x runs along the snout (pointing −x), z across, y up;
# the camera looks down the board at 60° from its plane's normal; a light from the upper left
PERM, SIGNS, PITCH = (0, 2, 1), (-1, 1, 1), 60.0
LIGHT, AMBIENT, DIFFUSE = (-1.0, -1.0, 1.0), 0.8, 0.3


def _load(ab_root, key):
    import aklz4  # noqa: F401
    import UnityPy
    import abroots
    f = abroots.find(ab_root, f'battle/prefabs/effects/{key}.ab')
    if not f:
        raise SystemExit(f'battle/prefabs/effects/{key}.ab is not in this install')
    return UnityPy.load(str(f))


def _cell(job):
    import numpy as np
    k, V, UV, TRI, TEX = job
    v = V[:, PERM] * np.array(SIGNS)
    s = FRAC * CELL / (v[:, 0].max() - v[:, 0].min())
    ang = np.deg2rad(k * 360.0 / (COLS * ROWS))
    f, sd, up = v[:, 0], v[:, 1], v[:, 2]
    bx, by = f * np.cos(ang) - sd * np.sin(ang), f * np.sin(ang) + sd * np.cos(ang)
    p = np.deg2rad(PITCH)
    world = np.stack([bx, by, up], 1)
    X = (bx * s + CELL / 2) * SS
    Y = ((-(by * np.sin(p)) - up * np.cos(p)) * s + CELL / 2) * SS
    depth = -by * np.cos(p) + up * np.sin(p)
    n = CELL * SS
    col, zb = np.zeros((n, n, 4)), np.full((n, n), -1e9)
    th, tw = TEX.shape[:2]
    light = np.array(LIGHT) / np.linalg.norm(LIGHT)
    for a, b, c in TRI:
        nrm = np.cross(world[b] - world[a], world[c] - world[a])
        ln = np.linalg.norm(nrm)
        if ln < 1e-12:
            continue
        shade = AMBIENT + DIFFUSE * abs(float(nrm @ light) / ln)
        x0, x1, x2, y0, y1, y2 = X[a], X[b], X[c], Y[a], Y[b], Y[c]
        minx, maxx = int(max(0, np.floor(min(x0, x1, x2)))), int(min(n - 1, np.ceil(max(x0, x1, x2))))
        miny, maxy = int(max(0, np.floor(min(y0, y1, y2)))), int(min(n - 1, np.ceil(max(y0, y1, y2))))
        den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
        if minx > maxx or miny > maxy or abs(den) < 1e-9:
            continue
        xs, ys = np.meshgrid(np.arange(minx, maxx + 1) + 0.5, np.arange(miny, maxy + 1) + 0.5)
        w0 = ((y1 - y2) * (xs - x2) + (x2 - x1) * (ys - y2)) / den
        w1 = ((y2 - y0) * (xs - x2) + (x0 - x2) * (ys - y2)) / den
        w2 = 1 - w0 - w1
        m = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
        if not m.any():
            continue
        z = w0 * depth[a] + w1 * depth[b] + w2 * depth[c]
        sub = zb[miny:maxy + 1, minx:maxx + 1]
        m &= z > sub
        if not m.any():
            continue
        u = w0 * UV[a, 0] + w1 * UV[b, 0] + w2 * UV[c, 0]
        w = w0 * UV[a, 1] + w1 * UV[b, 1] + w2 * UV[c, 1]
        samp = TEX[np.clip(((1 - w) * th).astype(int), 0, th - 1), np.clip((u * tw).astype(int), 0, tw - 1)].copy()
        samp[..., :3] = np.clip(samp[..., :3] * shade, 0, 255)
        sub[m] = z[m]
        col[miny:maxy + 1, minx:maxx + 1][m] = samp[m]
    c = col.reshape(CELL, SS, CELL, SS, 4)
    a = c[..., 3:4]
    asum = a.sum(axis=(1, 3))
    out = np.zeros((CELL, CELL, 4))
    out[..., 3] = asum[..., 0] / (SS * SS)
    out[..., :3] = (c[..., :3] * a).sum(axis=(1, 3)) / np.maximum(asum, 1e-6)
    return k, np.clip(np.rint(out), 0, 255).astype('uint8')


def export(ab_root, out_dir, log=print, jobs=None):
    """Writes the five pictures. → the number written."""
    import numpy as np
    from PIL import Image
    from UnityPy.helpers.MeshHelper import MeshHandler
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    n = 0
    envs = {}
    for name, (key, tex, x, y, w, h) in CROPS.items():
        env = envs.setdefault(key, _load(ab_root, key))
        t = next((o.read() for o in env.objects if o.type.name == 'Texture2D' and o.peek_name() == tex), None)
        if t is None:
            log(f'  warn {name}: no texture {tex} in {key}.ab')
            continue
        t.image.convert('RGBA').crop((x, y, x + w, y + h)).save(out_dir / f'{name}.png', optimize=True)
        n += 1
    env = envs.setdefault('whitw2', _load(ab_root, 'whitw2'))
    mesh = next((o.read() for o in env.objects if o.type.name == 'Mesh' and o.peek_name() == 'langtou'), None)
    tex = next((o.read() for o in env.objects if o.type.name == 'Texture2D' and o.peek_name() == 'lap_wolftexture'), None)
    if mesh is None or tex is None:
        log('  warn whitw2_wolf: the wolf head model is not in whitw2.ab')
        return n
    hnd = MeshHandler(mesh)
    hnd.process()
    V = np.array(hnd.m_Vertices, dtype=float)
    UV = np.array(hnd.m_UV0, dtype=float)[:, :2]
    TRI = np.array(hnd.get_triangles()[0], dtype=int)
    TEX = np.asarray(tex.image.convert('RGBA')).astype(float)
    atlas = np.zeros((ROWS * CELL, COLS * CELL, 4), dtype='uint8')
    work = [(k, V, UV, TRI, TEX) for k in range(COLS * ROWS)]
    import abroots
    workers = jobs or abroots.default_workers()
    with ProcessPoolExecutor(workers) as pool:
        for k, cell in pool.map(_cell, work, chunksize=2):
            r, c = divmod(k, COLS)
            atlas[r * CELL:(r + 1) * CELL, c * CELL:(c + 1) * CELL] = cell
    Image.fromarray(atlas, 'RGBA').save(out_dir / 'whitw2_wolf.png', optimize=True)
    log(f'fx sprites: {n + 1} pictures -> {out_dir}')
    return n + 1


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--game', required=True)
    ap.add_argument('--out', default=str(ROOT / 'public' / 'assets' / 'fx'))
    ap.add_argument('--jobs', type=int, default=0)
    args = ap.parse_args()
    from extract import resolve_game_dir
    return 0 if export(resolve_game_dir(args.game), args.out, jobs=args.jobs or None) == len(CROPS) + 1 else 1


if __name__ == '__main__':
    sys.exit(main())
