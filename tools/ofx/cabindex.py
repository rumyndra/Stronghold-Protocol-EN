"""[CUSTOM 2026-12-13] Which bundle IS which archive: the names of the files inside a UnityFS bundle (CAB-<hash>), read
from its header and block directory alone — no asset is unpacked, so a whole install is listed in seconds. The effect
tools use it to find the bundle a reference points at when it is in none of the folders they load (the client's default
particle material: tools/ofx/make_spec.py --find-cab).

  python tools/ofx/cabindex.py <folder> [<end of a CAB name>]
"""
import os
import struct
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'local-extract'))


def _cstr(b, p):
    e = b.index(b'\0', p)
    return b[p:e].decode('utf-8', 'replace'), e + 1


def nodes(path):
    """The file names inside the bundle at `path` ([] when it is not a UnityFS bundle or cannot be read)."""
    try:
        with open(path, 'rb') as f:
            head = f.read(4096)
            if not head.startswith(b'UnityFS\0'):
                return []
            p = 8
            version = struct.unpack_from('>I', head, p)[0]; p += 4
            _, p = _cstr(head, p)
            _, p = _cstr(head, p)
            size, csize, usize, flags = struct.unpack_from('>qIII', head, p); p += 20
            if version >= 7:
                p = (p + 15) & ~15
            if flags & 0x80:
                f.seek(-csize, os.SEEK_END)
            else:
                f.seek(p)
            raw = f.read(csize)
        comp = flags & 0x3F
        if comp == 0:
            info = raw
        elif comp in (2, 3):
            import lz4.block
            info = lz4.block.decompress(raw, usize)
        elif comp == 4:
            import aklz4
            info = aklz4.decompress_lz4ak(raw, usize)
        else:
            return []
        p = 16
        n = struct.unpack_from('>i', info, p)[0]; p += 4 + n * 10
        n = struct.unpack_from('>i', info, p)[0]; p += 4
        out = []
        for _ in range(n):
            p += 20
            s, p = _cstr(info, p)
            out.append(s)
        return out
    except Exception:  # noqa: BLE001
        return []


def scan(folder, skip=('audio', 'avg')):
    """{ file name inside: bundle path } of every bundle under `folder`."""
    out = {}
    for d, dirs, fs in os.walk(folder):
        dirs[:] = [x for x in dirs if x not in skip]
        for f in fs:
            p = os.path.join(d, f)
            for n in nodes(p):
                out.setdefault(n, p)
    return out


if __name__ == '__main__':
    idx = scan(sys.argv[1])
    print(len(idx), 'archives')
    if len(sys.argv) > 2:
        for n, p in idx.items():
            if n.endswith(sys.argv[2]):
                print(n, p)
