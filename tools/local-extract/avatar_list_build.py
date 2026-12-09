"""Rebuild avatar_list.json from an EN display_meta_table.json [CUSTOM: the owner's report of 2026-11-22 — global
players' avatars were missing from ours: the list had been taken from a stale EN table (118 avatars; the current
client ships 160+)].

  python tools/local-extract/avatar_list_build.py <display_meta_table.json>

playerAvatarData.avatarTypeData gives the groups (by sortId, ASSISTANT left out — it shows the account's assistant
operator) and each group's avatarIdList its order; an avatar's group is the list it is in (avatar_special_75 sits in
ACTIVITY's). The name is avatarItemName without the quotes the table wraps it in; `dyn` the dynAvatarId of a dynamic
one. avatars.py exports only the listed avatars the client's bundles carry.
"""
import json
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parent / 'avatar_list.json'
SOURCE = ('Arknights EN (Yostar) gamedata/excel/display_meta_table.json playerAvatarData (avatarTypeData order, '
          'ASSISTANT left out); names: avatarItemName')


def unquote(s):
    s = str(s or '')
    # (each end on its own: avatar_special_17's reads "A Slice of Style 2024'", its opening quote missing)
    if s.startswith("'"):
        s = s[1:]
    if s.endswith("'"):
        s = s[:-1]
    return s


def build(table):
    pad = table['playerAvatarData']
    by_id = {a['avatarId']: a for a in pad['avatarList']}
    groups = sorted((g for g in pad['avatarTypeData'].values() if g['avatarType'] != 'ASSISTANT'), key=lambda g: g['sortId'])
    avatars = []
    for g in groups:
        for aid in g['avatarIdList']:
            a = by_id.get(aid)
            if not a:
                continue
            e = {'id': aid, 'type': g['avatarType'], 'name': unquote(a.get('avatarItemName'))}
            if a.get('dynAvatarId'):
                e['dyn'] = a['dynAvatarId']
            avatars.append(e)
    return {
        'source': SOURCE,
        'defaultAvatarId': pad.get('defaultAvatarId') or 'avatar_def_01',
        'types': [{'type': g['avatarType'], 'name': g['typeName']} for g in groups],
        'avatars': avatars,
    }


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    doc = build(json.loads(Path(sys.argv[1]).read_text(encoding='utf-8')))
    OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f'{len(doc["avatars"])} avatars → {OUT}')


if __name__ == '__main__':
    main()
