"""[CUSTOM 2026-12-08] (owner: "get the remaining banners like simulation interupted, or battle ended N lp lost from
game's") Bake an official autochess UI prefab and its Animation clips for public/js/ui/transPlate.js — the generalised
form of tools/ui/trans-clip.py: the prefab's RectTransform tree (anchors, size, pivot, scale, rotation, active), each
Image's sprite (name and pixel size), colour, type (Sliced: the sprite's border; Tiled: its size), each Text's size,
colour, alignment and font, RectMask2D / Mask clipping, a ContentSizeFitter's preferred width, and every named clip's
curves sampled at its own rate (Hermite, as Unity evaluates them): opacity (Image m_Color.a, CanvasGroup m_Alpha),
m_Color.r / .g / .b, anchored position, size delta, scale, z rotation, m_IsActive. Material curves
(_floatProperty*, _textureProperty*) are listed under `skipped`: the page draws no Unity material.

  python3 tools/ui/ui-prefab.py <ui/autochess/[uc]autochessbattle.ab> <root>[/<child>...] <clip>[@<animRoot>][,...]

`root` is the prefab's root GameObject (a name several prefabs share is given as 'parent/child'); a clip's paths are
relative to its `animRoot` (default: the root — the object that carries the Animation), a path inside the root
(round_result_dialog_perfect_emoji_loop@panel_left/emoji).
Output JSON on stdout: { root, nodes: { path: {...} }, clips: { name: { length, fps, tracks: { path: { prop: [values
per frame] } } } }, skipped: [...] }.
"""
import sys, os, json, math
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'ofx'))
import load

path, root_name, clip_arg = sys.argv[1], sys.argv[2], sys.argv[3]
env = load.load(path)
objs = {o.path_id: o for o in env.objects}
spr = {}
for pid, o in objs.items():
    if o.type.name == 'Sprite':
        s = o.read()
        r = s.m_Rect
        spr[pid] = {'name': s.m_Name, 'size': [round(r.width, 2), round(r.height, 2)]}
mono_names = {}


def script_name(t):
    s = objs.get((t.get('m_Script') or {}).get('m_PathID'))
    return s.read().m_Name if s else None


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


def gobj(name):
    for o in env.objects:
        if o.type.name == 'GameObject' and o.read().m_Name == name: return o


def rect_of(go):
    for c in go.read().m_Components:
        co = objs.get(c.path_id)
        if co is not None and co.type.name == 'RectTransform': return co.read_typetree()
    return None


def kids(go):
    rt = rect_of(go)
    out = []
    for ch in (rt or {}).get('m_Children', []):
        cto = objs.get(ch['m_PathID'])
        if cto: out.append(objs[cto.read_typetree()['m_GameObject']['m_PathID']])
    return out


names = root_name.split('/')
root = gobj(names[0])
for nm in names[1:]: root = next(c for c in kids(root) if c.read().m_Name == nm)

ALIGN = {0: ('left', 'top'), 1: ('center', 'top'), 2: ('right', 'top'), 3: ('left', 'middle'), 4: ('center', 'middle'),
         5: ('right', 'middle'), 6: ('left', 'bottom'), 7: ('center', 'bottom'), 8: ('right', 'bottom')}
nodes = {}
unresolved = set()


