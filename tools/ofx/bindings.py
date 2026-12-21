"""Export the official effect bindings for operators into public/assets/ofx/_bindings.json.

Sources (all read from the game's own bundles, nothing hand-tuned):
  charpack/char_*.ab   battle prefab: Modes (Default, S1…) → abilities with their cast / hit / attach effects,
                       mode-switch buffs and talent buffs (overrideEffectKey = the effect the buff shows)
  chararts/char_*.ab   art prefab: the bones the mount points follow (MuzzlePoint, SpecialPoint0…n) per
                       front/back model, and the fixed HitPoint / HeadPoint offsets
  [uc]skills.ab        skill prefabs (skchr_*): cast effects and skill buffs

Output, per character id:
  { modes: { <mode>: { abilities: [ {name, anim, proj, cast:[C], hit:[C], attach:[C], target:[C]} ],
                       buffs: [[buffKey, effect]] } },
    talents: [[buffKey, effect]],
    passiveFx: [[buffKey, effect]]   [CUSTOM 2026-12-10] the standing looks a prefab's CommonAbilities keep on the unit
                                     whatever its mode (passive_fx; --passive <charpack/char_*.ab>… refreshes them)
    mounts: { front|back: { muzzle: bone, sp: [bone for MP_SPECIAL_0…], hit: [x,y], head: [x,y] } } }
  C = [dirType, [slot effects…], startEvent, endEvent, flags]   slots follow Direction UP, RIGHT, DOWN, LEFT
      flags: 1 oneshot, 2 onlyOnce, 4 useFourDirectionalFace
  skills: { skchr_*: { cast:[C], buffs:[[buffKey, effect]] } }

  inf (skills): the effects of its own buffs that last as long as the unit stays (lifeTimeType INFINITY: a deploy-time
           passive's — 星熊 S2 荆棘 hsguma_skill_02_buff, 琳琅诗怀雅 S2 swire2_skill_02_range); render/ofx keeps them on past
           the skill's clip window (bindings.py --inf <[uc]skills.ab> refreshes them)
  others (skills): effects its buffs put on OTHER units (buff_template_holder.ab: a buff template's CreateBuff… actions that
           pick units through an ability selector / in range — 刺玫 S2's thorn buff on the ally she protects)

  ARK_UNPACKER=… python3 tools/ofx/bindings.py <charpack dir> <chararts dir> <ucskills.ab> [buff_template_holder.ab]
"""
import sys, os, json, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import load

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'public', 'assets', 'ofx', '_bindings.json')


def comps(go):
    for c in go.m_Component:
        pp = getattr(c, 'component', c)
        try:
            yield pp.deref()
        except Exception:
            pass


def mbs(go):
    for r in comps(go):
        if r.type.name == 'MonoBehaviour':
            try:
                yield r.read_typetree()
            except Exception:
                pass


# a buff's duration key → the status the sim reports for it (sim content/generic.js STATUS_KEYS)
STATUS = {'stun': 'stun', 'cold': 'cold', 'sleep': 'sleep', 'fear': 'fear', 'sluggish': 'sluggish', 'root': 'bind', 'unmovable': 'bind'}


def target_buffs(t):
    """On-hit target buffs → [[buffKey, effect shown while it lasts, status it is reported as, effect played on the hit]]
    (the last: a blackboard 'effect' string — 水月's talent plays its hit effect so)."""
    out = []
    for b in t.get('_buffs') or []:
        if not isinstance(b, dict) or not b.get('buffKey'):
            continue
        bb = next((x.get('valueStr') for x in b.get('blackboard') or [] if isinstance(x, dict) and x.get('key') == 'effect' and x.get('valueStr')), '')
        dk = b.get('durationKey') or ''
        m = re.search(r'\[(\w+)\]$', b['buffKey'])
        st = STATUS.get(dk) or STATUS.get(m.group(1) if m else '') or (b['buffKey'] if b['buffKey'] in STATUS else '')
        out.append([b['buffKey'], lo(b.get('overrideEffectKey')), st, lo(bb)])
    return out


def lo(s):
    return (s or '').lower()


def casts(lst):
    out = []
    for c in lst if isinstance(lst, list) else []:
        if not isinstance(c, dict):
            continue
        fx = [lo(e) if isinstance(e, str) else '' for e in c.get('_effects', []) or []]
        while fx and not fx[-1]:
            fx.pop()
        if not any(fx):
            continue
        flags = (1 if c.get('_oneshot') else 0) | (2 if c.get('_onlyOnce') else 0) | (4 if c.get('_useFourDirectionalFace') else 0)
        out.append([int(c.get('_directionType', 0)), fx, int(c.get('_startEvent', 2)), int(c.get('_endEvent', 3)), flags])
    return out


def buffs(t):
    bl = t.get('_buffs', []) or []
    if not isinstance(bl, list):
        return []
    return [[b.get('buffKey', ''), lo(b.get('overrideEffectKey'))] for b in bl if isinstance(b, dict) and b.get('buffKey')]


def roots(env):
    tf = {o.path_id: o.read() for o in env.objects if o.type.name == 'Transform'}
    return tf, [t for t in tf.values() if not t.m_Father or not t.m_Father.path_id]


def kids(t):
    for ch in t.m_Children:
        try:
            yield ch.read()
        except Exception:
            pass


def walk(t, skip=()):
    """The subtree of `t`, depth first; children named in `skip` (with theirs) left out."""
    yield t
    for c in kids(t):
        if skip and c.m_GameObject.read().m_Name in skip:
            continue
        yield from walk(c, skip)


BUFF_LISTS = ('_passiveBuffs', '_extraBuffs', '_additiveActiveBuffs', '_unmanagedBuffsWhenToggleOn')


def overrides(t, keys):
    out = []
    for k in keys:
        v = t.get(k)
        for b in v if isinstance(v, list) else [v] if isinstance(v, dict) else []:
            if isinstance(b, dict) and b.get('overrideEffectKey'):
                out.append(lo(b['overrideEffectKey']))
    return out


def names(v):
    return [lo(x) for x in (v if isinstance(v, list) else [v]) if isinstance(x, str) and x]


