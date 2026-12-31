// render/units.js — per-unit views for battle units and prep pieces (DESIGN §9).
//
// UnitView = shadow sprite (shadow layer) + body container (depth-sorted unit layer: elite aura, Spine actor or
// the avatar-in-rarity-diamond fallback) + HUD container (bar layer: HP bar with delayed "ghost" damage, SP bar
// with ready glow / draining skill bar — an ammo skill's segmented magazine, with its count under it when 设置「弹药数量」
// is on (PR #552) —, tier chip, status icons, blocked marker). The fallback shows at once and
// cross-fades to the Spine model when it has loaded (the game never blocks on Spine); an optional local-client model
// (assets.js spineEntry `fallback`, DESIGN §13: 灼热源石虫 / 炽焰源石虫) falls back to the web model first; that web alias
// (the plain 源石虫) is drawn tinted toward the slug's own colours (ALIAS_TINT). A model that failed or timed out is
// loaded again after SPINE_RETRY_MS (bounded), and `retryAssets()` re-resolves a view's picture and model when the
// asset manifest arrives after the view was built or the tab is shown again (render/app.js; public issue #8 item 5:
// after a reload whose manifest was slow or failed, every operator stayed the image-less placeholder for good) — and
// whenever the manifest changes under a view that is already drawn (a room's cosmetic plugins arriving after the board
// was built — a reconnect, a spectator joining a match —, a personal plugin switched during a match, a plugin file that
// failed and fell back: DESIGN §32 P1a): a picture or model other than the one the manifest names now is loaded again
// (the new model replaces the old in place, like a Front ⇄ Back swap); a load begun while the tab was hidden and still
// in flight SPINE_STUCK_MS after it is shown again is started again (assets.js spine.restart: GitHub #68, such a load
// may never settle — its view stayed the placeholder). Every bar is a tinted Texture.WHITE sprite, so HUDs batch into
// few draw calls.
//
// Placement: feet anchored at world (x, y, z); scale = camera px-per-tile at the feet × UNIT.modelScale, so
// chibis shrink with distance like the original. An enemy's model is also scaled by its official prefab factor
// (enemies.json `modelScale`, user playtest #6 item 9: the official battle prefab shrinks e.g. 威龙 to 0.16 / 0.27 of
// the standard size — tools/build-data.mjs MODEL_SCALES; `enemyModelScale`). Operators and summons face their deploy direction `dir`
// (research 09 §1.2, DESIGN §3: UP|RIGHT|DOWN|LEFT, chosen with the direction wheel; UnitInfo / piece `dir`, else
// the legacy `facing` ±1): the Back model for UP (when one exists, research 07 §5.5), the Front model for RIGHT and
// DOWN, mirrored for LEFT; the orange ground wedge "›" of prep board pieces points along `dir` (rotated on the ground
// plane). `setDir(dir)` re-orients a live view (swapping Front ⇄ Back without a fallback flash). Enemies flip by the
// sign of their horizontal velocity (with hysteresis). A dead or knocked-out operator facing UP falls and lies with its
// Front model — 131 of the 135 Back skeletons have no Die clip (GitHub issue #25: the Back model went on with its
// attack loop under the redeploy ring) — and stands up again with the Back model (`_wantsBack`, `_syncModel`).
//
// Knocked-out operators (user playtest #4 item 9, b.snap `down`): `setDown([id, respawnAt, respawnTime, state, row,
// col])` keeps a dead operator on the tile it lies on (row / col: where it fell, or its home — sim Battle._layBody,
// player report F5 after 0.1.0) in its knocked-down pose — the Spine Die clip played once and held on its last
// frame (the collapsed / kneeling pose with closed eyes; the Front model's for one facing UP unless its Back skeleton has its own Die clip, see above), slightly
// greyed — with a redeploy ring above its head:
// a dark disc, a mint arc filling as the respawn timer runs and the seconds left; once the timer is done and it still
// waits, a full amber ring with "DP" (not enough DP) or a red ring with "!" (its tile is taken). `onDeploy` (the
// redeploy) plays the deploy clip and restores the normal look; `setDown(null)` on a dead view lets it fade out.
// An operator that enters a battle already knocked out (联防, user playtest #5 item 2: sim 'die' reason 'forcedExit')
// falls with its clip like any knock-out ([CUSTOM 2026-12-08] the game's footage; render/app.js — `die(true)`, straight to
// the held end, only for an event that comes late).
// Prep landings (PR #416 by @Cromemadnd): `land()` plays a prep piece's deploy clip (Start) again with its landing sound
// — the round start's replay of the own board (render/app.js replayDeploys), a purchase, a move onto or across the board.
// One landing, one sound: a piece whose Start still plays (on its model, owed to a model still loading, or cued less than
// a clip ago) keeps it and sounds nothing more, and only an idle prep piece is ever pulled into it — never a battle unit
// or one in an attack, skill, death or form clip. The sound is `ctx.audio.deployCue` (public/js/audio.js: the unit's own
// battle deploy sound through the SFX volume and mute, in landing voices of its own that hand the oldest one's voice to
// the newest instead of dropping it); `onDeploy` itself — the sim's 'deploy' events — stays silent:
// audio.handleBattleEvents sounds those.
// Enemy modes (the `form` of a sim fx — shared/protocol.js fxForm — → `setForm(form, fx)`): 掠海漂移体 dropping to 爬行模式
// (user playtest #5 item 1) plays its skeleton's 'Change' clip once, then the crawl set (*_02); 暴鸰 flies on without its
// bomb (*_2) after the drop (feedback D4); 转译基底's forms, the 逐火 embers, 再生's puppet, the leaders' 重生 and 守墓石像
// likewise (user report after 0.1.0) — FORMS; an operator's form is a 傀儡师's 替身 (GitHub issue #44). A view built later
// (`info.form` = UnitInfo `form`, the sim's current form, through render/app.js renderInfo) starts in the mode; a dead
// view keeps the form it died in (`_dieForm`) for a model built while it lies down.
// Element gauges (b.snap `elem` → sample `el` / `elFill` / `elUntil` / `elDur`): the game's own EP meter — the HUD
// plugins char_ep_slider / enemy_ep_slider of arts/ui/[uc]battlecommon.ab, drawn from their sprites (public/assets/ui/
// battle/ep/, extracted from the client) at the prefab's place, size and colours over the unit's feet: a ring whose
// white fill (Image Filled, Radial 360 from the top) is the 元素值 left; operators with the element's icon in the
// middle, enemies a smaller plain disc. See _updateElementBar / EP_RING.
//
// ItemView renders hand items as a floating icon plate; DeviceView renders battle devices (crates) as 3D boxes
// with an HP bar once damaged.
//
// Cost control (low-end devices): a unit whose body is outside the viewport (`ctx.viewport()`, with a margin) is not
// animated or drawn at all (its clock catches up, ≤ 0.5 s, when it comes back); `opts.lod: 'idle'` (the enemy preview
// pen: idle loops only) animates through the impostor atlas every 2nd frame with 设置「画面预设」 待战敌人半速
// (public/js/graphics.js penHalfRate), every frame while the enemy preview camera looks at it. An impostor's slot is sized from every clip the unit can play (`impostorBox`, GitHub #542: a slot sized
// from the first pose drawn cut 野鬃's idle flag and 浊心斯卡蒂's S3 flight, and what crossed its edge was left in the
// neighbouring slots); its skeleton's clips are measured once, a few frames after the model loads (spine.js clipBounds) —
// until then the unit is drawn directly —, and a clip too large for the box is drawn directly while it plays.
//
// Picking is by tile (render/pick.js, user playtest #4 item 1): views carry no hit shapes; `bounds()` is the drawn body's
// screen rect for tooltips and overlays (view.pieceScreenRect). A dragged (lifted) item plate is drawn centred on its
// ground point, i.e. on the pointer (render/app.js).

import { attackFacing } from './faceFlags.js';
import { MoteRing } from './motes.js';
import { UF, ANIM } from '../../../shared/constants.js';
import { SpineActor } from './spine.js';
import { skillAttackMode } from './skillAttack.js';
import { MANIFOLD, isManifold, manifoldCopyForm, manifoldAttackForm } from './manifold.js';
import { diamondTexture, shadowTexture, fxAtlas, tierChip, statusTexture, itemTexture, slotTexture, hudRings, ringArc, downLabel } from './textures.js';
import { COLORS, TIER_COLORS, ELITE_ITEM_COLOR, ENEMY_FRAME, UNIT, PROJ, MODEL_VS_GAME, statusIconKey, statusIconSuppressed } from './style.js';
import { drawCrate, rowDepthKey, ROW_KEY, deviceBoxOf, DEVICE_BOX } from './tiles.js';
import { maskPieces } from './occlusion.js';   // [CUSTOM 2026-11-27] barricades hide the units behind them (3D board)
import { startAtkInterval, nextAtkInterval, clampAtkInterval } from './attackRate.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const DIRS = ['UP', 'RIGHT', 'DOWN', 'LEFT'];
/** Deploy direction of an ally from a UnitInfo / piece: `dir` (any case), else the legacy `facing` sign. */
export function unitDir(info) {
  const d = typeof info?.dir === 'string' ? info.dir.toUpperCase() : null;
  if (d && DIRS.includes(d)) return d;
  return info?.facing === -1 ? 'LEFT' : 'RIGHT';
}
/**
 * Official size factor of an enemy's model (enemies.json `modelScale`: its battle prefab's scale / the standard 0.27;
 * 1 when absent or unusable) — applied on top of UNIT.modelScale to the skeleton and to the head (bar) height.
 */
export function enemyModelScale(rec) {
  const k = Number(rec && rec.modelScale);
  return Number.isFinite(k) && k > 0.05 && k < 20 ? k : 1;
}
/**
 * Vertical stretch of an enemy's model on top of `enemyModelScale` (enemies.json `modelScaleY`, the official battle
 * prefab's `Graphic` scale sy ÷ sx; 1 when absent or unusable). `modelScale` only carries the horizontal product of
 * Graphic / FaceSwitcher / Spine, so a model whose prefab has a non-uniform scale is drawn too short without this.
 * Two enemies have one — 帝国炮火先兆者 and 帝国炮火中枢先兆者 at 1.263 (Graphic (0.19, 0.24, 0.24): the official draws
 * them 26 % taller than their width implies); a sweep of all 242 readable enemy prefabs found no other
 * (tools/local-extract/enemy_model_offsets.py, docs/research/12 §3.1; PR #211 by @xcdoge).
 */
export function enemyModelScaleY(rec) {
  const k = Number(rec && rec.modelScaleY);
  return Number.isFinite(k) && k > 0.2 && k < 5 ? k : 1;
}
/**
 * Seconds of the death clip of a manifest Spine entry (`anims.die`, else a 'Die' clip, as SpineActor.dieClip; its
 * `animations` duration), 0 when it has none — 131 of the 135 operator Back models (GitHub issue #25).
 */
/** Whether a skeleton can show a stun itself: a Stun clip (any 'Stun…' clip) or a Die clip to hold. */
export function backStunClip(entry) {
  const durs = entry && entry.animations && typeof entry.animations === 'object' ? entry.animations : null;
  if (!durs) return false;
  return Object.keys(durs).some((k) => /^([AB]_)?Stun/.test(k)) || dieClipDur(entry) > 0;
}

export function dieClipDur(entry) {
  const durs = entry && entry.animations && typeof entry.animations === 'object' ? entry.animations : null;
  if (!durs) return 0;
  const name = (entry.anims && typeof entry.anims.die === 'string' && entry.anims.die) || 'Die';
  const d = Object.hasOwn(durs, name) ? Number(durs[name]) : NaN;
  return Number.isFinite(d) && d > 0 ? d : 0;
}
/**
 * render/app.js syncBattle's step for one view and its interpolated sample `s` at render time `t`: a living view (or a
 * device) takes the whole sample; a dying one only the position — its DIE window in the snapshots; one shown alive
 * again (redeployed without an event) stands up first.
 */
export function syncView(v, s, t) {
  if (v.alive || v.info?.kind === 'device') v.sync(s, t);
  else if (v.dying > 0) { if (typeof v.followSample === 'function') v.followSample(s, t); else { v.x = s.x; v.y = s.y; } }
  else if (s.anim !== ANIM.DIE && s.hp > 0) { v.revive?.(); v.sync(s, t); }
}
/** World step (x = col, y = row) of a direction. */
export const DIR_STEP = Object.freeze({ UP: [0, 1], RIGHT: [1, 0], DOWN: [0, -1], LEFT: [-1, 0] });
const nowMs = () => (globalThis.performance ? globalThis.performance.now() : Date.now());
/** Units with no art in the game data drawn as an ice diamond: 圣聆初雪 S2's frozen protection point (保护目标（冻结状态）, PRTS
 *  无头像; data/assets.json has no avatar or model for it, so the token fallback showed 圣聆初雪's own face) — the marker of a
 *  frozen gate. */
const ICE_TOKENS = new Set(['token_10058_sbell2_icetgt']);
/**
 * Units that never show an HP bar: 琳琅诗怀雅's 香槟炸弹 — PRTS 香槟炸弹 备注 "即使自身生命值未满，模型下方也不会显示生命值槽"
 * (the owner's report of 2026-10-08, 「香槟会掉血，会被治疗」: the bar showed every change). Only the bar: its HP, the
 * damage it takes (活性源石 hurts what stands on it) and healing are unchanged — no source makes it invulnerable.
 */
// [CUSTOM] (user report 2026-10-30) + 望's 棋子: no HP to lose (op-wang.js stoneKit), no bar
/** The bars' dark background (and its 1 px border). */
const BAR_BG_ALPHA = 0.85;
const NO_HP_BAR = new Set(['token_10031_swire2_gdtrap', 'token_10064_wang_stone1']);
const ICE_FRAME = 0x9fe6ff;
/** How long a view waits for its avatar before showing the image-less placeholder diamond. */
const PIC_WAIT_MS = 400;
/**
 * Waits (ms, real time) before a view loads its Spine model again after the load failed or timed out (assets.js, 20 s)
 * — bounded: after the last one the view keeps its diamond until `retryAssets` (a manifest that arrived late, the tab
 * shown again). Counted from the failure; a hidden tab runs no frames, so nothing is retried while hidden.
 */
export const SPINE_RETRY_MS = Object.freeze([2000, 6000, 15000, 30000]);
/** A view this young (ms) whose model is already cached shows it outright, no cross-fade from the diamond (_acquireSpine). */
const FRESH_VIEW_MS = 250;
/**
 * A Spine load begun while the tab was hidden and still in flight this long (ms, real time) after the tab is shown again
 * is started again (`retryAssets` arms it, `update` fires it; GitHub #68: such a load — a request the hidden tab left
 * hanging — may never settle, and the view stayed the placeholder). A load that finishes within it is never doubled.
 * [ASSUMED] the length: a healthy load finishes within a few seconds once the tab is visible.
 */
export const SPINE_STUCK_MS = 5000;
/**
 * Seconds a prep landing (UnitView.land) counts as playing when the model's Start clip length is unknown (no manifest entry
 * yet): the operators' Start clips run 0.77–1.2 s, most of them 1 s (data/assets.json). [ASSUMED]
 */
export const START_CLIP_FALLBACK = 1;

/** Heights above this count as standing on a raised top (bench pads are the lowest raised tiles, 0.16). */
const RAISED_Z = 0.12;
/** [CUSTOM] Longest wait (game s) of a 秘术师's charge action for its model / deploy clip (deferCharge). */
const CHARGE_WAIT = 3;
/**
 * Flying units hover this many tiles up (PR #211 by @xcdoge; the owner's decision of 2026-10-06;
 * docs/research/12-flying-visuals-official.md): an enemy flyer above the road (z 0) whatever tile it crosses — a raised
 * block under it is no step (GitHub #277) —, an operator or summon above its tile.
 *
 * The official client's fly offset is a **single constant, `Vector3(0, 0.35f, 0)`**: `Torappu.Battle.CharacterAnimator`'s
 * constructor stores it in the instance field at +0x114 (`GameAssembly.dll` 0x180600555 reads the constant at 0x186a78a50 =
 * 0x3EB33333; x and z are 0), and `_SetFlyMountPointOffset` / `_SetFlyHitOffset` add it to the mount / hit transforms
 * while the unit flies and add its negation when it lands (the sign flips through the −0.0 mask at 0x186a77e00). It is
 * model-independent: no store to that field exists anywhere in the binary except the constructor.
 *
 * `0.35` is that constant in the client's own (character) space, whose unit is the standard battle-prefab scale **0.27**
 * (our `enemies.json modelScale` is a multiple of it — units.js `enemyModelScale`), so the lift is **0.35 / 0.27 ≈ 1.3
 * tiles** [ASSUMED: the hierarchy that yields the 1 / 0.27 factor]. An official screenshot (帝国炮火先兆者 over a tile)
 * measures the same: the drone's art bottom sits 1.2–1.4 tiles above the ground it crosses.
 *
 * **No per-model term** — (a) the binary never rewrites the offset; (b) the battle prefabs carry no per-model vertical
 * correction for flyers (their `Graphic` node sits at local (0,0,0), or at the (0,−0.2,−0.06) their ground-unit prefab
 * family shares — unrelated to how far each model's art hangs below its pivot). So a model whose art hangs below its
 * origin keeps that hang in the official too: 妖怪 flies with its rotors ≈ 0.9 tiles up, 帝国炮火先兆者 with its art
 * bottom ≈ 1.3. It replaced a flat 0.32 (player report 2026-10-05: 无人机等飞行单位位置明显偏低 — every flyer was ~1 tile
 * too low). The shadow stays on the ground under the unit; the HP bar, damage numbers, projectile hits and skill rings
 * ride the body (`hover`); range highlights are tiles.
 */
export const FLY_HOVER = 1.3;

/**
 * [CUSTOM] (owner's report 2026-11-17) A lift of `h` tiles up a drawn model (it faces the camera): its world parts along
 * the camera's up (basis u) written to `out` as hoverX / hoverY / hover — straight up the screen by h × the px per tile
 * there, at the same depth, so it neither grows toward the far rows nor slides sideways.
 */
export function liftVector(cam, h, out) {
  const u = h && typeof cam?.basis === 'function' ? cam.basis().u : null;
  if (!u) { out.hoverX = 0; out.hoverY = 0; out.hover = h || 0; return out; }
  // [CUSTOM] (owner's decision 2026-11-18: "the flying enemies are way too tall … the height lift should be at an angle due
  // to the perspective, but there should still be zero drift") the lift keeps the camera's up (the client adds its fly
  // offset in the model's own, camera-facing space: tilted in the world, straight up the screen — no drift off the
  // shadow, 2026-11-17), and its length is a world lift of h seen from the camera: h × u[2], the part of the world's up
  // along the camera's up (FLY_HOVER's 1.3 measured as tile depths on the official screenshot). The full h along u drew
  // it 1 / u[2] times too tall
  const L = h * Math.max(0, u[2]);
  out.hoverX = L * u[0]; out.hoverY = L * u[1]; out.hover = L * u[2];
  return out;
}
/**
 * [CUSTOM] (owner's report 2026-11-06: 蒂比 stayed on the ground in her S2) 起飞 (UF.LIFTOFF): the official client raises
 * the model — her battle prefab (charpack char_4191_tippi) gives the S*_TakeOff / S*_Landing modes the buff
 * `tippi_height_ctrl[tween]` with height_duration 0.8333 s, to the skills' `attack@height_offset` 0.8 (skchr_tippi_1 /
 * _2, every level) and back to 0 on landing. 0.8 world units = 0.8 tiles here [ASSUMED: an operator's height is not
 * scaled as a flyer's is — FLY_HOVER's factor is the enemy prefabs' own]; the ease is linear [ASSUMED].
 */
export const LIFTOFF = Object.freeze({ height: 0.8, time: 0.8333 });
/**
 * 浮空 (levitate) as the official client lifts an enemy: `Enemy.States.LevitateState` (GameAssembly 0x74A180 OnEnter →
 * _PlayAnimation 0x74A6F0; its statics set in .cctor 0x74A970) raises it by RAISE_HEIGHT_OFFSET **0.65** through
 * `Enemy.HeightController` (SetEnemyLevitateOffset), which closes in on the target height DELTA_OFFSET **0.1** per tick
 * (.cctor 0x749E80; _UpdateHeight 0x7497A0), and shakes its model with DOTween DOShakePosition(5 s, strength (0.02, 0.02,
 * 0), vibrato 10, randomness 90, fade out), looped, after a 0.2 s delay; leaving the state drops it back. The height is
 * the enemy's world height (tiles); the shake moves the model in its own space, whose unit is the battle-prefab scale
 * 0.27 (FLY_HOVER) — ≈ 0.074 tile. `rate`: 0.1 per logic tick at 30 ticks per game second [ASSUMED tick rate].
 */
export const LEVITATE = Object.freeze({ height: 0.65, rate: 3, shake: 0.02 / 0.27, delay: 0.2, period: 5, vibrato: 10 });
/**
 * One frame of a view's levitation (`v.levH` its raise, `v.levT` the time held): → the shake's sideways offset in tiles.
 * @param {object} v the unit view
 * @param {number} gdt game seconds this frame
 * @param {boolean} on levitated now
 */
export function levitateStep(v, gdt, on) {
  const to = on ? LEVITATE.height : 0, h = v.levH || 0;
  const step = LEVITATE.rate * Math.max(0, gdt);
  v.levH = Math.abs(to - h) <= step ? to : h + Math.sign(to - h) * step;
  v.levT = on ? (v.levT || 0) + Math.max(0, gdt) : 0;
  const t = v.levT - LEVITATE.delay;
  if (!on || t <= 0) return 0;
  const k = 1 - (t % LEVITATE.period) / LEVITATE.period;      // fades out over each 5 s loop
  const w = 2 * Math.PI * LEVITATE.vibrato;
  return LEVITATE.shake * k * (Math.sin(w * t) * 0.7 + Math.sin(w * 0.63 * t + 1.3) * 0.3);
}
/**
 * [CUSTOM 2026-12-08] (owner: "when enemies are disrupted, when they attack, they have a little bit shake effect right" —
 * "yes") 麻痹震颤: the official client's `Enemy.States.PalsyState` (GameAssembly _PlayShaking 0x74BD60, .cctor 0x74BF80)
 * shakes the enemy's model with DOTween DOShakePosition(5 s, strength SHAKE_STRENGTH (0.05, 0, 0), vibrato 10, randomness
 * 90, fade out), looped, while it is palsying (buff_table palsying: 0.5 s — sim fx 'palsy' `dur`); sideways only, in the
 * model's own space (battle-prefab scale 0.27, as LEVITATE's).
 */
export const PALSY_SHAKE = Object.freeze({ shake: 0.05 / 0.27, period: 5, vibrato: 10 });
/**
 * One frame of a view's 麻痹震颤 (`v.palsyLeft` game s left, `v.palsyT` the time it has run): → the sideways offset in tiles.
 * @param {object} v the unit view
 * @param {number} gdt game seconds this frame
 */
export function palsyStep(v, gdt) {
  if (!(v.palsyLeft > 0)) return 0;
  const d = Math.max(0, gdt);
  v.palsyLeft -= d;
  v.palsyT = (v.palsyT || 0) + d;
  if (!(v.palsyLeft > 0)) { v.palsyLeft = 0; return 0; }
  const t = v.palsyT;
  const k = 1 - (t % PALSY_SHAKE.period) / PALSY_SHAKE.period;
  const w = 2 * Math.PI * PALSY_SHAKE.vibrato;
  return PALSY_SHAKE.shake * k * (Math.sin(w * t) * 0.7 + Math.sin(w * 0.63 * t + 1.3) * 0.3);
}
/**
 * A push / pull slide (推拉, PR #380 by @xcdoge). The sim displaces at once — server/sim/battle/displacement.js walks its
 * 0.1-tile steps inside one call — and then holds the enemy in its 失衡 (UNBALANCE) state (PR #392's idea): a push for the
 * 位移时间 of its 受力等级 (PRTS 游戏数据基础 推力-位移近似对应表: 0.2 … 35/30 game s), a pull for its force window (推与拉:
 * 0.5 / 1 s). The snapshots only ever show the destination, so the view slides there under a constant deceleration
 * (UnitView.slideTo) for that same span: the `displace` fx carries it (`dur`, game seconds) and the view divides it by the
 * playback rate (ctx.animRate — 2 game s per real second by default: a 0.8 s push slides 0.4 real s) — it lands as the
 * sim's state ends. v0 = 2D/T, a = v0/T then run the distance in exactly T. DISPLACE_SLIDE (real s per √tile, kept in
 * 0.12–0.45 s) is only the fallback for an fx without `dur` (a recording made before 0.2.2) [ASSUMED].
 */
export const DISPLACE_SLIDE = 0.14;
/**
 * Terrain friction factor of a slide: 1 = normal land, < 1 = slippery (ICE_LAND) slides longer. Every tile of this mode
 * is normal land (its 11 maps have no ice or slime), so it is always 1.
 */
export const SLIDE_FRICTION = 1;

/**
 * [CUSTOM 2026-11-25] (owner: "something about her s2 and the way enemies are pulled in seems off") how far a pulled enemy
 * has come after t game seconds, as the game moves it: the pull force `acc` (sim constants.js PULL_FORCES, tiles/s² — its
 * Rigidbody2D.AddForce every physics step, mass 1) × (distance left / `to`)^4 (BattleUtil.CalculatePullAttenuationFactor),
 * against the ground's friction PULL_FRICTION, from rest; it starts slowly, runs fastest over the middle and is stopped at
 * the sim's spot (the game's early stop at its puller — sim 急停 — or a wall), where a push slows to a halt instead.
 * → { h, s }: s[i] = tiles covered at i·h s, until `D` is reached or the enemy stops (≤ PULL_PROFILE_MAX s).
 * PULL_FRICTION [ASSUMED]: the constant slow-down that fits the official push table (PRTS 推力-位移近似对应表: 1.7 tiles in
 * 0.8 s at 受力等级 0 → 2D/T² = 5.3125 tiles/s²; it gives 2.14 / 0.9 s and 2.96 / 1.07 s for levels 1 and 2, as listed);
 * with it a −1 pull moves about a third of its distance, as PRTS's 拉力表 says (35 %).
 */
export const PULL_FRICTION = 5.3125;
const PULL_PROFILE_MAX = 1.2;
export function pullProfile(acc, to, D, h = 1 / 120) {
  const s = [0];
  let v = 0, x = 0;
  for (let t = 0; t < PULL_PROFILE_MAX && x < D; t += h) {
    const left = Math.max(0, to - x);
    let a = acc * (left / to) ** 4;
    a = v > 0 ? a - PULL_FRICTION : a > PULL_FRICTION ? a - PULL_FRICTION : 0;
    const v1 = Math.max(0, v + a * h);
    x = Math.min(D, x + (v + v1) / 2 * h);
    v = v1;
    s.push(x);
    if (v <= 0 && s.length > 2) break;
  }
  return { h, s };
}
/**
 * Seconds of the death fade that follows the Die clip in `dying` (die(): the clip, then this tail). A flying unit keeps
 * its lift for the whole clip and drops only inside this tail (PR #380: the official client removes its fly offset in
 * `CharacterAnimator.OnFinish`, when the finish state ends — docs/research/14-death-animations.md).
 */
const DIE_FADE_TAIL = 0.55;
/**
 * Game s within which an 'atk' handed out after an enemy's `cast` of a `strike` slot is that cast's attack (UnitView.onCast):
 * the sim sends both in one tick (the cast from the attack's `before` hook, the 'atk' of each target right after), so one
 * render batch hands them out together; the window only covers a batch split by a late frame.
 */
export const STRIKE_WINDOW = 0.25;
/**
 * Longest Die clip a death plays out (s): the longest enemy Die clip of data/assets.json is 盐风主教昆图斯's 7.97 s (234
 * enemy Die clips; the old 1.6 s cap cut 25 of them short — the bosses' most), and the official client plays its clip
 * out (PR #380). It only bounds a view whose data lies.
 */
export const DIE_CLIP_MAX = 8;

/**
 * A ground unit standing in the 深水区 (tile_deepsea). The tint is official: the battlefields' water profile
 * WE_Static_WEProfiles (arts/maps/watereffectprofile.ab) swaps the unit to Torappu/Spine/Skeleton-AlphaSplit-Water
 * with spineTintColor (0, 0.543, 0.772, 0.547), and that shader (in-season Android GLSL) draws a pixel under the water as
 * lerp(colour, tint.rgb × alpha, tint.a) — in the client's clip the whole body under water is tinted.
 * [ASSUMED] the sink: the client code places the unit (not in the data); measured on the owner's clip of 2026-10-31
 * (an enemy stepping in: its body drops behind the pool's rim, the lower ~0.235 tile-widths hidden, its HP bar stays):
 * 0.42 tile of height on our camera. The model drops by `sink`; only the pool's front rim cuts it (in the client the
 * rim in front hides what sank below it, and inside the pool the whole body shows through the water); the HP bar and
 * marks stay. Not the shader's light waterline band (unseen in the clip).
 */
export const SUBMERGE = Object.freeze({
  sink: 0.42,
  tint: [0, 0.5431034564971924, 0.7720588445663452], tintK: 0.546999990940094,
});

/** ColorMatrixFilter matrix for lerp(colour, tint × alpha, k): Pixi applies it on unpremultiplied colour. */
export function submergeMatrix(k) {
  const [r, g, b] = SUBMERGE.tint, a = 1 - k;
  return [a, 0, 0, 0, r * k, 0, a, 0, 0, g * k, 0, 0, a, 0, b * k, 0, 0, 0, 1, 0];
}

/** b.snap `down` entry states (server/sim/constants.js DOWN_STATE). */
export const DOWN_STATE = Object.freeze({ COUNTING: 0, WAIT_DP: 1, WAIT_TILE: 2 });
/** Knocked-down look: model tint and alpha; redeploy ring colours per state; ring size (tiles) and height. */
export const DOWN_LOOK = Object.freeze({
  tint: 0xb4b4b4, alpha: 0.92,
  ring: Object.freeze({ [DOWN_STATE.COUNTING]: 0x4ed8af, [DOWN_STATE.WAIT_DP]: 0xffc600, [DOWN_STATE.WAIT_TILE]: 0xff4b3e }),
  size: 0.42, height: 1.02,
});
/**
 * An enemy drawn with another enemy's web model because its own is only in the local client (manifest `spineAliasOf`
 * + `spineLocal`: 灼热 / 炽焰源石虫 → the plain 源石虫's skeleton, feedback D3 after 0.1.0): a multiply tint toward its own
 * lava colours (orange / red-orange), so it reads apart from the plain slug where the local art was not extracted
 * (research 07 §5.6 "a hue shift") [ASSUMED look]. Never on its official (local) model; status tints win over it.
 */
export const ALIAS_TINT = Object.freeze({ enemy_1305_mhslim: 0xffc48a, enemy_1305_mhslim_2: 0xff9070 });
/**
 * [CUSTOM] (owner's request 2026-11-14) the game's EP meter (arts/ui/[uc]battlecommon.ab: char_ep_slider /
 * enemy_ep_slider and their UIHudEpSlider `_elementDatas`), in the game's HUD units (the HP bar 125 × 7 / enemies'
 * 105 × 7, centred where our `_feetY` is — the game's HUD sits under the feet): the slider's centre `y` units above the
 * HP bar's centre (char 54.5 − 25.9, enemy 55.3 − 26.5), its scale 1.2, and its layers in draw order with their
 * RectTransform sizes / colours. Element order of `_elementDatas`: 神经 / 侵蚀 (water) / 灼燃 (fire) / 凋亡 (dark).
 * `color` = elementColor (char: the centre disc; enemy: the disc), `brk` = epBreakColor (rgb, alpha).
 */
