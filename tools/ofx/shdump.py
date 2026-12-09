#!/usr/bin/env python3
# tools/ofx/shdump.py — [CUSTOM 2026-11-28] (owner: "for the skins that you suspect would look or sound different from
# base skin, do a audit against game install code") read a shader the way the game runs it: the compiled Direct3D 11
# programs (DXBC, SHDR / SHEX chunk) of a Unity Shader object in the install's shader bundles, disassembled.
#
#   OFX_AB=<…/PersistentData/Bundles>:<…/StreamingAssets/AB/Windows> python3 tools/ofx/shdump.py <name part> [--all] [--decl]
#
# prints, for every shader whose name contains <name part> (--all: every keyword variant, else the first vertex and
# pixel program), its blend state and the instructions. cb[0] is the material's own buffer ($Globals), in the order of
# the shader's properties as used; cb of UnityPerCamera starts with _Time (x = t / 20, y = t).
# What it found for the animated illustrations' family (Torappu/Particles-L2D/…) is written where it is used:
# public/js/render/ofx/player.js (the fragment shader and matUniforms).
# Not a full disassembler: opcodes of shader model 4 / 5 as these shaders use them; declarations are shown raw.
import os
import struct
import sys

OPS = ('add and break breakc call callc case continue continuec cut default deriv_rtx deriv_rty discard div dp2 dp3 dp4 '
       'else emit emitthencut endif endloop endswitch eq exp frc ftoi ftou ge iadd if ieq ige ilt imad imax imin imul ine '
       'ineg ishl ishr itof label ld ld_ms log loop lt mad min max customdata mov movc mul ne nop not or resinfo ret retc '
       'round_ne round_ni round_pi round_z rsq sample sample_c sample_c_lz sample_l sample_d sample_b sqrt switch sincos '
       'udiv ult uge umul umad umax umin ushr utof xor dcl_resource dcl_constantbuffer dcl_sampler dcl_index_range '
       'dcl_gs_out_topo dcl_gs_in_prim dcl_max_out_vtx dcl_input dcl_input_sgv dcl_input_siv dcl_input_ps '
       'dcl_input_ps_sgv dcl_input_ps_siv dcl_output dcl_output_sgv dcl_output_siv dcl_temps dcl_indexable_temp '
       'dcl_global_flags').split()
TYPES = {0: 'r', 1: 'v', 2: 'o', 3: 'x', 4: 'l', 5: 'd', 6: 's', 7: 't', 8: 'cb', 9: 'icb', 10: 'label', 11: 'vPrim', 12: 'oDepth', 13: 'null'}
COMP = 'xyzw'
BLEND = {0: 'Zero', 1: 'One', 2: 'DstColor', 3: 'SrcColor', 4: 'OneMinusDstColor', 5: 'SrcAlpha', 6: 'OneMinusSrcColor',
         7: 'DstAlpha', 8: 'OneMinusDstAlpha', 9: 'SrcAlphaSaturate', 10: 'OneMinusSrcAlpha'}


def operand(tk, i):
    """One operand at token i → (text, next i)."""
    t = tk[i]
    i += 1
    nc, sel, typ, dim = t & 3, (t >> 2) & 3, (t >> 12) & 0xff, (t >> 20) & 3
    ext, mod = t >> 31, 0
    while ext:
        if (tk[i] & 0x3f) == 1:           # an operand modifier: 1 neg, 2 abs, 3 both
            mod = (tk[i] >> 6) & 0xff
        ext = tk[i] >> 31
        i += 1
    pre, post = {0: ('', ''), 1: ('-', ''), 2: ('|', '|'), 3: ('-|', '|')}.get(mod & 3, ('', ''))
    comps = ''
    if nc == 2:
        if sel == 0:
            comps = ''.join(COMP[k] for k in range(4) if (t >> (4 + k)) & 1)
        elif sel == 1:
            comps = ''.join(COMP[(t >> (4 + 2 * k)) & 3] for k in range(4))
        else:
            comps = COMP[(t >> 4) & 3]
    if typ == 4:                          # immediate
        n = 4 if nc == 2 else 1
        vals = [struct.unpack('<f', struct.pack('<I', tk[i + k]))[0] for k in range(n)]
        return 'l(' + ', '.join('%g' % v for v in vals) + ')', i + n
    idx = []
    for d in range(dim):
        rep = (t >> (22 + 3 * d)) & 7
        if rep == 0:
            idx.append(str(tk[i]))
            i += 1
        elif rep == 1:
            idx.append(str(tk[i] | tk[i + 1] << 32))
            i += 2
        elif rep == 2:
            s, i = operand(tk, i)
            idx.append('[' + s + ']')
        else:
            b = tk[i]
            s, i = operand(tk, i + 1)
            idx.append('[%d+%s]' % (b, s))
    name = TYPES.get(typ, 'T%d' % typ) + ('[' + ']['.join(idx) + ']' if typ == 8 else ''.join(idx))
    return pre + name + ('.' + comps if comps else '') + post, i


