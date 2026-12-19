"""Export official Arknights battle effect prefabs to compact JSON + textures for the in-game particle player.

  python3 export.py OUTDIR [key ...]        (no keys → every roster character)

OUTDIR/<key>.json   { v, prefabs: {name: {nodes}}, mats, meshes, clips }
OUTDIR/tex/<name>.png   textures shared by all characters (≤ 512 px)
"""
import sys, os, json, math, hashlib, io, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fxenv, clipdec
from UnityPy.helpers.MeshHelper import MeshHandler


OUT = sys.argv[1]
KEYS = sys.argv[2:] or fxenv.roster_keys()
MAXTEX = 512
EXTRA = []   # fxenv.SHARED globs every shared file, the root ones included
# [CUSTOM] a summon's effects live in the shared token packs (pkgrps/btl_pfb_fx_token_*.ab), not an <key>.ab of their
# own: a key 'doc:prefix' exports every root prefab named prefix… (skin variants included — 夕's 小自在 wears its
# nian#12 art, whose effects are the …_nian#12 ones) from the bundles listed in OFX_EXTRA (os.pathsep-separated)
EXTRA += [p for p in os.environ.get('OFX_EXTRA', '').split(os.pathsep) if p]

# [CUSTOM] (user request 2026-10-23) OFX_PLAN (tools/ofx/enemies.py): { docs: { <doc>: [effect names] }, bundles: [paths] } —
# each doc gets exactly the named root prefabs, from whichever of those bundles holds them (the enemies' documents)
PLAN = json.load(open(os.environ['OFX_PLAN'])) if os.environ.get('OFX_PLAN') else None
if PLAN:
    KEYS = sorted(PLAN['docs'])
    EXTRA += PLAN['bundles']

os.makedirs(OUT + '/tex', exist_ok=True)
t0 = time.time()
env = fxenv.env_with(EXTRA + ([] if PLAN else [fxenv.effect_path(k) for k in KEYS if ':' not in k]))
print('loaded', len(env.objects), 'objects in %.1fs' % (time.time() - t0), flush=True)

# ---------------------------------------------------------------- shaders: blend state + property names
SHADERS = {}
props_all = set()


def shader_info(sh):
    orr = sh.object_reader
    key = (orr.assets_file.name, orr.path_id)
    if key in SHADERS:
        return SHADERS[key]
    pf = sh.m_ParsedForm
    name = pf.m_Name
    props = [p.m_Name for p in pf.m_PropInfo.m_Props]
    props_all.update(props)
    blends, masks, stencil = [], [], []
    grab = 'GrabPass' in name
    for ss in pf.m_SubShaders[:1]:
        for ps in ss.m_Passes:
            if getattr(ps, 'm_Type', 0) == 2:   # grab pass
                grab = True
                continue
            r = ps.m_State.rtBlend0
            blends.append(((r.srcBlend.val, r.srcBlend.name), (r.destBlend.val, r.destBlend.name),
                           (ps.m_State.zWrite.val, ps.m_State.zWrite.name)))
            # [CUSTOM 2026-11-28] a pass that writes no colour (ColorMask 0: a stencil mask) and a pass drawn only where
            # a stencil was written (comp other than Always / Disabled) — an animated illustration's masks and masked layers
            try:
                masks.append((int(r.colMask.val), getattr(r.colMask, 'name', '') or ''))
                st = ps.m_State
                stencil.append((int(st.stencilOp.comp.val), int(st.stencilOp.pass_.val) if hasattr(st.stencilOp, 'pass_') else int(getattr(st.stencilOp, 'pass').val), int(st.stencilRef.val)))
            except Exception:
                pass
    info = {'name': name, 'props': props, 'blend': blends[0] if blends else None, 'grab': grab,
            'mask': masks[0] if masks else None, 'stencil': stencil[0] if stencil else None}
    SHADERS[key] = info
    return info


# ---------------------------------------------------------------- compaction
def num(v):
    if isinstance(v, bool):
        return int(v)
    if isinstance(v, float):
        if not math.isfinite(v):
            return None
        return round(v, 5)
    return v


def keys_of(curve):
    out = []
    for k in curve.get('m_Curve', []):
        if not isinstance(k, dict):
            return cz(curve.get('m_Curve'))
        out.append([num(k['time']), num(k['value']), num(k['inSlope']), num(k['outSlope'])])
    return out


def mmcurve(c):
    m = c['minMaxState']
    s = num(c['scalar'])
    if m == 0:
        return s
    if m == 3:
        return {'m': 3, 's': s, 'n': num(c['minScalar'])}
    out = {'m': m, 's': s, 'a': keys_of(c['maxCurve'])}
    if m == 2:
        out['b'] = keys_of(c['minCurve'])
    return out


def col(c):
    return [num(c['r']), num(c['g']), num(c['b']), num(c['a'])]


def grad(g):
    nc, na = g.get('m_NumColorKeys', 2), g.get('m_NumAlphaKeys', 2)
    cs = [[round(g['ctime%d' % i] / 65535, 4)] + col(g['key%d' % i])[:3] for i in range(nc)]
    as_ = [[round(g['atime%d' % i] / 65535, 4), num(g['key%d' % i]['a'])] for i in range(na)]
    return {'c': cs, 'a': as_, 'f': g.get('m_Mode', 0)}


