import { useEffect, useLayoutEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html, useTicker } from './components.js';
import { UnitThumb, PlayerAvatar } from './gameComponents.js';
import { data } from '../data.js';
import { tokenHasOwnArt } from './assetUrls.js';
import { dockPopup, observeDock } from './bondStrip.js';
import { battleRunner } from '../battle/runner.js';
import { t, N_, tName } from '../../../shared/i18n.js';

// [CUSTOM 2026-11-26] (owner: "rename combat analysis to battle analytics. remove redundant smaller word. remove x top right,
// will close clicking anywhere else instead. remove previous battle tab … make them into filters … i want this to be live and
// change immediately to the other player's when you switch view to them. during prep phase of next round the stats stays for
// previous round, resets when battle starts") over battle/metrics.js' rows of the player on screen.
// [CUSTOM 2026-11-27] (owner: "For battle analytics need major changes — come up with proper categories. Think of what stats
// are good for displaying … right now we are using tabs to change which stat is displayed. That takes up too much screen space
// for a live battle. Come up with a good way to switch categories … The battle analytics banner will open similar position to
// alliance banner, goes down to chat, only scrollable if blocking") one header line instead of three rows of tabs:
//   ‹  [进攻 · 造成伤害 ▾]  ›        [本战 | 本局]
// the middle opens a menu of every stat grouped by category (one tap to any of them), ‹ / › step through them in order
// (one tap during a fight, no menu over the field); a stat with a split (damage type, status, alliance) gets one thin chip
// row that doubles as the bar's legend. The categories: 总览 (each operator's damage / taken / healing / kills at once),
// 进攻 (damage dealt with DPS and share, biggest hit, kills), 防守 (damage taken, negated, block time, times downed), 支援
// (healing with HPS, status time on enemies, alliance stacks, skills used). Docked like the alliance popup (ui/bondStrip.js
// dockPopup: under the top-left chrome, its left on the exit button's, ending above the shop / the 交流 corner) and only the
// list scrolls, only when it is longer than that.

const TYPES = Object.freeze([
  { id: 'phys', label: N_('物理') }, { id: 'arts', label: N_('法术') },
  { id: 'true', label: N_('真实') }, { id: 'elemental', label: N_('元素') },
]);
// [CUSTOM 2026-11-30] (owner: "change battle analysis to leaderboard … dropdown list simplify to damage dealt, damage taken,
// healing done. those are the three options only. no need for second column. get rid of stale code for other calculations
// this tracks") three stats, one column; a damage stat splits by type (its chips), healing has no split.
export const METRIC_ORDER = Object.freeze(['dealt', 'taken', 'healing']);
/** Each stat: its label, the row's per-type field (a damage stat) or its value, and its bar's tone. */
const METRICS = Object.freeze({
  dealt: { label: N_('造成伤害'), split: 'types', field: 'types', tone: 'offense' },
  taken: { label: N_('承受伤害'), split: 'types', field: 'taken', tone: 'defense' },
  healing: { label: N_('治疗量'), split: null, value: (r) => r.healing || 0, tone: 'support' },
});
const number = (n) => Math.round(n || 0).toLocaleString('zh-CN');
const sum = (o) => Object.values(o || {}).reduce((a, b) => a + (Number(b) || 0), 0);

/** A row's value of `metric` for `split` ('all' or a type / status / alliance id). */
export function metricValue(row, metric, split = 'all') {
  const m = METRICS[metric];
  if (!m || !row) return 0;
  if (m.value) return m.value(row);
  const o = row[m.field] || {};
  return split === 'all' ? sum(o) : Number(o[split]) || 0;
}

/** The splits a stat offers: the damage types, or none. */
export function metricSplits(metric) {
  return METRICS[metric]?.split === 'types' ? TYPES.map((x) => x.id) : [];
}

