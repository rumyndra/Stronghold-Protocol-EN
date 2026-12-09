// 自选编队 (0.2.0 DIY; research 0.2.0 §2, the owner's decisions of 2026-10-05): four slots — 5阶 ×2, 6阶 ×2 — each filled
// with an operator: a 6★ the player owns outside the chess pool (any of its three skills, any module of its elite form but
// a 集成战略 one) or a prototype (原型干员, its skill and module locked as when it stands in). Only operators with a kit are
// listed (the server's welcome.diyKitted). In the match the operator is sold only in this player's shop, from 调度中心 level
// 5 (tier 5) / 6 (tier 6), and fights with the pick (server/match/player/diy.js). Out of match: the next match takes the
// picks. The picks live in ui/loadoutSync.js (localStorage + room.diy); the model is ui/diyModel.js.
//
// [CUSTOM 2026-11-28] (owner: "for custom squads operator picking, remove that tab entirely … when you click on the custom
// operator, transition to another card view only picker with the custom operators"; "remove the loadout leftovers") this
// file is the slot's picker alone — the 干员调配 cards for the slot's legal operators (DiyPickerView), an operator held by
// another slot greyed out with where it is — and what a draft pick fights with (diyDraftKit). The 干员调配 overlay
// (screens/loadout.js) draws the slots as cards of its deck, holds the pick being made (the DRAFT: a card's quick choice
// writes it, 确认 in the bottom row saves it, 返回 / Esc drop it) and opens the chosen card's detailed information menu.
// The 自选编队 tab, its slot cards, the picker's list and its own detail and footer are gone. Styles: css/screens/loadout.css.

import { useRef } from '../../vendor/hooks.module.js';
import { html, TierChip, Icon } from '../ui/components.js';
import { OperatorImage, Img } from '../ui/gameComponents.js';
import { subProfIconUrl, bondIconUrl } from '../ui/assetUrls.js';
import { data, localAsset } from '../data.js';
import { MODULE_NONE, PROF_NAME, skillLabel, moduleBadge, quickSkillTags, chessOptions } from '../ui/loadoutModel.js';
import { diySlotList, pickChoices, pickOptions, slotRecord, defaultPick } from '../ui/diyModel.js';
import { SkillIcon, ModuleGlyph } from './loadoutSections.js';
import { TierMark, useDeckScroll } from '../ui/deck.js';
import { OutfitCycle, LookSwap } from './loadoutDetail.js';
import { t } from '../../../shared/i18n.js';
import { foldSearch } from '../../../shared/searchFold.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/** The data the 自选 rules read (shared/diy.js): chess.json + backups.json (localized copies). */
export const diyData = () => ({ chess: data.get('chess'), backups: data.get('backups') });

const bondName = (id) => data.lookup('bonds', id)?.name || id;

// ---- the picker's cards ------------------------------------------------------------------------------------------------

/**
 * The choices of one picker row (ui/diyModel.js pickChoices) behind a memo: the tier-6 list holds ~81 operators and every
 * row draws its skills and modules, so a search keystroke must not recompose all of them. The memo belongs to the loaded
 * backups.json — a language switch or a data reload replaces that object and drops the memo with it; nothing is cached
 * while the data is absent.
 */
let choicesOf = null;
const choicesMemo = new Map();
function rowChoices(charId, slotId, D) {
  const backups = D?.backups ?? null;
  if (!backups) return pickChoices(charId, slotId, D);
  if (choicesOf !== backups) { choicesOf = backups; choicesMemo.clear(); }
  const key = `${slotId}|${charId}`;
  if (!choicesMemo.has(key)) choicesMemo.set(key, pickChoices(charId, slotId, D));
  return choicesMemo.get(key);
}

