// 机变 draft overlay (research 06 §4.4 / §11.5) in the official pick screen's look — AutoChessBattleEffectChoosePanel
// (ChoiceView below; [CUSTOM] owner's request 2026-11-16): the family title | description over the notice line, whose
// turn (「当前轮到你决策」 sliding in, or the teammate's name over 正在决策… beside the hourglass) with the countdown — the
// pick order as ✓ / … in the team panel's status cells (spMarks; [CUSTOM 2026-11-27] was on its portraits) — and a 3×2
// grid (solo: 3 cards) of the official cards:
// the icon with its tier badge, the bold name beside it, the effect text under both in a scrolling body, the taker's head
// at the top-right of a taken (grey, striped) card. The effect text is the official rich text of the item / effect
// (items.json / effects.json `descRaw` — the detail card's text — while it says what the server card's plain `desc`
// says: cardText). Picking takes two taps, like buying in the shop (user playtest #4 item 2; research 09 §5
// EventOnFirstClick → EventOnConfirm — the official card_small_select): the first tap on an available card selects it
// (it rises in the white select frame with its glow, the 确认 bar drops in under it), a second tap on the same card — or
// 确认 — sends g.choice; a tap on another card moves the selection, a tap elsewhere or Esc drops it. Cards are buttons
// (Tab / Enter work the same way). While the pick is in flight the card shows a "选择中" strip with a sweeping bar
// (never a spinner over its text — user playtest #3 item 9), dropped as soon as the pick shows in m.public (spBusy
// itself resets when the request settles, ≤ 8 s, or the phase moves on). Untimed drafts (solo, a single-human match:
// sp.untimed) show no countdown and say so.

import { useEffect, useState } from '../../vendor/hooks.module.js';
import { html, Icon, TierChip, Countdown, EliteMark } from './components.js';   // EliteMark: an elite (进阶) item's corner tab ([CUSTOM 2026-11-27])
import { Img, RichText, PlayerAvatar, GIcon } from './gameComponents.js';
import { itemIconUrl, enemyIconUrl, uiUrl } from './assetUrls.js';
import { richTextPlain } from './richText.js';
import { sortedPlayers } from './gameLogic.js';
import { data, localAsset } from '../data.js';
import { t, tName } from '../../../shared/i18n.js';
import { sentText } from './lang.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

const bare = (t) => String(t || '').replace(/\s+/g, '');

/**
 * A card's effect text: the card's own rich text, else the data's rich text (highlighted numbers, 下场作战, set bonuses,
 * line breaks — the detail card's text) while it says what the server's plain `desc` says, else that plain text (a
 * server-side wording the data does not have wins). The server's texts are Chinese: `rawRich` is the record's Chinese
 * rich text they are compared with, `rich` the same record in the current language (the two are one text in Chinese).
 * @param {{ descRaw?: string, desc?: string }} card @param {string} rich items.json / effects.json descRaw
 * @param {string} [rawRich] its Chinese text (data.lookupRaw)
 */
export function cardText(card, rich, rawRich = rich) {
  if (card.descRaw) return rich && card.descRaw === rawRich ? rich : card.descRaw;
  if (rich && (!card.desc || bare(richTextPlain(rawRich || rich)) === bare(card.desc))) return rich;
  return card.desc || rich || '';
}

/**
 * Resolve an sp card to display fields.
 * @param {any} card normalised card ({ idx, takenBy, effectId?, itemId?, id?, name?, desc?, descRaw?, tier?, team?, enemyKey? })
 * @param {string|null} family 'bounty'|'supply'|'shop'|'tactic'
 */
