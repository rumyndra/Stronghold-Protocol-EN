"""[CUSTOM 2026-12-07] (owner: "can you make a low quality setting" — "Sorry not low, lite") The game's own low-detail
versions of its battle effects, for the Lite effects setting: written to public/assets/ofx/_lod.json.

The client (Torappu.Fx.FxLODSetting, on an effect prefab) keeps, per effect, the parts it switches off and the particle
systems it thins when the device's grading turns HIGH_LEVEL_EFFECT off (Effect.OnAllocate → ApplyLowDetail; the LOW
grading level): `_disableObjects` (GameObjects set inactive) and `_particleDetailsHookers` ({_particle, _detailPercentage}:
the system's rate over time and every burst's count × the percentage — FxLODSetting.ParticleDetailsHooker
ApplyLowDetailPS / _RefreshCurveViaPercentage).

  _lod.json = { <prefab name lower>: { h: [[node, name] …], p: [[node, name, pct] …] } }

`node` is the prefab's node index as tools/ofx/export.py numbers them (depth first from the root, children in their
Transform order); `name` is that node's name, which the client checks before using the index.

  OFX_AB=<game>/Arknights_Data/PersistentData/Bundles<sep><game>/Arknights_Data/StreamingAssets/AB/Windows \
    python3 tools/ofx/fxlod.py [OUT.json]
"""
import glob
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fxenv  # noqa: E402
import load  # noqa: E402

DST = os.path.join(fxenv.ROOT, 'public', 'assets', 'ofx', '_lod.json')


def bundles():
    """Every effect bundle, the first root (the hot update) winning."""
    seen = {}
    for root in fxenv.AB_ROOTS:
        for p in sorted(glob.glob(os.path.join(root, 'battle', 'prefabs', 'effects', '*.ab'))):
            seen.setdefault(os.path.basename(p), p)
    return [seen[k] for k in sorted(seen)]


def read(env):
    """{root prefab name lower: {h, p}} for every prefab carrying an FxLODSetting."""
    tr, gos, comps = {}, {}, {}
    lods = []
    for o in env.objects:
        n = o.type.name
        try:
            if n in ('Transform', 'RectTransform'):
                tr[o.path_id] = o.read_typetree()
            elif n == 'GameObject':
                gos[o.path_id] = o.read_typetree()
            elif n == 'ParticleSystem':
                comps[o.path_id] = o.read_typetree()['m_GameObject']['m_PathID']
            elif n == 'MonoBehaviour':
                t = o.read_typetree()
                if '_particleDetailsHookers' in t and '_disableObjects' in t:
                    lods.append(t)
        except Exception:
            continue
    if not lods:
        return {}
    go_tr = {t['m_GameObject']['m_PathID']: pid for pid, t in tr.items()}

    def root_of(go):
        t = go_tr.get(go)
        while t is not None and tr[t]['m_Father']['m_PathID']:
            t = tr[t]['m_Father']['m_PathID']
        return t

    def order(root_tr):
        """GameObject path id → node index (export.py's walk: the node, then its children in order)."""
        out, stack = {}, [root_tr]
        while stack:
            t = stack.pop()
            T = tr.get(t)
            if not T:
                continue
            out[T['m_GameObject']['m_PathID']] = len(out)
            stack.extend(reversed([c['m_PathID'] for c in T['m_Children']]))
        return out

    res = {}
    for t in lods:
        if not t.get('m_Enabled', 1):
            continue
        go = t['m_GameObject']['m_PathID']
        rt = root_of(go)
        if rt is None:
            continue
        idx = order(rt)
        name = gos.get(tr[rt]['m_GameObject']['m_PathID'], {}).get('m_Name')
        if not name:
            continue
        d = res.setdefault(name.lower(), {'h': [], 'p': []})
        for g in t.get('_disableObjects') or []:
            i = idx.get(g.get('m_PathID'))
            if i is not None and not any(x[0] == i for x in d['h']):
                d['h'].append([i, gos.get(g['m_PathID'], {}).get('m_Name', '')])
        for h in t.get('_particleDetailsHookers') or []:
            g = comps.get((h.get('_particle') or {}).get('m_PathID'))
            i = idx.get(g)
            if i is not None and not any(x[0] == i for x in d['p']):
                d['p'].append([i, gos.get(g, {}).get('m_Name', ''), round(float(h.get('_detailPercentage', 1)), 4)])
    return {k: v for k, v in res.items() if v['h'] or v['p']}


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else DST
    fs = bundles()
    if not fs:
        sys.exit('no effect bundles: set OFX_AB (see the docstring)')
    allp = {}
    for f in fs:
        try:
            for k, v in read(load.load(f)).items():
                allp.setdefault(k, v)
        except Exception as e:
            print('fail', os.path.basename(f), repr(e)[:120])
    with open(out, 'w', encoding='utf-8') as fh:
        json.dump(dict(sorted(allp.items())), fh, ensure_ascii=False, separators=(',', ':'))
    print(len(fs), 'bundles,', len(allp), 'effects with a low-detail version →', out)


if __name__ == '__main__':
    main()
