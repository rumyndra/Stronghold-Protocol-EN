"""[CUSTOM] (owner's request 2026-11-14) Writes public/js/render/faceFlags.js: how each roster operator faces when it
attacks, from the game's own ability settings. Every ability MonoBehaviour of charpack/<charId>.ab that carries
_faceToTarget gives, for the clip it plays (_animKey): 'target' (_faceToTarget or _faceToFirstCastTarget), 'default'
(_faceToDefault), 'front' (_faceToFront) or 'keep' (all off). A clip with abilities of both kinds counts as 'target'.
The skills' own abilities (battle/prefabs/[uc]skills.ab: a prefab per skill, skchr_<name>_<n>) give the same per skill
slot (n − 1), used while that skill runs.

Usage: python face_flags.py <charpack dir> <data/chess.json> <out faceFlags.js> [<[uc]skills.ab>]
"""
import json, os, re, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import aklz4  # noqa: F401  (registers the LZ4AK decoder)
import UnityPy


def policy(t):
    if t.get('_faceToTarget') or t.get('_faceToFirstCastTarget'):
        return 'target'
    if t.get('_faceToDefault'):
        return 'default'
    if t.get('_faceToFront'):
        return 'front'
    return 'keep'


def add(clips, t):
    anim = t.get('_animKey')
    if '_faceToTarget' not in t or '_faceToDefault' not in t or not anim:
        return
    p = policy(t)
    prev = clips.get(anim)
    clips[anim] = 'target' if 'target' in (prev, p) else p


def scan(path):
    env = UnityPy.load(path)
    clips = {}
    for o in env.objects:
        if o.type.name != 'MonoBehaviour':
            continue
        try:
            add(clips, o.read_typetree())
        except Exception:
            continue
    return clips


def scan_skills(path):
    """skill prefab name (its root GameObject) → { clip: policy }"""
    env = UnityPy.load(path)
    objs = {o.path_id: o for o in env.objects}
    go_name, go_tf, tf_parent, tf_go = {}, {}, {}, {}
    for o in env.objects:
        if o.type.name == 'GameObject':
            d = o.read()
            go_name[o.path_id] = d.m_Name
            for c in d.m_Components:
                co = objs.get(c.path_id)
                if co and co.type.name == 'Transform':
                    go_tf[o.path_id] = c.path_id
        elif o.type.name == 'Transform':
            t = o.read_typetree()
            tf_parent[o.path_id] = t['m_Father']['m_PathID']
            tf_go[o.path_id] = t['m_GameObject']['m_PathID']

    def root(go):
        tf, n = go_tf.get(go), 0
        while tf and tf_parent.get(tf) and n < 64:
            tf, n = tf_parent[tf], n + 1
        return go_name.get(tf_go.get(tf, go), '')

    out = {}
    for o in env.objects:
        if o.type.name != 'MonoBehaviour':
            continue
        try:
            t = o.read_typetree()
        except Exception:
            continue
        if '_faceToTarget' in t:
            add(out.setdefault(root(t['m_GameObject']['m_PathID']), {}), t)
    return out


def fmt(m):
    return ', '.join(f"{k}: '{v}'" for k, v in sorted(m.items()))


def main(pack, chess, out, skills_ab=None):
    src = open(chess, encoding='utf8').read()
    ids = sorted(set(re.findall(r'"(char_\d+_[a-z0-9]+)"', src)))
    by_name = {c.split('_', 2)[2]: c for c in ids}
    per_skill = {}
    if skills_ab:
        sk = scan_skills(skills_ab)
        for sid in sorted(set(re.findall(r'"(skchr_([a-z0-9]+)_(\d+))"', src))):
            cid = by_name.get(sid[1])
            if cid and sk.get(sid[0]):
                per_skill.setdefault(cid, {})[int(sid[2]) - 1] = sk[sid[0]]
    lines = []
    for cid in ids:
        f = os.path.join(pack, cid + '.ab')
        clips = scan(f) if os.path.exists(f) else {}
        skills = per_skill.get(cid, {})
        odd = lambda m: any(v != 'target' for v in m.values())
        # a skill's table is kept when it says something the base does not (or overrides an odd base clip)
        skills = {i: m for i, m in skills.items() if odd(m) or any(clips.get(k, 'target') != v for k, v in m.items())}
        if not odd(clips) and not skills:
            continue
        parts = [f"clips: Object.freeze({{ {fmt(clips)} }})"]
        if skills:
            parts.append('skills: Object.freeze({ ' + ', '.join(f"{i}: Object.freeze({{ {fmt(m)} }})" for i, m in sorted(skills.items())) + ' })')
        lines.append(f"  {cid}: Object.freeze({{ {', '.join(parts)} }}),")
    head = open(out, encoding='utf8').read().split('export const ATTACK_FACING')[0] if os.path.exists(out) else ''
    tail = open(out, encoding='utf8').read().split('});', 1)[1] if os.path.exists(out) else ''
    with open(out, 'w', encoding='utf8') as fh:
        fh.write(head + 'export const ATTACK_FACING = Object.freeze({\n' + '\n'.join(lines) + '\n});' + tail)


if __name__ == '__main__':
    main(*sys.argv[1:5])
