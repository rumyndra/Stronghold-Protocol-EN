// In-match top bar (research 06 §11.1): exit + ping (left); round box, phase capsule (prep label /
// kills n/m / boss HP bar), LP tower, match-info and enemy-preview buttons (centre, bracket frame);
// 7-segment countdown with gauge and the 准备就绪 toggle (right).
// The two 🔍 buttons follow the official HUD bindings (research 09 §2.1 / §6.2 item 3):
//   left  btn_check_player  — mint [🔍] opens the 本局信息 dialog (ui/enemyDrawer.js; its 敌方情报 tab is the secondary
//                             enemy list); in the pen view it becomes [🔍◀◀] (btn_check_player_back) and returns the camera;
//   right btn_check_enemy   — amber [🔍▶▶] pans the camera to the enemy preview pen (休整期 only); in the pen view (and
//                             outside prep) it is the grey [🔍] (btn_check_enemy_unfold) — pressing it in the pen returns too.
// Official sprites (local ui/battle extraction) when installed, CSS look-alikes otherwise.
// Boss rounds (最终攻势 / 隐秘核心): the countdown is the level's 120 s maxPlayTime (m.public.deadline, gauge total from
// gameLogic phaseTotalSeconds); [CUSTOM] (owner's decision 2026-11-15, as in the game's footage) no warning before the
// drain — when it runs out the team LP drains (m.public.overtimeAt) and a live "生命值 −1/秒" indicator shows it (the LP
// tower turns red). Solo battles: a pause / resume button beside the countdown (g.pause);
// while m.public.paused every clock here is frozen at the pause moment (`frozenAt`).
// Normal rounds (user playtest #3 item 2): the LP tower marks the own battle's leaks live as its enemies enter the blue
// gate — the settled lp stays until settlement, in red with a −min(lpCapPerRound, counted leaks) tick (GitHub #479: the
// official keeps the current value until settlement), 联防中 while a 联防 may still save part of it (liveLp;
// the leaks come from the local battle runner, else m.public players[].pendingLp). 联防 (user playtest #6 item 7; PRTS
// 卫戍协议/帮助 "防卫失败的玩家可通过上方信息栏确认自身所属敌人的剩余数量"): a leaker's phase capsule carries the official
// runner tag ×N (research 09 `tag_miss`; art ui/battle bg_miss_enemy [ASSUMED]) = its enemies still standing on the 联防
// field, uncapped and live — falling as the helpers kill them, rising when one splits or summons (the local 联防
// replica's runner state().uniteLeft, else m.public players[].uniteLeft); the LP tower marks lp with −min(lpCapPerRound, N).
// The same MissTag sits in the leakers' team rows (ui/teamPanel.js), its tooltip naming the teammate there (missTip).
// Phase changes play a short scene over the capsule (capsuleFxKind: kettles at 回合开始, the robot meeting the enemy at
// 作战 / 联防) with the official hudPanel/trans_* sprites, as the event's top bar does (video 7:55–8:41); [ASSUMED] the
// placement, sizes and timings, estimated frame by frame from that footage.
// 准备就绪 is refused while the temp overflow row (临时整备区) holds pieces: the reason shows under the button
// (user playtest #3 item 3; the row's own label is ui/underframe.js TempRowNotice).

import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { PHASE, DIFFICULTY_NAMES, DIFFICULTY_COLORS } from '../../../shared/constants.js';
import { html, Button, Icon, PingPill, FpsPill, Countdown, Tooltip, MicroLabel, DifficultyIcon, Modal, useTicker } from './components.js';
import { Sprite, LpTower, GIcon, LocalSprite } from './gameComponents.js';
import { data, localAsset } from '../data.js';
import { uiUrl } from './assetUrls.js';
import { hd, useHdSprites } from './hdSprites.js';
import { reducedMotion } from './device.js';
import { serverNow } from '../store.js';
import { isCombatPhase, isBossPhase, prepCapsuleLabel, bossFrac, bossPctText, fmtNum, shopBlockReason } from './gameLogic.js';
import { overtimeState, overtimeDrainPerSec, remainAt } from './matchStatus.js';
import { hotkeyLabelOf } from './settings.js';
import { t, tParts, N_ } from '../../../shared/i18n.js';
import { UnofficialMark, ruleLine } from './pluginTag.js';
import { DEFAULT_VERSION, versionById, versionColor } from '../versions.js';
import { TestMark } from './testConsole.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/**
 * 观战席 capsule of the in-match top bar (GitHub #120, PR #120 by @salt-fishes; the spectator seats of community report #26):
 * the room's spectators, which the room screen lists in a strip but the game screen — the route after 开始 — used to hide
 * completely, so a spectator could only be removed before the match or after it. A small eye + the count beside the latency;
 * a tap opens the roster, with the host's ✕ on every row (room.removeSpectator: the server takes it at any time; the removed
 * seat gets room.closed {kicked} and no more frames). Renders nothing while no spectator seat is taken.
 * @param {{ spectators: any[]|null, myId: any, isHost: boolean, onRemove: ((playerId: any) => any)|null }} props
 */
export function SpectatorPill({ spectators, myId, isHost, onRemove }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(null);
  const list = Array.isArray(spectators) ? spectators.filter((s) => s && typeof s === 'object') : [];
  // the roster closes with its last seat (the pill is gone: it must not pop up again for the next spectator)
  useEffect(() => { if (!list.length) setOpen(false); }, [list.length]);
  if (!list.length) return null;
  const remove = async (playerId) => {
    if (!onRemove) return;
    setBusy(playerId);
    try { await onRemove(playerId); } finally { setBusy(null); }
  };
  return html`<${Button} variant="ghost" size="sm" icon="eye" class=${cx('specpill', list.some((s) => s.playerId === myId) && 'is-me')}
      onClick=${() => setOpen(true)} data-testid="spectators" title=${t('观战席')} aria-label=${t('观战席')}>
      <span class="specpill__num num">${list.length}</span>
    <//>
    ${open ? html`<${Modal} open=${true} title=${t('观战席')} micro="SPECTATORS" width="6.4rem" onClose=${() => setOpen(false)}
        actions=${html`<${Button} variant="secondary" onClick=${() => setOpen(false)}>${t('关闭')}<//>`}>
      <ul class="spec__roster" data-testid="spectator-roster">
        ${list.map((s) => html`<li key=${s.playerId} class=${cx('spec__row', s.playerId === myId && 'is-me', s.connected === false && 'is-offline')}>
          <${Icon} name=${s.connected === false ? 'wifiOff' : 'eye'} class="spec__ico" />
          <span class="spec__name">${s.name || t('博士')}</span>
          ${s.playerId === myId ? html`<span class="seat__you">${t('你')}</span>` : null}
          ${isHost && onRemove ? html`<${Button} variant="ghost" size="sm" square=${true} icon="close" loading=${busy === s.playerId} data-testid="spectator-remove"
            onClick=${() => remove(s.playerId)} aria-label=${t('移出观战者 {name}', { name: s.name || '' })} title=${t('移出该观战者')} />` : null}
        </li>`)}
      </ul>
      <p class="spec__hint t-lo">${t('观战者不占博士席位，只能观看；创建者可以把观战者移出，被移出的人不再收到战场画面。')}</p>
    <//>` : null}`;
}

/**
 * Phase capsule: prep label, kills n/m (combat/unite), kills + boss HP bar (boss rounds).
 * @param {{ pub:any, hud:any }} props
 */
