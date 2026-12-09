"""[CUSTOM] (user request 2026-10-23) The official effects of the enemies the game data names: their bindings (from their
battle prefabs) and one effect document per enemy, holding exactly the effects those bindings and their projectiles play.

  ARK_UNPACKER=… python3 tools/ofx/enemies.py OUT_PLAN.json PROJ_ALL.json BUFF_TEMPLATES.ab ENM_PFB.ab… -- FX_BUNDLE.ab…

  ENM_PFB      battle/enm_pfb_*.ab (the newest copy of each: PersistentData over StreamingAssets)
  FX_BUNDLE    the bundles enemy effects live in: pkgrps/btl_pfb_fx_enemy_*.ab, battle/prefabs/effects/*.ab
  PROJ_ALL     projmap.py's table of every projectile (battle/prefabs/[uc]projectiles.ab)

Writes:
  public/assets/ofx/_bindings.json  `enemies`: { <enemy id>: bindings.enemypack() + fxDoc } (the rest kept)
  public/assets/ofx/_proj.json      the projectiles those bindings fire, added to the operators'
  OUT_PLAN.json                     { docs: { <doc>: [effect names] }, bundles: [paths] } — then:

  OFX_PLAN=OUT_PLAN.json python3 tools/ofx/export.py OUTDIR      (exports each doc's effects from the bundles)
  OFX_PLAN=OUT_PLAN.json python3 tools/ofx/fxmeta.py             (their root settings)
  python3 tools/ofx/install.py OUTDIR

A document is named after its enemy without the variant suffix (enemy_1021_bslime covers enemy_1021_bslime_2): the
client reads an enemy's effects from its own document (render/ofx/battle.js _key).
"""
import sys, os, json, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import load
import bindings as B
import fxmeta

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DST = os.path.join(ROOT, 'public', 'assets', 'ofx')
PJ_FIELDS = ('main', 'hit', 'start', 'reached', 'tstart', 'stop', 'replace')


def roster():
    d = json.load(open(os.path.join(ROOT, 'data', 'enemies.json'), encoding='utf-8'))
    return sorted(k for k in d if k.startswith('enemy_'))


def doc_of(eid):
    """enemy_1021_bslime_2 → enemy_1021_bslime"""
    return '_'.join(eid.split('_')[:3])


def names_in(rec):
    """Every effect name a set of enemy bindings plays, and the projectiles it fires."""
    fx, pj = [], []

    def cast_list(lst):
        for e in lst or []:
            fx.extend(n for n in e[1] if n)

    def abil(a):
        for k in ('cast', 'hit', 'attach', 'target', 'input'):
            cast_list(a.get(k))
        for k in ('hitGroups', 'castGroups'):
            for g in a.get(k) or []:
                cast_list(g)
        for g in a.get('replace') or []:
            cast_list(g.get('cast')); cast_list(g.get('hit'))
        for b in a.get('tbuffs') or []:
            fx.extend(x for x in (b[1], b[3]) if x)
        if a.get('proj'):
            pj.append(a['proj'])
        pj.extend(a.get('proj2') or [])

    def block(m):
        for a in m.get('abilities') or []:
            abil(a)
        for b in m.get('buffs') or []:
            if b[1]:
                fx.append(b[1])
        fx.extend(m.get('aura') or [])
        fx.extend(m.get('begin') or [])
        for p in m.get('play') or []:
            fx.extend(x for x in (p[1], p[4]) if x)

    for m in (rec.get('modes') or {}).values():
        block(m)
    for s in (rec.get('skills') or {}).values():
        block(s)
    for a in (rec.get('common') or []) + (rec.get('talentAbilities') or []):
        abil(a)
    for t in rec.get('talents') or []:
        if t[1]:
            fx.append(t[1])
    for t in rec.get('talentFx') or []:
        if t[1]:
            fx.append(t[1])
    fx.extend(rec.get('aura') or [])
    for k in ('birth', 'dead'):
        if rec.get(k):
            fx.append(rec[k])
    pj.extend(rec.get('deathProj') or [])
    return fx, pj