export function resolveSpCard(card, family) {
  const choices = data.get('choices');
  const byEffect = (list, id) => (Array.isArray(list) && id ? list.find((x) => x && x.effectId === id) : null);
  const effectId = card.effectId || (!card.itemId && typeof card.id === 'string' && data.lookup('effects', card.id) ? card.id : null);
  const eff = effectId ? data.lookup('effects', effectId) : null;
  const itemId = card.itemId || (!effectId && typeof card.id === 'string' && data.lookup('items', card.id) ? card.id : null);
  const item = itemId ? data.lookup('items', itemId) : null;
  const rawRich = (itemId && data.lookupRaw('items', itemId)?.descRaw) || (effectId && data.lookupRaw('effects', effectId)?.descRaw) || '';
  const bounty = byEffect(choices?.cards?.bounty, effectId);
  const tactic = byEffect(choices?.cards?.tactic, effectId);
  const m = data.get('assets');
  const kind = card.kind === 'item' || item ? 'item' : card.kind === 'bounty' || bounty || family === 'bounty' ? 'bounty' : 'tactic';
  const enemyKey = card.enemyKey || bounty?.enemyKey || eff?.params?.enemy_id || null;
  const team = card.team ?? tactic?.team ?? (eff?.decoIconId === 'icon_team_buff');
  let icon = null;
  if (item) icon = itemIconUrl(m, item);
  else if (kind === 'bounty' && enemyKey) icon = enemyIconUrl(m, enemyKey);
  else if ((card.tacticKind || tactic?.kind) === 'terrain') icon = uiUrl(m, 'buffIcon/icon_stage_buff');
  else if ((card.tacticKind || tactic?.kind) === 'enemyDebuff') icon = uiUrl(m, 'buffIcon/icon_enemy_debuff');
  else icon = uiUrl(m, `buffIcon/${team ? 'icon_team_buff' : 'icon_player_buff'}`);
  return {
    kind,
    name: tName(card.name) || item?.name || eff?.name || bounty?.name || tactic?.name || t('机变'),
    desc: cardText(card, item?.descRaw || eff?.descRaw || '', rawRich) || item?.desc || eff?.desc || bounty?.desc || tactic?.desc || '',
    tier: Number.isFinite(card.tier) ? card.tier : item?.tier ?? bounty?.tier ?? null,
    icon,
    team: !!team,
    elite: !!item?.isGolden,   // [CUSTOM 2026-11-27] (owner: "Give a discernable look to elite equipment") EliteMark on the icon
    coin: card.coin ?? bounty?.coin ?? eff?.enemyPrice ?? null,
  };
}

/**
 * Whether a card shows the in-flight pick (g.choice sent, no answer yet): only until the pick lands in m.public — the
 * player's pick is known or the card is taken — so it can never outlive the request's effect.
 * @param {number|null} busyIdx @param {{ idx: number, takenBy?: string|null }} card @param {number|null|undefined} mine
 */
export function pickBusy(busyIdx, card, mine) {
  return busyIdx != null && !!card && busyIdx === card.idx && mine == null && !card.takenBy;
}

/**
 * Whether I may pick a card right now: my turn (solo: always), no pick of mine yet, the card free and no pick in flight.
 * @param {any} sp normalizeSp(...) @param {{ idx: number, takenBy?: string|null, soldOut?: boolean } | null | undefined} card
 * @param {{ myId: string, solo: boolean, busyIdx?: number|null }} o
 */
export function cardPickable(sp, card, { myId, solo, busyIdx = null }) {
  if (!sp || !card) return false;
  const myTurn = solo || sp.turnPid === myId;
  return myTurn && sp.pickOf.get(myId) == null && !card.takenBy && !card.soldOut && busyIdx == null;
}

/**
 * Two-tap step of a card tap (like the shop's first tap → confirm): tapping an available card selects it, tapping the
 * selected card again confirms it. A card that cannot be picked changes nothing.
 * @param {number|null} armed the selected card's idx
 * @param {number} idx the tapped card
 * @param {boolean} pickable cardPickable(...) of the tapped card
 * @returns {{ armed: number|null, pick: number|null }} the new selection and the card to send (g.choice) or null
 */
export function spTap(armed, idx, pickable) {
  if (!pickable || !Number.isInteger(idx)) return { armed, pick: null };
  if (armed === idx) return { armed: null, pick: idx };
  return { armed: idx, pick: null };
}

/**
 * The selected card while it can still be picked (my turn, not taken, nothing in flight), else null — a selection
 * never outlives the state that allowed it.
 * @param {number|null} armed @param {any} sp @param {{ myId: string, solo: boolean, busyIdx?: number|null }} o
 */
export function armedCard(armed, sp, o) {
  if (armed == null || !sp) return null;
  const card = sp.cards.find((c) => c && c.idx === armed);
  return cardPickable(sp, card, o) ? armed : null;
}

/**
 * The overlay: keeps the two-tap selection and renders ChoiceView. `onPick(idx)` sends the confirmed card (g.choice).
 * @param {{ pub:any, sp:any, myId:string, solo:boolean, personal?:boolean, onPick:(idx:number)=>void, busyIdx?:number|null, total?:number|null }} props
 */
