// Left team panel (research 06 §11.1, research 09 §3.1): one row per seat — avatar (band icon once picked), name, LP
// tower, status glyph (… acting / ✓ ready / ⌛ deciding / ⚔ combat / door left / ✕ dead), AI badge, "you" marker, the
// and emote bubbles ([CUSTOM 2026-11-27] the watched field's eye badge went). In a boss round the viewer's pair is framed in green from the
// round's start (gameLogic teamFrameIds; community report of 2026-10-06, item 51).
// Observing (client-side combat, `observe` prop — the official flow): tapping a teammate's row turns its LP into "View"
// (when that teammate can be observed now; otherwise the reason is toasted through onWatch) — tapping it, or the row again,
// goes there; while observing, tapping your own row comes back ([CUSTOM 2026-11-27]: was a 前往查看 button under the row
// and a 返回战场 button under yours). Without `observe` (server-run combat) a click
// watches that player's field at once, and a click while that field is already on screen does not ask again.
// In PHASE.PREP a double-click on a teammate's avatar opens their field (GitHub #131, the 「前往查看」 shortcut).
// It does not open a field the teammate does not have, and it does not open one the click already opened.
// Boss-prep phases (最终攻势 / 隐秘核心) are not PHASE.PREP, so they still use 「前往查看」.
// Live LP (user playtest #3 item 2): during a normal round's battle each row's tower shows lp − the loss that player's
// leaks so far will cost (red, −N): the own row the top bar's live value (`self`, ui/hud.js liveLp), a teammate's row
// m.public players[].pendingLp (server/match/match/views.js, ~1 Hz). 联防 (user playtest #6 item 7): a leaker's row adds the
// runner tag ×N — its enemies still standing on the 联防 field, uncapped and live (falling as the helpers kill them,
// rising when one splits) — next to lp − min(lpCapPerRound, N): the own row the top bar's value, a teammate's row the
// local 联防 replica's count while it is on screen (`uniteLocal`: the battle runner's state().uniteLeft, the same battle
// the player watches, so the number moves with the kills on screen), else m.public players[].uniteLeft (the authority's
// report, ~1 Hz).

