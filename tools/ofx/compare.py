"""[CUSTOM 2026-12-13] Compare a built effects folder with another (tools/ofx/build.py --out against an install that
has the effects): which documents and textures are missing or extra, and for the documents that differ, what kind of
value differs how often — a short report, not a dump.

  python tools/ofx/compare.py <new> <reference> [<report.txt> [<overrides.json to write>]]
"""
import collections
import json
import os
import sys


def walk(p, q, path, out):
    if type(p) is not type(q):
        out.append((path, repr(p)[:60], repr(q)[:60]))
    elif isinstance(p, dict):
        for k in sorted(set(p) | set(q), key=str):
            if p.get(k) != q.get(k):
                walk(p.get(k), q.get(k), path + (str(k),), out)
    elif isinstance(p, list):
        if len(p) != len(q):
            out.append((path, 'len %d' % len(p), 'len %d' % len(q)))
        else:
            for i, (u, v) in enumerate(zip(p, q)):
                if u != v:
                    walk(u, v, path + (i,), out)
    else:
        out.append((path, repr(p)[:60], repr(q)[:60]))


def kind(path, a, b):
    """A difference's class: the section, the last named key, and how the two values relate."""
    sec = path[0]
    keys = [x for x in path[2:] if isinstance(x, str) and not x.lstrip('-').isdigit()]
    leaf = '/'.join(keys[-2:]) if sec == 'prefabs' else '/'.join(keys[-2:])
    rel = 'new none' if a == 'None' else 'ref none' if b == 'None' else 'differs'
    return f'{sec}:{leaf}:{rel}'


def main():
    new, ref = sys.argv[1], sys.argv[2]
    out = open(sys.argv[3], 'w', encoding='utf-8') if len(sys.argv) > 3 else sys.stdout
    A = {f[:-5] for f in os.listdir(new) if f.endswith('.json') and not f.startswith('_')}
    B = {f[:-5] for f in os.listdir(ref) if f.endswith('.json') and not f.startswith('_')}
    ta = {f for f in os.listdir(os.path.join(new, 'tex'))} if os.path.isdir(os.path.join(new, 'tex')) else set()
    tb = {f for f in os.listdir(os.path.join(ref, 'tex'))} if os.path.isdir(os.path.join(ref, 'tex')) else set()
    w = lambda *x: print(*x, file=out)
    w('documents: new', len(A), 'reference', len(B), '| only new', sorted(A - B), '| only reference', sorted(B - A))
    w('textures: new', len(ta), 'reference', len(tb), '| only new', len(ta - tb), sorted(ta - tb)[:80], '| only reference', len(tb - ta), sorted(tb - ta)[:200])
    try:
        st = json.load(open(os.path.join(new, '_build.json'), encoding='utf-8'))
        w('build:', {k: v for k, v in st.items() if k not in ('missing', 'log')})
        w('missing:', json.dumps(st.get('missing'), ensure_ascii=False)[:6000])
        w('log:', json.dumps(st.get('log'), ensure_ascii=False)[:4000])
    except (OSError, ValueError):
        pass
    for t in ('_bindings.json', '_proj.json', '_lod.json', '_wrap.json'):
        pa, pb = os.path.join(new, t), os.path.join(ref, t)
        w(t, 'same' if os.path.exists(pa) and os.path.exists(pb) and open(pa, 'rb').read() == open(pb, 'rb').read() else 'DIFFERENT OR MISSING')
    same, total = 0, collections.Counter()
    over = {'fx': {}, 'uvs': {}}
    lines = []
    for k in sorted(A & B):
        a = json.load(open(os.path.join(new, k + '.json'), encoding='utf-8'))
        b = json.load(open(os.path.join(ref, k + '.json'), encoding='utf-8'))
        if a == b:
            same += 1
            continue
        # what the reference holds that no tool writes (settings set by hand, effects never given their settings):
        # tools/ofx/overrides.json, which build.py applies last
        for name, pb in b.get('prefabs', {}).items():
            pa = a.get('prefabs', {}).get(name)
            if pa is None:
                continue
            if pa.get('fx') != pb.get('fx'):
                over['fx'].setdefault(k, {})[name] = pb.get('fx')
            na, nb = pa.get('nodes') or [], pb.get('nodes') or []
            if len(na) == len(nb):
                for i, (x, y) in enumerate(zip(na, nb)):
                    if isinstance(x, dict) and isinstance(y, dict) and x.get('uvs') != y.get('uvs'):
                        over['uvs'].setdefault(k, {}).setdefault(name, {})[str(i)] = y.get('uvs')
        d = []
        walk(a, b, (), d)
        c = collections.Counter(kind(p, x, y) for p, x, y in d)
        total.update(c)
        ex = next(((p, x, y) for p, x, y in d if 'Default-Particle' not in y), d[0])
        lines.append(f'{k}: {len(d)} | ' + ', '.join(f'{n}×{v}' for n, v in c.most_common(5)) + f' | e.g. {"/".join(map(str, ex[0]))[:110]}: {ex[1]} vs {ex[2]}')
    if len(sys.argv) > 4:
        json.dump(over, open(sys.argv[4], 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'), sort_keys=True)
        w('overrides written:', sum(len(v) for v in over['fx'].values()), 'fx,', sum(len(n) for v in over['uvs'].values() for n in v.values()), 'uvs')
    w('identical documents:', same, 'of', len(A & B))
    w('difference classes over all documents:')
    for n, v in total.most_common(60):
        w('  ', v, n)
    w('per document:')
    for ln in lines:
        w(' ', ln)


if __name__ == '__main__':
    main()
