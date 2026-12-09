// 干员调配 (Operator loadout, DESIGN §16): choose the equipped skill of every chess and the module of its elite before a
// match (official rule: "开始游戏前无法调整干员的等级，但可调整其所携带的技能和模组"). A full-screen overlay opened
// from the lobby, the room and the briefing (INFO_CHECK) — `openLoadout(from)` / <LoadoutButton/>; <LoadoutHost/> is
// mounted once by main.js. Styles: css/screens/loadout.css (official preset sprites from the local-client art when
// present: operator_preset, image_skill_select_outline, skill_select_deco, icon_equip_non; the module type icons of
// groups.module — lettered tiles without them).
//
// [CUSTOM 2026-11-28] (owner: "in operator loadout, remove list view entirely … the old list menu will now become detailed
// information menu … will show up when the card in cards view is clicked on") the 干员调配 tab is the cards alone (the
// 「quick loadout」: every card carries its skills and its elite's modules to tap, and an outfit switch on its picture);
// a press on a card's picture or name opens the detailed information menu over the whole overlay — the look's full
// picture at the left, the operator's information or its outfit drawer at the right (screens/loadoutDetail.js).
// 全部重置 / 导出 / 导入 in the top bar; the filters, the save state, the count and 仅看已调整 in the bottom row.
// The loadout lives in ui/loadoutSync.js (localStorage + room.loadout); the model is ui/loadoutModel.js.
// The second tab, 干员持有 (0.2.0 补位, screens/ownership.js): which NORMAL chess the player owns — a chess marked 未持有 is
// deployed as its official stand-in (room.ownership; ui/ownershipModel.js) — with its own 导出 / 导入 / 全部持有.
// 自选编队 (0.2.0 DIY, screens/diy.js; room.diy, ui/diyModel.js): the four 自选 slots are cards of the deck, closing tiers 5
// and 6 ([CUSTOM 2026-11-28], owner: "for custom squads operator picking, remove that tab entirely … when you click on the
// custom operator, transition to another card view only picker with the custom operators. these cards follow the same
// rules as the other ones. one difference: when clicked on instead of opening details, have a confirm button to the left
// of save status on bottom row … press again to open details"): a slot's card opens its picker in place of the deck — the
// same cards; a press chooses one (确认 in the bottom row saves it, 清空 empties a filled slot, 返回 / Esc drop the pick), a
// second press on the chosen card opens its detailed information menu. While it is up the top bar's 导出 / 导入 / 全部重置
// and the bottom row act on the 自选 picks, as the 自选编队 tab's did.
// Keyboard: Esc closes (the detailed information menu, then a 自选 picker, first), ←/→ move through the (filtered) roster
// while the detailed information menu is up.
// The cards (PR #643 split item 5 / PR #811): the 干员调配 tab laid out after the event's 物资调配处 — the roster as cards in
// tier groups scrolling sideways (two rows a group, a tall tier marker before each), the 甄选干员 cards closing tiers 5 and
// 6, and the skills and modules beside every card. [CUSTOM 2026-11-23] (owner) no tier bar, no 快速配置 mode.
// Sources: the tier marker is the official shopLevelSprite/shop_level_tag_1..6 (data/assets.json; also in the local
// client's ui/outer set) with a CSS marker as its fallback — [ASSUMED] that the event's 物资调配处 draws this sprite (its
// name and its look: 'NO.' and the framed Roman numeral), shown at its design size (150 × 595 design px). The official
// activity_table act2autochess.shopLevelDisplayDataDict confirms one display group per shop level (1–6) and lists two
// DIY slots in tiers 5 and 6 (charChessDiySlotIdList). [ASSUMED] (no screenshot or video of the event screen offline):
// the card frame and its colours, the two-row flow and the 转场 timings (css/screens/loadout.css).

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from '../../vendor/hooks.module.js';
import { html, Icon, Button, TierChip, TextField, Countdown, Spinner, confirmDialog, hasDeadline, Modal, Fragment } from '../ui/components.js';
import { OperatorImage, Img } from '../ui/gameComponents.js';
import { subProfIconUrl, bondIconUrl, chessDynArt } from '../ui/assetUrls.js';
// [CUSTOM 2026-12-02] a card pressed: its animation got ready while the finger is down (ui/dynArt.js warmLiveArt)
import { warmLiveArt, bootLiveArt } from '../ui/dynArt.js';
import { chosenSkin } from '../ui/skins.js';
import { data, useData, localAsset, DATA_FILES } from '../data.js';
import { useStore } from '../store.js';
import { PHASE } from '../../../shared/constants.js';
import { ruleOption } from '../../../shared/plugins/rules.js';
import {
  MODULE_NONE, PROF_NAME, PROF_ORDER, rosterOf, filterRoster, recordsOf, chessOptions, effectiveChoice, setChoice, resetChoice,
  changedCount, skillLabel, moduleBadge, quickSkillTags, serializeExport, parseImport, LOADOUT_IMPORT_MAX_BYTES,
  resetOps,
} from '../ui/loadoutModel.js';
import { loadoutStore, openLoadout, closeLoadout, setEntries, setOpsMap, applyLoadoutEntries, setNotOwned, applyOwnershipImport, setDiyPicks, applyDiyImport, importedEntries, importedNotOwned } from '../ui/loadoutSync.js';
// the detailed information menu, its outfit drawer and the cards' outfit switch (docs/SKINS.md): screens/loadoutDetail.js
import { OperatorDetail, OutfitCycle, LookSwap, LoadoutGarrisons } from './loadoutDetail.js';
export { LoadoutGarrisons };
import { cultivationView, potentialEditable } from './cultivation.js';
import { setOwned, notOwnedCount, serializeOwnership, parseOwnershipImport, OWNERSHIP_IMPORT_MAX_BYTES } from '../ui/ownershipModel.js';
import { OwnershipPanel, useOwnershipRoster } from './ownership.js';
import { DiyPickerView, DiySlotCard, diyDraftKit, diyData } from './diy.js';
// the roster's detail sections and their pieces live in screens/loadoutSections.js (the 自选编队 picker draws the same
// ones); re-exported here, where the tests and the screen have always imported them from
import { ModuleGlyph, ModuleInfo, SkillOption, SkillIcon } from './loadoutSections.js';
export { ModuleGlyph, ModuleInfo, SkillOption };
export { LoadoutStats, statsPreview } from '../ui/loadoutStats.js';
import { diyCount, sanitizeDiyPicks, setPick, serializeDiy, parseDiyImport, DIY_IMPORT_MAX_BYTES, diySlotList, slotRecord, pickOptions } from '../ui/diyModel.js';
import { t, tParts, N_ } from '../../../shared/i18n.js';
import { TierMark, useDeckScroll } from '../ui/deck.js';
export { TierMark };
import { copyText } from '../ui/clipboard.js';
import { toast } from '../ui/toasts.js';

export { openLoadout, closeLoadout };

const cx = (...p) => p.flat().filter(Boolean).join(' ');

// ---- export / import (干员调配 presets) -----------------------------------------------------------------------------
//
// The payload is the versioned envelope of ui/loadoutModel.js (exportPayload / parseImport): a downloaded file and a
// pasted string are the SAME object, so 导出 and 导入 both funnel through applyLoadoutEntries
// (sanitise → persist → room.loadout). The dialog is a shared Modal rendered next to the overlay, not inside it.

/** Save `text` as a download. Silent no-op when the browser refuses downloads — 复制 stays available. */
function downloadText(filename, text) {
  try {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch { /* ignore */ }
}

/** Read a picked file as text (`File.text()`, with a FileReader fallback for older Safari). */
function readFileText(file) {
  if (typeof file?.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result ?? ''));
    fr.onerror = () => reject(fr.error || new Error('read failed'));
    fr.readAsText(file);
  });
}

/** `stronghold-loadout-20261003-1245.json` (`stronghold-ownership-…` for the 干员持有 list, `stronghold-diy-…` for 自选编队) */
function exportFilename(now = new Date(), what = 'loadout') {
  const p = (n) => String(n).padStart(2, '0');
  return `stronghold-${what}-${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}.json`;
}




// ---- the cards' quick choices -----------------------------------------------------------------------------------------
//
// The quick choices of PR #301 (by @farridge): tap a skill, a module. Hook-free (the tests draw them).

/**
 * The module column's three places: the modules, then empty places. [CUSTOM 2026-11-23] (owner: "remove the none option for
 * modules unless the operator has no other modules, then it replaced the top empty module slot. This way it saves some
 * space") 不装备 only for an operator with no module (the detail's 模组 section still offers it to everyone).
 */
const MODULE_SLOTS = 3;
function moduleSlots(modules) {
  const real = modules.filter((mo) => mo.id !== MODULE_NONE);
  const shown = real.length ? real : modules.filter((mo) => mo.id === MODULE_NONE);
  return [...shown.slice(0, MODULE_SLOTS), ...Array(Math.max(0, MODULE_SLOTS - shown.length)).fill(null)];
}
/** The skill column's three places. */
const skillSlots = (skillOptions) => [0, 1, 2].map((i) => skillOptions[i] || null);