def ability_scan(t, skip=()):
    """Abilities, buffs and other effects under a mode / skill subtree (children named in `skip` left out: an enemy
    mode's own Skills folder).
    → (abilities, buffs, extra) — extra: {aura: [effects running while the mode / skill does], begin: [played as it
    starts], play: [[playOnEvent, effect, stopOnEvent, stopOnAttackFinished, hitEffect]]}"""
    abil, bl = [], []
    extra = {'aura': [], 'begin': [], 'play': [], 'swap': {}}
    mode_tb = []
    for n in walk(t, skip):
        go = n.m_GameObject.read()
        a = None
        tb = []
        for tt in mbs(go):
            # buffs the attack puts on its targets as it hits (not on the owner): their effect shows on the target
            if '_clearBuffWhenChangeTarget' in tt:
                tb += target_buffs(tt)
                continue
            # a talent's on-hit buff (a chance to put it on what the mode's attacks hit: _probKey, _targetFamilyMask —
            # 深靛's 柔光缚目 indigo_t[unmovable] with its purple haze indigo_buff_01_start): on the target, not an aura
            on_hit = '_targetFamilyMask' in tt and '_probKey' in tt and isinstance(tt.get('_additiveActiveBuffs'), list)
            if on_hit:
                mode_tb += target_buffs({'_buffs': tt['_additiveActiveBuffs']})
            if '_animKey' in tt or '_castEffects' in tt or '_hitEffects' in tt:
                a = a or {'name': go.m_Name}
                if tt.get('_animKey'):
                    a['anim'] = tt['_animKey']
                if tt.get('_projectileKey'):
                    a['proj'] = tt['_projectileKey']
                # an ability that fires again within one attack: [extra rounds (`_additionalTimes`; a skill's `times`
                # blackboard may set it instead — 空弦 S3's 3), the gap between rounds (`_triggerDelta`, game s), each round
                # waits for the clip's next attack event (`_waitAttackEventForAllAttacks`: 风笛 S3's 3 strikes)]
                if '_additionalTimes' in tt:
                    a['rounds'] = [int(tt.get('_additionalTimes') or 0), round(float(tt.get('_triggerDelta') or 0), 3),
                                   int(tt.get('_waitAttackEventForAllAttacks') or 0)]
                # a second projectile fired with it (跃跃 S2's other glaive) / several
                more = ([tt['_additionalProjectile']] if tt.get('_additionalProjectile') else []) + \
                       [x for x in tt.get('_additionalProjectiles') or [] if isinstance(x, str) and x]
                if more:
                    a['proj2'] = list(dict.fromkeys(more))
                for k, kk in (('_castEffects', 'cast'), ('_hitEffects', 'hit'), ('_attachEffects', 'attach'), ('_castTargetEffects', 'target'),
                                ('_inputTargetEffects', 'input')):
                    v = casts(tt.get(k))
                    if v:
                        a.setdefault(kk, []).extend(v)
                # alternatives taken in turn, one per attack: hit groups, cast groups, clips with their own effects
                for k, kk in (('_hitGroups', 'hitGroups'), ('_castGroups', 'castGroups')):
                    gs = [casts(g.get('effects')) for g in tt.get(k) or [] if isinstance(g, dict)]
                    if any(gs):
                        a[kk] = gs
                rg = [{'anim': g.get('anim', ''), 'cast': casts(g.get('effectOptions')), 'hit': casts(g.get('hitEffectOptions'))}
                      for g in tt.get('_replaceGroup') or [] if isinstance(g, dict)]
                if any(g['cast'] or g['hit'] for g in rg):
                    a['replace'] = rg
            # [CUSTOM] (user report 2026-10-25) a drone's (funnel's) own effects: shown beside its owner while it is home
            # (_idleEffect, at its mount point), played as it leaves (_disappearEffect) and comes back (_appearEffect) —
            # 荒芜拉普兰德's wolf heads whitw2_token_0N
            if '_idleEffect' in tt and '_appearEffect' in tt:
                a = a or {'name': go.m_Name}
                for k, kk in (('_idleEffect', 'idle'), ('_appearEffect', 'appear'), ('_disappearEffect', 'disappear')):
                    v = names(tt.get(k))
                    if v:
                        a[kk] = v
                # [CUSTOM 2026-12-21] (owner: "audit kjera's kit … client side all effects … against the game's code") the
                # drone as a Back model shows it (_useIdleBackEffect: 耶拉 S2's Funnel_0 / _1 kjera_token_B_01 / _02 for
                # kjera_token_F_01 / _02)
                if tt.get('_useIdleBackEffect') == 1 and names(tt.get('_idleBackEffect')):
                    a['idleBack'] = names(tt.get('_idleBackEffect'))
            if tt.get('_buffs'):
                bl += buffs(tt)
            # an ability's own effects (an aura / range) and the effects of the buffs it keeps on its owner
            if '_passiveBuffs' in tt or '_extraBuffs' in tt or '_unmanagedBuffsWhenToggleOn' in tt or '_additiveActiveBuffs' in tt:
                # (an on-hit talent's _additiveActiveBuffs go on its targets: not the owner's)
                extra['aura'] += names(tt.get('_effects')) + overrides(tt, [k for k in BUFF_LISTS if not (on_hit and k == '_additiveActiveBuffs')])
            for k in ('_beginEffect', '_overrideStartEffect'):
                extra['begin'] += names(tt.get(k))
            # the mode's animation swaps (夕 S3: Attack → Skill_3_Attack): the clip each of its abilities' anim keys plays
            for pr in tt.get('_replaceAnimPairs') or []:
                if isinstance(pr, dict) and pr.get('fromAnimKey') and pr.get('toAnimKey'):
                    extra['swap'][pr['fromAnimKey']] = pr['toAnimKey']
            if '_playOnEvent' in tt and tt.get('_effect'):
                extra['play'].append([int(tt['_playOnEvent']), lo(tt['_effect']), int(tt.get('_stopOnEvent', 3)),
                                      int(tt.get('_stopOnAttackFinished', 0)), lo(tt.get('_hitEffect'))])
            # [CUSTOM 2026-12-19] (owner: "then wire up the 6 effects?") the same component's further effects
            # (_extraEventGroup: 煌 S3's huang_skill_03_start_02 on the same event as its _effect, huang_skill_03_range /
            # huang_skill_03_end on event 7) — each a `play` entry of its own, without a hit effect
            if '_playOnEvent' in tt:
                for g in tt.get('_extraEventGroup') or []:
                    if isinstance(g, dict) and g.get('effect'):
                        extra['play'].append([int(g.get('playOnEvent', 0)), lo(g['effect']), int(g.get('stopOnEvent', 3)),
                                              int(g.get('stopOnAttackFinished', 0)), ''])
        if a and tb:
            a['tbuffs'] = tb
        if a and len(a) > 1:
            abil.append(a)
    if mode_tb:
        for a in abil:
            a['tbuffs'] = a.get('tbuffs', []) + [b for b in mode_tb if b not in a.get('tbuffs', [])]
    for k in ('aura', 'begin'):
        extra[k] = list(dict.fromkeys(extra[k]))
    return abil, bl, extra


def projectile_refs(x):
    """Every projectile name in a typetree (strings starting `projectile`, and those inside serialized action JSON)."""
    out = set()
    if isinstance(x, str):
        if x.startswith('projectile'):
            out.add(x)
        elif 'projectile_' in x and x[:1] in '[{':
            out.update(re.findall(r'projectile_[A-Za-z0-9_\[\]#]+', x))
    elif isinstance(x, dict):
        for k, v in x.items():
            if not k.startswith('m_'):
                out |= projectile_refs(v)
    elif isinstance(x, list):
        for v in x:
            out |= projectile_refs(v)
    return out


def passive_fx(rs):
    """[CUSTOM 2026-12-10] (owner: "i think we are missing her aura when she isn't using skills") the effects of the buffs
    a prefab's CommonAbilities (anywhere under its root: 魔王's Others/Direction/CommonAbilities/ImmuneToEncourage) keep on
    the unit — passive abilities outside the modes and the talents, attached on deployment for as long as it stays, whatever
    its mode (魔王's cetsyr_buff_effect_2 → cetsyr_buff_range_01, her standing range look): [[buffKey, effect]]. The
    modes' and the Talents folder's buffs were read, this folder was not."""
    out = []
    for r in rs:
        for top in walk(r):
            if top.m_GameObject.read().m_Name != 'CommonAbilities':
                continue
            for n in walk(top):
                for tt in mbs(n.m_GameObject.read()):
                    # (a plain attacher: one choosing targets — 深靛's AddAmmo, _targetValidator — puts its buffs on them, not
                    # on her for good; a buff whose template does something holds while that says — 'empty' is a look alone)
                    if '_targetValidator' in tt:
                        continue
                    for bb in tt.get('_buffs') or [] if isinstance(tt.get('_buffs'), list) else []:
                        if isinstance(bb, dict) and bb.get('buffKey') and bb.get('overrideEffectKey') and bb.get('templateKey') == 'empty':
                            e = [bb['buffKey'], lo(bb['overrideEffectKey'])]
                            if e not in out:
                                out.append(e)
    return out


