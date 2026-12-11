"""Player avatars (头像) for the room's seat name plates [CUSTOM: the owner's request of 2026-11-20].

The official list (avatar_list.json: the EN client's display_meta_table playerAvatarData, in its avatarTypeData order —
动态头像 DYNAMIC, 特殊头像 SPECIAL, 活动头像 ACTIVITY, 默认头像 DEFAULT; the ASSISTANT entry, which shows the account's
assistant operator, left out) is matched against the client's bundles:

  - spritepack/ui_player_avatar_list_h2_0.ab → ui/avatar/<avatarId>.png, one Sprite per listed avatar. Each manifest
    entry also carries `type`, `sort` (its place in the official order) and `name` (avatarItemName), and `dyn` for a
    dynamic one (its dynAvatarId).
  - arts/dynavatars_0.ab → ui/dynavatar/: the dynamic avatars' Spine skeletons (<dynId>.json, JSON 3.8 — the bundle
    ships them as JSON text), their atlases and pages (straight alpha: the materials' _StraightAlphaInput 1), the
    textures of their UI particle effects, and <dynId>.fx.json — what the client needs to draw the prefab
    assets_avatar_dyn_NN as the game does: the 180 × 180 box (its RectMask2D clips the content), where the skeleton's
    origin sits (the SkeletonGraphic child stretched over the box, pivot at its centre: 1 skeleton unit = 1 canvas px —
    the SkeletonDataAsset scale 0.01 × the canvas's 100 pixels per unit), the starting animation ('loop'), the draw
    order of the spine and the effect branches (sibling order), and each ParticleSystem of the effect branch (the
    UIParticle canvas renderer draws them in canvas space): its node's position / scale relative to the box centre
    (canvas px), its modules as fx.py encodes them, and its renderer (texture, the sheet's tiles, blend from the
    material's _SrcBlend / _DstBlend, render mode and alignment, sorting order).
Everything is (c) Hypergryph; for private, non-commercial fan use only.
"""
import json
import math
from pathlib import Path
import abroots  # noqa: E402  [CUSTOM 2026-12-11] the client's two bundle roots read as one

SUB = 'ui/avatar'
DYN_SUB = 'ui/dynavatar'
LIST_BUNDLE = 'spritepack/ui_player_avatar_list_h2_0.ab'
DYN_BUNDLE = 'arts/dynavatars_0.ab'
LIST_FILE = Path(__file__).resolve().parent / 'avatar_list.json'


def official_list():
    return json.loads(LIST_FILE.read_text(encoding='utf-8'))


def _quat_mul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz)


def _quat_rot(q, v):
    x, y, z, w = q
    vx, vy, vz = v
    # v' = q v q*
    tx, ty, tz = 2 * (y * vz - z * vy), 2 * (z * vx - x * vz), 2 * (x * vy - y * vx)
    return (vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx))


def _r(v, n=4):
    return round(float(v), n)


def export(ab_root, out_root, manifest, log, want_static=True, want_dyn=True):
    import aklz4  # noqa: F401  (registers the LZ4AK decoder)
    import UnityPy
    import fx
    doc = official_list()
    listed = doc['avatars']
    total = 0
    if want_static:
        src = abroots.path(ab_root, LIST_BUNDLE)
        if not src.exists():
            log(f'skip (missing) {LIST_BUNDLE}')
        else:
            env = UnityPy.load(str(src))
            sprites = {}
            for o in env.objects:
                if o.type.name == 'Sprite':
                    d = o.read()
                    sprites[d.m_Name] = d
            out_dir = out_root / SUB
            out_dir.mkdir(parents=True, exist_ok=True)
            for i, a in enumerate(listed):
                s = sprites.get(a['id'])
                if s is None:
                    log(f'  avatar {a["id"]}: no sprite')
                    continue
                img = s.image
                img.save(out_dir / f'{a["id"]}.png')
                e = {'path': f'/assets/local/{SUB}/{a["id"]}.png', 'w': img.width, 'h': img.height, 'kind': 'Sprite',
                     'type': a['type'], 'sort': i, 'name': a['name']}
                if a.get('dyn'):
                    e['dyn'] = a['dyn']
                manifest.setdefault(SUB, {})[a['id']] = e
                total += 1
            log(f'{LIST_BUNDLE}: {total} avatars')
    if want_dyn:
        total += _export_dyn(ab_root, out_root, manifest, log, [a['dyn'] for a in listed if a.get('dyn')], UnityPy, fx)
    return total