/** One skill to tap: its icon, the equipped one ringed; the label / tooltip says slot, name, SP and duration (quickSkillTags). */
function QuickSkill({ m, opt, on, elite, onPick }) {
  const rec = elite ? opt.elite || opt.normal : opt.normal || opt.elite;
  const tags = quickSkillTags(rec);
  const label = `${skillLabel(opt.index)} · ${rec?.name || t('未知技能')} · ${tags.sp} · ${t('初始')} ${tags.init ?? '—'} / ${t('消耗')} ${tags.cost ?? '—'} · ${t('持续')} ${tags.duration}`;
  return html`<button type="button" class=${cx('lo-q', 'lo-q--skill', on && 'is-on')} data-skill=${opt.index} aria-pressed=${on ? 'true' : 'false'}
      aria-label=${label} title=${label} onClick=${() => onPick(opt.index)}>
    <${SkillIcon} m=${m} rec=${rec} index=${opt.index} on=${on} size="q" />
  </button>`;
}

/** One module to tap (不装备 first): the type icon with its letter in the corner; the elite's equipped one ringed. */
function QuickModule({ m, opt, on, onPick }) {
  const label = opt.id === MODULE_NONE ? t('不装备模组') : `${opt.rec?.typeName || ''} · ${opt.rec?.name || opt.id}`;
  return html`<button type="button" class=${cx('lo-q', 'lo-q--mod', on && 'is-on')} data-module=${opt.id} aria-pressed=${on ? 'true' : 'false'}
      aria-label=${label} title=${label} onClick=${() => onPick(opt.id)}>
    <${ModuleGlyph} m=${m} rec=${opt.rec} id=${opt.id} size="q" />
    ${opt.id !== MODULE_NONE ? html`<b class="lo-q__type num" aria-hidden="true">${moduleBadge(opt.rec, opt.id)}</b>` : null}
  </button>`;
}

// ---- filters -------------------------------------------------------------------------------------------------------------

/**
 * The roster's filters. [CUSTOM 2026-11-23] (owner: "remove all class filter buttons, and all tier buttons, make it into a
 * drop list like alliances / make all three filter dropdown boxes fit in same row as the search bar, put customized only
 * checkbox to the left of search bar, below the alliances dropdown"; the grey 「盟约」 caption before the alliance list
 * removed) 阶级 / 职业 / 盟约 as three lists in the search field's row — at the left of the bottom row (LoadoutFoot).
 */
function Filters({ filters, onFilters, bonds, disabled = false, tiers = null }) {
  const set = (patch) => onFilters({ ...filters, ...patch });
  // `tiers`: a fixed tier list with no 全部阶级 (a 自选 picker: its slot's tier only)
  return html`<div class=${cx('lo-filters', disabled && 'is-off')}>
    <label class=${cx('lo-select', 'lo-fsel', filters.tier && !tiers && 'is-set')}>
      <select value=${String(filters.tier || '')} onChange=${(e) => set({ tier: Number(e.currentTarget.value) || null })} aria-label=${t('阶级')} data-filter="tier"
          disabled=${disabled || (tiers && tiers.length < 2)}>
        ${tiers ? null : html`<option value="">${t('全部阶级')}</option>`}
        ${(tiers || [1, 2, 3, 4, 5, 6]).map((tier) => html`<option key=${tier} value=${String(tier)}>${t('{tier}阶', { tier })}</option>`)}
      </select>
    </label>
    <label class=${cx('lo-select', 'lo-fsel', filters.prof && 'is-set')}>
      <select value=${filters.prof || ''} onChange=${(e) => set({ prof: e.currentTarget.value || null })} aria-label=${t('职业')} data-filter="prof" disabled=${disabled}>
        <option value="">${t('全部职业')}</option>
        ${PROF_ORDER.map((p) => html`<option key=${p} value=${p}>${t(PROF_NAME[p])}</option>`)}
      </select>
    </label>
    <label class=${cx('lo-select', 'lo-fsel', 'lo-fsel--bond', filters.bond && 'is-set')}>
      <select value=${filters.bond || ''} onChange=${(e) => set({ bond: e.currentTarget.value || null })} aria-label=${t('按盟约筛选')} data-filter="bond" disabled=${disabled}>
        <option value="">${t('全部盟约')}</option>
        ${bonds.map((b) => html`<option key=${b.bondId} value=${b.bondId}>${b.name}</option>`)}
      </select>
    </label>
    <${TextField} size="sm" icon="search" value=${filters.query} placeholder=${t('搜索干员 / 职业 / 盟约')} class="lo-search" disabled=${disabled}
      ariaLabel=${t('搜索干员 / 职业 / 盟约')} onInput=${(v) => set({ query: String(v).slice(0, 24) })} />
  </div>`;
}

// ---- the cards (物资调配处) ---------------------------------------------------------------------------------------------
//
// The 干员调配 tab (see the header). DeckCard / DiyDeckCards / TierMark / LoadoutFoot are hook-free (the tests draw them).

const DECK_TIERS = [1, 2, 3, 4, 5, 6];


/**
 * One operator card: tier, the half-body portrait with its branch icon and rarity, name and bonds; a 替补 ribbon when
 * marked not owned. `quick` puts the quick choices in the card's left column — [CUSTOM 2026-11-23] (owner: the card view
 * is the quick edit, "skills and modules are both shown") the skills, then the elite's modules. The portrait is an OperatorImage, so the owner's picture-only outfit shows here as everywhere else (docs/SKINS.md B6).
 * [CUSTOM 2026-11-28] (owner) `onPick`: a press on the picture or the name opens the detailed information menu — not one
 * in the left column, whose skills and modules are a finger apart; `outfits`: the outfit switch at the picture's top
 * right (screens/loadoutDetail.js OutfitCycle — the next look, around to the operator's own), the picture fading in
 * again when the look changes (LookSwap).
 */
export function DeckCard({ m, chess, golden, entries, ops = {}, quick = null, onPick, onChange, notOwned = false, outfits = false }) {
  const choice = effectiveChoice(entries, chess, golden);
  const opt = chessOptions(chess, golden);
  const cv = cultivationView(chess.charId, ops);
  const changed = choice.changed || cv.changed;
  const modules = [...opt.moduleOptions].sort((a, b) => Number(b.id === MODULE_NONE) - Number(a.id === MODULE_NONE));
  return html`<div role="listitem" data-chess=${chess.chessId}
      class=${cx('lo-op', `lo-op--t${chess.tier}`, changed && 'is-changed', notOwned && 'is-standin', quick && 'is-quick')}>
    ${/* [CUSTOM 2026-11-23] (owner: "remove the 55 and 50 symbols on the top left. move the skills and modules selection to the
         column. remove the skill and module icon inside the portrait, collapse the white border so that it fits the portrait.
         under that, add the symbol for rarity"; then "have two rows for operator names … having the bottom of portrait image
         fade out to the background color, and have the stars rarity occupy some of that space") the left column holds the
         tier, the skills and the elite's modules (`quick`); the portrait fades out at its foot, where the official rarity
         stars sit (the operator list's rarity_left_<n-1>, ui/rarity from arts/rarity_hub.ab — the owner found the autochess
         bundle's 13 px ui/outer copy "super low quality"; that one stays the fallback); the name takes up to two lines */ null}
    <div class=${cx('lo-op__card', onPick && 'is-press')} onClick=${onPick ? (e) => { if (!e.target.closest?.('button, select, input, .lo-op__rail')) onPick(chess.chessId); } : undefined}
      onPointerDown=${onPick ? (e) => { if (!e.target.closest?.('button, select, input, .lo-op__rail')) warmLiveArt(chessDynArt(m, chess, { golden: true, skin: chosenSkin(chess.charId), local: data.get('local') })); } : undefined}>
      ${changed ? html`<span class="lo-op__flag" title=${t('已调整')} aria-label=${t('已调整')}></span>` : null}
      <div class="lo-op__rail">
        ${/* (owner: "this column has 8 clean slots. have the thin line separate tier skill module sections … make the 3rd skill
             slot a dashed border to show empty … the empty slots are not selectable"; then 不装备 only without modules) the
             tier, three skill places and three module places, the missing ones dashed */ null}
        <span class="lo-op__tierslot"><${TierChip} tier=${chess.tier} size="sm" class="lo-op__tier" /></span>
        ${quick ? html`<div class="lo-op__qs lo-quick" role="group" aria-label=${t('选择技能')}>
          ${skillSlots(opt.skillOptions).map((sk, i) => (sk ? html`<${QuickSkill} key=${sk.index} m=${m} opt=${sk} elite=${!!golden}
            on=${sk.index === choice.skill} onPick=${(skill) => onChange(chess.chessId, { skill })} />` : html`<span key=${`e${i}`} class="lo-q lo-q--empty" aria-hidden="true"></span>`))}
        </div>
        <div class="lo-op__qs lo-op__qs--mod lo-quick" role="group" aria-label=${t('选择模组')} title=${t('模组仅在精锐形态生效')}>
          ${moduleSlots(golden ? modules : []).map((mo, i) => (mo ? html`<${QuickModule} key=${mo.id} m=${m} opt=${mo} on=${mo.id === choice.module}
            onPick=${(module) => onChange(chess.chessId, { module })} />` : html`<span key=${`e${i}`} class="lo-q lo-q--empty" aria-hidden="true"></span>`))}
        </div>` : null}
      </div>
      <${onPick ? 'button' : 'div'} type=${onPick ? 'button' : undefined} class="lo-op__pick" title=${chess.name} onClick=${onPick ? () => onPick(chess.chessId) : undefined}>
        <span class="lo-op__art">
          <${LookSwap} charId=${chess.charId}>
            <${OperatorImage} m=${m} chess=${chess} portrait avatarFallback fallback=${html`<span class="lo-op__glyph">${[...(chess.name || '?')][0]}</span>`} />
          <//>
        </span>
        <${Img} src=${subProfIconUrl(m, chess)} class="lo-op__sub" />
        ${notOwned ? html`<span class="lo-op__ribbon" title=${t('未持有（干员持有）：由替补干员上场')}>${t('替补')}</span>` : null}
        ${chess.rarity >= 1 && chess.rarity <= 6 ? html`<${Img} src=${localAsset('ui/rarity', `rarity_left_${chess.rarity - 1}`) || localAsset('ui/outer', `rarity_${chess.rarity - 1}`)} class="lo-op__stars"
          alt=${`${chess.rarity}★`} fallback=${html`<span class="lo-op__stars lo-op__stars--text num">${'★'.repeat(chess.rarity)}</span>`} />` : null}
      <//>
      ${/* (a sibling of the picture's button, over its top right corner: a button cannot hold another) */ null}
      ${outfits ? html`<${OutfitCycle} charId=${chess.charId} />` : null}
      <span class="lo-op__meta"><span class="lo-op__name">${chess.name}</span></span>
      <span class="lo-op__bonds">${(chess.bonds || []).map((b) => html`<span key=${b} class="lo-op__bond" title=${data.lookup('bonds', b)?.name || b}>
        <${Img} src=${bondIconUrl(m, b)} fallback=${html`<i class="lo-bond__dot"></i>`} /></span>`)}</span>
    </div>
  </div>`;
}

