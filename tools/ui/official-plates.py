"""[CUSTOM 2026-12-08] (owner: "get the remaining banners like simulation interupted, or battle ended N lp lost from
game's") Build public/js/ui/officialPlateClips.js — the official round result dialog and run-end / out dialogs of
ui/autochess/[uc]autochessbattle.ab, baked by tools/ui/ui-prefab.py:

  round_result_dialog/panel_perfect  round_result_dialog_perfect (+ its emoji loop)      AutoChessBattleUIRoundResultDialog
  round_result_dialog/panel_miss     round_result_dialog_miss / _done (+ its emoji loop)
  panel_win_first_boss               battle_win_first_boss          EndingStatus 1 NORM_BOSS_WIN   (settle_ending_dialog)
  panel_lose_break_one_boss          battle_lose_break_one_boss     EndingStatus 2 HIDE_BOSS_FAIL
  panel_win_all_boss                 battle_win_all_boss            EndingStatus 3 HIDE_BOSS_WIN
  panel_lose_all_out                 battle_lose_all_out            EndingStatus 4 GAME_OVER
  self_dead_dialog                   battle_lose_you_out_show / _hide                                (the player's own out)

The clips are resampled to 30 fps (the page's keyframes; the clips are 60 fps) and a track that holds one value is kept
as that value alone. The sprites the plates draw are written from the bundle to public/assets/local/ui/oplate/ (the local
client's art: run this on your own client's bundle, PersistentData/Bundles — its language is the art's, the English
client's text sprites in English); a node whose sprite is not a white shape is marked `texture`: ui/transPlate.js
multiplies such a sprite by its colour instead of filling its shape with the colour.

  python3 tools/ui/official-plates.py <ui/autochess/[uc]autochessbattle.ab>
"""
import json, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'public', 'js', 'ui', 'officialPlateClips.js')
PLATES = [
    ('PERFECT', 'round_result_dialog/panel_perfect', 'round_result_dialog_perfect,round_result_dialog_perfect_emoji_loop@panel_left/emoji'),
    ('MISS', 'round_result_dialog/panel_miss', 'round_result_dialog_miss,round_result_dialog_done,round_result_dialog_miss_emoji_loop@panel_left/emoji'),
    ('WIN_FIRST', 'panel_win_first_boss', 'battle_win_first_boss'),
    ('LOSE_BREAK_ONE', 'panel_lose_break_one_boss', 'battle_lose_break_one_boss'),
    ('WIN_ALL', 'panel_win_all_boss', 'battle_win_all_boss'),
    ('LOSE_ALL_OUT', 'panel_lose_all_out', 'battle_lose_all_out'),
    ('SELF_DEAD', 'self_dead_dialog', 'battle_lose_you_out_show,battle_lose_you_out_hide'),
]


def resample(d, fps=30):
    for c in d['clips'].values():
        step = max(1, int(round(c['fps'] / fps)))
        for props in c['tracks'].values():
            for k, v in list(props.items()):
                v = v[::step]
                props[k] = [v[0]] if all(x == v[0] for x in v) else v
        c['fps'] = c['fps'] / step
    return d


ART = os.path.join(ROOT, 'public', 'assets', 'local', 'ui', 'oplate')
_texture = {}


def export_sprites(bundle, plates):
    """Write every sprite the plates draw, as this client's bundle holds it, to public/assets/local/ui/oplate/<name>.png
    (the local client's art, never in git: public/assets/ is ignored), and name each node's sprite by that file — the
    sprite of the bundle itself, by its id: the local extract's ui/battle keeps one sprite per name across bundles (some
    names repeat), and the English client's art in place of the Chinese (img_text_win_all: "All Leader Enemies
    Defeated!"). A node whose sprite is not a white shape is marked `texture`."""
    sys.path.insert(0, os.path.join(HERE, '..', 'ofx'))
    import load
    env = load.load(bundle)
    objs = {o.path_id: o for o in env.objects}
    os.makedirs(ART, exist_ok=True)
    files = {}
    taken = {}
    for d in plates:
        for nd in d['nodes'].values():
            pid = nd.pop('spriteId', None)
            if pid is None or pid not in objs: continue
            if pid not in files:
                name = nd['sprite']
                if taken.get(name, pid) != pid: name = f'{name}__{pid & 0xffffffff:08x}'
                taken[name] = pid
                im = objs[pid].read().image.convert('RGBA')
                im.save(os.path.join(ART, name + '.png'), optimize=True)
                _texture[name] = any(a > 8 and min(r, g, b) < 235 for r, g, b, a in im.getdata())
                files[pid] = name
            nd['sprite'] = files[pid]
            if _texture.get(nd['sprite']): nd['texture'] = True
    return len(files)


HELP_SPRITES = ['arrow', 'assist_emoji_01', 'assist_emoji_02', 'doc_01', 'doc_text_01', 'doc_text_02', 'dot_blank',
                'left_cross', 'left_frame', 'round_bg', 'round_bg_line', 'tile_line']


