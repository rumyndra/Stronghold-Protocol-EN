"""[CUSTOM 2026-12-18] (owner: "double check every single enemy … there are many vfx sfx that were there previous to
extractor change but now it isn't" → "alright extract and wire enemies") The enemies' effects their bindings never name.

tools/ofx/spec.json lists the effects of each enemy document as tools/ofx/enemies.py wrote them: those of its battle
prefab's bindings (bindings.enemypack) and their projectiles. The game plays more: the effects its buff templates create
(config/buff_template_holder.ab — CreateEffect, a buff's effectKey / overrideEffectKey…) and those its prefab's
skill and talent components carry where enemypack does not read (an ability's _castEffects under a skill, a respawn
talent's _effects). This adds every such effect of an enemy of data/enemies.json that its install has to that enemy's
document — with what it spawns (fxmeta: back versions, sub-effects, grids) — and writes what it added and where the game
names it to tools/ofx/enemyfx_extra.json (the wiring reads that: which buff or component shows which effect).

  python tools/ofx/enemyfx_extra.py <Arknights_Data folder>

The effects themselves are exported by tools/ofx/build.py from the player's install, as every other document's.
"""
import glob
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(ROOT, 'tools', 'local-extract'))

EFF_KEYS = ('effectKey', 'overrideEffectKey', '_effectKey', '_hitEffectKey', '_effectKeyOnTile', '_healEffectKey', '_tileEffect',
            '_specifyBlockEffect')


def roots(game):
    sa = os.path.join(game, 'StreamingAssets', 'AB', 'Windows')
    pd = os.path.join(game, 'PersistentData', 'Bundles')
    return [r for r in (sa, pd) if os.path.isdir(r)]


def newest(game, rel):
    """Each bundle matching `rel` once: the downloaded root's copy over the shipped one."""
    out = {}
    for r in roots(game):
        for f in glob.glob(os.path.join(r, *rel.split('/'))):
            out[os.path.relpath(f, r)] = f
    return [out[k] for k in sorted(out)]


def strings(x, path, out):
    if isinstance(x, dict):
        for k, v in x.items():
            strings(v, path + (k,), out)
    elif isinstance(x, list):
        for i, v in enumerate(x):
            strings(v, path + (i,), out)
    elif isinstance(x, str) and x:
        out.append((x, path))


def raw_templates(path):
    """The buff templates as the bundle holds them: per template key its fields, its event actions parsed (their nodes
    carry the inline buffs' effectKey / overrideEffectKey, the CreateEffect nodes' _effectKey)."""
    import load
    if not path:
        return {}
    env = load.load(path)
    mb = next(o for o in env.objects if o.type.name == 'MonoBehaviour').read_typetree()
    out = {}
    for t in mb.get('_templates') or []:
        evs = {}
        for it in (t.get('eventToActions') or {}).get('_items') or []:
            try:
                nodes = json.loads(it['value']['SerializedState'] or '[]')
            except Exception:  # noqa: BLE001
                nodes = it['value']
            evs[str(it.get('key'))] = nodes
        out[t['templateKey']] = {**{k: v for k, v in t.items() if k != 'eventToActions'}, 'events': evs}
    return out


def main():
    import load
    import fxmeta
    game = sys.argv[1]
    enemies = json.load(open(os.path.join(ROOT, 'data', 'enemies.json'), encoding='utf-8'))
    doc_of = {}
    for k in sorted(enemies):
        p = k.split('_')
        if k.startswith('enemy_') and len(p) > 2:
            doc_of.setdefault(p[2], '_'.join(p[:3]))

    # 1. every enemy effect of the install, where it is and what it spawns
    where, canon, meta = {}, {}, {}
    for p in newest(game, 'pkgrps/btl_pfb_fx_enemy_*.ab'):
        env = load.load(p)
        ab = next(o.read() for o in env.objects if o.type.name == 'AssetBundle')
        for k, _ in ab.m_Container:
            if k.endswith('.prefab') and '/effects/' in k:
                n = k.rsplit('/', 1)[-1][:-7]
                where.setdefault(n.lower(), p)
                canon.setdefault(n.lower(), n)
        for n, v in fxmeta.read(env).items():
            meta.setdefault(n, v)
    print('enemy effects in the install', len(where), flush=True)

    def owner(name):
        """The project enemy an effect is named after (enemy_<name>_…), its document."""
        s = name.lower()
        s = s[6:] if s.startswith('enemy_') else s
        return doc_of.get(re.split(r'[_ ]', s)[0])

    # 2. where the game names them: buff templates, and the enemy prefabs' components
    named = {}
    for key, t in raw_templates(next(iter(newest(game, 'config/buff_template_holder.ab')), None)).items():
        found = []
        strings(t, (), found)
        for v, path in found:
            if path and isinstance(path[-1], str) and path[-1] in EFF_KEYS and v.lower() in where and owner(v):
                named.setdefault(v.lower(), set()).add('template ' + key)
    for p in newest(game, 'battle/enm_pfb_*.ab'):
        env = load.load(p)
        for o in env.objects:
            if o.type.name != 'MonoBehaviour':
                continue
            try:
                tt = o.read_typetree()
            except Exception:  # noqa: BLE001
                continue
            found = []
            strings(tt, (), found)
            for v, path in found:
                if v.lower() in where and owner(v):
                    named.setdefault(v.lower(), set()).add('prefab ' + '/'.join(str(x) for x in path if isinstance(x, str)))
    print('named by the game', len(named), flush=True)

    # 3. into each document, with what they spawn
    spec_path = os.path.join(HERE, 'spec.json')
    spec = json.load(open(spec_path, encoding='utf-8'))
    added, why = {}, {}
    for n in sorted(named):
        d = owner(n)
        todo, got = [n], []
        while todo:
            x = todo.pop()
            if x in got or x not in where:
                continue
            got.append(x)
            m = meta.get(x) or {}
            todo += [m['back']] if m.get('back') else []
            todo += list(m.get('sub') or [])
            if m.get('grid'):
                todo.append(m['grid'])
            todo += [y for y in m.get('gridp') or [] if isinstance(y, str) and y]
        have = {x.lower() for x in spec['docs'].get(d, [])}
        for x in got:
            if x not in have:
                spec['docs'].setdefault(d, []).append(canon[x])
                have.add(x)
                added.setdefault(d, []).append(canon[x])
        why[canon[n]] = {'doc': d, 'by': sorted(named[n])}
    json.dump(spec, open(spec_path, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    json.dump({'added': added, 'named': why}, open(os.path.join(HERE, 'enemyfx_extra.json'), 'w', encoding='utf-8'),
              ensure_ascii=False, indent=1, sort_keys=True)
    print(len(added), 'documents,', sum(len(v) for v in added.values()), 'effects added')


if __name__ == '__main__':
    main()