/**
 * The 甄选干员 cards closing tiers 5 and 6, one a 自选 slot of that tier ([CUSTOM 2026-11-28], owner: "for custom squads
 * operator picking, remove that tab entirely. it's able to be changed in operator loadout already. when you click on the
 * custom operator, transition to another card view only picker with the custom operators"): a filled slot's operator
 * as the other cards (screens/diy.js DiySlotCard: 「自选」 over its picture's foot, its quick choices editing the pick —
 * `onEdit`), an empty slot as a frame with a plus; a press opens that slot's picker.
 */
export function DiyDeckCards({ m, tier, slots, picks, kitted = null, onOpen, onEdit = () => {}, onDetail = onOpen }) {
  const mine = slots.filter((s) => s.tier === tier);
  if (!mine.length) return null;
  const D = diyData();
  return mine.map((s) => {
    const rec = picks?.[s.slotId] ? slotRecord(s.slotId, picks[s.slotId], D) : null;
    // ([CUSTOM 2026-11-28] (owner: "when an operator is selected, that card should look like the other cards, but with a
    // custom overlayed on the bottom of their art") a filled slot: its operator's card — screens/diy.js DiySlotCard)
    if (rec) return html`<${DiySlotCard} key=${s.slotId} m=${m} slot=${s} pick=${picks[s.slotId]} picks=${picks} kitted=${kitted} onOpen=${onOpen} onEdit=${onEdit} onDetail=${onDetail} />`;
    const tip = t('{tier}阶 自选名额：持有的 6★ 干员或原型干员', { tier });
    return html`<button key=${s.slotId} type="button" class=${cx('lo-op', 'lo-op--diy', `lo-op--t${tier}`)} data-diy-tier=${tier} data-diy-slot=${s.slotId}
        onClick=${() => onOpen(s.slotId)} title=${tip}>
      <span class="lo-diy__frame"><${Icon} name="plus" class="lo-diy__glyph" /></span>
      <span class="lo-diy__label">${t('甄选干员')}</span>
      <span class="lo-diy__sub">${t('{tier}阶 自选', { tier })}</span>
    </button>`;
  });
}

/**
 * The deck: the 自选 group first (its slots; not while filtering), then one group per tier present in `list` (a tall
 * marker, then the cards flowing in two rows). A vertical wheel scrolls it sideways. ([CUSTOM 2026-11-23] no tier bar to report the
 * group at the left edge to: the owner had the tiers at the bottom removed.)
 */
function DeckView({ m, list, getChess, st, onPick, onChange, onDiy, onDiyEdit, onDiyDetail, diySlots, diyPicks, deckRef, filtered }) {
  const groups = DECK_TIERS.map((tier) => ({ tier, items: list.filter((c) => c.tier === tier) })).filter((g) => g.items.length);
  // [CUSTOM 2026-12-05] (owner: "move custom card slots for tier 5 and 6 to the beginning, in its own category, before
  // tier 1") the 自选 slots as a group of their own at the deck's start (not while filtering, as before), tier 5's
  // then tier 6's — no longer closing their tiers
  const diyTiers = !filtered ? DECK_TIERS.filter((tier) => diySlots.some((s) => s.tier === tier)) : [];
  const nDiy = diySlots.filter((s) => diyTiers.includes(s.tier)).length;
  // [CUSTOM 2026-12-05] (owner: "when searching, remove the tier separators so that its just operators"; "actually same
  // with any filters like alliances classes tiers and customized only") with the search or any filter on (`filtered`:
  // 阶级 / 职业 / 盟约 / 仅看已调整 / the search) the matching operators are one run of cards (tier order kept), no tier markers
  const searching = !!filtered;
  // (the drag, the wheel's glide and the cards' column fit: ui/deck.js)
  const deckProps = useDeckScroll(deckRef, groups.length > 0 || nDiy > 0);
  if (!groups.length && !nDiy) return html`<div class="lo-deck lo-deck--empty" ref=${deckRef}><p class="lo-empty t-dim">${t('没有符合条件的干员')}</p></div>`;
  return html`<div class="lo-deck is-quick" ref=${deckRef} ...${deckProps}
      role="list" aria-label=${t('干员列表')} data-testid="loadout-deck">
    ${nDiy ? html`<section key="diy" class="lo-tgroup lo-tgroup--diy" data-tier="diy">
      <${DiyMark} count=${nDiy} />
      <div class="lo-tgrid">
        ${diyTiers.map((tier) => html`<${DiyDeckCards} key=${tier} m=${m} tier=${tier} slots=${diySlots} picks=${diyPicks} kitted=${st.diyKitted || null} onOpen=${onDiy} onEdit=${onDiyEdit} onDetail=${onDiyDetail} />`)}
      </div>
    </section>` : null}
    ${searching ? html`<section key="search" class="lo-tgroup lo-tgroup--search" data-tier="search">
      <div class="lo-tgrid">
        ${list.map((c) => html`<${DeckCard} key=${c.chessId} m=${m} chess=${c} golden=${c.goldenId ? getChess(c.goldenId) : null}
          entries=${st.entries} ops=${st.ops} quick=${true} onPick=${onPick} onChange=${onChange}
          notOwned=${(st.notOwned || []).includes(c.chessId)} outfits=${true} />`)}
      </div>
    </section>` : groups.map((g) => html`<section key=${g.tier} class=${cx('lo-tgroup', `lo-tgroup--t${g.tier}`)} data-tier=${g.tier}>
      <${TierMark} m=${m} tier=${g.tier} count=${g.items.length} />
      <div class="lo-tgrid">
        ${g.items.map((c) => html`<${DeckCard} key=${c.chessId} m=${m} chess=${c} golden=${c.goldenId ? getChess(c.goldenId) : null}
          entries=${st.entries} ops=${st.ops} quick=${true} onPick=${onPick} onChange=${onChange}
          notOwned=${(st.notOwned || []).includes(c.chessId)} outfits=${true} />`)}
      </div>
    </section>`)}
  </div>`;
}

/** The 自选 group's marker (DeckView): the tier markers' CSS frame with 自选 standing in for the numeral, the slot count below. */
export function DiyMark({ count }) {
  return html`<div class="lo-tmark lo-tmark--diy" aria-hidden="true">
    <span class="lo-tmark__css"><span class="lo-tmark__no">CUSTOM</span><b class="lo-tmark__n lo-tmark__n--diy">${t('自选')}</b></span>
    <span class="lo-tmark__cnt num">${count}</span>
  </div>`;
}

