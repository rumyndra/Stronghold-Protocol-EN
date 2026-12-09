"""[CUSTOM] (owner's report 2026-11-03: the 联防 phase plate had no animation, its little characters pixelated) Bake a HUD
transition clip of the official autochess battle UI into CSS keyframes: the clip's curves (Hermite, as Unity evaluates
them) sampled at the clip's own 30 fps, per node path — opacity (Image m_Color.a × CanvasGroup m_Alpha), anchored
position offset, scale, z rotation, m_IsActive — plus the nodes' RectTransform layout.

  ARK_UNPACKER=… python3 tools/ui/trans-clip.py <ui/autochess/[uc]autochessbattle.ab> trans_coop group_coop > out.json
  … help_battle_dialog help_battle_dialog/container    (the 联防 plate, help_battle_dialog: its Animation sits on `container`; it also
  animates m_SizeDelta.x / .y, sampled like the other float curves)

Output JSON: { length, fps, nodes: { path: { pos, size, pivot, scale, sprite, color, text } }, tracks: { path: { prop:
[values per frame] } } } — public/js/ui/transPlate.js turns it into the plate (public/js/ui/transClips.js holds the bake).
"""
import sys, os, json, math
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'ofx'))
import load

path, clip_name, root_name = sys.argv[1], sys.argv[2], sys.argv[3]
env = load.load(path)
objs = {o.path_id: o for o in env.objects}
spr = {pid: o.read().m_Name for pid, o in objs.items() if o.type.name == 'Sprite'}


def hermite(keys, t):
    if not keys: return None
    if t <= keys[0]['time']: return keys[0]['value']
    if t >= keys[-1]['time']: return keys[-1]['value']
    for a, b in zip(keys, keys[1:]):
        if a['time'] <= t <= b['time']:
            dt = b['time'] - a['time']
            if dt <= 0: return b['value']
            m0, m1 = a['outSlope'], b['inSlope']
            if math.isinf(m0) or math.isinf(m1): return a['value']   # stepped
            s = (t - a['time']) / dt
            h00 = 2 * s**3 - 3 * s**2 + 1; h10 = s**3 - 2 * s**2 + s; h01 = -2 * s**3 + 3 * s**2; h11 = s**3 - s**2
            return h00 * a['value'] + h10 * dt * m0 + h01 * b['value'] + h11 * dt * m1
    return keys[-1]['value']


def comp_keys(keys, c):
    return [{'time': k['time'], 'value': k['value'][c], 'inSlope': k['inSlope'][c], 'outSlope': k['outSlope'][c]} for k in keys]


clip = next(o.read_typetree() for o in env.objects if o.type.name == 'AnimationClip' and o.read().m_Name == clip_name)
fps = clip.get('m_SampleRate') or 30
curves = {}   # path → prop → keys
L = 0.0
def add(p, prop, keys):
    global L
    curves.setdefault(p, {})[prop] = keys
    if keys: L = max(L, keys[-1]['time'])
for c in clip.get('m_FloatCurves') or []:
    add(c['path'], c['attribute'], c['curve']['m_Curve'])
for c in clip.get('m_ScaleCurves') or []:
    ks = c['curve']['m_Curve']
    add(c['path'], 'scale.x', comp_keys(ks, 'x')); add(c['path'], 'scale.y', comp_keys(ks, 'y'))
for c in clip.get('m_RotationCurves') or []:
    ks = c['curve']['m_Curve']
    zs, ws = comp_keys(ks, 'z'), comp_keys(ks, 'w')
    add(c['path'], 'rot.z', zs); add(c['path'], 'rot.w', ws)
for c in clip.get('m_PositionCurves') or []:
    ks = c['curve']['m_Curve']
    add(c['path'], 'm_AnchoredPosition.x', comp_keys(ks, 'x')); add(c['path'], 'm_AnchoredPosition.y', comp_keys(ks, 'y'))

# the root's layout tree
def gobj(name):
    for o in env.objects:
        if o.type.name == 'GameObject' and o.read().m_Name == name: return o
def child(go, name):
    for c in go.read().m_Components:
        co = objs.get(c.path_id)
        if co is not None and co.type.name == 'RectTransform':
            for ch in co.read_typetree()['m_Children']:
                cto = objs.get(ch['m_PathID'])
                if cto:
                    cg = objs[cto.read_typetree()['m_GameObject']['m_PathID']]
                    if cg.read().m_Name == name: return cg
    return None
