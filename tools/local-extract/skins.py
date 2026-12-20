"""Operator outfits (时装) and animated illustrations (动态立绘, "Live2D") from the local client [CUSTOM 2026-11-28: the
owner's request — "update the extractor to include all relevant outfits to our project … there are live 2d skins as well"].

For every outfit skin_list.json names (skin_list_build.py: the roster's outfits in the official skin table), from the
install's own bundles:

  skinpack/<charId>.ab
    arts/characters/<charId>/illust_<name>.prefab      the outfit's 立绘: its Sprite's texture with the [alpha] mask
                                                       applied (chararts.compose), and the placement every screen
                                                       drops it at (chararts.layouts: RectTransform `ui`, the
                                                       `_skinOffset` `offset`, ILLUST_OFFSET / ILLUST_SIZE `battle`)
    battle/prefabs/skins/character/<charId>/<name>.prefab
                                                       the battle model: its Front / Back Spine renderers (skeleton,
                                                       atlas, straight pages — extract.write_spine) and everything the
                                                       prefab says the game does differently for this outfit:
                                                         CharacterAnimator   _animations (anim key → clip), _spineSkins,
                                                                             _spineScale, the _front / _back point table
                                                         FaceSwitcher        its transform (the model's place and scale)
                                                         BoneFollower        the bone of each mount point
                                                         CharacterSkinHooker _replaceEffectPairs (effect → the outfit's
                                                                             own), _fakeProjectileConfigs
                                                         CharacterAudioHooker _replaceAudioPairs (sound signal → its own)
                                                         CharacterSkin       _overrideEffects
  skinpack/<tokenId>.ab                                the outfit's summons (skin table tokenSkinMap), the same way
  spritepack/ui_char_avatar_*.ab, char_portrait_*.ab   the outfit's avatar and half-body portrait sprites
  arts/dynchars/<name>.ab                              the animated illustration: dyn_illust_<name> — its Spine skeleton,
                                                       atlas and pages, and the prefab's frame (the root's position, the
                                                       DynIllust camera size / max size / placements `_adjustes`, the
                                                       start animation) — of an outfit, or of the operator's own 精英二
                                                       picture (`own` records)
  chararts/<charId>.ab                                 the operator's own battle prefab, read the same way (`base`): what
                                                       the outfit's is compared with (skins-meta.mjs)

Files go under <out>/ as
  char/skin/<stem>.webp                       the 立绘 (its ui / offset / battle placement, like char/art, in the record)
  char/skin-avatar/<stem>.png, char/skin-portrait/<stem>.png
  spine/skin/<stem>/front|back/…              the battle model            (group spine/skin/<stem>/<face>)
  spine/skin-token/<tokenStem>/front|back/…   a summon's model            (group spine/skin-token/<tokenStem>/<face>)
  dyn/illust/<stem>/…                         the animated illustration   (group dyn/illust/<stem>)
`stem` is the skin id as a file name (`@`, `#` → `_`: a `#` cannot be in an asset URL); atlas pages are renamed the same.

export() returns the raw records ({'skins': {skinId: …}, 'base': {charId: prefab}}); skins-meta.mjs turns them into
data/local-assets.json chars[<charId>].skins[<skinId>] (the manifest the client reads) and the audit report.

Everything is (c) Hypergryph; for private, non-commercial fan use only.
"""
import json
import os
import re
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import abroots  # noqa: E402  (default_workers)
import chararts

ROOT = Path(__file__).resolve().parents[2]
LIST = Path(__file__).resolve().parent / 'skin_list.json'
ART_SUB, AVATAR_SUB, PORTRAIT_SUB = 'char/skin', 'char/skin-avatar', 'char/skin-portrait'
SPINE_SUB, TOKEN_SUB, DYN_SUB = 'spine/skin', 'spine/skin-token', 'dyn/illust'
SUBS = (ART_SUB, AVATAR_SUB, PORTRAIT_SUB, SPINE_SUB, TOKEN_SUB, DYN_SUB)
ART_QUALITY = chararts.ART_QUALITY
# [CUSTOM 2026-11-28] an animated illustration's pages (up to 4096²: 5–6 MB as a PNG) as WebP — the client's own textures
# are block-compressed already; `exact` keeps the colour under transparent pixels (a straight-alpha page sampled
# bilinearly must not pick up black there)
DYN_WEBP = {'quality': 92, 'alpha_quality': 100, 'method': 4, 'exact': True}
PICTURES = {'avatar': ('spritepack/ui_char_avatar_*.ab', AVATAR_SUB), 'portrait': ('spritepack/char_portrait_*.ab', PORTRAIT_SUB)}


