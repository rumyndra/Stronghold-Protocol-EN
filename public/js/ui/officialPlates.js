// [CUSTOM 2026-12-08] (owner: "get the remaining banners like simulation interupted, or battle ended N lp lost from
// game's") The client's own round result dialog and run-end dialogs, drawn from its prefabs and clips
// (ui/officialPlateClips.js, baked by tools/ui/official-plates.py from ui/autochess/[uc]autochessbattle.ab) with the
// sprites that tool writes from the same bundle (public/assets/local/ui/oplate/, the local client's art — never in git;
// the English client's text sprite in English):
//   * RoundResultPlate — AutoChessBattleUIRoundResultDialog at SETTLE: panel_perfect with round_result_dialog_perfect
//     when nobody lost LP (作战结束 / 完美作战!), else panel_miss — round_result_dialog_miss with 生命值减少, the blood
//     icon and the viewer's loss, or round_result_dialog_done (the viewer lost none, a teammate did: its line stays out
//     of sight, the title alone). Each panel's robot bobs on its emoji loop. The clip (3 s) fades itself in and out.
//   * EndingPlate — AutoChessBattleUISettleEndingDialog in the last pause before RESULT: its black backdrop (bg, 80 %)
//     and the panel of the run's EndingStatus (m.public.ending, the server's): 1 panel_win_first_boss 卫戍完成！,
//     2 panel_lose_break_one_boss 未能击破隐秘核心, 3 panel_win_all_boss (its words are a sprite, img_text_win_all),
//     4 panel_lose_all_out 模拟中断; the leaders' portraits in boss_img / boss_img_sp
//     (AutoChessSettleEndingBossWidget). Its clip (2–3 s) fades itself in and out.
//   * SelfDeadPlate — self_dead_dialog, the player's own out while the team plays on (协议已失效, 继续观战 / the
//     client's 前往结算 — the player's own settlement at once; this project settles a match only when it ends, so its
//     button leaves the match, 离开模拟, as ui/downedPlate.js's does): battle_lose_you_out_show, then
//     battle_lose_you_out_hide as it closes.
// The words are the client's, the official translation of each language (main_text AUTO_CHESS_BATTLE_ROUND_END /
// _ROUND_END_PERFECT / _ROUND_END_LOST — English "Operation Ends" / "Perfect!" / "Life Points depleted" —,
// AUTO_CHESS_SETTLE_ENDING_NORM_WIN / _HIDE_FAIL / _FAIL, AUTO_CHESS_SELF_DEAD_CAPTION / _KEEP_WATCH).
// Shown only once the clips and every sprite of the plate are in (officialPlateReady): else the CSS box and plates
// stay. Not drawn: the clips' material curves (the crests' shine sweep, the leader ring's shader) and two sprites
// another bundle holds (a small square behind the ✓ and a flash on the leader's ✓). The 1280 × 720 design: 1 px =
// 10.8 / 720 rem (the screen height / 10.8 per rem), its centre on the screen's.
import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { TransPlate } from './transPlate.js';
import { data, getBoss } from '../data.js';
import { enemyIconUrl } from './assetUrls.js';
import { t } from '../../../shared/i18n.js';

const UNIT = 10.8 / 720;
const art = (name) => `/assets/local/ui/oplate/${name}.png`;

/** The baked plates (ui/officialPlateClips.js, imported on first use): null = not asked, a Promise while loading. */
let clips = null;
/** Per plate key: true once every sprite it draws has loaded. */
const ready = new Map();

/** A clip of a baked plate as ui/transPlate.js takes it. */
function clipOf(plate, name) {
  const c = plate.clips[name];
  return { clip: name, length: c.length, fps: c.fps, nodes: plate.nodes, tracks: c.tracks };
}

/** The sprites a plate draws (its unresolved ones left out). */
export function plateSprites(plate) {
  return [...new Set(Object.values(plate.nodes).filter((n) => n.sprite && !n.graphicOff).map((n) => n.sprite))];
}

