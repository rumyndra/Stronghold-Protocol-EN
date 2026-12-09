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

# [CUSTOM 2026-12-02] (owner: "I saw the 2d art had extra thing in the back the l2d doesn't") + "Idle Only Effects": the
# game shows that branch while the idle plays, which is all this project plays
BRANCHES = ['General Effects', 'Idle Only Effects']


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--manifest', default=os.path.join(fxenv.ROOT, 'data', 'local-assets.json'))
    ap.add_argument('--list', default=os.path.join(fxenv.ROOT, 'tools', 'local-extract', 'skin_list.json'))
    ap.add_argument('--out', default=os.path.join(fxenv.ROOT, 'public', 'assets', 'local', 'dyn', 'fx'))
    ap.add_argument('--tmp', default=None)
    ap.add_argument('--batch', type=int, default=12)
    ap.add_argument('--only', default='')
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
    import tempfile
    tmp = args.tmp or tempfile.mkdtemp(prefix='ofx-dyn-')
    os.makedirs(os.path.join(tmp, 'tex'), exist_ok=True)
    seed = os.path.join(tmp, '_texnames.json')
    for i in range(0, len(jobs), args.batch):
        part = jobs[i:i + args.batch]
        plan = os.path.join(tmp, f'_plan{i}.json')
        json.dump({'docs': {}, 'bundles': [j[2] for j in part],
                   'trees': {j[0]: {'container': j[1], 'branches': BRANCHES} for j in part}}, open(plan, 'w'))
        env = dict(os.environ, OFX_PLAN=plan)
        if os.path.exists(seed):
            env['OFX_TEXSEED'] = seed
        print(f'batch {i // args.batch + 1}: {len(part)} illustrations', flush=True)
        subprocess.run([sys.executable, os.path.join(HERE, 'export.py'), tmp], check=True, env=env)

    import cliploop
    import load
    from PIL import Image
    os.makedirs(os.path.join(args.out, 'tex'), exist_ok=True)
    used, wraps, done = set(), {}, {}
    for stem, _c, bundle, _s in jobs:
        p = os.path.join(tmp, stem + '.json')
        if not os.path.exists(p):
            continue
        doc = json.load(open(p))
        if not doc.get('prefabs'):
            continue
        e = load.load(bundle)
        loops = cliploop.loops(e)
        for cid, c in (doc.get('clips') or {}).items():
            v = loops.get(cid.split(':', 1)[-1])
            if c and v is not None:
                c['loop'] = v
        for o in e.objects:
            if o.type.name == 'Texture2D':
                try:
                    t = o.read()
                    ts = t.m_TextureSettings
                    if (int(ts.m_WrapU), int(ts.m_WrapV)) != (0, 0):
                        wraps.setdefault(t.m_Name, [int(ts.m_WrapU), int(ts.m_WrapV)])
                except Exception:  # noqa: BLE001
                    pass
        for m in (doc.get('mats') or {}).values():
            for t in ((m or {}).get('tex') or {}).values():
                if isinstance(t, dict) and t.get('t'):
                    used.add(t['t'])
        json.dump(doc, open(os.path.join(args.out, stem + '.json'), 'w'), separators=(',', ':'))
        done[stem] = len(doc['prefabs'])
    n_tex = 0
    for name in sorted(used):
        src, dst = os.path.join(tmp, 'tex', name + '.png'), os.path.join(args.out, 'tex', name + '.webp')
        if os.path.exists(src):
            Image.open(src).convert('RGBA').save(dst, 'WEBP', quality=90, method=4, exact=True)
            n_tex += 1
    # (shared textures of refs/fx carry their wrap modes too)
    for b in fxenv.SHARED:
        try:
            e = load.load(b)
        except Exception:  # noqa: BLE001
            continue
        for o in e.objects:
            if o.type.name == 'Texture2D':
                try:
                    t = o.read()
                    ts = t.m_TextureSettings
                    if (int(ts.m_WrapU), int(ts.m_WrapV)) != (0, 0):
                        wraps.setdefault(t.m_Name, [int(ts.m_WrapU), int(ts.m_WrapV)])
                except Exception:  # noqa: BLE001
                    pass
    wrap_path = os.path.join(args.out, '_wrap.json')
    try:
        cur = json.load(open(wrap_path)) if only else {}
    except (OSError, ValueError):
        cur = {}
    cur.update({n: uv for n, uv in wraps.items() if n in used})
    json.dump(cur, open(wrap_path, 'w'), separators=(',', ':'), sort_keys=True)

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