/** One skill to tap: the roster's quick choice (screens/loadout.js QuickSkill) — it writes the draft. */
function QuickSkill({ m, opt, on, elite, onPick, disabled = false }) {
  const rec = elite ? opt.elite || opt.normal : opt.normal || opt.elite;
  const tags = quickSkillTags(rec);
  const label = `${skillLabel(opt.index)} · ${rec?.name || t('未知技能')} · ${tags.sp} · ${t('初始')} ${tags.init ?? '—'} / ${t('消耗')} ${tags.cost ?? '—'} · ${t('持续')} ${tags.duration}`;
  return html`<button type="button" class=${cx('lo-q', 'lo-q--skill', on && 'is-on')} data-skill=${opt.index} aria-pressed=${on ? 'true' : 'false'}
      aria-label=${label} title=${label} disabled=${disabled} onClick=${() => onPick(opt.index)}>
    <${SkillIcon} m=${m} rec=${rec} index=${opt.index} on=${on} size="q" />
  </button>`;
}

/** One module to tap (不装备 first): the roster's quick choice (screens/loadout.js QuickModule). */
function QuickModule({ m, opt, on, onPick, disabled = false }) {
  const label = opt.id === MODULE_NONE ? t('不装备模组') : `${opt.rec?.typeName || ''} · ${opt.rec?.name || opt.id}`;
  return html`<button type="button" class=${cx('lo-q', 'lo-q--mod', on && 'is-on')} data-module=${opt.id} aria-pressed=${on ? 'true' : 'false'}
      aria-label=${label} title=${label} disabled=${disabled} onClick=${() => onPick(opt.id)}>
    <${ModuleGlyph} m=${m} rec=${opt.rec} id=${opt.id} size="q" />
    ${opt.id !== MODULE_NONE ? html`<b class="lo-q__type num" aria-hidden="true">${moduleBadge(opt.rec, opt.id)}</b>` : null}
  </button>`;
}

/** A prototype's locked skill: the quick choice's cell with no handler — there is nothing to choose (shared/diy.js). */
function LockedSkill({ m, s, level }) {
  const rec = level === 'elite' ? s.elite || s.normal : s.normal || s.elite;
  const label = `${skillLabel(s.index)} · ${rec?.name || ''} · ${t('锁定')}`;
  return html`<span class="lo-q lo-q--skill is-on" title=${label} aria-label=${label}>
    <${SkillIcon} m=${m} rec=${rec} index=${s.index} on=${true} size="q" />
  </span>`;
}

/** A prototype's locked module (「不装备」 when its 补位 row carries none). */
function LockedModule({ m, id, rec }) {
  const label = id === MODULE_NONE ? t('不装备模组') : `${rec?.typeName || ''} · ${rec?.name || id}`;
  return html`<span class="lo-q lo-q--mod is-on" title=${label} aria-label=${label}>
    <${ModuleGlyph} m=${m} rec=${rec} id=${id} size="q" />
    ${id !== MODULE_NONE ? html`<b class="lo-q__type num" aria-hidden="true">${moduleBadge(rec, id)}</b>` : null}
  </span>`;
}

/** The 不装备 option and a module record as a quick choice's option (loadout.js chessOptions' shape). */
const noneOpt = { id: MODULE_NONE, rec: null };
const moduleOpt = (x) => ({ id: x.uniEquipId, rec: x.rec });


/**
 * What a row / card shows as chosen: a prototype's locked selection, the draft's choice for the drafted operator, else
 * the operator's own default pick (what a fresh selection would start with — ui/diyModel.js defaultPick).
 */
function shownChoice(opt, ch, draft) {
  const def = ch ? { skill: ch.skills.length ? ch.skills[ch.skills.length - 1].index : null, module: ch.modules[0]?.uniEquipId ?? null } : null;
  const cur = (ch?.proto ? { skill: ch.locked?.skillIndex ?? null, module: ch.locked?.uniEquipId ?? null } : null)
    || (draft && draft.charId === opt.charId
      ? { skill: draft.skillIndex ?? def?.skill ?? null, module: draft.uniEquipId === undefined ? def?.module ?? null : draft.uniEquipId }
      : def) || { skill: null, module: null };
  return { skill: cur.skill, module: cur.module ?? MODULE_NONE };
}

const emptyCell = (i) => html`<span key=${`e${i}`} class="lo-q lo-q--empty" aria-hidden="true"></span>`;