def mmgrad(g):
    m = g['minMaxState']
    if m == 0:
        return col(g['maxColor'])
    if m == 1:
        return {'m': 1, 'g': grad(g['maxGradient'])}
    if m == 2:
        return {'m': 2, 'a': col(g['maxColor']), 'b': col(g['minColor'])}
    if m == 3:
        return {'m': 3, 'g': grad(g['maxGradient']), 'h': grad(g['minGradient'])}
    return {'m': 4, 'g': grad(g['maxGradient'])}


DROP_KEYS = {'m_GameObject', 'm_PreInfinity', 'm_PostInfinity', 'm_RotationOrder', 'm_MeshSpawn', 'm_Sprite',
             'm_SpriteRenderer', 'm_MeshRenderer', 'm_SkinnedMeshRenderer', 'm_Texture', 'sprites',
             'CollisionModule', 'TriggerModule', 'LightsModule', 'ExternalForcesModule'}


def cz(x):
    if isinstance(x, dict):
        if 'minMaxState' in x and 'scalar' in x:
            return mmcurve(x)
        if 'minMaxState' in x and 'maxColor' in x:
            return mmgrad(x)
        if 'key0' in x and 'ctime0' in x:
            return grad(x)
        if 'm_Curve' in x:
            return keys_of(x)
        if 'm_FileID' in x and 'm_PathID' in x:
            return None
        ks = set(x)
        if ks == {'x', 'y', 'z'}:
            return [num(x['x']), num(x['y']), num(x['z'])]
        if ks == {'x', 'y', 'z', 'w'}:
            return [num(x['x']), num(x['y']), num(x['z']), num(x['w'])]
        if ks == {'x', 'y'}:
            return [num(x['x']), num(x['y'])]
        if ks == {'r', 'g', 'b', 'a'}:
            return col(x)
        out = {}
        for k, v in x.items():
            if k in DROP_KEYS:
                continue
            if k.endswith('Module') and isinstance(v, dict) and k != 'InitialModule' and not v.get('enabled', True):
                continue
            r = cz(v)
            if r is None or r == {} or r == []:
                continue
            out[k] = r
        return out
    if isinstance(x, list):
        return [cz(v) for v in x]
    return num(x)


# ---------------------------------------------------------------- textures / materials / meshes
TEX = {}          # (file, pid) → name
TEX_NAMES = {}    # name → digest
# [CUSTOM] OFX_TEXSEED: {name: digest} of the textures already installed (an earlier export): a texture of this run with
# a taken name but other pixels gets its own name (name_digest) instead of replacing that one; one with the same pixels
# is shared and not written again (the enemies' export after the operators' — 32 names clashed)
TEX_REF = set(json.load(open(os.environ['OFX_TEXREF']))) if os.environ.get('OFX_TEXREF') else None
if os.environ.get('OFX_TEXSEED'):
    TEX_NAMES.update(json.load(open(os.environ['OFX_TEXSEED'])))


def texture(pptr):
    try:
        if not pptr or not pptr.path_id:
            return None
        o = pptr.deref()
    except Exception:
        return None
    key = (o.assets_file.name, o.path_id)
    if key in TEX:
        return TEX[key]
    t = o.read()
    name = t.m_Name or 'tex'
    try:
        img = t.image
    except Exception as e:
        print('  tex fail', name, e)
        TEX[key] = None
        return None
    if img is None:
        TEX[key] = None
        return None
    w, h = img.size
    sc = min(1.0, MAXTEX / max(w, h))
    if sc < 1:
        img = img.resize((max(1, round(w * sc)), max(1, round(h * sc))), 1)
    img = img.convert('RGBA')
    dig = hashlib.md5(img.tobytes()).hexdigest()[:8]
    base = ''.join(ch if ch.isalnum() or ch in '_-' else '_' for ch in name)
    fn = base
    # [CUSTOM 2026-12-13] (owner: "the first time setup does everything ... matching the server on my pc exactly ...
    # running multicore all the way") OFX_TEXREF: the texture names that carry their digest (tools/ofx/spec.json `tex`).
    # A texture whose name_digest is listed takes it, any other its plain name — the same names whichever process
    # exports it first, so the documents can be exported in parallel (tools/ofx/build.py)
    if TEX_REF is not None and (base + '_' + dig) in TEX_REF:
        fn = base + '_' + dig
    # OFX_TEXFULL: every texture carries its digest — no two exports can give one name to two pictures, whatever
    # their order (tools/ofx/dynfx.py runs its batches side by side)
    if os.environ.get('OFX_TEXFULL'):
        fn = base + '_' + dig
    if fn in TEX_NAMES and TEX_NAMES[fn] != dig:
        fn = base + '_' + dig
    if fn not in TEX_NAMES:
        TEX_NAMES[fn] = dig
        p = OUT + '/tex/' + fn + '.png'
        if not os.path.exists(p):
            img.save(p, optimize=True)
    TEX[key] = fn
    return fn


BLEND_FACTOR = {0: 'zero', 1: 'one', 3: 'srccolor', 5: 'srcalpha', 10: 'oneminussrcalpha', 2: 'dstcolor', 4: 'oneminusdstcolor'}


