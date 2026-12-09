// 「轮到你选」 — the splash the 机变 pick screen plays over its cards when the pick comes round to the player:
// [CUSTOM] (owner's request 2026-11-16) the official panel_player_select of autochess_battle_effect_choose_panel
// (ui/autochess/[uc]autochessbattle.ab, its animation panel_your_turn_show, 1.333 s): the dark disc (bg_circle) growing in
// over three wiping teal rings (root_circle, img_uifx_circle), the cube (square_1) dropping in with a squash, its spark
// (square_2) popping, the four crosses (plus) spreading from 158×96 to 248×152 as they turn teal, 轮到你选 over the
// STRONGHOLD PROTOCOL bar (root_bottom) rising in, the two additive glows (img_uifx_basicglow_01) flashing — then it fades
// from 1.167 s. It sits on the card block's centre, in the block's own units (group_card_small: 3 × 307 + 2 × 25 wide),
// pointer-events none — the cards stay usable. screens/game.js shows it with the ON_ACT1AUTOCHESS_YOURTURN_CIRCLE sound
// (AutoChessBattleEffectChoosePanel._PlayPlayerTurnAnim) on a shared draft's own turn and as a solo (独立模拟) draft
// opens — the maintainer's decision of 2026-10-22 (decision 7 of 2026-10-21 extended: as the strategy draft's 请选择策略
// band; [ASSUMED] for solo, the footage shows a co-op draft) —, once the sprites are in (turnPopupArtReady); never with
// prefers-reduced-motion — the draft's header says 当前轮到你决策. Styles: css/screens/game-panels.css (.sptp).
// The cue (the disc and its sound) waits while a phase banner or plate is on screen — the 机变阶段 banner opens every
// 机变 draft, and the disc that started with it played under it, its words hidden (§35.18's leftover) —, at most
// TURN_CUE_WAIT_MS per banner and TURN_CUE_PLATE_WAIT_MS for the round plate still up from ROUND_START (it holds the
// banner back: the wait restarts as each one mounts), so a draft that opens on the player's turn shows the plate, the
// banner, then the disc.
// [ASSUMED] the curves are drawn linear between their keys, the rings' m_wipe_circle as a plain fade; the
// order plate → banner → disc and the wait's bounds (the footage shows a turn coming round mid-draft, not a draft opening).
import { useEffect, useLayoutEffect, useRef } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { uiUrl } from './assetUrls.js';
import { data, localAsset } from '../data.js';
import { t } from '../../../shared/i18n.js';

/** How long the splash stays (panel_your_turn_show's length). */
export const TURN_POPUP_MS = 1333;

/**
 * The longest the cue waits for a phase banner to leave (screens/game.js): the 机变阶段 banner's 1.5 s and its 0.26 s
 * close (components.js PhaseBanner), rounded up — a draft opening on the player's turn has its disc gone ≤ 3 s in.
 */
export const TURN_CUE_WAIT_MS = 1800;

/**
 * The longest the cue waits for the round plate (ui/matchPopups.js RoundPopup: 1.7 s and its 0.28 s leave), rounded up;
 * the banner it held back then gets its own TURN_CUE_WAIT_MS — plate, banner, disc gone ≤ 5 s after the turn at worst.
 */
export const TURN_CUE_PLATE_WAIT_MS = 2000;

const ART = ['effectChoose/bg_circle', 'effectChoose/square_1', 'effectChoose/square_2', 'effectChoose/square_fill_1', 'effectChoose/square_fill_2', 'effectChoose/plus', 'effectChoose/bottom'];

/** Whether every sprite has loaded (preloadTurnPopupArt): null = not fetched yet, false = missing or still loading. */
let turnArt = null;

/** True once the sprites are all in: without them (no art pack) there is no disc, only the 0.3.0 sound and header. */
export const turnPopupArtReady = () => turnArt === true;

