"""[CUSTOM 2026-12-14] (owner: "i needed content comparison") A fingerprint of every file of public/assets, to compare
what two computers hold by content, not only by name:

  python tools/assets-fingerprint.py [<public/assets>] [<out.tsv>]      → .cache/assets-fingerprint.tsv

One line per file: path, size, sha1 of the bytes, and by kind
  picture (.png .webp .jpg)   width×height, sha1 of the decoded RGBA pixels (a re-saved copy of the same picture has the
                              same one), and a 8×8 RGBA thumbnail (hex) to tell "a little different" from "another picture"
  JSON                        sha1 of its parsed content with sorted keys (the same data written another way matches)
  anything else               the bytes only

  python tools/assets-fingerprint.py --compare <this.tsv> <reference.tsv> [<report.txt>]
groups the differences: same bytes, same picture (re-saved), same data (re-written), nearly the same picture, a
different picture, a different size of picture, different sound or data — per folder, with examples.
"""
import hashlib
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
PICS = ('.png', '.webp', '.jpg', '.jpeg')


def finger(job):
    base, rel = job
    p = os.path.join(base, rel)
    try:
        data = open(p, 'rb').read()
    except OSError:
        return None
    row = [rel, str(len(data)), hashlib.sha1(data).hexdigest(), '', '', '']
    low = rel.lower()
    try:
        if low.endswith(PICS):
            from PIL import Image
            im = Image.open(p).convert('RGBA')
            row[3] = f'{im.width}x{im.height}'
            row[4] = hashlib.sha1(im.tobytes()).hexdigest()
            row[5] = im.resize((8, 8), Image.BOX).tobytes().hex()
        elif low.endswith('.json'):
            row[4] = hashlib.sha1(json.dumps(json.loads(data.decode('utf-8')), sort_keys=True, separators=(',', ':')).encode()).hexdigest()
    except Exception:  # noqa: BLE001  (an unreadable picture or JSON keeps its byte fingerprint)
        pass
    return '\t'.join(row)


def make(base, out):
    rels = []
    for d, _dirs, fs in os.walk(base):
        for f in fs:
            rels.append(os.path.relpath(os.path.join(d, f), base).replace(os.sep, '/'))
    rels.sort()
    print(len(rels), 'files', flush=True)
    rows = []
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 2) - 1)) as pool:
        for i, r in enumerate(pool.map(finger, [(base, r) for r in rels], chunksize=64)):
            if r:
                rows.append(r)
            if i and i % 5000 == 0:
                print(i, flush=True)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    open(out, 'w', encoding='utf-8').write('\n'.join(rows) + '\n')
    print(len(rows), 'fingerprints ->', out)


def load(path):
    out = {}
    for line in open(path, encoding='utf-8'):
        f = line.rstrip('\n').split('\t')
        if len(f) >= 3:
            out[f[0]] = (f + ['', '', ''])[:6]
    return out


def compare(a_path, b_path, report=None):
    a, b = load(a_path), load(b_path)
    cls = {}

    def put(k, rel, note=''):
        cls.setdefault(k, []).append((rel, note))
    for rel in sorted(set(a) & set(b)):
        x, y = a[rel], b[rel]
        if x[2] == y[2]:
            put('same bytes', rel)
        elif x[4] and x[4] == y[4]:
            put('same picture or data, saved differently', rel)
        elif x[3] and y[3] and x[3] != y[3]:
            put('picture of another size', rel, f'{x[3]} vs {y[3]}')
        elif x[5] and y[5]:
            ta, tb = bytes.fromhex(x[5]), bytes.fromhex(y[5])
            d = sum(abs(p - q) for p, q in zip(ta, tb)) / max(1, len(ta))
            put('picture nearly the same (thumbnail within 4 levels)' if d <= 4 else 'picture visibly different', rel, f'thumbnail differs by {d:.1f}')
        elif rel.lower().endswith('.json'):
            put('data different', rel, f'{x[1]} vs {y[1]} bytes')
        elif rel.lower().endswith(('.mp3', '.ogg', '.wav')):
            ratio = int(x[1]) / max(1, int(y[1]))
            put('sound re-encoded (size within 15%)' if 0.85 <= ratio <= 1.15 else 'sound different length or content', rel, f'{x[1]} vs {y[1]} bytes')
        else:
            put('other file different', rel, f'{x[1]} vs {y[1]} bytes')
    lines = [f'this computer: {len(a)} files; reference: {len(b)} files; in both: {len(set(a) & set(b))}', '']

    def folder(rel):
        s = rel.split('/')
        d = 3 if s[0] in ('local', 'audio') else 2
        return '/'.join(s[:d]) if len(s) > d else '/'.join(s[:-1]) or '(top)'
    order = ['same bytes', 'same picture or data, saved differently', 'picture nearly the same (thumbnail within 4 levels)',
             'sound re-encoded (size within 15%)', 'picture visibly different', 'picture of another size',
             'sound different length or content', 'data different', 'other file different']
    for k in order:
        items = cls.get(k, [])
        lines.append(f'{k}: {len(items)}')
        if k in order[:4]:
            continue
        groups = {}
        for rel, note in items:
            groups.setdefault(folder(rel), []).append((rel, note))
        for g, v in sorted(groups.items(), key=lambda t: -len(t[1])):
            lines.append(f'   {len(v):5d}  {g}')
            for rel, note in v[:5]:
                lines.append(f'            {rel}  ({note})')
    text = '\n'.join(lines)
    if report:
        open(report, 'w', encoding='utf-8').write(text)
    print(text)


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1] == '--compare':
        compare(*sys.argv[2:5])
    else:
        make(os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(ROOT, 'public', 'assets'),
             sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, '.cache', 'assets-fingerprint.tsv'))