def _export_dyn(ab_root, out_root, manifest, log, dyn_ids, UnityPy, fx):
    src = abroots.path(ab_root, DYN_BUNDLE)
    if not src.exists():
        log(f'skip (missing) {DYN_BUNDLE}')
        return 0
    env = UnityPy.load(str(src))
    objs = {o.path_id: o for o in env.objects}
    out_dir = out_root / DYN_SUB
    out_dir.mkdir(parents=True, exist_ok=True)
    n = 0
    tt = {}

    def T(o):
        if o.path_id not in tt:
            tt[o.path_id] = o.read_typetree()
        return tt[o.path_id]

    def pid(p):
        return p.get('m_PathID') if isinstance(p, dict) else None

    names = {}
    for o in env.objects:
        if o.type.name == 'GameObject':
            names[o.path_id] = T(o)['m_Name']

    def comps(go_pid):
        g = T(objs[go_pid])
        return [objs[pid(c['component'])] for c in g['m_Component'] if pid(c['component']) in objs]

    def transform_of(go_pid):
        return next(c for c in comps(go_pid) if c.type.name in ('Transform', 'RectTransform'))

    def children(tr_obj):
        return [objs[pid(c)] for c in T(tr_obj).get('m_Children', []) if pid(c) in objs]

    def tex_name(p):
        o = objs.get(pid(p))
        return o.read().m_Name if o is not None else None

    textures_needed = set()
    # skeletons, atlases and pages
    for o in env.objects:
        t = o.type.name
        if t not in ('TextAsset', 'Texture2D'):
            continue
        d = o.read()
        name = d.m_Name
        base = name.removesuffix('.atlas')
        if t == 'TextAsset' and base in dyn_ids:
            raw = d.m_Script
            blob = raw.encode('utf-8', 'surrogateescape') if isinstance(raw, str) else bytes(raw)
            fname = f'{base}.atlas' if name.endswith('.atlas') else f'{base}.json'
            (out_dir / fname).write_bytes(blob)
            manifest.setdefault(DYN_SUB, {})[fname] = {'path': f'/assets/local/{DYN_SUB}/{fname}', 'kind': 'TextAsset'}
            n += 1
        elif t == 'Texture2D' and name in dyn_ids:
            img = d.image
            img.save(out_dir / f'{name}.png')
            manifest.setdefault(DYN_SUB, {})[name] = {'path': f'/assets/local/{DYN_SUB}/{name}.png', 'w': img.width,
                                                      'h': img.height, 'kind': 'Texture2D'}
            n += 1
    # the prefabs: assets_avatar_dyn_NN (box, spine child, avatar_ui_fx branch)
    roots = {names[g]: g for g in names if names[g] in dyn_ids}
    for dyn_id in dyn_ids:
        go = roots.get(dyn_id)
        if go is None:
            log(f'  {dyn_id}: no prefab')
            continue
        root_tr = transform_of(go)
        rt = T(root_tr)
        box = [_r(rt.get('m_SizeDelta', {}).get('x', 180)), _r(rt.get('m_SizeDelta', {}).get('y', 180))]
        desc = {'box': box, 'order': [], 'spine': None, 'systems': []}
        for ch in children(root_tr):
            cgo = pid(T(ch)['m_GameObject'])
            cname = names.get(cgo, '')
            sg = None
            for c in comps(cgo):
                if c.type.name == 'MonoBehaviour':
                    d = T(c)
                    if 'startingAnimation' in d:
                        sg = d
            if sg is not None:
                ct = T(ch)
                ap = ct.get('m_AnchoredPosition', {'x': 0, 'y': 0})
                desc['spine'] = {'skeleton': dyn_id, 'x': _r(ap['x']), 'y': _r(ap['y']), 'animation': 'loop',
                                 'timeScale': _r(sg.get('timeScale', 1))}
                desc['order'].append('spine')
            else:
                desc['order'].append('fx')
                _walk_fx(ch, (0.0, 0.0, 0.0), (0, 0, 0, 1), (1.0, 1.0, 1.0), desc, T, objs, names, comps, children,
                         tex_name, textures_needed, fx, pid)
        (out_dir / f'{dyn_id}.fx.json').write_text(json.dumps(desc, separators=(',', ':')), encoding='utf-8')
        manifest.setdefault(DYN_SUB, {})[f'{dyn_id}.fx.json'] = {'path': f'/assets/local/{DYN_SUB}/{dyn_id}.fx.json',
                                                                 'kind': 'Effect'}
        n += 1
    for o in env.objects:
        if o.type.name == 'Texture2D':
            d = o.read()
            if d.m_Name in textures_needed:
                img = d.image
                img.save(out_dir / f'{d.m_Name}.png')
                manifest.setdefault(DYN_SUB, {})[d.m_Name] = {'path': f'/assets/local/{DYN_SUB}/{d.m_Name}.png',
                                                              'w': img.width, 'h': img.height, 'kind': 'Texture2D'}
                n += 1
                textures_needed.discard(d.m_Name)
    for missing in sorted(textures_needed):
        log(f'  {DYN_BUNDLE}: particle texture {missing} is in another bundle (left out)')
    log(f'{DYN_BUNDLE}: {n} files')
    return n