/** The three skill places of a row / card (a prototype: its locked one alone; the missing places dashed). */
function skillCells({ m, ch, cur, elite, taken, pick }) {
  const slots = [0, 1, 2].map((i) => (ch && ch.skills[i]) || null);
  return ch && ch.proto
    // ([CUSTOM 2026-11-28] (owner: "their only skill appeared in the 3rd slot. make that the 1st slot because they should be
    // on upper slots if they don't have all three") a prototype's one skill in the first place, the empty ones under it)
    ? [...slots.filter((s) => s && s.index === cur.skill), null, null, null].slice(0, 3)
      .map((s, i) => (s ? html`<${LockedSkill} key=${s.index} m=${m} s=${s} level=${elite ? 'elite' : 'normal'} />` : emptyCell(i)))
    : slots.map((s, i) => (s ? html`<${QuickSkill} key=${s.index} m=${m} opt=${s} elite=${elite} on=${s.index === cur.skill} disabled=${taken}
        onPick=${(index) => pick({ skillIndex: index })} />` : emptyCell(i)));
}

/**
 * The three module places. [CUSTOM 2026-11-23] (owner: 不装备 only for an operator with no module; the missing places
 * dashed, as in the 干员调配 list) a prototype: its locked one.
 */
function moduleCells({ m, ch, cur, taken, pick }) {
  const mods = ch?.modules || [];
  const onPick = (id) => pick({ uniEquipId: id === MODULE_NONE ? null : id });
  const cells = ch && ch.proto
    ? [html`<${LockedModule} key="locked" m=${m} id=${cur.module} rec=${mods.find((x) => x.uniEquipId === cur.module)?.rec || null} />`]
    : mods.length
      ? mods.slice(0, 3).map((x) => html`<${QuickModule} key=${x.uniEquipId} m=${m} opt=${moduleOpt(x)} on=${cur.module === x.uniEquipId} disabled=${taken} onPick=${onPick} />`)
      : [html`<${QuickModule} key="none" m=${m} opt=${noneOpt} on=${cur.module === MODULE_NONE} disabled=${taken} onPick=${onPick} />`];
  return [...cells, ...Array(Math.max(0, 3 - cells.length)).fill(0).map((_, i) => emptyCell(i))];
}

/**
 * One operator of the picker's card view: the 干员调配 card (screens/loadout.js DeckCard — the left column with the tier,
 * the skills and the modules; the fading portrait with its branch icon and rarity; name; bonds). Unlike that view's
 * cards a press selects the operator (it is what the picker is for); a taken one is greyed and takes none.
 */
