"""Decode Unity (2021) AnimationClips (Mecanim streamed/dense/constant + legacy editor curves) into
compact sampled tracks:  [{path, attr, kind, times:[...], values:[[...], ...]}]  (times shared per track).

kind: 'pos' (3), 'rot' (4 quat), 'scl' (3), 'eul' (3), 'f' (1 float, attr = resolved name or '#<crc>').
"""
import struct, zlib, math

TRANSFORM = 4
ATTR_KIND = {1: ('pos', 3), 2: ('rot', 4), 3: ('scl', 3), 4: ('eul', 3)}

TYPE_NAMES = {1: 'GameObject', 4: 'Transform', 23: 'MeshRenderer', 96: 'TrailRenderer', 120: 'LineRenderer',
              198: 'ParticleSystem', 199: 'ParticleSystemRenderer', 212: 'SpriteRenderer', 114: 'MonoBehaviour',
              137: 'SkinnedMeshRenderer', 95: 'Animator', 111: 'Animation'}


def crc(s):
    return zlib.crc32(s.encode('utf-8')) & 0xffffffff


_ATTR_NAMES = {}


def add_attr_names(names):
    for n in names:
        _ATTR_NAMES[crc(n)] = n


SUFFIX = ['', '.r', '.g', '.b', '.a', '.x', '.y', '.z', '.w']
add_attr_names(['m_IsActive', 'm_Enabled'])
PS_FIELDS = [
    'InitialModule.startColor.maxColor', 'InitialModule.startColor.minColor', 'InitialModule.startSize.scalar',
    'InitialModule.startSpeed.scalar', 'InitialModule.startLifetime.scalar', 'EmissionModule.rateOverTime.scalar',
    'InitialModule.startRotation.scalar', 'ShapeModule.radius.value', 'ShapeModule.angle', 'ShapeModule.arc.value',
    'ColorModule.gradient.maxColor', 'EmissionModule.enabled', 'InitialModule.gravityModifier.scalar',
    'simulationSpeed', 'ShapeModule.m_Scale', 'ShapeModule.m_Position', 'ShapeModule.m_Rotation',
    'VelocityModule.x.scalar', 'VelocityModule.y.scalar', 'VelocityModule.z.scalar',
    'UVModule.frameOverTime.scalar', 'SizeModule.curve.scalar', 'InitialModule.startSizeY.scalar',
    'InitialModule.startSizeZ.scalar', 'EmissionModule.m_Bursts.Array.data[0].countCurve.scalar',
    'NoiseModule.strength.scalar', 'ForceModule.x.scalar', 'ForceModule.y.scalar', 'ForceModule.z.scalar',
    'TrailModule.enabled', 'ColorModule.enabled', 'SizeModule.enabled', 'm_Time', 'm_Parameters.widthMultiplier',
    'm_Parameters.colorGradient.key0', 'm_Parameters.colorGradient.key1', 'm_Parameters.colorGradient.key2',
    'm_Parameters.colorGradient.key3', 'm_Color', 'm_Size',
]
add_attr_names([f + s for f in PS_FIELDS for s in SUFFIX])


def add_material_props(props):
    out = []
    for p in props:
        for s in SUFFIX:
            out.append('material.' + p + s)
            out.append('material.' + p + '_ST' + s)
        out.append('material.' + p + '_ST')
    add_attr_names(out)


def attr_name(h):
    return _ATTR_NAMES.get(h, '#%d' % h)


def _floats(data):
    if isinstance(data, (bytes, bytearray)):
        b = bytes(data)
    else:
        b = struct.pack('<%dI' % len(data), *data)
    return b


def decode_streamed(data, curve_count):
    """→ {curveIndex: [(time, c0, c1, c2, c3), ...]} (cubic segments; value = ((c0*dt + c1)*dt + c2)*dt + c3)."""
    b = _floats(data)
    pos, n = 0, len(b)
    keys = {}
    while pos + 8 <= n:
        t, = struct.unpack_from('<f', b, pos)
        cnt, = struct.unpack_from('<I', b, pos + 4)
        pos += 8
        for _ in range(cnt):
            if pos + 20 > n:
                break
            idx, c0, c1, c2, c3 = struct.unpack_from('<i4f', b, pos)
            pos += 20
            keys.setdefault(idx, []).append((t, c0, c1, c2, c3))
    return keys