export const EP_RING = Object.freeze({
  scale: 1.2,
  char: Object.freeze({
    y: 28.6,
    layers: Object.freeze([
      ['hit', 'sprite_ep_hit_spread', 76, 78],
      ['color', 'sprite_ep_color', 28, 28],
      ['back', 'slider_ep_back', 54, 54, 0.784],
      ['ghost', 'slider_ep_fill', 28, 28, 0.3, 'radial'],
      ['fill', 'slider_ep_fill', 28, 28, 1, 'radial'],
      ['icon', null, 14, 14],
    ]),
    color: Object.freeze([[0, 1, 0.847], [0.239, 0.631, 1], [1, 0.286, 0.004], [0.278, 0.278, 0.278]]),
    brk: Object.freeze([[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]),
    icons: Object.freeze(['sprite_ep_icon', 'sprite_ep_water_icon', 'sprite_ep_fire_icon', 'sprite_ep_dark_icon']),
  }),
  enemy: Object.freeze({
    y: 28.8,
    layers: Object.freeze([
      ['back', 'slider_ep_back_enemy', 51, 51],
      // [CUSTOM 2026-12-17] (owner: "The teal circle is very big, compared to the meter. Why?") the sprite is tight-packed:
      // its rect is 51 × 51 but only the 26.89 × 26.89 middle (textureRectOffset 12.06, centred) carries pixels, which is
      // all our extracted png holds — drawn at that size, not stretched over the whole 51
      ['color', 'slider_ep_color_enemy', 26.887, 26.887],
      // [CUSTOM] (owner's report 2026-11-16: the enemies' burn gauge looked off) fill_back is no back slider here: the enemy
      // prefab's UIHudUnitEpSlider has no _backSlider and no _sliderFillBackImage, so this dark disc stays whole (fillAmount
      // 1) under the radial fill ring, leaving the element colour as a rim around it — it did trail the gauge before
      ['base', 'slider_ep_fill_back_enemy', 17, 17],
      ['fill', 'slider_ep_fill_enemy', 12, 12, 1, 'radial', 0xd5d5d5],
      ['hit', 'sprite_ep_break_spread', 41, 42],
      ['hint', 'sprite_ep_break_hint', 33, 33],
    ]),
    color: Object.freeze([[0.078, 0.596, 0.510], [0.149, 0.416, 0.816], [0.890, 0.325, 0.102], [0.486, 0.486, 0.486]]),
    brk: Object.freeze([[0.078, 0.596, 0.510, 1], [0.149, 0.416, 0.816, 1], [0.890, 0.325, 0.102, 1], [0.110, 0.110, 0.110, 1]]),
  }),
  // [ASSUMED] the hit / break spreads are played by code (UIHudEpSlider, il2cpp): their scale grows 0 → 1 while they fade
  // out over `spread` s; the delayed back fills run down at `ghost` of the gauge per s
  spread: 0.35, ghost: 0.9,
});
/** Element key (b.snap `elem`) → the index of `_elementDatas`. */
export const EP_INDEX = Object.freeze({ neural: 0, erosion: 1, burn: 2, apoptosis: 3, necrosis: 3 });
const EP_URL = '/assets/ui/battle/ep/';

/**
 * A unit under 隐匿 / 迷彩 (UF.STEALTH) is drawn at this alpha — its held effects too (fxAlpha).
 * [CUSTOM 2026-11-26] (owner, from a recording of the official game: stealthed operators "don't appear to have any
 * transparency" — "For stealth remove the opacity") 1: the model stays solid; the game's stealth effect (ofx/battle.js
 * stealthFx: the unit's own, else the grey fog common_invisible) is what shows it. The 0.45 fade was ours, from before
 * those effects were drawn.
 */
export const STEALTH_ALPHA = 1;
/** game s after a swing's announced lead (its strike) its Combat clip is still kept for that attack (UnitView._combatStrike). */
const COMBAT_STRIKE_HOLD = 0.5;
/** The share of a model's height a bar is placed above (the head is not the very top of the silhouette). */
export const HEAD_TOP_K = 0.92;
/** Enemies whose model is taller than this many tiles keep their bar at the cap — a bar must stay on screen. */
export const HEAD_TILES_CAP = 2.2;
export const HEAD_TILES_CAP_BOSS = 3.2;

/**
 * Tiles above the feet where a unit's HP bar / name tag sits.
 *
 * Operators and tokens are uniform chibis (UNIT.headroom). Enemies vary: with a known model they use **how far the model
 * reaches above its own origin** (spine.js `top` = `bounds.y + bounds.height`, not the box's raw height — a body whose
 * origin sits mid-model, 逐腐兽, would otherwise push its bar ~a tile too high), scaled by the official model factor and
 * the vertical-stretch quirk; without bounds they fall back to the chibi headroom × that factor.
 * @param {{ isEnemy:boolean, isBoss:boolean, spineShown:boolean, bounds?:{y?:number,height?:number}|null, modelK:number, modelKY:number }} o
 * @returns {number} tiles
 */
export function headTilesForUnit(o) {
  const k = (Number.isFinite(o.modelK) ? o.modelK : 1) * (Number.isFinite(o.modelKY) ? o.modelKY : 1);
  if (!o.isEnemy) return UNIT.headroom;
  const cap = o.isBoss ? HEAD_TILES_CAP_BOSS : HEAD_TILES_CAP;
  const b = o.spineShown ? o.bounds : null;
  if (b && Number.isFinite(b.height) && b.height > 20) {
    // how far the box reaches *above the origin*: 猎狗pro −3.7, 大鲍勃 −2.6 (feet-anchored, ≈ height), 逐腐兽 −404.7 of
    // 722.6 and 锏 −798 of 1183 (origin mid-body). Using the raw height there put the bar about a tile too high.
    const top = Number.isFinite(b.y) ? b.y + b.height : b.height;
    return clamp(Math.min(Math.max(top, 20), 900) * UNIT.modelScale * k * HEAD_TOP_K, 0.55, cap);
  }
  if (o.isBoss) return HEAD_TILES_CAP;
  if (o.spineShown) return clamp(UNIT.headroom * k, 0.55, HEAD_TILES_CAP);
  return UNIT.headroom;
}
/**
 * The HP-bar readouts under the bars (b.snap `ammo`, `wolves`, `neg`; render/interp.js header):
 *  - AMMO_BAR — the ammo skill's segmented bar replaces the SP bar: a cell per round, `height` of the HP bar's thickness
 *    (the SP bar's is 0.6), cells drawn only while they are at least `minCell` px wide;
 *  - WOLF_PIPS — 伺夜's 狼影 count as `size` (tiles) wide diamonds, clamped to `min`…`max` px, `gap` px apart, `pad` px
 *    below the rows above; a lit diamond is a 狼影 left, a dim one a spent slot (`dim` alpha).
 * [ASSUMED] the look: the count is data (skill_table `attack@trigger_time` 14 for 隐现's S2; the talent text 「至多3只」), the
 * official HUD art of neither is in the game data.
 */
export const AMMO_BAR = Object.freeze({ height: 0.85, minCell: 2 });
export const WOLF_PIPS = Object.freeze({ size: 0.1, min: 5, max: 9, gap: 2, pad: 1.5, dim: 0.25 });

/**
 * Enemy modes drawn with another clip set of the same skeleton (the `form` of a sim fx — shared/protocol.js fxForm —
 * → UnitView.setForm), per Spine id; the mode's roles override the manifest's (data/assets.json anims), `change` plays
 * once first:
 * - 掠海漂移体 (PRTS: 受晕眩/沉睡/冻结影响后进入爬行模式 — for good) crawls on its *_02 clips after 'Change';
 * - 假想敌：骨刺 (GitHub #296, PR #365): not an fx — its form follows the snapshot's stealth bit (STEALTH_FORMS): the
 *   manifest's *_A (the three-headed snake) while its 隐匿 is on, 'revealed' *_B the moment it is blocked or revealed, *_A
 *   again when the 隐匿 is back; no change clip, a running attack / stun pose carried over (SpineActor.syncFormPose);
 * - 暴鸰 flies on its bomb-less *_2 clips once its one bomb left (the official prefab's mode S1: Move→Move_2, Idle→Idle_2,
 *   Die→Die_2; user feedback after 0.1.0, D4: the bomb used to stay under the drone — no change clip, the drop is its
 *   Attack clip);
 * - 转译基底·α (user report after 0.1.0, #5): its 2 s change clip A_Die_B / _C / _D, then 寻仇者 B_*, 幽灵 C_* (no attack
 *   clip: it never attacks) or 特战术师 D_* — its manifest roles are the original form's A_Idle / A_Move;
 * - 深池逐火战士 / 精锐战士 / 护卫 (#8): knocked out → 'Die' (the 1 s 重生), the 余烬 on Idle_2 / Move_2 and its death on
 *   Die_2 (also while 'Revive' plays: the ember can still be beaten); standing up again → 'Revive', then the warrior's
 *   manifest clips;
 * - 假想敌：再生: knocked out → A_Die, the 傀儡 on B_Idle / B_Move / B_Die; back → B_Revive, then the A_* manifest clips;
 *   (both: the stand-up clip (`end`) is timed from the 'ember' fx's `dur` to end as the husk stands up — the 'revive'
 *   fx then only lands in the manifest clips);
 * - the leaders' 重生 (sim reborn(): forms 'reborn' → 'form2'): 锏 Revive1, Revive2 held, Revive3, then B_*; 扎罗 A_revive_1 /
 *   _2 / _3, then B_* (its double-hit attack); “复仇者” Revive_Begin / _Loop / _End; 杰斯顿 C1_Die (its 4 s 重生), then
 *   C2_* — their manifests mix the forms (锏 / 扎罗 died on B_Die from the A model, the look of report #5). The closing
 *   clip (`end`) is timed from the 重生's `dur` (the 'telegraph' fx) to end with it, so the second form walks and
 *   attacks on its own clips at once (a view that missed the timing — built mid-重生 — skips the closing clip);
 * - 守墓石像 (forms 'stone' → 'fly'): the statue on Sleep [ASSUMED by name], then the flyer's *_2 clips.
 * - the 孤岛风云 prisoners (sim content/enemies/archetypes.js prisoner: forms 'warning' → 'liberty'), as their official
 *   battle prefabs' modes: confined on the manifest's clips (the grey collar light: 普通囚犯 / 老练囚犯 Idle3 … through
 *   tools/assets/spine.mjs PREFAB_SPINE_ROLES, 强壮囚犯 Idle …, 拳师囚犯 / 重犯 / 传奇重犯 *_grey), mode R — the warning
 *   before the last confined attack — on the blinking orange set (*2, *_orange), mode L — 【解放】 — on the red set
 *   (普通囚犯 / 老练囚犯 Idle …, 强壮囚犯 *3, the others *_red); no change clip (the prefab switches the set at once).
 * - the 傀儡师 operators' <替身> (sim professions.js installDollkeeper: form 'doll' from the start of the switch to it
 *   until the switch back starts, GitHub issue #44): the skeletons draw it on their *_B clips (their own slots — the
 *   本体's are hidden). 归溟幽灵鲨: Start_B fades it in (the 1 s switch), Idle_B (it never attacks), Die_B breaks it
 *   apart over its last second (`end`, timed from the 'substitute' fx's `dur`), the 本体 comes back on Start_2 (`leave`:
 *   played when the form ends); knocked out as the 替身 it collapses on Die_B_2 and stays down so. 风丸: Start_B, then
 *   Idle_B / Attack_B (her 替身 attacks), Die_B; the 本体 comes back on Start. Facing UP: 归溟幽灵鲨's Back skeleton has
 *   only Idle_B and Start_2, 风丸's Start_B, Idle_B and Attack_B — the clips a Back skeleton lacks are skipped; neither has
 *   the 替身's death clip, so a 替身 knocked out lies on the Front model like every knocked-out operator facing UP
 *   (_wantsBack). The sim resets the form right after the 'die' event; the form it died in (`_dieForm`) gives the model
 *   built for the knock-out — and one rebuilt while it is down — the 替身's death clip; it stands up as the 本体.
 * A kind without a clip set of this skeleton (barriers, charges, …) changes nothing. 吉兆飞鳞's 晕眩模式 is its Stun clip.
 */
/**
 * Enemy forms that follow the snapshot's stealth bit (UF.STEALTH: the sim sends it only while the enemy's 隐匿 is on —
 * not blocked, not revealed) instead of a sim fx, per Spine id: the FORMS kind drawn while the bit is OFF; the manifest's
 * clips while it is on. Switched at once (UnitView.sync, and for a model loaded later the load callback).
 */
export const STEALTH_FORMS = Object.freeze({ enemy_9008_acbunn: 'revealed' });
const loop = (name, via = null) => Object.freeze(via ? { begin: null, loop: name, end: null, via } : { begin: null, loop: name, end: null });
const clipSet = (idle, move, die, attack = null) => Object.freeze({
  idle, deploy: idle, die, move: loop(move),
  attack: attack ? loop(attack, 'attackAny') : null,
  skill: attack ? Object.freeze({ begin: null, loop: attack, end: null, via: 'attack', index: 0, idle: null }) : null,
});
/** A clip set without its `skill` role: the unit's own skill slot clips (anims.skills, setSkillSlot) play in that form. */
const withoutSkill = (roles) => Object.freeze(Object.fromEntries(Object.entries(roles).filter(([k]) => k !== 'skill')));
// [CUSTOM 2026-12-06] (owner: "dublinn flamechaser soldier …") the battle prefab: its 重生 plays Reborn (= Die), then the
// ember's BornAnim plays Start (it stands, 无敌, the sim's `born`); its way back, a second 重生 (Prop mode: Reborn → Revive),
// plays Revive as it stands (the sim's `rise`) — `end` ends with that 重生
const EMBER = Object.freeze({
  husk: Object.freeze({ change: Object.freeze(['Die', 'Start']), end: 'Revive', next: 'revived', roles: clipSet('Idle_2', 'Move_2', 'Die_2') }),
  revived: Object.freeze({ change: null, roles: Object.freeze({}) }),
});
/** A 重生 held on `hold` (also while the sim reports the rebirth's stun) after `begin`, closing on `end` as the 重生 ends,
 *  then the second form. */
const rebirth = (begin, hold, end, form2 = Object.freeze({})) => Object.freeze({
  reborn: Object.freeze({ change: begin, end, next: 'form2', roles: Object.freeze({ idle: hold, deploy: hold, move: loop(hold), stun: loop(hold), attack: null, skill: null }) }),
  form2: Object.freeze({ change: null, roles: form2 }),
});
const STATUE = Object.freeze({
  stone: Object.freeze({ change: null, roles: Object.freeze({ idle: 'Sleep', deploy: 'Sleep', move: loop('Sleep'), stun: loop('Sleep'), attack: null, skill: null }) }),
  fly: Object.freeze({ change: null, roles: clipSet('Idle_2', 'Move_2', 'Die_2', 'Attack_2') }),
});
const JAKILL2 = clipSet('C2_Idle', 'C2_Move', 'C2_Die', 'C2_Attack');
/** A prisoner's 'warning' (mode R) and 'liberty' (mode L) clip sets: the clip-name suffix of each (see the list above). */
const prisoner = (warn, free) => Object.freeze({
  warning: Object.freeze({ change: null, roles: clipSet(`Idle${warn}`, `Move${warn}`, `Die${warn}`, `Attack${warn}`) }),
  liberty: Object.freeze({ change: null, roles: clipSet(`Idle${free}`, `Move${free}`, `Die${free}`, `Attack${free}`) }),
});
const PRISONER = prisoner('2', '');
const PRISONER_COLOURED = prisoner('_orange', '_red');
/** A 傀儡师's 替身 roles: idle `idle`, death `die`, attack `attack` (null: none), no skill clip of its own. */
const dollRoles = (idle, die, attack = null) => Object.freeze({
  idle, deploy: idle, die, attack: attack ? Object.freeze({ begin: null, loop: attack, end: null }) : null, attackDown: null, skill: null,
});
/** [CUSTOM 2026-11-22] 乌尔比安's S3 clips in his S3_Respawn_A / S3_Restore forms: no Skill_3_End as the skill closes. */
const ULPIA_S3_ROLES = Object.freeze({ skill: Object.freeze({ begin: null, loop: 'Skill_3_Loop', end: null, index: 2, idle: 'Skill_3_Idle' }) });
/**
 * [CUSTOM 2026-12-17] (owner: "Find every gnosis vfx sfx that isn't wired, and audit against game" → "Fix both") a charge
 * skill whose cast with every charge stored is another clip: 灵知 S2 — gnosis_s_2_enhance_judge switches him to mode S2+
 * when CompareCharSkillAvailableCnt GE 2 (else mode S2), and S2+ (charpack char_206_gnosis.ab) replaces Skill_2 with
 * Skill_3. By model: the skill slot (0-based), the stored charges it needs, the clip.
 */
export const CHARGED_CAST = Object.freeze({
  char_206_gnosis: Object.freeze({ index: 1, min: 2, clip: 'Skill_3' }),
});

export const FORMS = Object.freeze({
  // [CUSTOM 2026-12-04] (owner: "Not just server side, client vfx sfx timings") 斯卡蒂的海嗣 while 浊心斯卡蒂's skill N
  // runs (sim kit fx 'ofx' form 'S<N>'): its battle prefab's mode S<N> — no clip swap (its Skill clip plays once with the
  // fx: render/app.js CLIP_ON_FX); the form is for its official effects (ofx battle.js _formMode: the Default mode's
  // token_skadi2_buff_01_range off)
  // [CUSTOM 2026-12-04] 白铁's 白铁™多功能平台 while his S1 / S2 runs (sim op-ironmn.js modeLook): its prefab's mode S1 / S2 —
  // no clip swap, for its official look (ofx battle.js _formMode)
  token_10027_ironmn_pile1: Object.freeze({ S1: Object.freeze({ change: null, roles: Object.freeze({}) }) }),
  token_10027_ironmn_pile2: Object.freeze({ S2: Object.freeze({ change: null, roles: Object.freeze({}) }) }),
  token_10017_skadi2_dedant: Object.freeze({
    S1: Object.freeze({ change: null, roles: Object.freeze({}) }),
    S2: Object.freeze({ change: null, roles: Object.freeze({}) }),
    S3: Object.freeze({ change: null, roles: Object.freeze({}) }),
  }),
  // [CUSTOM] (owner's report 2026-11-18) 伊利昂的木驮兽 loaded (sim passengers.js 'busLoad': 'half' from bus.half_cnt
  // passengers, 'full' at bus.max_cnt): its skeleton's Half / Full skins, worn over its own; same clips
  enemy_10159_mntrjn: Object.freeze({
    half: Object.freeze({ change: null, skin: 'Half', roles: Object.freeze({}) }),
    full: Object.freeze({ change: null, skin: 'Full', roles: Object.freeze({}) }),
  }),
  // [CUSTOM] (owner's report 2026-11-03) 鸭爵 running once hurt (sim fx 'duckRun' form 'run'): its Run clip (the prefab's
  // anim key Run) for its walk
  enemy_2001_duckmi: Object.freeze({ run: Object.freeze({ change: null, roles: Object.freeze({ move: loop('Run') }) }) }),
  enemy_2001_duckmi_2: Object.freeze({ run: Object.freeze({ change: null, roles: Object.freeze({ move: loop('Run') }) }) }),
  // [CUSTOM] 假想敌：淤困 holding a host (sim fx 'parasiteForm'): its Parasitic clip instead of the plain idle
  enemy_9007_acelem: Object.freeze({
    parasite: Object.freeze({ change: null, roles: Object.freeze({ idle: 'Parasitic', attack: null, attackDown: null, skill: null }) }),
  }),
  // [CUSTOM] 烛煌's 绝处重燃: downed (sim fx 'downed' form 'revive') she falls with Revive_Begin and lies in Revive_Idle
  // until she revives (fx 'revive' form null: Revive_End)
  char_1040_blaze2: Object.freeze({
    revive: Object.freeze({ change: 'Revive_Begin', leave: 'Revive_End', roles: dollRoles('Revive_Idle', 'Die') }),
  }),
  [MANIFOLD]: Object.freeze({
    Default: Object.freeze({ roles: { ...clipSet('Idle_1', null, 'Stun', 'Attack'), deploy: 'Start', stun: loop('Stun') } }),
    Melee: Object.freeze({ change: 'Change_A', combat: 'A_Combat', roles: { ...clipSet('A_Idle', null, 'Die', 'A_Attack'), deploy: 'A_Start', stun: loop('A_Stun'), attackDown: null } }),
    Range: Object.freeze({ change: 'Change_B', combat: 'B_Combat', roles: { ...clipSet('B_Idle', null, 'B_Die', 'B_Attack'), deploy: 'B_Start', stun: loop('B_Stun'), attackDown: null } }),
  }),
  // [CUSTOM] (owner's report 2026-11-04) “余音” turned dark (sim fx 'phase' form 'depression'): its Depression clips after
  // the A-B change; back to gold (form null): the manifest's _A clips
  enemy_9023_acdums: Object.freeze({
    depression: Object.freeze({ change: 'A-B', roles: clipSet('Idle_B', 'Move_B', 'Die_B', 'Attack_B') }),
  }),
  enemy_9011_acrefr: Object.freeze({
    stopped: Object.freeze({ change: null, roles: clipSet('B_Idle', 'B_Move', 'B_Die', 'B_Attack') }),
  }),
  char_1023_ghost2: Object.freeze({
    doll: Object.freeze({ change: 'Start_B', end: 'Die_B', leave: 'Start_2', roles: dollRoles('Idle_B', 'Die_B_2') }),
  }),
  // [CUSTOM 2026-11-22] 乌尔比安 after S3's anchor (sim kit fx `form` 'S3_Respawn_A': skchr_ulpia_3's RespawnEnd redeploys
  // him in that mode): its clips are his S3 skill clips already (Skill_3_Loop / Skill_3_Idle — the mode's animator
  // hooker: Attack → Skill_3_Loop, Idle → Skill_3_Idle); the form is for his official effects (ofx battle.js _formMode)
  // his skill role there has no closing clip: Skill_3_End is RespawnEnd's (sim fx 'anchorLeave', render/app.js CLIP_ON_FX),
  // and S3 ends with the return in S3_Restore, whose Born is Skill_3_Back (ofx deployClip)
  char_4145_ulpia: Object.freeze({
    S3_Respawn_A: Object.freeze({ change: null, roles: ULPIA_S3_ROLES }),
    S3_Restore: Object.freeze({ change: null, roles: ULPIA_S3_ROLES }),
  }),
  // [CUSTOM 2026-11-22] 咸鳞汁推荐者 after its barrel (sim form 'M2'): its M2 mode's animator hooker (Idle → B_Idle, Move →
  // B_Move, Die → B_Die, Default → B_Default) and Combat clip B_Attack (battle/enm_pfb_1.ab)
  enemy_10044_wintun: Object.freeze({ M2: Object.freeze({ change: null, roles: clipSet('B_Idle', 'B_Move', 'B_Die', 'B_Attack') }) }),
  enemy_10044_wintun_2: Object.freeze({ M2: Object.freeze({ change: null, roles: clipSet('B_Idle', 'B_Move', 'B_Die', 'B_Attack') }) }),
  // [CUSTOM 2026-11-27] (owner: "Nucleic maleficent needs audit") 元核孽生者 / 异光体孽生者 in their combat state (sim form
  // '1', content/enemies/element.js kitNucleus): mode 1 of the battle prefab — Skill_Begin, then its animator swap
  // (Idle → Skill_Idle, Move → Skill_Move) and its Combat clip Skill_Attack
  enemy_1439_dslntf: Object.freeze({ 1: Object.freeze({ change: 'Skill_Begin', roles: clipSet('Skill_Idle', 'Skill_Move', 'Die', 'Skill_Attack') }) }),
  enemy_1439_dslntf_2: Object.freeze({ 1: Object.freeze({ change: 'Skill_Begin', roles: clipSet('Skill_Idle', 'Skill_Move', 'Die', 'Skill_Attack') }) }),
  char_4016_kazema: Object.freeze({
    doll: Object.freeze({ change: 'Start_B', leave: 'Start', roles: dollRoles('Idle_B', 'Die_B', 'Attack_B') }),
  }),
  // [CUSTOM 2026-12-02] (owner: "Audit withering collector disciple bounty enemy and his summons") 枯朽之种 diving (sim
  // form 'dieMode', content/enemies/fly.js): its battle prefab's mode DieMode — the animator swap Die → Die_2
  enemy_1269_nhfly: Object.freeze({ dieMode: Object.freeze({ change: null, roles: Object.freeze({ die: 'Die_2' }) }) }),
  enemy_1040_bombd: Object.freeze({
    bombed: Object.freeze({
      roles: Object.freeze({
        idle: 'Idle_2', deploy: 'Idle_2', die: 'Die_2',
        move: Object.freeze({ begin: 'Move_Begin_2', loop: 'Move_Loop_2', end: 'Move_End_2' }),
      }),
    }),
  }),
  // [CUSTOM 2026-12-17] (owner: "Bounty Enemy "jetman" supposed to fly over operators with his jetpack, he's just walking
  // past operator right now") 喷气人 taking off (sim form 'Fly', content/enemies/leaders.js): its battle prefab's mode Fly
  // (battle/enm_pfb_19.ab) — the animator swap Move → Fly (Move_02, looped), Die → Die_02 — and the Graphic's mix clips
  // between them: Move_01 / Idle → Move_02 through 'Take off', Move_02 → Move_01 / Idle through 'Land'
  enemy_2004_balloon: Object.freeze({
    Fly: Object.freeze({ change: 'Take off', leave: 'Land', roles: Object.freeze({ move: loop('Move_02'), die: 'Die_02' }) }),
  }),
  enemy_2025_syufo: Object.freeze({
    crawl: Object.freeze({ change: 'Change', roles: clipSet('Idle_02', 'Move_02', 'Die_02', 'Attack_02') }),
  }),
  enemy_9008_acbunn: Object.freeze({
    revealed: Object.freeze({ change: null, roles: clipSet('Idle_B', 'Move_B', 'Die_B', 'Attack_B') }),
  }),
  enemy_10081_mpplai: Object.freeze({
    translator_fuchou: Object.freeze({ change: 'A_Die_B', roles: clipSet('B_Idle', 'B_Move', 'B_Die', 'B_Attack') }),
    translator_youling: Object.freeze({ change: 'A_Die_C', roles: clipSet('C_Idle', 'C_Move', 'C_Die') }),
    translator_shushi: Object.freeze({ change: 'A_Die_D', roles: clipSet('D_Idle', 'D_Move', 'D_Die', 'D_Attack') }),
  }),
  enemy_1288_duskls: EMBER,
  enemy_1288_duskls_2: EMBER,
  enemy_1292_duskld: EMBER,
  enemy_9010_acpupp: Object.freeze({
    husk: Object.freeze({ change: 'A_Die', end: 'B_Revive', next: 'revived', roles: clipSet('B_Idle', 'B_Move', 'B_Die') }),
    revived: Object.freeze({ change: null, roles: Object.freeze({}) }),
  }),
  // 锏's second form keeps the skill slot's clip (anims.skills: CircleAttack2 B_Skill2 — tools/assets/spine.mjs MACE_SKILLS)
  enemy_1525_blkswb: rebirth('Revive1', 'Revive2', 'Revive3', withoutSkill(clipSet('B_Idle', 'B_Move', 'B_Die', 'B_Attack'))),
  enemy_1535_wlfmster: rebirth('A_revive_1', 'A_revive_2', 'A_revive_3', clipSet('B_Idle', 'B_Move', 'B_Die', 'B_Attack')),
  enemy_1539_reid: rebirth('Revive_Begin', 'Revive_Loop', 'Revive_End'),
  // 重生 on the skeleton's own Revive clip (PR #275 by @xcdoge; content/enemies/leaders.js kitUglyThing / kitXi): 巨大的丑东西
  // — Revive 8.67 s of the 10 s 重生 (its self-destruct 2.17 s in), then the fleeing 大祭司 (Idle_2 / Move_2 / Stun_2;
  // 不进行攻击) holding its idle while the sim still holds the 重生 (reported as a stun); 自在 — Revive_01 5.33 s for the
  // 5 s 重生, then the same model, stronger (reborn.atk)
  enemy_1512_mcmstr: Object.freeze({
    reborn: Object.freeze({ change: 'Revive', next: 'form2', roles: Object.freeze({ idle: 'Idle_2', deploy: 'Idle_2', move: loop('Idle_2'), stun: loop('Idle_2'), attack: null, skill: null }) }),
    form2: Object.freeze({ change: null, roles: Object.freeze({ ...clipSet('Idle_2', 'Move_2', 'Die'), stun: loop('Stun_2') }) }),
  }),
  enemy_1517_xi: Object.freeze({
    reborn: Object.freeze({ change: 'Revive_01', next: 'form2', roles: Object.freeze({}) }),
    form2: Object.freeze({ change: null, roles: Object.freeze({}) }),
  }),
  enemy_1516_jakill: Object.freeze({
    reborn: Object.freeze({ change: 'C1_Die', roles: JAKILL2 }),
    form2: Object.freeze({ change: null, roles: JAKILL2 }),
  }),
  // [CUSTOM] (owner's report 2026-11-15) 卷心籽 lit (sim fx 'ignite', form 'onfire'): its 'onfire' skill clip (prefab anim
  // key Skill — the skeleton's 1to2 [ASSUMED: its only clip between the two sets]), then mode OnFire's 2_* clips
  enemy_10065_ftzlc: Object.freeze({ onfire: Object.freeze({ change: '1to2', roles: clipSet('2_Idle', '2_Move', '2_Die', '2_Attack') }) }),
  enemy_10065_ftzlc_2: Object.freeze({ onfire: Object.freeze({ change: '1to2', roles: clipSet('2_Idle', '2_Move', '2_Die', '2_Attack') }) }),
  enemy_1172_dugago: STATUE,
  enemy_1172_dugago_2: STATUE,
  enemy_1116_liprr: PRISONER,
  enemy_1116_liprr_2: PRISONER,
  enemy_1119_vofsd: prisoner('2', '3'),
  enemy_1118_lidbox_2: PRISONER_COLOURED,
  enemy_1121_lifbos: PRISONER_COLOURED,
  enemy_1121_lifbos_2: PRISONER_COLOURED,
});

/**
 * The clips a unit can play, clip name → true for a one-off clip (GitHub #542: its impostor box is sized from them,
 * `impostorBox`): every role of its manifest entry (`anims`, with every skill's set — `skills` — and the Run cycle) and of
 * its model forms (`forms` = FORMS[id]: their clip sets and their change, closing and leaving clips). One-off = the deploy
 * clip, a skill's, stun's, move's or run's begin and end clips and a form's change, closing and leaving clips; everything
 * else loops or is held (idle, attack — its begin and end come with every attack —, a skill's loop and idle, the move and
 * run loops, the stun loop, the death clip a knocked-out operator lies in). A name with both kinds of role loops.
 * @returns {Map<string, boolean>}
 */
export function playedClips(anims, forms = null) {
  const out = new Map();
  const add = (name, once) => { if (typeof name === 'string' && name) out.set(name, out.has(name) ? out.get(name) && once : once); };
  const clip = (c, endsOnce) => {
    if (!c || typeof c !== 'object') return;
    add(c.loop, false); add(c.idle, false); add(c.begin, endsOnce); add(c.end, endsOnce);
  };
  const roles = (r) => {
    if (!r || typeof r !== 'object') return;
    add(r.idle, false); add(r.deploy, true); add(r.die, false);
    clip(r.attack, false); clip(r.skill, true); clip(r.move, true); clip(r.run, true); clip(r.stun, true);
    if (r.skills && typeof r.skills === 'object') for (const s of Object.values(r.skills)) clip(s, true);
  };
  roles(anims);
  if (forms && typeof forms === 'object') {
    for (const f of Object.values(forms)) {
      if (!f || typeof f !== 'object') continue;
      for (const c of [].concat(f.change ?? [])) add(c, true);   // ([CUSTOM 2026-12-06] a list of change clips)
      add(f.end, true); add(f.leave, true);
      roles(f.roles);
    }
  }
  return out;
}

/**
 * Impostor box limits (GitHub #542, `impostorBox`): a clip enters a unit's box while the box stays within `steady` × the
 * area of its idle clip (a looping or held clip), `transient` × for a one-off clip; `pad` × the box's longer side +
 * `padMin` skeleton units is added on every side for the poses between two samples (spine.js CLIP_SAMPLE_HZ).
 * [ASSUMED] the values: on the current roster they keep every looping / held clip of 668 of the 681 skeletons in the box
 * (the 13 others hold a screen-wide skill, attack or death effect: 帕拉斯, 诗怀雅's attack …; at 4 × the attack or skill
 * loops of 39 would be drawn directly whenever they play) and leave out 355 of the 681 deploy clips (mostly the drop from
 * above, up to 1700 units tall); the boxes add up to 1.26 × the area of boxes sized from the idle's first frame (the
 * median skeleton's 1.13 ×).
 */
export const IMP_BOX = Object.freeze({ steady: 5, transient: 2, pad: 0.03, padMin: 8 });

/**
 * A unit's impostor box (GitHub #542) in skeleton space, from rects [x0, y0, x1, y1] (y down; null = nothing drawn): its
 * idle clip always (the core); then each other clip the unit plays (`clips`: [name, rect, once], `playedClips`) in the
 * order of the area it adds, taken while the box stays within IMP_BOX.steady × the core's area (IMP_BOX.transient × for a
 * one-off clip). A clip that does not fit and is not inside the box anyway is `over`: its unit is drawn directly while it
 * plays (units.js _updateImpostor), so a rare huge clip (a deploy drop from above, a screen-wide sweep) does not grow every
 * refresh of the unit's slot. Padded by IMP_BOX.pad. The setup pose needs no room: no model shows it (spine.js
 * SpineActor.update poses one frozen before its first update at its clip's first frame). A clip whose rect is `false`
 * (its sampling threw, spine.js clipBounds) is `over` as well — drawn directly, never taken as drawing nothing. Without an
 * idle clip that draws anything, the looping clips make the core. null when nothing is drawn.
 * @returns {{ x0: number, y0: number, w: number, h: number, over: Set<string> } | null}
 */
export function impostorBox(idle, clips = []) {
  const ok = (r) => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite) && r[0] <= r[2] && r[1] <= r[3];
  const join = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
  const area = (r) => Math.max(1, r[2] - r[0]) * Math.max(1, r[3] - r[1]);
  let core = ok(idle) ? idle.slice() : null;
  if (!core) for (const [, r, once] of clips) if (!once && ok(r)) core = core ? join(core, r) : r.slice();
  if (!core) return null;
  const limit = area(core);
  const order = clips.filter(([, r]) => ok(r)).map(([name, r, once]) => ({ name, r, once, grow: area(join(core, r)) }))
    .sort((a, b) => a.grow - b.grow || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  let box = core;
  const left = [];
  for (const c of order) {
    const u = join(box, c.r);
    if (area(u) <= (c.once ? IMP_BOX.transient : IMP_BOX.steady) * limit) box = u;
    else left.push(c);
  }
  const over = new Set(clips.filter(([, r]) => r === false).map(([name]) => name));
  for (const c of left) if (c.r[0] < box[0] || c.r[1] < box[1] || c.r[2] > box[2] || c.r[3] > box[3]) over.add(c.name);
  const pad = IMP_BOX.pad * Math.max(box[2] - box[0], box[3] - box[1]) + IMP_BOX.padMin;
  return { x0: box[0] - pad, y0: box[1] - pad, w: box[2] - box[0] + 2 * pad, h: box[3] - box[1] + 2 * pad, over };
}
/** No clip is drawn past the box (a pen figure; the legacy box of a runtime that cannot be sampled). Never added to. */
const NO_CLIPS = new Set();

/**
 * Keep `obj` in the right layer: the surface container of block row round(y) when it lies on a raised top at
 * height `z` (drawn after that row's blocks), else `fallback`. Reparents only on change.
 */
/**
 * [CUSTOM 2026-12-31] Does the box of the flat polygon `pts` [x0, y0, x1, y1, …] meet the box [x0, x1] × [y0, y1]? (a
 * shadow and an occluding silhouette: UnitView._occlude)
 */
export function polyBoxHits(pts, x0, x1, y0, y1) {
  let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
  for (let i = 0; i + 1 < pts.length; i += 2) {
    const x = pts[i], y = pts[i + 1];
    if (x < a) a = x; if (x > b) b = x; if (y < c) c = y; if (y > d) d = y;
  }
  return a < x1 && b > x0 && c < y1 && d > y0;
}

/**
 * [CUSTOM 2026-12-31] (owner: "what tricks can we do to optimize it better, generate less heat and use less battery while
 * maintaining quality and performance" → "1 and 2") the shadow layer's masked shadows (a piece in front cuts them:
 * units.js _occlude) after the others, in their order: Pixi draws a run of plain sprites of one texture as one batch,
 * and a masked one between them broke the run (a busy fight: ~30 draw calls for 25 shadows). The same pixels: every
 * shadow is the one dark texture blended normally, and such layers give the same colour in any order.
 */
export function batchShadows(layer) {
  const ch = layer.children;
  let masked = false, need = false;
  for (let i = 0; i < ch.length; i++) {
    if (ch[i].mask) masked = true;
    else if (masked) { need = true; break; }
  }
  if (!need) return;
  const plain = [], cut = [];
  for (const c of ch) (c.mask ? cut : plain).push(c);
  ch.length = 0;
  for (const c of plain) ch.push(c);
  for (const c of cut) ch.push(c);
}

export function placeOnGround(ctx, obj, fallback, y, z) {
  let layer = fallback;
  if (z > RAISED_Z && ctx.surfaceLayer) layer = ctx.surfaceLayer(Math.round(y)) || fallback;
  if (obj.parent !== layer) layer.addChild(obj);
}

/** Standing height of a world point (tile top incl. raised devices); 0 off-grid / without a stage. */
export function groundZ(ctx, x, y) {
  if (!ctx.heightAt) return 0;
  const h = ctx.heightAt(Math.round(y), Math.round(x));
  return Number.isFinite(h) && h > 0 ? h : 0;
}

/** Enemy Spine models face right by default like operators (verified by eye on Ark-Models skeletons). */
export const ENEMY_MODEL_FACES_LEFT = false;

/**
 * Leaders the official draws one way only (1 = right, the authored way), by enemy key (GitHub #648). The Hidden Core's
 * 假想敌：管: its prefab enemy_9021_acduml_2 differs from the Final Assault's enemy_9021_acduml only in the BoxCollider2D
 * offset (+1, +1 — data/enemies.json hitArea dx 1) and the boss HUD offset `_bossHudOffset` (+1.4, 0) (local client,
 * 2026-10-15). Both lie right of its spawn tile (row 3, col 9), where its body lies when the model faces right as
 * authored; mirrored to the left it reached 2½ tiles onto the left half (the report's screenshot), while the
 * maintainer's official recording shows it over the boss block. The maintainer also saw the Hidden Core's 假想敌：胄
 * face right; enemy_9013_acstmk_2 is the Final Assault 胄's own prefab, and the Final Assault 管's prefab differs from
 * the hidden one in the collider and the HUD alone, so both Final Assault copies face right as well. [ASSUMED] they
 * never turn (self-bound, SELF_BOUND in server/sim/content/bosses.js); their FaceSwitcher `_defaultLOrR` is 1 (regular
 * enemies 3), read as "right". 阿利斯泰尔, “萨米的意志” and 假想敌：弦 share that 1 but nothing has shown their look yet,
 * so they keep the regular start (left) and their turns.
 */
const FIXED_FACING = Object.freeze({ enemy_9013_acstmk: 1, enemy_9013_acstmk_2: 1, enemy_9021_acduml: 1, enemy_9021_acduml_2: 1 });
/** The official boss HUD's sideways offset from the unit position, tiles (the prefab's `_bossHudOffset.x`), by key. */
const BOSS_HUD_DX = Object.freeze({ enemy_9021_acduml_2: 1.4 });

let _whiteTex = null;
const white = () => (_whiteTex || (_whiteTex = globalThis.PIXI.Texture.WHITE));

/** [CUSTOM] The 猎手 battery's frame, the game's sprite_hunter_bullet (extracted to public/assets/ui/battle/, gitignored):
 *  loaded once; null until it is in or when the file is missing (the frame is then drawn plain). */
const HUNTER_BULLET_URL = '/assets/ui/battle/sprite_hunter_bullet.png';
let hunterBulletTex = null, hunterBulletTried = false;
function hunterBulletTexture(P) {
  if (!hunterBulletTried && typeof Image !== 'undefined') {
    hunterBulletTried = true;
    const img = new Image();
    img.onload = () => { try { hunterBulletTex = P.Texture.from(img); } catch { /* no texture: the plain frame */ } };
    img.src = HUNTER_BULLET_URL;
  }
  return hunterBulletTex;
}

/**
 * [CUSTOM 2026-12-19] (owner: "the bullet meter of … snow hunter … appears too small, and the lines are too thin between the
 * battery cells. on phones, the cells disappear all together. increase the size of the meter to match operator drawn size,
 * and make sure the cell bars don't disappear on smaller screens like phones") the 猎手 battery's size and cells
 * (UnitView._updateMagBar) at `s` px per tile for `n` rounds, `dp` drawn px per CSS px (the renderer's resolution):
 *  - k, the game's HUD unit in our px: one design-screen pixel under the official camera is 1 / 153.69 tile, grown by
 *    MODEL_VS_GAME, by which our operators stand larger than the game's — so the battery keeps the game's size beside the
 *    model at every zoom (was our HP bar's width / 125: 0.68 of that, and capped with the bar at 96 px);
 *  - but never so small that a cell or a gap is under MAG_BAR.minCell / minGap CSS px: the column then grows (a phone);
 *  - the cells and the gaps between them whole drawn pixels, a gap MAG_BAR.gapShare of a cell's pitch (the game's 0.09 —
 *    its _gapFactor — is under a pixel at our size) — `cells[i]` = [offset of cell i's bottom above the column's bottom,
 *    its height], CSS px, cell 0 at the bottom; `ih` the column's height.
 */
export const MAG_BAR = Object.freeze({ hud: 153.69, ih: 45.02, gapShare: 0.3, minCell: 2, minGap: 1.5 });
export function magBarLayout(s, n, dp = 1) {
  n = Math.max(1, n | 0);
  dp = dp > 0 ? dp : 1;
  const cellD = Math.max(1, Math.round(MAG_BAR.minCell * dp)), gapD0 = Math.max(1, Math.round(MAG_BAR.minGap * dp));
  const kMin = (n * (cellD + gapD0)) / dp / MAG_BAR.ih;
  const k = Math.max((s > 0 ? s : 0) * MODEL_VS_GAME / MAG_BAR.hud, kMin);
  const ihD = Math.round(MAG_BAR.ih * k * dp);
  const gapD = n > 1 ? Math.max(gapD0, Math.round((ihD / n) * MAG_BAR.gapShare)) : 0;
  const cellH = (ihD - (n - 1) * gapD) / n, pitchD = cellH + gapD;   // n cells and n − 1 gaps fill the column
  const cells = [];
  for (let i = 0; i < n; i++) {
    const b = Math.round(pitchD * i), t = Math.round(pitchD * i + cellH);
    cells.push([b / dp, Math.max(1, t - b) / dp]);
  }
  return { k, dp, ih: ihD / dp, cells };
}

/** [CUSTOM] The textures of the battery's add flash (common_hunter_bullet_01's star_02 / UI_01 / bena_05), loaded once each. */
const hunterFlashTex = new Map();
function hunterFlashTexture(P, name) {
  if (!hunterFlashTex.has(name) && typeof Image !== 'undefined') {
    hunterFlashTex.set(name, null);
    const img = new Image();
    img.onload = () => { try { hunterFlashTex.set(name, P.Texture.from(img)); } catch { /* none: the flash is left out */ } };
    img.src = '/assets/ofx/tex/' + name + '.webp';
  }
  return hunterFlashTex.get(name) || null;
}

/**
 * [CUSTOM 2026-11-23] (owner: "only when you click on the enemy's model … strictly their spine draws them, not the transparent
 * parts, not the status effects and other effects") the alpha (0–255) a display object draws at canvas point (x, y): the
 * object alone (its current world transforms, skipUpdateTransform) rendered into a 1 × 1 target that holds that pixel, then
 * read back. One target per renderer. 0 when it cannot be read (no renderer, a lost context).
 */
const probeRts = new WeakMap();
export function drawnAlphaAt(P, R, obj, x, y) {
  if (!P || !R || !obj || !Number.isFinite(x) || !Number.isFinite(y)) return 0;
  try {
    let rt = probeRts.get(R);
    if (!rt || rt.destroyed || !rt.baseTexture) { rt = P.RenderTexture.create({ width: 1, height: 1, resolution: 1 }); probeRts.set(R, rt); }
    R.render(obj, { renderTexture: rt, clear: true, transform: new P.Matrix(1, 0, 0, 1, -x, -y), skipUpdateTransform: true });
    const px = R.extract.pixels(rt);
    return px && px.length >= 4 ? px[3] : 0;
  } catch { return 0; }
}
/** A model pixel this opaque (of 255) or more is the model; the soft edge under it is not [ASSUMED]. */
/** [CUSTOM 2026-11-28] How long an impostor whose atlas slot was refused waits before asking again (ms). */
const IMP_RETRY_MS = 1000;
export const MODEL_HIT_ALPHA = 40;

/** [CUSTOM 2026-11-23] The stored-charges mark's sprites (public/assets/local/ui/battlecommon/<name>.png), loaded once each. */
const chargeTex = new Map();
/** [CUSTOM 2026-11-25] the stored-charges badge (units._updateChargeBadge): the prefab's sizes in HUD units (the HP bar
 *  125 wide), its ring's turn (s per revolution), the count's ink lift over the mark's centre (0: centred — the prefab's
 *  +3 only offsets Unity's line box, whose digits sit low) and our enlargement: [CUSTOM 2026-11-25] (owner) the measured
 *  370 / 320 our models stand larger than the game's (style.js MODEL_VS_GAME), in place of the 1.4 guessed before. */
const CHARGE_BADGE = Object.freeze({ disc: 36, ring: 50, font: 26, lift: 0, spin: 10, scale: MODEL_VS_GAME });
/** The badge's scale for a unit drawn at `s` px per tile. */
function chargeBadgeScale(s) { return (clamp(s * UNIT.barWidth, 24, 96) / 125) * CHARGE_BADGE.scale; }
/**
 * [CUSTOM 2026-11-26] (owner: "the position is too high. I want three slots in a row … All are same size") the slot row
 * under an operator (UnitView._layoutSlots): one plate size for the item slots and the skill-range toggle, the row
 * centred under the operator with its top a little below the feet (the front half of its own tile: off the model, inside
 * the underframe's diamond and far from its 撤退 / 出售 buttons at the top) — px per tile `s`, so it keeps its place at
 * every screen size and zoom. `size` / `gap` / `top` in px from the feet; the plate is SLOT_ROW.fill of the sprite
 * (textures.js itemTexture / slotTexture draw a 100 px plate on 128 px). [CUSTOM 2026-11-27] superseded: see below.
 */
// [CUSTOM 2026-11-27] (owner: "for the two item slots and skill range indicator button, remove the slot from the range
// button, size and position both items and skill button roughly where i drew them") the owner's drawing, measured on the
// selection diamond (ui/underframe.js: a screen-space square whose corners are 1.05 × 100 / 110 ≈ 0.955 tile from the tile's
// centre, the operator's feet): two item plates of about a quarter tile in the diamond's lower left, centred 0.30 tile left
// of the feet and just right of them, and the skill-range button right of them, about half a tile, centred 0.51 tile right,
// its icon alone (no plate) — all bottoms on one line 0.47 tile below the feet. Every length is a share of the px per tile
// `s` (no max: the slots keep their place on the diamond at every zoom / screen); the mins only keep them tappable when
// zoomed far out (the pair then spreads from its middle and the button moves right just enough not to touch it). Was: one
// row of three equal 18–46 px slots centred under the feet.
//   plateK / plateMin   item plate side (the sprite is plate / fill: itemTexture draws a 100 px plate on 128 px)
//   pitchK / midX       centre to centre of the two plates / their middle      bottom   the bottom line, below the feet
//   rangeK / rangeMin   the skill-range button's side   rangeX   its centre, right of the feet
// [CUSTOM 2026-11-27] (owner: "Move the skill range button down so the bottom is aligned with bottom of the item slots")
// `rangeInk`: the share of the skill-range sprite under its drawing (sprite_skill_range_off / _on: 136 × 138, the frame's ink
// ends at row 129 — 9 rows of transparency below it), by which the button sits lower so its drawn bottom is the plates'
export const SLOT_ROW = Object.freeze({ plateK: 0.26, plateMin: 16, pitchK: 0.315, midX: -0.1425, bottom: 0.47, rangeK: 0.48, rangeMin: 24, rangeX: 0.51, rangeInk: 9 / 138, fill: 100 / 128 });
/**
 * The row's geometry at `s` px per tile, offsets from the feet: item slot `i`'s centre is (x + dx(i), feetY + dy) and its
 * sprite `size` px (i 0–1; i 2 — the rare third, morph item — left of the first); the skill-range button's centre is
 * (x + range.dx, feetY + range.dy), `range.size` px (its icon fills its sprite).
 */
export function slotRowAt(s) {
  const plate = Math.max(SLOT_ROW.plateMin, s * SLOT_ROW.plateK);
  const size = plate / SLOT_ROW.fill;
  const pitch = Math.max(plate + 2, s * SLOT_ROW.pitchK);
  const c0 = s * SLOT_ROW.midX - pitch / 2, bottom = s * SLOT_ROW.bottom;
  const rs = Math.max(SLOT_ROW.rangeMin, s * SLOT_ROW.rangeK);
  const range = { size: rs, dx: Math.max(s * SLOT_ROW.rangeX, c0 + pitch + plate / 2 + 4 + rs / 2), dy: bottom - rs / 2 + rs * SLOT_ROW.rangeInk };
  return { size, plate, gap: pitch - plate, dy: bottom - plate / 2, dx: (i) => c0 + (i < 2 ? i : -1) * pitch, range };
}
/** [CUSTOM 2026-11-26] A slot plate under (x, y)? (its drawn plate plus a small margin: easy to hit on a phone)
 *  [CUSTOM 2026-11-27] `_fill`: the share of the sprite its drawing covers (the skill-range button's icon fills it: 1) */
function slotHit(sp, hud, x, y) {
  if (!sp || sp.destroyed || !sp.visible || !hud.visible || !(sp.width > 0)) return false;
  const h = (sp.width * (sp._fill || SLOT_ROW.fill)) / 2 + 3;
  return Math.abs(x - sp.x) <= h && Math.abs(y - sp.y) <= h;
}
/**
 * The centre of `label`'s ink in `text`'s box, from its top-left: y the font's ascent (Pixi's TextMetrics) minus half the
 * digits' measured height above the baseline (canvas actualBoundingBox*).
 * [CUSTOM 2026-11-27] (owner: "The charge number isn't centered in the circle sometimes for charge icon") the centre of a
 * text's ink in its texture's px, both ways — x from the glyphs' own bounds (a "1" has wide side bearings: its box's middle
 * is not its ink's), y as before — or null where the browser cannot measure ink.
 */
function inkBox(P, text, label) {
  try {
    const m = P.TextMetrics?.measureText?.(label, text.style);
    const ctx = P.TextMetrics?._canvas?.getContext?.('2d') || globalThis.document?.createElement?.('canvas')?.getContext?.('2d');
    if (!m || !ctx) return null;
    ctx.font = text.style.toFontString();
    const g = ctx.measureText(label);
    if (!Number.isFinite(g.actualBoundingBoxAscent)) return null;
    const pad = (text.style.padding || 0) + (text.style.strokeThickness || 0) / 2;
    const y = pad + m.fontProperties.ascent - (g.actualBoundingBoxAscent - (g.actualBoundingBoxDescent || 0)) / 2;
    const x = Number.isFinite(g.actualBoundingBoxLeft) && Number.isFinite(g.actualBoundingBoxRight)
      ? pad + (g.actualBoundingBoxRight - g.actualBoundingBoxLeft) / 2 : null;
    return { x, y };
  } catch { return null; }
}

function chargeTexture(P, name) {
  if (!chargeTex.has(name) && typeof Image !== 'undefined') {
    chargeTex.set(name, null);
    const img = new Image();
    img.onload = () => { try { chargeTex.set(name, P.Texture.from(img)); } catch { /* none: the mark stays hidden */ } };
    img.src = '/assets/local/ui/battlecommon/' + name + '.png';
  }
  return chargeTex.get(name) || null;
}

/** [CUSTOM] The EP meter's sprites (public/assets/ui/battle/ep/<name>.png), loaded once each; null until loaded. */
const epTex = new Map();
function epTexture(P, name) {
  if (!epTex.has(name) && typeof Image !== 'undefined') {
    epTex.set(name, null);
    const img = new Image();
    img.onload = () => { try { epTex.set(name, P.Texture.from(img)); } catch { /* none: the meter stays hidden */ } };
    img.src = EP_URL + name + '.png';
  }
  return epTex.get(name) || null;
}
const rgbHex = (c) => ((Math.round(c[0] * 255) << 16) | (Math.round(c[1] * 255) << 8) | Math.round(c[2] * 255));

function bar(P, parent, color, alpha = 1) {
  const s = new P.Sprite(white());
  s.tint = color;
  s.alpha = alpha;
  s.anchor.set(0, 0.5);
  parent.addChild(s);
  return s;
}

/**
 * Shared context handed to every view by app.js (`audio`: the audio manager of public/js/audio.js — prep landings, land()).
 * @typedef {{ P: any, layers: { shadow: any, units: any, bars: any, groundFx: any },
 *   assets: any, audio?: any, cam: () => any, heightAt: (r:number,c:number)=>number, fx: any, time: () => number,
 *   settings: { damageNumbers: boolean, gfx?: Record<string, any>, ammoEnergyCount?: boolean } }} ViewCtx
 */

/**
 * [CUSTOM] (user report 2026-10-25: 荒芜拉普兰德's S3 pose lost the staff she holds up high) The box every clip of a
 * skeleton reaches — the union of its bounds over each animation, sampled through it — measured once per skeleton data
 * on a spare skeleton (same skin). The impostor slot was sized from the pose the model was built in (its idle), so a
 * clip reaching above it (a staff raised twice her height) was cut off at the slot's edge. → a Rectangle-like box, or
 * null when it cannot be measured.
 */
const POSE_BOUNDS = new WeakMap();
const POSE_SAMPLES = 6;
function poseBounds(sp) {
  const data = sp?.spineData;
  if (!data || typeof sp.constructor !== 'function') return null;
  const skin = sp.skeleton?.skin?.name || '';
  let byData = POSE_BOUNDS.get(data);
  if (!byData) { byData = new Map(); POSE_BOUNDS.set(data, byData); }
  if (byData.has(skin)) return byData.get(skin);
  let box = null;
  let s = null;
  try {
    s = new sp.constructor(data);
    s.autoUpdate = false;
    if (sp.skeleton?.skin) { s.skeleton.setSkin(sp.skeleton.skin); s.skeleton.setSlotsToSetupPose(); }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    // (the deploy clips left out: a Start that drops the model in from far above its tile — 荒芜拉普兰德's, 1.7 k px up
    // at its first frame — would make every slot several times taller; its first frames stay cut as before)
    for (const a of data.animations || []) {
      if (/^Start/.test(a.name)) continue;
      for (let k = 0; k < POSE_SAMPLES; k++) {
        s.skeleton.setToSetupPose();
        s.state.clearTracks();
        s.state.setAnimation(0, a.name, false);
        s.update((a.duration * k) / (POSE_SAMPLES - 1));
        const b = s.getLocalBounds();
        if (!(b && Number.isFinite(b.width) && b.width > 0 && b.height > 0)) continue;
        x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.width); y1 = Math.max(y1, b.y + b.height);
      }
    }
    if (x1 > x0 && y1 > y0) box = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  } catch { box = null; }
  try { s?.destroy({ children: true }); } catch { /* ignore */ }
  byData.set(skin, box);
  return box;
}