def resolve_blend(info, floats):
    if info['grab']:
        return 'grab'
    b = info['blend']
    if not b:
        return 'alpha'
    (sv, sn), (dv, dn), _ = b
    if sn and sn != '<noninit>':
        sv = floats.get(sn, sv)
    if dn and dn != '<noninit>':
        dv = floats.get(dn, dv)
    sv, dv = int(sv), int(dv)
    if dv == 1:
        return 'add'
    if dv == 10:
        return 'premul' if sv == 1 else 'alpha'
    if dv == 3 or sv == 2:
        return 'mul'
    if sv == 1 and dv == 0:
        return 'opaque'
    return 'alpha'


MATS = {}


def material(pptr, table):
    try:
        if not pptr or not pptr.path_id:
            return None
        o = pptr.deref()
    except Exception:
        return None
    key = '%s:%d' % (o.assets_file.name[-8:], o.path_id)
    if key in table:
        return key
    if key not in MATS:
        m = o.read()
        try:
            info = shader_info(m.m_Shader.read())
        except Exception:
            info = {'name': '?', 'props': [], 'blend': None, 'grab': False}
        sp = m.m_SavedProperties
        floats = {k: num(v) for k, v in sp.m_Floats}
        colors = {k: col({'r': v.r, 'g': v.g, 'b': v.b, 'a': v.a}) for k, v in sp.m_Colors}
        texs = {}
        for k, v in sp.m_TexEnvs:
            if info['props'] and k not in info['props']:
                continue
            tn = texture(v.m_Texture)
            if tn:
                texs[k] = {'t': tn, 's': [num(v.m_Scale.x), num(v.m_Scale.y)], 'o': [num(v.m_Offset.x), num(v.m_Offset.y)]}
        used = set(info['props']) if info['props'] else None
        MATS[key] = {
            'n': m.m_Name, 'sh': info['name'], 'bl': resolve_blend(info, floats),
            'tex': texs,
            'f': {k: v for k, v in floats.items() if used is None or k in used},
            'c': {k: v for k, v in colors.items() if used is None or k in used},
            'kw': list(getattr(m, 'm_ValidKeywords', []) or []) or (getattr(m, 'm_ShaderKeywords', '') or '').split(),
        }
        # [CUSTOM 2026-11-28] an animated illustration's lit 3D shaders (Toon, MatCapTransparent: 3 illustrations) are
        # the ones the player has no model of — never drawn. (Every other Torappu/Particles-L2D shader is drawn: see
        # public/js/render/ofx/player.js matUniforms.)
        if TREE_MODE and '/3D/' in info['name']:
            MATS[key]['bl'] = 'grab'
            MATS[key]['skip'] = 1
        # [CUSTOM 2026-11-28] `cm` 0: the shader writes no colour (a mask); `st` [comp, pass, ref]: its stencil test
        if info.get('mask') and not info['mask'][1] and info['mask'][0] == 0:
            MATS[key]['cm'] = 0
            MATS[key]['bl'] = 'grab'   # (never drawn: the player skips it like a grab pass)
        if info.get('stencil') and info['stencil'][0] not in (0, 8):
            MATS[key]['st'] = list(info['stencil'])
    table[key] = MATS[key]
    return key


MESHES = {}


# [CUSTOM] (owner's report 2026-11-05: 至简's drone never showed) Unity's built-in Quad (unity default resources, path id
# 10210): a 1 × 1 plane facing −z, the mesh of many effect sprites (至简's malist_drone `drone` / `dark`). It lives in no
# bundle — deref() fails — so its nodes were exported without a mesh (`mf` null) and drawn as nothing.
BUILTIN_QUAD = {'n': 'Quad', 'v': [-.5, -.5, 0, .5, -.5, 0, -.5, .5, 0, .5, .5, 0], 'uv': [0, 0, 1, 0, 0, 1, 1, 1], 'i': [0, 3, 1, 3, 0, 2]}


def skin_data(m, h):
    """[CUSTOM 2026-12-19] (owner: "what sharks? can i see?" — "yes") a skinned mesh's bones: `bi` / `bw` four bone
    indices / weights a vertex (a vertex listing one bone and no weight: that bone's whole), `bp` the bind poses
    (16 floats each, column-major like the player's matrices). {} for a mesh without them."""
    bis = h.m_BoneIndices or []
    bps = list(getattr(m, 'm_BindPose', None) or [])
    if not bis or not bps or len(bis) != len(h.m_Vertices or []):
        return {}
    bws = h.m_BoneWeights or []
    bi, bw = [], []
    for k, ids in enumerate(bis):
        ids = list(ids)[:4]
        ws = list(bws[k])[:len(ids)] if k < len(bws) and bws[k] else ([1.0] + [0.0] * (len(ids) - 1))
        t = sum(ws) or 1.0
        ws = [w / t for w in ws]
        ids += [0] * (4 - len(ids)); ws += [0.0] * (4 - len(ws))
        bi += [int(i) for i in ids]; bw += [num(w) for w in ws]
    bp = []
    for M in bps:
        bp += [num(getattr(M, 'e%d%d' % (r, c))) for c in range(4) for r in range(4)]
    return {'bi': bi, 'bw': bw, 'bp': bp}