def stem_of(name):
    return re.sub(r'[^A-Za-z0-9_.\-]+', '_', name).strip('_')


def skin_list(path=LIST):
    try:
        return json.loads(Path(path).read_text(encoding='utf-8')).get('skins') or []
    except (OSError, ValueError):
        return []


def find_bundle(roots, rel):
    for root in roots:
        f = Path(root) / rel
        if f.is_file():
            return f
    return None


def _r(v, nd=4):
    try:
        return round(float(v), nd)
    except (TypeError, ValueError):
        return 0.0


def _xy(v, nd=4):
    return [_r((v or {}).get('x'), nd), _r((v or {}).get('y'), nd)]


def read_prefab(root_obj, objects):
    """What a battle prefab (an outfit's skins/character/<…>.prefab, an operator's defaultskin.prefab) holds — see the
    module header. → {'animations': {animKey: clip}, 'spineSkins': {key: [paths]}, 'spineScale', 'switcher': {'pos',
    'scale'}, 'sides': {'front'|'back': {'sda': PPtr, 'muzzle': bone, 'sp': [bone|None], 'hit': [x, y], 'head': [x, y],
    'initialSkin'}}, 'effects': {from: to}, 'projectiles': [{from, graphic, logic, muzzle}], 'audio': [[fromSignal,
    fromSub, toSignal, toSub]], 'overrides': {key: value}}"""
    def local(pptr):
        return objects.get(pptr.get('m_PathID')) if isinstance(pptr, dict) and pptr.get('m_PathID') and not pptr.get('m_FileID') else None

    nodes = {}   # transform path id → {'name', 'pos', 'scale', 'bone', 'parent', 'spine': tt|None}
    out = {'animations': {}, 'spineSkins': {}, 'spineScale': 1.0, 'switcher': None, 'sides': {}, 'effects': {},
           'projectiles': [], 'audio': [], 'overrides': {}}
    tables = {}

    def walk(go_obj, parent, depth):
        go = go_obj.read_typetree()
        node = {'name': go.get('m_Name') or '', 'pos': [0, 0], 'scale': [1, 1], 'bone': None, 'parent': parent, 'spine': None,
                'switcher': False}
        tr = None
        for c in go.get('m_Component') or []:
            o = local(c.get('component'))
            if o is None:
                continue
            kind = o.type.name
            if kind in ('Transform', 'RectTransform'):
                tr = o
                t = o.read_typetree()
                node['pos'], node['scale'] = _xy(t.get('m_LocalPosition')), _xy(t.get('m_LocalScale'))
                node['z'] = _r((t.get('m_LocalPosition') or {}).get('z'))
            elif kind == 'MonoBehaviour':
                try:
                    tt = o.read_typetree()
                except Exception:  # noqa: BLE001 (a script without a readable type tree)
                    continue
                if 'boneName' in tt and tt.get('boneName'):
                    node['bone'] = tt['boneName']
                if tt.get('skeletonDataAsset', {}).get('m_PathID'):
                    node['spine'] = tt
                if '_switchTime' in tt:
                    node['switcher'] = True
                if isinstance(tt.get('_animations'), list):
                    for a in tt['_animations']:
                        if isinstance(a, dict) and a.get('animKey'):
                            out['animations'][a['animKey']] = a.get('animName') or ''
                    for s in tt.get('_spineSkins') or []:
                        if isinstance(s, dict) and s.get('skinKey'):
                            out['spineSkins'][s['skinKey']] = list(s.get('skinPaths') or [])
                    out['spineScale'] = _r(tt.get('_spineScale', 1))
                    for key, side in (('_front', 'front'), ('_back', 'back')):
                        if isinstance(tt.get(key), dict) and 'specialPoint0' in tt[key]:
                            tables[side] = tt[key]
                if isinstance(tt.get('_replaceEffectPairs'), list):
                    for p in tt['_replaceEffectPairs']:
                        if isinstance(p, dict) and p.get('fromEffect'):
                            out['effects'][p['fromEffect']] = p.get('toEffect') or ''
                    for p in tt.get('_fakeProjectileConfigs') or []:
                        if isinstance(p, dict) and p.get('originProjectileKey'):
                            out['projectiles'].append({'from': p['originProjectileKey'], 'graphic': p.get('graphicProjectileKey') or '',
                                                       'logic': p.get('logicProjecitleKey') or '', 'muzzle': p.get('_fakeMuzzlePoint', 0),
                                                       'on': bool(tt.get('_useFakeProjectile'))})
                if isinstance(tt.get('_replaceAudioPairs'), list):
                    for p in tt['_replaceAudioPairs']:
                        if isinstance(p, dict) and p.get('fromSignal'):
                            row = [p.get('fromSignal') or '', p.get('fromSubsignal') or '', p.get('toSignal') or '', p.get('toSubSignal') or '']
                            if p.get('targetSkin'):
                                row.append(p['targetSkin'])
                            out['audio'].append(row)
                if isinstance(tt.get('_overrideEffects'), list):
                    for p in tt['_overrideEffects']:
                        if isinstance(p, dict) and (p.get('Key') or p.get('key')):
                            out['overrides'][p.get('Key') or p.get('key')] = p.get('Value') or p.get('value') or ''
        if tr is None:
            return
        nodes[tr.path_id] = node
        if depth >= 12:
            return
        for ch in tr.read_typetree().get('m_Children') or []:
            t = local(ch)
            g = local(t.read_typetree().get('m_GameObject')) if t is not None else None
            if g is not None:
                walk(g, tr.path_id, depth + 1)

    walk(root_obj, None, 0)
    sw = next((n for n in nodes.values() if n['switcher']), None)
    if sw:
        out['switcher'] = {'pos': sw['pos'], 'scale': sw['scale']}
    by_name = {}
    for pid, n in nodes.items():
        by_name.setdefault(n['name'], []).append((pid, n))

    def side_of(pid):
        """The model side ('front' / 'back') a node hangs under, or None (a point shared by both)."""
        seen = 0
        while pid in nodes and seen < 16:
            name = nodes[pid]['name']
            if name in ('Front', 'Spine'):
                return 'front'
            if name == 'Back':
                return 'back'
            pid, seen = nodes[pid]['parent'], seen + 1
        return None

    for pid, n in nodes.items():
        if n['spine'] is None or n['name'] not in ('Front', 'Back', 'Spine'):
            continue
        side = 'back' if n['name'] == 'Back' else 'front'
        if side in out['sides']:
            continue
        d = {'sda': n['spine']['skeletonDataAsset'], 'initialSkin': n['spine'].get('initialSkinName') or '',
             'animation': n['spine'].get('_animationName') or ''}
        table = tables.get(side) or {}

        def point(key):
            p = (table.get(key) or {}).get('m_PathID')
            return nodes.get(p) if p else None

        mz = point('muzzlaTransform')
        if mz is None:
            mz = next((x for p, x in sum((by_name.get(k, []) for k in ('MuzzlePoint', 'Muzzle_Point', 'Muzzle')), []) if side_of(p) in (side, None)), None)
        if mz is not None and mz.get('bone'):
            d['muzzle'] = mz['bone']
        sp = []
        for i in range(16):
            x = point(f'specialPoint{i}')
            if x is None:
                x = next((y for nm in (f'SpecialPoint{i}', f'SpecialPoint_{i}', f'Special{i}', f'Special_{i}') for p, y in by_name.get(nm, []) if side_of(p) in (side, None)), None)
            sp.append(x['bone'] if x is not None and x.get('bone') else None)
        while sp and sp[-1] is None:
            sp.pop()
        if sp:
            d['sp'] = sp
        for key, name, k in (('hitTransform', 'HitPoint', 'hit'), ('headTransform', 'HeadPoint', 'head')):
            x = point(key)
            if x is None:
                x = next((y for p, y in by_name.get(name, []) if side_of(p) in (side, None)), None)
            if x is not None:
                d[k] = [_r(x['pos'][0], 3), _r(x['pos'][1], 3)]
        out['sides'][side] = d
    return out


