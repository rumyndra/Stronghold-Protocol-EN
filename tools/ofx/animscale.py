"""tools/ofx/animscale.py — [CUSTOM] the official attack-clip speed limits of every operator, into data/assets.json.

  ARK_UNPACKER=… python3 tools/ofx/animscale.py <charpack dir> [<charpack dir> …]

The game fits an attack clip to the attack interval (GameAssembly, decompiled 2026-11-19):
  * AbstractAnimatedAbility.UpdatePlaybackSpeed — an ability that names its clip (`_animKey`):
        scale = attackTime / clipDuration;  scale = max(scale, MIN_ANIM_SCALE 0.1);
        if _maxAnimScale >= 0: scale = min(scale, _maxAnimScale);  speed = 1 / scale
  * ThreePartOneshotAnimation.InitAnimation — an ability played by a begin / oneshot / end behaviour (`_animKey` empty):
        scale = attackTime / (begin + oneshot + end);  if _minAnimScale >= 0: max(…);  if _maxAnimScale >= 0: min(…)
  An ability whose `_timeMode` is FROM_ANIMATION (1) takes its clip's own length as its attack time: speed 1.
For each operator model (assets.json chars[id].spine.front / .back) this writes `scales`: { clip: [minScale, maxScale] }
(-1 = no limit), or { clip: 'fixed' } for a FROM_ANIMATION ability. Abilities timed SPECIFIED / from the blackboard (2 / 3)
are left out (their attack time is not the interval). shared/animScale.js applies the rule (sim + renderer).
"""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import load

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ASSETS = os.path.join(ROOT, 'data', 'assets.json')
MIN_ANIM_SCALE = 0.1  # AbstractAnimatedAbility.MIN_ANIM_SCALE (global-metadata field default)


def norm(s):
    return ''.join(ch for ch in str(s).lower() if ch.isalnum())


def r3(v):
    return round(float(v), 3)


def scales_of(path):
    env = load.load(path)
    out = {}
    abilities, behaviours = [], []
    for o in env.objects:
        if o.type.name != 'MonoBehaviour':
            continue
        try:
            tt = o.read_typetree()
        except Exception:
            continue
        if '_animKey' in tt and '_maxAnimScale' in tt:
            abilities.append(tt)
        elif '_oneshotAnim' in tt and '_maxAnimScale' in tt:
            behaviours.append(tt)
    for tt in abilities:
        key, mode = tt.get('_animKey') or '', int(tt.get('_timeMode') or 0)
        if not key or key in out:
            continue
        if mode == 1:
            out[key] = 'fixed'
        elif mode == 0:
            out[key] = [MIN_ANIM_SCALE, r3(tt['_maxAnimScale'])]
    for tt in behaviours:
        key = tt.get('_oneshotAnim') or ''
        if key and key not in out:
            out[key] = [r3(tt.get('_minAnimScale', -1)), r3(tt['_maxAnimScale'])]
    return out


def main(dirs):
    assets = json.load(open(ASSETS, encoding='utf8'))
    # [CUSTOM 2026-11-20] a skill mode's ability names the clip by its swap key (灰毫's skill modes: _animKey "Attack",
    # swapped to Skill_Loop / _Down / _Up — public/assets/ofx/_bindings.json modes[].swap): its limits go to those clips
    bpath = os.path.join(ROOT, 'public', 'assets', 'ofx', '_bindings.json')
    binds = (json.load(open(bpath, encoding='utf8')).get('chars') or {}) if os.path.exists(bpath) else {}
    n = 0
    for cid, entry in (assets.get('chars') or {}).items():
        path = next((os.path.join(d, cid + '.ab') for d in dirs if os.path.exists(os.path.join(d, cid + '.ab'))), None)
        if not path:
            continue
        sc = scales_of(path)
        if not sc:
            continue
        for side in ('front', 'back'):
            sp = (entry.get('spine') or {}).get(side)
            if not isinstance(sp, dict):
                continue
            names = list((sp.get('animations') or {}).keys())
            own = {}
            for k, v in sc.items():
                # the prefab's anim key as the skeleton names it: exact, else its _Loop (德克萨斯 "Attack" → Attack_Loop),
                # else the same letters / digits ignoring case and separators (as tools/assets/skillclips.mjs clipName)
                hit = k if k in names else (k + '_Loop' if (k + '_Loop') in names else next((x for x in names if norm(x) == norm(k)), None))
                if hit and hit not in own:
                    own[hit] = v
            for mode in ((binds.get(cid) or {}).get('modes') or {}).values():
                for k, clip in ((mode or {}).get('swap') or {}).items():
                    if k in sc and clip in names and clip not in own:
                        own[clip] = sc[k]
            if own:
                sp['scales'] = own
            else:
                sp.pop('scales', None)
        n += 1
    with open(ASSETS, 'w', encoding='utf8') as f:
        json.dump(assets, f, ensure_ascii=False, separators=(',', ':'))
    print(f'{n} operators')


if __name__ == '__main__':
    main(sys.argv[1:])