function preloadPlate(key, plate) {
  if (ready.has(key) || typeof Image !== 'function') return;
  const urls = plateSprites(plate).map(art);
  ready.set(key, false);
  if (!urls.every(Boolean)) return;
  let left = urls.length;
  for (const src of urls) {
    const img = new Image();
    img.onload = () => { left -= 1; if (left === 0) ready.set(key, true); };
    img.onerror = () => { left = -1; };
    img.src = src;
  }
}

/** Fetch the clips and the sprites when the match screen opens (screens/game.js, once per page); a plate whose sprites
 *  do not load (tools/ui/official-plates.py not run on this server) stays off. */
export function preloadOfficialPlates() {
  if (clips !== null) return;
  clips = import('./officialPlateClips.js').then((m) => {
    clips = m;
    for (const k of ['PERFECT', 'MISS', 'WIN_FIRST', 'LOSE_BREAK_ONE', 'WIN_ALL', 'LOSE_ALL_OUT', 'SELF_DEAD']) preloadPlate(k, m[k]);
  }, () => { clips = false; });
}

/** Whether plate `key` can be drawn now (its clips and every sprite in). */
export const officialPlateReady = (key) => !!clips && typeof clips === 'object' && !(clips instanceof Promise) && ready.get(key) === true;

/** The plate key of a round result kind (gameLogic roundResultView). */
export const roundPlateKey = (kind) => (kind === 'perfect' ? 'PERFECT' : 'MISS');
/** The plate key of an EndingStatus 1–4, or null. */
export const endingPlateKey = (status) => ({ 1: 'WIN_FIRST', 2: 'LOSE_BREAK_ONE', 3: 'WIN_ALL', 4: 'LOSE_ALL_OUT' })[status] || null;
/** The client's sound of an EndingStatus (AutoChessBattleUISettleEndingDialog._PlayAudio). */
export const endingSfx = (status) => ({ 1: 'killBossNormal', 2: 'killBoss', 3: 'killBossAll', 4: 'disconnect' })[status] || null;

/** The design canvas (1280 × 720 px) scaled down to fit a screen narrower than 16:9 at the root font size. */
function useFit() {
  const calc = () => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return 1;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    return Math.min(1, window.innerWidth / (1280 * UNIT * rem), window.innerHeight / (720 * UNIT * rem));
  };
  const [fit, setFit] = useState(calc);
  useEffect(() => {
    const on = () => setFit(calc());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return fit;
}

/** The plate's 1280 × 720 stage, centred on the screen. */
function Stage({ children }) {
  const fit = useFit();
  return html`<div class="oplate__stage" style=${`width:${(1280 * UNIT).toFixed(4)}rem;height:${(720 * UNIT).toFixed(4)}rem;transform:translate(-50%,-50%) scale(${fit.toFixed(4)})`}>${children}</div>`;
}

/** Unmount after `ms` (the clip's own length: it fades itself out). */
function useDone(ms, onDone) {
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const id = setTimeout(() => done.current?.(), ms);
    return () => clearTimeout(id);
  }, []);
}

/**
 * The round result dialog. `kind` / `lost`: gameLogic roundResultView.
 * @param {{ kind: 'perfect'|'done'|'miss', lost?: number, onDone?: Function }} props
 */
export function RoundResultPlate({ kind, lost = 0, onDone }) {
  const plate = kind === 'perfect' ? clips.PERFECT : clips.MISS;
  const name = kind === 'perfect' ? 'round_result_dialog_perfect' : kind === 'miss' ? 'round_result_dialog_miss' : 'round_result_dialog_done';
  const clip = clipOf(plate, name);
  const loop = { clip: clipOf(plate, kind === 'perfect' ? 'round_result_dialog_perfect_emoji_loop' : 'round_result_dialog_miss_emoji_loop'), at: 'panel_left/emoji' };
  useDone(Math.round(clip.length * 1000), onDone);
  const desc = kind === 'perfect' ? t('完美作战!') : t('生命值减少');
  const texts = {
    'panel_right/text_title': t('作战结束'),
    'panel_right/mask_desc/text_desc': desc,
    'panel_right/mask_desc/text_desc/text_blood': kind === 'miss' ? String(lost) : '',
  };
  const said = kind === 'miss' ? `${t('作战结束')} · ${t('生命值减少 −{n}', { n: lost })}` : kind === 'perfect' ? `${t('作战结束')} · ${desc}` : t('作战结束');
  return html`<div class="oplate oplate--round" role="status" aria-live="polite" aria-label=${said} data-testid="round-result-plate" data-kind=${kind}>
    <${Stage}><${TransPlate} clip=${clip} loop=${loop} unit=${UNIT} texts=${texts} art=${art} fill=${true} shrink=${true} /><//>
  </div>`;
}

