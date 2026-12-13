"""[CUSTOM 2026-12-04] (owner: "There's a visible ring during s3, I don't think the ring border was visible in game")
Add the effects' texture turns (Torappu.Fx.FxUVRotation) to installed effect JSON. The script sits on a renderer's
GameObject and, with the shader keyword HG_UV_ROTATION, turns that renderer's material's textures about their tiled
UV's centre: `_rotateTexN` / `angleN` (N 1–4 → _Rotation0–3; the main / dissolve / ramp / disturb UV of the shaders that
read them — render/ofx/player.js uvRotations). 浊心斯卡蒂's outfit S3 floor (skadi2_skill_03_buff_iteration#2 bg_01:
dissolve 180°, ramp 90°) is the case that showed it: unturned, its dissolve mask faded the disc toward its middle and
left a hard rim, and its ramp ran round the disc instead of out from its middle.

Each turned node gets a copy of its material with `uvr: [deg × 4]` (0 = that texture not turned), id
`<material id>|uvr:<a>,<b>,<c>,<d>`, so a material another node shares stays as it is.

  OFX_AB=… [OFX_EXTRA=<token fx packs>] python3 tools/ofx/uvrot.py [keys…]   (every installed document by default)
  OFX_AB=… python3 tools/ofx/uvrot.py --all [cache.json]   (every effect bundle read once, every document patched)

[CUSTOM 2026-12-04] (owner: "If you found a rule that didn't read before, apply to all") every shader whose programs read
the turns (SHADERS), not only 浊心斯卡蒂's; materials on other shaders get no copy.
"""
import os
import sys
import json

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fxenv  # noqa: E402
import load  # noqa: E402

DST = os.path.join(fxenv.ROOT, 'public', 'assets', 'ofx')
# The shaders whose programs read the turns (the client's shader bundles, 2026-12-04 — render/ofx/player.js
# UV_ROT_SHADERS): on any other material the behaviour turns nothing, so no copy is made
SHADERS = {'Torappu/Particles/Ram/Disturb(CustomData)', 'Torappu/Particles/Disturb/Disturb(CustomData)',
           'Torappu/Particles/ZDistort/Disturb(CustomData)', 'Torappu/Particles-L2D/Ram/Disturb(CustomData)',
           'Torappu/Particles-L2D/Disturb/Disturb(CustomData)', 'Torappu/Particles-L2D/Ram/VertexDisturb(CustomData)',
           'Torappu/Particles/Disturb/Disturb(CustomData-RT)'}
KEYS = ('_rotateTex1', 'angle1', '_rotateTex2', '_angle2', '_rotateTex3', '_angle3', '_rotateTex4', '_angle4')


def turns(t):
    """The four texture turns of one FxUVRotation (degrees, 0 = not turned), or None when it turns nothing."""
    out = []
    for i in range(4):
        on, ang = t.get(KEYS[2 * i]), t.get(KEYS[2 * i + 1])
        out.append(round(float(ang or 0), 3) if on else 0)
    return out if any(out) else None


def read(env):
    """{(prefab root name lower, node path of names lower): [deg × 4]} for every FxUVRotation in the bundle."""
    tf_of = {}
    for o in env.objects:
        if o.type.name in ('Transform', 'RectTransform'):
            try:
                tf_of[o.read().m_GameObject.path_id] = o
            except Exception:
                pass
    out = {}
    for o in env.objects:
        if o.type.name != 'MonoBehaviour':
            continue
        try:
            t = o.read_typetree()
        except Exception:
            continue
        if '_rotateTex1' not in t or not t.get('m_Enabled', 1):
            continue
        tr = turns(t)
        if not tr:
            continue
        go = o.read().m_GameObject
        names, cur = [], tf_of.get(go.path_id)
        while cur is not None:
            tf = cur.read()
            names.append(tf.m_GameObject.read().m_Name.lower())
            fa = tf.m_Father
            cur = fa.deref() if fa and fa.path_id else None
        names.reverse()
        if not names:   # [CUSTOM 2026-12-13] a script on an object with no Transform in this bundle (halo2.ab): no node to turn
            continue
        out[(names[0], tuple(names))] = tr
    return out