function DiyCard({ m, slot, opt, ch, takenTier, draft, selected, onSel, onQuick, custom = false, slotId = null, onSwitch = null, onRemove = null }) {
  const u = opt.unit;
  const name = u?.name || opt.charId;
  const taken = takenTier != null;
  const note = taken ? t('已在{tier}阶自选中', { tier: takenTier }) : null;
  const cur = shownChoice(opt, ch, draft);
  const pick = (patch) => onQuick(opt.charId, patch);
  const rarity = u?.rarity;
  return html`<div role="listitem" data-char=${opt.charId} data-diy-slot=${slotId || undefined} data-diy-tier=${slotId ? slot.tier : undefined}
      class=${cx('lo-op', `lo-op--t${slot.tier}`, 'is-quick', 'diy-card', custom && 'diy-card--slot', selected && 'is-sel', taken && 'is-taken')}>
    <div class=${cx('lo-op__card', !taken && 'is-press')} title=${note || undefined} onClick=${(e) => { if (!taken && !e.target.closest?.('button, .lo-op__rail')) onSel(opt.charId); }}>
      <div class="lo-op__rail">
        <span class="lo-op__tierslot"><${TierChip} tier=${slot.tier} size="sm" class="lo-op__tier" /></span>
        <div class="lo-op__qs lo-quick" role="group" aria-label=${t('选择技能')}>${skillCells({ m, ch, cur, elite: true, taken, pick })}</div>
        <div class="lo-op__qs lo-op__qs--mod lo-quick" role="group" aria-label=${t('选择模组')} title=${t('模组仅在精锐形态生效')}>${moduleCells({ m, ch, cur, taken, pick })}</div>
      </div>
      <button type="button" class="lo-op__pick" aria-pressed=${selected ? 'true' : 'false'} disabled=${taken} title=${note || name} onClick=${() => onSel(opt.charId)}>
        <span class="lo-op__art">
          <${LookSwap} charId=${opt.charId}>
            <${OperatorImage} m=${m} chess=${u} portrait avatarFallback fallback=${html`<span class="lo-op__glyph">${[...name][0]}</span>`} />
          <//>
        </span>
        <${Img} src=${subProfIconUrl(m, u)} class="lo-op__sub" />
        ${rarity >= 1 && rarity <= 6 ? html`<${Img} src=${localAsset('ui/rarity', `rarity_left_${rarity - 1}`) || localAsset('ui/outer', `rarity_${rarity - 1}`)} class="lo-op__stars"
          alt=${`${rarity}★`} fallback=${html`<span class="lo-op__stars lo-op__stars--text num">${'★'.repeat(rarity)}</span>`} />` : null}
        ${/* [CUSTOM 2026-11-28] (owner: "have the chosen card again for details blurb … appear over the card itself, with like
             a faded effect … kinda see through ish") the chosen card says what a second press does, in a see-through band */ null}
        ${selected ? html`<span class="diy-card__hint" data-testid="diy-hint">${t('再次点击查看详细信息')}</span>` : null}
        ${/* [CUSTOM 2026-11-28] (owner: "when an operator is selected, that card should look like the other cards, but with a
             custom overlayed on the bottom of their art, the part where it fades out") a filled 自选 slot in the deck */ null}
        ${custom ? html`<span class="diy-card__custom">${t('自选')}</span>` : null}
      </button>
      ${/* ([CUSTOM 2026-11-28] as the 干员调配 cards: the outfit switch at the picture's top right) */ null}
      ${taken ? null : html`<${OutfitCycle} charId=${opt.charId} />`}
      ${/* [CUSTOM 2026-11-28] (owner: "add a 'switch' and 'x' button for switching and removing on the card. the swithc
           button make the icon two arrows, one up one down") a filled 自选 slot: under the outfit switch */ null}
      ${custom && onSwitch ? html`<button type="button" class="diy-card__act diy-card__act--switch" data-testid="diy-switch" aria-label=${t('更换干员')} title=${t('更换干员')}
        onClick=${onSwitch}><${Icon} name="updown" /></button>` : null}
      ${custom && onRemove ? html`<button type="button" class="diy-card__act diy-card__act--remove" data-testid="diy-remove" aria-label=${t('移除干员')} title=${t('移除干员')}
        onClick=${onRemove}><${Icon} name="close" /></button>` : null}
      <span class="lo-op__meta"><span class="lo-op__name">${name}</span></span>
      <span class="lo-op__bonds">${(opt.bonds || []).map((b) => html`<span key=${b} class="lo-op__bond" title=${bondName(b)}>
        <${Img} src=${bondIconUrl(m, b)} fallback=${html`<i class="lo-bond__dot"></i>`} /></span>`)}</span>
    </div>
  </div>`;
}

/**
 * [CUSTOM 2026-11-28] A filled 自选 slot among the 干员调配 cards (screens/loadout.js DiyDeckCards): its operator drawn as
 * the other cards are — the left column with the pick's skill and module, the fading picture, name, bonds, the outfit
 * switch — with 「自选」 over the picture's faded foot. Its quick choices change the saved pick at once (`onEdit`; a
 * prototype's are locked). (owner: "when the operator is already picked for custom slot, clicking it brings you to
 * operator details like normal slots. add a 'switch' and 'x' button") a press on the picture or the name opens its
 * detailed information menu (`onDetail`); the two-arrow button opens the slot's picker (`onOpen`), ✕ empties the slot.
 * @param {{ m: any, slot: any, pick: any, picks: Record<string, any>, kitted: string[]|null, onOpen: (slotId: string) => void, onEdit: (slotId: string, pick: any) => void, onDetail?: (slotId: string) => void }} props
 */
