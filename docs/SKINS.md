# 干员皮肤 (Operator skins)

An operator's Spine model and its pictures can be replaced by one of its official alternative outfits (时装). This
document is the normative reference for that feature; the art itself is **never** downloaded or written by the server —
it comes from a **cosmetic plugin's overlay** (docs/PLUGINS.md §9), which the server's owner installs in `plugins/` and
each player switches on for themself.

> 上游 #652 被关闭的原因写在这里，因为它是这个设计的出发点：**服务器不提供安装通道**。当时的 `room.skin.install`
> 让任何已连接的客户端都能让服务器去网上下载文件并改写所有客户端共读的 `data/assets.json`，而随包发布的
> `data/skins-installed.json` 又会让更新校验对不上。本实现没有安装报文、不写 `data/` 下的任何文件、不随包发布任何
> 安装状态：皮肤属于插件，插件怎么落地是 `plugins/` 目录（安装、studio、ZIP）本来就有的问题。

## The data: one overlay, no catalogue file

```
plugins/<id>/plugin.json
  └── assets (or a .json file):  chars[<charId>].illust ……     the operator's own 立绘 (one picture)
                                 chars[<charId>].skins[<skinKey>] = { name, group, avatar, avatarE2,
                                                                      portrait, portraitE2, illust,
                                                                      spine: { front, back? } }
        │
        ├── the server checks the overlay (shared/plugins/visual.js, docs/PLUGINS.md §9) and serves it as a document:
        │   /vs/<vs16>/overlay.json — composed on the INSTALLATION's manifest, never on a copy of it
        │
        └── the browser composes it (public/js/cosmetics.js cosmetics.apply) on the manifest it already loaded
                 │
                 └── data.get('assets') — what every screen reads (public/js/data.js setView)
                          │
                          ├── chars[<charId>].skins[<skinKey>]  →  the picker's rows (public/js/ui/skins.js availableSkins)
                          └── chars[<charId>].skins[<skinKey>].spine  →  the model (public/js/assets.js spineEntry { skin })
```

Three properties are load-bearing:

- **A skin key is the KEY, and it is data.** It carries `@` `#` `+` `.` (`char_002_amiya@winter#1`), so it is **not** an
  `isId` (shared/protocol.js `isSkinId`). A plugin that has no official id for a skin may write the stem form
  (`char_102_texas_epoque_7`) [ASSUMED: docs/PLUGINS.md §9]. Whatever writes a skin and whatever wears it must agree on
  that exact string.
- **The choice is keyed by OPERATOR (charId), not by chess.** `chars[<charId>].skins` is the manifest's own grouping, so
  one entry covers an operator's normal piece, its elite (the merge) and a 自选 slot fielding it. The renderer agrees:
  a unit's skin resolves through `d.spine ?? d.charId ?? u.defId` (server/sim/snapshot.js), i.e. the charId.
  Every owner/scout board, hand, temp and battle input resolves the **effective body** with `PlayerState.fieldRecord`:
  a stand-in uses `backup.charId`, a 自选 slot its pick. Official source:
  `activity_table.activity.AUTOCHESS_SEASON.act2autochess.charShopChessDatas` `backupCharId` (for example
  `chess_char_3_01_a`: `char_103_angel` → `char_603_csnipe`). [ASSUMED] Skin choices follow that body too, so an original
  operator's selected outfit never dresses its stand-in; the official table specifies bodies, not this cosmetic UI.
- **A missing piece falls back; nothing is ever a placeholder.** `spineEntry(m, id, { skin })` draws the operator's own
  model when the skin (or its model) is not in the manifest; `avatarUrl` / `portraitUrl` / `illustUrl` fall back to the
  operator's own pictures. The picker shows the operator's portrait on a skin that ships none.

## Picture-only outfits (0.3.2, B6)

The maintainer's 2026-10-18 **option A** makes a `skins` record with pictures but no Spine wearable.
The picker labels it 「仅更换头像与立绘」. Its owner's avatars and portraits change, including loadout (the list
and the 卡片视图) / DIY, shop / reward cards, detail panels, bond members, thumbnails, settlement / result rows, combat metrics and the DOM fallback field.
Battle Spine keeps the effective operator's default Front / Back. Missing image fields independently use the
operator's existing normal / elite fallbacks; removing the plugin restores defaults without erasing the saved choice.
Model outfits retain their model resolution and picture fallbacks. A replacement directly on `chars[charId]`
without a `skins` entry still does not enable the picker.

Source: the official [skin_table.json](https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/excel/skin_table.json)
`charSkins` associates `skinId`, `charId`, `avatarId`, `portraitId`, `illustId` and `battleSkin` separately.
That table does not prescribe missing-plugin behavior; wearability and the note above are the maintainer's decision.
[ASSUMED] Any of `avatar`, `avatarE2`, `portrait`, `portraitE2`, `illust` counts as a picture; metadata alone does not.
An unfinished Spine map without Front uses both default views.
An E2-only picture is offered in the picker but only replaces elite art during play; the normal image falls back.
The existing portrait → illustration preference is retained; an illustration never substitutes for an in-game avatar.

