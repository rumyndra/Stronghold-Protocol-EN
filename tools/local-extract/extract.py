#!/usr/bin/env python3
"""Extract autochess art from a locally installed Arknights client (optional, host-side).

The official CN client ships Unity AssetBundles compressed with a custom LZ4 variant ("LZ4AK");
aklz4.py registers a decoder for it. This script pulls the art the web sources lack:
  - map_autochess / map_autochesssand textures (the real board tile atlas)
  - every Sprite of the three autochess UI bundles (HUD frames, badges, banners, icons)
  - the 6 in-match emoticon themes of 盟约 (activity_table autoChessData.enabledEmoticonThemeIdList; only the
    *_battle sprites, keyed by display_meta_table picId: emoticon/<dir>/<picId>.png, see data/emotes.json)
  - the autochess guidebook pages and battle projectile sprites
  (the emotes and the guidebook pages are on the public mirror too: tools/fetch-assets.mjs downloads them, and the
  client uses these local copies first — GitHub issue #42)
  - the enemy battle Spine models no community dump carries (ENEMY_SPINES: 灼热源石虫 / 炽焰源石虫), from the enemy art
    bundles (refs/arts/enm_art_*.ab) → spine/enemy/<enemyId>/<stem>.skel|.atlas + page PNGs with the [alpha] texture
    merged in (straight RGBA, no `pma`: the atlas gets `size:` like the fetched ones); the client draws them instead of
    the web alias once this manifest lists them (data/assets.json enemies[id].spineLocal, docs/ASSETS.md
    "Enemy aliases")
  - the token (summon) battle Spine models no community dump carries (TOKEN_SPINES: most 自选 summons, 凯瑟琳's
    爬行号·防护单元, 凛御银灰's 风雪之眼), from the battle token prefabs (pkgrps/btl_pfb_tokens_*.ab: the skeleton
    the prefab's Front / only Spine renderer draws) → spine/token/<tokenId>/<stem>.skel|.atlas + merged page PNGs, the
    same format; drawn instead of the avatar diamond once this manifest lists them (data/assets.json
    tokens[id].spineLocal)
  - for the official 3D board (DESIGN §15): the map theme's Material parameters (map/<theme>/materials.json; shader
    names resolved through the shaders/*.ab bundles), the background / device meshes as Wavefront OBJ
    (mesh/<bundle>/<mesh>.obj; UnityPy's exporter, X mirrored into a right-handed frame) and their GameObject
    placement (mesh/<bundle>/prefab.json); of the 卫戍协议 device bundle (arts/maps/common/trap/trap_110.ab) only the
    射击台 (trap_1106_achplat) and 阻隔工事 (trap_1105_accrate): mesh, texture, material → mesh/trap_110, which the
    board draws in place of the 射击台's slab and of the crate's box (GitHub #663)
  - the standard gate / objective effects of every battle map (arts/effects/[pack]map.ab → map/fx: the [opt]start_box /
    [opt]end_box / [opt]start_fly meshes, their merged additive textures, materials and prefab), the blower's texture
    (arts/maps/common/res.ab → map/common: TX_wind_device of the s_wind_device mesh) and the shared water / noise
    textures (arts/maps/effect.ab → map/water) used for deep-sea / mire / smog tiles
  - derived PBR maps for three.js (DERIVED): Unity stores the theme's normal map as two channels (BC5: RG = XY, B = 0;
    DXT5nm in an older bundle: AG = XY, R = 1) and metallic/gloss with the smoothness in A; the board renderer needs
    an RGB normal map (Z rebuilt) and a roughness map in G (1 − smoothness; metalness B = 0), written next to the
    source as <name>_rgb.png / _rough.png
  - WebP copies of the board textures every player downloads with the 3D board (WEBP) and of the 19 guidebook pages
    (GUIDE_WEBP_*), written next to their PNGs; the manifest lists the copy
  - the official battlefield scenes (scenes.py SCENES: one prebuilt scene per 卫戍协议 battlefield) → scene/<stageId>/
    scene.json + scene.bin + lightmap pages and scene/tex/ (the materials' albedo textures). The scene bundles ship
    only while the season runs: they are read from the client when it has them, else from --scenes <dir> (default
    .cache/official-scenes/*, filled by tools/local-extract/fetch_scenes.py)
  - the name card banners (namecards.py, [CUSTOM] 2026-11-22): each name card skin's short banner, per template →
    ui/namecard/<skinId>[__<tmpl>].png (the seat name plate's background)
  - the operators' full-size illustrations (chararts.py, [CUSTOM] 2026-11-22): every roster operator's chararts
    <charId>_1 / _2 picture with its [alpha] mask → char/art/<charId>_1.webp, _2.webp (the room's seat cards and the
    operator card's side banner)
  - the player avatars (avatars.py, [CUSTOM] 2026-11-20): the official avatar list's sprites → ui/avatar/<avatarId>.png and
    the dynamic avatars' Spine skeletons and UI particle effects → ui/dynavatar/ (the room's seat name plates)
  - the official battle effects (特效) of the mode's operators, enemies and tokens (fx.py, DESIGN §33)
    → fx/index.json, fx/textures.json, fx/prefabs/*.json, fx/tex/**.webp (or .png), fx/mesh/*.json, listed in their own
    data/local-fx.json (next to --manifest; data/local-assets.json has no fx group);
    only with an explicit --only fx (a plain run leaves them out): the Phase 1a sample by default, --fx-set used for
    every effect the units reference, --fx-keys <k1,k2> for named prefabs; textures are WebP quality 90 by default,
    --fx-texture-format png selects lossless PNG

Usage:
  python3 -m venv .venv && .venv/bin/pip install -r tools/local-extract/requirements.txt
  .venv/bin/python tools/local-extract/extract.py [--game <install dir or AB root>] [--out public/assets/local] [--only <subdir prefix>]
  python3 tools/local-extract/extract.py --print-jobs     (the job table as JSON, including expectedGroups; needs no dependencies)
  python3 tools/local-extract/extract.py --webp           (only the WebP copies of the board textures and the guide
                                                          pages, from the PNGs already extracted — e.g. the local art
                                                          copied from a release bundle; needs Pillow)
  .venv/bin/python tools/local-extract/extract.py --only scene [--scenes <dir of in-season bundles>]
  .venv/bin/python tools/local-extract/extract.py --only fx [--fx-set sample|used] [--fx-keys k1,k2] [--fx-jobs N]
                                                        [--fx-texture-format webp|png]
  .venv/bin/python tools/local-extract/extract.py --only plugin-art [--plugin-root <installation>]
  .venv/bin/python tools/local-extract/extract.py --only skins [--skin-ids char_102_texas,…]
                                                        ([CUSTOM 2026-11-28] the roster operators' outfits — pictures,
                                                        battle models, summons, animated illustrations — into the
                                                        manifest's `chars`; skins.py, docs/SKINS.md "Official outfits")

Writes <out>/**.png|.webp|.skel|.atlas and data/local-assets.json (manifest of what was extracted). With --only, just
the jobs whose output subdir one of the prefixes names run (`enemy` selects `spine/enemy` as `spine/enemy` does), and
their groups replace those of the existing manifest (every other group is kept as is).
Everything is (c) Hypergryph; for private, non-commercial fan use only.
"""
import argparse
import json
import time
import os
import re
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import abroots  # noqa: E402  [CUSTOM 2026-12-11] the client's two bundle roots (downloaded, shipped) read as one
import scenes  # noqa: E402  (the battlefield scene table and exporter; imports UnityPy only when it runs)
import fx  # noqa: E402  (the official battle effects, DESIGN §33; imports UnityPy only when it runs)
import operators  # noqa: E402 (installed plugin operators' optional official art, §34.28)
import base  # noqa: E402  [CUSTOM 2026-12-11] the base art and sound from the install
import versions  # noqa: E402 (the official-version roster's missing presentation art)
import avatars  # noqa: E402 (the player avatars of the room's seat name plates, [CUSTOM] 2026-11-20)
import chararts  # noqa: E402 (the operators' full-size illustrations, [CUSTOM] 2026-11-22)
import namecards  # noqa: E402 (the name card banners of the room's seat name plates, [CUSTOM] 2026-11-22)
import skins  # noqa: E402 (the operators' outfits and animated illustrations, [CUSTOM] 2026-11-28)

ROOT = Path(__file__).resolve().parents[2]
HOME = Path.home()
# The same list tools/setup.mjs reads (client-candidates.json). Do not keep a second copy here.
SPEC = json.loads((Path(__file__).resolve().parent / 'client-candidates.json').read_text('utf-8'))


def _abs(raw):
    return Path(os.path.abspath(os.path.expanduser(str(raw))))


def _is_ab_root(p):
    return (p / 'ui' / 'autochess').exists() or (p / 'arts' / 'maps' / 'map_autochess').exists()


def _ends_with_ab_tail(p):
    norm = str(p).replace('\\', '/').rstrip('/')
    return norm.endswith('/'.join(SPEC['abTail']))


def _prefer_hot(p):
    """[CUSTOM 2026-12-11] The downloaded-bundle root (Arknights_Data/PersistentData/Bundles) beside an install's shipped
    StreamingAssets/AB/Windows, when it exists: Arknights Global keeps the mode's bundles only there; abroots.py reads the
    shipped root too."""
    norm = str(p).replace('\\', '/').rstrip('/')
    tail = '/'.join(SPEC['abTail'])
    if norm.endswith(tail):
        data = Path(norm[:-len(tail)]) / SPEC['abTail'][0]
        hot = data.joinpath(*SPEC['hotTail'][1:])
        if hot.is_dir():
            return hot
    return p


def _has_install_marker(p):
    return (p / 'Arknights.exe').exists() or (p / 'Arknights_Data').exists()


def _named_install(directory):
    for game in SPEC['gameFolders']:
        child = directory / game
        if _has_install_marker(child):
            return child
    return None


def _find_install_root(start):
    """[ASSUMED] One level of children, then at most 8 ancestors. See tools/setup.mjs findInstallRoot."""
    if _has_install_marker(start):
        return start
    named = _named_install(start)
    if named is not None:
        return named
    try:
        children = list(start.iterdir()) if start.is_dir() else []
    except OSError:
        children = []
    for child in children:
        if child.name in SPEC['gameFolders']:
            continue
        if _has_install_marker(child):
            return child
    cur = start
    for _ in range(8):
        parent = cur.parent
        if parent == cur:
            break
        cur = parent
        if _has_install_marker(cur):
            return cur
    return None


def _playcover_bundles(directory):
    text = str(directory)
    sep = os.sep
    playcover = (sep + 'com.hypergryph.arknights' + sep) in text or text.endswith(sep + 'com.hypergryph.arknights')
    for rel in SPEC['playcoverBundleRels']:
        bundles = directory.joinpath(*rel)
        if _is_ab_root(bundles):
            return bundles
        if playcover and bundles.exists():
            return bundles
    return None


def resolve_game_dir(raw):
    """AB root for --game. Install directory, AB root, or PlayCover container. None if it is not a client."""
    if not raw:
        return None
    abs_path = _abs(raw)
    if not abs_path.exists():
        return None
    if _is_ab_root(abs_path):
        return abs_path
    if _ends_with_ab_tail(abs_path):
        return _prefer_hot(abs_path)
    bundles = _playcover_bundles(abs_path)
    if bundles is not None:
        return bundles
    install = _find_install_root(abs_path)
    if install is None:
        return None
    return _prefer_hot(install.joinpath(*SPEC['abTail']))


