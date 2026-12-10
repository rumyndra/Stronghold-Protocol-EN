// Bond strip (active-bond discs under the top bar) and the bond detail popup: the key facts first (user playtest #2
// item 9: name, members in play / next threshold, layers, reached tier and its threshold row, the current effect with
// layer-resolved numbers), then the full description and the member list with owned / on-board state — operators that
// are members through 变形同构体 included (tagged 同构, gameLogic bondMembers; such a row opens the wearer's card with its
// items: the pair and the granted chip), so the list's count agrees with 在场 (a bond the mode never activates says
// 本局禁用 — gameLogic modeOffBonds). A core bond whose count holds 调和's +1 (the view entry's `harmony`, sent by the
// server — server/match/bondsMeta.js; never re-derived here) says so: 在场 n（含调和 +1）, and a 调和 row heads the member
// list naming the 调和 operators on that board (gameLogic harmonyMembers: 缪尔赛思 …; a tap opens the first one's card) —
// the +1 used to read as a miscount (GitHub issue #1, DESIGN §21.26). Opened from the detail panel's bond chips it docks
// beside that panel (`beside`: the panel's side).
// Research 06 §11.1: round mint discs, stack count over the disc, name below, sorted by stacks; grey =
// present but inactive; in 联防 / boss rounds the strip is dimmed ("层数叠加已禁用"). A bond the mode never activates
// that the player has members of (the server's `off` entry — server/match/bondsMeta.js offBondCounts: 标准's 投资人 奇迹
// 突袭 独行 …) comes last as a grey disc with ✕ and 本局禁用 under it instead of its count (community reports
// 「投资人等在休整区就能生效的盟约不生效」 / 「…不会触发斯卡蒂与异德的突袭」: the bond just vanished, 0.1.3). The popup's 成员
// header counts the hand members too for a bond that counts the hand (投资人 远见 奇迹: gameLogic memberHeadCount), as 在场
// already did.
// Watching a teammate (DESIGN §20.15, ui/watchBonds.js) the strip and the popup show THAT player's bonds and layers:
// the strip carries an amber "👁 name" tag (`owner`, the observing pill's spelling, research 09 §3.1) and amber rings,
// the popup a "👁 name 的盟约" line; its member list reads the teammate's operators on the field — in prep their bench
// too, counted like their own popup counts it (ui/watchBonds.js ownerBoard: hand / temp by the scout's `area`, GitHub
// #385); a battle sends no bench.
// 0.2.0 补位: a member the player fields as its stand-in (the own m.private.standIns; a teammate's unit that says so —
// UnitInfo `standInFor`) is drawn as the stand-in — avatar, name, a small 「替补」 mark on the thumbnail — and its row
// opens the stand-in's card (gameLogic memberStandIn; the owner's recall of the official mode, 2026-10-06).
// 0.2.1 自选编队 (the owner's report of 2026-10-07): each 自选 pick of the player (m.private.diy) is a row of every bond its
// operator carries — the operator's name and portrait with the 「自选」 tag, dimmed until owned (not bought, or not in the
// shop yet), ✕ when all its bonds are off this match (m.private.diyBanned) — and opens the operator's card; a watched
// teammate's 自选 pieces on the field are rows too (their picks are not sent), opening THEIR operator's card (the unit's
// pick goes with onMember: never the empty 甄选干员 slot's card). A 自选 piece that is a member through 变形同构体 shows its
// operator too, with the 「同构」 tag (#846: it showed the empty slot's 「甄」).

import { cloneElement } from '../../vendor/preact.module.js';
import { useEffect, useLayoutEffect, useRef } from '../../vendor/hooks.module.js';
import { html, BondDisc, Icon, MicroLabel, Tooltip } from './components.js';
import { RichText, UnitThumb, BondGlyph, GIcon, BondMarks } from './gameComponents.js';
import { sortBonds, bondMembers, nextThreshold, bondTier, harmonyMembers, HARMONY_BOND, briefingBondTip, diyGetter, diyRecordFor, memberStandIn, standInForText } from './gameLogic.js';
import { formatBondEffect } from './richText.js';
import { bondIconUrl } from './assetUrls.js';
import { data, localAsset } from '../data.js';
import { t, tParts, tName } from '../../../shared/i18n.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/**
 * [CUSTOM] (user request 2026-10-30) the bond strip scrolls by dragging it sideways — no arrow buttons — and only while
 * the bonds do not fit: a touch pans it natively (touch-action pan-x), a mouse / pen drag moves it here. A drag of
 * more than a few pixels does not also open the bond it started on.
 */
