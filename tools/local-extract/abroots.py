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


# [CUSTOM 2026-12-14] (owner: "running multicore all the way for fastest setup possible"; "ok make the changes") How
# many worker processes an extraction step starts by default: every logical CPU but one (the computer stays usable),
# and no more than the free memory holds at about WORKER_MB each. The steps used to stop at 8 / 6 workers, which left
# half of a 16-thread laptop idle.
WORKER_MB = 900


def free_memory_mb():
    """The memory available to new processes, in MB, or None where it cannot be read."""
    import os
    import sys
    try:
        if sys.platform == 'win32':
            import ctypes

            class MEMORYSTATUSEX(ctypes.Structure):
                _fields_ = [('dwLength', ctypes.c_ulong), ('dwMemoryLoad', ctypes.c_ulong),
                            ('ullTotalPhys', ctypes.c_ulonglong), ('ullAvailPhys', ctypes.c_ulonglong),
                            ('ullTotalPageFile', ctypes.c_ulonglong), ('ullAvailPageFile', ctypes.c_ulonglong),
                            ('ullTotalVirtual', ctypes.c_ulonglong), ('ullAvailVirtual', ctypes.c_ulonglong),
                            ('ullAvailExtendedVirtual', ctypes.c_ulonglong)]
            st = MEMORYSTATUSEX()
            st.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(st)):
                return st.ullAvailPhys // (1024 * 1024)
            return None
        if os.path.exists('/proc/meminfo'):
            with open('/proc/meminfo', encoding='ascii') as f:
                for line in f:
                    if line.startswith('MemAvailable:'):
                        return int(line.split()[1]) // 1024
            return None
        if sys.platform == 'darwin':
            import subprocess
            out = subprocess.run(['sysctl', '-n', 'hw.memsize'], capture_output=True, text=True, timeout=5).stdout
            return int(out.strip()) // (1024 * 1024) // 2  # (no "available" figure without psutil: half of it)
    except Exception:  # unreadable: the CPU count alone decides
        return None
    return None


def default_workers(cap=None):
    """Worker processes for a step: logical CPUs − 1, at most what the free memory holds (WORKER_MB each), at least 1;
    `cap` (a step's own task count) bounds it further."""
    import os
    n = max(1, (os.cpu_count() or 2) - 1)
    mb = free_memory_mb()
    if mb:
        n = min(n, max(1, mb // WORKER_MB))
    if cap:
        n = min(n, max(1, cap))
    global _REPORTED
    if not _REPORTED:  # ([CUSTOM 2026-12-14] once per run: how many, and what limited it)
        _REPORTED = True
        print(f'  workers: {n} (CPU threads {os.cpu_count()}, free memory {mb if mb else "unknown"} MB at {WORKER_MB} MB each)',
              flush=True)
    return n


_REPORTED = False
