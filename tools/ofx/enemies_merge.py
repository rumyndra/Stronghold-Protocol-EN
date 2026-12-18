"""[CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") Take a fresh tools/ofx/enemies.py run into the enemies of
tools/ofx/tables/_bindings.json.

The table's enemy records were written by an earlier enemies.py and then completed from the enemies' art (the mounts'
hit / head points and model scale, `mounts`), which a run does not write: those are kept. Everything else is the run's —
it reads the prefabs better: a mode's Skills folder at any depth (“自在”'s CrossAttack / ShieldBurst under
Modes/Default/Body/Skills), and a talent named like a mode no longer read as that mode (“自在”'s, 锏's and “复仇者”'s
Talents/Reborn had overwritten their Reborn mode's attack, 焰狱之主's Talents/Ignite its Ignite mode's three attacks, …;
the rebirth's own effects are its talentAbilities / talentFx).

  python tools/ofx/enemies_merge.py <_bindings.json of an enemies.py run> [<its OUT_PLAN.json>]

With the run's plan, the effects it names for an enemy document that tools/ofx/spec.json lacks are added to it (an enemy
playing another's: 阿利斯泰尔-type enemy_9032_aclionk's equip skills, enemy_vtlionk_skill_01_start_01).
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
TABLE = os.path.join(HERE, 'tables', '_bindings.json')


def merge(old, new):
    """→ (merged record, what changed)"""
    rec = dict(new)
    if 'mounts' in old:
        rec['mounts'] = old['mounts']
    else:
        rec.pop('mounts', None)
    changed = sorted(k for k in set(old) | set(rec) if json.dumps(old.get(k), sort_keys=True) != json.dumps(rec.get(k), sort_keys=True))
    return rec, changed


def main():
    run = json.load(open(sys.argv[1], encoding='utf-8'))['enemies']
    table = json.load(open(TABLE, encoding='utf-8'))
    n = 0
    for eid, new in sorted(run.items()):
        if eid not in table['enemies']:
            continue
        table['enemies'][eid], added = merge(table['enemies'][eid], new)
        if added:
            n += 1
            print(eid, ', '.join(added))
    json.dump(table, open(TABLE, 'w', encoding='utf-8'), separators=(',', ':'), sort_keys=True)
    print(n, 'enemies changed')
    if len(sys.argv) > 2:
        plan = json.load(open(sys.argv[2], encoding='utf-8'))['docs']
        sp = os.path.join(HERE, 'spec.json')
        spec = json.load(open(sp, encoding='utf-8'))
        k = 0
        for doc, names in sorted(plan.items()):
            have = {x.lower() for x in spec['docs'].get(doc, [])}
            for x in names:
                if x.lower() not in have:
                    spec['docs'].setdefault(doc, []).append(x)
                    have.add(x.lower())
                    k += 1
        json.dump(spec, open(sp, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
        print(k, 'effects added to the build list')


if __name__ == '__main__':
    main()
