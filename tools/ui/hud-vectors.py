"""[CUSTOM 2026-12-10] (owner: "Can you redraw everything in the top bar that is from the game? Those look blurry while ours
are crisp" — redraw the shapes, keep the pixel art; match closely) Vector redraws of the official top-bar sprites
(ui/battle: the top plate, the phase capsule's plates and icons, the 🔍 buttons, the ready button), traced by hand from the
client's own pixels: each SVG keeps its sprite's pixel size as its viewBox, so the CSS that sizes and nine-slices the
sprites (css/screens/game.css, percentages of the picture) holds for them unchanged. ui/hdSprites.js hands these out in
place of the bitmaps (HUD_VECTORS). The little scene characters (trans_*) stay the game's pixel art.

  python3 tools/ui/hud-vectors.py        → public/img/hud/<sprite>.svg
"""
import math
import os

OUT = os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'img', 'hud')


def svg(name, w, h, body, defs=''):
    s = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">'
         + (f'<defs>{defs}</defs>' if defs else '') + body + '</svg>\n')
    with open(os.path.join(OUT, name + '.svg'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(s)


def pl(pts):
    return ' '.join(f'{x:g},{y:g}' for x, y in pts)


def line(pts, a, w=1.5, col='#fff'):
    return f'<polyline points="{pl(pts)}" fill="none" stroke="{col}" stroke-opacity="{a:g}" stroke-width="{w:g}" stroke-linejoin="miter"/>'


WHITE_LINE = 65 / 255   # the plate's thin white lines (alpha 60–65 of 255)


def plate_frames():
    # [CUSTOM 2026-12-10] (owner: "for the top bar, i can see the segments of the grey line because there is a gap and an
    # offset. make it uniform") the long grey lines that run from the bracket ends (frame_left) into the mid frames sit in
    # the middle of the game's pixel rows (frame_left rows 1 / 17, frame_mid_normal rows 15 / 25, frame_mid_boss rows 8 / 15:
    # y + .5), so with game.css's placement they land on the same line (normal y 20 / 47, boss 18.2 / 49.2), all 1.5 thick
    # frame_mid_normal 183 × 34: the bevelled frame around the phase capsule, a gap in its top edge for STRONGHOLD PROTOCOL
    a = WHITE_LINE
    svg('frame_mid_normal', 183, 34,
        # ([CUSTOM 2026-12-10] owner: "is the colored box not symmetrical or the grey one not symmetrical" — the grey one:
        # its left bevels sat 2–3 px off the game's; now both sides follow the game's 45° bevels, mirrored about x 91.5,
        # the box's centre, so the phase plates centred on it sit evenly inside)
        line([(0, 15.5), (9.6, 15.5), (23.4, 1.8), (61, 1.8)], a)
        + line([(122, 1.8), (159.6, 1.8), (173.4, 15.5), (183, 15.5)], a)
        + line([(0, 25.5), (15, 25.5), (22, 32.5), (161, 32.5), (168, 25.5), (183, 25.5)], a))
    # frame_mid_boss 54 × 24: the boss round's narrow bevelled frame
    svg('frame_mid_boss', 54, 24,
        line([(0, 8.5), (15.2, 8.5), (22.4, 1.2), (32.4, 1.2), (39.8, 8.5), (54, 8.5)], 64 / 255)
        + line([(0, 15.5), (15.4, 15.5), (22.4, 22.6), (32.4, 22.6), (40, 15.5), (54, 15.5)], 64 / 255))
    # frame_left 7 × 19: a bracket's end ([ of the 🔍 frames)
    svg('frame_left', 7, 19, line([(7, 1.5), (1.5, 1.5), (1.5, 7)], a) + line([(1.5, 11), (1.5, 17.5), (7, 17.5)], a))
    # frame_deco_box 120 × 11: the faint long box and the small square beside it
    svg('frame_deco_box', 120, 11,
        f'<rect x="0.5" y="0.5" width="103" height="9.8" fill="none" stroke="#fff" stroke-opacity="{19/255:.3f}" stroke-width="1.2"/>'
        f'<rect x="109.7" y="0.5" width="9.6" height="9.8" fill="none" stroke="#fff" stroke-opacity="{19/255:.3f}" stroke-width="1.2"/>'
        f'<rect x="1" y="1" width="102" height="9" fill="#fff" fill-opacity="{8/255:.3f}"/>'
        f'<rect x="110.5" y="1" width="8" height="9" fill="#fff" fill-opacity="{8/255:.3f}"/>')
    # bg_check_btn 81 × 44: the 🔍 button's bracket frame, its corners 13 / 16 px long, 2 px thick
    b = 51 / 255
    svg('bg_check_btn', 81, 44,
        line([(13, 1), (1, 1), (1, 43), (13, 43)], b, 2) + line([(65, 1), (80, 1), (80, 43), (65, 43)], b, 2))
    # bg_board 40 × 40 (tiled): the band's half-black ground with its faint scanlines (a lighter row every 3⅓ px)
    rows = ''.join(f'<rect x="0" y="{i * 40 / 12:.3f}" width="40" height="1" fill="#131313" fill-opacity=".5"/>' for i in range(12))
    svg('bg_board', 40, 40, '<rect width="40" height="40" fill="#060608" fill-opacity=".5"/>' + rows)
    # bg_circle_left / bg_right 103 × 85: the side discs' faint ring and centre cross
    # (the ring's centre / radius from its full span: x 0–103, bottom row 85 — it runs off the top; brightest at the bottom
    # left, fading towards the top)
    for n, crx in {'bg_circle_left': 49.5, 'bg_right': 53.5}.items():
        svg(n, 103, 85,
            '<circle cx="51.5" cy="33.8" r="50.2" fill="none" stroke="url(#r)" stroke-width="1.1"/>'
            f'<path d="M{crx} 28v11.6M{crx - 6.5} 33.5h13" stroke="#aaa" stroke-opacity="{56/255:.3f}" stroke-width="1.2"/>',
            '<linearGradient id="r" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#aaa" stop-opacity=".02"/>'
            '<stop offset=".45" stop-color="#aaa" stop-opacity=".16"/><stop offset="1" stop-color="#aaa" stop-opacity=".3"/></linearGradient>')
    # bg_round 35 × 18: the round number's light grey box (its corners clipped by a pixel)
    svg('bg_round', 35, 18, '<rect width="35" height="18" rx="1.6" fill="#bbb" fill-opacity=".9"/>')
    # bg_lose_hp (the red glow behind the pending −N) keeps the game's soft bitmap ([CUSTOM 2026-12-10] owner: "revert the
    # bg_lose_hp redraw, that one is probably better blurry because its a background aura")


def capsule(name, w, h, edge, inner, fill, glow, cut=8.5, inset=3.6, pts=None):
    """The phase capsule's bevelled plate: an octagon `inset` px in, corners cut `cut` px (or the octagon `pts`), a 1.6 px
    bright edge with a soft glow outside, a lighter rim just inside it, the dark ground with faint scanlines."""
    i, c = inset, cut
    pts = pts or [(i + c, i), (w - i - c, i), (w - i, i + c), (w - i, h - i - c), (w - i - c, h - i), (i + c, h - i), (i, h - i - c), (i, i + c)]
    p = pl(pts)
    lines = ''.join(f'<rect x="0" y="{y}" width="{w}" height=".6" fill="#000" fill-opacity=".12"/>' for y in range(5, h - 4, 2))
    defs = (f'<filter id="b" x="-10%" y="-30%" width="120%" height="160%"><feGaussianBlur stdDeviation="1.1"/></filter>'
            f'<clipPath id="c"><polygon points="{p}"/></clipPath>')
    body = (f'<polygon points="{p}" fill="none" stroke="{glow}" stroke-width="3" stroke-opacity=".35" filter="url(#b)"/>'
            f'<polygon points="{p}" fill="{fill[0]}" fill-opacity="{fill[1]}"/>'
            f'<g clip-path="url(#c)">{lines}<polygon points="{p}" fill="none" stroke="{inner}" stroke-width="4.5" stroke-opacity=".45" filter="url(#b)"/></g>'
            f'<polygon points="{p}" fill="none" stroke="{edge}" stroke-width="1.6"/>')
    svg(name, w, h, body, defs)


def capsules():
    # [CUSTOM 2026-12-10] (owner: "the grey lines aren't blanketing the inner box nicely … the grey one is okay … change the
    # inner box") the break / battle / unite plates traced from the grey frame around them (frame_mid_normal as game.css
    # lays it: top line y 6.3, bottom y 54, top bevels x + y = 284.3 / mirrored, bottom bevels x − y = 222.5 / mirrored,
    # about x 346): each edge 4.5 units inside the grey line it faces — the long top bevels and short bottom ones alike —
    # its sides at x 270.5 / 421.5, in the plate's units, then moved into each plate's own box (game.css .ghud__mid)
    g, r2 = 4.5, 2 ** .5
    top, bot, tb, bb, xl = 6.3 + g, 54 - g, 284.3 + g * r2, 222.5 + g * r2, 270.5
    half = [(tb - top, top), (xl, tb - xl), (xl, xl - bb), (bb + bot, bot)]          # the left half, top to bottom
    plate = [half[0], (692 - half[0][0], top), (692 - xl, tb - xl), (692 - xl, xl - bb), (692 - half[3][0], bot), half[3], half[2], half[1]]
    def framed(ox, oy):
        return [(round(x - ox, 2), round(y - oy, 2)) for x, y in plate]
    capsule('bg_battle', 155, 43, '#c98420', '#9a6118', ('#412315', .6), '#ff8614', pts=framed(268.5, 8.5))
    capsule('bg_coop', 155, 43, '#c94e25', '#9a4818', ('#412315', .6), '#ff6a14', pts=framed(268.5, 8.5))
    capsule('bg_rest', 157, 45, '#6eae9f', '#30594a', ('#2b2f2e', .8), '#30b280', pts=framed(267.5, 7.5))
    capsule('boss_bg', 56, 36, '#97350d', '#51210f', ('#181311', .9), '#c02200', cut=10.5, inset=3.4)


def check_buttons():
    """The 🔍 buttons (35 × 29 / 61 × 29): a 2 px rounded frame, the lens and handle, the ◀◀ / ▶▶ of the wide ones."""
    def btn(name, w, frame, ground, glyph, arrows=None, lens=(14.7, 12.3)):
        lx, ly = lens
        hx0, hy0 = lx + 4.4, ly + 4.6
        body = (f'<rect x="1" y="1" width="{w - 2}" height="27" rx="3.6" fill="{ground[0]}" fill-opacity="{ground[1]}" '
                f'stroke="{frame[0]}" stroke-opacity="{frame[1]}" stroke-width="2"/>'
                f'<circle cx="{lx}" cy="{ly}" r="5" fill="none" stroke="{glyph}" stroke-width="2.1"/>'
                f'<path d="M{hx0:g} {hy0:g}L{hx0 + 5.2:g} {hy0 + 5.2:g}" stroke="{glyph}" stroke-width="2.3" stroke-linecap="round"/>')
        for tri in arrows or ():
            body += f'<polygon points="{pl(tri)}" fill="{glyph}"/>'
        svg(name, w, 29, body)
    teal, gold = ('#0cbf97', .8), ('#fec826', .8)
    ground, dim = ('#1a1511', .64), ('#1f1d1d', .51)
    back = [[(30.5, 13.8), (40, 8.6), (40, 19)], [(43.5, 13.8), (53, 8.6), (53, 19)]]
    fwd = [[(32, 8.6), (32, 19), (41.5, 13.8)], [(45, 8.6), (45, 19), (54.5, 13.8)]]
    btn('btn_check_player_normal', 35, teal, ground, '#fff')
    btn('btn_check_player_unfold', 35, ('#1b5145', .64), dim, '#5f5f5f')
    btn('btn_check_player_back', 61, teal, ground, '#fff', back, (13.6, 12.4))
    btn('btn_check_enemy', 61, gold, ground, '#fff', fwd, (13.6, 12.4))
    btn('btn_check_enemy_unfold', 35, ('#645422', .64), dim, '#5f5f5f')


def glow_defs(col, sd=1.1, a=.45):
    return (f'<filter id="g" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur in="SourceAlpha" stdDeviation="{sd}"/>'
            f'<feFlood flood-color="{col}" flood-opacity="{a}"/><feComposite operator="in" in2="SourceGraphic"/>'
            '<feComposite operator="in"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>')


def glowed(col, sd=1.2, a=.5):
    """A soft halo of `col` around everything drawn inside (the icons' glow)."""
    return (f'<filter id="g" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur in="SourceAlpha" stdDeviation="{sd}" result="b"/>'
            f'<feFlood flood-color="{col}" flood-opacity="{a}"/><feComposite in2="b" operator="in" result="h"/>'
            '<feMerge><feMergeNode in="h"/><feMergeNode in="SourceGraphic"/></feMerge></filter>')


def tower_icon(name, w, h, col, cx, bar_y, ring_r, body):
    """icon_battle / icon_coop: the crosshair (ring, four bars, hub) over a grave-shaped body. [CUSTOM 2026-12-10] (owner,
    on icon_coop: "the bottom piece is a grave shape / the top piece theres no tip, its just a rectangle like the left and
    right bars / the bottom one is also a bar, not a square / the shapes colors are a little bit different? make them
    uniform color") the top and bottom pieces are plain 1.8-wide bars like the side bars, the body a rectangle with
    round shoulders (radius 4, as the game's), and (owner: "make sure the shapes all consistent width length symmetry")
    every bar 1.8 thick (the ring 1.2), the top bar as long as each side bar, all centred on cx, and the whole group faded once so overlaps don't darken."""
    bx0, bx1, by0, by1 = body
    r = 4                                                                                  # the grave's round shoulders
    top = bar_y - (cx - 5)                         # the top bar reaches as far above the hub as the side bars reach out
    g = (f'<g filter="url(#g)" fill="{col}" opacity=".9">'
         f'<circle cx="{cx}" cy="{bar_y}" r="{ring_r}" fill="none" stroke="{col}" stroke-width="1.2"/>'  # (owner: "outer ring is too thick")
         f'<rect x="{cx - .9:g}" y="{top:g}" width="1.8" height="{by0 - top:g}"/>'                  # the top and bottom bars
         f'<rect x="5" y="{bar_y - .9:g}" width="{w - 10}" height="1.8"/>'                        # the side bars
         f'<circle cx="{cx}" cy="{bar_y}" r="{round(ring_r * 3.4 / 6.6, 2):g}"/>'  # the hub (owner: "the middle circle is too small")
         f'<path d="M{bx0} {by1}V{by0 + r:g}A{r} {r} 0 0 1 {bx0 + r:g} {by0}H{bx1 - r:g}A{r} {r} 0 0 1 {bx1} {by0 + r:g}V{by1}z"/></g>')  # the grave
    svg(name, w, h, g, glowed(col))


def icons():
    tower_icon('icon_battle', 31, 37, '#fec824', 15.3, 15.4, 6.2, (9.5, 21.3, 20.4, 31))
    tower_icon('icon_coop', 33, 39, '#fe6a2e', 16.5, 16, 6.6, (9.6, 23.4, 20.6, 33))



def icon_boss():
    """[CUSTOM 2026-12-10] (owner: "just use shapes make it similar"; "add the four top and bottom wings to this"; "oh that
    looks pretty good") icon_boss 38 × 41, an original simple emblem: a crown over a diamond frame with a solid diamond
    inside, and four slanted wings (the owner's traced crest's wing shape) beside the crown and below the frame — mirrored
    left / right about x = 17.75 and top / bottom about the frame's centre, in the game's #df4524 with its dark halo. The
    crown cuts a 1.2 gap out of the frame's top corner."""
    c, ax, cy, R, t = '#df4524', 17.75, 23.2, 13.2, 2.4
    def dia(r):
        return f'M{ax} {cy - r:g}L{ax + r:g} {cy}L{ax} {cy + r:g}L{ax - r:g} {cy}Z'
    frame = dia(R) + dia(round(R - t * 1.414, 3))                                               # the frame (even-odd ring)
    crown = 'M12.2 13.6L11.6 6.2L14.9 9.3L17.75 4.6L20.6 9.3L23.9 6.2L23.3 13.6Z'
    wing = [(5.2, 6.9), (10.9, 12.25), (10.9, 15), (5.2, 9.65)]                                 # the top-left wing
    wings = []
    for w in (wing, [(x, round(2 * cy - y, 2)) for x, y in wing]):
        wings += [w, [(round(2 * ax - x, 2), y) for x, y in w]]
    defs = (glowed('#000', 1.4, .35) + '<mask id="m"><rect width="38" height="41" fill="#fff"/>'
            f'<path d="{crown}" stroke="#000" stroke-width="2.4" stroke-linejoin="round"/></mask>')
    body = (f'<g filter="url(#g)" fill="{c}"><path d="{frame}" fill-rule="evenodd" mask="url(#m)"/><path d="{crown}"/>'
            f'<path d="{dia(5.2)}"/>' + ''.join(f'<polygon points="{pl(w)}"/>' for w in wings) + '</g>')
    svg('icon_boss', 38, 41, body, defs)


def icon_rest():
    """[CUSTOM 2026-12-10] (owner: "If i trace what the drawing is supposed to look like if it were sharper, would you be able
    to recreate it?") icon_rest 35 × 56, from the owner's tracing over the 16× grid: a figure with one arm bent up beside its
    diamond head (the fist on top), holding a paper in front, a small diamond at the paper's edge, three lightning bolts off
    the head. Each piece sits in front of the one behind it with a 1 px gap (the game's pale seams), in the game's
    #34c3a0 at 70 %."""
    t, gap = '#34c3a0', 2
    # fist, arm and body (owner: "theres two distinct angles on the lower side of his upper arm. in the little triangle
    # between his head and arm, its not a triangle, theres a distinct 45 ish degree small line. his upper arm is too thin
    # and lower arm is too thick"; "maybe 35 degree … for the lower arm, the inside and outside are parallel"): the fist's
    # narrow wrist, a 35° line out to the forearm's inner edge (parallel to its outer edge, 5.6 apart), the gap's lower-left
    # corner filled in, the upper arm's underside bending at (3.6, 26.7); the torso's sides both straight up (owner: "make right
    # side same as left")
    arm = [(8.1, 11.9), (11.2, 11.7), (11.2, 14.6), (10.2, 15.8), (13.86, 18.36), (9.08, 22.4), (10.1, 23.5), (18, 23.5),
           (20, 23.5), (20, 37.5), (22.1, 38), (22.1, 56), (11, 56), (11, 29.6), (3.6, 26.7), (0, 22.75), (8.1, 15.9)]
    head = [(17.6, 9), (24.2, 15.6), (17.6, 22.2), (11, 15.6)]                                # a true diamond (owner: "the head shape should be perfect square/diamond")
    # the tablet: a true rectangle on its left side's slant (owner: "the tablet he's holding should be rectangle shape … the
    # left side is at a good angle, adjust the others"), 11.76 wide
    paper = [(18, 19.8), (29.73, 20.68), (28.43, 38.08), (16.7, 37.2)]
    gem = [(26.3, 30.6), (30.25, 26.65), (34.2, 30.6), (30.25, 34.55)]                        # the hand: a true diamond too
    # the three bolts: one shape — the middle one, its opposite edges parallel and equal (owner: "the middle lines aren't
    # parallel"; "the vertical lines should be parallel as well"; "they don't look symmetrical anymore"; "make their shapes
    # all the same, same shape as the middle bolt. just different angles and position") — turned and placed three times
    bolts = [[(24.4, 0.26), (21.57, 5.73), (23.52, 6.12), (23.07, 10.24), (25.9, 4.77), (23.94, 4.38)],
             [(31.97, 4.47), (26.15, 6.47), (27.29, 8.1), (24.12, 10.77), (29.94, 8.77), (28.79, 7.13)],
             [(34.78, 11.9), (28.92, 10.02), (28.86, 12.01), (24.72, 12.25), (30.58, 14.13), (30.64, 12.13)]]
    layers = [arm, head, paper, gem]
    defs, body = '', ''
    for i, shape in enumerate(layers):
        front = layers[i + 1:]
        if front:  # cut a gap around every piece in front of this one
            defs += (f'<mask id="m{i}"><rect width="35" height="56" fill="#fff"/>'
                     + ''.join(f'<polygon points="{pl(f)}" stroke="#000" stroke-width="{gap}" stroke-linejoin="round"/>' for f in front)
                     + '</mask>')
        body += f'<polygon points="{pl(shape)}"' + (f' mask="url(#m{i})"' if front else '') + '/>'
    body += ''.join(f'<polygon points="{pl(b)}" stroke="{t}" stroke-width=".3" stroke-linejoin="round"/>' for b in bolts)
    svg('icon_rest', 35, 56, f'<g fill="{t}" opacity=".7">{body}</g>', defs)


def ready_button():
    """The ready button's pieces (ui/battle btn_ready): the green / grey square with its soft glow, the ✓ / ✕ boxes, the
    faint outline frame."""
    def square(name, w, h, mid, rim, glow):
        defs = (f'<radialGradient id="f" cx=".5" cy=".5" r=".75"><stop offset="0" stop-color="{mid}"/><stop offset="1" stop-color="{rim}"/></radialGradient>'
                '<filter id="b" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2"/></filter>')
        svg(name, w, h, f'<rect x="3" y="3" width="{w - 6}" height="{h - 6}" fill="{glow}" fill-opacity=".45" filter="url(#b)"/>'
            f'<rect x="6" y="6" width="{w - 12}" height="{h - 12}" fill="url(#f)"/>', defs)
    square('ready_bg', 48, 49, '#19bd99', '#2ad4ae', '#21e9bd')
    square('cancel_bg', 51, 49, '#9f9f9f', '#b5b5b5', '#b5b5b5')
    svg('ready_icon', 25, 25, '<rect x="1.5" y="1.5" width="22" height="22" rx="2.4" fill="none" stroke="#000" stroke-width="3"/>'
        '<path d="M6.4 13.2l4.2 4.3 8.6-9.4" fill="none" stroke="#000" stroke-width="2.6" stroke-linecap="square"/>')
    svg('cancel_icon', 23, 23, '<rect x="1.5" y="1.5" width="20" height="20" rx="2.4" fill="none" stroke="#2f2f2f" stroke-width="3"/>'
        '<path d="M7 7l9 9M16 7l-9 9" stroke="#2f2f2f" stroke-width="2.7"/>')
    svg('ready_frame', 23, 20, '<rect x="1.5" y="1.5" width="20" height="17" fill="none" stroke="#2abe9d" stroke-opacity=".1" stroke-width="1"/>')


def deco_text():
    """frame_deco_txt1 / 3 (103 × 6) RHODES ISLAND TERMINAL SERVICE, frame_deco_txt2 (53 × 5) STRONGHOLD PROTOCOL: the faint
    type as text, stretched to the sprite's own width (any condensed face the system has; it is 5–6 px of faint grey)."""
    f = "font-family=\"'Arial Narrow','Roboto Condensed','DejaVu Sans Condensed',Arial,sans-serif\" font-weight=\"700\""
    for n, w, h, txt, a in (('frame_deco_txt1', 103, 6, 'RHODES ISLAND TERMINAL SERVICE', 106), ('frame_deco_txt3', 103, 6, 'RHODES ISLAND TERMINAL SERVICE', 106),
                            ('frame_deco_txt2', 53, 5, 'STRONGHOLD PROTOCOL', 118)):
        svg(n, w, h, f'<text x="0" y="{h - .4:g}" font-size="{h * 1.12:.2f}" {f} fill="#959595" fill-opacity="{a / 255:.3f}" '
            f'textLength="{w}" lengthAdjust="spacingAndGlyphs">{txt}</text>')


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    plate_frames()
    capsules()
    check_buttons()
    # (owner: "the yellow one is basically the same shape") icon_battle drawn like icon_coop, centred in its own box
    tower_icon('icon_battle', 31, 37, '#fec824', 15.5, 15.4, 6.2, (9.6, 21.4, 20.4, 31))
    tower_icon('icon_coop', 33, 39, '#fe6a2e', 16.5, 16, 6.6, (9.6, 23.4, 20.6, 33))
    # (not a game sprite) the red enemy mark before a boss battle's kill count (css .ghud__mid.is-boss .capsule__foe)
    tower_icon('boss_foe', 31, 37, '#ff4a26', 15.5, 15.4, 6.2, (9.6, 21.4, 20.4, 31))
    icon_rest()
    icon_boss()
    ready_button()
    deco_text()