def charpack(path, only=None, env=None):
    """`only`: the root prefab to read (a summon's in a shared token pack: pkgrps/btl_pfb_tokens_*.ab)."""
    env = env or load.load(path)
    tf, rs = roots(env)
    if only:
        rs = [r for r in rs if r.m_GameObject.read().m_Name == only]
    res = {'modes': {}, 'talents': []}
    for r in rs:
        for tt in mbs(r.m_GameObject.read()):
            # the modes in the order a skill's / talent's mode index counts them (not the child order)
            if isinstance(tt.get('_modes'), list) and tt['_modes']:
                byid = {x.path_id: x for x in env.objects}
                order = []
                for pp in tt['_modes']:
                    try:
                        order.append(byid[pp['m_PathID']].read().m_GameObject.read().m_Name)
                    except Exception:
                        order.append(None)
                res['modeOrder'] = order
            if tt.get('_startEffect'):
                res['birth'] = lo(tt['_startEffect'])
            if tt.get('_deadEffect'):
                res['dead'] = lo(tt['_deadEffect'])
        # [CUSTOM] (user report 2026-10-23) a Talents / Trait folder may sit deeper, under another top folder (深巡's
        # Others/Direction/Talents): read those too
        tops = list(kids(r))
        tops += [n for t in tops if t.m_GameObject.read().m_Name not in ('Modes', 'Talents', 'Trait')
                 for n in walk(t) if n is not t and n.m_GameObject.read().m_Name in ('Talents', 'Trait')]
        for top in tops:
            name = top.m_GameObject.read().m_Name
            if name == 'Modes':
                res.setdefault('modeOrder', [m.m_GameObject.read().m_Name for m in kids(top)])
                for m in kids(top):
                    mname = m.m_GameObject.read().m_Name
                    # a mode whose abilities' sound signals carry its index (…attack.3: 安洁莉娜's S2 mode)
                    for tt in mbs(m.m_GameObject.read()):
                        if tt.get('_addIndexToSignalId'):
                            res.setdefault('sigIdx', {})[mname] = 1 + (1 if tt.get('_includeIndexZero') else 0)
                    abil, bl, ex = ability_scan(m)
                    res['modes'][mname] = {'abilities': abil, 'buffs': bl, **{k: v for k, v in ex.items() if v}}
            elif name in ('Talents', 'Trait'):
                if name == 'Trait':
                    ch = charge_scan(top)
                    if ch:
                        res['charge'] = ch
                for n in walk(top):
                    for tt in mbs(n.m_GameObject.read()):
                        res['talents'] += buffs(tt)
                        # [CUSTOM] (user report 2026-10-23) a talent's on-hit buff (_targetFamilyMask, _probKey): it goes on
                        # what the operator's attacks hit, and its effect shows on them while it lasts — [buffKey, effect]
                        # (深巡's 细胞活性抑制剂 udflow_t_1: the electric haze udflow_debuff_01 at the poisoned enemy's feet)
                        if '_targetFamilyMask' in tt and '_probKey' in tt and isinstance(tt.get('_additiveActiveBuffs'), list):
                            for bb in tt['_additiveActiveBuffs']:
                                if not isinstance(bb, dict) or not bb.get('buffKey'):
                                    continue
                                eff = lo(bb.get('overrideEffectKey')) or (TPL.get(bb.get('templateKey')) or ('',))[0]
                                if eff:
                                    res.setdefault('talentHitFx', []).append([bb['buffKey'], eff])
                        # the talents' buffs with an effect on their owner, and those their templates add (with conditions)
                        for bb in tt.get('_buffs') or [] if isinstance(tt.get('_buffs'), list) else []:
                            if not isinstance(bb, dict) or not bb.get('buffKey'):
                                continue
                            fx = res.setdefault('talentFx', [])
                            if bb.get('overrideEffectKey'):
                                fx.append([bb['buffKey'], lo(bb['overrideEffectKey']), None])
                            fx += owner_buffs_of(bb.get('templateKey'))
                            fx += [x for x in source_buffs_of(bb.get('templateKey')) if x not in fx]
                        # a talent that switches the operator's base mode (水月's T1: its attack carries the talent)
                        if isinstance(tt.get('_defaultModeIndex'), int) and tt['_defaultModeIndex'] >= 0 and 'baseMode' not in res:
                            res['baseMode'] = tt['_defaultModeIndex']
    # a 回环射手's trait: the skin (its art's _spineSkins key) that shows the weapon in hand while no throw is out
    for r in rs:
        for n in walk(r):
            for tt in mbs(n.m_GameObject.read()):
                if tt.get('_skinKey') and '_activeBuffsWhenProjectileComeback' in tt:
                    res['heldSkinKey'] = tt['_skinKey']
    res['talents'] = [b for b in res['talents'] if b[1]] or res['talents'][:0]
    pf = passive_fx(rs)
    if pf:
        res['passiveFx'] = pf
    # [CUSTOM] (user report 2026-10-23) every projectile the prefab names anywhere (_projectileKey, _burstProjectiles,
    # _extraProjectileKeys, a buff blackboard's `projectile` …): the client fires a projectile found by the skill's name
    # (projectile_chr_<key>_s<n>) only when it is one of these — 深巡's projectile_chr_udflow_s2 is named nowhere, so her
    # S2 (a spine drawn by its cast effect) fires none
    refs = set()
    for r in rs:
        for n in walk(r):
            for tt in mbs(n.m_GameObject.read()):
                refs.update(projectile_refs(tt))
    res['projRefs'] = sorted(refs)
    order = res.get('modeOrder') or []
    if 'baseMode' in res:
        res['baseMode'] = order[res['baseMode']] if res['baseMode'] < len(order) else None
        if not res['baseMode']:
            del res['baseMode']
    return res


def charge_scan(top):
    """A 秘术师 trait's chargeable attack (Trait/<group>: AbilityChargeableGroup + MultiChargeUberEffectEmitter, its
    ChargeRangedAttack children ChargeAttack<Mode>, each with its own MultiChargeUberEffectEmitter) →
    { max, orbs: [C per charge index — the group's _chargeEffectGroups: the effect each stored energy shows, held until
      the energies are fired], acts: { <Mode>: { anim, mp: [MountPointType per energy fired: _mountPointForProjectiles],
      cast: [C per charge index — the charge action's own _chargeEffectGroups], pre } } } or None.
    (ChargeAttackDefault / ChargeAttackS1 … → acts 'Default' / 'S1' …; C as casts())."""
    res = None
    for n in walk(top):
        go = n.m_GameObject.read()
        for tt in mbs(go):
            if '_chargeEffectGroups' not in tt:
                continue
            groups = [casts(g.get('effects')) for g in tt.get('_chargeEffectGroups') or [] if isinstance(g, dict)]
            name = go.m_Name
            group = any(isinstance(t2.get('_abilities'), list) for t2 in mbs(go))
            if not group:
                act = {'cast': groups}
                for t2 in mbs(go):
                    if '_maxChargeTimes' in t2:
                        act['anim'] = t2.get('_animKey') or ''
                        act['mp'] = [int(x) for x in t2.get('_mountPointForProjectiles') or []]
                        act['pre'] = float(t2.get('_preDelay') or 0)
                res = res or {'acts': {}}
                res['acts'][re.sub(r'^(Ex)?ChargeAttack', '', name) or 'Default'] = act
            else:
                res = res or {'acts': {}}
                res['orbs'] = groups
                for t2 in mbs(go):
                    if isinstance(t2.get('_maxChargeTimes'), int):
                        res['max'] = t2['_maxChargeTimes']
    return res


def switch_mode(r):
    """The mode indices (into the owner's _modes) a skill switches its owner to: its switch-mode buffs' blackboard
    'mode' and its _modeIndex, in prefab order ([] when none is stated)."""
    out = []
    for n in walk(r):
        for tt in mbs(n.m_GameObject.read()):
            # (a buff handed to other units — 麦哲伦's / 铁卫's tokens — switches their modes, not the owner's)
            for b in [] if '_targetValidator' in tt else tt.get('_buffs') or []:
                if isinstance(b, dict) and 'switch_mode' in (b.get('templateKey') or '') + (b.get('buffKey') or ''):
                    for x in b.get('blackboard') or []:
                        if isinstance(x, dict) and x.get('key') == 'mode':
                            out.append(int(x.get('value') or 0))
            if isinstance(tt.get('_modeIndex'), int) and tt['_modeIndex'] >= 0:
                out.append(tt['_modeIndex'])
    return list(dict.fromkeys(out))