def _walk_fx(tr_obj, ppos, prot, pscale, desc, T, objs, names, comps, children, tex_name, textures_needed, fx, pid):
    d = T(tr_obj)
    go = pid(d['m_GameObject'])
    if not T(objs[go]).get('m_IsActive', 1):
        return
    lp, lr, ls = d['m_LocalPosition'], d['m_LocalRotation'], d['m_LocalScale']
    if 'm_AnchoredPosition' in d:  # a RectTransform with centred anchors: the anchored position is the local one
        lp = {'x': d['m_AnchoredPosition']['x'], 'y': d['m_AnchoredPosition']['y'], 'z': lp['z']}
    p = _quat_rot(prot, (lp['x'] * pscale[0], lp['y'] * pscale[1], lp['z'] * pscale[2]))
    pos = (ppos[0] + p[0], ppos[1] + p[1], ppos[2] + p[2])
    rot = _quat_mul(prot, (lr['x'], lr['y'], lr['z'], lr['w']))
    scale = (pscale[0] * ls['x'], pscale[1] * ls['y'], pscale[2] * ls['z'])
    ps = psr = None
    for c in comps(go):
        if c.type.name == 'ParticleSystem':
            ps = T(c)
        elif c.type.name == 'ParticleSystemRenderer':
            psr = T(c)
    # (UIParticle draws the systems itself and switches their ParticleSystemRenderers off: m_Enabled is no sign)
    if ps is not None and psr is not None:
        enc = lambda v: fx.enc_value(v, lambda q: None)  # noqa: E731
        sys_ = {k: enc(ps[k]) for k in ('lengthInSec', 'simulationSpeed', 'looping', 'prewarm', 'startDelay',
                                         'autoRandomSeed', 'randomSeed', 'scalingMode') if k in ps}
        for m in fx.PS_MODULES:
            md = ps.get(m)
            if isinstance(md, dict) and (md.get('enabled') or m == 'InitialModule'):
                e = enc({k: v for k, v in md.items() if k != 'enabled'})
                if m == 'ShapeModule':
                    e = {k: e[k] for k in ('type', 'angle', 'length', 'm_Position', 'm_Rotation', 'm_Scale', 'radius',
                                           'arc', 'radiusThickness', 'randomDirectionAmount', 'sphericalDirectionAmount',
                                           'boxThickness') if k in e}
                    e['typeName'] = fx.enum_name(fx.SHAPE_TYPES, e.get('type'))
                elif m == 'UVModule':
                    e = {k: e[k] for k in ('mode', 'tilesX', 'tilesY', 'animationType', 'frameOverTime', 'startFrame',
                                           'cycles', 'rowIndex', 'rowMode') if k in e}
                elif m == 'EmissionModule':
                    e = {'rateOverTime': e.get('rateOverTime', 0),
                         'bursts': [{'time': b.get('time', 0), 'count': b.get('countCurve', 0),
                                     'cycles': b.get('cycleCount', 1), 'interval': b.get('repeatInterval', 0.01),
                                     'probability': b.get('probability', 1)} for b in (e.get('m_Bursts') or [])]}
                sys_[m] = e
        mat = objs.get(pid((psr.get('m_Materials') or [{}])[0]))
        renderer = {'renderMode': fx.enum_name(fx.RENDER_MODES, psr.get('m_RenderMode')),
                    'align': fx.enum_name(fx.RENDER_ALIGN, psr.get('m_RenderAlignment')),
                    'maxParticleSize': _r(psr.get('m_MaxParticleSize', 0.5)), 'order': psr.get('m_SortingOrder', 0)}
        if mat is not None:
            md = T(mat)
            props = md['m_SavedProperties']
            texs = dict((k, v) for k, v in props['m_TexEnvs'])
            fl = dict(props['m_Floats'])
            co = dict(props['m_Colors'])
            tn = tex_name(texs.get('_MainTex', {}).get('m_Texture'))
            if tn:
                textures_needed.add(tn)
            tint = co.get('_TintColor', {'r': 0.5, 'g': 0.5, 'b': 0.5, 'a': 0.5})
            renderer.update({'texture': tn, 'material': md['m_Name'],
                             'blend': 'add' if fl.get('_DstBlend') == 1 else 'premultiplied' if fl.get('_SrcBlend') == 1 else 'alpha',
                             'tint': [_r(tint['r']), _r(tint['g']), _r(tint['b']), _r(tint['a'])],
                             'intensity': _r(fl.get('_ColIntensity', 1))})
        desc['systems'].append({'name': names.get(go, ''), 'pos': [_r(v, 3) for v in pos],
                                'rot': [_r(v, 6) for v in rot], 'scale': [_r(v, 4) for v in scale],
                                'ps': sys_, 'renderer': renderer})
    for ch in children(tr_obj):
        _walk_fx(ch, pos, rot, scale, desc, T, objs, names, comps, children, tex_name, textures_needed, fx, pid)