/** A leader's portrait (its enemy icon), or null. */
function bossIcon(bossId) {
  const b = bossId ? getBoss(bossId) : null;
  return b?.enemyKey ? enemyIconUrl(data.get('assets'), b.enemyKey) : null;
}

/**
 * The run-end dialog of EndingStatus `status` (1–4).
 * @param {{ status: number, bossId?: string|null, hiddenBossId?: string|null, onDone?: Function }} props
 */
export function EndingPlate({ status, bossId = null, hiddenBossId = null, onDone }) {
  const key = endingPlateKey(status);
  const plate = clips[key];
  const clip = clipOf(plate, Object.keys(plate.clips)[0]);
  useDone(Math.round(clip.length * 1000), onDone);
  const words = { 1: t('卫戍完成！'), 2: t('未能击破隐秘核心'), 3: `${t('击败了{who}！', { who: t('全部领袖') })}`, 4: t('模拟中断') }[status];
  const texts = status === 3 ? null : { 'group_main/text_desc': words };
  const images = {};
  if (plate.nodes['boss_info/bg/boss_img']) images['boss_info/bg/boss_img'] = bossIcon(bossId);
  if (plate.nodes['boss_info_sp/bg/boss_img_sp']) images['boss_info_sp/bg/boss_img_sp'] = bossIcon(hiddenBossId);
  return html`<div class="oplate oplate--end" role="status" aria-live="polite" aria-label=${words} data-testid="ending-plate" data-status=${status}
      style=${`--oplate-ms:${Math.round(clip.length * 1000)}ms`}>
    <i class="oplate__dim"></i>
    <${Stage}><${TransPlate} clip=${clip} unit=${UNIT} texts=${texts} images=${images} art=${art} fill=${true} shrink=${true} /><//>
  </div>`;
}

/** The out dialog's hide clip length (ms): the dialog closes after it. */
export const selfDeadHideMs = () => Math.round((clips?.SELF_DEAD?.clips?.battle_lose_you_out_hide?.length || 0.27) * 1000);

/**
 * The player's own out: 协议已失效 with 继续观战 (closes it) and 离开模拟 (`onQuit`, in the client's 前往结算 place).
 * @param {{ onClose: Function, onQuit: Function }} props
 */
export function SelfDeadPlate({ onClose, onQuit }) {
  const [hiding, setHiding] = useState(false);
  const plate = clips.SELF_DEAD;
  const clip = clipOf(plate, hiding ? 'battle_lose_you_out_hide' : 'battle_lose_you_out_show');
  const close = (then) => {
    if (hiding) return;
    setHiding(true);
    setTimeout(() => then?.(), selfDeadHideMs());
  };
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') close(onClose); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hiding]);
  const texts = {
    'group_main/text_desc': t('协议已失效'),
    'btn_continue/text_desc': t('继续观战'),
    'btn_end/text_desc': t('离开模拟'),
  };
  const actions = {
    btn_continue: { label: t('继续观战'), onClick: () => close(onClose) },
    btn_end: { label: t('离开模拟'), onClick: () => close(onQuit) },
  };
  // (its backdrop — the prefab's stretched `bg`, black 80 % — covers the whole screen, not only the 16:9 stage)
  return html`<div class="oplate oplate--dead" role="alertdialog" aria-modal="true" aria-label=${t('协议已失效')} data-testid="self-dead-plate">
    <i class=${`oplate__dim${hiding ? ' is-hiding' : ''}`}></i>
    <${Stage}><${TransPlate} key=${clip.clip} clip=${clip} unit=${UNIT} texts=${texts} actions=${actions} images=${{ bg: null }} art=${art} fill=${true} shrink=${true} /><//>
  </div>`;
}
