"""Rebuild namecard_list.json from an EN display_meta_table.json [CUSTOM 2026-11-22: the name card skins' names for
namecards.py — the ids come from the install's bundles; this list only names and orders them].

  python tools/local-extract/namecard_list_build.py <display_meta_table.json>

nameCardV2Data.skinData: each skin's id, name, sortId and type (BASE / SPECIAL); defaultNameCardSkinId from its consts.
"""
import json
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parent / 'namecard_list.json'
SOURCE = 'Arknights EN (Yostar) gamedata/excel/display_meta_table.json nameCardV2Data.skinData (name, sortId, type)'


def build(table):
    nc = table['nameCardV2Data']
    skins = sorted(nc['skinData'].values(), key=lambda s: s['sortId'])
    return {
        'source': SOURCE,
        'default': (nc.get('consts') or {}).get('defaultNameCardSkinId') or 'nc_rhodes_default',
        'skins': [{'id': s['id'], 'name': s.get('name') or s['id'], 'sortId': s['sortId'], 'type': s.get('type') or 'BASE'}
                  for s in skins],
    }


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    doc = build(json.loads(Path(sys.argv[1]).read_text(encoding='utf-8')))
    OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f'{len(doc["skins"])} name card skins → {OUT}')


if __name__ == '__main__':
    main()