def chararts(path):
    """Mount points per model side. The art's own table (the skin's _front / _back: muzzlaTransform, specialPoint0…15,
    hitTransform, headTransform) says which object is which point; each point's BoneFollower names its bone. Arts
    without that table: by object name (MuzzlePoint, SpecialPointN …)."""
    env = load.load(path)
    tf, rs = roots(env)
    byid = {o.path_id: o for o in env.objects}
    out = {}

    def follower(pid):
        """(bone or None, local [x, y]) of the point object a table entry references."""
        o = byid.get(pid)
        if o is None:
            return None, None
        try:
            t = o.read()
            if o.type.name != 'Transform':
                t = t.m_GameObject.read().m_Transform.read()
            go = t.m_GameObject.read()
        except Exception:
            return None, None
        bone = next((tt['boneName'] for tt in mbs(go) if tt.get('boneName')), None)
        p = t.m_LocalPosition
        return bone, [round(p.x, 3), round(p.y, 3)]

    for o in env.objects:
        if o.type.name != 'MonoBehaviour':
            continue
        try:
            tt = o.read_typetree()
        except Exception:
            continue
        for key, side in (('_front', 'front'), ('_back', 'back')):
            m = tt.get(key)
            if not isinstance(m, dict) or 'specialPoint0' not in m or side in out:
                continue
            d = {}
            pid = lambda k: (m.get(k) or {}).get('m_PathID') or 0
            if pid('muzzlaTransform'):
                bone, _ = follower(pid('muzzlaTransform'))
                if bone:
                    d['muzzle'] = bone
            sp = [follower(pid('specialPoint%d' % i))[0] if pid('specialPoint%d' % i) else None for i in range(16)]
            while sp and sp[-1] is None:
                sp.pop()
            if sp:
                d['sp'] = sp
            for k, kk in (('hitTransform', 'hit'), ('headTransform', 'head')):
                if pid(k):
                    _, xy = follower(pid(k))
                    if xy:
                        d[kk] = xy
            out[side] = d
    table, out = out, {}
    for r in rs:
        rgo = r.m_GameObject.read().m_Name
        if rgo.startswith('build_'):
            continue
        for n in walk(r):
            go = n.m_GameObject.read()
            if go.m_Name not in ('Front', 'Back', 'Spine'):
                continue
            side = {'Front': 'front', 'Back': 'back', 'Spine': 'front'}[go.m_Name]
            if side in out:
                continue
            d = {'sp': []}
            for ch in kids(n):
                cgo = ch.m_GameObject.read()
                bone = None
                for tt in mbs(cgo):
                    if 'boneName' in tt:
                        bone = tt['boneName']
                m = re.match(r'Special(?:Point)?_?(\d+)$', cgo.m_Name, re.I)
                if cgo.m_Name.lower() in ('muzzlepoint', 'muzzle_point', 'muzzle') and bone:
                    d['muzzle'] = bone
                elif m and bone:
                    i = int(m.group(1))
                    while len(d['sp']) <= i:
                        d['sp'].append(None)
                    d['sp'][i] = bone
            # Hit/Head points are siblings (children of the face switcher)
            par = n.m_Father.read() if n.m_Father and n.m_Father.path_id else None
            for ch in kids(par) if par else []:
                cn = ch.m_GameObject.read().m_Name
                if cn in ('HitPoint', 'HeadPoint'):
                    p = ch.m_LocalPosition
                    d['hit' if cn == 'HitPoint' else 'head'] = [round(p.x, 3), round(p.y, 3)]
            if not d['sp']:
                del d['sp']
            out[side] = d
    # the table first; a point it leaves empty from the object names (蜜蜡's head point is only named)
    for side, d in table.items():
        n = out.get(side) or {}
        if 'muzzle' not in d and n.get('muzzle'):
            d['muzzle'] = n['muzzle']
        sp, ns = list(d.get('sp') or []), n.get('sp') or []
        while len(sp) < len(ns):
            sp.append(None)
        sp = [x or (ns[i] if i < len(ns) else None) for i, x in enumerate(sp)]
        if sp:
            d['sp'] = sp
        for k in ('hit', 'head'):
            if k not in d and k in n:
                d[k] = n[k]
    for side, d in out.items():
        table.setdefault(side, d)
    # the skins the art switches by key (skinKey → spine skin names)
    for o in env.objects:
        if o.type.name != 'MonoBehaviour':
            continue
        try:
            tt = o.read_typetree()
        except Exception:
            continue
        sk = {x['skinKey']: x.get('skinPaths') or [] for x in tt.get('_spineSkins') or [] if isinstance(x, dict) and x.get('skinKey')}
        if sk:
            table['_skins'] = sk
            break
    return table


TPL = {}


def load_templates(path):
    """buff_template_holder.ab → {templateKey: (effectKey, [action node, …])}"""
    env = load.load(path)
    mb = next(o for o in env.objects if o.type.name == 'MonoBehaviour').read_typetree()
    out = {}
    for t in mb.get('_templates') or []:
        nodes = []
        for it in (t.get('eventToActions') or {}).get('_items') or []:
            try:
                nodes += [n for n in json.loads(it['value']['SerializedState'] or '[]') or [] if isinstance(n, dict)]
            except Exception:
                pass
        out[t['templateKey']] = (lo(t.get('effectKey')), nodes)
    return out


def others_of(tkey, depth=0, seen=None):
    """Effects a buff (by template) puts on other units, following the buffs it gives its own owner."""
    seen = seen if seen is not None else set()
    if depth > 4 or tkey in seen or tkey not in TPL:
        return []
    seen.add(tkey)
    out = []
    for n in TPL[tkey][1]:
        ty = (n.get('$type') or '').split('+')[-1]
        b = n.get('_buff')
        if not ty.startswith('CreateBuff') or not isinstance(b, dict):
            continue
        other = bool(n.get('_abilityName')) or 'InRange' in ty or 'Selector' in ty or n.get('_targetType') not in (None, 'BUFF_OWNER')
        eff = lo(b.get('overrideEffectKey')) or (TPL.get(b.get('templateKey')) or ('',))[0]
        if other and eff:
            out.append(eff)
        elif not other:
            out += others_of(b.get('templateKey'), depth + 1, seen)
    return list(dict.fromkeys(out))


def own_fx_of(tkey, depth=0, seen=None):
    """Effects a buff (by template) creates itself (CreateEffect: 余 S3's fire-wall source), following the buffs it gives
    its own owner."""
    seen = seen if seen is not None else set()
    if depth > 4 or tkey in seen or tkey not in TPL:
        return []
    seen.add(tkey)
    out = []
    for n in TPL[tkey][1]:
        ty = (n.get('$type') or '').split('+')[-1]
        if ty == 'CreateEffect' and n.get('_effectKey'):
            out.append(lo(n['_effectKey']))
        b = n.get('_buff')
        if ty.startswith('CreateBuff') and isinstance(b, dict) and not n.get('_abilityName') and n.get('_targetType') in (None, 'BUFF_OWNER'):
            out += own_fx_of(b.get('templateKey'), depth + 1, seen)
    return list(dict.fromkeys(out))


def owner_buffs_of(tkey, depth=0, seen=None):
    """Buffs a buff (by template) gives its own owner that show an effect → [[buffKey, effect, cond]]; cond 'max': only
    once a stack-count check before it passes at the talent's max_stack_cnt (夕's 化境: dusk_t_1[atk] shows
    dusk_buff_03_start from the first stack, dusk_t_1[effect] dusk_buff_03_start_02 — its trail — at the cap)."""
    seen = seen if seen is not None else set()
    if depth > 4 or tkey in seen or tkey not in TPL:
        return []
    seen.add(tkey)
    out, cond = [], None
    for n in TPL[tkey][1]:
        ty = (n.get('$type') or '').split('+')[-1]
        if ty == 'FilterByBuffStackCount':
            cond = 'max' if n.get('_stackCountKey') == 'max_stack_cnt' else ('n%d' % int(n.get('_stackCount') or 0))
            continue
        b = n.get('_buff')
        if not ty.startswith('CreateBuff') or not isinstance(b, dict) or n.get('_abilityName') or n.get('_targetType') not in (None, 'BUFF_OWNER'):
            continue
        eff = lo(b.get('overrideEffectKey')) or (TPL.get(b.get('templateKey')) or ('',))[0]
        if eff and b.get('buffKey'):
            out.append([b['buffKey'], eff, cond])
        out += owner_buffs_of(b.get('templateKey'), depth + 1, seen)
    return out


def source_buffs_of(tkey, depth=0, seen=None):
    """[CUSTOM 2026-12-04] (owner: "Not just server side, client vfx sfx timings" — the 浊心斯卡蒂 audit) Buffs a talent's
    buff (by template) creates on its SOURCE — the operator, when the buff sits on another unit — that show an effect,
    branches included (IfElse _succeedNodes / _failNodes) → [[buffKey, effect, None]]: 浊心斯卡蒂's skadi2_t_2 on the
    operators in her range makes skadi2_t_2[atk][2] on her when one is a 深海猎人, its effect skadi2_buff_01_eye."""
    seen = seen if seen is not None else set()
    if depth > 4 or tkey in seen or tkey not in TPL:
        return []
    seen.add(tkey)
    out = []

    def walk(nodes):
        for n in nodes or []:
            if not isinstance(n, dict):
                continue
            walk(n.get('_succeedNodes'))
            walk(n.get('_failNodes'))
            b = n.get('_buff')
            ty = (n.get('$type') or '').split('+')[-1]
            if ty.startswith('CreateBuff') and isinstance(b, dict) and n.get('_buffOwner') == 'BUFF_SOURCE':
                eff = lo(b.get('overrideEffectKey'))
                if eff and b.get('buffKey'):
                    out.append([b['buffKey'], eff, None])
    walk(TPL[tkey][1])
    return out


CNT_NOT = {'EQUALS': 'NE', 'NE': 'EQUALS', 'GE': 'LT', 'LT': 'GE', 'GT': 'LE', 'LE': 'GT'}