def windows_candidate_suffixes():
    out = []
    for base in SPEC['windowsBases']:
        for game in SPEC['gameFolders']:
            out.append('/'.join(list(base) + [game] + list(SPEC['abTail'])))
    return out


def build_candidates(home=None, win=None):
    home = Path(home) if home else HOME
    if win is None:
        win = os.name == 'nt'
    out = []
    seen = set()

    def add(p):
        key = str(p)
        if key not in seen:
            seen.add(key)
            out.append(Path(p))

    bottle = SPEC['defaultCrossoverBottle']
    bottles_root = home.joinpath(*SPEC['crossoverBottles'])
    names = []
    if bottles_root.is_dir():
        try:
            names = sorted((p.name for p in bottles_root.iterdir() if p.is_dir()), key=lambda n: (n != bottle, n))
        except OSError:
            names = []
    if bottle not in names:
        names.insert(0, bottle)
    ab = SPEC['abTail']
    for n in names:
        for pf in SPEC['crossoverProgramFiles']:
            for game in SPEC['gameFolders']:
                add(bottles_root / n / 'drive_c' / pf / Path(*SPEC['crossoverGameTail']) / game / Path(*ab))
    add(home.joinpath(*SPEC['playcoverTail']))
    if not win:
        for prefix in SPEC['winePrefixes']:
            for game in SPEC['gameFolders']:
                add(home / prefix / 'drive_c' / 'Program Files' / Path(*SPEC['crossoverGameTail']) / game / Path(*ab))
    for drive in SPEC['windowsDrives']:
        for base in SPEC['windowsBases']:
            for game in SPEC['gameFolders']:
                install = Path(drive + ':/').joinpath(*(list(base) + [game]))
                add(install.joinpath(*SPEC['hotTail']))  # [CUSTOM 2026-12-11] downloaded bundles first (abroots.py)
                add(install.joinpath(*ab))
    return out


def locate_client(explicit=None):
    """Resolved --game path, else the first candidate that holds the mode, else the first that exists."""
    if explicit:
        return resolve_game_dir(explicit)
    for p in CANDIDATES:
        if _is_ab_root(p):
            return p
    for p in CANDIDATES:
        if p.exists():
            return p
    return None


CANDIDATES = build_candidates()

# In-match emote themes (display_meta_table emoticonData, scene AUTOCHESS_BATTLE), in the order of
# activity_table autoChessData.enabledEmoticonThemeIdList: (themeId, output dir under emoticon/). The dirs are the
# ones of shared/constants.js EMOTE_THEMES / data/emotes.json. Only the *_battle sprites are exported: the bundles also
# hold room / pick pics of other modes (and the autochess room pics are not in the local client at all).
EMOTE_THEMES = [
    ('emoticon_autochess_basic', 'basic'),
    ('emoticon_originium_slug', 'slug'),
    ('emoticon_autochess_basic_2', 'basic_2'),
    ('emoticon_foolsday_doctor', 'fooldoctor'),
    ('emoticon_foolsday_amiya', 'foolamiya'),
    ('emoticon_foolsday_wisdel', 'foolwisdel'),
]
BATTLE_EMOTE = r'^pic_.+_battle$'

# Meshes of the official board scene (DESIGN §15): (bundle, output name under mesh/).
MESH_BUNDLES = [
    ('arts/maps/map_autochess/bkg_mesh.ab', 'map_autochess_bkg'),
    ('arts/maps/common/meshes/s_background_common.ab', 's_background_common'),
    ('arts/maps/common/meshes/s_common_box_01.ab', 's_common_box_01'),
    ('arts/maps/common/meshes/s_wind_device.ab', 's_wind_device'),
]

# (bundle path relative to the AB root, output subdir, which object types to export[, name regex to keep])
JOBS = [
    ('arts/maps/map_autochess/res.ab', 'map/autochess', {'Texture2D', 'Material'}),
    ('arts/maps/map_autochesssand/res.ab', 'map/autochesssand', {'Texture2D', 'Material'}),
    ('ui/autochess/[uc]autochesscommon.ab', 'ui/common', {'Sprite'}),
    ('ui/autochess/[uc]autochessbattle.ab', 'ui/battle', {'Sprite', 'TextAsset'}),
    ('ui/autochess/[uc]autochessouter.ab', 'ui/outer', {'Sprite'}),
    *[(f'ui/emoticon/theme/[uc]{theme}.ab', f'emoticon/{sub}', {'Sprite'}, BATTLE_EMOTE) for theme, sub in EMOTE_THEMES],
    ('arts/guidebookpages/[pack]autochess.ab', 'guide', {'Sprite', 'Texture2D'}),
    ('battle/prefabs/[uc]projectiles.ab', 'projectiles', {'Sprite', 'Texture2D'}),
    # [CUSTOM] (owner's report 2026-11-17: 流星's arrows were white stand-ins) the sprites the projectile prefabs' Body /
    # Sprite SpriteRenderers draw (battle/prefabs/[uc]projectiles.ab → battle/[pack]common.ab): the arrow, the bolt and
    # 白雪's darts (render/fx/projectiles.js PROJ_SPRITES)
    ('battle/[pack]common.ab', 'projsprite', {'Sprite'}, r'^(projectile_arrow_new|projectile_crossbow_new|projectile_yuki|projectile_yuki_boc#2)$'),
    # [CUSTOM] (owner's report 2026-11-23: the card view's stars — ui/outer rarity_N, 13 px tall — "look super low quality")
    # the operator list's rarity stars, rarity_left_0..rarity_left_5 for 1★..6★ (43 px tall, white with their shadow; the
    # plain rarity_4 is drawn as wide as rarity_5, its five stars stretched — the owner: "the five star looks stretched")
    ('arts/rarity_hub.ab', 'ui/rarity', {'Sprite'}, r'^rarity_left_[0-5]$'),
    # official module (uniequip) type icons, keyed by lower-case type name (e.g. 'mar-x')
    ('spritepack/ui_equip_type_hub_h2_0.ab', 'module', {'Sprite'}),
    # [CUSTOM] (user request 2026-10-31) the official skill-range button (a dark pill with a magnifier) the detail card shows
    # under a skill that changes the operator's range (public/js/ui/detailPanel.js SkillRangeButton)
    ('ui/skillrange/common_skill_range_button_black.ab', 'ui/skillrange', {'Sprite'}),
    # [CUSTOM] (owner's request 2026-11-02) the battle underframe's skill-range toggle (underframe_panel/root/group_skill/
    # toggle_skill_range: image_off / image_on) — the grid square at the selected operator's lower right
    # [CUSTOM] (owner's request 2026-11-09) and the pieces of the game's operator card (UICharacterInfoPanel with the
    # act2autochess status / tab-group subpanels of ui/autochess/[uc]autochessbattle.ab, which take these sprites from
    # this bundle): the class icon box, the elite icons, the HP slider, the rounded panel backs, the tab backs, the
    # detail panel's fading back, the sub-class icon back and the skill tag backs (public/js/ui/operatorBanner.js)
    ('arts/ui/[uc]battlecommon.ab', 'ui/battlecommon', {'Sprite'},
     r'^(sprite_skill_range_(on|off)|icon_profession_[a-z]+_lighten|icon_evolve_[0-3]|slider_hp_(back|fill)|sprite_hp_thumb'
     r'|image_round_corner_bkg|black_back|light_black_over_black_back|text_back_alpha_80|sub_profession_icon_back'
     # [CUSTOM 2026-11-23] (owner: the stored charges over the operator's head) char_skill_mark_panel/auto_skill_ready's disc and ring
     r'|image_skill_(tag|duration)_bkg|sprite_circle|sprite_auto)$'),
    # [CUSTOM] (owner's report 2026-11-10) the shop's effects: the textures of the UI effect materials (m_triple_sweep /
    # m_card_triple_outline — the card that completes a merge —, the LEVEL card's level-up burst and loop light: their
    # _BaseTex / _Dissolve1_Tex / the img_uifx_alphamask_01 sprite) from the shared UI effect bundle, and the card outline
    # mask (_Mask_Tex frame_outline_notag, a Texture2D of the battle UI bundle). Two bundles, so two groups.
    # [CUSTOM] (owner's request 2026-11-16) + the 机变 pick screen's glow and ring (img_uifx_basicglow_01 / img_uifx_circle:
    # panel_player_select glow_behind / glow_front / root_circle, group_tip fx / glow2 — ui/turnPopup.js, ui/choiceOverlay.js)
    ('arts/ui/[uc]fxcommon.ab', 'ui/fx', {'Texture2D'},
     r'^(img_uifx_sweep_03|img_uifx_alphamask_01|uifx_dissolve_2|img_uifx_basicmask_03|img_uifx_basicglow_01|img_uifx_circle)$'),
    ('ui/autochess/[uc]autochessbattle.ab', 'ui/battlefx', {'Texture2D'}, r'^frame_outline_notag$'),
    *[(rel, f'mesh/{sub}', {'Mesh', 'GameObject', 'Material', 'Texture2D'}) for rel, sub in MESH_BUNDLES],
    # the official 射击台 model (GitHub round 40: 战场#03's raised tiles by the blue gate were our flat grey slab): the
    # bundle holds every 卫戍协议 device model; keep 射击台 and 阻隔工事 (trap_1105_accrate, #663)
    ('arts/maps/common/trap/trap_110.ab', 'mesh/trap_110', {'Mesh', 'GameObject', 'Material', 'Texture2D'},
     r'^((MT|TX)_)?(trap_1106_achplat|trap_1105_accrate)$'),
    ('arts/effects/[pack]map.ab', 'map/fx', {'Mesh', 'GameObject', 'Material', 'Texture2D'}),
    ('arts/maps/common/res.ab', 'map/common', {'Material', 'Texture2D'}, r'^(TX|MT)_wind_device$'),
    ('arts/maps/effect.ab', 'map/water', {'Texture2D'}, r'water_normal|Caustics|WaterNoise|noise_clouds|Water_Foam|SmoothWaves'),
    # the two textures of the 活性源石 tile's effect map_promote_01 (battle/prefabs/effects/map.ab: four upright quads
    # on the tile's edges, material map_promote_04, Torappu/Particles/Dissolve/Dissolve(CustomData); user request
    # 2026-10-31 "the active originium tiles supposed to have a glowing red border") — render/board3d/materials.js
    # promoteMaterial. Two bundles, so two groups.
    ('refs/fx/texture/flow.ab', 'map/infection_flow', {'Texture2D'}, r'^flow_26$'),
    ('refs/fx/texture/mask.ab', 'map/infection_mask', {'Texture2D'}, r'^mask_123$'),
]

# Local enemy battle Spine models: six earlier-season enemies, plus two no community dump carries
# (isHarryh/Ark-Models lists them with an empty assetList, so
# tools/fetch-assets.mjs aliases them to another enemy's skeleton — the web model): every enemy of data/enemies.json whose
# official battle prefab draws a skeleton of its own that is missing upstream (audited against the client's prefabs, user
# feedback after 0.1.0 report D3: 灼热源石虫 / 炽焰源石虫 — the ELEMENT faction's slugs — were drawn as the plain 源石虫).
# Read from the enemy art bundles: Assets/Torappu/Arts/Enemies/Spines/<…>/<id>_SkeletonData.asset → its skeleton
# TextAsset, the atlas TextAsset of its atlas asset and every page texture of the atlas materials (_MainTex, with its
# _AlphaTex merged in as A). Output: spine/enemy/<id>/ (manifest group spine/enemy/<id>); the client draws the model
# when the group lists every file of data/assets.json enemies[id].spineLocal (whose metadata
# tools/assets/local-enemy-spines.json keeps: `node tools/fetch-assets.mjs --local-spines` after a game update).
ENEMY_SPINES = ['enemy_1201_sfzhi', 'enemy_1249_lysdb', 'enemy_1254_lypa', 'enemy_1275_dwlock',
                'enemy_1305_mhslim', 'enemy_1305_mhslim_2', 'enemy_1373_ltnhor_2', 'enemy_1376_ltndru']