def patch_doc(doc, meta):
    """Point every turned node of `doc` at a material copy carrying its turns. → nodes patched."""
    n = 0
    for name, pf in doc['prefabs'].items():
        nodes = pf.get('nodes') or []
        paths = []
        for nd in nodes:
            p = nd.get('p', -1)
            paths.append((paths[p] if p >= 0 else ()) + (str(nd.get('n', '')).lower(),))
        for nd, path in zip(nodes, paths):
            tr = meta.get((path[0], path))
            if not tr:
                continue
            for key in ('mr', 'pr'):
                r = nd.get(key)
                if not isinstance(r, dict) or not isinstance(r.get('mats'), list):
                    continue
                mats = []
                for mid in r['mats']:
                    base = mid.split('|uvr:')[0] if mid else mid
                    if not mid or base not in doc.get('mats', {}) or doc['mats'][base].get('sh') not in SHADERS:
                        mats.append(mid)
                        continue
                    nid = base + '|uvr:' + ','.join(('%g' % a) for a in tr)
                    if nid not in doc['mats']:
                        doc['mats'][nid] = {**doc['mats'][base], 'uvr': tr}
                    mats.append(nid)
                if mats != r['mats']:
                    r['mats'] = mats
                    n += 1
    return n


def patch(key):
    p = os.path.join(DST, key + '.json')
    if not os.path.exists(p):
        return 0
    # (an outfit's effects, sk_<key>.json — tools/ofx/skins.py: from the operator's own effect bundle)
    src = fxenv.effect_path(key[3:] if key.startswith('sk_') else key)
    extra = [x for x in os.environ.get('OFX_EXTRA', '').split(os.pathsep) if x and os.path.exists(x)]
    files = [src] if os.path.exists(src) else extra
    if not files:
        return 0
    meta = {}
    for f in files:
        meta.update(read(load.load(f)))
    if not meta:
        return 0
    doc = json.load(open(p))
    n = patch_doc(doc, meta)
    if n:
        json.dump(doc, open(p, 'w'), separators=(',', ':'))
    return n


def all_bundles():
    """Every effect bundle of the client (operators', outfits' — in the operators' own bundles —, summons', enemies',
    the map's), the hot update first."""
    import glob
    seen = {}
    for root in fxenv.AB_ROOTS:
        for pat in ('battle/prefabs/effects/*.ab', 'pkgrps/btl_pfb_fx_*.ab'):
            for f in sorted(glob.glob(os.path.join(root, pat))):
                seen.setdefault(os.path.relpath(f, root), f)
    return list(seen.values())


if __name__ == '__main__' and len(sys.argv) > 1 and sys.argv[1] == '--all':
    # uvrot.py --all [cache.json]: read every effect bundle once, then patch every installed document (a prefab's root
    # name is unique across the client's bundles)
    cache = sys.argv[2] if len(sys.argv) > 2 else None
    if cache and os.path.exists(cache):
        meta = {(k.split('\t')[0], tuple(k.split('\t'))): v for k, v in json.load(open(cache)).items()}
    else:
        meta = {}
        for f in all_bundles():
            try:
                for k, v in read(load.load(f)).items():
                    meta.setdefault(k, v)
            except Exception as e:
                print('skip', os.path.basename(f), repr(e)[:80])
        if cache:
            json.dump({'\t'.join(k[1]): v for k, v in meta.items()}, open(cache, 'w'))
    print('turned nodes', len(meta))
    tot = 0
    for f in sorted(os.listdir(DST)):
        if not f.endswith('.json') or f.startswith('_'):
            continue
        p = os.path.join(DST, f)
        doc = json.load(open(p))
        if not isinstance(doc, dict) or 'prefabs' not in doc:
            continue
        n = patch_doc(doc, meta)
        if n:
            json.dump(doc, open(p, 'w'), separators=(',', ':'))
            print(f, n)
            tot += n
    print('patched nodes', tot)
    sys.exit(0)

if __name__ == '__main__':
    keys = sys.argv[1:] or sorted(f[:-5] for f in os.listdir(DST) if f.endswith('.json') and not f.startswith('_'))
    for k in keys:
        try:
            print(k, patch(k))
        except Exception as e:
            print('fail', k, repr(e)[:160])