export function PhaseCapsule({ pub, hud }) {
  const phase = pub?.phase;
  if (isBossPhase(phase)) {
    // the battle on screen first: its snapshot carries the live pool (the local simulation's own damage on top of the
    // server's b.pool, or the server's 20 Hz stream); m.public.bossHp refreshes at ~1 Hz and lags the leader's death
    const boss = hud?.boss || pub.bossHp || null;
    const frac = bossFrac(boss);
    // [CUSTOM 2026-12-10] (owner: "in battle, show enemies remaining, then boss hp bar, in the same layout as the
    // screenshots i give just now") the plate's boss capsule as the game lays it out: [ the enemy mark + kills ][ the
    // boss mark + its long bar ] — the brackets and the red enemy mark only on the plate (css .ghud__mid.is-boss)
    return html`<div class="capsule capsule--boss" role="status">
      <i class="capsule__brk capsule__brk--l" aria-hidden="true"></i>
      <i class="capsule__foe" aria-hidden="true"></i>
      ${hud?.total != null ? html`<span class="capsule__kills num"><b>${hud.resolved ?? hud.killed ?? 0}</b>/${hud.total}</span>` : null}
      <i class="capsule__brk capsule__brk--mid" aria-hidden="true"></i>
      <${Sprite} k="hudPanel/icon_boss" class="capsule__icon" fallback=${html`<${GIcon} name="skull" class="capsule__icon" />`} />
      <div class="bossbar" title=${boss ? `${fmtNum(boss.hp)} / ${fmtNum(boss.max)}` : t('敌方领袖')}>
        <div class="bossbar__fill" style=${`width:${frac == null ? 100 : frac * 100}%`}></div>
        <span class="bossbar__txt num">${frac == null ? t('敌方领袖') : bossPctText(frac)}</span>
      </div>
      <i class="capsule__brk capsule__brk--r" aria-hidden="true"></i>
    </div>`;
  }
  if (isCombatPhase(phase) || (phase === PHASE.SETTLE && hud?.total != null)) {
    // [CUSTOM 2026-11-26] (owner: "Remove the unite word in top during unite phase, center the enemy number") no 联防 word
    // tag after the count any more (was: <span class="capsule__tag">): icon + count centred as in a normal battle; the
    // coop plate and icon_coop still mark the phase, and the "联防中" note under the LP stays
    return html`<div class=${cx('capsule', 'capsule--combat', phase === PHASE.UNITE && 'capsule--unite')} role="status">
      <${Sprite} k=${phase === PHASE.UNITE ? 'hudPanel/icon_coop' : 'hudPanel/icon_battle'} class="capsule__icon"
        fallback=${html`<${Icon} name="sword" class="capsule__icon" />`} />
      <span class="capsule__kills num"><b>${hud?.resolved ?? hud?.killed ?? 0}</b>/${hud?.total ?? '--'}</span>
    </div>`;
  }
  // [CUSTOM 2026-12-10] (owner: "for take a break, that's the games. Words look too small. I want just BREAK with a coffee
  // mug beside it") the 休整期 label (休息一下, en BREAK) beside a mug; the other prep labels keep the game's icon_rest
  const label = prepCapsuleLabel(phase);
  const rest = label === t('休息一下');
  return html`<div class=${cx('capsule', 'capsule--prep', rest && 'capsule--rest')} role="status">
    ${rest ? html`<${Icon} name="mug" class="capsule__icon capsule__mug" />`
      : html`<${Sprite} k="hudPanel/icon_rest" class="capsule__icon" fallback=${html`<${Icon} name="rook" class="capsule__icon" />`} />`}
    <span class="capsule__label">${label}</span>
  </div>`;
}

/**
 * The phase capsule's motion when the phase changes (the event's top bar, video 7:55–7:58 and 8:32–8:41), drawn with the
 * official hudPanel/trans_* sprites:
 *   wait   回合开始 — three kettles (trans_cup) drop in one by one and bob; the capsule's words wait under them;
 *   rest   休整期 / 机变 right after it — the kettles fly up, the icon rises from below, the words slide out beside it;
 *   clash  作战 — the robot with its sword (trans_batte1 / 2) drops in, the enemy (trans_worm1) hops in from the right;
 *          where they meet the two crossed swords flash up, 开始作战 slides out of them, then the kills counter rises in;
 *   unite  联防 — the same in orange (trans_coop1 / 2) with two enemies (trans_worm2); the robot turns into the two 联防
 *          faces (trans_coop4 / 3) before the swords, 联防开始;
 *   enter  any other phase — the capsule's content rises in.
 * null: nothing (no phase, the result). [ASSUMED] rest after 回合开始 only: the footage shows that one step briefly.
 * @param {string|null|undefined} phase @param {string|null|undefined} prev the phase before it
 * @returns {'wait'|'rest'|'clash'|'unite'|'enter'|null}
 */
export function capsuleFxKind(phase, prev) {
  if (!phase || phase === PHASE.RESULT) return null;
  if (phase === PHASE.ROUND_START) return 'wait';
  if (phase === PHASE.COMBAT) return 'clash';
  if (phase === PHASE.UNITE) return 'unite';
  if (prev === PHASE.ROUND_START && (phase === PHASE.PREP || phase === PHASE.SP_DRAFT)) return 'rest';
  return 'enter';
}

const CAP_ART = ['cup', 'batte1', 'batte2', 'coop1', 'coop2', 'coop3', 'coop4', 'worm1', 'worm2'].map((n) => `hudPanel/trans_${n}`);

/** Whether every scene sprite has loaded (preloadCapsuleArt): null = not fetched yet, false = missing or still loading. */
let capsuleArt = null;

/**
 * Fetch the scenes' sprites when the match screen opens (TopBar, once per page): a scene lasts 2–3 s, too short to wait
 * for its images the first time. The scenes play only once all of them have loaded — without the art pack every phase
 * change only rises in (no drawn stand-ins).
 */
function preloadCapsuleArt() {
  if (capsuleArt !== null || typeof Image !== 'function') return;
  capsuleArt = false;
  const assets = data.get('assets');
  const urls = CAP_ART.map((k) => uiUrl(assets, k));
  if (!urls.every(Boolean)) return;
  let left = urls.length;
  for (const src of urls) {
    const img = new Image();
    img.onload = () => { left -= 1; if (left === 0) capsuleArt = true; };
    img.onerror = () => { left = -1; };
    img.src = src;
  }
}

/**
 * Which capsule scene to play: a new one at every phase (or round) change; nothing on the first render (a reload or a
 * late join lands mid-phase) or with reduced motion. `seq` re-keys the capsule so its CSS motion restarts.
 * `held`: the HUD is hidden under 协议启动！ (screens/game.js hudIn 'wait') — a change meanwhile waits and plays when the
 * HUD comes in, so the first round's 回合开始 kettles are seen even when 协议启动！ outlasts the start of 回合开始.
 * @param {string|undefined} phase @param {number|undefined} round @param {boolean} [held]
 */
function useCapsuleFx(phase, round, held = false) {
  const ref = useRef({ key: null, phase: null, kind: null, seq: 0 });
  const s = ref.current;
  const key = `${phase}:${round}`;
  if (s.key !== key && !(held && s.key !== null)) {
    const kind = s.key === null || reducedMotion() ? null : capsuleFxKind(phase, s.phase);
    s.kind = kind && kind !== 'enter' && capsuleArt !== true ? 'enter' : kind;
    s.key = key;
    s.phase = phase;
    s.seq += 1;
  }
  return s;
}

const trans = (n, cls) => html`<${Sprite} k=${`hudPanel/trans_${n}`} class=${cls} />`;