ENEMY_ART = 'refs/arts/enm_art_*.ab'
ENEMY_SPINE_SUB = 'spine/enemy'

# Token (summon) battle Spine models that no community dump carries: fexli/ArknightsResource has most of the 自选
# summons (data/backups.json `tokens`) only as skin variants or not at all, so tools/fetch-assets.mjs reports "missing
# skel" for them and the client drew the avatar diamond. Every token of data/tokens.json and data/backups.json whose
# battle prefab draws a Spine model and that has no web model (audited 2026-10-06 against both local installs). Read from
# the battle token packs (dyn/battle/prefabs/[uc]tokens/<id>.prefab): the SkeletonDataAsset of the prefab's Spine
# renderer — of a directional token (FaceSwitcher with Front / Back / Down renderers, each its own skeleton under the
# same name) the Front one, the model the fetched tokens use too (plan.mjs: Spine/ or Front/) — with its skeleton,
# atlas and page textures as in ENEMY_SPINES. The Windows build carries every one (pkgrps/btl_pfb_tokens_0/4/5.ab; the
# iOS build lacks btl_pfb_tokens_0, and its pages are ASTC rather than BC7). Output: spine/token/<id>/ (manifest group
# spine/token/<id>); the client draws the model when the group lists every file of data/assets.json
# tokens[id].spineLocal (metadata in tools/assets/local-token-spines.json, `node tools/fetch-assets.mjs --local-spines`).
# Not here: the tokens whose prefab draws nothing (an EmptyAnimator in place of the Spine renderer, displayType HIDDEN
# or an effect only, and no avatar in either install's asset index) — 乌尔比安's 从不混淆的方向, 圣聆初雪's frozen
# protection point, 酒神's 迷狂牢笼, 贝洛内's 牵绊, 予愿安洁莉娜's “一会儿见！” (token_10039 / 10058 / 10055 / 10065 / 10071).
TOKEN_SPINE_DEST = {'trap_039_dstnta': 'spine/enemy', 'trap_185_vtlntw': 'spine/enemy'}
TOKEN_SPINES = [
    'token_10002_kalts_mon3tr', 'token_10003_cgbird_bird', 'token_10005_mgllan_drone1', 'token_10005_mgllan_drone2',
    'token_10005_mgllan_drone3', 'token_10007_phatom_twin', 'token_10008_cqbw_box', 'token_10009_weedy_cannon',
    # [CUSTOM 2026-12-04] (owner: "Resolve the remaining known gaps" — the 浊心斯卡蒂 audit) 斯卡蒂的海嗣: the dump
    # carries only its boc#4 outfit, which every 海嗣 wore (the web model stays as its fallback, like 香槟's); its own
    # model is in pkgrps/btl_pfb_tokens_0.ab
    'token_10017_skadi2_dedant',
    'token_10020_ling_soul1', 'token_10020_ling_soul2', 'token_10020_ling_soul3', 'token_10024_ebnhlz_rcube',
    'token_10025_doroth_recttp', 'token_10026_bgsnow_subbow', 'token_10027_ironmn_pile1', 'token_10027_ironmn_pile2',
    'token_10027_ironmn_pile3', 'token_10029_slent2_protrb', 'token_10031_swire2_gdtrap', 'token_10032_jesca2_jckshd', 'token_10034_ray_sndbst',
    'token_10035_wisdel_wward', 'token_10041_cathy_catsld', 'token_10043_necras_skeltn', 'token_10050_monstr_prosts',
    'token_10051_radian_tower1', 'token_10052_radian_tower2', 'token_10053_radian_tower3', 'token_10054_phatm2_encdool',
    'token_10057_svash2_eagle1', 'token_10057_svash2_eagle2', 'token_10057_svash2_eagle3', 'token_10059_nasti_nstdef',
    'token_10060_nasti_nstchr', 'token_10061_nasti_nstbld', 'token_10064_wang_stone1', 'token_10066_closur_ourbase',
    'token_10068_kalts2_mtship', 'token_10069_mcnist_mcgraf', 'token_10070_aphris_pc',
    # [CUSTOM 2026-12-14] (owner: "do whatever it takes for the repo to have the tools needed for a fresh install to
    # match the game") two devices of the waves whose model is a token prefab (pkgrps/btl_pfb_tokens_0 / _1); the
    # manifest has them as enemies (data/assets.json spine/enemy/<id>): written under spine/enemy, TOKEN_SPINE_DEST
    'trap_039_dstnta', 'trap_185_vtlntw',
]
TOKEN_PACKS = 'pkgrps/btl_pfb_tokens_*.ab'
TOKEN_SPINE_SUB = 'spine/token'

# Derived three.js maps: (output subdir, source texture, kind, output name). 'normal_rg' rebuilds Z of a two-channel
# (BC5 or DXT5nm) normal map into an RGB tangent-space map; 'rough_from_gloss' turns Unity's metallic/gloss map
# (smoothness in A) into a roughness (G) / metalness (B) map. Written after the job that exported the source texture.
DERIVED = [
    ('map/autochess', 'TX_autochessi_N', 'normal_rg', 'TX_autochessi_N_rgb'),
    ('map/autochess', 'TX_autochessi_M', 'rough_from_gloss', 'TX_autochessi_M_rough'),
]

# The board textures every player downloads when a match shows the 3D board (public/js/render/board3d/load.js
# PACK_IMAGES; D / common_D / BG also feed the 2D board art, render/boardArt.js): (output subdir, name, mode). A WebP
# copy is written next to the PNG and the manifest lists the copy instead (≈ 6.7 MB → 2.0 MB per cold start); the PNG
# stays for tools/crop-board-atlas.mjs and setup's check. 'lossy' = colour maps at quality 95 with the alpha lossless
# and the RGB under transparent texels kept (`exact`: the board material is opaque and samples it); 'lossless' =
# normal and data maps, whose channels hold independent values that lossy WebP's chroma subsampling would mix (a
# normal map ends up tens of degrees off). A Pillow without WebP support keeps the PNG.
WEBP = [
    ('map/autochess', 'TX_autochessi_D', 'lossy'),
    ('map/autochess', 'TX_autochessi_BG', 'lossy'),
    ('map/autochess', 'TX_autochessi_common_D', 'lossy'),
    ('map/autochess', 'TX_autochessi_N_rgb', 'lossless'),
    ('map/autochess', 'TX_autochessi_M_rough', 'lossless'),
    ('map/autochess', 'TX_autochessi_E', 'lossless'),
    ('map/autochess', 'TX_autochessi_common_E', 'lossless'),
    ('map/common', 'TX_wind_device', 'lossy'),
    ('map/fx', '[opt]merged_textures', 'lossless'),
    ('map/fx', 'T_ending_A', 'lossless'),   # [CUSTOM 2026-12-06] the objective tiles' base parts (end_02, render/board3d/load.js gateEnd)
    ('map/water', '[ucp]TX_water_normal', 'lossless'),
    ('map/water', 'TX_Caustics256', 'lossy'),
    ('map/water', 'T_noise_clouds_01', 'lossless'),
    # StylizedWater's own normal and noise maps, the 活性源石 effect's flow / mask (data in A / R: lossless)
    ('map/water', 'TX_SmoothWaves', 'lossless'),
    ('map/water', 'TX_WaterNoise', 'lossless'),
    ('map/infection_flow', 'flow_26', 'lossless'),
    ('map/infection_mask', 'mask_123', 'lossless'),
    ('mesh/trap_110', 'TX_trap_1106_achplat', 'lossy'),
    ('mesh/trap_110', 'TX_trap_1105_accrate', 'lossy'),
]
WEBP_OPTIONS = {
    'lossy': {'quality': 95, 'method': 6, 'alpha_quality': 100, 'exact': True},
    'lossless': {'lossless': True, 'quality': 100, 'method': 6, 'exact': True},
}

# The 19 玩法说明 pages (output subdir guide: 1024², opaque) get a WebP copy too — every page PNG of the group, each a
# 1.2–1.5 MB download whenever a player opens the guide (public/js/ui/guide.js shows the local page first and preloads
# the next one). Lossy quality 90, the maintainer's choice of 2026-10-12 after a side-by-side comparison at 2× (DESIGN
# §31.1, docs/history/0.2.6.md): 25.6 MB of PNG → 4.2 MB on the CN client's pages (lossless would be 17.4 MB);
# `extract.py --webp` rewrites the copies when GUIDE_WEBP_MODE changes. Method 4: method 6 spends about 8 s
# a page for 0.4 % less.
GUIDE_WEBP_SUB = 'guide'
GUIDE_WEBP_MODE = 'lossy'
GUIDE_WEBP_OPTIONS = {
    'lossless': {'lossless': True, 'quality': 100, 'method': 4, 'exact': True},
    'lossy': {'quality': 90, 'method': 4, 'alpha_quality': 100},
}

# Shader bundles loaded beside every job that exports Materials, only so that the materials' shader references
# (external CABs) resolve to a name in materials.json (e.g. Torappu/Scene/StandardDirectional); nothing is exported
# from them.
SHADER_DEPS = 'shaders/*.ab'
# the root shader bundle ([uc]shaders.ab) holds the Torappu particle shaders of the map effects (map/fx)
SHADER_DEPS_ROOT = '[uc]shaders.ab'

SAFE = re.compile(r'[^A-Za-z0-9_.\-\[\]]+')


def safe_name(name):
    name = SAFE.sub('_', name).strip('._') or 'unnamed'
    return name[:120]


def job_parts(job):
    """(rel, sub, kinds, keep) of a JOBS entry; keep is a compiled name filter or None."""
    rel, sub, kinds = job[:3]
    keep = re.compile(job[3]) if len(job) > 3 and job[3] else None
    return rel, sub, kinds, keep


def only_prefix(prefix):
    """Only the two documented Spine categories have short aliases."""
    prefix = prefix.rstrip('/')
    return {'enemy': 'spine/enemy', 'token': 'spine/token'}.get(prefix, prefix)


def names_sub(only, sub):
    """A prefix names this output directory or one of its parents."""
    return any(sub == only_prefix(p) or sub.startswith(only_prefix(p) + '/') for p in only)


def wants_sub(only, sub):
    """Include parent jobs when selecting an individual model below them."""
    return not only or names_sub(only, sub) or any(only_prefix(p).startswith(sub + '/') for p in only)


def select_jobs(only):
    """Select explicit directories and the two documented Spine aliases."""
    return [j for j in JOBS if wants_sub(only, j[1])]


def enemy_spine_id(container, wanted):
    """The enemy id of an enemy SkeletonData container path (Assets/Torappu/Arts/Enemies/Spines/<dir>[/<n>]/<id>_
    SkeletonData.asset) when it is one of `wanted`, else None."""
    m = re.search(r'/Enemies/Spines/(?:[^/]+/)+([^/]+)_SkeletonData\.asset$', container or '', re.I)
    return m.group(1) if m and m.group(1) in wanted else None