/** Scratch skeletons per skeleton data (bonePose): one pose is computed and read at a time. */
const POSE_SKELETONS = new WeakMap();
/** Bones by name per skeleton (spine's findBone walks every bone): a skeleton's bones keep their identity. */
const BONES = new WeakMap();

/** A skeleton's bone by name (cached), or null. */
function boneOf(sk, name) {
  let m = BONES.get(sk);
  if (!m) { m = new Map(); BONES.set(sk, m); }
  let b = m.get(name);
  if (b === undefined) { b = (typeof sk.findBone === 'function' && sk.findBone(name)) || null; m.set(name, b); }
  return b;
}

/**
 * A bone of a Spine display posed by one clip alone at a time — `anim` / `time`, else its first track's clip at the
 * track's time — on a scratch skeleton of the same data, so the model drawn (and its cross-fade) is untouched; null
 * when there is no clip or the runtime's shape is unknown.
 * @param {any} sp a PIXI.spine Spine
 * @param {any} bone a bone of its skeleton
 * @param {any} [anim] a spine Animation
 * @param {number} [time] seconds into it
 */
export function bonePose(sp, bone, anim, time) {
  try {
    const tr = sp.state && sp.state.tracks ? sp.state.tracks[0] : null;
    const a = anim || (tr && tr.animation);
    if (!a || typeof a.apply !== 'function') return null;
    let s = POSE_SKELETONS.get(sp.spineData);
    if (!s) { s = new sp.skeleton.constructor(sp.spineData); POSE_SKELETONS.set(sp.spineData, s); }
    const t = Number.isFinite(time) ? time : typeof tr.getAnimationTime === 'function' ? tr.getAnimationTime() : tr.trackTime;
    const loop = !anim && !!tr.loop;
    // one pose serves every point read of it (a shot and its muzzle flash read the same strike frame)
    if (s._poseOf !== a || s._poseAt !== t || s._poseLoop !== loop) {
      s.setToSetupPose();
      // MixBlend.setup (0), MixDirection.mixIn (0): the clip over the setup pose, as a track's first application does
      a.apply(s, t, t, loop, null, 1, 0, 0);
      s.updateWorldTransform();
      s._poseOf = a; s._poseAt = t; s._poseLoop = loop;
    }
    return boneOf(s, bone.data ? bone.data.name : bone.name);
  } catch { return null; }
}

/** [CUSTOM 2026-11-23] 设置「半速角色动作」: the next unit's frame of the two (UnitView._drawDirect), alternating. */
const HALF_PHASE = { next: 0 };

export class UnitView {
  /**
   * @param {ViewCtx} ctx
   * @param {object} info UnitInfo-like: { id, uid?, kind, side, defId, spine, avatar, tier, golden, facing, maxHp, boss?, motion?, name? }
   * @param {{ prep?: boolean }} [opts]
   */
  constructor(ctx, info, opts = {}) {
    const P = ctx.P;
    this.ctx = ctx;
    this.P = P;
    this.info = { ...info };
    this.id = info.id;
    this.uid = info.uid ?? null;
    // the skill slot whose Spine clip the unit shows (DESIGN §16): an ally's equipped skill; an enemy's cast slot when the
    // sim reports one (`cast` event, setSkillSlot — a multi-skill boss's Skill_01..04, PR #275)
    this.skillIndex = Number.isInteger(info.skillIndex) ? info.skillIndex : null;
    this._cast = null;            // the last `cast` of a strike slot (onCast): { index, t }
    this.prep = !!opts.prep;
    this.lodIdle = opts.lod === 'idle';
    this.culled = false;          // outside the viewport this frame (not animated, not drawn)
    this._offDt = 0;              // animation time skipped while culled
    this._faceHold = 0;           // how long a cast keeps the Front model round after its flag (game s; _skillFacesFront)
    this.isEnemy = info.side === 'enemy';
    this.isBoss = !!info.boss;
    // a leader drawn one way only, and its boss HUD beside the model (FIXED_FACING / BOSS_HUD_DX, GitHub #648)
    this.fixedFacing = (this.isEnemy && FIXED_FACING[info.defId]) || 0;
    this.hudDx = (this.isEnemy && BOSS_HUD_DX[info.defId]) || 0;
    // enemies: the official prefab's size factor (1 for operators, summons and enemies at the standard size)
    const def = this.isEnemy && ctx.lookupDef ? ctx.lookupDef(info) : null;
    this.modelK = this.isEnemy ? enemyModelScale(def) : 1;
    // a fast enemy walks on its model's own Run cycle when it has one (PR #275 by @xcdoge: 猎狗pro, moveSpeed 1.9, Run_Loop
    // 0.53 s next to Move_Loop 0.80 s; also 深池侦察犬 1.7). [ASSUMED] the threshold: faster than the standard 1
    this.moveFast = this.isEnemy && Number(def?.stats?.moveSpeed) > 1;
    // the official's own model quirks (enemies.json, read from its battle prefabs — tools/local-extract/enemy_model_offsets.py,
    // PR #211): a vertical stretch (its Graphic scale's sy / sx, the two 帝国炮火先兆者 at 1.263) and a mirrored X scale
    // (the Graphic's sx is negative, so the official draws the authored model flipped: 木制瑞印)
    this.modelKY = this.isEnemy ? enemyModelScaleY(def) : 1;
    this.mirrorX = this.isEnemy && !!(def && def.mirrorX);
    this.isToken = info.kind === 'token';
    this.golden = !!info.golden;
    this.tier = clamp(Number(info.tier) || 1, 1, 6);
    this.x = Number(info.x) || 0; this.y = Number(info.y) || 0; this.z = 0;
    this.zTarget = null;          // battle: standing height the feet ease towards (tile top under the unit; 0 for enemies)
    this.slide = null;            // a push / pull slide (slideTo): held, then easing into the sim's position (update)
    /** @type {number|null} */
    this.shadowZ = null;          // an enemy flyer's shadow height (the tile top under it), else null: the shadow is at z
    /** @type {number|null} */
    this.shadowZTarget = null;
    this.flying = info.motion === 'FLY';
    this.hover = 0;               // flying: body height above the road / the ground under it (the lift's world z part)
    this.hoverH = 0;              // the lift's length (tiles up the drawn model: FLY_HOVER, 浮空, 起飞)
    this.hoverX = 0; this.hoverY = 0;   // the lift's world x / y parts (along the camera's up: liftVector)
    this.dir = this.isEnemy ? null : unitDir(info);
    // whether the direction is known (UnitInfo / piece `dir`), not just the legacy ±1: battle and scouting views show
    // the ground wedge only then (a derived RIGHT would mislabel an UP / DOWN operator)
    this.hasDir = !this.isEnemy && typeof info.dir === 'string' && DIRS.includes(info.dir.toUpperCase());
    // [CUSTOM] (owner's report 2026-11-20; the game's CharacterAnimator.OnFaceChanged: only a LEFT / RIGHT face turns the
    // model, an UP / DOWN one keeps the side it faced) an UP / DOWN unit takes the side its info gives (`facing`: the
    // mirrored half's pieces face left)
    this.facing = this.dir === 'LEFT' ? -1 : this.dir === 'RIGHT' ? 1 : info.facing === -1 ? -1 : 1;
    this.visFacing = this.isEnemy ? -1 : this.facing;
    // [CUSTOM] 炎佑 (an ally on its own wings) turns left / right like an enemy: towards what it attacks or burns, and
    // the way it flies
    this.turns = !this.isEnemy && (info.defId === 'enemy_9012_acloon' || info.spine === 'enemy_9012_acloon');
    // [CUSTOM] operators and summons turn (left / right) to the enemy they attack, and back to their deploy direction
    // once nothing is left to attack (snapshot UF.NOTARGET)
    this.facesTarget = !this.isEnemy && (info.kind === 'op' || info.kind === 'token');
    this.hp = Number(info.maxHp) || 1; this.maxHp = Number(info.maxHp) || 1; this.ghostHp = this.hp;
    this.sp = 0; this.spMax = 0;
    this.ammo = null;             // [rounds left, rounds in the magazine] while an ammo skill runs (sync; b.snap `ammo`)
    this.wolves = null;           // [狼影 left, the talent's maximum] of a 狼群 (sync; b.snap `wolves`)
    this.mag = null;              // [CUSTOM] [rounds left, held] of a 猎手's magazine (sync; b.snap `mag`)
    this.coins = null;            // [balance, cap] of 琳琅诗怀雅's skill purse, including zero
    this.coinHud = null;
    this.chargeHud = null;         // the stored-charges badge above the head (_updateChargeBadge)
    this.energy = null;           // [stored energies, the trait's maximum] of a 秘术师, including zero (sync; b.snap `energy`)
    this.energyHud = null;
    this.shield = 0;              // the 护盾 HP it holds (sync; b.snap `shield`): its part of the HP bar
    this.neg = 0;                 // the share of its cap a negative-HP pool holds, 0 = none (sync; b.snap `neg`, 斩业星熊's 我执)
    this.motes = null;            // 魔王's orbiting 「微尘」: { n, wide } | null (sync; b.snap `motes`, render/motes.js)
    this.moteRing = null;
    this.layers = 0;              // hit-negating 护盾 layers (sync; b.snap `layers`: the official layer effect, vfx/talentfx.js)
    this.charges = null;          // [stored, maximum] of a charge skill (sync; b.snap `charges`: vfx/skillfx.js)
    this.sfx = null;              // the official effect its 隐匿 / 迷彩 wears (sync; b.snap `sfx`: ofx stealthFx)
    this.flags = 0; this.anim = ANIM.IDLE;
    this.statuses = new Set();
    this.alive = true;
    this.leaking = false;         // through the exit: leave() (no Die clip, no drop)
    this.dying = 0;               // seconds left of the death fade (0 = not dying)
    this.dieT = 0;                // seconds since die() (the Die clip's clock; a late Spine model catches up)
    this.remove = false;          // set when the death fade ended (owner removes the view)
    this.down = null;             // knocked out, waiting to redeploy: { until, total, state } (setDown) — no fade meanwhile
    this.gameT = 0;               // battle game time of the frame (render clock), for the redeploy ring's countdown and the element bar's refill
    this.el = null; this.elFill = 0; this.elUntil = 0; this.elDur = 0;   // shown element gauge (sync)
    this._elBar = null;           // { root, disc, bg, fill } sprites of the element gauge row, built on first use
    this._wolfPips = null;        // { root, back[], lit[] } diamonds of the 狼影 row, built on first use
    this.ammoCuts = [];           // the thin separators between the ammo bar's cells (_updateAmmoCuts)
    this._downRing = null;        // { disc, track, arc, text } sprites (text: the shared label, textures.js downLabel), built on first use
    // [CUSTOM] (owner's report 2026-11-15) only an enemy fades in (the game's born colour tween, `_disableBornTweenColor` on
    // its prefab); an operator's view has none — it stands there at once
    this.alpha = 1; this.fadeIn = this.prep || !this.isEnemy ? 1 : 0;
    this.lunge = 0; this.lungeDir = { x: 1, y: 0 };
    this.flash = 0;
    this.bob = Math.random() * Math.PI * 2;
    this.hovered = false; this.dimmed = false; this.lift = 0;
    this.lastAtk = -1; this.atkSeen = false;
    // `atkKnown`: the interval came from the sim (the spawn info's atkInterval or a 'rate' event), so a measured gap must
    // not overwrite it 鈥?a pause (a stop, a stun, a redeploy) is not a slower attack rhythm (render/attackRate.js).
    this.atkKnown = Number.isFinite(Number(info.atkInterval)) && Number(info.atkInterval) > 0;
    // `rateSeen`: a 'rate' event (render/app.js) carried an interval AFTER this view was spawned. UnitInfo is spawn-time
    // metadata — ordinary snapshots do not refresh it — so once an event has spoken, the snapshot's copy is stale and must
    // not overwrite it (the frame loop drains events BEFORE sync()).
    this.rateSeen = false;
    this.atkInterval = startAtkInterval(info.atkInterval, defaultInterval(ctx, info));
    this.shake = 0;
    this.screen = { x: 0, y: 0, s: 1, top: 0 };
    this.placed = false;          // set by the first update's projection: until then `screen` is not on screen (bounds)
    this.destroyed = false;
    this.form = typeof info.form === 'string' ? info.form : null;   // the unit's model form: an enemy's mode, a 傀儡师's 替身 (setForm, FORMS)
    this._dieForm = null;         // the form it died in (die): a model built while it lies down shows that form's death

    // --- display objects
    this.shadow = new P.Sprite(ctx.shadowTex || shadowTexture());
    this.shadow.anchor.set(0.5);
    this.shadow.alpha = 0.55;
    ctx.layers.shadow.addChild(this.shadow);

    this.root = new P.Container();
    this.root.sortableChildren = false;
    ctx.layers.units.addChild(this.root);

    const fx = fxAtlas();
    this.aura = null;
    if (this.golden) {
      this.aura = new P.Sprite(fx.tex.glow);
      this.aura.anchor.set(0.5, 0.62);
      this.aura.tint = 0xffc94a;
      this.aura.blendMode = P.BLEND_MODES.ADD;
      this.root.addChild(this.aura);
    }
    this.body = new P.Container();
    this.root.addChild(this.body);
    this.fallback = new P.Sprite(P.Texture.EMPTY);
    this.fallback.anchor.set(0.5, 1);
    this.body.addChild(this.fallback);
    this._bornAt = nowMs();
    this.actor = null;
    this.spineReady = false;
    this._modelDirty = false;            // died / stood up since the last frame: update() checks Front ⇄ Back (_syncModel)
    this._pendingDeployElapsed = null;  // elapsed game seconds until a late model can continue Start
    this._deployClip = null;            // [CUSTOM] the deploy clip of a skill starting with the deployment (onDeploy)
    this._landUntil = 0;                 // a prep landing (land) owns the Start clip until then (ms, performance clock)
    this._spineBusy = false;             // a Spine load of this view is in flight
    this._spineTries = 0;                // failed loads since the last model (SPINE_RETRY_MS)
    this._retryAt = 0;                   // when the next retry is due (ms, performance clock; 0 = none)
    this._spineHidden = false;           // the load in flight began while the tab was hidden (SPINE_STUCK_MS)
    this._stuckAt = 0;                   // when that load is started again unless it settled (ms; 0 = none)
    this.baseTint = 0xffffff;            // the drawn model's own tint (ALIAS_TINT), under the status tints

    this.hud = new P.Container();
    ctx.layers.bars.addChild(this.hud);
    this._buildHud();

    this.facingArrow = null;
    this._loadPicture();
    this._loadSpine();
  }

  // ---- loading ---------------------------------------------------------------------------------------------

  _frameColor() {
    if (this.isEnemy) return this.isBoss ? ENEMY_FRAME.boss : this.tier >= 2 ? ENEMY_FRAME.elite : ENEMY_FRAME.normal;
    if (ICE_TOKENS.has(this.info.defId)) return ICE_FRAME;
    if (this.golden) return 0xffc600;
    return TIER_COLORS[this.tier] || TIER_COLORS[1];
  }

  // The fallback portrait (avatar in a rarity diamond, a 160×160 canvas cached by textures.js) is built lazily, on
  // the first frame it is actually visible: never for a unit whose Spine model is ready before that, and never as
  // an image-less placeholder that the avatar replaces a moment later (the placeholder only shows when the avatar
  // is missing or still loading after PIC_WAIT_MS).
  /** The picture the manifest names for this unit now (an ICE_TOKENS unit takes none: the token fallback would be its
   *  owner's face — assets.js tokenAvatarUrl). `info.skin` (docs/SKINS.md): an appearance of the operator that ships its
   *  own avatar; the retry path compares the URL, so a switch to another skin re-resolves the diamond (a view stays up
   *  only while its info does not change — render/app.js applyInfo). */
  _pictureUrl() {
    const a = this.ctx.assets;
    const o = this.info.skin ? { skin: this.info.skin } : undefined;
    return ICE_TOKENS.has(this.info.defId) ? null : a && (a.picture ? a.picture(this.info.avatar, o) || a.picture(this.info.defId, o) || a.picture(this.info.spine, o) : null) || null;
  }

  /** @param {boolean} [replace] another picture replaces a shown one: the old one stays on the diamond until it is there */
  _loadPicture(replace = false) {
    const a = this.ctx.assets;
    const url = this._pictureUrl();
    const old = replace && this._pic && this._pic.state === 'img' ? this._pic : null;
    // the key carries the skinId too (docs/SKINS.md): a switch otherwise keeps the previous appearance's portrait
    this._pic = { key: String(this.info.avatar || this.info.defId || 'unknown') + (this.info.skin ? `|${this.info.skin}` : ''), color: this._frameColor(), img: null, state: 'none', shown: null, t0: nowMs(), url, prev: !!old };
    if (!url || !a.image) return;
    const cached = typeof a.imageNow === 'function' ? a.imageNow(url) : null;
    if (cached) { this._pic.img = cached; this._pic.state = 'img'; return; }
    this._pic.state = 'wait';
    const pic = this._pic;
    Promise.resolve().then(() => a.image(url)).then((img) => {
      if (img) { pic.img = img; pic.state = 'img'; } else pic.state = 'none';
    }, () => { pic.state = 'none'; });
  }

  /**
   * No picture any more (the manifest names none: its layer went away): a fresh record — a load still in flight resolves
   * into the old one and is never drawn — and nothing of the old picture on the diamond (the placeholder comes back with
   * _ensurePicture while no model shows).
   */
  _clearPicture() {
    this._pic = { key: String(this.info.avatar || this.info.defId || 'unknown'), color: this._frameColor(), img: null, state: 'none', shown: null, t0: nowMs(), url: null, prev: false };
    try { this.fallback.texture = this.P.Texture.EMPTY; } catch { /* ignore */ }
  }

  /**
   * No model any more (the manifest names none: a plugin's model for a slot the installation leaves empty, its layer gone):
   * the model shown is dropped and released, a load in flight superseded (`_spineReq`: it releases its entry when it
   * lands, never shown), the retries stopped — and the diamond shows again.
   */
  _dropModel() {
    this._spineReq = (this._spineReq || 0) + 1;
    if (this.actor) this._dropActor();
    this._spineBusy = false;
    this._spineHidden = false;
    this._resolved = null;
    this.entry = null;
    this._retryAt = 0;
    this._stuckAt = 0;
    this.swapT = 0;
    this.fallback.visible = true;
    this.fallback.alpha = 1;
  }

  /** Put the right diamond on the fallback sprite (called while the fallback is visible). */
  _ensurePicture() {
    const pic = this._pic;
    if (!pic || this.destroyed) return;
    let want = pic.state === 'img' ? 'img' : 'placeholder';
    // still loading: nothing new yet (a replaced picture keeps the old one meanwhile; else the placeholder after a while)
    if (pic.state === 'wait' && (pic.prev || nowMs() - pic.t0 < PIC_WAIT_MS)) want = null;
    if (!want || pic.shown === want) return;
    // a drawn picture is cached by its URL too: another picture of the same unit (a cosmetic plugin's) is another diamond
    const key = want === 'img' && pic.url ? `${pic.key}|${pic.url}` : pic.key;
    this.fallback.texture = diamondTexture(key, want === 'img' ? pic.img : null, pic.color, { enemy: this.isEnemy, golden: this.golden, ice: ICE_TOKENS.has(this.info.defId) });
    pic.shown = want;
  }

  /**
   * The Spine entry the manifest names for this unit now — Front/Back rule (research 07 §5.5 / 09 §1.2): Front facing
   * right/down (mirrored for left), Back facing up — while standing (a knocked-out operator lies with the model that has
   * a fall: _wantsBack) —, or null.
   * @param {boolean} [back]
   */
  _modelEntry(back = this._wantsBack()) {
    const a = this.ctx.assets;
    const id = this.info.spine || this.info.defId;
    // 皮肤 (docs/SKINS.md): `info.skin` is the owner's chosen appearance; sparkineEntry falls back to the operator's own
    // model when the manifest holds no such skin (or no model for it), so a view always resolves something to draw
    return a && a.spineEntry && id ? a.spineEntry(id, this._skinOpts(back)) || null : null;
  }

  /** spineEntry options of this unit's model: its outfit — a summon's is its summoner's (`info.skinOf`, [CUSTOM 2026-11-28]). */
  _skinOpts(back) {
    if (!this.info.skin) return { back };
    return this.info.skinOf ? { back, skin: this.info.skin, skinOf: this.info.skinOf } : { back, skin: this.info.skin };
  }

  /** @param {boolean} [retry] load again even after a remembered failure (assets.js acquire `{ retry }`) */
  _loadSpine(retry = false) {
    const a = this.ctx.assets;
    if (!a || !a.spineEntry || !a.spine) return;
    const id = this.info.spine || this.info.defId;
    const back = this._wantsBack();
    const entry = this._modelEntry(back);
    // ([CUSTOM 2026-11-26] (owner: "enemies in crowds, always model") no crowd setting keeps an enemy as its marker)
    if (!entry) return;
    this.entryBack = back;
    this._resolved = entry; // what the manifest named (the model drawn may be its `fallback`)
    this._acquireSpine(entry, id, retry);
  }

  /**
   * Re-resolve what this view draws (public issue #8 item 5; DESIGN §32 P1a): the picture when it has none (no avatar URL —
   * the asset manifest arrived after the view was built — or the image failed) or when the manifest names another one now,
   * and, at once, the Spine model when none is shown and none is loading (no manifest entry then, or a load that failed /
   * timed out) or when the manifest names another model than the one shown or loading — a room's cosmetic plugins that
   * arrived after the board was built, a personal plugin switched during a match, a plugin file that failed and fell back
   * (the new model replaces the old in place, no fallback diamond in between). render/app.js calls it for every view when
   * the manifest changes (assets.js onChange) and when the tab is shown again. A load still in flight that began while the
   * tab was hidden gets SPINE_STUCK_MS from now (the tab visible) to finish, then `update` starts it again (GitHub #68).
   * Nothing to do otherwise.
   */
  retryAssets() {
    if (this.destroyed) return;
    const url = this._pictureUrl();
    if (!this._pic || this._pic.state === 'none') this._loadPicture();
    else if (url && url !== this._pic.url) this._loadPicture(true);
    // the picture came from a layer that is gone — the manifest names none now (a plugin's art for a slot the installation
    // leaves empty): off the diamond, and a load still in flight lands in the old record, never this view's
    else if (!url && this._pic.url) this._clearPicture();
    // another model than the one shown / loading (compared by skeleton URL: the same file is the same model), for the
    // side it was resolved for (Front ⇄ Back stays _syncModel's); the optional local-client model that only arrived now
    // (data/local-assets.json late: its `fallback` is the model shown) is no change — a view keeps its model then, as
    // before cosmetic plugins (DESIGN §13)
    const want = this._modelEntry(this._resolved ? !!this.entryBack : this._wantsBack());
    // the model likewise: none named now → none drawn, a load in flight dropped (it releases its entry when it lands)
    if (!want && this._resolved) { this._dropModel(); return; }
    const moved = !!want && !!this._resolved && want.skel !== this._resolved.skel
      && !(want.local && want.fallback && want.fallback.skel === this._resolved.skel);
    if (this.actor) {
      if (moved) { this._retryAt = 0; this._loadSpine(true); }
      return;
    }
    if (!this._spineBusy || moved) { this._retryAt = 0; this._loadSpine(true); return; }
    if (this._spineHidden && !this._stuckAt && !globalThis.document?.hidden) this._stuckAt = nowMs() + SPINE_STUCK_MS;
  }

