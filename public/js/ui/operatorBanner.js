// ui/operatorBanner.js — the operator card as the game's side banner (UICharacterInfoPanel with the act2autochess
// subpanels of ui/autochess/[uc]autochessbattle.ab: act2autochess_character_info_subpanel_status / _tabgroup).
//
// [CUSTOM] (owner's requests 2026-11-08 / 2026-11-09: "i want it to look almost the same as this image … find the game's
// banner and implement. don't show our stand-in banner afterwards") Every box sits where the prefab puts it: the
// coordinates below are the prefab's, in its 1920 × 1080 canvas units (1 unit = 0.01rem here, the HUD's rem being
// 1/19.2 of the width), measured from the status subpanel's origin (the left edge, 183 units above the screen's middle;
// CSS y grows downwards). The sprites are the client's own (tools/local-extract → local groups ui/battlecommon and
// ui/battle; their 9-slice borders are the sprites' m_Border, written here).
//
//   <BannerStatus …>   class icon, name, tier | elite LV, ATK DEF RES Block Cost, Attack Range, alliance boxes, HP
//   <BannerTabs …>     the tab row (AUTOCHESS_EQUIP, SKILL, SUBPROFESSION_TRAIT, TALENT) and the detail panel
//   <BannerAbility …>  a 特质 as the game's ability group (type chip + text on the teal plate)
//   <BannerTrait …>    the 特性 pane (sub-class icon on its back, sub-class name, trait text)

import { html, TierChip, EliteMark } from './components.js';   // EliteMark: an elite (进阶) item's corner tab ([CUSTOM 2026-11-26])

const cx = (...p) => p.flat().filter(Boolean).join(' ');
import { Img, RichText, BondGlyph } from './gameComponents.js';
import { localAsset } from '../data.js';
import { t } from '../../../shared/i18n.js';

const BC = 'ui/battlecommon';
const AB = 'ui/battle';

/** The prefab's boxes (status subpanel: act2autochess_character_info_subpanel_status). */
export const STATUS_LAYOUT = Object.freeze({
  origin: 183,                                   // the subpanel's origin: units above the screen's middle
  // [CUSTOM 2026-11-26] (owner: "the hp indicator is being blocked by the tabs below it, move everything above that a smidge
  // so it isn't blocked") the status part 8 units higher than the game's origin: the HP ticker box (its bottom 183 units
  // down) cleared the tabs' back (181.75)
  lift: 8,
  prof: { l: 15, t: -211.5, w: 128, h: 128 },    // image_profession (128², centre (79, 147.5))
  name: { l: 26.6, t: -85.9, h: 48.3, fs: 33 },  // group_char_header/text_name_cn
  tier: { l: 5.5, t: -33.7, w: 43, h: 46 },      // chess_lvl_group/icon_elite (the chess tier)
  lvl: { l: 76.5, t: -32.7, w: 50, h: 43 },      // lvl_group/icon_elite (the elite icon), LV prefix +52.5, level +90 (fs 54)
  stats: { l: 72, rows: [24.4, 49.5, 72.8, 97, 121.2], fs: 21 }, // text_atk / def / magic_resistance / block / cost
  range: { l: 166.8, t: 18, w: 135.9, h: 105 },  // panel_atk_range
  camps: { l: 309, t: 18, w: 112, h: 105 },      // panel_camp_tag (one camp_tag_group per alliance)
  // [CUSTOM] (owner's report 2026-11-10 "the blue bar needs to be lower too, it's too close to cost") the bar, the tab row
  // and the panel sit lower than the prefab's 129 / 165 / 223
  hp: { l: 0, t: 139, w: 555, h: 22 },           // slider_hp
  // slider_hp/…/image_thumb: its centre 69.5 right of the fill's end (handle_area 277.5 + image_thumb −208) and 4.7 below the
  // bar's centre, so its left edge sits 7.5 left of the fill's end and its top 12.3 above the bar's top; text_hp centred at
  // (80, 32.6) from its top-left corner, text_hp_prefix 97.4 left of its centre and 5 lower
  // [CUSTOM] (owner's report 2026-11-10 "the blue HP ticker box should be located lower, so that the tip of the little
  // triangle is on the top of the blue HP bar") the sprite's tip (6, 5) on the fill's end at the top of its blue rows (6);
  // "HP" smaller (fs 16) and under the bar, left of the box at full HP
  thumb: { w: 154, h: 56, dx: -6, dy: 1, num: { x: 80, y: 32.6, w: 150, h: 31.4 }, prefix: { x: 520, y: 34, w: 50.8, h: 27, fs: 16 } },
  // [CUSTOM] (owner's request 2026-11-25: "pull the game install's card layout", from the official card in a recorded match)
  // act2autochess_character_info_subpanel_tabgroup: each tab_button_* is 65 tall, its back (bg / highlight: stretched,
  // 29.25 off the top) only its lower 35.75 and its Text (fs 24, style Normal) the lower 33 — the row the player sees is
  // that back. Measured on the recording (1.2 px per unit, the PC client's UI scale 0.9): the back's top 181.75 units
  // below the origin, each tab 162.5 wide (the layout group sizes them at run time; the prefab's preferred 245 is not
  // what it shows), the detail panel straight under it
  tabs: { t: 181.75, h: 35.75, tab: 162.5 },
  panel: { t: 217.5, w: 803.4 },                 // detailedPanels
});