# [CUSTOM 2026-12-13] (owner: "add the still to add stuff" — six enemies had no model on a fresh install) Enemies whose
# model the client keeps under another name: the art's name → the enemy ids drawn with it (the mode's own copies of an
# enemy — 卫戍协议's acdeer, aclionk — and two ids spelt differently from their art). Read from the install's enemy art
# bundles 2026-12-13; before, these models were on one computer only, placed by hand.
ENEMY_SPINE_ALIAS = {
    'enemy_1043_zomsabr': ['enemy_1043_zomsbr'],
    'enemy_1169_duphx': ['enemy_1169_duphlx'],
    'enemy_1169_duphx_2': ['enemy_1169_duphlx_2'],
    'enemy_9021_acduml': ['enemy_9021_acduml_2'],
    'enemy_1559_vtlionk': ['enemy_9032_aclionk'],
    'enemy_2054_smdeer': ['enemy_9033_acdeer'],
}


def enemy_spine_ids(container, wanted):
    """Every wanted enemy id an enemy SkeletonData container draws: its own name, and the ids ENEMY_SPINE_ALIAS gives it."""
    m = re.search(r'/Enemies/Spines/(?:[^/]+/)+([^/]+)_SkeletonData\.asset$', container or '', re.I)
    if not m:
        return []
    return [e for e in [m.group(1), *ENEMY_SPINE_ALIAS.get(m.group(1), [])] if e in wanted]


def token_prefab_id(container, wanted):
    """The token id of a battle token prefab container path (dyn/battle/prefabs/[uc]tokens/<id>.prefab) when it is one
    of `wanted`, else None (a skin's prefab lives under battle/prefabs/skins/character/…)."""
    m = re.search(r'(?:^|/)battle/prefabs/(?:\[uc\])?tokens/([^/]+)\.prefab$', container or '', re.I)
    return m.group(1) if m and m.group(1) in wanted else None


def spine_ids(only, sub, ids):
    """The ids of a Spine model list (ENEMY_SPINES / TOKEN_SPINES, written to `<sub>/<id>`) that run under --only: all of
    them with no prefix, `sub` or the short form of it (`enemy` / `token`) or a parent of it; else those whose output dir
    is a prefix or below one."""
    if not wants_sub(only, sub):
        return []
    if not only or names_sub(only, sub):
        return list(ids)
    return [i for i in ids if any(f'{sub}/{i}' == p.rstrip('/') or f'{sub}/{i}'.startswith(p.rstrip('/') + '/')
                                  for p in only)]


def prefab_spine_nodes(root, objects):
    """The Spine renderers of a prefab, depth first: [(GameObject name, active, skeletonDataAsset PPtr)] for every
    MonoBehaviour holding a `skeletonDataAsset` (Spine's SkeletonAnimation). `root` is the root GameObject's type tree,
    `objects` the bundle's {path id: object}; references into other bundles are skipped."""
    out = []

    def local(pptr):
        return objects.get(pptr.get('m_PathID')) if pptr and not pptr.get('m_FileID') else None

    def walk(go, active, depth):
        tr, refs = None, []
        for c in go.get('m_Component') or []:
            o = local(c.get('component'))
            if o is None:
                continue
            try:
                if o.type.name == 'Transform':
                    tr = o.read_typetree()
                elif o.type.name == 'MonoBehaviour':
                    sda = o.read_typetree().get('skeletonDataAsset')
                    if sda and sda.get('m_PathID'):
                        refs.append(sda)
            except Exception:  # a script without a readable type tree is no Spine renderer we could use
                continue
        active = active and bool(go.get('m_IsActive', 1))
        out.extend((go.get('m_Name') or '', active, ref) for ref in refs)
        if tr is None or depth >= 12:
            return
        for ch in tr.get('m_Children') or []:
            t = local(ch)
            g = local(t.read_typetree().get('m_GameObject')) if t is not None else None
            if g is not None:
                walk(g.read_typetree(), active, depth + 1)

    walk(root, True, 0)
    return out


def pick_spine_node(nodes):
    """The renderer the remake draws among prefab_spine_nodes: of a directional token (a FaceSwitcher with Front / Back /
    Down renderers) the Front one, else one named Spine, else the first — active renderers first; None when empty."""
    live = [n for n in nodes if n[1]] or list(nodes)
    for want in ('Front', 'Spine'):
        hit = next((n for n in live if n[0] == want), None)
        if hit:
            return hit
    return live[0] if live else None


def _num(v, nd=6):
    """JSON-safe rounded float (NaN / inf → 0)."""
    try:
        f = float(v)
    except (TypeError, ValueError):
        return 0
    return round(f, nd) + 0.0 if f == f and abs(f) != float('inf') else 0  # + 0.0: no '-0.0'


def vec(v, keys='xyz'):
    """[x, y, z(, w)] of a UnityPy vector / quaternion (missing components → 0)."""
    return [_num(getattr(v, k, 0)) for k in keys]


def _pptr_name(pptr):
    """Name of the object a PPtr points to, or None (null pointer or an unloaded external bundle)."""
    try:
        if not getattr(pptr, 'm_PathID', 0):
            return None
        return getattr(pptr.read(), 'm_Name', None) or None
    except Exception:  # external dependency not loaded, unsupported type, …
        return None


def material_info(mat):
    """JSON summary of a Material: shader, keywords, textures (by name, with tiling), floats and colours."""
    shader = None
    try:
        sh = mat.m_Shader.read()
        shader = getattr(getattr(sh, 'm_ParsedForm', None), 'm_Name', None) or getattr(sh, 'm_Name', None)
    except Exception:
        shader = None
    props = getattr(mat, 'm_SavedProperties', None)
    textures, floats, colors = {}, {}, {}
    for k, env in (getattr(props, 'm_TexEnvs', None) or []):
        name = _pptr_name(env.m_Texture)
        if name:
            textures[k] = {'texture': name, 'scale': vec(env.m_Scale, 'xy'), 'offset': vec(env.m_Offset, 'xy')}
    for k, v in (getattr(props, 'm_Floats', None) or []):
        floats[k] = _num(v)
    for k, c in (getattr(props, 'm_Colors', None) or []):
        colors[k] = vec(c, 'rgba')
    kw = getattr(mat, 'm_ValidKeywords', None) or getattr(mat, 'm_ShaderKeywords', None) or []
    if isinstance(kw, str):
        kw = kw.split()
    return {'shader': shader, 'keywords': sorted(kw), 'textures': dict(sorted(textures.items())),
            'floats': dict(sorted(floats.items())), 'colors': dict(sorted(colors.items()))}


def prefab_node(go, mesh_keys=None):
    """JSON summary of a GameObject: local transform (Unity space), parent, mesh and material names. `mesh_keys`
    ({mesh path id: manifest key}) names the exported OBJ when two meshes of a bundle share a name."""
    node = {'name': getattr(go, 'm_Name', '') or '', 'parent': None, 'pos': [0, 0, 0], 'rot': [0, 0, 0, 1],
            'scale': [1, 1, 1], 'mesh': None, 'materials': []}
    for c in getattr(go, 'm_Component', None) or []:
        pptr = getattr(c, 'component', c)
        try:
            comp = pptr.read()
        except Exception:
            continue
        kind = type(comp).__name__
        if kind in ('Transform', 'RectTransform'):
            node['pos'] = vec(comp.m_LocalPosition)
            node['rot'] = vec(comp.m_LocalRotation, 'xyzw')
            node['scale'] = vec(comp.m_LocalScale)
            try:
                father = comp.m_Father.read() if getattr(comp.m_Father, 'm_PathID', 0) else None
                node['parent'] = father.m_GameObject.read().m_Name if father else None
            except Exception:
                node['parent'] = None
        elif kind == 'MeshFilter':
            node['mesh'] = _pptr_name(comp.m_Mesh)
            pid = getattr(comp.m_Mesh, 'm_PathID', 0)
            if mesh_keys and pid in mesh_keys and not getattr(comp.m_Mesh, 'm_FileID', 0):
                node['mesh'] = mesh_keys[pid]
        elif kind in ('MeshRenderer', 'SkinnedMeshRenderer'):
            node['materials'] = [_pptr_name(m) for m in getattr(comp, 'm_Materials', None) or []]
    return node


def dep_bundles(ab_root, kinds):
    """Bundles to load next to a job so its references resolve: the shader bundles when it exports Materials."""
    if 'Material' not in kinds:
        return []
    root = abroots.find(ab_root, SHADER_DEPS_ROOT)
    extra = [root] if root is not None and root.is_file() else []
    return [p for p in abroots.glob(ab_root, SHADER_DEPS) if p.is_file()] + extra


_NORMAL_Z = None


def _normal_z_table():
    """Z byte of a unit normal for every (x byte, y byte) pair: 128 + 127·sqrt(max(0, 1 − x² − y²))."""
    global _NORMAL_Z
    if _NORMAL_Z is None:
        t = bytearray(65536)
        for xb in range(256):
            x = xb / 127.5 - 1.0
            for yb in range(256):
                y = yb / 127.5 - 1.0
                z = max(0.0, 1.0 - x * x - y * y) ** 0.5
                t[(xb << 8) | yb] = min(255, int(round(127.5 + 127.5 * z)))
        _NORMAL_Z = bytes(t)
    return _NORMAL_Z


def derive_normal_rg(img):
    """RGB tangent-space normal map from Unity's two-channel one: Z rebuilt per pixel. X and Y are read the way Unity's
    shaders unpack them (UnityCG.cginc UnpackNormalmapRGorAG: x = R · A, y = G), which covers both layouts a client
    build holds: BC5 (R = X, G = Y, B unused, no alpha → A = 1) and DXT5nm (R = 1, G = Y, A = X — the map_autochess
    bundle before the client update of 2026-10)."""
    from PIL import Image, ImageChops
    r, g, _, a = img.convert('RGBA').split()
    x = ImageChops.multiply(r, a)  # exact when either factor is 255
    table = _normal_z_table()
    z = bytes(table[(xb << 8) | yb] for xb, yb in zip(x.tobytes(), g.tobytes()))
    return Image.merge('RGB', (x, g, Image.frombytes('L', img.size, z)))


def derive_rough_from_gloss(img):
    """three.js roughness / metalness map (G = 1 − smoothness from Unity's A, B = metalness 0, R = 1) from a
    Unity metallic/gloss map."""
    from PIL import Image
    rgba = img.convert('RGBA')
    rough = rgba.getchannel('A').point(lambda v: 255 - v)
    return Image.merge('RGB', (Image.new('L', rgba.size, 255), rough, Image.new('L', rgba.size, 0)))


DERIVERS = {'normal_rg': derive_normal_rg, 'rough_from_gloss': derive_rough_from_gloss}

# [CUSTOM 2026-12-14] (owner: "i needed content comparison" — a fresh install's water ripples differed from the PC's)
# normal maps a shader samples as they are (render/board3d/materials.js SW_BUMP reads .xyz): the EN Windows client
# stores TX_SmoothWaves as DXT5nm (R = 1, G = Y, A = X), the layout the PC copy and the shader expect is R = X, G = Y,
# B = 0, A = 1. Rewritten in place; the manifest entry gets `normal: 'rgb'` so setup can tell an older extract.
NORMAL_IN_PLACE = [('map/water', 'TX_SmoothWaves')]