function BondScroller({ count, children }) {
  const viewport = useRef(null);
  useEffect(() => {
    const el = viewport.current;
    if (!el) return undefined;
    let drag = null;
    const over = () => el.scrollWidth > el.clientWidth + 1;
    const down = (e) => {
      if (e.pointerType === 'touch' || e.button !== 0 || !over()) return;
      drag = { x: e.clientX, left: el.scrollLeft, moved: false, id: e.pointerId };
    };
    const move = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) < 5) return;
      if (!drag.moved) { drag.moved = true; try { el.setPointerCapture(e.pointerId); } catch { /* released already */ } }
      el.scrollLeft = drag.left - dx;
    };
    const up = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const moved = drag.moved;
      drag = null;
      try { el.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
      if (moved) {
        // the click that follows a drag does not open a bond
        const eat = (c) => { c.stopPropagation(); c.preventDefault(); };
        el.addEventListener('click', eat, { capture: true, once: true });
        setTimeout(() => el.removeEventListener('click', eat, { capture: true }), 0);
      }
    };
    const wheel = (e) => {
      // a mouse wheel over an overflowing strip scrolls it sideways
      if (!over() || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
    };
  }, [viewport, count]);
  return html`<div class="bstrip-scroll">${cloneElement(children, { ref: viewport })}</div>`;
}

/**
 * [CUSTOM 2026-11-22] (owner: "i want the ring to show its tier 1 requirement … when you reach 3, stay at that. when you
 * have 4, change the ring to its t2 requirement, and when [it] hits 7, change to t3 requirement. this way people don't
 * have to open the banner to check") the strip ring has one bar per operator of the tier being worked toward: the first
 * threshold the member count has not passed (reached, it stays full until one more member), the last one past them all.
 * [CUSTOM 2026-11-25] (owner: "when the board has operators over the max operator count, for example 3/2 for swift, have
 * a second ring that sits just outside the first ring. This ring always has 3 segments … 4/2 swift is 2 segments first
 * ring completes. 2/3 segments for outer second ring lights up. Anything over that will not have a third ring") `over`:
 * the operators past the last threshold, at most RING_OVER_SEGS (the outer ring's lit bars; 0 = no outer ring).
 * → { segments, filled, over } (segments and filled null for a bond without thresholds, over 0).
 */
export const RING_OVER_SEGS = 3;
export function ringOf(count, th) {
  const ts = (Array.isArray(th) ? th : []).filter((n) => n > 0);
  if (!ts.length) return { segments: null, filled: null, over: 0 };
  const c = Math.max(0, Number(count) || 0);
  const last = ts[ts.length - 1];
  const goal = ts.find((n) => c <= n) ?? last;
  return { segments: goal, filled: Math.min(goal, c), over: Math.min(RING_OVER_SEGS, Math.max(0, c - last)) };
}

/**
 * @param {{ bonds: any[], layersDisabled?: boolean, onOpen:(bondId:string)=>void, openId?: string|null,
 *   owner?: string|null, star?: any, myId?: string|null }} props — owner: the watched teammate's name (null = your own
 *   bonds); star: the m.public player whose board this is when they starred a 主盟约 (players[].star)
 * [CUSTOM 2026-12-04] (owner: "the star will be a little bookmark on the top right of the circle, persists … in game as
 * well, when you view their board") the strip's owner's 主盟约 carries the bookmark (components.js BondMarks); while the
 * board has no member of it yet, it leads the strip as a dim disc (0/its first threshold, nothing to open) so the plan
 * still shows.
 */