/** Fetch the sprites when the match screen opens (screens/game.js, once per page). A missing pack never turns ready. */
export function preloadTurnPopupArt() {
  if (turnArt !== null || typeof Image !== 'function') return;
  turnArt = false;
  const assets = data.get('assets');
  const urls = ART.map((k) => uiUrl(assets, k));
  if (!urls.every(Boolean)) return;
  let left = urls.length;
  for (const src of urls) {
    const img = new Image();
    img.onload = () => { left -= 1; if (left === 0) turnArt = true; };
    img.onerror = () => { left = -1; };
    img.src = src;
  }
}

function Art({ k, class: cls }) {
  const src = uiUrl(data.get('assets'), k);
  return src ? html`<img class=${cls} src=${src} alt="" draggable="false" />` : null;
}

/** The card block's width in its own units (group_card_small: 3 cells of 307, 25 apart). */
const BLOCK_W = 3 * 307 + 2 * 25;

/**
 * The 「轮到你选」 splash; calls onDone when it has played. It centres itself on the pick screen's card block (the
 * prefab's panel_player_select is a child of group_card_small) and takes its scale from it; without one, the screen's.
 * @param {{ onDone?: Function }} props
 */
export function TurnPopup({ onDone }) {
  const ref = useRef(null);
  useEffect(() => {
    const id = setTimeout(() => onDone?.(), TURN_POPUP_MS);
    return () => clearTimeout(id);
  }, []);
  useLayoutEffect(() => {
    const el = ref.current;
    const grid = typeof document !== 'undefined' ? document.querySelector('.spov--ac .spov__grid') : null;
    const r = grid?.getBoundingClientRect?.();
    if (!el || !r || !r.width) return;
    el.style.left = `${r.left + r.width / 2}px`;
    el.style.top = `${r.top + r.height / 2}px`;
    el.style.setProperty('--g', `${r.width / BLOCK_W}px`);
  }, []);
  const glow = localAsset('ui/fx', 'img_uifx_basicglow_01');
  const circle = localAsset('ui/fx', 'img_uifx_circle');
  const plus = uiUrl(data.get('assets'), 'effectChoose/plus');
  const vars = [glow && `--sptp-glow:url("${glow}")`, circle && `--sptp-circle:url("${circle}")`, plus && `--sptp-plus:url("${plus}")`].filter(Boolean).join(';');
  // the crosses are the white plus sprite tinted from white to teal (root_plus/1–4 m_Color): a mask over the colour
  const cross = (pos) => html`<i class=${`sptp__x sptp__x--${pos}`}></i>`;
  return html`<div ref=${ref} class="sptp" style=${vars} role="status" aria-live="assertive" data-testid="turn-popup">
    <div class="sptp__fx" aria-hidden="true">
      <${Art} k="effectChoose/bg_circle" class="sptp__bg" />
      ${circle ? html`<span class="sptp__rings"><i class="sptp__ring sptp__ring--1"></i><i class="sptp__ring sptp__ring--2"></i><i class="sptp__ring sptp__ring--3"></i></span>` : null}
      <span class="sptp__plus">${cross('tl')}${cross('tr')}${cross('bl')}${cross('br')}</span>
      ${glow ? html`<i class="sptp__glow sptp__glow--behind"></i>` : null}
      <span class="sptp__spark"><${Art} k="effectChoose/square_2" class="sptp__img" /><${Art} k="effectChoose/square_fill_2" class="sptp__add" /></span>
      <span class="sptp__cube"><${Art} k="effectChoose/square_1" class="sptp__img" /><${Art} k="effectChoose/square_fill_1" class="sptp__add" /></span>
    </div>
    <span class="sptp__foot">
      <b class="sptp__text">${t('轮到你选')}</b>
      <span class="sptp__bar"><${Art} k="effectChoose/bottom" class="sptp__img" /><i class="sptp__add sptp__baradd" aria-hidden="true"></i></span>
    </span>
    ${glow ? html`<i class="sptp__glow sptp__glow--front" aria-hidden="true"></i>` : null}
  </div>`;
}