def normal_in_place(img):
    """(R = X, G = Y, B = 0, A = 1) from a DXT5nm normal map (R = 1, A = X); None when it is not in that layout."""
    from PIL import Image
    rgba = img.convert('RGBA')
    r, g, _, a = rgba.split()
    if r.getextrema()[0] < 250:
        return None
    return Image.merge('RGBA', (a, g, Image.new('L', rgba.size, 0), Image.new('L', rgba.size, 255)))


def run_normal_in_place(out_root, sub, manifest, log):
    from PIL import Image
    for nsub, name in NORMAL_IN_PLACE:
        entry = manifest.get(sub, {}).get(name)
        path = Path(out_root) / sub / f'{name}.png'
        if nsub != sub or not isinstance(entry, dict) or not path.exists():
            continue
        try:
            img = normal_in_place(Image.open(path))
            if img is not None:
                img.save(path)
            entry['normal'] = 'rgb'
        except Exception as e:  # the raw map stays (the water's ripples come out flat)
            log(f'  warn normal {name}: {e}')


def run_derived(out_root, sub, manifest, log):
    """Write the DERIVED maps of output subdir `sub` (from its exported PNGs) and record them in the manifest."""
    from PIL import Image
    n = 0
    for dsub, src, kind, name in DERIVED:
        if dsub != sub:
            continue
        path = Path(out_root) / sub / f'{src}.png'
        if not path.exists():
            log(f'  derived {name}: source {src} missing')
            continue
        try:
            img = DERIVERS[kind](Image.open(path))
            img.save(Path(out_root) / sub / f'{name}.png')
        except Exception as e:  # a broken source only drops the derived map (the renderer falls back)
            log(f'  warn derived {name}: {e}')
            continue
        manifest.setdefault(sub, {})[name] = {'path': f'/assets/local/{sub}/{name}.png', 'w': img.width, 'h': img.height,
                                              'kind': 'Derived', 'from': src, 'derive': kind}
        n += 1
    return n


def webp_targets(sub, manifest):
    """(name, mode, Pillow options) of every WebP copy output subdir `sub` gets: its WEBP rows and, for the guide, each
    page of the group (an image entry: its path ends in .png, or in .webp after an earlier run)."""
    out = [(name, mode, WEBP_OPTIONS[mode]) for wsub, name, mode in WEBP if wsub == sub]
    if sub == GUIDE_WEBP_SUB:
        out += [(name, GUIDE_WEBP_MODE, GUIDE_WEBP_OPTIONS[GUIDE_WEBP_MODE])
                for name, entry in sorted(manifest.get(sub, {}).items())
                if isinstance(entry, dict) and str(entry.get('path', '')).endswith(('.png', '.webp'))]
    return out


def run_webp(out_root, sub, manifest, log):
    """Write the WebP copies of output subdir `sub` from its PNGs and point their manifest entries at them."""
    n = 0
    for name, mode, options in webp_targets(sub, manifest):
        entry = manifest.get(sub, {}).get(name)
        png = Path(out_root) / sub / f'{name}.png'
        if not entry or not png.exists():
            continue
        dst = png.with_name(f'{name}.webp')
        try:
            from PIL import Image
            with Image.open(png) as img:
                img.save(dst, 'WEBP', **options)
        except Exception as e:  # no WebP support in this Pillow, or a broken PNG: the entry keeps the PNG
            log(f'  warn webp {name}: {e}')
            continue
        entry.update(path=f'/assets/local/{sub}/{dst.name}', webp=mode)
        n += 1
    return n


def webp_only(out_root, manifest_path, log):
    """--webp: the WEBP copies of an existing extraction (e.g. the local art copied from a release bundle)."""
    try:
        doc = json.loads(Path(manifest_path).read_text(encoding='utf-8'))
    except (OSError, ValueError) as e:
        print(f'No readable manifest at {manifest_path} ({e}). Extract the local art first.', file=sys.stderr)
        return 2
    groups = doc.get('groups') if isinstance(doc, dict) else None
    if not isinstance(groups, dict):
        print(f'{manifest_path} has no groups. Extract the local art first.', file=sys.stderr)
        return 2
    n = sum(run_webp(out_root, sub, groups, log) for sub in dict.fromkeys([*(s for s, _, _ in WEBP), GUIDE_WEBP_SUB]))
    Path(manifest_path).write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    log(f'done: {n} WebP copies, manifest {manifest_path}')
    return 0 if n else 1


def ran_groups(old_groups, new_groups, fx_ran=False):
    """The groups a run replaces: the ones it wrote, and after an fx run the fx / fx/* groups an earlier fx run left in
    the manifest (the fx files have their own list, data/local-fx.json, since 0.3.0's Phase 1b — DESIGN §33.1)."""
    ran = set(new_groups)
    if fx_ran:
        ran |= {g for g in (old_groups or {}) if g == fx.FX_SUB or g.startswith(fx.FX_SUB + '/')}
    return ran


def merge_manifest(old_groups, new_groups, ran_subs):
    """Groups of the previous manifest minus the subdirs that were re-extracted, plus the new ones (sorted keys)."""
    out = {g: v for g, v in (old_groups or {}).items() if g not in ran_subs}
    out.update(new_groups)
    return {g: dict(sorted(out[g].items())) for g in sorted(out)}


def export_bundle(ab_root, job, out_root, manifest, log):
    import aklz4  # noqa: F401  (registers the LZ4AK decoder)
    import UnityPy
    rel, sub, kinds, keep = job_parts(job)
    src = abroots.path(ab_root, rel)
    if not src.exists():
        log(f'skip (missing) {rel}')
        return 0
    try:
        env = UnityPy.load(str(src))
    except Exception as e:  # corrupt or unsupported bundle: report and continue
        log(f'FAIL load {rel}: {e}')
        return 0
    objects = list(env.objects)  # the job's own objects, listed before any dependency joins the environment
    for dep in dep_bundles(ab_root, kinds):
        try:
            env.load_file(str(dep))
        except Exception as e:  # a missing shader only leaves that material's shader name null
            log(f'  warn dependency {dep.name}: {e}')
    out_dir = out_root / sub
    out_dir.mkdir(parents=True, exist_ok=True)
    seen, n = set(), 0
    materials, prefab, gos, mesh_keys = {}, [], [], {}
    for obj in objects:
        t = obj.type.name
        if t not in kinds:
            continue
        try:
            data = obj.read()
            raw_name = getattr(data, 'm_Name', '') or ''
            if keep is not None and not keep.search(raw_name):
                continue
            name = safe_name(raw_name or f'obj_{obj.path_id}')
            if t in ('Sprite', 'Texture2D'):
                img = data.image
                if img is None or img.width < 2 or img.height < 2:
                    continue
                fname = name + '.png'
                if fname in seen:  # same name twice: a Sprite (true aspect) beats its padded Texture2D
                    if t == 'Texture2D' or manifest.get(sub, {}).get(name, {}).get('kind') == 'Sprite':
                        continue
                img.save(out_dir / fname)
                seen.add(fname)
                manifest.setdefault(sub, {})[name] = {
                    'path': f'/assets/local/{sub}/{fname}', 'w': img.width, 'h': img.height, 'kind': t}
                n += 1
            elif t == 'TextAsset':
                raw = data.m_Script
                blob = raw.encode('utf-8', 'surrogateescape') if isinstance(raw, str) else bytes(raw)
                if blob.lstrip(b'\xef\xbb\xbf \t\r\n')[:1] == b'{' and b'"skeleton"' in blob[:200]:
                    fname = name.removesuffix('.skel').removesuffix('.json') + '.json'  # a JSON skeleton (see write_spine)
                elif name.endswith('.atlas') or name.endswith('.skel'):
                    fname = name
                elif blob[:1] in (b'\n', b'') or b'size:' in blob[:200]:
                    fname = name + '.atlas'
                else:
                    fname = name + '.skel'
                (out_dir / fname).write_bytes(blob)
                manifest.setdefault(sub, {})[fname] = {'path': f'/assets/local/{sub}/{fname}', 'kind': t}
                n += 1
            elif t == 'Mesh':
                text = data.export()
                if not text or 'v ' not in text:
                    continue
                fname = name + '.obj'
                if fname in seen:
                    name, fname = f'{name}_{obj.path_id}', f'{name}_{obj.path_id}.obj'
                (out_dir / fname).write_text(text, encoding='utf-8')
                seen.add(fname)
                verts = sum(1 for line in text.splitlines() if line.startswith('v '))
                manifest.setdefault(sub, {})[name] = {'path': f'/assets/local/{sub}/{fname}', 'kind': 'Mesh', 'verts': verts}
                mesh_keys[obj.path_id] = name
                n += 1
            elif t == 'Material':
                materials[raw_name or name] = material_info(data)
            elif t == 'GameObject':
                gos.append(data)  # summarised after every mesh got its manifest key
        except Exception as e:
            log(f'  warn {rel} #{obj.path_id}: {e}')
    if 'TextAsset' in kinds:
        n += export_bundle_spines(objects, sub, out_root, manifest, log, rel)
    for go in gos:
        try:
            prefab.append(prefab_node(go, mesh_keys))
        except Exception as e:
            log(f'  warn {rel} GameObject: {e}')
    for key, fname, payload in (('materials', 'materials.json', materials), ('prefab', 'prefab.json', prefab)):
        if not payload:
            continue
        if isinstance(payload, list):
            payload = sorted(payload, key=lambda nd: (nd['parent'] or '', nd['name']))
        else:
            payload = dict(sorted(payload.items()))
        (out_dir / fname).write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        manifest.setdefault(sub, {})[key] = {'path': f'/assets/local/{sub}/{fname}', 'kind': key.capitalize(), 'count': len(payload)}
        n += 1
    run_normal_in_place(out_root, sub, manifest, log)
    n += run_derived(out_root, sub, manifest, log)
    log(f'{rel}: {n} files -> {sub}')
    k = run_webp(out_root, sub, manifest, log)
    if k:
        log(f'  {k} WebP copies -> {sub}')
    return n


def export_bundle_spines(objects, sub, out_root, manifest, log, rel):
    """[CUSTOM] (owner's request 2026-11-10 "pull the robot") the Spine models a UI bundle carries (a MonoBehaviour
    SkeletonDataAsset `<stem>_SkeletonData`, e.g. the folded shop's robot trap_1096_acshopup of [uc]autochessbattle.ab)
    → write_spine into the job's own subdir: the .skel / .atlas the TextAsset pass wrote plus the page texture they need
    (the job's kinds leave Texture2D out). Returns the file count."""
    by_id, n = {o.path_id: o for o in objects}, 0
    for o in objects:
        if o.type.name != 'MonoBehaviour':
            continue
        try:
            tree = o.read_typetree()
        except Exception:
            continue
        name = tree.get('m_Name', '') or ''
        if not name.endswith('_SkeletonData') or 'skeletonJSON' not in tree:
            continue
        try:
            k = write_spine(by_id, tree, sub, name.removesuffix('_SkeletonData'), out_root, manifest, log)
        except Exception as e:
            log(f'  warn {rel} {name}: {e}')
            continue
        if k:
            n += k
            log(f'  {rel}: Spine {name} -> {sub} ({k} files)')
    return n


def _text_bytes(text_asset):
    raw = text_asset.m_Script
    return raw.encode('utf-8', 'surrogateescape') if isinstance(raw, str) else bytes(raw)


