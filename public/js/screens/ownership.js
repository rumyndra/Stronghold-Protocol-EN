// 干员持有 (operator ownership, 0.2.0 补位 — the approved plan, owner's decision 2026-10-05): the second tab of the
// 干员调配 overlay (screens/loadout.js). The 53 NORMAL chess of this season's shop, grouped by tier — each card shows the
// operator and its official stand-in (avatar, name, the skill it fields) and switches between 持有 and 未持有 with a
// tap. A chess marked 未持有 is shown as its stand-in in the match — shop and reward cards, hand, board, detail card,
// result (portrait, name, model, skills, talents, range; a small 「替补」 mark — the owner's recall of the official mode,
// 2026-10-06) — while its bonds, 特质, tier, price and merge stay the chess's. PRESET chess always field their own
// operator and are not listed.
// Default: everything owned; 全部持有 resets. Out of match: the next match takes the list (in co-op it only affects the
// player's own pieces). The list lives in ui/loadoutSync.js (localStorage + room.ownership); the model is
// ui/ownershipModel.js. Styles: css/screens/loadout.css (own-*).

import { useMemo } from '../../vendor/hooks.module.js';
import { html, TierChip, Icon } from '../ui/components.js';
import { OperatorImage } from '../ui/gameComponents.js';
import { data } from '../data.js';
import { PROF_NAME } from '../ui/loadoutModel.js';
import { ownershipRoster, rosterByTier, isOwned, standInSummary } from '../ui/ownershipModel.js';
import { t, tParts } from '../../../shared/i18n.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'];

/** The roster of the tab, refreshed when the data, language or room's content changes. */
export function useOwnershipRoster(ready) {
  return useMemo(() => ownershipRoster(data.list('chess')), [ready, data.locale(), data.contentId()]);
}

/** One chess: the operator → its stand-in, and the 持有 switch (the whole card is the switch). */
export function OwnCard({ m, chess, backups, owned, onToggle }) {
  const si = standInSummary(chess, backups);
  const skill = si?.skill;
  const slot = skill && Number.isInteger(skill.index) ? `S${skill.index + 1}` : '';
  const label = owned ? t('{name}：持有', { name: chess.name }) : t('{name}：未持有，由 {standIn} 上场', { name: chess.name, standIn: si?.name || t('替补干员') });
  return html`<button type="button" role="switch" aria-checked=${owned ? 'true' : 'false'} aria-label=${label} data-chess=${chess.chessId}
      class=${cx('own-card', `own-card--t${chess.tier}`, !owned && 'is-off')} onClick=${() => onToggle(chess.chessId, !owned)}
      title=${owned ? t('点击标记为未持有：由 {standIn} 上场', { standIn: si?.name || t('替补干员') }) : t('点击恢复为持有')}>
    ${/* [CUSTOM 2026-11-23] (owner: "swap that position of the reserve operator and the operator ... so that the owned
         slider matches the operator") the stand-in at the left, the operator at the right beside the switch: the knob sits
         on the operator's side when owned, on the stand-in's when not */ null}
    <span class="own-card__sub" data-standin=${si?.charId || ''}>
      <span class="own-card__ava own-card__ava--sub">${si ? html`<${OperatorImage} m=${m} chess=${si.record} fallback=${html`<b>${[...(si.name || '?')][0]}</b>`} />` : null}</span>
      <span class="own-card__txt">
        <b class="own-card__name">${si ? si.name : '—'}</b>
        <small>${si ? `${t(PROF_NAME[si.profession] || '')}${slot ? ` · ${slot} ${skill.name || ''}` : ''}` : t('无替补数据')}</small>
      </span>
    </span>
    <span class="own-card__arrow" aria-hidden="true"><${Icon} name="chevronLeft" /></span>
    <span class="own-card__op">
      <span class="own-card__ava"><${OperatorImage} m=${m} chess=${chess} fallback=${html`<b>${[...(chess.name || '?')][0]}</b>`} /></span>
      <span class="own-card__txt">
        <b class="own-card__name">${chess.name}</b>
        <small>${t(PROF_NAME[chess.profession] || '')}${chess.subProfessionName ? ` · ${chess.subProfessionName}` : ''}</small>
      </span>
    </span>
    <span class="own-card__state"><i class="own-switch" aria-hidden="true"><i></i></i>${owned ? t('持有') : t('未持有')}</span>
  </button>`;
}

/**
 * The tab's body.
 * @param {{ m: any, roster: any[], notOwned: string[], onToggle: (chessId: string, owned: boolean) => void }} props
 */
// [CUSTOM 2026-11-23] (owner: the bottom row the same on every tab) `roster` arrives filtered — the bottom row's filters and
// its 仅看已调整 (here: the operators marked 未持有; `filtered` says one of them is on)
export function OwnershipPanel({ m, roster, notOwned, onToggle, filtered = false }) {
  const backups = data.get('backups');
  const groups = rosterByTier(roster);
  return html`<main class="own" data-testid="ownership">
    ${/* [CUSTOM 2026-11-23] (owner: "remove the top two lines at the top of operator roster") no lead paragraph */ null}
    <div class="own__list">
      ${groups.length ? groups.map((g) => html`<section key=${g.tier} class="own-tier" data-tier=${g.tier} aria-label=${t('{tier}阶', { tier: g.tier })}>
        <h3 class="own-tier__head"><${TierChip} tier=${g.tier} size="sm" />${tParts('{tier}阶', { tier: html`<span class="num">${ROMAN[g.tier]}</span>` })}<span class="num t-dim">${g.list.length}</span></h3>
        <div class="own-grid">
          ${g.list.map((c) => html`<${OwnCard} key=${c.chessId} m=${m} chess=${c} backups=${backups} owned=${isOwned(notOwned, c.chessId)} onToggle=${onToggle} />`)}
        </div>
      </section>`) : html`<p class="lo-empty t-dim">${filtered ? t('没有符合条件的干员') : t('没有可下掉的干员')}</p>`}
    </div>
  </main>`;
}
