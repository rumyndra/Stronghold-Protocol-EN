"""[CUSTOM 2026-12-05] (owner: "does the game have an elemental damage burst effect that we don't have" — "go ahead") Add
the prefabs of an exported effect document to an installed one, with the materials, meshes and clips they use and their
textures (WebP, as tools/ofx/install.py writes them; a texture already installed is kept). The ids of materials / meshes /
clips are content ids (export.py), so an id both documents hold is the same thing and is kept as it is.

  OFX_PLAN=plan.json python3 tools/ofx/export.py OUT         (plan: { docs: { tmp: [prefab names] }, bundles: [...] })
  OFX_PLAN=plan.json python3 tools/ofx/fxmeta.py OUT
  python3 tools/ofx/mergedoc.py OUT/tmp.json common          (→ public/assets/ofx/common.json, then uvrot.py common)

Used for the element bursts' effects (render/ofx/battle.js ELEM_BURST_HIT / ELEM_STATUS_FX / PALSY_FX) — effects/common.ab
prefabs no operator document names, so the operators' export never wrote them.
"""
import os
import sys
import json

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fxenv  # noqa: E402

DST = os.path.join(fxenv.ROOT, 'public', 'assets', 'ofx')


def textures(doc):
    """Every texture name the document's materials read."""
    out = set()
    for m in doc.get('mats', {}).values():
        for t in (m.get('tex') or {}).values():
            if isinstance(t, dict) and t.get('t'):
                out.add(t['t'])
    return out


def merge(src, dst):
    """Copy src's prefabs (and what they use) into dst. → names added."""
    added = []
    for name, pf in src['prefabs'].items():
        if name in dst['prefabs']:
            continue
        dst['prefabs'][name] = pf
        added.append(name)
    for sec in ('mats', 'meshes', 'clips'):
        dst.setdefault(sec, {})
        for k, v in (src.get(sec) or {}).items():
            dst[sec].setdefault(k, v)
    return added


if __name__ == '__main__':
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    src_path, key = sys.argv[1], sys.argv[2]
    src = json.load(open(src_path))
    dp = os.path.join(DST, key + '.json')
    dst = json.load(open(dp))
    added = merge(src, dst)
    json.dump(dst, open(dp, 'w'), separators=(',', ':'))
    from PIL import Image
    tex_in = os.path.join(os.path.dirname(os.path.abspath(src_path)), 'tex')
    n = 0
    for t in sorted(textures(src)):
        out = os.path.join(DST, 'tex', t + '.webp')
        png = os.path.join(tex_in, t + '.png')
        if os.path.exists(out) or not os.path.exists(png):
            continue
        Image.open(png).convert('RGBA').save(out, 'WEBP', quality=88, method=4, exact=True)
        n += 1
    print(key, 'prefabs added', len(added), added, '· new textures', n)