def merge_alpha(rgb, alpha):
    """Straight RGBA page: the main texture's RGB unchanged, A from its [alpha] texture (the split pages:
    _UseAlphaTex 1), else the main texture's own alpha (the newer RGBA pages: _UseAlphaTex 0). The client's Spine pages
    are straight: the local-client skin pages (char_249_mlyss_ambienceSynesthesia_6: 16.3% of the semi-transparent
    pixels have max(RGB) > A, which premultiplied data cannot) and the two enemy pages (119/116 of ~10.7k); the
    downloaded pages are straight too. The extractor writes them as they are and the atlas carries no `pma`: PIXI
    premultiplies once on upload. A page that really were premultiplied would need RGB / (A / 255) here when A > 0
    (unpremultiply; RGB × A is the straight-to-premultiplied direction), or `pma: true` in the atlas — the old
    extractor's `min(RGB, A)` clamp did neither, which darkened the semi-transparent art."""
    from PIL import Image
    r, g, b = rgb.convert('RGB').split()
    if alpha is not None:
        a = alpha.convert('L').resize(rgb.size)
    elif rgb.mode in ('RGBA', 'LA', 'PA') or 'transparency' in rgb.info:
        a = rgb.convert('RGBA').getchannel('A')
    else:
        a = Image.new('L', rgb.size, 255)
    return Image.merge('RGBA', (r, g, b, a))


def _is_page_line(lines, i):
    """Whether line i of a Spine atlas starts a page: a page name is an unindented line without ':' that comes first
    or after a blank line (a region name follows its page's or the previous region's fields)."""
    line = lines[i]
    return bool(line.strip()) and ':' not in line and not line[:1].isspace() and (i == 0 or not lines[i - 1].strip())


def atlas_pages(text):
    """The page names (image files) of a Spine atlas text, in order."""
    lines = text.replace('\r\n', '\n').replace('\r', '\n').lstrip('\ufeff').split('\n')
    return [lines[i].strip() for i in range(len(lines)) if _is_page_line(lines, i)]


def normalize_atlas(text, sizes):
    """Spine atlas text with every page header carrying its real `size: w,h` (`sizes`: page name → (w, h)) and no
    `pma`: merge_alpha writes straight pages, and a literal `pma: true` would stop pixi-spine from premultiplying them.
    Page fields are the unindented `key: value` lines right after a page name (a line after a blank line, or the first
    line); everything else is kept."""
    lines = text.replace('\r\n', '\n').replace('\r', '\n').lstrip('\ufeff').split('\n')
    out, i, n = [], 0, len(lines)
    while i < n:
        line = lines[i]
        if not _is_page_line(lines, i):
            out.append(line)
            i += 1
            continue
        name = line.strip()
        fields, j = [], i + 1
        while j < n and lines[j].strip() and not lines[j][:1].isspace() and ':' in lines[j]:
            fields.append(lines[j])
            j += 1
        fields = [f for f in fields if f.split(':', 1)[0].strip() != 'pma']
        keys = [f.split(':', 1)[0].strip() for f in fields]
        size = sizes.get(name)
        if size:
            sz = f'size: {size[0]},{size[1]}'
            if 'size' in keys:
                fields[keys.index('size')] = sz
            else:
                fields.insert(0, sz)
        out.append(line)
        out.extend(fields)
        i = j
    return '\n'.join(out)


def write_spine(objects, sda, sub, name, out_root, manifest, log, safe_pages=False, page_webp=None):
    """Write one Spine model of a SkeletonDataAsset type tree — its skeleton TextAsset, its atlas TextAsset(s) (straight
    pages, no `pma`: normalize_atlas) and the page textures of the atlas materials (_MainTex with its _AlphaTex merged
    in: merge_alpha) — to <out_root>/<sub>/ as <stem>.skel, <stem>.atlas (one stem: pixi-spine finds the atlas by the
    skeleton's name) and <page>.png, and list them in the manifest group `sub`. Returns the file count; 0 when a part is
    missing or the textures do not match the atlas pages (nothing is written then). `name` labels the log lines and
    names a skeleton without a name.
    [CUSTOM 2026-11-28] `page_webp` (Pillow WebP save options): the pages are written as <page>.webp and named so in
    the atlas — an animated illustration's 4096² page is 5–6 MB as a PNG (skins.py DYN_WEBP)."""
    get = lambda pptr: objects.get(pptr['m_PathID']) if pptr and not pptr.get('m_FileID') else None  # noqa: E731
    skel = get(sda.get('skeletonJSON'))
    if skel is None:
        log(f'  warn {name}: skeleton TextAsset not in this bundle')
        return 0
    ta = skel.read()
    stem = safe_name(getattr(ta, 'm_Name', '') or name).removesuffix('.skel')
    texts, pages = [], {}
    for aref in sda.get('atlasAssets') or []:
        aa = get(aref)
        if aa is None:
            continue
        at = aa.read_typetree()
        af = get(at.get('atlasFile'))
        if af is not None:
            texts.append(_text_bytes(af.read()).decode('utf-8', 'replace'))
        for mref in at.get('materials') or []:
            mo = get(mref)
            if mo is None:
                continue
            props = mo.read_typetree()['m_SavedProperties']
            texs = dict(props['m_TexEnvs'])
            main, alpha = get(texs.get('_MainTex', {}).get('m_Texture')), get(texs.get('_AlphaTex', {}).get('m_Texture'))
            if main is None:
                continue
            mt = main.read()
            pages[safe_name(mt.m_Name) + '.png'] = merge_alpha(mt.image, alpha.read().image if alpha is not None else None)
    if not texts or not pages:
        log(f'  warn {name}: atlas or page textures missing')
        return 0
    atlas = texts[0] if len(texts) == 1 else '\n\n'.join(t.strip('\n') for t in texts) + '\n'
    names = atlas_pages(atlas)
    if safe_pages and set(names) != set(pages):
        # [CUSTOM 2026-11-28] an outfit's pages are named after its skin id (char_102_texas_epoque#7.png): a `#` cannot be
        # in an asset URL, so the atlas page lines take the file-safe names the textures were given above (skins.py)
        rename = {p: safe_name(p.rsplit('.', 1)[0]) + '.png' for p in names}
        lines = atlas.replace('\r\n', '\n').replace('\r', '\n').lstrip('\ufeff').split('\n')
        atlas = '\n'.join(rename.get(line.strip(), line) if _is_page_line(lines, i) else line for i, line in enumerate(lines))
        names = atlas_pages(atlas)
    if set(names) != set(pages):
        if len(names) != 1 or len(pages) != 1:
            log(f'  warn {name}: atlas pages {names} do not match the textures {sorted(pages)}')
            return 0
        pages = {names[0]: next(iter(pages.values()))}  # one page under another name: saved as the atlas names it
    if safe_pages:
        # (a single page saved under the atlas's own name, above: the same file-safe name)
        rename = {p: safe_name(p.rsplit('.', 1)[0]) + '.png' for p in pages}
        if any(a != b for a, b in rename.items()):
            lines = atlas.replace('\r\n', '\n').replace('\r', '\n').lstrip('\ufeff').split('\n')
            atlas = '\n'.join(rename.get(line.strip(), line) if _is_page_line(lines, i) else line for i, line in enumerate(lines))
            pages = {rename[p]: img for p, img in pages.items()}
    if page_webp:
        rename = {p: p.rsplit('.', 1)[0] + '.webp' for p in pages}
        lines = atlas.replace('\r\n', '\n').replace('\r', '\n').lstrip('\ufeff').split('\n')
        atlas = '\n'.join(rename.get(line.strip(), line) if _is_page_line(lines, i) else line for i, line in enumerate(lines))
        pages = {rename[p]: img for p, img in pages.items()}
    blob = _text_bytes(ta)
    # a JSON skeleton (the UI robot trap_1096_acshopup: TextAsset "….skel" holding Spine 3.8 JSON) keeps a .json name —
    # pixi-spine reads a .skel as binary
    skel_name = f'{stem}.json' if blob.lstrip(b'\xef\xbb\xbf \t\r\n')[:1] == b'{' else f'{stem}.skel'
    files = {skel_name: blob,
             f'{stem}.atlas': normalize_atlas(atlas, {p: img.size for p, img in pages.items()}).encode('utf-8')}
    out_dir = Path(out_root) / sub
    out_dir.mkdir(parents=True, exist_ok=True)
    for fname, blob in files.items():
        (out_dir / fname).write_bytes(blob)
        manifest.setdefault(sub, {})[fname] = {'path': f'/assets/local/{sub}/{fname}', 'kind': 'TextAsset'}
    # [CUSTOM 2026-12-20] the model's blends (spine_mix) ride on its skeleton's entry: the records and the client's
    # localSpineEntry carry them on (render/spine.js)
    mix = spine_mix(sda)
    if mix:
        manifest[sub][skel_name]['mix'] = mix
    for fname, img in pages.items():
        if page_webp:
            img.save(out_dir / fname, 'WEBP', **page_webp)
        else:
            img.save(out_dir / fname)
        manifest.setdefault(sub, {})[fname] = {'path': f'/assets/local/{sub}/{fname}', 'w': img.width, 'h': img.height,
                                               'kind': 'Texture2D'}
    return len(files) + len(pages)


def spine_mix(sda):
    """[CUSTOM 2026-12-20] (owner: "when skadi starts first swing, theres a flicker of something. using the outfit")
    How the game blends one clip of this model into the next: the SkeletonDataAsset's `defaultMix` (0 on every model read so far: a clip starts at once)
    and its `fromAnimation` / `toAnimation` / `duration` table (a few: one of 安洁莉娜's outfits, Attack ↔ Idle 0.2 s) →
    {'d': defaultMix, 'p': [[from, to, seconds], …]}, or None when the model blends nothing. Before, the client blended
    every change over 0.12 s: 驭浪 Skadi's back-view limbs, parked far off in her Idle, flew in for the first frames of her
    first Attack."""
    try:
        d = float(sda.get('defaultMix') or 0)
    except (TypeError, ValueError):
        d = 0.0
    fr, to, du = sda.get('fromAnimation') or [], sda.get('toAnimation') or [], sda.get('duration') or []
    pairs = []
    for a, b, t in zip(fr, to, du):
        try:
            t = round(float(t), 4)
        except (TypeError, ValueError):
            continue
        if a and b and t > 0:
            pairs.append([str(a), str(b), t])
    if d <= 0 and not pairs:
        return None
    return {'d': round(max(0.0, d), 4), 'p': pairs}


def fx_selected(only):
    """Whether the fx run (fx.py) runs: only when an --only prefix names fx (or a path under it) — a plain run, with no
    prefix, leaves the effects out (minutes of work and ~100 MB for the full set)."""
    return any(p.rstrip('/') == fx.FX_SUB or p.startswith(fx.FX_SUB + '/') for p in only)


def scene_ids(only):
    """The stage ids of scenes.SCENES that run under --only (all with no prefix, `scene` or a parent of it)."""
    return spine_ids(only, scenes.SCENE_SUB, [sid for sid, _deps in scenes.SCENES])


def expected_local_groups():
    """Group keys a full extract writes into data/local-assets.json (no --only; fx stays out — fx.py FX_GROUPS).

    One key per JOBS output subdir, plus spine/enemy/<id>, spine/token/<id>, scene/<stageId> and scene/tex.
    Derived maps and WebP copies are files inside those groups, not new keys. Sorted. setup's
    tools/local-extract/expected.mjs is this list; test/setup-local-freshness.test.js keeps the copy honest.
    `extract.py --print-jobs` prints it and needs no game client.
    """
    keys = [job[1] for job in JOBS]
    keys += [f'{ENEMY_SPINE_SUB}/{i}' for i in ENEMY_SPINES]
    keys += [f'{TOKEN_SPINE_DEST.get(i, TOKEN_SPINE_SUB)}/{i}' for i in TOKEN_SPINES]
    keys += [f'{scenes.SCENE_SUB}/{sid}' for sid, _deps in scenes.SCENES]
    keys.append(scenes.TEX_SUB)
    # (the player avatars — avatars.SUB / DYN_SUB — are written by a full run but not required: an older extract without
    # them is not stale; the seat plates keep the letter avatar until they are there)
    if len(keys) != len(set(keys)):
        raise RuntimeError('expected local groups are not unique')
    return sorted(keys)