/** 9-slice borders (left, top, right, bottom) of the sliced sprites (their m_Border). */
export const SLICES = Object.freeze({
  image_round_corner_bkg: [6, 6, 6, 6],
  text_back_alpha_80: [2, 0, 233, 0],
  acbattle_img_bond_title: [16, 16, 16, 16],
  sub_profession_icon_back: [1, 1, 1, 1],
});

const u = (n) => `calc(var(--ob-u) * ${n})`;
const box = (b) => `left:${u(b.l)};top:${u(b.t)};${b.w != null ? `width:${u(b.w)};` : ''}${b.h != null ? `height:${u(b.h)};` : ''}`;

/** `background` of a sprite (null without the extracted file). */
function spriteBg(group, name) {
  const url = localAsset(group, name);
  return url ? `background-image:url("${url}");` : '';
}

/** A 9-slice sprite as a border-image (stretched centre). */
export function sliced(group, name) {
  const url = localAsset(group, name);
  const b = SLICES[name];
  if (!url || !b) return '';
  const [l, tp, r, bt] = b;
  return `border-style:solid;border-width:${u(tp)} ${u(r)} ${u(bt)} ${u(l)};border-image:url("${url}") ${tp} ${r} ${bt} ${l} fill stretch;`;
}

/** Class icon of the box (icon_profession_<class>_lighten). */
export function profBoxUrl(profession) {
  const p = typeof profession === 'string' ? profession.toLowerCase() : '';
  return p ? localAsset(BC, `icon_profession_${p}_lighten`) : null;
}

/** Elite icon (icon_evolve_<phase>). */
export function eliteIconUrl(phase) {
  const n = Number.isInteger(phase) && phase >= 0 && phase <= 3 ? phase : 0;
  return localAsset(BC, `icon_evolve_${n}`);
}

/**
 * The status part. `stats` = { atk, def, res, block, cost } of liveStat-like { v, tone }; `hp` = { hp, max } or null;
 * `camps` = [{ id, name, off, active }]; `rangeNode` the attack range grid.
 */