/**
 * [CUSTOM 2026-11-23] The overlay's bottom row, one element on every page (owner: "make the filters static
 * on the bottom row. on the left side. with customized only checkbox and view slider on the right"; then "move the synced
 * and saving..., the customized/not owned/filled, to the bottom row, beside customized only … have them occupy a specific
 * spot on the row, that isn't moved around when the text or numbers change … bottom row only differs in the customized
 * owned filled thing"): 阶级 / 职业 / 盟约 and the search at the left (`tiers`: a 自选 picker's fixed tier);
 * at the right the save state and the tab's count, each in a slot of its own fixed width, and 仅看已调整 (no `onChanged`:
 * off). [CUSTOM 2026-11-28] (owner: "no list, 'list cards' slider at the bottom row. move all the right aligned buttons to
 * the right now that it's gone") no list / card switch: the three end at the row's right edge; `lead` (a 自选 picker's
 * 清空 / 确认) before them.
 */
export function LoadoutFoot({ lead = null, filters = {}, onFilters, bonds = [], filtersOff = false, tiers = null,
  changedOn = false, onChanged = null, syncText = '', syncCls = '', count = null, statusId = null }) {
  return html`<footer class="lo-foot lo-foot--deck">
    <${Filters} filters=${filters} bonds=${bonds} onFilters=${onFilters} disabled=${filtersOff} tiers=${tiers} />
    <div class="lo-foot__side">
      ${/* [CUSTOM 2026-11-28] (owner: "have a confirm button to the left of save status on bottom row") the 自选 picker's */ null}
      ${lead}
      <span class=${cx('lo-foot__status', 'lo-sync', syncCls)} role="status" data-testid=${statusId} title=${syncText ? t(syncText) : undefined}>${syncText ? t(syncText) : ''}</span>
      ${count ? html`<span class="lo-foot__count lo-count">${count.label} <b class="num">${count.n}</b><span class="num t-dim">/${count.total}</span></span>` : null}
      <button type="button" class=${cx('lo-toggle', changedOn && 'is-on')} aria-pressed=${changedOn ? 'true' : 'false'} data-testid="loadout-changed-only"
        disabled=${!onChanged} onClick=${() => onChanged?.(!changedOn)}><i class="lo-toggle__box"><${Icon} name="check" /></i>${t('仅看已调整')}</button>
    </div>
  </footer>`;
}

// ---- screen -------------------------------------------------------------------------------------------------------------

const SYNC_TEXT = {
  idle: ['', ''], pending: [N_('保存中…'), 'is-busy'], sending: [N_('同步中…'), 'is-busy'], synced: [N_('已同步'), 'is-ok'],
  locked: [N_('本局已锁定 · 下一局生效'), 'is-warn'], error: [N_('同步失败'), 'is-bad'],
};
/** The 干员持有 tab's status line: the setting never applies to a running match. */
const OWN_SYNC_TEXT = { ...SYNC_TEXT, locked: [N_('下一局生效'), 'is-warn'] };
/** A 自选 picker's status line (msgids, translated where shown): out of match, like 干员持有. */
const DIY_SYNC_TEXT = { ...OWN_SYNC_TEXT };

/**
 * The game-data files a tab cannot work without — its roster and its import's sanitiser: chess.json, plus backups.json
 * for 自选编队 (its slots and the picks' forms) — that did not load. useData counts a file that never arrived (a 404, a
 * blocked request, bad JSON: status 'missing') as settled like a loaded one, so the tab drew an empty roster and an
 * import sanitised every entry away (GitHub #173). Empty while the files load and once they have.
 * @param {string} tab 'loadout' | 'ownership' | 'diy'
 * @param {(name: string) => string} [status] the data store's status (data.status)
 * @returns {string[]} data file names
 */
export function missingGameData(tab, status = data.status) {
  return (tab === 'diy' ? ['chess', 'backups'] : ['chess']).filter((name) => status(name) === 'missing');
}

/**
 * Why an import of `kind` cannot run now, as its toast — the files still loading, or the game data missing — or null.
 * Either way nothing is applied: sanitised against absent data, the 干员持有 / 自选编队 imports stored an empty list over
 * the saved one (GitHub #173).
 * @param {string} kind the dialog's tab @param {boolean} ready the screen's files are settled
 * @param {(name: string) => string} [status]
 * @returns {{ text: string, tone: 'warn'|'error' } | null}
 */
export function importRefusal(kind, ready, status = data.status) {
  if (!ready) return { text: t('干员数据仍在载入，请稍候再导入'), tone: 'warn' };
  if (missingGameData(kind, status).length) return { text: t('导入失败：游戏数据没有载入，未做任何改动。请刷新页面；仍不行时，请检查广告拦截插件和网络'), tone: 'error' };
  return null;
}

/**
 * A loadout payload that carries `ops` (including empty `ops`) replaces 潜能 / 练度. 自选 operators are in that list
 * and only backups.json names them, so the refusal is the 自选编队 one: chess.json and backups.json both loaded.
 * Null when the payload has no `ops` (an older file leaves the current 练度 alone) or that data is ready (GitHub #538).
 * @param {Record<string, any> | null | undefined} ops
 * @param {boolean} ready
 * @param {(name: string) => string} [status]
 * @returns {{ text: string, tone: 'warn'|'error' } | null}
 */
export function loadoutOpsImportRefusal(ops, ready, status = data.status) {
  if (ops == null) return null;
  return importRefusal('diy', ready, status);
}

/** In place of a tab whose game data did not load (missingGameData): which files, and what to try (GitHub #173). */
export function DataMissing({ files }) {
  const urls = files.map((name) => `/data/${DATA_FILES[name] || `${name}.json`}`);
  return html`<div class="lo-loading lo-missing" role="alert" data-testid="loadout-data-missing">
    <${Icon} name="warn" />
    <b>${t('游戏数据没有载入')}</b>
    <p>${t('{files} 没有下载成功，这一页无法显示；已保存的设置不受影响。请刷新页面；仍不行时，请检查广告拦截插件和网络。', { files: urls })}</p>
  </div>`;
}

/** The overlay screen. */
/**
 * The top bar's sides kept clear of its centred tabs (owner: "Fix the tab header number overflow"): --lo-side on the bar
 * is the wider side's reach from its own edge, so the tabs (css .lo-top__center) stay on the screen's centre at their own
 * width and narrow — labels cut with an ellipsis, the counts in their slots — only where they would run into a side.
 */
