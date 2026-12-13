"""[CUSTOM 2026-12-13] (owner: "the first time setup does everything and the server will be up, matching the server on
my pc exactly") The list a full effects build follows, written from an install that has them: tools/ofx/spec.json =

  { docs: { <document>: [<effect prefab name>, …] },   every document of public/assets/ofx and its prefabs, in order
    tex:  [<texture name>_<digest>, …] }               the textures that carry their digest in their name

and the four tables beside it (tools/ofx/tables/_bindings.json, _proj.json, _lod.json, _wrap.json: which effect an
attack plays, the projectiles, the Lite setting's parts, the texture wrap modes — names and numbers, no art).
tools/ofx/build.py exports exactly these documents from a player's own Arknights install.

  python tools/ofx/make_spec.py [<public/assets/ofx>]
"""
import json
import os
import re
import shutil
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'public', 'assets', 'ofx')
HERE = os.path.dirname(os.path.abspath(__file__))
TABLES = ('_bindings.json', '_proj.json', '_lod.json', '_wrap.json')


def main():
    docs = {}
    for f in sorted(os.listdir(SRC)):
        if not f.endswith('.json') or f.startswith('_'):
            continue
        d = json.load(open(os.path.join(SRC, f), encoding='utf-8'))
        if isinstance(d, dict) and isinstance(d.get('prefabs'), dict):
            docs[f[:-5]] = list(d['prefabs'])
    tex = sorted(n[:-5] for n in os.listdir(os.path.join(SRC, 'tex'))
                 if n.endswith('.webp') and re.search(r'_[0-9a-f]{8}\.webp$', n))
    json.dump({'docs': docs, 'tex': tex}, open(os.path.join(HERE, 'spec.json'), 'w', encoding='utf-8'),
              ensure_ascii=False, separators=(',', ':'))
    os.makedirs(os.path.join(HERE, 'tables'), exist_ok=True)
    for t in TABLES:
        if os.path.exists(os.path.join(SRC, t)):
            shutil.copy(os.path.join(SRC, t), os.path.join(HERE, 'tables', t))
    print(len(docs), 'documents,', sum(len(v) for v in docs.values()), 'prefabs,', len(tex), 'digest-named textures')


def find_cab(suffix, game):
    """--find-cab <end of a CAB name> <Arknights_Data folder>: the bundle that IS that archive → tools/ofx/shared.json
    (its path under an AB root; a bundle elsewhere is printed and left out)."""
    import cabindex
    roots = [os.path.join(game, 'PersistentData', 'Bundles'), os.path.join(game, 'StreamingAssets', 'AB', 'Windows')]
    idx = cabindex.scan(game)
    print(len(idx), 'archives in', game, flush=True)
    hits = []
    for name, path in idx.items():
        if name.endswith(suffix):
            print('found', name, path, flush=True)
            for r in roots:
                if os.path.abspath(path).startswith(os.path.abspath(r)):
                    hits.append(os.path.relpath(path, r).replace(os.sep, '/'))
    json.dump(sorted(set(hits)), open(os.path.join(HERE, 'shared.json'), 'w', encoding='utf-8'))
    print(len(hits), 'bundle(s) under the AB roots')


if __name__ == '__main__':
    if len(sys.argv) > 3 and sys.argv[1] == '--find-cab':
        find_cab(sys.argv[2], sys.argv[3])
    else:
        main()
