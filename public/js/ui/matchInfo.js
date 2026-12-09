// Match info — the bonds and banned operators of a match (research 06 §4.1 "1/2 确认本局信息", research 01 A2 / 06
// addendum D), one implementation for every place that shows them, so they never drift:
//   * the INFO_CHECK briefing's right column (screens/briefing.js);
//   * the strategy draft's 本局信息 dialog (screens/bandDraft.js; GitHub issue #8 item 1 "选策略时没法返回查看禁用的干员和盟约":
//     players choose a strategy partly by the bonds and operators the match leaves them);
//   * the data of the in-game 本局信息 tab (ui/enemyDrawer.js InfoTab, its own compact chips and avatars).
// matchInfoModel (pure) derives everything from m.public and the static data: the two kinds of greyed bonds
// (gameLogic disabledBondSets over config.modes[modeId].inactiveBondIds — the drawn set D "部分盟约所含干员阵容不完整",
// still activatable through other bonds' operators or items, and the mode's static inactive bonds "本局禁用", e.g.
// 标准模拟's 10), every bond in the briefing order (bondOrder, then identifier) split into 核心 / 附加, the banned
// operators (m.public bannedChess, known chess only) sorted by tier, the banned-member count per bond (gameLogic
// bannedPerBond) and — from the viewer's own m.private — its slotted 自选 pieces left out of the shop because all their
// bonds are off (gameLogic diyBannedPieces; 0.2.0). The blocks are hookless (unit-tested by calling them): the 核心盟约 /
// 附加盟约 rows of bond discs —
// greyed with the ✕, the red banned-member badge, the briefingBondTip tooltip — the legend and the 本局禁用干员 grid.
// MatchInfoDialog shows the same blocks and the caller's enemy information read-only in a components.js Modal
// (关闭, a tap outside or Esc close it) with a status line (the draft's turn and countdown stays in view).
// [CUSTOM 2026-12-04] (owner: "each player can star the main alliance they plan to go for … the star will be a little
// bookmark on the top right of the circle, persists through the strategy choosing") the model also groups the players'
// 主盟约 stars by bond (m.public players[].star → `stars`, starsByBond); every bond row draws them as bookmarks
// (components.js BondMarks) and the tooltip names who starred it. The briefing passes `onStar`: a core bond the mode can
// activate is then a button that stars it (or clears the viewer's own star) — g.star; the draft's dialog stays read-only.
// Styles: css/screens/briefing.css (.brief-*), css/screens/draft.css (.minfo-dlg).

import { html, Button, Icon, MicroLabel, BondDisc, BondMarks, Tooltip, Modal } from './components.js';
import { UnitThumb } from './gameComponents.js';
import { bannedPerBond, disabledBondSets, briefingBondTip, diyBannedPieces } from './gameLogic.js';
import { bondIconUrl } from './assetUrls.js';
import { data } from '../data.js';
import { t, dn } from '../../../shared/i18n.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/**
 * @typedef {{ sets: { drawn: Set<string>, off: Set<string> }, stateOf: (bondId: string) => 'off'|'drawn'|null,
 *   bonds: any[], core: any[], addon: any[], banned: string[], perBond: Map<string, number>,
 *   diyBanned: Array<{ slotId: string, charId: string, name: string }>, stars: Map<string, any[]> }} MatchInfoModel
 */

/**
 * [CUSTOM 2026-12-04] the 主盟约 stars by bond: bondId → the m.public players who starred it (seat order).
 * @param {any[]} players m.public players
 * @returns {Map<string, any[]>}
 */
export function starsByBond(players) {
  const out = new Map();
  for (const p of (Array.isArray(players) ? players : []).slice().sort((a, b) => (a.seat | 0) - (b.seat | 0))) {
    if (!p || typeof p.star !== 'string' || !p.star) continue;
    if (!out.has(p.star)) out.set(p.star, []);
    out.get(p.star).push(p);
  }
  return out;
}