def eval_seg(segs, t):
    if not segs:
        return 0.0
    k = segs[0]
    for s in segs:
        if s[0] <= t or not math.isfinite(k[0]):
            k = s
        else:
            break
    dt = t - k[0] if math.isfinite(k[0]) else 0.0
    return ((k[1] * dt + k[2]) * dt + k[3]) * dt + k[4]


def decode_clip(clip, sample_rate=30.0):
    """clip: AnimationClip typetree dict. Returns dict(length, loop, tracks)."""
    tracks = []
    length = 0.0
    loop = bool(clip.get('m_AnimationClipSettings', {}).get('m_LoopTime', 0)) if isinstance(clip.get('m_AnimationClipSettings'), dict) else False
    mc = clip.get('m_MuscleClip') or {}
    if mc:
        loop = bool(mc.get('m_LoopTime', loop))
        length = max(0.0, float(mc.get('m_StopTime', 0.0)) - float(mc.get('m_StartTime', 0.0)))
    if clip.get('m_Legacy'):
        # a legacy clip loops by its wrap mode (2 Loop, 4 PingPong, 8 ClampForever holds)
        return decode_legacy(clip, loop or int(clip.get('m_WrapMode', 0)) in (2, 4))
    data = (mc.get('m_Clip') or {}).get('data') or {}
    sc = data.get('m_StreamedClip') or {}
    dc = data.get('m_DenseClip') or {}
    cc = data.get('m_ConstantClip') or {}
    s_count = int(sc.get('curveCount', 0))
    d_count = int(dc.get('m_CurveCount', 0))
    c_vals = list(cc.get('data') or [])
    streamed = decode_streamed(sc.get('data') or [], s_count) if s_count else {}
    dense = list(dc.get('m_SampleArray') or [])
    d_frames = int(dc.get('m_FrameCount', 0))
    d_rate = float(dc.get('m_SampleRate', 30.0)) or 30.0
    d_begin = float(dc.get('m_BeginTime', 0.0))
    start = float(mc.get('m_StartTime', 0.0))

    nt = max(2, int(round(length * sample_rate)) + 1) if length > 0 else 1
    times = [min(length, i / sample_rate) for i in range(nt)]

    def curve_values(ci):
        if ci < s_count:
            segs = streamed.get(ci, [])
            if not segs:
                return [0.0] * nt
            return [eval_seg(segs, start + t) for t in times]
        ci -= s_count
        if ci < d_count:
            out = []
            for t in times:
                f = (start + t - d_begin) * d_rate
                i0 = max(0, min(d_frames - 1, int(math.floor(f))))
                i1 = min(d_frames - 1, i0 + 1)
                a = f - i0
                v0 = dense[i0 * d_count + ci] if i0 * d_count + ci < len(dense) else 0.0
                v1 = dense[i1 * d_count + ci] if i1 * d_count + ci < len(dense) else v0
                out.append(v0 + (v1 - v0) * max(0.0, min(1.0, a)))
            return out
        ci -= d_count
        v = c_vals[ci] if ci < len(c_vals) else 0.0
        return [v] * nt

    binds = (clip.get('m_ClipBindingConstant') or {}).get('genericBindings') or []
    ci = 0
    for b in binds:
        tid = b['typeID']
        attr = b['attribute']
        if b.get('isPPtrCurve'):
            continue   # sprite swaps etc. (handled as PPtr curves, not in the float streams)
        if tid == TRANSFORM:
            kind, n = ATTR_KIND.get(attr, ('f', 1))
            name = kind
        else:
            kind, n = 'f', 1
            name = attr_name(attr)
        cols = [curve_values(ci + k) for k in range(n)]
        ci += n
        vals = [[round(cols[k][i], 5) for k in range(n)] for i in range(nt)]
        vals, tt = _squash(vals, times)
        tracks.append({'path': b['path'], 'type': TYPE_NAMES.get(tid, tid), 'kind': kind, 'attr': name,
                       't': [round(x, 4) for x in tt], 'v': vals})
    return {'len': round(length, 4), 'loop': loop, 'tracks': tracks}


