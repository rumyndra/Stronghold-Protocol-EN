"""The effects of the operators' outfits [CUSTOM 2026-11-28] (owner: "for the skins that you suspect would look or sound
different from base skin, do a audit against game install code") → public/assets/ofx/sk_<key>.json.

  OFX_AB=<PersistentData/Bundles>:<StreamingAssets/AB/Windows>  python3 tools/ofx/skins.py [--manifest data/local-assets.json]
        [--out public/assets/ofx] [--tmp <dir>] [--keep]

An outfit's battle prefab swaps effects by name (CharacterSkinHooker._replaceEffectPairs: texas2_attack_01_hit →
texas2_attack_01_hit_epoque#36; tools/local-extract/skins.py writes the pairs as chars[<charId>].skins[<skinId>].fx.effects
and a summon's as …tokens[<tokenId>].fx.effects). export.py leaves those variants out of the operators' documents
(is_variant). This tool exports them — every replacement any outfit of an operator names — as ONE more document per
operator, `sk_<key>` (key: the operator's effect bundle, texas2), in the same format, with the same post-processing as the
operators' documents (fxmeta.py's `fx` settings, cliploop.py's `loop`, texwrap.py's _wrap.json). The client builds an
outfit's document from the operator's and this one (render/ofx/battle.js _doc).

Textures: an exported texture whose name is already installed is kept under that name only when it is the same picture
(compared with the installed WebP, since no digest of the installed set is kept); another picture gets <name>_<digest>.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import fxenv  # noqa: E402


def effect_key(char_id):
    k = re.sub(r'^char_\d+_', '', char_id)
    return {'angel': 'angle'}.get(k, k)   # (能天使's bundle is spelt angle.ab)


def plan_of(manifest):
    """{'docs': {sk_<key>: [effect names, lower case]}, 'pairs': n} from the manifest's outfits."""
    docs, pairs = {}, 0
    for cid, c in sorted((manifest.get('chars') or {}).items()):
        names = set()
        for skin in (c.get('skins') or {}).values():
            for fx in [skin.get('fx')] + [t.get('fx') for t in (skin.get('tokens') or {}).values()]:
                for to in ((fx or {}).get('effects') or {}).values():
                    if isinstance(to, str) and to:
                        names.add(to.lower())
                        pairs += 1
        if names:
            docs['sk_' + effect_key(cid)] = sorted(names)
    return docs, pairs