/** The scene over the capsule (official sprites); the capsule's own content waits under it (css/screens/game.css). */
function CapsuleScene({ kind }) {
  if (kind === 'wait' || kind === 'rest') {
    return html`<span class=${`capfx capfx--${kind}`} aria-hidden="true">
      ${[0, 1, 2].map((i) => html`<span key=${i} class="capfx__k" style=${`--i:${i}`}>${trans('cup')}</span>`)}
    </span>`;
  }
  const unite = kind === 'unite';
  const c = unite ? 'coop' : 'batte';
  return html`<span class=${`capfx capfx--${kind}`} aria-hidden="true">
    <span class="capfx__meet">
      <span class="capfx__us">
        ${/* [CUSTOM 2026-12-10] (owner: "The unite message with swords blocks the little people animation") the official
           trans_coop clip ([uc]autochessbattle.ab): the robot's face turns worried (char → char_fraid, coop3) and its sword
           flies off, then the 联防 buddy (char_coop, coop4) pops up at its left; was both faces at once, swapped for the
           robot just before the swords */ ''}
        <span class="capfx__bot">${trans(`${c}2`, 'capfx__sword')}${trans(`${c}1`, 'capfx__body')}${unite ? trans('coop3', 'capfx__fraid') : null}</span>
        ${unite ? html`<span class="capfx__buddy">${trans('coop4', 'capfx__face')}</span>` : null}
      </span>
      <span class="capfx__foe">${trans(unite ? 'worm2' : 'worm1')}</span>
    </span>
    <span class="capfx__clash">
      ${/* [CUSTOM 2026-12-10] (owner: "For the unite symbol change the swords to handshake, swords is already battle") */ ''}
      ${unite ? html`<span class="capfx__swords capfx__hands"><${Icon} name="handshake" class="capfx__shake" /></span>`
        : html`<span class="capfx__swords capfx__blades"><${Icon} name="swords" class="capfx__crossed" /></span>`}
      ${/* [CUSTOM 2026-11-26] (owner: "The animation word for unite start is too long and doesn't fit, instead just say unite")
         the 联防 scene's word is the phase's name alone (联防 / Unite), as the capsule's tag was; was 联防开始 */ ''}
      <b class="capfx__word">${unite ? t('联防') : t('开始作战')}</b>
    </span>
  </span>`;
}

/**
 * Tooltip of a MissTag: the own tag speaks to the player ("你漏过的…"), a teammate's row names that teammate (the viewer
 * may be one of the helpers fighting those enemies).
 * @param {number} n enemies still standing @param {string|null} [name] the leaker's name (null = the viewer)
 */
export function missTip(n, name = null, through = false) {
  // [CUSTOM 2026-11-27] a normal battle's tag (`through`): the enemies through the blue gate so far this round
  if (through) return name ? t('{name}：本回合已有 {n} 个敌人进入蓝门', { name, n }) : t('本回合已有 {n} 个敌人进入蓝门', { n });
  if (n > 0) return name ? t('{name} 漏过的敌人还剩 {n} 个（联防中）', { name, n }) : t('你漏过的敌人还剩 {n} 个（队友正在迎战）', { n });
  return name ? t('{name} 漏过的敌人已全部被击倒', { name }) : t('你漏过的敌人已全部被击倒');
}

/**
 * The official escaped-enemy tag (research 09: the 联防 capsule's orange runner tag ×N, node `tag_miss`; drawn with
 * ui/battle `bg_miss_enemy` — [ASSUMED] that sprite is its art: an orange pill with a runner and ×, the number after it):
 * during 联防 a leaker's enemies still standing on the 联防 field (user playtest #6 item 7) — the own in the phase capsule
 * and the own team row, a teammate's in that teammate's row (`name`). CSS look-alike without the art.
 * @param {{ n: number, name?: string|null }} props name: the leaker's name on a teammate's row (null = the viewer)
 */
export function MissTag({ n, name = null, through = false }) {
  const v = Math.max(0, Math.trunc(Number(n) || 0));
  const art = localAsset('ui/battle', 'bg_miss_enemy');
  // [CUSTOM 2026-11-26] (owner: "the enemies leaked icon change it to the same style as pending lp loss, with the faded
  // color back, remove the border. Keep the current running man and color. For both top bar and player") the pill art is
  // no longer the tag's background (its bordered dark pill went): the tag is the pending-LP plate's feathered shape in its
  // own colour (css .misstag::before, masked by bg_lose_hp), and only the art's orange runner × is kept — cut out of
  // bg_miss_enemy at run time (missRunnerKey) into --miss-runner; the skull glyph stays the stand-in without the art
  if (art) missRunnerKey(art);
  return html`<span class=${cx('misstag', art && 'has-art', v === 0 && 'is-clear')} data-testid="miss-tag"
      title=${missTip(v, name, through)} aria-label=${through ? t('进入蓝门的敌人 {v}', { v }) : t('剩余敌人 {v}', { v })}>
    ${art ? html`<span class="misstag__run" aria-hidden="true"></span>`
      : html`<span class="misstag__icon" aria-hidden="true"><${GIcon} name="skull" />×</span>`}<b class="misstag__n num">${v}</b>
  </span>`;
}

/** The art URL whose runner × has been (or is being) cut out into --miss-runner. */
let missRunnerFor = null;

/**
 * [CUSTOM 2026-11-26] Pixel key of bg_miss_enemy's runner × (owner: "keep the current running man and color"): the art's
 * glyph is a saturated orange (blue channel ~45, green/red ~.46) on a dark brown fill (blue ~6) inside a tan border (blue
 * 0–16, green/red ~.32 or no blue at all) — alpha from the blue channel, the border's low green/red ratio dropped. Pure.
 * @param {number} r @param {number} g @param {number} b @param {number} a 0–255
 * @returns {number} the glyph's alpha 0–255
 */
export function missRunnerAlpha(r, g, b, a) {
  if (!(r > 0) || g / r < 0.4) return 0;
  return Math.round(Math.max(0, Math.min(1, (b - 10) / 34)) * a);
}

/**
 * Cuts the runner × (the art's left part: x 13–55 %, y 0–83 %) out of bg_miss_enemy once per art URL, in the art's own
 * orange, and hands it to CSS as `--miss-runner` on the root (a data URL — the game art itself never enters the code).
 * @param {string} url
 */