function useTopSides(topRef, ready) {
  useLayoutEffect(() => {
    const top = topRef.current;
    if (!top || typeof ResizeObserver !== 'function') return undefined;
    const left = top.querySelector('.lo-top__left'), right = top.querySelector('.lo-top__right');
    const fit = () => {
      const b = top.getBoundingClientRect();
      const l = left ? left.getBoundingClientRect().right - b.left : 0;
      const r = right ? b.right - right.getBoundingClientRect().left : 0;
      top.style.setProperty('--lo-side', `${Math.ceil(Math.max(l, r, 0))}px`);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(top);
    if (left) ro.observe(left);
    if (right) ro.observe(right);
    return () => ro.disconnect();
  }, [ready]);
}

function LoadoutScreen({ st }) {
  const ready = useData('chess', 'bonds', 'assets', 'local', 'backups', 'garrisons', 'effects');
  const topRef = useRef(null);
  useTopSides(topRef, ready);
  const phase = useStore((s) => s.match?.public?.phase || null);
  const inMatch = useStore((s) => !!s.room?.inMatch);
  // co-op briefing (INFO_CHECK, 25 s): the overlay covers the briefing's own countdown, so it shows the time left — the
  // match locks the loadout when it runs out (review fix: edits were silently only for the next match)
  const infoDeadline = useStore((s) => (s.match?.public?.phase === PHASE.INFO_CHECK ? s.match.public.deadline : 0));
  const m = data.get('assets');
  const getChess = (id) => data.lookup('chess', id);
  const getBond = (id) => data.lookup('bonds', id);
  const roster = useMemo(() => rosterOf(data.list('chess')), [ready, data.locale(), data.contentId()]); // names follow a language switch; the list follows the room's content and a version switch (§35.36, §35.23)
  const bonds = useMemo(() => {
    const used = new Set(roster.flatMap((c) => c.bonds || []));
    return (data.list('bonds') || []).filter((b) => b && used.has(b.bondId))
      .sort((a, b) => (b.isCore ? 1 : 0) - (a.isCore ? 1 : 0) || (a.bondOrder ?? 0) - (b.bondOrder ?? 0) || String(a.name).localeCompare(String(b.name), 'zh'));
  }, [ready, roster]);
  const list = filterRoster(roster, st.filters, st.entries, getChess, getBond, st.ops, potentialEditable);
  const nChanged = changedCount(st.entries, getChess, st.ops, roster, potentialEditable);
  const rules = useStore((s) => s.room?.content?.rules ?? null);
  const seatReady = useStore((s) => !!s.match?.private?.ready);
  // prepLoadout 'prep': the panel stays editable in 休整期 until this seat presses 准备
  const prepOpen = phase === PHASE.PREP && ruleOption(rules, 'prepLoadout') === 'prep' && !seatReady;
  const locked = ((inMatch && phase && phase !== PHASE.INFO_CHECK && phase !== PHASE.LOBBY) && !prepOpen) || st.sync === 'locked';
  const fileRef = useRef(null);                            // hidden <input type=file> of the 导入 dialog
  // the detail's 普通 / 精锐 skill toggle: one preview for its skills, its 特质 and the rows' skill details (display only)
  const [previewLevel, setPreviewLevel] = useState('normal');
  const [io, setIo] = useState(null);                      // 导出 / 导入 dialog: { mode, text } | null
  // [CUSTOM 2026-11-28] (owner) the detailed information menu: the chess whose card was pressed (null: the cards alone)
  const [detailId, setDetailId] = useState(null);
  // 干员持有's 仅看已调整 (the bottom row's check box there: the operators marked 未持有)
  const [ownOffOnly, setOwnOffOnly] = useState(false);
  const deckRef = useRef(null);
  const diySlots = ready ? diySlotList(diyData()) : [];

  // (a stored / requested 'diy' — the former 自选编队 tab — is 干员调配)
  const realTab = st.tab === 'ownership' ? 'ownership' : 'loadout';
  // the 自选 slot being filled lives here, so the bottom row's filters
  // (their own: 职业 / 盟约 / search, the 阶级 list fixed to the slot's tier) and the view switch drive the picker
  const [diyPickingState, setDiyPicking] = useState(null);
  const [diyFilters, setDiyFilters] = useState({ prof: null, bond: null, query: '' });
  const diyPicking = realTab === 'loadout' && ready ? diySlots.find((s) => s.slotId === diyPickingState) || null : null;
  // 'diy': a 自选 slot's picker is up in place of the deck — what the 自选编队 tab was to the top bar's 导出 / 导入 / 全部重置
  // and the bottom row (its own filters, save state and count)
  const tab = diyPicking ? 'diy' : realTab;
  // the pick being made (确认 saves it) and whether its detailed information menu is up
  const [diyDraft, setDiyDraft] = useState(null);
  const [diyDetail, setDiyDetail] = useState(false);
  // [CUSTOM 2026-11-28] (owner: "clicking it brings you to operator details like normal slots") the filled slot whose details are up
  const [slotDetail, setSlotDetail] = useState(null);
  const openPicker = (slotId) => {
    const cur = (loadoutStore.get().diy || {})[slotId] || null;
    setDiyDraft(cur ? { ...cur } : null);
    setDiyDetail(false);
    setDiyFilters({ prof: null, bond: null, query: '' });
    setDiyPicking(slotId);
  };
  const closePicker = () => { setSlotDetail(null); setDiyPicking(null); setDiyDraft(null); setDiyDetail(false); };
  const pickerRef = useRef(null);
  pickerRef.current = diyPicking ? closePicker : null;
  useEffect(() => { if (realTab !== 'loadout') closePicker(); }, [realTab]);
  // leaving 干员调配 (another tab, openLoadout naming one) closes the detailed information menu
  useEffect(() => { if (tab !== 'loadout') setDetailId(null); }, [tab]);
  // [CUSTOM 2026-12-02] the illustrations' worker started with the operator list, not with the first picture opened
  useEffect(() => { if (tab === 'loadout') bootLiveArt(); }, [tab]);
  const diyBonds = useMemo(() => {
    if (!diyPicking) return [];
    const used = new Set(pickOptions(diyPicking.slotId, st.diy || {}, diyData(), st.diyKitted || null).flatMap((o) => o.bonds || []));
    return [...used].map((id) => data.lookup('bonds', id) || { bondId: id, name: id })
      .sort((a, b) => (b.isCore ? 1 : 0) - (a.isCore ? 1 : 0) || (a.bondOrder ?? 0) - (b.bondOrder ?? 0) || String(a.name).localeCompare(String(b.name), 'zh'));
  }, [diyPicking?.slotId, st.diy, st.diyKitted, ready, data.locale()]);
  const lost = ready ? missingGameData(tab) : [];
  const ownRoster = useOwnershipRoster(ready);
  const nNotOwned = notOwnedCount(st.notOwned, ownRoster);
  // 自选编队 (0.2.0 DIY): the stored picks, those the server would keep (the kit list of the last welcome)
  const nDiy = diyCount(st.diy);
  const diyLegal = ready ? sanitizeDiyPicks(st.diy, diyData(), st.diyKitted || []) : {};
  const setDiySlot = (slotId, pick) => setDiyPicks(setPick(loadoutStore.get().diy, slotId, pick));
  const clearDiy = async () => {
    if (!nDiy) return;
    const ok = await confirmDialog({ title: t('全部重置'), text: t('清空全部 {n} 个自选名额？', { n: nDiy }), okText: t('全部重置'), danger: true });
    if (ok) setDiyPicks({});
  };
  const setTab = (t) => { closePicker(); loadoutStore.set({ tab: t }); };
  const toggleOwned = (id, owned) => setNotOwned(setOwned(st.notOwned, id, owned), { base: st.notOwned });
  const ownAll = async () => {
    if (!nNotOwned) return;
    const ok = await confirmDialog({ title: t('全部重置'), text: t('将 {nNotOwned} 名未持有的干员恢复为持有（由本人上场）？', { nNotOwned }), okText: t('全部重置'), danger: true });
    if (ok) setNotOwned([]);
  };
  // a press on a card's picture or name opens the detailed information menu for it ([CUSTOM 2026-11-28]; the cards took
  // no press before: owner 2026-11-23, when there was nothing to open)
  const openDetail = (id) => { loadoutStore.set({ sel: id }); setDetailId(id); };
  // a card's quick choice (PR #301): the same setChoice / setEntries path; the card's operator becomes the selection
  // (the edit is made on the view this render drew, with this render's records: written back through that view's map —
  // a click that lands while another version's data replaces it is re-based, never filed under another operator,
  // DESIGN §35.23)
  const quickChange = (id, patch) => {
    const recs = recordsOf(id, getChess);
    setEntries(setChoice(st.entries, recs.base, recs.golden, patch), { base: st.entries });
    loadoutStore.set({ sel: id });
  };
  // (the detailed information menu's operator: its own records — the selection may move on under it)
  const dRecs = detailId && roster.some((c) => c.chessId === detailId) ? recordsOf(detailId, getChess) : { base: null, golden: null };
  const change = (patch) => { if (dRecs.base) setEntries(setChoice(st.entries, dRecs.base, dRecs.golden, patch), { base: st.entries }); };
  const resetOne = () => {
    if (!dRecs.base) return;
    setOpsMap(resetOps(loadoutStore.get().ops, dRecs.base.charId));
    setEntries(resetChoice(st.entries, dRecs.base.chessId), { base: st.entries });
  };
  const resetAll = async () => {
    if (!nChanged) return;
    const ok = await confirmDialog({ title: t('全部重置'), text: t('将 {nChanged} 名干员的技能与模组恢复为默认配置？', { nChanged }), okText: t('全部重置'), danger: true });
    if (!ok) return;
    // the roster's operators only: a 自选 pick's settings belong to the 自选 picks
    const rosterChars = new Set(roster.map((c) => c.charId));
    const keep = {};
    for (const [id, e] of Object.entries(loadoutStore.get().ops || {})) if (!rosterChars.has(id)) keep[id] = e;
    setOpsMap(keep);
    setEntries({});
  };

  // 导出 / 导入 the loadout (or, on the 干员持有 tab, the not-owned list) as the versioned payload (a downloaded file,
  // the clipboard, or the textarea); `io.kind` says which
  const ioText = io?.text ?? '';
  const ioOwn = io?.kind === 'ownership';
  const ioDiy = io?.kind === 'diy';
  const openExport = () => setIo(tab === 'ownership'
    // (by operator, every version's — DESIGN §35.23; a v1 store still migrating exports what it has)
    ? { mode: 'export', kind: 'ownership', text: serializeOwnership(loadoutStore.get().notOwnedChars || []) }
    : tab === 'diy' ? { mode: 'export', kind: 'diy', text: serializeDiy(loadoutStore.get().diy, { version: loadoutStore.get().diyVersion }) }
      : { mode: 'export', kind: 'loadout', text: serializeExport(loadoutStore.get().byChar || {}, { ops: loadoutStore.get().ops }) });
  const openImport = () => setIo({ mode: 'import', kind: tab, text: '' });
  const ioCopy = async () => {
    const ok = await copyText(ioText);
    toast(ok ? t('已复制到剪贴板') : t('复制失败，请在文本框中手动全选复制'), ok ? 'success' : 'warn');
  };
  const ioDownload = () => downloadText(exportFilename(new Date(), ioOwn ? 'ownership' : ioDiy ? 'diy' : 'loadout'), ioText);
  const ioPick = () => fileRef.current?.click();
  const ioFile = async (e) => {
    const f = e.currentTarget.files && e.currentTarget.files[0];
    e.currentTarget.value = ''; // picking the same file twice must fire again
    if (!f) return;
    // refuse a huge pick before reading it into memory (a real payload is a few KB)
    if (ioDiy && f.size > DIY_IMPORT_MAX_BYTES) { toast(t('文件过大，请选择「导出」下载的自选编队文件'), 'error'); return; }
    if (f.size > (ioOwn ? OWNERSHIP_IMPORT_MAX_BYTES : LOADOUT_IMPORT_MAX_BYTES)) { toast(ioOwn ? t('文件过大，请选择「导出」下载的干员持有文件') : t('文件过大，请选择「导出」下载的调配文件'), 'error'); return; }
    try { setIo({ ...io, mode: 'import', text: await readFileText(f) }); } catch { toast(t('读取文件失败'), 'error'); }
  };
  const ioApply = () => {
    // an import before chess.json is loaded, or when it never arrived, would sanitise every entry away — refuse instead
    // of wiping the loadout
    const refused = importRefusal(io.kind, ready);
    if (refused) { toast(refused.text, refused.tone); return; }
    if (ioDiy) {
      const r = parseDiyImport(ioText);
      if (!r.ok) { toast(t('导入失败：{error}', { error: t(r.error, r.params) }), 'error'); return; }
      const { applied, dropped } = applyDiyImport(r.picks, diyData(), loadoutStore.get().diyKitted || []);
      setIo(null);
      toast(applied ? t('已导入 {n} 个自选名额', { n: applied }) + (dropped ? t('（另有 {n} 项不可用，未导入）', { n: dropped }) : '') : t('已导入：全部名额为空'), dropped ? 'warn' : 'success');
      return;
    }
    if (ioOwn) {
      const r = parseOwnershipImport(ioText);
      if (!r.ok) { toast(t('导入失败：{error}', { error: r.error }), 'error'); return; }
      const { applied, dropped } = applyOwnershipImport(importedNotOwned(r), getChess);
      setIo(null);
      toast(applied ? (dropped ? t('已导入：{applied} 名干员未持有（另有 {dropped} 项无效，未导入）', { applied, dropped }) : t('已导入：{applied} 名干员未持有', { applied }))
        : t('已导入：全部持有'), dropped ? 'warn' : 'success');
      return;
    }
    const res = parseImport(ioText);
    if (!res.ok) { toast(t('导入失败：{error}', { error: res.error }), 'error'); return; }
    // ops replaces 潜能 / 练度, including 自选 operators that only backups.json names. Missing data used to drop
    // them and still save, clearing a 练度 the file did not mean to erase (GitHub #538).
    // [CUSTOM 2026-11-23] (owner: 潜能 / 练度 removed) a payload's `ops` is ignored: every operator stays at 潜能 6, 精英2 Lv.60
    // (v2 by operator, v1 by 第二期下半's chess ids: as entries of the data on screen — DESIGN §35.23)
    const { applied, dropped } = applyLoadoutEntries(importedEntries(res), getChess);
    // nothing survived sanitising (unknown chess, or every choice already the default): keep the current loadout
    if (!applied) { toast(t('导入失败：这份数据在当前版本没有可用的调配，未做任何改动'), 'error'); return; }
    setIo(null);
    toast(dropped ? t('已导入 {applied} 名干员（另有 {dropped} 项未导入）', { applied, dropped })
        : t('已导入 {applied} 名干员的调配', { applied }), dropped ? 'warn' : 'success');
  };

  // Esc closes; ←/→ browse the filtered roster (not while typing in the search field)
  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('.modal')) return; // a confirm dialog handles its own keys
      if (document.querySelector('.lo-od')) return; // the detailed information menu takes its own keys (loadoutDetail.js)
      // the 自选 picker: Esc drops the pick being made and goes back to the cards (GitHub #284)
      if (e.key === 'Escape' && pickerRef.current) { e.preventDefault(); e.stopImmediatePropagation(); pickerRef.current(); return; }
      const typing = e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopImmediatePropagation();
        closeLoadout(); return;
      }
      if (typing) return;
      // swallow single-key game shortcuts (R / F / D / Space …) while the overlay is open
      if (e.key.length === 1 || e.key === ' ') { e.stopImmediatePropagation(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // the card of the operator the detailed information menu shows stays in view under it (← / → there move on)
  useEffect(() => {
    if (!detailId) return;
    const el = deckRef.current?.querySelector(`[data-chess="${detailId}"]`);
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [detailId]);
  const nFilters = ['tier', 'prof', 'bond', 'changedOnly'].filter((k) => !!st.filters?.[k]).length + (String(st.filters?.query || '').trim() ? 1 : 0);

  const [syncText, syncCls] = tab === 'ownership' ? OWN_SYNC_TEXT[st.ownSync] || OWN_SYNC_TEXT.idle
    : tab === 'diy' ? DIY_SYNC_TEXT[st.diySync] || DIY_SYNC_TEXT.idle : SYNC_TEXT[st.sync] || SYNC_TEXT.idle;
  // 干员持有 is out of match: a running match keeps the list its seat had at its start
  const ownLocked = inMatch && !!phase && phase !== PHASE.LOBBY;
  const ownText = ownLocked ? t('干员持有是局外设置：本局按开局时的设置进行，修改将在下一局生效')
    : t('局外设置，下一局生效 · 联机时只影响你自己的棋子 · 默认全部持有');
  const diyText = ownLocked ? t('自选编队是局外设置：本局按开局时的设置进行，修改将在下一局生效')
    : t('局外设置，下一局生效 · 联机时只进入你自己的商店');

  // (the cards' backdrop and bottom row on every page of the overlay)
  // (a locked loadout is said by the bottom row's save state, 本局已锁定 · 下一局生效, and the detailed information menu)
  // [CUSTOM 2026-11-23] (owner: the top bar the same on every tab — "change reset all to default/own all/clear all button to
  // reset all") each page's 导出 / 导入 / 全部重置 (干员调配, 干员持有, a 自选 picker), in the same three buttons
  const ioTab = tab === 'diy'
    ? { id: 'diy', canExport: !!nDiy, canReset: !!nDiy, reset: clearDiy, exportTip: t('导出自选编队（可复制或下载）'), importTip: t('导入自选编队（粘贴或选择文件）') }
    : tab === 'ownership'
      ? { id: 'ownership', canExport: !!nNotOwned, canReset: !!nNotOwned, reset: ownAll, exportTip: t('导出干员持有（可复制或下载）'), importTip: t('导入干员持有（粘贴或选择文件）') }
      : { id: 'loadout', canExport: !!nChanged || !!Object.keys(st.ops || {}).length, canReset: !!nChanged, reset: resetAll, exportTip: t('导出当前调配（可复制或下载）'), importTip: t('导入调配（粘贴或选择文件）') };
  // the bottom row: the tab's count (仅看已调整 / the filters only where they apply)
  const ownList = tab === 'ownership'
    ? filterRoster(ownRoster, { ...st.filters, changedOnly: false }, {}, getChess, getBond).filter((c) => !ownOffOnly || (st.notOwned || []).includes(c.chessId))
    : ownRoster;
  const count = tab === 'diy' ? { label: t('已选'), n: nDiy, total: 4 }
    : tab === 'ownership' ? { label: t('持有'), n: ownRoster.length - nNotOwned, total: ownRoster.length }
      : { label: t('已调整'), n: nChanged, total: roster.length };
  // ---- the 自选 picker's pick: its kit, 确认 / 清空, and the bottom row's lead (the two buttons; the chosen card itself says a second press opens its details)
  const dKit = diyPicking && diyDraft ? diyDraftKit(diyPicking, diyDraft, diyData()) : null;
  const confirmPick = (pick) => { if (diyPicking && pick) setDiySlot(diyPicking.slotId, pick); closePicker(); };
  const changeDraft = (patch) => {
    if (!diyDraft || dKit?.ch?.proto) return;   // (a prototype's skill and module are its locked selection)
    setDiyDraft({ ...diyDraft, ...('skill' in patch ? { skillIndex: patch.skill } : {}), ...('module' in patch ? { uniEquipId: patch.module === MODULE_NONE ? null : patch.module } : {}) });
  };
  // a filled slot's own details (from its card among the deck): the saved pick's kit; a change there saves at once
  const sdSlot = !diyPicking && slotDetail && tab === 'loadout' ? diySlots.find((s) => s.slotId === slotDetail) || null : null;
  const sdPick = sdSlot ? diyLegal[sdSlot.slotId] || null : null;
  const sKit = sdPick ? diyDraftKit(sdSlot, sdPick, diyData()) : null;
  const changeSlot = (patch) => {
    if (!sdPick || sKit?.ch?.proto) return;
    setDiySlot(sdSlot.slotId, { ...sdPick, ...('skill' in patch ? { skillIndex: patch.skill } : {}), ...('module' in patch ? { uniEquipId: patch.module === MODULE_NONE ? null : patch.module } : {}) });
  };
  const pickLead = diyPicking ? html`<${Fragment}>
    ${(st.diy || {})[diyPicking.slotId] ? html`<${Button} variant="ghost" size="sm" data-testid="diy-clear" onClick=${() => { setDiySlot(diyPicking.slotId, null); closePicker(); }}>${t('清空')}<//>` : null}
    <${Button} variant="primary" size="sm" icon="check" class="lo-foot__confirm" data-testid="diy-confirm" disabled=${!dKit?.pick} onClick=${() => confirmPick(dKit.pick)}>${t('确认')}<//>
  <//>` : null;

  return html`<${Fragment}>
  <div class="lo lo--deck" role="dialog" aria-modal="true" aria-label=${t('干员调配')}>
    <div class="lo__bg" aria-hidden="true"></div>
    <header ref=${topRef} class="lo-top lo-top--deck">
      <div class="lo-top__left">
        <${Button} variant="ghost" size="md" icon="chevronLeft" class="lo-back" onClick=${diyPicking ? closePicker : closeLoadout} aria-label=${t('返回')} title=${t('返回')}>${t('返回')}<//>
      </div>
      ${/* [CUSTOM 2026-11-23] (owner: "remove the small word at the top that changes based on the displayed page"; "add the
           operator loadout operator roster and custom squads to the cards view"; "make the three different menu options on top
           bar the screen center. make sure they don't move position at all including when the custom squad number changes")
           the three tabs at the screen's centre (css .lo-top__center), each count in a slot of its own that stays when empty */ null}
      <div class="lo-top__center">
        <div class="lo-tabs" role="tablist" aria-label=${t('干员调配 / 干员持有')}>
          <button type="button" role="tab" aria-selected=${realTab === 'loadout' ? 'true' : 'false'} data-tab="loadout" class=${cx('lo-tab', realTab === 'loadout' && 'is-on')} onClick=${() => setTab('loadout')}>
            <${Img} src=${localAsset('ui/outer', 'operator_preset')} class="lo-top__icon" fallback=${html`<${Icon} name="edit" class="lo-top__icon" />`} /><span class="lo-tab__t">${t('干员调配')}</span></button>
          <button type="button" role="tab" aria-selected=${realTab === 'ownership' ? 'true' : 'false'} data-tab="ownership" class=${cx('lo-tab', realTab === 'ownership' && 'is-on')} onClick=${() => setTab('ownership')}
            title=${t('标记未持有的干员：由官方指定的替补干员上场')}><span class="lo-tab__t">${t('干员持有')}</span><span class=${cx('lo-tab__n', 'num', !nNotOwned && 'is-empty')} aria-hidden=${nNotOwned ? undefined : 'true'}
              aria-label=${nNotOwned ? t('{nNotOwned} 名未持有', { nNotOwned }) : undefined}>${nNotOwned || ''}</span></button>
        </div>
      </div>
      ${/* [CUSTOM 2026-11-23] (owner: "make top bar static across all screens in loadout roster and custom squad") the same
           right side on every page: the co-op briefing's deadline, then 导出 / 导入 / 全部重置 (the save state
           and the count moved to the bottom row) */ null}
      <div class="lo-top__right">
        ${inMatch && hasDeadline(infoDeadline) ? html`<${Countdown} deadline=${infoDeadline} size="sm" gauge=${false} label=${t('调配截止')} class="lo-deadline" />` : null}
        <${Button} variant="ghost" size="sm" icon="copy" data-testid=${`${ioTab.id}-export`} disabled=${!ioTab.canExport} onClick=${openExport} title=${ioTab.exportTip}>${t('导出')}<//>
        <${Button} variant="ghost" size="sm" icon="link" data-testid=${`${ioTab.id}-import`} disabled=${!ready} onClick=${openImport} title=${ioTab.importTip}>${t('导入')}<//>
        <${Button} variant="secondary" size="sm" icon="refresh" data-testid=${`${ioTab.id}-reset`} disabled=${!ioTab.canReset} onClick=${ioTab.reset} title=${t('全部重置')}>${t('全部重置')}<//>
      </div>
    </header>
    ${/* [CUSTOM 2026-11-23] (owner: "remove the top two lines at the top of operator roster"; "also remove the two top lines
         in custom squad") as on 干员调配: the line only while a running match holds the setting */ null}
    ${tab === 'diy' || tab === 'ownership'
      ? ownLocked ? html`<p class="lo-note is-locked"><${Icon} name="info" />${tab === 'diy' ? diyText : ownText}</p>` : null
      // (干员调配 says a locked loadout in the bottom row's save state — 本局已锁定 · 下一局生效 — and in the detailed
      // information menu)
      : null}
    ${!ready ? html`<div class="lo-loading"><${Spinner} size="sm" />${t('正在载入干员数据（打开页面后仅载入一次）…')}</div>`
      : lost.length ? html`<${DataMissing} files=${lost} />` : tab === 'diy'
      ? html`<main class="lo-deckwrap lo-deckwrap--pick">
          <${DiyPickerView} key=${diyPicking.slotId} m=${m} slot=${diyPicking} picks=${st.diy || {}} kitted=${st.diyKitted} filters=${diyFilters}
            draft=${diyDraft} onDraft=${setDiyDraft} onDetail=${() => setDiyDetail(true)} />
        </main>`
      : tab === 'ownership'
      ? html`<${OwnershipPanel} m=${m} roster=${ownList} notOwned=${st.notOwned} onToggle=${toggleOwned} filtered=${ownOffOnly || nFilters > 0} />`
      : html`<main class="lo-deckwrap">
        <${DeckView} m=${m} list=${list} getChess=${getChess} st=${st} onPick=${openDetail} onChange=${quickChange}
          onDiy=${openPicker} onDiyEdit=${setDiySlot} onDiyDetail=${setSlotDetail} diySlots=${diySlots} diyPicks=${diyLegal} deckRef=${deckRef} filtered=${nFilters > 0} />
      </main>`}
    ${/* one element on every page (nothing in it moves between them) */ null}
    ${ready && !lost.length ? html`<${LoadoutFoot} lead=${pickLead}
      filters=${tab === 'diy' ? { ...diyFilters, tier: diyPicking?.tier ?? null } : st.filters} bonds=${tab === 'diy' ? diyBonds : bonds}
      onFilters=${tab === 'diy' ? (f) => setDiyFilters({ prof: f.prof || null, bond: f.bond || null, query: f.query || '' }) : (filters) => loadoutStore.set({ filters })}
      filtersOff=${tab === 'diy' && !diyPicking} tiers=${tab === 'diy' && diyPicking ? [diyPicking.tier] : null}
      changedOn=${tab === 'ownership' ? ownOffOnly : tab === 'loadout' && !!st.filters?.changedOnly}
      onChanged=${tab === 'ownership' ? setOwnOffOnly : tab === 'loadout' ? (on) => loadoutStore.set({ filters: { ...st.filters, changedOnly: on } }) : null}
      syncText=${syncText} syncCls=${syncCls} count=${count} statusId=${`${ioTab.id}-sync`} />` : null}
    ${/* [CUSTOM 2026-11-28] the detailed information menu, over the whole overlay (the cards stay as they were under it) */ null}
    ${diyPicking && diyDetail && dKit?.base ? html`<${OperatorDetail} m=${m} chess=${dKit.base} golden=${dKit.golden} entries=${dKit.previewEntries} onGo=${() => {}} onClose=${() => setDiyDetail(false)}
      onChange=${changeDraft} onReset=${() => {}} level=${dKit.golden ? previewLevel : 'normal'} onLevel=${setPreviewLevel}
      kit=${{ skillOptions: dKit.skillOptions, moduleOptions: dKit.moduleOptions, skill: dKit.skillOn, module: dKit.modOn ?? MODULE_NONE, getChess: dKit.previewChess, fixed: !!dKit.ch?.proto }} />` : null}
    ${sKit?.base ? html`<${OperatorDetail} m=${m} chess=${sKit.base} golden=${sKit.golden} entries=${sKit.previewEntries} onGo=${() => {}} onClose=${() => setSlotDetail(null)}
      onChange=${changeSlot} onReset=${() => {}} level=${sKit.golden ? previewLevel : 'normal'} onLevel=${setPreviewLevel}
      kit=${{ skillOptions: sKit.skillOptions, moduleOptions: sKit.moduleOptions, skill: sKit.skillOn, module: sKit.modOn ?? MODULE_NONE, getChess: sKit.previewChess, fixed: !!sKit.ch?.proto }} />` : null}
    ${ready && !lost.length && tab === 'loadout' && dRecs.base ? html`<${OperatorDetail} m=${m} chess=${dRecs.base} golden=${dRecs.golden} entries=${st.entries} ops=${st.ops}
      ids=${list.map((c) => c.chessId)} onGo=${openDetail} onClose=${() => setDetailId(null)} onChange=${change} onReset=${resetOne} locked=${locked}
      level=${dRecs.golden ? previewLevel : 'normal'} onLevel=${setPreviewLevel} notOwned=${(st.notOwned || []).includes(dRecs.base.chessId)} />` : null}
  </div>
  ${io ? html`<${Modal} open=${true} onClose=${() => setIo(null)}
      title=${ioDiy ? (io.mode === 'export' ? t('导出自选编队') : t('导入自选编队'))
        : io.mode === 'export' ? (ioOwn ? t('导出干员持有') : t('导出干员调配')) : (ioOwn ? t('导入干员持有') : t('导入干员调配'))}
      micro=${ioOwn ? 'OPERATOR ROSTER' : ioDiy ? 'SELF-SELECT SQUAD' : 'OPERATOR LOADOUT'}
      actions=${io.mode === 'export'
        ? html`<${Button} variant="ghost" onClick=${() => setIo(null)}>${t('关闭')}<//>
            <${Button} variant="secondary" icon="copy" data-testid="loadout-io-copy" onClick=${ioCopy}>${t('复制')}<//>
            <${Button} variant="primary" data-testid="loadout-io-download" onClick=${ioDownload}>${t('下载文件')}<//>`
        : html`<${Button} variant="ghost" onClick=${() => setIo(null)}>${t('取消')}<//>
            <${Button} variant="secondary" data-testid="loadout-io-pick" onClick=${ioPick}>${t('选择文件')}<//>
            <${Button} variant="primary" icon="check" data-testid="loadout-io-apply" disabled=${!ioText.trim() || !ready} onClick=${ioApply}>${t('导入')}<//>`}>
      <p class="lo-io__hint">${ioDiy
        ? (io.mode === 'export'
          ? t('共 {n} 个自选名额已选择。复制或下载这份数据，即可在别的设备或浏览器上导入。', { n: nDiy })
          : t('把导出的自选编队数据粘贴到下方，或点「选择文件」。导入会覆盖当前的自选编队。'))
        : ioOwn
        ? (io.mode === 'export'
          ? html`${tParts('共 {n} 名干员未持有。复制或下载这份数据，即可在别的设备或浏览器上导入。', { n: html`<b class="num">${nNotOwned}</b>`, count: nNotOwned })}`
          : html`${tParts('把导出的干员持有数据粘贴到下方，或点「选择文件」。导入会{overwrite}当前的干员持有设置。', { overwrite: html`<strong>${t('覆盖')}</strong>` })}`)
        : io.mode === 'export'
          ? html`${tParts('共 {n} 名干员已调整。复制或下载这份数据，即可在别的设备或浏览器上导入。', { n: html`<b class="num">${nChanged}</b>`, count: nChanged })}`
          : html`${t('把导出的内容粘贴到下方，或点「选择文件」。')}${nChanged ? html`${tParts('导入会{overwrite}当前的 {nChanged} 名干员调配。', { overwrite: html`<strong>${t('覆盖')}</strong>`, nChanged })}` : null}`}</p>
      <textarea class="lo-io__text" data-testid="loadout-io-text" spellcheck=${false} readOnly=${io.mode === 'export'} value=${ioText}
        placeholder=${io.mode === 'export' ? '' : ioDiy ? t('在此粘贴导出的自选编队内容…') : ioOwn ? t('在此粘贴导出的干员持有内容…') : t('在此粘贴导出的调配内容…')}
        onInput=${(e) => setIo({ ...io, text: e.currentTarget.value })}></textarea>
      <input type="file" accept=".json,application/json,text/plain" class="lo-io__file" ref=${fileRef} onChange=${ioFile} />
    <//>` : null}
<//>`;
}

/**
 * Whether the overlay must close because its context moved on: opened from the briefing and the match left INFO_CHECK
 * (the strategy draft needs the player), or opened from the lobby / room and a match started (its briefing takes over).
 * @param {{ open: boolean, from: string|null }} st @param {string|null} phase @param {boolean} inMatch @param {boolean} wasInMatch
 * @param {boolean} [ready] this seat has pressed 准备 (closes a panel opened from prep)
 */
export function shouldAutoClose(st, phase, inMatch, wasInMatch, ready = false) {
  if (!st || !st.open) return false;
  if (st.from === 'briefing') return !!phase && phase !== PHASE.INFO_CHECK;
  if (st.from === 'prep') return phase !== PHASE.PREP || !!ready;
  return inMatch && !wasInMatch;
}

/** Mounted once (main.js): renders the overlay while open. */
export function LoadoutHost() {
  const st = useStore((s) => s, Object.is, loadoutStore);
  const phase = useStore((s) => s.match?.public?.phase || null);
  const inMatch = useStore((s) => !!s.room?.inMatch);
  const ready = useStore((s) => !!s.match?.private?.ready);
  const wasInMatch = useRef(inMatch);
  useEffect(() => {
    if (shouldAutoClose(st, phase, inMatch, wasInMatch.current, ready)) closeLoadout();
    wasInMatch.current = inMatch;
  }, [phase, inMatch, st.open, ready]);
  useEffect(() => {
    if (st.open) document.documentElement.classList.add('sp-loadout-open');
    else document.documentElement.classList.remove('sp-loadout-open');
  }, [st.open]);
  if (!st.open) return null;
  return html`<${LoadoutScreen} st=${st} />`;
}

/**
 * The entry button's badge: the same number as the screen's 已调整 N (a stored entry of a chess the data no longer offers
 * never applies) once chess.json is loaded; before that the stored entries (the badge alone must not trigger the 1.6 MB
 * download). Review fix: it counted stale entries the screen does not. With `ops` (0.2.2) the operators whose 潜能 / 练度
 * differ count too (before chess.json: the stored entries plus the stored settings, an operator possibly twice).
 * @param {Record<string, any>} entries @param {((id: string) => any) | null} getChess null while chess.json is not loaded
 * @param {Record<string, any>|null} [ops] @param {any[]|null} [roster] rosterOf(…) of the loaded data
 */
export function badgeCount(entries, getChess, ops = null, roster = null) {
  return getChess ? changedCount(entries, getChess, ops, roster, potentialEditable) : Object.keys(entries || {}).length + Object.keys(ops || {}).length;
}

/**
 * Entry button (lobby / room / briefing).
 * @param {{ from: 'lobby'|'room'|'briefing'|'prep', size?: string, variant?: string, class?: string, label?: string }} props
 */
export function LoadoutButton({ from, size = 'md', variant = 'secondary', class: cls, label = t('干员调配') }) {
  useData('local'); // the official preset icon (re-render once the local-art manifest arrives)
  const entries = useStore((s) => s.entries, Object.is, loadoutStore);
  const ops = useStore((s) => s.ops, Object.is, loadoutStore);
  const notOwned = useStore((s) => s.notOwned, Object.is, loadoutStore);
  const diy = useStore((s) => s.diy, Object.is, loadoutStore);
  const chessReady = data.status('chess') === 'ready';
  const n = badgeCount(entries, chessReady ? (id) => data.lookup('chess', id) : null, ops, chessReady ? rosterOf(data.list('chess')) : null);
  // 0.2.0 补位: how many operators the player marked as not owned (the 干员持有 tab) — easy to forget between sessions
  const off = Array.isArray(notOwned) ? notOwned.length : 0;
  // 0.2.0 自选编队: how many DIY slots the player filled
  const nDiy = diyCount(diy);
  return html`<button type="button" class=${cx('btn', `btn--${variant}`, `btn--${size}`, 'lo-entry', cls)} data-testid="loadout-open"
      onClick=${() => openLoadout(from)} title=${t('调整干员携带的技能与模组 · 干员持有')}>
    <${Img} src=${localAsset('ui/outer', 'operator_preset')} class="lo-entry__icon" fallback=${html`<${Icon} name="edit" class="btn__icon" />`} />
    <span class="btn__label">${label}</span>
    ${n ? html`<span class="lo-entry__n num" aria-label=${t('{n} 名干员已调整', { n })}>${n}</span>` : null}
    ${off ? html`<span class="lo-entry__own" aria-label=${t('{off} 名干员未持有，由替补干员上场', { off })} title=${t('{off} 名干员未持有（由替补干员上场）', { off })}>${t('替补')} <b class="num">${off}</b></span>` : null}
    ${nDiy ? html`<span class="lo-entry__own lo-entry__diy" aria-label=${t('{n} 个自选名额已选择', { n: nDiy })} title=${t('{n} 个自选名额已选择', { n: nDiy })}>${t('自选')} <b class="num">${nDiy}</b></span>` : null}
  </button>`;
}
