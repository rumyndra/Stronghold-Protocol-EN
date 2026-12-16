// Bottom shop bar (research 06 §11.2 / D3): LEVEL card (upgrade price hex, 升级), 3–5 operator cards
// (tier chip, price hex with discount/markup colours, portrait, bonds — a bond the mode never activates struck through,
// 本局禁用 — class, frozen overlay, sold state,
// merge progress), the item card, the funds card with ✕ 收起; above it 剩余可放置角色, 冻结/解冻 and 刷新.
// Buying and upgrading take two taps (research 09 §5 / §6.5, official `EventOnFirstClick` → `EventOnConfirm` /
// `EventOnUpgrade`): the first tap selects a card — it lifts and enlarges, its detail opens and it shows 确认购买
// (无法购买 + the reason when it cannot be bought) — and a second tap on the same card buys it; the LEVEL card's first
// tap arms 确认升级 and the second upgrades (已满级 at level 6). A tap anywhere else, a shop change or the end of the
// editable phase disarms. A tap anywhere on a card is the card's tap — its 确认购买 strip included (it takes no
// pointer): there is no ⓘ corner (the official cards have none; user playtest #6 item 10 — on phones its invisible
// 44 px touch area covered the card's bottom-right quarter, half the strip, and a second tap there only re-opened the
// detail); a card that cannot be bought right now (the bar is not editable: ready, round start) opens its detail. The
// D / R / F keys stay one-press shortcuts — a 刷新 whose request is still on the wire dims the button and swallows
// further taps and the R key until the reply lands (GitHub #501; the single-flight lives in ui/gameActions.js
// onRefreshBusy, ui/shopBar.js only draws it). There is no drag-to-sell zone: selling is the 出售 +N button of a tapped
// unit's underframe (ui/underframe.js). After a promotion the shop's cards — operators and the equipment slot alike
// (GitHub #617) — are replaced by the 晋升奖励 cards (3 free operators, pick 1 — also two taps) until picked or put off
// (稍后 → the normal shop again + rewardOverlay.js pill);
// a special refresh (凯瑟琳 定向投放's 3 items, 娜仁图亚, 寻呼模块, 信标, 松果) takes the same place under its own name, an
// item slot drawn as an item card (player report #6 after 0.1.0).
// Every operator card shows the skill it will fight with — the player's 干员调配 loadout (m.private.loadout, DESIGN
// §16): the skill icon above the name, mint-framed with 已调配 in its title when it is not the default skill (and the
// module type of an elite card, with its official type icon when the local-client art has it). A chess the player does
// not own (0.2.0 补位, m.private.standIns) shows its stand-in — portrait, name, class and its backup skill, the one that
// fights — with the chess's bonds, tier and price and a small ice 「替补」 mark (the owner's recall of the official mode,
// 2026-10-06; the replaced operator's name is in the mark's title and on the detail card the first tap opens). A 自选
// piece (0.2.0, m.private.diy — a DIY slot the player filled, only ever in its own shop) shows the operator — name,
// portrait, class, the bonds of its factions, the pick's skill and module — with a mint 「自选」 badge.