def scene_roots(ab_root, extra):
    """AB roots searched for the scene bundles, in order: the client, --scenes dirs, then every version kept under
    .cache/official-scenes (newest name first)."""
    kept = ROOT / '.cache' / 'official-scenes'
    cached = sorted((p for p in kept.iterdir() if p.is_dir()), reverse=True) if kept.is_dir() else []
    return [*abroots.roots(ab_root), *[Path(p) for p in extra], *cached]


def export_scenes(ab_root, out_root, manifest, log, ids, roots, workers=None):
    """scenes.SCENES (the ids in `ids`) → scene/<stageId>/ (scenes.export_scene); a stage without a scene bundle in
    any root is skipped."""
    root = Path(ab_root)
    shader_deps = dep_bundles(root, {'Material'})
    todo = []
    for sid, deps in scenes.SCENES:
        if sid not in ids:
            continue
        src = scenes.find_scene(sid, roots)
        if src is None:
            log(f'skip (no scene bundle: off-season client, see --scenes) {scenes.scene_bundle(sid)}')
            continue
        todo.append((sid, deps, src))
    # [CUSTOM 2026-12-14] (owner: "running multicore all the way for fastest setup possible") the battlefields are
    # exported side by side, one process each; their parts of the manifest are merged in SCENES order, so it comes
    # out as the one-after-another run wrote it (workers=1 is that run)
    workers = max(1, min(len(todo), workers or abroots.default_workers()))
    if workers > 1:
        tex = {scenes.TEX_SUB: dict(manifest.get(scenes.TEX_SUB, {}))}
        tex_dir = Path(out_root) / scenes.TEX_SUB
        scenes.clear_claims(tex_dir)
        try:
            with ProcessPoolExecutor(max_workers=workers) as pool:
                results = list(pool.map(_scene_step, [(sid, deps, str(src), str(root), str(out_root), shader_deps, tex)
                                                      for sid, deps, src in todo]))
        finally:
            scenes.clear_claims(tex_dir)
        n = 0
        for frag, k, lines in results:
            for line in lines:
                log(line)
            for group, entries in frag.items():
                manifest.setdefault(group, {}).update(entries)
            n += k
        return n
    n = 0
    for sid, deps, src in todo:
        try:
            n += scenes.export_scene(sid, deps, src, root, out_root, manifest, log, material_info, shader_deps)
        except Exception as e:  # one broken scene must not stop the others
            log(f'FAIL scene {sid}: {e}')
    return n


def _scene_step(task):
    """A worker process's battlefield → (its part of the manifest, files written, its log lines). Top-level: picklable."""
    sid, deps, src, root, out_root, shader_deps, tex = task
    scenes.SHARED_CLAIMS = True
    frag = {g: dict(e) for g, e in tex.items()}
    lines = []
    log = lambda *a: lines.append(' '.join(str(x) for x in a))  # noqa: E731
    try:
        n = scenes.export_scene(sid, deps, Path(src), Path(root), Path(out_root), frag, log, material_info, shader_deps)
    except Exception as e:  # one broken scene must not stop the others
        log(f'FAIL scene {sid}: {e}')
        n = 0
    return frag, n, lines


def export_enemy_spines(ab_root, out_root, manifest, log, ids=None):
    """ENEMY_SPINES (or `ids`) from the enemy art bundles (each bundle loaded on its own; stops once every model was
    found)."""
    import aklz4  # noqa: F401  (registers the LZ4AK decoder)
    import UnityPy
    wanted, n = set(ENEMY_SPINES if ids is None else ids), 0
    for f in abroots.glob(ab_root, ENEMY_ART):
        if not wanted:
            break
        try:
            env = UnityPy.load(str(f))
        except Exception as e:  # corrupt or unsupported bundle: report and continue
            log(f'FAIL load {f.name}: {e}')
            continue
        objects = {o.path_id: o for o in env.objects}
        for name, ref in env.container.items():
            for eid in enemy_spine_ids(name, wanted):
                try:
                    k = write_spine(objects, ref.read_typetree(), f'{ENEMY_SPINE_SUB}/{eid}', eid, out_root, manifest, log)
                except Exception as e:
                    log(f'  warn {eid}: {e}')
                    continue
                if k:
                    wanted.discard(eid)
                    n += k
                    log(f'{abroots.rel(ab_root, f)}: {eid} -> {ENEMY_SPINE_SUB}/{eid} ({k} files)')
    for eid in sorted(wanted):
        log(f'skip (not found) enemy Spine {eid}')
    return n


def export_token_spines(ab_root, out_root, manifest, log, ids=None):
    """TOKEN_SPINES (or `ids`) from the battle token packs: each token's prefab → the SkeletonDataAsset its Front / only
    Spine renderer draws (pick_spine_node) → write_spine. Each pack is loaded on its own; stops once every model was
    found."""
    import aklz4  # noqa: F401  (registers the LZ4AK decoder)
    import UnityPy
    wanted, n = set(TOKEN_SPINES if ids is None else ids), 0
    for f in abroots.glob(ab_root, TOKEN_PACKS):
        if not wanted:
            break
        try:
            env = UnityPy.load(str(f))
        except Exception as e:  # corrupt or unsupported bundle: report and continue
            log(f'FAIL load {f.name}: {e}')
            continue
        objects = {o.path_id: o for o in env.objects}
        for name, ref in env.container.items():
            tid = token_prefab_id(name, wanted)
            if not tid:
                continue
            sub = f'{TOKEN_SPINE_DEST.get(tid, TOKEN_SPINE_SUB)}/{tid}'
            try:
                node = pick_spine_node(prefab_spine_nodes(ref.read_typetree(), objects))
                sda = objects.get(node[2]['m_PathID']) if node and not node[2].get('m_FileID') else None
                if sda is None:
                    log(f'  warn {tid}: its prefab has no Spine renderer in this bundle')
                    continue
                k = write_spine(objects, sda.read_typetree(), sub, tid, out_root, manifest, log)
            except Exception as e:
                log(f'  warn {tid}: {e}')
                continue
            if k:
                wanted.discard(tid)
                n += k
                log(f'{abroots.rel(ab_root, f)}: {tid} ({node[0]}) -> {sub} ({k} files)')
    for tid in sorted(wanted):
        log(f'skip (not found) token Spine {tid}')
    return n


def _run_step(kind, ab_root, out_root, payload, manifest, log):
    """One art step, written into `manifest`: the same calls main() made one after another."""
    if kind == 'avatars':
        return avatars.export(ab_root, out_root, manifest, log, want_static=payload[0], want_dyn=payload[1])
    if kind == 'namecards':
        return namecards.export(ab_root, out_root, manifest, log)
    if kind == 'jobs':
        return sum(export_bundle(ab_root, JOBS[i], out_root, manifest, log) for i in payload)
    if kind == 'enemy':
        return export_enemy_spines(ab_root, out_root, manifest, log, payload)
    if kind == 'token':
        return export_token_spines(ab_root, out_root, manifest, log, payload)
    raise ValueError(kind)


