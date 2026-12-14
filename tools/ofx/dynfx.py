"""The effect layers of the animated illustrations (动态立绘) [CUSTOM 2026-11-28] (owner: "there are live 2d skins as
well, i want those as well") → public/assets/local/dyn/fx/<stem>.json (+ tex/, _wrap.json).

  OFX_AB=<PersistentData/Bundles>:<StreamingAssets/AB/Windows>  python3 tools/ofx/dynfx.py [--manifest data/local-assets.json]
        [--out public/assets/local/dyn/fx] [--tmp <dir>] [--batch 12] [--only <stem,…>]

An animated illustration's prefab (arts/dynchars/<id>.ab dyn_illust_<id>) is a Spine skeleton plus Unity effects under
"General Effects": the backdrop (most backgrounds are textured meshes with the game's effect shaders, not skeleton
parts), drifting fog, glows, particles — some following a bone (Spine BoneFollower). tools/local-extract/skins.py
extracts the skeleton; this exports those effects in the battle effects' format (export.py `trees`: one prefab per child
of the branch, `bone` on a follower) with the skeleton's layering (`spine`: sorting orders, separator slots), so
render/dynIllust.js plays them with the battle effect player around the skeleton. "Idle Only Effects" is exported too
(the idle is the clip played here; Texas the Omertosa's Wingbreaker keeps its whole forest-and-sky backdrop there). The
other branches (Start / Interact / Special Only Effects: one-shot flourishes of those clips) are left out.

A manifest outfit (or dynE2) whose document has effects gets `dyn.fx` = <stem>.
"""
import argparse
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import fxenv  # noqa: E402
import abroots  # noqa: E402  (tools/local-extract, on the path fxenv set: default_workers)

# [CUSTOM 2026-12-02] (owner: "I saw the 2d art had extra thing in the back the l2d doesn't") + "Idle Only Effects": the
# game shows that branch while the idle plays, which is all this project plays
BRANCHES = ['General Effects', 'Idle Only Effects']


def _bundle_facts(path):
    """(the clips' loop flags, the textures' wrap modes that are not Repeat on both axes) of one bundle."""
    import cliploop
    import load
    try:
        e = load.load(path)
    except Exception:  # noqa: BLE001
        return {}, {}
    try:
        loops = cliploop.loops(e)
    except Exception:  # noqa: BLE001
        loops = {}
    wraps = {}
    for o in e.objects:
        if o.type.name == 'Texture2D':
            try:
                t = o.read()
                ts = t.m_TextureSettings
                if (int(ts.m_WrapU), int(ts.m_WrapV)) != (0, 0):
                    wraps.setdefault(t.m_Name, [int(ts.m_WrapU), int(ts.m_WrapV)])
            except Exception:  # noqa: BLE001
                pass
    return loops, wraps