import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html, Icon, HexBadge, TierChip, Tooltip, MicroLabel } from './components.js';
import { OperatorImage, Img, BondGlyph, CoinGlyph, GIcon, RichText } from './gameComponents.js';
import { priceTone, mergeProgress, mergeTarget, shopBlockReason, chessLoadout, offerHeader, briefingBondTip, ownStandIn, standInLoadout, standInLabel, standInTip, standInForText, ownDiyRecord, diyGetter } from './gameLogic.js';
import { itemIconUrl, profIconUrl, profCardGlyphUrl, garrisonTypeIconUrl, uiUrl, skillIconUrl, skillRecordIconUrl, moduleTypeIconUrl } from './assetUrls.js';
import { data, localAsset } from '../data.js';
import { stableMemo } from './memo.js';
import { hotkeyLabelOf } from './settings.js';
import { useStore } from '../store.js';
import { settingsStore } from './settingsStore.js';
import { t } from '../../../shared/i18n.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/**
 * [CUSTOM] (owner's request 2026-11-09 "find the assets that make up the game's ui for shop, as well as tier numbers,
 * implement and don't show our stand-in") The game's shop sprites (ui/autochess/[uc]autochessbattle.ab prefabs
 * autochess_shop / autochess_shop_card_item / autochess_shop_cost_item → local group ui/battle), handed to the CSS as
 * custom properties on the bar (public/css/screens/game-shop.css draws every layer from them).
 */
export const SHOP_SPRITES = Object.freeze({
  'bg-black': 'bg_black', 'bg-common': 'bg_common', 'repeat-line': 'repeat_line', 'frame-lv1': 'frame_lv1', 'frame-lv2': 'frame_lv2',
  'frame-lv3': 'frame_lv3', 'frame-outline': 'frame_outline', 'card-shadow': 'shadow', 'bg-empty': 'bg_empty', 'cost-1': 'cost_bg_1', 'cost-2': 'cost_bg_2',
  'cost-free': 'cost_free', 'refresh-bg': 'refresh_bg_normal', 'refresh-icon': 'refresh_icon', 'refresh-lock': 'refresh_icon_lock', 'lock-bg': 'bg_lock',
  'frozen-bg': 'frozen_bg_normal', 'frozen-unselect': 'frozen_bg_unselect', 'frozen-icon': 'frozen_icon', 'frozen-icon2': 'frozen_icon2',
  'frozen-lock': 'frozen_icon_lock', 'money-bg': 'bg_money', 'level-word': 'level', 'deco-up': 'deco_up', 'deco-down': 'deco_down',
  'stripe-line': 'stripe_line', 'level-frame': 'frame', 'level-glow': 'frame_glow', 'level-icon': 'icon', 'upgrade-max': 'upgrade_max',
  'upgrade-disable': 'upgrade_disable', 'check-frame': 'check_frame', 'ice-matte': 'ice_matte', 'ice-icon': 'icon_ice', 'shadow-total': 'shadow_total',
  'shadow-right': 'shadow_right', 'close-shadow': 'close_text_shadow', 'icon-x': 'icon_x', 'deco-item': 'deco_item', 'icon-item': 'icon_item',
  'double-check': 'bg_doublecheck1', 'double-check-no': 'bg_doublecheck2', 'open-bg': 'bg_open_1', 'open-shadow': 'bg_open_shadow', 'spine-matte': 'spine_matte',
  'fx-arrow': 'fx_arrow', 'check-frame-fill': 'check_frame_fill', 'icon-dialog': 'icon_dialog', 'bg-close': 'bg_close',
  'check-grad': 'check_grad', 'check-arrow': 'check_arrow',
});

/** [CUSTOM] (owner's report 2026-11-10) the textures of the shop's effect materials, from other local groups:
 * m_triple_sweep / m_card_triple_outline (_BaseTex img_uifx_sweep_03, _Mask_Tex frame_outline_notag) and the level-up
 * burst's img_uifx_alphamask_01 (tools/local-extract jobs ui/fx, ui/battlefx). */
export const SHOP_FX = Object.freeze({
  'fx-sweep': ['ui/fx', 'img_uifx_sweep_03'], 'fx-alphamask': ['ui/fx', 'img_uifx_alphamask_01'], 'fx-outline': ['ui/battlefx', 'frame_outline_notag'],
  // the frozen card's dissolve textures (m_card_frozen _DissolveTex1, m_card_frozen_smoke _Dissolve1_Tex)
  'fx-basicmask': ['ui/fx', 'img_uifx_basicmask_03'], 'fx-dissolve': ['ui/fx', 'uifx_dissolve_2'],
});

/** The bar's custom properties: `--sp-<key>: url(…)` for every sprite the local client has. */
export function shopSkin() {
  return [...Object.entries(SHOP_SPRITES).map(([k, n]) => [k, 'ui/battle', n]), ...Object.entries(SHOP_FX).map(([k, [g, n]]) => [k, g, n])].map(([k, g, n]) => {
    const url = localAsset(g, n);
    return url ? `--sp-${k}:url("${url}")` : '';
  }).filter(Boolean).join(';');
}

/** Whether the shop's effect textures are installed (the merge shimmer replaces the 可晋升 tag then). */
export const shopFx = () => !!(localAsset('ui/fx', 'img_uifx_sweep_03') && localAsset('ui/battlefx', 'frame_outline_notag'));

/** The card's frame of the game (ThreeStateToggle _charLevelFrame): lv1, lv2 when a copy is owned (hasSame), lv3 when the
 * buy completes a merge (canComb) — [ASSUMED] the mapping, from the view model's hasSame / canComb flags. */
export const cardFrame = (copies, willMerge) => (willMerge ? 3 : copies > 0 ? 2 : 1);

/** The folded shop's robot (autochess_shop main_view/fold_mask_spine — a RectMask2D 166 × 181.7, 5.8 from the right and
 * 6.9 above the bottom — holding the SkeletonGraphic `spine`: trap_1096_acshopup, Idle looped, initialFlipX, scale
 * 0.42135 of skeletonData scale 0.01 × 100 px per unit, its origin 43.8 right of and 111.5 below the mask's centre; then
 * `matte`: spine_matte tinted black, 147 × 79 at (10.1, −52.2)). The model comes from the local client (ui/battle). */
export const SHOP_ROBOT = Object.freeze({ skel: 'trap_1096_acshopup.json', anim: 'Idle', flipX: true, scale: 0.42135,
  mask: { w: 166, h: 181.7 }, origin: { x: 83 + 43.8, y: 90.85 - 111.5 } });

/**
 * `bubble`: the folded box's speech bubble. [CUSTOM] (owner's report 2026-11-10 "in shop, the bottom right little guy isn't
 * showing up in ours"): the open shop's funds panel (bg_close, 165 × 181 drawn) shows the same robot at the same place,
 * without the bubble (the owner's PC recording: its head 35 below the panel's top, in the panel's right half, the money
 * badge, the Hide key and Hide over it).
 */
/**
 * [CUSTOM 2026-11-23] (owner: "I see some red frames in frame time when I tap on an operator …") a robot's canvas, once
 * made, is kept for the next box ([CUSTOM 2026-12-16] of any size: resized — `robotApps`, by skeleton): the shop folds and opens
 * as a piece is tapped or dragged, and each time the robot used to build a new WebGL context, its shaders and its
 * skeleton, and throw the old one away. A box that goes stops its ticker and hands the canvas back; at most
 * ROBOT_APPS_MAX are kept ([CUSTOM 2026-12-16] one: the folded box and the funds panel never show at once).
 */
const robotApps = new Map();   // key → { app, busy }
const ROBOT_FPS = 60;   // [ASSUMED] the robot's frames a second (a small idle loop)
/** [CUSTOM 2026-12-16] (owner, Samsung A34: the robot's own canvas cost ~7 fps when a tap opened the operator card — "30fps
 *  on power saving") its frames a second under 省电模式 (settings powerSaver), read each frame: the switch applies at once */
const ROBOT_FPS_SAVER = 30;
const ROBOT_APPS_MAX = 1;   // ([CUSTOM 2026-12-16] one canvas, resized between the two boxes)
function ShopRobot({ bubble = true } = {}) {
  const host = useRef(null);
  // [CUSTOM 2026-11-26] 设置「画面预设」 界面动画 (public/js/graphics.js hudAnim) off: the robot drawn once in its pose, its ticker
  // stopped (no canvas draws after that)
  const still = useStore((st) => st.gfx?.hudAnim === false, Object.is, settingsStore);
  useEffect(() => {
    const skel = localAsset('ui/battle', SHOP_ROBOT.skel);
    const el = host.current;
    if (!skel || !el) return undefined;
    let dead = false, app = null, kept = null;
    (async () => {
      const [{ ensurePixi }, { loadSpineData }, { capTicker, frameDue }] = await Promise.all([import('../render/app/pixi.js'), import('../assets.js'), import('../render/fpsCap.js')]);
      const PIXI = await ensurePixi();
      const spineData = await loadSpineData({ skel });
      if (dead) return;
      const w = el.clientWidth, h = el.clientHeight;
      if (!(w > 0 && h > 0)) return;
      // [CUSTOM] (owner's report 2026-11-11 "the bottom right little guy you implemented looks really low quality") the
      // canvas renders at the pixels it is shown at — the bar's own scale (--shop-k, CSS `scale`) included, not just the
      // device's — and the atlas is sampled through mipmaps (the model is drawn at about a fifth of its texture size)
      const shown = el.getBoundingClientRect().width / w;
      // ([CUSTOM 2026-11-23] (owner: "it's only during prep phase that I notice non smoothness") at most 3, from 4: a phone's
      // 2.75 × 1.17 asked 3.2 for a box this small)
      const res = Math.min(3, Math.max(2, (globalThis.devicePixelRatio || 1) * (shown > 0 ? shown : 1))); // ≥ 2: supersampled edges
      // [CUSTOM 2026-12-16] (owner's phone recording: the first tap on an operator built a WebGL context, ~130 ms, for the
      // folded box's robot) one canvas for both boxes — the folded box and the funds panel never show at once: a box of
      // another size resizes it (`place`) instead of building a second context
      const key = skel;
      const free = robotApps.get(key);
      if (free && !free.busy && !free.app.destroyed) {
        kept = free; kept.busy = true; app = kept.app;
        try { kept.place(w, h, res); } catch { /* cosmetic */ }
        el.prepend(app.view);
        if (still) { try { app.render(); } catch { /* cosmetic */ } } else app.ticker.start();
        return;
      }
      app = new PIXI.Application({ width: w, height: h, backgroundAlpha: 0, antialias: true, autoDensity: true, resolution: res });
      if (!free && robotApps.size < ROBOT_APPS_MAX) { kept = { app, busy: true }; robotApps.set(key, kept); }
      el.prepend(app.view);
      capTicker(app.ticker);   // [CUSTOM] (owner's request 2026-11-19) 设置「帧率上限」 holds here too
      // [CUSTOM 2026-11-23] (owner: "it's only during prep phase that I notice non smoothness") the robot's idle loop at
      // most ROBOT_FPS a second whatever the screen's rate: its own canvas drew and posed it 144 times a second all prep
      { const upd = app.ticker.update, st = { last: -Infinity };
        app.ticker.update = function robotRate(now = performance.now()) { if (frameDue(st, now, settingsStore.get()?.powerSaver ? ROBOT_FPS_SAVER : ROBOT_FPS)) upd.call(this, now); }; }
      const robot = new PIXI.spine.Spine(spineData);
      // (posed on this app's own capped ticker, not pixi-spine's shared one, which knows nothing of the cap)
      robot.autoUpdate = false;
      app.ticker.add(() => robot.update(Math.min(0.1, app.ticker.deltaMS / 1000)));
      // (its box's size: css px per canvas unit, the canvas resized and the robot placed again for another box)
      const place = (bw, bh, bres) => {
        const resChanged = app.renderer.resolution !== bres;
        if (resChanged) app.renderer.resolution = bres;
        if (resChanged || app.renderer.screen.width !== bw || app.renderer.screen.height !== bh) app.renderer.resize(bw, bh);
        const k = bw / SHOP_ROBOT.mask.w;
        robot.scale.set(SHOP_ROBOT.scale * k * (SHOP_ROBOT.flipX ? -1 : 1), SHOP_ROBOT.scale * k);
        robot.position.set(SHOP_ROBOT.origin.x * k, bh - SHOP_ROBOT.origin.y * k);
      };
      if (kept) kept.place = place;
      place(w, h, res);
      if (robot.state.hasAnimation(SHOP_ROBOT.anim)) robot.state.setAnimation(0, SHOP_ROBOT.anim, true);
      const bases = new Set();
      for (const slot of robot.skeleton?.slots || []) { const b = slot.attachment?.region?.texture?.baseTexture; if (b) bases.add(b); }
      for (const b of bases) { b.mipmap = PIXI.MIPMAP_MODES?.ON ?? 1; b.anisotropicLevel = 4; b.update(); }
      app.stage.addChild(robot);
      if (still) { robot.update(0); app.ticker.stop(); app.render(); }
    })().catch((e) => console.warn('[shop] robot', e));
    return () => {
      dead = true;
      if (kept && kept.app === app) {   // (handed back for the next box: stopped, off the page)
        try { app.ticker.stop(); app.view.remove(); } catch { /* gone */ }
        kept.busy = false;
        return;
      }
      try { app?.destroy(true, { children: true, texture: false, baseTexture: false }); } catch { /* gone */ }
    };
  }, [still]);
  // the speech bubble (root_bubble: icon_dialog, clip loop_bubble — a wobble about its pivot (0.8, 0.1) for 1.1 s of
  // every 2 s), inside the same mask
  return html`<span class="shopbar-tab__robot" ref=${host} aria-hidden="true"><i class="shopbar-tab__matte"></i>${bubble ? html`<i class="shopbar-tab__bubble"></i>` : null}</span>`;
}

/** The bar's scale (owner's report 2026-11-10): the recording's shop card is 1.7 px per canvas unit on a 1216 px high
 * screen — about 1.5 × ours —; at most that, at least 1, and no wider than the room right of the corner buttons. */
// [CUSTOM] (owner's report 2026-11-10 "the size increase of the shop is overshot, the cards now intrude the bench. decrease
// the size a little") at most 1.3
// [CUSTOM 2026-11-20] (owner's request, with the official footage of the same map: our card was ~10 % larger) 1.17 — the
// game's card size; and the corner's ⚙ / ⛶ buttons moved above 交流, so only 交流 (1.51rem + its .24rem margin + a gap)
// is kept free on the left: the bar keeps its size as levels add cards (it only shrinks on a screen too narrow for it)
export const SHOP_SCALE = Object.freeze({ max: 1.17, reserveRem: 1.95, rightRem: 0.26 });
export function shopScaleFor(barWidth, roomWidth, rem) {
  if (!(barWidth > 0) || !(roomWidth > 0) || !(rem > 0)) return 1;
  const k = (roomWidth - rem * (SHOP_SCALE.reserveRem + SHOP_SCALE.rightRem)) / barWidth;
  return Math.round(Math.max(1, Math.min(SHOP_SCALE.max, k)) * 1000) / 1000;
}
/**
 * [CUSTOM 2026-11-27] (owner: "Resize this window [battle analytics]. The width: ends at where the shop is in this image
 * [a level-2 shop: 5 cards] … when shop width becomes wider (because of level up giving more slots) reduce the shop size.
 * I do not want shop and battle analytics to overlap") the shop line: where the bar's left edge is with SHOP_LINE_SLOTS
 * cards (more cards: as if the extra ones were not there), at the bar's natural scale `k`, in the HUD's px — the
 * 作战统计 panel ends there (ui/combatMetrics.js reads the HUD's data-shop-line). `right`: the bar's right edge (the
 * scale's origin), `width`: its unscaled width, `step`: one card and its gap, unscaled.
 */
export const SHOP_LINE_SLOTS = 5;
export function shopLineAt({ right, width, k, slots, step }) {
  return right - k * (width - Math.max(0, slots - SHOP_LINE_SLOTS) * Math.max(0, step || 0));
}
/** the smallest the bar is shrunk to keep clear of the panel */
export const SHOP_FIT_MIN = 0.5;
/** the bar's scale while the panel is open: its natural `k`, or less so its left edge stays right of `clearX` */
export function shopFitScale(k, { right, width, clearX }) {
  if (!(width > 0) || !Number.isFinite(clearX)) return k;
  const fit = (right - clearX) / width;
  return Math.round(Math.max(Math.min(SHOP_FIT_MIN, k), Math.min(k, fit)) * 1000) / 1000;
}
function shopScale(el) {
  const room = el.parentElement?.clientWidth || globalThis.innerWidth || 0;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 100;
  return shopScaleFor(el.offsetWidth, room, rem);
}

/** [CUSTOM] (owner's report 2026-11-10 "there is a gold shimmering effect for operators … that can be promoted to elite if
 * bought") the card's state_fx_triple: fx_loop (m_triple_sweep, gold #ff9400 at alpha .55, additive) and fx_outline
 * (m_card_triple_outline: the same sweep through the card's outline frame_outline_notag, #ffd93d at .8), both driven by
 * the clip loop_line (2.5 s loop: _BaseTex offset.y −0.528 → −0.118 (0.667 s) → 0.495 (1.167 s) → 1 (2 s) at tiling y
 * 0.6, alpha in over 0.333 s). The particles (particle_ctrl) are left out. */
function TripleFx() {
  return html`<span class="scard__triple" aria-hidden="true">
    <span class="scard__triple-loop"><i></i></span>
    <span class="scard__triple-outline"><i></i></span>
  </span>`;
}

/** The game's price badge (cost_bg_1 gold, cost_bg_2 grey when the funds don't cover it). */
function CostBadge({ price, poor, title }) {
  return html`<span class=${cx('scard__cost', poor && 'is-poor')} title=${title}><b class="num">${price}</b></span>`;
}

function PriceHex({ slot, free, poor = false }) {
  const tone = priceTone(slot);
  const price = Number(slot?.price) || 0;
  if (free || price === 0) return html`<span class="scard__free">FREE</span>`;
  // like the original (img_bg_price_not_enough) the price turns grey while the funds don't cover it
  const title = poor ? t('资金不足') : tone === 'discount' ? t('折扣价（原价 {basePrice}）', { basePrice: slot.basePrice }) : tone === 'premium' ? t('加价（原价 {basePrice}）', { basePrice: slot.basePrice }) : t('价格');
  if (localAsset('ui/battle', 'cost_bg_1')) return html`<${CostBadge} price=${price} poor=${poor} title=${title} />`;
  return html`<${HexBadge} value=${price} tone=${poor ? 'dark' : tone} size="md" class=${cx('scard__price', poor && 'is-poor')} title=${title} />`;
}

/** Data lookups (merge progress / target, the loadout; shopBlockReason ignores them — a full hand refuses every purchase). */
const LOOKUPS = { getChess: (id) => data.lookup('chess', id), getItem: (id) => data.lookup('items', id) };

/**
 * Where a merge-completing buy sends the elite (DESIGN §20.11), null when the card completes no merge: the 可晋升 tag's
 * title, and a line of the detail card the first tap opens — a touch screen never shows a title (QA 6b).
 */
export function mergeHint(priv, chessId) {
  const prog = mergeProgress(priv, chessId, LOOKUPS.getChess);
  if (!(prog.copies > 0 && prog.copies + 1 >= prog.need)) return null;
  return mergeTarget(priv, chessId, LOOKUPS.getChess) ? t('精锐干员将出现在作战区原位置') : t('精锐干员将进入整备区');
}

/**
 * Whether a shop card shows its frost: its own slot's `frozen` (m.private shop.slots[i].frozen) — the 冻结 toggle copies onto
 * every unsold slot, and 梓兰's 猎头顾问 freezes ONE copied card with every active refresh while the toggle stays off
 * (GitHub #354: the bar drew only the toggle, so the frozen card showed no frost) — or the toggle itself (a frame without
 * per-slot flags). The 冻结 button and the bar's frame keep following the toggle alone.
 */
export const slotFrozen = (slot, toggle = false) => !!slot?.frozen || !!toggle;

/**
 * The armed (first-tapped) card's confirm strip: 确认购买 / 确认选择, or 无法购买 + why.
 * [CUSTOM 2026-12-10] (owner: "The confirm purchase tap again overlay message on shop items looks bad. Redesign") a mark
 * (a tick in a ring; a cross when it cannot be bought) over the label, and the 再次点击 hint as a small key cap under it
 * (game-shop.css .scard__confirm)
 */
function ArmedTag({ reason, free }) {
  const mark = (no) => html`<svg class="scard__cmark" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5" />${no
    ? html`<path d="M8.2 8.2l7.6 7.6M15.8 8.2l-7.6 7.6" />` : html`<path d="M7 12.4l3.3 3.3L17.2 8.6" />`}</svg>`;
  if (reason) return html`<span class="scard__confirm is-no" role="status">${mark(true)}<b>${t('无法购买')}</b><small>${reason}</small></span>`;
  return html`<span class="scard__confirm" role="status">${mark(false)}<b>${free ? t('确认选择') : t('确认购买')}</b><small>${t('再次点击')}</small></span>`;
}

/**
 * Operator card (shop and merge reward). `armed`: first tap done (second tap = `onBuy(idx)`).
 * @param {{ slot:any, idx:number, priv:any, frozen?:boolean, reason?:string|null, free?:boolean, armed?:boolean,
 *   onTap?:(idx:number)=>void, onBuy:Function, onDetail:Function }} props
 */
export function ChessCard({ slot, idx, priv, frozen = false, reason = null, free = false, armed = false, onTap = null, onBuy, onDetail, offBonds = null }) {
  const c0 = data.lookup('chess', slot.id);
  // 0.2.0 自选编队: a DIY slot the player filled is its operator (shared/diy.js, the pick of m.private.diy)
  const diyData = { chess: data.get('chess'), backups: data.get('backups') };
  const dr = c0 ? ownDiyRecord(c0, priv, diyData) : null;
  // 0.2.0 补位: the player's not-owned chess shows its stand-in (art, name, class, its backup skill); the composed record
  // keeps the chess's identity — tier, bonds, price (a DIY slot is never droppable: one or the other)
  const si = c0 && !dr ? ownStandIn(c0, priv, data.get('backups')) : null;
  const c = dr || si || c0;
  const m = data.get('assets');
  const tier = c?.tier ?? 1;
  const prog = mergeProgress(priv, slot.id, (id) => data.lookup('chess', id));
  const hint = mergeHint(priv, slot.id);
  const willMerge = !!hint;
  const bonds = Array.isArray(c?.bonds) ? c.bonds : [];
  // the big icon: the type of the chess's own effect (特质; the chess's, not a stand-in's — like its tier and bonds)
  const garrisonIcon = garrisonTypeIconUrl(m, chessGarrison(c0));
  const disabled = !!reason;
  const lo = si ? standInLoadout(si, LOOKUPS.getChess, data.get('backups')) : c ? chessLoadout(c, priv?.loadout, dr ? diyGetter(LOOKUPS.getChess, priv, diyData) : LOOKUPS.getChess, { ops: priv?.ops ?? null, effects: data.get('effects') }) : null;
  const tap = () => { if (onTap) onTap(idx); else if (!disabled) onBuy(idx); else onDetail(slot.id, 'chess', hint); };
  const name = `${c?.name || t('干员')}${si ? t('（{note}）', { note: standInForText(c0.name) }) : ''}`;
  const card = html`<button type="button" class=${cx('scard', `scard--t${tier}`, `scard--lv${cardFrame(prog.copies, willMerge)}`, frozen && 'is-frozen', disabled && 'is-disabled', willMerge && 'is-merge', armed && 'is-armed', si && 'is-standin')}
      data-shop-slot=${free ? undefined : idx} aria-keyshortcuts=${free ? undefined : hotkeyLabelOf('buy')}
      title=${free || reason ? undefined : t('购买鼠标指向的商品 · {key}', { key: hotkeyLabelOf('buy') })}
      onClick=${tap} onContextMenu=${(e) => { e.preventDefault(); onDetail(slot.id, 'chess', hint); }}
      aria-label=${`${t('{name}，价格 {price}', { name, price: slot.price })}${armed ? (disabled ? t('，无法购买') : t('，再次点击确认')) : ''}`} aria-pressed=${onTap ? String(!!armed) : undefined}>
    <span class="scard__bg" aria-hidden="true"></span>
    <${OperatorImage} m=${m} chess=${c} portrait ownerId=${priv?.playerId} class="scard__art" />
    <span class="scard__vignette" aria-hidden="true"></span>
    <span class="scard__water" aria-hidden="true">${garrisonIcon ? html`<${Img} src=${garrisonIcon} class="scard__gtype" />` : null}</span>
    <span class="scard__lines" aria-hidden="true"></span>
    <span class="scard__frame" aria-hidden="true"></span>
    <span class="scard__top">
      <${TierChip} tier=${tier} size="md" />
      <${PriceHex} slot=${slot} free=${free} poor=${reason === t('资金不足')} />
      ${prog.copies > 0 ? html`<span class="scard__pips" title=${t('已拥有 {copies}/{need}', { copies: prog.copies, need: prog.need })}>
        ${Array.from({ length: prog.need }, (_, i) => html`<i key=${i} class=${i < prog.copies ? 'on' : ''}></i>`)}
      </span>` : null}
    </span>
    ${si ? html`<span class="scard__standin" data-standin=${si.charId} data-for=${c0.chessId} title=${standInTip(si, c0.name)}>${standInLabel(si)}</span>` : null}
    ${dr ? html`<span class="scard__diy" data-diy=${dr.charId} title=${t('自选编队：{name}（只在你的商店出现）', { name: dr.name })}>${t('自选')}</span>` : null}
    <span class="scard__body">
      ${lo?.skill ? html`<${SkillBadge} chess=${c} lo=${lo} standIn=${!!si} />` : null}
      <span class="scard__name">${c?.name || slot.id}</span>
      <span class="scard__bonds">
        ${bonds.slice(0, 3).map((b) => {
          const name = data.lookup('bonds', b)?.name || b;
          const off = !!(offBonds && offBonds.has(b)); // a bond this mode never activates (gameLogic modeOffBonds)
          return html`<span key=${b} class=${cx('scard__bond', off && 'is-off')} title=${off ? briefingBondTip(name, 'off') : undefined}><${BondGlyph} bondId=${b} /><span>${name}</span></span>`;
        })}
      </span>
      <span class="scard__class">
        ${profCardGlyphUrl(m, c?.profession) ? html`<${Img} src=${profCardGlyphUrl(m, c?.profession)} class="scard__prof is-glyph" />` : html`<${Img} src=${profIconUrl(m, c?.profession)} class="scard__prof" />`}
        <span>${c?.subProfessionName || ''}</span>
      </span>
    </span>
    ${willMerge ? html`<span class=${cx('scard__mergetag', shopFx() && 'is-fx')} title=${hint}>${t('可晋升')}</span>` : null}
    ${willMerge && shopFx() ? html`<${TripleFx} />` : null}
    ${frozen ? html`<${Frost} />` : null}
    ${armed ? html`<${ArmedTag} reason=${reason} free=${free} />` : null}
  </button>`;
  return reason && reason !== t('已售出') && !armed ? html`<${Tooltip} text=${reason} block=${true} class="scard-wrap">${card}<//>` : card;
}

/** The chess's own effect (特质): its first garrison that is not an operator-trait custom one (detailPanel.js). */
function chessGarrison(chess) {
  return (Array.isArray(chess?.garrisonIds) ? chess.garrisonIds : []).map((id) => data.lookup('garrisons', id)).find((g) => g && !g.operatorTrait) || null;
}

/** The loadout's skill (icon; name + 已调配 in the tooltip) and an elite's module type, on an operator card. */
function SkillBadge({ chess, lo, standIn = false }) {
  const m = data.get('assets');
  const custom = !lo.defaultSkill && !standIn;
  // a chosen skill without an icon in the manifest: its slot letter (S1–S3) instead of the blank skill sprite
  const src = custom ? skillRecordIconUrl(m, lo.skill, { empty: false }) : skillIconUrl(m, chess);
  const slot = Number.isInteger(lo.skill.index) ? `S${lo.skill.index + 1}` : null;
  const mod = lo.module && !lo.module.none ? lo.module : null;
  const tip = `${slot ? t('技能 {slot}：{name}', { slot, name: lo.skill.name || '' }) : t('技能：{name}', { name: lo.skill.name || '' })}${custom ? t('（已调配）') : ''}${mod ? t(' · 模组：{name}', { name: mod.name }) : lo.module?.none ? t(' · 未装备模组') : ''}`;
  return html`<span class=${cx('scard__skill', custom && 'is-custom')} title=${tip} aria-label=${tip} data-skill=${lo.skill.skillId || ''}>
    <${Img} src=${src} fallback=${slot ? html`<span class="scard__sglyph num">${slot}</span>` : html`<${GIcon} name="bolt" />`} />
    ${mod && mod.typeName ? html`<span class="scard__mod" data-type=${mod.typeName}><${Img} src=${moduleTypeIconUrl(data.get('local'), mod.typeName)} class="scard__modicon" />${mod.typeName}</span>` : null}
  </span>`;
}

/**
 * Item card (the bar's item slot): the same two taps as an operator card.
 * @param {{ slot:any, idx:number, frozen?:boolean, reason?:string|null, armed?:boolean, onTap?:(idx:number)=>void,
 *   onBuy:Function, onDetail:Function }} props
 */
export function ItemCard({ slot, idx, frozen = false, reason = null, free = false, armed = false, onTap = null, onBuy, onDetail }) {
  const it = data.lookup('items', slot.id);
  const m = data.get('assets');
  const disabled = !!reason;
  const tap = () => { if (onTap) onTap(idx); else if (!disabled) onBuy(idx); else onDetail(slot.id, 'item'); };
  // [CUSTOM 2026-11-26] (owner: "Give a discernable look to elite equipment …") an elite (进阶) item's card: ([CUSTOM
  // 2026-11-30] owner: "remove it now that shimmer is here") the elite shimmer only — was also the EliteMark corner tab on
  // its icon and a 进阶 tag on its name row
  const elite = !!it?.isGolden;
  const card = html`<button type="button" class=${cx('scard', 'scard--item', 'scard--lv1', elite && 'scard--elite', frozen && 'is-frozen', disabled && 'is-disabled', armed && 'is-armed')}
      data-shop-slot=${free ? undefined : idx} aria-keyshortcuts=${free ? undefined : hotkeyLabelOf('buy')}
      title=${free || reason ? undefined : t('购买鼠标指向的商品 · {key}', { key: hotkeyLabelOf('buy') })}
      onClick=${tap} onContextMenu=${(e) => { e.preventDefault(); onDetail(slot.id, 'item'); }}
      aria-label=${`${t('{name}，价格 {price}', { name: `${elite ? `${t('进阶')} ` : ''}${it?.name || t('装备')}`, price: slot.price })}${armed ? (disabled ? t('，无法购买') : t('，再次点击确认')) : ''}`}
      aria-pressed=${onTap ? String(!!armed) : undefined}>
    <span class="scard__bg" aria-hidden="true"></span>
    <span class="scard__top">
      <${TierChip} tier=${it?.tier ?? 1} size="md" />
      <${PriceHex} slot=${slot} free=${free} poor=${reason === t('资金不足')} />
    </span>
    <span class="scard__lines" aria-hidden="true"></span>
    <span class="scard__frame" aria-hidden="true"></span>
    <span class="scard__itemart"><${Img} src=${itemIconUrl(m, it)} fallback=${html`<${GIcon} name="bolt" />`} /></span>
    <span class="scard__body">
      <span class="scard__name">${it?.name || slot.id}</span>
      <span class="scard__idesc"><${RichText} text=${it?.descRaw || it?.desc || ''} /></span>
    </span>
    ${/* [CUSTOM 2026-11-30] (owner: "for equipment, theres an elite effect like operators, use that") an elite item's card
      plays the operators' elite shimmer (state_fx_triple) — was a static gold glow behind the icon */ ''}
    ${elite && shopFx() ? html`<${TripleFx} />` : null}
    ${frozen ? html`<${Frost} />` : null}
    ${armed ? html`<${ArmedTag} reason=${reason} free=${free} />` : null}
  </button>`;
  return reason && reason !== t('已售出') && !armed ? html`<${Tooltip} text=${reason} block=${true} class="scard-wrap">${card}<//>` : card;
}

function SoldCard({ item = false }) {
  return html`<div class=${cx('scard', 'scard--sold', item && 'scard--item')} aria-label=${t('已售出')}>
    <span class="scard__soldtxt"><${MicroLabel}>SOLD OUT</${MicroLabel}><span>${item ? t('已购买') : t('已招募')}</span></span>
  </div>`;
}

/**
 * A slot with no card in it: the one a 调度中心 upgrade has just opened (a `null` slot — server/match/player/economy.js
 * _openLevelSlots; GitHub #332 / PR #333: the official shop shows the new slot, empty, until the next refresh or round
 * start fills it). Never 已招募 / SOLD OUT: nothing was bought there.
 */
function EmptyCard({ item = false }) {
  // `scard--sold` too: the same inert frame (no hover lift, not a buyable card for every `:not(.scard--sold)` rule); `scard--empty` only restyles it
  return html`<div class=${cx('scard', 'scard--sold', 'scard--empty', item && 'scard--item')} role="img" aria-label=${t('空栏位：刷新或下回合开始时补满')}
    title=${t('空栏位：刷新或下回合开始时补满')}></div>`;
}

/**
 * [CUSTOM] (owner's reports 2026-11-10 "when you freeze a card, that effect is incorrect" / 2026-11-12) A frozen card's
 * frost — the game's state_fx_frozen (autochess_shop_card_item, clip card_frozen, 0.833 s, played as it freezes): the
 * outline flashes (frame_outline, additive #004d70), the smoke rises (uifx_dissolve_2 scrolling, #b5f3ff), the light
 * sweeps down (img_uifx_alphamask_01 through img_uifx_basicmask_03, #b0e6ff), ice_matte settles along the bottom (→ .7 →
 * 1) and icon_ice pops (scale 0 → .784 → 1) with its additive flash; ice_matte and icon_ice stay.
 */
function Frost() {
  // [CUSTOM 2026-12-16] (owner: "make the freeze animation only play on the freeze action, not whenever the shop pops back
  // up after collapsing") a card frozen before it was shown — the shop opened again, a new round's kept cards — shows the
  // frost at rest: the flash only within FROST_FX_MS of the shop seeing the freeze happen (ShopBar `frostFlashUntil`)
  const [play] = useState(() => now() < frostFlashUntil);
  // [CUSTOM 2026-12-15] (owner, Samsung A34: "in prep, it struggles when clicking" — "tapping without freezing shop,
  // noticeably smoother") the flash layers (additive blends over masks) go once they have played: left in place at
  // opacity 0 the browser still composited them into every repaint of the shop bar for the rest of the round
  const [fx, setFx] = useState(play);
  useEffect(() => { if (!play) return undefined; const id = setTimeout(() => setFx(false), FROST_FX_MS); return () => clearTimeout(id); }, []);
  return html`<span class=${cx('scard__frost', !play && 'is-still')} aria-hidden="true">
    ${fx ? html`<i class="scard__frost-outline"></i><i class="scard__frost-smoke"></i><i class="scard__frost-grad"></i>` : null}<i class="scard__frost-matte"></i>
    <span class="scard__ice"><${Icon} name="snow" />${fx ? html`<i class="scard__ice-add"></i>` : null}</span>
  </span>`;
}
/** [CUSTOM 2026-12-16] The data files the shop's cards read (ShopBar's `rev`). */
const SHOP_FILES = Object.freeze(['assets', 'local', 'chess', 'backups']);
/** A count that goes up whenever one of `names` arrives or changes (data.subscribe); starts their loads. */
function useFilesRev(names) {
  const [rev, bump] = useState(0);
  useEffect(() => {
    const off = data.subscribe((n) => { if (names.includes(n)) bump((c) => c + 1); });
    for (const n of names) data.load(n);
    return off;
  }, []);
  return rev;
}
/** [CUSTOM 2026-12-16] (owner, Samsung A34) the cards render again only when their own props change (ui/memo.js): arming
 *  one card, or a tap elsewhere, no longer redraws every card of the bar */
const ChessCardMemo = stableMemo(ChessCard);
const ItemCardMemo = stableMemo(ItemCard);

/** How long a frozen card's flash layers stay: the clip's 0.833 s and a frame or two (game-shop.css frost-*). */
export const FROST_FX_MS = 900;
/** [CUSTOM 2026-12-16] Until when a frost mounting now plays its flash: set by ShopBar as it sees the shop freeze. */
let frostFlashUntil = -Infinity;
const now = () => globalThis.performance?.now?.() ?? 0;

function LevelCard({ shop, reason, armed = false, onTap }) {
  const lv = shop?.level ?? 1;
  // [CUSTOM] (owner's report 2026-11-10 "the level up has an animation and texture effects that we don't have") the
  // card's fx_level_up (clip btn_upgrade_level_up) plays once whenever the level goes up
  const prevLv = useRef(lv);
  const [burst, setBurst] = useState(0);
  useEffect(() => { if (lv > prevLv.current) setBurst((n) => n + 1); prevLv.current = lv; }, [lv]);
  const max = lv >= (shop?.maxLevel ?? 6);
  const price = shop?.upgradePrice ?? 0;
  return html`<button type="button" class=${cx('lvcard', max && 'is-max', reason && 'is-disabled', armed && 'is-armed')} onClick=${() => !reason && onTap()}
      title=${reason || (armed ? t('再次点击确认升级（{price} 资金）', { price }) : t('升级调度中心（{price} 资金） · {key}', { price, key: hotkeyLabelOf('levelUp') }))} aria-disabled=${reason ? 'true' : 'false'}
      aria-pressed=${String(!!armed)}>
    ${!max ? (localAsset('ui/battle', 'cost_bg_1') ? html`<span class="lvcard__price"><${CostBadge} price=${price} poor=${!!(reason && reason !== t('调度中心已达最高等级'))} /></span>`
      : html`<${HexBadge} value=${price} tone=${reason && reason !== t('调度中心已达最高等级') ? 'dark' : 'gold'} size="md" class="lvcard__price" />`) : null}
    <span class="lvcard__fx" aria-hidden="true"><i class="lvcard__grad"></i><i class="lvcard__light"></i></span>
    <span class="lvcard__scan" aria-hidden="true"><i></i></span>
    ${burst ? html`<span key=${burst} class="lvcard__burst" aria-hidden="true">
      <i class="lvcard__burst-matte"></i><i class="lvcard__burst-grad"></i><i class="lvcard__burst-outline"></i>
      <span class="lvcard__burst-arrows"><i></i><i></i></span>
    </span>` : null}
    ${/* [CUSTOM] (owner's report 2026-11-12 "our upgrade button … missing animation") the game's double check
      (group_normal clips btn_upgrade_doublecheck_in / _out): the level rolls up to the next one inside root_num's mask
      (text_num_before / text_num_after, the next one pulsing — loop_upgrade_txt), check_grad + check_frame + check_arrow
      (root_double_check) come in, stripe_line brightens, the tip gives way to the 确认 text, and root_fx flashes */ ''}
    <span class="lvcard__stripe" aria-hidden="true"></span>
    <span class="lvcard__dc" aria-hidden="true"><i class="lvcard__dc-grad"></i><i class="lvcard__dc-outline"></i><i class="lvcard__dc-arrow"></i></span>
    <span class="lvcard__flash" aria-hidden="true"><i class="lvcard__flash-grad"></i><i class="lvcard__flash-outline"></i></span>
    <span class="lvcard__frame">
      <span class="lvcard__micro">LEVEL</span>
      <span class="lvcard__nums"><b class="lvcard__num lvcard__num--before num">${lv}</b>${!max ? html`<b class="lvcard__num lvcard__num--after num" aria-hidden="true"><i>${lv + 1}</i></b>` : null}</span>
    </span>
    ${max ? html`<span class="lvcard__label">${t('已满级')}</span>`
      : html`<span class="lvcard__label lvcard__label--tip">${t('升级')}</span><span class="lvcard__label lvcard__label--dc">${t('确认升级')}</span>`}
    ${/* [CUSTOM 2026-11-26] (owner: "remove all hotkey indicators on screen not needed") no D key plate on the card: the key
      still levels up (game.js shortcutFor) and stays in the title and 设置 → 快捷键 */ ''}
  </button>`;
}

/** Key of an armed shop card: kind + slot index + the id it showed (a reroll / sale changes it ⇒ disarm). */
export const armKey = (kind, idx, slot) => `${kind}:${idx}:${slot?.id ?? ''}`;

/**
 * The slot an armed key names (`c` / `i` shop slots, `r` reward slots), or null (a level card, nothing armed, a stale key).
 * @param {string|null} key
 * @param {any[]} slots the shop's slots
 * @param {any[]|null} rewardSlots the shown reward offer's slots
 */
export function armedSlotOf(key, slots, rewardSlots = null) {
  const m = typeof key === 'string' ? /^([cir]):(\d+):(.*)$/.exec(key) : null;
  if (!m) return null;
  const list = m[1] === 'r' ? rewardSlots : slots;
  const s = Array.isArray(list) ? list[Number(m[2])] : null;
  return s && !s.sold && s.id === m[3] ? s : null;
}

/**
 * Two-tap state of the bar (first tap arms, second confirms). Disarms on a tap outside the shop / detail panel, on
 * Escape, when the armed card changes or disappears, and when the bar stops being editable.
 * @param {{ editable: boolean, keys: Set<string> }} o the keys that are currently valid
 */
export function useTwoTap({ editable, keys }) {
  const [armed, setArmed] = useState(null);
  const valid = armed == null || (editable && keys.has(armed));
  useEffect(() => { if (!valid) setArmed(null); }, [valid]);
  useEffect(() => {
    if (armed == null) return undefined;
    const onDown = (e) => {
      const t = e.target;
      if (t && t.closest && t.closest('.scard, .lvcard, .dpanel, .obanner, .modal')) return;
      setArmed(null);
    };
    const onKey = (e) => { if (e.key === 'Escape') setArmed(null); };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('keydown', onKey); };
  }, [armed]);
  return [valid ? armed : null, setArmed];
}