def prefab_public(info):
    """read_prefab without the bundle references (what the raw record keeps)."""
    if not info:
        return None
    d = {k: v for k, v in info.items() if k != 'sides'}
    d['sides'] = {s: {k: v for k, v in x.items() if k != 'sda'} for s, x in info.get('sides', {}).items()}
    return d


def _sprite_art(env, name):
    """The RGBA picture of the Sprite `name` (else of its reduced `<name>b`): its texture with its alpha texture — the
    Sprite's own, else the bundle's `<texture>[alpha]` of the same picture — applied. → (image, used name) or (None, None).
    An outfit's bundle holds other textures of the same name (its battle model's pages), so the Sprite decides."""
    from PIL import Image
    sprites, alphas = {}, {}
    for o in env.objects:
        if o.type.name == 'Sprite':
            try:
                sp = o.read()
                sprites.setdefault(sp.m_Name, sp)
            except Exception:  # noqa: BLE001
                continue
    for key in (name, name + 'b'):
        sp = sprites.get(key)
        if sp is None:
            continue
        try:
            tex = sp.m_RD.texture.read()
        except Exception:  # noqa: BLE001
            continue
        img = tex.image
        alpha = None
        try:
            at = sp.m_RD.alphaTexture
            if at and at.path_id:
                alpha = at.read().image
        except Exception:  # noqa: BLE001
            alpha = None
        # a picture with an alpha channel of its own (the newer illustrations: transparent around the figure) needs no
        # mask; one stored opaque (a BC7 page with a stray alpha value here and there) takes its `<name>[alpha]` mask —
        # the illustration's own (under arts/characters, half the picture's size or more), never the battle model's page
        # mask of the same name (512², under battle/prefabs)
        own_alpha = False
        if img.mode == 'RGBA':
            hist = img.getchannel('A').resize((64, 64)).histogram()
            own_alpha = sum(hist[:128]) > 0.03 * 64 * 64
        if alpha is None and not own_alpha:
            if not alphas:
                for o in env.objects:
                    if o.type.name == 'Texture2D':
                        d = o.read()
                        if d.m_Name.endswith('[alpha]') and '/battle/' not in (o.container or '') and '/building/' not in (o.container or ''):
                            alphas.setdefault(d.m_Name, []).append(d)
            cands = sorted((a for a in alphas.get(key + '[alpha]', [])
                            if a.m_Width <= tex.m_Width and a.m_Width * 2 >= tex.m_Width and a.m_Width * tex.m_Height == a.m_Height * tex.m_Width),
                           key=lambda a: -a.m_Width)
            if cands:
                alpha = cands[0].image
        if alpha is not None:
            out = img.convert('RGB')
            a = alpha.convert('L')
            if a.size != out.size:
                a = a.resize(out.size, Image.BICUBIC)
            out.putalpha(a)
        else:
            out = img.convert('RGBA')
        return out, key
    return None, None