export function BondStrip({ bonds, layersDisabled = false, onOpen, openId = null, owner = null, star = null, myId = null }) {
  const sorted = sortBonds(bonds, (id) => data.lookup('bonds', id));
  const starId = star && typeof star.star === 'string' ? star.star : null;
  const starRec = starId ? data.lookup('bonds', starId) : null;
  const mark = (id) => (starId && id === starId ? html`<${BondMarks} players=${[star]} myId=${myId} />` : null);
  const plan = starRec && !sorted.some((b) => b.bondId === starId) ? starRec : null;
  if (!sorted.length && !plan) {
    // [CUSTOM] (user request 2026-10-30) a watched teammate's strip names nobody: empty, it takes no space
    if (owner) return null;
    return html`<div class=${cx('bstrip', 'bstrip--empty')}>
      <${MicroLabel}>ALLIANCES</${MicroLabel}><span>${t('部署干员以激活盟约')}</span></div>`;
  }
  const m = data.get('assets');
  const shown = sorted;
  const strip = html`<div tabindex="0" class=${cx('bstrip', layersDisabled && 'is-frozen', owner && 'is-other')} role="list"
      aria-label=${owner ? t('{owner} 的盟约', { owner }) : t('我的盟约')} data-owner=${owner || null}>
    ${plan ? html`<div key=${`plan-${starId}`} role="listitem" data-bond=${starId} data-plan="1" class="bslot is-plan"
        title=${t('主盟约：{name}', { name: plan.name || starId })}>
      <${BondDisc} name=${plan.name || starId} icon=${bondIconUrl(m, starId)} tier=${0} maxTier=${Math.max(1, (plan.thresholds || []).length)}
        active=${false} size="sm" showName=${true} segments=${ringOf(0, plan.thresholds || []).segments} segFilled=${0}
        title=${t('主盟约：{name}', { name: plan.name || starId })} mark=${mark(starId)} />
      <span class="bslot__count num">0<small>/${(plan.thresholds || [])[0] ?? '-'}</small></span>
    </div>` : null}
    ${shown.map((b) => {
      const rec = data.lookup('bonds', b.bondId);
      const th = Array.isArray(b.thresholds) && b.thresholds.length ? b.thresholds : rec?.thresholds || [];
      if (b.off) {
        // a bond the mode never activates, with members: the briefing's grey ✕ disc, no stack count, 本局禁用 under it
        const name = rec?.name || b.bondId;
        return html`<div key=${b.bondId} role="listitem" data-bond=${b.bondId} data-off="1"
            class=${cx('bslot', 'is-off', openId === b.bondId && 'is-open')}>
          <${BondDisc} name=${name} icon=${bondIconUrl(m, b.bondId)} tier=${0} maxTier=${Math.max(1, th.length)} active=${false}
            segments=${ringOf(b.count, th).segments} segFilled=${ringOf(b.count, th).filled} segOver=${ringOf(b.count, th).over}
            disabled=${true} size="sm" showName=${true} layersDisabled=${layersDisabled} onClick=${() => onOpen(b.bondId)} mark=${mark(b.bondId)}
            title=${t('{tip} · {n} 名成员', { tip: briefingBondTip(name, 'off'), n: b.count ?? 0 })} />
          <span class="bslot__count bslot__off">${t('本局禁用')}</span>
        </div>`;
      }
      const next = nextThreshold(b.count ?? 0, th);
      return html`<div key=${b.bondId} role="listitem" data-bond=${b.bondId} data-harmony=${b.harmony > 0 ? b.harmony : null}
          class=${cx('bslot', b.active && 'is-active', openId === b.bondId && 'is-open')}>
        <${BondDisc} name=${rec?.name || b.bondId} icon=${bondIconUrl(m, b.bondId)} layers=${rec?.noStack ? undefined : b.layers ?? 0}
          tier=${b.tier ?? 0} maxTier=${Math.max(1, th.length)} active=${!!b.active} size="sm" showName=${true}
          segments=${ringOf(b.count, th).segments} segFilled=${ringOf(b.count, th).filled} segOver=${ringOf(b.count, th).over}
          layersDisabled=${layersDisabled} onClick=${() => onOpen(b.bondId)} mark=${mark(b.bondId)}
          title=${`${rec?.name || b.bondId} ${b.count ?? 0}/${next ?? th[th.length - 1] ?? '-'}${b.harmony > 0 ? t('（含调和 +{harmony}）', { harmony: b.harmony }) : ''}`} />
        <span class=${cx('bslot__count', 'num', next == null && 'is-max')}>${b.count ?? 0}<small>/${next ?? th[th.length - 1] ?? '-'}</small></span>
      </div>`;
    })}
  </div>`;
  const content = html`<${BondScroller} count=${sorted.length + (plan ? 1 : 0)}>${strip}<//>`;
  return layersDisabled ? html`<${Tooltip} text=${t('层数叠加已禁用')} placement="bottom">${content}<//>` : content;
}

// [CUSTOM 2026-11-26] (owner: "make alliance banner open like the image shown, aligning left of it with the exit button's
// left border … make the banner non movable but scrollable vertically") the popup is no longer dragged (ui/cardDrag.js is
// not bound any more): the 'left' place docks under the top-left chrome with its left edge on the exit button's left edge,
// every place is capped to the HUD's height and scrolls inside (css .bpop overflow-y / touch-action pan-y).
/** gap (rem) between the top-left chrome's bottom and the docked popup; the popup keeps BPOP_BOTTOM_GAP rem from the bottom */
export const BPOP_DOCK_GAP = 0.2;
export const BPOP_BOTTOM_GAP = 0.3;
/**
 * Where the 'left' bond popup docks, in the HUD layer's px: left = the exit button's left edge, top = under the lowest
 * piece of the top-left chrome (+ BPOP_DOCK_GAP rem), maxHeight = down to BPOP_BOTTOM_GAP rem above the HUD's bottom.
 * Without the exit button (no chrome measured) left / top are null (the css place stays).
 * [CUSTOM 2026-11-27] (owner: "have alliance banner only scrollable when it would cover the shop otherwise") `shop`: the
 * open shop bar's measured parts (prep: its card row and tools, or the folded tab); a part under the popup's columns
 * (`left` / `width`: its css left before docking and its width) ends it BPOP_BOTTOM_GAP rem above that part's top
 * instead — the cap that makes it scroll. No shop (combat, settle) or none under it: the HUD's bottom, as before.
 * (owner: "alliance banner and chat: yes same for that too") the bottom-left corner's pieces (交流 …: CORNER_PARTS) are
 * in `shop` too, in every phase.
 * @param {{ exit: {left:number,top:number,bottom:number}|null, parts: {bottom:number}[], top: number, hostH: number, rem: number,
 *   left?: number, width?: number, shop?: {left:number,right:number,top:number}[] }} g
 *   `top`: the popup's current top when there is nothing to dock under
 * @returns {{ left: number|null, top: number|null, maxHeight: number }}
 */