export function BannerStatus({ profession, name, tag = null, tier, golden, phase, level, stats, rangeNode, camps = [], onBond = null, hp, elite = true }) {
  const L = STATUS_LAYOUT;
  const prof = profBoxUrl(profession);
  const ev = elite ? eliteIconUrl(phase) : null;   // (an item's trap card: the elite icon left empty, as the game's)
  const rows = [['ATK', stats.atk, 'is-dim'], ['DEF', stats.def, 'is-dim'], ['RES', stats.res, 'is-dim'], ['Block', stats.block, ''], ['Cost', stats.cost, '']];
  const frac = hp && hp.max > 0 ? Math.max(0, Math.min(1, hp.hp / hp.max)) : 1;
  const thumbL = Math.max(0, Math.min(L.hp.w, L.hp.w * frac));
  return html`<div key="head" class="ob-status" style=${`top:calc(50% - ${u(L.origin + L.lift)})`}>
    <span class="ob-prof" style=${box(L.prof)}>${prof ? html`<img src=${prof} alt="" />` : null}</span>
    <div class="ob-name" style=${`left:${u(L.name.l)};top:${u(L.name.t)};height:${u(L.name.h)};font-size:${u(L.name.fs)}`}>
      <span class="ob-name__t">${name}</span>${tag}
    </div>
    ${tier != null ? html`<span class="ob-tier" style=${box(L.tier)}><${TierChip} tier=${tier} golden=${golden} size="lg" /></span>
    <i class="ob-split" style=${`left:${u(62)};top:${u(-27.7)};width:${u(3)};height:${u(34)}`}></i>` : null}
    <span class="ob-elite" style=${box(L.lvl)}>${ev ? html`<img src=${ev} alt="" />` : null}</span>
    <span class="ob-lv" style=${`left:${u(L.lvl.l + 52.5)};top:${u(-30)};font-size:${u(15)}`}>LV</span>
    <b class="ob-level num" style=${`left:${u(L.lvl.l + 70)};top:${u(-44)};font-size:${u(54)}`}>${level}</b>
    <dl class="ob-stats" style=${`left:0;top:0;font-size:${u(L.stats.fs)}`}>
      ${rows.map(([k, s, cls], i) => html`<div key=${k} class=${cx('ob-stat', cls, s?.tone && `is-${s.tone}`)} style=${`top:${u(L.stats.rows[i] - 15.7)};height:${u(31.4)}`}>
        <dt style=${`width:${u(L.stats.l - 4)}`}>${k}</dt><dd class="num" title=${s?.title}>${s?.v ?? '—'}</dd></div>`)}
    </dl>
    <div class="ob-range" style=${box(L.range)}>
      <div class="ob-range__grid">${rangeNode}</div>
      <span class="ob-range__k" style=${`font-size:${u(21)}`}>Attack Range</span>
    </div>
    ${camps.length ? html`<div class="ob-camps" style=${`left:${u(L.camps.l)};top:${u(L.camps.t)};height:${u(L.camps.h)}`}>
      ${camps.map((cp) => html`<button key=${cp.id} type="button" class=${cx('ob-camp', cp.off && 'is-off', cp.active && 'is-on')} style=${`width:${u(L.camps.w)}`}
          data-bond=${cp.id} title=${cp.title || cp.name} onClick=${onBond ? () => onBond(cp.id) : null}>
        <span class="ob-camp__icon" style=${`width:${u(63)};height:${u(63)}`}><${BondGlyph} bondId=${cp.id} /></span>
        <span class="ob-camp__k" style=${`font-size:${u(20)}`}>${cp.name}</span>
      </button>`)}
    </div>` : null}
    ${hp ? html`<div class="ob-hp" style=${box(L.hp) + spriteBg(BC, 'slider_hp_back')}>
      <i class="ob-hp__fill" style=${`width:${(frac * 100).toFixed(2)}%;` + spriteBg(BC, 'slider_hp_fill')}></i>
      ${/* [CUSTOM] (owner's report 2026-11-09) "HP" stays put under the bar — where the game draws it at full HP — instead of
          riding along with the number box */ ''}
      <span class="ob-hp__k" style=${`left:${u(L.thumb.prefix.x - L.thumb.prefix.w / 2)};top:${u(L.thumb.prefix.y - L.thumb.prefix.h / 2)};width:${u(L.thumb.prefix.w)};height:${u(L.thumb.prefix.h)};font-size:${u(L.thumb.prefix.fs)}`}>HP</span>
      <span class="ob-hp__thumb" style=${`left:${u(thumbL + L.thumb.dx)};top:${u(L.thumb.dy)};width:${u(L.thumb.w)};height:${u(L.thumb.h)};` + spriteBg(BC, 'sprite_hp_thumb')}>
        <b class="ob-hp__num num" style=${`left:${u(L.thumb.num.x - L.thumb.num.w / 2)};top:${u(L.thumb.num.y - L.thumb.num.h / 2)};width:${u(L.thumb.num.w)};height:${u(L.thumb.num.h)};font-size:${u(22)}`}>${Math.round(hp.hp)}/${Math.round(hp.max)}</b>
      </span>
    </div>` : null}
  </div>`;
}