def _layout(env, illust_name):
    """chararts.layouts for one prefab name (`illust_<name>`, its reduced `…b` answering when the full one is absent)."""
    objs = {o.path_id: o for o in env.objects}
    best = None
    for o in env.objects:
        if o.type.name != 'GameObject':
            continue
        t = o.read_typetree()
        name = t.get('m_Name') or ''
        if name not in (illust_name, illust_name + 'b'):
            continue
        rec = {'ui': None, 'offset': None, 'battle': None}
        for c in t.get('m_Component') or []:
            co = objs.get(c['component']['m_PathID'])
            if co is None:
                continue
            if co.type.name == 'RectTransform':
                ct = co.read_typetree()
                p, sz = ct['m_AnchoredPosition'], ct['m_SizeDelta']
                pv, sc = ct.get('m_Pivot') or {'x': .5, 'y': .5}, ct.get('m_LocalScale') or {'x': 1, 'y': 1}
                w, h = sz['x'] * sc['x'], sz['y'] * sc['y']
                rec['ui'] = [round(p['x'] + (.5 - pv['x']) * w, 2), round(p['y'] + (.5 - pv['y']) * h, 2), round(w, 2), round(h, 2)]
            elif co.type.name == 'MonoBehaviour':
                try:
                    ct = co.read_typetree()
                except Exception:  # noqa: BLE001
                    continue
                vals = {v.get('key'): v.get('value') for v in ct.get('_values') or [] if isinstance(v, dict)}
                if 'ILLUST_OFFSET' in vals and 'ILLUST_SIZE' in vals:
                    try:
                        ox, oy = (float(n) for n in str(vals['ILLUST_OFFSET']).split(',')[:2])
                        sw, sh = (float(n) for n in str(vals['ILLUST_SIZE']).split(',')[:2])
                        rec['battle'] = [round(ox, 2), round(oy, 2), round(sw, 2), round(sh, 2)]
                    except ValueError:
                        pass
                so = ct.get('_skinOffset')
                if so:
                    rec['offset'] = [round(so['position']['x'], 2) if so.get('enablePos') else None,
                                     round(so['position']['y'], 2) if so.get('enablePos') else None,
                                     round(so['size']['x'], 2) if so.get('enableSize') else None]
        if rec['ui'] and (name == illust_name or best is None):
            best = rec
    return best