[ASSUMED] Card images follow the same latest-public-choice rule as the renderer, including clears and the
「显示其他玩家的皮肤」 switch. A local picker reads the browser's choice; an explicit owner reads that seat's public
map, or its unit's skin when the seat is unavailable, never the viewer's map. Unowned catalogue/statistics art stays
unowned. `OperatorImage` subscribes to choices, visibility and the composed manifest, so open cards refresh on changes.
Effective stand-in / DIY bodies are resolved before that lookup, preserving §34.23 and #686.
The strategy draft's name cards (`screens/bandDraft.js` artOf: each doctor's 名片干员 art, as on the room's seat cards)
follow the seat cards' rule below (`seatCardSkin`), reading the match's `m.public.players[].skins` for the others.

## The waiting room's seat cards (0.3.2, the maintainer's decision 4 of 2026-10-21)

The 名片干员 portrait on a room seat card (`public/js/screens/room.js`, `public/js/ui/seatArt.js`) and on the strategy
draft's name cards (`public/js/screens/bandDraft.js`) wears the player's outfit for the operator it shows:

- **one's own card** wears this browser's choice (`skinsStore`) at once, before the server has it;
- **another doctor's card** wears the map that seat published. The lobby carries it as `room.state.seats[].skins`
  (`server/lobby.js Room.toState`; human seats with a non-empty map only, so a room without skins sends what it sent
  before) — the same public map a match publishes as `Match.publicView().players[].skins`, which the draft's name cards
  read. A changed map re-broadcasts `room.state` while the room waits (`Lobby.skins`; a resend of the same map does not);
  during a match the match carries it, and the `room.state` at its end;
- with **「显示其他玩家的皮肤」 off** the others' cards draw the default and one's own keeps its outfit;
- an outfit **this page does not have** (a teammate's appearance plugin this browser lacks, or switched off) draws the
  operator's own art — `chessPortraitUrl(m, chess, { skin })` falls back — never a placeholder; an outfit picture that
  **fails to load** falls back to the operator's default one on both (`seatArtSrc`; the draft's name cards since §35.51).

`ui/seatArt.js seatCardSkin` is that rule, on top of `ownerSkin`. The 名片干员 picker is one's own picker: its tiles wear
this browser's outfits, as 干员调配's roster does. [ASSUMED] The whole map rides in `room.state`, not one skinId per card:
a seat without a pick shows an operator its clients choose by player id (`seatOperator`), which the server does not
compute; the map is bounded like `m.public`'s (`SKIN_LIMITS.entries`, the room's operators).

## The switch model: the owner installs, each player switches on

| Who | What they do | Where it is stored |
|---|---|---|
| The server's owner | Drops the plugin folder into `plugins/` (the studio, a ZIP, or by hand), and switches it on for the **room** if they want a set everyone in that room sees | `plugins/`, a room's `vs` |
| A player | Switches a `scope: ["personal"]` cosmetic plugin on for **themself** — a skin of their own choosing | `sp.pref.cosmetics` (this browser only, never sent) |

A room's **host is not part of it**: an appearance a player wears comes from *their* browser's layers, so a plugin with
`scope: ["personal"]` never appears in the room's 插件 panel and no room setting can force a skin on anyone. Two players
of the same co-op match may therefore see different models for the same piece — see the switch below.

## 设置「显示其他玩家的皮肤」 (default on)

