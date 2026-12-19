"""[CUSTOM 2026-12-13] (owner: "download the .zip on git, extract it. open the folder, double click start-windows, and the
first time setup does everything and the server will be up, matching the server on my pc exactly ... running multicore
all the way") The battle effects of a whole install in one step: public/assets/ofx from the player's own Arknights
install — every document tools/ofx/spec.json lists (operators, outfits, summons, enemies, the map's), their textures,
and the four tables of tools/ofx/tables. Until now these were built up by hand, tool by tool, on one computer.

  OFX_GAME=<an AB root of the install>  python tools/ofx/build.py [--out <dir>] [--jobs N] [--only doc,doc] [--keep]

How: (1) every effect bundle of the install is indexed (which root prefab is in which bundle), in a pool; (2) the
documents are split over the workers, each exporting its share with export.py (OFX_PLAN: exactly the listed prefabs)
and adding what the later tools added — the effect roots' settings (fxmeta.py), the clips' loop flags (cliploop.py),
the texture turns (uvrot.py); (3) the textures become WebP in a pool and everything is put in place.

A texture's file name does not depend on which worker met it first (export.py OFX_TEXREF), so the result is the same
for any --jobs. Prefabs the install does not have are reported and left out; `_build.json` records what was built.
"""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ProcessPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import fxenv  # noqa: E402
import abroots  # noqa: E402  (tools/local-extract, on the path fxenv set: default_workers)

SPEC = os.path.join(HERE, 'spec.json')
TABLES = os.path.join(HERE, 'tables')
DST = os.path.join(fxenv.ROOT, 'public', 'assets', 'ofx')
STAMP = '_build.json'
VERSION = 1


def effect_bundles():
    """Every effect bundle of the install, the downloaded root's copy first (as uvrot.all_bundles)."""
    import glob
    seen = {}
    for root in fxenv.AB_ROOTS:
        for pat in ('battle/prefabs/effects/*.ab', 'pkgrps/btl_pfb_fx_*.ab'):
            for f in sorted(glob.glob(os.path.join(root, *pat.split('/')))):
                seen.setdefault(os.path.relpath(f, root).replace(os.sep, '/'), f)
    return [seen[k] for k in sorted(seen)]


def index_bundle(path):
    """The effect root prefabs' names (lower case) of one bundle."""
    import load
    names = set()
    try:
        env = load.load(path)
    except Exception as e:  # noqa: BLE001
        return path, [], repr(e)[:120]
    for c in env.container.keys():
        if c and c.endswith('.prefab') and '/effects/' in c:
            names.add(c.rsplit('/', 1)[-1][:-7].lower())
    return path, sorted(names), None


def spec_digest():
    """What a build depends on besides the install: the list, the overrides, the shared bundles, the tables.
    tools/setup.mjs (effectsInputsDigest) computes the same value to know whether the effects are up to date."""
    h = hashlib.sha1()
    for p in [SPEC, os.path.join(HERE, 'overrides.json'), os.path.join(HERE, 'shared.json')] + \
            sorted(os.path.join(TABLES, t) for t in (os.listdir(TABLES) if os.path.isdir(TABLES) else [])):
        if os.path.exists(p):
            h.update(open(p, 'rb').read())
    return h.hexdigest()[:16]