def _write_model(objects, info, sub_root, label, out_root, manifest, log, write_spine):
    """The Front / Back models of a read_prefab result under <sub_root>/<face>/ → {'front': {'group', 'skel', 'atlas',
    'textures'}, …} (a face that fails is left out)."""
    spine = {}
    for face, side in (info or {}).get('sides', {}).items():
        sda = objects.get(side['sda'].get('m_PathID')) if not side['sda'].get('m_FileID') else None
        if sda is None:
            log(f'  warn {label}: {face} skeleton is in another bundle')
            continue
        sub = f'{sub_root}/{face}'
        manifest.pop(sub, None)
        n = write_spine(objects, sda.read_typetree(), sub, label, out_root, manifest, log, safe_pages=True)
        if not n:
            continue
        files = manifest[sub]
        skel = next((k for k in files if k.endswith(('.skel', '.json'))), None)
        if skel is None:
            continue
        stem = skel.rsplit('.', 1)[0]
        spine[face] = {'group': sub, 'skel': files[skel]['path'], 'atlas': files[stem + '.atlas']['path'],
                       'textures': [files[k]['path'] for k in sorted(files) if k.endswith('.png')], 'files': n}
        if files[skel].get('mix'):
            spine[face]['mix'] = files[skel]['mix']   # [CUSTOM 2026-12-20] its clip blends (extract.py spine_mix)
    return spine


def _dyn(env, dyn_id, stem, out_root, manifest, log, write_spine):
    """The animated illustration prefab `dyn_id` of a dynchars bundle → its record, or None."""
    objects = {o.path_id: o for o in env.objects}
    # (the bundle's paths are lower case, the table's ids are not: …_ambienceSynesthesia#4)
    ref = next((v for k, v in env.container.items() if k.lower().endswith(f'/{dyn_id.lower()}.prefab')), None)
    if ref is None:
        return None
    go = ref.read_typetree()
    rec = {'pos': [0, 0], 'scale': [1, 1], 'camera': None, 'max': None, 'adjust': [], 'animation': 'Idle', 'loop': True, 'timeScale': 1}
    sda = None
    for c in go.get('m_Component') or []:
        o = objects.get((c.get('component') or {}).get('m_PathID'))
        if o is None:
            continue
        if o.type.name in ('Transform', 'RectTransform'):
            t = o.read_typetree()
            rec['pos'], rec['scale'] = _xy(t.get('m_LocalPosition'), 3), _xy(t.get('m_LocalScale'), 4)
        elif o.type.name == 'MonoBehaviour':
            try:
                tt = o.read_typetree()
            except Exception:  # noqa: BLE001
                continue
            if tt.get('skeletonDataAsset', {}).get('m_PathID') and sda is None:
                sda = objects.get(tt['skeletonDataAsset']['m_PathID'])
                rec['animation'] = tt.get('_animationName') or 'Idle'
                rec['loop'] = bool(tt.get('loop', 1))
                rec['timeScale'] = _r(tt.get('timeScale', 1))
                rec['initialSkin'] = tt.get('initialSkinName') or ''
            if '_cameraSize' in tt:
                rec['camera'] = _r(tt.get('_cameraSize'), 3)
                rec['max'] = [_r((tt.get('_maxSize') or {}).get('x'), 1), _r((tt.get('_maxSize') or {}).get('y'), 1)]
                rec['adjust'] = [[_r(a['offset']['x'], 2), _r(a['offset']['y'], 2), _r(a['size']['x'], 2), _r(a['size']['y'], 2)]
                                 for a in tt.get('_adjustes') or [] if isinstance(a, dict) and a.get('offset') and a.get('size')]
    if sda is None:
        log(f'  warn {dyn_id}: no Spine renderer on its prefab')
        return None
    sub = f'{DYN_SUB}/{stem}'
    manifest.pop(sub, None)
    sda_tree = sda.read_typetree()
    rec['unit'] = _r(sda_tree.get('scale', 0.01), 5)
    n = write_spine(objects, sda_tree, sub, dyn_id, out_root, manifest, log, safe_pages=True, page_webp=DYN_WEBP)
    if not n:
        return None
    files = manifest[sub]
    skel = next((k for k in files if k.endswith(('.skel', '.json'))), None)
    base = skel.rsplit('.', 1)[0]
    rec.update({'group': sub, 'skel': files[skel]['path'], 'atlas': files[base + '.atlas']['path'],
                'textures': [files[k]['path'] for k in sorted(files) if k.endswith(('.png', '.webp'))], 'files': n})
    return rec