export function bondPopupDock({ exit, parts = [], top, hostH, rem, left: left0 = null, width = 0, shop = [] }) {
  const R = rem > 0 ? rem : 100;
  let left = null, y = null;
  if (exit && Number.isFinite(exit.left)) {
    left = Math.max(0, exit.left);
    y = Math.max(exit.bottom, ...parts.map((p) => p.bottom).filter(Number.isFinite)) + R * BPOP_DOCK_GAP;
  }
  const t = y ?? top ?? 0;
  let floor = hostH - R * BPOP_BOTTOM_GAP;
  const x0 = left ?? left0;
  if (Number.isFinite(x0) && width > 0) {
    for (const s of shop || []) {
      // (a part that starts above the popup's own top cannot be kept clear: it is left out rather than squash the popup)
      if (!s || !(s.right > x0 && s.left < x0 + width) || !(s.top > t)) continue;
      floor = Math.min(floor, s.top - R * BPOP_BOTTOM_GAP);
    }
  }
  return { left, top: y, maxHeight: Math.max(R, floor - t) };
}
/** el's box in `host`'s coordinates through the offsetParent chain (no transforms: the HUD's entry animations do not count) */
function boxIn(el, host) {
  let x = 0, y = 0, n = el;
  while (n && n !== host) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
  if (n !== host) {
    // host is not on el's offsetParent chain: fall back to client rects
    const a = el.getBoundingClientRect(), h = host.getBoundingClientRect();
    return { left: a.left - h.left, right: a.right - h.left, top: a.top - h.top, bottom: a.bottom - h.top };
  }
  return { left: x, right: x + el.offsetWidth, top: y, bottom: y + el.offsetHeight };
}
/** the top-left chrome the docked popup sits under (css/screens/game.css .gtop__left: exit, the pill grid, marks) */
const CHROME = '.gtop__left .gtop__exit, .gtop__left .gtop__grid, .gtop__left .gtop__test, .gtop__left .gtop__mod, .gtop__left .gtop__rules';
/** [CUSTOM 2026-11-27] (owner: "…only scrollable when it would cover the shop otherwise") the shop bar's visible parts
 * (ui/shopBar.js: the card row, 剩余可放置角色 / 冻结 / 刷新, or the folded tab) — not the bar's box, which spans the empty
 * space left of the tools */
export const SHOP_PARTS = '.shopbar .shopbar__row, .shopbar .shopbar__tools > *, .shopbar-tab';
/** [CUSTOM 2026-11-27] (owner: "alliance banner and chat: yes same for that too") the bottom-left corner's pieces
 * (screens/game.js .gm__corner: the 交流 button — not its open panel —, the effects beside it, the AI 协作 entry, the
 * loadout button above them): kept clear the same way as the shop */