import { useEffect, useLayoutEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { PHASE } from '../../../shared/constants.js';
import { html, Icon, Tooltip, ICONS } from './components.js';
import { PlayerAvatar, LpTower, LocalSprite, BandIcon, GLYPHS } from './gameComponents.js';
import { EmoteBubble } from './emotes.js';
import { STATUS_META, sortedPlayers, teamFrameIds } from './gameLogic.js';
import { MissTag, uniteRemaining } from './hud.js';
import { localAsset } from '../data.js';
import { t, N_ } from '../../../shared/i18n.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/** Official status glyphs (ui/battle) per m.public players[].status; CSS glyph fallback. */
// ([CUSTOM 2026-11-27] the shared draft's ✓ / hourglass cells too: spStatus)
// ([CUSTOM 2026-11-27] owner: "Remove the green circle checkmark in player list. Use the existing square checkmark") a
// finished battle (done) shows the square ✓ of 准备就绪 too (was icon_complete, the green disc)
// ([CUSTOM 2026-11-30] owner: "make all the status icons … match the aesthetic of the checkmark") only the ready box itself
// stays a sprite: the hourglass (icon_waiting, a bare glyph), the eliminated and lost-connection marks (grey chamfered
// boxes) are drawn as boxed glyphs in its style (StatusGlyph) — was: their own sprites
const STATUS_SPRITE = { ready: 'icon_ready', done: 'icon_ready', spdone: 'icon_ready' };

/**
 * A row's LP tower: the settled LP and the pending loss of the round's battle (0 outside COMBAT / UNITE). The own row
 * takes the top bar's live value when there is one (its m.private lp: the same number as the top bar). `left`: during
 * 联防 a leaker's enemies still standing (the ×N tag), else null — for a teammate the local 联防 replica's count when
 * one is given (`uniteLocal`, the runner's state().uniteLeft: { [playerId]: n }, absent = none left; the pending loss
 * is then min(cap, left)), else m.public players[].uniteLeft / pendingLp.
 * @param {any} p m.public players[] entry @param {any} pub m.public
 * @param {{ lp?: number|null, pending: number, unite: boolean, left?: number|null } | null} [self] the own live value (only for the own row)
 * @param {{ uniteLocal?: Record<string, number> | null, uniteThrough?: Record<string, number> | null, cap?: number }} [opts]
 * @returns {{ lp: number|null, pending: number, unite: boolean, left: number|null }}
 */
export function rowLp(p, pub, self = null, { uniteLocal = null, uniteThrough = null, cap = 10, combatLocal = null } = {}) {
  const pubLp = Number.isFinite(p?.lp) ? p.lp : null;
  if ((pub?.phase !== PHASE.COMBAT && pub?.phase !== PHASE.UNITE) || p?.alive === false) return { lp: pubLp, pending: 0, unite: false, left: null };
  const lp = self && Number.isFinite(self.lp) ? self.lp : pubLp;
  // [CUSTOM 2026-11-27] (owner: "I want leakers to also update live for teammates, including bots, just like -N") a normal
  // battle: the ×N tag counts the enemies through the player's blue gate so far — the own row the top bar's (liveLp), a
  // teammate's (bots included) the replica simulated here (`combatLocal`: { [playerId]: n }) or the server's uncapped
  // m.public players[].leaked, whichever is further; their −N takes the same count (capped)
  if (pub.phase === PHASE.COMBAT) {
    if (lp == null) return { lp, pending: 0, unite: false, left: null };
    if (self) return { lp, pending: Math.min(lp, Math.max(0, Math.trunc(Number(self.pending) || 0))), unite: false, left: Number.isFinite(self.left) && self.left > 0 ? Math.trunc(self.left) : null };
    const loc = combatLocal && typeof combatLocal === 'object' ? Math.max(0, Math.trunc(Number(combatLocal[p.playerId]) || 0)) : 0;
    const srv = Math.max(0, Math.trunc(Number(p.leaked ?? p.pendingLp) || 0));
    const n = Math.max(loc, srv);
    const pending = Math.min(lp, Math.max(Math.trunc(Number(p.pendingLp) || 0), Math.min(cap, n)));
    return { lp, pending, unite: false, left: n > 0 ? n : null };
  }
  const leaker = pub.phase === PHASE.UNITE && Array.isArray(pub.unite?.leakers) && pub.unite.leakers.includes(p.playerId);
  const local = !self && leaker && uniteLocal && typeof uniteLocal === 'object' ? uniteRemaining(uniteLocal[p.playerId] ?? 0, null) : null;
  const rawLeft = pub.phase !== PHASE.UNITE ? null : self ? self.left : local != null ? local : p.uniteLeft;
  const left = Number.isFinite(rawLeft) && rawLeft >= 0 ? Math.trunc(rawLeft) : null;
  if (lp == null) return { lp, pending: 0, unite: false, left };
  // [CUSTOM] (user request 2026-10-30) a teammate's 联防 loss counts their enemies through the objective so far (the local
  // replica's uniteThrough, at least the server's pendingLp), not those still standing
  const thr = local != null && uniteThrough && typeof uniteThrough === 'object' ? Math.max(0, Math.trunc(Number(uniteThrough[p.playerId]) || 0)) : 0;
  const raw = self ? self.pending : local != null ? Math.max(Math.min(cap, thr), Math.trunc(Number(p.pendingLp) || 0)) : p.pendingLp;
  const pending = Math.min(lp, Math.max(0, Math.trunc(Number(raw) || 0)));
  // [CUSTOM 2026-11-26] (owner: an enemy that escapes moves from the ×N tag to the pending loss) a teammate's tag counts their
  // enemies not through yet (the own row's `self.left` already does, hud.js liveLp)
  const through = self ? 0 : Math.max(local != null ? thr : 0, Math.max(0, Math.trunc(Number(p.pendingLp) || 0)));
  const notThrough = left != null ? Math.max(0, left - through) : null;
  return { lp, pending, unite: (pending > 0 || left != null) && (self ? !!self.unite : pub.phase === PHASE.UNITE), left: notThrough };
}

/**
 * [CUSTOM 2026-11-27] (owner: "C, also during bounty pick, remove the checkmark circle that overlaps the strategy icon and
 * the ... use the status symbol ... and checkmark") during the shared 机变 draft (悬赏决策) a row's status cell carries the
 * pick order (spMarks: playerId → 'done' | 'turn'; was a ✓ disc / ••• pill on the portrait's corner, over the 策略 icon):
 * ✓ who has picked (the ready sprite), the boxed "…" (gold, blinking like 决策中) who is deciding, the hourglass who still
 * waits for their turn. No pick-order numbers existed — only these two marks. Null outside a shared draft (spMarks empty
 * or absent: solo and the personal 教鞭 pick have none), and for a player out of the match.
 * @param {Map<string, 'done'|'turn'> | null | undefined} marks @param {any} p m.public players[] entry
 * @returns {'spdone'|'spturn'|'spwait'|null}
 */
export function spStatus(marks, p) {
  if (!marks || !marks.size || !p || p.alive === false || p.left) return null;
  const m = marks.get(p.playerId);
  return m === 'done' ? 'spdone' : m === 'turn' ? 'spturn' : 'spwait';
}

/** The shared draft's status cells (spStatus): glyph / tooltip / tone like STATUS_META. */
export const SP_STATUS_META = Object.freeze({
  spdone: { glyph: 'check', text: N_('已完成选择'), tone: 'mint' },
  spturn: { glyph: 'dots', text: N_('正在决策…'), tone: 'gold' },
  spwait: { glyph: 'hourglass', text: N_('等待中'), tone: 'lo' },
});

/**
 * [CUSTOM 2026-11-27] (owner: "in the images you sent me, the status icons are not all centered. ie. the shield is not
 * center of square. try to center those too") the centre of each status glyph's drawn shape in its 24-unit box (the path's
 * bounding box; ICONS / GLYPHS), so the boxed status draws it on the box's exact middle. A glyph not listed is taken as
 * centred.
 */
export const STATUS_GLYPH_CENTRE = Object.freeze({
  dots: [12, 12], check: [12, 13], hourglass: [12, 12], sword: [12.2, 12.4], shield: [12, 12], exit: [10.5, 12],
  close: [12, 12], wifiOff: [12, 12],
  // ([CUSTOM 2026-11-27] owner: "the image you showed me also shows robot icon misaligned not middle") the bot badge's
  // robot: drawn x 1–23, y 2–19, 1.5 units above its box's middle
  robot: [12, 10.5],
});

/**
 * A boxed status glyph (… ⚔ shield door, and the stand-ins of a missing sprite): the box and the glyph drawn in ONE svg,
 * the glyph scaled to 14 of the box's 20 units around its shape's centre — so it sits on the box's middle at every screen
 * scale (as two boxes, an html border and an svg, they snapped to the device pixels apart: up to 2 px off on a phone).
 * @param {{ name: string }} props
 */
/** [CUSTOM 2026-11-30] the boxed glyphs in the ready box's style (StatusGlyph): edge, corner radius, glyph size (of 20) */
export const BOX_EDGE = 2.4;
export const BOX_RADIUS = 2.4;
export const BOX_GLYPH = 16;
// ([CUSTOM 2026-11-30] owner: "make the icons inside bigger, except for disconnected") the glyphs kept at the old size
// ([CUSTOM 2026-11-30] owner: "... too big and bold, smaller and thinner a bit … shield and sword too big") per-glyph sizes
export const BOX_GLYPH_SMALL = Object.freeze({ wifiOff: 12, shield: 13, sword: 13, dots: 14 });
// ([CUSTOM 2026-11-30] owner: "ai simplify the icon a bit maybe? … hourglass make it a bit more round and squareish instead of
// current rectangleish") the list's own drawings of these two (the shared ICONS / GLYPHS stay as they are elsewhere):
// the robot a rounded square face with the old robot's eyes and mouth (owner: "robot maybe just make it a square ish face with ._., remove antenna … i meant the previous robot face"); the
// hourglass 16 wide with rounded caps and rounded bulbs
export const BOX_PATHS = Object.freeze({
  robot: { d: 'M7.5 4h9A3.5 3.5 0 0 1 20 7.5v9a3.5 3.5 0 0 1-3.5 3.5h-9A3.5 3.5 0 0 1 4 16.5v-9A3.5 3.5 0 0 1 7.5 4zM8.3 8.6a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4zM15.7 8.6a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4zM8.5 14.6v2h7v-2z', centre: [12, 12] },
  hourglass: { d: 'M5 3h14a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM5 18h14a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-1a1 1 0 0 1 1-1zM6 6h12v2.5c0 1.6-1 2.6-3.5 3.5 2.5.9 3.5 1.9 3.5 3.5V18H6v-2.5c0-1.6 1-2.6 3.5-3.5C7 11.1 6 10.1 6 8.5zM8.2 6v2.4c0 .9.9 1.7 3.8 2.7 2.9-1 3.8-1.8 3.8-2.7V6zM8.2 18v-2.4c0-.9.9-1.7 3.8-2.7 2.9 1 3.8 1.8 3.8 2.7V18z', centre: [12, 12] },
});
// ([CUSTOM 2026-11-30] owner: "for non complex shapes like the x or ... make them bolder") an outline in the glyph's own
// colour, in its 24 units, for the simple shapes only (an outline fills a complex one's cut-outs)
export const BOX_BOLD = Object.freeze({ close: 1.6, dots: 1.3, sword: 1.6, exit: 1.4, check: 1.6 });
export function StatusGlyph({ name }) {
  const own = BOX_PATHS[name];
  const d = own ? own.d : GLYPHS[name] || ICONS[name]?.d;
  const eo = own || GLYPHS[name] ? true : !!ICONS[name]?.eo;   // (as GIcon / Icon draw them)
  const [cx0, cy0] = own ? own.centre : STATUS_GLYPH_CENTRE[name] || [12, 12];
  // ([CUSTOM 2026-11-30] owner: "match the aesthetic of the checkmark, with a bolder border and a slightly rounded corner") the
  // ready box's look: a BOX_EDGE edge whole inside the box (the rect inset by half of it), corners rounded BOX_RADIUS, the
  // glyph BOX_GLYPH of the 20 units (was a 1px edge, square corners, the glyph 14)
  const h = BOX_EDGE / 2;
  return html`<svg class="team__box" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
    <rect class="team__boxbg" x=${h} y=${h} width=${20 - BOX_EDGE} height=${20 - BOX_EDGE} rx=${BOX_RADIUS} ry=${BOX_RADIUS} />
    ${d ? html`<path d=${d} fill-rule=${eo ? 'evenodd' : undefined} stroke-width=${BOX_BOLD[name]} transform=${`translate(10 10) scale(${(BOX_GLYPH_SMALL[name] || BOX_GLYPH) / 24}) translate(${-cx0} ${-cy0})`} />` : null}
  </svg>`;
}

/** True when `watching` is already this teammate's field (their live field, or the prep scout `n:<id>`). */
export function teammateFieldShown(watching, player) {
  if (!watching || !player) return false;
  return watching === player.fieldId || watching === `n:${player.playerId}`;
}

/**
 * A single click on a teammate avatar calls onWatch only in server-run combat (no `observe`), and only when
 * that field is not already on screen. A double-click fires click first; the second click, and any later click
 * while the view is already theirs, must not open it again. Client combat never watches from the avatar click.
 * `askedRecently`: this avatar's click already called onWatch in the last moment (the other click of a double-click,
 * before `watching` has re-rendered).
 * @param {{ observe?: unknown, watching?: string|null, player?: { playerId?: string, fieldId?: string }|null, askedRecently?: boolean }} [o]
 * @returns {boolean}
 */
export function teammateClickWatches(o = {}) {
  if (o.observe || o.askedRecently) return false;
  if (teammateFieldShown(o.watching, o.player)) return false;
  return !!o.player;
}

/**
 * Double-click in PHASE.PREP opens a teammate's field, skipping 「前往查看」. False — do not call onWatch — when
 * the phase is not PREP, the row is your own, there is no client-combat `observe` (the click already watched),
 * `canObserve` has no field (do not force a view; the click toasts), or that field is already open.
 * @param {{ phase?: string, self?: boolean, observe?: { canObserve?: (p: any) => { fieldId?: string }|null }|null,
 *   watching?: string|null, player?: any, askedRecently?: boolean }} [o]
 * @returns {boolean}
 */
export function prepDblClickWatches(o = {}) {
  if (o.phase !== PHASE.PREP || o.self || !o.player || !o.observe) return false;
  if (o.askedRecently || teammateFieldShown(o.watching, o.player)) return false;
  const view = (typeof o.observe.canObserve === 'function' ? o.observe.canObserve(o.player) : null) || {};
  return !!view.fieldId;
}

/** How long the second click of a double-click counts as "already asked" before `watching` re-renders. */
const AVATAR_CLICK_GAP_MS = 500;

/**
 * Tooltip of a row's LP tower with a pending loss (null without one).
 * @param {{ lp: number|null, pending: number, unite: boolean, left: number|null } | null} lp rowLp(...)
 * @param {number} [cap] lpCapPerRound
 */
export function rowLpTip(lp, cap = 10) {
  if (!lp || !(lp.pending > 0)) return null;
  if (lp.unite && lp.left != null) return t('目标生命值 {lp}，联防中：漏过的敌人还剩 {left} 个，再次通过蓝门的在结算时扣除，目前 {pending} 点（每回合至多 {cap} 点）', { lp: lp.lp, left: lp.left, pending: lp.pending, cap });
  return lp.unite ? t('目标生命值 {lp}，联防中，结算时扣除至多 {pending} 点', { lp: lp.lp, pending: lp.pending })
    : t('目标生命值 {lp}，结算时扣除 {pending} 点', { lp: lp.lp, pending: lp.pending });
}

/**
 * @param {{ pub:any, myId:string, watching:string|null, bubbles: Map<string,{id:string,seq:number}>, onWatch:(p:any)=>void,
 *   compact?: boolean, teamLp?: number|null, self?: { lp?: number|null, pending: number, unite: boolean, left?: number|null } | null,
 *   cap?: number, uniteLocal?: Record<string, number> | null, uniteThrough?: Record<string, number> | null,
 *   observe?: null | { canObserve: (p:any) => { fieldId?: string, reason?: string|null, back?: boolean }, observing: boolean, onBack: () => void } }} props
 *   uniteLocal: the local 联防 replica's per-leaker counts while it is on screen (battle runner state().uniteLeft), else null
 */
// [CUSTOM 2026-11-27] (owner: "There's a weird bug that shifts the player list, so just make the list always sit at the
// location shown in the image … Make it not dependent on any other UI elements. Always that location") the list's place is
// fixed in css/screens/game.css (.team: top 1.38rem, rows .1rem apart, on the right edge); nothing here measures the
// countdown, the ready block or the shop's line any more (was: teamPlacement / placeTeam, worked out from them)

export function TeamPanel({ pub, myId, watching, bubbles, onWatch, compact = false, observe = null, self: selfLive = null, cap = 10, uniteLocal = null, uniteThrough = null, spMarks = null, combatLocal = null }) {
  const [openPid, setOpenPid] = useState(null);
  // the playerId whose avatar just called onWatch, so the other click of a double-click does not open the view again
  const askedAt = useRef(/** @type {{ id: string|null, at: number }} */ ({ id: null, at: 0 }));
  const phaseKey = `${pub?.phase}:${pub?.round}`;
  useEffect(() => { setOpenPid(null); }, [phaseKey, watching, observe?.observing]);
  const players = sortedPlayers(pub);
  // [CUSTOM 2026-11-27] (owner: "C" — of the prototypes for the status icon on the name line: "C: one column just past the
  // longest name in the list") the status cells stand in one column right after the widest name (+ bot badge) of the list:
  // each row's name box is measured (ResizeObserver: a name or badge change, the web font arriving, a text-scale or
  // screen-scale change all re-measure) and every row's name box gets that width. Without ResizeObserver the cell simply
  // follows its own name.
  const asideRef = useRef(/** @type {HTMLElement|null} */ (null));
  const [, setNameCol] = useState(0);   // ([CUSTOM 2026-11-27] the name box is a fixed 12 English letters now: css .team__namewrap)
  const nameKey = players.map((p) => `${p.playerId}:${p.name}:${p.isBot ? 1 : 0}`).join('|');
  useLayoutEffect(() => {
    const el = asideRef.current;
    if (!el || typeof ResizeObserver !== 'function') return undefined;
    const sizes = new Map();
    // ([CUSTOM 2026-11-27] owner: "ensure this banner stays fully visible during bounty pick if it wasn't already") the
    // list's right edge (layout px from the screen's left, so the entrance slide's transform doesn't count) as
    // --team-right on the match screen: the 机变 pick screen keeps its cards clear of a list that long names widen
    // (css/screens/game-panels.css .spov --spov-l)
    const gm = el.closest('.gm');
    const noteRight = () => {
      if (!gm) return;
      let x = el.offsetWidth;
      for (let n = /** @type {HTMLElement|null} */ (el); n && n !== gm; n = /** @type {HTMLElement|null} */ (n.offsetParent)) x += n.offsetLeft;
      gm.style.setProperty('--team-right', `${x}px`);
      // [CUSTOM 2026-11-27] (owner: "Move to top right") the list now sits on the right edge: its left edge (--team-left,
      // the 机变 pick screen ends .1rem short of it: css/devices.css .spov)
      gm.style.setProperty('--team-left', `${x - el.offsetWidth}px`);
    };
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        if (e.target === el) continue;
        const box = Array.isArray(e.borderBoxSize) ? e.borderBoxSize[0] : e.borderBoxSize;
        sizes.set(e.target, box && Number.isFinite(box.inlineSize) ? box.inlineSize : e.contentRect.width);
      }
      let w = 0;
      for (const [node, v] of sizes) if (node.isConnected) w = Math.max(w, v);
      setNameCol((c) => (Math.abs(c - w) > 0.01 ? w : c));
      // [CUSTOM 2026-11-27] (owner: "The fix about player list character length is completely wrong … English letters")
      // the name box holds 12 ordinary English letters (css .team__namewrap, 12ch); a name of wide capitals ("WWWWWWWWWWWW")
      // is scaled down to fit it instead of being cut: the scale is from the name's own width at full size (box width /
      // the scale it is drawn at), so applying it does not feed back
      for (const [node, v] of sizes) {
        if (!node.isConnected) continue;
        const wrap = /** @type {HTMLElement|null} */ (node.parentElement);
        const name = /** @type {HTMLElement|null} */ (node.querySelector('.team__name'));
        if (!wrap || !name) continue;
        const now = Number(name.style.getPropertyValue('--name-fit')) || 1;
        const room = wrap.clientWidth;
        const fit = room > 0 && v > 0 ? Math.min(1, Math.floor((room / (v / now)) * 1000) / 1000) : 1;
        if (Math.abs(fit - now) > 0.004) {
          if (fit >= 1) name.style.removeProperty('--name-fit');
          else name.style.setProperty('--name-fit', String(fit));
        }
      }
      noteRight();
    });
    for (const box of el.querySelectorAll('.team__namebox')) ro.observe(box);
    ro.observe(el);
    addEventListener('resize', noteRight);   // (right-anchored: a resize moves its left edge without resizing it)
    return () => { ro.disconnect(); removeEventListener('resize', noteRight); for (const v of ['--team-right', '--team-left']) gm?.style.removeProperty(v); };
  }, [nameKey]);
  if (!players.length) return null;
  // a boss round: the viewer's pair framed in green from the round's start (item 51 — the official bg_team_border,
  // tinted like the official green; a plain green ring without the local art)
  const team = teamFrameIds(pub, myId);
  const frameArt = team.size ? localAsset('ui/battle', 'bg_team_border') : null;
  const askedRecently = (p) => askedAt.current.id === p?.playerId && Date.now() - askedAt.current.at < AVATAR_CLICK_GAP_MS;
  const noteAsked = (p) => { askedAt.current = { id: p.playerId, at: Date.now() }; };
  const click = (p, self) => {
    if (!observe) {
      // your own row still goes home; a teammate already on screen (or just opened by this double-click) does not
      if (self || teammateClickWatches({ watching, player: p, askedRecently: askedRecently(p) })) {
        if (!self) noteAsked(p);
        onWatch(p);
      }
      return;
    }
    // [CUSTOM 2026-11-27] (owner: "Add a "home" text to player list when clicking self, act as confirm like view") while
    // watching a teammate, the first click on your own row turns its LP into "Home"; a second click (or "Home") goes back
    if (self) {
      if (!observe.observing) { setOpenPid(null); return; }
      if (openPid === p.playerId) { setOpenPid(null); observe.onBack(); return; }
      setOpenPid(p.playerId);
      return;
    }
    const view = observe.canObserve(p) || {};
    if (!view.fieldId) {
      setOpenPid(null);
      if (!askedRecently(p)) { noteAsked(p); onWatch(p); } // the game screen toasts the reason; a double-click toasts once
      return;
    }
    // [CUSTOM 2026-11-27] (owner: "When clicking another player, have the LP and icon fadeout and the word view fadein, same
    // place and style") the first click turns the row's LP into "View"; a second click on that row (or on "View") goes there
    if (openPid === p.playerId) { setOpenPid(null); onWatch(p); return; }
    setOpenPid(p.playerId);
  };
  const dblClick = (e, p, self) => {
    if (!prepDblClickWatches({ phase: pub?.phase, self, observe, watching, player: p, askedRecently: askedRecently(p) })) return;
    e.preventDefault();
    setOpenPid(null);
    noteAsked(p);
    onWatch(p);
  };
  // [CUSTOM 2026-11-25] (owner: "change the style to the one on the top bar") the rows' −N plate is the top bar's (bg_lose_hp)
  const loseHp = localAsset('ui/battle', 'bg_lose_hp');
  return html`<aside ref=${asideRef} class=${cx('team', compact && 'team--compact', loseHp && 'has-lose-hp')} aria-label=${t('同盟成员')}
      style=${loseHp ? `--s-bg-lose-hp:url("${loseHp}")` : undefined}>
    ${players.map((p) => {
      const self = p.playerId === myId;
      const sp = spStatus(spMarks, p);
      const status = p.alive === false ? 'dead' : sp || p.status;
      const meta = SP_STATUS_META[status] || STATUS_META[status] || STATUS_META.acting;
      const watched = teammateFieldShown(watching, p);
      const bubble = bubbles?.get(p.playerId);
      const offline = p.connected === false && !p.isBot;
      const open = !!observe && openPid === p.playerId && (!self || !!observe.observing);
      const title = observe ? (self ? (observe.observing ? t('返回战场') : t('你自己')) : t('查看 {name} 的战场', { name: p.name })) : (self ? t('查看自己的阵地') : t('查看 {name} 的阵地', { name: p.name }));
      const lp = rowLp(p, pub, self ? selfLive : null, { uniteLocal, uniteThrough, cap, combatLocal });
      const sprite = offline ? null : STATUS_SPRITE[status];
      const inTeam = team.has(p.playerId);
      return html`<div key=${p.playerId} class=${cx('team__row', self && 'is-self', inTeam && 'is-team', watched && 'is-watched', p.alive === false && 'is-dead', open && 'is-open')}>
        <button type="button" class="team__btn" onClick=${() => click(p, self)} onDblClick=${(e) => dblClick(e, p, self)} title=${inTeam && !self ? `${title} · ${t('与你在同一战场')}` : title} aria-expanded=${observe && !self ? String(open) : undefined}>
          ${/* [CUSTOM 2026-11-22] (owner: "i am looking at the bunny in prep phase inside a game, it isn't animated") a
            dynamic avatar plays here too: at most four small canvases beside the field */ ''}
          <${PlayerAvatar} player=${p} self=${self} animated=${true} />
          ${inTeam ? html`<span class=${cx('team__frame', !frameArt && 'team__frame--plain')} style=${frameArt ? `--frame:url("${frameArt}")` : undefined} aria-hidden="true"></span>` : null}
          ${/* [CUSTOM 2026-11-26] (owner: "instead of the word ai on bottom right of portrait, put the icon to the right of the
            name") the portrait's AI tag went: a bot's mark is the robot chip after its name (team__bot below) */ ''}
          ${/* [CUSTOM 2026-11-26] (owner: "in the place where the ai icon was but removed, show a icon for the player's
            strategy, bit bigger than the ai icon was") the player's 策略 (m.public players[].bandId, server views.js; every
            player has one in the match) on the portrait's corner */ ''}
          ${p.bandId ? html`<${BandIcon} bandId=${p.bandId} size="xs" class="team__band" />` : null}
          ${self ? html`<span class="team__you"><${Icon} name="user" /></span>` : null}
          ${/* [CUSTOM 2026-11-27] (owner: "during bounty pick, remove the checkmark circle that overlaps the strategy icon
            and the ...") the shared draft's ✓ / ••• portrait marks (team__spmark) went: the status cell shows them (spStatus) */ ''}
        </button>
        <div class="team__info" onClick=${() => click(p, self)}>
          ${/* [CUSTOM 2026-11-26] (owner: "change the icon to the little robot shape in lobby, with the same style") the
            lobby seat's AI 队友 badge look (screens/room.js rseat__bot: the robot glyph, dark on purple) as a name-high chip */ ''}
          ${/* [CUSTOM 2026-11-27] (owner: "the image you showed me also shows robot icon misaligned not middle, and make the
            robot a square like shield") the chip is the boxed status glyph's square (StatusGlyph: box and robot in one svg,
            the robot on the box's exact middle) in the badge's purples */ ''}
          ${/* [CUSTOM 2026-11-27] (owner: "C") the status cell (and the eye of a watched field) on the name line, in the list's
            column after the widest name box (nameCol); the LP line keeps only the LP and its −N / ×N plates */ ''}
          ${/* [CUSTOM 2026-11-27] (owner: "I want all banners same length. The status icon, robot icon have fixed positions, on
            the right of name aligned right. For the names, the player nickname length is limited to 12, so make the maximum
            width fit 12") every row one width: the name in a box sized for 12 English letters (css .team__namewrap), then the
            robot's slot (empty for a doctor) and the status, in the same place on every row */ ''}
          <span class="team__nameline"><span class="team__namewrap"><span class="team__namebox"><span class="team__name">${p.name || t('博士')}</span></span></span><span class="team__botslot">${p.isBot
            ? html`<span class="team__bot" title=${t('AI 队友')} aria-label=${t('AI 队友')} data-testid="team-bot"><${StatusGlyph} name="robot" /></span>` : null}</span>
            <${Tooltip} text=${offline ? t('连接已断开') : t(meta.text)} placement="right">
              <span class=${cx('team__status', `is-${meta.tone}`, offline && 'is-offline', sprite && localAsset('ui/battle', sprite) && 'has-sprite')} aria-label=${t(meta.text)}>
                ${/* [CUSTOM 2026-11-27] (owner: "the shield is not center of square. try to center those too") the boxed
                  glyphs drew their box as an html border and the glyph as a separate svg: StatusGlyph draws both in one;
                  each status sprite carries its name (team__sprite--…: CSS evens out the art's padding) */ ''}
                ${offline ? html`<${StatusGlyph} name="wifiOff" />`
                  : sprite ? html`<${LocalSprite} name=${sprite} class=${`team__sprite team__sprite--${sprite}`} fallback=${html`<${StatusGlyph} name=${meta.glyph} />`} />`
                  : html`<${StatusGlyph} name=${meta.glyph} />`}
              </span>
            <//>
            ${/* [CUSTOM 2026-11-27] (owner: "Remove eye icon from player list") the watched field's eye (team__eye) went */ ''}</span>
          ${/* [CUSTOM 2026-11-27] (owner: "For LP have the same fading color style as running man but the green color … When
            clicking another player, have the LP and icon fadeout and the word view fadein, same place and style. Remove return
            to battlefield. Tapping your self on list will return") the LP on the leak tag's feathered plate in green
            (LpTower plate); an opened teammate's LP line fades out and "View" fades in on the same plate (team__view: a click
            goes there, as does a second click on the row); the 前往查看 and 返回战场 buttons under the row went — your own
            row takes you back — so a row never changes height */ ''}
          <div class=${cx('team__line', open && 'is-view')}>
            <span class="team__lpgroup">
              <${LpTower} value=${lp.lp} count=${p.playerId} size="sm" plate=${true} tone=${Number.isFinite(lp.lp) && lp.lp - lp.pending <= 5 ? 'danger' : null} pending=${lp.pending}
                tip=${rowLpTip(lp, cap)} />
              ${lp.left != null ? html`<${MissTag} n=${lp.left} through=${pub?.phase === PHASE.COMBAT} name=${self ? null : p.name || t('博士')} />` : null}
            </span>
            ${observe && (!self || observe.observing) ? html`<button type="button" class="team__view" tabindex=${open ? 0 : -1} aria-hidden=${open ? undefined : 'true'}
              onClick=${(e) => { e.stopPropagation(); setOpenPid(null); if (self) observe.onBack(); else onWatch(p); }}><span>${self ? t('返回己方') : t('查看')}</span></button>` : null}
          </div>
        </div>
        ${bubble ? html`<${EmoteBubble} key=${bubble.seq} id=${bubble.id} class="team__bubble" />` : null}
      </div>`;
    })}
  </aside>`;
}
