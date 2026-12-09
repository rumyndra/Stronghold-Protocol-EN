"""Projectile table from battle/prefabs/[uc]projectiles.ab: per projectile prefab, the character effects its scripts name.
  python3 projmap.py OUT.json [path/to/[uc]projectiles.ab]"""
import sys, os, json, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fxenv
import load
out = sys.argv[1]
env = load.load(sys.argv[2]) if len(sys.argv) > 2 else fxenv.env_with([])
FIELDS = {'_mainEffect': 'main', '_effectsWhenHit': 'hit', '_effectsWhenStart': 'start', '_effectsWhenReached': 'reached',
          '_effectsToTargetWhenStart': 'tstart', '_effectsWhenStop': 'stop', '_mainEffectToReplace': 'replace'}
res = {}
for o in env.objects:
    c = o.container
    if not c or not c.rsplit('/', 1)[-1].startswith('projectile') or o.type.name != 'GameObject':
        continue
    name = c.rsplit('/', 1)[-1][:-7]
    go = o.read()
    try:
        if go.m_Transform.read().m_Father.path_id:
            continue
    except Exception:
        pass
    rec = {}
    def scan(g, depth=0):
        for cc in g.m_Component:
            p = cc.component.deref() if hasattr(cc.component, 'deref') else cc.component
            if p.type.name == 'MonoBehaviour':
                try:
                    tt = p.read_typetree()
                except Exception:
                    continue
                for f, k in FIELDS.items():
                    v = tt.get(f)
                    # (effect keys: the game looks them up in lower case — 迷迭香's rosmon_attack_A_hit_02 is the
                    # rosmon_attack_a_hit_02 prefab)
                    if isinstance(v, str) and v:
                        v = v.lower()
                        rec.setdefault(k, [])
                        if v not in rec[k]: rec[k].append(v)
                    elif isinstance(v, list):
                        for s in v:
                            if isinstance(s, str) and s:
                                s = s.lower()
                                rec.setdefault(k, [])
                                if s not in rec[k]: rec[k].append(s)
                # [CUSTOM] (user report 2026-10-25) hit effects taken in turn by group (_effectGroups[i].effectsWhenHit,
                # from _effectGroupStartIndex): 荒芜拉普兰德's S1 / S2 drone projectiles name their wolf strike only there
                gs = [[x.lower() for x in (g.get('effectsWhenHit') or []) if isinstance(x, str) and x]
                      for g in tt.get('_effectGroups') or [] if isinstance(g, dict)]
                if any(gs) and 'hitGroups' not in rec:
                    rec['hitGroups'] = gs
                    if int(tt.get('_effectGroupStartIndex') or 0):
                        rec['hitGroup0'] = int(tt['_effectGroupStartIndex'])
                # [CUSTOM] (user report 2026-10-25) buffs a projectile puts on what it reaches (_actionController
                # _extraBuffsInTheEnd: shown by their overrideEffectKey — 荒芜拉普兰德's S3 drone on its target, the ring
                # whitw2_skill_03_mark_02 — or by the CreateEffect actions of their template, resolved by
                # tools/ofx/projbuffs.py: the burst as a drone reaches it) and the buff on the enemy a projectile traces
                # (a MovementController's _traceTargetBuff: the wolf mark whitw2_skill_03_mark_01 while it is chased)
                ac = tt.get('_actionController')
                if isinstance(ac, dict):
                    for b in ac.get('_extraBuffsInTheEnd') or []:
                        if not isinstance(b, dict):
                            continue
                        if b.get('overrideEffectKey'):
                            rec.setdefault('endFx', [])
                            if b['overrideEffectKey'].lower() not in rec['endFx']: rec['endFx'].append(b['overrideEffectKey'].lower())
                        if b.get('templateKey') and b['templateKey'] != 'empty':
                            rec.setdefault('endTpl', [])
                            if b['templateKey'] not in rec['endTpl']: rec['endTpl'].append(b['templateKey'])
                tb = tt.get('_traceTargetBuff')
                if isinstance(tb, dict) and tb.get('overrideEffectKey'):
                    rec['traceFx'] = tb['overrideEffectKey'].lower()
                if tt.get('_rotateToTarget') is not None:
                    rec['rot'] = int(tt['_rotateToTarget'])
                # movement: [speed, comes back to the shooter, its speed scale on the way back, move type, start delay]
                # (any movement script: the plain one has _moveType, others — 跃跃 S2's — only _speed / _comeBack)
                if ('_moveType' in tt or ('_speed' in tt and '_comeBack' in tt)) and 'mv' not in rec:
                    rec['mv'] = [round(float(tt.get('_speed', 0)), 3), int(tt.get('_comeBack', 0)),
                                 round(float(tt.get('_comeBackSpeedScale', 1)), 3), int(tt.get('_moveType', 0)),
                                 round(float(tt.get('_delayToStart', 0)), 3)]
                # a curved flight (paracurve movement): [raise height, the other way round, no curve below this distance]
                if '_raiseHeight' in tt and 'arc' not in rec:
                    rec['arc'] = [round(float(tt.get('_raiseHeight', 0)), 3), int(tt.get('_inverseParacurve', 0)),
                                  round(float(tt.get('_noRaiseHeightThreshold', 0)), 3)]
                # [CUSTOM] (user report 2026-10-27) an AttachToTarget movement (the only one with _immediatelyReach): the
                # projectile is placed on its target as it is fired (OnInit set_position: the target's, or its mount
                # point's) and reaches it after _delayToStart — it never flies from the shooter. [delay to start,
                # follows the target, at its mount point] (帝国炮火先兆者's shell: 3 s, where the target stood)
                if '_immediatelyReach' in tt and 'at' not in rec:
                    rec['at'] = [round(float(tt.get('_delayToStart', 0)), 3), int(tt.get('_followTarget', 0)),
                                 int(tt.get('_attachToMountPoint', 0))]
            elif p.type.name == 'SpriteRenderer':
                rec['sprite'] = 1
        if depth < 3:
            for ch in g.m_Transform.read().m_Children:
                scan(ch.read().m_GameObject.read(), depth + 1)
    scan(go)
    res[name] = rec
json.dump(res, open(out, 'w'), separators=(',', ':'), sort_keys=True)
print(len(res), 'projectiles', sum(1 for r in res.values() if r.get('main')), 'with a main effect')