def _squash(vals, times):
    """Drop samples that are linear-interpolable from their neighbours (keeps the curve shape compact)."""
    if len(vals) <= 2:
        if len(vals) == 2 and vals[0] == vals[1]:
            return [vals[0]], [times[0]]
        return vals, times
    if all(v == vals[0] for v in vals):
        return [vals[0]], [times[0]]
    keep = [0]
    for i in range(1, len(vals) - 1):
        a, b, c = vals[keep[-1]], vals[i], vals[i + 1]
        ta, tb, tc = times[keep[-1]], times[i], times[i + 1]
        u = (tb - ta) / (tc - ta) if tc > ta else 0
        if any(abs(a[k] + (c[k] - a[k]) * u - b[k]) > 1e-3 * max(1.0, abs(b[k])) for k in range(len(b))):
            keep.append(i)
    keep.append(len(vals) - 1)
    return [vals[i] for i in keep], [times[i] for i in keep]


def _hermite_eval(keys, t):
    if not keys:
        return 0.0
    if t <= keys[0]['time']:
        return keys[0]['value']
    if t >= keys[-1]['time']:
        return keys[-1]['value']
    for a, b in zip(keys, keys[1:]):
        if a['time'] <= t <= b['time']:
            dt = b['time'] - a['time']
            if dt <= 0:
                return b['value']
            s = (t - a['time']) / dt
            m0 = a['outSlope'] * dt if math.isfinite(a['outSlope']) else 0
            m1 = b['inSlope'] * dt if math.isfinite(b['inSlope']) else 0
            if not math.isfinite(a['outSlope']) or not math.isfinite(b['inSlope']):
                return a['value']
            s2, s3 = s * s, s * s * s
            return (2 * s3 - 3 * s2 + 1) * a['value'] + (s3 - 2 * s2 + s) * m0 + (-2 * s3 + 3 * s2) * b['value'] + (s3 - s2) * m1
    return keys[-1]['value']


def decode_legacy(clip, loop, sample_rate=30.0):
    tracks = []
    length = 0.0
    groups = []
    for key, kind, n in (('m_PositionCurves', 'pos', 3), ('m_ScaleCurves', 'scl', 3), ('m_EulerCurves', 'eul', 3),
                         ('m_RotationCurves', 'rot', 4)):
        for c in clip.get(key) or []:
            keys = c['curve']['m_Curve']
            groups.append((c['path'], kind, n, keys, None))
            if keys:
                length = max(length, keys[-1]['time'])
    for c in clip.get('m_FloatCurves') or []:
        keys = c['curve']['m_Curve']
        groups.append((c['path'], 'f', 1, keys, c['attribute']))
        if keys:
            length = max(length, keys[-1]['time'])
    nt = max(2, int(round(length * sample_rate)) + 1)
    times = [min(length, i / sample_rate) for i in range(nt)]
    for path, kind, n, keys, attr in groups:
        if n == 1:
            vals = [[round(_hermite_eval(keys, t), 5)] for t in times]
        else:
            comp = 'xyzw'[:n]
            vals = []
            for t in times:
                row = []
                for k, cname in enumerate(comp):
                    kk = [{'time': q['time'], 'value': q['value'][cname], 'inSlope': q['inSlope'][cname],
                           'outSlope': q['outSlope'][cname]} for q in keys]
                    row.append(round(_hermite_eval(kk, t), 5))
                vals.append(row)
        vals, tt = _squash(vals, times)
        tracks.append({'path': crc(path), 'pathStr': path, 'type': 'legacy', 'kind': kind, 'attr': attr or kind,
                       't': [round(x, 4) for x in tt], 'v': vals})
    return {'len': round(length, 4), 'loop': loop, 'tracks': tracks}