def _webp(job):
    from PIL import Image
    src, dst = job
    Image.open(src).convert('RGBA').save(dst, 'WEBP', quality=90, method=4, exact=True)
    return 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--manifest', default=os.path.join(fxenv.ROOT, 'data', 'local-assets.json'))
    ap.add_argument('--list', default=os.path.join(fxenv.ROOT, 'tools', 'local-extract', 'skin_list.json'))
    ap.add_argument('--out', default=os.path.join(fxenv.ROOT, 'public', 'assets', 'local', 'dyn', 'fx'))
    ap.add_argument('--tmp', default=None)
    ap.add_argument('--batch', type=int, default=12)
    ap.add_argument('--only', default='')
    ap.add_argument('--jobs', type=int, default=0)
    args = ap.parse_args()
    if not fxenv.AB_ROOTS:
        raise SystemExit('set OFX_AB to the client\'s AB root(s)')
    only = {x for x in args.only.split(',') if x}
    jobs = []
    for s in json.load(open(args.list, encoding='utf-8'))['skins']:
        if not s.get('dyn') or (only and s['stem'] not in only):
            continue
        rel = f'arts/dynchars/{s["dyn"].removeprefix("dyn_illust_").lower()}.ab'
        p = fxenv.find(rel)
        if p:
            jobs.append((s['stem'], s['dyn'].lower() + '.prefab', p, s))
    import re
    import tempfile
    from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
    # [CUSTOM 2026-12-13] (owner, of this step in the first start: "which step is this, still using single core") the
    # batches are exported side by side, one process each with its own folder (OFX_TEXFULL: a texture's name carries
    # its digest, so no batch can give a name to another picture); the clips' loop flags and the wrap modes are read in
    # a pool, the textures written in a pool
    tmp = args.tmp or tempfile.mkdtemp(prefix='ofx-dyn-')
    workers = args.jobs or abroots.default_workers()
    size = max(1, min(args.batch, -(-len(jobs) // workers))) if jobs else 1
    parts = [jobs[i:i + size] for i in range(0, len(jobs), size)]

    def export_part(i):
        out = os.path.join(tmp, f'b{i}')
        os.makedirs(os.path.join(out, 'tex'), exist_ok=True)
        plan = os.path.join(out, '_plan.json')
        json.dump({'docs': {}, 'bundles': [j[2] for j in parts[i]],
                   'trees': {j[0]: {'container': j[1], 'branches': BRANCHES} for j in parts[i]}}, open(plan, 'w'))
        r = subprocess.run([sys.executable, os.path.join(HERE, 'export.py'), out], env=dict(os.environ, OFX_PLAN=plan, OFX_TEXFULL='1'),
                           capture_output=True, text=True, encoding='utf-8', errors='replace')
        print(f'batch {i + 1} of {len(parts)}: {len(parts[i])} illustrations' + ('' if r.returncode == 0 else f' FAILED: {(r.stderr or "")[-300:]}'), flush=True)
        return out

    print(f'{len(jobs)} illustrations in {len(parts)} batches on {min(workers, len(parts))} processes', flush=True)
    with ThreadPoolExecutor(min(workers, max(1, len(parts)))) as tp:
        outs = list(tp.map(export_part, range(len(parts))))
    where = {j[0]: outs[i] for i, part in enumerate(parts) for j in part}

    os.makedirs(os.path.join(args.out, 'tex'), exist_ok=True)
    used, wraps, done, tex_src = set(), {}, {}, {}
    with ProcessPoolExecutor(workers) as pool:
        facts = dict(zip([j[2] for j in jobs], pool.map(_bundle_facts, [j[2] for j in jobs], chunksize=2)))
        for stem, _c, bundle, _s in jobs:
            p = os.path.join(where[stem], stem + '.json')
            if not os.path.exists(p):
                continue
            doc = json.load(open(p))
            if not doc.get('prefabs'):
                continue
            loops, w = facts.get(bundle) or ({}, {})
            for cid, c in (doc.get('clips') or {}).items():
                v = loops.get(cid.split(':', 1)[-1])
                if c and v is not None:
                    c['loop'] = v
            for n, uv in w.items():
                wraps.setdefault(n, uv)
            for m in (doc.get('mats') or {}).values():
                for t in ((m or {}).get('tex') or {}).values():
                    if isinstance(t, dict) and t.get('t'):
                        used.add(t['t'])
                        tex_src.setdefault(t['t'], os.path.join(where[stem], 'tex', t['t'] + '.png'))
            json.dump(doc, open(os.path.join(args.out, stem + '.json'), 'w'), separators=(',', ':'))
            done[stem] = len(doc['prefabs'])
        todo = [(src, os.path.join(args.out, 'tex', name + '.webp')) for name, src in sorted(tex_src.items()) if os.path.exists(src)]
        n_tex = sum(pool.map(_webp, todo, chunksize=8))
        # (shared textures of refs/fx carry their wrap modes too)
        for _loops, w in pool.map(_bundle_facts, list(fxenv.SHARED), chunksize=2):
            for n, uv in w.items():
                wraps.setdefault(n, uv)
    wrap_path = os.path.join(args.out, '_wrap.json')
    try:
        cur = json.load(open(wrap_path)) if only else {}
    except (OSError, ValueError):
        cur = {}
    # (a texture's file name is its own name, then its digest: its wrap mode is listed under the file name)
    safe = lambda n: ''.join(ch if ch.isalnum() or ch in '_-' else '_' for ch in n)  # noqa: E731  (export.py texture())
    by_base = {safe(n): uv for n, uv in wraps.items()}
    for n in used:
        base = re.sub(r'_[0-9a-f]{8}$', '', n)
        if n in by_base or base in by_base:
            cur[n] = by_base.get(n) or by_base[base]
    json.dump(cur, open(wrap_path, 'w'), separators=(',', ':'), sort_keys=True)
    if not args.tmp:
        import shutil
        shutil.rmtree(tmp, ignore_errors=True)

    # the manifest: dyn.fx
    try:
        man = json.load(open(args.manifest, encoding='utf-8'))
    except (OSError, ValueError):
        man = None
    marked = 0
    if man:
        for _stem, _c, _b, s in jobs:
            c = (man.get('chars') or {}).get(s['char']) or {}
            rec = c.get('dynE2') if s.get('own') else ((c.get('skins') or {}).get(s['id']) or {}).get('dyn')
            if isinstance(rec, dict):
                if s['stem'] in done:
                    rec['fx'] = s['stem']
                    marked += 1
                elif not only:
                    rec.pop('fx', None)
        with open(args.manifest + '.tmp', 'w', encoding='utf-8') as f:
            json.dump(man, f, ensure_ascii=False, separators=(',', ':'))
        os.replace(args.manifest + '.tmp', args.manifest)
    print(f'{len(done)} of {len(jobs)} illustrations have effect layers ({sum(done.values())} prefabs), {n_tex} textures, {len(cur)} wrap modes; manifest: {marked} marked')


if __name__ == '__main__':
    main()