/**
 * A free pick-one offer in place of the bar's operator cards (pick 1 — g.reward idx — or put it off: 稍后选择 → the
 * normal shop + a reminder pill): the promotion reward (research 00 §3: 3 free operators of tier min(level+1, 6)) and
 * the special refreshes of strategies, items and 特质 — e.g. 凯瑟琳 【定向投放】 "在调度中心刷新随机3件装备，可以选择并获得
 * 其中1件". Each slot is drawn by its kind: an item slot is an item card (icon, name, tier, description, FREE) — player
 * report #6 after 0.1.0, the items used to be drawn as nameless operator cards — and the header names the offer
 * (gameLogic.offerHeader: 晋升奖励 / the strategy's effect name …; "之后还有 N 项" while more offers wait behind it).
 */
export function RewardCards({ offer, priv, editable, onPick, onDetail, onLater, armed, onTap, offBonds = null }) {
  const head = offerHeader(offer);
  return html`<div class=${cx('shopbar__reward', head.items && 'is-items')} role="group" aria-label=${head.title}>
    <div class="rwtag">
      <${Icon} name=${head.icon} class="rwtag__icon" />
      <b class="rwtag__title">${head.title}</b>
      <span class="rwtag__micro">${head.micro}</span>
      <span class="rwtag__sub">${head.sub}</span>
      ${head.more ? html`<span class="rwtag__sub rwtag__more">${head.more}</span>` : null}
      <button type="button" class="rwtag__later" onClick=${onLater} title=${t('稍后选择（回合结束后消失）')}><${Icon} name="minus" />${t('稍后')}</button>
    </div>
    <div class="shopbar__rwcards">
      ${offer.slots.map((s, i) => {
        if (!s || s.sold) return html`<div key=${`rw${i}`} class=${cx('scard', 'scard--sold', s && s.kind === 'item' && 'scard--item')}><span class="scard__soldtxt"><span>${t('已选择')}</span></span></div>`;
        const kind = s.kind === 'item' ? 'item' : 'chess';
        const reason = shopBlockReason('reward', { priv, editable, slot: s, ...LOOKUPS });
        const props = { slot: { ...s, price: 0 }, idx: i, free: true, reason, armed: armed === armKey('r', i, s), onBuy: onPick, onDetail,
          onTap: (idx) => onTap('r', idx, s, kind, reason, onPick) };
        return kind === 'item' ? html`<${ItemCard} key=${`rw${i}:${s.id}`} ...${props} />` : html`<${ChessCard} key=${`rw${i}:${s.id}`} priv=${priv} offBonds=${offBonds} ...${props} />`;
      })}
    </div>
  </div>`;
}