export const CORNER_PARTS = '.gm__corner .ewheel__btn, .gm__corner-row > :not(.ewheel), .gm__corner-tools > *';
/** everything under the popup it ends above (dockPopup) and re-measures on (PopupFit) */
export const BELOW_PARTS = `${SHOP_PARTS}, ${CORNER_PARTS}`;
export function dockPopup(el, at) {
  const host = el.offsetParent;
  if (!host) return;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 100;
  const root = el.closest('.gm') || document;
  const exitEl = at === 'left' ? root.querySelector('.gtop__left .gtop__exit') : null;
  const exit = exitEl && exitEl.offsetWidth > 0 ? boxIn(exitEl, host) : null;
  const parts = exit ? [...root.querySelectorAll(CHROME)].filter((e) => e.offsetWidth > 0 && e.offsetHeight > 0).map((e) => boxIn(e, host)) : [];
  // (the drawn boxes: the game-skinned bar is scaled up from its bottom-right corner — game-shop.css --shop-k — so its
  // offset boxes are smaller than what is seen; its entry slide ends with an animationend PopupFit re-measures on)
  const hr = host.getBoundingClientRect();
  const shop = [...root.querySelectorAll(BELOW_PARTS)].filter((e) => e.offsetWidth > 0 && e.offsetHeight > 0).map((e) => {
    const r = e.getBoundingClientRect();
    return { left: r.left - hr.left, right: r.right - hr.left, top: r.top - hr.top };
  });
  el.style.left = ''; el.style.top = '';
  const d = bondPopupDock({ exit, parts, top: el.offsetTop, left: el.offsetLeft, width: el.offsetWidth, shop, hostH: host.clientHeight, rem });
  if (d.left != null) el.style.left = `${d.left}px`;
  if (d.top != null) el.style.top = `${d.top}px`;
  el.style.maxHeight = `${d.maxHeight}px`;
}
/**
 * [CUSTOM 2026-11-27] (owner: "have alliance banner only scrollable when it would cover the shop otherwise") the popup
 * scrolls only when its content is taller than the cap dockPopup set: then `is-scroll` (overflow, the reserved scrollbar
 * gutter), otherwise `is-fit` (natural height, no scrolling, no gutter). Decided without the gutter first, so a popup
 * that fits never flips; the member names are fitted to the columns of the state chosen.
 * @param {HTMLElement} el
 */
export function fitPopupScroll(el) {
  const y = el.scrollTop;   // a re-fit (resize, the shop folding) keeps the reader's place
  el.classList.remove('is-scroll');
  el.classList.add('is-fit');
  fitMemberNames(el);
  if (el.scrollHeight > el.clientHeight + 1) {
    el.classList.remove('is-fit');
    el.classList.add('is-scroll');
    fitMemberNames(el);
    el.scrollTop = y;
  } else el.scrollTop = 0;
}

// [CUSTOM 2026-11-26] (owner: "Use a skinner text for operator names, so that all operator names can fit in two lines no
// '...'" / "Only long names shrink.") the member names use a condensed face (css .bpop__mname: Rajdhani / Roboto
// Condensed …) at their original size and never clamp: only a name that would need a third line or split a word is
// stepped down here, just enough to fit two lines.
/** the smallest a member name is stepped down to (px) */
export const MNAME_MIN_PX = 4;
/** a name's display text: a break opportunity after '/' (Alliance/Supportive Operator) */
export const mnameText = (s) => String(s ?? '').replace(/\/(?=\S)/g, '/\u200b');
/**
 * [CUSTOM 2026-11-26] (owner: "Only long names shrink.") a name that fits two lines at the css size keeps it; one that
 * would need a third line (or split a word) gets the largest inline font-size that fits two (a binary search between
 * MNAME_MIN_PX and the css size, to 0.05 px).
 * @param {HTMLElement} root
 */
export function fitMemberNames(root, again = true) {
  const w0 = root.clientWidth;
  for (const n of root.querySelectorAll('.bpop__mname')) {
    n.style.fontSize = '';
    const cs = getComputedStyle(n);
    const base = parseFloat(cs.fontSize) || 10;
    const lh = parseFloat(cs.lineHeight);
    const ratio = Number.isFinite(lh) && base > 0 ? lh / base : 1.15;
    const pad = parseFloat(cs.paddingBottom) || 0;
    const fits = (fs) => {
      n.style.fontSize = `${fs}px`;
      return n.scrollWidth <= n.clientWidth + 0.5 && n.scrollHeight - pad <= 2 * ratio * fs + 1;
    };
    n.style.fontSize = '';
    if (n.scrollWidth <= n.clientWidth + 0.5 && n.scrollHeight - pad <= 2 * ratio * base + 1) continue;
    let lo = MNAME_MIN_PX, hi = base;
    while (hi - lo > 0.05) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
    // rounded down (and a hair under): a size rounded up can land back over the edge it was searched to stay under
    n.style.fontSize = `${Math.max(MNAME_MIN_PX, Math.floor(lo * 100) / 100 - 0.02).toFixed(2)}px`;
  }
  // shrinking can take the scrollbar away (or bring it): the columns change width, so fit once more
  if (again && root.clientWidth !== w0) fitMemberNames(root, false);
}

/**
 * [CUSTOM 2026-11-27] (owner: "The battle analytics banner will open similar position to alliance banner, goes down to chat,
 * only scrollable if blocking") the alliance popup's re-measuring, shared with the 作战统计 panel (ui/combatMetrics.js):
 * runs `run` now and again whenever the HUD, the popup, the shop parts or the bottom-left corner change size, the shop
 * bar opens / folds / goes, its slide-in ends, the fonts arrive or the window resizes. Returns the cleanup.
 * @param {HTMLElement} el @param {() => void} run
 */
