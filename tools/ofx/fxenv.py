"""Where the effect tools find the client's bundles [CUSTOM 2026-11-28: the module the other tools/ofx scripts import was
never in the repository; this is its small surface — ROOT, roster_keys, effect_path, SHARED, env_with].

  OFX_AB   the AB root(s) of a client, os.pathsep-separated, the newest first — for the PC client both
           <game>/Arknights_Data/PersistentData/Bundles (the hot update) and <game>/Arknights_Data/StreamingAssets/AB/Windows
           (the base install). A bundle is taken from the first root that has it.

SHARED: the bundles an effect bundle's materials, textures, meshes and shaders live in (refs/fx/**, shaders/*.ab,
[uc]shaders.ab) — loaded with every export so the references resolve.
"""
import json
import os
import re
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
sys.path.insert(0, os.path.join(ROOT, 'tools', 'local-extract'))

AB_ROOTS = [p for p in os.environ.get('OFX_AB', '').split(os.pathsep) if p]
# [CUSTOM 2026-12-12] (owner: "the live2ds are missing alot") OFX_GAME = one AB root of an install (what setup found):
# both of that install's roots, the downloaded one first (tools/local-extract/abroots.py)
if not AB_ROOTS and os.environ.get('OFX_GAME'):
    import abroots
    AB_ROOTS = [str(r) for r in abroots.roots(os.environ['OFX_GAME'])]


def find(rel):
    """The path of bundle `rel` in the first root that has it, or None."""
    for root in AB_ROOTS:
        p = os.path.join(root, *rel.split('/'))
        if os.path.isfile(p):
            return p
    return None


def effect_path(key):
    return find(f'battle/prefabs/effects/{key}.ab') or os.path.join(AB_ROOTS[0] if AB_ROOTS else '.', 'battle', 'prefabs', 'effects', f'{key}.ab')


def _shared():
    seen, out = set(), []
    for root in AB_ROOTS:
        for sub in ('refs/fx', 'shaders'):
            base = os.path.join(root, *sub.split('/'))
            for d, _dirs, files in os.walk(base):
                for f in sorted(files):
                    rel = os.path.relpath(os.path.join(d, f), root).replace(os.sep, '/')
                    if f.endswith('.ab') and rel not in seen:
                        seen.add(rel)
                        out.append(os.path.join(d, f))
        p = os.path.join(root, '[uc]shaders.ab')
        if os.path.isfile(p) and '[uc]shaders.ab' not in seen:
            seen.add('[uc]shaders.ab')
            out.append(p)
    # [CUSTOM 2026-12-13] tools/ofx/shared.json: more bundles every effect needs — the one holding Unity's default
    # particle material sits in the install's `anon` folder under a name that is a hash (…/anon/fc8e….bin), so it is
    # named here by the archive inside it (`cabs`) and looked up in the install (cabindex.py; the answer is kept in
    # .cache/ofx-shared.json for the next process). `paths`: bundles by their path under an AB root.
    try:
        extra = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shared.json'), encoding='utf-8'))
    except (OSError, ValueError):
        extra = {}
    if isinstance(extra, list):
        extra = {'paths': extra}
    for rel in extra.get('paths') or []:
        p = find(rel)
        if p and rel not in seen:
            seen.add(rel)
            out.append(p)
    cabs = [c for c in extra.get('cabs') or [] if c]
    if cabs and AB_ROOTS:
        cache_path = os.path.join(ROOT, '.cache', 'ofx-shared.json')
        try:
            cache = json.load(open(cache_path, encoding='utf-8'))
        except (OSError, ValueError):
            cache = {}
        key = os.pathsep.join(AB_ROOTS)
        known = cache.get(key) or {}
        if any(c not in known or (known[c] and not os.path.isfile(known[c])) for c in cabs):
            import cabindex
            known = {c: '' for c in cabs}
            for root in AB_ROOTS:
                base = os.path.join(root, 'anon')
                for f in sorted(os.listdir(base)) if os.path.isdir(base) else []:
                    for n in cabindex.nodes(os.path.join(base, f)):
                        if n in known and not known[n]:
                            known[n] = os.path.join(base, f)
            cache[key] = known
            try:
                os.makedirs(os.path.dirname(cache_path), exist_ok=True)
                json.dump(cache, open(cache_path, 'w', encoding='utf-8'))
            except OSError:
                pass
        for c in cabs:
            if known.get(c) and known[c] not in out:
                out.append(known[c])
    return out


SHARED = _shared()


def roster_keys():
    """The effect bundle keys of the roster operators (char_1028_texas2 → texas2)."""
    try:
        chars = json.load(open(os.path.join(ROOT, 'data', 'assets.json'), encoding='utf-8')).get('chars') or {}
    except (OSError, ValueError):
        chars = {}
    return sorted({re.sub(r'^char_\d+_', '', c) for c in chars if re.fullmatch(r'char_\d+_[a-z0-9]+', c)})


def env_with(paths):
    """A UnityPy environment of SHARED plus `paths` (missing files are left out)."""
    import aklz4  # noqa: F401  (registers the client's LZ4AK decoder)
    import UnityPy
    files = [p for p in dict.fromkeys(list(SHARED) + list(paths)) if p and os.path.isfile(p)]
    return UnityPy.load(*files)
