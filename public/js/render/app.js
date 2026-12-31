// render/app.js — battlefield view (DESIGN §9). PixiJS 7 (global PIXI) + pixi-spine (PIXI.spine), loaded on demand
// from /vendor when the page did not include them as classic <script> tags.
//
//   const view = await createFieldView(host, { data, assets, audio, settings, padding, hud })
//   Optional playbackTime: () => gameSeconds drives animations from an external simulation clock (studio stepping).
//   view.setStage(stage)                        procedural tiles + devices (data/stages.json entry)
//   view.setCamera(kind, { rect, side, padding, instant, shop })   'prep'|'normal'|'unite'|'boss'('hidden'); animated
//   view.setSideBy(on, { dir, instant })   the game's side-by camera while an operator card is open (projection.js SIDE_BY)
//                                               — the prep cameras (own board / Final Assault half) keep the bench
//                                               and the field clear of `hud(kind, size, { shop })` = { top, bottom } px
//                                               of DOM HUD along the top / bottom edge (projection.js clearHud; user
//                                               playtest #5 item 9: the shop bar covered the bench on phones); `shop:
//                                               false` = the folded shop: the official shop-collapsed prep camera
//                                               (left_prepare / *_boss_prepare) clear of the folded shop's band (public
//                                               issue #5: folding the shop did not grow the board)
//   view.setPrep(privateState, { editable, canPlace })       hand/temp/board pieces; editable enables drag & drop; a
//                                               new board piece flashes (fx.deploy), and so does a card that just arrived in the hand or temp; a merge's elite — on the tile of
//                                               the deployed copy it replaced, or on its bench slot — gets the
//                                               promotion cue instead (render/promote.js, fx.promote). Landings (PR #416,
//                                               UnitView.land: the Start clip again + the landing sound, once): an
//                                               operator that just arrived on the bench (a purchase, a reward, a grant)
//                                               and a merge's elite [ASSUMED], a piece this state puts on a board tile it
//                                               was not on — from the bench, from another tile, a swap — [ASSUMED]
//   view.replayDeploys(uids)                    the round start: the own board's pieces `uids` (deployment order) land one
//                                               after another, DEPLOY_REPLAY_MS apart (the maintainer's confirmation from
//                                               official play, 2026-10-13) → how many of them the board holds now (0: not
//                                               built yet); the timers end with prep mode (enterBattle) and destroy
//   view.enterBattle(fieldMeta)                 m.field { fieldId, kind, rect, stageId, units: [UnitInfo] } — each
//                                               unit through renderInfo(UnitInfo) (an enemy's `form`: a view built
//                                               mid-battle starts in the current model form)
//   view.pushSnapshot(snap); view.pushEvents(ev | { ev, gt })  b.snap / b.ev wire frames as received (game time in
//                                               `gt`; a numeric `t` is accepted for raw Battle snapshots / recordings)
//                                               — 100 ms interpolation buffer; b.snap `down` keeps knocked-out
//                                               operators on the field under a redeploy ring and `elem` draws the
//                                               element gauges (user playtest #4 items 8 / 9, render/units.js); a
//                                               'die' with reason FORCED_EXIT (an operator entering 联防 knocked out,
//                                               user playtest #5 item 2) falls with its death clip (held at once when
//                                               late — [CUSTOM 2026-12-08]), no burst, no sound; an
//                                               fx with a `form` (shared/protocol.js fxForm) switches the enemy's
//                                               model to that clip set (render/units.js FORMS)
//   view.setLocalFeed({ on, speed })            frames come from the local sim every frame (client-side combat):
//                                               ~2-frame buffer at the battle's game speed
//   view.highlightTiles(tiles, style)           [[r,c]] | [{row,col}]; style 'legal'|'illegal'|'range'|'rangeStand'|
//                                               'hover'|'target'|{color,fill,line,group}; highlightTiles(null) clears all
//   view.on(name, fn) → unsubscribe ; view.off(name, fn)
//        pieceDragStart { uid, piece, from } · pieceDrop { uid, piece, from, target } · pieceDragEnd {uid, dropped}
//        pieceClick { uid, piece, button, detail, clientX, clientY } (battle units: { unitId, uid, unit, … })
//        pieceDetail (right-click / long-press) · pieceHover { uid } | { uid: null } (battle: + unitId, unit)
//        itemClick { itemId, itemUid, holderUid, focus } — [CUSTOM 2026-11-26] an equipped item's plate in the slot row under
//        the SELECTED operator (view.setItemFocus; an unselected operator's plates take no press)
//        skillRangeClick { focus } — [CUSTOM 2026-11-26] the skill-range toggle, that row's third slot
//   view.setItemFocus({ uid } | { uid, mapChar: true } | { unitId } | null, { on, icons: { on, off } } | null)
//        [CUSTOM 2026-11-26] the tapped operator whose slot row (items + skill-range toggle) takes presses
//        tileClick { row, col, x, y } — the ground itself was tapped and nothing stands there (GitHub issue #184:
//        a special terrain tile's own tip; the screen resolves it with gameLogic.terrainInfo)
//        tileHover { row, col, area, idx } | null (while dragging: the drop target — the tile under the pointer)
//   view.pieceScreenRect(uid) → { left, top, right, bottom, width, height, x, y } (client px: the drawn body) | null
//                               (null also until the piece is first drawn)
//   view.pieceArt(uid) → { picture, pictureState, model, shown } | null (dev / E2E: the picture URL a piece's view draws
//                        and its state, the model the manifest named and the one shown — test/ui/plugins.e2e.test.js)
// Picking (user playtest #4 item 1: the ground is drawn as tiles — a press on a tile is a press on the unit standing
// there): every "which unit is under the pointer" — prep press / click / detail / drag start / hover (pieceAt), the pen
// (penUnitAt), battle clicks and hover (battleUnitAt) — is render/pick.js over the tile under the pointer (groundTile: raised
// tops first). This is the game's own rule (2026-11-23, from the install's GameAssembly: UIController.OnBottomMaskClicked →
// Map.GetTileByScreenPos — the camera ray against a highland plane at 0.405 and a lowland plane at 0.005, the highland
// point kept when its tile is a highland — → BattleController.OnTileClicked; AutoChessHighlightState._OnTileClicked
// selects the character on that tile: AutoChessDummyManager.GetCharacter / Tile.GetCharacter). The game taps no enemy
// at all; ours (battle, pen, leader) keep render/pick.js's ground rule [CUSTOM]. A dragged piece
// drops on the tile under the pointer (render/drag.js). A dragged unit stands on that tile while it is a legal target
// (a board tile or a bench slot: drag.js dragStandTile; the official deploy drag, the owner's recording of 2026-10-09,
// PR #403's report) and is held under the pointer elsewhere — its drawn feet DRAG_HOLD_TILES below it, the pointer on
// its body; an item plate stays centred on the pointer. An item dropped on a unit's tile equips that unit.
//   Direction step (ui/facingWheel.js, research 09 §1.2):
//   view.tileScreen(row, col) → { x, y, s, poly: [[x,y]×4] } (client px: tile-top centre, px per tile, corners) | null
//   view.holdPiece(uid, {row,col} | null)       keep a dropped prep piece standing on a tile while its direction is
//                                               chosen / the move is in flight (null releases; setPrep then settles it)
//   view.setPieceDir(uid, dir)                  show a prep piece facing UP|RIGHT|DOWN|LEFT (wheel preview / stored dir)
//   view.setSettings({ damageNumbers, officialDamageNumbers, ammoEnergyCount, graphics, gfx, resolution }) ; view.resize() ; view.destroy()
//                                               (ammoEnergyCount: 设置「显示弹药与能量数量」, the count under an ammo skill's
//                                                bar and a 秘术师's stored/cap — PR #552 / PR #636, one switch since 0.3.1;
//                                                graphics / gfx / resolution: 设置「画面预设」, its features and
//                                                「渲染分辨率」 — public/js/graphics.js)
//   view.stats() → { fps, frameMs, cpuMs, renderMs, units, particles, impostor, impostorAtlas, boardArt, pen, penHidden, … }
//                                               (dev / perf; pen = the pen's figures, penHidden = the camera hides them)
//
// Enemy preview pen (research 09 §2.2 / 08 §4.2, render/pen.js): in prep the next round's enemies idle in the pen
// (rows 14–18 × cols 7–13; upper-gate enemies rows 17–18, lower-gate rows 14–15; spawn-time order, ≤ 3 per tile,
// ≤ 50 figures, elites / bosses always), facing left, no bars, no simulation. Source: `setPrep(priv)` reads
// `priv.nextEnemies`; a read-only scouting board (`enterBattle({ prep: true, nextEnemies })`) shows the teammate's
// pen; `view.setPen(list | null)` sets it directly. A real battle (enterBattle without `prep`) empties it. A tap on a
// pen enemy emits pieceClick { enemyKey, preview: true, unit: { side: 'enemy', defId, enemyKey, preview: true } }.
//   view.setCamera('pen') pans to the pen in 0.25 s (configBlackBoard move_time); `view.setCamera(kind, opts)` goes
//   back (the same kind without options returns to the exact camera used before the pen).
//   The prep camera shows the pen too, as the official 休整期 does: the next round's enemies stand in its front rows and
//   its two red gates show at the top right of the prep view, beyond the board behind the upper gate (research 09 §2.1;
//   the maintainer's recording of the official game and decision of 2026-10-15, which supersedes user playtest #2 item 6
//   "the pen only with the pen camera"), so 🔍▶▶ pans to what is already in view. The prep camera — the own board, its
//   shop-folded framing, a scouted teammate's board (their pen), back from the pen view (返回战场) — and the pen camera
//   build its 3D block, draw its 2D rows (`boardArea` / `bandFor` / `fieldRows`) and show its figures (`showsPen` /
//   `penShown`); the battle, 联防, boss and hidden cameras do not, nor does the Final Assault / Hidden Core prep, whose
//   frame ends far below the pen. A camera flight shows it when either end does (`flightView`) — except a flight from
//   the prep camera into a battle camera: the pen goes with the battle start (a real battle also empties its figures,
//   enterBattle), and the next prep's flight brings it back at once.
// The round's leader (community report #12, owner's decision 2026-10-04; research 09 §2.2: in the official Final Assault
// prep image the boss stands on the boss field with its HP bar): a nextEnemies entry with its spawn tile `start`
// (render/prepfield.js leaderStand) stands there — idle, with its (full) HP bar, facing the player's half, a tap shows its
// details like a pen enemy — instead of in the pen, shown by the boss-field prep camera only (`leaderShown`); while an
// operator's range preview shows (a RANGE_GROUPS highlight: the direction wheel's 'facing', a selected piece's range) its
// hit tiles (the sim's hit rectangle, render/pick.js hitTiles) are lit in red beside it (LEADER_HIT_STYLE). Display only.
// Final Assault / Hidden Core prep (research 09 §1.2, render/prepfield.js): `view.setCamera('bossPrep', { side })`
// (or 'prep' with a boss-row rect) shows the prep pieces on the player's half of the boss field — board rows 9–12 →
// boss rows 2–5, bench 7 → 0, temp 8 → 1, side 'R' mirrored col c → 20 − c with RIGHT ↔ LEFT. Every public
// coordinate stays in BOARD space (pieceDrop targets, canPlace, highlightTiles, tileScreen, holdPiece, setPieceDir,
// stored `dir`); `view.prepField()` → { kind, side, mirror } and `tileScreen(...).mirror` tell the direction wheel
// that a screen-right swipe means board LEFT on the mirrored half. The pair partner's board stands on the other half
// (`priv.bossMate` units, already in boss-field coordinates — server/match/match/views.js bossMateView), read-only
// ('m:<uid>' views: never picked or dragged), and the lit rect is the whole boss field: both players of a pair are
// shown together, as in the battle (community report of 2026-10-06, item 51).
// Lost WebGL context of the 3D board: the 2D board takes over at once and the 3D board is rebuilt on a fresh context
// a moment later (up to 3 tries; a context lost again right away counts as a failure; `setBoardMode('2d')` stops it).
//
// Board art: the real 卫戍协议 board textures of the local client are used when installed (render/boardArt.js, crops
// from tools/crop-board-atlas.mjs); otherwise every material is procedural (same geometry, no network errors).
// 3D board (DESIGN §15): with the local art installed and WebGL2 available, the official board is a real three.js
// scene (render/board3d) on a canvas UNDER the (then transparent) Pixi canvas; the TileField keeps only highlights,
// airflow and the grid queries (tiles.setExternal). One camera (render/projection.js) drives both layers — the
// three.js PerspectiveCamera is synced from it every change. Missing art / three / WebGL2, a failed init or a lost
// context fall back to the 2D atlas board. `opts.board`: 'auto' (default) | '3d' | '2d'; `?board=2d|3d` in the URL
// overrides (dev; '3d' also accepts a slow / software GPU). stats().board3d → { on, calls, triangles, cpuMs }.
// three.js is only downloaded when the local-art manifest lists the board atlas. That manifest is awaited with the asset
// manifest (≤ 4 s; the game seeds the store with its own copies, ui/fieldHost.js seedAssets), so an enemy whose model
// only the local client has draws it (assets.js spineEntry). A manifest that arrives later (assets.js onChange) makes
// every view re-resolve its picture and model (UnitView.retryAssets), and so does showing the tab again; battle mode
// holds the Spine cache so a battle begun in a hidden tab keeps its models (holdScene; public issue #8 item 5). The
// built 3D area, the drawn 2D rows and the lit rect follow `viewKind` (a 'prep' camera on the boss rows = the Final
// Assault prep = the boss field).
// Battle device boxes (`ctx.createBox`) follow the board layer (switchableBox), so a 3D ⇄ 2D switch keeps crates.
// Crowds and clipped Spine skeletons render through the shared impostor atlas (render/impostor.js), flushed once per
// frame before the main pass; each frame also measures queued Spine clips within a small time budget
// (spine.js stepClipBounds: the impostor boxes, GitHub #542).
// canPlace: `(uid, target, piece) => bool` (the game UI's form: target = {area:'board',row,col}|{area:'hand',idx})
// or `(piece, row, col, target) => bool` (functions declaring ≥ 3 parameters). Throwing ⇒ illegal.
// Piece shape (DESIGN §8.3): { uid, kind: 'chess'|'item'|'token', id, golden, tier, items: [{uid,id}], count, ownerUid }.
// `assets` may be the store from public/js/assets.js or the raw /data/assets.json manifest (it is wrapped);
// `data` is the client data store (public/js/data.js: lookup(file, id)) or plain { chess, tokens, items, enemies } maps.
//
// The helpers live in public/js/render/app/*.js and are re-exported below, so existing imports keep
// working. createFieldView stays here: it is one closure over the view's own state.

import { leakStats } from './leakWatch.js';
import { GPU_SKIN, gpuSkinStats, poseTick } from './gpuSkin.js';   // [CUSTOM 2026-11-29] the unit models drawn by the GPU
import { POSE_WORKER, poseRemote } from './poseRemote.js';   // [CUSTOM 2026-12-02] … and posed in a worker
import { attackRateEvents } from './attackRate.js';
import { GEO, ANIM } from '../../../shared/constants.js';
import { fxForm } from '../../../shared/protocol.js';
import { Camera, presetCamera, lerpCamera, easeInOutCubic, pickTile, pickTileSolid, normRect, SIDE_BY, easeOutQuart } from './projection.js';
import { SnapshotBuffer, frameTime } from './interp.js';
import { BattlePresentation } from './battlePresentation.js';
import { TileField } from './tiles.js';
import { UnitView, ItemView, DeviceView, FORMS, syncView, batchShadows } from './units.js';
import { FxSystem, ensureDamageFonts, projSpeed } from './fx.js';
import { PluginFxPlayer } from './vfx/pluginPlayer.js';
import { GFX_DEFAULT, gfxOf, sanitizeGraphics } from '../graphics.js';
import { createWindUpLookahead } from './app/windup.js';
import { createDragController, pieceTile, dragStandTile } from './drag.js';
import { backdropTextures, shadowTexture, refreshTierChips, refreshDownLabels, silhouetteTexture, setTierChipArt } from './textures.js';
import { TILE_H, TIER_COLORS, ELITE_ITEM_COLOR, COLORS } from './style.js';
import { loadBoardArt } from './boardArt.js';
import { ImpostorAtlas } from './impostor.js';
import { HalfLayer } from './halfLayer.js';
import { stepClipBounds } from './spine.js';
import { loadThree, loadBoardPack, loadScenePack, webgl2Available, boardArtListed } from './board3d/load.js';
import { PLATFORM_BLOCK, loadPlatformBlockFiles } from './board3d/platformClone.js';   // [CUSTOM]
import { parseSceneChunks, SCENE_TEX_GROUP } from './board3d/load.js';   // [CUSTOM]
import { BoardScene } from './board3d/scene.js';
import { OfxBattle, BOND_ANCHOR_UP, PULSE_OFFICIAL } from './ofx/battle.js';   // [CUSTOM] official operator effects
import { OFX_INST, OFX_FAST } from './ofx/player.js';   // [CUSTOM 2026-11-30] 设置 特效实例化; [CUSTOM 2026-12-01] 特效快速绘制
import { OFX_WORKER } from './ofx/remote.js';   // [CUSTOM 2026-12-02] 设置 特效后台模拟
import { DroneLayer } from './drones.js';   // [CUSTOM] 荒芜拉普兰德 S3's wolf heads
import { unionAreas } from './board3d/layout.js';
import { Occluders, tileBoxes } from './occlusion.js';   // [CUSTOM 2026-11-27] barricades hide the units behind them (3D board)
import { layoutPen, penSignature } from './pen.js';
import { IDENTITY, bossPrepField, tilesToDisp, leaderStand } from './prepfield.js';
import { pickOnTile, pickBattle, hitTiles, pickPriority } from './pick.js';
import { promotionsOf } from './promote.js';
import { ensurePixi } from './app/pixi.js';
import { pieceDirOf, pickUnitOf } from './app/pick.js';
import { oneAttackPerVolley } from './app/volley.js';
import { CAMERA_MS, BOARD3D_STABLE_MS, BOARD3D_RETRY_MS, PEN_CAMERA_MS, RANGE_GROUPS, LEADER_HIT_STYLE, DRAG_HOLD_TILES, CHAIN_KINDS, DROP_PENDING_MS, DEPLOY_REPLAY_MS } from './app/tune.js';
import { boardPreference, switchableBox, bandFor, fieldRows, boardArea, viewKind, restView, flightView } from './app/view.js';
import { renderInfo, FORCED_EXIT, showsDeathFx } from './app/info.js';
import { resolveAssets, makeData, withTimeout, releaseGl } from './app/host.js';
import { t } from '../../../shared/i18n.js';
import { PerfHud, perfHudWanted } from './perfHud.js';
import { perfStatsOn, countGl, countLayer, takePerf } from './perfStats.js';   // [CUSTOM 2026-12-01] the meter's outside-the-loop counters
import { capTicker, fpsCap, setFieldIdleProbe } from './fpsCap.js';   // [CUSTOM] 设置「帧率上限」

/**
 * [CUSTOM] Passive-skill actions that play a skill clip of their unit (the skill flag of a passive never turns on, so
 * its clip had no other way to play): 琳琅诗怀雅 S1's coin heal starting (fx 'coinHeal') → Skill_1;
 * her S2 champagne bomb thrown (fx 'bombThrow' of token_10031_swire2_gdtrap, `id` her) → Skill_2.
 */
/**
 * [CUSTOM] (owner's report 2026-11-17) The melee clip of an enemy with a ranged attack too whose official ability bindings
 * the local effects index may not carry: “巨大的丑东西” — its blocked hit is the saw's Attack_1 (its attack, the cannon's
 * Attack_2: tools/assets/spine.mjs PREFAB_SPINE_ROLES). Used when ofx.meleeAnim names none.
 */
const ENEMY_MELEE_CLIPS = Object.freeze({ enemy_1512_mcmstr: 'Attack_1' });

const CLIP_ON_FX = Object.freeze([
  // [CUSTOM 2026-12-05] (owner: "what about s1 timings") her S1 heal's clip starts with the heal (sim fx 'coinHeal'),
  // fitted to her attack interval (Skill_1's prefab limits [0.1, -1]: 1 s clip, the heal at its 0.2 s OnAttack — the
  // sim's 'coin' then); was played as the heal landed
  { kind: 'coinHeal', when: () => true, who: (x) => x.id, clip: 'Skill_1', speed: (x, d) => (Number(x.interval) > 0 && d > 0 ? Math.min(10, d / Number(x.interval)) : 1) },
  // [CUSTOM 2026-12-05] (owner: "swire the elegant wit shouldn't be able to rapid fire s2, find timing and animation") the
  // clip starts with the throw (sim fx 'bombThrow'), fitted to her attack interval like the game's (Skill_2's prefab
  // limits [0.1, -1]: 1 s clip, the bomb at its 0.333 s OnAttack — the sim's 'summon' then); was played as the bomb landed
  { kind: 'bombThrow', when: (x) => /swire2_gdtrap/.test(String(x.token || '')), who: (x) => x.id, clip: 'Skill_2', speed: (x, d) => (Number(x.interval) > 0 && d > 0 ? Math.min(10, d / Number(x.interval)) : 1) },
  // [CUSTOM 2026-11-22] 乌尔比安 S3's RespawnEnd (sim fx 'anchorLeave'): its clip Skill_3_End before he is redeployed
  { kind: 'anchorLeave', when: () => true, who: (x) => x.id, clip: 'Skill_3_End' },
  // [CUSTOM 2026-12-04] 斯卡蒂的海嗣 casting its hidden sktok_skadi2_N as her skill starts (sim fx 'ofx' with its
  // token_skadi2_skill_0N_buff): its battle prefab's Skill clip, once
  { kind: 'ofx', when: (x) => /^token_skadi2_skill_0\d_buff$/.test(String(x.name || '')) && !x.stop, who: (x) => x.id, clip: 'Skill' },
]);

/** [CUSTOM 2026-11-26] The field's resolution behind a dialog (setCovered): half (owner: a quarter was "tooooo bad"). */
export const COVER_SCALE = 0.5;
/** [CUSTOM 2026-11-26] After the camera last changed, the prep idle half rate waits this long (ms). */
export const IDLE_GRACE_MS = 400;

export { ensurePixi } from './app/pixi.js';

/** fx.damage / fx.heal option: the official effect drew the hit (no procedural spark, slash or glow; numbers stay). */
export { PEN_CAMERA_MS, LEADER_HIT_STYLE, DRAG_HOLD_TILES, DEPLOY_REPLAY_MS } from './app/tune.js';
export { viewKind, boardArea, bandFor, fieldRows, penShown, showsPen, leaderShown, restView, flightView, boardPreference, switchableBox } from './app/view.js';
export { FORCED_EXIT, showsDeathFx, renderInfo } from './app/info.js';
export { releaseGl } from './app/host.js';

/**
 * Create the battlefield view inside `host` (an element sized by CSS; the canvas fills it).
 * @param {HTMLElement} host
 * @param {{ data?: any, assets?: any, audio?: any, settings?: { damageNumbers?: boolean, officialDamageNumbers?: boolean, ammoEnergyCount?: boolean, otherSkins?: boolean, quality?: string }, signal?: AbortSignal,
 *           padding?: object|((kind:string, size:{width:number,height:number}) => object),
 *           hud?: {top:number,bottom:number}|((kind:'prep'|'bossPrep', size:{width:number,height:number}, o:{shop:boolean}) => {top:number,bottom:number}|null) }} [opts]
 *   settings.otherSkins (docs/SKINS.md, default on): draw the appearance another player chose. The player the view
 *   belongs to says who is "other" — `view.setMe(store.get().me.playerId)`, ui/fieldHost.js mounts it before the first
 *   board arrives.
 */