const splitLabel = (id) => (id === 'all' ? t('全部') : t(TYPES.find((x) => x.id === id)?.label || id));
/**
 * [CUSTOM 2026-11-27] (owner: "Resize this window. The width: ends at where the shop is in this image. The height: top is
 * good, bottom stretch to where the chat starts"; then: right edge a little left of the 🔍 bracket — dockMetrics) the panel's
 * right edge on the shop line (ui/shopBar.js shopLineAt: where a
 * 5-card shop starts — the HUD's data-shop-line, kept from the last prep through combat; the shop shrinks to stay right of
 * the panel when it has more cards) less METRICS_GAP rem, between METRICS_W_MIN and METRICS_W_MAX rem (no line yet: the css
 * width); then docked as the alliance popup (ui/bondStrip.js dockPopup: left on the exit button's, top under the top-left
 * chrome, its cap ending above the 交流 corner) and stretched to that cap — the list scrolls inside.
 */
export const METRICS_GAP = 0.08;
export const METRICS_W_MIN = 3.6;
export const METRICS_W_MAX = 8;
export function metricsWidth(line, left, rem) {
  if (!Number.isFinite(line) || !(rem > 0)) return null;
  return Math.max(METRICS_W_MIN * rem, Math.min(METRICS_W_MAX * rem, line - left - METRICS_GAP * rem));
}
function dockMetrics(el) {
  const host = el.offsetParent;
  if (!host) return;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 100;
  el.style.width = '';
  const exit = (el.closest('.gm') || document).querySelector('.gtop__left .gtop__exit');
  let left = el.offsetLeft;
  if (exit && exit.offsetWidth > 0) { left = 0; for (let n = exit; n && n !== host; n = n.offsetParent) left += n.offsetLeft; }
  // ([CUSTOM 2026-11-27] owner: "Decrease banner width so that the right of banner lands a little bit left of the magnifying
  // glass left bracket") its right edge METRICS_GAP rem short of the top bar's 🔍 button (its bracket is the box's left
  // edge: .ghud__chk--l; the older plate's left frame otherwise); the shop line only when neither is there
  const root = el.closest('.gm') || document;
  const anchor = [...root.querySelectorAll('.ghud__chk--l, .gtop__frame--l')].find((e) => e.offsetWidth > 0);
  const hr = host.getBoundingClientRect();
  const line = anchor ? anchor.getBoundingClientRect().left - hr.left : parseFloat(host.dataset.shopLine);
  // [CUSTOM 2026-11-30] (owner: "make it slim. as slim as possible without the filters spillover to second line … the battle
  // anaylsis i meant") as narrow as the damage-type filters in one line (the hidden measuring row: All + the four types,
  // its padding included) plus the panel's own borders — was: out to the 🔍 button (metricsWidth)
  // ([CUSTOM 2026-11-30] the header too: the longest stat name in the dropdown, its ▾, the two switch columns, gaps, padding)
  const meas = el.querySelector('.combat-metrics__chips.combat-metrics__measure');
  const w = meas && meas.offsetWidth > 0 ? Math.ceil(Math.max(meas.offsetWidth, headWidth(el)) + el.offsetWidth - el.clientWidth) : metricsWidth(line, left, rem);
  if (w != null) el.style.width = `${Math.round(w)}px`;
  dockPopup(el, 'left');
  // [CUSTOM 2026-11-30] (owner: "move battle analysis window to the right side, position mirrored. the window will be much
  // shorter, bottom is above the deployable units left tag, with the same space between it as the right side and screen
  // border") the same box mirrored: its right edge as far from the screen's right as the exit button is from its left,
  // the same top; its bottom that gap above the 剩余可放置角色 tag (else above the next thing in that column: the folded
  // shop tab, the battle's DP counter; else the HUD's bottom)
  const gap = Math.max(0, left);
  const hostW = host.clientWidth, hostH = host.clientHeight;
  el.style.left = `${Math.round(hostW - gap - el.offsetWidth)}px`;
  const top = el.offsetTop;
  el.style.height = `${Math.max(METRICS_MIN_H * rem, metricsBottom(root, hr, hostW, hostH) - gap - top)}px`;
  el.style.maxHeight = el.style.height;
}
/** the header's one-line width: padding, the dropdown at its longest stat name, every switch column, the gaps */
function headWidth(el) {
  const head = el.querySelector('.combat-metrics__head');
  const pick = head?.querySelector('.combat-metrics__pick');
  const label = pick?.querySelector('span');
  if (!head || !pick || !label) return 0;
  const cs = getComputedStyle(head);
  const gap = parseFloat(cs.columnGap) || 0;
  const longest = Math.max(0, ...[...el.querySelectorAll('.combat-metrics__measure--pick > span')].map((s) => s.offsetWidth));
  // (the dropdown's own chrome from its style: it stretches, so its width less its label's would count the slack too)
  const ps = getComputedStyle(pick);
  const arrow = pick.querySelector('i');
  const chrome = parseFloat(ps.paddingLeft) + parseFloat(ps.paddingRight) + parseFloat(ps.borderLeftWidth) + parseFloat(ps.borderRightWidth)
    + (arrow ? arrow.offsetWidth + (parseFloat(ps.columnGap) || 0) : 0);
  let w = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + chrome + longest;
  for (const c of head.querySelectorAll(':scope > .combat-metrics__scopes')) w += c.offsetWidth + gap;
  return w + gap * Math.max(0, head.children.length - 1 - head.querySelectorAll(':scope > .combat-metrics__scopes').length);
}
/** the smallest the panel gets (rem): its header and a few rows */
export const METRICS_MIN_H = 1.2;
/**
 * where the panel's column ends (px from the HUD's top): the 剩余可放置角色 tag's top. [CUSTOM 2026-11-30] (owner: "make it so
 * that the size is static, doesn't extend in battle phase") with the tag gone (battle, a folded shop) the last place it was
 * at this HUD size — was: the folded shop tab or the DP counter, so a battle's panel ran down to the corner; before any tag,
 * the folded shop tab / DP counter, else the HUD's bottom
 */