function missRunnerKey(url) {
  if (missRunnerFor === url || typeof document === 'undefined' || typeof Image === 'undefined') return;
  missRunnerFor = url;
  const img = new Image();
  img.onload = () => {
    try {
      const sx = Math.round(img.naturalWidth * 0.13), sw = Math.round(img.naturalWidth * 0.42), sh = Math.round(img.naturalHeight * 0.83);
      const c = document.createElement('canvas');
      c.width = sw; c.height = sh;
      const g = c.getContext('2d');
      g.drawImage(img, sx, 0, sw, sh, 0, 0, sw, sh);
      const d = g.getImageData(0, 0, sw, sh);
      const px = d.data;
      let x0 = sw, x1 = -1, y0 = sh, y1 = -1;
      for (let i = 0; i < px.length; i += 4) {
        const al = missRunnerAlpha(px[i], px[i + 1], px[i + 2], px[i + 3]);
        px[i] = 255; px[i + 1] = 117; px[i + 2] = 50; px[i + 3] = al >= 24 ? al : 0;
        if (px[i + 3]) { const p = i / 4, x = p % sw, y = (p - x) / sw; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      }
      if (x1 < 0) return;
      g.putImageData(d, 0, 0);
      const o = document.createElement('canvas');
      o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
      o.getContext('2d').drawImage(c, x0, y0, o.width, o.height, 0, 0, o.width, o.height);
      document.documentElement.style.setProperty('--miss-runner', `url("${o.toDataURL('image/png')}")`);
      document.documentElement.style.setProperty('--miss-runner-ar', String(o.width / o.height));
    } catch { /* a tainted or broken image: the tag keeps its number on the plate */ }
  };
  img.src = url;
}

// ---- live LP of the own battle (user playtest #3 item 2) --------------------------------------------------------

/** Phases whose leaks are still to be charged at settlement (normal rounds: the own battle, then 联防). */
const LEAK_PHASES = new Set([PHASE.COMBAT, PHASE.UNITE]);

/**
 * LP a round's leaks cost at settlement — the server rule (server/match/match/settle.js): min(lpCapPerRound, counted
 * leaks), never negative.
 * @param {number} leaks counted leaks so far
 * @param {number} [cap] data/config.json lpCapPerRound
 */
export function pendingLoss(leaks, cap = 10) {
  const n = Math.max(0, Math.trunc(Number(leaks) || 0));
  const c = Number(cap) > 0 ? Math.trunc(Number(cap)) : 10;
  return Math.min(c, n);
}

/**
 * Counted leaks of the own battle so far from its two sources: the local runner's count (state().leaks of the own
 * field — authoritative or a display replica) and the server's m.public players[].pendingLp (the authority's b.progress,
 * ~1 Hz; the recorded result in 联防). Both only grow during a round, so the further one wins: a display replica stands
 * still while the player watches a teammate's field (the server's count moves on), the server's lags the local one by
 * up to a second. Missing / invalid values count as 0.
 * @param {any} local @param {any} server
 */
export function ownLeaks(local, server) {
  const n = (v) => (Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0);
  return Math.max(n(local), n(server));
}

/**
 * A leaker's enemies still standing on the 联防 field from its two sources (user playtest #6 item 7): the local 联防
 * replica's count (runner state().uniteLeft[own id] — the same deterministic battle the player is watching, so the tag
 * matches the field on screen) and the server's m.public players[].uniteLeft (the authority's b.progress, ~1 Hz; exact
 * once the field is done). The count falls as the helpers strike enemies down and rises when one splits or summons, so
 * neither source bounds the other: the replica wins while it runs, the server's value fills in without one (not loaded
 * yet, not on screen). null when neither is known (not a leaker, or nothing yet).
 * @param {any} local @param {any} server
 * @returns {number|null}
 */
export function uniteRemaining(local, server) {
  for (const v of [local, server]) if (Number.isFinite(v) && v >= 0) return Math.trunc(v);
  return null;
}

/**
 * The own LP while a normal round's battle runs: the loss its counted leaks will cost is marked at once (red, −N) instead
 * of only at settlement — the number itself keeps the settled LP until settlement (GitHub #479: the official shows the
 * current value, not the deduction, until the round settles). `base` — kept by the caller between renders — is the
 * settled m.private state the pending loss applies to: { round, lp, statsLeaks } as first seen in the round's COMBAT / 联防. The pending part is
 * dropped as soon as the settlement lands — m.private lp or stats.leaks changed (Match.flush sends m.private before the
 * SETTLE m.public) — or the phase leaves COMBAT / UNITE or the round changes, so the loss is never subtracted twice.
 * 联防 (UNITE): a leaker finally loses min(cap, the survivors of the 联防 battle that came from them); `uniteLeft` (its
 * enemies still standing, uniteRemaining — user playtest #6 item 7) replaces the own battle's count, so the loss falls
 * live as the helpers kill them, marked `unite` (联防中) with `left` = that uncapped number for the ×N tag. Without
 * `uniteLeft` (not a leaker, or no count yet) the own battle's count stays on show. The pending part goes when the
 * settlement lands. Boss rounds are not handled here (the merged team LP moves live through b.pool / m.public.teamLp).
 * @param {{ round: any, lp: number, statsLeaks: number|null } | null} base
 * @param {{ phase: string, round: any, lp: any, statsLeaks?: any, leaks?: any, cap?: number, alive?: boolean, uniteLeft?: number|null, uniteThrough?: number|null }} s
 * @returns {{ base: { round: any, lp: number, statsLeaks: number|null } | null, pending: number, shown: number|null, unite: boolean, left: number|null }}
 */
export function liveLp(base, { phase, round, lp, statsLeaks = null, leaks = 0, cap = 10, alive = true, uniteLeft = null, uniteThrough = null }) {
  if (!Number.isFinite(lp)) return { base: null, pending: 0, shown: null, unite: false, left: null };
  if (!LEAK_PHASES.has(phase) || alive === false) return { base: null, pending: 0, shown: lp, unite: false, left: null };
  const sl = Number.isFinite(statsLeaks) ? statsLeaks : null;
  const b = base && base.round === round ? base : { round, lp, statsLeaks: sl };
  const landed = lp !== b.lp || (sl != null && b.statsLeaks != null && sl !== b.statsLeaks);
  const left = phase === PHASE.UNITE && Number.isFinite(uniteLeft) && uniteLeft >= 0 && !landed ? Math.trunc(uniteLeft) : null;
  // [CUSTOM] (user request 2026-10-30) in 联防 the loss counts the leaker's enemies through the objective so far
  // (uniteThrough: nothing until one passes, then up as they do, like the own battle) — `left` stays the ×N tag
  const through = Number.isFinite(uniteThrough) && uniteThrough >= 0 ? Math.trunc(uniteThrough) : 0;
  const pending = landed ? 0 : Math.min(lp, pendingLoss(left != null ? through : leaks, cap));
  // [CUSTOM 2026-11-26] (owner: "the pending enemy on the side is supposed to subtract 1 when the enemy escapes, because it
  // got moved to pending lp loss") the ×N tag counts the leaker's enemies not through yet: uniteLeft (still standing + gone
  // through) minus those through, which the −N now holds
  const notThrough = left != null ? Math.max(0, left - through) : null;
  // [CUSTOM 2026-11-27] (owner: "In solo, not unite, when an enemy passes, the top bar, -N, shows, but xN does not") a
  // normal battle's ×N tag: the enemies through the own blue gate so far (uncapped — the −N stops at the cap), from the
  // first one until the settlement lands
  const combatLeft = phase === PHASE.COMBAT && !landed && Number.isFinite(leaks) && leaks > 0 ? Math.trunc(leaks) : null;
  return { base: b, pending, shown: lp - pending, unite: phase === PHASE.UNITE && (pending > 0 || left != null), left: notThrough ?? combatLeft };
}

/**
 * Tooltip of an LP tower with a pending loss (null without one).
 * @param {number} lp settled LP @param {number} pending @param {{ unite?: boolean, cap?: number }} [opts]
 */
export function pendingTip(lp, pending, { unite = false, cap = 10, left = null } = {}) {
  if (!(pending > 0)) return null;
  if (unite && Number.isFinite(left)) {
    return t('目标生命值 {lp}：联防中，你漏过的敌人还剩 {left} 个；再次通过蓝门的在结算时扣除，目前 {pending} 点（每回合至多 {cap} 点）', { lp, left, pending, cap });
  }
  return unite
    ? t('目标生命值 {lp}：联防中，队友正在迎战你漏过的敌人，结算时按联防后剩余的敌人扣除（至多 {pending} 点）', { lp, pending })
    : pending >= cap ? t('目标生命值 {lp}：本回合已有 {cap} 个以上敌人进入蓝门，结算时扣除 {pending} 点（每回合至多 {cap} 点）', { lp, pending, cap })
      : t('目标生命值 {lp}：本回合已有 {pending} 个敌人进入蓝门，结算时扣除 {pending} 点（每回合至多 {cap} 点）', { lp, pending, cap });
}

// ---- temp overflow row (临时整备区, user playtest #3 item 3) ---------------------------------------------------

/**
 * Pieces waiting in the temp overflow row (m.private temp): how many, and how many are items.
 * @param {any} priv m.private
 * @returns {{ count: number, items: number }}
 */
export function tempInfo(priv) {
  const list = (Array.isArray(priv?.temp) ? priv.temp : []).filter((p) => p && typeof p === 'object');
  return { count: list.length, items: list.filter((p) => p.kind === 'item').length };
}

/** What the temp row asks of the player (the ready button's reason, the row's label). */
export const TEMP_RULE = N_('放入整备区或战场、配发或使用后才能准备就绪；休整期结束时仍留在临时整备区的单位将被销毁');

/** Why 准备就绪 is refused while the temp row holds pieces (null when it is empty). */
export function tempReadyReason(priv) {
  const info = tempInfo(priv);
  return info.count ? t('临时整备区还有 {count} 个单位：{rule}', { count: info.count, rule: t(TEMP_RULE) }) : null;
}

/**
 * Ready toggle (PREP only). Disabled while the temp row holds pieces or a personal choice (教鞭) is open — the reason shows
 * under it (not only on hover): "临时整备区 N 个单位待处理" (user playtest #3 item 3), "请先完成教鞭选择".
 * @param {{ priv:any, onToggle:(ready:boolean)=>void, busy?:boolean, readyCount?:number, total?:number }} props
 */
export function ReadyToggle({ priv, onToggle, busy, readyCount, total }) {
  const ready = !!priv?.ready;
  const temp = tempInfo(priv);
  const choice = !!priv?.personalChoice;
  const reason = !ready ? (choice ? shopBlockReason('ready', { priv, editable: true }) : tempReadyReason(priv) || shopBlockReason('ready', { priv, editable: true })) : null;
  const why = !ready && (choice || temp.count > 0);
  // [CUSTOM 2026-11-20] (owner's request: the game's own top HUD) the official panel_prep_ready when its sprites are in:
  // btn_ready's group_ready (ready_bg, ready_icon ✓, black 准备就绪, the ready_frame outline) and, once pressed, group_cancel
  // (cancel_bg, cancel_icon ✕, dark-grey 取消准备) with its panel_player under it — one panel_prep_ready_player figure per
  // player of the match (player_ready: white at 15 % = not ready, #00FFC4 at 72 % = ready). Else the CSS button as before.
  const official = !!(localAsset('ui/battle', 'ready_bg') && localAsset('ui/battle', 'cancel_bg'));
  const multi = Number.isFinite(total) && total > 1;
  useHdSprites();
  const sprite = (n) => { const u = hd(localAsset('ui/battle', n)); return u ? `url("${u}")` : 'none'; };
  const btn = official
    ? html`<button type="button" class=${cx('prepready', 'tapx', ready && 'is-cancel', busy && 'is-busy')} disabled=${!!reason || busy}
        aria-pressed=${ready ? 'true' : 'false'} aria-describedby=${why ? 'readywrap-why' : undefined} aria-keyshortcuts=${hotkeyLabelOf('ready')} onClick=${() => onToggle(!ready)}
        style=${`--pr-bg:${sprite(ready ? 'cancel_bg' : 'ready_bg')};--pr-frame:${sprite('ready_frame')};--pr-icon:${sprite(ready ? 'cancel_icon' : 'ready_icon')}`}>
        <span class="prepready__bg" aria-hidden="true"></span>
        ${ready ? null : html`<span class="prepready__frame" aria-hidden="true"></span>`}
        <span class="prepready__content"><i class="prepready__icon" aria-hidden="true"></i><span class="prepready__text">${ready ? t('取消') : t('准备就绪')}</span></span>
        ${/* [CUSTOM 2026-11-26] (owner: "remove all hotkey indicators on screen not needed") no "Space" plate under the button
          (here and in the CSS button below): the key still readies (game.js shortcutFor); screen readers get it from
          aria-keyshortcuts, players from 设置 → 快捷键 */ ''}
      </button>`
    : html`<button type="button" class=${cx('readybtn', 'tapx', ready && 'is-on', busy && 'is-busy')} disabled=${!!reason || busy}
      aria-pressed=${ready ? 'true' : 'false'} aria-describedby=${why ? 'readywrap-why' : undefined} aria-keyshortcuts=${hotkeyLabelOf('ready')} onClick=${() => onToggle(!ready)}>
    <span class="readybtn__box">${ready ? html`<${Icon} name="check" />` : null}</span>
    <span class="readybtn__label">${ready ? t('取消准备') : t('准备就绪')}</span>
  </button>`;
  const lit = Math.max(0, Math.min(total | 0, readyCount | 0));
  return html`<div class=${cx('readywrap', official && 'is-official', multi && 'is-multi')}>
    ${reason ? html`<${Tooltip} text=${reason} placement="bottom">${btn}<//>` : btn}
    ${official && ready && multi ? html`<div class="prepready__players" role="img" aria-label=${t('已就绪 {n}/{total}', { n: lit, total })}
        style=${`--pr-pbg:${sprite('player_bg')};--pr-pframe:${sprite('player_frame')};--pr-person:${sprite('player_ready')}`}>
        <i class="prepready__pframe" aria-hidden="true"></i>
        <span class="prepready__people">${Array.from({ length: total }, (_, i) => html`<i key=${i} class=${cx('prepready__person', i < lit && 'is-ready')}></i>`)}</span>
        <i class="prepready__pframe is-r" aria-hidden="true"></i>
      </div>` : null}
    ${why ? html`<span class="readywrap__why" id="readywrap-why" role="status" data-testid="ready-why">
      <${Icon} name="warn" />${choice ? html`<span>${reason}</span>`
        : html`<span>${tParts('临时整备区 {n} 个单位待处理', { n: html`<b class="num">${temp.count}</b>`, count: temp.count })}</span>`}</span>` : null}
    ${!official && multi ? html`<span class="readywrap__count">${t('已就绪')} <b class="num">${readyCount}</b>/<span class="num">${total}</span></span>` : null}
  </div>`;
}

/**
 * Sprite + look of the two 🔍 HUD buttons for a state (pure; tested in test/ui/uiFixes.test.js).
 * @param {{ pen: boolean, penAvail: boolean, infoOpen: boolean }} st
 * @returns {{ left: { sprite: string, back: boolean, label: string, tip: string }, right: { sprite: string, grey: boolean, label: string, tip: string } }}
 */
export function checkButtons({ pen, penAvail, infoOpen }) {
  const left = pen
    ? { sprite: 'btn_check_player_back', back: true, label: t('返回'), tip: t('返回战场') }
    : { sprite: infoOpen ? 'btn_check_player_unfold' : 'btn_check_player_normal', back: false, label: t('本局信息'), tip: t('本局信息（策略 / 禁用盟约 / 干员）') };
  const right = pen
    ? { sprite: 'btn_check_enemy_unfold', grey: true, label: t('返回'), tip: t('返回') }
    : penAvail
      ? { sprite: 'btn_check_enemy', grey: false, label: t('敌方情报'), tip: t('查看即将迎击的敌方单位') }
      : { sprite: 'btn_check_enemy_unfold', grey: true, label: t('敌方情报'), tip: t('休整期可以查看即将迎击的敌方单位') };
  return { left, right };
}

/** One official 🔍 button: the sprite when installed, a CSS look-alike (icon + chevrons) otherwise. */
function CheckBtn({ sprite, cls, label, chev, on, disabled, onClick, testid }) {
  useHdSprites();
  const url = hd(localAsset('ui/battle', sprite));
  return html`<button type="button" class=${cx(cls, 'tapx', url && 'has-sprite', chev && 'is-wide', on && 'is-on')}
      style=${url ? `--chk-sprite:url("${url}")` : ''} aria-label=${label} aria-disabled=${disabled ? 'true' : 'false'}
      data-sprite=${sprite} data-testid=${testid} onClick=${onClick}>
    ${url ? null : html`<${Icon} name="search" />${chev ? html`<span class="enemybtn__chev">${chev}</span>` : null}`}
  </button>`;
}

/**
 * The top bar's faint deco type (official hudPanel/frame_deco_txt*; the same words as text without the art pack).
 * Decoration only: aria-hidden, so a screen reader never reads it.
 * @param {{ k: 'txt1'|'txt2'|'txt3', text: string, side: 'l'|'c'|'r' }} props
 */
function DecoType({ k, text, side }) {
  return html`<span class=${`gtop__deco gtop__deco--${side}`} aria-hidden="true" data-deco=${k}>
    <${Sprite} k=${`hudPanel/frame_deco_${k}`} class=${`gtop__decoimg gtop__decoimg--${k}`} fallback=${html`<span class="gtop__decotxt">${text}</span>`} />
  </span>`;
}

/**
 * The red overtime (DOT) warning of a boss round (pure view of ui/matchStatus.js overtimeState).
 * @param {{ ot: ReturnType<typeof overtimeState> }} props
 */
export function OvertimeWarning({ ot }) {
  if (!ot) return null;
  return html`<div class="otwarn otwarn--drain" role="alert" data-state="drain">
    <span class="otwarn__blood">
      <${LocalSprite} name="blood_icon" class="otwarn__icon" fallback=${html`<${Icon} name="rook" class="otwarn__icon" />`} />
    </span>
    <span class="otwarn__tag">DOT</span>
    <span class="otwarn__txt">${tParts('超时 · 生命值 {n}/秒', { n: html`<b class="num">−${ot.perSec}</b>` })}</span>
    ${ot.lost > 0 ? html`<span class="otwarn__lost">${t('已流失')} <b class="num">${ot.lost}</b></span>` : null}
    <span key=${ot.secs} class="otwarn__tick num" aria-hidden="true">−${ot.perSec}</span>
  </div>`;
}

/** Two-bar pause glyph (the official battle pause button). */
function PauseGlyph() {
  return html`<svg class="pausebtn__glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4.5v16H6zm7.5 0H18v16h-4.5z" /></svg>`;
}

/**
 * Solo pause / resume control (g.pause): pressed while paused.
 * @param {{ paused: boolean, busy?: boolean, onToggle: () => void }} props
 */
export function PauseButton({ paused, busy = false, onToggle }) {
  const label = paused ? t('继续作战') : t('暂停');
  const key = hotkeyLabelOf('ready'); // the ready key pauses a solo battle (Space unless rebound: 设置 → 快捷键)
  return html`<${Tooltip} text=${paused ? t('继续作战（{key}）', { key }) : t('暂停作战（{key}）', { key })} placement="bottom">
    <button type="button" class=${cx('pausebtn', 'tapx', paused && 'is-on', busy && 'is-busy')} aria-pressed=${paused ? 'true' : 'false'}
        aria-label=${label} disabled=${busy} data-testid="pause" onClick=${() => onToggle?.()}>
      ${paused ? html`<${Icon} name="play" class="pausebtn__glyph" />` : html`<${PauseGlyph} />`}
    </button>
  <//>`;
}

/** The official top plate's sprites (autochess_hud_panel group_hud), all present in the client's art. */
const PLATE_SPRITES = ['bg_board', 'bg_circle_left', 'bg_right', 'frame_deco_box', 'frame_left', 'frame_mid_normal', 'frame_mid_boss',
  'frame_deco_txt1', 'frame_deco_txt2', 'frame_deco_txt3', 'bg_round', 'bg_lose_hp', 'bg_rest', 'bg_battle', 'bg_coop', 'boss_bg', 'bg_check_btn'];
function hasPlateArt() { return PLATE_SPRITES.every((n) => localAsset('ui/battle', n)); }
/** The plate's sprites as CSS variables (--s-<name>) for css/screens/game.css .ghud. */
function plateVars() { return PLATE_SPRITES.map((n) => `--s-${n.replace(/_/g, '-')}:url("${hd(localAsset('ui/battle', n))}")`).join(';'); }

/**
 * Top bar. Its centre (PR #643 / #827, the event's top bar, video 8:01): [🔍] in a bracket frame · + · a long thin band
 * with 回合 N on the left half and the LP tower on the right half, the phase capsule as a bevelled plate in the middle
 * · + · [🔍▶▶] in a bracket frame (css/screens/game.css 顶部中栏), with the official deco type above it (hudPanel
 * frame_deco_txt1 / txt3 RHODES ISLAND TERMINAL SERVICE over the halves, frame_deco_txt2 STRONGHOLD PROTOCOL over the
 * plate — [ASSUMED] that placement: txt2 is as wide as the gap in the top edge of frame_mid_normal, the plate's frame;
 * the same words as text without the art pack, hidden from screen readers either way). It comes in as 协议启动！ leaves
 * (screens/game.js `hudIn`; `held` while it waits); the phase capsule plays a scene at each phase change (capsuleFxKind)
 * and the round number flips when it changes ([ASSUMED] the flip and the second + mark: #827's additions, #643 had neither).
 * @param {{ pub:any, priv:any, conn:any, hud:any, total:number|null, drawer:string|null, onExit:Function, onDrawer:(tab:string)=>void,
 *   onReady:(r:boolean)=>void, readyBusy?:boolean, readyCount?:number, playerCount?:number,
 *   pen?:boolean, penAvail?:boolean, onPen?:(on:boolean)=>void, config?: any, frozenAt?: number|null,
 *   pause?: { show: boolean, paused: boolean, busy?: boolean, onToggle: () => void } | null,
 *   live?: { pending: number, unite: boolean, left?: number|null } | null,
 *   spectators?: any[]|null, myId?: any, isHost?: boolean, onRemoveSpectator?: ((playerId: any) => any)|null, held?: boolean }} props
 *   spectators: the room's spectator seats (room.state) — the 观战席 capsule beside the latency (SpectatorPill; the host removes)
 *   room: room.state — a match with gameplay plugins shows the small MOD mark beside the difficulty (DESIGN §32.6)
 *   frozenAt: the server time every clock shows while the solo match is paused (null = live)
 *   live: the own battle's pending LP loss (liveLp): the tower keeps the settled lp and adds a red −N tick, 联防中 during 联防;
 *     `left` (a leaker in 联防): its enemies still standing — the capsule's ×N tag
 *   held: the HUD waits hidden under 协议启动！ — a phase change's capsule scene waits for it (useCapsuleFx)
 *   bossLp: the live merged team LP of a boss round (battle/runner.js state().bossLp), or null
 */
/**
 * [CUSTOM 2026-11-26] The match's difficulty and official version (the default one too) as the room's pill bubbles — its
 * glyph / a book and the name in the bubble's colour on a tint of it — each in a fixed grid cell (css .gtop__grid).
 * @param {{ difficulty: string, version?: string|null }} props
 */
// [CUSTOM 2026-11-26] (owner: "you can omit 'simulation' … only for this bubble") the bubble's names without 模拟 / Simulation;
// the full name stays in its tooltip and everywhere else
const DIFFICULTY_SHORT = Object.freeze({ FUNNY: N_('标准'), NORMAL: N_('险境'), HARD: N_('绝境'), ABYSS: N_('终极') });
function ModeBubbles({ difficulty, version = null }) {
  const full = DIFFICULTY_NAMES[difficulty] ? t(DIFFICULTY_NAMES[difficulty]) : String(difficulty || '');
  const name = DIFFICULTY_SHORT[difficulty] ? t(DIFFICULTY_SHORT[difficulty]) : full;
  const v = versionById(version ?? DEFAULT_VERSION);
  const vname = v ? t(v.label) : '';
  return html`<span class="gtop__cell gtop__bub gtop__diff" style=${`--d-color:${DIFFICULTY_COLORS[difficulty] || 'var(--amber)'}`} title=${full} aria-label=${full} data-testid="hud-difficulty">
      <${DifficultyIcon} difficulty=${difficulty} /><span class="gtop__bubname">${name}</span></span>
    ${v ? html`<span class="gtop__cell gtop__bub gtop__ver" style=${`--pm-color:${versionColor(v.id)}`} data-version=${v.id} data-testid="version-tag"
      title=${t('游戏版本：{name}', { name: vname })} aria-label=${t('游戏版本：{name}', { name: vname })}><${Icon} name="book" /><span class="gtop__bubname">${vname}</span></span>` : null}`;
}

export function TopBar({ pub, priv, conn, hud, total, drawer, onExit, onDrawer, onReady, readyBusy, readyCount, playerCount, pen = false, penAvail = false, onPen = () => {},
  config = null, frozenAt = null, pause = null, live = null, spectator = false,
  spectators = null, myId = null, isHost = false, onRemoveSpectator = null, room = null, held = false, lpOf = null, bossLp = null, tools = null }) {
  useHdSprites();   // ([CUSTOM 2026-12-06] the plate's sprites switch to their sharp copies when ready: ui/hdSprites.js)
  const phase = pub?.phase;
  const boss = isBossPhase(phase);
  // [CUSTOM] `lpOf`: another player's field is on screen — the tower shows THEIR 生命值 (`live` carries their pending loss)
  const ownLp = lpOf ? (Number.isFinite(lpOf.lp) ? lpOf.lp : null) : Number.isFinite(priv?.lp) ? priv.lp : null;
  // boss rounds: the merged team LP — [CUSTOM] (owner's report 2026-11-02) live: the runner's (b.pool, 4 Hz, with the
  // LP the fields simulated here have cost beyond what the server charged so far) when lower than m.public's (~1 Hz)
  const srcLp = boss && Number.isFinite(pub?.teamLp) ? (Number.isFinite(bossLp) ? Math.min(pub.teamLp, bossLp) : pub.teamLp) : ownLp;
  // boss rounds: the overtime warning follows the clock (frozen while paused) — [CUSTOM 2026-11-27] ticked at 20 Hz so the
  // drain's whole seconds land on the clock's second, as the countdown's own (components.js Countdown `battle`)
  const otLive = boss && Number(pub?.overtimeAt) > 0;
  useTicker(otLive && frozenAt == null ? 50 : 0);
  const now = Number.isFinite(frozenAt) ? frozenAt : serverNow();
  const ot = otLive ? overtimeState(pub, now, { perSec: overtimeDrainPerSec(config) }) : null;
  // [CUSTOM 2026-11-27] (owner: "Ensure during boss fight, that the timer, -N, LP, flashes when number decrease, all sync")
  // the overtime drain's points come off the shown LP on the clock's second (overtimeState: whole seconds past
  // m.public.overtimeAt, on the same server clock as the countdown) instead of when the server's next LP reaches this
  // client (m.public ~1 Hz, b.pool 4 Hz, plus the trip); the server's value, which carries the same drain a moment later,
  // only ever takes the number lower (a leak) — or back up when it is higher and no point has come off for 1.5 s (a rise)
  const predRef = useRef({ key: null, lost: 0, shown: null, at: 0 });
  const predKey = boss ? `${phase}:${pub?.round ?? ''}` : null;
  if (predRef.current.key !== predKey) predRef.current = { key: predKey, lost: 0, shown: null, at: 0 };
  let lp = srcLp;
  if (boss && Number.isFinite(srcLp)) {
    const d = predRef.current;
    const lost = ot?.state === 'drain' ? ot.lost : 0;
    if (d.shown == null) { d.shown = srcLp; d.lost = lost; }
    if (lost > d.lost) { d.shown -= lost - d.lost; d.lost = lost; d.at = now; }
    if (srcLp < d.shown || (srcLp > d.shown && now - d.at > 1500)) d.shown = srcLp;
    lp = Math.max(0, d.shown);
  }
  // normal rounds: the leaks of the own battle so far (boss rounds: the team LP above already moves live)
  const pending = !boss && Number.isFinite(lp) && live && live.pending > 0 ? Math.min(lp, live.pending) : 0;
  // [CUSTOM 2026-11-25] (owner: "during boss fight have the red pending lp loss counter be the live lp drain counter")
  // a boss round's −N: the team LP lost since this fight began — the LP first seen in it (raised by a rise)
  const drainRef = useRef({ key: null, from: null });
  const drainKey = boss ? `${phase}:${pub?.round ?? ''}` : null;
  if (drainRef.current.key !== drainKey) drainRef.current = { key: drainKey, from: null };
  if (boss && Number.isFinite(lp) && !(drainRef.current.from >= lp)) drainRef.current.from = lp;
  const drainFrom = boss ? drainRef.current.from : null;
  // [CUSTOM 2026-11-25] (owner: "for the top bar the pending LP should be on right side. With pending enemies on left of lp")
  // 联防's ×N escaped-enemy tag left of the LP (was: under the phase capsule), the −N tick right of it (a boss round's
  // drain tick too)
  // [CUSTOM 2026-11-27] (owner: "In solo, not unite, when an enemy passes … xN does not") a normal battle's too: the
  // enemies through the blue gate so far (liveLp / rowLp `left` in COMBAT)
  const miss = !boss && (phase === PHASE.UNITE || phase === PHASE.COMBAT) && Number.isFinite(live?.left)
    ? html`<${MissTag} n=${live.left} through=${phase === PHASE.COMBAT} name=${lpOf?.name ?? null} />` : null;
  const hidden = phase === PHASE.HIDDEN_CORE || (Number.isFinite(pub?.lastRound) && pub.round > pub.lastRound);
  const roundText = hidden ? '??' : pub?.round > 0 ? String(pub.round) : '--';
  // a spectator seat (no m.private, community report #26) never readies
  const showReady = phase === PHASE.PREP && !spectator && priv?.alive !== false;
  const draining = ot?.state === 'drain';
  const lowLp = (Number.isFinite(lp) && lp - pending <= 5) || draining;
  const cap = Number(config?.lpCapPerRound) > 0 ? Number(config.lpCapPerRound) : 10;
  const frozenSecs = Number.isFinite(frozenAt) ? remainAt(pub?.deadline, frozenAt) : null;
  const battleClock = boss || isCombatPhase(phase);
  const btn = checkButtons({ pen, penAvail, infoOpen: !!drawer });
  const fx = useCapsuleFx(phase, pub?.round, held);
  useEffect(() => { preloadCapsuleArt(); }, []);
  const onLeft = () => (pen ? onPen(false) : onDrawer('info'));
  const onRight = () => (pen ? onPen(false) : penAvail ? onPen(true) : null);
  const legacyCenter = html`
    <div class="gtop__center">
      <span class="gtop__frame gtop__frame--l">
        <${Tooltip} text=${btn.left.tip} placement="bottom">
          <${CheckBtn} sprite=${btn.left.sprite} cls=${cx('gtop__iconbtn', btn.left.back && 'is-back')} label=${btn.left.label}
            chev=${btn.left.back ? '◀◀' : null} on=${!!drawer && !pen} onClick=${onLeft} testid="check-player" />
        <//>
      </span>
      <i class="gtop__plus gtop__plus--l" aria-hidden="true"></i>
      <div class="gtop__band">
        <${DecoType} k="txt1" text="RHODES ISLAND TERMINAL SERVICE" side="l" />
        <${DecoType} k="txt2" text="STRONGHOLD PROTOCOL" side="c" />
        <${DecoType} k="txt3" text="RHODES ISLAND TERMINAL SERVICE" side="r" />
        <div class="gtop__half gtop__half--l">
          <div class="roundbox">
            <span class="roundbox__label">${t('回合')}</span>
            <b class="roundbox__num num" key=${roundText}>${roundText}</b>
          </div>
        </div>
        <div class=${cx('gtop__cap', fx.kind && `is-fx-${fx.kind}`)} key=${`cap${fx.seq}`}>
          <${PhaseCapsule} pub=${pub} hud=${hud} />
          ${fx.kind && fx.kind !== 'enter' ? html`<${CapsuleScene} kind=${fx.kind} />` : null}
        </div>
        <div class="gtop__half gtop__half--r">
          <${LpTower} value=${lp} size="lg" plate=${true} instant=${boss} tone=${lowLp ? 'danger' : boss ? 'team' : null} pending=${pending} drainFrom=${drainFrom} before=${miss}
            count=${boss ? 'team' : lpOf ? `p:${lpOf.id ?? lpOf.name}` : 'me'}
            note=${pending > 0 && live?.unite ? t('联防中') : null}
            tip=${(!boss && lpOf?.name ? `${lpOf.name}: ` : '') + (pendingTip(lp, pending, { unite: !!live?.unite, cap, left: live?.left ?? null }) || t('目标生命值'))} />
        </div>
      </div>
      <i class="gtop__plus gtop__plus--r" aria-hidden="true"></i>
      <span class="gtop__frame gtop__frame--r">
        <${Tooltip} text=${btn.right.tip} placement="bottom">
          <${CheckBtn} sprite=${btn.right.sprite} cls=${cx('enemybtn', btn.right.grey && 'is-grey')} label=${btn.right.label}
            chev=${btn.right.grey ? null : '▶▶'} disabled=${btn.right.grey && !pen} onClick=${onRight} testid="check-enemy" />
        <//>
      </span>
    </div>`;
  // [CUSTOM 2026-11-20] (owner: "You didn't import the alliance bar and top bar from game?") with the client's art, the
  // official top plate (autochess_hud_panel group_hud, css/screens/game.css .ghud) in place of the CSS look-alike above
  const plate = hasPlateArt();
  const capKind = boss ? 'boss' : phase === PHASE.UNITE ? 'coop' : isCombatPhase(phase) || (phase === PHASE.SETTLE && hud?.total != null) ? 'battle' : 'rest';
  const officialCenter = plate ? html`<div class=${cx('gtop__center', 'ghud', boss && 'is-boss')} style=${plateVars()} data-testid="hud-plate">
      <span class="ghud__bg" aria-hidden="true">
        <i class="ghud__circle ghud__circle--l"></i><i class="ghud__circle ghud__circle--r"></i>
        <i class="ghud__board"></i><i class="ghud__dbox ghud__dbox--l"></i><i class="ghud__dbox ghud__dbox--r"></i>
      </span>
      <span class="ghud__frame" aria-hidden="true">
        <i class="ghud__fl"></i><i class="ghud__fr"></i><i class="ghud__fmid"></i>
        <i class="ghud__deco ghud__deco--1"></i><i class="ghud__deco ghud__deco--2"></i><i class="ghud__deco ghud__deco--3"></i>
      </span>
      ${/* [CUSTOM 2026-11-27] (owner: "Boss top HP bar: make sure it fits and doesn't overflow the top bar. Round number is
        currently blocked") the round shows in a boss round too, the boss capsule fitted between it and the LP (css .ghud__mid.is-boss) */ ''}
      <div class="ghud__round roundbox">
        <span class="ghud__rtitle roundbox__label">${t('回合')}</span>
        <b class="ghud__rnum roundbox__num num" key=${roundText}>${roundText}</b>
      </div>
      <div class="ghud__hp">
        ${/* [CUSTOM 2026-11-27] (owner: "Same green fade for top bar LP too please") the tower and number on the player list's
          green plate (LpTower plate; css .lp__plate) */ ''}
        <${LpTower} value=${lp} size="lg" plate=${true} instant=${boss} tone=${lowLp ? 'danger' : boss ? 'team' : null} pending=${pending} drainFrom=${drainFrom} before=${miss}
          count=${boss ? 'team' : lpOf ? `p:${lpOf.id ?? lpOf.name}` : 'me'}
          note=${pending > 0 && live?.unite ? t('联防中') : null}
          tip=${(!boss && lpOf?.name ? `${lpOf.name}: ` : '') + (pendingTip(lp, pending, { unite: !!live?.unite, cap, left: live?.left ?? null }) || t('目标生命值'))} />
      </div>
      <div class=${cx('gtop__cap', 'ghud__mid', `is-${capKind}`, fx.kind && `is-fx-${fx.kind}`)} key=${`cap${fx.seq}`}>
        <${PhaseCapsule} pub=${pub} hud=${hud} />
        ${fx.kind && fx.kind !== 'enter' ? html`<${CapsuleScene} kind=${fx.kind} />` : null}
      </div>
      <span class="ghud__chk ghud__chk--l">
        <${Tooltip} text=${btn.left.tip} placement="bottom">
          <${CheckBtn} sprite=${btn.left.sprite} cls=${cx('gtop__iconbtn', btn.left.back && 'is-back')} label=${btn.left.label}
            chev=${btn.left.back ? '◀◀' : null} on=${!!drawer && !pen} onClick=${onLeft} testid="check-player" />
        <//>
      </span>
      <span class="ghud__chk ghud__chk--r">
        <${Tooltip} text=${btn.right.tip} placement="bottom">
          <${CheckBtn} sprite=${btn.right.sprite} cls=${cx('enemybtn', btn.right.grey && 'is-grey')} label=${btn.right.label}
            chev=${btn.right.grey ? null : '▶▶'} disabled=${btn.right.grey && !pen} onClick=${onRight} testid="check-enemy" />
        <//>
      </span>
    </div>` : null;
  return html`<header class=${cx('gtop', pen && 'is-pen')}>
    <div class="gtop__left">
      <${Button} variant="danger" size="lg" square=${true} icon="exit" onClick=${onExit} aria-label=${t('离开')} title=${t('离开 / 暂离')} class="gtop__exit tapx" />
      <div class="gtop__meta">
        ${/* [CUSTOM 2026-11-26] (owner: "for the ultimate simulation and part 2, use the same style of bubble and text as the lobby
          picking one. so there would be 4 bubbles ping fps then row two ultimate part 2 … the bubbles are in a grid shape
          doesn't move based on text length") a grid of fixed cells: latency | fps / the difficulty | the version in the room's
          pill bubbles (room.css .rs-pill__diff / .rs-pill__ver); ⚙ / ⛶ and the spectators right of the first row */ ''}
        <div class="gtop__grid">
          <${PingPill} ms=${conn?.ping} online=${conn?.status === 'online'} class="gtop__cell" />
          <${FpsPill} class="gtop__cell" />
          <div class="gtop__net">
            ${/* [CUSTOM 2026-11-26] (owner: "move settings and fullscreen to top left, to the right of fps"; then "Make it 2x2 grid
              of buttons and change aesthetic to circle not square, align with the 4 bubbles to the left") the tool buttons in a
              2 × 2 grid of circles, one row per bubble row: ⚙ / ⛶ on top, the bottom two cells free for two more `gtop__tool`s */ ''}
            <div class="gtop__tools">${tools}</div>
            <${SpectatorPill} spectators=${spectators} myId=${myId} isHost=${isHost} onRemove=${onRemoveSpectator} />
          </div>
          ${pub?.difficulty ? html`<${ModeBubbles} difficulty=${pub.difficulty} version=${pub?.version ?? null} />` : null}
        </div>
        ${pub?.test ? html`<${TestMark} class="gtop__test" />` : null}
        <${UnofficialMark} room=${room} compact=${true} class="gtop__mod" />
        ${ruleLine(room?.content?.rules) ? html`<span class="gtop__rules" data-testid="plugin-rules">${ruleLine(room?.content?.rules)}</span>` : null}
      </div>
    </div>

    ${plate ? officialCenter : legacyCenter}

    <div class="gtop__right">
      <div class="gtop__clock">
        ${/* ([CUSTOM 2026-11-27] a battle's clock: ⌈remaining⌉ − 1, 0 through its last second — components.js Countdown) */ ''}
        ${frozenSecs != null
          ? html`<${Countdown} seconds=${frozenSecs} total=${total ?? undefined} size="md" label="PAUSED" battle=${battleClock} />`
          : html`<${Countdown} deadline=${pub?.deadline} total=${total ?? undefined} size="md" battle=${battleClock} />`}
        ${pause && (pause.show || pause.paused) ? html`<${PauseButton} paused=${!!pause.paused} busy=${pause.busy} onToggle=${pause.onToggle} />` : null}
      </div>
      ${/* [CUSTOM] (owner's report 2026-11-17) no overtime banner: its 已流失 count ran half a second apart from the top bar's
        team LP; the drain shows on the LP itself (red, lp--danger) and the round ends when it reaches 0 (bossRounds.js) */ ''}
      ${showReady ? html`<${ReadyToggle} priv=${priv} onToggle=${onReady} busy=${readyBusy} readyCount=${readyCount} total=${playerCount} />` : null}
    </div>
  </header>`;
}

/** DP counter shown at the right edge during combat. */
export function DpCounter({ dp }) {
  if (!Number.isFinite(dp)) return null;
  return html`<div class="dpbox" title=${t('部署费用（再部署消耗）')}>
    <${GIcon} name="dp" class="dpbox__icon" /><b class="num">${Math.floor(dp)}</b><${MicroLabel}>COST</${MicroLabel}>
  </div>`;
}

/** Hook: stable callback ref helper. */
export function useLatest(v) {
  const r = useRef(v);
  r.current = v;
  return r;
}
