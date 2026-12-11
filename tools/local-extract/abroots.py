"""The client's AssetBundle roots, read as one tree.

[CUSTOM 2026-12-11] (owner: "I want the person to download our release, extract it, open the folder, start server,
everything extracts from their arknights install") A PC client (the Chinese launcher's and Arknights Global's alike)
keeps the bundles it shipped with in Arknights_Data/StreamingAssets/AB/Windows and every bundle it downloaded or
updated in Arknights_Data/PersistentData/Bundles. Arknights Global ships the mode's bundles (ui/autochess, the maps,
the scenes) only in the latter, and most operators' battle packs only in the former, so every lookup reads both: the
downloaded root first (it holds the newer copy of a bundle that is in both), then the shipped one.

An AB root that is not inside an Arknights_Data folder (PlayCover's Documents/Bundles, a copied AB folder) is read on
its own.
"""
from pathlib import Path

HOT = ('PersistentData', 'Bundles')
SHIPPED = ('StreamingAssets', 'AB', 'Windows')


def install_data(ab_root):
    """The Arknights_Data folder the AB root lies in, or None."""
    p = Path(ab_root)
    for anc in [p, *p.parents]:
        if anc.name == 'Arknights_Data':
            return anc
    return None


def roots(ab_root):
    """The roots to read, newest first: the given one, then the other of the install's two (when it exists)."""
    p = Path(ab_root)
    data = install_data(p)
    if data is None:
        return [p]
    out = [p]
    for r in (data.joinpath(*HOT), data.joinpath(*SHIPPED)):
        if r.is_dir() and all(r.resolve() != o.resolve() for o in out):
            out.append(r)
    # the downloaded root always comes first: it holds the newer copy of a bundle that is in both
    hot = data.joinpath(*HOT)
    out.sort(key=lambda r: 0 if r.resolve() == hot.resolve() else 1)
    return out


def find(ab_root, rel):
    """The file for a bundle path relative to the AB root (`ui/autochess/x.ab`), newest root first; None if absent.
    A directory is returned too (callers that glob below it use glob())."""
    for r in roots(ab_root):
        f = r / rel
        if f.exists():
            return f
    return None


def path(ab_root, rel):
    """find(), or the path under the first root when no root has it (so `.exists()` / `.is_file()` stay false)."""
    return find(ab_root, rel) or roots(ab_root)[0] / rel


def glob(ab_root, pattern):
    """Files matching a glob relative to the AB root, across the roots; a relative path seen in a newer root hides the
    same path in an older one. Sorted by relative path."""
    seen = {}
    for r in roots(ab_root):
        for f in r.glob(pattern):
            rel = f.relative_to(r).as_posix()
            if rel not in seen:
                seen[rel] = f
    return [seen[k] for k in sorted(seen)]


def rglob_files(ab_root, sub, suffixes):
    """Every file below `sub` (all roots) whose suffix is in `suffixes`, newest copy of each relative path."""
    seen = {}
    for r in roots(ab_root):
        base = r / sub
        if not base.is_dir():
            continue
        for f in base.rglob('*'):
            if f.is_file() and f.suffix in suffixes:
                rel = f.relative_to(r).as_posix()
                if rel not in seen:
                    seen[rel] = f
    return [seen[k] for k in sorted(seen)]


def rel(ab_root, f):
    """A bundle file's path relative to whichever root holds it (for logs and caches)."""
    f = Path(f)
    for r in roots(ab_root):
        try:
            return f.relative_to(r).as_posix()
        except ValueError:
            continue
    return f.as_posix()


def version_file(ab_root):
    """hot_update_list.json of the newest root that has one (the client's resource version), or None."""
    return find(ab_root, 'hot_update_list.json')
