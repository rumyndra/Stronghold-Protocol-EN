"""[CUSTOM] The audio signal of each projectile ([uc]projectiles.ab, a projectile root's _overrideAudioSignal): the game plays
a projectile's sound banks (battle.ON_PROJECTILE_BORN / _HIT / _REACH.<signal>) under that signal when one is set — 荒芜拉普兰德's
drones projectile_chr_whitw2_funnel_1 … _3 ring projectile_chr_whitw2_funnel's hit, funnel_s2_1 … _6 funnel_s2's.

  ARK_UNPACKER=… python3 tools/ofx/projsignal.py <[uc]projectiles.ab> <out.json>      → { projectile: signal } (only overrides)

tools/assets/unitsfx.py --signals <out.json> reads it.
"""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import load


def main(src, out):
    env = load.load(src)
    res = {}
    for o in env.objects:
        if o.type.name != 'MonoBehaviour':
            continue
        try:
            tt = o.read_typetree()
        except Exception:
            continue
        sig = tt.get('_overrideAudioSignal')
        if not sig:
            continue
        try:
            go = o.read().m_GameObject.read()
            t = go.m_Transform.read()
            if t.m_Father and t.m_Father.path_id:
                continue   # the root's own script only
            name = go.m_Name
        except Exception:
            continue
        if sig != name:
            res[name] = sig
    json.dump(res, open(out, 'w'), separators=(',', ':'), sort_keys=True)
    print(len(res), 'projectile signals')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