def mesh(pptr, table):
    try:
        if not pptr or not pptr.path_id:
            return None
        o = pptr.deref()
    except Exception:
        if getattr(pptr, 'file_id', 0) and pptr.path_id == 10210:
            table['builtin:quad'] = BUILTIN_QUAD
            return 'builtin:quad'
        return None
    key = '%s:%d' % (o.assets_file.name[-8:], o.path_id)
    if key in table:
        return key
    if key not in MESHES:
        m = o.read()
        try:
            h = MeshHandler(m)
            h.process()
            tris = [i for sm in h.get_triangles() for tri in sm for i in tri]
            v = [num(c) for p in (h.m_Vertices or []) for c in p[:3]]
            uv = [num(c) for p in (h.m_UV0 or []) for c in p[:2]]
            colr = [num(c) for p in (h.m_Colors or []) for c in p[:4]] if h.m_Colors else None
            if colr and max(colr) > 1.5:
                colr = [round(c / 255, 4) for c in colr]
            MESHES[key] = {'n': m.m_Name, 'v': v, 'uv': uv, 'i': tris, **({'c': colr} if colr else {}), **skin_data(m, h)}
        except Exception as e:
            print('  mesh fail', m.m_Name, e)
            MESHES[key] = None
    table[key] = MESHES[key]
    return key


CLIPS = {}


def clip(pptr, table):
    try:
        o = pptr.deref()
    except Exception:
        return None
    key = '%s:%d' % (o.assets_file.name[-8:], o.path_id)
    if key in table:
        return key
    if key not in CLIPS:
        tt = o.read_typetree()
        try:
            d = clipdec.decode_clip(tt)
            d['n'] = tt['m_Name']
        except Exception as e:
            print('  clip fail', tt.get('m_Name'), e)
            d = None
        CLIPS[key] = d
    table[key] = CLIPS[key]
    return key


# ---------------------------------------------------------------- prefab walk
RENDER_KEEP = ['m_Enabled', 'm_RenderMode', 'm_SortMode', 'm_LengthScale', 'm_VelocityScale', 'm_CameraVelocityScale',
               'm_NormalDirection', 'm_SortingFudge', 'm_MinParticleSize', 'm_MaxParticleSize', 'm_RenderAlignment',
               'm_Pivot', 'm_Flip', 'm_UseCustomVertexStreams', 'm_VertexStreams', 'm_SortingOrder', 'm_AllowRoll',
               'm_FreeformStretching', 'm_RotateWithStretchDirection', 'm_ShadowBias', 'm_MaskInteraction']


def comp_type(c):
    p = c.component if hasattr(c, 'component') else c
    if hasattr(p, 'deref'):
        p = p.deref()
    return p, p.type.name


TREE_MODE = False    # [CUSTOM 2026-11-28] exporting an animated illustration's branches (export_tree)


def default_state_clip(ctrl):
    """The clip index (in m_AnimationClips) of an AnimatorController's default state, or None."""
    try:
        t = ctrl.object_reader.read_typetree()
        for sm in (t.get('m_Controller') or {}).get('m_StateMachineArray') or []:
            sm = sm.get('data') or sm
            states = sm.get('m_StateConstantArray') or []
            d = sm.get('m_DefaultState', 0)
            if not (isinstance(d, int) and 0 <= d < len(states)):
                continue
            st = states[d].get('data') or states[d]
            for bt in st.get('m_BlendTreeConstantArray') or []:
                for nd in ((bt.get('data') or bt).get('m_NodeArray') or []):
                    nd = nd.get('data') or nd
                    ci = nd.get('m_ClipID')
                    if isinstance(ci, int) and 0 <= ci < 0xffff:
                        return ci
            return None
    except Exception:
        return None
    return None


FORCE_OFF = set()   # [CUSTOM 2026-11-28] GameObjects exported switched off (export_tree: an illustration's one-shot parts)


