"""Rebuild skin_list.json from the official skin tables [CUSTOM 2026-11-28: the owner's request — "update the extractor to
include all relevant outfits to our project … there are live 2d skins as well, i want those as well"].

  python tools/local-extract/skin_list_build.py [--cache <dir with gamedata*/excel/skin_table.json>]

Reads skin_table.json of the EN client (.cache/gamedata-en — what the local EN install can hold) and, for the names in
the other languages, of CN / JP / KR (.cache/gamedata, -ja, -ko) when present. One record per OUTFIT (a `charSkins` entry
whose skinId carries `@`) of a roster operator (data/assets.json chars + data/chess.json charIds), plus one per operator
whose own 精英二 picture is animated (`<charId>#2` with a dynIllustId: the default look's Live2D):

  {id, char, stem, sort, name, group, i18n: {en|ja|ko: {name, group}}, illust, avatar, portrait, battle, dyn?,
   tokens?: {tokenId: tokenSkinId}, drawer?, voice?: its own voice set's id, own?: true (the operator's own 精英二 look,
   only its `dyn`)}

`stem` is the id as a file name: `@` and `#` → `_` (char_102_texas@epoque#7 → char_102_texas_epoque_7) — a `#` cannot be in
an asset URL. `name` / `group` are the CN table's (the data's own language, as every other record of data/*.json), the
English ones when the CN table has no such skin; skins.py writes them and the picker shows the viewer's language.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent / 'skin_list.json'
SOURCE = ('Arknights EN (Yostar) gamedata/excel/skin_table.json charSkins (the outfits of the roster operators; names also '
          'from the CN / JP / KR tables)')
LANGS = {'en': 'gamedata-en', 'ja': 'gamedata-ja', 'ko': 'gamedata-ko'}
CHAR = re.compile(r'^char_[0-9]+_[a-z0-9]+$')


def stem_of(skin_id):
    return re.sub(r'[^A-Za-z0-9_.\-]+', '_', skin_id).strip('_')


def roster(root=ROOT):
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
    return ids


def load(cache, sub):
    try:
        return json.loads((Path(cache) / sub / 'excel' / 'skin_table.json').read_text(encoding='utf-8')).get('charSkins') or {}
    except (OSError, ValueError):
        return {}


def text(s):
    return str(s or '').strip()


def build(cache=ROOT / '.cache'):
    en = load(cache, LANGS['en'])
    if not en:
        raise SystemExit(f'no EN skin table under {cache}/{LANGS["en"]}/excel/skin_table.json')
    cn = load(cache, 'gamedata')
    other = {lang: load(cache, sub) for lang, sub in LANGS.items() if lang != 'en'}
    ops = roster()
    skins = []
    for sid, s in en.items():
        cid = s.get('charId')
        if cid not in ops:
            continue
        outfit = '@' in sid
        if not outfit and not (sid == f'{cid}#2' and s.get('dynIllustId')):
            continue
        d = s.get('displaySkin') or {}
        zh = (cn.get(sid) or {}).get('displaySkin') or {}
        rec = {'id': sid, 'char': cid, 'stem': stem_of(sid)}
        if outfit:
            i18n = {'en': {'name': text(d.get('skinName')), 'group': text(d.get('skinGroupName'))}}
            for lang, table in other.items():
                o = (table.get(sid) or {}).get('displaySkin') or {}
                if text(o.get('skinName')):
                    i18n[lang] = {'name': text(o.get('skinName')), 'group': text(o.get('skinGroupName'))}
            rec.update({
                'sort': int(d.get('sortId') or 0),
                'name': text(zh.get('skinName')) or i18n['en']['name'],
                'group': text(zh.get('skinGroupName')) or i18n['en']['group'],
                'i18n': i18n,
                'illust': text(s.get('illustId')), 'avatar': text(s.get('avatarId')), 'portrait': text(s.get('portraitId')),
                'battle': text((s.get('battleSkin') or {}).get('skinOrPrefabId')),
            })
            drawer = [text(x) for x in (d.get('drawerList') or []) if text(x)]
            if drawer:
                rec['drawer'] = drawer
            tokens = {t['tokenId']: t['tokenSkinId'] for t in (s.get('tokenSkinMap') or []) if t.get('tokenId') and t.get('tokenSkinId')}
            if tokens:
                rec['tokens'] = tokens
            # [CUSTOM 2026-11-28] (owner: "Continue with voice and sound effects that accompany the outfits") the outfit's
            # own voice set: skin_table voiceId with voiceType ALL (SkinVoiceType: NONE / ILLUST / ALL — ILLUST is the
            # picture's lines in the game's own menus only, never a battle's) — the word key of its lines in
            # charword_table and the name of its bundles (audio/sound_beta_2/voice*/<voiceId>.ab)
            if text(s.get('voiceId')) and s.get('voiceType') == 'ALL':
                rec['voice'] = text(s.get('voiceId'))
        else:
            rec['own'] = True
        if s.get('dynIllustId'):
            rec['dyn'] = text(s.get('dynIllustId'))
        skins.append(rec)
    skins.sort(key=lambda r: (r['char'], 0 if r.get('own') else 1, r.get('sort', 0), r['id']))
    return {'source': SOURCE, 'count': len(skins), 'skins': skins}


if __name__ == '__main__':
    cache = sys.argv[sys.argv.index('--cache') + 1] if '--cache' in sys.argv else ROOT / '.cache'
    doc = build(cache)
    OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    outfits = [s for s in doc['skins'] if not s.get('own')]
    print(f'{OUT.name}: {len(outfits)} outfits of {len({s["char"] for s in outfits})} operators, '
          f'{sum(1 for s in doc["skins"] if s.get("dyn"))} animated ({sum(1 for s in doc["skins"] if s.get("own"))} of them the operator\'s own)')
