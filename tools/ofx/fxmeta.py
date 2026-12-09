"""Add the official effect-root settings to installed effect JSON (prefab field `fx`), read from each effect prefab's
root script (Torappu battle effect: spawn location, rotate type, held by owner …) and its sub-effect spawner:

  fx = { loc, rot, hold, loop, bodyRot, height (when overwritten), sub: [prefab names spawned with it] }

  loc  SpawnLocation (global-metadata order): 1 FOOT_POINT, 2 HIT_POINT, 3 MUZZLE_POINT, 4 HEAD_POINT, 5 GROUND_CENTER,
       6 MUZZLE_POINT_WITHOUT_ROTATION, 7 GROUND_CENTER_WITH_ZERO_HEIGHT, 8–11 MP_SPECIAL_0–3, 12 CAMERA,
       13–16 MP_SPECIAL_4–7, 17 TILE_CENTER, 18–25 MP_SPECIAL_8–15, 26 GROUND_CENTER_WITH_TILE_HEIGHT
  mp   follows a mount point after spawning (MountPointType: 0 FOOT, 1 HIT, 2 MUZZLE, 3 HEAD, 5+n SPECIAL_n),
       keepRot 1 = keep its own rotation instead of the bone's
  back prefab played instead while the owner faces away (back model)
  delay seconds the effect waits before it plays (delayed-activation script)
  face follows the owner's facing (1, +2 four-direction, +4 owner direction)
  rot  RotateType: 0 FLIP_TWO_SIDE (mirrored to the owner's side), 1 FOUR_DIRECTION (turned to its facing),
       2 ANY_DIR (aimed)
  ra   a projectile effect's random turn about its flight axis, up to this many degrees (ProjectileEffect _randomAngle)

  OFX_SRC=… ARK_UNPACKER=… python3 tools/ofx/fxmeta.py [keys…]
"""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fxenv
import load

DST = os.path.join(fxenv.ROOT, 'public', 'assets', 'ofx')


def read(env):
    """{root prefab name lower: fx dict} for every effect prefab root carrying the effect script."""
    out = {}
    byid = None
    for o in env.objects:
        if o.type.name != 'MonoBehaviour':
            continue
        try:
            t = o.read_typetree()
        except Exception:
            continue
        kind = ('grid' if t.get('_effectEachGrid') else 'gridp' if '_effectWhenHorizontal' in t else
                'root' if '_spawnLocation' in t else 'sub' if ('_effects' in t and '_instant' in t) else
                'mount' if '_mountPointType' in t and '_keepOriginRotation' in t else 'back' if '_backEffect' in t else
                'delay' if list(k for k in t if not k.startswith('m_')) == ['_delayTime'] else
                'face' if '_useFourDir' in t and '_useOwnerDirection' in t else
                'fin' if '_delayToFinish' in t or '_inactiveOnFinish' in t else None)
        if not kind or not t.get('m_Enabled', 1):
            continue
        go = o.read().m_GameObject.read()
        # only scripts on a prefab root
        tf = None
        for c in go.m_Component:
            pp = getattr(c, 'component', c)
            try:
                r = pp.deref()
            except Exception:
                continue
            if r.type.name == 'Transform':
                tf = r.read()
        if tf is None or (tf.m_Father and tf.m_Father.path_id):
            continue
        d = out.setdefault(go.m_Name.lower(), {})
        # a field effect laid on tiles (余 S3's fire wall): the source plays `grid` on each tile of its line, and that
        # piece picks its look by the line's direction and its ends (gridp: [horizontal, vertical at world right / left,
        # ends: horizontal left / right, vertical left-up / left-down / right-up / right-down], end interval, first, offset)
        if kind == 'grid':
            d['grid'] = t['_effectEachGrid'].lower()
            continue
        if kind == 'gridp':
            k = ['_effectWhenHorizontal', '_effectVerticalWhenAtWorldRight', '_effectVerticalWhenAtWorldLeft',
                 '_effectEdgeWhenHorizontalLeft', '_effectEdgeWhenHorizontalRight', '_effectEdgeWhenVerticalWorldLeftUp',
                 '_effectEdgeWhenVerticalWorldLeftDown', '_effectEdgeWhenVerticalWorldRightUp', '_effectEdgeWhenVerticalWorldRightDown']
            d['gridp'] = [(t.get(x) or '').lower() for x in k] + [float(t.get('_edgeEffectInterval', 0) or 0),
                                                                  float(t.get('_edgeEffectIntervalFirstTick', 0) or 0),
                                                                  float(t.get('_offset', 0) or 0)]
            continue
        if kind == 'mount':
            d['mp'] = int(t['_mountPointType'])
            if t.get('_keepOriginRotation'):
                d['keepRot'] = 1
            continue
        if kind == 'back':
            if t.get('_backEffect'):
                d['back'] = t['_backEffect'].lower()
            continue
        if kind == 'delay':
            d['delay'] = round(float(t['_delayTime']), 3)
            continue
        if kind == 'face':
            d['face'] = 1 + (2 if t.get('_useFourDir') else 0) + (4 if t.get('_useOwnerDirection') else 0)
            continue
        # finishing (Torappu effect / projectile effect scripts): the parts switched off the moment it finishes
        # (_inactiveOnFinish — 深靛's projectile glow `star`), and how long the rest plays on before it is recycled
        # (_delayToFinish: its trails fade, its particles live out at most this long)
        if '_delayToFinish' in t or '_inactiveOnFinish' in t:
            fin = float(t.get('_delayToFinish', 0) or 0)
            d['fin'] = round(fin, 3)
            off = []
            for ptr in t.get('_inactiveOnFinish') or []:
                pid = ptr.get('m_PathID') if isinstance(ptr, dict) else None
                if not pid:
                    continue
                if byid is None:
                    byid = {x.path_id: x for x in env.objects}
                try:
                    r = byid[pid].read()
                    off.append(getattr(r, 'm_Name', None) or r.m_GameObject.read().m_Name)
                except Exception:
                    pass
            if off:
                d['off'] = off
            # ProjectileEffect: turned by a random angle up to _randomAngle (degrees) about its main direction — the flight
            # (_mainDir RIGHT, the effect's +x: 空弦's S3 arrow, whose swerve then points a different way every shot)
            if t.get('_resetMainDir') and float(t.get('_randomAngle', 0) or 0) > 0:
                d['ra'] = round(float(t['_randomAngle']), 3)
            if kind == 'fin':
                continue
        if kind == 'root':
            d.update({'loc': int(t['_spawnLocation']), 'rot': int(t.get('_rotateType', 0)), 'hold': int(t.get('_holdByOwner', 0)),
                      'loop': int(t.get('_isLoop', 0))})
            if float(t.get('_delayToPlay', 0) or 0) > 0:
                d['delayPlay'] = round(float(t['_delayToPlay']), 3)
            if t.get('_usePlaybackSpeed'):
                d['pbs'] = 1
            if t.get('_useBodyRotation'):
                d['bodyRot'] = 1
            if t.get('_overwriteHeight'):
                d['height'] = round(float(t.get('_heightOffset', 0)), 4)
        else:
            subs = [e for e in t.get('_effects', []) if e]
            if subs:
                d['sub'] = sorted(set(d.get('sub', []) + [s.lower() for s in subs]))
    return out