def _one_char(job):
    """One operator's outfits (its skin pack, its outfits' models and animated illustrations, its own battle prefab)
    → (raw skins, raw base, files written, bundles not found, log lines). Top-level so a worker process can run it:
    it reads this operator's bundles and writes this operator's files only."""
    import aklz4  # noqa: F401  (registers the LZ4AK decoder)
    import UnityPy
    from extract import write_spine
    cid, skins, roots, out_root, base = job
    roots, out_root = [Path(r) for r in roots], Path(out_root)
    raw = {'skins': {}, 'base': {}}
    total, missing, lines, manifest = 0, [], [], {}
    log = lines.append
    outfits = [s for s in skins if not s.get('own')]
    env = None
    if outfits:
        path = find_bundle(roots, f'skinpack/{cid}.ab')
        if path is None:
            missing.append(f'skinpack/{cid}.ab')
        else:
            try:
                env = UnityPy.load(str(path))
            except Exception as err:  # noqa: BLE001
                log(f'  warn skinpack/{cid}.ab: {err}')
    objects = {o.path_id: o for o in env.objects} if env is not None else {}
    for s in outfits:
        rec = {k: s[k] for k in ('id', 'char', 'stem', 'sort', 'name', 'group', 'i18n') if k in s}
        if s.get('drawer'):
            rec['drawer'] = s['drawer']
        raw['skins'][s['id']] = rec
        if env is None:
            continue
        stem = s['stem']
        # the 立绘
        name = s['illust'].removeprefix('illust_')
        try:
            img, used = _sprite_art(env, name)
        except Exception as err:  # noqa: BLE001
            img, used = None, None
            log(f'  warn {s["id"]}: illustration unreadable ({err})')
        if img is not None:
            target = out_root / ART_SUB / f'{stem}.webp'
            img.save(target, 'WEBP', quality=ART_QUALITY, alpha_quality=95, method=4)
            entry = {'path': f'/assets/local/{ART_SUB}/{stem}.webp', 'w': img.width, 'h': img.height, 'kind': 'Texture2D',
                     'char': cid, 'skin': s['id']}
            if used.endswith('b') and not name.endswith('b'):
                entry['reduced'] = True
            lay = _layout(env, s['illust'])
            if lay:
                for k in ('ui', 'offset', 'battle'):
                    if lay.get(k):
                        entry[k] = lay[k]
            manifest.setdefault(ART_SUB, {})[stem] = entry
            rec['art'] = entry
            total += 1
        else:
            log(f'  {s["id"]}: no illustration sprite {name}')
        # the battle model and what its prefab changes
        # ([CUSTOM 2026-11-28] (owner: "for the mostima outfit i'm using … the in game model looks the same as base
        # outfit mostima") the container paths are lower case — char_213_mostma_ambiencesynesthesia#6.prefab — while
        # the skin table spells the id ambienceSynesthesia#6: compared case-sensitively, the 16 音律联觉 outfits got no
        # battle model and kept the operator's)
        want = f'/{s["battle"].lower()}.prefab'
        ref = next((v for k, v in env.container.items() if k.lower().endswith(want) and '/battle/prefabs/skins/' in k.lower()), None)
        if ref is None:
            log(f'  {s["id"]}: no battle prefab {s["battle"]}')
        else:
            try:
                info = read_prefab(ref, objects)
                spine = _write_model(objects, info, f'{SPINE_SUB}/{stem}', s['id'], out_root, manifest, log, write_spine)
                rec['prefab'] = prefab_public(info)
                if spine:
                    rec['spine'] = spine
                    total += sum(x['files'] for x in spine.values())
            except Exception as err:  # noqa: BLE001
                log(f'  warn {s["id"]}: battle prefab unreadable ({err})')
    # the outfits' summons
    for s in outfits:
        for tid, tskin in (s.get('tokens') or {}).items():
            tpath = find_bundle(roots, f'skinpack/{tid}.ab')
            if tpath is None:
                missing.append(f'skinpack/{tid}.ab')
                continue
            try:
                tenv = UnityPy.load(str(tpath))
                tobjs = {o.path_id: o for o in tenv.objects}
                ref = next((v for k, v in tenv.container.items() if k.lower().endswith(f'/{tskin.lower()}.prefab') and '/battle/prefabs/' in k.lower()), None)
                if ref is None:
                    log(f'  {s["id"]}: no prefab {tskin} in skinpack/{tid}.ab')
                    continue
                info = read_prefab(ref, tobjs)
                tstem = stem_of(tskin)
                spine = _write_model(tobjs, info, f'{TOKEN_SUB}/{tstem}', tskin, out_root, manifest, log, write_spine)
                if spine:
                    raw['skins'][s['id']].setdefault('tokens', {})[tid] = {'skin': tskin, 'stem': tstem, 'spine': spine,
                                                                           'prefab': prefab_public(info)}
                    total += sum(x['files'] for x in spine.values())
            except Exception as err:  # noqa: BLE001
                log(f'  warn {s["id"]}: summon {tskin} unreadable ({err})')
    # the animated illustrations (an outfit's, the operator's own 精英二)
    for s in skins:
        if not s.get('dyn'):
            continue
        rel = f'arts/dynchars/{s["dyn"].removeprefix("dyn_illust_").lower()}.ab'
        dpath = find_bundle(roots, rel)
        if dpath is None:
            missing.append(rel)
            continue
        try:
            denv = UnityPy.load(str(dpath))
            d = _dyn(denv, s['dyn'], s['stem'], out_root, manifest, log, write_spine)
        except Exception as err:  # noqa: BLE001
            d = None
            log(f'  warn {s["id"]}: animated illustration unreadable ({err})')
        if d:
            total += d['files']
            if s.get('own'):
                raw['skins'][s['id']] = {'id': s['id'], 'char': cid, 'stem': s['stem'], 'own': True, 'dyn': d}
            else:
                raw['skins'][s['id']]['dyn'] = d
    # the operator's own battle prefab (what its outfits are compared with)
    if base and outfits:
        bpath = find_bundle(roots, f'chararts/{cid}.ab')
        if bpath is not None:
            try:
                benv = UnityPy.load(str(bpath))
                ref = next((v for k, v in benv.container.items() if k.endswith(f'/{cid}/defaultskin.prefab')), None)
                if ref is not None:
                    raw['base'][cid] = prefab_public(read_prefab(ref, {o.path_id: o for o in benv.objects}))
            except Exception as err:  # noqa: BLE001
                log(f'  warn chararts/{cid}.ab: {err}')
    log(f'skins {cid}: {len(outfits)} outfits')
    return raw, total, missing, lines