def _step(task):
    """A worker process's art step → (its part of the manifest, files written, its log lines). Top-level: picklable."""
    kind, ab_root, out_root, payload = task
    frag, lines = {}, []
    n = _run_step(kind, Path(ab_root), Path(out_root), payload, frag, lambda *a: lines.append(' '.join(str(x) for x in a)))
    return frag, n, lines


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--game', help='install directory or AssetBundle root (…/AB/Windows or PlayCover …/Documents/Bundles)')
    ap.add_argument('--out', default=str(ROOT / 'public/assets/local'))
    ap.add_argument('--manifest', default=str(ROOT / 'data/local-assets.json'))
    ap.add_argument('--plugin-root', default=str(ROOT), help='installation whose plugin JSON and roster are scanned')
    ap.add_argument('--plugin-art', action='store_true', help='explicitly include referenced official operator art in a full run')
    ap.add_argument('--skins', action='store_true',
                    help='include the operators\' outfits and animated illustrations (skins.py, ~2 GB) in a full run; '
                         '--only skins selects them alone')
    ap.add_argument('--skin-ids', default='', metavar='CHAR1,CHAR2', help='with skins: only these operators (charIds)')
    ap.add_argument('--only', action='append', default=[], metavar='SUBDIR',
                    help='only run the jobs whose output subdir this prefix names (repeatable), e.g. emoticon, enemy or '
                         'spine/token')
    ap.add_argument('--scenes', action='append', default=[], metavar='DIR',
                    help='an AB root holding the battlefield scene bundles of an in-season version (repeatable; '
                         'searched after --game and before .cache/official-scenes/*)')
    ap.add_argument('--print-jobs', action='store_true', help='print the job table as JSON and exit')
    # [CUSTOM 2026-12-11] the game's base art and sound from the install (base.py), run by fetch-assets.mjs --client
    ap.add_argument('--base-jobs', metavar='FILE', help='only write the base art / sound / fonts of this job file (base.py)')
    ap.add_argument('--base-force', action='store_true', help='with --base-jobs: rewrite files that already exist')
    ap.add_argument('--fx-set', choices=('sample', 'used'), default='sample',
                    help='with --only fx: the Phase 1a sample (default) or every effect the mode\'s units reference')
    ap.add_argument('--fx-keys', default='', metavar='K1,K2',
                    help='with --only fx: export only these effect prefabs (comma-separated keys)')
    ap.add_argument('--fx-jobs', type=int, default=0, metavar='N', help='with --only fx: worker processes (default up to 8)')
    ap.add_argument('--art-jobs', type=int, default=0, metavar='N',
                    help='worker processes of the art steps (avatars, name cards, illustrations, board / interface / '
                         'emoticon bundles, enemy and summon models); default one fewer than the cores, up to 6; 1 = one after another')
    ap.add_argument('--fx-add-only', action='store_true',
                    help='extract only units/prefabs missing from the current fx index; preserve the existing set')
    ap.add_argument('--fx-texture-format', choices=('webp', 'png'), default='webp',
                    help='with --only fx: WebP quality 90 textures (default) or lossless PNG')
    ap.add_argument('--webp', action='store_true',
                    help='only write the WebP copies of the board textures and the guide pages from the PNGs already '
                         'under --out and list them in the manifest (needs Pillow, not the client)')
    args = ap.parse_args()

    if args.print_jobs:
        jobs = [{'bundle': rel, 'sub': sub, 'kinds': sorted(kinds), 'keep': keep.pattern if keep else None}
                for rel, sub, kinds, keep in map(job_parts, JOBS)]
        derived = [{'sub': sub, 'from': src, 'derive': kind, 'name': name} for sub, src, kind, name in DERIVED]
        webp = [{'sub': sub, 'name': name, 'mode': mode} for sub, name, mode in WEBP]
        print(json.dumps({'emoteThemes': [{'themeId': t, 'dir': d} for t, d in EMOTE_THEMES], 'jobs': jobs,
                          'derived': derived, 'webp': webp,
                          'guideWebp': {'sub': GUIDE_WEBP_SUB, 'mode': GUIDE_WEBP_MODE,
                                        'options': GUIDE_WEBP_OPTIONS[GUIDE_WEBP_MODE]},
                          'enemySpines': {'bundles': ENEMY_ART, 'sub': ENEMY_SPINE_SUB, 'ids': ENEMY_SPINES},
                          'tokenSpines': {'bundles': TOKEN_PACKS, 'sub': TOKEN_SPINE_SUB, 'ids': TOKEN_SPINES},
                          'expectedGroups': expected_local_groups(),
                          'fx': {'sub': fx.FX_SUB, 'groups': list(fx.FX_GROUPS), 'version': fx.FORMAT_VERSION,
                                 'indexVersion': fx.INDEX_VERSION, 'meshVersion': fx.MESH_VERSION,
                                 'manifestVersion': fx.MANIFEST_VERSION, 'optIn': True,
                                 'textureFormat': args.fx_texture_format, 'textureFormats': ['webp', 'png'],
                                 'sample': {'keys': fx.FX_SAMPLE_KEYS, 'units': fx.FX_SAMPLE_UNITS,
                                            'coverage': fx.FX_COVERAGE_KEYS}},
                          'scenes': {'sub': scenes.SCENE_SUB, 'tex': scenes.TEX_SUB,
                                     'version': scenes.SCENE_EXTRACT_VERSION,
                                     'stages': [{'id': sid, 'bundle': scenes.scene_bundle(sid), 'deps': deps}
                                                for sid, deps in scenes.SCENES]}},
                         ensure_ascii=False))
        return 0
    if args.webp:
        return webp_only(Path(args.out), Path(args.manifest), print)

    ab_root = locate_client(args.game)
    if not ab_root or not ab_root.exists():
        print('No Arknights install found. Pass --game <install directory or AssetBundle root>.', file=sys.stderr)
        return 2
    if args.base_jobs:
        print(f'AB root: {ab_root}')
        n = base.export(ab_root, Path(args.out), {}, print, args.base_jobs, force=args.base_force)
        print(f'base: {n} written')
        return 0
    jobs = select_jobs(args.only)
    enemy_ids = spine_ids(args.only, ENEMY_SPINE_SUB, ENEMY_SPINES)
    token_ids = spine_ids(args.only, TOKEN_SPINE_SUB, TOKEN_SPINES)
    stage_ids = scene_ids(args.only)
    fx_on = fx_selected(args.only)
    # §34.28: a normal full run is not consent for optional plugin art. --only plugin-art is explicit too.
    art_on = wants_sub(args.only, operators.SUB) and (bool(args.only) or args.plugin_art)
    art_ids = spine_ids(args.only, operators.SUB, operators.references(Path(args.plugin_root))) if art_on else []
    versions_on = not args.only or 'versions' in args.only
    avatar_on, dynavatar_on = wants_sub(args.only, avatars.SUB), wants_sub(args.only, avatars.DYN_SUB)
    namecard_on = wants_sub(args.only, namecards.SUB)
    charart_on = wants_sub(args.only, chararts.SUB)
    # [CUSTOM 2026-11-28] the outfits: `--only skins` (or one of their output folders), or a full run with --skins
    skin_on = ('skins' in args.only or any(names_sub(args.only, sub) for sub in skins.SUBS)) if args.only else args.skins
    if not skin_on and not jobs and not enemy_ids and not token_ids and not stage_ids and not fx_on and not art_on and not versions_on and not avatar_on and not dynavatar_on and not namecard_on and not charart_on:
        print(f'--only {args.only}: no job matches', file=sys.stderr)
        return 2
    out_root = Path(args.out)
    out_root.mkdir(parents=True, exist_ok=True)
    manifest, total = {}, 0
    chars = {}
    # [CUSTOM 2026-12-14] (owner: "sometimes the utilization goes down to 10% during the process ... what could those
    # be") how long each part of this run took, printed at the end like setup's "Time per step"
    t_mark, parts = [time.monotonic()], []

    def lap(name):
        now = time.monotonic()
        parts.append((name, now - t_mark[0]))
        t_mark[0] = now
    if versions_on:
        total += versions.export(ab_root, out_root, manifest, print, ROOT)
    if art_ids:
        chars, n = operators.export(ab_root, out_root, manifest, print, art_ids)
        total += n
    lap('versions, operators')
    print(f'AB root: {ab_root}')
    # [CUSTOM 2026-12-12] (owner: "why does the operator stuff take so long to extract" / "make everything multi core")
    # the art steps that do not read each other's output — the avatars, the name cards, each output folder's bundles,
    # the enemy models, the summon models — run side by side in worker processes (_step); the illustrations then use
    # their own (chararts.export). Each step's record is merged below in the order the one-after-another run wrote it,
    # so the manifest comes out the same. --art-jobs 1 is the one-after-another run.
    art_workers = max(1, args.art_jobs) if args.art_jobs else abroots.default_workers()
    tasks = []
    if avatar_on or dynavatar_on:
        tasks.append(('avatars', (avatar_on, dynavatar_on)))
    if namecard_on:
        tasks.append(('namecards', None))
    by_sub = {}
    for job in jobs:  # (jobs of one output folder stay together, in their order: a later one reads the earlier one's entries)
        by_sub.setdefault(job[1], []).append(JOBS.index(job))
    for idxs in by_sub.values():
        tasks.append(('jobs', idxs))
    if enemy_ids:
        tasks.append(('enemy', list(enemy_ids)))
    if token_ids:
        tasks.append(('token', list(token_ids)))
    side_by_side = art_workers > 1 and len(tasks) > 1
    done = {}
    if side_by_side:
        print(f'  art steps: {len(tasks)} on {min(art_workers, len(tasks))} processes')
        with ProcessPoolExecutor(max_workers=min(art_workers, len(tasks))) as pool:
            futures = [pool.submit(_step, (kind, str(ab_root), str(out_root), payload)) for kind, payload in tasks]
            for i, fut in enumerate(futures):
                done[i] = fut.result()
    lap(f'art steps ({len(tasks)})')

    def take(kinds):
        """The steps of these kinds, in order: run now (one after another) or merged from their worker's result."""
        n = 0
        for i, (kind, payload) in enumerate(tasks):
            if kind not in kinds:
                continue
            if side_by_side:
                frag, k, lines = done[i]
                for line in lines:
                    print(line)
                for group, entries in frag.items():
                    manifest.setdefault(group, {}).update(entries)
            else:
                k = _run_step(kind, ab_root, out_root, payload, manifest, print)
            n += k
        return n

    total += take(('avatars', 'namecards'))
    # [CUSTOM 2026-12-14] (owner: "you can build those" — the CPU idled between the parts) the battlefields do not read
    # what the illustrations and outfits write: with cores to spare they are exported meanwhile, on a quarter of the
    # workers (their own pool: one process per battlefield), and merged at their usual place below
    scene_job = None
    if stage_ids and (charart_on or skin_on):
        scene_workers = (args.art_jobs or abroots.default_workers()) // 4
        if scene_workers >= 2:
            import threading
            scene_job = {'manifest': {}, 'lines': [], 'n': 0}

            def run_scenes():
                try:
                    scene_job['n'] = export_scenes(ab_root, out_root, scene_job['manifest'], scene_job['lines'].append, stage_ids,
                                                   scene_roots(ab_root, args.scenes), workers=scene_workers)
                except Exception as e:  # noqa: BLE001  (reported where the battlefields' lines are printed)
                    scene_job['lines'].append(f'FAIL battlefields: {e}')
            scene_job['thread'] = threading.Thread(target=run_scenes, daemon=True)
            scene_job['thread'].start()
            print(f'  battlefields: exported alongside the illustrations and outfits ({scene_workers} processes)')
    if charart_on:
        total += chararts.export(ab_root, out_root, manifest, print, workers=args.art_jobs or None)
        lap('illustrations')
    if skin_on:
        only_chars = {c.strip() for c in args.skin_ids.split(',') if c.strip()} or None
        raw, n = skins.export(ab_root, out_root, manifest, print, ids=only_chars, workers=args.art_jobs or None)
        total += n
        chars = operators.merge_chars(chars, skins.finish(raw, out_root, ROOT, print))
        lap('outfits')
        # [CUSTOM 2026-11-28] (owner: "Continue with voice and sound effects that accompany the outfits") the sounds and the
        # voice set an outfit brings, and the operators' voiced sounds (skin_audio.py: needs node and ffmpeg)
        try:
            import skin_audio
            total += skin_audio.build(ab_root, out_root, chars, print)
        except Exception as e:  # noqa: BLE001  (the outfits themselves are extracted: their audio is an extra)
            print(f'warn: outfit sounds / voices not extracted ({e})', file=sys.stderr)
        lap('outfit sounds / voices')
    total += take(('jobs', 'enemy', 'token'))
    lap('enemies, summons, art folders')
    if fx_on:
        keys = [k.strip().lower() for k in args.fx_keys.split(',') if k.strip()]
        total += fx.export_fx(ab_root, out_root, manifest, print, selection=args.fx_set, keys=keys or None,
                              jobs=args.fx_jobs or None, root=ROOT,
                              fx_manifest=Path(args.manifest).with_name(fx.FX_MANIFEST), texture_format=args.fx_texture_format,
                              add_only=args.fx_add_only)
        lap('official effects list')
    if scene_job:
        scene_job['thread'].join()
        for line in scene_job['lines']:
            print(line)
        for group, entries in scene_job['manifest'].items():
            manifest.setdefault(group, {}).update(entries)
        total += scene_job['n']
        lap('battlefields (the rest of their time ran alongside)')
    elif stage_ids:
        total += export_scenes(ab_root, out_root, manifest, print, stage_ids, scene_roots(ab_root, args.scenes), workers=args.art_jobs or None)
        lap('battlefields')
    old, old_chars = {}, {}
    if Path(args.manifest).exists():
        try:
            previous = json.loads(Path(args.manifest).read_text(encoding='utf-8'))
            old_chars = previous.get('chars') or {}
            old = previous.get('groups') or {}
            if not args.only:
                old = {g: v for g, v in old.items() if g.startswith(('char/', 'spine/char/'))}
        except (OSError, ValueError) as e:
            print(f'warn: previous manifest unreadable ({e}); writing only the re-extracted groups', file=sys.stderr)
    # Partial sprite packs keep previously extracted pictures, just as merge_chars keeps their URLs.
    for group in manifest:
        if group.startswith('char/'):
            manifest[group] = {**old.get(group, {}), **manifest[group]}
    groups = merge_manifest(old, manifest, ran_groups(old, manifest, fx_on))  # a missing bundle keeps its previous group
    count = sum(len(v) for v in groups.values())
    doc = {'version': 1, 'source': 'local-client', 'count': count, 'groups': groups}
    if old_chars or chars:
        if skin_on:
            # ([CUSTOM 2026-11-28] an outfit re-extracted without its audio keeps what an earlier run recorded)
            import skin_audio
            skin_audio.keep(old_chars, chars)
        doc['chars'] = operators.merge_chars(old_chars, chars)
    Path(args.manifest).write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    lap('manifest')
    print('── extract.py: time per part')
    for name, sec in parts:
        if sec >= 0.5:
            print(f'  {sec:6.0f} s  {name}')
    print(f'done: {total} files extracted, manifest {args.manifest} ({count} entries)')
    return 0 if total else 1


if __name__ == '__main__':
    sys.exit(main())