let floorAt = null;
function metricsBottom(root, hr, hostW, hostH) {
  const tag = [...root.querySelectorAll('.shopbar__remain')].find((x) => x.offsetWidth > 0 && x.offsetHeight > 0);
  if (tag) {
    const r = tag.getBoundingClientRect();
    if (r.right - hr.left > hostW / 2) { floorAt = { w: hostW, h: hostH, y: r.top - hr.top }; return floorAt.y; }
  }
  if (floorAt && floorAt.w === hostW && floorAt.h === hostH) return floorAt.y;
  for (const sel of ['.shopbar-tab', '.dpbox']) {
    const e = [...root.querySelectorAll(sel)].find((x) => x.offsetWidth > 0 && x.offsetHeight > 0);
    if (!e) continue;
    const r = e.getBoundingClientRect();
    if (r.right - hr.left > hostW / 2) return r.top - hr.top;
  }
  return hostH;
}

/** the bar: one segment per damage type for a damage stat on 全部 (the chips are its legend), else one in the stat's tone */
function Bar({ row, metric, split, value, maximum, tone }) {
  const m = METRICS[metric];
  const field = m.split === 'types' && split === 'all' ? m.field : null;
  if (field) {
    return html`<div class="combat-metrics__bar">${TYPES.map((x) => {
      const v = Number(row[field]?.[x.id]) || 0;
      return v > 0 ? html`<span key=${x.id} class=${`combat-metrics__segment combat-metrics__segment--${x.id}`} style=${{ width: `${v / maximum * 100}%` }}></span>` : null;
    })}</div>`;
  }
  return html`<div class="combat-metrics__bar"><span class=${`combat-metrics__segment combat-metrics__segment--${tone}`} style=${{ width: `${value / maximum * 100}%` }}></span></div>`;
}

/**
 * A modeless panel docked on the left like the alliance popup: the battlefield stays visible and keeps playing. Mounted only
 * while open. [CUSTOM 2026-11-27] (owner: "Make it so that only the button can close the banner") nothing but its button
 * closes it — no press outside, no Escape (a press off the stat menu, or Escape, folds only the menu). `covered`: an operator
 * card or an alliance banner is up — it stays, at 40 % ([CUSTOM 2026-11-30]; was: hidden until that one went).
 * `players`: m.public players (each row's owner badge).
 * @param {{ ownerId: string|null, players?: any[]|null, covered?: boolean, runner?: any }} props
 */