export function ChoiceOverlay(props) {
  const { sp, myId, solo, busyIdx = null, onPick } = props;
  const [sel, setSel] = useState(null);
  const armed = armedCard(sel, sp, { myId, solo, busyIdx });
  // a selection whose card cannot be picked any more (taken, the turn moved on, a pick in flight) is dropped
  useEffect(() => { if (sel != null && armed == null) setSel(null); }, [sel, armed]);
  useEffect(() => {
    if (armed == null) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setSel(null); };
    // a press anywhere but a card or the confirm button drops the selection — on the window: the overlay lets presses
    // outside its cards through to the game screen ([CUSTOM] owner's report 2026-11-17, game-panels.css .spov--ac)
    const onDown = (e) => {
      const el = e.target;
      if (el && typeof el.closest === 'function' && el.closest('.spcard, .spov__confirm')) return;
      setSel(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown, true);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('pointerdown', onDown, true); };
  }, [armed]);
  if (!sp) return null;
  const tap = (idx) => {
    const card = sp.cards.find((c) => c && c.idx === idx);
    const r = spTap(armed, idx, cardPickable(sp, card, { myId, solo, busyIdx }));
    setSel(r.armed);
    if (r.pick != null) onPick(r.pick);
  };
  return html`<${ChoiceView} ...${props} armed=${armed} onTap=${tap}
    onConfirm=${() => { if (armed != null) tap(armed); }} onDisarm=${() => setSel(null)} />`;
}

/**
 * The pick order as the team panel shows it during a shared draft (the official 悬赏决策: ✓ beside who has picked, •••
 * beside who is deciding): playerId → 'done' | 'turn'. Empty for solo and personal picks.
 * @param {any} sp normalizeSp(...) @param {{ solo: boolean }} o
 * @returns {Map<string, 'done'|'turn'>}
 */
export function spMarks(sp, { solo }) {
  const out = new Map();
  if (!sp || solo || !Array.isArray(sp.order)) return out;
  for (const pid of sp.order) {
    if (sp.pickOf.has(pid)) out.set(pid, 'done');
    else if (sp.turnPid === pid) out.set(pid, 'turn');
  }
  return out;
}

/** The pick screen's sprites (data/assets.json effectChoose/* — the official effectchoose dump —, shopCard/*, and the
 * local client's ui/battle / ui/fx groups for the few the public mirror lacks) as CSS custom properties. */
function artVars(m) {
  const ec = (k) => uiUrl(m, `effectChoose/${k}`);
  const urls = {
    'ac-title': ec('title'), 'ac-grad': ec('bg_grad'), 'ac-lines': uiUrl(m, 'shopCard/repeat_line') || localAsset('ui/battle', 'repeat_line'),
    'ac-card': ec('card_bg_normal'), 'ac-card-grey': ec('card_bg_selected'), 'ac-frame': ec('card_select_frame'),
    'ac-glow': ec('card_select_glow'), 'ac-btn': ec('card_btn_bg'), 'ac-btn-icon': ec('card_btn_icon'),
    'ac-head-bg': ec('avatar_head_bg'), 'ac-head-ring': ec('avatar_head_outline'), 'ac-tip-glow': ec('tip_glow'),
    'ac-deco-glow': ec('deco_glow_top'), 'ac-wait': ec('tip_wait'), 'ac-wait-sand': localAsset('ui/battle', 'tip_wait2'),
    'ac-cost': localAsset('ui/battle', 'cost_bg_1'), 'ac-cost-grey': localAsset('ui/battle', 'cost_bg_2'),
    'ac-fx-glow': localAsset('ui/fx', 'img_uifx_basicglow_01'),
  };
  return Object.entries(urls).filter(([, u]) => u).map(([k, u]) => `--${k}:url("${u}")`).join(';');
}

/** The tier badge of a card (card_small_item common_chess_level: img_chess_level_1 … 6). */
const tierUrl = (m, tier) => (tier >= 1 && tier <= 6 ? uiUrl(m, `shopCard/img_chess_level_${tier}`) || localAsset('ui/battle', `img_chess_level_${tier}`) : null);