export function DiySlotCard({ m, slot, pick, picks, kitted, onOpen, onEdit, onDetail = onOpen }) {
  const D = diyData();
  const opt = pickOptions(slot.slotId, picks, D, kitted).find((o) => o.charId === pick.charId)
    || { charId: pick.charId, unit: D.backups?.units?.[pick.charId] || null, bonds: slotRecord(slot.slotId, pick, D)?.bonds || [] };
  const ch = rowChoices(pick.charId, slot.slotId, D);
  return html`<${DiyCard} m=${m} slot=${slot} opt=${{ ...opt, taken: null }} ch=${ch} takenTier=${null} draft=${pick} selected=${false} custom=${true}
    slotId=${slot.slotId} onSel=${() => onDetail(slot.slotId)} onSwitch=${() => onOpen(slot.slotId)} onRemove=${() => onEdit(slot.slotId, null)} onQuick=${(charId, patch) => { if (!ch?.proto) onEdit(slot.slotId, { ...pick, ...patch }); }} />`;
}

/** The picker's card view: one tier group (the slot's) scrolling sideways, as the 干员调配 deck (ui/deck.js). */
function DiyDeck({ m, slot, list, children }) {
  const deckRef = useRef(null);
  const deckProps = useDeckScroll(deckRef, list.length > 0);
  if (!list.length) return html`<div class="lo-deck lo-deck--empty" ref=${deckRef}>${children}</div>`;
  return html`<div class="lo-deck is-quick diy-pick__deck" ref=${deckRef} ...${deckProps} role="list" aria-label=${t('可选干员')}>
    <section class=${cx('lo-tgroup', `lo-tgroup--t${slot.tier}`)} data-tier=${slot.tier}>
      <${TierMark} m=${m} tier=${slot.tier} count=${list.length} />
      <div class="lo-tgrid">${children}</div>
    </section>
  </div>`;
}

/**
 * Whether a picker option passes the bottom row's filters (screens/loadout.js LoadoutFoot): 职业, 盟约 and the search —
 * the 阶级 list there is the slot's tier alone, which every option already is.
 */
export function diyOptionMatches(o, filters = {}) {
  // ([CUSTOM 2026-12-05] both sides folded: 'aegir' finds Ægir — shared/searchFold.js)
  const q = foldSearch(String(filters.query || '').trim());
  return (!filters.prof || o.unit?.profession === filters.prof)
    && (!filters.bond || (o.bonds || []).includes(filters.bond))
    && (!q || [o.unit?.name, o.unit?.appellation, o.unit?.subProfessionName, t(PROF_NAME[o.unit?.profession] || ''), ...(o.bonds || []).map(bondName)]
      .some((x) => typeof x === 'string' && foldSearch(x).includes(q)));
}

/**
 * [CUSTOM 2026-11-28] What a draft pick fights with, as the picker's detail and the overlay's detailed information menu
 * (screens/loadout.js) both show it: its records (`base`, `golden` — ui/diyModel.js slotRecord), the skill and module in
 * use (`skillOn`, `modOn`: a prototype's locked selection, else the draft's or the default), the loadout entry and record
 * lookup the 数值 preview reads, and the skill / module lists to choose from. `ch` null without a draft.
 */