def stock_fx(tkey):
    """Effects a skill's buff (by template) shows by the skill's stored charges (CompareCharSkillAvailableCnt branches of
    its IfElse nodes — 灵知 S2 零度爆发) → {'cast': [[conds, effect]], 'held': [[conds, effect]]}; conds = [[cmp, n]…],
    all must hold (cmp EQUALS / NE / GE / LT / GT / LE, the fail branch negated). `cast`: a CreateEffect (played once
    when the buff acts: gnosis_s_2_enhance_judge's range_02 with 2 stored, else range_01); `held`: a CreateBuff whose
    buff shows an effect (overrideEffectKey) while it lasts (gnosis_s_2[eff_cond]: buff_01 with 1 stored, buff_02 with
    2 — the skill's cast finishes them, the condition buff re-creates them by the count)."""
    out = {'cast': [], 'held': []}
    if tkey not in TPL:
        return out

    def walk(nodes, conds):
        for n in nodes or []:
            if not isinstance(n, dict):
                continue
            ty = (n.get('$type') or '').split('+')[-1]
            # a comparison in the list itself gates the nodes after it (流明's GE 2 before her buff_02)
            if ty == 'CompareCharSkillAvailableCnt':
                conds = conds + [[n.get('_condType') or 'EQUALS', int(n.get('_count') or 0)]]
                continue
            c = n.get('_conditionNode') if isinstance(n.get('_conditionNode'), dict) else None
            if ty == 'IfElse' and c and (c.get('$type') or '').endswith('CompareCharSkillAvailableCnt'):
                cmp, k = c.get('_condType') or 'EQUALS', int(c.get('_count') or 0)
                walk(n.get('_succeedNodes'), conds + [[cmp, k]])
                walk(n.get('_failNodes'), conds + [[CNT_NOT.get(cmp, cmp), k]])
                continue
            if not conds:
                continue
            if ty == 'IfElse':
                walk(n.get('_succeedNodes'), conds); walk(n.get('_failNodes'), conds)
            elif ty == 'CreateEffect' and n.get('_effectKey'):
                out['cast'].append([conds, lo(n['_effectKey'])])
            elif ty.startswith('CreateBuff') and isinstance(n.get('_buff'), dict) and n['_buff'].get('overrideEffectKey'):
                out['held'].append([conds, lo(n['_buff']['overrideEffectKey'])])
    walk(TPL[tkey][1], [])
    return out


def skill_buff_templates(r):
    out = []
    for n in walk(r):
        for tt in mbs(n.m_GameObject.read()):
            for b in tt.get('_buffs') or []:
                if isinstance(b, dict) and b.get('templateKey'):
                    out.append(b['templateKey'])
    return out


def inf_fx(r):
    """[CUSTOM 2026-12-09] (owner: "Hoshiguma outfit s2, swire the elegant wit outfit s2 … play on deploy and disappear")
    the effects (overrideEffectKey) of the skill prefab's own buffs whose lifeTimeType is INFINITY (LifeType 2): on for as
    long as the unit stays — a passive's — not for a skill window (LIMITED, 1: 砾 / 斯卡蒂 / 宴's deployment passives)."""
    out = []
    for n in walk(r):
        for tt in mbs(n.m_GameObject.read()):
            bl = tt.get('_buffs')
            if not isinstance(bl, list):
                continue
            for b in bl:
                if isinstance(b, dict) and b.get('lifeTimeType') == 2 and b.get('overrideEffectKey'):
                    e = lo(b['overrideEffectKey'])
                    if e not in out:
                        out.append(e)
    return out


def over_fx(r):
    """[CUSTOM 2026-12-21] (owner: "audit operator \"horn\"'s everything") the effects (overrideEffectKey) of the skill
    prefab's buffs that its buff holder starts at ON_OVERLOAD (event 8, AbilityStandard/Event): 号角 S3's
    horn_s_3[overload_start] horn_skill_03_buff_02_02, S2's horn_s_2[overload_effect] — on from the skill's 过载 to its end,
    not with the whole skill."""
    out = []
    for n in walk(r):
        for tt in mbs(n.m_GameObject.read()):
            # (the buff holder's `_startEvent`, or an action component's `_runActionOnEvent` — 洛洛 S2's rockr_s_2[overload])
            if 8 not in (tt.get('_startEvent'), tt.get('_runActionOnEvent')) or not isinstance(tt.get('_buffs'), list):
                continue
            for b in tt['_buffs']:
                if isinstance(b, dict) and b.get('overrideEffectKey'):
                    e = lo(b['overrideEffectKey'])
                    if e not in out:
                        out.append(e)
    return out


def ucskills(path):
    env = load.load(path)
    tf, rs = roots(env)
    out = {}
    for r in rs:
        name = r.m_GameObject.read().m_Name
        if not name.startswith(('skchr_', 'skcom_')):   # skcom_*: the common skills (冲锋号令, 攻击力强化 …)
            continue
        abil, bl, ex = ability_scan(r)
        cast = [c for a in abil for c in a.get('cast', [])]
        d = {k: v for k, v in ex.items() if v}
        d['modes'] = switch_mode(r)   # always present: [] = the skill states no mode
        made = list(dict.fromkeys(e for k in skill_buff_templates(r) for e in own_fx_of(k)))
        if made:
            d['made'] = made
        st = {'cast': [], 'held': []}
        for k in dict.fromkeys(skill_buff_templates(r)):
            s = stock_fx(k)
            st['cast'] += s['cast']; st['held'] += s['held']
        st = {k: v for k, v in st.items() if v}
        if st:
            d['stock'] = st
        oth = list(dict.fromkeys(e for k in skill_buff_templates(r) for e in others_of(k)))
        if oth:
            d['others'] = oth
        if cast:
            d['cast'] = cast
        bl = [b for b in bl if b[1]]
        if bl:
            d['buffs'] = bl
        inf = inf_fx(r)
        if inf:
            d['inf'] = inf
        over = over_fx(r)
        if over:
            d['over'] = over
        pas = [c for a in abil for c in a.get('attach', [])]
        if pas:
            d['attach'] = pas
        ab = [a for a in abil if a.get('hit') or a.get('input') or a.get('hitGroups') or a.get('castGroups') or a.get('replace') or a.get('proj') or a.get('tbuffs')]
        if ab:
            d['abilities'] = ab
        # the clips the skill plays itself (its abilities' `_animKey`, a skill clip set's beginAnim / loopAnim / endAnim):
        # none = the skill changes no attack clip of its own (雷蛇 S1 attacks as without it — tools/assets/skillclips.mjs)
        an = []
        def anim_strs(v, k=''):
            if isinstance(v, str):
                if v and re.search(r'anim(key)?$', k, re.I) and not re.search(r'end|idle', k, re.I) and v not in an:
                    an.append(v)
            elif isinstance(v, dict):
                for kk, x in v.items():
                    anim_strs(x, kk)
            elif isinstance(v, list):
                for x in v:
                    anim_strs(x, k)
        for n in walk(r):
            for tt in mbs(n.m_GameObject.read()):
                anim_strs({k: v for k, v in tt.items() if not k.startswith('m_')})
        d['anims'] = an
        refs = set()
        for n in walk(r):
            for tt in mbs(n.m_GameObject.read()):
                refs |= projectile_refs(tt)
        if refs:
            d['projRefs'] = sorted(refs)   # the projectiles the skill prefab names (see charpack projRefs)
        out[name] = d
    return out


