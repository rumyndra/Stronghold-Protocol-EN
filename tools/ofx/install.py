"""Install an export into public/assets/ofx: effect JSON as is, textures as WebP, the projectile table filtered to the roster.

  python3 tools/ofx/export.py /tmp/ofx-out            (≈ 5 min: every operator the game data names)
  python3 tools/ofx/projmap.py /tmp/ofx-out/_proj_all.json
  python3 tools/ofx/install.py /tmp/ofx-out

The render side is render/ofx (core.js simulates, player.js draws, battle.js picks the prefabs from the battle events).
public/assets/ is game data (gitignored): never commit the output.
"""
import sys, os, json, re, shutil
from concurrent.futures import ProcessPoolExecutor
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fxenv

SRC = sys.argv[1]
DST = os.path.join(fxenv.ROOT, 'public', 'assets', 'ofx')


def conv(f):
    im = Image.open(os.path.join(SRC, 'tex', f)).convert('RGBA')
    out = os.path.join(DST, 'tex', f[:-4] + '.webp')
    im.save(out, 'WEBP', quality=88, method=4, exact=True)
    return os.path.getsize(out)


if __name__ == '__main__':
    os.makedirs(os.path.join(DST, 'tex'), exist_ok=True)
    fs = [f for f in os.listdir(os.path.join(SRC, 'tex')) if f.endswith('.png')]
    with ProcessPoolExecutor(8) as ex:
        tot = sum(ex.map(conv, fs, chunksize=20))
    print(len(fs), 'textures', round(tot / 1e6, 1), 'MB')
    n = 0
    for f in os.listdir(SRC):
        if f.endswith('.json') and not f.startswith('_'):
            shutil.copy(os.path.join(SRC, f), os.path.join(DST, f))
            n += 1
    print(n, 'effect files')
    allp = os.path.join(SRC, '_proj_all.json')
    if os.path.exists(allp):
        keys = set(fxenv.roster_keys()) | {'angel'}
        d = json.load(open(allp))
        out = {}
        for k, v in d.items():
            m = re.match(r'projectile_(?:chr_|char_)?([a-z0-9]+)', k)
            if m and m.group(1) in keys and (v.get('main') or v.get('hit') or v.get('stop') or v.get('hitGroups')):
                out[k] = {kk: vv for kk, vv in v.items() if kk in ('main', 'hit', 'stop', 'rot', 'reached', 'hitGroups', 'hitGroup0')}
        json.dump(out, open(os.path.join(DST, '_proj.json'), 'w'), separators=(',', ':'), sort_keys=True)
        print(len(out), 'projectiles')