# a root given as 'parent/child' (a name several prefabs share, like 'container') is looked up under its parent
names = root_name.split('/')
root = gobj(names[0])
for nm in names[1:]: root = child(root, nm)
root_name = names[-1]
nodes = {}
def walk(go, rel):
    g = go.read()
    info = {'active': bool(g.m_IsActive)}
    rt = None
    for c in g.m_Components:
        co = objs.get(c.path_id)
        if co is None: continue
        if co.type.name == 'RectTransform':
            rt = co.read_typetree()
            info.update(pos=[rt['m_AnchoredPosition']['x'], rt['m_AnchoredPosition']['y']], size=[rt['m_SizeDelta']['x'], rt['m_SizeDelta']['y']],
                        pivot=[rt['m_Pivot']['x'], rt['m_Pivot']['y']], scale=[rt['m_LocalScale']['x'], rt['m_LocalScale']['y']],
                        rot=round(math.degrees(2 * math.atan2(rt['m_LocalRotation']['z'], rt['m_LocalRotation']['w'])), 3))
            amin, amax = rt['m_AnchorMin'], rt['m_AnchorMax']
            if (amin['x'], amin['y'], amax['x'], amax['y']) != (0.5, 0.5, 0.5, 0.5):
                info['anchors'] = [amin['x'], amin['y'], amax['x'], amax['y']]
        elif co.type.name == 'MonoBehaviour':
            try: t = co.read_typetree()
            except Exception: continue
            s = t.get('m_Sprite')
            if isinstance(s, dict) and s.get('m_PathID') in spr:
                info['sprite'] = spr[s['m_PathID']]
                info['color'] = [round(t['m_Color'][k], 4) for k in ('r', 'g', 'b', 'a')]
                # Image type 1 = Sliced (the sprite's border, left/bottom/right/top px), 2 = Tiled
                if t.get('m_Type') in (1, 2):
                    b = objs[s['m_PathID']].read_typetree().get('m_Border') or {}
                    info['imageType'] = 'sliced' if t['m_Type'] == 1 else 'tiled'
                    info['border'] = [b.get('x', 0), b.get('y', 0), b.get('z', 0), b.get('w', 0)]
            if 'm_Padding' in t and 'm_Softness' in t: info['clip'] = True           # RectMask2D
            if 'm_Text' in t:
                info['text'] = True
                info['fontSize'] = t.get('m_FontData', {}).get('m_FontSize')
                info['color'] = [round(t['m_Color'][k], 4) for k in ('r', 'g', 'b', 'a')]
            if 'm_Alpha' in t and 'm_Interactable' in t: info['group'] = True
    nodes[rel] = info
    if rt:
        for ch in rt['m_Children']:
            cto = objs.get(ch['m_PathID'])
            if not cto: continue
            cg = objs[cto.read_typetree()['m_GameObject']['m_PathID']]
            walk(cg, (rel + '/' if rel else '') + cg.read().m_Name)
walk(root, '')

# the clip's paths start at the animator's object: strip up to the root's own name — or, when the animator sits on the
# root itself (help_battle_dialog's clips: paths like 'bg/line'), they are the root's relative paths already
def rel(p):
    parts = p.split('/')
    if root_name in parts: return '/'.join(parts[parts.index(root_name) + 1:])
    return p if p in nodes else None

n = int(round(L * fps)) + 1
tracks = {}
for p, props in curves.items():
    r = rel(p)
    if r is None or r not in nodes: continue
    out = {}
    for prop, keys in props.items():
        if prop in ('rot.w',): continue
        vals = []
        for i in range(n):
            t = i / fps
            if prop == 'rot.z':
                z = hermite(keys, t); w = hermite(props['rot.w'], t)
                vals.append(round(math.degrees(2 * math.atan2(z, w)), 3))
            else:
                v = hermite(keys, t)
                vals.append(round(v, 4))
        out[prop] = vals
    tracks[r] = out
json.dump({'clip': clip_name, 'root': root_name, 'length': L, 'fps': fps, 'nodes': nodes, 'tracks': tracks}, sys.stdout, separators=(',', ':'))
