"""Full-size operator illustrations (立绘) for the room's seat cards and the operator card's side banner [CUSTOM: the
owner's request of 2026-11-22 — "the assistant banners still look kind of blurry … i suspect low quality source"].

The art the client drew before (data/assets.json chars[].art, public/assets/char/art/*.webp) was 1024² — the chararts
bundles' reduced copies (`<charId>_1b`) or full pictures scaled down — saved as lossy WebP by hand, with no tool behind
it. This module reads the install's own chararts/<charId>.ab of every roster operator (data/assets.json chars and data/chess.json charIds):

  * the picture: Texture2D `<charId>_1` (E0–E1) and `<charId>_2` (E2) — 1304² to 2560² — else its reduced `<name>b`
    copy when a bundle lacks the full one;
  * its transparency: the separate `<name>[alpha]` mask the game's shader samples (a full picture's mask is often half
    its size: scaled up bicubic), else the texture's own alpha channel.

  * its placement: the illust_<name> prefab's RectTransform — anchoredPosition and sizeDelta in the game's UI units,
    the frame every screen drops the picture into (the room's seat card: ui/autochess/[uc]autochessouter.ab
    player_solt_item_room _illustContainer) — and its _skinOffset component's alternative placement.

  * [CUSTOM 2026-11-25] its battle placement: the prefab's StoreValueComponent ILLUST_OFFSET / ILLUST_SIZE, which the
    battle's operator card (UICharacterInfoPanel._LoadIllust) writes over the RectTransform.

  char/art/<charId>_1.webp, char/art/<charId>_2.webp   manifest entry {path, w, h, kind, char, elite, ui: [x, y, w, h],
                                                       offset: [x, y, size], battle: [x, y, w, h]}

Every picture keeps the texture's own size (1024² to 2796²): the game's placements enlarge many of them on the seat card
(an E2 picture often past 1.2×), so a cap blurs them. [ASSUMED] the WebP quality ART_QUALITY.

Everything is (c) Hypergryph; for private, non-commercial fan use only.
"""
import json
import os
import re
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import abroots  # noqa: E402  [CUSTOM 2026-12-11] the client's two bundle roots read as one

SUB = 'char/art'
BUNDLE_DIR = 'chararts'
ART_MAX = None  # [CUSTOM 2026-11-22] (owner: "why do you cap pixel count?") no cap: every picture at its own size
ART_QUALITY = 90
CHAR = re.compile(r'^char_[0-9]+_[a-z0-9]+$')
ROOT = Path(__file__).resolve().parents[2]


def roster(root=ROOT):
    """Every operator the client draws: data/assets.json chars (every version's roster) and data/chess.json charIds."""
    ids = set()
    for name in ('assets.json', 'chess.json'):
        try:
            doc = json.loads((Path(root) / 'data' / name).read_text(encoding='utf-8'))
        except (OSError, ValueError):
            continue
        if name == 'assets.json':
            ids.update(k for k in (doc.get('chars') or {}) if CHAR.fullmatch(k))
        else:
            rows = doc.values() if isinstance(doc, dict) else doc
            ids.update(str(r.get('charId')) for r in rows if isinstance(r, dict) and CHAR.fullmatch(str(r.get('charId') or '')))
    return sorted(ids)


def bundle_roots(ab_root):
    """The hot-update root and the install's StreamingAssets root beside it (a few operators ship only in the latter).
    [CUSTOM 2026-11-25] (owner's run of --only char/art --game <install dir>: "no bundle for 229 operators") whichever
    of the two the AB root is, the other is added: most chararts ship in PersistentData/Bundles (the hot update), which
    comes first."""
    return abroots.roots(ab_root)  # [CUSTOM 2026-12-11] the shared lookup (abroots.py)


def find_bundle(roots, cid):
    for root in roots:
        f = root / BUNDLE_DIR / f'{cid}.ab'
        if f.is_file():
            return f
    return None


def compose(textures, name):
    """The RGBA picture of `name` (its full texture, else its `b` copy) with its [alpha] mask applied, and the texture
    name used; (None, None) if absent. `textures` maps a name to a callable decoding it (decoding is the slow part)."""
    from PIL import Image
    for key in (name, name + 'b'):
        tex = textures.get(key)
        if tex is None:
            continue
        mask = textures.get(key + '[alpha]')
        if mask is not None:
            img = tex().convert('RGB')
            a = mask().convert('L')
            if a.size != img.size:
                a = a.resize(img.size, Image.BICUBIC)
            img.putalpha(a)
        else:
            img = tex().convert('RGBA')
        if ART_MAX and max(img.size) > ART_MAX:
            s = ART_MAX / max(img.size)
            img = img.resize((round(img.width * s), round(img.height * s)), Image.LANCZOS)
        return img, key
    return None, None