export function diyDraftKit(slot, draft, D = diyData()) {
  const ch = draft ? rowChoices(draft.charId, slot.slotId, D) : null;
  const lk = ch?.locked || null;
  const def = ch ? { skill: ch.skills.length ? ch.skills[ch.skills.length - 1].index : null, module: ch.modules[0]?.uniEquipId ?? null } : null;
  const skillOn = !ch ? null : ch.proto ? lk?.skillIndex ?? null : draft.skillIndex ?? def?.skill ?? null;
  const modOn = !ch ? null : ch.proto ? lk?.uniEquipId ?? null : draft.uniEquipId === undefined ? def?.module ?? null : draft.uniEquipId;
  const unit = draft ? D.backups?.units?.[draft.charId] : null;
  const base = draft ? slotRecord(slot.slotId, draft, D) : null;
  const golden = draft ? slotRecord(slot.slotId, draft, D, { elite: true }) : null;
  const previewEntries = base ? { [base.baseId || base.chessId]: { skill: skillOn, module: modOn || 'none' } } : {};
  const previewChess = (id) => id === golden?.chessId ? golden : base;
  // the 默认 badge is suppressed: on a slot record `isDefault` marks the CURRENT pick (shared/standIn.js composeUnitRecord),
  // not the operator's official default; the module list itself is the DIY one (ui/diyModel.js), 不装备 first
  const skillOptions = !ch ? []
    : (ch.proto ? ch.skills.filter((x) => x.index === skillOn) : base ? chessOptions(base, golden).skillOptions : []).map((x) => ({ ...x, isDefault: false }));
  const moduleOptions = !ch ? []
    : ch.proto ? [{ id: lk?.uniEquipId ?? MODULE_NONE, rec: ch.modules.find((x) => x.uniEquipId === lk?.uniEquipId)?.rec ?? null }]
      : [noneOpt, ...ch.modules.map(moduleOpt)];
  return { ch, skillOn, modOn, unit, base, golden, previewEntries, previewChess, skillOptions, moduleOptions,
    // (what 确认 saves: a prototype by its id alone, an owned pick with its skill and module)
    pick: !ch ? null : ch.proto ? { charId: draft.charId } : draft };
}

/**
 * The slot picker (no hooks: the tests draw it): the legal operators of the slot's tier (prototypes first, then the owned
 * 6★) as cards, filtered by the overlay's bottom row (`filters`: 职业 / 盟约 / search). `draft`: the pick being made (null =
 * none chosen yet) and its setter. A press on a card chooses its operator — keeping the draft's edits when it is already
 * the chosen one's — and a second press on the chosen card calls `onDetail` (its detailed information menu).
 * @param {{ m: any, slot: any, picks: Record<string, any>, kitted: string[]|null, filters?: { prof?: string|null, bond?: string|null, query?: string },
 *   draft: any, onDraft: (pick: any) => void, onDetail?: ((charId: string) => void)|null }} props
 */
export function DiyPickerView({ m, slot, picks, kitted, filters = {}, draft, onDraft: setDraft, onDetail = null }) {
  const D = diyData();
  const cur = picks[slot.slotId] || null;
  const options = pickOptions(slot.slotId, picks, D, kitted);
  const tiers = new Map(diySlotList(D).map((s) => [s.slotId, s.tier]));
  const list = options.filter((o) => diyOptionMatches(o, filters));
  const ch = draft ? rowChoices(draft.charId, slot.slotId, D) : null;
  const sel = (charId) => {
    if (draft?.charId !== charId) {
      setDraft(cur && cur.charId === charId ? { ...cur } : defaultPick(charId, slot.slotId, D));
      return;
    }
    onDetail?.(charId);
  };
  // a card's quick choice: it writes the DRAFT (确认 saves it, 返回 drops it) — starting from the saved pick when the
  // operator is the slot's own, else from what selecting it would give it (ui/diyModel.js defaultPick)
  const quick = (charId, patch) => {
    const from = draft && draft.charId === charId ? draft
      : cur && cur.charId === charId ? { ...cur } : defaultPick(charId, slot.slotId, D);
    setDraft({ ...from, ...patch });
  };
  const label = t('{tier}阶 自选', { tier: slot.tier });
  const itemProps = (o) => ({ key: o.charId, m, slot, opt: o, ch: o.charId === draft?.charId ? ch : rowChoices(o.charId, slot.slotId, D),
    takenTier: o.taken ? tiers.get(o.taken) ?? slot.tier : null, draft, selected: draft?.charId === o.charId, onSel: sel, onQuick: quick });
  const empty = kitted == null ? html`<p class="lo-empty t-dim">${t('连接服务器后才能选择自选干员')}</p>`
    : !list.length ? html`<p class="lo-empty t-dim">${t('没有符合条件的干员')}</p>` : null;
  return html`<section class="diy-pick diy-pick--deck" role="dialog" aria-label=${t('{slot}：选择干员', { slot: label })} data-testid="diy-picker" data-slot=${slot.slotId}>
    <${DiyDeck} m=${m} slot=${slot} list=${empty ? [] : list}>${empty || list.map((o) => html`<${DiyCard} ...${itemProps(o)} />`)}<//>
  </section>`;
}