def walk(go, rel):
    g = go.read()
    info = {'active': bool(g.m_IsActive)}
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
            # a disabled component draws nothing (an Image / Text switched off in the prefab, or a mask left off)
            if t.get('m_Enabled', 1) == 0:
                if isinstance(s, dict) or 'm_Text' in t: info['graphicOff'] = True
                continue
            m = t.get('m_Material')
            if isinstance(m, dict) and m.get('m_PathID') and m['m_PathID'] in objs:
                # the Graphic's material by name (its shader sits in another bundle): mat_common_add, *_disturb, *_dissolve …
                info['material'] = objs[m['m_PathID']].read().m_Name
            if '_minSize' in t or (t.get('m_FontData') or {}).get('m_BestFit'): info['bestFit'] = True   # a text that shrinks to fit its box
            if isinstance(s, dict) and 'm_Color' in t:
                info['color'] = [round(t['m_Color'][k], 4) for k in ('r', 'g', 'b', 'a')]
                sp = spr.get(s.get('m_PathID')) if not s.get('m_FileID') else None
                if sp:
                    info['sprite'] = sp['name']
                    info['spriteId'] = s['m_PathID']
                    info['spriteSize'] = sp['size']
                    # Image type 1 = Sliced (the sprite's border, left/bottom/right/top px), 2 = Tiled
                    if t.get('m_Type') in (1, 2):
                        b = objs[s['m_PathID']].read_typetree().get('m_Border') or {}
                        info['imageType'] = 'sliced' if t['m_Type'] == 1 else 'tiled'
                        info['border'] = [b.get('x', 0), b.get('y', 0), b.get('z', 0), b.get('w', 0)]
                elif s.get('m_PathID'):
                    unresolved.add(rel)
                    info['spriteMissing'] = True
                elif t.get('m_Type') is not None and 'm_FillAmount' in t:
                    info['solid'] = True        # an Image without a sprite: a plain rectangle in its colour
            if 'm_Padding' in t and 'm_Softness' in t: info['clip'] = True           # RectMask2D
            if 'm_ShowMaskGraphic' in t: info['clip'] = True                        # Mask
            if 'm_Text' in t:
                fd = t.get('m_FontData', {})
                info['text'] = True
                info['fontSize'] = fd.get('m_FontSize')
                h, v = ALIGN.get(fd.get('m_Alignment'), ('center', 'middle'))
                info['align'] = h
                info['valign'] = v
                info['color'] = [round(t['m_Color'][k], 4) for k in ('r', 'g', 'b', 'a')]
            if '_fontName' in t: info['font'] = t['_fontName']
            if 'm_HorizontalFit' in t and t['m_HorizontalFit'] == 2: info['fitWidth'] = True     # ContentSizeFitter: preferred width
            if 'm_Alpha' in t and 'm_Interactable' in t:
                info['group'] = True
                if t['m_Alpha'] < 0.999: info['alpha'] = round(t['m_Alpha'], 4)
    nodes[rel] = info
    for ch in kids(go):
        walk(ch, (rel + '/' if rel else '') + ch.read().m_Name)


walk(root, '')

clips_out = {}
skipped = set()
for spec in clip_arg.split(','):
    clip_name, _, anim_root = spec.partition('@')
    clip = next(o.read_typetree() for o in env.objects if o.type.name == 'AnimationClip' and o.read().m_Name == clip_name)
    fps = clip.get('m_SampleRate') or 30
    curves = {}
    L = 0.0

    def add(p, prop, keys):
        global L
        curves.setdefault(p, {})[prop] = keys
        if keys: L = max(L, keys[-1]['time'])
    for c in clip.get('m_FloatCurves') or []:
        if c['attribute'].startswith('_'):
            skipped.add(f"{clip_name}:{c['path']}:{c['attribute']}")
            continue
        add(c['path'], c['attribute'], c['curve']['m_Curve'])
    for c in clip.get('m_ScaleCurves') or []:
        ks = c['curve']['m_Curve']
        add(c['path'], 'scale.x', comp_keys(ks, 'x')); add(c['path'], 'scale.y', comp_keys(ks, 'y'))
    for c in clip.get('m_RotationCurves') or []:
        ks = c['curve']['m_Curve']
        add(c['path'], 'rot.z', comp_keys(ks, 'z')); add(c['path'], 'rot.w', comp_keys(ks, 'w'))
    for c in clip.get('m_PositionCurves') or []:
        ks = c['curve']['m_Curve']
        add(c['path'], 'm_AnchoredPosition.x', comp_keys(ks, 'x')); add(c['path'], 'm_AnchoredPosition.y', comp_keys(ks, 'y'))
    for c in clip.get('m_PPtrCurves') or []:
        skipped.add(f"{clip_name}:{c['path']}:{c['attribute']}")
    pre = anim_root + '/' if anim_root else ''
    n = int(round(L * fps)) + 1
    tracks = {}
    for p, props in curves.items():
        r = pre + p if p else anim_root
        if r not in nodes:
            skipped.add(f'{clip_name}:{p}:(no node)')
            continue
        out = {}
        for prop, keys in props.items():
            if prop == 'rot.w': continue
            vals = []
            for i in range(n):
                t = i / fps
                if prop == 'rot.z':
                    vals.append(round(math.degrees(2 * math.atan2(hermite(keys, t), hermite(props['rot.w'], t))), 3))
                else:
                    vals.append(round(hermite(keys, t), 4))
            # a track that holds one value all clip long is kept: it still overrides the node's own value
            out[prop] = vals
        tracks[r] = out
    clips_out[clip_name] = {'length': round(L, 4), 'fps': fps, 'tracks': tracks}

json.dump({'root': names[-1], 'nodes': nodes, 'clips': clips_out, 'skipped': sorted(skipped), 'unresolvedSprites': sorted(unresolved)},
          sys.stdout, separators=(',', ':'))