def layouts(env, cid):
    """Each illust prefab's placement: {'<charId>_1': {'ui': [x, y, w, h], 'offset': [x, y, size]|None}, …} — the
    illust_<name> GameObject's RectTransform (its rect's centre — anchoredPosition moved from the pivot — and its
    sizeDelta × localScale; the anchors are the centre in every prefab) and its
    _skinOffset component when it has one (an alternative placement; enablePos / enableSize honoured). A `b` prefab
    (the reduced copy) answers for its full one when the bundle lacks it."""
    objs = {o.path_id: o for o in env.objects}
    out = {}
    for o in env.objects:
        if o.type.name != 'GameObject':
            continue
        t = o.read_typetree()
        name = t.get('m_Name') or ''
        m = re.fullmatch(rf'illust_({re.escape(cid)}_[12])(b?)', name)
        if not m:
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
                # the rect's centre: anchoredPosition places the pivot (Młynar's E2 pivot is (0.389, 0.271), every
                # other one the centre); `ui` is always the centre and the scaled size
                rec['ui'] = [round(p['x'] + (.5 - pv['x']) * w, 2), round(p['y'] + (.5 - pv['y']) * h, 2), round(w, 2), round(h, 2)]
            elif co.type.name == 'MonoBehaviour':
                try:
                    ct = co.read_typetree()
                except Exception:  # noqa: BLE001 (a script without a type tree)
                    continue
                # [CUSTOM 2026-11-25] (owner: "find the placement setting from the game for the art") the battle's own
                # placement: the StoreValueComponent ILLUST_OFFSET / ILLUST_SIZE that UICharacterInfoPanel._LoadIllust
                # writes over the RectTransform (anchoredPosition, sizeDelta) once the picture is under panel_illust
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
        if rec['ui'] and (not m.group(2) or m.group(1) not in out):
            out[m.group(1)] = rec
    return out


def _one(job):
    """One operator's bundle → its pictures on disk. Returns (cid, [(key, manifest entry)], reduced names, kept count).
    A top-level function so a worker process can run it (export's pool); it touches only this operator's files."""
    import aklz4  # noqa: F401  (registers the LZ4AK decoder)
    import UnityPy
    cid, path, out_dir = job
    path, out_dir = Path(path), Path(out_dir)
    env = UnityPy.load(str(path))
    textures = {}
    for o in env.objects:
        if o.type.name != 'Texture2D':
            continue
        d = o.read()
        if d.m_Name.startswith(cid + '_'):
            textures[d.m_Name] = (lambda d=d: d.image)
    placed = layouts(env, cid)
    entries, reduced, kept = [], [], 0
    for elite, suffix in ((False, '_1'), (True, '_2')):
        key = cid + suffix
        used = key if key in textures else key + 'b' if key + 'b' in textures else None
        if used is None:
            continue
        target = out_dir / f'{key}.webp'
        # an up-to-date picture (newer than its bundle) is kept: a re-run only refreshes the manifest
        if target.is_file() and target.stat().st_mtime >= path.stat().st_mtime:
            from PIL import Image
            with Image.open(target) as im:
                w, h = im.size
            kept += 1
        else:
            img, used = compose(textures, key)
            # (written under another name first: a run stopped half-way leaves no cut-off picture a re-run would keep)
            tmp = target.with_name(target.name + '.part')
            img.save(tmp, 'WEBP', quality=ART_QUALITY, alpha_quality=95, method=4)
            os.replace(tmp, target)
            w, h = img.size
        if used.endswith('b'):
            reduced.append(used)
        entry = {'path': f'/assets/local/{SUB}/{key}.webp', 'w': w, 'h': h, 'kind': 'Texture2D',
                 'char': cid, 'elite': elite}
        lay = placed.get(key)
        if lay:
            entry['ui'] = lay['ui']
            if lay['offset']:
                entry['offset'] = lay['offset']
            if lay.get('battle'):
                entry['battle'] = lay['battle']
        entries.append((key, entry))
    return cid, entries, reduced, kept


def export(ab_root, out_root, manifest, log, ids=None, workers=None):
    """[CUSTOM 2026-12-12] (owner: "why does the operator stuff take so long to extract" / "make it multi-core") the
    operators are read side by side — each bundle is its own file and each picture its own output — by up to 8 worker
    processes (one fewer than the computer's cores), like base.py and fx.py. The manifest is filled here, in roster
    order, so it comes out the same as the one-at-a-time run's. `workers=1` is that one-at-a-time run."""
    out_dir = Path(out_root) / SUB
    out_dir.mkdir(parents=True, exist_ok=True)
    roots = bundle_roots(ab_root)
    total, missing, reduced, kept = 0, [], [], 0
    jobs = []
    for cid in (ids if ids is not None else roster()):
        path = find_bundle(roots, cid)
        if path is None:
            missing.append(cid)
        else:
            jobs.append((cid, str(path), str(out_dir)))
    workers = workers or max(1, min(8, (os.cpu_count() or 2) - 1))
    t0 = time.time()
    if workers > 1 and len(jobs) > 4:
        with ProcessPoolExecutor(max_workers=workers) as pool:
            results = list(pool.map(_one, jobs, chunksize=2))
    else:
        workers = 1
        results = [_one(j) for j in jobs]
    for _cid, entries, red, k in results:
        reduced += red
        kept += k
        for key, entry in entries:
            manifest.setdefault(SUB, {})[key] = entry
            total += 1
    if missing:
        log(f'  {BUNDLE_DIR}: no bundle for {len(missing)} operators: {" ".join(missing[:12])}{" …" if len(missing) > 12 else ""}')
    if reduced:
        log(f'  {BUNDLE_DIR}: only the reduced copy of {" ".join(reduced)}')
    log(f'{BUNDLE_DIR}: {total} operator illustrations ({kept} pictures up to date) in {time.time() - t0:.1f}s on {workers} process{"" if workers == 1 else "es"}')
    return total