  /**
   * Load `entry` and show it. Every acquire is paired with exactly one release: a superseded / failed / post-destroy
   * load releases its own entry; the displayed model's entry (`_actorEntry`) is released when that model is replaced or
   * destroyed. A model that fails to load falls back to the entry's `fallback` (an optional local-client model,
   * assets.js spineEntry: DESIGN §13) when it names one; otherwise the view keeps its fallback diamond and — while no
   * model is shown — loads again after SPINE_RETRY_MS (a timed-out or failed download used to stay a diamond for good).
   */
  _acquireSpine(entry, id, retry = false) {
    const a = this.ctx.assets;
    this.entry = entry;
    const req = this._spineReq = (this._spineReq || 0) + 1;
    this._spineBusy = true;
    this._spineHidden = !!globalThis.document?.hidden;
    this._stuckAt = 0;
    // [CUSTOM] (owner's report 2026-11-24: every 灼热源石虫 out of the blue box showed the diamond for a moment) a model
    // already in the cache lands before the next frame: a view that is only being created shows it at once — the
    // cross-fade below is for a diamond that stood while the model downloaded
    const cached = !!a.spine.peek?.(entry) && nowMs() - (this._bornAt || 0) < FRESH_VIEW_MS;
    a.spine.acquire(entry, retry ? { retry: true } : undefined).then((data) => {
      if (req === this._spineReq) { this._spineBusy = false; this._stuckAt = 0; }
      if (this.destroyed || req !== this._spineReq) { this._releaseEntry(entry); return; }
      this._spineTries = 0;
      this._retryAt = 0;
      let actor = null;
      try {
        actor = new SpineActor(data, entry);
        // [CUSTOM 2026-12-31] (owner: "the upcoming enemies preview has many units that are mostly identical, any way to
        // save there" → "Both") the upcoming wave's copies of one enemy show one pose while they play the same
        // (render/gpuSkin.js GpuSkin.share: the group's first poses, the others draw it; any difference and they pose
        // themselves)
        if (this.lodIdle && actor.gpu && typeof actor.gpu.share === 'function') actor.gpu.share(`pen:${typeof entry?.skel === 'string' ? entry.skel : this.info.spine}`);
        actor.stunIdle = !this.isEnemy;
        actor.skillOnAttack = !!this.info.skillOnAttack;   // [CUSTOM] (古米 S1) the skill's clip is its next attack's   // [CUSTOM] an operator without a stun clip idles while stunned
        actor.setSkillIndex(this.skillIndex ?? undefined);
        // Query at attack time: late index loads, skill slots and facing changes need no new model or request.
        actor.skillAttackMode = () => {
          // §34.31 / §35.20 verify operator mappings only; enemy abilities and token controllers keep their roles.
          if (this.info.kind !== 'op') return { preserve: true };
          const mode = skillAttackMode(this.ctx.skillAttackIndex?.(), {
            info: this.info, rec: this.ctx.lookupDef?.(this.info), skillIndex: this.skillIndex,
          });
          return mode ? { ...mode, down: this.dir === 'DOWN' } : null;
        };
        actor.setRunMode(this.moveFast);
        // enemies play their attack clip once per attack, then walk on (GitHub #58: the sim stands them for that clip)
        actor.clipPerAttack = this.isEnemy;
        // [CUSTOM] (owner's report 2026-11-14: 杰斯顿·威廉姆斯's revive was silent) an enemy's clip events ring the game's
        // battle.ON_SPINE_EVENT_TRIGGER banks (audio.js spineEventSfx) — not while the model is hidden / off the field
        if (this.isEnemy) {
          actor.onEvent = (name) => {
            if (this.destroyed || this.actor !== actor || this.root?.visible === false) return;
            try { this.ctx.audio?.spineEventSfx?.(this.info.defId, name, null); } catch { /* ignore */ }
          };
        }
      } catch (err) {
        console.warn('[render] spine build failed', id, err?.message || err);
        this._releaseEntry(entry);
        // a cosmetic plugin's model the renderer cannot build falls back like one that did not load (assets.js `failed`:
        // the manifest changes, retryAssets loads the installation's); the installation's own: no change
        try { a.failed?.(entry.skel); } catch { /* ignore */ }
        return;
      }
      // a Front ⇄ Back swap (setDir, or knocked out / standing again: _syncModel) replaces the previous model in place:
      // no fallback diamond in between; a deploy clip it was playing goes on on the new model (an operator facing UP
      // redeployed: its Back model takes over from the Front model it lay down with)
      const swap = !!this.actor;
      const deployed = swap && this.alive ? this.actor.deployElapsed() : this._pendingDeployElapsed;
      this._pendingDeployElapsed = null;
      if (swap) this._dropActor();
      this.actor = actor;
      this._actorEntry = entry;
      // the web alias of a local-only model — [CUSTOM 2026-12-15] (owner: "pyric originium slug and blazing … It's like
      // the same picture tinted red and yellow") never the slug's own model, wherever the manifest serves it from (the
      // install's extraction now lists it as the enemy's `spine`, without the `local` mark)
      const own = String(entry.skel || '').includes(`/${id}/`);
      this.baseTint = (!entry.local && !own && ALIAS_TINT[id]) || 0xffffff;
      this.body.addChild(this.actor.spine);
      this.spineReady = true;
      this.swapT = swap || cached ? 1 : 0;
      this.actor.spine.alpha = this.swapT;
      if (cached && !swap) this.fallback.visible = false;
      // measure the clips it can play now (sampled over the next frames, render/app.js stepClipBounds): its impostor box
      // is ready before a crowd needs it (_impBox)
      try { this.actor.clipBounds([...this._clipNames().keys()]); } catch { /* _impBox asks again */ }
      // a mode the unit is already in (a model built or rebuilt after the change): its clip set, no change clip — a dead
      // one lies in the form it died in (a 替身 knocked out: the sim resets the form at once, but the Front model it lies
      // down with facing UP, §22.1, is built a frame later; a model rebuilt while it is down)
      const f = this._formSpec() || (this.alive ? null : this._dieForm);
      if (f) this.actor.setForm(f.roles);
      if (f?.skin) this.actor.setFormSkin?.(f.skin);   // [CUSTOM] a form that wears a skin (FORMS `skin`)
      // replay current state (a dead model resumes its Die clip where it would be — a knocked-down one holds its end)
      if (!this.alive) {
        const d = this.actor.die();
        const at = Math.min(d, this.dieT * (this.ctx.animRate?.() || 1));
        if (at > 0) this.actor.update(at);
      } else {
        // the skill stance: the flag still on, or its clip's window not yet over — an instant skill's UF.SKILL lasts a
        // single snapshot while the Front model is only being loaded now (剑雨's clip is 2.17 s), and a model built after
        // the flag dropped used to stand in its idle on the Front model: the turn happened, the skill animation did not
        if (this.flags & UF.SKILL || (this._faceHold > 0 && this._skillFacesFront())) {
          this.actor.setSkill(true);
          // a late Front model starts the clip from its beginning: keep it on screen for the clip's own length (and its
          // End) instead of the window the flag left
          const d = this._skillFaceDur(false) + this._skillFaceDur(true);
          if (d > 0) this._faceHold = Math.max(this._faceHold, d);
        }
          // [CUSTOM] a fresh enemy model starts on its resting clip outright (walking / flying), no blend in from Idle
          this.actor.setBase(this._baseFromAnim(), { snap: !swap && this.isEnemy });
        if (deployed != null) { this.actor.deploy(this._deployClip); if (deployed > 0) this.actor.update(deployed); }
        // a deploy clip (Gravel's drop from the air) is the entrance itself: shown at once, no fade-in over it
        if (deployed != null && this.actor.mode === 'deploy') { this.swapT = 1; this.actor.spine.alpha = 1; }
        // a stealth-driven form (STEALTH_FORMS): the pose of the clip set in force now, even under a frozen stun
        if (STEALTH_FORMS[id]) this.actor.syncFormPose();
      }
    }, () => {
      if (req === this._spineReq) { this._spineBusy = false; this._stuckAt = 0; }
      this._releaseEntry(entry);
      if (this.destroyed || req !== this._spineReq) return;
      if (entry.fallback) { this._acquireSpine(entry.fallback, id, retry); return; }
      // keep the fallback diamond (or the model already shown: a failed Front ⇄ Back swap) — and try again later
      if (!this.actor && this._spineTries < SPINE_RETRY_MS.length) this._retryAt = nowMs() + SPINE_RETRY_MS[this._spineTries++];
    });
  }

  _formSpec() {
    const form = this.form || (isManifold(this.info) ? 'Default' : null);
    const f = form ? FORMS[this.info.spine || this.info.defId]?.[form] || null : null;
    if (f?.combat && this._manifoldCombat) return { ...f, roles: { ...f.roles, attack: loop(f.combat), skill: { ...f.roles.skill, loop: f.combat } } };
    return f;
  }

  /** Existing 'copy' fx: select one official form, before its next attack (both board renderers). */
  copyFrom(rec) {
    if (!isManifold(this.info)) return;
    const form = manifoldCopyForm(rec);
    if (form) this.setForm(form);
  }

  _attackForm(kind) {
    if (!isManifold(this.info)) return;
    const form = manifoldAttackForm(kind);
    const combat = kind === 'none' && !!(this.flags & UF.BLOCKED), changed = combat !== this._manifoldCombat;
    this._manifoldCombat = combat;
    // A late join / split clone has no copy event. Do not replay a transformation over its attack.
    if (form && form !== this.form) this.setForm(form, { late: Infinity });
    else if (changed && this.actor) this.actor.setForm(this._formSpec()?.roles || null);
  }

  /**
   * The unit changed mode (the `form` of a sim fx — shared/protocol.js fxForm; `fx` = that fx's extra): the mode's clip
   * set (FORMS) after its change clip, and its closing clip (`end`, landing in the `next` form's clips) timed to end
   * `fx.dur` game s later — the unit is still in this mode while it plays (an ember can be beaten in its last second),
   * so this mode's death clip stays until the next mode's fx; null goes back to the manifest clips (through the old
   * mode's `leave` clip when it has one: a 替身's 本体 coming back); a kind this skeleton has no clip set for (an arts
   * barrier, a broken charge …) changes nothing. Kept for a model built later.
   */
  setForm(kind, fx = null) {
    const k = typeof kind === 'string' ? kind : null;
    if (k === this.form) return;
    if (k && !FORMS[this.info.spine || this.info.defId]?.[k]) return;
    const prev = this._formSpec();
    this.form = k;
    this.info.form = k;
    const f = this._formSpec();
    if (!this.actor) return;
    const dur = fx && Number(fx.dur);
    let next = f && f.next ? FORMS[this.info.spine || this.info.defId]?.[f.next]?.roles || null : null;
    if (next && typeof f.roles.die === 'string') next = { ...next, die: f.roles.die };
    // an fx handed out late (render/app.js: a stall, a hidden tab) skips a change clip that would already have ended
    const late = fx && Number(fx.late) > 0 ? Number(fx.late) : 0;
    // ([CUSTOM 2026-12-06] a change of several clips — FORMS `change` a list — lasts them all)
    const changeDur = (c) => (Array.isArray(c) ? c.reduce((t, x) => t + (this.actor.dur?.(x) ?? Infinity), 0) : (this.actor.dur?.(c) ?? Infinity));
    const change = f && f.change && !(late > 0 && late >= changeDur(f.change)) ? f.change : null;
    if (f) this.actor.setForm(f.roles, change, f.end && dur > 0 ? { clip: f.end, in: dur, roles: next } : null);
    else if (prev) this.actor.setForm(null, prev.leave && !(late > 0 && late >= (this.actor.dur?.(prev.leave) ?? Infinity)) ? prev.leave : null);
    // [CUSTOM] a form's skin (FORMS `skin`: 木驮兽's Half / Full), back to the model's own without one
    if (f?.skin || prev?.skin) this.actor.setFormSkin?.(f?.skin || null);
  }

  // ---- HUD -------------------------------------------------------------------------------------------------

  _buildHud() {
    const P = this.P, h = this.hud;
    this.hpBg = bar(P, h, COLORS.hpBack, BAR_BG_ALPHA);
    this.hpGhost = bar(P, h, COLORS.hpGhost, 0.9);
    this.hpFill = bar(P, h, this.isEnemy ? (this.isBoss ? COLORS.hpBoss : COLORS.hpEnemy) : COLORS.hpAlly);
    // a negative-HP pool (斩业星熊's 我执), drawn over the drained HP bar as the red bar
    this.negFill = bar(P, h, COLORS.hpNeg);
    // [CUSTOM] (owner's request 2026-11-06) the 护盾 inside the HP bar, as the game draws it (see _updateHud)
    this.shieldBar = bar(P, h, COLORS.shield, 0.95);
    this.spBg = bar(P, h, COLORS.hpBack, BAR_BG_ALPHA);
    this.spFill = bar(P, h, COLORS.sp);
    // [CUSTOM 2026-11-27] (owner: "charged is its own definition") a 蓄力 skill's second layer: the SP past the cost, to 2×
    this.spCharge = bar(P, h, COLORS.spCharged);
    this.spCharge.visible = false;
    this.spGlow = new P.Sprite(fxAtlas().tex.glow);
    this.spGlow.anchor.set(0.5);
    this.spGlow.tint = COLORS.spReady;
    this.spGlow.blendMode = P.BLEND_MODES.ADD;
    h.addChild(this.spGlow);
    // nothing shows until the first HUD update decides (a culled or prep view never draws bars)
    for (const b of [this.hpBg, this.hpGhost, this.hpFill, this.negFill, this.shieldBar, this.spBg, this.spFill, this.spGlow]) b.visible = false;
    this.chip = null;
    // operators only: summon tokens have no tier (hand and field alike)
    if (!this.isEnemy && !this.isToken && this.info.kind !== 'device') {
      this.chip = new P.Sprite(tierChip(this.tier, this.golden));
      this.chip.anchor.set(0.5);
      h.addChild(this.chip);
    }
    this.icons = [];
    for (let i = 0; i < 4; i++) {
      const s = new P.Sprite(P.Texture.EMPTY);
      s.anchor.set(0.5);
      s.visible = false;
      h.addChild(s);
      this.icons.push(s);
    }
    this.blockIcon = new P.Sprite(statusTexture('blocked'));
    this.blockIcon.anchor.set(0.5);
    this.blockIcon.visible = false;
    this.ctx.layers.groundFx.addChild(this.blockIcon);
    this.countText = null;
    this.ammoText = null;          // 设置「弹药数量」: the magazine's count under the ammo bar (_updateAmmoCount)
    this.itemPips = [];
    this.slotFrames = [];          // [CUSTOM 2026-11-26] the faint frames of a selected operator's empty item slots (setItemFocus)
    this.srangePip = null;         // [CUSTOM 2026-11-26] its skill-range toggle, the row's third slot (setItemFocus)
    this._itemFocus = false;
    this._srange = null;
  }

  /** Show a stack count (token stacks in the hand) — BitmapText-free: a tiny canvas-less chip via Text. */
  setCount(n) {
    const P = this.P;
    if (!(n > 1)) { if (this.countText) this.countText.visible = false; return; }
    if (!this.countText) {
      this.countText = new P.Text('', { fontFamily: 'Bender, Oxanium, sans-serif', fontSize: 22, fontWeight: '700', fill: '#ffffff', stroke: '#0b0f0e', strokeThickness: 5 });
      this.countText.anchor.set(0.5);
      this.hud.addChild(this.countText);
    }
    this.countText.text = `×${n}`;
    this.countText.visible = true;
  }

