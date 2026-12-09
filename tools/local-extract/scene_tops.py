#!/usr/bin/env python3
"""[CUSTOM] (owner's request 2026-11-18: range tiles hovered at a cactus tile's block height) The top surface of every tile
of the official battle scenes, for the range / deploy highlights drawn on the 3D board (render/tiles.js highlightTop).

Reads the extracted scenes (public/assets/local/scene/<stage>/scene.json + scene.bin, tools/local-extract/scenes.py; board
space: x = column, y = row, z = up) and writes public/assets/scene-tops.json: { <stage>: [[z | null per column] per row] }.
A tile's top is the median, over a 5 × 5 grid of points inside it (±0.3), of the highest up-facing surface (|n.z| > 0.7)
above each point: a prop that covers a small part of the tile (a cactus, a lamp) does not lift it, a crate or block that
covers it does. The stage grid's size is data/stages.json's.

  python3 tools/local-extract/scene_tops.py [stage ...]
Needs numpy.
"""
import json, os, sys, statistics
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SCENES = os.path.join(ROOT, 'public', 'assets', 'local', 'scene')
OUT = os.environ.get('SCENE_TOPS_OUT') or os.path.join(ROOT, 'public', 'assets', 'scene-tops.json')
VERTEX = 12 + 8 + 8 + 4 + 4   # position f32×3, uv f32×2, lightmap uv f32×2, normal i8×4, colour u8×4 (board3d/load.js)
OFFS = (-0.3, -0.15, 0.0, 0.15, 0.3)


def triangles(sid):
    d = json.load(open(os.path.join(SCENES, sid, 'scene.json')))
    buf = open(os.path.join(SCENES, sid, 'scene.bin'), 'rb').read()
    out = []
    for c in d['chunks']:   # every group: the built areas' parts are HIDDEN@n groups
        n, m, o = c['verts'], c['tris'] * 3, c['offset']
        pos = np.frombuffer(buf, np.float32, n * 3, o).reshape(n, 3)
        idx = np.frombuffer(buf, np.uint32 if c['index32'] else np.uint16, m, o + n * VERTEX).reshape(-1, 3).astype(np.int64)
        t = pos[idx]
        nrm = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
        up = np.abs(nrm[:, 2]) / (np.linalg.norm(nrm, axis=1) + 1e-12) > 0.7
        out.append(t[up])
    return np.concatenate(out) if out else np.zeros((0, 3, 3), np.float32)


def top_at(t, x, y):
    a, b, c = t[:, 0], t[:, 1], t[:, 2]
    v0, v1, v2 = c[:, :2] - a[:, :2], b[:, :2] - a[:, :2], np.array([x, y]) - a[:, :2]
    d00, d01, d11 = (v0 * v0).sum(1), (v0 * v1).sum(1), (v1 * v1).sum(1)
    d20, d21 = (v2 * v0).sum(1), (v2 * v1).sum(1)
    den = d00 * d11 - d01 * d01
    den[np.abs(den) < 1e-12] = 1e-12
    u, v = (d11 * d20 - d01 * d21) / den, (d00 * d21 - d01 * d20) / den
    ins = (u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6)
    if not ins.any():
        return None
    return float((a[ins, 2] + u[ins] * (c[ins, 2] - a[ins, 2]) + v[ins] * (b[ins, 2] - a[ins, 2])).max())


def stage_tops(sid, rows, cols):
    t = triangles(sid)
    lo, hi = t[:, :, :2].min(1), t[:, :, :2].max(1)
    grid = []
    for r in range(rows):
        line = []
        for c in range(cols):
            sel = t[(lo[:, 0] <= c + 0.5) & (hi[:, 0] >= c - 0.5) & (lo[:, 1] <= r + 0.5) & (hi[:, 1] >= r - 0.5)]
            zs = [z for z in (top_at(sel, c + dx, r + dy) for dx in OFFS for dy in OFFS) if z is not None] if len(sel) else []
            line.append(round(statistics.median(zs), 3) if zs else None)
        grid.append(line)
    return grid


def main():
    stages = json.load(open(os.path.join(ROOT, 'data', 'stages.json')))
    stages = stages.get('stages', stages)
    want = sys.argv[1:] or sorted(s for s in os.listdir(SCENES) if os.path.exists(os.path.join(SCENES, s, 'scene.bin')))
    out = json.load(open(OUT)) if os.path.exists(OUT) else {}
    for sid in want:
        st = stages.get(sid)
        if not st:
            print('no stage', sid); continue
        rows = st['rows']
        out[sid] = stage_tops(sid, len(rows), max(len(x) for x in rows))
        print(sid, 'done')
        json.dump(out, open(OUT, 'w'), separators=(',', ':'))


if __name__ == '__main__':
    main()