/**
 * The overlay's view (pure: no hooks — test/ui renders it as a function). [CUSTOM] (owner's request 2026-11-16: "find
 * and implement the assets animations and sfx and everything for the bounty picking phase, and replace ours") the
 * official AutoChessBattleEffectChoosePanel (ui/autochess/[uc]autochessbattle.ab autochess_battle_effect_choose_panel +
 * card_small_item + card_avatar_item), laid out in its own 1280×720 units (--gp, css/screens/game-panels.css .spov--ac):
 *   - panel_bg: the dark veil (rgba(36,36,36,.45)) over the tiled repeat_line (α .04) under the top gradient (bg_grad);
 *   - group_title: the tinted `title` emblem behind 「name | description」 over the notice line, in the choice event's
 *     colour (data/choices.json events: #35d8b4, the solo `_s` events gold — root_single);
 *   - group_tip: 「当前轮到你决策」 sliding in with its glow (tip_your_turn) or the deciding teammate's name over 正在决策…
 *     beside the hourglass whose sand runs (loop_glass), then the countdown past the divider;
 *   - group_card_small: 307×271 cells, 25×7 apart; each card the bg_normal sprite (a second card peeking behind it), the
 *     86 px icon with the tier badge on its corner, the name (20 px heavy) beside it, the effect text (16 px, 80 % grey)
 *     under both in a scrolling body; a taken / sold-out card switches to bg_selected under grey stripes with the
 *     taker's head (card_avatar_item) at its top-right (card_small_state_switch); the selected card rises 21 px with the
 *     white select_frame and the select_glow behind it and the 确认 bar (btn_certain) dropping in under it
 *     (card_small_select / card_small_unselect);
 *   - special_stage_in: the veil fades in (.067 s), the rest in .2 s while the cards rise 100 px into place (.433 s).
 * The enter sound (ui.ON_MSGBOX_POPUP) and the turn splash with its sound (panel_player_select, ON_ACT1AUTOCHESS_
 * YOURTURN_CIRCLE) are screens/game.js's and ui/turnPopup.js's.
 * @param {{ pub:any, sp:any, myId:string, solo:boolean, personal?:boolean, busyIdx?:number|null, total?:number|null, armed?:number|null,
 *   onTap?:(idx:number)=>void, onConfirm?:()=>void, onDisarm?:()=>void }} props
 */