def export(ab_root, out_root, manifest, log, ids=None, base=True, workers=None):
    """Extract every listed outfit (of the operators `ids`, else all). → ({'skins': {skinId: raw}, 'base': {charId:
    prefab}}, file count). `base`: also read the operators' own battle prefabs (chararts), for the audit."""
    import aklz4  # noqa: F401  (registers the LZ4AK decoder)
    import UnityPy

    out_root = Path(out_root)
    # (the files of the outfits are not listed in the manifest's `groups` — ~2,800 entries the client would download and
    # never read: every one of them is named by its outfit's record under `chars`, which is what the client reads)
    manifest = {}
    roots = chararts.bundle_roots(ab_root)
    listed = [s for s in skin_list() if ids is None or s['char'] in ids]
    raw = {'skins': {}, 'base': {}}
    total, missing = 0, []
    by_char = {}
    for s in listed:
        by_char.setdefault(s['char'], []).append(s)
    for sub in (ART_SUB, AVATAR_SUB, PORTRAIT_SUB):
        (out_root / sub).mkdir(parents=True, exist_ok=True)

    # [CUSTOM 2026-12-12] (owner: "make everything multi core") the operators side by side: each one's outfits come from
    # its own bundles and go to its own files (_one_char); the results are joined in the operators' order
    jobs = [(cid, skins, [str(r) for r in roots], str(out_root), base) for cid, skins in sorted(by_char.items())]
    workers = workers or abroots.default_workers()
    if workers > 1 and len(jobs) > 4:
        with ProcessPoolExecutor(max_workers=workers) as pool:
            results = list(pool.map(_one_char, jobs, chunksize=2))
    else:
        results = [_one_char(j) for j in jobs]
    for part, n, miss, lines in results:
        raw['skins'].update(part['skins'])
        raw['base'].update(part['base'])
        total += n
        missing += miss
        for line in lines:
            log(line)

    # avatars and half-body portraits (sprite packs shared by every operator)
    wanted = {}
    for s in listed:
        if s.get('own') or s['id'] not in raw['skins']:
            continue
        for kind in PICTURES:
            if s.get(kind):
                wanted.setdefault(kind, {})[s[kind]] = s
    for kind, (glob, sub) in PICTURES.items():
        left = dict(wanted.get(kind) or {})
        for root in roots:
            for bundle in sorted(Path(root).glob(glob)):
                if not left:
                    break
                try:
                    env = UnityPy.load(str(bundle))
                except Exception as err:  # noqa: BLE001
                    log(f'  warn {bundle.name}: {err}')
                    continue
                for obj in env.objects:
                    if obj.type.name != 'Sprite':
                        continue
                    try:
                        sprite = obj.read()
                        s = left.get(sprite.m_Name)
                        if s is None:
                            continue
                        img = sprite.image
                        target = out_root / sub / f'{s["stem"]}.png'
                        img.save(target)
                        url = f'/assets/local/{sub}/{s["stem"]}.png'
                        manifest.setdefault(sub, {})[s['stem']] = {'path': url, 'w': img.width, 'h': img.height, 'kind': 'Sprite'}
                        raw['skins'][s['id']][kind] = url
                        del left[sprite.m_Name]
                        total += 1
                    except Exception as err:  # noqa: BLE001 (one unreadable sprite must not hide the rest)
                        log(f'  warn {bundle.name} sprite: {err}')
        if left:
            log(f'  {kind}: {len(left)} not in the sprite packs: {" ".join(sorted(left)[:8])}{" …" if len(left) > 8 else ""}')
    if missing:
        uniq = sorted(set(missing))
        log(f'  skins: {len(uniq)} bundles not in this install: {" ".join(uniq[:10])}{" …" if len(uniq) > 10 else ""}')
    done = [s for s in raw['skins'].values() if s.get('spine') or s.get('art') or s.get('dyn')]
    log(f'skins: {len(done)} of {len(listed)} listed looks extracted ({total} files)')
    return raw, total


def finish(raw, out_root, root, log):
    """The manifest records of export()'s raw result: skins-meta.mjs reads each model (clip names, durations, strike
    frames, bounds), carries the operator's own animation roles over through the two prefabs' anim-key tables and writes
    the audit (.cache/skins-audit.json). → {charId: {'skins': {skinId: record}, 'dynE2'?: record}}"""
    import subprocess
    cache = Path(root) / '.cache'
    cache.mkdir(parents=True, exist_ok=True)
    raw_path = cache / 'local-skins.json'
    # a partial run (--skin-ids) keeps the other operators' raw records for the audit
    try:
        prev = json.loads(raw_path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        prev = {}
    merged = {'skins': {**(prev.get('skins') or {}), **raw['skins']}, 'base': {**(prev.get('base') or {}), **raw['base']}}
    raw_path.write_text(json.dumps(merged, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    tool = Path(__file__).with_name('skins-meta.mjs')
    out = subprocess.check_output(['node', str(tool), '--raw', str(raw_path), '--root', str(root), '--out', str(out_root),
                                   '--only', ','.join(sorted(raw['skins']))], timeout=1800)
    doc = json.loads(out)
    for line in doc.get('log') or []:
        log(line)
    return doc.get('chars') or {}