def token(pack, tid, skinpack=None, skin=None):
    """A summon (token) in a shared pack (pkgrps/btl_pfb_tokens_*.ab): its abilities like an operator's, the effects its
    always-on abilities keep running (`aura`: 夕's 小自在 IdleEffect — token_dusk_buff_01_start at its feet, _02 at its eyes),
    and, for the art it wears (`skin`, a skinpack root: tools/assets picked 小自在's nian#12), that art's mount points
    and effect swaps (`fxSwap`: token_dusk_buff_02_start → …_nian#12)."""
    env = load.load(pack)
    d = charpack(pack, only=tid, env=env)
    # its effects' document (export.py 'doc:prefix'): token_10015_dusk_drgn → token_dusk
    d['fxDoc'] = 'token_' + tid.split('_')[2]
    tf, rs = roots(env)
    aura = []
    for r in rs:
        if r.m_GameObject.read().m_Name != tid:
            continue
        for n in walk(r):
            for tt in mbs(n.m_GameObject.read()):
                if '_passiveBuffs' in tt or '_extraBuffs' in tt or '_additiveActiveBuffs' in tt:
                    aura += names(tt.get('_effects')) + overrides(tt, BUFF_LISTS)
                # an always-on ability's own buffs with an effect (IdleEffect: token_dusk_common[effect] …)
                aura += overrides(tt, ('_buffs',))
    # [CUSTOM 2026-12-04] (owner: "Not just server side, client vfx sfx timings" — the 浊心斯卡蒂 audit) an effect one of
    # its modes keeps (斯卡蒂的海嗣: token_skadi2_buff_01_range in its Default mode only, its S1–S3 modes none) is that
    # mode's (modes[…].aura), not always-on
    held = {n for m in (d.get('modes') or {}).values() for n in (m.get('aura') or [])}
    # [CUSTOM 2026-12-08] (owner: "I think it has a standin explosion effect?") and the effect of a buff one of its modes
    # holds and another does not (香槟炸弹: token_gdtrap_passive[eff] token_swire2_buff_01_start in its M2 only — the mode
    # its skill switches to after duration_switch s): that mode's, not always-on
    ms = list((d.get('modes') or {}).values())
    for m in ms:
        for b in m.get('buffs') or []:
            if len(b) > 1 and b[1] and not all(any(x[0] == b[0] for x in (o.get('buffs') or [])) for o in ms):
                held.add(b[1])
    aura = [n for n in aura if n not in held]
    if aura:
        d['aura'] = list(dict.fromkeys(aura))
    # [CUSTOM 2026-12-09] (owner: "Ulpianus s3 still has a diamond token") a summon with no model of its own — its prefab's
    # Graphic holds an EmptyAnimator (乌尔比安's 锚点 token_10039_ulpia_block): the game draws it by its effects alone
    # (`aura`), so the client shows no placeholder for it (`noModel`)
    for r in rs:
        if r.m_GameObject.read().m_Name == tid and any(n.m_GameObject.read().m_Name == 'EmptyAnimator' for n in walk(r)):
            d['noModel'] = True
    # [CUSTOM 2026-12-09] and the effects its outfits swap (skinpack/<token id>.ab: one prefab <token id>_<outfit> per outfit
    # — skin_table charSkins[<char>@<outfit>].tokenSkinMap names token_10039_ulpia_block_epoque#48 for
    # char_4145_ulpia@epoque#48 — each with CharacterSkinHooker._replaceEffectPairs): `outfitFx[<outfit>]`, worn whenever
    # its summoner wears that outfit (a summon's view carries its summoner's outfit: server snapshot unitInfo)
    for root in [x for x in os.environ.get('OFX_AB', '').split(os.pathsep) if x]:
        sp = os.path.join(root, 'skinpack', tid + '.ab')
        if not os.path.exists(sp):
            continue
        for o in load.load(sp).objects:
            if o.type.name != 'MonoBehaviour':
                continue
            try:
                tt = o.read_typetree()
                go = o.read().m_GameObject.read().m_Name
            except Exception:
                continue
            if not go.startswith(tid + '_') or not tt.get('_replaceEffectPairs'):
                continue
            pairs = {lo(x['fromEffect']): lo(x['toEffect']) for x in tt['_replaceEffectPairs'] if x.get('fromEffect') and x.get('toEffect')}
            if pairs:
                d.setdefault('outfitFx', {})[go[len(tid) + 1:]] = pairs
        break
    if skinpack and skin:
        senv = load.load(skinpack)
        byid = {o.path_id: o for o in senv.objects}

        def bone_of(pid):
            o = byid.get(pid)
            try:
                t = o.read()
                go = (t if o.type.name == 'GameObject' else t.m_GameObject.read())
            except Exception:
                return None
            return next((tt['boneName'] for tt in mbs(go) if tt.get('boneName')), None)
        for o in senv.objects:
            if o.type.name != 'MonoBehaviour':
                continue
            try:
                tt = o.read_typetree()
                go = o.read().m_GameObject.read().m_Name
            except Exception:
                continue
            if go != skin:
                continue
            if tt.get('_replaceEffectPairs'):
                d['fxSwap'] = {lo(x['fromEffect']): lo(x['toEffect']) for x in tt['_replaceEffectPairs'] if x.get('fromEffect') and x.get('toEffect')}
            if '_specialPoint0' in tt:
                sp = []
                for i in range(16):
                    pp = (tt.get('_specialPoint%d' % i) or {}).get('m_PathID') or 0
                    sp.append(bone_of(pp) if pp else None)
                while sp and sp[-1] is None:
                    sp.pop()
                m = {}
                mz = (tt.get('_muzzleTransform') or {}).get('m_PathID') or 0
                if mz and bone_of(mz):
                    m['muzzle'] = bone_of(mz)
                if sp:
                    m['sp'] = sp
                d['mounts'] = {'front': m}
    # its default art: the point table on the prefab itself (小自在's Graphic: Special_0 follows F_Head_a2)
    if 'mounts' not in d:
        byid = {o.path_id: o for o in env.objects}

        def bone_at(pid):
            try:
                o = byid[pid]
                t = o.read()
                go = t if o.type.name == 'GameObject' else t.m_GameObject.read()
                return next((tt['boneName'] for tt in mbs(go) if tt.get('boneName')), None)
            except Exception:
                return None
        for r in rs:
            if r.m_GameObject.read().m_Name != tid:
                continue
            for n in walk(r):
                for tt in mbs(n.m_GameObject.read()):
                    if '_specialPoint0' not in tt or 'mounts' in d:
                        continue
                    sp = [bone_at((tt.get('_specialPoint%d' % i) or {}).get('m_PathID') or 0) for i in range(16)]
                    while sp and sp[-1] is None:
                        sp.pop()
                    if sp:
                        d['mounts'] = {'front': {'sp': sp}}
    return d


# [CUSTOM] (user request 2026-10-23) enemies: the battle prefabs of battle/enm_pfb_*.ab (dyn/battle/prefabs/enemies/<id>)
ENEMY_SKILLS = ('Skills', 'Skill', 'SKills')
ENEMY_TALENTS = ('Talents', 'Talent', 'Passive', 'PassiveEffect')
ENEMY_COMMON = ('CommonAbilities', 'CommonAbility', 'GeneralAbility', 'Abilities', 'Common', 'RangeDamageAbility')
ENEMY_SKIP = ('Graphic', 'Shadow', 'ColliderHolder', 'Effects', 'Others', 'EmptyAnimator', 'SleepImmune')


def death_projectiles(tt):
    """The projectiles a buff list fires when its owner is killed (template projectile_on_killed, blackboard
    `projectile`: 高能源石虫's blast projectile_bslime)."""
    out = []
    for b in tt.get('_buffs') or [] if isinstance(tt.get('_buffs'), list) else []:
        if not isinstance(b, dict) or 'killed' not in (b.get('templateKey') or ''):
            continue
        for x in b.get('blackboard') or []:
            if isinstance(x, dict) and x.get('key') == 'projectile' and x.get('valueStr'):
                out.append(x['valueStr'])
    return out


