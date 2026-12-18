"""[CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") Add what a fresh tools/ofx/enemies.py run binds to the
enemies of tools/ofx/tables/_bindings.json, never changing what is there.

The table's enemy records were written by an earlier enemies.py and then completed by other tools (the mounts' hit / head
points and model scale) — and the client reads some of their entries as they are (a talent the prefab names like a mode:
“复仇者”'s Reborn, whose revive effects the client plays from modes.Reborn). A later run reads the prefabs better (a mode's
Skills folder at any depth: “自在”'s CrossAttack / ShieldBurst under Modes/Default/Body/Skills), so its new entries are
added: skills the record lacks, talent effects (talentFx pairs) and talent abilities it does not have. Nothing it has is
replaced or removed.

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
    """→ (merged record, what was added)"""
    rec, added = dict(old), []
    for name, sk in (new.get('skills') or {}).items():
        if name not in (rec.get('skills') or {}):
            rec.setdefault('skills', {})[name] = sk
            added.append('skill ' + name)
    have = {tuple(x[:2]) for x in rec.get('talentFx') or []}
    for x in new.get('talentFx') or []:
        if x[1] and tuple(x[:2]) not in have:
            rec.setdefault('talentFx', []).append(x)
            have.add(tuple(x[:2]))
            added.append('talentFx ' + x[0])
    if new.get('talentAbilities') and not rec.get('talentAbilities'):
        rec['talentAbilities'] = new['talentAbilities']
        added.append('talentAbilities')
    return rec, added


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
    print(n, 'enemies gained bindings')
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