def patch(key):
    p = os.path.join(DST, key + '.json')
    src = fxenv.effect_path(key)
    # [CUSTOM] a summon's effects (export.py 'doc:prefix'): read from the shared token packs listed in OFX_EXTRA
    extra = [x for x in os.environ.get('OFX_EXTRA', '').split(os.pathsep) if x and os.path.exists(x)]
    if not os.path.exists(p) or not (os.path.exists(src) or extra):
        return 0
    meta = {}
    for f in ([src] if os.path.exists(src) else extra):
        meta.update(read(load.load(f)))
    doc = json.load(open(p))
    n = 0
    for name, pf in doc['prefabs'].items():
        v = meta.get(name.lower())
        if v and pf.get('fx') != v:
            pf['fx'] = v; n += 1
    if n:
        json.dump(doc, open(p, 'w'), separators=(',', ':'))
    return n


def patch_plan(plan_path, dst=DST):
    """[CUSTOM] OFX_PLAN (tools/ofx/enemies.py): the settings of every planned document's effects, read from the plan's
    bundles (the first bundle naming an effect wins, as in export.py)."""
    plan = json.load(open(plan_path))
    meta = {}
    for f in plan['bundles']:
        for n, v in read(load.load(f)).items():
            meta.setdefault(n, v)
    tot = 0
    for key in sorted(plan['docs']):
        p = os.path.join(dst, key + '.json')
        if not os.path.exists(p):
            continue
        doc = json.load(open(p))
        n = 0
        for name, pf in doc['prefabs'].items():
            v = meta.get(name.lower())
            if v and pf.get('fx') != v:
                pf['fx'] = v; n += 1
        if n:
            json.dump(doc, open(p, 'w'), separators=(',', ':'))
        tot += n
    print('plan docs', len(plan['docs']), 'patched prefabs', tot)


if __name__ == '__main__' and os.environ.get('OFX_PLAN'):
    patch_plan(os.environ['OFX_PLAN'], sys.argv[1] if len(sys.argv) > 1 else DST)
    sys.exit(0)

if __name__ == '__main__':
    keys = sys.argv[1:] or sorted(f[:-5] for f in os.listdir(DST) if f.endswith('.json') and not f.startswith('_'))
    for k in keys:
        try:
            n = patch(k)
        except Exception as e:
            print('fail', k, repr(e)[:160]); continue
        print(k, n)