def export_prefab(root_go, tables):
    nodes = []
    pid2node = {}
    pending_sub = []
    tf2node = {}

    def walk(go, parent, path):
        trp = go.m_Transform
        if trp is None:   # (UnityPy finds no plain Transform: a RectTransform node — halo2_skill_01_buff_01's)
            trp = next((pp for pp, tn in map(comp_type, go.m_Component) if tn in ('Transform', 'RectTransform')), None)
        tr = trp.read()
        idx = len(nodes)
        tf2node[trp.path_id] = idx
        n = {'n': go.m_Name, 'p': parent,
             't': [num(tr.m_LocalPosition.x), num(tr.m_LocalPosition.y), num(tr.m_LocalPosition.z)],
             'q': [num(tr.m_LocalRotation.x), num(tr.m_LocalRotation.y), num(tr.m_LocalRotation.z), num(tr.m_LocalRotation.w)],
             's': [num(tr.m_LocalScale.x), num(tr.m_LocalScale.y), num(tr.m_LocalScale.z)],
             'h': clipdec.crc(path) if path else 0}
        if not go.m_IsActive or go.object_reader.path_id in FORCE_OFF:
            n['off'] = 1
        nodes.append(n)
        for c in go.m_Component:
            p, tn = comp_type(c)
            try:
                if tn == 'ParticleSystem':
                    tt = p.read_typetree()
                    pid2node[(p.assets_file.name, p.path_id)] = idx
                    subs = (tt.get('SubModule') or {})
                    if subs.get('enabled'):
                        pending_sub.append((idx, subs.get('subEmitters') or []))
                    shp = tt.get('ShapeModule') or {}
                    ps = cz(tt)
                    if shp.get('enabled') and shp.get('type') in (6, 13, 14):   # mesh / mesh renderer shapes
                        try:
                            from UnityPy.classes import PPtr
                        except Exception:
                            pass
                        mo = p.read()
                        mid = mesh(mo.ShapeModule.m_Mesh, tables['meshes'])
                        if mid:
                            ps.setdefault('ShapeModule', {})['mesh'] = mid
                    ps.pop('SubModule', None)
                    n['ps'] = ps
                elif tn == 'ParticleSystemRenderer':
                    tt = p.read_typetree()
                    r = {k: cz(tt[k]) for k in RENDER_KEEP if k in tt}
                    po = p.read()
                    r['mats'] = [material(m, tables['mats']) for m in po.m_Materials]
                    ms = []
                    for attr in ('m_Mesh', 'm_Mesh1', 'm_Mesh2', 'm_Mesh3'):
                        if hasattr(po, attr):
                            ms.append(mesh(getattr(po, attr), tables['meshes']))
                    if any(ms):
                        r['meshes'] = ms
                    elif tt.get('m_RenderMode') == 4 and not any((tt.get(a) or {}).get('m_PathID') for a in ('m_Mesh', 'm_Mesh1', 'm_Mesh2', 'm_Mesh3')):
                        # [CUSTOM 2026-11-28] Mesh render mode with no mesh assigned: Unity draws nothing (陈 精英二's
                        # `lizi`, a 200 × 750-unit sheet as a billboard) — told apart from a mesh that failed to export
                        r['nomesh'] = 1
                    n['pr'] = r
                elif tn == 'MeshRenderer':
                    po = p.read()
                    tt = p.read_typetree()
                    n['mr'] = {'on': tt.get('m_Enabled', 1), 'mats': [material(m, tables['mats']) for m in po.m_Materials],
                               'so': tt.get('m_SortingOrder', 0)}
                elif tn == 'MeshFilter':
                    n['mf'] = mesh(p.read().m_Mesh, tables['meshes'])
                elif tn in ('TrailRenderer', 'LineRenderer'):
                    tt = p.read_typetree()
                    po = p.read()
                    d = {k: cz(v) for k, v in tt.items() if k in ('m_Enabled', 'm_Time', 'm_MinVertexDistance', 'm_Parameters',
                                                                   'm_Autodestruct', 'm_Emitting', 'm_Positions', 'm_UseWorldSpace',
                                                                   'm_Loop', 'm_SortingOrder')}
                    d['mats'] = [material(m, tables['mats']) for m in po.m_Materials]
                    n['tr' if tn == 'TrailRenderer' else 'lr'] = d
                elif tn == 'Animator':
                    po = p.read()
                    try:
                        ctrl = po.m_Controller.read()
                        cl = [clip(c, tables['clips']) for c in ctrl.m_AnimationClips]
                        n['an'] = [c for c in cl if c]
                        n['ann'] = ctrl.m_Name
                        if TREE_MODE:
                            # [CUSTOM 2026-11-28] an animated illustration's Animator rests in its default state (its
                            # other states are its Interact / Special flourishes, whatever the clip order): that clip alone
                            d = default_state_clip(ctrl)
                            if d is not None and 0 <= d < len(cl) and cl[d]:
                                n['an'] = [cl[d]]
                    except Exception:
                        pass
                elif tn == 'Animation':
                    po = p.read()
                    tt = p.read_typetree()
                    cl = []
                    try:
                        if po.m_Animation and po.m_Animation.path_id:
                            cl.append(clip(po.m_Animation, tables['clips']))
                    except Exception:
                        pass
                    if tt.get('m_PlayAutomatically', 1) and cl and cl[0]:
                        n['an'] = cl
                elif tn == 'MonoBehaviour':
                    # the official UV-scroll script (also tools/ofx/uvscroll.py for installed files): `uvs`
                    tt = p.read_typetree()
                    if 'xspeed' in tt and 'yspeed' in tt and tt.get('m_Enabled', 1):
                        v = [round(float(tt['xspeed']), 4), round(float(tt['yspeed']), 4)]
                        if tt.get('useSecondMap'):
                            v += [tt.get('secondMapName') or '', round(float(tt.get('secondXSpeed', 0)), 4), round(float(tt.get('secondYSpeed', 0)), 4)]
                        if any(isinstance(x, float) and x for x in v):
                            n['uvs'] = v
                elif tn == 'SkinnedMeshRenderer':
                    # [CUSTOM 2026-12-19] (owner: "what sharks? can i see?" — "yes") drawn as a mesh bent by its bones
                    # (render/ofx/player.js _drawMesh): its renderer as `mr`, its mesh as `mf`, its bones as `skb`
                    # (the bone Transforms, made node indices once the prefab is walked)
                    n['skin'] = 1
                    po = p.read()
                    tt = p.read_typetree()
                    mk = mesh(po.m_Mesh, tables['meshes'])
                    if mk and (tables['meshes'].get(mk) or {}).get('bp'):
                        n['mr'] = {'on': tt.get('m_Enabled', 1), 'mats': [material(m, tables['mats']) for m in po.m_Materials],
                                   'so': tt.get('m_SortingOrder', 0)}
                        n['mf'] = mk
                        n['skb'] = [(b.path_id if b else 0) for b in po.m_Bones]
                elif tn == 'SpriteRenderer':
                    n['spr'] = 1
            except Exception as e:
                import traceback
                print('  comp fail', go.m_Name, tn, repr(e)[:120], traceback.format_exc().splitlines()[-3][:160])
        for ch in tr.m_Children:
            cgo = ch.read().m_GameObject.read()
            walk(cgo, idx, (path + '/' if path else '') + cgo.m_Name)

    walk(root_go, -1, '')
    for n in nodes:
        if 'skb' in n:   # (a bone outside the prefab: -1, the renderer's own node)
            n['skb'] = [tf2node.get(pid, -1) for pid in n['skb']]
    for idx, subs in pending_sub:
        out = []
        for s in subs:
            e = s.get('emitter') or {}
            tgt = None
            for (fname, pid), ni in pid2node.items():
                if pid == e.get('m_PathID'):
                    tgt = ni
            if tgt is not None:
                out.append({'e': tgt, 'type': s.get('type', 0), 'prop': s.get('properties', 0), 'prob': num(s.get('emitProbability', 1.0))})
        if out:
            nodes[idx]['sub'] = out
    return nodes


