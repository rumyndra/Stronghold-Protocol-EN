"""Name card skins (名片, the player's profile banner) for the room's seat name plates [CUSTOM: the owner's request of
2026-11-22 — "theres a profile banner that comes with the profile avatar. find and import the profile banners from the
game install, as well as match their ids with the game's install"].

The game's seat card (AutoChessPlayerInfoCardView._shortNameCardImg) shows the player's name card skin: its
NameCardV2SkinStyle (Arts/UI/NameCardSkin/[UC]<skinId>/skin_style — ResourceUrls.GetNameCardSkinStyle; loaded by
DataConvertUtil.LoadNameCardV2SkinStyleAndApplyTmpl) and, of the player's template, its SkinTmplSpriteGroup.shortBg.

The ids are the install's own: every arts/ui/namecardskin/[uc]<id>.ab of the client (the StreamingAssets root and the
hot-update root), the skin id its style's _skinId names (the bundle's name when the style leaves it empty —
nc_dragonboat_1's), one entry per template it ships (key `<skinId>` for template 0, `<skinId>__<n>` for template n).
Names: namecard_list.json (the EN client's display_meta_table nameCardV2Data.skinData — name, sortId, type), matched
case-insensitively; a skin the list lacks keeps its id as its name and sorts last.

  ui/namecard/<key>.png  the template's shortBg sprite — its painted part with square corners (square_banner, ~603 × 188);
                         manifest entry {path, w, h, kind, skin, tmpl, name, sort, type}

Everything is (c) Hypergryph; for private, non-commercial fan use only.
"""
import json
import re
from pathlib import Path

SUB = 'ui/namecard'
BUNDLE_DIR = 'arts/ui/namecardskin'
LIST_FILE = Path(__file__).resolve().parent / 'namecard_list.json'
BUNDLE_RE = re.compile(r'^\[uc\](nc_[A-Za-z0-9_]+)\.ab$', re.I)


def square_banner(img):
    """[CUSTOM 2026-11-22] (owner: "remove the rounded corners, make all four of banner 90 degrees" — then "the synthesia
    part is cut off so visibly in ours") the banner's painted part with square corners, nothing of it cut: every shortBg
    sprite is ~640 × 224 with its picture in x ~18…621, y 0…~187 (the rest a faint drop shadow) and ~10 px rounded
    corners. Cropped to the picture (the rows and columns more than half opaque), and the corners' see-through pixels
    filled outward from their opaque neighbours (edge extension), then made opaque."""
    import numpy as np
    from PIL import Image
    a = np.asarray(img.convert('RGBA')).astype(np.float32)
    al = a[..., 3]
    rows = np.where(al.mean(1) > 128)[0]
    cols = np.where(al.mean(0) > 128)[0]
    if not len(rows) or not len(cols):
        return img
    a = a[rows[0]:rows[-1] + 1, cols[0]:cols[-1] + 1].copy()
    known = a[..., 3] >= 250
    rgb = a[..., :3] * known[..., None]
    for _ in range(64):
        if known.all():
            break
        k = known.astype(np.float32)
        acc = np.zeros_like(rgb)
        cnt = np.zeros(k.shape, np.float32)
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)):
            acc += np.roll(np.roll(rgb, dy, 0), dx, 1)
            cnt += np.roll(np.roll(k, dy, 0), dx, 1)
        grow = (~known) & (cnt > 0)
        rgb[grow] = acc[grow] / cnt[grow][:, None]
        known = known | grow
    # blend: a half-transparent edge pixel keeps its own colour over the filled one
    alpha = a[..., 3:4] / 255.0
    out = a[..., :3] * alpha + rgb * (1 - alpha)
    return Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), 'RGB')


def official_list():
    try:
        return json.loads(LIST_FILE.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {'skins': []}


def bundle_roots(ab_root):
    """The hot-update root and the install's StreamingAssets root beside it (the default skin ships in the latter)."""
    roots = [Path(ab_root)]
    p = Path(ab_root)
    for anc in [p, *p.parents]:
        sa = anc / 'StreamingAssets' / 'AB' / 'Windows'
        if anc.name == 'Arknights_Data' and sa.exists():
            if sa.resolve() != p.resolve():
                roots.append(sa)
            break
    return roots


def find_bundles(ab_root):
    seen, out = set(), []
    for root in bundle_roots(ab_root):
        d = root / BUNDLE_DIR
        if not d.is_dir():
            continue
        for f in sorted(d.iterdir()):
            m = BUNDLE_RE.match(f.name)
            if m and m.group(1).lower() not in seen:
                seen.add(m.group(1).lower())
                out.append((m.group(1), f))
    return out


def export(ab_root, out_root, manifest, log):
    import aklz4  # noqa: F401  (registers the LZ4AK decoder)
    import UnityPy
    listed = {s['id'].lower(): s for s in official_list().get('skins', [])}
    out_dir = out_root / SUB
    out_dir.mkdir(parents=True, exist_ok=True)
    total = 0
    for bundle_id, path in find_bundles(ab_root):
        env = UnityPy.load(str(path))
        objs = {o.path_id: o for o in env.objects}
        style = None
        for o in env.objects:
            if o.type.name != 'MonoBehaviour':
                continue
            try:
                t = o.read_typetree()
            except Exception:  # noqa: BLE001 (a script whose type tree this reader lacks)
                continue
            if '_skinTmplSpriteGroups' in t:
                style = t
                break
        if style is None:
            log(f'  namecard {path.name}: no skin style')
            continue
        skin = style.get('_skinId') or bundle_id
        rec = listed.get(skin.lower(), {})
        for g in sorted(style['_skinTmplSpriteGroups'], key=lambda g: g['skinTmpl']):
            sp = objs.get(g['shortBg']['m_PathID'])
            if sp is None:
                continue
            img = square_banner(sp.read().image)
            tmpl = int(g['skinTmpl'])
            key = skin if tmpl == 0 else f'{skin}__{tmpl}'
            img.save(out_dir / f'{key}.png')
            manifest.setdefault(SUB, {})[key] = {
                'path': f'/assets/local/{SUB}/{key}.png', 'w': img.width, 'h': img.height, 'kind': 'Sprite',
                'skin': skin, 'tmpl': tmpl, 'name': rec.get('name') or skin,
                'sort': int(rec.get('sortId', 999)), 'type': rec.get('type') or 'BASE'}
            total += 1
    log(f'{BUNDLE_DIR}: {total} name card banners')
    return total