def same_picture(png, webp):
    """Whether two files show the same picture (one a lossy copy of the other): mean difference of a 48 px thumbnail."""
    from PIL import Image, ImageChops, ImageStat
    try:
        a, b = Image.open(png).convert('RGBA'), Image.open(webp).convert('RGBA')
    except Exception:  # noqa: BLE001
        return False
    if a.size != b.size:
        return False
    a, b = (im.resize((48, 48), 1) for im in (a, b))
    # (colour only where it shows: premultiplied)
    pre = lambda im: Image.merge('RGBA', [ImageChops.multiply(ch, im.getchannel('A')) for ch in im.split()[:3]] + [im.getchannel('A')])  # noqa: E731
    return max(ImageStat.Stat(ImageChops.difference(pre(a), pre(b))).mean) < 6.0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--manifest', default=os.path.join(fxenv.ROOT, 'data', 'local-assets.json'))
    ap.add_argument('--out', default=os.path.join(fxenv.ROOT, 'public', 'assets', 'ofx'))
    ap.add_argument('--tmp', default=None)
    ap.add_argument('--keep', action='store_true', help='keep the temporary export')
    args = ap.parse_args()
    if not fxenv.AB_ROOTS:
        raise SystemExit('set OFX_AB to the client\'s AB root(s)')
    docs, pairs = plan_of(json.load(open(args.manifest, encoding='utf-8')))
    if not docs:
        raise SystemExit(f'no outfit effects in {args.manifest} (run tools/local-extract/extract.py --only skins first)')
    bundles, absent = [], []
    for key in sorted(docs):
        p = fxenv.find(f'battle/prefabs/effects/{key[3:]}.ab')
        (bundles if p else absent).append(p or key[3:])
    # a summon's effects are in the shared token packs
    for root in fxenv.AB_ROOTS:
        d = os.path.join(root, 'pkgrps')
        if os.path.isdir(d):
            bundles += [os.path.join(d, f) for f in sorted(os.listdir(d)) if f.startswith('btl_pfb_fx_token_') and f.endswith('.ab')]
    tmp = args.tmp or tempfile.mkdtemp(prefix='ofx-skins-')
    os.makedirs(tmp, exist_ok=True)
    plan_path = os.path.join(tmp, '_plan.json')
    json.dump({'docs': docs, 'bundles': bundles}, open(plan_path, 'w'))
    print(f'{len(docs)} documents, {pairs} replacements, {len(bundles)} bundles' + (f'; no effect bundle for {absent}' if absent else ''), flush=True)
    env = dict(os.environ, OFX_PLAN=plan_path)
    subprocess.run([sys.executable, os.path.join(HERE, 'export.py'), tmp], check=True, env=env)
    subprocess.run([sys.executable, os.path.join(HERE, 'fxmeta.py'), tmp], check=True, env=env)

    # clip loops (cliploop.py) and texture wrap modes (texwrap.py) from the plan's bundles
    import cliploop
    import load
    loops, wraps = {}, {}
    for b in bundles:
        try:
            e = load.load(b)
        except Exception:  # noqa: BLE001
            continue
        for k, v in cliploop.loops(e).items():
            loops.setdefault(k, v)
    for b in bundles + list(fxenv.SHARED):
        try:
            e = load.load(b)
        except Exception:  # noqa: BLE001
            continue
        for o in e.objects:
            if o.type.name != 'Texture2D':
                continue
            try:
                t = o.read()
                ts = t.m_TextureSettings
                uv = [int(ts.m_WrapU), int(ts.m_WrapV)]
            except Exception:  # noqa: BLE001
                continue
            if uv != [0, 0]:
                wraps.setdefault(t.m_Name, uv)

    # textures: the installed name only for the same picture
    from PIL import Image
    tex_dst = os.path.join(args.out, 'tex')
    os.makedirs(tex_dst, exist_ok=True)
    rename, new_tex, shared = {}, 0, 0
    for f in sorted(os.listdir(os.path.join(tmp, 'tex'))):
        if not f.endswith('.png'):
            continue
        name, src = f[:-4], os.path.join(tmp, 'tex', f)
        dst = os.path.join(tex_dst, name + '.webp')
        if os.path.exists(dst):
            if same_picture(src, dst):
                shared += 1
                continue
            import hashlib
            dig = hashlib.md5(Image.open(src).convert('RGBA').tobytes()).hexdigest()[:8]
            rename[name] = f'{name}_{dig}'
            dst = os.path.join(tex_dst, rename[name] + '.webp')
            if name in wraps:
                wraps[rename[name]] = wraps[name]
        if not os.path.exists(dst):
            Image.open(src).convert('RGBA').save(dst, 'WEBP', quality=88, method=4, exact=True)
            new_tex += 1

    found, missing, n_docs = 0, [], 0
    for key, names in sorted(docs.items()):
        p = os.path.join(tmp, key + '.json')
        if not os.path.exists(p):
            missing += names
            continue
        doc = json.load(open(p))
        missing += [n for n in names if n not in doc['prefabs']]
        found += len(doc['prefabs'])
        if not doc['prefabs']:
            continue
        for m in (doc.get('mats') or {}).values():
            for t in ((m or {}).get('tex') or {}).values():
                if isinstance(t, dict) and t.get('t') in rename:
                    t['t'] = rename[t['t']]
        for cid, c in (doc.get('clips') or {}).items():
            v = loops.get(cid.split(':', 1)[-1])
            if c and v is not None:
                c['loop'] = v
        json.dump(doc, open(os.path.join(args.out, key + '.json'), 'w'), separators=(',', ':'))
        n_docs += 1

    wrap_path = os.path.join(args.out, '_wrap.json')
    try:
        cur = json.load(open(wrap_path))
    except (OSError, ValueError):
        cur = {}
    used = {t.get('t') for key in docs if os.path.exists(os.path.join(args.out, key + '.json'))
            for m in (json.load(open(os.path.join(args.out, key + '.json'))).get('mats') or {}).values()
            for t in ((m or {}).get('tex') or {}).values() if isinstance(t, dict)}
    add = {n: uv for n, uv in wraps.items() if n in used and n not in cur}
    if add:
        cur.update(add)
        with open(wrap_path + '.tmp', 'w') as f:
            json.dump(cur, f, separators=(',', ':'), sort_keys=True)
        os.replace(wrap_path + '.tmp', wrap_path)
    json.dump({'missing': sorted(set(missing)), 'renamed': rename}, open(os.path.join(tmp, '_report.json'), 'w'), indent=1)
    print(f'{n_docs} documents, {found} effects ({len(set(missing))} named by an outfit are not in this install); '
          f'textures: {new_tex} new, {shared} shared with the operators\', {len(rename)} renamed; {len(add)} wrap modes')
    if not args.keep and not args.tmp:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == '__main__':
    main()