def is_variant(name):
    return '#' in name or 'equipment' in name.lower()


PS_DROP = {'stopAction', 'cullingMode', 'ringBufferMode', 'ringBufferLoopRange', 'emitterVelocityMode', 'useUnscaledTime',
           'autoRandomSeed', 'randomSeed', 'playOnAwake', 'moveWithCustomTransform'}
MOD_DROP = {'uvChannelMask', 'speedRange', 'fps', 'timeMode', 'm_MeshMaterialIndex', 'm_MeshNormalOffset', 'm_UseMeshMaterialIndex',
            'm_UseMeshColors', 'm_TextureClipChannel', 'm_TextureClipThreshold', 'm_TextureUVChannel', 'm_TextureColorAffectsParticles',
            'm_TextureAlphaAffectsParticles', 'm_TextureBilinearFiltering', 'placementMode', 'customEmitterVelocity', 'm_BurstCount'}
R_DROP = {'m_ShadowBias', 'm_MaskInteraction', 'm_NormalDirection', 'm_AllowRoll'}
# [CUSTOM 2026-11-28] (owner: "civilight eterna's l2d outfit ... the birds are flying tail first") Freeform Stretching and
# its Rotate With Stretch are kept where they are on (the runtime draws such a stretched particle as a turned billboard —
# render/ofx/player.js); off (the legacy stretched quad, nearly all of them) they are dropped as before
R_DROP_OFF = ('m_FreeformStretching', 'm_RotateWithStretchDirection')


def _round(x):
    if isinstance(x, float):
        return round(x, 4)
    if isinstance(x, list):
        return [_round(v) for v in x]
    if isinstance(x, dict):
        return {k: _round(v) for k, v in x.items()}
    return x


def slim(doc):
    for pf in doc['prefabs'].values():
        for n in pf['nodes']:
            ps = n.get('ps')
            if ps:
                for k in PS_DROP:
                    ps.pop(k, None)
                for k, v in list(ps.items()):
                    if isinstance(v, dict):
                        for kk in MOD_DROP:
                            v.pop(kk, None)
            pr = n.get('pr')
            if pr:
                for k in R_DROP:
                    pr.pop(k, None)
                if not pr.get('m_FreeformStretching'):
                    for k in R_DROP_OFF:
                        pr.pop(k, None)
                else:
                    for k in R_DROP_OFF:
                        pr[k] = 1 if pr.get(k) else 0
    return _round(doc)


for o in env.objects:
    if o.type.name == 'Shader':
        try:
            shader_info(o.read())
        except Exception as e:
            pass
clipdec.add_material_props(sorted(props_all))
print('shaders', len(SHADERS), 'props', len(props_all), flush=True)


def bundle_of(o):
    f = o.assets_file
    while f is not None and not str(getattr(f, 'name', '')).endswith('.ab'):
        f = getattr(f, 'parent', None)
    return os.path.basename(str(f.name)) if f is not None else ''


ROOTS = {}   # OFX_PLAN: effect name → its root prefab GameObject (the first bundle listing it)
if PLAN:
    for o in env.objects:
        c = o.container
        if c and c.endswith('.prefab') and o.type.name == 'GameObject' and '/effects/' in c:
            # (every object of a prefab carries its container path: only the root — no parent — is the prefab)
            try:
                if o.read().m_Transform.read().m_Father.path_id:
                    continue
            except Exception:
                pass
            ROOTS.setdefault(c.rsplit('/', 1)[-1][:-7].lower(), o)