  /**
   * [CUSTOM 2026-11-26] (owner) the index of the equipped-item pip drawn under screen point (`x`, `y`, the field's CSS px —
   * the HUD layer is drawn in screen space), or -1. A small margin makes the plates easy to hit on a phone.
   * [CUSTOM 2026-11-26] (owner: "For items equipped by operator, make them non tappable. When the operator is tapped, that's
   * when the item is tappable") only while this operator is the selected one (setItemFocus): an unselected operator's
   * plates are drawn but a press on them reaches whatever is under them (the operator itself) — always -1 then.
   */
  itemPipAt(x, y) {
    if (!this._itemFocus) return -1;
    // [CUSTOM 2026-11-27] the nearest plate when the margins of two close plates overlap (zoomed out: 2 px apart)
    let best = -1, bd = Infinity;
    for (let i = this.itemPips.length - 1; i >= 0; i--) {
      const p = this.itemPips[i];
      if (!slotHit(p, this.hud, x, y)) continue;
      const d = Math.abs(x - p.x) + Math.abs(y - p.y);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  /**
   * [CUSTOM 2026-11-26] What else of the selected operator's slot row is under (`x`, `y`): 'srange' (the skill-range
   * toggle, the third slot), 'empty' (an empty item slot's frame — the press does nothing, so a miss beside an item does
   * not deselect the operator), or null. Never anything while the operator is not selected.
   */
  slotAt(x, y) {
    if (!this._itemFocus) return null;
    if (slotHit(this.srangePip, this.hud, x, y)) return 'srange';
    for (const f of this.slotFrames) if (slotHit(f, this.hud, x, y)) return 'empty';
    return null;
  }

  /**
   * [CUSTOM 2026-11-26] (owner: "When the operator is tapped, that's when the item is tappable … I want three slots in a row.
   * First 2 are item slots. Third slot is skill range icon. All are same size") this operator is the selected one (`on`,
   * render/app.js setItemFocus — its underframe / card is open): its item plates take presses, its empty item slots show
   * faint frames, and `srange` ({ on, icons: { on, off } } — the skill-range toggle that was ui/underframe.js's button —
   * or null when its skill does not change its range) fills the third slot. Off: the plates alone, not tappable.
   */
  setItemFocus(on, srange = null) {
    this._itemFocus = !!on;
    this._srange = on && srange ? { on: !!srange.on, icons: srange.icons || null } : null;
    const P = this.P;
    const sr = this._srange;
    if (sr && !this.srangePip) { const s = this.srangePip = new P.Sprite(P.Texture.EMPTY); s.anchor.set(0.5); this.hud.addChild(s); }
    if (this.srangePip) {
      const s = this.srangePip;
      const url = sr ? (sr.on ? sr.icons?.on : sr.icons?.off) || '' : '';
      const key = sr ? `${sr.on ? 1 : 0}|${url}` : '';
      if (sr && s._key !== key) {
        s._key = key;
        s.texture = slotTexture('srange', sr.on);
        const a = this.ctx.assets;
        if (url && a?.image) a.image(url).then((img) => { if (!s.destroyed && s._key === key && img) s.texture = slotTexture('srange', sr.on, img, url); }, () => {});
      }
      s.visible = !!sr;
    }
  }

  /** Equipped item pips (prep): list of item icon URLs. [CUSTOM 2026-11-26] (owner: "Give a discernable look to elite
   *  equipment") `elite`: per pip, an elite (进阶) item — a gold plate with textures.js itemTexture's elite marks. */
  setItems(urls, elite = null) {
    const P = this.P;
    // morphPairing plus can carry two ordinary items and one zero-slot morph (DESIGN §34.15).
    const list = Array.isArray(urls) ? urls.slice(0, 3) : [];
    while (this.itemPips.length > list.length) this.itemPips.pop().destroy(); // loop-cap: at most three item pips
    list.forEach((u, i) => {
      let s = this.itemPips[i];
      if (!s) { s = new P.Sprite(P.Texture.EMPTY); s.anchor.set(0.5); this.hud.addChild(s); this.itemPips[i] = s; }
      const el = !!(Array.isArray(elite) && elite[i]);
      if (s._url === u && !!s._elite === el) return;
      s._url = u; s._elite = el;
      const a = this.ctx.assets;
      // ([CUSTOM 2026-12-01] owner: "Make the same change for equipment equipped by operators": an elite pip is the plain
      // pip's plate, its border ELITE_ITEM_COLOR — was a gold plate with itemTexture's elite ring and corner tab)
      const col = el ? ELITE_ITEM_COLOR : 0x4ed8af, eo = undefined;
      s.texture = itemTexture(u || 'none', null, col, eo);
      if (u && a?.image) a.image(u).then((img) => { if (!s.destroyed && s._url === u && !!s._elite === el) s.texture = itemTexture(u, img, col, eo); }, () => {});
    });
  }

  // ---- state input ---------------------------------------------------------------------------------------

  /** Stunned or asleep as drawn (not a freeze: that holds the pose on either model). */
  _stunLook() {
    return this.alive && !(this.flags & UF.FROZEN) && (this.anim === ANIM.STUN || !!(this.flags & (UF.STUNNED | UF.SLEEP)));
  }

  _baseFromAnim() {
    // [CUSTOM] a freeze (冻结) holds the pose whatever the model's clips (SpineActor setBase 'frozen')
    if (this.flags & UF.FROZEN) return 'frozen';
    if (this.anim === ANIM.STUN || (this.flags & (UF.STUNNED | UF.SLEEP))) return 'stun';
    if (this.anim === ANIM.MOVE) return 'move';
    return 'idle';
  }

  /** Apply an interpolated sample (render/interp.js); `t` = the render clock's game time (ring countdowns). */
  sync(s, t) {
    if (!s) return;
    if (Number.isFinite(t)) this.gameT = t;
    // the element gauge shown (b.snap `elem`): element, fill 0..1, cooldown end (game s) and length
    this.el = typeof s.el === 'string' ? s.el : null;
    this.elFill = this.el ? s.elFill || 0 : 0; this.elUntil = this.el ? s.elUntil || 0 : 0; this.elDur = this.el ? s.elDur || 0 : 0;
    this.followSample(s, t);
    this.flying = !!(s.flags & UF.FLYING) || this.info.motion === 'FLY';
    // [CUSTOM] (user request 2026-10-14) an enemy enters already in flight: no rise from the ground on its first sample
    if (!this._synced) { this._synced = true; if (this.flying && this.alive && this.isEnemy) this.hoverH = FLY_HOVER; }
    // enemies keep to the road plane: ground enemies only ever walk low tiles (a rounding step onto a block edge must not
    // pop them up), and a flyer hovers FLY_HOVER above the road whatever tile it crosses — the official lift is one
    // constant over the route (docs/research/12), so a block under it is no step (GitHub #277: a flyer passing over one
    // high-ground / forbidden block rose and dropped like stairs). Its shadow still lies on the tile top under it.
    // While sliding, the floor is read under the view's own (mid-flight) position, not the destination's.
    const floor = this.slide ? groundZ(this.ctx, this.x, this.y) : groundZ(this.ctx, s.x, s.y);
    const gz = this.isEnemy ? 0 : floor;
    if (this.zTarget == null) this.z = gz;
    this.zTarget = gz;
    this.shadowZTarget = this.isEnemy && this.flying ? floor : null;
    // [CUSTOM] in the 深水区 (SUBMERGE): a ground unit only, read where the floor is read
    {
      const wx = this.slide ? this.x : s.x, wy = this.slide ? this.y : s.y;
      this.waterTarget = !this.flying && this.ctx.deepWaterAt?.(Math.round(wy), Math.round(wx)) ? 1 : 0;
    }
    if (this.shadowZTarget == null) this.shadowZ = null;
    else if (this.shadowZ == null) this.shadowZ = this.z;
    if (s.maxHp > 0) this.maxHp = s.maxHp;
    const hp = clamp(s.hp, 0, this.maxHp);
    // ([CUSTOM 2026-11-27] owner: "Boss HP bar and elemental damage bar: make it no shaking upon taking damage" — a boss's
    // hit no longer shakes its bars, this.shake 0.25 on every HP drop)
    this.hp = hp;
    this.sp = s.sp; this.spMax = s.spMax;
    this.ammo = s.ammo || null; this.mag = s.mag || null;
    // [CUSTOM] (owner's report 2026-11-04) a 猎手's reload (b.snap `mag` 3rd field): its Reload clips
    // [CUSTOM] (owner's request 2026-11-04) a round added: the game's common_hunter_bullet_01 flash on the battery
    if (this.mag && this._magPrev != null && this.mag[0] > this._magPrev) this._magFlash = { t: 0, sparks: null };
    this._magPrev = this.mag ? this.mag[0] : null;
    { const rl = !!(this.mag && this.mag[2] === 1); if (rl !== !!this._reloading) { this._reloading = rl; this.actor?.setReload?.(rl, !!this.mag && this.mag[0] >= this.mag[1]); } } this.wolves = s.wolves || null; this.neg = s.neg > 0 ? Math.min(1, s.neg) : 0;
    this.shield = s.shield > 0 ? s.shield : 0;
    this.motes = s.motes && s.motes.n > 0 ? s.motes : null;
    this.coins = s.coins || null;
    this.energy = s.energy || null;
    // ([CUSTOM 2026-12-17] the stored charges a cast this sync starts was made with: CHARGED_CAST)
    this._chargesBefore = this.charges;
    this.layers = s.layers > 0 ? s.layers | 0 : 0; this.charges = s.charges || null;
    this.sfx = typeof s.sfx === 'string' ? s.sfx : null;   // [CUSTOM 2026-11-26] its 隐匿 / 迷彩's official effect (b.snap `sfx`)
    const prevFlags = this.flags;
    this.flags = s.flags | 0;
    this.anim = s.anim | 0;
    // a stealth-driven form (STEALTH_FORMS: 假想敌：骨刺) follows this snapshot's stealth bit at once — before a DIE in the
    // same snapshot, so it dies in the form it had
    const stealthForm = this.isEnemy && this.alive ? STEALTH_FORMS[this.info.spine || this.info.defId] : null;
    if (stealthForm) {
      const form = this.flags & UF.STEALTH ? null : stealthForm;
      if (form !== this.form) {
        this.setForm(form);
        this.actor?.syncFormPose();
        if (this.imp) this.imp.dirty = true;
      }
    }
    // [CUSTOM] (owner's report 2026-11-20: 假想敌：铳 did not turn to its target in the wind-up) an enemy whose attack clip
    // is playing keeps the side its swing turned it to (faceWindUp): the last steps of its walk still reach the view as
    // velocity a beat after it stopped (the interpolation delay), and turned it back to the way it had walked until its
    // strike
    const swinging = this.isEnemy && this.actor?.mode === 'attack';
    if ((this.isEnemy || this.turns) && !swinging && !this.slide?.keepFacing && Math.abs(s.vx) > 0.08) this.visFacing = s.vx < 0 ? -1 : 1;
    // a scripted sign (心虚设计师, b.snap face) wins while the unit stands: a block freezes vx, so velocity never turns it
    if (this.isEnemy && (s.face === -1 || s.face === 1) && !this.slide) this.visFacing = s.face;
    if ((prevFlags ^ this.flags) & UF.SKILL) this.setSkill(!!(this.flags & UF.SKILL));
    if (this.flags & UF.NOTARGET) {
      this.actor?.disengage?.();
      // [CUSTOM] nothing left to attack: an operator turned to its target faces its deploy direction again
      if (this.facesTarget && !this.turns && this.visFacing !== this.facing && this.actor?.mode !== 'attack') {
        this.visFacing = this.facing;
        if (this.imp) this.imp.dirty = true;
      }
    }
    if (this.anim === ANIM.DIE && this.alive) this.die();
    // [CUSTOM] the first state an enemy shows is taken outright (no blend in from Idle): it enters already walking
    if (this.actor && this.alive) { this.actor.setBase(this._baseFromAnim(), { snap: this.isEnemy && !this._baseShown }); this._baseShown = true; }
    // The spawn-time interval stands in for the sim's value (#729): a skill or buff that changed it in the same tick as
    // this attack makes the 'rate' event one step late, and the look-ahead would pace the swing with the old value.
    // UnitInfo is NOT refreshed by ordinary snapshots, so once a 'rate' event has been applied this copy is stale —
    // skip it, or the event would be overwritten on every frame that follows (the loop drains events, then sync()).
    if (!this.rateSeen) {
      const iv = Number(this.info && this.info.atkInterval);
      if (Number.isFinite(iv) && iv > 0 && Math.abs(iv - this.atkInterval) > 1e-6) {
        this.atkInterval = clampAtkInterval(iv);
        this.atkKnown = true;
        if (this.actor) this.actor.interval = this.atkInterval;
      }
    }
  }

  /** The way the model looks (−1 left, 1 right); a FIXED_FACING leader keeps its own way whatever turn it is given. */
  get visFacing() { return this.fixedFacing || this._visFacing; }
  set visFacing(v) { this._visFacing = v; }

  setWorld(x, y, z = 0) { this.x = x; this.y = y; this.z = z; }

  /**
   * The sampled position: the view's — unless a push / pull slide owns it (slideTo), which only anchors where it eases
   * to on it, from the snapshot that carries the destination on (`at`; before that the sample is still sliding or
   * snapping there). sync() starts with it; a dying view gets nothing else (syncView: the DIE window of the snapshots),
   * so a unit killed on the step of its push still lands where the sim put the body (Grok's review of fb7-render).
   */
  followSample(s, t) {
    const sl = this.slide;
    if (!sl) { this.x = s.x; this.y = s.y; }
    else if (!(t < sl.at)) { sl.lx = s.x; sl.ly = s.y; sl.live = true; }
  }

  /**
   * Slide to a displacement's destination (推拉, the `displace` fx at (x, y)) instead of appearing there: `opts.dur` = the
   * fx's 失衡 time in game seconds (real seconds = dur / ctx.animRate), else the DISPLACE_SLIDE·√D fallback.
   * `at` (game s): the time of the snapshot that carries the destination — render/app.js starts the slide as soon as the
   * interpolator shows the interval before it, and until the render clock reaches `at` the view holds where it stood
   * (the sample in between is a lerp or a snap towards the destination). From then on it eases from there into the
   * sampled position — the destination, and the walk the enemy resumes from it —, so it lands without a jump. Without
   * `at` the destination counts as shown. A unit that dies on the way finishes the slide: its body lies where the push
   * put it (the sim's position); a dead one is placed there, a knocked-down one is left to setDown.
   */
  slideTo(x, y, opts = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    // already on the way there: app.js starts the slide ahead of the event, then the event itself asks again
    // ([CUSTOM] 2026-11-03: the same push — its number `n` when the fx carries one: a second push into the same wall stops
    // on the same point while the first slide still runs, and was taken for it — the enemy, walked back meanwhile, jumped)
    if (this.slide && this.slide.x1 === x && this.slide.y1 === y && (opts.n == null || this.slide.n == null || this.slide.n === opts.n)) return;
    if (this.down) { this.slide = null; return; }
    const dx = x - this.x, dy = y - this.y;
    const D = Math.hypot(dx, dy);
    if (!this.alive || !(D > 0.05)) { this.x = x; this.y = y; this.slide = null; return; }
    const f = Number.isFinite(opts.friction) && opts.friction > 0 ? opts.friction : SLIDE_FRICTION;
    // the sim's 失衡 time (game s) at the playback rate; a slippery tile (f < 1) slides longer
    const rate = this.ctx.animRate?.() || 1;
    const T = Math.max(0.05, (opts.dur > 0 ? opts.dur / rate : clamp(DISPLACE_SLIDE * Math.sqrt(D), 0.12, 0.45)) / f);
    // v0 = 2D/T and a = v0/T run the distance in exactly T with the velocity reaching 0 there, integrated in update().
    // Push and pull fx carry keepFacing by default: the victim retains its pre-hit facing through the slide. Raw
    // displacements have no flag and still face their travel; snapshots take over when the slide ends.
    if (this.isEnemy && !opts.keepFacing) this.visFacing = dx < 0 ? -1 : 1;
    // [CUSTOM] (owner's report 2026-11-15) the 失衡 of a push / pull cuts the enemy's attack (sim battle/displacement.js
    // _cutAttackStand): its attack clip stops as the slide starts instead of playing out while it slides
    if (this.isEnemy) this.actor?.cutAttack?.();
    // [CUSTOM] (owner's report 2026-11-03) a slide a wall cut short (`full`: the push's open-ground distance, > D): the
    // full push's speed and deceleration — it stops on reaching D (update(): `done` ≥ D), early, instead of slowing to
    // fill T
    const full = Number.isFinite(opts.full) && opts.full > D ? opts.full : D;
    const v0 = 2 * full / T;
    const at = Number.isFinite(opts.at) ? opts.at : -Infinity;
    // [CUSTOM 2026-11-25] a pull (`pull`: its force, `to`: the distance it pulls over — sim battle/displacement.js) follows
    // the game's own pull (pullProfile) at the playback rate, in place of the push's slow-down
    const curve = opts.pull > 0 && opts.to > 0 ? pullProfile(opts.pull, Math.max(opts.to, D), D) : null;
    this.slide = {
      x1: x, y1: y, sx: this.x, sy: this.y, ux: dx / D, uy: dy / D, D, done: 0, v: v0, a: v0 / T, t: 0, dur: T, full, n: opts.n ?? null,
      at, live: at === -Infinity, lx: x, ly: y, ox: 0, oy: 0, run: false, wait: 0, keepFacing: opts.keepFacing === true,
      curve, rate,
    };
  }

  /** [CUSTOM] A unit that turns (enemies, 炎佑) faces world x `x` (left / right); a small offset changes nothing. */
  /**
   * [CUSTOM] World point of the model's muzzle bone (F_Muzzle, or B_Muzzle on a Back model) in the current pose — where
   * official attack effects start and projectiles leave (render/ofx/battle.js); null without a Spine model or the bone.
   */
  muzzlePoint(out = { x: 0, y: 0, z: 0 }, weapon = false) {
    const sp = this.actor && this.spineReady ? this.actor.spine : null;
    const sk = sp && sp.skeleton;
    if (!sk || typeof sk.findBone !== 'function') return null;
    // (names vary: F_Muzzle / B_Muzzle, 'F_Muzzled', 'B_MuzzleA' …) — cached per skeleton
    if (this._mzSk !== sk) {
      this._mzSk = sk;
      // [CUSTOM] (user report 2026-10-15) a Back model can carry the front rig's bones too (空弦's has F_Muzzle and
      // F_Bow_Handle, standing still): its own B_ bones first
      const back = /\/back\//i.test(String(this.actor?.entry?.skel || this._actorEntry?.skel || ''));
      const [a, b2] = back ? ['B_', 'F_'] : ['F_', 'B_'];
      this._mzBone = sk.findBone(a + 'Muzzle') || sk.findBone(b2 + 'Muzzle') || (sk.bones || []).find((x) => /muzzle/i.test(x?.data?.name || '')) || null;
    }
    // `weapon`: the weapon's own bone (F_Weapon — the hand end of 安洁莉娜's staff; F_Bow_Handle — 空弦's bow), else the
    // bone holding the muzzle: effects built along / around the weapon
    if (weapon && this._wpSk !== sk) {
      this._wpSk = sk;
      const side = this._mzBone && /^B_/.test(this._mzBone.data?.name || '') ? 'B_' : 'F_';
      this._wpBone = sk.findBone(side + 'Bow_Handle') || sk.findBone(side + 'Weapon') ||
        (sk.bones || []).find((x) => new RegExp('^' + side + '.*(weapon|bow_handle)', 'i').test(x?.data?.name || '')) || this._mzBone?.parent || null;
    }
    const b = weapon ? (this._wpBone || this._mzBone) : this._mzBone;
    return this._bonePoint(b, out);
  }

  /** [CUSTOM] Whether the model drawn now is the operator's Back model (it faces away). */
  isBackModel() {
    return /\/back\//i.test(String(this.actor?.entry?.skel || this._actorEntry?.skel || ''));
  }

  /**
   * [CUSTOM] World point and screen rotation of the named bone in the current pose — the official mount points
   * (tools/ofx/bindings.py `mounts`: MuzzlePoint / SpecialPointN follow these bones); null without it.
   */
  bonePoint(name, out = { x: 0, y: 0, z: 0 }) {
    const sp = this.actor && this.spineReady ? this.actor.spine : null;
    const sk = sp && sp.skeleton;
    if (!sk || typeof sk.findBone !== 'function' || !name) return null;
    if (this._bpSk !== sk) { this._bpSk = sk; this._bp = new Map(); }
    let b = this._bp.get(name);
    if (b === undefined) { b = sk.findBone(name) || null; this._bp.set(name, b); }
    return b ? this._bonePoint(b, out) : null;
  }

  _bonePoint(b, out) {
    if (!b) return null;
    const cam = this.ctx.cam();
    // [CUSTOM 2026-12-21] (owner: "shanhaizhong ringleader's sword has a glow, this glow does not shift with his model when
    // his height is lowered when walking into "deep water" tile") from where the model is drawn: down by its sink in deep
    // water (_submerge) — the bones stood at the dry height, and the effects on them (山海众头目's sword glow) with them
    const z0 = this.z + this.hover + this.lift - this._sinkZ();
    const p = cam.project(this.x + (this.hoverX || 0), this.y + (this.hoverY || 0), z0, MZ_P);
    if (!(p.s > 0)) return null;
    const sc = UNIT.modelScale * this.modelK;          // tiles per skeleton unit (screen px / p.s)
    const flip = this._flipNow || this.visFacing || 1;
    const right = b.worldX * sc * flip;                // tiles to the right on screen
    const up = Math.abs(b.worldY) * sc * this.modelKY; // tiles up the screen
    // up the screen = along the camera's up vector (0, cos tilt, sin tilt) in world space (render/projection.js)
    const t = (cam.tilt || 30) * Math.PI / 180;
    out.x = this.x + (this.hoverX || 0) + right; out.y = this.y + (this.hoverY || 0) + up * Math.cos(t); out.z = z0 + up * Math.sin(t);
    // [CUSTOM] the bone's direction on screen (radians, counter-clockwise from the model's facing; the skeleton is y-down)
    out.rot = typeof b.getWorldRotationX === 'function' ? -b.getWorldRotationX() * Math.PI / 180 : 0;
    return out;
  }

  faceX(x) {
    if (!(this.isEnemy || this.turns || this.facesTarget) || !Number.isFinite(x)) return;
    const dx = x - this.x;
    if (Math.abs(dx) > 0.1) { this.visFacing = dx < 0 ? -1 : 1; if (this.imp) this.imp.dirty = true; }
  }

  /**
   * [CUSTOM] (owner's request 2026-11-14) An operator's attack faces as its ability is set in the game (faceFlags.js, by
   * the clip it plays): to the target, back to its deployment direction, or not at all (圣约送葬人's area attacks: no
   * turn for one enemy behind him).
   */
  _faceAttack(x) {
    if (this.turns || !this.facesTarget) { this.faceX(x); return; }
    const clip = this.actor?._attackClip?.();
    const slot = this.actor?.skillOn && Number.isInteger(this.skillIndex) ? this.skillIndex : null;   // (the running skill's own abilities)
    const how = attackFacing(this.info.spine || this.info.defId, (clip && (clip.loop || clip.begin)) || 'Attack', slot);
    if (how === 'target') this.faceX(x);
    else if (how === 'default' || how === 'front') { if (this.visFacing !== this.facing) { this.visFacing = this.facing; if (this.imp) this.imp.dirty = true; } }
  }

  setFacing(f) {
    if (this.isEnemy) { this.facing = f === -1 ? -1 : 1; return; }
    // the legacy ±1 only speaks about left / right: an UP / DOWN operator keeps its direction
    if (f === -1) this.setDir('LEFT');
    else if (this.dir === 'LEFT') this.setDir('RIGHT');
  }

  /**
   * Whether this unit should show its Back model: facing UP and a Back model exists — while it stands. A dead or
   * knocked-out one keeps the Back model only when that skeleton has a fall of its own (4 of the 135 Back models); the
   * others have no Die clip, so the Front model shows the fall and the held knocked-down pose (GitHub issue #25: the
   * Back model went on with its attack loop under the redeploy ring) [ASSUMED: no source says which model the official
   * client lies down with; a Back skeleton without a Die clip cannot show a fall].
   * A skill cast is the same story with the skill clip: while the skill runs (or its clip is still on screen) and only
   * the Front model has an animation for it, the Front model shows it — see _skillFacesFront.
   */
  _wantsBack() {
    const a = this.ctx.assets;
    const id = this.info.spine || this.info.defId;
    // an appearance may ship its own Front/Back pair, so both questions are asked of the skin, not the operator
    // (docs/SKINS.md): hasBackSpine falls back to the operator's own Back when the skin has none
    if (this.isEnemy || this.dir !== 'UP' || !id || !a || typeof a.hasBack !== 'function' || !a.hasBack(id, this.info.skin, this.info.skinOf)) return false;
    // the skill's own animation only the Front model has: turn it round for the cast (as the fall does when the Back
    // model has no Die clip) — the Back model otherwise plays the attack triple as its skill (via:'attack')
    if ((this.flags & UF.SKILL || this._faceHold > 0) && this._skillFacesFront()) return false;
    // [CUSTOM] (owner's decision 2026-11-19: "any animation is better than none") stunned / asleep: a Back skeleton with neither
    // a stun clip nor a Die clip (most of them) cannot show it, and stood idling — the Front model shows the stun (its Stun
    // clip, else its held Die: SpineActor _enterStun). The official StunState plays "Stun" when the shown model has it, else
    // "Die" (GameAssembly Character.States.StunState.OnEnter), on the shown face: it does not turn round
    if (this._stunLook() && !backStunClip(typeof a.spineEntry === 'function' ? a.spineEntry(id, this._skinOpts(true)) : null)) return false;
    return this.alive || dieClipDur(typeof a.spineEntry === 'function' ? a.spineEntry(id, this._skinOpts(true)) : null) > 0;
  }

  /**
   * Whether the skill this unit casts is drawn by its Front model: the Back model's role for that skill — `anims.skill`,
   * or `anims.skills[skillIndex]` — is borrowed from the attack triple (`via: 'attack'`: the resolver had no Skill clip
   * to name, tools/assets/anim-roles.mjs) while the Front model's role is a clip of its own. Then the official client
   * cannot show it on the Back model, and turns the Front round for the cast — the maintainer's report of 2026-10-18
   * ("开技能转正面"). That is 10 of the 209 operators (德克萨斯 S2 剑雨, 推进之王, 蛇屠箱, 初雪, 艾雅法拉, 塞雷娅, 年 S1,
   * 铃兰 S3, 斥罪 S2, 耀骑士临光 S2); the 164 Back models with a skill clip of their own keep playing it in place
   * (灰烬's Back skeleton has Skill_Loop_Up / Skill_Idle_Up, excu's has Skill_Up_Begin/Loop/End — the official client
   * does author skills for the up direction), and 75 more have the attack triple on both sides (the skill IS the attack).
   * [ASSUMED] no source names the model for a cast (the data only proves the Back skeleton has nothing to show).
   */
  _skillFacesFront() {
    if (!this.alive || this.isEnemy || this.dir !== 'UP') return false;
    if (!this.ctx.assets || typeof this.ctx.assets.spineEntry !== 'function') return false;
    const role = (e) => {
      const a = e && e.anims;
      if (!a) return null;
      const s = (Number.isInteger(this.skillIndex) && a.skills && a.skills[this.skillIndex]) || a.skill;
      return s && typeof s === 'object' ? s : null;
    };
    const b = role(this._modelEntry(true));
    const f = role(this._modelEntry(false));
    return !!b && !!f && b.via === 'attack' && f.via !== 'attack' && typeof f.loop === 'string' && f.loop !== '';
  }

  /**
   * How long the Front model stays for a cast (game seconds): the clip an instant skill shows after the flag went off
   * (spine.js plays such a clip once for its own length), else its End clip. 0 = the skill flag alone decides.
   */
  _skillFaceDur(afterFlag) {
    const front = this._modelEntry(false);
    const a = front && front.anims;
    if (!a) return 0;
    const s = (Number.isInteger(this.skillIndex) && a.skills && a.skills[this.skillIndex]) || a.skill;
    if (!s || typeof s !== 'object' || s.via === 'attack') return 0;
    const durs = (front && front.animations) || {};
    const dur = (n) => (typeof n === 'string' && Number.isFinite(durs[n]) ? durs[n] : 0);
    if (!afterFlag) return !s.begin && !s.end && s.loop !== a.idle ? dur(s.loop) : 0;
    return dur(s.end);
  }

  /**
   * Load the model the unit wants when it is not the one shown or loading (Front ⇄ Back: its direction, or it went down /
   * stood up again). A swap replaces the model in place (_acquireSpine: no diamond in between; a fall or a deploy clip
   * goes on where it is). Nothing before the first model was asked for (no manifest entry yet).
   */
  _syncModel() {
    if (this.entry && this._wantsBack() !== !!this.entryBack) this._loadSpine();
  }

  /** The model's horizontal draw sign: −1 when it is drawn mirrored (facing left; an enemy's own quirks applied). */
  modelFlip() {
    return (this.isEnemy ? (ENEMY_MODEL_FACES_LEFT ? -this.visFacing : this.visFacing) : this.visFacing) * (this.mirrorX ? -1 : 1);
  }

  /**
   * Where a bone of the model is drawn now (render/vfx/mounts.js: the client's BoneFollower mount points — Muzzle, the
   * Special points — move with the skeleton): the first of `names` the skeleton has, as `out.x` tiles along the
   * screen's right from the feet (the facing applied), `out.up` tiles up the model (UNIT.modelScale and the enemy factors
   * applied: the scale the model is drawn at), `out.angle` the bone's angle in the skeleton (degrees counter-clockwise
   * from its x axis, before the facing) and `out.flip` the draw sign; null when no model is drawn or none of the names
   * is a bone of it. `strike`: the bone as the attack clip playing now poses it at its strike frame (SpineActor
   * strikePose — a shot leaves the muzzle at the attack's OnAttack frame, whatever frame the model was last posed in:
   * a swung staff moves 0.3 tiles in a frame); else a clip started since the model was last posed (an attack nobody
   * wound up starts at its strike frame, a wind-up just began) is read at its own pose at its track time (bonePose:
   * not the previous clip's the cross-fade still shows).
   * @param {string|string[]} names
   * @param {{ x: number, up: number, angle: number, flip: number }} [out]
   * @param {boolean} [strike]
   */
  boneOffset(names, out = { x: 0, up: 0, angle: 0, flip: 1 }, strike = false) {
    const a = this.actor;
    const sp = a && this.spineReady && !this.destroyed ? a.spine : null;
    const sk = sp && sp.skeleton;
    if (!sk || typeof sk.findBone !== 'function') return null;
    let b = null;
    for (const n of Array.isArray(names) ? names : [names]) if (n && (b = boneOf(sk, n))) break;
    if (!b) return null;
    const hit = strike && typeof a.strikePose === 'function' ? a.strikePose() : null;
    if (hit) b = bonePose(sp, b, hit.anim, hit.time) || b;
    else if (!a._applied && !a.frozen) b = bonePose(sp, b) || b;
    // pixi-spine keeps the bone's world transform in `matrix` (skeleton space, y down; spine-ts's worldX / worldY else)
    const m = b.matrix;
    const tx = m ? m.tx : b.worldX, ty = m ? m.ty : b.worldY;
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) return null;
    const flip = this.modelFlip();
    const k = UNIT.modelScale * this.modelK;
    out.x = tx * k * flip;
    out.up = -ty * k * this.modelKY;
    out.angle = m ? Math.atan2(-m.b, m.a) * (180 / Math.PI) : (typeof b.getWorldRotationX === 'function' ? -b.getWorldRotationX() : 0);
    out.flip = flip;
    return out;
  }

  /** [CUSTOM] (2026-11-20) The side an UP / DOWN unit faces (±1; its piece's stored side). LEFT / RIGHT ones ignore it. */
  setFaceSide(f) {
    if (this.isEnemy || this.destroyed || (f !== -1 && f !== 1) || this.dir === 'LEFT' || this.dir === 'RIGHT' || f === this.facing) return;
    this.facing = f;
    this.visFacing = f;
    if (this.imp) this.imp.dirty = true;
  }

  /**
   * Re-orient an operator / summon (UP|RIGHT|DOWN|LEFT, any case; the direction wheel's live preview and the stored
   * m.private `dir`). Mirrors for LEFT, swaps to the Back model for UP (and back) when the model differs.
   */
  setDir(dir) {
    if (this.isEnemy || this.destroyed) return;
    const d = unitDir({ dir, facing: this.facing });
    if (typeof dir !== 'string' || d === this.dir) return;
    this.dir = d;
    this.info.dir = d;
    this.hasDir = true;
    // ([CUSTOM] 2026-11-20) UP / DOWN keep the side the model faced (LEFT then DOWN still faces left), as the game's
    // CharacterAnimator does
    this.facing = d === 'LEFT' ? -1 : d === 'RIGHT' ? 1 : this.facing;
    this.visFacing = this.facing;
    if (this.imp) this.imp.dirty = true;
    this._syncModel();
  }

  _releaseEntry(entry) {
    try { this.ctx.assets?.spine?.release(entry); } catch { /* ignore */ }
  }

  /**
   * 魔王 T1 过往尘埃 的「微尘」: b.snap `motes` → { n, wide } (sync). render/motes.js draws `n` sprites of her model's
   * own `C_Eff_Moire_B` region circling her (the official slots `C_Eff_Moire_B` / `B2` / `B3` are attached at runtime in
   * the real client, and every animation leaves them empty); the ring lives inside the spine container so it inherits
   * the model's scale, facing and alpha. Orbit: the hidden 5★'s parameters (1.15 tiles, 30°/s), S2's wider
   * `outside_radius` (2 tiles) comes as `wide`. `n` drops when a mote touches an operator (it comes back 6 s later).
   * The 4★'s ring is decoration only: her collision is a whole-circle check, so the drawn positions do not decide
   * anything. The hidden 5★'s ring is not drawn yet (its kit publishes no `motes`). No state, no model or no motes:
   * nothing is drawn (and the ring is torn down).
   */
  _syncMotes(dt) {
    // [CUSTOM] (owner's report 2026-11-08: "I see a smudgy white thing … orbits around her even after death") the motes are
    // drawn by the official effects (ofx/battle.js moteFx: her talent mote's ball); the C_Eff_Moire_B sprites were a
    // moiré shading patch of her model, not the motes, so the ring is no longer drawn (no stand-in)
    const st = null;
    if (!st || !(st.n > 0)) {
      if (this.moteRing) { this.moteRing.destroy(); this.moteRing = null; }
      return;
    }
    const spine = this.actor && this.spineReady ? this.actor.spine : null;
    if (!spine) return;                               // no model yet (or the fallback picture): nothing to circle
    if (!this.moteRing) {
      this.moteRing = new MoteRing({ PIXI: this.P, getTexture: () => this.actor?.effectTexture?.('C_Eff_Moire_B', 'C_Eff_Moire_B') });
      spine.addChild(this.moteRing.root);
    }
    this.moteRing.setState(st.n, st.wide);
    this.moteRing.update(dt);
  }

  /** Destroy the current Spine actor (and its impostor) and release its asset entry (model swap / destroy). */
  _dropActor() {
    if (this.moteRing) { this.moteRing.destroy(); this.moteRing = null; }
    if (this.imp) {
      try { if (this.imp.slot) this.ctx.impostors?.free(this.imp.slot); this.imp.sprite.destroy(); if (this.imp.rt) this.imp.rt.destroy(true); } catch { /* ignore */ }
      this.imp = null;
    }
    this._box = null;
    this._tint = undefined;   // the next model gets the current tint on its first frame (a knocked-down one its grey)
    const old = this.actor;
    this.actor = null;
    this.spineReady = false;
    if (old) { try { old.destroy(); } catch { /* ignore */ } }
    if (this._actorEntry) this._releaseEntry(this._actorEntry);
    this._actorEntry = null;
  }

  /** An attack was made (b.ev 'atk'). `target` = view or null. */
  onAttack(target, now, kind) {
    if (!this.alive) return;
    // [CUSTOM] one attack on several targets sends an 'atk' per target at the same moment (萨卡兹百夫长's 2): only the
    // first one drives the clip and the facing — the others restarted the whole clip at the strike (its slam then landed
    // a wind-up late, and the clip ran on while the unit walked again)
    if (this._atkEvtAt === now) return;
    this._atkEvtAt = now;
    this._chgQ = null; this._chgWait = null;   // [CUSTOM] energies still waiting to show were fired with this attack
    this._attackForm(kind);
    this._pendingDeployElapsed = null;
    // a one-off cast (PROJ[kind].once: 暴鸰's bomb drop) is no attack rhythm: its clip plays once at its own speed
    const once = !!PROJ[kind]?.once;
    if (!once) {
      if (this.lastAtk >= 0) {
        // the real gap between two attacks: the first one replaces the estimate (no slow-motion ramp-in), later ones
        // follow a real change at once and only smooth tick-sized wobble (render/attackRate.js). With a sim-known
        // interval only that small wobble is taken: a long gap is a pause, not a slower rhythm.
        const r = nextAtkInterval(this.atkInterval, now - this.lastAtk, this.atkSeen, { authoritative: this.atkKnown });
        this.atkInterval = r.interval;
        if (r.measured) this.atkSeen = true;
      }
      this.lastAtk = now;
    }
    if (target && (this.turns || (this.facesTarget && target.isEnemy))) {
      // one attack sends an 'atk' per target (up to 3): it faces the first, its main target
      if (this._turnAt !== now) { this._turnAt = now; this._faceAttack(target.x); }
    } else if (target && !this.isEnemy && this.info.kind !== 'device') {
      // operators keep their deploy direction (research 09 §1.2); enemies may turn towards their target
    } else if (target && this.isEnemy) {
      const dx = target.x - this.x;
      if (Math.abs(dx) > 0.1) this.visFacing = dx < 0 ? -1 : 1;
    }
    if (target) {
      const dx = target.x - this.x, dy = target.y - this.y, len = Math.hypot(dx, dy) || 1;
      this.lungeDir.x = dx / len; this.lungeDir.y = dy / len;
    }
    this.lunge = 1;
    if (this.actor) {
      // [CUSTOM] (user report 2026-10-31) a melee attack keeps its melee clip (UnitView.windUp's `meleeClip`)
      // [CUSTOM] (owner's report 2026-11-14) an enemy's Combat clip that its 'swing' named (萨卡兹大剑手's Attack_NoPre
      // after the first draw) stays this attack's clip at the strike: the default clip replaced it here, so every attack
      // drew the sword again and then went back to Idle
      this.actor.castStrike?.(this._takeStrike(now) || this._meleeStrike(kind) || this._shotStrike(kind) || this._combatStrike(now, true));
      this.actor.attack(this.atkInterval, once); // game seconds: the actor's clock runs in game time
    }
    if (this.imp) this.imp.dirty = true;
  }

  /**
   * The sim says this unit's attack interval CHANGED (`b.ev` ['rate', id, seconds], EV.RATE): a skill or an attack-speed
   * buff/debuff landed (`s.interval`). It is authoritative, so the attack clip is paced right on the NEXT wind-up instead
   * of waiting for this view to measure two attacks by itself. Later measured gaps still smooth into it.
   * @param {number} seconds the sim's attack interval
   */
  /**
   * A spawn for a unit whose view already exists (#729): a 重生 or a second life reuses the object, so the pacing state
   * starts over from this spawn's info. Without it `rateSeen` would keep the previous life's interval and skip the fresh
   * UnitInfo — the one case where "an event outranks the spawn info" does not hold.
   * @param {{ atkInterval?: number } | null | undefined} info the spawn's UnitInfo
   */
  respawn(info) {
    if (info) this.info = info;
    this.rateSeen = false;
    this.atkSeen = false;
    this.atkKnown = Number.isFinite(Number(this.info && this.info.atkInterval)) && Number(this.info.atkInterval) > 0;
    this.atkInterval = startAtkInterval(this.info && this.info.atkInterval, this.atkInterval);
    if (this.actor) this.actor.interval = this.atkInterval;
  }

  /**
   * [CUSTOM 2026-12-06] The attack interval moved while an attack was under way (sim 'rate' e[3]): the clip playing —
   * wind-up or follow-through — runs `k` × as long from here (spine.js retime), its strike frame where the sim's now is.
   */
  retimeAttack(k) {
    if (this.alive && this.actor && this.actor.retime?.(k) && this.imp) this.imp.dirty = true;
  }

  setAtkInterval(seconds) {
    const v = Number(seconds);
    if (!Number.isFinite(v) || v <= 0) return;
    this.atkInterval = clampAtkInterval(v);
    this.rateSeen = true;   // an event value outranks the spawn-time UnitInfo (see sync)
    this.atkSeen = true;
    this.atkKnown = true;      // the sim is authoritative from here on (the gaps measured later only smooth into it)
    if (this.actor) this.actor.interval = this.atkInterval;
    if (this.imp) this.imp.dirty = true;
  }

  /**
   * An attack by this unit is `lead` game seconds ahead in the snapshot buffer: start the Spine attack wind-up now
   * so the strike frame lines up with the attack. True once started (then stop calling for that attack). `kind` = the
   * 'atk' projKind (a one-off cast winds up at the clip's own speed).
   */
  /**
   * [CUSTOM] An operator started a committed attack (b.ev 'swing', sim ai.js): its clip plays from the start, whole,
   * the strike frame `wind` game s from now; it faces its target like an 'atk' would.
   */
  onSwing(target, now, wind) {
    if (!this.alive) return;
    this._pendingDeployElapsed = null;
    if (target && (this.turns || (this.facesTarget && target.isEnemy)) && this._turnAt !== now) { this._turnAt = now; this._faceAttack(target.x); }
    else if (target && this.isEnemy) this.faceWindUp(target);
    if (this.actor && this.actor.swing(wind) && this.imp) this.imp.dirty = true;
  }

  /**
   * [CUSTOM] A 秘术师 stored an attack energy (b.ev 'chg'): its charge clip `anim` (render/ofx chargeAnim) plays at the
   * attack rhythm `interval` (game s). → game s to the clip's strike frame, or null (no clip of its own played).
   */
  onCharge(interval, anim) {
    if (!this.alive) return null;
    if (interval > 0) this.atkInterval = interval;
    const lead = this.actor && this.spineReady ? this.actor.charge(interval, anim) : null;
    if (lead != null && this.imp) this.imp.dirty = true;
    return lead;
  }

  /**
   * [CUSTOM] Whether a charge action shows now: the model is in and its deploy clip (Start) over — the game's unit acts
   * once it is born; the sim stores its first energy at the deployment tick (user report: the first charge after a
   * deployment showed no Attack_Charge and its energy at the hand end of the staff, the model not in yet).
   */
  chargeReady() {
    return !!(this.alive && this.actor && this.spineReady && this.actor.mode !== 'deploy' && this._pendingDeployElapsed == null);
  }

  /** [CUSTOM] Show a charge action (`fn`) once chargeReady — in order; at most CHARGE_WAIT game s late (no model). */
  deferCharge(fn) {
    (this._chgQ ||= []).push(fn);
    if (this._chgWait == null) this._chgWait = 0;
  }

  _runCharges(dt) {
    if (!this._chgQ) return;
    if (!this.alive || this.destroyed) { this._chgQ = null; this._chgWait = null; return; }
    this._chgWait += dt;
    if (!this.chargeReady() && this._chgWait < CHARGE_WAIT) return;
    const q = this._chgQ;
    this._chgQ = null; this._chgWait = null;
    for (const f of q) f();
  }

  /** [CUSTOM] The melee clip a kind-'none' attack plays (`meleeClip`: render/app.js, from the official bindings), else null. */
  /**
   * [CUSTOM] (owner's report 2026-11-14) The Combat clip the sim named for this enemy's swing (render/app.js 'swing' e[4],
   * sim ai.js ENEMY_ATTACK_NO_PRE): kept for the attack it started — until its strike (`take` clears it) or
   * COMBAT_STRIKE_HOLD game s after the swing.
   */
  _combatStrike(now, take = false) {
    const c = this.combatStrike;
    if (!c) return null;
    if (!(now - c.t >= -1e-6 && now - c.t <= (c.lead || 0) + COMBAT_STRIKE_HOLD)) { this.combatStrike = null; return null; }
    if (take) this.combatStrike = null;
    return c.clip;
  }

  _meleeStrike(kind) {
    return kind === 'none' && this.meleeClip && this.actor?.has?.(this.meleeClip) ? { begin: null, loop: this.meleeClip, end: null } : null;
  }

  /** [CUSTOM 2026-12-21] The clip a ranged attack plays (`shotClip`: render/app.js, ofx shotAnim — 号角's Attack_B), else null. */
  _shotStrike(kind) {
    return kind && kind !== 'none' && this.shotClip && this.actor?.has?.(this.shotClip) ? { begin: null, loop: this.shotClip, end: null } : null;
  }

  windUp(lead, kind, castSlot = null, interval = this.atkInterval) {
    if (!this.alive || !this.actor || !this.spineReady) return false;
    this._attackForm(kind);
    // [CUSTOM] (user report 2026-10-31) a melee attack ('atk' kind 'none') of a unit with a ranged one too winds up on its
    // melee clip (`meleeClip`, set by render/app.js from the official bindings: 拉普兰德's Combat) — clearing the strike
    // here put her ranged clip back in the middle of the melee swing her 'swing' had started
    // [CUSTOM] (owner's report 2026-11-14) + the Combat clip an enemy's 'swing' named (its strike, 'atk', still to come:
    // render/app/windup.js winds the clip up for it after the swing — the default Attack flashed in there)
    this.actor.castStrike?.(this._strikeClip(castSlot) || this._meleeStrike(kind) || this._shotStrike(kind) || this.combatStrike?.clip || null);
    const ok = this.actor.windUp(clampAtkInterval(interval), lead, !!PROJ[kind]?.once);
    if (!ok) this.actor.castStrike?.(null);
    if (ok && this.imp) this.imp.dirty = true;
    return ok;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-14: 投石机 bounty's wind-up faced away from its target, then it turned round to throw)
   * the attack's wind-up (its 'atk' still to come: render/app/windup.js, or its 'swing') faces the target as the clip
   * starts, as the strike would: an enemy towards it, an operator as its ability is set (_faceAttack).
   */
  faceWindUp(target) {
    if (!target || !this.alive || !Number.isFinite(target.x)) return;
    if (this.isEnemy) {
      const dx = target.x - this.x;
      if (Math.abs(dx) > 0.1 && this.visFacing !== (dx < 0 ? -1 : 1)) { this.visFacing = dx < 0 ? -1 : 1; if (this.imp) this.imp.dirty = true; }
    } else if (this.turns || (this.facesTarget && target.isEnemy)) this._faceAttack(target.x);
  }

  onHit() { this.flash = 1; }
  /** [CUSTOM 2026-12-08] 麻痹震颤 for `dur` game s (sim fx 'palsy'): palsyStep shakes it. */
  palsy(dur) { this.palsyLeft = Math.max(this.palsyLeft || 0, dur > 0 ? dur : 0); this.palsyT = 0; }

  setSkill(on) {
    if (on) this.statuses.add('skill'); else this.statuses.delete('skill');
    if (this.actor) this.actor.setSkill(on, on ? { loop: this._chargedClip() } : undefined);
    // a cast whose animation only the Front model has: turn that model round now, the Back one after the clip (or its
    // End) played out — _skillFacesFront / _faceHold
    if (this._skillFacesFront()) {
      const d = this._skillFaceDur(!on);
      if (d > 0) this._faceHold = Math.max(this._faceHold, d);
      this._modelDirty = true;
    }
  }

  /**
   * [CUSTOM 2026-12-17] The clip of a charge skill cast with at least `min` charges stored (CHARGED_CAST: 灵知's fully
   * charged S2 → Skill_3), else null — the slot's own.
   */
  _chargedClip() {
    const c = CHARGED_CAST[String(this.info?.spine ?? '').split('@')[0]];
    if (!c || this.skillIndex !== c.index) return null;
    const n = Array.isArray(this._chargesBefore) ? this._chargesBefore[0] | 0 : 0;
    return n >= c.min ? c.clip : null;
  }

  /**
   * The skill slot an enemy casts (the sim's `cast` event; PR #275 by @xcdoge): its clip set swaps to that slot's skill
   * clip (`anims.skills`, a multi-skill boss's Skill_01..04), which the SKILL flag right after plays. The same slot again
   * or a non-slot changes nothing.
   */
  setSkillSlot(index) {
    if (!Number.isInteger(index) || index < 0 || index === this.skillIndex) return;
    this.skillIndex = index;
    if (this.actor) this.actor.setSkillIndex(index);
  }

  /**
   * The sim's `cast` event at render time `now` (render/app.js, after setSkillSlot): a slot whose clip is `strike`
   * (tools/assets/spine.mjs PREFAB_SPINE_ROLES: an attack-class skill the sim casts in its attack's `before` hook —
   * 杰斯顿·威廉姆斯, “碎铳之簧”) is the attack of the same tick, so the next attack (onAttack, within STRIKE_WINDOW) plays that
   * clip in place of the attack clip. Any other slot changes nothing here.
   */
  onCast(index, now, turnClip = null) {
    this._cast = this._strikeClip(index) ? { index, t: now } : null;
    if (turnClip != null) this._turnCast(index, turnClip);
    // [CUSTOM] (owner's report 2026-11-04: bosses' skills showed no animation) an enemy's cooldown skill (a cast outside
    // the attack's turn: ['cast', id, slot]) plays its slot's clip once (`anims.skills[slot]`: 胄's 死亡集群 Skill_3,
    // 剑 / 锤's 掷剑 Launch_Begin, 铳's 末日布道, 余音's 合奏 …); a slot with no clip of its own shows nothing, as before
    else if (this.isEnemy && !this._cast && this.actor?.entry?.anims?.skills?.[String(index)]) this._turnCast(index, 1);
  }

  /**
   * The clip of an attack-class skill cast in the attack's turn (the sim's ['cast', id, slot, dur, clip]; enemies.js
   * attackTurnSkill — no 'atk' comes with it): the slot's clip (`anims.skills[slot]`, else the primary `anims.skill`) when
   * its official ability names one (`clip` > 0: the §35.29 / §35.52 tables, 昆图斯's), else null — the attack clip
   * [ASSUMED: an attack-class ability with an empty `_animKey` shows the unit's attack; DESIGN §35.57].
   */
  _turnClip(index, clip) {
    if (!(clip > 0) || !this.actor) return null;
    const an = this.actor.entry?.anims || {};
    const c = an.skills?.[String(index)] || an.skill;
    return c && this.actor.has?.(c.loop) ? c : null;
  }

  /**
   * An attack-turn cast is rendered now (onCast): its clip plays once at its own speed in place of the attack — from
   * its strike frame unless the look-ahead wound it up (windUpCast) —, or the attack clip in the attack's rhythm when
   * the ability names none (DESIGN §35.57). Until then the swing it replaced showed nothing (the model stood idle).
   */
  _turnCast(index, clip) {
    if (!this.alive || !this.actor) return;
    this._pendingDeployElapsed = null;
    const c = this._turnClip(index, clip);
    this.actor.castStrike?.(c);
    this.actor.attack(this.atkInterval, !!c);
    if (this.imp) this.imp.dirty = true;
  }

  /**
   * An attack-turn cast is `lead` game s ahead in the snapshot buffer (render/app/windup.js): wind its clip up so the
   * strike frame lands with the cast, as windUp does for an attack. True once started.
   */
  windUpCast(lead, index, clip) {
    if (!this.alive || !this.actor || !this.spineReady) return false;
    const c = this._turnClip(index, clip);
    this.actor.castStrike?.(c);
    const ok = this.actor.windUp(this.atkInterval, lead, !!c);
    if (!ok) this.actor.castStrike?.(null);
    if (ok && this.imp) this.imp.dirty = true;
    return ok;
  }

  /** The `strike` clip of skill slot `index` in this unit's model (`anims.skills`), else null. */
  _strikeClip(index) {
    if (!Number.isInteger(index) || index < 0) return null;
    const c = this.actor?.entry?.anims?.skills?.[String(index)];
    return c && c.strike ? c : null;
  }

  /** The strike clip of the cast this attack (at `now`) makes — every target's 'atk' of that tick —; null for a plain attack. */
  _takeStrike(now) {
    const c = this._cast;
    if (c && now - c.t > STRIKE_WINDOW) this._cast = null;
    return c && now - c.t >= 0 && now - c.t <= STRIKE_WINDOW ? this._strikeClip(c.index) : null;
  }

  /** `clip`: the deploy clip of a skill that starts with the deployment (spine.js deploy), else the model's Start. */
  onDeploy(clip = null) {
    this.fadeIn = this.isEnemy ? 0 : 1;   // only an enemy fades in (see the constructor)
    if (!this.alive) this.revive();
    this._deployClip = typeof clip === 'string' ? clip : null;
    this._pendingDeployElapsed = this.actor ? null : 0;
    if (this.actor) this.actor.deploy(this._deployClip);
  }

  /**
   * A prep piece lands (PR #416 by @Cromemadnd; see the header): its Start clip again — a model still loading continues it
   * by the time gone (onDeploy, 0.2.3) — and its landing sound, once. Refused (false) for anything but an idle prep piece
   * (a battle unit, one dying, lifted by a drag, or in another clip) and for a piece whose Start already plays: a second
   * trigger of the same landing — a purchase then a move, the round start's replay over a piece just put down — changes
   * nothing and sounds nothing. Refused in a hidden tab too: no frame shows it there, and the clip and the suspended audio
   * would only play it, stale, once the tab is back.
   * @returns {boolean} whether the Start clip started and the landing sound was asked for
   */
  land() {
    if (this.destroyed || !this.prep || this.isEnemy || !this.alive || this.dying > 0 || this.lift > 0) return false;
    if (globalThis.document?.hidden) return false;
    if (this.deploying()) return false;
    if (this.actor && this.actor.mode !== 'base') return false;
    this.onDeploy(null);
    this._landUntil = nowMs() + this._startDur() * 1000;
    // ([CUSTOM 2026-11-28] `skin`: the outfit the piece is drawn in — its own deploy sound, audio.js _bornOf)
    try { this.ctx.audio?.deployCue?.({ def: this.info.spine || this.info.defId, defId: this.info.defId, kind: this.info.kind, skin: this.info.kind === 'op' ? this.info.skin : null }, this.id); } catch { /* the sound never stops the landing */ }
    return true;
  }

  /**
   * Whether the Start clip plays now: on the model, owed to a model still loading (onDeploy), or a landing (land) cued less
   * than a clip ago — the last covers a model without a Start clip and a view without a model.
   */
  deploying() {
    if (this.actor && this.actor.deployElapsed() != null) return true;
    if (!this.actor && this._pendingDeployElapsed != null && this._pendingDeployElapsed < this._startDur()) return true;
    return nowMs() < this._landUntil;
  }

  /** Seconds of the Start clip of the model asked for (its manifest entry), START_CLIP_FALLBACK without one. */
  _startDur() {
    const e = this.entry;
    const name = e && e.anims && typeof e.anims.deploy === 'string' ? e.anims.deploy : null;
    const d = name && e.animations && Object.hasOwn(e.animations, name) ? Number(e.animations[name]) : NaN;
    return Number.isFinite(d) && d > 0 ? d : START_CLIP_FALLBACK;
  }

  onStatus(key, on) {
    if (typeof key !== 'string') return;
    if (on) this.statuses.add(key); else this.statuses.delete(key);
  }

  /**
   * The unit died: its Die clip plays, then it fades (unless it stays down, setDown). `instant`: it starts on the held
   * end of the clip — a unit that is already down (a field joined mid-battle, an operator entering 联防 knocked out).
   * An operator facing UP whose Back model has no Die clip (GitHub issue #25) falls with its Front model: the swap is
   * made by this frame's update (`_modelDirty` → _syncModel, after every event and snapshot of the frame, so a death
   * and a redeploy in one frame — a 突袭 jump, a 不屈 revive, a backlog after a hidden tab — load nothing); meanwhile the
   * Back model holds still (SpineActor.die), and the Front model's Die clip times the fade. The form it dies in
   * (`_dieForm`: a 傀儡师's 替身, which the sim resets right after the 'die' event) gives that model — and any built while
   * it lies down — its death clip, until it stands up again.
   */
  die(instant = false) {
    if (!this.alive) return;
    this._pendingDeployElapsed = null;
    this.alive = false;
    this._modelDirty = true;
    this._dieForm = this._formSpec();
    let d = this.actor ? this.actor.die() : 0;
    if (this.actor && !d) d = this._fallDur();
    const rate = this.ctx.animRate?.() || 1;
    this.dieT = 0;
    this.dying = clamp(d / rate, 0.35, DIE_CLIP_MAX) + DIE_FADE_TAIL;
    this.dieDur = this.dying;
    if (instant) { this.dieT = 30; if (this.actor) this.actor.update(30); }
  }

  /**
   * Gone through the exit (a 'leak', or a view that left the snapshot alive): a short fade, no Die clip. [CUSTOM]
   * (owner's report 2026-11-24: leaked flyers dropped to the ground) the official Enemy.States.ReachExitState keeps the
   * move clip (PlayMoveAnim) and the body where it is, darkens its colour and fades it out — a flyer keeps its lift.
   */
  leave(dur = 0.25) {
    if (!this.alive) return;
    this.alive = false;
    this.leaking = true;
    this.dying = dur; this.dieDur = dur;
  }

  /** Seconds of the fall of the model the unit wants now (its manifest entry's Die clip), 0 without one. */
  _fallDur() {
    const a = this.ctx.assets;
    const id = this.info.spine || this.info.defId;
    return a && typeof a.spineEntry === 'function' && id ? dieClipDur(a.spineEntry(id, { back: this._wantsBack() })) : 0;
  }

  /** Standing again (a redeploy, a revive): an operator facing UP gets its Back model back (this frame's update). */
  revive() {
    this.alive = true;
    this._modelDirty = true;
    // a model built while it lay in a form's death pose (_dieForm) stands up on the unit's own clips
    if (this._dieForm && this.actor && !this._formSpec()) this.actor.setForm(null);
    this._dieForm = null;
    this.dying = 0; this.remove = false; this.alpha = 1; this.leaking = false;
    this.down = null;
    this.hp = this.maxHp; this.ghostHp = this.hp;
    if (this.actor) this.actor.revive();
  }

  /**
   * Knocked-out state (b.snap `down` entry `[id, respawnAt, respawnTime, state, row?, col?]`, render/interp.js downAt)
   * or null; `t` = the render clock's game time. A living view is knocked down first (its Die clip plays; `instant`: a
   * view made for a unit that is already down — a field joined mid-battle — starts on the held end of the clip). While
   * down the view never fades: the Die clip's last frame stays on the tile the entry names (the view moves there when
   * it stands elsewhere: a body that went back to its home, a view built from the unit's deploy info) under the
   * redeploy ring. null on a view still down (it left for good) starts the fade; the redeploy itself comes through
   * onDeploy / revive.
   */
  setDown(d, t, instant = false) {
    if (Number.isFinite(t)) this.gameT = t;
    if (!d) {
      if (!this.down) return;
      this.down = null;
      if (!this.alive) { this.dying = DIE_FADE_TAIL; this.dieDur = DIE_FADE_TAIL; }
      return;
    }
    if (this.alive) this.die(instant);
    if (Number.isInteger(d[4]) && Number.isInteger(d[5]) && (this.x !== d[5] || this.y !== d[4])) {
      this.x = d[5]; this.y = d[4];
      this.z = this.zTarget = groundZ(this.ctx, this.x, this.y);
    }
    if (this.zTarget == null) this.z = this.zTarget = groundZ(this.ctx, this.x, this.y); // never synced: its tile top
    this.dying = 0; // no death fade while down
    const dn = this.down || (this.down = { until: 0, total: 0, state: DOWN_STATE.COUNTING });
    dn.until = Number(d[1]) || 0;
    dn.total = Math.max(0, Number(d[2]) || 0);
    dn.state = d[3] | 0;
  }

  // ---- per frame -------------------------------------------------------------------------------------------

  /** @param {number} dt real seconds @param {any} cam camera @param {number} t real clock */
  update(dt, cam, t) {
    if (this.destroyed) return;
    this._syncMotes(dt * (this.ctx.animRate?.() ?? 1));
    if (this._pendingDeployElapsed != null) this._pendingDeployElapsed += dt * (this.ctx.animRate?.() || 1);
    if (this._chgQ) this._runCharges(dt * (this.ctx.animRate?.() || 1));
    // a displacement's slide (slideTo): held where it stood until the snapshot with the destination is shown, then
    // eased into the sampled position (sync keeps `lx, ly` current) under a constant deceleration
    if (this.slide) {
      const sl = this.slide;
      if (this.down) this.slide = null;   // a knocked-down view lies on its tile (setDown)
      else if (!sl.live) {
        this.x = sl.sx; this.y = sl.sy;
        // the destination's snapshot never shown (the unit left the snapshots, a stalled stream): it slides to the
        // destination the fx named
        if ((sl.wait += dt) > 0.5) sl.live = true;
      } else {
        if (!sl.run) { sl.run = true; sl.ox = sl.sx - sl.lx; sl.oy = sl.sy - sl.ly; }
        const step = Math.min(dt, 0.1);                // a hidden tab's catch-up frame must not overshoot
        if (sl.curve) {
          // a pull: the game's own course (pullProfile), at the playback rate, scaled to end on the sim's spot
          sl.t += step;
          const c = sl.curve, n = c.s.length - 1, end = c.s[n] > 1e-6 ? c.s[n] : 1;
          const f = (sl.t * sl.rate) / c.h, i = Math.min(n, Math.floor(f)), j = Math.min(n, i + 1);
          sl.done = Math.min(sl.D, (c.s[i] + (c.s[j] - c.s[i]) * (f - i)) / end * sl.D);
          if (i >= n) sl.done = sl.D;
          sl.v = 1;                                    // (the curve ends it, not a spent velocity)
        } else {
          const v0 = sl.v;
          sl.v = Math.max(0, sl.v - sl.a * step);        // friction: the velocity decays every frame
          // the step's mean velocity — exact under a constant deceleration (the end-of-step speed fell ~D·dt/T short:
          // 9 % of a 0.18 s slide at 60 fps, then a jump onto the end)
          sl.done = Math.min(sl.D, sl.done + (v0 + sl.v) / 2 * step);
          sl.t += step;
        }
        if (this.isEnemy && !sl.keepFacing) this.visFacing = sl.ux < 0 ? -1 : 1;
        const k = 1 - sl.done / sl.D;                  // the share of the way still to go
        this.x = sl.lx + sl.ox * k; this.y = sl.ly + sl.oy * k;
        // the clock or the spent velocity lands it on the sampled position
        if (sl.t >= sl.dur - 1e-9 || sl.done >= sl.D - 1e-9 || sl.v <= 1e-9) { this.x = sl.lx; this.y = sl.ly; this.slide = null; }
      }
    }
    const P = this.P;
    // the cast's clip still on screen: once it played out and the skill is off, the Back model comes back (_skillFacesFront)
    if (this._faceHold > 0) {
      this._faceHold = Math.max(0, this._faceHold - dt * (this.ctx.animRate?.() ?? 1));
      if (!this._faceHold && !(this.flags & UF.SKILL)) this._modelDirty = true;
    }
    // (a stun starting / ending may turn a Back model round: _wantsBack)
    const stunLook = this._stunLook();
    if (stunLook !== !!this._stunModel) { this._stunModel = stunLook; if (this.dir === 'UP') this._modelDirty = true; }
    // the model for the state the frame's events and snapshot left (Front ⇄ Back when it went down / stood up: die, revive)
    if (this._modelDirty) { this._modelDirty = false; this._syncModel(); }
    // a failed / timed-out model load is tried again once its wait is over (SPINE_RETRY_MS; frames only: never hidden)
    if (this._retryAt && nowMs() >= this._retryAt) { this._retryAt = 0; if (!this.actor && !this._spineBusy) this._loadSpine(true); }
    // a load begun in a hidden tab and still in flight SPINE_STUCK_MS after it came back: started again (GitHub #68)
    if (this._stuckAt && nowMs() >= this._stuckAt) {
      this._stuckAt = 0;
      if (!this.actor && this._spineBusy && this.entry) { this._spineHidden = false; this.ctx.assets?.spine?.restart?.(this.entry); }
    }
    if (this.zTarget != null && this.z !== this.zTarget) {
      const d = this.zTarget - this.z;
      this.z = Math.abs(d) < 1e-3 ? this.zTarget : this.z + d * Math.min(1, dt * 12);
    }
    // [CUSTOM] (owner's report 2026-11-03: flying enemies' shadows were off at times) a flyer's shadow lies on the tile
    // under where its body is drawn now — read every frame at the view's own position; the snapshot's (sync) is where the
    // unit will be a moment later, so near a block's edge the shadow stood on a top the body had not reached yet
    if (this.shadowZTarget != null && Number.isFinite(this.x) && Number.isFinite(this.y)) this.shadowZTarget = groundZ(this.ctx, this.x, this.y);
    if (this.shadowZTarget != null && this.shadowZ !== this.shadowZTarget) {
      const d = this.shadowZTarget - this.shadowZ;
      this.shadowZ = Math.abs(d) < 1e-3 ? this.shadowZTarget : this.shadowZ + d * Math.min(1, dt * 12);
    }
    // a flyer keeps its lift through the Die clip and drops only as it fades out: the client removes the fly offset in
    // CharacterAnimator.OnFinish, when the finish state ends; a knocked-down flyer lies on the ground
    const hoverTo = this.flying && (this.alive || this.leaking || (this.dying > DIE_FADE_TAIL && !this.down)) ? FLY_HOVER : 0;
    let fh = this.hoverH - (this.levH || 0) - (this.liftH || 0);
    if (fh !== hoverTo) fh = Math.abs(hoverTo - fh) < 1e-3 ? hoverTo : fh + (hoverTo - fh) * Math.min(1, dt * 6);
    // [CUSTOM] 浮空 (levitate): raised LEVITATE.height while it lasts, at LEVITATE.rate, and shaken (levitateStep)
    const lev = levitateStep(this, dt * (this.ctx.animRate?.() || 1), this.isEnemy && this.alive && this.statuses?.has('levitate'))
      + palsyStep(this, this.alive ? dt * (this.ctx.animRate?.() || 1) : Infinity);   // ([CUSTOM 2026-12-08] 麻痹震颤)
    // [CUSTOM] 起飞 (LIFTOFF): up to LIFTOFF.height over LIFTOFF.time while the flag stands, down the same way after
    {
      const to = !this.isEnemy && this.alive && !this.down && (this.flags & UF.LIFTOFF) ? LIFTOFF.height : 0;
      const h = this.liftH || 0, step = (LIFTOFF.height / LIFTOFF.time) * dt * (this.ctx.animRate?.() || 1);
      this.liftH = Math.abs(to - h) <= step ? to : h + Math.sign(to - h) * step;
    }
    this.hoverH = fh + this.levH + this.liftH;
    // [CUSTOM] (owner's report 2026-11-17: the drones flew higher on the far rows, lower on the near ones, and drifted left /
    // right of their shadows — 银灰 reached one that looked 5 tiles off) the lift is along the drawn model, not straight up
    // the world: the client adds its fly offset in the character's own space (CharacterAnimator, FLY_HOVER), and the model
    // faces the camera, so the lift runs along the camera's up — a straight world lift shows 0.52 of a tile on the near row,
    // 0.90 on the far one, and slides sideways away from the screen centre. Its world parts (hoverX / hoverY / hover) are
    // what every lifted point adds (render/fx/camera.js liftedXY)
    liftVector(cam, this.hoverH, this);
    const p = cam.project(this.x + (this.hoverX || 0), this.y + (this.hoverY || 0), this.z + this.hover + this.lift, this.screen);
    this.placed = true;
    const s = p.s;
    // fades
    if (this.fadeIn < 1) this.fadeIn = Math.min(1, this.fadeIn + dt * 4);
    let alpha = this.fadeIn;
    if (this.down) {
      // knocked down: the Die clip ends and holds its last frame (the actor keeps its clock), no fade
      this.dieT += dt;
      alpha *= DOWN_LOOK.alpha;
    } else if (this.dying > 0) {
      this.dieT += dt;
      this.dying -= dt;
      const tail = DIE_FADE_TAIL;
      if (this.dying < tail) alpha *= Math.max(0, this.dying / tail);
      if (this.dying <= 0) { this.dying = 0; this.remove = true; alpha = 0; }
    }
    if (this.flags & UF.STEALTH) alpha *= STEALTH_ALPHA;
    if (this.dimmed) alpha *= 0.35;
    this.alpha = alpha;

    // body placement — the 0.12-tile jolt toward the target on an attack stands in for the avatar diamond's missing attack
    // clip; a Spine model plays its own and keeps its place (GitHub #61: every ranged attack shoved the model aside)
    const lungeK = this.lunge > 0 && !(this.actor && this.spineReady) ? Math.sin(this.lunge * Math.PI) * 0.12 : 0;
    this.lunge = Math.max(0, this.lunge - dt * 5);
    const lx = this.lungeDir.x * lungeK, ly = this.lungeDir.y * lungeK;
    let bx = p.x + lev * s, by = p.y;
    if (lungeK) { const q = cam.project(this.x + (this.hoverX || 0) + lx, this.y + (this.hoverY || 0) + ly, this.z + this.hover + this.lift, LG_P); bx = q.x; by = q.y; }
    this.root.position.set(bx, by);
    this._submerge(cam, dt, s);
    this.root.alpha = alpha;
    this.root.zIndex = unitDepthKey(cam, this.x, this.y, this.lift);
    // off-screen: nothing to animate or draw (bounds / hit-testing still follow `screen`)
    if (this._cull(bx, by, s, dt)) return;
      const flip = this.modelFlip();
      this._flipNow = flip;   // [CUSTOM] muzzlePoint()

    // shadow (on a raised top it is drawn with that block row, else in the shadow layer under everything); an enemy
    // flyer's lies on the tile under it while its body hovers from the road (shadowZ, GitHub #277)
    const shadowOn = true;   // ([CUSTOM 2026-11-30] owner: "remove … shadows" — the setting: always on)
    this.shadow.visible = shadowOn;
    if (shadowOn) {
      const shz = this.shadowZ ?? this.z;
      placeOnGround(this.ctx, this.shadow, this.ctx.layers.shadow, this.y, shz);
      const sh = cam.project(this.x, this.y, shz, SH_P);
      // [CUSTOM] (owner's report 2026-11-03: flying enemies' shadows were off, "similar to the status symbols") a lifted
      // body drifts sideways under the perspective camera, away from the screen centre the higher it is: the shadow stays
      // right under the body as drawn (its screen x), on the ground's screen height — as the game's shadow under its model
      this.shadow.position.set(this.hover > 1e-3 ? p.x : sh.x, sh.y);
      const shw = s * (this.isBoss ? 1.6 : 0.95) / this.shadow.texture.width;
      this.shadow.scale.set(shw, shw * (this.shadow.texture === shadowTexture() ? 1 : 1.05));
      this.shadow.alpha = 0.5 * alpha * (this.lift > 0 ? 0.6 : 1) * (1 - (this.water || 0));
    }

    // model / fallback
    // [CUSTOM 2026-11-27] (owner: "if the game does 89% then do it") the stealth effect's ColorModifier alpha (ofx battle.js
    // STEALTH_TINT → ofxModelAlpha: common_invisible 0.894) on the model only — its bars, shadow and held effects stay as
    // they are; back to 1 as soon as the effect (its 'stealth' mark) or the bit goes. One container: direct and impostor alike
    const cmA = (this.flags & UF.STEALTH) && this.ofxModelAlpha != null && this.ofxIcons?.has('stealth') ? this.ofxModelAlpha : 1;
    if (this.body.alpha !== cmA) this.body.alpha = cmA;
    const spineShown = this.actor && this.spineReady;
    if (spineShown) {
      if (this.swapT < 1) this.swapT = Math.min(1, this.swapT + dt * 5);
      this.fallback.alpha = 1 - this.swapT;
      this.fallback.visible = this.swapT < 1;
      const sc = s * UNIT.modelScale * this.modelK;
      const flashK = this.flash > 0 ? this.flash : 0;
      let tint = this.baseTint;
      // ReachExitState: the colour darkens toward 0.4 as it fades [ASSUMED: over our fade, not the client's recycle delay]
      if (this.leaking && this.dieDur > 0) tint = mixTint(tint, 0x000000, 0.6 * (1 - this.dying / this.dieDur));
      if (this.down) tint = DOWN_LOOK.tint;
      else if (this.flags & UF.FROZEN) tint = 0x9fd4ff;
      else if (this.flags & UF.COLD) tint = 0xcfe6ff;
      // [CUSTOM 2026-11-27] (owner: "Check if the newly implemented stealth effects from earlier are drawn correctly") a
      // stealth effect's ColorModifier darkens the model while it plays (ofx battle.js STEALTH_TINT → ofxTint: common_invisible's
      // 0.502 grey — the official "dark" stealthed operators); gone with the effect (its 'stealth' mark) or the bit
      if ((this.flags & UF.STEALTH) && this.ofxTint != null && this.ofxIcons?.has('stealth')) tint = mulTint(tint, this.ofxTint);
      if (flashK > 0) tint = mixTint(tint, 0xff8a80, flashK * 0.8);
      let animDt = dt * (this.ctx.animRate?.() || 1);
      if (this._offDt > 0) { animDt += Math.min(0.5, this._offDt); this._offDt = 0; }
      let interval = this.ctx.impostorInterval ? this.ctx.impostorInterval() : 0;
      // [CUSTOM 2026-11-26] (owner: "I want enemies animating half rate in prep, but when the enemy preview button is clicked,
      // that limit is lifted … when the enemies aren't in focus 30 updates per second, when they are in focus 60 fps") 设置
      // 「画面预设」 待战敌人半速 (public/js/graphics.js penHalfRate): the upcoming wave's enemies (lod 'idle') animate every
      // other frame — 30 a second under the idle prep 60 — and every frame while the enemy preview camera looks at them
      // ([CUSTOM 2026-11-29] on a tiled GPU — app.js tiledGpu — the half rate poses the model every other frame and draws it
      // directly: no snapshot page to load and store each frame)
      let halfPose = false;
      // ([CUSTOM 2026-11-30] owner: "remove … waiting enemies half rate" — the setting: always half rate, as its default)
      if (this.lodIdle && !this.ctx.penFocus?.()) {
        if (this.ctx.tiledGpu && !(interval > 0)) halfPose = true;
        else interval = Math.max(interval, 2);
      }
      let clipFlip = false;
      if (this.actor.clipped) {
        const clip = this.ctx.clipAllowed ? this.ctx.clipAllowed() : true;
        const was = this.actor.clipOn;
        this.actor.setClipping(clip);
        clipFlip = was !== this.actor.clipOn;
        if (clip && this.ctx.impostors) interval = Math.max(halfPose ? 2 : 1, interval);
      }
      // a pose that cannot change (a knocked-out operator lying in its held Die pose, a frozen model) is neither re-posed
      // nor redrawn — it would draw the same pixels again; the actor's clock still runs
      const held = !clipFlip && this.actor.poseHeld();
      // (an impostor needs its box: while its model's clips are still being measured the unit is drawn directly)
      if (interval > 0 && this.ctx.renderer && this._impBox()) {
        if (clipFlip && this.imp) this.imp.dirty = true;   // masks on / off: the slot is redrawn either way
        this._updateImpostor(sc, flip, tint, animDt, interval, held);
      } else {
        if (this.imp) this._leaveImpostor();
        this._drawDirect(sc, flip, tint, animDt, held, false, halfPose);
      }
    }
    // the diamond is only needed while no model shows (a cross-fade keeps whatever diamond was already up)
    if (!spineShown) this._ensurePicture();
    if (!spineShown || this.swapT < 1) {
      const size = s * UNIT.diamond * (this.isBoss ? 1.5 : 1);
      const bob = this.alive ? Math.sin(t * 2.4 + this.bob) * s * 0.03 : 0;
      this.fallback.scale.set(size / 160);
      this.fallback.position.set(0, -s * 0.08 + bob);
      this.fallback.tint = this.down ? DOWN_LOOK.tint : this.flash > 0 ? mixTint(0xffffff, 0xff8a80, this.flash) : (this.flags & UF.FROZEN ? 0x9fd4ff : 0xffffff);
      if (!this.alive) this.fallback.alpha = Math.max(0, this.fallback.alpha);
    }
    // [CUSTOM] (owner's report 2026-11-07) a unit the game draws as an effect only (刺胄之弹: no model, its missile is
    // enemy_acstmr_move — ofx/battle.js effectBodies): no diamond while that effect plays
    if (this.ofxBody) this.fallback.visible = false;
    this.flash = Math.max(0, this.flash - dt * 6);

    // facing chevron on the ground, like the original's orange › (research 09 §1.2: prep and combat): own prep pieces
    // on the board (app.js sets _showFacing; bench pieces have none); battle / scouting allies whose dir is known
    const wedge = this._showFacing !== undefined ? this._showFacing && this.prep : this.hasDir && this.info.kind !== 'device';
    if (wedge && this.alive) {
      if (!this.facingArrow) {
        this.facingArrow = new P.Sprite(fxAtlas().tex.chevron);
        this.facingArrow.anchor.set(0.5);
        this.facingArrow.tint = 0xff9c33;
        this.ctx.layers.groundFx.addChild(this.facingArrow);
      }
      placeOnGround(this.ctx, this.facingArrow, this.ctx.layers.groundFx, this.y, this.z);
      // on the ground ring, 0.36 tile out along the deploy direction; rotated to the projected direction and
      // foreshortened along it (the chevron texture points right: local x = the pointing axis)
      const [sx, sy] = DIR_STEP[this.dir] || DIR_STEP.RIGHT;
      const c0 = cam.project(this.x, this.y, this.z + 0.01, FA_C);
      const fa = cam.project(this.x + 0.36 * sx, this.y + 0.36 * sy, this.z + 0.01, FA_P);
      const vx = fa.x - c0.x, vy = fa.y - c0.y;
      const len = Math.hypot(vx, vy) || 1;
      this.facingArrow.visible = this.lift <= 0;
      this.facingArrow.position.set(fa.x, fa.y);
      this.facingArrow.rotation = Math.atan2(vy, vx);
      const fs = (s * 0.22) / 64;
      const along = clamp(len / (s * 0.36 || 1), 0.35, 1.2);
      this.facingArrow.scale.set(fs * along, fs * (sy ? 1 : 0.8));
      this.facingArrow.alpha = 0.9 * alpha;
    } else if (this.facingArrow) this.facingArrow.visible = false;

    // elite aura
    if (this.aura) {
      // [CUSTOM] (owner's report 2026-11-07) the game's own elite shimmer drawn (ofx/battle.js goldenFx): no glow of ours
      this.aura.visible = !this.ofxGolden;
      const k = 0.35 + 0.12 * Math.sin(t * 2.2 + this.bob);
      this.aura.alpha = k;
      this.aura.scale.set((s * 1.3) / 128, (s * 1.9) / 128);
    }

    // keep the original short-circuit: many views never build an actor (prep chips, diamonds, tests), so the model
    // only counts when a spine is actually shown
    const actor = spineShown ? this.actor : null;
    const headTiles = this._headTiles = headTilesForUnit({
      isEnemy: this.isEnemy, isBoss: this.isBoss, spineShown,
      bounds: actor && actor.entry ? actor.entry.bounds : null,
      modelK: this.modelK, modelKY: this.modelKY,
    });
    this.screen.top = by - headTiles * s;
    // the boss HUD `hudDx` tiles beside the model, where the official prefab puts it (BOSS_HUD_DX)
    const hx = this.hudDx ? cam.project(this.x + (this.hoverX || 0) + this.hudDx, this.y + (this.hoverY || 0), this.z + this.hover + this.lift, HUD_P).x : bx;
    // [CUSTOM] screen px per world height unit here (statusIconLift)
    this._pxPerZ = by - cam.project(this.x + (this.hoverX || 0), this.y + (this.hoverY || 0), this.z + this.hover + this.lift + 1, PZ_P).y;
    this._feetY = by;
    this._bodyX = bx; this._cam = cam; this._modelS = s;   // (bodyPoint)
    this._occlude(cam, bx, by, s);   // [CUSTOM 2026-11-27] raised pieces in front of it hide part of it (3D board)
    this._updateHud(dt, s, hx, by - headTiles * s, alpha, t);
    if (this.ofxIcons?.size) this._solveIconPoint(cam, hx);   // (only while an official mark stands there)
    else this._iconPt = null;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-03: the status marks sat beside the enemies, off by more the farther from the
   * screen centre) the world point the camera draws at the status-icon slot (hud x, icon row y): a point lifted straight
   * up drifts sideways under the perspective camera, so x and the height are solved (four Newton steps) to land on the
   * slot itself — statusIconPoint.
   */
  _solveIconPoint(cam, hx) {
    if (!Number.isFinite(this._iconY) || !Number.isFinite(hx)) { this._iconPt = null; return; }
    const base = this.z + this.hover + this.lift;
    const P = this._iconPt || (this._iconPt = { x: 0, y: 0, z: 0 });
    const y = this.y + (this.hoverY || 0);
    let x = this.x + (this.hoverX || 0), z = base + (this.statusIconLift() || 1);
    for (let i = 0; i < 4; i++) {
      const q = cam.project(x, y, z, PZ_P), qx = q.x, qy = q.y;
      const sx = cam.project(x + 1, y, z, PZ_P).x - qx;
      const sz = qy - cam.project(x, y, z + 1, PZ_P).y;
      if (Math.abs(sx) > 1e-6) x += (hx - qx) / sx;
      if (Math.abs(sz) > 1e-6) z += (qy - this._iconY) / sz;
    }
    P.x = x; P.y = y; P.z = z;
  }

  /** [CUSTOM] The world point drawn at the status-icon slot (_solveIconPoint), or null. */
  statusIconPoint() { return this._iconPt || null; }

  /**
   * [CUSTOM 2026-11-27] (owner: "barricade should hide part of the operator placed on the tile above, to show depth properly")
   * with the 3D board (a canvas under the units: no depth test between them) the raised pieces standing wholly in front
   * of this unit's feet — a 阻隔工事, a high-ground block, a scene device — hide what of its body and shadow they cover:
   * both get one Graphics mask = the drawn rect minus those pieces' silhouettes (render/occlusion.js; `ctx.occlusion`,
   * render/app.js). No piece in front crossing it (nearly every unit): no mask. A lifted (dragged) piece is never cut;
   * the bars, marks, rings and the facing chevron live in other layers and stay whole. The mask is redrawn only when the
   * camera, a piece, the unit's place or its (grown-only, quarter-tile-stepped) rect changed.
   */
  _occlude(cam, bx, by, s) {
    const occ = this.ctx.occlusion;
    let hulls = null, rect = null, sh = null, shw = 0, shh = 0;
    // ([CUSTOM 2026-11-29] owner: "flying enemies fly over it … Not covered") a flying unit (held in the air: `hover`) is
    // never cut by the pieces under it
    // ([CUSTOM 2026-11-29] owner: the waiting enemies' bodies "hidden by an invisible something" — the upcoming wave stands
    // off the field, behind the stage's edge tiles, whose boxes cut them along a line no drawn wall shows: never masked)
    if (occ && occ.enabled && !this.lodIdle && !(this.lift > 0) && !(this.hover > 0.05) && s > 0) {
      // a first look with a wide rect around the feet (cheap: screen boxes only)
      // (down to just under the feet, or the shadow's lower edge: a piece whose top is drawn lower than that covers nothing
      // of the unit — the units on the ground behind a high-ground row — and leaves it unmasked)
      const k = Math.max(1, this.modelK || 1) * (this.isBoss ? 1.6 : 1);
      sh = this.shadow.visible ? this.shadow : null;
      shw = sh ? Math.abs(sh.scale.x * (sh.texture?.width || 0)) / 2 + 2 : 0; shh = sh ? Math.abs(sh.scale.y * (sh.texture?.height || 0)) / 2 + 2 : 0;
      const wide = { x0: bx - s * 1.2 * k, x1: bx + s * 1.2 * k, y0: Math.min(this.screen.top, by - s) - s * 0.5, y1: Math.max(by + s * 0.12 * k, sh ? sh.position.y + shh : -Infinity) };
      hulls = occ.hullsFor(cam, this.x + (this.hoverX || 0), this.y + (this.hoverY || 0), this.z + this.hover, wide);
      if (hulls.length) {
        // what is drawn: the model's pose box (or the diamond), the shadow, the elite glow — inside the wide rect too
        let x0 = wide.x0, x1 = wide.x1, y0 = wide.y0, y1 = wide.y1;
        const grow = (a, b, c, d) => { if (a < x0) x0 = a; if (b > x1) x1 = b; if (c < y0) y0 = c; if (d > y1) y1 = d; };
        // ([CUSTOM 2026-12-01] the boxes of the clips it plays — no pose walk; the mask is grown-only and stepped anyway)
        // (outside the rect the mask hides the model: a loose box gets a quarter of its height more — a pose between the
        // clip's samples reached 13 % past it, 海霓 Skill_1)
        const db = this.drawnBox(true), lp = db && db.loose ? (db.y1 - db.y0) * 0.25 : 0;
        if (db) grow(db.x0 - s * 0.2 - lp, db.x1 + s * 0.2 + lp, db.y0 - s * 0.2 - lp, db.y1 + s * 0.1 + lp);
        if (sh) grow(sh.position.x - shw, sh.position.x + shw, sh.position.y - shh, sh.position.y + shh);
        if (this.aura && this.aura.visible) grow(bx - s * 0.7, bx + s * 0.7, by - s * 1.25, by + s * 0.8);
        // grown only (per unit size), in quarter-tile steps from the feet: a moving pose does not redraw the mask
        const q = s * 0.25, e = this._occExt || (this._occExt = { l: 0, r: 0, u: 0, d: 0, s: 0 });
        if (Math.abs(e.s - s) > s * 0.02) { e.l = e.r = e.u = e.d = 0; e.s = s; }
        e.l = Math.max(e.l, Math.ceil((bx - x0) / q)); e.r = Math.max(e.r, Math.ceil((x1 - bx) / q));
        e.u = Math.max(e.u, Math.ceil((by - y0) / q)); e.d = Math.max(e.d, Math.ceil((y1 - by) / q));
        rect = { x0: bx - e.l * q, x1: bx + e.r * q, y0: by - e.u * q, y1: by + e.d * q };
      }
    }
    if (!rect) {
      if (this._occOn) {
        this._occOn = false; this._occKey = null;
        this.root.mask = null; this.shadow.mask = null;
        if (this._occMask) this._occMask.visible = false;
      }
      return;
    }
    if (!this._occMask) {
      this._occMask = new this.P.Graphics();
      (this.ctx.layers.occMask || this.ctx.layers.units).addChild(this._occMask);
    }
    const g = this._occMask;
    const key = `${occ.gen}|${cam.version}|${rect.x0.toFixed(1)}|${rect.y0.toFixed(1)}|${rect.x1.toFixed(1)}|${rect.y1.toFixed(1)}|${hulls.length}`;
    if (key !== this._occKey) {
      this._occKey = key;
      const pieces = maskPieces(rect, hulls);
      g.clear();
      g.beginFill(0xffffff, 1);
      for (const p of pieces) g.drawPolygon(p);
      g.endFill();
      this._occPieces = pieces.length;   // (tests / dev inspection)
    }
    g.visible = true;
    if (!this._occOn || this.root.mask !== g) {
      this._occOn = true;
      this.root.mask = g;
    }
    // [CUSTOM 2026-12-31] (owner: "what tricks can we do to optimize it better, generate less heat and use less battery while
    // maintaining quality and performance" → "1 and 2") the shadow takes the mask only when a silhouette's box reaches it:
    // the mask is the rect (which holds the shadow) minus those silhouettes, so a shadow clear of them draws the same
    // without it — and an unmasked shadow batches with the others (batchShadows, below), where each masked one cost
    // a stencil push, a pop and a broken batch
    const cut = !!(sh && hulls.some((pts) => polyBoxHits(pts, sh.position.x - shw, sh.position.x + shw, sh.position.y - shh, sh.position.y + shh)));
    const want = cut ? g : null;
    if (this.shadow.mask !== want) this.shadow.mask = want;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-05: every 折射 enemy's shimmer sat off its body — the same perspective drift as the
   * flyers' shadows and the status marks) the world point the camera draws `lift` world units up the model AS DRAWN:
   * the model is a picture standing on its feet's screen point, straight up the screen, while a world point lifted
   * straight up drifts sideways (and changes its rise) under the perspective camera, the more the farther from the
   * screen centre. x and the height are solved (four Newton steps) to land on (feet x, feet y − lift × the model's px
   * per tile). (owner's report 2026-11-05, 2nd: the shimmer still sat low, most on the lowest row) `lift` is a height ON
   * THE MODEL (ofx/battle.js _bodyZ: head tiles × fraction), and the model is drawn at the camera's px per tile at its
   * feet (p.s) — not at the px per world height unit there (_pxPerZ), which the tilted camera foreshortens, the more
   * the nearer the row; the model's own scale is used (_pxPerZ only before it is known).
   * Null before the view's first frame. `out` is filled and returned.
   */
  bodyPoint(lift, out = {}) {
    const cam = this._cam;
    const k = this._modelS > 0 ? this._modelS : this._pxPerZ;
    if (!cam || !Number.isFinite(this._bodyX) || !Number.isFinite(this._feetY) || !(k > 0)) return null;
    const tx = this._bodyX, ty = this._feetY - lift * k;
    const y = this.y + (this.hoverY || 0);
    let x = this.x + (this.hoverX || 0), z = this.z + this.hover + this.lift + lift;
    for (let i = 0; i < 4; i++) {
      const q = cam.project(x, y, z, PZ_P), qx = q.x, qy = q.y;
      const sx = cam.project(x + 1, y, z, PZ_P).x - qx;
      const sz = qy - cam.project(x, y, z + 1, PZ_P).y;
      if (Math.abs(sx) > 1e-6) x += (tx - qx) / sx;
      if (Math.abs(sz) > 1e-6) z += (qy - ty) / sz;
    }
    // ([CUSTOM 2026-12-21] down by the model's sink in deep water, as the bones: _bonePoint)
    out.x = x; out.y = y; out.z = z - this._sinkZ();
    return out;
  }

  /** [CUSTOM 2026-12-21] World height the model is drawn below its feet now: its sink in deep water (_submerge), else 0. */
  _sinkZ() { return this.water > 0 ? SUBMERGE.sink * this.water : 0; }

  /**
   * [CUSTOM] (owner's report 2026-11-02) height above the feet (world units, as the effects' lift) of the status icon row
   * over the bars: the game's own mark of an abnormal state (ofx/battle.js, effects/buff.ab 寒冷's snowflake) stands there.
   */
  statusIconLift() {
    if (!(this._pxPerZ > 0) || !Number.isFinite(this._iconY) || !Number.isFinite(this._feetY)) return NaN;
    return (this._feetY - this._iconY) / this._pxPerZ;
  }

  /**
   * Viewport culling: true (and everything hidden) while the unit's body lies outside the viewport with a margin.
   * Dying units are never culled (their fade must finish and remove the view).
   */
  _cull(bx, by, s, dt) {
    const vp = this.ctx.viewport ? this.ctx.viewport() : null;
    let off = false;
    if (vp && !(this.dying > 0) && !this.lift) {
      const m = s * 1.3;
      off = bx < -m || bx > vp.width + m || by < -m * 0.5 || by - s * 3.6 > vp.height;
    }
    if (off !== this.culled) {
      this.culled = off;
      this.root.visible = !off;
      this.hud.visible = !off;
      this.shadow.visible = !off;
      if (off) { if (this.facingArrow) this.facingArrow.visible = false; this.blockIcon.visible = false; }
    }
    if (off) this._offDt += dt * (this.ctx.animRate?.() || 1);
    return off;
  }

  _updateHud(dt, s, x, y, alpha, t) {
    const prep = this.prep;
    const showBars = !prep && this.alive && this.info.kind !== 'item';
    const damaged = this.hp < this.maxHp - 0.5;
    const showHp = showBars && (!this.isEnemy || damaged || this.isBoss) && !NO_HP_BAR.has(this.info.defId);
    const bw = clamp(s * (this.isBoss ? UNIT.bossBarWidth : UNIT.barWidth), 24, this.isBoss ? 260 : 96);
    const bh = clamp(s * (this.isBoss ? 0.12 : 0.075), 3, this.isBoss ? 12 : 7);
    // a knocked-down operator's HUD is its redeploy ring alone, drawn at full strength over the greyed model
    this.hud.alpha = this.down ? this.fadeIn : this.dying > 0 ? 0 : alpha;
    let sx = this.shake > 0 ? Math.sin(t * 90) * this.shake * 10 : 0;
    this.shake = Math.max(0, this.shake - dt);
    const x0 = x - bw / 2 + sx;
    let cy = y - 4;
    // HP
    this.hpBg.visible = this.hpFill.visible = this.hpGhost.visible = showHp;
    // [CUSTOM] (owner's request 2026-11-06, as the game) a 护盾 is part of the HP bar: the official bar
    // (UIHudCharHpSlider.UpdatePlugin, il2cpp) shows hp + shield over maxHp + shield, the shield being the split
    // shield / (hp + shield) of that fill — so the green shrinks to hp / (maxHp + shield) and the shield follows it in
    // its own light colour. [ASSUMED] the shield's place: right after the HP (the split is decided in the bar's shader)
    const sh = showHp && this.shield > 0 && this.maxHp > 0 ? this.shield : 0;
    const total = this.maxHp + sh;
    if (showHp) {
      const k = total > 0 ? clamp(this.hp / total, 0, 1) : 0;
      if (this.ghostHp < this.hp) this.ghostHp = this.hp;
      else this.ghostHp = Math.max(this.hp, this.ghostHp - this.maxHp * dt * 0.9);
      const g = total > 0 ? clamp(this.ghostHp / total, 0, 1) : 0;
      this.hpBg.position.set(x0 - 1, cy); this.hpBg.width = bw + 2; this.hpBg.height = bh + 2;
      this.hpGhost.position.set(x0, cy); this.hpGhost.width = bw * g; this.hpGhost.height = bh;
      this.hpFill.position.set(x0, cy); this.hpFill.width = bw * k; this.hpFill.height = bh;
      if (!this.isEnemy) this.hpFill.tint = this.maxHp > 0 && this.hp / this.maxHp < 0.3 ? COLORS.hpAllyLow : COLORS.hpAlly;
    }
    // 业火 我执: her HP sits on the 1-HP floor and the damage past it fills a pool — the red bar over the drained green one
    const neg = showHp ? this.neg : 0;
    this.negFill.visible = neg > 0;
    if (neg > 0) { this.negFill.position.set(x0, cy); this.negFill.width = bw * neg; this.negFill.height = bh; }
    this.shieldBar.visible = sh > 0;
    if (sh > 0) {
      const a = clamp(this.hp / total, 0, 1);
      this.shieldBar.position.set(x0 + bw * a, cy);
      this.shieldBar.width = bw * Math.min(1 - a, sh / total);
      this.shieldBar.height = bh;
    }
    // SP — or, while an ammo skill runs, its magazine: yellow cells, one per round, emptying from the right (b.snap `ammo`;
    // the SP bar's own fraction, ammoLeft / ammoMax, is the same width). Without an `ammo` row the bar is the plain SP bar.
    const ammo = !this.isEnemy ? this.ammo : null;
    const showSp = showBars && !this.isEnemy && (this.spMax > 0 || !!ammo);
    this.spBg.visible = this.spFill.visible = showSp;
    const spH = Math.max(2, bh * (ammo ? AMMO_BAR.height : 0.6));
    let ready = false;
    let sy = 0;
    if (showSp) {
      const active = !!(this.flags & UF.SKILL);
      let k = ammo ? ammo[0] / ammo[1] : clamp(this.sp / this.spMax, 0, 1);
      // [CUSTOM 2026-11-27] (owner: "charged is its own definition") 蓄力 (unitInfo `chargedSkill`, b.snap `charges`): past
      // the cost the bar stays full (ready) and a second layer fills over it towards 2× — the 蓄力 state when it is full
      const chg = !active && !ammo && this.info?.chargedSkill && Array.isArray(this.charges) ? this.charges[0] | 0 : 0;
      const k2 = chg >= 2 ? 1 : chg >= 1 ? k : 0;
      if (chg >= 1) k = 1;
      ready = !active && k >= 0.999;
      // [CUSTOM] (owner's report 2026-11-19) 过载 ("技能持续拥有两段计量槽"): a running 过载 skill's gauge is two halves — the first
      // drains a full bar, then 过载 (UF.OVERLOAD) refills it red and drains the second
      const over = active && !!(this.flags & UF.OVERLOAD);
      if (active && this.info?.overdrive) k = over ? clamp(k * 2, 0, 1) : clamp(k * 2 - 1, 0, 1);
      sy = cy + bh / 2 + spH / 2 + 1.5;
      this.spBg.position.set(x0 - 1, sy); this.spBg.width = bw + 2; this.spBg.height = spH + 2;
      this.spFill.position.set(x0, sy); this.spFill.width = bw * k; this.spFill.height = spH;
      this.spFill.tint = over ? COLORS.spOverload : ammo ? COLORS.ammo : active ? COLORS.spActive : ready ? COLORS.spReady : COLORS.sp;
      this._spY = sy;
      this.spCharge.visible = k2 > 0;
      if (k2 > 0) { this.spCharge.position.set(x0, sy); this.spCharge.width = bw * k2; this.spCharge.height = spH; }
    } else this.spCharge.visible = false;
    this._updateAmmoCuts(showSp && !!ammo, ammo, x0, sy, bw, spH);
    this.spGlow.visible = ready;
    if (ready) {
      const pulse = 0.55 + 0.35 * Math.sin(t * 6);
      this.spGlow.position.set(x0 + bw, this._spY);
      this.spGlow.scale.set((spH * 5) / 128);
      this.spGlow.alpha = pulse;
    }
    // tier chip (left of the bars in battle; above the head in prep)
    if (this.chip) {
      const cs = clamp(s * (prep ? 0.24 : 0.19), 11, 28) / 44;
      this.chip.scale.set(cs);
      this.chip.visible = this.alive;
      if (prep) this.chip.position.set(x, y - this.chip.height / 2 + 2);
      else this.chip.position.set(x0 - this.chip.width / 2 - 1, cy + (showSp ? spH / 2 : 0));
    }
    // [CUSTOM 2026-11-25] (owner: "status icons that appear over operator's heads shouldn't bump it up") the stored-charges
    // badge keeps its place over the bars; the status icons row goes above it while it shows
    // [CUSTOM 2026-11-27] (owner: "make sure that the charged icon with N and a yellow animated circle is not visible on this
    // archetype of charged effect … charged is its own definition") not for a 蓄力 skill (unitInfo `chargedSkill`): its SP bar
    // shows the 2× store instead (see the SP bar above)
    const badgeOn = showBars && !prep && this.alive && !this.isEnemy && !this.info?.chargedSkill && Array.isArray(this.charges) && (this.charges[0] | 0) >= 1;
    const badgeBottom = cy - bh / 2 - 2;
    const badgeH = badgeOn ? CHARGE_BADGE.ring * chargeBadgeScale(s) : 0;
    // status icons row above the bars (above the charges badge when it shows)
    const icons = this._iconKeys();
    const isz = clamp(s * 0.26, 12, 26);
    const iy = (badgeOn ? badgeBottom - badgeH - 1 : cy - bh / 2) - isz / 2 - 3;
    this._iconY = iy;
    for (let i = 0; i < this.icons.length; i++) {
      const ic = this.icons[i];
      const key = icons[i];
      if (!key || !this.alive || prep) { ic.visible = false; continue; }
      const tex = statusTexture(key);
      if (!tex) { ic.visible = false; continue; }
      ic.texture = tex;
      ic.visible = true;
      ic.width = ic.height = isz;
      ic.position.set(x - ((icons.length - 1) * (isz + 2)) / 2 + i * (isz + 2), iy);
    }
    // 狼影 pips under the bars (b.snap `wolves`), then the purses and — 设置「显示弹药与能量数量」 on (off by default) —
    // the stored energies (b.snap `coins` / `energy`), then the element gauge row under them (b.snap `elem`); redeploy
    // ring above a knocked-down operator (b.snap `down`). The same switch first puts the magazine's count right under
    // the ammo bar, and the rows below move down by its height.
    let rowsTop = cy + bh / 2 + (showSp ? spH + 1.5 : 0);
    rowsTop += this._updateAmmoCount(showSp && !!ammo && this.ctx.settings?.ammoEnergyCount === true, x0 + bw / 2, rowsTop, s);
    // (the game's HUD sits at the unit's feet: the battery beside them, at the bottom right of the model)
    this._updateMagBar(showBars && !this.isEnemy && !!this.mag, x + sx, Number.isFinite(this._feetY) ? this._feetY : cy, s, dt);
    // [CUSTOM 2026-12-02] (owner: "Remove the 3 dots on vigils wolf since the heads display lives already") no pips: the
    // wolf's heads (render/ofx wolfHeadsFx) show its 狼影 — the official effects are always on since 2026-12-06
    const wolfH = this._updateWolfPips(false, x0, rowsTop, s);
    // [CUSTOM] (user request 2026-10-30, again after the 0.3.3 merge) her coins already fill the segmented bar (snapshot.js
    // ammoView): the coin + "2/2" readout only with 设置「弹药与能量数量」, off by default like the ammo count
    const coinH = this._updateCoins(showBars && !this.isEnemy && !!this.coins && this.ctx.settings?.ammoEnergyCount === true, x0, rowsTop + wolfH, s);
    const energyH = this._updateEnergy(showBars && !this.isEnemy && !!this.energy && this.ctx.settings?.ammoEnergyCount === true, x0, rowsTop + wolfH + coinH, s);
    // [CUSTOM 2026-11-23] (owner: "the skills that when sp reaches full, there's a yellow circle and number above their head
    // that says 1, then sp is full again it becomes 2, when they use their skill once is drops down to 1") the stored
    // charges of a charge skill (b.snap `charges`, snapshot.js chargeView: maxCharges > 1) over the bars, over the status
    // icons when there are any
    this._updateChargeBadge(badgeOn, x, badgeBottom, s, dt);
    {
      // the EP meter sits on the game's HUD under the feet. [CUSTOM 2026-12-17] (owner: "Make it Match with the game's
      // size … But scaled up to our operator size … match operator's size for operator. But enemy for enemy") was one game
      // HUD unit of a tile (1 / 153.69: the design screen's pixel under the official camera) at this unit's px per tile;
      // _updateElementBar grows it by MODEL_VS_GAME, by which our operators and enemies alike stand larger than the game's
      // [CUSTOM 2026-12-18] (owner: "elemental damage thing is too big after the change") back to one HUD unit = our HP
      // bar's width / 125 (the game's bar 125 units), as before 2026-12-17: the game's meter is about half its HP bar, and
      // a HUD unit of a tile made ours three quarters of our narrower bar, growing on past the bar's cap when zoomed in
      // (the colour disc's packed size, the other 12-17 fix, stays)
      const k = bw / 125;
      this._updateElementBar(showBars && !!this.el, x + sx, Number.isFinite(this._feetY) ? this._feetY : cy, k, dt);
    }
    this._updateDownRing(!prep && !!this.down && !this.alive, x, this.screen.y - DOWN_LOOK.height * s, s, t);
    // blocked marker at the feet (enemies held by a blocker)
    const blocked = !prep && this.alive && this.isEnemy && (this.flags & UF.BLOCKED);
    this.blockIcon.visible = !!blocked;
    if (blocked) {
      const f = this.screen;
      this.blockIcon.position.set(f.x + (this.visFacing < 0 ? -1 : 1) * s * 0.34, SH_P.y - s * 0.04);
      this.blockIcon.scale.set(clamp(s * 0.22, 9, 22) / 32 * (this.visFacing < 0 ? -1 : 1), clamp(s * 0.22, 9, 22) / 32);
      this.blockIcon.alpha = 0.85 * alpha;
    }
    // count badge & item pips (prep)
    if (this.countText && this.countText.visible) {
      this.countText.scale.set(clamp(s / 90, 0.5, 1.2));
      this.countText.position.set(x + s * 0.32, this.screen.y - s * 0.12);
    }
    // [CUSTOM 2026-11-26] (owner: "use our version currently in bottom left corner of operator. make that bigger and able to
    // click on the items equipped") larger plates (were s × 0.26, 12–30 px); a tap on one opens that item's banner (itemPipAt
    // → render/app.js 'itemClick'). [CUSTOM 2026-11-27] now the slot row under the feet, tappable only while selected
    this._layoutSlots(s);
  }

  /**
   * [CUSTOM 2026-11-26] (owner: "the position is too high. I want three slots in a row. First 2 are item slots. Third slot is
   * skill range icon. All are same size") the slot row under the operator (SLOT_ROW / slotRowAt; was: the plates from its
   * bottom left, at the feet): slots 1 and 2 the first two equipped items, slot 3 the skill-range toggle — fixed places,
   * so the toggle is always third. While the operator is not selected only its items are drawn (an empty slot and the
   * toggle are not); selected (setItemFocus) an empty item slot shows a faint frame and slot 3 the toggle when its skill
   * changes its range (else nothing). The rare third item (morphPairing plus: two ordinary items + one zero-slot morph,
   * DESIGN §34.15) takes a fourth place right of the toggle, the same size. [CUSTOM 2026-11-27] (owner) now the owner's
   * drawn places on the diamond (SLOT_ROW): the toggle a larger button without a plate, the third item left of the first.
   */
  _layoutSlots(s) {
    // [CUSTOM 2026-11-27] (owner: "size and position both items and skill button roughly where i drew them") the items in
    // the diamond's lower left, the button right of them (slotRowAt); the third (morph) item left of the first
    const row = slotRowAt(s);
    const x = this.screen.x, y = this.screen.y + row.dy;
    const show = this.alive;
    const place = (sp, i) => { sp.width = sp.height = row.size; sp.position.set(x + row.dx(i), y); };
    for (let i = 0; i < this.itemPips.length; i++) {
      const pip = this.itemPips[i];
      place(pip, i);
      pip.visible = show;
    }
    // empty item-slot frames: the selected operator's prep view only (an operator, 'op': the one kind that wears items)
    const frames = this._itemFocus && this.prep && this.info.kind === 'op' ? Math.max(0, 2 - this.itemPips.length) : 0;
    while (this.slotFrames.length > frames) this.slotFrames.pop().destroy(); // loop-cap: at most two frames
    for (let k = 0; k < frames; k++) {
      let f = this.slotFrames[k];
      if (!f) { f = this.slotFrames[k] = new this.P.Sprite(slotTexture('empty')); f.anchor.set(0.5); this.hud.addChild(f); }
      place(f, this.itemPips.length + k);
      f.visible = show;
    }
    if (this.srangePip) {
      const r = this.srangePip;
      r.width = r.height = row.range.size; r.position.set(x + row.range.dx, this.screen.y + row.range.dy); r._fill = 1;
      this.srangePip.visible = show && this.prep && !!this._srange;   // (prep surfaces, like the item plates)
    }
  }

  /**
   * 设置「弹药数量」 (PR #552 by @IceCodeNew; off by default — the official HUD has no such number, the maintainer's decision
   * of 2026-10-13): the rounds left / the rounds in the magazine (b.snap `ammo`: the exact counts, 拉特兰's extra rounds
   * and refills included) centred at `x` under the ammo bar, its top at `top`, in the bar's yellow — readable even where the
   * cells are too narrow for their cuts. Built on first use, hidden otherwise (the skill over, the prep view, a death, an
   * older snapshot without the row). Returns the height it takes (0 while hidden) so the rows under the bars move down.
   */
  _updateAmmoCount(show, x, top, s) {
    let text = this.ammoText;
    if (!show) { if (text) text.visible = false; return 0; }
    if (!text) {
      text = this.ammoText = new this.P.Text('', { fontFamily: 'Bender, Oxanium, sans-serif', fontSize: 16, fontWeight: '700', fill: COLORS.ammo, stroke: '#0b0f0e', strokeThickness: 3 });
      text.anchor.set(0.5, 0);
      this.hud.addChild(text);
    }
    const label = `${this.ammo[0]}/${this.ammo[1]}`;
    if (text.text !== label) text.text = label;
    text.scale.set(clamp(s * 0.2, 10, 16) / 16);
    text.position.set(x, top + 3);
    text.visible = true;
    return text.height + 6;
  }

  /**
   * The thin dark separators between the ammo bar's cells (see _updateHud): one at every round boundary of the `n`-round
   * magazine across the bar `x0` … `x0 + bw` at height `y`, `h` tall; none while a cell would be under AMMO_BAR.minCell px
   * (the fill keeps its exact width). Sprites are built as the magazines need them and hidden when not in use.
   */
  _updateAmmoCuts(show, ammo, x0, y, bw, h) {
    const cuts = this.ammoCuts;
    const n = show ? ammo[1] : 0;
    const step = n > 1 ? bw / n : 0;
    const want = step >= AMMO_BAR.minCell ? n - 1 : 0;
    while (cuts.length < want) cuts.push(bar(this.P, this.hud, COLORS.hpBack, 0.9));
    for (let i = 0; i < cuts.length; i++) {
      const c = cuts[i];
      c.visible = i < want;
      if (c.visible) { c.position.set(x0 + (i + 1) * step - 0.5, y); c.width = 1; c.height = h; }
    }
  }

  /**
   * [CUSTOM] (owner's reports 2026-11-03 / 2026-11-04) a 猎手's magazine (b.snap `mag`, [left, held]) as the game draws it:
   * its battle HUD plugin hunter_bullet_bar_plugin (arts/ui/[uc]battlecommon.ab) — a vertical battery at the right end of
   * the HP bar. In the game's HUD units (the HP bar 125 × 7, centred): the frame sprite_hunter_bullet 22.1 × 52.38 centred
   * (+52.9, −2.2 below the HP bar's centre); inside it the rounds, 14.73 × 45.02, drawn by its material
   * ui_battle_ally_hunter_bullet_bar: one cell per round stacked from the bottom (_UseVertical, _MaxCount / _CurCount),
   * a 0.09 gap between them (the bar's _gapFactor), the rounds left white at 0.6 alpha (_BulletColor), the spent ones at
   * the background's 0.58. The frame is the game's sprite (public/assets/ui/battle/sprite_hunter_bullet.png, extracted
   * from the client); until it loads — or without it — a plain dark frame. `cx` / `cy`: where the game's HP bar centre is —
   * the unit's feet (ours sits over the head; the game's HUD is under the feet).
   */
  _updateMagBar(show, cx, cy, s, dt = 0) {
    let r = this._magBar;
    if (!show) { if (r) r.root.visible = false; this._magFlash = null; return; }
    const P = this.P;
    if (!r) {
      const root = new P.Container();
      this.hud.addChild(root);
      const frame = new P.Sprite(white());
      frame.anchor.set(0.5); frame.tint = 0x2a2d30; frame.alpha = 0.9;
      root.addChild(frame);
      r = this._magBar = { root, frame, cells: [], official: false };
    }
    const tex = hunterBulletTexture(P);
    if (tex && !r.official) { r.frame.texture = tex; r.frame.tint = 0xffffff; r.frame.alpha = 1; r.official = true; }
    const [left, max] = this.mag;
    const n = Math.max(1, max | 0);
    const L = magBarLayout(s, n, this.ctx.renderer?.resolution || 1);
    const k = L.k;
    const x = cx + 52.9 * k, y = cy + 2.2 * k;
    r.root.visible = true;
    r.frame.position.set(x, y); r.frame.width = 22.1 * k; r.frame.height = 52.38 * k;
    const iw = 14.73 * k;
    while (r.cells.length < n) { const c = new P.Sprite(white()); c.anchor.set(0, 0); r.root.addChild(c); r.cells.push(c); }
    // (the column's bottom on a drawn pixel; cell 0 at the bottom, each cell and gap whole drawn pixels — L.cells)
    const bottom = Math.round((y + L.ih / 2) * L.dp) / L.dp;
    for (let i = 0; i < r.cells.length; i++) {
      const c = r.cells[i];
      c.visible = i < n;
      if (!c.visible) continue;
      const [top, h] = L.cells[i];
      c.position.set(x - iw / 2, bottom - top - h);
      c.width = iw; c.height = h;
      const lit = i < left;
      c.tint = lit ? 0xffffff : 0x000000;
      c.alpha = lit ? 0.6 : 0.58;
    }
    this._updateMagFlash(r, x + 0.5 * k, y - 0.1 * k, k, dt);
  }

  /**
   * [CUSTOM] (owner's request 2026-11-04) the flash the game's plugin plays on its battery as a round is added (its
   * _effectKey common_hunter_bullet_01, effects/common.ab, exported to common.json): two additive flashes, star_02
   * (1.0 × 1.2) and UI_01 (0.8 × 0.7), their size growing 0.53 → 1 and their alpha rising to 0.98 at 18 % of their 0.5 s
   * then fading out, tinted (0.76, 0.71, 0.46) at 0.297; and 15 bena_05 sparks thrown up a 25° cone, 0.5–5 units/s,
   * 0.1–0.2 in size, 0.2–1 s, alpha up to 0.58 at 24 % of their life. The prefab sits on the battery (its root −3.1,
   * −6.8 against the frame's −3.6, −6.7); its unit is the game's HUD canvas unit, which the files do not give: here
   * [ASSUMED] 35 of the HUD's px per unit (k), so the flash is about the battery's own size.
   */
  _updateMagFlash(r, x, y, k, dt) {
    const f = this._magFlash, P = this.P;
    if (!r.flash) {
      const mk = (name) => { const sp = new P.Sprite(white()); sp.anchor.set(0.5); sp.blendMode = P.BLEND_MODES.ADD; sp.visible = false; r.root.addChild(sp); sp._tex = name; return sp; };
      r.flash = [mk('star_02'), mk('UI_01')];
      r.sparks = [];
    }
    for (const sp of r.flash) { const tx = hunterFlashTexture(P, sp._tex); if (tx && sp.texture !== tx) sp.texture = tx; }
    if (!f) { for (const sp of r.flash) sp.visible = false; for (const sp of r.sparks) sp.visible = false; return; }
    f.t += dt;
    const U = 35 * k;
    const ramp = (t, pts) => { for (let i = 1; i < pts.length; i++) if (t <= pts[i][0]) { const [a, va] = pts[i - 1], [b, vb] = pts[i]; return va + (vb - va) * ((t - a) / Math.max(1e-6, b - a)); } return pts[pts.length - 1][1]; };
    const life = f.t / 0.5;
    const grow = 0.5258 + (1 - 0.5258) * Math.min(1, life);
    const defs = [[1.0, 1.2, [[0, 0], [0.1794, 0.9796], [0.4235, 0.5333], [0.9971, 0]]], [0.8, 0.7, [[0, 0.9796], [0.125, 0.9796], [0.4235, 0.5333], [0.9971, 0]]]];
    r.flash.forEach((sp, i) => {
      const [w, h, a] = defs[i];
      sp.visible = life < 1 && !!hunterFlashTexture(P, sp._tex);
      if (!sp.visible) return;
      sp.position.set(x, y); sp.width = w * U * grow; sp.height = h * U * grow;
      sp.tint = 0xc2b475; sp.alpha = Math.min(1, 0.297 * 2 * ramp(life, a));   // (an additive particle shader: ×2 tint)
    });
    if (!f.sparks) {
      f.sparks = [];
      for (let i = 0; i < 15; i++) {
        const ang = -Math.PI / 2 + (Math.random() * 2 - 1) * (25 * Math.PI / 180);
        const v = 0.5 + Math.random() * 4.5;
        f.sparks.push({ vx: Math.cos(ang) * v * 0.55, vy: Math.sin(ang) * v, life: 0.2 + Math.random() * 0.8, size: 0.1 + Math.random() * 0.1 });
      }
    }
    const stex = hunterFlashTexture(P, 'bena_05');
    while (r.sparks.length < f.sparks.length) { const sp = new P.Sprite(white()); sp.anchor.set(0.5); sp.blendMode = P.BLEND_MODES.ADD; r.root.addChild(sp); r.sparks.push(sp); }
    let alive = life < 1;
    f.sparks.forEach((p, i) => {
      const sp = r.sparks[i], q = f.t / p.life;
      sp.visible = q < 1 && !!stex;
      if (!sp.visible) return;
      alive = true;
      if (sp.texture !== stex) sp.texture = stex;
      sp.position.set(x + p.vx * f.t * U, y + p.vy * f.t * U);
      sp.width = sp.height = p.size * U;
      sp.alpha = 0.584 * ramp(q, [[0, 0], [0.2412, 1], [1, 0]]);
    });
    if (!alive) this._magFlash = null;
  }

  /**
   * 伺夜's 狼群 count (b.snap `wolves`, [left, maximum]): a row of diamonds from `x0`, its top at `top`, one per 狼影 the
   * talent allows, the first `left` of them lit. Built on the first count, hidden without one. Returns the height the row
   * takes (0 while hidden) so the element gauge row can sit below it.
   */
  _updateWolfPips(show, x0, top, s) {
    let r = this._wolfPips;
    if (!show) { if (r) r.root.visible = false; return 0; }
    const P = this.P;
    const [left, max] = this.wolves;
    if (!r) {
      r = this._wolfPips = { root: new P.Container(), back: [], lit: [] };
      this.hud.addChild(r.root);
    }
    const mk = (list, color, alpha) => {
      const d = new P.Sprite(white());
      d.anchor.set(0.5); d.rotation = Math.PI / 4; d.tint = color; d.alpha = alpha;
      r.root.addChild(d);
      list.push(d);
    };
    while (r.lit.length < max) { mk(r.back, COLORS.hpBack, 0.85); mk(r.lit, COLORS.wolf, 1); }
    const d = clamp(s * WOLF_PIPS.size, WOLF_PIPS.min, WOLF_PIPS.max);   // a diamond's diagonal
    const side = d / Math.SQRT2;
    const cy = top + WOLF_PIPS.pad + d / 2 + 1;
    for (let i = 0; i < r.lit.length; i++) {
      const on = i < max;
      const b = r.back[i], l = r.lit[i];
      b.visible = l.visible = on;
      if (!on) continue;
      const cx = x0 + d / 2 + 1 + i * (d + 2 + WOLF_PIPS.gap);
      b.position.set(cx, cy); b.width = b.height = side + 2;
      l.position.set(cx, cy); l.width = l.height = side;
      l.alpha = i < left ? 1 : WOLF_PIPS.dim;
    }
    r.root.visible = true;
    return d + 2 + WOLF_PIPS.pad;
  }

  /**
   * The stored charges of a charge skill ("可充能N次"), shown from the first charge (SP full once) and counting down as they
   * are spent: the game's own mark (arts/ui/[uc]battlecommon.ab char_skill_mark_panel/auto_skill_ready — sprite_circle
   * 36 × 36 tinted (0.251, 0.251, 0.251, 0.392), its child mark_skill_ready sprite_auto 50 × 50 tinted (1, 0.851, 0) and
   * text_skill_cnt 50 × 40 at +3, font size 26 in the same yellow), in HUD units (the HP bar 125 wide), its foot at
   * `bottom`, centred on `x`. Hidden until both sprites are in (public/assets/local/ui/battlecommon, extract.py).
   * [CUSTOM 2026-11-25] (owner: "the skill charge badge should be animated, and the number centered, and … bigger") as
   * the prefab animates it: mark_skill_ready's rotation tween 0 → 360° about Z in 10 s, linear, looping, on unscaled
   * time (CHARGE_BADGE.spin); the count in the prefab's font (Novecentowide-Normal, its Shadow (0, 0, 0, 0.5) at (1, −1))
   * with its digits' own ink centred on the mark (Unity's Text centres the line box; a browser's line box sits the digits
   * high); × CHARGE_BADGE.scale — [CUSTOM] our models stand 370 / 320 taller than the game's over the same tile.
   * [ASSUMED] its place: over the bars (the game sets the panel 154.7 units over a HUD that sits at the feet; ours sits
   * over the head); the status icons go above it.
   */
  _updateChargeBadge(show, x, bottom, s, dt = 0) {
    let r = this.chargeHud;
    const disc = show ? chargeTexture(this.P, 'sprite_circle') : null, ring = show ? chargeTexture(this.P, 'sprite_auto') : null;
    if (!show || !disc || !ring) { if (r) r.root.visible = false; return; }
    if (!r) {
      const P = this.P, root = new P.Container();
      const back = new P.Sprite(disc); back.anchor.set(0.5); back.width = back.height = CHARGE_BADGE.disc; back.tint = 0x404040; back.alpha = 0.392;
      const mark = new P.Sprite(ring); mark.anchor.set(0.5); mark.width = mark.height = CHARGE_BADGE.ring; mark.tint = 0xffd900;
      const text = new P.Text('', { fontFamily: "'Novecento Wide', Novecento, Bender, Arial, sans-serif", fontSize: CHARGE_BADGE.font, fill: '#ffd900',
        dropShadow: true, dropShadowColor: '#000000', dropShadowAlpha: 0.5, dropShadowBlur: 0, dropShadowAngle: Math.PI / 4, dropShadowDistance: Math.SQRT2 });
      // ([CUSTOM 2026-11-27] placed by its top-left and the ink's centre both ways, below — the box's middle put a "1"
      // off to one side, and the drop shadow's 1.4 px widened the box to the right)
      text.anchor.set(0, 0);
      root.addChild(back, mark, text); this.hud.addChild(root);
      r = this.chargeHud = { root, mark, text, label: '' };
      // (the font comes in with the page's CSS: once it is in, the count is drawn and measured again in it — [CUSTOM
      // 2026-11-27] with Pixi's cached metrics of the fallback font dropped, which kept the count high or low "sometimes")
      const rr = r, P2 = this.P;
      globalThis.document?.fonts?.load?.(`${CHARGE_BADGE.font}px 'Novecento Wide'`)?.then?.(() => {
        try { P2.TextMetrics?.clearMetrics?.(''); } catch { /* an older Pixi: the next measure may still use the cache */ }
        rr.text.dirty = true; rr.inkY = null;
      }, () => {});
    }
    const label = String(Math.min(99, this.charges[0] | 0));
    if (r.label !== label || r.inkY == null) {
      if (r.label !== label) { r.label = label; r.text.text = label; }
      // the digits' ink centre from the text box's top-left (false where the browser cannot measure it: the box's centre)
      try { r.text.updateText?.(true); } catch { /* measured from the style alone */ }
      const ink = inkBox(this.P, r.text, label);
      r.inkY = ink ?? false;
      const w = r.text.width, h = r.text.height;
      r.text.position.set(-(ink?.x ?? w / 2), -CHARGE_BADGE.lift - (ink?.y ?? h / 2));
    }
    if (Number.isFinite(dt) && dt > 0) r.mark.rotation = (r.mark.rotation + (Math.PI * 2 * dt) / CHARGE_BADGE.spin) % (Math.PI * 2);
    const k = chargeBadgeScale(s);
    r.root.scale.set(k);
    r.root.position.set(x, bottom - (CHARGE_BADGE.ring / 2) * k);
    r.root.visible = true;
  }

  /** Coin icon and balance/cap, read from the current snapshot rather than transient FX. */
  _updateCoins(show, x, top, s) {
    let r = this.coinHud;
    if (!show) { if (r) r.root.visible = false; return 0; }
    if (!r) {
      const P = this.P, root = new P.Container(), icon = new P.Sprite(fxAtlas().tex.coin);
      icon.width = icon.height = 16;
      const text = new P.Text('', { fontFamily: 'Bender, Oxanium, sans-serif', fontSize: 16, fontWeight: '700', fill: '#ffd04a', stroke: '#0b0f0e', strokeThickness: 3 });
      text.position.set(19, -2); root.addChild(icon, text); this.hud.addChild(root);
      r = this.coinHud = { root, text, label: '' };
    }
    const label = `${this.coins[0]}/${this.coins[1]}`;
    if (r.label !== label) { r.label = label; r.text.text = label; }
    const size = clamp(s * 0.2, 10, 16);
    r.root.scale.set(size / 16); r.root.position.set(x, top + 3); r.root.visible = true;
    // Text includes font metrics and stroke beyond its nominal 16 px size; reserve the measured row so the next
    // elemental gauge cannot overlap it (especially with a substituted browser font).
    return Math.max(16, r.root.getLocalBounds?.().height || 24) * (size / 16) + 8;
  }

  /**
   * Energy orb and stored/cap of a 秘术师, read from the current snapshot (b.snap `energy`, snapshot.js mysticView):
   * the trait stores one attack's energy whenever the attack finds no target and empties the lot into the next one, so
   * the count sits in the same row stack as the purse above, in a violet of its own — no other HUD state uses one, and
   * the orb is told apart from 琳琅诗怀雅's coin at a glance. Zero is shown: it is a count, not an absent state.
   * 设置「秘术师能量」 (PR #636 by @zasx77771) turns it on — off by default: the official HUD has no such number and shows
   * the energies as an effect on the operator (the maintainer's decision of 2026-10-15, GitHub #633).
   */
  _updateEnergy(show, x, top, s) {
    let r = this.energyHud;
    if (!show) { if (r) r.root.visible = false; return 0; }
    if (!r) {
      const P = this.P, root = new P.Container(), icon = new P.Sprite(fxAtlas().tex.orb);
      icon.width = icon.height = 16;
      icon.tint = COLORS.energy;
      const text = new P.Text('', { fontFamily: 'Bender, Oxanium, sans-serif', fontSize: 16, fontWeight: '700', fill: '#b07dff', stroke: '#0b0f0e', strokeThickness: 3 });
      text.position.set(19, -2); root.addChild(icon, text); this.hud.addChild(root);
      r = this.energyHud = { root, text, label: '' };
    }
    const label = `${this.energy[0]}/${this.energy[1]}`;
    if (r.label !== label) { r.label = label; r.text.text = label; }
    const size = clamp(s * 0.2, 10, 16);
    r.root.scale.set(size / 16); r.root.position.set(x, top + 3); r.root.visible = true;
    // Text includes font metrics and stroke beyond its nominal 16 px size; reserve the measured row so the next
    // elemental gauge cannot overlap it (especially with a substituted browser font).
    return Math.max(16, r.root.getLocalBounds?.().height || 24) * (size / 16) + 8;
  }

  /**
   * [CUSTOM] (owner's report 2026-11-14: 荒芜拉普兰德's S3 swirl stayed opaque while 叙拉古's 隐匿 faded her) the alpha of the
   * official effects this unit holds (render/ofx player.js, a following instance): faded with the model under 隐匿.
   * [ASSUMED] the game fades them as well (no prefab component of hers names it; the owner's report).
   */
  get fxAlpha() { return this.flags & UF.STEALTH ? STEALTH_ALPHA : 1; }

  /** True while the shown gauge is in its 爆发冷却 (b.snap `elem` carries the cooldown's end and length). */
  elementCooling() {
    return !!this.el && this.elDur > 0 && this.elUntil > 0;
  }

  /**
   * The share of the element bar drawn (0..1): the remaining 元素值 (1 − fill), or during a 爆发冷却 the part of the
   * cooldown already run (the bar refills to full, PRTS 元素 "元素条显示缓慢恢复至上限"). 0 without a gauge.
   */
  elementLeft() {
    if (!this.el) return 0;
    if (this.elementCooling()) return clamp(1 - (this.elUntil - this.gameT) / this.elDur, 0, 1);
    return clamp(1 - this.elFill, 0, 1);
  }

  /**
   * [CUSTOM] (owner's request 2026-11-14) the game's EP meter (EP_RING), centred `EP_RING.*.y` HUD units above the game's
   * HP bar centre (cx, cy — the feet; `k` px per HUD unit). The fills are radial from the top, clockwise, showing
   * `elementLeft()`; the back fill (the operator's at alpha 0.3) trails a drop. A new element hit on an operator plays its
   * ep_hit_spread in the element's colour; an enemy's 爆发 its ep_break_spread + ep_break_hint. During a 爆发冷却 the disc
   * takes epBreakColor [ASSUMED: what the field colours]. Hidden until every sprite has loaded (no stand-in look).
   */
  _updateElementBar(show, cx, cy, k, dt = 0) {
    let r = this._elBar;
    if (!show) { if (r) r.root.visible = false; return; }
    const P = this.P, side = this.isEnemy ? EP_RING.enemy : EP_RING.char;
    const idx = EP_INDEX[this.el] ?? 2;
    const iconName = side.icons ? side.icons[idx] : null;
    const texOf = (name) => (name ? epTexture(P, name) : null);
    let ready = true;
    for (const L of side.layers) if (L[1] && !texOf(L[1])) ready = false;
    if (iconName && !texOf(iconName)) ready = false;
    if (!r) {
      const root = new P.Container();
      const parts = {};
      for (const L of side.layers) {
        const sp = new P.Sprite(P.Texture.EMPTY);
        sp.anchor.set(0.5);
        sp.alpha = L[4] ?? 1;
        if (L[6] != null) sp.tint = L[6];
        root.addChild(sp);
        if (L[5] === 'radial') { const m = new P.Graphics(); root.addChild(m); sp.mask = m; sp._mask = m; sp._k = -1; }
        parts[L[0]] = sp;
      }
      r = this._elBar = { root, parts, side, ghost: 1, last: null, spread: 0, cool: false };
      this.hud.addChild(root);
    }
    if (!ready) { r.root.visible = false; return; }
    // [CUSTOM 2026-11-25] (owner: "also scale the element damage circle") the ring grows by our models' measured enlargement
    // over the game's (style.js MODEL_VS_GAME, 370 / 320) about its own centre, which keeps the prefab's place
    const sc = k * EP_RING.scale * MODEL_VS_GAME;
    const x = cx, y = cy - side.y * k;
    const left = this.elementLeft(), cooling = this.elementCooling();
    // a new hit (operator: the 元素值 left dropped) / the burst (enemy: its 爆发冷却 began) → the spread
    if (!this.isEnemy) { if (r.last != null && !cooling && left < r.last - 1e-4) r.spread = EP_RING.spread; }
    else if (cooling && !r.cool) r.spread = EP_RING.spread;
    r.cool = cooling;
    r.last = left;
    if (left >= r.ghost || cooling) r.ghost = left; else r.ghost = Math.max(left, r.ghost - EP_RING.ghost * dt);
    r.spread = Math.max(0, r.spread - dt);
    const sp = r.spread > 0 ? 1 - r.spread / EP_RING.spread : 1;   // 0 → 1 over the spread
    const col = side.color[idx], brk = side.brk[idx];
    for (const L of side.layers) {
      const part = r.parts[L[0]];
      const name = L[0] === 'icon' ? iconName : L[1];
      part.texture = texOf(name);
      const w = L[0] === 'icon' ? part.texture.width : L[2], h = L[0] === 'icon' ? part.texture.height : L[3];
      part.position.set(x, y);
      part.width = w * sc; part.height = h * sc;
      if (L[0] === 'color') {
        part.tint = rgbHex(cooling ? brk : col);
        part.alpha = cooling ? brk[3] : 1;
      }
      // [CUSTOM] (owner's report 2026-11-16) UIHudUnitEpSlider.UpdatePlugin (GameAssembly.dll RVA 0xD76BE0) sets the
      // slider fill's alpha to 0.5 during the 爆发冷却 (isInEpBreakRecovery), 1 otherwise — on the enemy's meter here
      if (L[0] === 'fill' && this.isEnemy) part.alpha = cooling ? 0.5 : (L[4] ?? 1);
      if (L[0] === 'hit' || L[0] === 'hint') {
        part.visible = r.spread > 0;
        if (L[0] === 'hit') { part.width = w * sc * sp; part.height = h * sc * sp; }
        part.alpha = 1 - sp;
        if (L[0] === 'hit') part.tint = rgbHex(col);
      }
      if (L[5] === 'radial') {
        const v = L[0] === 'ghost' ? r.ghost : left;
        part.visible = v > 0;
        const m = part._mask, R = Math.max(w, h) * sc;
        const key = v.toFixed(3) + '|' + x.toFixed(1) + '|' + y.toFixed(1) + '|' + R.toFixed(2);
        if (part._key !== key) {
          part._key = key;
          m.clear();
          if (v > 0) {
            m.beginFill(0xffffff, 1);
            if (v >= 0.9995) m.drawCircle(x, y, R);
            else { const a0 = -Math.PI / 2; m.moveTo(x, y); m.arc(x, y, R, a0, a0 + v * Math.PI * 2); m.lineTo(x, y); }
            m.endFill();
          }
        }
      }
    }
    r.root.visible = true;
  }

  /**
   * Redeploy ring above a knocked-down operator (see header), centred on (cx, cy): a mint arc filling as its respawn
   * timer runs with the seconds left; a full pulsing amber ring with "DP" / red ring with "!" once it only waits.
   */
  _updateDownRing(show, cx, cy, s, t) {
    let r = this._downRing;
    if (!show) { if (r) r.root.visible = false; return; }
    const tex = hudRings();
    if (!r) {
      const P = this.P;
      const root = new P.Container();
      const mk = (tx) => { const sp = new P.Sprite(tx); sp.anchor.set(0.5); root.addChild(sp); return sp; };
      const disc = mk(tex.downDisc), track = mk(tex.track), arc = mk(tex.arcs[0]);
      const text = mk(P.Texture.EMPTY);
      r = this._downRing = { root, disc, track, arc, text, label: null, res: 0 };
      this.hud.addChild(root);
    }
    const dn = this.down;
    const counting = dn.state === DOWN_STATE.COUNTING;
    const left = Math.max(0, dn.until - this.gameT);
    r.arc.texture = ringArc(counting ? (dn.total > 0 ? clamp(1 - left / dn.total, 0, 1) : 1) : 1);
    const color = DOWN_LOOK.ring[dn.state] ?? DOWN_LOOK.ring[DOWN_STATE.COUNTING];
    r.arc.tint = color;
    const label = counting ? String(Math.ceil(left - 1e-6)) : dn.state === DOWN_STATE.WAIT_DP ? 'DP' : '!';
    const res = this.ctx.renderer?.resolution || 1;
    if (r.label !== label || r.res !== res) {
      r.label = label;
      r.res = res;
      r.text.texture = downLabel(label, counting ? '#ffffff' : '#' + color.toString(16).padStart(6, '0'), res);
    }
    const d = clamp(s * DOWN_LOOK.size, 22, 52);
    const k = d / tex.size;
    r.disc.scale.set(k); r.track.scale.set(k); r.arc.scale.set(k);
    r.text.scale.set((d * (label.length > 2 ? 0.34 : 0.44)) / 32);
    r.root.position.set(cx, cy);
    r.root.alpha = counting ? 1 : 0.72 + 0.28 * Math.sin(t * 5);
    r.root.visible = true;
  }

  // ---- impostor mode (crowded fields, clipped skeletons): the skeleton is rendered into a slot of the shared
  // impostor atlas (render/impostor.js) every `interval` frames (staggered per unit; every frame for clipped
  // skeletons, whose stencil masks must stay out of the main pass) and shown as one sprite. Without a free atlas
  // slot the unit keeps a private RenderTexture (same visuals, one extra framebuffer switch).
  // The slot is sized from the unit's box (GitHub #542, `impostorBox`): every clip it can play, as measured once per
  // skeleton (spine.js clipBounds) — no pose it plays is cut, and the atlas clips every slot to itself. A clip too large
  // for the box (`over`) is drawn directly while it plays; the slot stays the unit's (_impBypass).

  /** The impostor box ({ x0, y0, w, h, over } in skeleton units), null while the model's clips are still measured. */
  _impBox() {
    if (this._box) return this._box;
    const a = this.actor;
    const names = this._clipNames();
    const rects = typeof a.clipBounds === 'function' ? a.clipBounds([...names.keys()]) : false;
    if (rects === null) return null;
    let box = null;
    const unmeasured = new Set();   // clips whose sampling threw (false): drawn directly while they play
    if (rects) {
      const idle = this._idleClip();
      const rect = (name) => (rects.has(name) ? rects.get(name) : null);
      const rest = [];
      for (const [name, once] of names) {
        if (rect(name) === false) unmeasured.add(name);
        if (name !== idle) rest.push([name, rect(name), once]);
      }
      box = impostorBox(idle && rect(idle) !== false ? rect(idle) : null, rest);
      if (box && idle && unmeasured.has(idle)) box.over.add(idle);
    }
    this._box = box || this._legacyBox(unmeasured);
    return this._box;
  }

  /**
   * The idle clip of the model's own roles (the impostor box's core), as SpineActor picks it: the role's, else 'Idle',
   * else the skeleton's first clip; null for a skeleton without clips.
   */
  _idleClip() {
    const a = this.actor, idle = a.entry && a.entry.anims ? a.entry.anims.idle : null;
    if (a.has(idle)) return idle;
    if (a.has('Idle')) return 'Idle';
    const first = a.names && a.names.values().next().value;
    return typeof first === 'string' ? first : null;
  }

  /**
   * The clips this view's model can play that its skeleton has (`playedClips` of its entry and FORMS, the actor's
   * fallbacks — its idle clip, 'Die' — included), name → one-off; a pen figure (lod idle) plays its idle clip only.
   */
  _clipNames() {
    const a = this.actor;
    if (this._clipsOf === a) return this._clips;
    const anims = (a.entry && a.entry.anims) || {};
    const idle = this._idleClip();
    const out = new Map();
    if (idle) out.set(idle, false);
    if (!this.lodIdle) {
      for (const [name, once] of playedClips(anims, FORMS[this.info.spine || this.info.defId] || null)) {
        if (a.has(name)) out.set(name, out.has(name) ? out.get(name) && once : once);
      }
      if (!anims.die && a.has('Die')) out.set('Die', false);
    }
    this._clipsOf = a;
    this._clips = out;
    return out;
  }

  /**
   * The box sized from the pose drawn now, for a runtime whose clips cannot be measured (the pre-#542 rule); `over` =
   * clips that could not be measured (drawn directly while they play).
   */
  _legacyBox(over = NO_CLIPS) {
    let b = null;
    try { b = poseBounds(this.actor.spine) || this.actor.spine.getLocalBounds(); } catch { b = null; }
    let x0 = -220, y0 = -420, x1 = 220, y1 = 40;
    if (b && Number.isFinite(b.width) && b.width > 10 && b.height > 10) {
      const padX = Math.max(60, b.width * 0.3), padY = Math.max(50, b.height * 0.22);
      x0 = Math.min(b.x - padX, -140); x1 = Math.max(b.x + b.width + padX, 140);
      y0 = Math.min(b.y - padY, -260); y1 = Math.max(b.y + b.height + padY * 0.4, 30);
    }
    return { x0, y0, w: x1 - x0, h: y1 - y0, over: over && over.size ? over : NO_CLIPS };
  }

  /** Is a clip outside the box (`over`) on screen — the track's clip or one it is still mixing out of? */
  _impOver() {
    const over = this._box && this._box.over;
    if (!over || !over.size) return false;
    const tracks = this.actor.spine && this.actor.spine.state ? this.actor.spine.state.tracks : null;
    for (let e = tracks && tracks[0], d = 0; e && d < 4; e = e.mixingFrom, d++) if (e.animation && over.has(e.animation.name)) return true;
    return false;
  }

  /**
   * Draw the skeleton directly while a clip too large for the box plays (`on`), back to the impostor after it: the
   * skeleton leaves the atlas' parking lot for the body and the impostor sprite hides; the slot stays allocated, and is
   * redrawn on the way back.
   */
  _impBypass(on) {
    const imp = this.imp, sp = this.actor.spine, atlas = this.ctx.impostors || null;
    if (!imp || !!imp.bypass === on) return;
    imp.bypass = on;
    if (on) {
      if (atlas) atlas.unpark(sp);
      sp.visible = true;
      sp.position.set(0, 0);
      this.body.addChild(sp);
      imp.sprite.visible = false;
    } else {
      if (sp.parent === this.body) this.body.removeChild(sp);
      if (atlas) atlas.park(sp);
      imp.sprite.visible = true;
      imp.dirty = true;
      imp.acc = 0;
    }
  }

  /** [CUSTOM] SUBMERGE: drop the model, cut it at its old feet line, tint it; the bars and marks stay. */
  _submerge(cam, dt, s) {
    const to = this.waterTarget || 0;
    let w = this.water || 0;
    if (w !== to) w = Math.abs(to - w) < 1e-3 ? to : w + (to - w) * Math.min(1, dt * 12);
    this.water = w;
    const P = this.P;
    if (w <= 0) {
      if (this._waterOn) {
        this._waterOn = false;
        this.body.position.y = 0;
        this.body.mask = null;
        this.body.filters = null;
        if (this._waterMask) this._waterMask.visible = false;
      }
      return;
    }
    const z = this.z + this.hover + this.lift;
    this.body.position.y = cam.project(this.x + (this.hoverX || 0), this.y + (this.hoverY || 0), z - SUBMERGE.sink * w, SUB_P).y - this.screen.y;
    if (!this._waterMask) {
      this._waterMask = new P.Graphics();
      this.root.addChild(this._waterMask);
    }
    // the cut: the pool's front rim (the near edge of the deep-water run in this column, at the ground) hides what sank
    // below it — inside the pool the whole sunk body shows through the water (owner's report: the lower half was cut
    // at the unit's own feet line)
    const col = Math.round(this.x), row = Math.round(this.y), dw = this.ctx.deepWaterAt;
    let lo = row, hi = row;
    if (dw) { while (lo > row - 30 && dw(lo - 1, col)) lo--; while (hi < row + 30 && dw(hi + 1, col)) hi++; }
    const gz = this.z;
    const a = cam.project(this.x, lo - 0.5, gz, SUB_P).y, bEdge = cam.project(this.x, hi + 0.5, gz, SUB_P).y;
    const cut = Math.max(a, bEdge) - this.screen.y;
    const g = this._waterMask;
    g.visible = true;
    g.clear(); g.beginFill(0xffffff, 1); g.drawRect(-s * 4, -s * 8, s * 8, s * 8 + Math.max(0, cut)); g.endFill();
    this.body.mask = g;
    const CM = P.ColorMatrixFilter || P.filters?.ColorMatrixFilter;
    if (CM) {
      if (!this._waterFilter) {
        this._waterFilter = new CM();
        // [CUSTOM] (owner's report 2026-11-05: units in deep water looked blurry) Pixi renders a filtered container into
        // a texture at the FILTER's resolution — 1 by default (Filter.defaultResolution) — and scales it up, so on a
        // high-density screen the tinted body was drawn at a fraction of its pixels. A falsy resolution takes the
        // renderer's own (FilterSystem.push: `filters[0].resolution || renderer.resolution`). The official water
        // shader only tints (lerp to spineTintColor), no blur.
        this._waterFilter.resolution = 0;
      }
      this._waterFilter.matrix = submergeMatrix(SUBMERGE.tintK * w);
      if (this.body.filters?.[0] !== this._waterFilter) this.body.filters = [this._waterFilter];
    }
    this._waterOn = true;
  }

  /**
   * Draw the skeleton itself this frame (no impostor, or bypassing it): posed by `animDt` unless `held` / `posed`.
   * [CUSTOM 2026-11-23] (owner: "make 3 a toggle setting") 设置「画面预设」 角色动作 (ctx.settings.gfx.poses, public/js/graphics.js):
   * 'half' — the pose is worked out every other frame with the time of both — half the units one frame, the other half the
   * next (HALF_PHASE), so the work is spread evenly —; the frame between draws the same pose, while the unit's place, scale
   * and tint, the camera and the bars move every frame. 'fast' does so only while the field draws more than 100 frames a
   * second (the old 半速角色动作 switch); 'full' poses every frame.
   */
  _drawDirect(sc, flip, tint, animDt, held, posed = false, halfPose = false) {
    const sp = this.actor.spine;
    sp.alpha = this.swapT;
    sp.scale.set(sc * flip, sc * this.modelKY);
    if (!posed) {
      if (held) this.actor.clock += animDt;
      else if (halfPose || this.ctx.settings?.gfx?.poses === 'half' || this.ctx.settings?.gfx?.poses === 'fast') {
        if (this._halfPhase == null) { this._halfPhase = HALF_PHASE.next; HALF_PHASE.next ^= 1; }
        this._halfAcc = (this._halfAcc || 0) + animDt;
        const frame = this.ctx.frameNo ? this.ctx.frameNo() : 0;
        // (only above 100 frames a second — 144 Hz poses at 72, 120 at 60 —; a slower frame poses every time, so the poses
        // never drop under 60 a second [ASSUMED] the 100)
        const every = !halfPose && this.ctx.settings?.gfx?.poses === 'fast' && animDt >= 0.01;   // ('fast' only)
        if (every || ((frame + this._halfPhase) & 1) === 0) { this.actor.update(this._halfAcc); this._halfAcc = 0; }
      } else {
        if (this._halfAcc) { animDt += this._halfAcc; this._halfAcc = 0; }
        this.actor.update(animDt);
      }
    }
    if (this._tint !== tint) { this._tint = tint; sp.tint = tint; }
  }

  _updateImpostor(sc, flip, tint, animDt, interval, held = false) {
    const P = this.P;
    const atlas = this.ctx.impostors || null;
    if (!this.imp) {
      const sprite = new P.Sprite(P.Texture.EMPTY);
      if (this.actor.spine.parent) this.actor.spine.parent.removeChild(this.actor.spine);
      if (atlas) atlas.park(this.actor.spine);
      this.body.addChild(sprite);
      this.imp = { sprite, slot: null, rt: null, sc: 0, acc: 0, phase: (Math.random() * 64) | 0, dirty: true, last: 0, bypass: false };
    }
    const imp = this.imp;
    // a clip too large for the box plays: drawn directly until it is over (then redrawn into the slot)
    if (this._impOver()) {
      this._impBypass(true);
      this._drawDirect(sc, flip, tint, animDt, held);
      return;
    }
    if (imp.bypass) this._impBypass(false);
    imp.acc += animDt;
    const frame = this.ctx.frameNo ? this.ctx.frameNo() : 0;
    // the view's slot in this frame's update order (app.js impostorSlot) spreads the refreshes evenly over the interval;
    // a context without slots keeps the random phase. A unit whose slot keeps moving with the frame (the units before it
    // culled on and off in step) is still refreshed after 2 intervals at the latest.
    const turn = this.ctx.impostorSlot ? this.ctx.impostorSlot() : imp.phase;
    const rescale = Math.abs(sc - imp.sc) > imp.sc * 0.12;
    // a held pose (SpineActor.poseHeld) keeps the image its slot already shows; only its clock moves on
    const still = held && !imp.dirty && !rescale;
    if (still) { this.actor.clock += imp.acc; imp.acc = 0; }
    const due = !still && (imp.dirty || interval <= 1 || (frame + turn) % interval === 0 || frame - imp.last >= 2 * interval || rescale);
    if (due) {
      this.actor.update(imp.acc);
      imp.acc = 0;
      imp.dirty = false;
      imp.last = frame;
      // the update reached a clip too large for the box (a queued clip began): this frame already draws it directly
      if (this._impOver()) {
        this._impBypass(true);
        this._drawDirect(sc, flip, tint, 0, held, true);
        return;
      }
      this._renderImpostor(sc, atlas);
    }
    const k = imp.sc > 0 ? sc / imp.sc : 1;
    imp.sprite.scale.set(k * flip, k);
    imp.sprite.alpha = this.swapT;
    imp.sprite.tint = tint;
    this._snapImpostor(k, flip);
  }

  /**
   * [CUSTOM] (owner's report 2026-11-05: some operators looked blurrier than others — the ones drawn through the impostor
   * atlas, every model with clipping masks, e.g. 黑键 / 荒芜拉普兰德, and every unit on a crowded field) the impostor is a
   * picture of the model already rasterised at its screen size; drawn again at a fraction of a pixel it is resampled
   * (bilinear: up to half a pixel of smear on every edge). Its texels are put on the screen's device-pixel grid — the
   * sprite shifted by under half a device pixel — so it is copied 1:1 and stays as sharp as a model drawn directly.
   * (Assumes the world / units layers carry no transform of their own: app.js sets none.)
   */
  _snapImpostor(k, flip) {
    const imp = this.imp, sp = imp && imp.sprite;
    if (!sp || !(imp.res > 0) || Math.abs(k - 1) > 1e-3) { if (sp) sp.position.set(0, 0); return; }
    const r = imp.res;
    const gx = this.root.position.x + this.body.position.x, gy = this.root.position.y + this.body.position.y;
    // [CUSTOM 2026-11-27] (owner: "the faint line … moves with an enemy unit") the texel grid's origin is the atlas page's,
    // not the frame's: at a fractional atlas resolution (DPR × 渲染分辨率, e.g. 1.97) a frame starting at x CSS px starts
    // inside a texel, so `fx` / `fy` (how far past the texel edge before it, CSS px — impostor.js slot phx / phy; 0 for a
    // private target) are added: the texels land on device pixels instead of up to a pixel off (every pixel resampled,
    // the edge one reaching past the frame — render/impostor.js GUTTER)
    const ex = (gx - flip * (imp.ox + (imp.fx || 0))) * r, ey = (gy - imp.oy - (imp.fy || 0)) * r;   // a texel edge, device px
    sp.position.set((Math.round(ex) - ex) / r, (Math.round(ey) - ey) / r);
  }

  _renderImpostor(sc, atlas) {
    const P = this.P, R = this.ctx.renderer, imp = this.imp;
    const yK = this.modelKY; // the vertical stretch is baked into the impostor (the flip is the sprite's)
    const box = this._impBox();
    const w = Math.max(8, Math.ceil(box.w * sc)), h = Math.max(8, Math.ceil(box.h * sc * yK));
    const sp = this.actor.spine;
    sp.alpha = 1;
    if (this._tint !== 0xffffff) { this._tint = 0xffffff; sp.tint = 0xffffff; }
    const ox = -box.x0 * sc, oy = -box.y0 * sc * yK;
    if (atlas) {
      let slot = imp.slot;
      const clip = !!(this.actor.clipped && this.actor.clipOn);
      if (!slot || w > slot.w || h > slot.h || w < slot.w * 0.6 || h < slot.h * 0.6 || slot.clip !== clip) {
        if (slot) atlas.free(slot);
        // ([CUSTOM 2026-11-28] a refused slot is asked for again after IMP_RETRY_MS, not every frame — 111 790 refusals in
        // the owner's round-12 fight; the private target below draws the unit meanwhile)
        const now = performance.now();
        slot = imp.slot = !imp.refusedAt || now - imp.refusedAt > IMP_RETRY_MS ? atlas.alloc(w, h, { clip }) : null;
        imp.refusedAt = slot ? 0 : imp.refusedAt && now - imp.refusedAt <= IMP_RETRY_MS ? imp.refusedAt : now;
        if (slot && imp.rt) { imp.rt.destroy(true); imp.rt = null; }
      }
      if (slot) {
        atlas.draw(slot, sp, { a: sc, d: sc * yK, tx: ox, ty: oy });
        if (imp.sprite.texture !== slot.tex) imp.sprite.texture = slot.tex;
        imp.sprite.anchor.set(ox / slot.w, oy / slot.h);
        imp.sc = sc; imp.ox = ox; imp.oy = oy; imp.res = atlas.res;
        imp.fx = slot.phx || 0; imp.fy = slot.phy || 0;   // [CUSTOM 2026-11-27] the frame's offset from the texel grid (_snapImpostor)
        return;
      }
    }
    // private render target (no atlas / atlas full)
    let rt = imp.rt;
    if (!rt || w > rt.width || h > rt.height || w < rt.width * 0.6 || h < rt.height * 0.6) {
      if (rt) rt.destroy(true);
      rt = imp.rt = P.RenderTexture.create({ width: Math.ceil(w / 8) * 8, height: Math.ceil(h / 8) * 8, resolution: R.resolution });
      imp.sprite.texture = rt;
    }
    const parent = sp.parent;
    sp.position.set(0, 0);
    sp.scale.set(1, 1);
    sp.visible = true;
    const m = this._m || (this._m = new P.Matrix());
    m.set(sc, 0, 0, sc * yK, ox, oy);
    try { R.render(sp, { renderTexture: rt, clear: true, transform: m }); } catch { /* lost context etc. */ }
    if (parent === atlas?.parked) sp.visible = false;
    imp.sprite.anchor.set(ox / rt.width, oy / rt.height);
    imp.sc = sc; imp.ox = ox; imp.oy = oy; imp.res = R.resolution;
    imp.fx = 0; imp.fy = 0;   // [CUSTOM 2026-11-27] (_snapImpostor) a private target's frame starts at its origin
  }

  _leaveImpostor() {
    const imp = this.imp;
    this.imp = null;
    if (!imp) return;
    const atlas = this.ctx.impostors || null;
    if (imp.slot && atlas) atlas.free(imp.slot);
    imp.sprite.destroy();
    if (imp.rt) imp.rt.destroy(true);
    if (this.actor && this.actor.spine) {
      if (atlas) atlas.unpark(this.actor.spine);
      this.actor.spine.visible = true;
      this.actor.spine.position.set(0, 0);
      this.body.addChild(this.actor.spine);
    }
  }

  _iconKeys() {
    const out = ICON_TMP;
    out.length = 0;
    const f = this.flags;
    // (the game's own mark of the state drawn — ofx/battle.js status(), view.ofxIcons: no icon of ours for it)
    const shown = this.ofxIcons;
    const push = (k) => { if (k && !out.includes(k) && out.length < 4 && !(shown && shown.has(k))) out.push(k); };
    if (f & UF.FROZEN) push('freeze');
    else if (f & UF.STUNNED) push('stun');
    if (f & UF.SLEEP) push('sleep');
    if (f & UF.COLD && !(f & UF.FROZEN)) push('cold');
    if (f & UF.INVULN) push('invuln');
    if (f & UF.STEALTH) push('stealth');
    for (const k of this.statuses) {
      if (out.length >= 4) break;
      if (k === 'skill') continue;
      // a burst's lock ('burnBurst', 'neuralBurst' … — the 爆发冷却) is shown by the element gauge row under the bars
      // (b.snap `elem`); only a feed without gauges (an older recording) shows it as a status
      if (this.el && k.endsWith('Burst')) continue;
      if (statusIconSuppressed(k, this.statuses)) continue; // 折射 while silenced
      const icon = statusIconKey(k);
      // flag-driven states are authoritative (a stale 'stun' status must not outlive the flag)
      if (!icon || icon === 'stun' || icon === 'freeze' || icon === 'sleep' || icon === 'stealth' || icon === 'invuln') continue;
      if (icon === 'cold' && (f & UF.FROZEN)) continue;
      push(icon);
    }
    return out;
  }

  /** Canvas-space bounds (CSS px) of the body: 0.7 tile wide, from its head (UNIT.headroom; enemies: their model) down
   * to just below the feet — tooltips and overlays (view.pieceScreenRect), not picking (render/pick.js is by tile). */
  bounds() {
    const s = this.screen.s || 1;
    const h = (this._headTiles || UNIT.headroom) * s;
    const w = s * 0.7;
    return { x: this.screen.x - w / 2, y: this.screen.y - h, width: w, height: h + s * 0.1 };
  }

  setHover(on) { this.hovered = !!on; }

  /**
   * [CUSTOM 2026-11-27] (owner: "I remember enemy tap hitbox is a little bit bigger than their drawings? … Decrease to 1x")
   * the on-screen box (canvas CSS px { x0, y0, x1, y1 }) of the model as drawn this frame — an enemy's tap area
   * (render/pick.js). A Spine model: the box of its current pose (SpineActor.poseRect: every slot drawn, the same measure
   * as the impostor's clip bounds) through the transform it is drawn with — origin at the root + body position (its feet,
   * lifted / sunk), `s · UNIT.modelScale · modelK` px per skeleton unit, mirrored by its facing, `modelKY` taller —, the
   * same for a model drawn directly or through its impostor (whose slot carries padding, so its sprite's bounds are not
   * used). No model yet: the fallback picture's bounds. Null when nothing is drawn (not placed, hidden, culled).
   * Worked out once per frame (ctx.frameNo), so hover tests cost one pose walk per enemy.
   * [CUSTOM 2026-12-01] (owner: "Why does hitboxes fallback to cpu" — then "a bit looser is the downside, with the 2b gain,
   * that's okay") `loose`: from the boxes of the clips it plays (SpineActor.looseRect: no pose walk), marked `loose: true`
   * — the occlusion mask's (_occlude) and the hover's first look (render/app/pick.js); the pose's own box when those are
   * not measured yet.
   */
  drawnBox(loose = false) {
    if (this.destroyed || !this.placed || this.culled || !this.root || this.root.destroyed || !this.root.visible) return null;
    const frame = this.ctx?.frameNo ? this.ctx.frameNo() : null;
    if (loose) {
      if (frame != null && this._dblFrame === frame) return this._dblBox;
      const a = this.actor;
      const r = a && this.spineReady && a.spine && this._modelS > 0 && typeof a.looseRect === 'function' ? a.looseRect() : null;
      const box = r ? this._screenBox(r) : this.drawnBox();
      if (box && r) box.loose = true;
      if (frame != null) { this._dblFrame = frame; this._dblBox = box; }
      return box;
    }
    if (frame != null && this._dbFrame === frame) return this._dbBox;
    let box = null;
    const a = this.actor, s = this._modelS;
    if (a && this.spineReady && a.spine && s > 0 && typeof a.poseRect === 'function') {
      const r = a.poseRect();
      if (r) box = this._screenBox(r);
    }
    if (!box && this.fallback && !this.fallback.destroyed && this.fallback.visible && this.fallback.texture !== this.P?.Texture?.EMPTY) {
      try {
        const b = this.fallback.getBounds();
        if (b && b.width > 0 && b.height > 0) box = { x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height };
      } catch { box = null; }
    }
    if (box && ![box.x0, box.x1, box.y0, box.y1].every(Number.isFinite)) box = null;
    if (frame != null) { this._dbFrame = frame; this._dbBox = box; }
    return box;
  }

  /** A skeleton-space rect [x0, y0, x1, y1] of the model on screen (drawnBox), or null. */
  _screenBox(r) {
    const s = this._modelS;
    const ox = this.root.position.x + (this.body?.position?.x || 0), oy = this.root.position.y + (this.body?.position?.y || 0);
    const sc = s * UNIT.modelScale * this.modelK, flip = this._flipNow || 1, ky = sc * (this.modelKY || 1);
    const xa = ox + flip * sc * r[0], xb = ox + flip * sc * r[2];
    const box = { x0: Math.min(xa, xb), x1: Math.max(xa, xb), y0: oy + ky * r[1], y1: oy + ky * r[3] };
    return [box.x0, box.x1, box.y0, box.y1].every(Number.isFinite) ? box : null;
  }

  /**
   * [CUSTOM 2026-11-23] Whether canvas point (x, y) is on the drawn model: the body container — the Spine model, its crowd
   * impostor or the avatar fallback; not the shadow, the HUD, the golden aura or any effect, which live elsewhere — opaque
   * there (drawnAlphaAt ≥ MODEL_HIT_ALPHA). Its screen bounds first, so most units cost no read.
   */
  hitModel(x, y) {
    const b = this.body, R = this.ctx?.renderer;
    if (!b || b.destroyed || !R || this.destroyed || !this.root?.worldVisible || !(b.worldAlpha > 0.05)) return false;
    let bb = null;
    try { bb = b.getBounds(true); } catch { return false; }
    if (!bb || !(x >= bb.x && x <= bb.x + bb.width && y >= bb.y && y <= bb.y + bb.height)) return false;
    return drawnAlphaAt(this.P, R, b, x, y) >= MODEL_HIT_ALPHA;
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.moteRing) { this.moteRing.destroy(); this.moteRing = null; }
    this._dropActor();
    this.shadow.destroy();
    this.blockIcon.destroy();
    if (this.facingArrow) this.facingArrow.destroy();
    this.hud.destroy({ children: true });
    this.root.destroy({ children: true });
    if (this._occMask) { this._occMask.destroy(); this._occMask = null; }   // [CUSTOM 2026-11-27] (_occlude)
  }
}

const SH_P = { x: 0, y: 0, s: 0, depth: 0 };
const FA_P = { x: 0, y: 0, s: 0, depth: 0 };
const FA_C = { x: 0, y: 0, s: 0, depth: 0 };
const LG_P = { x: 0, y: 0, s: 0, depth: 0 };
const SUB_P = { x: 0, y: 0, s: 0, depth: 0 };
const MZ_P = { x: 0, y: 0, s: 0, depth: 0 };   // [CUSTOM] muzzlePoint
const HUD_P = { x: 0, y: 0, s: 0, depth: 0 };
const ICON_TMP = [];
const PZ_P = { x: 0, y: 0, s: 0, depth: 0 };

/**
 * Unit-layer zIndex of a unit / piece whose feet are at (x, y): farther rows first (so raised block rows, keyed by
 * tiles.rowDepthKey, hide units behind them); lifted (dragged) pieces on top; ties broken by column.
 */
export function unitDepthKey(cam, x, y, lift = 0) {
  // +40 (< one row of depth at the official 30° pitch, 100·sin 30° = 50): a lifted piece never ties with the unit one
  // row in front of it (a tie flickers with the column tie-break)
  return -cam.depthOf(x, y, 0) * 100 + (lift > 0 ? 40 : 0) + x * 0.001;
}

/** [CUSTOM 2026-11-27] Two tints multiplied channel by channel (a colour modifier over the model's own tint). */
export function mulTint(a, b) {
  const ch = (s) => Math.round((((a >> s) & 255) * ((b >> s) & 255)) / 255);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

function mixTint(a, b, k) {
  const t = clamp(k, 0, 1);
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return ((ar + (br - ar) * t) << 16) | ((ag + (bg - ag) * t) << 8) | ((ab + (bb - ab) * t) | 0);
}

/** Attack interval from data (bat × 100 / aspd), game seconds. */
function defaultInterval(ctx, info) {
  try {
    const rec = ctx.lookupDef ? ctx.lookupDef(info) : null;
    const st = rec?.stats;
    if (st && st.bat > 0) return clamp((st.bat * 100) / (st.aspd > 0 ? st.aspd : 100), 0.2, 6);
  } catch { /* ignore */ }
  return 1.2;
}

// =============================================================================================================

/**
 * Hand item: icon plate floating above its slot. While dragged (`lift` > 0) the plate is centred on its ground point —
 * the pointer (render/app.js moveDragVisual); it drops on (and equips the unit on) the tile under the pointer.
 */
export class ItemView {
  constructor(ctx, info) {
    const P = ctx.P;
    this.ctx = ctx; this.P = P;
    this.info = { ...info };
    this.id = info.id; this.uid = info.uid ?? null;
    this.x = info.x || 0; this.y = info.y || 0; this.z = 0;
    this.alive = true; this.remove = false; this.lift = 0; this.dimmed = false;
    this.bob = Math.random() * 6;
    this.screen = { x: 0, y: 0, s: 1, top: 0 };
    this.placed = false;
    this.shadow = new P.Sprite(ctx.shadowTex || shadowTexture());
    this.shadow.anchor.set(0.5);
    ctx.layers.shadow.addChild(this.shadow);
    this.root = new P.Container();
    ctx.layers.units.addChild(this.root);
    // [CUSTOM 2026-11-26] (owner: "Give a discernable look to elite equipment") an elite (进阶) item (render/app.js pieceInfo
    // / scoutItemInfo set `golden`): [CUSTOM 2026-11-30] (owner: "for equipment, theres an elite effect like operators, use
    // that … i want the border removed, the star removed, and i want just the coin with a golden glow effect") its icon
    // alone (itemTexture `bare`) wearing the elite pieces' shimmer (ofx/battle.js goldenFx: `prep`, `golden`) — was the
    // plate with itemTexture's elite marks (gold ring, corner tab)
    // [CUSTOM 2026-12-01] (owner: "put back the border, make the border the same style as any normal equipment, but make
    // it a different color") the normal plate again, its border ELITE_ITEM_COLOR (render/app.js `color`); the shimmer stays
    this.golden = !!info.golden; this.prep = true; this.isEnemy = false;
    this._eo = undefined;
    this.plate = new P.Sprite(itemTexture('none', null, info.color || 0x9aa5a0, this._eo));
    this.plate.anchor.set(0.5, 1);
    this.root.addChild(this.plate);
    this.info.icon = null;
    this.setIcon(info.icon);
    this.hud = null;
  }
  /** Show the item's icon (an URL; the plain plate until it loads) — again when the asset manifest named it late. */
  setIcon(url) {
    if (this.destroyed || url === this.info.icon) return;
    this.info.icon = url;
    // Item ids are reused across official versions. Cache the resolved art, like equipped-item pips do.
    this.plate.texture = itemTexture(url || 'none', null, this.info.color || 0x9aa5a0, this._eo);
    if (!url) return;
    const a = this.ctx.assets;
    if (a?.image) a.image(url).then((img) => { if (!this.destroyed && img && this.info.icon === url) this.plate.texture = itemTexture(url, img, this.info.color || 0x9aa5a0, this._eo); }, () => {});
  }
  setWorld(x, y, z = 0) { this.x = x; this.y = y; this.z = z; }
  /** A battle snapshot sample (syncBattle syncs every unit of the field): a hand item on a scouted prep board rides
   *  the units as kind 'item' (Match.prepFieldMeta) — follow its position, there is nothing else to animate. */
  sync(s) { this.x = s.x; this.y = s.y; }
  update(dt, cam, t) {
    const lifted = this.lift > 0;
    const p = cam.project(this.x, this.y, lifted ? this.z : this.z + this.lift + 0.12 + Math.sin(t * 2 + this.bob) * 0.03, this.screen);
    this.placed = true;
    this.root.position.set(p.x, p.y);
    this.root.zIndex = unitDepthKey(cam, this.x, this.y, this.lift);
    const size = p.s * 0.62;
    this.plate.scale.set(size / 128);
    this.plate.anchor.set(0.5, lifted ? 0.5 : 1);
    this.root.alpha = this.dimmed ? 0.35 : 1;
    placeOnGround(this.ctx, this.shadow, this.ctx.layers.shadow, this.y, this.z);
    const sh = cam.project(this.x, this.y, this.z, SH_P);
    this.shadow.position.set(sh.x, sh.y);
    this.shadow.scale.set((p.s * 0.55) / this.shadow.texture.width);
    this.shadow.alpha = 0.35;
    this.screen.top = lifted ? p.y - size / 2 : p.y - size;
  }
  /** Canvas-space bounds (CSS px) of the plate (centred on the pointer while dragged). */
  bounds() {
    const w = (this.screen.s || 1) * 0.62;
    return { x: this.screen.x - w / 2, y: this.lift > 0 ? this.screen.y - w / 2 : this.screen.y - w, width: w, height: w };
  }
  /** [CUSTOM 2026-11-23] Whether canvas point (x, y) is on the drawn plate (its opaque pixels; UnitView.hitModel). */
  hitModel(x, y) {
    const R = this.ctx?.renderer, r = this.root;
    if (this.destroyed || !R || !r || r.destroyed || !r.worldVisible) return false;
    const b = this.bounds();
    if (!(x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height)) return false;
    return drawnAlphaAt(this.P, R, r, x, y) >= MODEL_HIT_ALPHA;
  }
  setHover() {}
  destroy() { if (this.destroyed) return; this.destroyed = true; this.shadow.destroy(); this.root.destroy({ children: true }); }
}

// =============================================================================================================

/**
 * Battle device unit (kind 'device': crates, “双眼皮” turrets, unknown stage devices): a textured 3D box (the tile
 * atlas, render/tiles.js BoxMesh; 阻隔工事 uses its own client model on the 3D board when installed), a turret head
 * that turns to its target and flashes on attack, HP bar once damaged, and a break-apart on death.
 */
const GENERIC_DEVICE = Object.freeze({ size: 0.7, height: 0.36, top: 'platformTop', side: 'forbidSide' });
export class DeviceView {
  constructor(ctx, info) {
    const P = ctx.P;
    this.ctx = ctx; this.P = P;
    this.info = { ...info };
    this.id = info.id; this.uid = null;
    this.isEnemy = false;
    this.spec = deviceBoxOf(info.defId) || GENERIC_DEVICE;
    this.turret = this.spec === DEVICE_BOX.turret;
    this.x = Number(info.x) || 0; this.y = Number(info.y) || 0; this.z = 0;
    this.hp = Number(info.maxHp) || 100; this.maxHp = this.hp;
    this.alive = true; this.remove = false; this.dying = 0; this.flags = 0;
    this.facing = info.facing === -1 ? -1 : 1;
    this.aim = this.facing > 0 ? 0 : Math.PI; this.aimTo = this.aim; this.fire = 0;
    this.screen = { x: 0, y: 0, s: 1, top: 0 };
    this.placed = false;
    this._headTiles = this.spec.height + 0.2;
    this.box = ctx.createBox ? ctx.createBox(this.spec) : null;
    this.gfx = new P.Graphics();       // fallback body (no tile field) and the turret head
    ctx.layers.units.addChild(this.gfx);
    this.hud = new P.Container();
    ctx.layers.bars.addChild(this.hud);
    this.hpBg = bar(P, this.hud, COLORS.hpBack, 0.85);
    this.hpFill = bar(P, this.hud, this.turret ? COLORS.hpAlly : 0xe0b877);
    this.camVersion = -1;
  }
  sync(s) {
    if (!s) return;
    this.x = s.x; this.y = s.y; this.z = groundZ(this.ctx, s.x, s.y);
    if (s.maxHp > 0) this.maxHp = s.maxHp;
    this.hp = clamp(s.hp, 0, this.maxHp); this.flags = s.flags | 0;
  }
  setWorld(x, y, z = 0) { this.x = x; this.y = y; this.z = z; }
  onAttack(target) {
    if (!this.alive) return;
    if (target) this.aimTo = Math.atan2(target.y - this.y, target.x - this.x);
    this.fire = 1;
  }
  windUp() { return false; }
  onHit() { this.shake = 0.2; }
  onDeploy() {}
  onStatus() {}
  setSkill() {}
  setFacing() {}
  die() { if (!this.alive) return; this.alive = false; this.dying = 0.45; this.ctx.fx?.crateBreak?.(this.x, this.y, this.z, this.turret ? 0x6c777d : null); }
  revive() { this.alive = true; this.dying = 0; this.remove = false; }
  update(dt, cam, t) {
    const shake = this.shake > 0 ? Math.sin(t * 80) * this.shake * 0.05 : 0;
    this.shake = Math.max(0, (this.shake || 0) - dt);
    const k = this.dying > 0 ? Math.max(0, this.dying / 0.45) : 1;
    if (this.dying > 0) { this.dying -= dt; if (this.dying <= 0) this.remove = true; }
    const zKey = rowDepthKey(cam, Math.round(this.y)) + ROW_KEY.devices;
    const spec = this.box?.spec || this.spec;
    this._headTiles = spec.height + 0.2;
    const size = spec.size * (0.6 + 0.4 * k), height = spec.height * k;
    const g = this.gfx;
    if (this.box) {
      this.box.update(cam, { x: this.x + shake, y: this.y, z: this.z, size, height, top: spec.top, side: spec.side, alpha: k });
      if (this.box.mesh) {
        if (!this.box.mesh.parent) this.ctx.layers.units.addChild(this.box.mesh);
        this.box.mesh.zIndex = zKey;
      }
    }
    // [CUSTOM 2026-11-27] (owner: "barricade should hide part of the operator placed on the tile above, to show depth
    // properly") the box hides the units behind it on the 3D board (render/occlusion.js; the 2D board's box sorts by row)
    // ([CUSTOM 2026-11-29] the drawn model's own box when the 3D board has one — the square box from its width overreached)
    const occH = height;
    const wb = this.box?.bounds?.() || null;
    this.ctx.occlusion?.setDynamic?.(this, occH > 0.05 ? (wb ? { x0: wb.x0, x1: wb.x1, y0: wb.y0, y1: wb.y1, z0: wb.z0, z1: wb.z1, pts3: wb.pts3 || null } : { x0: this.x - size / 2, x1: this.x + size / 2, y0: this.y - size / 2, y1: this.y + size / 2, z0: this.z, z1: this.z + occH }) : null);
    const redraw = !this.box || this.turret || cam.version !== this.camVersion || shake || this.dying > 0 || this._lastShake;
    if (redraw) {
      this.camVersion = cam.version;
      this._lastShake = !!shake;
      g.clear();
      if (!this.box) drawCrate(g, cam, this.x + shake, this.y, this.z, size, height, 1);
      if (this.turret && height > 0.05) this._drawHead(g, cam, dt, height, k);
    }
    g.zIndex = zKey + 0.001;
    g.alpha = k;
    const p = cam.project(this.x, this.y, this.z + spec.height + 0.35, this.screen);
    this.placed = true;
    const show = this.alive && this.hp < this.maxHp - 0.5;
    this.hud.visible = show;
    if (show) {
      const bw = clamp(p.s * 0.7, 24, 90), bh = clamp(p.s * 0.06, 3, 6);
      this.hpBg.position.set(p.x - bw / 2 - 1, p.y); this.hpBg.width = bw + 2; this.hpBg.height = bh + 2;
      this.hpFill.position.set(p.x - bw / 2, p.y); this.hpFill.width = bw * clamp(this.hp / this.maxHp, 0, 1); this.hpFill.height = bh;
    }
    this.screen.top = p.y;
  }
  /** Turret head: a squat dome with a barrel aimed at the last target; muzzle flash on attack. */
  _drawHead(g, cam, dt, height, k) {
    let d = this.aimTo - this.aim;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.aim += d * Math.min(1, dt * 10);
    this.fire = Math.max(0, this.fire - dt * 5);
    const z = this.z + height;
    const c = cam.project(this.x, this.y, z + 0.08);
    const s = c.s;
    const ex = Math.cos(this.aim), ey = Math.sin(this.aim);
    const recoil = this.fire * 0.06;
    const tip = cam.project(this.x + ex * (0.42 - recoil), this.y + ey * (0.42 - recoil), z + 0.12);
    g.lineStyle(0);
    g.beginFill(0x1c2124, 0.95 * k); g.drawEllipse(c.x, c.y, s * 0.2, s * 0.13); g.endFill();
    g.lineStyle(Math.max(2, s * 0.07), 0x39444a, k);
    g.moveTo(c.x, c.y - s * 0.05); g.lineTo(tip.x, tip.y - s * 0.03);
    g.lineStyle(Math.max(1, s * 0.03), 0x9aa7ad, k);
    g.moveTo(c.x, c.y - s * 0.06); g.lineTo(tip.x, tip.y - s * 0.04);
    g.lineStyle(0);
    g.beginFill(0x4b565c, k); g.drawEllipse(c.x, c.y - s * 0.07, s * 0.14, s * 0.09); g.endFill();
    g.beginFill(this.fire > 0 ? 0xffd27a : 0xff5a4a, (0.6 + 0.4 * this.fire) * k); g.drawCircle(c.x, c.y - s * 0.09, s * 0.035); g.endFill();
    if (this.fire > 0.2) { g.beginFill(0xfff0c0, this.fire * 0.8 * k); g.drawCircle(tip.x, tip.y - s * 0.03, s * 0.08 * this.fire); g.endFill(); }
  }
  bounds() { const s = this.screen.s; return { x: this.screen.x - s * 0.45, y: this.screen.y, width: s * 0.9, height: s }; }
  hitTest(x, y) { const b = this.bounds(); return this.alive && x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height; }
  setHover() {}
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.ctx.occlusion?.setDynamic?.(this, null);   // [CUSTOM 2026-11-27] (render/occlusion.js)
    if (this.box) this.box.destroy();
    this.gfx.destroy();
    this.hud.destroy({ children: true });
  }
}