export async function createFieldView(host, options = {}) {
  if (!host || typeof host.appendChild !== 'function') throw new TypeError('createFieldView: host element required');
  const opts = options && typeof options === 'object' ? options : {};
  const signal = opts.signal;
  signal?.throwIfAborted();
  const P = await withTimeout(ensurePixi(), null, signal);
  signal?.throwIfAborted();
  const assets = resolveAssets(opts.assets);
  // the game's tier chips over the pieces (textures.js tierChip) when the local client's art lists them
  setTierChipArt((n) => (typeof assets?.localUrl === 'function' ? assets.localUrl('ui/battle', `autochess_level_${n}`) : null));
  const data = makeData(opts.data);
  const settings = { damageNumbers: true, officialDamageNumbers: false, ammoEnergyCount: false, gfx: GFX_DEFAULT, resolution: 1, ...(opts.settings || {}) };
  // 设置「显示其他玩家的皮肤」 (docs/SKINS.md), on unless the caller said off: kept out of the literal above so the shape
  // the other settings the units read every frame are pinned by stays one line (test/ui/ammo-count.test.js)
  settings.otherSkins = settings.otherSkins !== false;
  // a caller of the old shape (studio / dev pages: { quality, officialFx }) gets that quality's preset and resolution step
  if (!opts.settings?.gfx && (opts.settings?.quality || opts.settings?.officialFx)) Object.assign(settings, sanitizeGraphics(opts.settings));
  // the 3D board (three.js + the official art) loads in parallel with everything else
  const boardPref = boardPreference(opts.board);
  // (设置「画面预设」 3D 棋盘 off — public/js/graphics.js board3d — is the flat board, unless the page asks for 3d)
  const want3d = boardPref === '3d' ? webgl2Available(true) : boardPref !== '2d' && gfxOf(settings).board3d !== false && webgl2Available(false);
  // three.js (~2 MB) is fetched only when the local-art manifest lists the board atlas (in parallel with the art)
  const artListed = want3d ? boardArtListed(assets).catch(() => false) : Promise.resolve(false);
  const threePromise = artListed.then((ok) => (ok ? loadThree() : null)).catch(() => null);
  const packPromise = artListed.then((ok) => (ok ? Promise.resolve(assets.ready ? assets.ready() : null).catch(() => null).then(() => loadBoardPack(assets)) : null)).catch(() => null);
  // the manifest, and the optional local-art manifest in parallel: unit views pick an enemy's local-client model by it
  // (assets.js spineEntry, DESIGN §13 — 灼热源石虫 / 炽焰源石虫); absent or slow, they draw the web models
  await withTimeout(Promise.all([assets.ready ? assets.ready() : null, assets.local ? assets.local() : null]
    .map((p) => Promise.resolve(p).catch(() => {}))), 4000, signal);
  signal?.throwIfAborted();
  // web fonts for the bitmap damage numbers / tier chips (never block long)
  try { if (document.fonts?.load) await withTimeout(Promise.all([document.fonts.load('700 40px Bender'), document.fonts.load('700 40px Oxanium')]), 1500, signal); } catch { /* optional fonts */ }
  signal?.throwIfAborted();

  const size = () => ({ width: Math.max(1, host.clientWidth || 1), height: Math.max(1, host.clientHeight || 1) });
  // 设置「渲染分辨率」 (public/js/graphics.js RESOLUTIONS): a share of the screen's own density, 1 = native — the field and the
  // board alike
  // [CUSTOM 2026-11-26] while a dialog covers the field (setCovered): half the resolution — stretched, it is the dialog's
  // softening (components.js onFieldCover)
  let coverScale = 1;
  const dpr = () => (globalThis.devicePixelRatio || 1) * (settings.resolution > 0 ? settings.resolution : 1) * coverScale;
  const boardDpr = dpr;
  const s0 = size();
  // Construction is synchronous until the complete view can own cancellation. If setup throws,
  // dispose only the resources acquired by this attempt, never another view's host contents.
  const setupCleanup = [];
  let destroyed = false;
  let view = null;
  let onAbort;
  try {
  // a vertex buffer of its own for every batch flush of a frame (PIXI's own setting on iOS) instead of uploading the one
  // shared buffer again: the impostor atlas flushes once per redrawn slot (render/impostor.js: each slot is clipped by its
  // own scissor rect, GitHub #542), and with those flushes the re-uploads stalled Apple GPUs — on an Apple M4 (Chrome,
  // ANGLE Metal) a 120-unit crowd at 1920 × 1080 ran at 42–58 fps instead of 60 (DPR 1 and 2, by the machine's load);
  // a buffer per flush costs ≈ 0.3 ms of render CPU there
  // [CUSTOM 2026-11-28] (owner, Windows + RTX 5070: a busy fight bound by the CPU, a buffer allocated for nearly every
  // draw) the one shared buffer is updated in place on desktop PCs (PIXI's default there) …
  // [CUSTOM 2026-11-29] (owner, RedMagic 11 Air: idle prep fell from 120 to ~35 fps the day this was turned on, back to
  // 120 the moment it was off again — measured from the phone's console) … but never on a phone or tablet: their tiled
  // GPUs (Adreno, Mali, Apple) stall when one buffer is re-uploaded several times in a frame, and the prep field's impostor
  // refreshes (the upcoming wave's figures, one flush each) do exactly that. Apple desktops keep it off as before.
  const nav = globalThis.navigator || {};
  const apple = /Mac|iPhone|iPad|iPod/.test(nav.platform || '') || /iPhone|iPad|iPod|Macintosh/.test(nav.userAgent || '');
  const mobile = nav.userAgentData?.mobile === true || /Android|Mobi|iPhone|iPad|iPod|Tablet/i.test(nav.userAgent || '') || !!P.utils?.isMobile?.any;
  if (P.BatchRenderer && 'canUploadSameBuffer' in P.BatchRenderer) P.BatchRenderer.canUploadSameBuffer = !apple && !mobile;
  // [CUSTOM 2026-11-29] (owner's phone, round 9, 43 units: snapshots 'fast' on → 50–70 fps, off → 66–95, the frame's JS lower too)
  // a tiled GPU (phones, Apple) loads and stores a whole 2048² snapshot page each time it is drawn into — every frame, the
  // refreshes being spread over the frames — a cost no render resolution changes. There, 'fast' snapshots stay off and the
  // waiting enemies' half rate poses them every other frame drawn directly (units.js) instead of through the snapshot pages.
  const tiledGpu = apple || mobile;
  // [CUSTOM 2026-11-29] (owner: "isn't it something about drawing units per unit that is really inefficient?" — then "if it
  // simplifies the code go for it") each frame's batch flushes write into one of BATCH_FRAMES geometry pools in turn, so a
  // frame never rewrites a buffer the GPU may still be reading from the frame before (a tiled GPU draws a frame behind: the
  // driver waited or copied once per flush — the owner's phone 50–70 → 120 fps on a 43-unit prep). Every device: harmless
  // where the driver renames buffers itself (desktop).
  rotateBatchPools(P);
  // [CUSTOM 2026-12-06] (owner: "remove anti aliasing and fxaa, fxaa is always on now") no MSAA: the canvases are made
  // without multisampling (it cost real fill on a desktop GPU, and the board's cache — which the always-on FXAA runs
  // through — cannot work on a multisampled canvas). `opts.antialias` (a dev page) still asks for it.
  const aaOn = opts.antialias === true;
  const app = new P.Application({
    // MSAA only where it pays: dense (DPR ≥ 1.5) screens are sharp enough without it and it would cost 4× the fill
    // transparent: the 3D board canvas shows through (the 2D board paints an opaque backdrop itself)
    width: s0.width, height: s0.height, antialias: aaOn, backgroundColor: 0x0a0e0d, backgroundAlpha: 0,
    resolution: dpr(), autoDensity: true, powerPreference: 'high-performance',
  });
  const canvas = app.view;
  // [CUSTOM] (owner's request 2026-11-19) 设置「帧率上限」: the field draws at most that many frames a second
  setupCleanup.push(capTicker(app.ticker, { count: true }));
  // [CUSTOM 2026-11-26] 设置「准备阶段闲置时半帧率」 (render/fpsCap.js idleCap): the field is idle in preparation while nothing
  // on it moves — no camera flight or side-by turn, no drag, no one-off effect (ours or official), nothing touched for
  // IDLE_GRACE_MS. The idle loops (breathing, the board's water) look the same at half the refresh rate.
  let lastTouch = 0;
  const touched = () => { lastTouch = performance.now(); };
  function fieldIdle() {
    // (the side-by turn is done once it has reached its target: `u` only advances for a turn of its own, not one synced to a
    // camera flight — reading it left the field busy for good after a drop's direction wheel, owner 2026-11-26)
    if (destroyed || mode !== 'prep' || camTo || drag.dragging || sideBy.k !== sideBy.to) return false;
    if (performance.now() - lastTouch < IDLE_GRACE_MS) return false;
    if (fx.parts.length || fx.projs.length || fx.nums.length) return false;
    for (const v of views.values()) if (v.deploying?.()) return false;   // (a piece landing: its Start clip)
    if ((ofx.bondFlies || []).length || (ofx.pending || []).length) return false;
    return true;
  }
  setFieldIdleProbe(fieldIdle);
  // (dev pages: which condition keeps the field busy)
  if (typeof location !== 'undefined' && /\/dev\//.test(location.pathname)) {
    globalThis.__fieldIdle = () => ({ idle: fieldIdle(), mode, camTo: !!camTo, dragging: !!drag.dragging, sideBy: [sideBy.k, sideBy.to], touchedAgo: Math.round(performance.now() - lastTouch),
      parts: fx.parts.length, projs: fx.projs.length, nums: fx.nums.length, bondFlies: (ofx.bondFlies || []).length, pending: (ofx.pending || []).length });
  }
  // [CUSTOM 2026-11-26] (owner: "cursor movement counts as interaction …" / "a click that does nothing still kicks it into
  // full fps") no input counts by itself — what the field shows does: a camera change (a zoom, a pinch, a flight, the
  // side-by turn: the camera's version, checked each frame) or a piece landing (its Start clip)
  let camSeen = null, camSeenV = -1;
  const watchCamera = () => { if (cam !== camSeen || cam?.version !== camSeenV) { camSeen = cam; camSeenV = cam?.version; touched(); } };
  setupCleanup.push(() => setFieldIdleProbe(null));
  setupCleanup.push(() => {
    releaseGl(app.renderer);
    try { app.destroy(true, { children: true, texture: false, baseTexture: false }); }
    finally { canvas.remove(); }
  });
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  canvas.style.userSelect = 'none';
  canvas.setAttribute('aria-label', t('战场'));
  canvas.style.position = 'relative';
  canvas.style.zIndex = '1';
  host.appendChild(canvas);

  // ---- layers ---------------------------------------------------------------------------------------------
  const stage = app.stage;
  // ([CUSTOM 2026-11-29] render/app/pixi.js quietPixiEvents: and no PIXI hit test walks the tree from the stage)
  stage.eventMode = 'none';
  stage.interactiveChildren = false;
  const backdrop = new P.Container();
  const world = new P.Container();
  const layers = {
    ground: new P.Container(), anim: new P.Container(), overlay: new P.Container(), shadow: new P.Container(),
    groundFx: new P.Container(), fxNormal: new P.Container(), units: new P.Container(), fxAdd: new P.Container(),
    bars: new P.Container(), text: new P.Container(), screen: new P.Container(),
    // the official battle effects (render/vfx): their ground pass under the units, their over pass above them
    vfxGround: new P.Container(), vfxOver: new P.Container(),
  };
  layers.units.sortableChildren = true;
  world.addChild(layers.ground, layers.anim, layers.overlay, layers.shadow, layers.groundFx, layers.vfxGround, layers.fxNormal, layers.units, layers.fxAdd, layers.vfxOver, layers.bars, layers.text);
  // [CUSTOM] virtual drones (b.snap `drones`): the official wolf heads of 荒芜拉普兰德 S3
  const droneSlashes = new P.Container();   // (the wolf hit slashes, over the units)
  world.addChildAt(droneSlashes, world.getChildIndex(layers.units) + 1);
  const droneLayer = new DroneLayer(P, layers.units, layers.fxNormal, droneSlashes);   // (trails below the heads)
  setupCleanup.push(() => droneLayer.destroy());
  // [CUSTOM] official operator effects (render/ofx): upright ones just above the units, ground ones with the ground fx
  const ofxChar = new P.Container(), ofxGround = new P.Container();
  world.addChildAt(ofxChar, world.getChildIndex(droneSlashes) + 1);
  layers.groundFx.addChild(ofxGround);
  // [CUSTOM 2026-11-27] (owner: "barricade should hide part of the operator placed on the tile above, to show depth
  // properly") the units' occlusion masks (units.js UnitView._occlude): world coordinates, never drawn themselves
  layers.occMask = new P.Container();
  layers.occMask.renderable = false;
  world.addChild(layers.occMask);
  stage.addChild(backdrop, world, layers.screen);

  const bg = backdropTextures();
  const bgGrad = new P.Sprite(bg.gradient);
  const bgGrid = new P.TilingSprite(bg.grid, s0.width, s0.height);
  bgGrid.alpha = 0.9;
  const bgMountains = new P.TilingSprite(P.Texture.EMPTY, s0.width, 236);
  bgMountains.tint = 0x1d2b28;
  bgMountains.alpha = 0.9;
  const bgMountains2 = new P.TilingSprite(P.Texture.EMPTY, s0.width, 236);
  bgMountains2.tint = 0x121a18;
  bgMountains2.alpha = 1;
  const bgVignette = new P.Sprite(bg.vignette);
  backdrop.addChild(bgGrad, bgMountains, bgMountains2, bgGrid, bgVignette);
  let mountainsUrl = null;
  /**
   * The backdrop's mountain silhouette (optional art): asked again whenever the manifest names another one — it arrived
   * late, or a cosmetic plugin changed it (DESIGN §32 P1a); none named any more: none drawn.
   */
  function loadMountains() {
    const url = assets.ui ? assets.ui('entry/bg_mountains_tiled') : null;
    if (url === mountainsUrl || !assets.image) return;
    mountainsUrl = url;
    if (!url) { bgMountains.texture = P.Texture.EMPTY; bgMountains2.texture = P.Texture.EMPTY; return; }
    assets.image(url).then((img) => {
      if (!img || destroyed || mountainsUrl !== url) return;
      try { const mt = silhouetteTexture(img); bgMountains.texture = mt; bgMountains2.texture = mt; } catch { /* optional art */ }
    }, () => {});
  }
  loadMountains();

  // ---- state ----------------------------------------------------------------------------------------------
  const listeners = new Map();
  const emit = (name, payload) => {
    const set = listeners.get(name);
    if (!set) return;
    for (const fn of [...set]) { try { fn(payload); } catch (err) { console.error(`[render] ${name} listener failed`, err); } }
  };

  let mode = 'idle';          // 'idle' | 'prep' | 'battle'
  let stageRec = null;
  let cam = presetCamera('prep', { width: s0.width, height: s0.height, padding: defaultPadding('prep', s0) }, { hud: hudBands('prep', s0) });
  let camFrom = null, camTo = null, camT0 = 0, camKind = 'prep', camOpts = {}, camMs = CAMERA_MS;
  // the game's side-by camera while an operator's card is open (projection.js SIDE_BY): eased 0 → 1 over 0.2 s
  // (OutQuart) on top of whatever camera is shown, back to 0 when the card closes
  // [CUSTOM] (owner's report 2026-11-09 "the tilt and zoom in are awkwardly mistimed … i want these two to be
  // simultaneous") a turn that starts together with a camera flight (within SIDE_BY_SYNC_MS, either order — a deploy's
  // shop-fold zoom) takes that flight's start, length and easing, so the tilt and the zoom move as one
  const SIDE_BY_SYNC_MS = 120;
  // [CUSTOM] (owner's report 2026-11-12/13: "the field tilt is very laggy or choppy on phone … it's still laggy when it
  // tilts") a turn of its own is paced by the frames drawn — each frame moves it on by its time but by SIDE_BY_STEP_MS at
  // most — so the slow frame or two of the card opening at the same moment (its first layout, its art) do not eat the
  // 0.2 s turn and leave a jump; a turn synced to a camera flight keeps the flight's clock (`synced`)
  // [CUSTOM 2026-12-16] (owner: "why does the tilt appear slow, then accelerates? … it also doesn't feel like 0.2s at all,
  // much longer" → "try real clock") the cap is lifted (Infinity): the turn follows the clock and takes SIDE_BY.ms however
  // slow its frames — the card opening's slow frames had stretched its fast start (easeOutQuart) into a crawl
  const SIDE_BY_STEP_MS = Infinity;
  const sideBy = { k: 0, from: 0, to: 0, t0: 0, dir: 1, ms: SIDE_BY.ms, ease: easeOutQuart, u: 1, last: 0, synced: false };
  function syncSideByTo(t0, ms) {
    sideBy.from = sideBy.k; sideBy.t0 = t0; sideBy.ms = ms; sideBy.ease = easeInOutCubic; sideBy.synced = true;
  }
  function setSideBy(on, options) {
    const o = options && typeof options === 'object' ? options : {};
    const to = on ? 1 : 0;
    const dir = o.dir === -1 ? -1 : 1;
    if (to === sideBy.to && (to === 0 || dir === sideBy.dir)) return false;
    if (to === 1 && sideBy.k > 0 && dir !== sideBy.dir) sideBy.k = 0; // flips sides: start over from the plain camera
    const now = performance.now();
    sideBy.from = sideBy.k; sideBy.to = to; sideBy.t0 = now; sideBy.ms = SIDE_BY.ms; sideBy.ease = easeOutQuart;
    sideBy.u = 0; sideBy.last = now; sideBy.synced = false;
    if (camTo && camMs > 0 && now - camT0 < SIDE_BY_SYNC_MS) syncSideByTo(camT0, camMs);
    if (to === 1) sideBy.dir = dir;
    if (o.instant) sideBy.from = sideBy.k = to;
    return true;
  }
  function stepSideBy(now) {
    if (sideBy.k !== sideBy.to) {
      let u;
      if (sideBy.synced) u = sideBy.ms > 0 ? Math.min(1, Math.max(0, (now - sideBy.t0) / sideBy.ms)) : 1;
      else {
        const dt = Math.min(SIDE_BY_STEP_MS, Math.max(0, now - sideBy.last));
        sideBy.u = sideBy.ms > 0 ? Math.min(1, sideBy.u + dt / sideBy.ms) : 1;
        u = sideBy.u;
      }
      sideBy.k = u >= 1 ? sideBy.to : sideBy.from + (sideBy.to - sideBy.from) * sideBy.ease(u);
    }
    sideBy.last = now;
    if (cam && (cam.sb !== sideBy.k || (sideBy.k > 0 && cam.sbDir !== sideBy.dir))) {
      cam.sb = sideBy.k; cam.sbDir = sideBy.dir; cam.update();
    }
  }

  let pendingView = null;     // tile band/focus to apply when the camera transition ends
  const views = new Map();    // key → view (prep: 'p:'+uid; battle: unit id)
  let prepPieces = [];        // { uid, piece, area, idx, row, col, key }
  let prepMapChars = [];      // { unit (board space), display } — read-only, but inspectable
  // the last prep pieces before a battle / scouting board emptied prepPieces: a merge completed between two preps (a band
  // or 机变 grant at ROUND_START, a SETTLE merge) is still recognised by the next setPrep (QA 6b)
  let promoBase = [];
  const promotions = [];      // the last merges cued by setPrep (fx.promote): { uid, id, area, row, col, idx, copies } — dev / tests
  const landings = [];        // the last prep landings (UnitView.land, PR #416): { uid, why: 'round'|'buy'|'merge'|'board', at } — dev / tests
  let replayTimer = 0;        // the next turn of the round start's replay (replayDeploys): cleared when prep mode ends and on destroy
  let battleMeta = null;
  let sceneHold = null;       // release function of the Spine cache hold of battle mode (holdScene)
  const infos = new Map();    // battle unit id → UnitInfo
  // battle ids whose view finished its death / leak fade: a snapshot may still list them for a moment (the sim keeps
  // dead units for DIE_ANIM_TIME), which must not bring the view back; a spawn / deploy / live sample clears it
  const gone = new Set();
  const woundUp = new WeakSet(); // atk event tuples whose attack wind-up already started
  const interp = new SnapshotBuffer({ delay: 0.1, rate: 2 });
  const presentation = new BattlePresentation();
  const sample = new Map();
  const meleePending = new Map(); // target id → { src, t }
  const consumedIds = new Set();  // battle ids used up by their own effect (fx `consumed`): no death particles
  let canPlaceFn = null;
  let editable = false;
  let dragState = null;       // { uid, key, view, from, home: {x,y,z} }
  // [CUSTOM 2026-11-26] the selected operator whose slot row takes presses (view.setItemFocus, isItemFocus): { uid, unitId,
  // mapChar } | null, its skill-range toggle { on, icons } | null, and a counter the frame loop hands changes on by
  let itemFocus = null, itemSrange = null, itemFocusGen = 0;
  const pending = new Map();  // key → { t, home } dropped pieces awaiting the server
  const held = new Map();     // uid → world { x, y, z }: prep pieces pinned to a tile by the direction step (holdPiece)
  let hoverUnit = null;
  let frameMs = 16, fps = 60, lastNow = performance.now();
  const layerPops = new Map();
  // prep field (render/prepfield.js): identity on the own board, the boss-field half in the Final Assault prep
  let prepXf = IDENTITY;
  let lastPrep = null;        // { ps, o } of the last setPrep (re-applied when the prep field changes)
  const hlReq = new Map();    // highlight group → { tiles (board space), style } requested through highlightTiles
  // enemy preview pen (render/pen.js): figure key → UnitView (own map: never touched by the battle sync)
  const penViews = new Map();
  let penSig = null;
  let penHidden = true;       // the pen's figures show with the prep and pen cameras (setPenHidden, view.js penShown)
  let penList = null;
  let ownPen = null;          // the own m.private.nextEnemies (fallback composition of a scouted teammate's pen)
  let standInList = [];       // the own m.private.standIns (0.2.0 补位): pieces of these chess draw the stand-in
  let diyPicks = {};          // the own m.private.diy (0.2.0 自选编队): pieces of these DIY slots draw the operator
  let camBeforePen = null;    // { kind, opts } the camera the pen returns to
  let leader = null;          // { key, view, stand, area } the round leader standing on the boss field in the prep (setLeader)
  let leaderHidden = true;    // shown only by the boss-field prep camera (leaderShown)

  const heightAt = (r, c) => (tiles ? tiles.heightAt(r, c) : 0);
  // [CUSTOM 2026-11-27] (owner: "barricade should hide part of the operator placed on the tile above, to show depth
  // properly") the 3D board's raised pieces as world boxes (render/occlusion.js): on while the 3D board draws (syncOcclusion)
  const occlusion = new Occluders();
  let occSig = null;
  const ctx = {
    P, layers, assets, settings, fx: null, shadowTex: shadowTexture(), occlusion,
    audio: opts.audio || null,   // the prep landings' sound (UnitView.land → audio.deployCue)
    // 设置「显示其他玩家的皮肤」 (docs/SKINS.md): whose pieces count as this player's. Held here rather than read per
    // frame, because it is a preference of the page (ui/fieldHost.js passes the settings it already subscribes to).
    myPlayerId: typeof opts.myPlayerId === 'string' ? opts.myPlayerId : null,
    cam: () => cam, heightAt,
    deepWaterAt: (r, c) => !!tiles?.deepWaterAt?.(r, c),
    // [CUSTOM] (owner's report 2026-11-20) a teammate's board scouted in preparation (battleMeta.prep: one still snapshot)
    // runs at the preparation's own speed — the battle's default game rate (2×) sped up its idles and golden shimmer
    animRate: () => (mode === 'battle' && !battleMeta?.prep ? interp.rate : 1),
    timeScale: () => (opts.playbackTime ? 1 : mode === 'battle' && !battleMeta?.prep ? interp.rate : 1),
    // (a chess fighting as its 补位 stand-in — `standInFor` — reads the stand-in's record: its attack interval)
    lookupDef: (info) => {
      const rec = info.side === 'enemy' ? data.enemy(info.defId)
        : (info.standInFor && data.standIn(info.defId)) || (info.diy && data.diy(info.defId, info.diy)) || data.chess(info.defId) || data.token(info.defId);
      return rec;
    },
    crowded: () => views.size > 90,
    renderer: app.renderer,
    frameNo: () => frameNo,
    impostorInterval: () => impInterval,
    tiledGpu,
    // [CUSTOM 2026-11-26] (owner: "when the enemy preview button is clicked, that limit is lifted") the enemy preview camera
    // looks at the pen (units.js: its enemies at full rate then)
    penFocus: () => viewKind(camKind, camOpts) === 'pen',
    impostorSlot: () => impSlot++,
    clipAllowed: () => clipAllowed,
    viewport: () => vp,
    surfaceLayer: (row) => tiles.surfaceLayer(row),
  };
  // the prep landings' generic sounds ahead of the first round start (audio.js warmLandings: a download would bunch the
  // replay's first landings together); a wish kept until the first gesture / audible SFX
  try { ctx.audio?.warmLandings?.(); } catch { /* the sound is optional */ }
  const tiles = new TileField({ ground: layers.ground, overlay: layers.overlay, props: layers.units, anim: layers.anim });
  setupCleanup.push(() => tiles.destroy());
  const fx = new FxSystem({
    P, layers, cam: () => cam, settings, assets, heightAt, redVignette: bg.red, surfaceLayer: ctx.surfaceLayer,
    timeScale: () => ctx.timeScale(),
    fieldRect: () => (mode === 'battle' && battleMeta ? battleMeta.rect : null),
    subProfOf: (defId, info = null) => ((info && info.standInFor && data.standIn(defId)) || (info && info.diy && data.diy(defId, info.diy)) || data.chess(defId))?.subProfessionId || null,
    view: (id) => views.get(id) || null,
    screenSize: size,
    fieldTop: () => {
      const R = camRect();
      const p = cam.project((R.c0 + R.c1) / 2, R.r1 + 0.5, 1.6);
      return Math.max(80, Math.min(size().height * 0.4, p.y));
    },
  });
  setupCleanup.push(() => fx.destroy());
  // [CUSTOM] official operator effects (render/ofx/battle.js): the game's own start / projectile / hit / skill effects
  // ([CUSTOM 2026-12-02] simulated in a worker with 设置「画面预设」 特效后台模拟 — graphics.js fxWorker; known before the
  // player is made)
  OFX_FAST.enabled = gfxOf(settings).gpuAccel !== false;   // ([CUSTOM 2026-12-05] GPU加速)
  OFX_WORKER.enabled = gfxOf(settings).cpuThreads !== false;   // ([CUSTOM 2026-12-05] CPU多线程)
  const ofx = new OfxBattle(P, app.renderer, { char: ofxChar, ground: ofxGround, units: layers.units }, {
    cam: () => cam,
    timeScale: () => ctx.timeScale(),
    projSpeed: (kind) => projSpeed(kind),
    subProf: (v) => (v?.info ? fx.ctx?.subProfOf?.(v.info.defId, v.info) ?? null : null),
    heightAt,
  });
  // 设置「画面预设」 官方特效叠加 (public/js/graphics.js fxStacking — the stack rule of ofx/player.js); the official effects
  // always on — [CUSTOM 2026-12-06] (owner: "remove the official effects toggle, and all fallback effect and particle settings from the game")
  ofx.enabled = true;
  ofx.player.stackRule = gfxOf(settings).fxStacking === true;
  ofx.player.lite = gfxOf(settings).liteFx === true;   // [CUSTOM 2026-12-07] (owner: "Sorry not low, lite") 设置「精简特效」 (ofx/player.js liteOf)
  // [CUSTOM 2026-11-30] (owner: "Add the 2 togglables for effect and units") 设置「画面预设」 GPU蒙皮 / 特效实例化 (public/js/graphics.js gpuSkin, fxInstancing): the unit models
  // follow at their next pose, the effects that start from now on (a running effect keeps its way until it ends)
  function applyGpuFeatures() {
    const g = gfxOf(settings);
    // ([CUSTOM 2026-12-05] (owner: "have one toggle for GPU acceleration") the one GPU加速 switch: graphics.js gpuAccel)
    GPU_SKIN.enabled = g.gpuAccel !== false;
    OFX_INST.enabled = g.gpuAccel !== false;
    OFX_FAST.enabled = g.gpuAccel !== false;   // [CUSTOM 2026-12-01] the effects' own renderer (render/ofx/stream.js)
    // ([CUSTOM 2026-12-05] (owner: "one toggle for CPU Multi-Threading") the one CPU多线程 switch: graphics.js cpuThreads)
    OFX_WORKER.enabled = g.cpuThreads !== false;   // [CUSTOM 2026-12-02] the effects simulated in a worker (render/ofx/remote.js): off at once, on from the next battle view
    POSE_WORKER.enabled = g.cpuThreads !== false;   // [CUSTOM 2026-12-02] 角色姿势后台计算: the models posed in a worker (render/poseRemote.js), live
  }
  applyGpuFeatures();
  if (typeof location !== 'undefined' && /\/dev\//.test(location.pathname)) { globalThis.__ofx = ofx; globalThis.__views = views; globalThis.__interp = interp; globalThis.__layers = { ...layers, ofx: ofxChar, ofxGround, drones: droneSlashes, backdrop }; }   // dev pages: inspect it
  setupCleanup.push(() => ofx.clear());
  // [CUSTOM 2026-11-26] 设置「画面预设」 特效分辨率 (public/js/graphics.js halfFx, render/halfLayer.js): the effect layers that do
  // not sort with the units drawn at half resolution — the official ground / over-the-units effects (composited
  // premultiplied: their additive leaves alpha alone) and the field's own normal / additive layers
  const halfLayers = [
    new HalfLayer(P, app.renderer, ofxGround, { blend: P.BLEND_MODES.NORMAL }),
    new HalfLayer(P, app.renderer, ofxChar, { blend: P.BLEND_MODES.NORMAL }),
    new HalfLayer(P, app.renderer, layers.fxNormal, { blend: P.BLEND_MODES.NORMAL }),
    new HalfLayer(P, app.renderer, layers.fxAdd, { blend: P.BLEND_MODES.ADD }),
  ];
  const syncHalfFx = () => { const on = gfxOf(settings).halfFx === true; for (const h of halfLayers) h.set(on); };
  syncHalfFx();
  setupCleanup.push(() => { for (const h of halfLayers) h.destroy(); });
  ctx.fx = fx;
  // [CUSTOM] the official effects are render/ofx (OfxBattle above); upstream's render/vfx system (OfficialFx / FxWiring)
  // is not wired — it draws the same effects a second way. The plugin effects (shared/plugins fx flipbooks) play here;
  // a plugin effect that names an official prefab needs that system and is skipped (`active` false)
  const pluginFx = new PluginFxPlayer({ P, layer: layers.vfxOver, assets, cam: () => cam, enabled: () => true,
    record: info => info ? ctx.lookupDef(info) : null, speed: projSpeed, ofx: { active: false, lib: null } });
  setupCleanup.push(() => pluginFx.destroy());
  let ofxPrevT = null;        // renderT of the last effects step (the battle clock)
  /** The official effects' stack rule, by the settings (设置「画面预设」 官方特效叠加). */
  function syncOfficialFx() {
    ofx.player.stackRule = gfxOf(settings).fxStacking === true;
    ofx.player.lite = gfxOf(settings).liteFx === true;   // (the effects that start from now on)
  }
  // battle devices (crates / turrets as sim units): the official crate mesh in the 3D scene, else a Pixi box
  ctx.createBox = (spec) => switchableBox({ board: () => board3d, pixi: () => tiles.createBox(), spec });
  const impostors = new ImpostorAtlas(app.renderer);
  setupCleanup.push(() => impostors.destroy());
  ctx.impostors = impostors;
  tiles.setView(bandFor('prep'), camRect(), fieldRows('prep'));
  // the real board art of the local client (optional): wait briefly so the first frame already uses it; a late
  // arrival swaps the atlas in place
  const artPromise = loadBoardArt(assets).then((art) => {
    if (art && !destroyed) { tiles.setArt(art); tiles.project(cam, true); }
    return art;
  }, () => null);

  // ---- 3D board layer (render/board3d, DESIGN §15) -----------------------------------------------------------
  let board3d = null;          // BoardScene while the 3D board is on
  let board3dCanvas = null;
  let board3dError = null;
  // lost-context recovery: the THREE module + art pack of the last 3D board, the pending retry, failures so far
  const recover = { THREE: null, pack: null, timer: 0, tries: 0, since: 0, off: false, count: 0 };
  setupCleanup.push(() => { clearTimeout(recover.timer); disable3d(); });
  /** [CUSTOM] public/assets/scene-tops.json (tools/local-extract/scene_tops.py), fetched once: { stage: [[z | null]] } or null. */
  let sceneTopsReq = null;
  const sceneTops = () => (sceneTopsReq || (sceneTopsReq = fetch('/assets/scene-tops.json').then((r) => (r.ok ? r.json() : null)).catch(() => null)));
  /** The stage's official scene, once loaded (the procedural board shows meanwhile and when there is none). */
  function useOfficialScene(st) {
    const id = st && typeof st.id === 'string' ? st.id : '';
    if (!id || !board3d) return;
    loadScenePack(assets, id).then((scene) => {
      if (scene && !destroyed && board3d && stageRec && stageRec.id === id) {
        board3d.setScenePack(id, scene);
        // [CUSTOM] (owner's request 2026-11-18) the highlights on the scene's real tile tops (tiles.js highlightAt)
        sceneTops().then((all) => { if (!destroyed && board3d && stageRec && stageRec.id === id) tiles.setHighlightTops(all?.[id] || null); });
      }
    }).catch(() => {});
    // [CUSTOM] a stage with 远程位 platforms: the platform block asset (tools/cut-platform.mjs; board3d/platformClone.js)
    // — the one official block, cut once, not a second battlefield; without it the procedural slab stays
    if (Array.isArray(st.devices) && st.devices.some((d) => d && d.role === 'platform') && typeof board3d.setPlatformDonor === 'function') {
      loadScenePack(assets, PLATFORM_BLOCK).then((donor) => donor || loadPlatformBlockFiles(assets, parseSceneChunks, SCENE_TEX_GROUP)).then((donor) => {
        if (donor && !destroyed && board3d) board3d.setPlatformDonor(donor);
      }).catch(() => {});
    }
  }
  function enable3d(THREE, pack) {
    if (destroyed || board3d || !THREE || !pack) return false;
    recover.THREE = THREE; recover.pack = pack;
    try {
      try { if (getComputedStyle(host).position === 'static') host.style.position = 'relative'; } catch { /* ignore */ }
      const c3 = document.createElement('canvas');
      c3.setAttribute('aria-hidden', 'true');
      Object.assign(c3.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', display: 'block', pointerEvents: 'none', zIndex: '0' });
      host.insertBefore(c3, canvas);
      board3dCanvas = c3;
      const b = new BoardScene(THREE, pack, {
        canvas: c3, antialias: aaOn, shadows: true,   // (as the field)
        // [CUSTOM 2026-12-06] 设置「省电模式」 棋盘缓存 (graphics.js boardCache): the still parts drawn once and reused, or
        // the whole board drawn every frame; smoothed by FXAA either way (always on)
        reuse: gfxOf(settings).boardCache !== false,
      });
      const sz = size();
      b.resize(sz.width, sz.height, boardDpr());
      b.setAnimMode?.(gfxOf(settings).boardAnim);   // [CUSTOM 2026-11-26] 棋盘动画 (设置「省电模式」)
      board3d = b;
      if (typeof location !== 'undefined' && /\/dev\//.test(location.pathname)) globalThis.__board3d = b;   // dev pages: inspect it
      tiles.externalHighlights = (groups) => { try { board3d?.setHighlights(groups); } catch { /* cosmetic */ } };
      tiles.setExternal(true);
      backdrop.visible = false;
      b.setArea(boardArea(viewKind(camKind, camOpts)));
      if (stageRec) { b.setStage(stageRec); useOfficialScene(stageRec); }
      b.setFocus(camRect());
      b.setBattleRect(mode === 'battle' && battleMeta ? battleMeta.rect : null);
      tiles.project(cam, true);
      recover.since = performance.now();
      for (const [g, r] of hlReq) drawHighlight(r.tiles, r.style, g);
      syncOfficialFx();
      return true;
    } catch (err) {
      board3dError = String(err?.message || err);
      console.warn('[render] 3D board unavailable, using the 2D board:', err);
      disable3d();
      return false;
    }
  }
  /**
   * [CUSTOM 2026-11-27] (owner: "barricade should hide part of the operator placed on the tile above, to show depth
   * properly") the pieces that hide the units behind them (render/occlusion.js), once per frame: only while the 3D board
   * draws (the 2D board's raised rows and boxes sort with the units by row, tiles.js rowDepthKey). Rebuilt when the board
   * (stage, area, battle rect: occGen), the scene's tile tops or the tile grid changed: the raised tiles' tops
   * (tiles.highlightAt — the official scene's, else the stage's heights) and the scene's device models.
   */
  function syncOcclusion() {
    const b = board3d;
    occlusion.enabled = !!b;
    if (!b) { if (occSig) { occSig = null; occlusion.setStatic([]); } return; }
    if (occSig && occSig[0] === b && occSig[1] === b.occGen && occSig[2] === tiles.highlightTops && occSig[3] === tiles.grid) return;
    occSig = [b, b.occGen, tiles.highlightTops, tiles.grid];
    let boxes;
    try { boxes = [...tileBoxes((r, c) => tiles.highlightAt(r, c)), ...(typeof b.occluders === 'function' ? b.occluders() : [])]; } catch { boxes = []; }
    occlusion.setStatic(boxes, (r, c) => tiles.highlightAt(r, c));
  }
  function disable3d() {
    const b = board3d;
    board3d = null;
    try { b?.destroy(); } catch { /* ignore */ }
    try { board3dCanvas?.remove(); } catch { /* ignore */ }
    board3dCanvas = null;
    try { tiles.setHighlightTops(null); } catch { /* ignore */ }   // (the 2D board draws the stage's own heights)
    if (!destroyed) {
      tiles.setExternal(false); backdrop.visible = true; tiles.project(cam, true);
      for (const [g, r] of hlReq) drawHighlight(r.tiles, r.style, g);
      syncOfficialFx();
    }
  }
  /**
   * The 3D board's WebGL context was lost (GPU reset, driver, too many contexts): the 2D board takes over at once and a
   * fresh 3D board (new canvas + context) is built a moment later. A board that loses its context again within
   * BOARD3D_STABLE_MS counts as a failed try; after BOARD3D_RETRY_MS.length failures the view stays on the 2D board.
   */
  function onBoard3dLost() {
    console.warn('[render] WebGL context of the 3D board lost: 2D board until it can be rebuilt');
    const quick = performance.now() - recover.since < BOARD3D_STABLE_MS;
    disable3d();
    recover.count++;
    if (!quick) recover.tries = 0;
    scheduleRecover();
  }
  function scheduleRecover() {
    clearTimeout(recover.timer);
    recover.timer = 0;
    if (destroyed || recover.off || !recover.THREE || !recover.pack || recover.tries >= BOARD3D_RETRY_MS.length) return;
    const delay = BOARD3D_RETRY_MS[recover.tries++];
    recover.timer = setTimeout(() => {
      recover.timer = 0;
      if (destroyed || recover.off || board3d) return;
      if (!webgl2Available(boardPref === '3d')) { scheduleRecover(); return; }
      if (!enable3d(recover.THREE, recover.pack)) scheduleRecover();
    }, delay);
  }
  // Attach the board only after synchronous setup completes; enable3d also guards late arrivals.
  const boardReady = Promise.all([threePromise, packPromise]).then(([THREE, pack]) => (THREE && pack ? enable3d(THREE, pack) : false), () => false);
  let boardRetry = null;
  function retryBoard() {
    if (!want3d || destroyed || board3d || recover.off || recover.timer || boardRetry) return;
    boardRetry = Promise.all([loadThree(), loadBoardPack(assets)])
      .then(([THREE, pack]) => enable3d(THREE, pack), () => false)
      .finally(() => { boardRetry = null; });
  }
  // the official soft shadow sprite replaces the procedural one once loaded (may already be cached); asked again whenever
  // the manifest names another one (it arrived late, a cosmetic plugin changed it); none named any more: the procedural one
  let shadowUrl = null;
  let offShadow = null;
  setupCleanup.push(() => offShadow?.());
  const setShadow = (t) => {
    ctx.shadowTex = t;
    for (const v of views.values()) if (v.shadow && !v.destroyed) v.shadow.texture = t;
    for (const v of penViews.values()) if (v.shadow && !v.destroyed) v.shadow.texture = t;
  };
  function loadShadow() {
    const url = assets.ui ? assets.ui('battle/sprite_shadow') : null;
    if (url === shadowUrl) return;
    shadowUrl = url;
    offShadow?.();
    offShadow = null;
    if (!url) { setShadow(shadowTexture()); return; }
    try {
      const t = P.Texture.from(url);
      const use = () => { if (!destroyed && shadowUrl === url) setShadow(t); };
      // a cosmetic plugin's sprite that will not load falls back (the manifest changes: loadShadow again)
      const failed = () => { if (!destroyed) assets.failed?.(url); };
      if (t.baseTexture.valid) use();
      else {
        t.baseTexture.once('loaded', use);
        t.baseTexture.once('error', failed);
        offShadow = () => { t.baseTexture.off('loaded', use); t.baseTexture.off('error', failed); };
      }
    } catch { /* optional */ }
  }
  loadShadow();
  ensureDamageFonts();
  // web fonts may land after the first chips / redeploy-ring labels were drawn
  if (document.fonts?.ready) document.fonts.ready.then(() => { if (!destroyed) { refreshTierChips(); refreshDownLabels(); } }).catch(() => {});

  // ---- camera ---------------------------------------------------------------------------------------------

  function defaultPadding(kind, sz) {
    if (typeof opts.padding === 'function') { try { const p = opts.padding(kind, sz); if (p) return p; } catch { /* ignore */ } }
    if (opts.padding && typeof opts.padding === 'object') return opts.padding;
    const w = sz.width, h = sz.height;
    if (kind === 'prep' || kind === 'bossPrep') return { top: h * 0.1, bottom: h * 0.24, left: Math.min(170, w * 0.09), right: w * 0.05 };
    if (kind === 'boss' || kind === 'unite') return { top: h * 0.13, bottom: h * 0.1, left: Math.min(150, w * 0.08), right: w * 0.02 };
    return { top: h * 0.13, bottom: h * 0.12, left: Math.min(170, w * 0.09), right: w * 0.05 };
  }

  // the HUD bands the prep cameras keep the bench / field clear of (projection.js clearHud; user playtest #5 item 9):
  // `opts.hud` = (kind, size, { shop }) => { top, bottom } | null, or a fixed object; none → the plain official framing.
  // `shop: false` asks for the folded shop's band (the camera request's `shop: false`, public issue #5)
  function hudBands(kind, sz, o) {
    if (kind !== 'prep' && kind !== 'bossPrep') return null;
    if (typeof opts.hud === 'function') { try { return opts.hud(kind, sz, o) || null; } catch { return null; } }
    return opts.hud && typeof opts.hud === 'object' ? opts.hud : null;
  }

  function camRect() {
    const k = viewKind(camKind, camOpts);
    if (k === 'pen') return { r0: 14, r1: 18, c0: 7, c1: 13 };
    // prep lights the bench (hand row 7 / temp row 8) with the field, like the official prep view
    if (camOpts.rect) { const r = normRect(camOpts.rect); return k === 'prep' ? { ...r, r0: Math.min(r.r0, GEO.HAND_ROW) } : r; }
    // the boss round's prep lights the whole boss field: the pair partner's half is shown with its pieces (item 51)
    if (k === 'bossPrep') return { ...GEO.BOSS_RECT };
    return k === 'boss' ? { ...GEO.BOSS_RECT } : k === 'unite' ? { ...GEO.UNITE_RECT } : k === 'prep' ? { r0: 7, r1: 12, c0: 0, c1: 10 } : { ...GEO.NORMAL_RECT };
  }

  function targetCamera(kind, o) {
    const sz = size();
    const k = kind === 'hidden' ? 'boss' : (['prep', 'normal', 'unite', 'boss', 'bossPrep', 'pen'].includes(kind) ? kind : 'normal');
    let rect = o.rect ? normRect(o.rect) : null;
    if (k === 'prep') rect = rect ? { ...rect, r0: Math.min(rect.r0, GEO.HAND_ROW) } : null;
    // official configBlackBoard framing (render/projection.js presetCamera); the padding only matters for the
    // fitted fallback (custom rects, portrait viewports); a prep camera keeps the bench and the field clear of the HUD
    // — `shop: false` (the folded shop, public issue #5) = the official shop-collapsed camera, clear of the folded
    // shop's HUD band (re-evaluated on resize: camOpts keep the flag)
    const vk = viewKind(kind, o); // (a 'prep' camera on the boss rows = the Final Assault prep)
    // [CUSTOM] the game's selected-piece camera (gameLogic prepDeployCamera focusUid): the piece's board position
    const fv = o.focusUid != null && (k === 'prep' || k === 'bossPrep') ? views.get('p:' + o.focusUid) : null;
    const focus = fv ? { x: fv._home?.x ?? fv.x, y: fv._home?.y ?? fv.y } : null;
    return presetCamera(k, { width: sz.width, height: sz.height, padding: o.padding || defaultPadding(k, sz) }, {
      rect, side: o.side, half: !!o.half, shop: o.shop, fit: !!o.fit, config: stageRec?.config || null, focus,
      hud: hudBands(vk, sz, { shop: o.shop !== false, deploy: !!o.deploy }),
    });
  }

  // what a camera shows and builds (the 3D area, the drawn 2D rows, the active field rows, the pen's figures, the boss-prep
  // leader): module `restView` at rest, `flightView` while it flies — the pen with the prep and pen cameras (`showsPen`)

  function setCamera(kind, options) {
    if (destroyed) return false;
    let o = options && typeof options === 'object' ? options : {};
    const prevView = viewKind(camKind, camOpts);
    const nextKind = typeof kind === 'string' ? kind : 'normal';
    // the enemy pen is a detour of the prep camera: remember where it came from; the same kind asked again without
    // framing options goes back to exactly that camera (Final Assault half, shop state…)
    const framing = (x) => Object.keys(x).some((k) => k !== 'instant' && k !== 'ms' && x[k] !== undefined);
    if (viewKind(nextKind, o) === 'pen') {
      if (prevView !== 'pen') camBeforePen = { kind: camKind, opts: { ...camOpts, instant: undefined, ms: undefined } };
    } else if (prevView === 'pen' && camBeforePen && nextKind === camBeforePen.kind && !framing(o)) {
      o = { ...camBeforePen.opts, instant: o.instant, ms: o.ms };
    }
    camKind = nextKind;
    camOpts = { ...o };
    // the field actually shown (a 'prep' camera on the boss rows is the Final Assault prep: boss field built / drawn)
    const vk = viewKind(camKind, camOpts);
    if (vk === 'prep') setPrepField(IDENTITY);
    else if (vk === 'bossPrep') setPrepField(bossPrepField(camOpts.side === 'R' ? 'R' : 'L'));
    const target = targetCamera(camKind, camOpts);
    const rest = restView(vk);
    const focus = camRect();
    board3d?.setFocus(focus);
    camMs = Number.isFinite(o.ms) && o.ms >= 0 ? o.ms : (vk === 'pen' || prevView === 'pen' ? PEN_CAMERA_MS : CAMERA_MS);
    if (o.instant || camMs === 0 || mode === 'idle' && !camTo) {
      board3d?.setArea(rest.area);
      cam = target; camFrom = camTo = null;
      tiles.setView(rest.band, focus, rest.field);
      setPenHidden(!rest.pen);
      setLeaderHidden(!rest.leader);
      pendingView = null;
    } else {
      camFrom = cam.clone();
      camTo = target;
      camT0 = performance.now();
      // a side-by turn that has just started goes with this flight (setSideBy)
      if (sideBy.k !== sideBy.to && camT0 - sideBy.t0 < SIDE_BY_SYNC_MS) syncSideByTo(camT0, camMs);
      // keep both fields drawn (and lit) while the camera flies between them; the pen as flightView says (a flight from
      // the prep camera into a battle drops it at once)
      const fly = flightView(prevView, vk);
      tiles.setView(fly.band, focus, fly.field);
      board3d?.setArea(fly.area);
      setPenHidden(!fly.pen);
      setLeaderHidden(!fly.leader);
      pendingView = { ...rest, focus };
    }
    return true;
  }

  /**
   * Where the prep pieces stand (render/prepfield.js): the own board, or the player's half of the boss field in the
   * Final Assault prep. A change re-homes the pieces and re-draws the board-space highlight requests.
   */
  function setPrepField(xf) {
    const next = xf || IDENTITY;
    if (next.kind === prepXf.kind && next.side === prepXf.side) return;
    prepXf = next;
    if (mode !== 'prep') return;
    if (lastPrep) setPrep(lastPrep.ps, lastPrep.o);
    for (const e of prepPieces) {
      const v = views.get(e.key);
      if (e.area === 'board' && v && typeof v.setDir === 'function') v.setDir(prepXf.dirToDisp(pieceDirOf(e.piece) || 'RIGHT'));
    }
    for (const [group, req] of hlReq) drawHighlight(req.tiles, req.style, group);
    faceLeader();
    syncLeaderHits();
  }

  function stepCamera(now) {
    if (!camTo) return;
    const k = camMs > 0 ? Math.min(1, (now - camT0) / camMs) : 1;
    const e = easeInOutCubic(k);
    if (!cam || cam === camFrom) cam = new Camera();
    lerpCamera(camFrom, camTo, e, cam);
    if (k >= 1) {
      cam = camTo; camFrom = camTo = null;
      if (pendingView) {
        tiles.setView(pendingView.band, pendingView.focus, pendingView.field);
        board3d?.setArea(pendingView.area);
        setPenHidden(!pendingView.pen);
        setLeaderHidden(!pendingView.leader);
        pendingView = null;
        tiles.project(cam, true);
      }
    }
  }

  // ---- backdrop -------------------------------------------------------------------------------------------

  function layoutBackdrop() {
    const { width, height } = size();
    bgGrad.width = width; bgGrad.height = height;
    bgVignette.width = width; bgVignette.height = height;
    bgGrid.width = width; bgGrid.height = height;
    bgMountains.width = width; bgMountains2.width = width;
  }

  function updateBackdrop(t) {
    const { height } = size();
    // horizon ≈ projection of the far rows; mountains sit behind the board
    const horizon = Math.max(0, cam.project(cam.tx, cam.ty + 16, 0).y);
    bgMountains.position.set(0, Math.min(height * 0.35, horizon) - 150);
    bgMountains2.position.set(0, Math.min(height * 0.35, horizon) - 95);
    bgMountains.tilePosition.x = -cam.tx * 12 + t * 2;
    bgMountains2.tilePosition.x = -cam.tx * 22 + 300;
    bgMountains2.tileScale.set(1.25);
    bgGrid.tilePosition.set(-cam.tx * 30, -cam.ty * 10);
  }

  // ---- stage ----------------------------------------------------------------------------------------------

  // [CUSTOM] (user report 2026-10-17) 余 S3's fire wall is a line across the whole map (the sim's wall is unbounded): it
  // runs over the stage's full height / width — out to the separator rows ('X') around the field, not the 4 playable
  // rows alone (the official effect is laid on every grid of its line)
  function wallRect(rect, axis) {
    if (!rect) return rect;
    const rows = Array.isArray(tiles.stage?.rows) ? tiles.stage.rows : null;
    const nR = rows ? rows.length : 19, nC = rows ? Math.max(...rows.map((l) => (typeof l === 'string' ? l.length : 0))) : 21;
    // the whole map along its line, end to end (user report 2026-10-17: the official wall runs off the screen)
    return axis === 'row' ? { ...rect, c0: 0, c1: Math.max(rect.c1, nC - 1) } : { ...rect, r0: 0, r1: Math.max(rect.r1, nR - 1) };
  }

  function setStage(st) {
    if (!st || typeof st !== 'object' || !Array.isArray(st.rows)) return false;
    stageRec = st;
    tiles.setStage(st);
    tiles.setHighlightTops(null);   // (the new stage's scene tops come with its scene: useOfficialScene)
    tiles.setBattleRect(mode === 'battle' && battleMeta ? battleMeta.rect : null);
    if (board3d) { board3d.setStage(st); board3d.setBattleRect(mode === 'battle' && battleMeta ? battleMeta.rect : null); useOfficialScene(st); }
    tiles.project(cam, true);
    // a pen laid out before the stage arrived (setPrep / a scouting board first) used the default zones and the old
    // tile heights: lay it out again on this stage
    if (penList) { const l = penList; clearPen(); setPenList(l); }
    return true;
  }

  // ---- views ----------------------------------------------------------------------------------------------

  function dropView(key) {
    const v = views.get(key);
    if (!v) return;
    views.delete(key);
    if (hoverUnit === v) hoverUnit = null;
    try { v.destroy(); } catch (err) { console.warn('[render] view destroy', err); }
  }

  function clearViews(prefix) {
    for (const k of [...views.keys()]) if (prefix == null || String(k).startsWith(prefix)) dropView(k);
  }

  // ---- prep -----------------------------------------------------------------------------------------------

  function pieceInfo(piece, area) {
    const kind = piece.kind;
    // board pieces face their stored dir (the server default RIGHT when absent), drawn through the prep field (mirrored
    // on the right half of the Final Assault prep); bench pieces face right
    const dir = area === 'board' ? dispDir(pieceDirOf(piece) || 'RIGHT') : undefined;
    // ([CUSTOM] 2026-11-20) an UP / DOWN piece faces the side its piece faced (`face`, server board.js pieceFace), mirrored
    // on the mirrored half; UnitView keeps it until a LEFT / RIGHT turns it
    const bf = piece.face === -1 ? -1 : 1;
    const facing = dir && dir !== 'LEFT' && dir !== 'RIGHT' ? (prepXf.dirToDisp('RIGHT') === 'LEFT' ? -bf : bf) : undefined;
    if (kind === 'item') {
      const rec = data.item(piece.id);
      const tier = rec?.tier || piece.tier || 1;
      const url = assets.itemIcon ? assets.itemIcon(rec ? { trapId: rec.trapId, iconId: rec.iconId } : piece.id) : null;
      // [CUSTOM 2026-11-26] (owner: "Give a discernable look to elite equipment") `golden`: ItemView draws the elite marks
      const golden = !!(piece.golden || rec?.isGolden);
      return { kind: 'item', defId: piece.id, icon: url, golden, color: golden ? ELITE_ITEM_COLOR : TIER_COLORS[tier] || TIER_COLORS[1] };
    }
    if (kind === 'token') {
      const rec = data.token(piece.id);
      return { kind: 'token', side: 'ally', defId: piece.id, spine: rec?.assets?.spine || piece.id, avatar: rec?.assets?.avatar || piece.id, tier: piece.tier || 1, golden: false, dir, facing };
    }
    const chess = data.chess(piece.id);
    // 0.2.0 补位: a piece of a chess the player does not own (m.private.standIns) is its stand-in's model, in the hand,
    // the 临时整备区 and on the board alike (the owner's recall of the official mode, 2026-10-06)
    const si = chess && standInList.includes(chess.baseId || chess.chessId) ? data.standIn(piece.id) : null;
    // 0.2.0 自选编队: a DIY slot the player filled is its operator, on the board and on the bench alike
    const pick = chess && chess.isDiy ? diyPicks[chess.baseId || chess.chessId] : null;
    const dr = pick ? data.diy(piece.id, pick) : null;
    const rec = si || dr || chess;
    return {
      kind: 'op', side: 'ally', defId: piece.id,
      spine: rec?.assets?.spine || rec?.charId || null, avatar: rec?.assets?.avatar || rec?.charId || null,
      tier: chess?.tier || piece.tier || 1, golden: !!(piece.golden || chess?.isGolden), dir, facing,
      // 皮肤 (docs/SKINS.md): the appearance this player chose for the piece's operator. It rides on the piece itself
      // (server/match/player/views.js pieceView) — the prep board, the hand and the 临时整备区 used to ignore it and draw
      // the default model until the first battle (the snapshot's UnitInfo.skin), while a teammate scouting the same
      // board already saw the skin: the own pieces are all this player's, so no 设置「显示其他玩家的皮肤」 applies here.
      skin: piece.skin || null,
      ...(si ? { standInFor: si.standInFor } : null),
      ...(dr ? { diy: { charId: pick.charId, skillIndex: pick.skillIndex ?? null, uniEquipId: pick.uniEquipId ?? null } } : null),
    };
  }

  /** Board-space direction → the direction drawn (mirrored on the right half of the Final Assault prep). */
  function dispDir(d) { return d ? prepXf.dirToDisp(d) : d; }
  /** Board-space tile → world point of its top (the prep field transform applied). */
  function boardWorld(row, col, bench = false) {
    const d = prepXf.toDisp(row, col);
    return { x: d.col, y: d.row, z: bench ? TILE_H.bench : heightAt(d.row, d.col) };
  }
  /** The tile under a canvas point in BOARD space (null off-grid; an impossible tile off the player's half). */
  function pickBoardTile(x, y) {
    const t = pickTile(cam, x, y, heightAt, tiles.levels);
    if (!t || prepXf === IDENTITY) return t;
    const b = prepXf.toBoard(t.row, t.col);
    return b ? { ...t, row: b.row, col: b.col } : { row: -1, col: -1, x: t.x, y: t.y };
  }

  function slotWorld(p) {
    const h = held.get(p.uid);
    if (h) return h;
    const t = pieceTile(p);
    if (!t) return null;
    return boardWorld(t.row, t.col, p.area === 'hand' || p.area === 'temp');
  }

  function setPrep(ps, options) {
    if (destroyed) return false;
    const o = options && typeof options === 'object' ? options : {};
    if (mode !== 'prep') enterPrepMode();
    lastPrep = { ps, o };
    editable = !!o.editable;
    canPlaceFn = typeof o.canPlace === 'function' ? o.canPlace : null;
    drag.setCanPlace(canPlaceFn ? adaptCanPlace(canPlaceFn) : null);
    drag.setEditable(editable);
    const list = [];
    const addList = (arr, area) => {
      if (!Array.isArray(arr)) return;
      arr.forEach((pc, i) => {
        if (area === 'temp' && i >= GEO.TEMP_SIZE) return; // Hidden overflow waits for a visible slot.
        if (!pc || typeof pc !== 'object' || !Number.isInteger(pc.uid)) return;
        if (area === 'board') {
          if (!Number.isInteger(pc.row) || !Number.isInteger(pc.col)) return;
          list.push({ piece: pc, area, row: pc.row, col: pc.col, uid: pc.uid });
        } else list.push({ piece: pc, area, idx: i, uid: pc.uid });
      });
    };
    const src = ps && typeof ps === 'object' ? ps : {};
    standInList = Array.isArray(src.standIns) ? src.standIns.filter((x) => typeof x === 'string') : [];
    diyPicks = src.diy && typeof src.diy === 'object' ? src.diy : {};
    ownPen = Array.isArray(src.nextEnemies) ? src.nextEnemies : null;
    setPenList(ownPen);
    addList(src.hand, 'hand');
    addList(src.temp, 'temp');
    addList(src.board, 'board');
    const seen = new Set();
    const prevBoard = new Set(prepPieces.filter((p) => p.area === 'board').map((p) => p.uid));
    // where each piece stood in the last state of this prep (nothing after a battle rebuilt the scene): a piece this state
    // puts on a board tile it was not on lands (PR #416)
    const prevAt = new Map(prepPieces.map((p) => [p.uid, p]));
    // merges since the last state (render/promote.js): new elite uid → where its consumed copies stood (their views
    // still exist until the sweep below) — the elite gets the promotion cue instead of the deploy flash
    const promoFrom = new Map();
    const before = prepPieces.length ? prepPieces : promoBase;
    promoBase = [];
    for (const [uid, copies] of promotionsOf(before, list, (id) => data.chess(id))) {
      // the consumed copies' views (gone after a battle rebuilt the scene: their slots instead) — the streaks' origins
      promoFrom.set(uid, copies.map((g) => {
        const cv = views.get(g.key);
        if (cv && !cv.destroyed) return { x: cv.x, y: cv.y, z: cv.z || 0 };
        const w = slotWorld(g);
        return w ? { x: w.x, y: w.y, z: w.z || 0 } : null;
      }).filter(Boolean));
    }
    for (const e of list) {
      if (seen.has(e.uid)) continue; // duplicate uid in bad state: keep the first
      seen.add(e.uid);
      const key = 'p:' + e.uid;
      e.key = key;
      const info = pieceInfo(e.piece, e.area);
      // [CUSTOM 2026-11-28] a summon piece wears its summoner's outfit (skin_table tokenSkinMap), as it will in battle
      if (info.kind === 'token' && e.piece.ownerUid != null) {
        const own = list.find((x) => x.uid === e.piece.ownerUid && x.piece?.kind === 'chess');
        const oi = own && own.piece.skin ? pieceInfo(own.piece, own.area) : null;
        if (oi && oi.skin) { info.skin = oi.skin; info.skinOf = oi.diy?.charId || oi.spine; }
      }
      // (the model is part of it: a piece whose body changes — a merge, an own 补位 / 自选 setting arriving — is rebuilt)
      // 皮肤 (docs/SKINS.md): the appearance belongs to the model too — a view already up keeps the model its info named
      // when it was built (render/units.js `_modelEntry` reads it once) — so a changed skin rebuilds the piece. It is
      // appended after the template rather than folded into it because that exact line is pinned verbatim by
      // test/ui/standin-ui.test.js (a 补位 test this change does not belong to).
      const sig = `${info.kind}|${info.defId}|${info.golden ? 1 : 0}|${info.spine || ''}` + (info.skin ? `|${info.skin}` : '');
      let v = views.get(key);
      if (v && v._sig !== sig) { dropView(key); v = null; }
      const w = slotWorld(e);
      if (!w) continue;
      if (!v) {
        // board pieces are built facing their stored dir (no Front → Back swap after every round's rebuild)
        const full = { ...info, id: key, uid: e.uid, x: w.x, y: w.y, facing: info.dir === 'LEFT' ? -1 : 1, maxHp: 1 };
        v = info.kind === 'item' ? new ItemView(ctx, full) : new UnitView(ctx, full, { prep: true });
        v._sig = sig;
        v.setWorld(w.x, w.y, w.z);
        views.set(key, v);
        ofx.holdWeapon?.(v);   // [CUSTOM] (owner's report 2026-11-02) a 回环射手's weapon in hand on the bench too (跃跃)
        if (info.kind !== 'item') ofx.prepare?.(v, true);   // [CUSTOM 2026-12-20] its effects' files ahead of the battle (ofx/battle.js prepare `warm`)
        if (promoFrom.has(e.uid)) {
          // a merge's elite: on the tile of the deployed copy it replaced, or on its bench slot — it lands there (PR #416)
          landPiece(v, 'merge');
          fx.promote(v, promoFrom.get(e.uid).filter((f) => Math.abs(f.x - w.x) + Math.abs(f.y - w.y) > 1e-3));
          promotions.push({ uid: e.uid, id: e.piece.id, area: e.area, row: e.row ?? null, col: e.col ?? null, idx: e.idx ?? null, copies: promoFrom.get(e.uid).length });
          if (promotions.length > 20) promotions.shift();
        } else if (e.area === 'board' && prevBoard.size && !prevBoard.has(e.uid)) { landPiece(v, 'board'); fx.deploy(v); }
        else if (before.length && (e.area === 'hand' || e.area === 'temp') && !before.some((g) => g.uid === e.uid)) {
          // an operator that just arrived on the bench — bought, a reward, a grant — lands there (PR #416); a summon that comes
          // with its owner's placement does not, nor does an item
          if (e.piece.kind === 'chess') landPiece(v, 'buy');
          fx.deploy(v);
        }
      } else {
        const prevHome = v._home;
        const moved = !prevHome || prevHome.x !== w.x || prevHome.y !== w.y || prevHome.z !== w.z;
        if (dragState && dragState.key === key) {
          dragState.home = w;                       // being dragged: only its home slot changes
        } else if (pending.has(key) && !moved && !splitLanded(e, pending.get(key).board, list)) {
          // dropped, but this state predates the server applying the move: stay at the drop target
        } else {
          pending.delete(key);
          if (moved || Math.abs(v.x - w.x) + Math.abs(v.y - w.y) > 1e-3) v._tween = { fx: v.x, fy: v.y, fz: v.z, tx: w.x, ty: w.y, tz: w.z, t: 0 };
          v.lift = 0;
          if (e.area === 'board' && !prevBoard.has(e.uid) && v.onDeploy) fx.deploy(v);
        }
        // a piece this state puts on a board tile it was not on — from the bench, from another tile, a swap — lands (PR #416),
        // also while its drop is still held on that tile (the direction step pins it there, so `moved` is false); turned in
        // place, retreated or moved on the bench it does not
        const was = prevAt.get(e.uid);
        if (was && e.area === 'board' && (was.area !== 'board' || was.row !== e.row || was.col !== e.col) && !(dragState && dragState.key === key)) landPiece(v, 'board');
      }
      v._home = w;
      v.dimmed = false;
      if (info.kind === 'item' && v.setIcon) v.setIcon(info.icon); // an icon the manifest named late (onAssets)
      if (v.setCount) v.setCount(e.piece.kind === 'token' ? e.piece.count : 0);
      v._pipItems = Array.isArray(e.piece.items) ? e.piece.items : []; v._pipHolder = e.piece.uid;   // (itemPipAt)
      if (v.setItems) v.setItems(Array.isArray(e.piece.items) ? e.piece.items.map((it) => { const r = data.item(it?.id); return assets.itemIcon ? assets.itemIcon(r ? { trapId: r.trapId, iconId: r.iconId } : it?.id) : null; }) : [], pipElite(e.piece.items));
      v._showFacing = e.area === 'board';
      // the stored facing (a piece held by the direction step shows the wheel's preview instead)
      if (e.area === 'board' && info.dir && !held.has(e.uid) && typeof v.setDir === 'function') { v.setDir(info.dir); v.setFaceSide?.(info.facing); }
    }
    for (const k of [...views.keys()]) if (String(k).startsWith('p:') && !seen.has(Number(String(k).slice(2)))) dropView(k);
    // The 外勤医疗 reserve medic is visible before battle and can be inspected, but is not a movable board piece.
    // Keep its original board-space record for the detail card/range; only the rendered view is transformed to the
    // displayed boss half. The partner's units already use field coordinates and are not own prep map characters.
    prepMapChars = Array.isArray(src.prepMapChars) ? src.prepMapChars.map((u) => {
      if (!u || !Number.isInteger(u.uid) || !Number.isInteger(u.x) || !Number.isInteger(u.y)) return null;
      const p = prepXf.toDisp(u.y, u.x);
      const dir = prepXf.dirToDisp(u.dir);
      return { unit: u, display: { ...u, x: p.col, y: p.row, dir, facing: dir === 'LEFT' ? -1 : 1 } };
    }).filter(Boolean) : [];
    const mate = prepXf.kind === 'bossPrep' && src.bossMate && Array.isArray(src.bossMate.units) ? src.bossMate.units : [];
    syncReadOnlyPrepUnits([...prepMapChars.map((e) => e.display), ...mate]);
    prepPieces = list.filter((e) => e.key && views.has(e.key));
    if (dragState && !views.has(dragState.key)) { drag.reset(); endDragVisual(false); }
    holdScene(false); // the prep pieces reference their models now (a battle's hold ends here)
    return true;
  }

  /** Land a prep piece (UnitView.land, PR #416) and note it (`landings`, dev / tests); false when the view refused. */
  function landPiece(v, why) {
    if (!v || typeof v.land !== 'function' || !v.land()) return false;
    landings.push({ uid: v.uid ?? null, why, at: performance.now() });
    if (landings.length > 40) landings.shift();
    return true;
  }

  /**
   * The round start's replay (see the header; PR #416): the listed pieces of the own board land one after another in the
   * order given (deployment order, ui/gameLogic deployOrder), each turn DEPLOY_REPLAY_MS after the one before (a chain of
   * timeouts, so a busy frame never squeezes two together). A piece gone, rebuilt, not idle or already landing when its
   * turn comes is passed over (UnitView.land), and none lands while the tab is hidden (no frame shows it; the suspended
   * audio would play the sound on return). A new sequence replaces one still running; prep mode ending and destroy()
   * cancel it.
   * @param {number[]} uids
   * @param {number} [gap] ms between two pieces
   * @returns {number} how many of `uids` the board holds now — 0 outside prep mode or before setPrep built them
   */
  function replayDeploys(uids, gap = DEPLOY_REPLAY_MS) {
    if (destroyed || mode !== 'prep' || !Array.isArray(uids)) return 0;
    const step = Number.isFinite(gap) && gap >= 0 ? gap : DEPLOY_REPLAY_MS;
    const queue = [];
    for (const uid of uids) {
      const v = Number.isInteger(uid) ? views.get('p:' + uid) : null;
      if (v && !v.destroyed && typeof v.land === 'function' && !queue.some((q) => q.v === v)) queue.push({ uid, v });
    }
    if (!queue.length) return 0;
    cancelReplay();
    let i = 0;
    const turn = () => {
      replayTimer = 0;
      if (destroyed || mode !== 'prep') return;
      const { uid, v } = queue[i++];
      if (!globalThis.document?.hidden && views.get('p:' + uid) === v) landPiece(v, 'round');
      if (i < queue.length) replayTimer = setTimeout(turn, step);
    };
    replayTimer = setTimeout(turn, 0);
    return queue.length;
  }

  function cancelReplay() {
    if (replayTimer) clearTimeout(replayTimer);
    replayTimer = 0;
  }

  /**
   * The reserve medic and a boss pair's partner pieces: read-only 'm:<uid>' views. These are not movable prep pieces;
   * only the owner's prepMapChars may be picked for inspection. Rebuild when body, tile or facing changes.
   */
  function syncReadOnlyPrepUnits(units) {
    const keep = new Set();
    for (const u of units) {
      const info = u && Number.isInteger(u.uid) ? renderInfo({ ...u, id: `m:${u.uid}` }) : null;
      if (!info) continue;
      // 设置「显示其他玩家的皮肤」 (docs/SKINS.md): these are another seat's pieces (a boss pair's partner half) or this
      // player's own reserve medic, so the switch clears the skin of the ones this page does not own — the same rule
      // applyInfo applies to a battle unit, and without it the partner's pieces kept their appearance while the switch
      // was off. `skin` is part of the signature for the same reason it is in setPrep's: a view already up draws the
      // model its info named when it was built (render/units.js `_modelEntry` reads it once). Unlike that one this
      // signature is not pinned by a test, so the skin sits inside the template.
      info.skin = shownSkin(info);
      keep.add(info.id);
      const sig = `${info.defId}|${info.golden ? 1 : 0}|${info.spine || ''}|${info.skin || ''}|${info.x},${info.y}|${info.dir || ''}|${(info.items || []).join(',')}`;
      let v = views.get(info.id);
      if (v && v._sig !== sig) { dropView(info.id); v = null; }
      if (v) continue;
      v = new UnitView(ctx, { ...info, maxHp: 1 }, { prep: true });
      v._sig = sig;
      v.setWorld(info.x, info.y, heightAt(info.y, info.x));
      ofx.holdWeapon?.(v);
      ofx.prepare?.(v, true);   // [CUSTOM 2026-12-20] its effects' files ahead of the battle (ofx/battle.js prepare `warm`)
      if (info.dir && typeof v.setDir === 'function') v.setDir(info.dir);
      v._showFacing = true;
      if (v.setItems && Array.isArray(info.items) && info.items.length) {
        v._pipItems = info.items; v._pipHolder = null;   // (itemPipAt)
        v.setItems(info.items.map((it) => { const r = data.item(it); return assets.itemIcon ? assets.itemIcon(r ? { trapId: r.trapId, iconId: r.iconId } : it) : null; }), pipElite(info.items));
      }
      views.set(info.id, v);
    }
    for (const k of [...views.keys()]) if (String(k).startsWith('m:') && !keep.has(k)) dropView(k);
  }

  /**
   * A summon stack of several copies (凯瑟琳's 2 devices, user playtest #6) dropped on a board tile stays in the hand
   * and one copy — a new piece of the same token — lands there: the state already shows the move, the stack goes home.
   */
  function splitLanded(e, tile, list) {
    if (!tile || !e || e.piece?.kind !== 'token' || e.area === 'board') return false;
    return list.some((x) => x.area === 'board' && x.uid !== e.uid && x.piece?.kind === 'token' && x.piece.id === e.piece.id && x.row === tile.row && x.col === tile.col);
  }

  function adaptCanPlace(fn) {
    if (fn.length >= 3) return (piece, row, col, target) => !!fn(piece, row, col, target);
    return (piece, row, col, target) => !!fn(piece.uid, target, piece);
  }

  function enterPrepMode() {
    mode = 'prep';
    ofx.preloadBondFly?.();   // [CUSTOM 2026-11-26] the stack ball's files before the first gain (ofx/battle.js preloadBondFly)
    held.clear();
    cancelReplay();
    clearViews();
    infos.clear();
    gone.clear();
    battleMeta = null;
    interp.reset();
    fx.clear();
      ofx.clear(); pluginFx.clear(); ofxPrevT = null;
    meleePending.clear();
    consumedIds.clear();
    tiles.setBattleRect(null);
    board3d?.setBattleRect(null);
    clearHl();
  }

  // ---- enemy preview pen (render/pen.js) -----------------------------------------------------------------------

  /** Show a preview list (m.private.nextEnemies shape) in the pen; null / [] empties it. Unchanged lists are kept. */
  function setPenList(list) {
    const sig = Array.isArray(list) && list.length ? penSignature(list) : '';
    if (sig === penSig) return;
    clearPen();
    penSig = sig;
    penList = sig ? list : null;
    if (!sig) return;
    // the leader with a spawn tile stands on the boss field (setLeader), not in the pen
    const stand = leaderStand(list, (k) => data.enemy(k)?.hitArea ?? null, hitTiles);
    setLeader(stand);
    const pen = layoutPen(stand ? list.filter((e) => e !== stand.entry) : list, { stage: stageRec });
    for (const f of pen.figures) {
      const rec = data.enemy(f.enemyKey);
      const rank = rec?.rank;
      const info = {
        id: 'e:' + f.key, kind: 'enemy', side: 'enemy', defId: f.enemyKey, enemyKey: f.enemyKey, preview: true, name: rec?.name || f.enemyKey,
        tier: f.boss || rank === 'BOSS' ? 3 : f.elite || rank === 'ELITE' ? 2 : 1, golden: false,
        spine: rec?.spine || f.enemyKey, avatar: rec?.iconId || rec?.avatar || f.enemyKey,
        x: f.x, y: f.y, facing: -1, maxHp: 1, boss: !!f.boss, motion: f.fly ? 'FLY' : undefined,
      };
      const v = new UnitView(ctx, info, { prep: true, lod: 'idle' });
      v.setWorld(f.x, f.y, heightAt(f.row, f.col));
      v.fadeIn = 0;
      penViews.set(info.id, v);
      if (penHidden) hidePenView(v, true);
    }
  }

  /** Hide (or show again) the pen's figures: the prep and pen cameras show them, the battle cameras do not (see the header). */
  function setPenHidden(hidden) {
    penHidden = !!hidden;
    for (const v of penViews.values()) hidePenView(v, penHidden);
  }
  function hidePenView(v, hidden) {
    if (!v || v.destroyed) return;
    if (hidden) {
      for (const k of ['root', 'hud', 'shadow', 'facingArrow', 'blockIcon']) if (v[k]) v[k].visible = false;
    } else {
      v.culled = undefined; // viewport culling decides the visibility again — now (fresh screen geometry for hit tests)
      try { v.update(0, cam, clock); } catch { /* the next frame retries */ }
    }
  }

  function clearPen() {
    for (const v of penViews.values()) { try { v.destroy(); } catch { /* ignore */ } }
    penViews.clear();
    penSig = null;
    penList = null;
    clearLeader();
  }

  /**
   * The round's leader standing on the boss field in the Final Assault / Hidden Core prep (`stand`: prepfield.js
   * leaderStand; see the header) or none. Kept while the same leader stands on the same tile.
   */
  function setLeader(stand) {
    const key = stand ? `${stand.entry.enemyKey}@${stand.row},${stand.col}` : null;
    if ((leader ? leader.key : null) === key) return;
    clearLeader();
    if (!stand) return;
    const k = stand.entry.enemyKey;
    const rec = data.enemy(k);
    // not a prep view: a boss shows its HP bar (full: the round has not begun)
    const v = new UnitView(ctx, {
      id: 'leader:' + k, kind: 'enemy', side: 'enemy', defId: k, enemyKey: k, preview: true, name: rec?.name || k, tier: 3, golden: false,
      spine: rec?.spine || k, avatar: rec?.iconId || rec?.avatar || k, x: stand.col, y: stand.row, facing: -1, maxHp: 1, boss: true,
    });
    v.setWorld(stand.col, stand.row, heightAt(stand.row, stand.col));
    v.fadeIn = 0;
    leader = { key, view: v, stand, area: rec?.hitArea ?? null };
    faceLeader();
    if (leaderHidden) hidePenView(v, true);
    syncLeaderHits();
  }
  /** The leader faces the player's half of the boss field (left half → left) [ASSUMED look]. */
  function faceLeader() { if (leader) leader.view.visFacing = prepXf.side === 'R' ? 1 : -1; }
  function clearLeader() {
    if (!leader) return;
    try { leader.view.destroy(); } catch { /* ignore */ }
    leader = null;
    syncLeaderHits();
  }
  function setLeaderHidden(hidden) {
    leaderHidden = !!hidden;
    if (leader) hidePenView(leader.view, leaderHidden);
    syncLeaderHits();
  }
  /** The leader's hit tiles in red while an operator's range preview shows in the boss-field prep (LEADER_HIT_STYLE). */
  function syncLeaderHits() {
    if (!tiles) return;
    const on = !!leader && !leaderHidden && mode === 'prep' && prepXf.kind === 'bossPrep' && [...hlReq.keys()].some((g) => RANGE_GROUPS.has(g));
    if (on) tiles.setHighlights(leader.stand.tiles, LEADER_HIT_STYLE, LEADER_HIT_STYLE.group, { stripes: true });
    else tiles.clearHighlights(LEADER_HIT_STYLE.group);
  }
  /** The leader under a canvas point (its drawn body or hit area, like a battle enemy), or null. */
  function leaderAt(x, y) {
    if (!leader || leaderHidden) return null;
    const u = pickUnitOf(leader.view, true, leader.area);
    return u && pickBattle([u], groundTile(x, y), x, y) ? leader.view : null;
  }

  /**
   * The pen enemy under a canvas point (render/pick.js; ≤ 3 idle per pen tile).
   * [CUSTOM 2026-11-26] (owner: "when I view enemies upcoming, sometimes the banner not opening?") picked like a battle
   * enemy — within ENEMY_REACH of its feet or of its drawn body — not by the tile under the finger only: a figure is
   * drawn over the tile behind it (≈ 1 tile tall in the pen camera), so a tap on its body or head found that tile —
   * usually an empty pen tile or the unused row 16 — and opened nothing (the owner's recording 21615: only taps at the
   * feet opened the card). Elites / bosses before normal enemies (pickPriority).
   * [CUSTOM 2026-11-27] (owner: "enemy tap hitbox is a little bit bigger than their drawings … Decrease to 1x") now only
   * inside its drawn model's screen box (UnitView.drawnBox via pickUnitOf; render/pick.js header) — still its whole body.
   */
  function penUnitAt(x, y) {
    if (penHidden) return null;
    const units = [];
    for (const v of penViews.values()) {
      const u = pickUnitOf(v, true, null, pickPriority(v.info, data.enemy(v.info?.defId)?.rank));
      if (u) units.push(u);
    }
    const hit = pickBattle(units, groundTile(x, y), x, y);
    return hit ? hit.ref : null;
  }

  function emitPenClick(v, e) {
    const info = { ...v.info };
    emit('pieceClick', { enemyKey: info.enemyKey, preview: true, unit: info, unitId: null, uid: null, button: e.button, detail: e.button === 2, clientX: e.clientX, clientY: e.clientY });
  }

  // ---- drag & pointer ----------------------------------------------------------------------------------------

  /** The display tile under a canvas point (raised tops first) and the point on its top (world x, y), or null. */
  function groundTile(x, y) {
    const t = pickTile(cam, x, y, heightAt, tiles.levels);
    return t ? { row: t.row, col: t.col, x: t.x, y: t.y } : null;
  }

  /** The prep piece under a canvas point: the one on the tile under it (render/pick.js; board, bench and temp rows). */
  function pieceAt(x, y) {
    if (mode !== 'prep') return null;
    const units = [];
    for (const e of prepPieces) {
      // ([CUSTOM 2026-11-26] tap priority: an operator before a summon before an item sharing the tile — pickPriority)
      const u = pickUnitOf(views.get(e.key), false, null, pickPriority({ kind: e.piece?.kind === 'chess' ? 'op' : e.piece?.kind, side: 'ally' }));
      if (u) { u.entry = e; units.push(u); }
    }
    const best = pickOnTile(units, groundTile(x, y))?.entry;
    if (!best) return null;
    return { uid: best.uid, kind: best.piece.kind, id: best.piece.id, area: best.area, idx: best.idx, row: best.row, col: best.col, piece: best.piece, draggable: true };
  }

  /** The owner's read-only preparation map character under a canvas point (never a drag target): the one on its tile. */
  function mapCharAt(x, y) {
    if (mode !== 'prep') return null;
    const units = [];
    for (const e of prepMapChars) {
      const u = pickUnitOf(views.get(`m:${e.unit.uid}`));
      if (u) { u.unit = e.unit; units.push(u); }
    }
    return pickOnTile(units, groundTile(x, y))?.unit || null;
  }

  const drag = createDragController({
    hitPiece: (x, y) => pieceAt(x, y),
    pickTile: (x, y) => pickBoardTile(x, y),
    isOverCanvas: (cx, cy) => {
      try { const el = document.elementFromPoint(cx, cy); return !el || el === canvas; } catch { return true; }
    },
    emit: (name, payload) => onDragEvent(name, payload),
  });

  function publicPiece(p) {
    if (!p) return p;
    return { ...p.piece, area: p.area, idx: p.idx, row: p.row, col: p.col };
  }

  function onDragEvent(name, payload) {
    const out = payload && payload.piece ? { ...payload, piece: publicPiece(payload.piece) } : payload;
    switch (name) {
      case 'pieceDragStart': startDragVisual(payload); break;
      case 'pieceDragMove': moveDragVisual(payload); return; // internal
      case 'pieceDrop': dropDragVisual(payload); break;
      case 'pieceDragEnd': if (!payload.dropped) endDragVisual(true); else clearHl('dragTarget'); break;
      case 'pieceHover': {
        for (const e of prepPieces) { const v = views.get(e.key); if (v) v.setHover(e.uid === payload.uid); }
        break;
      }
      default: break;
    }
    emit(name, out);
  }

  /** Group key of a highlight request (render/tiles.js setHighlights rule). */
  function hlKey(style, group) {
    return group || (typeof style === 'object' && style ? style.group : null) || (typeof style === 'string' ? style : 'custom');
  }
  /**
   * Draw a BOARD-space highlight group: range previews never light the bench / temp pads (rows 7–8: no battle
   * happens there), the prep field transform maps the tiles onto the boss field in the Final Assault prep, and the 2D
   * board stripes range previews under the units (the 3D board gets them from the direction wheel's layer).
   */
  function drawHighlight(list, style, group) {
    const key = hlKey(style, group);
    const range = RANGE_GROUPS.has(key) || style === 'range';
    let t = tilesToDisp(IDENTITY, list);
    // [CUSTOM] (owner's reports 2026-11-07 / 2026-11-09) the game lights every map tile of the range
    // (Character.attackRangeTiles, a List<Tile> of the map) — in prep the bench row below the board too
    if (mode === 'prep' && prepXf !== IDENTITY) t = tilesToDisp(prepXf, t);
    // [CUSTOM] (owner's report 2026-11-08) striped on both boards: the 3D one draws its stripes in its scene
    tiles.setHighlights(t, style, key, { stripes: range && key !== 'rangeStand' });
  }
  function clearHl(group) {
    if (group) hlReq.delete(group); else hlReq.clear();
    tiles.clearHighlights(group);
    syncLeaderHits();
  }

  function legalTiles(piece) {
    const fn = canPlaceFn ? adaptCanPlace(canPlaceFn) : null;
    if (!fn) return [];
    const out = [];
    const F = GEO.FIELD;
    for (let r = F.r0; r <= F.r1; r++) for (let c = F.c0; c <= F.c1; c++) {
      try { if (fn(piece, r, c, { area: 'board', row: r, col: c })) out.push([r, c]); } catch { /* illegal */ }
    }
    for (let i = 0; i < GEO.HAND_SIZE; i++) {
      try { if (fn(piece, GEO.HAND_ROW, i, { area: 'hand', idx: i })) out.push([GEO.HAND_ROW, i]); } catch { /* illegal */ }
    }
    return out;
  }

  function startDragVisual(p) {
    const key = 'p:' + p.uid;
    const v = views.get(key);
    if (!v) return;
    dragState = { uid: p.uid, key, view: v, from: p.from, home: v._home || { x: v.x, y: v.y, z: v.z } };
    v.lift = 0.3;
    v._tween = null;
    const t = pieceTile(p.piece);
    if (t) drawHighlight([[t.row, t.col]], 'hover', 'dragFrom');
    drawHighlight(legalTiles(p.piece), 'legal', 'legal');
  }

  function moveDragVisual(p) {
    if (!dragState) return;
    const v = dragState.view;
    const item = v instanceof ItemView;
    // a unit over a legal drop target — the tile under the pointer, on the board or the bench (render/drag.js
    // dragStandTile) — stands on it, lifted, as in the official deploy drag (the owner's recording of 2026-10-09): the
    // world point the drop tween goes to (boardWorld, the prep field transform applied), set at once, no tween
    const stand = item ? null : dragStandTile(p);
    if (stand) {
      const w = boardWorld(stand.row, stand.col, stand.bench);
      v.x = w.x; v.y = w.y; v.z = w.z;
    } else {
      // otherwise held under the pointer (the player still sees what they carry): a unit with its drawn (lifted) feet
      // DRAG_HOLD_TILES of its own px per tile below it (the scale at the pointer's ground, refined once at the feet), an
      // item plate centred on it
      const g = cam.unproject(p.x, p.y, 0);
      const hold = item ? 0 : DRAG_HOLD_TILES;
      const s0 = g ? cam.scaleAt(g.x, g.y, 0) : cam.scale;
      const t = pickTile(cam, p.x, p.y + hold * s0, heightAt, tiles.levels);
      const z = t ? heightAt(t.row, t.col) : 0;
      const up = item ? z : z + (v.lift || 0) + (v.hover || 0);
      let w = cam.unproject(p.x, p.y + hold * s0, up);
      if (w && hold) w = cam.unproject(p.x, p.y + hold * cam.scaleAt(w.x, w.y, up), up) || w;
      if (w) {
        v.x = Math.max(-1, Math.min(21, w.x));
        v.y = Math.max(-1, Math.min(19, w.y));
        v.z = z;
      }
    }
    // the drop target (p.target, highlighted) is the tile under the pointer
    if (p.target && p.target.area !== 'temp') {
      const r = p.target.area === 'board' ? p.target.row : GEO.HAND_ROW;
      const c = p.target.area === 'board' ? p.target.col : p.target.idx;
      drawHighlight([[r, c]], p.legal ? 'target' : 'illegal', 'dragTarget');
    } else clearHl('dragTarget');
  }

  function dropDragVisual(p) {
    if (!dragState) return;
    const v = dragState.view;
    const t = p.target;
    if (t && (t.area === 'board' || t.area === 'hand')) {
      const row = t.area === 'board' ? t.row : GEO.HAND_ROW, col = t.area === 'board' ? t.col : t.idx;
      const w = boardWorld(row, col, t.area === 'hand');
      v._tween = { fx: v.x, fy: v.y, fz: v.z, tx: w.x, ty: w.y, tz: w.z, t: 0 };
      pending.set(dragState.key, { t: performance.now(), view: v, board: t.area === 'board' ? { row, col } : null });
    } else {
      const h = dragState.home;
      v._tween = { fx: v.x, fy: v.y, fz: v.z, tx: h.x, ty: h.y, tz: h.z, t: 0 };
    }
    v.lift = 0;
    clearHl('dragFrom'); clearHl('dragTarget'); clearHl('legal');
    dragState = null;
  }

  function endDragVisual(cancelled) {
    if (dragState) {
      const v = dragState.view;
      const h = dragState.home;
      if (cancelled && v && !v.destroyed) v._tween = { fx: v.x, fy: v.y, fz: v.z, tx: h.x, ty: h.y, tz: h.z, t: 0 };
      if (v) v.lift = 0;
    }
    dragState = null;
    clearHl('dragFrom'); clearHl('dragTarget'); clearHl('legal');
  }

  /**
   * [CUSTOM 2026-11-22] The bond bar's point on the map (ofx/battle.js bondFly, BOND_FLY_FX): the game's BoundBarAnchor —
   * the screen's centre column, BOND_ANCHOR_UP of the screen height above its middle — brought down to the ground
   * (AutoChessUIPlugin.HookPredefinedUILocation → ScreenPointToWorldPositionAtMapHeight). [ASSUMED] the UI scales with
   * the screen height (on a 16:9 screen width and height agree).
   */
  /** [CUSTOM 2026-11-25] The canvas's page box (getBoundingClientRect), kept until a resize / scroll drops it (rectCache). */
  let rectCache = null;
  function canvasRect() {
    if (!rectCache) { const r = canvas.getBoundingClientRect(); rectCache = { left: r.left, top: r.top, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; }
    return rectCache;
  }

  function bondAnchorBoard() {
    if (destroyed || typeof window === 'undefined') return null;
    const r = canvasRect();
    const w = cam.unproject(window.innerWidth / 2 - r.left, window.innerHeight * (0.5 - BOND_ANCHOR_UP) - r.top, 0);
    return w && Number.isFinite(w.x) && Number.isFinite(w.y) ? { x: w.x, y: w.y, z: 0 } : null;
  }

  function canvasPoint(e) {
    const r = canvasRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function evPayload(e) {
    const p = canvasPoint(e);
    return { pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary, button: e.button, x: p.x, y: p.y, clientX: e.clientX, clientY: e.clientY };
  }

  /**
   * The battle unit under a canvas point (render/pick.js pickBattle): an ally (operator, summon) on the tile under it — the
   * game's Tile.GetCharacter —, an enemy within ENEMY_REACH of the pointer's ground point or of its drawn body [CUSTOM: the
   * game taps no enemy]; nothing → the tile (emitTileClick).
   * [CUSTOM 2026-11-26] (owner: "make tap banner hitbox priority operator, token, enemies (by rank like boss leader normal
   * that kind of thing), tile") of everything the press reaches, the highest class wins (render/pick.js pickPriority):
   * operator > summon > item > boss > elite > normal enemy; distance only decides within a class.
   * [CUSTOM 2026-11-27] (owner: "enemy tap hitbox is a little bit bigger than their drawings … Decrease to 1x") an enemy
   * (a huge boss too) only inside its drawn model's screen box (UnitView.drawnBox), no ENEMY_REACH around it.
   */
  function battleUnitAt(x, y) {
    const units = [];
    for (const v of views.values()) {
      if (!v.info || v.info.kind === 'device') continue;
      const enemy = v.info.side !== 'ally';
      const rec = enemy ? data.enemy(v.info.defId) : null;
      const prio = enemy ? pickPriority({ kind: 'enemy', side: 'enemy', boss: v.info.boss, elite: v.info.elite }, rec?.rank) : pickPriority(v.info);
      // a huge boss: its hit area (data/enemies.json `hitArea`, the sim's hit rectangle) is pickable too
      // ([CUSTOM 2026-12-01] the point: a unit far from it is not measured — render/app/pick.js pickUnitOf `pt`)
      const u = pickUnitOf(v, enemy, enemy ? rec?.hitArea ?? null : null, prio, { x, y });
      if (u) units.push(u);
    }
    const hit = pickBattle(units, groundTile(x, y), x, y);
    return hit ? hit.ref : null;
  }

  /**
   * The ground itself was tapped: nothing stands there, so the TILE explains itself — a special terrain tile (活性源石,
   * 沼泽, 排气格栅, 深水区, 红/蓝门, 传送) opens its own card (GitHub issue #184; screens/game.js `tileClick` →
   * gameLogic.terrainInfo, which says nothing about an ordinary floor / road / wall tile).
   * The tile is picked as a BOARD tile (`pickBoardTile`, i.e. through `prepXf.toBoard`): on a Final Assault / Hidden Core
   * PREP the board draws the boss field's own rows (stage 2–5 as board 9–12), and the screen maps board → stage once more
   * with `gameLogic.fieldTile` — reporting the DRAWN tile here would be converted twice and explain the wrong tile
   * (review on #185).
   */
  function emitTileClick(ev, e) {
    // [CUSTOM] (owner's report 2026-11-20) a tile outside the lit field (a lone helper's 联防: the other half hidden) is
    // not part of what is shown: tapping where it would be opens nothing
    // [CUSTOM 2026-11-20] (owner: "When I click on a part of the map that's supposed to be hidden, the tiles banner still pops
    // up") in every view: the prep board too (a tap in the water past the own field found the hidden half's tiles)
    // (the game's Map.GetTileByScreenPos: the raised top where the ray meets a raised tile's top, else the ground — never a
    // raised tile's side)
    const battle = mode === 'battle';
    const d = pickTile(cam, ev.x, ev.y, heightAt, tiles.levels);
    const F = d ? (battle ? tiles.focus : null) || camRect() : null;
    // [CUSTOM 2026-11-26] (owner: "the tile that has wind coming out of it … should be able to be clicked on and have a banner
    // popup") a drawn blower stands on the separator row just outside the lit field (act2 m01's row 13): its tile answers
    const blower = !!d && tiles.blowers.some((b) => b.row === d.row && b.col === d.col && b.visible !== false);
    if (F && !blower && !(d.row >= F.r0 && d.row <= F.r1 && d.col >= F.c0 && d.col <= F.c1)) return;
    const t = battle ? d : pickBoardTile(ev.x, ev.y);
    if (!t || !(t.row >= 0) || !(t.col >= 0)) return;    // outside the board this field draws
    emit('tileClick', { row: t.row, col: t.col, button: e.button, clientX: e.clientX, clientY: e.clientY });
  }

  /**
   * [CUSTOM 2026-11-26] (owner: "make that bigger and able to click on the items equipped and bring up … item banner") the
   * equipped-item pip under a canvas point (units.js itemPipAt — [CUSTOM 2026-11-27] the slot row under the operator's
   * feet, prep surfaces only): 'itemClick' { itemId, itemUid, holderUid } — `holderUid` the own piece wearing it, null on
   * a scouted board.
   */
  // [CUSTOM 2026-11-26] (owner: "For items equipped by operator, make them non tappable. When the operator is tapped, that's
  // when the item is tappable") only the selected operator's slot row answers (UnitView.itemPipAt / slotAt, the focus
  // view.setItemFocus gives): an unselected operator's plates let the press through to the operator under them. Its row
  // also holds the skill-range toggle (slot 3: 'skillRangeClick') and empty item slots (the press stops there). The
  // itemClick payload carries that focus, so the item banner it opens keeps the wearer's row live (screens/game.js).
  // [CUSTOM 2026-11-27] split into focusSlotAt (the hit test, also view.itemSlotAtClient: the screen's field-press
  // listener keeps the selection for a press on this row, as for the underframe's own buttons) and the emitter
  function focusSlotAt(x, y) {
    if (!itemFocus) return null;
    for (const v of views.values()) {
      if (!v || typeof v.itemPipAt !== 'function' || !v._itemFocus) continue;
      const i = v._pipItems?.length ? v.itemPipAt(x, y) : -1;
      if (i >= 0) {
        const it = v._pipItems[i];
        const itemId = typeof it === 'string' ? it : it?.id;
        if (itemId) return { kind: 'item', v, it, itemId };
      }
      const slot = typeof v.slotAt === 'function' ? v.slotAt(x, y) : null;
      if (slot) return { kind: slot, v };
    }
    return null;
  }
  function emitItemPip(ev, e) {
    const hit = focusSlotAt(ev.x, ev.y);
    if (!hit) return false;
    if (hit.kind === 'item') {
      const { it, v } = hit;
      emit('itemClick', { itemId: hit.itemId, itemUid: Number.isInteger(it?.uid) ? it.uid : null, holderUid: Number.isInteger(v._pipHolder) ? v._pipHolder : null,
        focus: { ...itemFocus }, button: e.button, clientX: e.clientX, clientY: e.clientY });
    } else if (hit.kind === 'srange') emit('skillRangeClick', { focus: { ...itemFocus }, button: e.button, clientX: e.clientX, clientY: e.clientY });
    return true;   // ('empty': an empty item slot's frame — the press stops there)
  }

  /** [CUSTOM 2026-11-26] Is the view under `key` the operator view.setItemFocus named? (own piece 'p:<uid>', read-only map
   * character 'm:<uid>', battle / teammate unit by its id) */
  function isItemFocus(key, f = itemFocus) {
    if (!f) return false;
    if (f.unitId != null) return key === f.unitId;
    return key === (f.mapChar ? 'm:' : 'p:') + f.uid;
  }

  // [CUSTOM 2026-11-27] (owner: "Sometimes when I drag an operator, it does a little stutter and rejects the drag … still
  // happens [with palm rejection off]") the selected operator's item slots / skill-range button lie on its own tile, round
  // its feet (SLOT_ROW) — where a drag of it starts. A press there was taken by the slot at once (an item card opening and
  // the side camera turning: the stutter) and the drag never began. Now a press on a slot over a piece the drag controller
  // takes is held back: moved past the drag threshold it is the piece's drag; released without moving it is the slot's
  // tap (pendingPip). A slot with no piece of ours under it (a read-only unit) still answers at once.
  let pendingPip = null;   // { pointerId, ev, e } — a slot press waiting to see whether it becomes a drag
  const onPointerDown = (e) => {
    if (destroyed) return;
    const ev = evPayload(e);
    pendingPip = null;
    if (mode !== 'battle' && focusSlotAt(ev.x, ev.y) && drag.pointerDown(ev)) {
      pendingPip = { pointerId: e.pointerId, ev, e: { button: e.button, clientX: e.clientX, clientY: e.clientY } };
      try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      return;
    }
    if (emitItemPip(ev, e)) return;
    if (mode === 'battle') {
      const v = battleUnitAt(ev.x, ev.y);
      if (v) {
        const info = infos.get(v.id) || v.info;
        const payload = { unitId: v.id, uid: info?.uid ?? null, unit: info, button: e.button, detail: e.button === 2, clientX: e.clientX, clientY: e.clientY };
        emit('pieceClick', payload);
        if (e.button === 2) emit('pieceDetail', payload);
        return;
      }
      const pv = penViews.size ? penUnitAt(ev.x, ev.y) : null;
      if (pv) emitPenClick(pv, e);
      else emitTileClick(ev, e);
      return;
    }
    if (drag.pointerDown(ev)) { try { canvas.setPointerCapture(e.pointerId); } catch { /* ignore */ } return; }
    const mapChar = mapCharAt(ev.x, ev.y);
    if (mapChar) {
      emit('pieceClick', { unit: mapChar, unitId: null, uid: mapChar.uid, prepMapChar: true,
        button: e.button, detail: e.button === 2, clientX: e.clientX, clientY: e.clientY });
      return;
    }
    if (mode === 'prep') { const lv = leaderAt(ev.x, ev.y); if (lv) { emitPenClick(lv, e); return; } }
    if (penViews.size && mode === 'prep') {
      const pv = penUnitAt(ev.x, ev.y);
      if (pv) { emitPenClick(pv, e); return; }
    }
    emitTileClick(ev, e);
  };
  const onPointerMove = (e) => {
    if (destroyed) return;
    const ev = evPayload(e);
    if (mode === 'battle') {
      if (e.pointerType === 'touch') return;
      const v = battleUnitAt(ev.x, ev.y);
      if (v !== hoverUnit) {
        hoverUnit = v;
        const info = v ? infos.get(v.id) || v.info : null;
        emit('pieceHover', v ? { unitId: v.id, uid: info?.uid ?? null, unit: info, clientX: e.clientX, clientY: e.clientY } : { uid: null, unitId: null });
      }
      return;
    }
    drag.pointerMove(ev);
  };
  const onPointerUp = (e) => {
    const pip = pendingPip && pendingPip.pointerId === e.pointerId ? pendingPip : null;
    pendingPip = null;
    if (!destroyed && mode !== 'battle') {
      // a slot press that never became a drag: the slot's tap, not the piece's click (a long press already showed the card)
      if (pip && !drag.dragging) { const tap = drag.pressed; drag.reset(); if (tap) emitItemPip(pip.ev, pip.e); }
      else drag.pointerUp(evPayload(e));
    } else if (!destroyed) drag.pointerCancel(evPayload(e));   // [CUSTOM 2026-12-02] a prep press lifted in battle: let go of it (drag.js pointerDown)
    try { canvas.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
  };
  const onPointerCancel = (e) => { pendingPip = null; if (!destroyed) drag.pointerCancel(evPayload(e)); };
  const onPointerLeave = (e) => { if (!destroyed && !drag.dragging) drag.pointerLeave(evPayload(e)); if (hoverUnit) { hoverUnit = null; emit('pieceHover', { uid: null, unitId: null }); } };
  const onContext = (e) => e.preventDefault();
  // A finger is handled through the pointer events above only. The compatibility mouse events + click of a tap come
  // after touchend, hit-tested at the finger again — where the tap may just have opened DOM UI: a tap on a unit's tile
  // selects it and its underframe opens over the tile (clamped under the top bar on a phone), and the click pressed
  // 撤退 / 出售 (user playtest #4 item 1 on a phone). Cancelling touchend drops them.
  const onTouchEnd = (e) => { if (e.cancelable) e.preventDefault(); };
  // The canvas is a click target too (a no-op listener). The browser's touch adjustment moves a tap onto a nearby
  // element that responds to clicks (click / mousedown listeners, buttons, links; pointer listeners do not count) when the
  // finger's contact area reaches one, so a tap on the back row right under the bond strip's discs (row 12 at 844×390 once
  // the 收起 toggle of PR #149 moved the discs one button to the right) opened the bond popup instead of selecting the
  // unit. As a click target that holds the finger's point the canvas wins: a tap on the board stays on the tile under it.
  const onTapTarget = () => {};
  const removeInput = () => {
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerCancel);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    canvas.removeEventListener('contextmenu', onContext);
    canvas.removeEventListener('touchend', onTouchEnd);
    canvas.removeEventListener('click', onTapTarget);
  };
  setupCleanup.push(removeInput);
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('contextmenu', onContext);
  canvas.addEventListener('touchend', onTouchEnd, { passive: false });
  canvas.addEventListener('click', onTapTarget);

  // ---- battle ---------------------------------------------------------------------------------------------

  /**
   * Battle mode holds the Spine cache (assets.js `spine.hold()`, its memory policy): the battle's views are built in
   * animation frames, which a hidden tab does not run — a battle that began in a background tab referenced no skeleton, and
   * the quiet budget emptied the cache ≈ 18 s later, so back in the tab every unit was an avatar diamond until its model
   * downloaded again (public issue #8 item 5). Released once the prep pieces reference their models (setPrep) and on
   * destroy; the idle budget still applies meanwhile.
   */
  function holdScene(on) {
    if (on) { if (!sceneHold && typeof assets.spine?.hold === 'function') sceneHold = assets.spine.hold(); return; }
    const release = sceneHold;
    sceneHold = null;
    if (release) { try { release(); } catch { /* ignore */ } }
  }

  function enterBattle(meta) {
    if (destroyed || !meta || typeof meta !== 'object') return false;
    holdScene(true); // before the prep views go: the cache is never "quiet" across the switch
    presentation.reset();
    ofx.preloadColdWind?.();   // [CUSTOM] 谢拉格's storm comes once a battle: its files ahead
    ofx.preloadBondFly?.();    // [CUSTOM 2026-11-26] the stack ball (a battle 'layer' with its tile) — no late first ball
    drag.reset();
    endDragVisual(false);
    cancelReplay();  // the round start's replay is a prep-board thing: none of it reaches a battle (or a scouted board)
    clearViews();
    if (prepPieces.length) promoBase = prepPieces;
    prepPieces = [];
    prepMapChars = [];
    infos.clear();
    gone.clear();
    interp.reset();
    fx.clear();
      ofx.clear(); pluginFx.clear(); ofxPrevT = null;
    meleePending.clear();
    consumedIds.clear();
    clearHl();
    renderT0Battle = null;
    mode = 'battle';
    const rect = meta.rect ? normRect(meta.rect) : (meta.kind === 'boss' || meta.kind === 'hidden' ? { ...GEO.BOSS_RECT } : meta.kind === 'unite' ? { ...GEO.UNITE_RECT } : { ...GEO.NORMAL_RECT });
    // prep: true = a read-only scouting board (a teammate's lineup during prep): prep-style pieces, no bars
    battleMeta = { fieldId: meta.fieldId ?? null, kind: meta.kind || 'normal', rect, stageId: meta.stageId ?? null, prep: meta.prep === true };
    // a scouted teammate's board shows THEIR pen (m.field nextEnemies; without it the shared wave composition of the
    // own preview, bounties excluded); a real battle empties the pen (the enemies are about to spawn)
    if (battleMeta.prep) setPenList(Array.isArray(meta.nextEnemies) ? meta.nextEnemies : (ownPen || []).filter((x) => x && x.source !== 'bounty' && x.source !== 'effect'));
    else setPenList(null);
    if (meta.stageId && (!stageRec || stageRec.id !== meta.stageId)) {
      const st = data.stage(meta.stageId);
      if (st) setStage(st);
    }
    tiles.setBattleRect(rect);
    board3d?.setBattleRect(rect);
    for (const u of Array.isArray(meta.units) ? meta.units : []) applyInfo(u);
    return true;
  }

  /**
   * The appearance a view of this unit draws (docs/SKINS.md), from a given preference.
   *
   * 设置「显示其他玩家的皮肤」 (off = this client draws every other player's piece on the operator's own model): a unit
   * another seat owns loses its skin — `ownerId` is on every UnitInfo, and a unit of no owner (a stage device, an
   * enemy) has none to lose. The asymmetry is deliberate: what you draw is your choice, what others draw is theirs, so
   * turning it off hides THEIR appearance from YOU and never changes what they see.
   */
  const skinOf = (info, myId, otherSkins) => {
    // Keep the received choice intact across settings changes. A running battle's metadata may predate room.skins;
    // [ASSUMED] the latest public choice wins for operator bodies (including stand-ins / DIY), purely in this view.
    let skin = info.sourceSkin === undefined ? info.skin : info.sourceSkin;
    if (info.kind === 'op' && playerSkins.has(info.ownerId)) {
      skin = playerSkins.get(info.ownerId)[info.diy?.charId || info.spine] || null;
    } else if (info.kind === 'token' && info.skinOf && playerSkins.has(info.ownerId)) {
      // ([CUSTOM 2026-11-28] a summon follows its summoner's outfit — the owner's latest public choice for that operator)
      skin = playerSkins.get(info.ownerId)[info.skinOf] || null;
    }
    if (!skin) return null;
    if (info.ownerId == null || !myId || info.ownerId === myId) return skin;
    return otherSkins ? skin : null;
  };
  const playerSkins = new Map();
  let skinSelectionKey = null;
  const shownSkin = (info) => skinOf(info, ctx.myPlayerId, settings.otherSkins);

  /**
   * Register a battle unit's info (a 'spawn' event, `m.field` / fieldMeta units) and keep its view honest: a changed
   * appearance (the owner switched skin mid-match, or the preference above was toggled) drops the view, so the next
   * battleView builds it on the model the info now names — the skin is part of a view's model, its picture and its
   * Front/Back pair, none of which changes under a view that is already up (render/units.js `_wantsBack` /
   * `_pictureUrl` read `info` once per view).
   */
  function applyInfo(u) {
    const info = renderInfo(u);
    if (!info) return null;
    info.sourceSkin = u.sourceSkin === undefined ? info.skin : u.sourceSkin;
    const skin = shownSkin(info);
    const prev = infos.get(info.id);
    if (prev && prev.skin !== skin) dropView(info.id);
    info.skin = skin;
    infos.set(info.id, info);
    return info;
  }

  /** The player whose pieces are this page's own (docs/SKINS.md): late (the view may be built before `welcome`). */
  function setMe(playerId) {
    const id = typeof playerId === 'string' && playerId ? playerId : null;
    if (ctx.myPlayerId === id) return;
    ctx.myPlayerId = id;
    refreshSkins();
  }

  /** Apply public choices to existing and future units without changing the battle or restarting its playback. */
  function setSkins(players) {
    const key = JSON.stringify((players || []).map((p) => [p.playerId, p.skins || {}]));
    if (key === skinSelectionKey) return;
    skinSelectionKey = key;
    playerSkins.clear();
    for (const p of players || []) if (p?.playerId) playerSkins.set(p.playerId, p.skins || {});
    refreshSkins();
  }

  function refreshSkins() {
    for (const [id, info] of infos) {
      const next = shownSkin(info);
      if (next !== info.skin) { dropView(id); info.skin = next; }
    }
    // Boss partners use read-only prep views rather than infos. Reapply their signatures immediately too.
    if (mode === 'prep' && lastPrep) setPrep(lastPrep.ps, lastPrep.o);
  }

  /** [CUSTOM 2026-11-26] (owner: "Give a discernable look to elite equipment") per equipped item (an { id } piece or an
   *  item id), whether it is an elite (进阶) one: UnitView.setItems draws its pip with the elite marks */
  function pipElite(items) {
    return Array.isArray(items) ? items.map((it) => !!(it?.golden || data.item(typeof it === 'string' ? it : it?.id)?.isGolden)) : [];
  }
  // a hand item on a scouted prep board (UnitInfo kind 'item'): the plate's icon and colour resolve client-side,
  // exactly like the own prep bench (pieceInfo)
  function scoutItemInfo(info) {
    const rec = data.item(info.defId);
    const tier = rec?.tier || info.tier || 1;
    return { ...info,
      icon: assets.itemIcon ? assets.itemIcon(rec ? { trapId: rec.trapId, iconId: rec.iconId } : info.defId) : null,
      golden: !!(info.golden || rec?.isGolden),   // [CUSTOM 2026-11-26] elite marks (ItemView)
      color: (info.golden || rec?.isGolden) ? ELITE_ITEM_COLOR : TIER_COLORS[tier] || TIER_COLORS[1] };
  }

  function battleView(id) {
    let v = views.get(id);
    if (v) return v;
    const info = infos.get(id);
    if (!info || gone.has(id)) return null;
    v = info.kind === 'device' ? new DeviceView(ctx, info)
      : info.kind === 'item' ? new ItemView(ctx, scoutItemInfo(info))
      : new UnitView(ctx, info, { prep: !!battleMeta?.prep && info.side === 'ally' });
    // a teammate's operator shows its equipped items like the own prep bench does (item pips; user playtest #2:
    // at the unit, not only in the detail card) — prep surfaces only, the battle HUD stays as it is
    if (v.setItems && battleMeta?.prep && Array.isArray(info.items) && info.items.length) {
      v._pipItems = info.items; v._pipHolder = null;   // (itemPipAt)
      v.setItems(info.items.map((it) => { const r = data.item(it); return assets.itemIcon ? assets.itemIcon(r ? { trapId: r.trapId, iconId: r.iconId } : it) : null; }), pipElite(info.items));
    }
    v.setWorld(info.x, info.y, 0);
    v._seen = false;
    v._born = performance.now();
    views.set(id, v);
    if (info.side === 'ally' && (info.kind === 'op' || info.kind === 'token')) ofx.prepare(v);   // [CUSTOM] load its official effects (a summon's too)
    else if (info.side === 'enemy') ofx.prepare(v);   // [CUSTOM] (user request 2026-10-23) an enemy's (tools/ofx/enemies.py)
    return v;
  }

  function pushSnapshot(snap) {
    if (destroyed || mode !== 'battle') return false;
    if (battleMeta?.fieldId && snap && snap.fieldId && snap.fieldId !== battleMeta.fieldId) return false;
    return interp.push(snap, performance.now() / 1000);
  }

  function pushEvents(ev) {
    if (destroyed || mode !== 'battle') return 0;
    let list = ev, t;
    if (ev && !Array.isArray(ev) && typeof ev === 'object') {
      if (battleMeta?.fieldId && ev.fieldId && ev.fieldId !== battleMeta.fieldId) return 0;
      list = ev.ev; t = frameTime(ev);
    }
    if (!Array.isArray(list)) return 0;
    // spawn infos are needed as soon as possible (a snapshot may reference the unit first); a placeholder view made
    // for a snapshot unit nobody announced is rebuilt with the real info
    for (const e of list) {
      if (!Array.isArray(e) || e[0] !== 'spawn') continue;
      const info = applyInfo(e[1]);
      if (info && views.get(info.id)?._unknown) dropView(info.id);
    }
    return interp.pushEvents(attackRateEvents(list), performance.now() / 1000, t);
  }

  // attack wind-ups: an 'atk' still queued in the buffer starts its Spine clip early enough for the strike frame to
  // land when the event is rendered (app/windup.js; [CUSTOM] the official cast effects start with the clip through
  // render/ofx's 'swing' instead of upstream's vfx castStart)
  // [CUSTOM] a melee 'atk' (kind 'none') of a unit with a ranged attack too winds up on its melee clip (拉普兰德's Combat)
  // (UnitView.windUp plays `meleeClip` for a kind-'none' attack)
  const meleeWind = (v, e) => {
    if (!v.actor) return;
    // ([CUSTOM 2026-12-21] a ranged 'atk' of such a unit: its mode's shooting clip — ofx shotAnim, UnitView `shotClip`)
    if (e[3] !== 'none') { v.shotClip = ofx.shotAnim?.(v) || null; return; }
    v.meleeClip = ofx.meleeAnim?.(v) || ENEMY_MELEE_CLIPS[v.info?.defId] || null;
  };
  const lookahead = createWindUpLookahead({ views, woundUp, castStart: () => {}, prepare: meleeWind });
  function windUpAttacks(renderT) { lookahead.run(interp, renderT); }

  const EVS = [];
  /** State events handed out more than 1.5 game s late (a stall, a hidden tab, a field entered late) → how late. */
  const LATE = new Map();
  /** [CUSTOM] fn(events) given each batch the board plays, as it plays it (setEventSink): the battle sounds. */
  let eventSink = null;
  function processEvents(renderT) {
    EVS.length = 0;
    LATE.clear();
    interp.takeEvents(renderT, EVS, renderT - 1.5, LATE);
    oneAttackPerVolley(EVS, (id) => infos.get(id));   // [CUSTOM 2026-12-06] (render/app/volley.js)
    // [CUSTOM] (owner's report 2026-11-18: the sounds rang a little before their strikes) the events reach the sounds as
    // the board plays them, on its render clock (it trails the stream by interp.delay) — not as they arrive. A late batch
    // (LATE: a stall, a hidden tab) rings nothing but its spawns, which the sounds need to know their units
    if (eventSink && EVS.length) {
      const list = LATE.size ? EVS.filter((e) => e[0] === 'spawn' || !LATE.has(e)) : EVS.slice();
      if (list.length) { try { eventSink(list); } catch (err) { if (!processEvents.sinkWarned) { processEvents.sinkWarned = true; console.warn('[render] event sink failed', err); } } }
    }
    for (const e of EVS) {
      try { handleEvent(e, renderT); } catch (err) { if (!handleEvent.warned) { handleEvent.warned = true; console.warn('[render] event failed', e, err); } }
    }
  }

  function handleEvent(e, now) {
    switch (e[0]) {
      case 'spawn': {
        const info = applyInfo(e[1]);
        if (!info) break;
        gone.delete(info.id);
        const reused = views.get(info.id);   // a 重生 / a second life keeps the view: re-seed its pacing (#729)
        const v = battleView(info.id);
        if (v && reused) v.respawn?.(info);
        // [CUSTOM 2026-12-05] (owner: "when enemies spawn in the game, do they have a red ring? if not remove ours") no
        // spawn ring: the game plays only the enemy's own birth effect (its _startEffect, below), none for most
        // [CUSTOM] (user request 2026-10-23) an enemy's official birth effect (_startEffect) and always-on effects
        if (v && info.side === 'enemy') ofx.deploy?.(v);
        break;
      }
      case 'deploy': {
        gone.delete(e[1]);
        const v = battleView(e[1]);
        // [CUSTOM] (owner's report 2026-11-10) a skill on from the deployment ('skill' comes first: 缄默德克萨斯's passive
        // S3) deploys with its own Start clip (ofx deployClip)
        // [CUSTOM] + its official deploy effect; (owner's report 2026-11-15) the generic pillar only where the game draws none
        if (v) { v.onDeploy?.(ofx.deployClip?.(v, !!v._skillFxOn) ?? null); const own = ofx.deploy?.(v); if (!own && v.info?.kind !== 'device') fx.deploy(v); }
        break;
      }
      case 'swing': {
        // [CUSTOM] a committed operator attack starts: its whole clip plays (sim ai.js resolveSwing)
        const src = views.get(e[1]) || battleView(e[1]);
        const tgt = views.get(e[2]) || battleView(e[2]);
        // [CUSTOM] (user report 2026-10-30) e[4] 1: a melee swing of a unit with a ranged attack too (a 领主 on the enemy she
        // blocks): its melee clip (拉普兰德's Combat) plays for this attack, with that ability's effects
        const melee = Number(e[4]) === 1;
        // [CUSTOM 2026-12-04] (owner: "when she uses s1 and attacking, sometimes s1 animation has two animations") e[5] 1 on
        // an operator's swing (e[4] not a clip name): it carries its instant skill's attack (古米 备用军粮's heal throw) — the
        // skill's clip is pinned for this swing, so a snapshot turning the skill on a beat later cannot start it on the
        // normal attack clip (then cut to the resting clip at the strike when the skill turned off)
        if (src?.actor && typeof e[4] !== 'string' && Number(e[5]) === 1 && src.info?.skillOnAttack) src.actor.castStrike?.(src.actor.skillStrikeClip?.());
        const mclip = melee && src ? ofx.meleeAnim?.(src) : null;
        if (src) src.meleeClip = mclip || src.meleeClip || null;
        if (mclip && src?.actor?.has?.(mclip)) src.actor.castStrike({ begin: null, loop: mclip, end: null });
        // ([CUSTOM 2026-12-21] (owner: "audit operator \"horn\"'s everything") a ranged swing of a unit with a melee ability
        // too: its mode's shooting clip — 号角's Attack_B / Skill_3_B_Loop, not the melee one its roles name)
        const shotSwing = !melee && src && typeof e[4] !== 'string' && Number(e[5]) !== 1;   // (not one carrying its skill's attack)
        const sclip = shotSwing ? ofx.shotAnim?.(src) : null;
        if (shotSwing) src.shotClip = sclip || null;
        if (sclip && src?.actor?.has?.(sclip)) src.actor.castStrike({ begin: null, loop: sclip, end: null });
        // [CUSTOM] (owner's report 2026-11-14) e[4] a clip name: the enemy's Combat clip for this swing (sim ai.js
        // ENEMY_ATTACK_NO_PRE — 萨卡兹大剑手's draw, Attack, on the first attack of a fight, Attack_NoPre after), e[5] the
        // clip it holds after the strike (Attack_Idle)
        if (typeof e[4] === 'string' && src?.actor?.has?.(e[4])) {
          const clip = { begin: null, loop: e[4], end: typeof e[5] === 'string' ? e[5] : null, holds: typeof e[5] === 'string' };
          src.actor.castStrike(clip);
          src.combatStrike = { clip, t: now, lead: Number(e[3]) || 0 };   // (kept through its 'atk': UnitView.onAttack)
        }
        src?.onSwing?.(tgt, now, Number(e[3]) || 0);
        // ([CUSTOM] 2026-11-15) an enemy swing naming its clip (e[4]): the ability of that clip (萨卡兹骸骨拷打者's Combat /
        // Attack — sim ai.js ENEMY_ATTACK_SPLIT)
        if (src && tgt) ofx.swing(src, tgt, Number(e[3]) || 0, melee, typeof e[4] === 'string' ? e[4] : null);   // [CUSTOM] the official start effect starts with the clip
        break;
      }
      case 'swingCut': {
        // [CUSTOM] (owner's report 2026-11-17) the swing's targets all died before its strike (sim ai.js resolveSwing): the
        // attack clip stops where it is; a new swing on a new target may follow at once
        const src = views.get(e[1]) || battleView(e[1]);
        if (src?.actor?.cutAttack?.() && src.imp) src.imp.dirty = true;
        if (src) ofx.swingCut?.(src);
        break;
      }
      case 'chg': {
        // a 秘术师 stored an attack energy (sim professions.js mystic): the game's charge action — its clip (Attack_Charge)
        // and the energy it shows on the staff, held until the next attack fires it (render/ofx charge())
        const v = views.get(e[1]) || battleView(e[1]);
        if (!v) break;
        const n = Number(e[2]) || 0, iv = Number(e[3]) || 0;
        const run = () => {
          const lead = v.onCharge?.(iv, ofx.chargeAnim?.(v) || null);
          ofx.charge?.(v, n, Number.isFinite(lead) ? lead : null);
        };
        // (the first one comes at the deployment tick: shown once the model is in and its Start clip over)
        if (v.chargeReady && !v.chargeReady() && v.deferCharge) v.deferCharge(run); else run();
        break;
      }
      case 'atk': {
        const src = views.get(e[1]) || battleView(e[1]);
        const tgt = views.get(e[2]) || battleView(e[2]);
        // chain / chainHeal bounces: the "source" is the previous target of the bounce, not an attacker
        // [CUSTOM] (user request 2026-10-17) e[5]: the round of an attack in rounds — a later one (≥ 1) is a shot / strike
        // within the swing already playing: no new swing, only its projectile (the sim sends it at the official time)
        const round = Number(e[5]) > 0 ? Number(e[5]) : 0;
        if (src && !CHAIN_KINDS.has(e[3]) && !round) src.onAttack?.(tgt, now, e[3]);
        if (e[3] === 'none' || !e[3]) { if (tgt && src) meleePending.set(tgt.id, { src, t: now }); }
        // [CUSTOM] the official start effect (+ projectile) of an operator replaces the generic projectile; a plugin's own
        // attack effect first (e[6] 1: an attack the sim made at once, with no wind-up — a counter, an extra attack)
        const custom = !round && !CHAIN_KINDS.has(e[3]) && pluginFx.attack(src, tgt, e[3]);
        // [CUSTOM 2026-11-27] (owner: "the heal arc looks like a fallback but i'm not sure") a chain's bounce: the official
        // chain line of the shot that opened it (莎草's papyrs_line_01 — ofx chainBounce), the generic arc only without one
        const bounced = CHAIN_KINDS.has(e[3]) && !!src && !!tgt && !!ofx.chainBounce?.(src, tgt, e[3]);
        if (!custom && !bounced && !(src && !CHAIN_KINDS.has(e[3]) && ofx.attack(src, tgt, e[3], round, Number(e[6]) === 1))) fx.attack(src, tgt, e[3]);
        break;
      }
      case 'dmg': {
        const v = views.get(e[1]);
        if (!v) break;
        const amt = Number(e[2]) || 0;
        const m = meleePending.get(v.id);
        let src = null;
        if (m && now - m.t < 0.35) { src = m.src; meleePending.delete(v.id); fx._slashAt = src.id; }
        // [CUSTOM] the hitter's official hit effect replaces the generic glow / sparks / slash (the number stays); a
        // plugin's own hit effect first
        // (attack/health.js: 5th 'r' the official red number, 6th the hitter, 7th 1 a splash victim / 2 no ability hit —
        // a periodic tick, a ground zone, an enemy's non-attack damage: no hit effect at all —, 8th 'd' a drone's hit)
        const hitter = e[5] != null ? views.get(e[5]) || null : src;
        // ([CUSTOM 2026-12-18] an enemy skill's damage — no attack of its — wears that skill's own hit effects while it acts:
        // ofx castHitOn)
        const noHit = Number(e[6]) === 2 && !ofx.castHitOn?.(hitter);
        // [CUSTOM] (user report 2026-10-25) a drone's hit: its drone's own official strike
        const official = !noHit && (pluginFx.hit(hitter, v) || (e[7] === 'd' && Number(e[6]) !== 1 && ofx.droneHit?.(v, hitter)) || ofx.damage(v, hitter, { splash: Number(e[6]) === 1 }));
        if (official && src) fx._slashAt = null;
        fx.damage(v, amt, e[3], src, e[4], official || noHit ? { noHitFx: true } : undefined);
        break;
        }
        // [CUSTOM 2026-11-27] (owner: "the heal arc looks like a fallback but i'm not sure") a heal an official hit draws
        // (莎草's chain: papyrs_hit_01 — ofx officialHeal) shows only its number
        case 'heal': { const v = views.get(e[1]); if (v) fx.heal(v, Number(e[2]) || 0, ofx.officialHeal?.(v) ? { noSpark: true } : undefined); break; }
        case 'skill': {
        // (a skill on from the deployment — 宴's passive S2 — may come before the unit's first snapshot made its view)
        const v = views.get(e[1]) || battleView(e[1]);
        // [CUSTOM] official skill start / buff / range effects (the generic burst / aura only where those are missing); a
        // plugin's own skill effect stands for the generic ones
        // (e[3] 1 with an off: a deploy-time passive's clip window ends, the passive stays on — skillFx `held`)
        if (v) skillFx(v, !!e[2], false, !e[2] && e[3] === 1);
        break;
        }
      // the skill slot an enemy ability casts (PR #275): the view swaps to that slot's clip (a multi-skill boss's Skill_01..04)
      // (and its official skill effects: render/vfx/skillfx.js cast — index v2 has the enemies' skills)
      // an attack-class skill cast in the attack's turn ['cast', id, slot, dur, clip] plays its clip in place of the attack
      // (UnitView.onCast; DESIGN §35.57)
      case 'cast': {
        const v = views.get(e[1]);
        if (v) {
          v.setSkillSlot?.(e[2] | 0);
          v.onCast?.(e[2] | 0, now, e.length > 4 ? Number(e[4]) || 0 : null);
          // [CUSTOM] (owner's report 2026-11-06: “萨米的意志”'s 自然涌动 showed none of its effects) the cast effects of the
          // enemy skill in that slot (its data skills' order: the sim's `slot`) — render/ofx battle.js enemyCast
          const pk = ctx.lookupDef?.(v.info)?.skills?.[e[2] | 0]?.prefabKey;
          const r = battleMeta?.rect;
          // (`strike`: a cast with an attack clip comes on that clip's strike — ofx advances its clip-start effects)
          if (pk != null) ofx.enemyCast?.(v, String(pk), r ? { x: (r.c0 + r.c1) / 2, y: (r.r0 + r.r1) / 2 } : null, { strike: e.length > 4 && Number(e[4]) > 0, dur: Number(e[3]) || 0 });
        }
        break;
      }
      case 'die': {
        const v = views.get(e[1]);
        const used = consumedIds.delete(e[1]);
        // [CUSTOM] (user request 2026-10-23) an enemy's official death effect (_deadEffect) replaces the generic burst
        // ([CUSTOM 2026-12-08] (owner: "Looks like it gets deploy sound and animation, but only gets down animation, no
        // sound?") an operator entering 联防 down (FORCED_EXIT) falls with its death clip, as the game's footage shows —
        // still no burst, and no sound (audio deathSfxUrl: not 'killed'); held at once only when the event comes late)
        if (v && v.alive) { v.die(e[2] === FORCED_EXIT && (LATE.get(e) || 0) > 0); if (showsDeathFx(v.info, used, e[2]) && !ofx.enemyDeath?.(v)) fx.death(v); }
        break;
      }
      case 'leak': {
        const v = views.get(e[1]);
        if (v) {
          // ([CUSTOM 2026-12-06] (owner: "remove it if game doesn't") no red flash on the objective box: the official
          // end box ([pack]map.ab [opt]end_box) has only its looping glow, no hit state)
          if (typeof v.leave === 'function') v.leave();
          else { v.alive = false; v.dying = 0.25; v.dieDur = 0.25; }
        }
        fx.leak();
        break;
      }
      case 'rate': {
        // the sim's own attack interval changed (a skill, an attack-speed buff): pace the clip over it from the next swing
        const v = views.get(e[1]);
        if (v && typeof v.setAtkInterval === 'function') v.setAtkInterval(Number(e[2]));
        // [CUSTOM 2026-12-06] (owner: enemies leaving deep water kept their slow swing until the next one) the change came
        // mid-attack: the game re-fits the clip playing at once (OnAttackTimeChanged → DoUpdatePlaybackSpeed FORCE_UPDATE)
        if (v && Number(e[3]) > 0) v.retimeAttack?.(Number(e[3]));
        break;
      }
      // [CUSTOM 2026-12-05] 麻痹's stack count (sim palsyBuff official palsy[stack]): the game's lightning mark (ofx palsy)
      case 'tfx': { const v = views.get(e[1]); if (v && e[2] === 'palsy[stack]') { ofx.palsy?.(v, Number(e[3]) || 0); break; } if (v) ofx.talent?.(v, e[2], Number(e[3]) || 0, Number(e[4]) || 0, e[5] != null ? views.get(e[5]) || null : null); break; }   // [CUSTOM] a talent buff's official effects
      case 'status': { const v = views.get(e[1]); if (v) { v.onStatus?.(e[2], !!e[3]); ofx.status?.(v, e[2], !!e[3], e[4] != null ? views.get(e[4]) || null : null, Number(e[5]) === 1); } break; }   // [CUSTOM] + the official target-buff effect
      case 'fx': {
        // (a 流形 copying an operator: 缪尔赛思's kit sends 'copy' { src }, the token's own copy skill — tokens.js
        // applyManifoldCopy — 'manifoldCopy' { from }: [CUSTOM] (owner's report 2026-11-02) that one too, so the figure
        // forms as the copy is made, not at its first attack)
        if ((e[1] === 'copy' || e[1] === 'manifoldCopy') && e[4]?.id != null && (e[4]?.src ?? e[4]?.from) != null) {
          const src = infos.get(e[4].src ?? e[4].from);
          if (src) (views.get(e[4].id) || battleView(e[4].id))?.copyFrom?.(ctx.lookupDef(src));
        }
        // a charge skill's activation fx says whether it spent every charge (灵知 S2's frostNova): its official range effect
        if (e[4] && typeof e[4] === 'object' && typeof e[4].charged === 'boolean' && e[4].id != null) ofx.stockCharged?.(e[4].id, e[4].charged);
        if (e[4] && typeof e[4] === 'object' && e[4].consumed && e[4].id != null) {
          consumedIds.add(e[4].id);
          if (consumedIds.size > 200) consumedIds.delete(consumedIds.values().next().value);
        }
        // 推拉: a push / pull (battle/displacement.js) moves the enemy inside one call; its `displace` fx carries the
        // destination ['fx', 'displace', x, y, { id }] and the view slides there (UnitView.slideTo, PR #380) — normally
        // started already by syncBattle's look-ahead, which this repeats harmlessly
        // [CUSTOM] 炎佑 faces the target it burns with 祛恶之焰
        if (e[1] === 'yanyouFlame' && e[4] && typeof e[4] === 'object' && e[4].id != null) {
          const v = views.get(e[4].id) || battleView(e[4].id);
          const t = e[4].target != null ? views.get(e[4].target) || battleView(e[4].target) : null;
          v?.faceX?.(t ? t.x : Number(e[4].x));
        }
        if (e[1] === 'displace') {
          const d = e[4] && typeof e[4] === 'object' ? e[4] : null;
          const v = d && d.id != null ? views.get(d.id) : null;
          if (v && v.slideTo) v.slideTo(Number(e[2]), Number(e[3]), {
            ...(Number(d.dur) > 0 ? { dur: Number(d.dur) } : {}), ...(Number(d.full) > 0 ? { full: Number(d.full) } : {}), ...(Number.isFinite(d.n) ? { n: d.n } : {}), keepFacing: d.keepFacing === true,
            ...(Number(d.pull) > 0 && Number(d.to) > 0 ? { pull: Number(d.pull), to: Number(d.to) } : {}),
          });
        }
        // an enemy's mode change — the `form` of a sim setForm fx (shared/protocol.js fxForm: 掠海漂移体 → 爬行模式, user
        // playtest #5 item 1; 转译基底's forms, a 逐火 ember and its revival, the leaders' 重生, 守墓石像 — user report after
        // 0.1.0) — switches the view's clip set (UnitView.setForm; a kind without a clip set of that skeleton changes
        // nothing); the info keeps it for a view built later. No client stage drops these fx: battle/runner.js
        // keepsState (catch-up frames, hidden-tab backlog), screens/game.js keepEarly (the pre-entry buffer) and
        // render/interp.js isCosmeticEvent (stale-event drop, full-queue shed). One handed out late switches the model
        // without its telegraph, its closing clip shortened by the lateness.
        // [CUSTOM] a passive skill's action plays its unit's skill clip (CLIP_ON_FX)
        for (const c of CLIP_ON_FX) {
          if (c.kind !== e[1] || !e[4] || typeof e[4] !== 'object' || !c.when(e[4])) continue;
          const v = views.get(c.who(e[4])) || battleView(c.who(e[4]));
          if (v?.actor?.playOnce?.(c.clip, c.speed ? c.speed(e[4], v.actor.dur?.(c.clip) || 0) : 1) && v.imp) v.imp.dirty = true;
        }
        const form = fxForm(e);
        const late = form !== undefined ? LATE.get(e) || 0 : 0;
        if (form !== undefined) {
          const inf = infos.get(e[4].id);
          if (inf && (form === null || FORMS[inf.spine || inf.defId]?.[form])) inf.form = form;
          const x = late > 0 ? { ...e[4], late, ...(Number(e[4].dur) > 0 ? { dur: Math.max(0, Number(e[4].dur) - late) } : {}) } : e[4];
          views.get(e[4].id)?.setForm?.(form, x);
          // [CUSTOM 2026-11-22] a form that is one of the enemy's modes: that mode's official effects (ofx enemyForm)
          const fv = views.get(e[4].id);
          const official = fv ? ofx.enemyForm?.(fv, form) : false;
          // [CUSTOM 2026-12-05] (owner: "opfor: rebirth death effect also has generic ring") a Revive[Trigger] knock-out
          // ('ember', form husk) and its revival ('revive', form revived) drawn by their official modes (ofx FORM_MODE): the
          // model's Reborn / revival clips and the Prop mode's ember effect — no generic aura or arrival ring on top
          if (official && (e[1] === 'ember' || (e[1] === 'revive' && form === 'revived')) && !(late > 0)) break;
          // [CUSTOM 2026-12-18] (owner: "alright extract and wire enemies") a 'phase' into one of its prefab's modes (泥岩巨像's
          // Tier 1…5, 鼠王's NoShield) is drawn by that mode's own effects — no generic sparkle on top
          if (official && e[1] === 'phase' && !(late > 0)) break;
        }
        // a plugin's own effect for this kit fx (shared/plugins fx) stands for the procedural one
        if (!(late > 0) && pluginFx.simFx(e[1], Number(e[2]), Number(e[3]), e[4])) break;
        // [CUSTOM] (user report 2026-10-25) a sim drone drawn from its official projectiles (荒芜拉普兰德 S3): its attack is
        // its attach projectile's strike (render/ofx battle.js wolfStrike) — nothing generic
        if (e[1] === 'drone' && !(late > 0) && ofx.wolfStrike?.(views.get(e[4]?.id) || null, e[4], (id) => views.get(id) || null)) break;
        // [CUSTOM] (owner's request 2026-11-14) her wolves' hits are their official strike only: no generic pulse either
        if (e[1] === 'drone' && /whitw2/.test(String(infos.get(e[4]?.id)?.spine ?? infos.get(e[4]?.id)?.defId ?? ''))) break;
        // [CUSTOM] 赤刃明霄陈 S3: the official dragon (b.snap `drones` kind 'dragon') replaces the procedural blade, and each
        // enemy its wave cuts gets the dragon-head flare on top of the slash
        if (e[1] === 'chen3Wave' && (droneLayer.dragonReady || ofx.flyers?.size)) break;
        if (e[1] === 'slash' && e[4]?.skill === 'chen3:wave' && !(late > 0)) {
          const owner = views.get(e[4].id) || battleView(e[4].id);
          if (!ofx.flyerHit?.(owner, Number(e[2]), Number(e[3]))) droneLayer.dragonHit(Number(e[2]), Number(e[3]), cam);
        }
        // [CUSTOM] (owner's report 2026-11-06: “萨米的意志”'s 冰凌 dropped nothing on the column) a column attack drawn
        // with its official falling hits down the column (render/ofx battle.js columnStrike) — nothing generic then
        if (e[1] === 'column' && !(late > 0) && e[4]?.id != null) {
          const r = battleMeta?.rect;
          if (ofx.columnStrike?.(views.get(e[4].id) || battleView(e[4].id), Number(e[4].c ?? e[2]), r ? [r.r0, r.r1] : null)) break;
        }
        // [CUSTOM] (user report 2026-10-17) 圣聆初雪's snow: the layers on each tile (state — applied even when late)
        if (e[1] === 'snowTiles' && e[4]?.id != null) {
          // [CUSTOM 2026-11-24] (owner: "the prerita snow tile should not draw over crates") a tile a crate stands on keeps
          // no snow drawn: the crate is a mesh of the 3D board under the ground effects' layer, so the snow lay over it
          const boxed = new Set();
          for (const v of views.values()) if (v.info?.kind === 'device' && v.box && v.alive !== false) boxed.add(Math.round(v.y) * 100 + Math.round(v.x));
          const tl = Array.isArray(e[4].tiles) ? e[4].tiles.filter((t) => !boxed.has(Number(t[0]) * 100 + Number(t[1]))) : e[4].tiles;
          ofx.snowTiles?.(views.get(e[4].id) || battleView(e[4].id), e[4].id, tl);
          break;
        }
        // [CUSTOM] 余 S3's fire wall: the official field effect on the wall's tiles (the generic burning line otherwise)
        if (e[1] === 'firewall' && e[4]?.id != null && !(late > 0)) {
          const owner = views.get(e[4].id) || battleView(e[4].id);
          // the sim's wall line is half a tile ahead of him (0.3.3: his tile's front border); the official pieces are laid
          // on HIS tile and shifted by their own offset toward his facing (ofx firewall), so the line's half-tile
          // coordinate goes back to his tile — rounded as it was, a right / down facing drew it a tile ahead (user report 2026-10-30)
          let wx = Number(e[2]), wy = Number(e[3]);
          if (owner && Number.isFinite(owner.x) && Number.isFinite(owner.y)) {
            if (Math.abs(wx - owner.x) <= 0.51) wx = Math.round(owner.x);
            if (Math.abs(wy - owner.y) <= 0.51) wy = Math.round(owner.y);
          }
          if (ofx.firewall?.(owner, wx, wy, e[4].axis, wallRect(battleMeta?.rect || null, e[4].axis))) break;
        }
        // [CUSTOM] (user request 2026-10-23) an enemy's death blast (高能源石虫 …): its official blast instead of the generic one
        // [CUSTOM] (owner's report 2026-11-02: 碎骨's grenade showed a red grid) an attack's own splash (sim splashAttack:
        // `shot`) whose shooter fires an official projectile with a hit effect: that effect is the blast, no tile grid
        // [CUSTOM] (owner's report 2026-11-07) 刺胄之弹: the missile is its own unit drawn by its effect (ofx effectBodies) —
        // no generic mortar; each pulse of its zone the game's range effect and hits (ofx helmPulse)
        // [CUSTOM] (owner's report 2026-11-15) the 刺胄之弹's aim (its target tile): its body comes down onto it (ofx effectBodies)
        if (e[1] === 'shell' && e[4]?.kind === 'helmShell' && e[4].id != null) ofx.shellAim?.(e[4].id, Number(e[2]), Number(e[3]), Number(e[4].tx), Number(e[4].ty));
        if (e[1] === 'shell' && e[4]?.kind === 'helmShell' && ofx.enabled) break;
        // [CUSTOM 2026-12-01] “萨米的意志”'s Doom: its official field-wide flash (ofx enemyCast, the 'cast' event) — not the
        // generic red screen flash of its telegraph as well
        if (e[1] === 'telegraph' && e[4]?.kind === 'samiDoom' && ofx.enabled) break;
        // [CUSTOM 2026-12-09] (owner: "Entelechias candle didn't show. It's just a diamond") a 心烛 lit: drawn by her own
        // effects (ofx candleFx) — not the generic glow
        if (e[1] === 'candle' && e[4]?.id != null) { ofx.candleLink?.(e[4].id, e[4].of, e[4].by); if (ofx.enabled) break; }
        // [CUSTOM 2026-12-05] (owner: "check where else has this generic ring …") an enemy telegraph the game draws its own
        // way or not at all (ofx ENEMY_TELEGRAPH_FX), and 深溟巢涌者's aura pulses (its talent effect: PULSE_OFFICIAL)
        if (e[1] === 'telegraph' && e[4]?.kind && !(late > 0) && ofx.enemyTelegraph?.(e[4].id != null ? views.get(e[4].id) || battleView(e[4].id) : null, e[4], Number(e[2]), Number(e[3]))) break;
        // ([CUSTOM 2026-12-18] and any enemy blast the table lists as 'explode:<kind>' — a skill whose own effects stand for it)
        if (e[1] === 'explode' && e[4]?.kind && !(late > 0) && ofx.enemyTelegraph?.(e[4].id != null ? views.get(e[4].id) || battleView(e[4].id) : null, e[4], Number(e[2]), Number(e[3]), 'explode')) break;
        // (an enemy's death spawns — sim spawnChildren 'summon' { key }: SummonEnemiesFollowMyRoute creates no effect; the
        // fallen one's death effect and the spawned enemies' own arrival are the game's)
        if (e[1] === 'summon' && String(e[4]?.key ?? '').startsWith('enemy_') && ofx.enabled) break;
        // (阿利斯泰尔's equipment arriving — sim 'equip' { key }: the piece's own birth effect, enemy_vtshld_buff_birth_01 —
        // and 昆图斯's growth — sim 'grow' { stage }: its prefab's G1 / G2 mode, enemy_dslily_buff_0N_start)
        if (e[1] === 'equip' && !e[4]?.kind && ofx.enabled) break;
        if (e[1] === 'grow' && e[4]?.id != null && ofx.enemyForm?.(views.get(e[4].id) || battleView(e[4].id), 'G' + (Number(e[4].stage) || 0))) break;
        if (e[1] === 'pulse' && e[4]?.id != null && ofx.enabled && PULSE_OFFICIAL.has(String((views.get(e[4].id) || battleView(e[4].id))?.info?.defId ?? ''))) break;
        // [CUSTOM 2026-12-05] (owner: "does s1 have a projectile when she heals ally") 琳琅诗怀雅 S1's heal: its HealAlly
        // ability's own effects (no projectile) — the cast on her as it starts, the hit on the ally as it lands
        if (e[1] === 'coinHeal' && e[4]?.id != null) { ofx.abilityFx?.(views.get(e[4].id) || battleView(e[4].id), 'S1', 'HealAlly', 'cast', views.get(e[4].target) || null); }
        if (e[1] === 'coin' && e[4]?.skill === 'swire2_1' && e[4]?.heal != null && ofx.abilityFx?.(views.get(e[4].id) || battleView(e[4].id), 'S1', 'HealAlly', 'hit', views.get(e[4].heal) || battleView(e[4].heal))) break;
        // [CUSTOM 2026-12-05] an element burst / a 麻痹 stack spent: the game's own effects (ofx elemBurst / palsyHit), not ours
        if (e[1] === 'burst' && e[4]?.id != null && ofx.elemBurst?.(views.get(e[4].id) || battleView(e[4].id), e[4].element)) break;
        // ([CUSTOM 2026-12-08] and its 麻痹震颤: the enemy shakes for the fx's `dur` — not when it comes late)
        if (e[1] === 'palsy' && e[4]?.id != null && !(late > 0)) views.get(e[4].id)?.palsy?.(Number(e[4].dur) || 0);
        if (e[1] === 'palsy' && e[4]?.id != null && ofx.palsyHit?.(views.get(e[4].id) || battleView(e[4].id))) break;
        // [CUSTOM 2026-12-02] (owner: "audit hateful avenger bounty enemy") an enemy's 重生 with official effects of its own
        // (ofx enemyReborn: bindings talentAbilities Reborn — “复仇者”, 黑骑士): those, not the generic telegraph; its 'revive' then
        // ends their loops and draws no generic burst either
        if (e[1] === 'telegraph' && e[4]?.kind === 'reborn' && e[4]?.form === 'reborn' && e[4].id != null && !(late > 0)
          && ofx.enemyReborn?.(views.get(e[4].id) || battleView(e[4].id), Number(e[4].dur) || 0)) break;
        if (e[1] === 'revive' && e[4]?.kind === 'reborn' && e[4].id != null && ofx.rebornEnd?.(views.get(e[4].id) || battleView(e[4].id))) break;
        if (e[1] === 'explode' && e[4]?.kind === 'helmShell' && !(late > 0)) {
          const px = Number(e[2]), py = Number(e[3]);
          const inZone = [...views.values()].filter((v) => !v.isEnemy && v.alive !== false && !v.prep && Math.abs(v.x - px) <= 1.5 && Math.abs(v.y - py) <= 1.5);
          if (ofx.helmPulse?.(px, py, Number(e[4].span) || 1, inZone)) break;
        }
        if (e[1] === 'explode' && Number(e[4]?.shot) === 1 && e[4].id != null && ofx.shotHitOf?.(views.get(e[4].id) || battleView(e[4].id))) break;
        if (e[1] === 'explode' && e[4]?.id != null && (e[4].kind === 'deathBoom' || e[4].kind === 'teaBoom') && !(late > 0)
          && ofx.deathBlast?.(views.get(e[4].id) || battleView(e[4].id))) break;
        // [CUSTOM] (user report 2026-10-23) 萨卡兹枯朽战士's death cloud (a pollution zone it leaves where it died): its official
        // effect for the zone's whole life
        if (e[1] === 'zone' && e[4]?.kind === 'pollution' && e[4].id != null && !(late > 0)) {
          const src = views.get(e[4].id) || battleView(e[4].id);
          if (src && ofx.deathBlast?.(src, Number(e[4].dur) || 0)) break;   // (only a death projectile's: the tank's shots are none)
          // [CUSTOM] (owner's report 2026-11-11) 萨卡兹枯朽战车's 秽蚀轰击: its polluted shell's pool where it lands
          if (src && ofx.pollutedShot?.(src, Number(e[2]), Number(e[3]), Number(e[4].dur) || 0)) break;
        }
        // [CUSTOM] (owner's report 2026-11-17) a shell's landed field (集团军重型火炮's 【燃烧区域】): its official effect
        if (e[1] === 'zone' && e[4]?.id != null && !(late > 0) && ofx.boomZone?.(views.get(e[4].id) || battleView(e[4].id), Number(e[2]), Number(e[3]), Number(e[4].dur) || 0, e[4].tgt != null ? views.get(e[4].tgt) || null : null)) break;
        // [CUSTOM] (user report 2026-10-24) a lock / shell the sim names the official projectile of (蕾缪安 S3): its official
        // effects instead of the generic reticle and mortar (and the shell's own arrival effect at its impact); fx 'ofx':
        // an official effect the sim names, on its unit
        if (!(late > 0) && e[4]?.proj && (e[1] === 'lock' || e[1] === 'bombardShell')) {
          const src = e[4].src != null ? views.get(e[4].src) : e[4].id != null ? views.get(e[4].id) : null;
          if (e[1] === 'lock' && ofx.lockOn?.(src, views.get(e[4].id), e[4])) break;
          if (e[1] === 'bombardShell' && ofx.shell?.(src, Number(e[2]), Number(e[3]), e[4])) break;
        }
        // [CUSTOM 2026-11-22] (owner: 帝国炮火先兆者's lock "becomes like this sometimes" — a red line from the drone instead
        // of the light straight down onto the operator) a shell with its official projectile never falls back to the
        // generic mortar: one met late (a frame behind) still drops for the rest of its flight
        if (e[1] === 'bombardShell' && e[4]?.proj) {
          const flight = Number(e[4].t) || 0;
          if (late > 0 && late < flight) {
            const src = e[4].id != null ? views.get(e[4].id) : null;
            ofx.shell?.(src, Number(e[2]), Number(e[3]), { ...e[4], t: flight - late });
          }
          break;
        }
        // (the shooter may have died while its shell was in the air: matched by its id)
        if (e[1] === 'bombard' && e[4]?.id != null && ofx.landed?.(views.get(e[4].id) || { id: e[4].id }, Number(e[2]), Number(e[3]))) break;
        if (e[1] === 'lob') { if (!(late > 0) && e[4]?.proj) ofx.lob?.(views.get(e[4].id), Number(e[2]), Number(e[3]), e[4]); break; }
        // [CUSTOM] (owner's request 2026-11-14) a keyed zone the sim ends early (引星棘刺 S2's unit when he is knocked out)
        if (e[1] === 'zoneEnd') { ofx.zoneEnd?.(e[4]?.key ?? null); break; }
        if (e[1] === 'zone' && e[4]?.id != null && !(late > 0) && ofx.zoneLanded?.(views.get(e[4].id), Number(e[2]), Number(e[3]), Number(e[4].dur ?? e[4].duration) || 0, e[4].key ?? null, e[4])) break;
        // (fx 'ofx' at a spot / on another unit / looping / keyed, and 'shot': ofx place / shot — [CUSTOM] owner's request
        // 2026-11-03, no fallbacks: the kits name the game's own effect instead of a generic one)
        if (e[1] === 'ofx') {
          if (!(late > 0)) {
            const d = e[4] || {};
            if (d.at === 'spot' || d.on != null || d.src != null || d.dur != null || d.key != null || Array.isArray(d.name)) ofx.place?.(Number(e[2]), Number(e[3]), d, (id) => views.get(id) || null);
            else ofx.named?.(views.get(d.id), d.name, { now: !!d.now });
          }
          break;
        }
        if (e[1] === 'shot') { if (!(late > 0)) ofx.shot?.(Number(e[2]), Number(e[3]), e[4], (id) => views.get(id) || null); break; }
        if (e[1] === 'liberate' && e[4]?.id != null && !(late > 0) && ofx.liberate?.(views.get(e[4].id), e[4])) break;
        // [CUSTOM] (owner's report 2026-11-15) 卷心籽 lit: its OnFire mode's flames (ofx enemyMode); its sound rides the fx (`sfx`)
        if (e[1] === 'ignite' && e[4]?.id != null) { if (!(late > 0)) ofx.enemyMode?.(views.get(e[4].id), 'OnFire'); break; }
        // [CUSTOM] (owner's report 2026-11-15) 萨卡兹王庭军精锐术师's 死亡之眼: the game's own channel and burst (ofx deathEye)
        // [CUSTOM] (owner's report 2026-11-17: 黑云 eating the smaller drones and shooting had no effect of its own) its
        // official effects (render/ofx battle.js devour / acfortShot / acfortAmmo; sim enemies/fly.js kitBlackCloud)
        if (e[1] === 'beam' && e[4]?.kind === 'devour' && !(late > 0)
          && ofx.devour?.(views.get(e[4].from), (e[4].prey || []).map((id) => views.get(id)).filter(Boolean), Number(e[4].dur) || 4, Number(e[4].delay) || 0)) break;
        if (e[1] === 'beam' && e[4]?.kind === 'fireWeapon' && !(late > 0)
          && ofx.acfortShot?.(views.get(e[4].from), views.get(e[4].to), Number(e[4].shot) || 0, Number(e[4].fly) || 0)) break;
        if (e[1] === 'acfortAmmo') { ofx.acfortAmmo?.(views.get(e[4]?.id), !!e[4]?.on); break; }
        if (e[1] === 'beam' && /^deathEye/.test(String(e[4]?.kind ?? ''))) {
          const ph = e[4].kind === 'deathEye' ? 'start' : e[4].kind === 'deathEyeTick' ? 'tick' : e[4].burst ? 'burst' : 'end';
          // [CUSTOM] (owner's report 2026-11-17: the beam never went away) the channel's end is state, not decoration: also
          // when it comes late, and by the caster's id (its view may be gone already — the caster died)
          if (ph === 'end' || ph === 'burst') ofx.deathEyeStop?.(e[4].from);
          if (!(late > 0) && ofx.deathEye?.(views.get(e[4].from), views.get(e[4].to), ph)) break;
        }
        // [CUSTOM] (owner's report 2026-11-07) 假想敌：胄's ray and its arms' throw: the game's own (ofx helmLine / armLaunch)
        if (e[1] === 'beam' && e[4]?.kind === 'helmRay' && !(late > 0) && ofx.helmLine?.(views.get(e[4].from), views.get(e[4].to))) break;
        if (e[1] === 'charge' && e[4]?.kind === 'bladeDive' && !(late > 0) && ofx.armLaunch?.(views.get(e[4].id), Number(e[4].tx), Number(e[4].ty))) break;
        // [CUSTOM] (owner's report 2026-11-02) 节日爵士乐手's fire channel: its official line and hit, else the generic beam
        if (e[1] === 'beam' && e[4]?.kind === 'jazzFire' && !(late > 0)
          && ofx.channelTick?.(views.get(e[4].from), views.get(e[4].to), 'projectile_enemy_cnvsax')) break;
        // [CUSTOM] (owner's report 2026-11-02) “碎铳之簧” B's bouncing bullet: its official projectile, else the generic beam
        if (e[1] === 'beam' && e[4]?.kind === 'springBullet' && !(late > 0)
          && ofx.namedShot?.(views.get(e[4].from), views.get(e[4].to), 'projectile_enemy_actrpb')) break;
        // [CUSTOM] (owner's report 2026-11-02) 寒檀 S2's icicle on its tile: the game's own (ofx reachedAt), else the generic blast
        if (e[1] === 'iceSpike' && e[4]?.id != null && Number.isFinite(e[4]?.r) && !(late > 0)
          && ofx.reachedAt?.(views.get(e[4].id) || battleView(e[4].id), Number(e[2]), Number(e[3]), heightAt(Number(e[3]), Number(e[2])))) break;
        // [CUSTOM] (owner's report 2026-10-31) 灵知 S2's burst: its official cast and range effects (ofx skill / stock)
        // stand for the generic blast
        if (e[1] === 'frostNova' && e[4]?.id != null && ofx.enabled && ofx.stock?.has(e[4].id)) break;
        // [CUSTOM] (owner's report 2026-10-31) 谢拉格's cold wind (no unit: the bond's field-wide gust): the game's own
        // snow storm at the screen's centre, else the procedural blizzard (simFx)
        if (e[1] === 'coldWind' && e[4]?.id == null && !(late > 0)) {
          const R = camRect();
          if (ofx.coldWind?.((R.c0 + R.c1) / 2, (R.r0 + R.r1) / 2, 0)) break;
        }
        // [CUSTOM 2026-12-08] (owner: "I think it has a standin explosion effect?") a 香槟炸弹 going off: its own attack's
        // effects (ofx champagne) — not the generic blast
        if (e[1] === 'explode' && e[4]?.consumed && e[4].id != null && !(late > 0)
          && ofx.champagne?.(views.get(e[4].id) || null, e[4])) break;
        // [CUSTOM] (user report 2026-10-25) a 望 piece set off: its official trigger / line / hit effects
        if (e[1] === 'explode' && /^wang_[123]$/.test(String(e[4]?.skill ?? '')) && !(late > 0)
          && ofx.wangTrap?.(Number(e[2]), Number(e[3]), heightAt(Number(e[3]), Number(e[2])), e[4], views)) break;
        // [CUSTOM] (owner's request 2026-11-03) 异客 S3's storm and its strikes, 溯光星源 S2's links: their official effects
        if (!(late > 0) && (e[1] === 'storm' || e[1] === 'lightning') && e[4]?.[e[1] === 'storm' ? 'id' : 'src'] != null
          && ofx.pasngrStorm?.(views.get(e[1] === 'storm' ? e[4].id : e[4].src), e[1], Number(e[2]), Number(e[3]), e[4], (id) => views.get(id) || null)) break;
        // [CUSTOM] (owner's report 2026-11-13) 歌蕾蒂娅 S3's whirlpool: its official effects (ofx gladyTornado)
        if (!(late > 0) && (e[1] === 'tornado' || e[1] === 'tornadoPulse') && e[4]?.id != null
          && ofx.gladyTornado?.(views.get(e[4].id), e[1], Number(e[2]), Number(e[3]), e[4])) break;
        if (!(late > 0) && e[1] === 'link' && e[4]?.id != null && ofx.halo2Link?.(views.get(e[4].id), e[4].ids, (id) => views.get(id) || null, e[4].skill === 'skchr_halo2_3')) break;
        // [CUSTOM 2026-12-21] (owner: "audit operator \"horn\"'s everything") a skill's 过载: its effects the game starts at
        // ON_OVERLOAD (ofx overload — bindings skills[…].over: 号角 S3's horn_skill_03_buff_02_02), not with the skill
        if (e[1] === 'overload' && e[4]?.id != null && !(late > 0)) ofx.overload?.(views.get(e[4].id));
        // [CUSTOM] (owner's request 2026-11-03: no fallbacks) an fx a kit marks `nofx`: the game's own effects stand for its
        // drawing (it is still sent for its sound / clip / state) — nothing generic
        // ([CUSTOM 2026-12-24] (owner: "Audit gummy") a kit's `nofx` `buff` fx at a skill's phase switch ends the operator's held
        // skill phase — 古米 S2's cooking → serving, ROLE_FIX `phase` in render/spine.js; nothing on a model without one)
        if (e[1] === 'buff' && e[4]?.nofx && e[4]?.id != null) views.get(e[4].id)?.actor?.endPhase?.();
        if (e[4]?.nofx) break;
        // [CUSTOM] (owner's request 2026-11-03: no fallback where the game has its own) an fx the game's own effects stand
        // for — on an operator whose skill has official effects, or one of FX_COVERED_AT — draws nothing generic
        if (!(late > 0) && ofx.covers?.(e[1], Number(e[2]), Number(e[3]), e[4], (id) => views.get(id) || null)) break;
        if (!(late > 0)) fx.simFx(e[1], Number(e[2]), Number(e[3]), e[4]);
        break;
      }
      case 'layer': {
        const bondId = e[2], n = Number(e[3]) || 0;
        if (!(n > 0) || typeof bondId !== 'string') break;
        // [CUSTOM 2026-11-22] the game's ball from the tile of what gained it (the sim's 5th field: [row, col]) to the
        // bond bar (ofx/battle.js bondFly)
        if (Array.isArray(e[4]) && Number.isFinite(e[4][0]) && Number.isFinite(e[4][1])) {
          ofx.bondFly({ x: e[4][1], y: e[4][0], z: heightAt(e[4][0], e[4][1]) }, bondAnchorBoard);
        }
        const k = bondId;
        const cur = layerPops.get(k);
        if (cur && now - cur.t < 0.8) { cur.n += n; break; }
        layerPops.set(k, { t: now, n });
        const url = assets.bondIcon ? assets.bondIcon(bondId) : null;
        let tex = null;
        if (url) { try { tex = P.Texture.from(url); } catch { tex = null; } }
        fx.pop(tex, `+${n}`, 0xffffff, layerPops.size);
        break;
      }
      case 'bounty': {
        const n = Number(e[2]) || 0;
        if (n > 0) fx.pop(fx.tex.coin, `+${n}`, COLORS.gold, 3);
        break;
      }
      default: break;
    }
  }


  /** syncBattle's look-ahead: a queued `displace` fx ['fx', 'displace', x, y, { id }] starts that view's slide. */
  let slideAt = 0;
  function startSlide(e) {
    if (!Array.isArray(e) || e[0] !== 'fx' || e[1] !== 'displace') return;
    const extra = e[4] && typeof e[4] === 'object' ? e[4] : null;
    const v = extra && extra.id != null ? views.get(extra.id) : null;
    // `dur`: the push / pull's 失衡 time in game seconds (battle/displacement.js) — the slide's length
    if (v && v.slideTo) v.slideTo(Number(e[2]), Number(e[3]), {
      at: slideAt, ...(Number(extra.dur) > 0 ? { dur: Number(extra.dur) } : {}), ...(Number(extra.full) > 0 ? { full: Number(extra.full) } : {}), ...(Number.isFinite(extra.n) ? { n: extra.n } : {}), keepFacing: extra.keepFacing === true,
      ...(Number(extra.pull) > 0 && Number(extra.to) > 0 ? { pull: Number(extra.pull), to: Number(extra.to) } : {}),
    });
  }
  // the skill effects of a view (b.ev ['skill', id, on]); `resume`: a skill already running when this view came into
  // sight — its running effects (aura, buffs, range) without the start burst
  function skillFx(v, on, resume = false, held = false) {
    // [CUSTOM 2026-12-09] (owner: "Hoshiguma outfit s2, swire the elegant wit outfit s2, they have an effect that plays …
    // Right now they play on deploy and disappear. Is that normal?") a deploy-time passive's off event only ends its
    // clip's window (sim skills.js _startPassive, e[3] 1): the model goes back to its idle, but the passive stays on and
    // so do the official effects of its buffs the game keeps as long as the unit stays (render/ofx battle.js skill
    // `held`: bindings `inf`, lifeTimeType INFINITY — 星熊 S2's thorns hsguma_skill_02_buff, 琳琅诗怀雅 S2's range
    // swire2_skill_02_range); they went with the clip after 0.5 s
    // (the generic stand-ins — a plugin's, rings.js's aura where the game draws nothing — end with the window as before)
    if (held) {
      v._skillWait = null;
      pluginFx.skill(v, false);
      v.setSkill?.(false);
      ofx.skill(v, false, { held: true });
      fx.skill(v, false, { noBurst: true, noAura: true });
      return;
    }
    // (a passive's view built mid-battle, resumeSkillFx: its effects without replaying the skill's clip)
    if (on && resume && v.info?.passiveSkill) {
      v._skillFxOn = true;
      v._skillWait = null;
      ofx.skill(v, true, { resume: true, thenHold: true });
      return;
    }
    v._skillFxOn = on;
    if (!on) v._skillFlagSeen = false;
    v._skillWait = null;
    const custom = pluginFx.skill(v, on);
    // [CUSTOM 2026-12-21] (owner: "audit operator \"horn\"'s everything") the skill's mode rests on its own Idle (ofx
    // modeIdle — 号角 S3 facing down: Skill_Down_3_Idle; her model's roles name only Skill_3_Idle)
    const mIdle = on ? ofx.modeIdle?.(v) : null;
    const skr = v.actor?.roles?.skill;
    if (mIdle && skr && skr.idle && skr.idle !== mIdle && v.actor.has?.(mIdle)) v.actor.roles = { ...v.actor.roles, skill: { ...skr, idle: mIdle } };
    v.setSkill?.(on);
    const o = ofx.skill(v, on, resume ? { resume: true } : undefined);
    if (!custom || !on) fx.skill(v, on, { noBurst: resume || o.burst || custom, noAura: o.aura || custom });
  }
  // [CUSTOM] (owner's report 2026-11-06: switched to another player's field while 深靛 was mid-skill — her range's purple
  // aura did not show) a skill already on when its field came into view (or whose start event this client never got)
  // has the SKILL flag in the snapshots but no 'skill' event: once the flag has stood 0.4 s without one (an event a
  // snapshot is ahead of comes in by then), its running effects start
  const SKILL_RESUME_WAIT = 0.4;
  // — and the other way: effects still on for a skill whose end this client never got (the flag seen on, then off as
  // long) stop. (A passive never sets the flag and an instant cast may end before a snapshot shows it: neither is
  // stopped here — only a skill whose flag this view saw.)
  function resumeSkillFx(v, renderT) {
    // ([CUSTOM 2026-12-09] a deploy-time passive's held effects end with its unit: knocked out — its view may stay, down
    // under the redeploy ring — no off event comes for a passive)
    if (v.alive === false && v.info?.passiveSkill && v._skillFxOn) skillFx(v, false);
    if (v.isEnemy || v.alive === false) { v._skillWait = null; return; }
    // ([CUSTOM 2026-12-09] a deploy-time passive is on all battle: never flagged, its effects held — skillFx)
    const on = !!v.statuses?.has?.('skill') || v.info?.passiveSkill === true;
    if (on && !v.info?.passiveSkill) v._skillFlagSeen = true;
    // [CUSTOM 2026-11-24] (owner: "when pramanix faces up, her attack animation and turning back keeps cutting each other
    // off") a boolean: with no skill seen yet `_skillFxOn` is undefined, `want` came out undefined, never === false, so
    // every view re-ran skillFx(v, undefined) each SKILL_RESUME_WAIT — a "skill off" that turned an UP-facing operator
    // whose Back model has no skill clip (初雪) round to the Front model for her Skill_End, then back, cutting her attacks
    const want = !!(on || (v._skillFxOn && !v._skillFlagSeen));
    if (want === !!v._skillFxOn) { v._skillWait = null; return; }
    if (v._skillWait == null) { v._skillWait = renderT; return; }
    if (renderT - v._skillWait >= SKILL_RESUME_WAIT) skillFx(v, want, want);
  }
  let renderT0Battle = null;   // game time of the first rendered battle frame (spawn puffs skip the initial wave)
  let downSeq = 0;             // syncBattle pass counter: a view still marked down after a pass left the `down` list
  function syncBattle(renderT) {
    if (renderT0Battle == null) renderT0Battle = renderT;
    // A push / pull's slide starts as soon as the interval sampled below ends on the snapshot that carries the
    // destination: its `displace` fx is due only when renderT reaches that snapshot, and by then sample() has already
    // lerped (≤ teleport) or snapped the enemy most of the way — no frames in between (PR #380). The fx are still queued
    // here (processEvents took only those ≤ renderT); the view holds until `at`, then eases into the sim's position.
    slideAt = interp.nextSnapT(renderT);
    if (slideAt > renderT) interp.forEachUpcoming(renderT, slideAt, startSlide);
    interp.sample(renderT, sample);
    for (const [id, s] of sample) {
      let v = views.get(id);
      if (!v && gone.has(id)) {
        if (s.anim === ANIM.DIE || !(s.hp > 0)) continue; // the tail of its DIE window: stays gone
        gone.delete(id);                                  // alive again (redeployed without an event)
      }
      if (!v) v = battleView(id) || createUnknown(id, s);
      if (!v) continue;
      if (!v._seen) { v._seen = true; v.fadeIn = 0; }
      syncView(v, presentation.sample(s), renderT);
      resumeSkillFx(v, renderT);
    }
    // knocked-out operators waiting to redeploy (b.snap `down`, user playtest #4 item 9): their view stays on the
    // field knocked down under a redeploy ring (UnitView.setDown) — made on the spot for one already down when this
    // field was entered; one that leaves the list without a redeploy fades out
    const down = interp.downAt(renderT);
    downSeq++;
    if (down) {
      for (const d of down) {
        let v = views.get(d[0]);
        let fresh = false;
        if (!v) {
          const info = infos.get(d[0]);
          if (!info || info.side !== 'ally' || info.kind === 'device') continue;
          gone.delete(d[0]);
          v = battleView(d[0]);
          fresh = true;
        }
        if (!v || typeof v.setDown !== 'function') continue;
        v._seen = true;
        v.setDown(d, renderT, fresh);
        // ([CUSTOM 2026-12-09] a knocked-out passive holder's held skill effects end: resumeSkillFx)
        if (v.info?.passiveSkill && v._skillFxOn) skillFx(v, false);
        v._downSeq = downSeq;
      }
    }
    const now = performance.now();
    for (const [id, v] of views) {
      if (v.down && v._downSeq !== downSeq) v.setDown(null, renderT);
      if (sample.has(id) || v.down) continue;
      if (v._seen) {
        // left the snapshot: removed (leaked / hidden / died and its DIE window passed)
        if (v.alive) { if (typeof v.leave === 'function') v.leave(); else { v.alive = false; v.dying = 0.25; v.dieDur = 0.25; } }
      } else if (now - (v._born || now) > 8000) v.remove = true;
      else if (v.root) v.root.alpha = 0;
    }
  }

  function createUnknown(id, s) {
    if (infos.has(id)) return null;
    applyInfo({ id, kind: 'enemy', side: 'enemy', defId: null, x: s.x, y: s.y, maxHp: s.maxHp });
    infos.get(id)._unknown = true;
    const v = battleView(id);
    if (v) v._unknown = true;
    return v;
  }

  // ---- frame --------------------------------------------------------------------------------------------------

  let clock = 0;
  let cpuMs = 0;
  let frameNo = 0;
  let impInterval = 0;
  // Each frame the impostor units take slots 0, 1, 2 … in update order (units.js _updateImpostor): a unit refreshes when
  // (frame + slot) % interval === 0, so a frame refreshes ⌊n/k⌋ or ⌈n/k⌉ of n units. Random per-unit phases left the
  // busiest frame 20–66% above that (16–48 units, intervals 2–6) and set the frame-time peaks of a crowded battle.
  let impSlot = 0;
  let vp = { width: s0.width, height: s0.height };   // viewport (CSS px) of this frame: unit culling
  let culledCount = 0;
  // [CUSTOM] (owner's request 2026-11-24: no hidden cuts) the adaptive load level that cut animation rates and caps on a slow
  // device is gone: every cost is a feature of 设置「画面预设」 (public/js/graphics.js), fixed by the player's choice.
  // Crowded fields render skeletons through staggered RenderTexture impostors (units.js): the interval grows with
  // the number of Spine units so the per-frame vertex work stays roughly constant (hysteresis: re-evaluated
  // every 30 frames). Prep and ordinary fields keep full-rate direct rendering.
  // Spine clipping masks (the eyelids on the current roster) each cost a stencil render-pass break (~2–5 ms of GPU on
  // tiled GPUs): kept only for a lone clipped skeleton at high quality; without them SpineActor hides the eyeball slots a
  // closed lid would cut (GitHub #177, spine.js _eyeMaskFallback)
  // [CUSTOM 2026-11-30] (owner: "remove snapshots, anti aliasing, eye masks, shadows, waiting enemies half rate. Add the 2 togglables for effect and units") no longer the
  // 眼部遮罩 setting: the masks for a lone clipped skeleton only (its former 'one', the 高 preset's)
  let clipAllowed = true;
  function pickClipping() {
    let n = 0;
    for (const v of views.values()) if (v.actor && v.actor.clipped && v.alive !== false) n++;
    return n <= 1;
  }
  function pickImpostorInterval() {
    // [CUSTOM 2026-11-30] (owner: "remove snapshots, anti aliasing, eye masks, shadows, waiting enemies half rate. Add the 2 togglables for effect and units") no snapshots:
    // every unit is drawn directly every frame (was 设置 快照 'half' / 'fast' / 'off'; on the owner's phone 'fast' cost
    // 50–70 fps against 66–95 off, and GPU-skinned models are cheap to draw directly). A clipped skeleton still draws
    // through the impostor atlas (render/units.js)
    return 0;
  }
  // [CUSTOM] (owner's report 2026-11-13) the frame meter `?perf=1` (perfHud.js) for a phone without developer tools
  let perfHud = null, perfLast = 0, b3Ms = 0, unitsMs = 0, ofxMs = 0, battleMs = 0;
  // [CUSTOM 2026-12-01] (owner: "Doing in game analysis is much easier") with the meter: the work outside the loop (network,
  // interface), the posing, and the draw calls / uploads of both canvases (render/perfStats.js)
  const perfCount = (on) => {
    perfStatsOn(on);
    if (!on) return;
    try { countGl(app.renderer.gl); } catch { /* meter only */ }
    try { countGl(board3d?.renderer?.getContext?.(), 'board3d'); } catch { /* meter only */ }
    // ([CUSTOM 2026-12-02] owner: "Alright start" — the draw calls per layer of the field canvas: perfStats countLayer)
    try {
      const top = { backdrop, ...layers, drones: droneSlashes, ofx: ofxChar };
      for (const [k, c] of Object.entries(top)) if (k !== 'occMask') countLayer(app.renderer, k, c);
    } catch { /* meter only */ }
  };
  try { if (perfHudWanted()) { perfHud = new PerfHud(); perfCount(true); } } catch { perfHud = null; }
  // (the settings switch: on / off at once)
  const onPerf = (ev) => {
    try {
      if (ev?.detail && !perfHud) { perfHud = new PerfHud(); perfLast = 0; perfCount(true); }
      else if (!ev?.detail && perfHud) { perfHud.destroy(); perfHud = null; perfCount(false); }
    } catch { /* meter only */ }
  };
  globalThis.addEventListener?.('sp-perf', onPerf);
  function frame() {
    if (destroyed) return;
    const now = performance.now();
    try { frameBody(now); } finally {
      const spent = performance.now() - now;
      cpuMs = cpuMs * 0.9 + spent * 0.1;
      if (perfHud) {
        try {
          if (board3d && frameNo % 60 === 1) countGl(board3d.renderer?.getContext?.(), 'board3d');   // (a board made after the meter)
          perfHud.frame({ at: now, gap: perfLast ? now - perfLast : 16.7, cpu: spent, b3: b3Ms, un: unitsMs, fx: ofxMs, px: renderMs, pxNow: renderLast, bt: battleMs, sb: sideBy.k, units: views.size + penViews.size,
            dpr: Math.round((globalThis.devicePixelRatio || 1) * 100) / 100, w: app.renderer.width, h: app.renderer.height, ...takePerf() });
        } catch { /* meter only */ }
        perfLast = now;
      }
    }
  }
  let vpDirty = true;   // ([CUSTOM 2026-12-16] the host's size to be read again: frameBody)
  function frameBody(now) {
    frameNo++;
    watchCamera();   // ([CUSTOM 2026-11-26] the prep idle half rate: a camera change is activity)
    impSlot = 0;
    if (frameNo % 30 === 1) {
      impInterval = pickImpostorInterval(); clipAllowed = pickClipping();
      culledCount = 0;
      for (const v of views.values()) if (v.culled) culledCount++;
      for (const v of penViews.values()) if (v.culled) culledCount++;
    }
    const dtRaw = (now - lastNow) / 1000;
    lastNow = now;
    // Optional studio clock: freeze animations and procedural effects with the simulation, including single steps.
    const playbackT = opts.playbackTime?.();
    const dt = Number.isFinite(playbackT) ? Math.max(0, playbackT - (frame.playbackT ?? playbackT)) : Math.min(0.1, Math.max(0, dtRaw));
    frame.playbackT = playbackT;
    if (dtRaw < 0.25) frameMs = frameMs * 0.9 + dtRaw * 1000 * 0.1;
    fps = 1000 / Math.max(1, frameMs);
    // [CUSTOM 2026-12-16] (owner's phone recording: "Recalculate style" and "Layout" every frame, from this line) the host's
    // size read only after the ResizeObserver says it changed (vpDirty): read every frame it made the browser lay out the
    // page in the middle of the frame whenever the interface had changed since the last one
    if (vpDirty || !ro) { vp.width = Math.max(1, host.clientWidth || 1); vp.height = Math.max(1, host.clientHeight || 1); vpDirty = false; }
    clock += dt;
    // [CUSTOM 2026-12-31] (owner: "Yes all of these go into the power saving suite") 省电模式: does this frame ask for poses
    // (render/gpuSkin.js POSE_RATE — at most every other frame, at most 60 a second)
    poseTick(dtRaw, gfxOf(settings).animHalf === true);
    if ((globalThis.devicePixelRatio || 1) !== lastDpr) { lastDpr = globalThis.devicePixelRatio || 1; resize(); }
    try {
      const flying = !!camTo;
      stepCamera(now);
      stepSideBy(now);
      // a drag under a still pointer follows a camera flight — the shop-collapsed zoom of a deploy (GitHub #602) starts
      // as the piece is picked up: the target tile and the dragged piece are judged again at the pointer
      if (flying && mode === 'prep' && drag.dragging) drag.refresh();
      if (board3d) {
        // [CUSTOM 2026-12-16] (owner, Samsung A34: "lets try lower resolution tilt only, since with 75% resolution i can see
        // fps increase") the board drawn smaller while the tilt turns (board3d/scene.js lowResMove)
        board3d.lowResMove = sideBy.k !== sideBy.to;
        if (board3d.lost) onBoard3dLost();
        else if (perfHud) { perfHud.watchPrograms?.(board3d.renderer); const t0 = performance.now(); board3d.render(cam, clock); b3Ms = performance.now() - t0; }
        else board3d.render(cam, clock);
      }
      syncOcclusion();   // [CUSTOM 2026-11-27] (render/occlusion.js)
      tiles.project(cam);
      updateBackdrop(clock);
      const tB0 = perfHud ? performance.now() : 0;
      if (mode === 'battle') {
        const renderT = interp.update(now / 1000);
        if (Number.isFinite(renderT)) {
          // [CUSTOM] (owner's report 2026-11-14) the keyed zones glide on the snapshots' clock, which stops with the battle
          if (!presentation.ended) ofx.zoneClock?.(renderT);
          processEvents(renderT);
          presentation.update(renderT, interp.newestT, dt);
          syncBattle(renderT);
          if (!presentation.ended) windUpAttacks(renderT);
          // [CUSTOM] skill projectiles the sim moves (赤刃明霄陈's dragon) as their official effects; the rest as drones
          ofx.funnelCounts?.(interp.funnelsAt(renderT));   // [CUSTOM] how many drones each 驭械术师 has beside it
          const drones = interp.dronesAt(renderT);
          const flown = ofx.drones?.(drones, (id) => views.get(id) || battleView(id));
          // [CUSTOM] (owner's request 2026-11-14: "use the game's now") 荒芜拉普兰德's wolves are only her official
          // projectiles (ofx drones / wolfStrike): the baked wolf head, violet streak and claw tear of drones.js are no
          // longer drawn for them, not even while her effects load
          const rest = drones.filter((d) => !(flown && flown.has(d.key)) && d.kind === 'dragon');
          droneLayer.update(rest, cam, presentation.step(dt));
          // the plugin effects run on the battle clock (render time of the snapshots: 1× / 2×, still while paused)
          const gdt = presentation.ended ? dt : ofxPrevT == null ? 0 : Math.min(opts.playbackTime ? Infinity : 0.25, Math.max(0, renderT - ofxPrevT));
          ofxPrevT = renderT;
          // [CUSTOM] (owner's request 2026-11-02) the units keep their state after the end: their looping plugin effects
          // (a running skill's) go on too (upstream stopped them: pluginFx.finish)
          pluginFx.update(gdt);
          if (!presentation.ended) pluginFx.sync(views.values());
          // [CUSTOM] (owner's request 2026-11-02) the ended field stays as it is (battlePresentation.js): its effects are
          // not cleared after two seconds any more
        }
      } else if (mode === 'prep') {
        droneLayer.update(null, cam, dt);   // [CUSTOM] a battle's drones fade out with it
        for (const [key, pd] of pending) {
          if (now - pd.t > DROP_PENDING_MS) {
            pending.delete(key);
            const v = views.get(key);
            if (v && v._home && (!dragState || dragState.key !== key)) v._tween = { fx: v.x, fy: v.y, fz: v.z, tx: v._home.x, ty: v._home.y, tz: v._home.z, t: 0 };
          }
        }
      }
      if (perfHud) battleMs = performance.now() - tB0;   // ([CUSTOM 2026-12-01] events, snapshots, syncing the views, wind-ups)
      // the field's clock: stopped once the battle has ended (the frozen field)
      const fieldDt = mode === 'battle' ? presentation.step(dt) : dt;
      // (赤刃明霄陈's dragon keeps its length once the battle has ended — its body stays put; every other trail runs on)
      if (ofx.player) ofx.player.holdTrails = mode === 'battle' && presentation.ended;
      const tU0 = perfHud ? performance.now() : 0;
      for (const [key, v] of views) {
        if (v._tween) {
          const tw = v._tween;
          tw.t = Math.min(1, tw.t + dt / 0.22);
          const k = 1 - (1 - tw.t) * (1 - tw.t);
          v.x = tw.fx + (tw.tx - tw.fx) * k; v.y = tw.fy + (tw.ty - tw.fy) * k; v.z = tw.fz + (tw.tz - tw.fz) * k;
          if (tw.t >= 1) v._tween = null;
        }
        // [CUSTOM 2026-11-26] the selected operator's slot row (view.setItemFocus): handed on when it changes or the view is new
        if (v._focusGen !== itemFocusGen && typeof v.setItemFocus === 'function') { v._focusGen = itemFocusGen; const on = isItemFocus(key); v.setItemFocus(on, on ? itemSrange : null); }
        v.update(fieldDt, cam, clock);
        if (v.remove) { dropView(key); if (mode === 'battle') gone.add(key); }
      }
      if (!penHidden) for (const v of penViews.values()) v.update(dt, cam, clock);
      if (leader && !leaderHidden) leader.view.update(dt, cam, clock);
      const tU1 = perfHud ? performance.now() : 0;
      // [CUSTOM] official effects after the units: an effect held on a bone (夕 S3's blade glow on her sword) follows
      // this frame's pose — updated before them it trailed the sword by a frame, far off in a fast swing (user report
      // 2026-10-17)
      if (mode === 'battle' || mode === 'prep') {
        // (owner's report 2026-11-06) the 沼泽 tiles' own effect; our sludge sheet steps aside while it plays
        ofx.mireTiles(stageRec);
        if (board3d && board3d.mireFx !== !!ofx.enabled) board3d.setMireFx(ofx.enabled);
        // (owner 2026-11-26) the blowers' own airflow (the game's tile_wind_01): our streaks step aside while it plays
        tiles.officialWind = ofx.blowerWind(tiles.blowers.filter((b) => (b.dev?.rangeTiles || [[b.row, b.col]]).some(([r, c]) => tiles.tile(r, c)?.drawn)));
        ofx.stealthFx(views.values(), stageRec);   // (owner's report 2026-11-06) each unit's own 隐匿 / 迷彩 effect (2026-11-25: and the 排气格栅's)
        ofx.goldenFx(views.values());    // (owner's report 2026-11-07) the elite pieces' golden shimmer in preparation
        ofx.wolfHeadsFx(views.values()); // (owner 2026-12-01) 伺夜's 狼群: a spectral head per 狼影 beyond the wolf
        ofx.airflowFx(views.values());   // (owner 2026-11-26) 气流's ATK up / down marks over the operators in a blower's lane
        ofx.effectBodies(views.values()); // (owner's report 2026-11-07) units drawn as an effect only (刺胄之弹)
        ofx.candleFx(views);              // [CUSTOM 2026-12-09] (owner: "Entelechias candle didn't show") 隐德来希's 心烛: her effects
        ofx.moteFx(views.values());       // (owner's report 2026-11-08) 魔王's 「微尘」: her talent's mote balls circling her
        ofx.flagFx(views.values());       // (owner's report 2026-11-07) 斩胄之剑 / 破胄之锤's invincible ribbon at rest
        ofx.update(fieldDt, cam);
      }
      const tU2 = perfHud ? performance.now() : 0;
      batchShadows(layers.shadow);
      tiles.update(dt);
      fx.update(fieldDt);
      stepClipBounds();
      impostors.flush();
      for (const h of halfLayers) h.update(app.screen.width, app.screen.height);   // ([CUSTOM 2026-11-26] halfFx)
      if (perfHud) { unitsMs = tU1 - tU0; ofxMs = tU2 - tU1; }
    } catch (err) {
      if (!frame.warned) { frame.warned = true; console.error('[render] frame failed', err); }
    }
  }
  app.ticker.add(frame);
  // render-cost probe (PIXI renders at UPDATE_PRIORITY.LOW = -25)
  let renderT0 = 0, renderMs = 0, renderLast = 0;
  const preRender = () => { renderT0 = performance.now(); };
  const postRender = () => { if (renderT0) { renderLast = performance.now() - renderT0; renderMs = renderMs * 0.9 + renderLast * 0.1; } };
  app.ticker.add(preRender, null, -24);
  app.ticker.add(postRender, null, -26);

  // ---- resize ---------------------------------------------------------------------------------------------------

  function resize() {
    if (destroyed) return;
    rectCache = null;
    const sz = size();
    const res = dpr();
    if (app.renderer.resolution !== res) app.renderer.resolution = res;
    app.renderer.resize(sz.width, sz.height);
    board3d?.resize(sz.width, sz.height, boardDpr());
    layoutBackdrop();
    const target = targetCamera(camKind, camOpts);
    if (camTo) camTo = target; else cam = target;
    tiles.project(cam, true);
  }
  let ro = null;
  if (typeof ResizeObserver === 'function') {
    ro = new ResizeObserver(() => { vpDirty = true; resize(); });
    setupCleanup.push(() => ro.disconnect());
    ro.observe(host);
  }
  // [CUSTOM 2026-11-25] (owner: "the first time operator is clicked, frame drop … find the reason") the canvas's page box,
  // kept until the page lays out anew (a resize, a scroll, the host's size): the underframe asked for it (tileScreen) while
  // the operator card was being built, which forced the browser to lay out the half-built card mid-render — the card's
  // first layout (its fonts' first text shaping included) ran twice in that frame
  const dropRect = () => { rectCache = null; };
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', dropRect, { passive: true });
    window.addEventListener('scroll', dropRect, { passive: true, capture: true });
    setupCleanup.push(() => { window.removeEventListener('resize', dropRect); window.removeEventListener('scroll', dropRect, { capture: true }); });
  }
  // a DPR change without a size change (window dragged to another monitor, zoom) must re-rasterise too; polled
  // per frame because not every browser fires a resize / matchMedia change for it
  let lastDpr = globalThis.devicePixelRatio || 1;
  layoutBackdrop();

  // ---- late assets, hidden tabs (public issue #8 item 5: operators drawn as image-less placeholders) ----------------------
  // The asset manifest (or the local-client one) arrived after views were built — a reload whose manifest fetch was slow or
  // failed — or changed under them — a room's cosmetic plugins, a personal one switched during a match, a plugin file that
  // fell back (DESIGN §32 P1a) — (assets.js onChange): every view re-resolves what it draws (UnitView.retryAssets: what it
  // could not draw, and a picture or model the manifest no longer names), the backdrop and the shadow follow the manifest
  // and the prep pieces re-read their item icons. The tab shown again: a manifest still missing is asked for again and
  // views without a model load it again at once (their bounded retries never run while hidden: no frames).
  function onAssets() {
    if (destroyed) return;
    retryBoard();
    loadShadow();
    loadMountains();
    if (pluginFx.source !== assets.manifest?.fx) {
      pluginFx.refresh();
    }
    if (mode === 'prep' && lastPrep) setPrep(lastPrep.ps, lastPrep.o);
    for (const v of views.values()) v.retryAssets?.();
    for (const v of penViews.values()) v.retryAssets?.();
    leader?.view.retryAssets?.();
  }
  const offAssets = typeof assets.onChange === 'function' ? assets.onChange(onAssets) : null;
  setupCleanup.push(() => offAssets?.());
  const onVisible = () => {
    // [CUSTOM 2026-12-02] (owner: "Maybe related to switching apps?") sent to the background mid-press, the press's up never
    // comes: it is let go of here, so the next tap is taken (drag.js pointerDown)
    if (!destroyed && globalThis.document?.visibilityState === 'hidden') { pendingPip = null; drag.reset(); return; }
    if (destroyed || globalThis.document?.visibilityState !== 'visible') return;
    retryBoard();
    if (assets.loaded === false && typeof assets.ready === 'function') assets.ready();
    for (const v of views.values()) v.retryAssets?.();
    for (const v of penViews.values()) v.retryAssets?.();
    leader?.view.retryAssets?.();
  };
  globalThis.document?.addEventListener?.('visibilitychange', onVisible);
  setupCleanup.push(() => globalThis.document?.removeEventListener?.('visibilitychange', onVisible));

  // ---- public API ---------------------------------------------------------------------------------------------

  view = {
    setStage,
    /** 设置「显示其他玩家的皮肤」 (docs/SKINS.md): whose pieces are this page's own — the rest lose their skin when
     * that switch is off. ui/fieldHost.js calls it with `store.get().me.playerId` on mount. */
    setMe,
    setSkins,
    setCamera,
    setSideBy,
    /** The side-by blend shown now (0…1) and its side. */
    sideBy: () => ({ k: sideBy.k, to: sideBy.to, dir: sideBy.dir }),
    setPrep,
    replayDeploys,
    /** Enemy preview pen: a list in m.private.nextEnemies shape, or null to empty it (setPrep does this itself). */
    setPen(list) { if (destroyed) return false; setPenList(Array.isArray(list) ? list : null); return true; },
    enterBattle,
    /** [CUSTOM 2026-12-21] Resolves once the effects of `units` (UnitInfo list) and the shared status effects have loaded,
     *  or after `ms` (ofx/battle.js preloadUnits); at once without the official effects. */
    preloadUnits(units, ms) { return !destroyed && ofx?.preloadUnits ? ofx.preloadUnits(units, ms) : Promise.resolve(); },
    finishBattle() { if (!destroyed && mode === 'battle') presentation.finish(); },
    pushSnapshot,
    pushEvents,
    /** [CUSTOM] fn(events) | null: given each batch of battle events as the board plays it (render clock). */
    setEventSink(fn) { eventSink = typeof fn === 'function' ? fn : null; },
    /**
     * Client-side combat glue (DESIGN §14): battle frames come from the local simulation (public/js/battle/runner.js)
     * every animation frame instead of the network, so the render clock trails them by ~2 frames (not the 100 ms
     * jitter buffer) and runs at the battle's game speed. `{ on: false }` restores the network settings.
     */
    /** [CUSTOM] Game seconds per real second of the battle clock (the audio's bank delays follow it). */
    battleRate() { return mode === 'battle' ? interp.rate : interp.defaultRate; },
    setLocalFeed(o) {
      const on = !!(o && o.on);
      const speed = Number(o && o.speed) > 0 ? Number(o.speed) : 2;
      interp.delay = on ? 0.034 : 0.1;
      interp.defaultRate = on ? Math.min(20, speed) : 2;
      interp.maxRate = on ? Math.max(8, speed * 1.5) : 8;
      return true;
    },
    highlightTiles(tilesList, style) {
      if (destroyed) return false;
      if (tilesList == null || (Array.isArray(tilesList) && !tilesList.length && style == null)) { clearHl(); return true; }
      const st = style ?? 'range';
      const key = hlKey(st);
      if (Array.isArray(tilesList) && tilesList.length) hlReq.set(key, { tiles: tilesList, style: st }); else hlReq.delete(key);
      drawHighlight(tilesList, st, key);
      syncLeaderHits();
      return true;
    },
    on(name, fn) {
      if (typeof fn !== 'function') return () => {};
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
      return () => listeners.get(name)?.delete(fn);
    },
    off(name, fn) { listeners.get(name)?.delete(fn); },
    /** Current prep piece under an unobstructed client point; resolve again when a hotkey is pressed. */
    pieceAtClientPoint(clientX, clientY) {
      if (destroyed || mode !== 'prep' || camKind === 'pen' || drag.dragging
        || !Number.isFinite(clientX) || !Number.isFinite(clientY)
        || document.elementFromPoint(clientX, clientY) !== canvas) return null;
      const p = canvasPoint({ clientX, clientY });
      return pieceAt(p.x, p.y)?.uid ?? null;
    },
    pieceScreenRect(uid) {
      let v = views.get('p:' + uid);
      if (!v) for (const x of views.values()) if (x.uid === uid || x.info?.uid === uid || x.id === uid) { v = x; break; }
      // a view built this frame is placed by its first update: before that its screen record is still (0, 0)
      if (!v || v.destroyed || !v.placed) return null;
      const b = v.bounds();
      const r = canvasRect();
      const left = r.left + b.x, top = r.top + b.y;
      return { left, top, right: left + b.width, bottom: top + b.height, width: b.width, height: b.height, x: left, y: top };
    },
    /**
     * [CUSTOM 2026-11-22] A bond gained layers from prep piece `uid` (m.layer's uid: a garrison's 驻守 gain): the game's
     * ball flies from it to the bond bar (ofx/battle.js bondFly). → false when it is not on the field / bench here;
     * [CUSTOM 2026-11-25] true when it is, even with the effects off (screens/game.js plays the stack sound then: the
     * game's sound goes with the tile, not with the effect being drawn).
     */
    bondFly(uid, onEmit = null) {
      if (destroyed || (mode !== 'prep')) return false;
      const v = views.get('p:' + uid);
      if (!v || v.destroyed || !Number.isFinite(v.x)) return false;
      // [CUSTOM 2026-11-26] `onEmit`: the stack sound, played as the ball is created (ofx/battle.js bondFly) — at once with
      // the effects off
      if (!ofx.bondFly({ x: v.x, y: v.y, z: v.z || 0 }, bondAnchorBoard, onEmit) && typeof onEmit === 'function') {
        try { onEmit(); } catch { /* cosmetic */ }
      }
      return true;
    },
    pieceArt(uid) {
      let v = views.get('p:' + uid);
      if (!v) for (const x of views.values()) if (x.uid === uid || x.info?.uid === uid || x.id === uid) { v = x; break; }
      if (!v || v.destroyed) return null;
      return { picture: v._pic?.url ?? null, pictureState: v._pic?.state ?? null, model: v._resolved?.skel ?? null, shown: v._actorEntry?.skel ?? null };
    },
    /**
     * Screen geometry of a BOARD-space tile (in the Final Assault prep: where that board tile is drawn on the boss
     * field). `mirror` = the prep field is mirrored (the right-hand player): a screen-right swipe is board LEFT.
     */
    tileScreen(row, col) {
      if (destroyed || !Number.isInteger(row) || !Number.isInteger(col)) return null;
      const d = mode === 'prep' ? prepXf.toDisp(row, col) : { row, col };
      // Final Assault prep: a board tile that does not land on the boss field (a range reaching past it) has no screen
      // place there (the same rule as the highlights, render/prepfield.js tilesToDisp)
      if (mode === 'prep' && prepXf !== IDENTITY && !tilesToDisp(prepXf, [[row, col]]).length) return null;
      const z = heightAt(d.row, d.col);
      const r = canvasRect();
      const c = cam.project(d.col, d.row, z);
      if (!c || !Number.isFinite(c.x) || !Number.isFinite(c.y)) return null;
      const corner = (dx, dy) => { const p = cam.project(d.col + dx, d.row + dy, z); return [r.left + p.x, r.top + p.y]; };
      return { x: r.left + c.x, y: r.top + c.y, s: c.s, poly: [corner(-0.5, 0.5), corner(0.5, 0.5), corner(0.5, -0.5), corner(-0.5, -0.5)], mirror: mode === 'prep' && prepXf.mirror };
    },
    /**
     * True when the view itself stripes range previews ('facing' / 'selRange' / 'range' groups) under the units (the 2D
     * board): the direction wheel then needs no striped overlay of its own (it would cover the units).
     */
    stripesUnder() { return !destroyed; },
    /** Where the prep pieces are shown: { kind: 'board'|'bossPrep', side: 'L'|'R', mirror } (render/prepfield.js). */
    prepField() { return { kind: prepXf.kind, side: prepXf.side, mirror: prepXf.mirror }; },
    /**
     * [CUSTOM 2026-11-26] (owner: "For items equipped by operator, make them non tappable. When the operator is tapped, that's
     * when the item is tappable … Third slot is skill range icon") the operator the player tapped (its underframe / card
     * open): `focus` { uid } an own piece, { uid, mapChar: true } a read-only map character, { unitId } a battle /
     * teammate unit, null none. Only its equipped-item plates take presses ('itemClick'); `srange` { on, icons: { on, off } }
     * puts the skill-range toggle in its row's third slot ('skillRangeClick'), null none (render/units.js _layoutSlots).
     */
    setItemFocus(focus, srange = null) {
      const f = focus && (focus.unitId != null || Number.isInteger(focus.uid))
        ? { uid: Number.isInteger(focus.uid) ? focus.uid : null, unitId: focus.unitId ?? null, mapChar: focus.mapChar === true } : null;
      const sr = f && srange ? { on: !!srange.on, icons: srange.icons ? { on: srange.icons.on || null, off: srange.icons.off || null } : null } : null;
      if (JSON.stringify([f, sr]) === JSON.stringify([itemFocus, itemSrange])) return;
      itemFocus = f; itemSrange = sr; itemFocusGen++;
    },
    /** [CUSTOM 2026-11-27] What of the focused operator's slot row is under a client point: 'item' | 'srange' | 'empty' |
     *  null (screens/game.js: a press there keeps the selection and the card, like the underframe's buttons) */
    itemSlotAtClient(clientX, clientY) {
      if (destroyed || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return null;
      const p = canvasPoint({ clientX, clientY });
      return focusSlotAt(p.x, p.y)?.kind || null;
    },
    holdPiece(uid, tile) {
      if (destroyed || !Number.isInteger(uid)) return false;
      if (!tile || !Number.isInteger(tile.row) || !Number.isInteger(tile.col)) { held.delete(uid); return true; }
      const w = boardWorld(tile.row, tile.col);
      held.set(uid, w);
      const key = 'p:' + uid;
      const v = views.get(key);
      if (v && !v.destroyed && (!dragState || dragState.key !== key)) {
        v._home = w;
        if (Math.abs(v.x - w.x) + Math.abs(v.y - w.y) + Math.abs(v.z - w.z) > 1e-3) v._tween = { fx: v.x, fy: v.y, fz: v.z, tx: w.x, ty: w.y, tz: w.z, t: 0 };
        v.lift = 0;
      }
      return true;
    },
    /** Show a prep piece facing a BOARD-space direction (drawn mirrored on the right half of the Final Assault prep). */
    setPieceDir(uid, dir) {
      const v = views.get('p:' + uid);
      if (!v || v.destroyed || typeof v.setDir !== 'function' || typeof dir !== 'string') return false;
      v.setDir(prepXf.dirToDisp(dir.toUpperCase()));
      return true;
    },
    setSettings(s) {
      if (!s || typeof s !== 'object') return;
      const g0 = gfxOf(settings), scale0 = settings.resolution;
      if (typeof s.damageNumbers === 'boolean') settings.damageNumbers = s.damageNumbers;
      if (typeof s.officialDamageNumbers === 'boolean') settings.officialDamageNumbers = s.officialDamageNumbers;
      if (typeof s.ammoEnergyCount === 'boolean') settings.ammoEnergyCount = s.ammoEnergyCount; // the units read it every frame (ctx.settings)
      // 设置「显示其他玩家的皮肤」 (docs/SKINS.md): the views already up keep the appearance they were built on, so the
      // ones the new choice changes are dropped and rebuilt from their own info on the next frame
      if (typeof s.otherSkins === 'boolean' && s.otherSkins !== settings.otherSkins) {
        settings.otherSkins = s.otherSkins;
        refreshSkins();
      }
      // 设置「省电模式」 and its neighbours / 「渲染分辨率」 (public/js/graphics.js): the units, the effects and the HUD read
      // settings.gfx every frame; what was built from it is redone here (the board, the effects' switches, the resolution).
      if (s.gfx && typeof s.gfx === 'object') settings.gfx = s.gfx;
      else if (typeof s.officialFx === 'string') {   // (the old 官方特效 switch of the studio console: only its stack rule since 2026-12-06)
        settings.gfx = { ...g0, fxStacking: s.officialFx === 'lite' };
      }
      if (typeof s.powerSaver === 'boolean') settings.powerSaver = s.powerSaver;
      if (s.resolution > 0) settings.resolution = s.resolution;
      const g = gfxOf(settings);
      if (g.fxStacking !== g0.fxStacking || g.liteFx !== g0.liteFx) syncOfficialFx();
      if (g.gpuAccel !== g0.gpuAccel || g.cpuThreads !== g0.cpuThreads) applyGpuFeatures();   // [CUSTOM 2026-11-30]
      if (g.board3d !== g0.board3d && boardPref === 'auto') view.setBoardMode(g.board3d === false ? '2d' : '3d').catch(() => {});
      if (g.halfFx !== g0.halfFx) syncHalfFx();
      if (g.boardAnim !== g0.boardAnim) { try { board3d?.setAnimMode?.(g.boardAnim); } catch { /* cosmetic */ } }
      if (g.boardCache !== g0.boardCache) { try { board3d?.setReuse?.(g.boardCache !== false); } catch { /* cosmetic */ } }   // [CUSTOM 2026-12-06]
      if (settings.resolution !== scale0) resize();
    },
    resize,
    /** [CUSTOM 2026-11-26] A dialog covers the field (screens/game.js): draw it at COVER_SCALE of its resolution, or back. */
    setCovered(on) {
      const k = on ? COVER_SCALE : 1;
      if (destroyed || k === coverScale) return;
      coverScale = k;
      resize();
      // ([CUSTOM 2026-11-26] owner: "when the settings opens up, the map turns black for a moment") a resized WebGL canvas is
      // cleared, and the next frame waited for the held field's turn: both canvases are drawn again at once
      try { frame(); app.render(); } catch { /* the next frame draws it */ }
    },
    /** Dev / settings: switch the board layer ('3d' loads three.js + the art when available; '2d' = atlas board). */
    async setBoardMode(m) {
      if (destroyed) return false;
      if (m === '2d') { recover.off = true; clearTimeout(recover.timer); disable3d(); return false; }
      recover.off = false; recover.tries = 0;
      if (board3d) return true;
      if (!webgl2Available(true)) return false; // an explicit request: a slow GPU is the caller's choice
      const [THREE, pack] = await Promise.all([loadThree(), loadBoardPack(assets)]);
      return enable3d(THREE, pack);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (perfHud) perfStatsOn(false);   // ([CUSTOM 2026-12-01] the next field view counts again with its own canvases)
      perfHud?.destroy();
      globalThis.removeEventListener?.('sp-perf', onPerf);
      try { ro?.disconnect(); } catch { /* ignore */ }
      try { offAssets?.(); } catch { /* ignore */ }
      globalThis.document?.removeEventListener?.('visibilitychange', onVisible);
      removeInput();
      offShadow?.();
      signal?.removeEventListener('abort', onAbort);
      app.ticker.remove(frame);
      app.ticker.remove(preRender);
      app.ticker.remove(postRender);
      clearTimeout(recover.timer);
      cancelReplay();
      drag.reset();
      for (const k of [...views.keys()]) dropView(k);
      clearPen();
      holdScene(false); // no scene any more: the quiet budget may free the skeletons (lobby / room / result)
      try { fx.destroy(); } catch { /* ignore */ }
      try { ofx.clear(); } catch { /* ignore */ }
      try { ofx.player.destroy(); } catch { /* ignore */ }   // ([CUSTOM 2026-12-02] the effects' worker and stream go with the view)
      pluginFx.destroy();
      try { tiles.destroy(); } catch { /* ignore */ }
      try { impostors.destroy(); } catch { /* ignore */ }
      listeners.clear();
      try { board3d?.destroy(); } catch { /* ignore */ }
      board3d = null;
      try { board3dCanvas?.remove(); } catch { /* ignore */ }
      releaseGl(app.renderer);
      try { app.destroy(true, { children: true, texture: false, baseTexture: false }); } catch { /* ignore */ }
      canvas.remove();
    },
    stats() {
      return {
        fps: Math.round(fps * 10) / 10, frameMs: Math.round(frameMs * 100) / 100, cpuMs: Math.round(cpuMs * 100) / 100, renderMs: Math.round(renderMs * 100) / 100, mode, units: views.size, impostor: impInterval, impostorAtlas: { ...impostors.stats }, boardArt: tiles.artInUse,
        board3d: board3d ? { on: true, ...board3d.stats(), losses: recover.count } : { on: false, error: board3dError, recovering: !!recover.timer, losses: recover.count },
        pen: penViews.size, penHidden, prepField: prepXf.kind === 'bossPrep' ? prepXf.side : null, powerSaver: settings.powerSaver ?? null, culled: culledCount,
        ...fx.counts, spine: assets.spine?.stats ? assets.spine.stats() : null, renderT: interp.renderT, rate: interp.rate,
        buffered: interp.size, camera: cam.params(), leak: leakStats(), gpuSkin: gpuSkinStats(), poseWorker: poseRemote().stats(),
      };
    },
    /**
     * [CUSTOM 2026-11-29] (owner: "moving model rendering to GPU. See if performance/heat improves on phone") the unit
     * models drawn by the GPU (render/gpuSkin.js) on / off, live — each model follows at its next pose — and kept for the
     * rest of the page (the kept choice is 设置「画面预设」 GPU蒙皮). No argument: the state.
     */
    gpuSkin(on) {
      if (on === undefined) return gpuSkinStats();
      GPU_SKIN.enabled = !!on;   // ([CUSTOM 2026-11-30] this page only: the setting is 设置「画面预设」 GPU蒙皮)
      return gpuSkinStats();
    },
    /**
     * [CUSTOM 2026-12-01] (owner: "Deform GPU go") a dev hook: the models' deform keyframes blended by the GPU
     * (render/gpuSkin.js GPU_SKIN.deform) on / off for this page, live — off: blended on the CPU as before r641.
     */
    gpuDeform(on) {
      if (on !== undefined) GPU_SKIN.deform = !!on;
      return gpuSkinStats();
    },
    get mode() { return mode; },
    /** Dev hooks (demo / tests). */
    debug: {
      app, get cam() { return cam; }, get board3d() { return board3d; }, tiles, views, penViews, get leader() { return leader; }, interp, fx, ofx, ctx, drag, get camKind() { return viewKind(camKind, camOpts); },
      promotions, landings, get replaying() { return !!replayTimer; },
      // picking (render/pick.js) at canvas px: the prep piece / battle view / pen view there, the ground tile under it
      pick: { pieceAt, mapCharAt, battleUnitAt, penUnitAt, groundTile, solidTile: (x, y) => pickTileSolid(cam, x, y, heightAt, tiles.levels) },
    },
  };
  // All teardown dependencies now exist. Aborting during either asset wait immediately releases
  // the renderer, ticker and listeners; late shared asset results see destroyed and do nothing.
  setupCleanup.length = 0;
  onAbort = () => view.destroy();
  signal?.addEventListener('abort', onAbort, { once: true });
  signal?.throwIfAborted();
  await withTimeout(artPromise, 2500, signal);
  if (want3d) await withTimeout(boardReady, 6000, signal);
  signal?.throwIfAborted();
  return view;
  } catch (err) {
    if (view) view.destroy();
    else {
      destroyed = true;
      for (const dispose of setupCleanup.reverse()) { try { dispose(); } catch { /* continue cleanup */ } }
    }
    throw err;
  }
}

// [CUSTOM 2026-11-29] (see rotateBatchPools(P) in createApp) PIXI's BatchRenderer keeps one pool of packed geometries, reused from flush 0
// every frame (onPrerender resets _flushId); here each renderer cycles through BATCH_FRAMES pools, one per frame.
const BATCH_FRAMES = 3;
export function rotateBatchPools(P) {
  const BR = P && P.BatchRenderer;
  if (!BR || !BR.prototype || BR.prototype._spRotating) return false;
  const orig = BR.prototype.onPrerender;
  if (typeof orig !== 'function') return false;
  BR.prototype._spRotating = true;
  BR.prototype.onPrerender = function () {
    orig.call(this);
    try {
      if (!this._packedGeometries || typeof this.geometryClass !== 'function') return;
      let sets = this._spPools;
      if (!sets) sets = this._spPools = { i: 0, list: [{ g: this._packedGeometries, n: this._packedGeometryPoolSize }] };
      const cur = sets.list[sets.i];
      cur.g = this._packedGeometries; cur.n = this._packedGeometryPoolSize;
      sets.i = (sets.i + 1) % BATCH_FRAMES;
      let next = sets.list[sets.i];
      if (!next) next = sets.list[sets.i] = { g: [new this.geometryClass(), new this.geometryClass()], n: 2 };
      this._packedGeometries = next.g; this._packedGeometryPoolSize = next.n;
    } catch { /* keep PIXI's own pool */ }
  };
  const origDestroy = BR.prototype.destroy;
  BR.prototype.destroy = function () {
    const sets = this._spPools;
    if (sets) for (let k = 0; k < sets.list.length; k++) {
      const set = sets.list[k];
      if (!set || set.g === this._packedGeometries) continue;
      for (let j = 0; j < set.n; j++) try { set.g[j]?.destroy(); } catch { /* gone */ }
    }
    this._spPools = null;
    return origDestroy.call(this);
  };
  return true;
}