def export_help(bundle, out_dir):
    """[CUSTOM 2026-12-14] The 联防 plate's sprites (public/assets/ui/helpBattleDialog, render: ui/matchPopups.js HELP_ART,
    transClips.js), until now from a community mirror: the sprites its prefab (help_battle_dialog) draws — by the
    prefab's own references, so of two sprites named `arrow` the plate's — and `left_frame_tint`, its side frame in the
    colour the prefab gives it. → the number written."""
    from PIL import Image
    raw = subprocess.check_output([sys.executable, os.path.join(HERE, 'ui-prefab.py'), bundle, 'help_battle_dialog', 'help_battle_dialog@container'])
    nodes = json.loads(raw)['nodes'].values()
    sys.path.insert(0, os.path.join(HERE, '..', 'ofx'))
    import load
    objs = {o.path_id: o for o in load.load(bundle).objects}
    os.makedirs(out_dir, exist_ok=True)
    done = set()
    for nd in nodes:
        name, pid = nd.get('sprite'), nd.get('spriteId')
        if name not in HELP_SPRITES or pid not in objs:
            continue
        im = objs[pid].read().image.convert('RGBA')
        if name not in done and name != 'left_frame':
            im.save(os.path.join(out_dir, name + '.png'), optimize=True)
            done.add(name)
        if name == 'left_frame' and 'left_frame_tint' not in done:
            r, g, b = (round(255 * c) for c in (nd.get('color') or [1, 1, 1])[:3])
            ch = im.split()
            tint = Image.merge('RGBA', [c.point(lambda v, k=k: v * k // 255) for c, k in zip(ch[:3], (r, g, b))] + [ch[3]])
            tint.save(os.path.join(out_dir, 'left_frame_tint.png'), optimize=True)
            done.add('left_frame_tint')
    return len(done)


def main():
    # [CUSTOM 2026-12-13] (owner: "do whatever it takes for the repo to have the tools needed for a fresh install to
    # match the game") `--game <an AB root of the install> --sprites-only`: what the setup runs — the plates' sprites
    # from the player's own install, the generated script (in git) left as it is. The prefabs are baked side by side.
    sprites_only = '--sprites-only' in sys.argv
    help_out = sys.argv[sys.argv.index('--help-dialog') + 1] if '--help-dialog' in sys.argv else None
    args = [a for i, a in enumerate(sys.argv[1:], 1) if a not in ('--sprites-only', '--help-dialog') and sys.argv[i - 1] != '--help-dialog']
    if args and args[0] == '--game':
        sys.path.insert(0, os.path.join(HERE, '..', 'local-extract'))
        import abroots
        from extract import locate_client
        found = abroots.find(locate_client(args[1] if len(args) > 1 and args[1] != 'auto' else None), 'ui/autochess/[uc]autochessbattle.ab')
        if not found:
            raise SystemExit('ui/autochess/[uc]autochessbattle.ab is not in this install')
        bundle = str(found)
    else:
        bundle = args[0]
    lines = [
        '// [CUSTOM 2026-12-08] (owner: "get the remaining banners like simulation interupted, or battle ended N lp lost from',
        "// game's\") GENERATED by tools/ui/official-plates.py from ui/autochess/[uc]autochessbattle.ab (PersistentData,",
        '// 2026-12-08) — do not edit by hand. The official round result dialog and run-end / out dialogs: each prefab\'s',
        '// RectTransform tree and its clips (tools/ui/ui-prefab.py), drawn by ui/transPlate.js for ui/officialPlates.js.',
        '// Not drawn: the clips\' material curves (`skipped`: the crest\'s shine sweep and the leader ring\'s shader) and the',
        '// two sprites another bundle holds (`unresolvedSprites`). Sprites: public/assets/local/ui/oplate/<sprite>.png, written',
        '// from the same bundle by the tool (the local client\'s art, not in git).',
    ]
    if help_out:
        print('help dialog:', export_help(bundle, help_out), 'sprites')
        return
    from concurrent.futures import ThreadPoolExecutor
    bake = lambda p: subprocess.check_output([sys.executable, os.path.join(HERE, 'ui-prefab.py'), bundle, p[1], p[2]])  # noqa: E731
    with ThreadPoolExecutor(max(1, min(len(PLATES), (os.cpu_count() or 2) - 1))) as pool:
        raws = list(pool.map(bake, PLATES))
    baked = [(p[0], resample(json.loads(raw))) for p, raw in zip(PLATES, raws)]
    n = export_sprites(bundle, [d for _, d in baked])
    print(ART, n, 'sprites')
    if sprites_only:
        return
    for name, d in baked:
        lines.append(f'export const {name} = Object.freeze({json.dumps(d, separators=(",", ":"), ensure_ascii=False)});')
    with open(OUT, 'w', encoding='utf-8', newline='\n') as f:
        f.write('\n'.join(lines) + '\n')
    print(OUT, os.path.getsize(OUT))


if __name__ == '__main__':
    main()