**[CUSTOM 2026-12-06] (owner: "remove show other players outfits, always on") The switch is gone from 设置: `settings.otherSkins`
is always true (`ui/gameLogic/settings.js` — a saved off is not read). What follows describes the rule the code still
carries (`ownerSkin`, the renderer's `otherSkins` option), of which only the **on** side is reachable in the game.**

A pure client preference (`settings.otherSkins`, `sp.pref.settings`; **never sent**):

- **on** (the default) — a piece draws the appearance its owner chose, which the match published
  (`Match.publicView().players[].skins`, and `UnitInfo.skin` of every unit) — and a waiting room's seat card the one its
  player published there (`room.state.seats[].skins`, above);
- **off** — every other seat's piece draws the operator's own model and pictures; **this player's own pieces keep their skin**.

The asymmetry is deliberate and is what the setting is for: what you draw is your own choice, what others draw is theirs.
Turning it off hides *their* look from *you* and changes nothing on their screen (public/js/render/app.js `skinOf`). The
renderer decides who is "other" from `UnitInfo.ownerId` and the local `me.playerId`
(public/js/ui/fieldHost.js `setMe`) — never from the seat whose camera happens to be on screen.

[ASSUMED] Switching off retains the received skin ID separately (`sourceSkin`) and derives only the displayed `skin`.
Switching back on restores already loaded units immediately, including a boss partner's read-only prep pieces and
units received while hidden. `room.skins` remains valid in every phase: `Match.setSkins` marks the owner's private
view, which also refreshes existing prep scouts and the boss partner. `fieldHost` forwards public seat choices to
`view.setSkins(players)` on mount and when they change. The current battle's operators use that latest selection
(an omitted `skins` map clears it), even if later spawn metadata carries an older choice. This rebuilds appearance
only: it neither changes the running sim / BattleSpec nor restarts playback. Live refresh timing is a remake UI
choice, not a rule established by the official tables.

## The picker: two display rules

In 干员调配 (`screens/loadout.js Detail`) and in the 自选编队 picker's detail (`screens/diy.js DiyPickerView`), the 皮肤
section sits under the operator's name. 潜能与练度 immediately follows 皮肤 wherever cultivation is offered.
The order is 皮肤 → 潜能与练度 → 特质 → 技能 → 局内数值 → 模组 in 干员调配, and 皮肤 → 潜能与练度 → 技能 →
局内数值 → 模组 in 自选编队: the picker draws the roster's own sections in the roster's order (a prototype pick omits
cultivation, so 皮肤 is followed by its locked 技能 and 模组).
[ASSUMED] This is the existing remake panel order; official tables do not prescribe a skin picker layout.

1. **The section is GLOBAL: every operator shows it, or none does.** The one question `SkinSection` asks is
   `public/js/ui/skins.js hasAnySkinChoices()` — **at least one** operator of the composed manifest has one **wear-able**
   skin (`chars[<charId>].skins[<skinKey>]` with a model or at least one picture). While that is false — no plugin at all,
   a plugin that writes no skins records, or only metadata-only skins — nothing is drawn anywhere, header
   included: an installation without a cosmetic layer looks exactly as it did before this feature.
   While it is true, **every** operator shows the section, including one the plugins wrote no skin for. That operator
   gets the 默认 tile alone, a real picture on it and no empty art box, and the header's note reads `0 套外观`: the count
   is kept at zero on purpose, because the whole point of the global rule is that this box **means something** — "the
   plugin is on, this operator has no 时装". A section hidden per operator said nothing, and left the player unable to
   tell an operator without skins from a plugin that failed to load. This is the **reverse** of the rule this feature
   first shipped with (a per-operator `hasSkinChoices`: 默认 plus a wear-able skin of *that* operator, else no section),
   and it must not be turned back. `hasSkinChoices` remains the single-operator criterion — no production code calls it
   — and is what `hasAnySkinChoices` is counted from, so the two can never disagree about "wear-able".
   The gate counts **wear-able skin records**, including picture-only outfits: a plugin that writes only 立绘 (`chars[<charId>].illust`) and
   no skin turns the section on nowhere, and this picker then shows none of its pictures. That is deliberate — the
   section exists to choose a 时装 and its note counts 套外观, so one replaced 立绘 must not put a `0 套外观` box on every
   operator of the installation. A plugin whose 立绘 has to be seen has to give some operator a wear-able skin (then every
   operator's 默认 tile draws the 立绘 it has, per the rule below), or needs a surface of its own. Should the gate ever be
   meant to count a 立绘 as well, the one line that changes is the body of `hasAnySkinChoices`.
2. **A missing layer falls back to the operator's own art** — a skin with no `portrait` shows the operator's portrait
   (its `illust`, then the portrait), never a slash or a placeholder; the tile is dimmed (`.lo-skin--fallback`) so the
   replacement is legible. The enlarged preview (`.lo-skin-preview`, a `Modal`) shows the skin's 立绘.

The 默认 tile is the operator's **real** appearance, not an empty slot: it draws the operator's own 立绘
(`chars[<charId>].illust` — the picture an appearance plugin may write for an operator it gives no skin at all, and this
tile is the only place that picture is seen), else `chars[<charId>].portrait`, else its avatar. The 立绘 wins over the
portrait on purpose, for the same reason the section is global: what a plugin wrote for the operator has to be visible,
and the 1:2 tile crops to the top exactly as it already does for a skin that ships only an illust. It is never empty
while the record has any of the three; an operator the composed manifest does not hold at all (not even a 默认 tile
exists) gets no section rather than an empty grid.

## Official outfits (the install's own, 2026-11-28)

[CUSTOM 2026-11-28] (owner: "update the extractor to include all relevant outfits to our project … there are live 2d
skins as well"). Besides plugins, an installation with a local game client gets every official outfit of the roster
operators — they are ordinary `chars[<charId>].skins[<skinId>]` records, so everything above (the picker, the sync, the
seat cards, 「显示其他玩家的皮肤」) applies unchanged. Bots keep the default look.

**Where they come from.** `tools/local-extract/extract.py --only skins` (`skins.py`, list: `skin_list.json`, rebuilt by
`skin_list_build.py` from the clients' `skin_table.json`):

| Output (under `public/assets/local/`) | What |
| --- | --- |
| `char/skin/<stem>.webp` | the 立绘 at the game's own size (`illust_<id>`), its alpha applied |
| `char/skin-avatar/`, `char/skin-portrait/` | the square avatar and the 180 × 360 portrait |
| `spine/skin/<stem>/front`, `back` | the battle model (straight-alpha pages) |
| `spine/skin-token/<stem>/…` | a summon's model in that outfit (`tokenSkinMap`) |
| `dyn/illust/<stem>/` | the animated illustration's skeleton, atlas and WebP pages (an outfit's, or the operator's own 精英二 one) |
| `dyn/fx/<stem>.json`, `dyn/fx/tex/` | its effect layers (`tools/ofx/dynfx.py`) |

`<stem>` is the skin id with `@` / `#` as `_` (a `#` cannot be in an asset URL). The records go to
`data/local-assets.json` `chars` (not `groups`); the server merges them into the served `/data/assets.json`
(`mergeLocalChars`) and leaves them out of the served `/data/local-assets.json`.

**The record** (`tools/local-extract/skins-meta.mjs`):

```
{ name, group, sort, i18n: { en|ja|ko: { name, group } }, drawer?, avatar, portrait, illust,
  art: { w, h, ui: [x, y, w, h], offset?, battle?: [x, y, w, h] },
  spine: { front, back? }, mounts?: { front|back: { muzzle?, sp?, hit?, head? } },
  fx?: { effects: { <effect>: <the outfit's> }, projectiles: [{ from, graphic, logic, muzzle, on }], overrides, audio },
  dyn?: { skel, atlas, textures, animation, pos, scale, unit, camera, max, adjust, animations, fx? },
  tokens?: { <tokenId>: { skin, spine: { front, back? }, fx? } } }
```

and `chars[<charId>].dynE2` (the same `dyn` shape) for an operator whose own 精英二 picture is animated.

**What the client does with it.**

- *Names*: the viewer's language (`i18n`, then English; the record's own for Chinese) — `ui/skins.js skinText`; the
  picker lists them in the game's order (`sort`), an animated one carries the game's **L2D** mark.
- *Pictures*: avatar, portrait and 立绘 everywhere the operator's are (`ui/assetUrls.js`); the 立绘 is framed with the
  outfit's own placement — its prefab's RectTransform (`art.ui`: the seat cards) and ILLUST_OFFSET / ILLUST_SIZE
  (`art.battle`: the battle's operator card) — `chessArtLayout`.
- *Battle model*: the outfit's own clips play the operator's animation roles; each role's clip is carried over through
  the two prefabs' `CharacterAnimator._animations` tables (an outfit may name another clip for a key). Lengths, strike
  frames and events are the outfit skeleton's own.
- *Summons*: a summon wears its summoner's outfit (`UnitInfo.skin` + `skinOf` — only sent when the summoner wears one;
  `assets.js tokenSkinRecord`), on the prep board too.
- *Mount points*: the outfit prefab's own mount bones and hit / head points replace the operator's
  (`render/ofx/battle.js _mounts`); its shots leave from `_fakeMuzzlePoint` where the prefab sets one (`_shotMount`).
- *Effects*: the outfit prefab swaps effects by name (`CharacterSkinHooker._replaceEffectPairs`). `tools/ofx/skins.py`
  exports every swapped effect of an operator's outfits as the document `public/assets/ofx/sk_<key>.json`; the battle
  builds the outfit's document from the operator's and that one (`_skinDoc`), so every effect looked up through the unit
  (casts, hits, projectiles, buffs) is the outfit's.
- *Animated illustration* (动态立绘): `ui/dynArt.js` + `render/dynIllust.js`, wherever the full picture shows — the
  battle's operator card, the room's and the results' seat cards, the picker's preview (a tap plays `Interact`). The
  game renders the prefab with an orthographic camera into a square shown at `adjust[0]` in the still picture's own
  container, so the animation is placed from the still picture's box: every place that frames the picture frames the
  animation. The skeleton is layered with the prefab's "General Effects" and "Idle Only Effects" (backdrops, fog, glows, particles — played by
  the battle effect player) by Unity's sorting orders (within one order back to front: a layer of a skeleton part's
  own order that rests behind the skeleton is drawn before that part). Their shaders (`Torappu/Particles-L2D/…`) are drawn as the game
  compiled them: `tools/ofx/shdump.py` disassembles a shader's Direct3D programs from the install. Most of the family
  is the battle family's programs under another name; its own ones — `Disturb2` (two scrolling noise reads push the
  UV: water, clouds, painted backdrops), `Disturb Anchor (…)` (anchored push, weight texture, `_UVTween` scroll, a
  dissolve and a second disturb texture behind toggles), `Disturb (…)`, `Mask/Erase` (cuts the picture's ragged edge),
  and `Ram/Disturb(CustomData)`'s alpha doubled like its colour — are in `render/ofx/player.js` (`matUniforms`, the fragment shader's `uK` branches). The game's render target
  keeps premultiplied colour and coverage (the L2D blend states: alpha-blend covers, additive adds colour only, Erase
  uncovers) — what the page's canvas holds too. 设置「播放动态立绘」 (`liveArt`, on by default, in 显示 since 2026-12-06; also off with
  界面动画) leaves the still picture. One WebGL context serves every animation on the page.
  The illustration loops its `Idle` clip: the prefab's selected clip (`dyn.animation`) is whatever its author left
  selected (`Start` on 魔王 追悼, `Interact` on 塑心 sale#12, `Special` on 迷迭香 精英二), and looping one of those cut from
  its end back to its start. Two pixi-spine faults are corrected when PIXI loads (`render/app/spineFix.js`, for the
  battle models too): a slot that ever held a clipping attachment kept clipping after an animation swapped it for a
  picture — the clip never ended and masked everything drawn after it (夕 青玉砚: her face and the front half of the
  figure); and four places of the runtime's yDown mode (the whole client draws yDown) that use the unflipped y scale —
  non-rotating bones, a one-bone IK on such a bone or on a translation-only bone, a NoScale bone under a bone scaled
  to 0 — put those bones at the mirror image of their pose (阿尔托莉娅 至虔者荣光's hands 233 px off her arms; 62 of the
  81 illustrations and 256 of 1,340 battle models had such bones). Every bone of a yDown pose is now the mirror image
  of the y-up pose (`test/ui/custom-spine-fix.test.js`).

**The audit** (`.cache/skins-audit.json`, written by every `--only skins` run; decompiled classes: `CharacterAnimator`,
`CharacterSkinHooker`, `CharacterAudioHooker`, `CharacterSkin`, `FaceSwitcher`, `DynIllustBase`). Of the 276 outfits this
install holds (9 newer ones are not in the client yet), 233 differ from their operator in something the game's code acts
on:

| What differs | Outfits | Handled |
| --- | --- | --- |
| effect swaps (`_replaceEffectPairs`) | 216 (3,959 effects) | yes — `sk_<key>` documents |
| shot mount (`_fakeProjectileConfigs`) | 97 | yes — `_shotMount` |
| mount bones / hit and head points | 159 | yes — `_mounts` |
| a summon's own model | 39 (53 models) | yes |
| clip names per anim key | 25 | yes — carried over key by key; a clip the outfit lacks falls back as for any model |
| clip length of a one-shot (deploy, death, a skill's begin / end) | 49 | plays at its own length (looks only; the battle's timing is the operator's) |
| strike frame of an attack clip | 4 (安洁莉娜 summer#5, 比洛 snow#3, 推进之王 striker#2, 伊芙利特 rilakkuma#1) | the view strikes on the outfit's own frame |
| 音律联觉 (Ambience Synesthesia) battle models | 16 | yes — [CUSTOM 2026-11-28] (owner: "for the mostima outfit i'm using … the in game model looks the same as base outfit mostima") they were read as picture-only: the bundle's container paths are lower case (`…_ambiencesynesthesia#6.prefab`) and `skins.py` matched the skin table's `ambienceSynesthesia#6` case-sensitively. Now matched without case: 16 battle models, 6 summon models and 363 effect swaps (`sk_lemuen`, `sk_logos`, `sk_swire2` new; 13 documents extended) |
| own sounds (`CharacterAudioHooker`: 归溟幽灵鲨 boc#6, 新约能天使 / 艾雅法拉 / 澄闪 三丽鸥) | 4 | yes — see *Sounds and voices* below |
| own voice set (`skin_table` `voiceId`, `voiceType` ALL) | 17 | yes, in the dubs the install holds |
| `OnPlayAudio` Spine events (缄默德克萨斯 epoque#36, 维什戴尔 …) | 2 | nothing to do: they only declare the event name, no bank of their own |

**Sounds and voices** (2026-11-28, the owner: "Continue with voice and sound effects that accompany the outfits").
`tools/local-extract/skin_audio.py` (run by `--only skins` after the outfits; needs `node` and `ffmpeg`, and is skipped
with a line of text without them) reads three things out of the install:

- **an outfit's own sounds** — the battle prefab's audio hook swaps sound banks (`battle.<event>.<sub-signal>` →
  another bank; a target that does not exist is silence). 新约能天使 / 艾雅法拉 / 澄闪's Sanrio outfits ring their own
  shots, impacts and skill sounds; 归溟幽灵鲨 boc#6 withdraws and falls in silence (its hook names a bank the game's
  table does not have).
- **an outfit's own voice set** — every battle line re-recorded (17 outfits; 泥岩's three share one set).
- **voiced sounds** — a bank sung or spoken in the dub the unit speaks (`audio_data` `soundFxVoiceLang`): 浊心斯卡蒂's
  song when she is deployed and at each skill's start (her own, and her iteration#2 outfit's), 伊桑's laugh. This one
  reaches the operators themselves too, not only their outfits.

Nothing about which role takes which sound is decided there: each variant is the game's audio table with the banks
renamed, and the project's own generators run on it (`tools/assets/plan.mjs`, `unitsfx.py`, `sfxbanks.py`). What is
stored is the difference to the same build of the plain table, a patch (`null` = the entry goes):

```
chars[charId].skins[skinId].sfx   = { units, official, named, pools, banks, generic: { born | die | withdraw: url | null } }
chars[charId].skins[skinId].voice = { id, <dub>: { slot: url | [urls] }, fx: { <dub>: { units, … } } }
chars[charId].voiceFx             = { <dub>: { units, … } }
```

`public/js/audio.js` lays those over the tables it already reads (`_sound`), so every fix those carry stays. A tracked
unit has a *sound id* — the outfit it is drawn in when that is one of its own model's, else the model id — and the unit
table, the official per-skill banks, the pools, the deploy / death / withdraw sounds and the sim-named banks all take
it. The outfit is the one the field view draws (`ui/skins.js` `ownerSkin` through `installAudio`'s `wornSkin`), so
设置「显示其他玩家的皮肤」 silences another player's outfit sounds together with its look.

The voice rule: a unit in an outfit with its own voice set speaks it in the dub the player asked for when the install
has it, else 日本語, else English, and only then the operator's own voice (`unitVoiceLine`); a file that will not load
falls back to the operator's own line. A voiced sound follows the voice actually heard; a dub without one rings the
plain sound. Only the voice packs the install holds can be read — an EN install holds 日本語 and English; choosing
中文 or 한국어 in the game's settings downloads that pack, and running `--only skins` again adds it.

The files (504 of them, 30 MB: `public/assets/local/audio/voice/<dub>/<voice id>/`, `…/audio/sfx/…`, mono 80 kbps
lines, sounds at 64 kbps a channel) are fetched without their extension like the rest of the audio
(`/media/local/…`, `server/http/media.js`). The picker marks such an outfit (专属语音 / 专属音效) and its enlarged
preview plays one of its lines (试听语音).

Not done: the game's entrance animation's sounds (`ui.ON_DYNENTRANCE_START.*`: the project has no such animation); the
Start / Interact / Special flourishes of an animated illustration's
effects (its skeleton clips play; the effect layers are the idle ones); its lit 3D layers (`…/3D/Toon`,
`MatCapTransparent`: parts of 3 illustrations — W 精英二, 令 精英二, 维什戴尔 sale#15); two outfits' effect
textures the client keeps too deep for the extraction bridge (陈 sale#10, 能天使 sale#8); 6 swapped effects whose
target the install does not hold (`common_empty` — an outfit hiding an effect — and five of 浊心斯卡蒂 boc#4's).
Of the 85 animated illustrations 4 more are listed by the game's tables but not in this install.

**Delivery.** The extracted files (about 1 GB, 6,980 files of illustrations, models, animated illustrations and
effects, in 46 archives; the outfits' sounds and voices, 504 files in 2 more) arrive as tar archives in `<install>/asset-packs/`; the
server unpacks them into `public/assets/` before it starts (`server/assetPacks.js`; by hand: `node tools/asset-packs.mjs
unpack`).

## New files

| Path | What |
|---|---|
| `public/js/ui/skins.js` | The client store (`sp.pref.skins`, `{ [charId]: skinId }`, at most `SKIN_LIMITS.entries` pairs: `parseStoredSkins` is the one parse of a stored selection — the store's initial state, every edit and what the sync sends — so the wire's own limit is applied where the selection is read), `availableSkins` (the composed manifest's rows, with `playable` and with art already resolved and fallen back; the 默认 row exists for every operator the manifest holds, also one with no `skins`), `hasAnySkinChoices` (the section's global rule), `hasSkinChoices` (the single-operator criterion, kept for tests and future rules), `chosenSkin` (a stored entry that is not one of this operator's wear-able skins counts as 默认), `setSkin` / `clearSkin` |
| `public/js/ui/skinPicker.js` | The 皮肤 section itself: `SkinSection` (nothing while `hasAnySkinChoices` is false — for every operator alike; the 默认 tile alone for an operator without a skin), `SkinPreview` (the enlarged 立绘), the five-tile grid's markup |
| `test/skins.test.js` | The wire shape (`isSkinId` / `isSkinSelection`), the lobby → Match → PlayerState chain, the public view, reconnect, the sim's UnitInfo, the client's fallbacks, and the absence of the install channel |
| `test/lobby-skins.test.js` | `room.skins` over WebSocket: validation, session and seat storage, the seats handed to the Match, bots, the change made mid-match, `room.state.seats[].skins` (broadcast on a change while the room waits, not on a resend) |
| `test/ui/seat-art.test.js`, `test/ui/room-cards.e2e.test.js` | the seat cards' outfits: `seatCardSkin` (own / published / the switch / fallback) and, in the browser, both screens of a co-op room |
| `test/ui/skin-picker.test.js` | The picker's rules against a composed manifest: the rows, `playable`, the art fallbacks, the global `hasAnySkinChoices` and the per-operator `hasSkinChoices`, `chosenSkin`, and that the section's gate is the global one |
| `docs/SKINS.md` | This document |

## Edits to existing files

| File | Where | What |
|---|---|---|
| `shared/protocol.js` | before `isNotOwnedList` | `SKIN_LIMITS` (256 [ASSUMED]), `isSkinId` (**not** `isId`; the same character class as `isSkinKey`), `isCharId`, `isSkinSelection`, `operatorCharIds`, `checkSkinSelection` |
| `shared/protocol.js` | `C2S` | `'room.skins'` — and **no** `'room.skin.install'` |
| `server/net.js` | `HEAVY_TYPES`, `Session` ctor | `'room.skins'`; `session.skins` |
| `server/lobby.js` | after `freezeDiy`, `onMessage`, after `diy()`, `humanSeat`, `seatSettings`, `startMatch`, `Room.toState` | `freezeSkins` (charId + skinId, drop operators the room lacks; a bad map is BAD_MSG and does not clear), `case 'room.skins'`, `seats[].skins` in `room.state` (0.3.2 decision 4, broadcast by `skins()` when a waiting room's map changed), `skins()` — **no phase gate**, unlike the loadout — and the selection riding into the match |
| `server/match/PlayerState.js` | ctor | `this.skins = Object.freeze({})` + `setSkins(seat.skins)` |
| `server/match/player/basics.js` | after `setLoadout` | `skinCharIdOf` / `skinFor` / `setSkins` (bots refused; a bad map refused whole, unknown operators dropped) |
| `server/match/match/platform.js` | after `setLoadout` | `setSkins(playerId, skins)` — any phase, `markPrivate()` (owner, prep scouts, boss partner) and `markPublic()` |
| `server/match/match/views.js` | `publicView().players[]`, `_prepBoardUnits`, the scouted bench | `skins` (omitted when empty), and `skin` on every unit the player owns |
| `server/match/player/round.js` | `battleInput` | the unit's `skin`, from the player's own selection and the piece's operator (a 自选 slot follows its pick) |
| `server/match/player/views.js` | `pieceView` | `skin` on the prep board / hand / temp views |
| `server/sim/units.js`, `server/sim/battle/players.js`, `server/sim/snapshot.js` | `Unit`, `_createAllyFromInput` / `_makeAlly`, `unitInfo` | carried to the client; `skin: u.skin ?? undefined`, so a piece without one adds no key to the wire |
| `public/js/assets.js` | `portraitUrl` / `illustUrl` (new) / `spineEntry` / `hasBackSpine` / `unitPictureUrl` / `skinsOf` / `skinHasModel` | every helper takes `opts.skin` (the skinId) and falls back to the operator's own art |
| `public/js/render/units.js` | `_pictureUrl`, `_modelEntry`, `_wantsBack`, `_loadPicture` | `info.skin` reaches the Spine entry, the diamond and the Front/Back question; the picture's cache key carries the skinId |
| `public/js/render/app.js` | `otherSkins` setting, `ctx.myPlayerId`, `applyInfo`, `refreshSkins`, `setSettings`, `setMe`, `setSkins`, `pieceInfo` | received `sourceSkin` is retained while displayed `skin` follows the switch and latest public selection; a changed appearance drops the view; read-only prep pieces refresh too |
| `public/js/render/app/info.js` | `renderInfo` | `skin` |
| `public/js/ui/loadoutSync.js` | header, `installSkinsSync` | the fourth `installPrefSync` setting (`room.skins { skins }`) |
| `public/js/ui/seatArt.js`, `public/js/screens/room.js`, `public/js/screens/bandDraft.js` | `seatCardSkin`, the seat cards and the 名片干员 picker, the draft's name cards | the 名片干员 portrait wears its player's outfit (0.3.2 decision 4, above) |
| `public/js/main.js` | boot | `installSkinsSync({ net })` |
| `public/js/ui/settings.js` | `CosmeticSection` | the personal cosmetic plugins' switches (the 显示其他玩家的皮肤 switch it held is gone: always on) |
| `public/js/ui/gameLogic/settings.js` | `DEFAULT_SETTINGS`, `sanitizeSettings` | `otherSkins: true` |
| `public/js/ui/fieldHost.js` | mount, store subscription, `OPTIONAL` | `view.setMe` and `view.setSkins` adopt and follow local identity / public seat choices; unmount removes the subscription |
| `public/css/screens/loadout.css` | end | `.lo-skins` / `.lo-skin*` tiles, `.lo-skin-preview` |
| `public/i18n/*.json` | — | the strings above, in every pack (`node tools/i18n.mjs check --all --strict`) |

## Invariants

- **No `cs`.** An appearance is never part of a room's content set: it changes nothing a battle does, so no battle
  identity moves for it (docs/PLUGINS.md §6).
- **No `server/sim/` rule.** The sim carries `skin` as opaque data (`Unit.skin` → `unitInfo().skin`); no rule reads it
  (`server/sim/units.js` stores it, `battle/players.js` copies it onto the ally, `snapshot.js` publishes it). The same
  seeded battle run with and without a skin returns the same `Battle.result()` (`test/skins.test.js`), and
  `test/golden/*.json` is unchanged. `skin` is listed with the sim fields in `docs/design/engine.md` §5.2 and
  `docs/SIM.md` §2 as display-only.
- **No `data/` write.** Nothing in this feature writes a data file; a plugin's own files are served from
  `plugins/<id>/` under `/p/<id>/<hash>/…` (docs/PLUGINS.md §9).
- **No game art in git.** As ever: skin art belongs to a plugin (or to a locally extracted client), never to this
  repository.
- **A bad map is refused whole.** `isSkinSelection` / `validateC2S` (`room.skins`), the lobby (`freezeSkins` / `skins()`)
  and `PlayerState.setSkins` all require a plain object, a charId key (`isCharId`: official `char_<digits>_<token>` or
  a plugin `char_x_…`, never a chess id) and a skinId value (`isSkinId`). An array, a null-prototype object, one bad
  key or value, or more than 256 entries [ASSUMED] is BAD_MSG and does **not** clear a choice already stored. A charId
  the room's content does not have (`operatorCharIds`: chess records, `backups.units`, `diy.ownedPool`,
  `diy.operators`) is dropped and the rest kept, so the stored map is at most that operator count. An unknown skinId
  of an operator the room does have still draws the default model (`spineEntry`).
- **The client never sends more than the wire accepts.** `SKIN_LIMITS.entries` (256 [ASSUMED]) is applied in
  `public/js/ui/skins.js parseStoredSkins`, the one place a stored selection is read — the store's initial state, every
  edit and the `room.skins` payload the sync prepares. The limit has to be honoured there because an over-long map is not
  trimmed entry by entry on the server: `isSkinSelection` refuses the WHOLE message (BAD_MSG), so nothing would be stored
  and the sync would sit in `error` (public/js/ui/loadoutSync.js `installPrefSync`) instead of saving the rest.
- **A tile never outgrows the panel it sits in.** `.lo-skins` is `repeat(5, minmax(0, 1fr))` (three columns below 900 px,
  where the detail panel is a whole phone width — or a narrow window — and tall enough for the 1:2 box), so a tile is a
  share of the detail panel and its size never moves with how many skins an operator has. The tile draws the appearance's
  1:2 portrait, and on a panel too short for that box it draws the same appearance's 1:1 `avatar` instead —
  `@media (max-width: 1000px) and (max-height: 520px)` at the end of the picker's block in
  `public/css/screens/loadout.css`. That query is a phone in landscape: its detail panel is 193–263 px tall (measured
  740×360 … 932×430) while the 1:2 tile is 264–379 px there, which made 皮肤 the ONE section of that panel a phone could
  not see whole (潜能与练度 / 技能 / 局内数值 / 模组 are 135–163 px in the same panel). Both images of a tile are in the DOM
  (`public/js/ui/skinPicker.js`, `availableSkins().avatar`) and CSS alone decides, so no resize listener and no re-render;
  273/273 of the installed skins ship an `avatar` of their own (measured), and a row whose manifest has none keeps its
  portrait on every screen. A 1:2 box is still what every wider panel draws, with `min-height: max(1.5rem, 130px)` as
  the floor of a narrow one. Portrait is not a case to solve: a portrait phone is covered by 「请将设备横屏」
  (`public/index.html .rotate-hint`, shown by `public/css/theme.css`
  `@media (orientation: portrait) and (max-width: 1024px) { .sp-rotatable .rotate-hint { display: grid } }` for the
  `sp-rotatable` that `public/js/ui/device.js` sets on a coarse pointer whose screen is not landscape).

## Known limitations

- **Bots always wear the default model** (`PlayerState.setSkins` refuses a bot, as `setLoadout` does).
- **The studio does not list skins.** It finds an operator, an enemy or an interface picture by its official name
  (`server/studio/targets.js`), so a skin key is copied from the installation's manifest or written in the stem form.
- **A plugin's skin has no effects of its own and no operator voices.** The official outfits do swap effects, sounds
  and voices (*Official outfits* above), from the install's own files.
- **A 自选 slot's own record has `charId: null`**, so it wears its **pick's** operator's skin — the slot has no body of
  its own. The picker offers the appearance while picking that operator, and the choice is kept per operator, so
  changing the slot's operator changes the appearance with it.

## Where a look is chosen: the detailed information menu and the cards' outfit switch

> The 皮肤 section of the former list view (`ui/skinPicker.js` SkinSection / SkinTile / SkinPreview) no longer exists;
> where an older section of this file names it, read the outfit drawer and the outfit switch below.

[CUSTOM 2026-11-28] (owner: "in operator loadout, remove list view entirely … the old list menu will now become detailed
information menu … remove the skin section and use the majority of the screen estate for the full art of the outfit, with
l2d if there is one … the art can be clicked on which swaps the detailed info for a outfit drawer"; "add a switch button
on top right of card art, that switches the operator to the next outfit. loops back to first outfit if its the last";
"refer to skins as outfits everywhere"). 干员调配 no longer draws the 皮肤 section (`ui/skinPicker.js` SkinSection — the
former list view's detail and the 自选编队 picker's list held it); a look is worn in two places, both in
`public/js/screens/loadoutDetail.js`:

- **The detailed information menu** (a press on a card's picture or name; over the whole overlay): the look's full-size
  picture at the left (`chessArtUrl`: the worn outfit's, else the operator's own — its 精英二 one while 精锐 is shown),
  its animated illustration over it when it has one and they play (`ui/dynArt.js`), and about 30 % at the right for the
  operator's information. A press on the picture swaps the information for the **outfit drawer**: the operator's looks
  (its own first, then `availableSkins`' wearable ones) as smaller full pictures one under another, each with its name;
  a press wears it (`setSkin` / `clearSkin`), the one in use is marked and, under it, its own voice / sounds (SkinAudio).
  Esc / 返回 step back (drawer → information → the cards); ← / → go to the previous / next operator.
- **The cards' outfit switch** (`OutfitCycle`, the shirt at the picture's top right): one press wears the next look,
  around to the operator's own after the last (`nextOutfit`). Not drawn for an operator with one look, nor when no
  operator of the manifest has an outfit (the global rule above).

The same holds for a 自选 slot's operator: its picker is the same cards (the switch on each), and the chosen card's
detailed information menu has the same stage and drawer. The English pack says "outfit" for 皮肤 / 时装 everywhere.