/**
 * Everything the match-info blocks show.
 * @param {any} pub m.public (drawnDisabledBonds / disabledBonds, bannedChess)
 * @param {{ bonds?: any[], chess?: (id: string) => any, mode?: any, priv?: any, diyData?: any }} [src]
 *   bonds: bonds.json records (data.list('bonds')); chess: the chess lookup; mode: config.json modes[pub.modeId]; priv: the
 *   viewer's m.private (its 自选 pieces out of the shop, diyBanned) with diyData (`{ chess, backups }`: data.get('chess') /
 *   data.get('backups')) to name them
 * @returns {MatchInfoModel}
 *   stateOf: 'off' = the mode never activates the bond (本局禁用), 'drawn' = in the drawn set D (阵容不完整), null = normal;
 *   banned: the banned chess ids the data knows, by tier (ties keep the server's order); perBond: bondId → banned members
 */
export function matchInfoModel(pub, { bonds = [], chess = () => null, mode = null, priv = null, diyData = null } = {}) {
  const sets = disabledBondSets(pub, mode?.inactiveBondIds);
  const stateOf = (id) => (sets.off.has(id) ? 'off' : sets.drawn.has(id) ? 'drawn' : null);
  const list = (Array.isArray(bonds) ? bonds : []).filter((b) => !!b && typeof b === 'object' && typeof b.bondId === 'string')
    .sort((a, b) => (a.bondOrder ?? 0) - (b.bondOrder ?? 0) || (a.identifier ?? 0) - (b.identifier ?? 0));
  const tierOf = (id) => chess(id)?.tier ?? 0;
  const banned = (Array.isArray(pub?.bannedChess) ? pub.bannedChess : []).filter((id) => typeof id === 'string' && !!chess(id))
    .sort((a, b) => tierOf(a) - tierOf(b));
  return {
    sets, stateOf, bonds: list, core: list.filter((b) => b.isCore), addon: list.filter((b) => !b.isCore),
    banned, perBond: bannedPerBond(list, banned),
    diyBanned: priv && diyData ? diyBannedPieces(priv, chess, diyData) : [],
    stars: starsByBond(pub?.players),
  };
}

/**
 * The viewer's 自选 pieces out of the shop this match (MatchInfoModel `diyBanned`): one line under 本局禁用干员, or nothing.
 * @param {{ model: MatchInfoModel, class?: string }} props
 */
export function DiyBannedLine({ model, class: cls = 'brief-banned__diy' }) {
  const list = model?.diyBanned || [];
  if (!list.length) return null;
  return html`<p class=${cls} data-testid="diy-banned"><span class="diybanned__tag">${t('自选')}</span>
    ${t('{names}的盟约本局全部禁用，不会出现在你的商店', { names: list.map((x) => dn(x.name)) })}</p>`;
}

/**
 * The box beside a bond's tooltip: its banned members (the badge's count), each with avatar, name and bonds (the hovered
 * one highlighted); null when none are banned.
 * @param {any} bond @param {MatchInfoModel} model @param {Set<string>} banned
 */
function BondBannedAside(bond, model, banned) {
  const ids = (Array.isArray(bond.visibleMembers) ? bond.visibleMembers : []).filter((id) => banned.has(id));
  if (!ids.length) return null;
  const nameOf = new Map(model.bonds.map((b) => [b.bondId, b.name]));
  return html`<div class="brief-bantip">
    <div class="brief-bantip__h">${t('本局禁用干员')}</div>
    ${ids.map((id) => {
      const c = data.lookup('chess', id);
      const bonds = (Array.isArray(c?.bonds) ? c.bonds : []).filter((b) => nameOf.has(b));
      return html`<div key=${id} class="brief-bantip__op" data-chess=${id}>
        <${UnitThumb} kind="chess" ownerId=${null} id=${id} size="xs" showTier=${false} />
        <div class="brief-bantip__txt"><b>${c?.name || id}</b>
          <span>${bonds.map((b, i) => html`${i ? ' · ' : ''}<span class=${cx(b === bond.bondId && 'is-this')}>${nameOf.get(b)}</span>`)}</span></div>
      </div>`;
    })}
  </div>`;
}