def enemypack(env, eid):
    """An enemy's battle prefab, read like an operator's (charpack): its modes (a Modes folder, or the mode objects its
    _modes names directly under the root: Default / Mode) with their abilities' cast / hit effects and projectiles —
    a mode's own Skills folder apart, under `skills` — its talents' effects and the projectiles fired at its death
    (`deathProj`), its common abilities, its birth / death effects (`birth` / `dead`: the root's _startEffect /
    _deadEffect) and the bones its muzzle / special points follow (`mounts`)."""
    tf, rs = roots(env)
    root = next((r for r in rs if r.m_GameObject.read().m_Name == eid), None)
    if root is None:
        return None
    byid = {o.path_id: o for o in env.objects}
    res = {'modes': {}, 'talents': []}
    order = []
    for tt in mbs(root.m_GameObject.read()):
        if isinstance(tt.get('_modes'), list) and tt['_modes']:
            for pp in tt['_modes']:
                try:
                    order.append(byid[pp['m_PathID']].read().m_GameObject.read().m_Name)
                except Exception:
                    order.append(None)
        if tt.get('_startEffect'):
            res['birth'] = lo(tt['_startEffect'])
        if tt.get('_deadEffect'):
            res['dead'] = lo(tt['_deadEffect'])
        # [CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") the effects it always wears (the root's
        # _basicEffects: the 岁 mirrors' enemy_msfyin_idle_01 …) — looped on it like a talent's aura (render _always)
        if isinstance(tt.get('_basicEffects'), list) and tt['_basicEffects']:
            res['aura'] = list(dict.fromkeys(res.get('aura', []) + [lo(x) for x in tt['_basicEffects'] if x]))
    skills, common, dproj = {}, [], []

    def scan_mode(m, mname):
        abil, bl, ex = ability_scan(m, ENEMY_SKILLS)
        res['modes'][mname] = {'abilities': abil, 'buffs': bl, **{k: v for k, v in ex.items() if v}}
        # [CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") the mode's Skills folder at any depth — “自在”'s
        # lie under its body (Modes/Default/Body/Skills: CrossAttack, ShieldBurst, CrossAttackMark), not under the mode
        for c in walk(m):
            if c is not m and c.m_GameObject.read().m_Name in ENEMY_SKILLS:
                scan_skills(c)

    def scan_skills(folder):
        for s in kids(folder):
            sname = s.m_GameObject.read().m_Name
            abil, bl, ex = ability_scan(s)
            d = {k: v for k, v in ex.items() if v}
            if abil:
                d['abilities'] = abil
            bl = [b for b in bl if b[1]]
            if bl:
                d['buffs'] = bl
            if d:
                skills.setdefault(sname, d)

    for top in kids(root):
        name = top.m_GameObject.read().m_Name
        if name in ENEMY_SKIP:
            continue
        # a folder of modes: Modes, or one whose children are the modes _modes names (暴鸰's Mode → Default / S1) — never
        # the talents' ([CUSTOM 2026-12-18]: “自在”'s Talents/Reborn shares its name with its Reborn mode, and read as a mode
        # it overwrote that mode's attack)
        if name == 'Modes' or (name not in order and name not in ENEMY_TALENTS + ENEMY_COMMON + ENEMY_SKILLS
                                and any(c.m_GameObject.read().m_Name in order for c in kids(top))):
            for m in kids(top):
                scan_mode(m, m.m_GameObject.read().m_Name)
        elif name in ENEMY_SKILLS:
            scan_skills(top)
        elif name in ENEMY_TALENTS:
            for n in walk(top):
                # [CUSTOM 2026-12-21] (owner: "for the always on effects, investiage the game's prefab for a rule on if an
                # always on effect is silenceable" — "defender-4's defence buff aura is definitely silenceable") a talent the
                # game silences (its talent component's _isSilenceable: 御4's DefUp, 寒霜's atkSpeedDown, 护障's magdef_add —
                # not 深溟巢涌者's AOE nor 愧悔魂灵圣杯's takeDmg, whose component has no such field) — its effects (`auraSil`)
                # are off while the enemy is silenced (render ofx/battle.js _always)
                own = list(mbs(n.m_GameObject.read()))
                if any(t.get('_isSilenceable') == 1 for t in own):
                    sil = [lo(x) for t in own for x in (t.get('_effects') or []) if isinstance(x, str) and x]
                    if sil:
                        res['auraSil'] = list(dict.fromkeys(res.get('auraSil', []) + sil))
                for tt in own:
                    res['talents'] += buffs(tt)
                    dproj += death_projectiles(tt)
                    for bb in tt.get('_buffs') or [] if isinstance(tt.get('_buffs'), list) else []:
                        if not isinstance(bb, dict) or not bb.get('buffKey'):
                            continue
                        fx = res.setdefault('talentFx', [])
                        if bb.get('overrideEffectKey'):
                            fx.append([bb['buffKey'], lo(bb['overrideEffectKey']), None])
                        fx += owner_buffs_of(bb.get('templateKey'))
            abil, _, ex = ability_scan(top)
            if abil:
                res['talentAbilities'] = abil
            if ex.get('aura'):
                res['aura'] = list(dict.fromkeys(res.get('aura', []) + ex['aura']))
        elif name in ENEMY_COMMON:
            abil, _, ex = ability_scan(top)
            common += abil
            # [CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") the effects its common abilities' buffs wear
            # where they are put (扎罗's FearAura: enemy_wlfmster_fear → enemy_wlfmster_B_buff_02_02 on the units in it) —
            # talent pairs, shown while the sim reports that buff (render talent() / _talentHit)
            for n in walk(top):
                for tt in mbs(n.m_GameObject.read()):
                    for bb in tt.get('_buffs') or [] if isinstance(tt.get('_buffs'), list) else []:
                        if isinstance(bb, dict) and bb.get('buffKey') and bb.get('overrideEffectKey'):
                            res.setdefault('talentFx', []).append([bb['buffKey'], lo(bb['overrideEffectKey']), None])
        elif name in order or name in ('Default', 'Mode'):
            scan_mode(top, name)
    if not order:
        order = list(res['modes'])
    res['modeOrder'] = order
    # the mode it starts in (its _modes' first) is its base mode when it is not called Default (a lone 'Mode')
    if order and order[0] and order[0] != 'Default' and order[0] in res['modes']:
        res['baseMode'] = order[0]
    if skills:
        res['skills'] = skills
    if common:
        res['common'] = common
    if dproj:
        res['deathProj'] = list(dict.fromkeys(dproj))
    res['talents'] = [b for b in res['talents'] if b[1]]
    if not res.get('talentFx'):
        res.pop('talentFx', None)
    # mount points: the bones its Graphic's muzzle / special point objects follow (BoneFollower boneName)
    def bone_at(pid):
        try:
            o = byid[pid]
            t = o.read()
            go = t if o.type.name == 'GameObject' else t.m_GameObject.read()
            return next((tt['boneName'] for tt in mbs(go) if tt.get('boneName')), None)
        except Exception:
            return None
    for top in kids(root):
        if top.m_GameObject.read().m_Name != 'Graphic':
            continue
        for tt in mbs(top.m_GameObject.read()):
            m = {}
            mz = (tt.get('_muzzleTransform') or {}).get('m_PathID') or 0
            if mz and bone_at(mz):
                m['muzzle'] = bone_at(mz)
            sp = [bone_at((tt.get('_specialPoint%d' % i) or {}).get('m_PathID') or 0) if (tt.get('_specialPoint%d' % i) or {}).get('m_PathID') else None for i in range(16)]
            while sp and sp[-1] is None:
                sp.pop()
            if sp:
                m['sp'] = sp
            if m:
                res['mounts'] = {'front': m}
    return res


if __name__ == '__main__' and len(sys.argv) > 1 and sys.argv[1] == '--token':
    # bindings.py --token <pkgrps pack> <token id> [<skinpack> <skin root>] [buff_template_holder.ab]
    a = sys.argv[2:]
    if len(a) > 4:
        TPL.update(load_templates(a[4]))
    doc = json.load(open(OUT))
    doc['chars'][a[1]] = token(a[0], a[1], a[2] if len(a) > 2 else None, a[3] if len(a) > 3 else None)
    json.dump(doc, open(OUT, 'w'), separators=(',', ':'), sort_keys=True)
    print(a[1], json.dumps(doc['chars'][a[1]])[:1500])
    sys.exit(0)

if __name__ == '__main__' and len(sys.argv) > 1 and sys.argv[1] == '--refresh':
    # bindings.py --refresh <buff_template_holder.ab> <charpack/char_*.ab>…: re-read those characters' battle prefabs
    # (modes, talents, charge …; the buff templates for the talents' effects), keeping what comes from their art
    # (mounts, heldSkin); characters not bound yet are skipped
    TPL.update(load_templates(sys.argv[2]))
    doc = json.load(open(OUT))
    for p in sys.argv[3:]:
        cid = os.path.basename(p)[:-3]
        if cid not in doc['chars']:
            continue
        try:
            d = charpack(p)
        except Exception as e:
            print('charpack fail', cid, repr(e)[:120]); continue
        old = doc['chars'][cid]
        for k in ('mounts', 'heldSkin'):
            if k in old:
                d[k] = old[k]
        if d != old:
            print('changed', cid)
        doc['chars'][cid] = d
    json.dump(doc, open(OUT, 'w'), separators=(',', ':'), sort_keys=True)
    sys.exit(0)

if __name__ == '__main__' and len(sys.argv) > 1 and sys.argv[1] == '--skillrefs':
    # bindings.py --skillrefs <[uc]skills.ab>: (re)set each installed skill's projRefs from its prefab
    doc = json.load(open(OUT))
    fresh = ucskills(sys.argv[2])
    n = 0
    for k, v in doc['skills'].items():
        r = (fresh.get(k) or {}).get('projRefs')
        if r:
            v['projRefs'] = r; n += 1
        else:
            v.pop('projRefs', None)
    json.dump(doc, open(OUT, 'w'), separators=(',', ':'), sort_keys=True)
    print('skills with projectile refs', n)
    sys.exit(0)