def run_part(job):
    """One worker: export its documents, then the settings the later tools add. → (documents written, log lines)"""
    part, docs, bundles, out, texref = job
    os.makedirs(out, exist_ok=True)
    plan = os.path.join(out, '_plan.json')
    json.dump({'docs': docs, 'bundles': bundles}, open(plan, 'w'))
    env = dict(os.environ, OFX_PLAN=plan, OFX_TEXREF=texref, PYTHONIOENCODING='utf-8')
    r = subprocess.run([sys.executable, os.path.join(HERE, 'export.py'), out], env=env, capture_output=True, text=True,
                       encoding='utf-8', errors='replace')
    log = [ln for ln in (r.stdout or '').splitlines() if ln.startswith((' missing', ' prefab fail', '  tex fail'))]
    if r.returncode != 0:
        return part, 0, log + ['export failed: ' + (r.stderr or '')[-400:]]
    import cliploop
    import fxmeta
    import load
    import uvrot
    meta, loops, turns = {}, {}, {}
    # tools/ofx/overrides.json (compare.py): the few settings of the reference install no tool writes — an effect's
    # root settings set by hand or never given, a node's UV scroll
    try:
        over = json.load(open(os.path.join(HERE, 'overrides.json'), encoding='utf-8'))
    except (OSError, ValueError):
        over = {}
    for f in bundles:
        try:
            e = load.load(f)
        except Exception as ex:  # noqa: BLE001
            log.append(f'skip {os.path.basename(f)}: {repr(ex)[:80]}')
            continue
        for fn, into in ((fxmeta.read, meta), (cliploop.loops, loops), (uvrot.read, turns)):
            try:
                for k, v in fn(e).items():
                    into.setdefault(k, v)
            except Exception as ex:  # noqa: BLE001  (one odd bundle must not stop the build)
                log.append(f'{fn.__module__} {os.path.basename(f)}: {repr(ex)[:80]}')
    n = 0
    for key in docs:
        p = os.path.join(out, key + '.json')
        if not os.path.exists(p):
            continue
        doc = json.load(open(p, encoding='utf-8'))
        for name, pf in doc['prefabs'].items():
            v = meta.get(name.lower())
            if v:
                pf['fx'] = v
        for cid, c in (doc.get('clips') or {}).items():
            v = loops.get(cid.split(':', 1)[-1])
            if c and v is not None:
                c['loop'] = v
        if turns:
            uvrot.patch_doc(doc, turns)
        for name, fx in (over.get('fx', {}).get(key) or {}).items():
            if name in doc['prefabs']:
                if fx is None:
                    doc['prefabs'][name].pop('fx', None)
                else:
                    doc['prefabs'][name]['fx'] = fx
        for name, nodes in (over.get('uvs', {}).get(key) or {}).items():
            ns = (doc['prefabs'].get(name) or {}).get('nodes') or []
            for i, uv in nodes.items():
                if int(i) < len(ns) and isinstance(ns[int(i)], dict):
                    if uv is None:
                        ns[int(i)].pop('uvs', None)
                    else:
                        ns[int(i)]['uvs'] = uv
        json.dump(doc, open(p, 'w', encoding='utf-8'), separators=(',', ':'))
        n += 1
    return part, n, log


def tex_digest(path):
    """export.py's digest of a texture (md5 of its RGBA pixels, 8 hex): the suffix it gives a second picture's name."""
    from PIL import Image
    return hashlib.md5(Image.open(path).convert('RGBA').tobytes()).hexdigest()[:8]


def rename_tex(doc, names):
    """A document's materials' textures renamed ({old: new}) → whether any changed."""
    hit = False
    for m in (doc.get('mats') or {}).values():
        for v in ((m or {}).get('tex') or {}).values():
            if isinstance(v, dict) and v.get('t') in names:
                v['t'] = names[v['t']]
                hit = True
    return hit


