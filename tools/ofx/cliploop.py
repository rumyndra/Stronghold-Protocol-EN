"""Set `loop` on installed effect JSON clips from the source bundles (tools/ofx/clipdec.py rules: an Animator clip's
m_LoopTime, a legacy clip's wrap mode Loop / PingPong) without a full re-export.

  OFX_SRC=… ARK_UNPACKER=… python3 tools/ofx/cliploop.py [keys…]
"""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fxenv
import load

DST = os.path.join(fxenv.ROOT, 'public', 'assets', 'ofx')


def loops(env):
    out = {}
    for o in env.objects:
        if o.type.name != 'AnimationClip':
            continue
        try:
            t = o.read_typetree()
        except Exception:
            continue
        st = t.get('m_AnimationClipSettings') if isinstance(t.get('m_AnimationClipSettings'), dict) else {}
        lp = bool(st.get('m_LoopTime', 0))
        if t.get('m_Legacy'):
            lp = lp or int(t.get('m_WrapMode', 0)) in (2, 4)
        out[str(o.path_id)] = lp
    state_seen = set()
    # [CUSTOM] (user report 2026-10-25: 荒芜拉普兰德's drones did not hover) an Animator plays a clip as its state says: the
    # compiled controller's state m_Loop (its blend tree leaf's m_ClipID → m_AnimationClips) decides, whatever the clip's
    # own flag (whitw2_token_0N's pivot clip token_1: m_LoopTime 0, its state loops — the drone bobs at her side)
    for o in env.objects:
        if o.type.name != 'AnimatorController':
            continue
        try:
            t = o.read_typetree()
        except Exception:
            continue
        clips = [c.get('m_PathID') for c in t.get('m_AnimationClips') or []]
        for sm in ((t.get('m_Controller') or {}).get('m_StateMachineArray') or []):
            for st in ((sm.get('data') or sm).get('m_StateConstantArray') or []):
                st = st.get('data') or st
                for bt in st.get('m_BlendTreeConstantArray') or []:
                    for nd in ((bt.get('data') or bt).get('m_NodeArray') or []):
                        nd = nd.get('data') or nd
                        ci = nd.get('m_ClipID')
                        if isinstance(ci, int) and 0 <= ci < len(clips) and clips[ci] is not None:
                            k = str(clips[ci])
                            # (a clip in several states: it loops if any of them loops)
                            out[k] = bool(st.get('m_Loop')) or (out.get(k) if k in state_seen else False)
                            state_seen.add(k)
    return out


def patch(key):
    p = os.path.join(DST, key + '.json')
    src = fxenv.effect_path(key)
    if not (os.path.exists(p) and os.path.exists(src)):
        return 0
    lp = loops(load.load(src))
    doc = json.load(open(p))
    n = 0
    for cid, c in (doc.get('clips') or {}).items():
        v = lp.get(cid.split(':', 1)[-1])
        if c and v is not None and bool(c.get('loop')) != v:
            c['loop'] = v; n += 1
    if n:
        json.dump(doc, open(p, 'w'), separators=(',', ':'))
    return n


if __name__ == '__main__':
    keys = sys.argv[1:] or sorted(f[:-5] for f in os.listdir(DST) if f.endswith('.json') and not f.startswith('_'))
    tot = 0
    for k in keys:
        try:
            n = patch(k)
        except Exception as e:
            print('fail', k, repr(e)[:120]); continue
        tot += n
        if n: print(k, n)
    print('changed', tot)