def programs(data):
    """Every DXBC container in a shader blob → [(kind, [instruction text])]."""
    out, p = [], 0
    while True:
        p = data.find(b'DXBC', p)
        if p < 0:
            return out
        n = struct.unpack_from('<I', data, p + 28)[0]
        for of in struct.unpack_from('<%dI' % n, data, p + 32):
            if data[p + of: p + of + 4] not in (b'SHDR', b'SHEX'):
                continue
            size = struct.unpack_from('<I', data, p + of + 4)[0]
            tk = struct.unpack_from('<%dI' % (size // 4), data, p + of + 8)
            kind = {0: 'pixel', 1: 'vertex'}.get(tk[0] >> 16, str(tk[0] >> 16))
            lines, i = [], 2
            while i < tk[1]:
                t = tk[i]
                op, ln = t & 0x7ff, (t >> 24) & 0x7f
                if op == 53:              # custom data: its length is the next token
                    i += tk[i + 1]
                    continue
                j, e = i + 1, t >> 31
                while e:
                    e = tk[j] >> 31
                    j += 1
                name = OPS[op] if op < len(OPS) else 'op%d' % op
                ops = []
                try:
                    if name in ('dcl_temps', 'dcl_global_flags'):
                        ops = [str(tk[j])] if j < i + ln else []
                    else:
                        while j < i + ln:
                            s, j2 = operand(tk, j)
                            if name.startswith('dcl_') and j2 > i + ln:
                                ops.append('#%d' % tk[j])
                                j += 1
                                continue
                            ops.append(s)
                            j = j2
                except Exception as ex:   # an operand form this reader does not know
                    ops.append('?' + str(ex))
                sat = '_sat' if (t >> 13) & 1 and not name.startswith('dcl') else ''
                lines.append('%s%s %s' % (name, sat, ', '.join(ops)))
                i += max(1, ln)
            out.append((kind, lines))
        p += 4


def flat(x):
    out = []
    for a in x:
        out += flat(a) if isinstance(a, (list, tuple)) else [a]
    return out


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if not args:
        sys.exit(__doc__ or 'usage: shdump.py <name part> [--all] [--decl]')
    want, every, decl = args[0], '--all' in sys.argv, '--decl' in sys.argv
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import fxenv
    from load import load
    import lz4.block
    seen = set()
    for path in fxenv.SHARED:
        if 'shader' not in os.path.basename(path).lower():
            continue
        for o in load(path).objects:
            if o.type.name != 'Shader':
                continue
            sh = o.read()
            pf = sh.m_ParsedForm
            if want not in pf.m_Name or pf.m_Name in seen:
                continue
            seen.add(pf.m_Name)
            print('#### ' + pf.m_Name)
            for ss in pf.m_SubShaders[:1]:
                for ps in ss.m_Passes:
                    if getattr(ps, 'm_Type', 0) == 2:
                        print('  (grab pass)')
                        continue
                    r = ps.m_State.rtBlend0
                    f = lambda v: (BLEND.get(int(v.val), v.val) if not v.name or v.name == '<noninit>' else '[%s]' % v.name)   # noqa: E731
                    print('  Blend %s %s, %s %s   ColorMask %d' % (f(r.srcBlend), f(r.destBlend), f(r.srcBlendAlpha), f(r.destBlendAlpha), int(r.colMask.val)))
            blob = bytes(sh.compressedBlob)
            data = b''.join(lz4.block.decompress(blob[of:of + c], uncompressed_size=d)
                            for of, c, d in zip(flat(sh.offsets), flat(sh.compressedLengths), flat(sh.decompressedLengths)))
            shown = set()
            for kind, lines in programs(data):
                if not every and kind in shown:
                    continue
                shown.add(kind)
                print('  == ' + kind)
                for ln in lines:
                    if decl or not ln.startswith('dcl_'):
                        print('    ' + ln)
    if not seen:
        print('no shader named *%s* in %d shared bundles' % (want, len(fxenv.SHARED)))


if __name__ == '__main__':
    main()