export function observeDock(el, run) {
  run();
  const fonts = typeof document !== 'undefined' ? document.fonts : null;
  let live = true;
  // [CUSTOM 2026-11-27] (owner: "have alliance banner only scrollable when it would cover the shop otherwise") measured,
  // never assumed: the cap follows the HUD's size, the popup's own content (text size, a member joining) and the shop
  // bar — its parts resizing, and it opening, folding (收起 / a deploy fold) or going away (combat) while the popup is
  // open (a MutationObserver on the HUD's children re-binds the ResizeObserver to the shop parts there now)
  let raf = 0;
  const later = () => {
    if (!live || raf) return;
    raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => { raf = 0; if (live) run(); }) : (run(), 0);
  };
  const host = el.offsetParent;
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(later) : null;
  const bind = () => {
    if (!ro) return;
    ro.disconnect();
    ro.observe(el);
    if (host) ro.observe(host);
    const root = el.closest('.gm') || document;
    for (const p of root.querySelectorAll(BELOW_PARTS)) ro.observe(p);
    // (the corner itself: a piece appearing in it — the AI 协作 entry, an effect — resizes it)
    const corner = root.querySelector('.gm__corner');
    if (corner) ro.observe(corner);
  };
  bind();
  const mo = host && typeof MutationObserver === 'function' ? new MutationObserver(() => { bind(); later(); }) : null;
  mo?.observe(host, { childList: true });
  host?.addEventListener('animationend', later);   // the shop bar's slide-in (shop-up) ends where it is measured
  fonts?.ready?.then(() => { if (live) run(); });
  fonts?.addEventListener?.('loadingdone', run);
  addEventListener('resize', later);
  return () => {
    live = false;
    if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
    ro?.disconnect(); mo?.disconnect(); host?.removeEventListener('animationend', later);
    fonts?.removeEventListener?.('loadingdone', run); removeEventListener('resize', later);
  };
}

/**
 * [CUSTOM 2026-11-26] (owner: "aligning left of it with the exit button's left border … non movable but scrollable
 * vertically" / "operator names can fit in two lines no '...'") a hidden marker inside the popup that docks it, caps its
 * height and fits the member names (dockPopup / fitMemberNames) — again on resize and once the web fonts arrive (the
 * condensed face changes every name's width). Its own component so BondPopup stays a hook-free function.
 */
function PopupFit({ at, bondId, memberKey, owner, art }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current?.parentElement;
    if (!el) return undefined;
    const run = () => { try { dockPopup(el, at); fitPopupScroll(el); } catch { /* detached */ } };
    el.scrollTop = 0;
    return observeDock(el, run);
  }, [bondId, at, memberKey, owner, art]);
  return html`<i ref=${ref} class="bpop__fit" hidden aria-hidden="true"></i>`;
}

/** [CUSTOM 2026-11-21] the alliance card's art from the game (autochess_hud_bond_detail_dialog). */
const BPOP_ART = ['detail_bg', 'title_char_icon', 'active_icon', 'bond_active_bg', 'bond_inactive_bg', 'active_stack_bg', 'stack_bg'];

/**
 * Bond detail popup.
 * @param {{ bondId: string, entry?: any, priv?: any, banned?: string[], onClose: Function,
 *   onMember?: (chessId:string, items?:string[]|null, standInFor?:string|null, diy?:any)=>void,
 *   place?: 'left'|'beside'|'besideR'|'right'|null, over?: boolean, beside?: 'left'|'right'|null, owner?: string|null, off?: boolean }} props —
 *   `place`: where it opens (gameLogic bondPopupPlace; `beside: 'left'` = the older spelling of 'beside'); `over`: above the
 *   detail card; `owner`: the watched teammate's name (`entry` / `priv` are then theirs: ui/watchBonds.js); `onMember`
 *   gets a 变形同构体 row's item ids too (its card shows the pair and the granted chip), null for a plain member, and a
 *   stand-in row's `standInFor` (0.2.0 补位: a teammate's card then shows the stand-in too), and a teammate's 自选 row's
 *   pick (`diy`, its unit's: the card composes their operator; the own rows' card reads m.private.diy); `off`: the
 *   mode never activates this bond (gameLogic modeOffBonds — 标准's 10 inactive bonds): 本局禁用 instead of 未激活, with a
 *   note, no 在场 count and no 当前效果 block (its numbers would promise an effect the mode never gives; the bond text stays).
 *   `entry.harmony` (the server's bond views: the +1 调和 added to `count`): 在场 n（含调和 +1） and the 调和 row
 */