# [CUSTOM 2026-11-28] OFX_PLAN `trees` (tools/local-extract/skins.py → tools/ofx/dynfx.py): { <doc>: { container: <the
# prefab's container path, lower case>, branches: [<child of the root>, …] } } — the document's prefabs are the children
# of those branches (an animated illustration's "General Effects"), named <branch index>_<child index>; a child with a
# Spine BoneFollower carries `bone` (it is placed on that bone at run time; its own position is dropped).
TREES = (PLAN or {}).get('trees') or {}
if TREES:
    KEYS = sorted(set(KEYS) | set(TREES))
    TREE_ROOTS = {}
    want = {v['container']: k for k, v in TREES.items()}   # (the prefab's file name, lower case)
    # the asset the container names — its own root GameObject. (Not "a root object filed under that container path":
    # a bundle files the nested prefabs' own roots under the same path — 佩佩's illustration came out as its eight
    # line holders instead of the picture's effects.)
    for cpath, ref in env.container.items():
        base = cpath.lower().rsplit('/', 1)[-1]
        if base not in want:
            continue
        try:
            o = ref if hasattr(ref, 'type') and hasattr(ref, 'read') and not hasattr(ref, 'deref') else ref.deref()
            if o.type.name == 'GameObject':
                TREE_ROOTS[want[base]] = o
        except Exception as e:
            print(' tree root fail', base, repr(e)[:120])


def tree_spine(go):
    """How the prefab's Spine renderer is layered among its effects: the root renderer's sorting order, the slots that
    start a new part (SkeletonRenderer.separatorSlotNames) and each part's order (SkeletonRenderSeparator.partsRenderers)."""
    out = {'order': 0, 'separators': [], 'orders': []}
    parts = []
    for c in go.m_Component:
        try:
            p, tn = comp_type(c)
            if tn == 'MeshRenderer':
                out['order'] = int(p.read_typetree().get('m_SortingOrder', 0))
            elif tn == 'MonoBehaviour':
                tt = p.read_typetree()
                if 'separatorSlotNames' in tt:
                    out['separators'] = [x for x in tt.get('separatorSlotNames') or [] if x]
                if 'partsRenderers' in tt and tt.get('m_Enabled', 1):
                    parts = tt.get('partsRenderers') or []
        except Exception:
            pass
    for pr in parts:
        try:
            comp = env_obj(pr)
            pgo = comp.read().m_GameObject.read()
            so = 0
            for c in pgo.m_Component:
                p, tn = comp_type(c)
                if tn == 'MeshRenderer':
                    so = int(p.read_typetree().get('m_SortingOrder', 0))
            out['orders'].append(so)
        except Exception:
            out['orders'].append(None)
    return out


def env_obj(pptr):
    """The object a type-tree PPtr ({m_FileID, m_PathID}) of the root's own file points to."""
    pid = pptr.get('m_PathID')
    for o in env.objects:
        if o.path_id == pid and o.type.name == 'MonoBehaviour':
            return o
    raise KeyError(pid)


def export_tree(key):
    global TREE_MODE
    TREE_MODE = True
    try:
        return _export_tree(key)
    finally:
        TREE_MODE = False


def _export_tree(key):
    spec, root = TREES[key], TREE_ROOTS.get(key)
    tables = {'mats': {}, 'meshes': {}, 'clips': {}}
    prefabs = {}
    if root is None:
        print(' missing tree', key, spec['container'])
        return {'v': 1, 'key': key, 'prefabs': prefabs, 'mats': {}, 'meshes': {}, 'clips': {}}
    go = root.read()
    kids = [ch.read().m_GameObject.read() for ch in go.m_Transform.read().m_Children]
    spine = tree_spine(go)
    # the parts the prefab plays only with one of its clips (DynIllustBase._particles: action 1 SPECIAL_IDLE, 2 START,
    # 3 INTERACTION; 0 IDLE plays with the idle) are exported switched off; so are its skeleton part renderers
    FORCE_OFF.clear()
    part_gos = set()
    for c in go.m_Component:
        try:
            p, tn = comp_type(c)
            if tn != 'MonoBehaviour':
                continue
            tt = p.read_typetree()
            for ap in tt.get('_particles') or []:
                if isinstance(ap, dict) and int(ap.get('action', 0)) != 0 and (ap.get('particle') or {}).get('m_PathID'):
                    FORCE_OFF.add(ap['particle']['m_PathID'])
            for pr in tt.get('partsRenderers') or []:
                try:
                    part_gos.add(env_obj(pr).read().m_GameObject.path_id)
                except Exception:
                    pass
        except Exception:
            pass

    def follower(cgo):
        for c in cgo.m_Component:
            try:
                p, tn = comp_type(c)
                if tn != 'MonoBehaviour':
                    continue
                tt = p.read_typetree()
                if 'boneName' in tt and tt.get('m_Enabled', 1):
                    return {'name': tt.get('boneName') or '', 'xy': int(bool(tt.get('followXYPosition', 1))),
                            'rot': int(bool(tt.get('followBoneRotation', 1))), 'scale': int(bool(tt.get('followLocalScale', 0)))}
            except Exception:
                pass
        return None

    def add(name, cgo, branch):
        if not cgo.m_IsActive or cgo.object_reader.path_id in FORCE_OFF:
            return
        try:
            pf = {'nodes': export_prefab(cgo, tables), 'src': cgo.m_Name, 'branch': branch}
        except Exception as e:
            print(' tree prefab fail', key, cgo.m_Name, repr(e)[:200])
            return
        # (nothing to draw: a holder of switched-off parts only)
        live = [False] * len(pf['nodes'])
        for i, n in enumerate(pf['nodes']):
            live[i] = not n.get('off') and (n['p'] < 0 or live[n['p']])
        if not any(live[i] and (n.get('mr') or n.get('ps') or n.get('tr') or n.get('lr')) for i, n in enumerate(pf['nodes'])):
            return
        b = follower(cgo)
        if b:
            pf['bone'] = b
        prefabs[name] = pf

    named = [k for k in kids if k.m_Name in spec['branches']]
    if named:
        for bi, bname in enumerate(spec['branches']):
            br = next((k for k in kids if k.m_Name == bname), None)
            if br is None or not br.m_IsActive:
                continue
            for ci, ch in enumerate(br.m_Transform.read().m_Children):
                add('%d_%d' % (bi, ci), ch.read().m_GameObject.read(), bname)
    else:
        # an older prefab keeps its effects right under the root (no "General Effects" branch): every child that is not
        # a skeleton part, a camera or one of the "… Only Effects" branches
        for ci, cgo in enumerate(kids):
            if cgo.object_reader.path_id in part_gos or cgo.m_Name.endswith('Only Effects'):
                continue
            if any(comp_type(c)[1] == 'Camera' for c in cgo.m_Component):
                continue
            add('r_%d' % ci, cgo, '')
    FORCE_OFF.clear()
    return slim({'v': 1, 'key': key, 'spine': spine, 'prefabs': prefabs, 'mats': tables['mats'], 'meshes': tables['meshes'], 'clips': tables['clips']})