def to_webp(job):
    src, dst = job
    from PIL import Image
    Image.open(src).convert('RGBA').save(dst, 'WEBP', quality=88, method=4, exact=True)
    return 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=DST)
    ap.add_argument('--jobs', type=int, default=0)
    ap.add_argument('--only', default='')
    ap.add_argument('--keep', action='store_true', help='keep the working folder')
    args = ap.parse_args()
    if not fxenv.AB_ROOTS:
        raise SystemExit('set OFX_GAME to an AB root of the Arknights install')
    t0 = time.time()
    spec = json.load(open(SPEC, encoding='utf-8'))
    only = {x for x in args.only.split(',') if x}
    want = {k: v for k, v in spec['docs'].items() if not only or k in only}
    jobs = args.jobs or abroots.default_workers()

    bundles = effect_bundles()
    where, bad = {}, []
    with ProcessPoolExecutor(jobs) as ex:
        for path, names, err in ex.map(index_bundle, bundles, chunksize=8):
            if err:
                bad.append(f'{os.path.basename(path)}: {err}')
            for n in names:
                where.setdefault(n, path)
    print(f'indexed {len(bundles)} effect bundles, {len(where)} effects in {time.time() - t0:.0f}s', flush=True)

    # documents → workers: a document goes with the bundles its prefabs are in; the shares are evened by bundle size
    plans = [{'docs': {}, 'bundles': set(), 'size': 0} for _ in range(jobs)]
    missing = {}
    for key in sorted(want, key=lambda k: (sorted({where.get(n.lower(), '') for n in want[k]}), k)):
        need = {where[n.lower()] for n in want[key] if n.lower() in where}
        gone = [n for n in want[key] if n.lower() not in where]
        if gone:
            missing[key] = gone
        if not need:
            continue
        share = min(plans, key=lambda p: (0 if need <= p['bundles'] else 1, p['size']))
        share['docs'][key] = [n for n in want[key] if n.lower() in where]
        for f in need - share['bundles']:
            share['size'] += os.path.getsize(f)
        share['bundles'] |= need
    tmp = tempfile.mkdtemp(prefix='ofx-build-')
    texref = os.path.join(tmp, '_texref.json')
    json.dump(spec.get('tex') or [], open(texref, 'w'))
    work = [(i, p['docs'], sorted(p['bundles']), os.path.join(tmp, f'part{i}'), texref) for i, p in enumerate(plans) if p['docs']]
    done, log = 0, []
    with ProcessPoolExecutor(max(1, len(work))) as ex:
        for part, n, lines in ex.map(run_part, work):
            done += n
            log += [f'[{part}] {ln}' for ln in lines]
            print(f'  part {part}: {n} documents ({time.time() - t0:.0f}s)', flush=True)

    out = args.out
    os.makedirs(os.path.join(out, 'tex'), exist_ok=True)
    # [CUSTOM 2026-12-19] (owner: "wings of the sankta: death effect has weird square effects") two workers can give one
    # name to two different pictures (the game has several smoke_38 / trail_89: the 萨科塔之翼's 4×4 smoke sheet and a
    # cloud texture; each worker names its first one plainly). The first file met used to win and the clash was only
    # logged, so every document of the other workers drew the wrong picture (a cloud cut into 16 cells: translucent
    # squares). Now the plain name goes to the picture whose digest sorts first — whatever the split over the workers —
    # every other one takes `<name>_<digest>` (export.py's own name for a second picture), and the documents of the
    # workers that exported it are rewritten to that name.
    pics = {}
    for wi, w in enumerate(work):
        d = os.path.join(w[3], 'tex')
        for f in sorted(os.listdir(d)) if os.path.isdir(d) else []:
            if f.endswith('.png'):
                pics.setdefault(f, []).append((wi, os.path.join(d, f)))
    tex, clash, renames = {}, [], {}
    for f in sorted(pics):
        byDig = {}
        for wi, src in pics[f]:
            byDig.setdefault(tex_digest(src), []).append((wi, src))
        digs = sorted(byDig)
        tex.setdefault(f, byDig[digs[0]][0][1])
        if len(digs) > 1:
            clash.append(f)
        for dg in digs[1:]:
            alt = f[:-4] + '_' + dg + '.png'
            tex.setdefault(alt, byDig[dg][0][1])
            for wi, _ in byDig[dg]:
                renames.setdefault(wi, {})[f[:-4]] = alt[:-4]
    with ProcessPoolExecutor(jobs) as ex:
        n_tex = sum(ex.map(to_webp, [(src, os.path.join(out, 'tex', f[:-4] + '.webp')) for f, src in sorted(tex.items())], chunksize=16))
    n_doc = 0
    for wi, w in enumerate(work):
        for key in w[1]:
            p = os.path.join(w[3], key + '.json')
            if os.path.exists(p):
                if renames.get(wi):
                    doc = json.load(open(p, encoding='utf-8'))
                    if rename_tex(doc, renames[wi]):
                        json.dump(doc, open(os.path.join(out, key + '.json'), 'w', encoding='utf-8'), separators=(',', ':'))
                        n_doc += 1
                        continue
                shutil.copy(p, os.path.join(out, key + '.json'))
                n_doc += 1
    for t in sorted(os.listdir(TABLES)) if os.path.isdir(TABLES) else []:
        shutil.copy(os.path.join(TABLES, t), os.path.join(out, t))
    json.dump({'version': VERSION, 'spec': spec_digest(), 'documents': n_doc, 'textures': n_tex, 'wanted': len(want),
               'missing': missing, 'textureClashes': clash, 'bundleErrors': bad, 'log': log[:400], 'partial': bool(only)},
              open(os.path.join(out, STAMP), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    if not args.keep:
        shutil.rmtree(tmp, ignore_errors=True)
    gone = sum(len(v) for v in missing.values())
    print(f'{n_doc} of {len(want)} documents, {n_tex} textures in {time.time() - t0:.0f}s'
          + (f'; {gone} effects of {len(missing)} documents are not in this install' if gone else '')
          + (f'; {len(clash)} texture name clashes' if clash else ''))
    return 0 if n_doc else 1


if __name__ == '__main__':
    sys.exit(main())