export function BondPopup({ bondId, entry, priv, banned = [], onClose, onMember, place = null, over = false, beside = null, owner = null, ownerId, off = false, morphMode = 'official' }) {
  const b = data.lookup('bonds', bondId);
  if (!b) return null;
  const count = entry?.count ?? 0;
  const layers = entry?.layers ?? 0;
  const th = Array.isArray(entry?.thresholds) && entry.thresholds.length ? entry.thresholds : b.thresholds || [];
  const tier = off ? 0 : entry?.tier ?? bondTier(count, th, b.maxCount);
  const active = !off && (entry ? !!entry.active : tier > 0);
  // (自选 pieces are their operators: the own ones by m.private.diy, a watched teammate's by the pick its unit carries)
  const dd = { chess: data.get('chess'), backups: data.get('backups') };
  const getChess = diyGetter((id) => data.lookup('chess', id), priv, dd);
  const pieceRecord = (p) => (p && p.diy && typeof p.diy === 'object' ? diyRecordFor(data.lookup('chess', p.id), p.diy, dd) : null) || getChess(p.id);
  const members = bondMembers(b, priv, banned, getChess, (id) => data.lookup('items', id), pieceRecord, morphMode);
  // 补位: the stand-in a row shows (a 自选 row — a member, or one through 变形同构体 with its record `rec` — is its operator already)
  const rawChess = (id) => data.lookup('chess', id);
  const siOf = (mb) => (mb.diy || mb.rec ? null : memberStandIn(priv, rawChess(mb.id), data.get('backups'), rawChess));
  const countsHand = entry?.countsHand ?? b.countsHand;
  const next = nextThreshold(count, th);
  const hasNow = !off && !!(b.effectDescRaw || b.effectDesc);
  const at = place || (beside === 'left' ? 'beside' : 'left');
  // 调和's +1 in this count (the server's word), and the 调和 operators on that board who give it
  const harmony = !off && Number.isInteger(entry?.harmony) && entry.harmony > 0 ? entry.harmony : 0;
  const harmonyBy = harmony ? harmonyMembers(priv, getChess).map((x) => {
    const si = memberStandIn(priv, rawChess(x.id), data.get('backups'), rawChess);
    return si ? { ...x, name: si.name } : x;
  }) : [];
  const harmonyName = data.lookup('bonds', HARMONY_BOND)?.name || tName('调和');
  const harmonyText = harmonyBy.length ? t('{names} 在场：核心盟约激活人数 +{harmony}', { names: harmonyBy.map((x) => x.name), harmony })
    : t('{harmonyName}已激活：核心盟约激活人数 +{harmony}', { harmonyName, harmony });
  // the game's dialog art (ui/battle), as CSS variables — or null without it (the look-alike stays)
  const art = BPOP_ART.every((n) => localAsset('ui/battle', n))
    ? BPOP_ART.map((n) => `--s-${n.replace(/_/g, '-')}:url("${localAsset('ui/battle', n)}")`).join(';') : null;
  return html`<div class=${cx('bpop', 'brackets', `bpop--${at}`, over && 'is-over', owner && 'is-other', art && 'is-official')} style=${art || undefined} data-place=${at} data-owner=${owner || null}
      role="dialog" aria-label=${owner ? t('{owner} 的盟约：{name}', { owner, name: b.name }) : t('盟约：{name}', { name: b.name })}>
    ${/* [CUSTOM 2026-11-26] (owner: "remove the x on top right of the banner, move the stack and operator count to the right. x
      isn't necessary because banner closes when you click anywhere else on the field") — a tap elsewhere, the disc again or
      Escape closes it (screens/game.js) */ ''}
    ${art && active ? html`<i class="bpop__glow" aria-hidden="true"></i>` : null}
    <${PopupFit} at=${at} bondId=${bondId} memberKey=${members.map((mb) => mb.id).join(',')} owner=${owner} art=${art} />
    <header class="bpop__head">
      <div class=${cx('bpop__disc', active && 'is-active')}><${BondGlyph} bondId=${bondId} /></div>
      <div class="bpop__titles">
        <${MicroLabel} tone="mint">${b.isCore ? 'CORE ALLIANCE' : 'ADD-ON ALLIANCE'}</${MicroLabel}>
        ${owner ? html`<span class="bpop__owner"><${GIcon} name="eye" />${tParts('{owner} 的盟约', { owner: html`<b>${owner}</b>` })}</span>` : null}
        <h3 class="bpop__name">${b.name}</h3>
      </div>
      ${/* [CUSTOM 2026-11-21] (owner) the operator count and the stacks at the top right, in the game's look
        (autochess_hud_bond_detail_dialog active_group / inactive_group: title_char_icon, the count, active_icon on
        bond_active_bg / bond_inactive_bg; stack_group on stack_bg) */ ''}
      <div class="bpop__facts">
        ${off ? html`<span class="t-lo">${t('本局禁用')}</span>` : html`<span class=${cx('bpop__cnt', active && 'is-active')} title=${t('在场')}>
          <i class="bpop__cnt-icon" aria-hidden="true"></i><b class="num">${count}</b>${/* [CUSTOM 2026-11-23] (owner: "When alliances reach the 6/6 or 7/6 or above, the /6 part is removed. Do not do that just say 7/6") the top tier's count once it is reached */ ''}${next != null || th.length ? html`<small class="num">/${next ?? th[th.length - 1]}</small>` : null}
          ${active ? html`<i class="bpop__cnt-ok" aria-hidden="true"></i>` : null}</span>`}
        ${b.noStack ? html`<span class="bpop__stack"><span>${t('层数不显示')}</span></span>` : html`<span class="bpop__stack"><span>${t('层数')}</span><b class="num">${layers}</b></span>`}
        ${!off && (countsHand || harmony) ? html`<span class="bpop__fnote">${countsHand ? html`<small>${t('（含整备区）')}</small>` : null}${harmony ? html`<small class="bpop__hnote" data-harmony=${harmony}>${t('（含{harmonyName} +{harmony}）', { harmonyName, harmony })}</small>` : null}</span>` : null}
      </div>
    </header>
    ${off ? html`<p class="bpop__off" role="note">${t('本模式下该盟约不会激活（其干员仍可能因所属的其他盟约出现）')}</p>` : null}
    ${hasNow ? html`<section class="bpop__sec bpop__sec--now">
      <h4>${t('当前效果')} ${b.noStack ? null : html`<small class="num">${t('（{layers} 层）', { layers })}</small>`}</h4>
      <${RichText} as="p" text=${formatBondEffect(b, layers)} class="bpop__desc" />
    </section>` : null}
    ${hasNow ? null : html`<section class="bpop__sec">
      <h4>${t('盟约效果')}</h4>
      <${RichText} as="p" text=${b.descRaw || b.desc} class="bpop__desc" />
    </section>`}
    <section class="bpop__sec">
      ${harmony ? (harmonyBy.length
        ? html`<button type="button" class="bpop__harmony" data-harmony=${harmony} title=${harmonyText} onClick=${() => onMember?.(harmonyBy[0].id, null)}>
          <${BondGlyph} bondId=${HARMONY_BOND} /><b>${harmonyName} +${harmony}</b><span>${harmonyText}</span></button>`
        : html`<div class="bpop__harmony" role="note" data-harmony=${harmony} title=${harmonyText}>
          <${BondGlyph} bondId=${HARMONY_BOND} /><b>${harmonyName} +${harmony}</b><span>${harmonyText}</span></div>`) : null}
      <div class="bpop__members">
        ${members.map((mb) => {
          const si = siOf(mb);
          const name = si ? si.name : mb.name;
          const items = mb.granted && Array.isArray(mb.items) ? mb.items : null;
          return html`<button key=${mb.id} type="button" class=${cx('bpop__member', mb.onBoard && 'is-on', mb.owned && !mb.onBoard && 'is-owned', mb.banned && 'is-banned', mb.granted && 'is-granted', si && 'is-standin')}
              onClick=${() => (si ? onMember?.(mb.id, items, si.standInFor) : mb.pick ? onMember?.(mb.id, items, null, mb.pick) : onMember?.(mb.id, items))}
              data-granted=${mb.granted ? '1' : null} data-standin=${si ? si.charId : null} data-diy=${mb.diy ? mb.rec?.charId || '1' : null}
              title=${`${name}${si ? t('（{note}）', { note: standInForText(mb.name) }) : ''}${mb.granted ? t('（变形同构体：视为本盟约成员）') : ''}${mb.banned ? t('（本局禁用）') : mb.onBoard ? t('（在场）') : mb.owned ? t('（整备区）') : ''}`}>
            <${UnitThumb} kind="chess" id=${mb.id} ownerId=${ownerId ?? priv?.playerId} size="sm" dim=${!mb.owned || mb.banned} rec=${si || mb.rec || null} title=${name} />
            <span class="bpop__mname">${mnameText(name)}</span>
            ${mb.banned ? html`<span class="bpop__ban"><${Icon} name="close" /></span>` : null}
            ${mb.granted ? html`<span class="bpop__iso" aria-hidden="true">${t('同构')}</span>` : null}
            ${mb.diy ? html`<span class="bpop__iso bpop__diy" data-diy="1" aria-hidden="true">${t('自选')}</span>` : null}
          </button>`;
        })}
      </div>
    </section>
  </div>`;
}