/**
 * The bar.
 * @param {{ priv:any, editable:boolean, collapsed:boolean, refreshBusy?:boolean, onCollapse:(c:boolean)=>void,
 *   onBuy:(i:number)=>void, onLevel:Function, onRefresh:Function, onFreeze:Function, onDetail:(id:string, kind?:string, hint?:string|null)=>void,
 *   onDetailClose?: () => void, onRefuse?: (reason: string) => void, barRef:any,
 *   reward?: any, onReward?: (idx:number)=>void, onRewardLater?: Function, offBonds?: Set<string>|null }} props — offBonds:
 *   the bonds this mode never activates (gameLogic modeOffBonds), struck through on the operator cards
 */
export function ShopBar({ priv, editable, collapsed, refreshBusy = false, onCollapse, onBuy, onLevel, onRefresh, onFreeze, onDetail, onDetailClose, onRefuse, barRef,
  reward = null, onReward, onRewardLater, onArm = null, offBonds = null }) {
  // ([CUSTOM 2026-12-16] its own subscription to the files its cards read: game.js renders it only when its props change —
  // ui/memo.js — so a file arriving later redraws it, and its cards (`rev`: they skip a render whose props are the same)
  const rev = useFilesRev(SHOP_FILES);
  const shop = priv?.shop || {};
  const slots = Array.isArray(shop.slots) ? shop.slots : [];
  // Empty slots have no kind. In 第一期 the first equipment slot opens empty at level 5; use the server's layout
  // to keep it in the equipment column. [ASSUMED] Older saved frames / mocks infer kinds from their cards;
  // their null slots carry no information from which to recover the old equipment position.
  const layout = Number.isInteger(shop.layout?.chess) && Number.isInteger(shop.layout?.item) ? shop.layout : null;
  const indexed = slots.map((s, i) => ({ s, i }));
  const chessSlots = indexed.filter(({ s, i }) => layout ? i < layout.chess : !s || s.kind !== 'item');
  const itemSlots = indexed.filter(({ s, i }) => layout ? i >= layout.chess && i < layout.chess + layout.item : s && s.kind === 'item');
  const frozen = !!shop.frozen;
  // [CUSTOM 2026-12-16] the shop freezing while this bar is mounted (the button, the hotkey, the server's answer): the
  // frosts mounting with it play their flash (Frost); a bar mounted already frozen shows them at rest
  const wasFrozen = useRef(frozen);
  if (frozen && !wasFrozen.current) frostFlashUntil = now() + 300;
  wasFrozen.current = frozen;
  const funds = Number(priv?.funds) || 0;
  const remaining = Math.max(0, (priv?.deployCap ?? 8) - (priv?.deployCount ?? 0));
  const lvReason = shopBlockReason('levelUp', { priv, editable });
  const refReason = shopBlockReason('refresh', { priv, editable });
  const frzReason = editable ? null : shopBlockReason('freeze', { priv, editable });
  const free = Number(shop.freeRefreshes) || 0;
  const showReward = !!(reward && Array.isArray(reward.slots) && reward.slots.length);
  // [CUSTOM] (owner's report 2026-11-12 "our … cards still look kind of off, missing animation") a new set of cards (a
  // refresh, a new round's shop) comes in as the game's do: every card item plays card_item_refresh (up from 135 below
  // over 0.233 s) as root_layout fades its slots in (card_whole_refresh_normal, 0.1 s) — the cards are mounted anew
  // (`gen` in their keys) whenever the slots' ids change; buying keeps the ids (the sold slot keeps its id)
  const slotSig = slots.map((s) => s?.id ?? '').join('|');
  const genRef = useRef({ sig: slotSig, gen: 0 });
  if (genRef.current.sig !== slotSig) genRef.current = { sig: slotSig, gen: genRef.current.gen + 1 };
  const gen = genRef.current.gen;

  // A completed upgrade changes the level, so its confirmation cannot carry into the next upgrade.
  const levelKey = `lv:${shop.level ?? 1}`;
  // two-tap: the keys that may stay armed right now
  const keys = new Set();
  if (!collapsed) {
    if (!lvReason) keys.add(levelKey);
    // a reward offer hides the shop's cards (operators and the equipment slot, #617): only its own cards arm
    if (showReward) reward.slots.forEach((s, i) => { if (s && !s.sold) keys.add(armKey('r', i, s)); });
    else slots.forEach((s, i) => { if (s && !s.sold) keys.add(armKey(s.kind === 'item' ? 'i' : 'c', i, s)); });
  }
  const [armed, setArmed] = useTwoTap({ editable, keys });
  // the armed card's slot (game.js lights the tile a merge's elite will take — gameLogic.mergeTarget); kept before the
  // collapsed tab's early return (hook order)
  const armedSlot = armedSlotOf(armed, slots, showReward ? reward.slots : null);
  const armedSig = armedSlot ? `${armedSlot.kind}:${armedSlot.id}` : '';
  useEffect(() => { onArm?.(armedSlot ? { kind: armedSlot.kind === 'item' ? 'item' : 'chess', id: armedSlot.id } : null); }, [armedSig]);
  useEffect(() => () => onArm?.(null), []);
  // [CUSTOM] (owner's report 2026-11-10 "the entire shop is bigger than ours") the game-skinned bar grows up to
  // SHOP_SCALE.max from its bottom-right corner, as far as the width left of it allows (the corner buttons keep their
  // SHOP_SCALE.reserveRem on the left)
  useEffect(() => {
    const el = barRef?.current;
    if (!el || !el.classList?.contains('is-game') || typeof ResizeObserver !== 'function') return undefined;
    // [CUSTOM 2026-11-27] (owner: "…I do not want shop and battle analytics to overlap") the shop line is published on the
    // HUD (data-shop-line, event sp:shopline) and, while the 作战统计 panel is open, the bar shrinks to stay right of it
    const host = el.parentElement;
    let line = NaN;
    const fit = () => {
      const kNat = shopScale(el);
      if (!kNat) return;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 100;
      const row = el.querySelector('.shopbar__row');
      const cards = row ? row.querySelectorAll('.scard') : [];
      const gap = row ? parseFloat(getComputedStyle(el.querySelector('.shopbar__cards') || row).columnGap) || 0 : 0;
      const right = el.offsetLeft + el.offsetWidth;
      const next = Math.round(shopLineAt({ right, width: el.offsetWidth, k: kNat, slots: cards.length, step: cards[0] ? cards[0].offsetWidth + gap : 0 }));
      if (host && next !== line) {
        line = next;
        host.dataset.shopLine = String(line);
        globalThis.dispatchEvent?.(new Event('sp:shopline'));
      }
      // ([CUSTOM 2026-11-30] owner: "move battle analysis window to the right side" — docked above the shop's column there,
      // ending above the deployable tag, it never reaches the bar: only a left-docked panel makes it shrink)
      const panel = host ? host.querySelector(':scope > .combat-metrics:not(.combat-metrics--right)') : null;
      const k = panel ? shopFitScale(kNat, { right, width: el.offsetWidth, clearX: panel.offsetLeft + panel.offsetWidth + 0.1 * rem }) : kNat;
      el.style.setProperty('--shop-k', String(k));
    };
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    if (host) ro.observe(host);
    // the panel opening / closing (a child of the HUD) and resizing
    // ([CUSTOM 2026-12-16] owner, Samsung A34: "in prep, it struggles when clicking" — every HUD child coming or going (a
    // detail card, a popup) ran fit() at once, a layout forced in the middle of the tap (15 ms there): now only when the
    // panel itself comes or goes; its size, the bar's and the HUD's are the ResizeObserver's, after layout)
    let had;
    const watchPanel = () => {
      const p = host?.querySelector(':scope > .combat-metrics');
      if (p) ro.observe(p);
      if (!!p !== had) { had = !!p; fit(); }
    };
    const mo = host && typeof MutationObserver === 'function' ? new MutationObserver(watchPanel) : null;
    mo?.observe(host, { childList: true });
    watchPanel();
    return () => { ro.disconnect(); mo?.disconnect(); };
  }, [collapsed, !!shopSkin()]);
  /** First tap arms + opens the detail; the second buys (or says why it can't). */
  const tapCard = (kind, idx, slot, detailKind, reason, buy) => {
    const key = armKey(kind, idx, slot);
    if (armed !== key) { setArmed(key); onDetail(slot.id, detailKind, detailKind === 'chess' ? mergeHint(priv, slot.id) : null); return; }
    if (reason) { onRefuse?.(reason); return; }
    setArmed(null);
    onDetailClose?.();
    buy(idx);
  };
  const tapLevel = () => {
    if (armed !== levelKey) { setArmed(levelKey); return; }
    setArmed(null);
    onLevel();
  };

  if (collapsed) {
    const tabSkin = shopSkin();
    // [CUSTOM] (owner's report 2026-11-09 "when shop collapses during dragging operator the bottom right assets are missing")
    // the game's folded shop (autochess_shop main_view/state_able btn_open + group_money): bg_open_shadow, bg_open 1, the
    // LEVEL box (level, level_num) and the funds above it; the whole box opens the shop
    if (tabSkin && localAsset('ui/battle', 'bg_open_1')) {
      return html`<div class="shopbar-tab is-game is-fold" ref=${barRef} style=${tabSkin}>
        <div class="shopbar-tab__funds"><b class="num">${funds}</b></div>
        <button type="button" class="shopbar-tab__open" onClick=${() => onCollapse(false)} title=${t('展开商店')} aria-label=${t('展开商店')}>
          <i class="shopbar-tab__shadow"></i><i class="shopbar-tab__bg"></i>
          <span class="shopbar-tab__lv"><b class="num">${shop?.level ?? 1}</b></span>
          <${ShopRobot} />
        </button>
      </div>`;
    }
    return html`<div class=${cx('shopbar-tab', tabSkin && 'is-game')} ref=${barRef} style=${tabSkin}>
      <div class="shopbar-tab__funds"><${CoinGlyph} /><b class="num">${funds}</b></div>
      <button type="button" class="shopbar-tab__btn" onClick=${() => onCollapse(false)}><${Icon} name="chevronLeft" />${t('展开商店')}</button>
    </div>`;
  }

  const hk = { refresh: hotkeyLabelOf('refresh'), freeze: hotkeyLabelOf('freeze') }; // the player's keys (设置 → 快捷键)
  const skin = shopSkin();
  return html`<section class=${cx('shopbar', skin && 'is-game', frozen && 'is-frozen', !editable && 'is-locked', showReward && 'has-reward', armed && 'has-armed')} ref=${barRef} aria-label=${t('调度中心')} style=${skin}>
    <div class="shopbar__tools">
      <span class="shopbar__remain">${t('剩余可放置角色：')}<b class=${cx('num', remaining === 0 && 't-orange')}>${remaining}</b></span>
      <button type="button" class=${cx('toolbtn', 'toolbtn--ice', frozen && 'is-on')} disabled=${!!frzReason} onClick=${onFreeze}
        title=${frzReason || (frozen ? t('解冻商店 · {key}', { key: hk.freeze }) : t('冻结商店（下回合保留） · {key}', { key: hk.freeze }))}>
        ${/* [CUSTOM] (owner's report 2026-11-10) "Freeze" shows the plain snowflake (frozen_icon), "Unfreeze" the struck one */ ''}
        <${Img} src=${localAsset('ui/battle', frzReason ? 'frozen_icon_lock' : frozen ? 'frozen_icon2' : 'frozen_icon') || uiUrl(data.get('assets'), frozen ? 'shopPanel/frozen_icon2' : 'shopPanel/frozen_icon')} class="toolbtn__img" fallback=${html`<${Icon} name="snow" />`} />
        <span>${frozen ? t('解冻') : t('冻结')}</span>
      </button>
      <button type="button" class=${cx('toolbtn', 'toolbtn--amber', shop.specialRefresh && !refReason && 'is-special')} disabled=${!!refReason || refreshBusy} onClick=${onRefresh} title=${refReason || (refreshBusy ? t('正在刷新…') : t('刷新商店 · {key}', { key: hk.refresh }))}>
        ${shop.specialRefresh && !refReason ? html`<span class="toolbtn__fx" aria-hidden="true"><i class="toolbtn__glow"></i><span class="toolbtn__clip"><i class="toolbtn__sweep"></i></span></span>` : null}
        <${Img} src=${localAsset('ui/battle', refReason || refreshBusy ? 'refresh_icon_lock' : 'refresh_icon') || uiUrl(data.get('assets'), 'shopPanel/refresh_icon')} class="toolbtn__img" fallback=${html`<${Icon} name="refresh" />`} />
        <span>${t('刷新')}</span>
        ${/* [CUSTOM] (owner's report 2026-11-11 "when theres free refresh the refresh icon goes out of the button") the free
          refreshes sit where the price badge does (out of the row: the label in the row pushed the icon out of the
          1.28 wide button), on the game's FREE plate (cost_free); the count after it when more than one [ASSUMED]
          [CUSTOM 2026-11-27] (owner: "The xN in free above refresh should have the black container with green text style
          in it, not outside") the count is drawn inside the plate, in FREE's green (game-shop.css .toolbtn__free b) */ ''}
        ${free > 0 ? html`<span class="toolbtn__free" title=${t('免费 ×{free}', { free })}>${skin ? (free > 1 ? html`<b class="num">×${free}</b>` : null) : t('免费 ×{free}', { free })}</span>`
          : localAsset('ui/battle', 'cost_bg_1') ? html`<${CostBadge} price=${shop.refreshPrice ?? 1} poor=${!!(refReason || refreshBusy)} />`
          : html`<${HexBadge} value=${shop.refreshPrice ?? 1} tone=${refReason || refreshBusy ? 'dark' : 'gold'} size="sm" />`}
        ${/* [CUSTOM 2026-11-26] (owner: "remove all hotkey indicators on screen not needed") no F / R key plates in 冻结 / 刷新:
          the keys still work (game.js shortcutFor) and stay in the buttons' titles and 设置 → 快捷键 */ ''}
      </button>
    </div>
    <div class="shopbar__row">
      <${LevelCard} shop=${shop} reason=${lvReason} armed=${armed === levelKey} onTap=${tapLevel} />
      ${showReward ? html`<${RewardCards} offer=${reward} priv=${priv} editable=${editable} onPick=${onReward} onDetail=${onDetail} onLater=${onRewardLater}
          armed=${armed} onTap=${tapCard} offBonds=${offBonds} />`
        : html`<div class="shopbar__cards">
        ${chessSlots.map(({ s, i }) => {
          if (!s) return html`<${EmptyCard} key=${`e${i}`} />`;
          if (s.sold) return html`<${SoldCard} key=${`s${i}`} />`;
          const reason = shopBlockReason('buy', { priv, editable, slot: s, ...LOOKUPS });
          return html`<${ChessCardMemo} key=${`c${i}:${s.id}:${gen}`} slot=${s} idx=${i} priv=${priv} frozen=${slotFrozen(s, frozen)} onBuy=${onBuy} onDetail=${onDetail} offBonds=${offBonds}
              rev=${rev} reason=${reason} armed=${armed === armKey('c', i, s)} onTap=${editable ? (idx) => tapCard('c', idx, s, 'chess', reason, onBuy) : null} />`;
        })}
      </div>`}
      ${showReward ? null : html`<div class="shopbar__item">
        ${itemSlots.length
          ? itemSlots.map(({ s, i }) => {
            if (!s) return html`<${EmptyCard} key=${`ie${i}`} item=${true} />`;
            if (s.sold) return html`<${SoldCard} key=${`is${i}`} item=${true} />`;
            const reason = shopBlockReason('buy', { priv, editable, slot: s, ...LOOKUPS });
            return html`<${ItemCardMemo} key=${`i${i}:${s.id}:${gen}`} slot=${s} idx=${i} frozen=${slotFrozen(s, frozen)} onBuy=${onBuy} onDetail=${onDetail} reason=${reason} rev=${rev}
              armed=${armed === armKey('i', i, s)} onTap=${editable ? (idx) => tapCard('i', idx, s, 'item', reason, onBuy) : null} />`;
          })
          : layout?.item === 0 ? null : html`<${EmptyCard} item=${true} />`}
      </div>`}
      <div class="funds">
        ${skin ? html`<${ShopRobot} bubble=${false} />` : null}
        <div class="funds__hex">
          <${CoinGlyph} class="funds__coin" />
          <b class="funds__num num">${funds}</b>
        </div>
        <span class="funds__label">${t('目前资金')}</span>
        <button type="button" class="funds__collapse" onClick=${() => onCollapse(true)}><span>${t('收起')}</span><${Icon} name="close" /></button>
      </div>
    </div>
  </section>`;
}
