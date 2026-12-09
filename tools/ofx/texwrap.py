"""Texture wrap modes of the effect textures → public/assets/ofx/_wrap.json.

  OFX_SRC=… ARK_UNPACKER=… python3 tools/ofx/texwrap.py

Unity samples a texture with its own wrap mode (m_TextureSettings.m_WrapU / V: 0 Repeat, 1 Clamp, 2 Mirror, 3 Mirror
once). An effect that scrolls a clamped texture off its quad (a UV tween / offset animation — 炽焰… blaze2 S3's falling
streak) shows nothing past its edge; drawn with Repeat it wraps round and stays visible. Out: { name: [u, v] } for the
textures that are not Repeat on both axes.
"""
import os, sys, json, glob
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import load

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'public', 'assets', 'ofx', '_wrap.json')
SRC = os.environ.get('OFX_SRC', '')

out = {}
files = sorted(glob.glob(os.path.join(SRC, '**', '*.ab'), recursive=True))
for f in files:
    try:
        env = load.load(f)
    except Exception:
        continue
    for o in env.objects:
        if o.type.name != 'Texture2D':
            continue
        try:
            t = o.read()
            ts = t.m_TextureSettings
            u, v = int(ts.m_WrapU), int(ts.m_WrapV)
        except Exception:
            continue
        if (u, v) != (0, 0):
            out.setdefault(t.m_Name, [u, v])
json.dump(out, open(OUT, 'w'), separators=(',', ':'), sort_keys=True)
print(len(files), 'bundles;', len(out), 'non-repeat textures')