/**
 * One row of bond discs (核心盟约 / 附加盟约): a greyed disc (✕) for a bond in the drawn set D or one the mode never
 * activates, the red badge with its banned members, a red ring on an enabled bond that lost members; the tooltip says
 * which (briefingBondTip). A bond with banned members lists them in a second box beside the tooltip (BondBannedAside).
 * [CUSTOM 2026-12-04] The 主盟约 bookmarks (model.stars, the viewer's own first: `myId`); `onStar(bondId|null)` makes a core
 * bond the mode can activate a button that stars it, or clears the viewer's star when it is already theirs.
 * @param {{ title: string, micro: string, bonds: any[], model: MatchInfoModel, myId?: string|null, onStar?: Function|null }} props
 */
export function MatchBondRow({ title, micro, bonds, model, myId = null, onStar = null }) {
  const m = data.get('assets');
  const banned = new Set(model.banned);
  const stars = model.stars instanceof Map ? model.stars : new Map();
  return html`<div class="brief-bonds">
    <h3 class="brief-h"><span>${title}</span><${MicroLabel}>${micro}</${MicroLabel}></h3>
    <div class="brief-bonds__row">
      ${bonds.map((b) => {
        const state = model.stateOf(b.bondId);
        const off = !!state;
        const bannedN = model.perBond.get(b.bondId) || 0;
        const who = stars.get(b.bondId) || [];
        const mine = !!myId && who.some((p) => p.playerId === myId);
        // [CUSTOM 2026-12-04] a core bond the mode can activate can be starred from the briefing (g.star)
        const starable = !!onStar && !!b.isCore && state !== 'off';
        const tip = starTip(briefingBondTip(b.name, state, bannedN), who, starable, mine);
        return html`<${Tooltip} key=${b.bondId} text=${tip}
          aside=${bannedN > 0 ? BondBannedAside(b, model, banned) : null}>
          <div class=${cx('brief-bond', off && 'is-off', state === 'drawn' && 'is-incomplete', !off && bannedN > 0 && 'is-partial', bannedN > 0 && 'has-ban', who.length && 'has-mark', mine && 'is-mine', starable && 'is-starable')} data-bond=${b.bondId}>
            ${/* [CUSTOM 2026-11-23] (owner: "make the alliances icons just have one green ring, not segmented. alot of them had
              wrong numbers anyways") one whole ring: lit for an enabled bond, empty for a grey one */ ''}
            <${BondDisc} name=${b.name} icon=${bondIconUrl(m, b.bondId)} active=${!off} disabled=${off} tier=${off ? 0 : 1}
              maxTier=${1} size="md" onClick=${starable ? () => onStar(mine ? null : b.bondId) : undefined}
              mark=${who.length ? html`<${BondMarks} players=${who} myId=${myId} />` : null} />
            ${bannedN > 0 ? html`<span class="brief-bond__ban num"><${Icon} name="user" />${bannedN}</span>` : null}
          </div>
        <//>`;
      })}
    </div>
  </div>`;
}

/** [CUSTOM 2026-12-04] A bond disc's tooltip with who starred it (主盟约) and, where it can be starred, what a tap does. */
export function starTip(base, who = [], starable = false, mine = false) {
  const parts = [base];
  if (who.length) parts.push(t('{names} 的主盟约', { names: who.map((p) => p.name || '').join('、') }));
  if (starable) parts.push(mine ? t('点击取消主盟约标记') : t('点击标记为你的主盟约'));
  return parts.join(' · ');
}

/**
 * The legend under the bond rows ("或本模式禁用" only when the mode switches bonds off).
 * @param {{ model: MatchInfoModel }} props
 */
export function MatchLegend({ model }) {
  return html`<p class="brief-legend"><span class="brief-legend__off"></span>${t('灰色：部分盟约所含干员阵容不完整（仍可通过其他盟约的干员或装备激活）')}${model.sets.off.size ? t('，或本模式禁用') : ''} · <span class="brief-legend__ban"><${Icon} name="user" /></span>${t('该盟约中无法出现的干员数')}</p>`;
}

/**
 * The banned operators by bond (the official AutoChessStageInfoChessGroupModel: one group per bond — its icon and name over
 * its banned members, AutoChessStageInfoChessGroupView): every bond in the briefing order with a banned member, each with
 * those members in tier order (an operator of two such bonds shows in both); a banned operator of none of them last, under
 * 其他. [CUSTOM] (owner's report 2026-11-17: "the game separates the banned operators into individual sections for each
 * alliance")
 * @param {MatchInfoModel} model → [{ bond: object|null, ids: string[] }]
 */
export function bannedGroups(model) {
  const banned = Array.isArray(model?.banned) ? model.banned : [];
  const out = [], seen = new Set();
  for (const b of model?.bonds || []) {
    const members = new Set(Array.isArray(b.visibleMembers) ? b.visibleMembers : []);
    const ids = banned.filter((id) => members.has(id));
    if (!ids.length) continue;
    out.push({ bond: b, ids });
    for (const id of ids) seen.add(id);
  }
  const rest = banned.filter((id) => !seen.has(id));
  if (rest.length) out.push({ bond: null, ids: rest });
  return out;
}

/**
 * 本局禁用干员: the count, then the greyed avatars by tier in one section per bond (bannedGroups).
 * @param {{ model: MatchInfoModel }} props
 */
export function BannedOperators({ model }) {
  const { banned } = model;
  const m = data.get('assets');
  return html`<div class="brief-banned">
    <h3 class="brief-h"><span>${t('本局禁用干员')}</span><${MicroLabel}>BANNED OPERATORS</${MicroLabel}><b class="num brief-banned__n">${banned.length}</b></h3>
    ${banned.length ? html`<div class="brief-banned__groups">
      ${bannedGroups(model).map(({ bond, ids }) => html`<section key=${bond?.bondId || '_rest'} class="brief-banned__group" data-bond=${bond?.bondId || ''}>
        <div class="brief-banned__bond">
          ${bond && bondIconUrl(m, bond.bondId) ? html`<img class="brief-banned__icon" src=${bondIconUrl(m, bond.bondId)} alt="" draggable="false" />` : null}
          <span>${bond ? bond.name : t('其他')}</span><b class="num">${ids.length}</b>
        </div>
        <div class="brief-banned__grid" style=${`--n:${ids.length}`}>
          ${ids.map((id) => html`<${UnitThumb} key=${id} kind="chess" ownerId=${null} id=${id} size="sm" dim=${true} />`)}
        </div>
      </section>`)}
    </div>` : html`<p class="t-dim">${t('本局没有禁用干员')}</p>`}
    <${DiyBannedLine} model=${model} />
  </div>`;
}

/**
 * The briefing's bonds and banned operators: 核心盟约, 附加盟约, the legend, 本局禁用干员.
 * @param {{ model: MatchInfoModel }} props
 */
export function MatchInfo({ model, myId = null }) {
  return html`<${MatchBondRow} title=${t('核心盟约')} micro="CORE ALLIANCES" bonds=${model.core} model=${model} myId=${myId} />
    <${MatchBondRow} title=${t('附加盟约')} micro="ADD-ON ALLIANCES" bonds=${model.addon} model=${model} myId=${myId} />
    <${MatchLegend} model=${model} />
    <${BannedOperators} model=${model} />`;
}

/**
 * The read-only match-info dialog (the strategy draft's 本局信息): MatchInfo in a Modal that 关闭, a tap outside or Esc
 * closes. `enemies` is the shared briefing enemy block; `status` (e.g. the draft's turn and countdown) sits left of 关闭.
 * @param {{ open: boolean, onClose: Function, model: MatchInfoModel|null, enemies?: any, status?: any }} props
 */
export function MatchInfoDialog({ open, onClose, model, enemies = null, status = null, myId = null }) {
  return html`<${Modal} open=${open && !!model} onClose=${onClose} title=${t('本局信息')} micro="MATCH INFO" class="minfo-dlg"
    actions=${html`${status ? html`<div class="minfo-dlg__status" data-testid="match-info-status">${status}</div>` : null}
      <${Button} variant="secondary" icon="close" data-autofocus data-testid="match-info-close" onClick=${onClose}>${t('关闭')}<//>`}>
    ${open && model ? html`<div class=${cx('minfo-dlg__content', enemies && 'has-enemies')}>
      ${enemies ? html`<section class="minfo-dlg__enemies">${enemies}</section>` : null}
      <section class="minfo-dlg__bonds"><${MatchInfo} model=${model} myId=${myId} /></section>
    </div>` : null}
  <//>`;
}