export function CombatMetricsPanel({ ownerId, players = null, covered = false, runner = battleRunner }) {
  const [scope, setScope] = useState('battle');
  // [CUSTOM 2026-11-30] (owner: "self would show a leaderboard of your own units, all shows leaderboard for every players
  // units") 'self': the units of the player on screen; 'all': every player's units
  const [who, setWho] = useState('self');
  const [metric, setMetric] = useState('dealt');
  const [split, setSplit] = useState('all');
  const [menu, setMenu] = useState(false);
  const panelRef = useRef(null);
  const menuOpen = useRef(false);
  menuOpen.current = menu;
  useTicker(250);
  // [CUSTOM 2026-11-28] (owner: "battle analytics should be server based, not local, because viewing other players match
  // shows no local battle records if i didn't view their battles before") while open, the server sends every battle
  // record of the match (runner.subscribeMetrics → g.metricsSub; merged with the battles simulated here)
  useEffect(() => {
    try { runner?.subscribeMetrics?.(true); } catch { /* offline */ }
    return () => { try { runner?.subscribeMetrics?.(false); } catch { /* offline */ } };
  }, [runner]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape' || !menuOpen.current || document.querySelector('.modal, .guide')) return;
      e.stopPropagation();
      setMenu(false);
    };
    // a press anywhere off the menu (and its trigger) folds the menu; the panel itself stays
    const onDown = (e) => {
      if (menuOpen.current && !e.target?.closest?.('.combat-metrics__menu, .combat-metrics__pick')) setMenu(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown, true);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('pointerdown', onDown, true); };
  }, []);
  // docked and capped like the alliance popup, re-measured as the HUD / shop / 交流 corner change
  useLayoutEffect(() => {
    const el = panelRef.current;
    if (!el) return undefined;
    const run = () => { try { dockMetrics(el); } catch { /* detached */ } };
    const stop = observeDock(el, run);
    globalThis.addEventListener?.('sp:shopline', run);
    return () => { stop(); globalThis.removeEventListener?.('sp:shopline', run); };
  }, []);
  const result = (who === 'all' ? runner?.combatMetrics({ scope, all: true }) : ownerId ? runner?.combatMetrics({ scope, ownerId }) : null) || { rows: [] };
  const m = METRICS[metric] ? metric : 'dealt';
  const def = METRICS[m];
  const splits = metricSplits(m);
  const sp = split === 'all' || splits.includes(split) ? split : 'all';
  const rows = result.rows.map((r) => ({ r, v: metricValue(r, m, sp) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
  const maximum = Math.max(1e-9, ...rows.map((x) => x.v));
  const tone = def.split === 'types' && sp !== 'all' ? sp : def.tone;
  const go = (id) => { setMetric(id); setSplit('all'); setMenu(false); };
  const ownerOf = (id) => (Array.isArray(players) ? players.find((p) => p && p.playerId === id) : null) || null;
  // [CUSTOM 2026-11-27] (owner: "In battle analytics remove total and dps line, remove all dps or hps remove the percentage
  // remove the ranking number. I want just the portrait, name, bars, and number") no total line (the team sum and its
  // DPS / HPS), and each row only its portrait, name, bar and number (was also its rank, DPS / HPS and share)
  return html`<section ref=${panelRef} id="combat-metrics-panel" class=${`combat-metrics combat-metrics--right brackets${covered ? ' is-covered' : ''}`} role="dialog" aria-label=${t('排行榜')}>
    <header class="combat-metrics__head">
      <div class="combat-metrics__switch">
        <button type="button" class="combat-metrics__pick" aria-haspopup="menu" aria-expanded=${menu} aria-label=${t('切换统计')}
          data-tone=${def.tone} onClick=${() => setMenu(!menu)}><span>${t(def.label)}</span><i aria-hidden="true">▾</i></button>
      </div>
      <div class="combat-metrics__scopes" role="group" aria-label=${t('统计范围')}>
        ${[['battle', t('本战')], ['match', t('本局')]].map(([id, label]) => html`<button type="button" key=${id}
          aria-pressed=${scope === id} title=${t(id === 'battle' ? '当前战斗' : '本局累计')} onClick=${() => setScope(id)}>${label}</button>`)}
      </div>
      ${/* [CUSTOM 2026-11-30] (owner: "make self and all on the right side, battle match left") */ ''}
      <div class="combat-metrics__scopes combat-metrics__who" role="group">
        ${[['self', t('自己')], ['all', t('全部')]].map(([id, label]) => html`<button type="button" key=${id}
          aria-pressed=${who === id} onClick=${() => setWho(id)}>${label}</button>`)}
      </div>
    </header>
    ${menu ? html`<div class="combat-metrics__menu" role="menu">
      ${METRIC_ORDER.map((id) => html`<button type="button" key=${id} role="menuitemradio" aria-checked=${m === id} data-tone=${METRICS[id].tone}
        onClick=${() => go(id)}>${t(METRICS[id].label)}</button>`)}
    </div>` : null}
    ${def.split ? html`<div class="combat-metrics__chips" role="group">
      ${['all', ...splits].map((id) => html`<button type="button" key=${id} aria-pressed=${sp === id} data-split=${id}
        class=${def.split === 'types' && id !== 'all' ? `combat-metrics__type combat-metrics__type--${id}` : ''}
        onClick=${() => setSplit(sp === id && id !== 'all' ? 'all' : id)}>${splitLabel(id)}</button>`)}
    </div>` : null}
    <div class="combat-metrics__chips combat-metrics__measure" aria-hidden="true">
      ${['all', ...TYPES.map((x) => x.id)].map((id) => html`<button type="button" tabindex="-1" key=${id}
        class=${id !== 'all' ? `combat-metrics__type combat-metrics__type--${id}` : ''}>${splitLabel(id)}</button>`)}
    </div>
    <div class="combat-metrics__measure combat-metrics__measure--pick" aria-hidden="true">
      ${METRIC_ORDER.map((id) => html`<span key=${id} class="combat-metrics__pick">${t(METRICS[id].label)}</span>`)}
    </div>
    <ol class="combat-metrics__list" tabindex="0">
      ${rows.length ? rows.map(({ r, v }) => {
        const name = r.name ? tName(r.name) : r.defId;
        return html`<li key=${r.key} class="combat-metrics__row">
          ${/* [CUSTOM 2026-12-03] (owner: "get rid of the summon tag on leaderboards for those") a summon with a picture of
            its own (伺夜's wolf, 【炎】's 炎佑 …) shows no 召唤 tag; one shown by its owner's portrait keeps it */ ''}
          <span class="combat-metrics__pic"><${UnitThumb} kind=${r.kind === 'token' ? 'token' : 'chess'} id=${r.defId} ownerId=${r.ownerId}
            rec=${r.picture?.charId ? { ...r.picture, name } : null} showTier=${false} size="sm"
            tokenTag=${!(r.kind === 'token' && tokenHasOwnArt(data.get('assets'), r.defId))} />
            ${/* [CUSTOM 2026-11-30] (owner: "for leaderboard, make the operator have an icon on the bottom right that shows the
              player icon of its owner … in "all"") under All, the owner's player icon on the portrait's bottom-right corner */ ''}
            ${who === 'all' && ownerOf(r.ownerId) ? html`<${PlayerAvatar} player=${ownerOf(r.ownerId)} size="sm" class="combat-metrics__owner" />` : null}</span>
          <div class="combat-metrics__unit">
            <div class="combat-metrics__name"><b title=${name}>${name}</b><span class="combat-metrics__val">${number(v)}</span></div>
            <${Bar} row=${r} metric=${m} split=${sp} value=${v} maximum=${maximum} tone=${tone} />
          </div>
        </li>`;
      }) : html`<li class="combat-metrics__empty">${t('暂无本地战斗记录')}<br /><small>${t('开始战斗后实时显示干员数据')}</small></li>`}
    </ol>
  </section>`;
}
