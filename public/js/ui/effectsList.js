// Active effects list (m.private.effects: band / 机变 / team / item / garrison effects with counters):
// compact icon column at the right edge, rich-text tooltip per effect. `counterText` (a 悬赏's "还剩 N 场作战", user
// playtest #6 item 4) replaces the bare counter in the tooltip's kind line.

import { html, Tooltip, MicroLabel } from './components.js';
import { Img, RichText, GIcon } from './gameComponents.js';
import { effectIconUrl } from './assetUrls.js';
import { data } from '../data.js';
import { t, tName, N_ } from '../../../shared/i18n.js';
import { sentText } from './lang.js';

const KIND = { band: N_('策略'), choice: N_('机变'), team: N_('团队增益'), item: N_('道具'), garrison: N_('特质') };

/**
 * A 悬赏's counter line in the current language: the battles its enemies still come for (server/match/player/views.js
 * sends the same Chinese text as `counterText` beside the count; a multi-round card has no count).
 * @param {{ counter?: number|null }} e
 */
export const bountyCounterText = (e) => (e.counter == null ? t('之后的每场作战') : t('还剩 {left} 场作战', { left: e.counter }));

/** Data files whose records an effect entry copies its name / description from (by its id or icon id). */
const SOURCES = ['effects', 'bands', 'items', 'garrisons'];

/**
 * An effect entry's description in the current language (the server copies a record's Chinese text: an effect's, a
 * strategy's, an item's, a 特质's — sentText; a reworded one, such as a multi-round 悬赏's, stays as sent).
 * @param {{ id?: string, iconId?: string, desc?: string }} e
 */
export function effectDesc(e) {
  const desc = e.desc || '';
  if (!desc) return desc;
  for (const file of SOURCES) {
    for (const id of [e.id, e.iconId]) {
      const raw = typeof id === 'string' && id ? data.lookupRaw(file, id) : null;
      if (!raw) continue;
      const loc = data.lookup(file, id) || raw;
      for (const k of ['descRaw', 'desc']) {
        const v = sentText(desc, raw[k], loc[k]);
        if (v !== desc) return v;
      }
    }
  }
  // [CUSTOM 2026-12-05] (owner: "some tooltips in this section are chinese, fix") an entry whose id / icon id names no
  // record — 精打细算玩偶's round-coin effect (server/match/builtinMeta.js: id doll:<uid>, icon id its trap id) — finds
  // the record that holds the same Chinese text
  for (const file of SOURCES) {
    const all = data.getRaw(file);
    if (!all || typeof all !== 'object') continue;
    for (const [key, raw] of Array.isArray(all) ? all.map((r) => [r?.id, r]) : Object.entries(all)) {
      if (!raw || typeof raw !== 'object' || key == null || (raw.desc !== desc && raw.descRaw !== desc)) continue;
      const loc = data.lookup(file, key);
      if (!loc) continue;
      for (const k of ['descRaw', 'desc']) {
        const v = sentText(desc, raw[k], loc[k]);
        if (v !== desc) return v;
      }
    }
  }
  return desc;
}

/** @param {{ effects: any[] }} props */
export function EffectsList({ effects, row = false }) {
  const list = (Array.isArray(effects) ? effects : []).filter((e) => e && (e.name || e.desc));
  if (!list.length) return null;
  const m = data.get('assets');
  // ([CUSTOM 2026-11-26] `row`: beside 交流 at the bottom left — one row, the tips above)
  // [CUSTOM 2026-11-27] (owner: "tooltips aren't showing up for effect icons right now on mobile taps") `tap`: a tap (or
  // click) opens an icon's tip and a second tap / a press elsewhere closes it — the default needed a 450 ms long press on
  // touch. The tip draws in the tooltip layer, above the 作战统计 panel
  // [CUSTOM 2026-11-26] (owner: "remove the word 'effects' on the bottom left, move the effect icons where the effects word
  // was") the row beside 交流 has no EFFECTS caption: its first icon starts where the caption stood (the name stays the
  // container's aria-label)
  return html`<div class=${row ? 'effects effects--row' : 'effects'} aria-label=${t('生效中的效果')}>
    ${row ? null : html`<${MicroLabel}>EFFECTS</${MicroLabel}>`}
    ${list.slice(0, 10).map((e, i) => html`<${Tooltip} key=${e.id ?? i} placement=${row ? 'top' : 'bottom'} tap=${true} text=${html`<div class="efftip">
        <b>${tName(e.name) || t('效果')}</b><span class="efftip__kind">${t(KIND[e.iconKind] || '')}${e.counterText ? ` · ${bountyCounterText(e)}` : e.counter != null ? ` · ${e.counter}` : ''}</span>
        <${RichText} as="p" text=${effectDesc(e)} />
      </div>`}>
      <span class=${`effect effect--${e.iconKind || 'x'}`}>
        <${Img} src=${effectIconUrl(m, e)} fallback=${html`<${GIcon} name="bolt" />`} />
        ${e.counter != null && e.counter !== '' ? html`<b class="effect__n num">${e.counter}</b>` : null}
      </span>
    <//>`)}
  </div>`;
}