/** An item's status part: its icon in the class box's place, its name and tier where an operator's go. */
export function BannerItemHead({ icon, name, tier, golden = false, tag = null }) {
  const L = STATUS_LAYOUT;
  return html`<div key="head" class="ob-status ob-status--item" style=${`top:calc(50% - ${u(L.origin + L.lift)})`}>
    <span class="ob-prof ob-prof--item" style=${box(L.prof)}>${icon ? html`<img src=${icon} alt="" />` : null}${golden ? html`<${EliteMark} />` : null}</span>
    <div class="ob-name" style=${`left:${u(L.name.l)};top:${u(L.name.t)};height:${u(L.name.h)};font-size:${u(L.name.fs)}`}>
      <span class="ob-name__t">${name}</span>${tag}
    </div>
    <span class="ob-tier" style=${box(L.tier)}><${TierChip} tier=${tier} size="lg" /></span>
  </div>`;
}

/** The tab row and the detail panel (the game's tab buttons, black_back / light_black_over_black_back). */
export function BannerTabs({ tabs, cur, onTab, actions = null }) {
  const L = STATUS_LAYOUT;
  const w = L.tabs.tab;
  return html`
    <div key="tabs" class="ob-tabs" role="tablist" aria-label=${t('详情')} style=${`top:calc(50% - ${u(L.origin - L.tabs.t)});height:${u(L.tabs.h)};width:${u(w * Math.max(1, tabs.length))}`}>
      ${tabs.map((tb) => html`<button key=${tb.id} type="button" role="tab" class=${cx('dtab', 'ob-tab', tb.id === cur && 'is-on')}
          aria-selected=${tb.id === cur ? 'true' : 'false'} data-tab=${tb.id} onClick=${() => onTab(tb.id)}
          style=${`width:${u(w)};font-size:${u(24)}`}>
        <i class="ob-tab__bg" style=${spriteBg(BC, 'black_back')}></i>
        ${tb.id === cur ? null : html`<i class="ob-tab__hl" style=${spriteBg(BC, 'light_black_over_black_back')}></i>`}
        <span class="dtab__k">${t(tb.label)}</span>
      </button>`)}
    </div>
    <div key="panes" class="dtabpanes ob-panel" style=${`top:calc(50% - ${u(L.origin - L.panel.t)});width:${u(L.panel.w)}`}>
      ${tabs.map((tb) => html`<div key=${tb.id} class="dtabpane ob-pane" role="tabpanel" data-pane=${tb.id} hidden=${tb.id !== cur}>${tb.blocks}</div>`)}
      ${actions}
    </div>`;
}

/** A 特质 as the game's ability group: the type chip (acbattle_img_bond_title) and the text on the teal plate. */
export function BannerAbility({ garrison, typeIcon }) {
  const plate = localAsset(AB, 'acbattle_img_bg_bond_desc');
  return html`<section class="ob-ability" aria-label=${t('特质')} data-garrison=${garrison.garrisonId || ''}
      style=${plate ? `background-image:url("${plate}")` : ''}>
    <span class="ob-ability__chip" style=${`height:${u(35)};font-size:${u(24)};` + sliced(AB, 'acbattle_img_bond_title')}>
      ${typeIcon ? html`<${Img} src=${typeIcon} class="ob-ability__icon" />` : null}
      <span>${garrison.eventTypeDesc || t('特质')}</span>
    </span>
    <${RichText} as="p" text=${garrison.descRaw || garrison.desc} class="ob-ability__text" />
  </section>`;
}

/** The 特性 pane: the sub-class icon on its back, the sub-class name, then the trait text. */
export function BannerTrait({ subIcon, subName, text }) {
  return html`<section class="ob-trait">
    <div class="ob-trait__head">
      <span class="ob-trait__icon" style=${`width:${u(99)};height:${u(99)};` + sliced(BC, 'sub_profession_icon_back')}>${subIcon ? html`<${Img} src=${subIcon} />` : null}</span>
      <b class="ob-trait__name" style=${`font-size:${u(24)}`}>${subName}</b>
    </div>
    <p class="ob-trait__text">${text}</p>
  </section>`;
}

/** Whether the banner's sprites are installed (the class icon box is the probe). */
export const bannerSprites = () => !!localAsset(BC, 'slider_hp_back');