def proj_names(T, key):
    out = []
    for k in (key, key + '_graphic', key + '_logic'):
        for f in PJ_FIELDS:
            out.extend((T.get(k) or {}).get(f) or [])
    return out


def main():
    argv = sys.argv[1:]
    cut = argv.index('--')
    plan_path, proj_path, tpl_path, enm = argv[0], argv[1], argv[2], argv[3:cut]
    fxb = argv[cut + 1:]
    B.TPL.update(B.load_templates(tpl_path))
    T = json.load(open(proj_path))
    want = set(roster())

    # 1. bindings
    recs = {}
    for p in enm:
        env = load.load(p)
        ab = next(o.read() for o in env.objects if o.type.name == 'AssetBundle')
        here = [k.rsplit('/', 1)[-1][:-7] for k, _ in ab.m_Container if k.endswith('.prefab')]
        for eid in here:
            if eid not in want:
                continue
            try:
                r = B.enemypack(env, eid)
            except Exception as e:
                print('enemy fail', eid, repr(e)[:160]); continue
            if r is not None:
                r['fxDoc'] = doc_of(eid)
                recs[eid] = r
    print('enemies bound', len(recs), 'of', len(want), 'missing', sorted(want - set(recs))[:12])

    # 2. where each effect prefab lives, and its root settings (sub-effects, back versions)
    where, meta = {}, {}
    for p in fxb:
        env = load.load(p)
        abs_ = [o.read() for o in env.objects if o.type.name == 'AssetBundle']
        if not abs_:
            continue
        found = False
        for k, _ in abs_[0].m_Container:
            if k.endswith('.prefab') and '/effects/' in k:
                n = k.rsplit('/', 1)[-1][:-7].lower()
                where.setdefault(n, p)
                found = True
        if found:
            for n, v in fxmeta.read(env).items():
                meta.setdefault(n, v)
    print('effect prefabs indexed', len(where))

    # 3. each document's effects: the bindings' names, their projectiles' effects, and what those spawn
    docs, used_pj, missing = {}, {}, set()
    for eid, r in sorted(recs.items()):
        fx, pj = names_in(r)
        for k in pj:
            if any(T.get(x) for x in (k, k + '_graphic', k + '_logic')):
                for x in (k, k + '_graphic', k + '_logic'):
                    if T.get(x):
                        used_pj[x] = T[x]
            fx += proj_names(T, k)
        todo, got = [n.lower() for n in fx if n], set()
        while todo:
            n = todo.pop()
            if n in got:
                continue
            got.add(n)
            if n not in where:
                missing.add(n)
                continue
            m = meta.get(n) or {}
            todo += [m['back']] if m.get('back') else []
            todo += list(m.get('sub') or [])
            if m.get('grid'):
                todo.append(m['grid'])
            todo += [x for x in m.get('gridp') or [] if isinstance(x, str) and x]
        docs.setdefault(doc_of(eid), set()).update(x for x in got if x in where)
    docs = {k: sorted(v) for k, v in docs.items() if v}
    bundles = sorted({where[n] for v in docs.values() for n in v})
    json.dump({'docs': docs, 'bundles': bundles}, open(plan_path, 'w'), indent=0)
    print('docs', len(docs), 'effects', sum(len(v) for v in docs.values()), 'bundles', len(bundles))
    print('not found', len(missing), sorted(missing)[:40])

    # 4. install the bindings and the projectiles
    bp = os.path.join(DST, '_bindings.json')
    doc = json.load(open(bp))
    doc['enemies'] = recs
    json.dump(doc, open(bp, 'w'), separators=(',', ':'), sort_keys=True)
    pp = os.path.join(DST, '_proj.json')
    pd = json.load(open(pp))
    for k, v in used_pj.items():
        pd[k] = {kk: vv for kk, vv in v.items() if kk in ('main', 'hit', 'stop', 'rot', 'reached', 'tstart', 'mv', 'arc', 'sprite')}
    json.dump(pd, open(pp, 'w'), separators=(',', ':'), sort_keys=True)
    print('projectiles', len(used_pj))


if __name__ == '__main__':
    main()