for key in KEYS:
    t1 = time.time()
    if key in TREES:
        doc = export_tree(key)
        sdoc = json.dumps(doc, separators=(',', ':'))
        open(OUT + '/' + key + '.json', 'w').write(sdoc)
        print(key, len(doc['prefabs']), 'tree prefabs', '%.0fKB' % (len(sdoc) / 1024), '%.1fs' % (time.time() - t1), flush=True)
        continue
    if PLAN:
        tables = {'mats': {}, 'meshes': {}, 'clips': {}}
        prefabs = {}
        for name in PLAN['docs'][key]:
            o = ROOTS.get(name)
            if o is None:
                print(' missing', key, name); continue
            try:
                prefabs[name] = {'nodes': export_prefab(o.read(), tables)}
            except Exception as e:
                print(' prefab fail', key, name, repr(e)[:200])
        doc = slim({'v': 1, 'key': key, 'prefabs': prefabs, 'mats': tables['mats'], 'meshes': tables['meshes'], 'clips': tables['clips']})
        s = json.dumps(doc, separators=(',', ':'))
        open(OUT + '/' + key + '.json', 'w').write(s)
        print(key, len(prefabs), 'prefabs', '%.0fKB' % (len(s) / 1024), '%.1fs' % (time.time() - t1), flush=True)
        continue
    pref = None
    if ':' in key:
        key, pref = key.split(':', 1)
    fname = None
    for f in env.files:
        if os.path.basename(f) == key + '.ab':
            fname = f
    tables = {'mats': {}, 'meshes': {}, 'clips': {}}
    prefabs = {}
    for o in env.objects:
        c = o.container
        if not c or not c.endswith('.prefab') or o.type.name != 'GameObject':
            continue
        if '/effects/' not in c and not pref:
            continue
        name = c.rsplit('/', 1)[-1][:-7]
        if pref:
            if not name.startswith(pref):
                continue
        else:
            if bundle_of(o) != key + '.ab':
                continue
            if is_variant(name):
                continue
        go = o.read()
        try:
            if go.m_Transform.read().m_Father.path_id:
                continue
        except Exception:
            pass
        try:
            prefabs[name] = {'nodes': export_prefab(go, tables)}
        except Exception as e:
            print(' prefab fail', key, name, repr(e)[:200]); import traceback; traceback.print_exc() if os.environ.get("OFX_TB") else None
    doc = slim({'v': 1, 'key': key, 'prefabs': prefabs, 'mats': tables['mats'], 'meshes': tables['meshes'], 'clips': tables['clips']})
    s = json.dumps(doc, separators=(',', ':'))
    open(OUT + '/' + key + '.json', 'w').write(s)
    print(key, len(prefabs), 'prefabs', '%.0fKB' % (len(s) / 1024), '%.1fs' % (time.time() - t1), flush=True)

clipdec.add_material_props(sorted(props_all))
json.dump({'props': sorted(props_all)}, open(OUT + '/_props.json', 'w'))
# [CUSTOM 2026-11-28] the texture names of this run with their digests: the next run's OFX_TEXSEED (a batched export)
json.dump(TEX_NAMES, open(OUT + '/_texnames.json', 'w'))
print('done %.0fs' % (time.time() - t0), 'textures', len(TEX_NAMES))