def enemy_points(env, eid):
    """[CUSTOM] (owner's report 2026-11-02: the status marks of enemies sat on their bodies) an enemy prefab's HitPoint /
    HeadPoint (the points HIT_POINT / HEAD_POINT effects spawn at): their local [x, y] under the model and `gs`, the
    scale of the Graphic chain above them (0.27 for most) — or None."""
    tf, rs = roots(env)
    root = next((r for r in rs if r.m_GameObject.read().m_Name == eid), None)
    if root is None:
        return None
    out = {}

    def walk(t, sc):
        go = t.m_GameObject.read()
        if go.m_Name in ('HitPoint', 'HeadPoint') and go.m_Name not in out:
            p = t.m_LocalPosition
            out[go.m_Name] = ([round(p.x, 3), round(p.y, 3)], sc)
        ls = t.m_LocalScale
        for c in t.m_Children:
            walk(c.read(), sc * ls.y)

    for top in kids(root):
        if top.m_GameObject.read().m_Name == 'Graphic':
            walk(top, 1.0)
    if not out:
        return None
    res = {}
    if 'HitPoint' in out:
        res['hit'] = out['HitPoint'][0]
    if 'HeadPoint' in out:
        res['head'] = out['HeadPoint'][0]
    res['gs'] = round((out.get('HeadPoint') or out.get('HitPoint'))[1], 4)
    return res


if __name__ == '__main__' and len(sys.argv) > 1 and sys.argv[1] == '--points':
    # bindings.py --points <enm_pfb_*.ab>… (newest copy last): each bound enemy's HitPoint / HeadPoint (enemy_points)
    # into its mounts.front
    doc = json.load(open(OUT))
    found = {}
    for p in sys.argv[2:]:
        env = load.load(p)
        tf, rs = roots(env)
        names = {r.m_GameObject.read().m_Name for r in rs}
        for eid in doc.get('enemies', {}):
            if eid in names:
                pt = enemy_points(env, eid)
                if pt:
                    found[eid] = pt
    for eid, pt in found.items():
        m = doc['enemies'][eid].setdefault('mounts', {}).setdefault('front', {})
        m.update(pt)
    json.dump(doc, open(OUT, 'w'), separators=(',', ':'), sort_keys=True)
    print('enemies with points', len(found), 'of', len(doc.get('enemies', {})))
    sys.exit(0)

if __name__ == '__main__' and len(sys.argv) > 1 and sys.argv[1] == '--inf':
    # bindings.py --inf <[uc]skills.ab>: (re)set each installed skill's `inf` (inf_fx)
    doc = json.load(open(OUT))
    fresh = ucskills(sys.argv[2])
    for k, v in doc['skills'].items():
        s = (fresh.get(k) or {}).get('inf')
        if s:
            v['inf'] = s; print(k, json.dumps(s))
        else:
            v.pop('inf', None)
    json.dump(doc, open(OUT, 'w'), separators=(',', ':'), sort_keys=True)
    sys.exit(0)

if __name__ == '__main__' and len(sys.argv) > 1 and sys.argv[1] == '--over':
    # [CUSTOM 2026-12-21] bindings.py --over <[uc]skills.ab>: (re)set each installed skill's `over` (over_fx: its 过载 effects)
    doc = json.load(open(OUT))
    fresh = ucskills(sys.argv[2])
    for k, v in doc['skills'].items():
        s = (fresh.get(k) or {}).get('over')
        if s:
            v['over'] = s; print(k, json.dumps(s))
        else:
            v.pop('over', None)
    json.dump(doc, open(OUT, 'w'), separators=(',', ':'), sort_keys=True)
    sys.exit(0)

if __name__ == '__main__' and len(sys.argv) > 1 and sys.argv[1] == '--play':
    # [CUSTOM 2026-12-19] bindings.py --play <[uc]skills.ab>: (re)set each installed skill's `play` (its play-on-event
    # effects, with their _extraEventGroup ones)
    doc = json.load(open(OUT))
    fresh = ucskills(sys.argv[2])
    for k, v in doc['skills'].items():
        s = (fresh.get(k) or {}).get('play')
        if s:
            if s != v.get('play'):
                print(k, json.dumps(v.get('play')), '->', json.dumps(s))
            v['play'] = s
        else:
            v.pop('play', None)
    json.dump(doc, open(OUT, 'w'), separators=(',', ':'), sort_keys=True)
    sys.exit(0)

if __name__ == '__main__' and len(sys.argv) > 1 and sys.argv[1] == '--stock':
    # bindings.py --stock <[uc]skills.ab> <buff_template_holder.ab>: (re)set each installed skill's `stock` (the effects
    # its buffs show by its stored charges: stock_fx)
    TPL.update(load_templates(sys.argv[3]))
    doc = json.load(open(OUT))
    fresh = ucskills(sys.argv[2])
    for k, v in doc['skills'].items():
        s = (fresh.get(k) or {}).get('stock')
        if s:
            v['stock'] = s; print(k, json.dumps(s))
        else:
            v.pop('stock', None)
    json.dump(doc, open(OUT, 'w'), separators=(',', ':'), sort_keys=True)
    sys.exit(0)

if __name__ == '__main__' and len(sys.argv) > 1 and sys.argv[1] == '--passive':
    # [CUSTOM 2026-12-10] bindings.py --passive <charpack/char_*.ab>…: refresh only the passiveFx entry (passive_fx) of those
    # characters
    doc = json.load(open(OUT))
    for p in sys.argv[2:]:
        cid = os.path.basename(p)[:-3]
        if cid not in doc['chars']:
            continue
        try:
            env = load.load(p)
            tf, rs = roots(env)
            pf = passive_fx(rs)
        except Exception as e:
            print('charpack fail', cid, repr(e)[:120]); continue
        if pf:
            doc['chars'][cid]['passiveFx'] = pf
            print(cid, json.dumps(pf))
        else:
            doc['chars'][cid].pop('passiveFx', None)
    json.dump(doc, open(OUT, 'w'), separators=(',', ':'), sort_keys=True)
    sys.exit(0)

if __name__ == '__main__' and len(sys.argv) > 1 and sys.argv[1] == '--charge':
    # bindings.py --charge <charpack/char_*.ab>…: refresh only the 秘术师 charge entry of those characters
    doc = json.load(open(OUT))
    for p in sys.argv[2:]:
        cid = os.path.basename(p)[:-3]
        ch = charpack(p).get('charge')
        if cid not in doc['chars']:
            print('not bound', cid); continue
        if ch:
            doc['chars'][cid]['charge'] = ch
        else:
            doc['chars'][cid].pop('charge', None)
        print(cid, json.dumps(ch)[:1500])
    json.dump(doc, open(OUT, 'w'), separators=(',', ':'), sort_keys=True)
    sys.exit(0)

if __name__ == '__main__':
    cp, ca, us = sys.argv[1:4]
    if len(sys.argv) > 4:
        TPL.update(load_templates(sys.argv[4]))
    doc = json.load(open(OUT)) if os.path.exists(OUT) else {'chars': {}, 'skills': {}}
    for f in sorted(os.listdir(cp)):
        if not f.endswith('.ab'):
            continue
        cid = f[:-3]
        try:
            d = charpack(os.path.join(cp, f))
        except Exception as e:
            print('charpack fail', cid, repr(e)[:120]); continue
        art = os.path.join(ca, f)
        if os.path.exists(art):
            try:
                d['mounts'] = chararts(art)
                skins = d['mounts'].pop('_skins', None)
                if skins and d.get('heldSkinKey') and skins.get(d['heldSkinKey']):
                    d['heldSkin'] = skins[d['heldSkinKey']]
            except Exception as e:
                print('chararts fail', cid, repr(e)[:120])
        elif cid in doc['chars'] and 'mounts' in doc['chars'][cid]:
            d['mounts'] = doc['chars'][cid]['mounts']
        doc['chars'][cid] = d
    if us and os.path.exists(us):
        doc['skills'].update(ucskills(us))
    json.dump(doc, open(OUT, 'w'), separators=(',', ':'), sort_keys=True)
    print('chars', len(doc['chars']), 'skills', len(doc['skills']), 'with mounts', sum('mounts' in v for v in doc['chars'].values()))