export function ChoiceView({ pub, sp, myId, solo, personal = false, busyIdx = null, total = null, armed = null, onTap = () => {}, onConfirm = () => {}, onDisarm = () => {} }) {
  if (!sp) return null;
  const fam = data.get('choices')?.families?.[sp.family] || null;
  const rawFam = data.getRaw('choices')?.families?.[sp.family] || null;
  const m = data.get('assets');
  const players = new Map(sortedPlayers(pub).map((p) => [p.playerId, p]));
  const myTurn = solo || sp.turnPid === myId;
  const mine = sp.pickOf.get(myId);
  const turnName = players.get(sp.turnPid)?.name || t('队友');
  const special = /_s$/.test(String(sp.family || ''));
  const timed = personal ? pub?.deadline > 0 : !solo && !sp.untimed;
  const armedCardRec = armed != null ? sp.cards.find((c) => c && c.idx === armed) : null;
  const armedName = armedCardRec ? resolveSpCard(armedCardRec, sp.family).name : null;
  const tip = personal ? html`<span class="spov__turntxt is-mine spac__self spac__self--static"><i class="spac__selfbg" aria-hidden="true"></i><b class="spac__selftxt">${t('从候选中选择一项战术特训')}</b></span>`
    : mine != null ? html`<span class="spov__turntxt is-done"><${Icon} name="check" />${t('已完成选择')}</span>`
    : myTurn ? html`<span class="spov__turntxt is-mine spac__self">
        <i class="spac__selfglow" aria-hidden="true"></i><i class="spac__selfbg" aria-hidden="true"></i>
        <b class="spac__selftxt">${t('当前轮到你决策')}</b><i class="spac__selffx" aria-hidden="true"></i><i class="spac__selfglow2" aria-hidden="true"></i></span>`
    : html`<span class="spov__turntxt is-other"><span class="spov__tw"><b>${turnName}</b><small>${t('正在决策…')}</small></span>
        <span class="spac__glass" aria-hidden="true"><i class="spac__sand spac__sand--top"></i><i class="spac__sand spac__sand--down"></i></span></span>`;
  return html`<div class=${cx('spov', 'spov--ac', armed != null && 'has-armed', personal && 'spov--personal', special && 'is-special')} style=${artVars(m)}
      role="dialog" aria-label=${personal ? t('教鞭选择') : t('机变阶段')}>
    <div class="spov__veil" aria-hidden="true"><i class="spac__lines"></i><i class="spac__grad"></i></div>
    <div class="spov__inner">
      <div class="spac__stage">
      <header class="spov__head">
        <div class="spov__titles">
          <i class="spov__deco" aria-hidden="true"></i>
          <h2 class=${cx('spov__title', special && 'is-special')}><span class="spov__name">${sentText(sp.name, rawFam?.name, fam?.name) || fam?.name || t('机变')}</span><span class="spov__bar">|</span><span class="spac__detail"><span class="spov__desc"><${RichText} text=${sentText(sp.desc, rawFam?.desc, fam?.desc) || fam?.desc || t('选择一项')} /></span>
            <span class="spov__sub">${timed ? (personal ? t('休整期结束时未选择将自动选定') : t('倒计时结束后仍未选定将自动分配')) : t('选择一项（无时间限制）')}${mine == null && myTurn ? t(' · 点击卡牌选中，再次点击确认') : ''}</span></span></h2>
        </div>
        <div class="spov__turn">
          <span class="spac__tip">${tip}</span>
          ${timed ? html`<i class="spac__sep" aria-hidden="true"></i><${Countdown} deadline=${pub?.deadline} total=${total ?? undefined} size="md" />` : null}
        </div>
      </header>
      <div class=${cx('spov__grid', sp.cards.length <= 3 && 'spov__grid--3')}>
        ${sp.cards.map((card) => {
          const r = resolveSpCard(card, sp.family);
          const taker = card.takenBy ? players.get(card.takenBy) : null;
          const can = cardPickable(sp, card, { myId, solo, busyIdx });
          const busy = pickBusy(busyIdx, card, mine);
          const isArmed = can && armed === card.idx;
          const grey = !!(card.takenBy || card.soldOut);
          const takerName = taker ? (card.takenBy === myId ? t('你') : taker.name) : null;
          const cost = Number.isFinite(card.cost) ? card.cost : Number.isFinite(card.price) ? card.price : null;
          const tierSrc = r.kind !== 'bounty' && r.tier ? tierUrl(m, r.tier) : null;
          return html`<div key=${card.idx} class=${cx('spslot', isArmed && 'is-armed', grey && 'is-grey')}>
            <span class="spcard__glow" aria-hidden="true"></span>
            <button type="button" class=${cx('spcard', `spcard--${r.kind}`, grey && 'is-taken', card.takenBy === myId && 'is-mine', can && 'is-pickable', isArmed && 'is-armed', busy && 'is-busy')}
              aria-busy=${busy ? 'true' : undefined} aria-pressed=${can ? String(isArmed) : undefined} disabled=${!can} onClick=${() => can && onTap(card.idx)}
              aria-label=${isArmed ? t('{name}，已选中，再次点击确认', { name: r.name }) : takerName ? t('{name}，{takerName}已选择', { name: r.name, takerName }) : r.name} title=${`${r.name}\n${richTextPlain(r.desc)}`}>
              <span class="spcard__bg" aria-hidden="true"></span>
              <span class="spcard__body">
                <span class="spcard__head">
                  <span class=${r.elite ? 'spcard__icon is-elite' : 'spcard__icon'}><${Img} src=${r.icon} fallback=${html`<${GIcon} name=${r.kind === 'bounty' ? 'target' : 'bolt'} />`} />${r.elite ? html`<${EliteMark} />` : null}</span>
                  ${tierSrc ? html`<img class="spcard__tier" src=${tierSrc} alt=${t('{tier}阶', { tier: r.tier })} draggable="false" />`
                    : r.tier && r.kind !== 'bounty' ? html`<${TierChip} tier=${r.tier} size="sm" class="spcard__tier" />` : null}
                  <span class="spcard__title">
                    <b class="spcard__name">${String(r.name).replace(/\//g, '/\u200b')}</b>
                    ${r.team ? html`<span class="spcard__tags"><span class="spcard__tag spcard__tag--team">${t('全队获得')}</span></span>` : null}
                  </span>
                </span>
                <${RichText} text=${r.desc} class="spcard__desc" />
              </span>
              <span class="spcard__lines" aria-hidden="true"></span>
              <span class="spcard__frame" aria-hidden="true"></span>
              ${cost != null ? html`<span class="spcard__cost"><b class="num">${cost}</b></span>` : null}
              ${taker ? html`<span class="spcard__taker" title=${t('{name} 已选择', { name: taker.name })}><span class="spcard__head-bg"></span><${PlayerAvatar} player=${taker} size="sm" /><span class="spcard__head-ring"></span></span>` : null}
              ${card.soldOut && !taker ? html`<span class="spcard__busy" role="status">${t('库存不足')}</span>` : null}
              ${/* [CUSTOM 2026-11-22] (owner: "remove the 'picking' for during bounty picks") no 选择中 tag while the pick is sent */ ''}
            </button>
            ${isArmed ? html`<button type="button" class="spov__confirm" data-testid="sp-confirm"
                title=${armedName ? t('确认选择「{armedName}」（再次点击卡牌亦可）', { armedName }) : t('确认选择')} onClick=${onConfirm}>
                <i class="spov__confirm-icon" aria-hidden="true"></i><b>${t('确认')}</b></button>` : null}
          </div>`;
        })}
      </div>
      </div>
    </div>
  </div>`;
}
