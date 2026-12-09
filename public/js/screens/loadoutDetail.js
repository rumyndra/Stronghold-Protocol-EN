// 干员调配 — the detailed information menu ([CUSTOM 2026-11-28], the owner's design: "the old list menu will now become
// detailed information menu … will show up when the card in cards view is clicked on … use the entire screen estate.
// remove the skin section and use the majority of the screen estate for the full art of the outfit, with l2d if there is
// one. the information will be like maybe 30% … the art on left side right for information. the art can be clicked on
// which swaps the detailed info for a outfit drawer, that has a smaller version of the full art, stacked vertically …
// a little text at the bottom of each for the outfit's name. clicking on those art will switch outfit"; "a little
// animation for smooth menu interaction where makes sense").
//
// A layer over the whole 干员调配 overlay (screens/loadout.js mounts it above the cards, which stay as they were under
// it): the stage at the left — the full-size picture of the look in use (ui/assetUrls.js chessArtUrl: the worn outfit's,
// else the operator's own, its 精英二 picture while the panel shows 精锐), its animated illustration over it when it has
// one and they play (ui/dynArt.js) — and at the right the operator's information (what the list view's detail held:
// name, class, bonds, the numbers with the one 普通 / 精锐 switch, 特性 / 天赋, 特质, the skills, the elite's modules) or,
// after a press on the stage, the outfit drawer (the operator's looks as smaller full pictures, one under another, each
// with its name; a press wears it). Esc / 返回 step back (drawer → information → the cards); ← / → go to the previous /
// next operator of the filtered roster.
// Styles: css/screens/loadout.css (.lo-od*, .lo-ofit*). [ASSUMED] the sizes, timings and easing (no official screen).

import { useEffect, useLayoutEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html, Icon, Button, TierChip } from '../ui/components.js';
import { Img } from '../ui/gameComponents.js';
import { profGlyphUrl, subProfIconUrl, bondIconUrl, chessArtUrl, chessDynArt, chessArtLayout } from '../ui/assetUrls.js';
import { GarrisonBlock } from '../ui/detailPanel.js';
import { DynArt, bootLiveArt, warmLiveArt } from '../ui/dynArt.js';
import { data, useData } from '../data.js';
import { useStore } from '../store.js';
import { PROF_NAME, chessOptions, effectiveChoice } from '../ui/loadoutModel.js';
import { skinsStore, availableSkins, chosenSkin, hasAnySkinChoices, setSkin, clearSkin, SKINS_KEY } from '../ui/skins.js';
import { SkinAudio } from '../ui/skinPicker.js';
import { cultivationView } from './cultivation.js';
import { SkillSection, ModuleSection } from './loadoutSections.js';
import { LoadoutStats } from '../ui/loadoutStats.js';
import { audio } from '../audio.js';
import { t } from '../../../shared/i18n.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/** How long the layer takes to leave (css .lo-od.is-leaving). */
export const DETAIL_LEAVE_MS = 180;

/** The same attribute records and rich-text renderer as the in-match card, including literal trigger markers. */
export function LoadoutGarrisons({ chess, m }) {
  const records = (chess?.garrisonIds || []).map((id) => data.lookup('garrisons', id)).filter(Boolean);
  return records.length ? html`<section class="lo-garrisons" data-variant=${chess.isGolden ? 'elite' : 'normal'}>
    ${records.map((garrison) => html`<${GarrisonBlock} key=${garrison.garrisonId} garrison=${garrison} m=${m} />`)}
  </section>` : null;
}

/** The name of a chess's 补位 stand-in (data/backups.json), or null. */
const standInName = (chess) => data.get('backups')?.units?.[chess?.backup?.charId]?.name ?? null;

/**
 * An operator's looks, the drawer's rows: its own first, then its wearable outfits (ui/skins.js availableSkins). Empty
 * when no operator of the manifest has an outfit (the picker's global rule, docs/SKINS.md: no cosmetic layer, no drawer).
 * @param {string|null} charId
 */
export function outfitRows(charId) {
  if (!charId || !hasAnySkinChoices()) return [];
  return availableSkins(charId).filter((x) => x.own || x.playable);
}

/**
 * The look after `chosen` in an operator's looks, around from the last to its own: the id to wear, '' for its own.
 * Null when it has one look only (nothing to switch to).
 * @param {{ id: string, own?: boolean }[]} rows @param {string|null} chosen
 */
export function nextOutfit(rows, chosen) {
  if (!Array.isArray(rows) || rows.length < 2) return null;
  const at = Math.max(0, rows.findIndex((r) => (r.own ? !chosen : r.id === chosen)));
  const next = rows[(at + 1) % rows.length];
  return next.own ? '' : next.id;
}

/** Wear a look: an outfit id, or '' / null for the operator's own. */
export function wearOutfit(charId, id) {
  if (id) setSkin(charId, id); else clearSkin(charId);
}

/**
 * The information column (hook-free: the tests draw it): what the list view's detail held, in one column.
 * `level`: the panel's 普通 / 精锐 preview (the numbers, the 特质, the skills' details — display only).
 */
export function DetailInfo({ m, chess, golden, entries, ops = {}, onChange, onReset, locked = false, level = 'normal', onLevel, notOwned = false, kit = null }) {
  // `kit` (a 自选 pick being chosen — screens/diy.js diyDraftKit): its own skill / module lists and the ones in use, its
  // record lookup; `kit.fixed`: a prototype, whose skill and module are its locked selection. No 已调整 / 恢复默认 there.
  const opt = kit ? { skillOptions: kit.skillOptions, moduleOptions: kit.moduleOptions } : chessOptions(chess, golden);
  const choice = kit ? { skill: kit.skill, module: kit.module, changed: false } : effectiveChoice(entries, chess, golden);
  const cv = kit ? { changed: false, potentialOn: false } : cultivationView(chess.charId, ops);
  const changed = choice.changed || cv.changed;
  const getChess = kit?.getChess;
  const stats = (part) => (getChess
    ? html`<${LoadoutStats} base=${chess} golden=${golden} entries=${entries} level=${level} onLevel=${onLevel} getChess=${getChess} part=${part} />`
    : html`<${LoadoutStats} base=${chess} golden=${golden} entries=${entries} ops=${ops} level=${level} onLevel=${onLevel} part=${part} />`);
  return html`<div class="lo-od__info" data-testid="loadout-detail-info">
    <header class="lo-od__head">
      <div class="lo-dhead__chips"><${TierChip} tier=${chess.tier} size="md" />
        ${kit ? null : changed ? html`<span class="lo-badge lo-badge--changed">${t('已调整')}</span>` : html`<span class="lo-badge lo-badge--plain">${t('默认配置')}</span>`}
        ${kit ? null : html`<${Button} variant="ghost" size="sm" icon="refresh" class="lo-dhead__reset lo-od__reset" disabled=${!changed} onClick=${onReset}>${t('恢复默认')}<//>`}
      </div>
      <h2 class="lo-dhead__name">${chess.name}</h2>
      <span class="lo-dhead__class">
        <${Img} src=${profGlyphUrl(m, chess.profession)} class="lo-dhead__prof lo-profglyph" />${t(PROF_NAME[chess.profession] || '')}
        <i class="lo-sep"></i><${Img} src=${subProfIconUrl(m, chess)} class="lo-dhead__prof" />${chess.subProfessionName || ''}
      </span>
      <span class="lo-dhead__bonds">${(chess.bonds || []).map((b) => html`<span key=${b} class="lo-bond">
        <${Img} src=${bondIconUrl(m, b)} class="lo-bond__icon" fallback=${html`<i class="lo-bond__dot"></i>`} />${data.lookup('bonds', b)?.name || b}</span>`)}</span>
    </header>
    <div class="lo-od__stats">${stats('numbers')}</div>
    ${stats('kit')}
    <${LoadoutGarrisons} chess=${level === 'elite' && golden ? golden : chess} m=${m} />
    <div class="lo-dgrid is-single">
      <${SkillSection} m=${m} chess=${chess} golden=${golden} skillOptions=${opt.skillOptions} skill=${choice.skill} level=${level}
        onLevel=${onLevel} onPick=${(i) => onChange({ skill: i })} toggle=${false} locked=${!!kit?.fixed} />
      <${ModuleSection} m=${m} golden=${golden} moduleOptions=${opt.moduleOptions} module=${choice.module}
        onPick=${(id) => onChange({ module: id })} potential=${cv.potentialOn ? cv.potential : null} locked=${!!kit?.fixed} />
    </div>
    ${kit?.fixed ? html`<p class="lo-locknote"><${Icon} name="info" />${t('原型干员的技能与补位时一致，不可更改')}</p>` : null}
    ${notOwned ? html`<p class="lo-locknote lo-locknote--standin" data-testid="loadout-standin-note"><${Icon} name="info" />${standInName(chess) ? t('干员持有中标记为未持有：此棋子由替补干员 {name} 上场，技能与模组固定（补位干员技能不可更改）；这里的调配在改回「持有」后生效', { name: standInName(chess) })
      : t('干员持有中标记为未持有：此棋子由替补干员上场，技能与模组固定（补位干员技能不可更改）；这里的调配在改回「持有」后生效')}</p>` : null}
    ${locked ? html`<p class="lo-locknote"><${Icon} name="info" />${t('本局的调配已锁定，修改将在下一局生效')}</p>` : null}
  </div>`;
}

/**
 * The outfit drawer (hook-free): the operator's looks one under another — a smaller full picture, its name under it —,
 * the one in use marked; a press wears it. Under the one in use, what it brings to the ear (its own voice set with
 * 试听语音, its own sounds — ui/skinPicker.js SkinAudio).
 * @param {{ rows: any[], chosen: string|null, ownArt?: string|null, onWear: (id: string) => void, onClose: () => void, onVoice?: ((id: string) => void)|null }} props
 */
export function OutfitDrawer({ rows, chosen, ownArt = null, onWear, onClose, onVoice = null }) {
  return html`<div class="lo-od__drawer" data-testid="loadout-outfits">
    <header class="lo-od__dhead">
      <h3>${t('时装')}</h3>
      <${Button} variant="ghost" size="sm" icon="chevronRight" class="lo-od__dclose" onClick=${onClose} title=${t('返回详细信息')}>${t('详细信息')}<//>
    </header>
    <div class="lo-od__tiles" role="radiogroup" aria-label=${t('选择皮肤')}>
      ${rows.map((row) => {
        const on = row.own ? !chosen : row.id === chosen;
        const art = row.own ? ownArt || row.illust || row.portrait : row.illust || row.portrait || row.avatar;
        const name = row.own ? t('默认') : row.name;
        return html`<div key=${row.own ? 'default' : row.id} class=${cx('lo-ofit', on && 'is-on')}>
          <button type="button" role="radio" aria-checked=${on ? 'true' : 'false'} data-skin=${row.id} class="lo-ofit__pick"
              title=${row.own ? t('干员本体，不使用时装') : name} onClick=${() => onWear(row.own ? '' : row.id)}>
            <span class="lo-ofit__art">
              ${art ? html`<img src=${art} alt="" loading="lazy" />` : html`<span class="lo-skin__art--none"></span>`}
              ${row.animated ? html`<span class="lo-skin__live" title=${t('动态立绘')}>L2D</span>` : null}
            </span>
            <span class="lo-ofit__text">
              <b class="lo-ofit__name">${name}</b>
              ${/* [CUSTOM 2026-11-28] (owner: "remove the redundant 'default' that is smaller") the operator's own look: its name only */ null}
              ${row.own ? null : html`<span class="lo-ofit__group">${row.group || t('时装')}</span>`}
            </span>
          </button>
          ${on && !row.own ? html`<${SkinAudio} voiced=${row.voiced} sounds=${!!row.sounds} onVoice=${onVoice ? () => onVoice(row.id) : null} />` : null}
        </div>`;
      })}
    </div>
  </div>`;
}

/**
 * The layer. `ids`: the filtered roster's chess ids (← / →); `onGo(id)` shows another operator, `onClose` leaves.
 * @param {{ m: any, chess: any, golden: any, entries: any, ops?: any, ids?: string[], onGo: (id: string) => void, onClose: () => void,
 *   onChange: (patch: any) => void, onReset: () => void, locked?: boolean, level?: 'normal'|'elite', onLevel: Function, notOwned?: boolean }} props
 */
/** [CUSTOM 2026-12-02] After an operator is shown, its neighbours' animations are got ready (ms: its own load goes first). */
const NEIGHBOUR_WARM_MS = 700;

export function OperatorDetail({ m, chess, golden, entries, ops = {}, ids = [], onGo, onClose, onChange, onReset, locked = false, level = 'normal', onLevel, notOwned = false, kit = null }) {
  useData('assets', 'local');
  const skins = useStore((v) => v[SKINS_KEY], Object.is, skinsStore);
  const [drawer, setDrawer] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const sideRef = useRef(null);
  const live = useRef({});
  const charId = chess?.charId || null;
  const rows = outfitRows(charId);
  const chosen = charId ? chosenSkin(charId, skins) : null;
  // the look on the stage: the worn outfit's picture, else the operator's own (its 精英二 one while 精锐 is shown)
  const elite = level === 'elite' && !!golden;
  const artChess = elite ? golden : chess;
  const local = data.get('local');
  // [CUSTOM 2026-11-28] (owner: "the previous rule for default outfit operators using the non elite art for card for tier
  // 2 operators and below is correct, but in details, the art displayed should be e2 art") the stage always shows the
  // 精英二 picture of the operator's own look (and its animation), whatever the card shows
  const E2 = true;
  const art = chess ? chessArtUrl(m, artChess, { golden: E2, skin: chosen, local }) || chessArtUrl(m, artChess, { golden: E2, skin: chosen }) : null;
  const dyn = chess ? chessDynArt(m, artChess, { golden: E2, skin: chosen, local }) : null;
  const ownArt = chess ? chessArtUrl(m, artChess, { golden: E2, local }) || chessArtUrl(m, artChess, { golden: E2 }) : null;
  // (owner: "a zoom in of 20% on the position of their card position? thats usually the face so no face will get cut")
  // the picture grows 20 % about the point the game's operator card centres it on (chessArtLayout: the picture's centre
  // sits (x, y) from the card's, y up) — that point stays where it was, so the face is never pushed out
  const lay = chess ? chessArtLayout(m, artChess, { golden: E2, skin: chosen, local, battle: true }) : null;
  const pc = (v) => `${Math.round(v * 1000) / 10}%`;
  // (no css transform: the box itself is 120 % of the fitted square, moved so that point stays put — a scaled layer
  // drew the animation's canvas soft)
  const fr = (v) => Math.min(1, Math.max(0, v));
  const fxy = lay && lay[2] > 0 && lay[3] > 0 ? [fr(0.5 - lay[0] / lay[2]), fr(0.5 + lay[1] / lay[3])] : [0.5, 0.36];
  const zoomAt = `left:${pc(-0.2 * fxy[0]).replace('%', '')}%;top:${pc(-0.2 * fxy[1]).replace('%', '')}%`;
  const chosenRow = rows.find((r) => !r.own && r.id === chosen) || null;
  const canDress = rows.length > 0;

  const leave = () => {
    if (live.current.leaving) return;
    live.current.leaving = true;
    setLeaving(true);
    setTimeout(onClose, typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : DETAIL_LEAVE_MS);
  };
  const go = (step) => {
    if (!ids.length || !chess) return;
    const at = Math.max(0, ids.indexOf(chess.chessId));
    const next = ids[(at + step + ids.length) % ids.length];
    if (next && next !== chess.chessId) onGo(next);
  };
  live.current = { ...live.current, drawer, leave, go };

  // another operator: from the top — [CUSTOM 2026-12-05] (owner: "clicking left or right while in outfit should remain in
  // outfit, and not switch to detail of the next operator") the outfit drawer stays open on ‹ › while the next operator
  // has looks to show (one without any: its information, the stage having no drawer to open)
  useEffect(() => { setDrawer((d) => d && outfitRows(charId).length > 0); if (sideRef.current) sideRef.current.scrollTop = 0; }, [chess?.chessId]);
  // [CUSTOM 2026-12-02] (owner: "is there no way for l2d to just play smoothly without this art transition") the
  // illustrations' worker up from the first operator shown, and the animations of the operators one press away (‹ ›)
  // got ready once this one has had its moment to load: they play from their first frame (ui/dynArt.js)
  useEffect(() => { bootLiveArt(); }, []);
  useEffect(() => {
    if (!chess || ids.length < 2) return undefined;
    const timer = setTimeout(() => {
      const at = ids.indexOf(chess.chessId);
      if (at < 0) return;
      for (const step of [1, -1]) {
        const c = data.lookup('chess', ids[(at + step + ids.length) % ids.length]);
        if (c && c.chessId !== chess.chessId) warmLiveArt(chessDynArt(m, c, { golden: true, skin: chosenSkin(c.charId, skins), local: data.get('local') }));
      }
    }, NEIGHBOUR_WARM_MS);
    return () => clearTimeout(timer);
  }, [chess?.chessId]);
  useEffect(() => { if (sideRef.current) sideRef.current.scrollTop = 0; }, [drawer]);
  // Esc steps back (drawer → information → the cards), ← / → another operator. A layout effect: attached in the commit
  // that draws the layer (as the 自选 picker's, screens/diy.js); the overlay's own handler skips while the layer is up.
  useLayoutEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.modal')) return;
      const typing = e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopImmediatePropagation();
        if (live.current.drawer) setDrawer(false); else live.current.leave();
        return;
      }
      if (typing) return;
      if (e.target?.closest?.('.lo-quick') && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) return;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); live.current.go(e.key === 'ArrowRight' ? 1 : -1); }
      // swallow single-key game shortcuts while the layer is up (as the overlay does)
      if (e.key.length === 1 || e.key === ' ' || e.key.startsWith('Arrow')) e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  if (!chess) return null;
  const lookName = chosenRow ? chosenRow.name : t('默认');
  const stageInner = html`
    <span class="lo-od__art" key=${`${art || ''}|${dyn ? dyn.dyn.skel : ''}`}>
      <span class="lo-od__box" style=${zoomAt}>
        ${art ? html`<img src=${art} alt=${chess.name} draggable=${false} />` : html`<span class="lo-od__noart">${[...(chess.name || '?')][0]}</span>`}
        ${dyn ? html`<${DynArt} key=${dyn.dyn.skel} art=${dyn} class="lo-od__dyn" clip=".lo-od__stage" />` : null}
      </span>
    </span>
    ${canDress ? html`<span class=${cx('lo-od__look', drawer && 'is-open')}>
      <${Icon} name="shirt" /><b>${lookName}</b>
    </span>` : null}`;
  return html`<section class=${cx('lo-od', `lo-od--t${chess.tier}`, leaving && 'is-leaving', drawer && 'is-drawer')} role="dialog" aria-modal="true"
      aria-label=${t('{name} 调配', { name: chess.name })} data-testid="loadout-detail" data-chess=${chess.chessId}>
    <div class="lo-od__bg" aria-hidden="true"></div>
    <div class="lo-od__bar">
      <${Button} variant="ghost" size="md" icon="chevronLeft" class="lo-back lo-od__back" onClick=${leave} aria-label=${t('返回')} title=${t('返回')}>${t('返回')}<//>
      ${ids.length > 1 ? html`<span class="lo-od__nav">
        <button type="button" class="lo-od__navb" onClick=${() => go(-1)} aria-label=${t('上一名干员')} title=${t('上一名干员')}><${Icon} name="chevronLeft" /></button>
        <button type="button" class="lo-od__navb" onClick=${() => go(1)} aria-label=${t('下一名干员')} title=${t('下一名干员')}><${Icon} name="chevronRight" /></button>
      </span>` : null}
    </div>
    ${canDress
      ? html`<button type="button" class="lo-od__stage is-press" aria-expanded=${drawer ? 'true' : 'false'} data-testid="loadout-detail-art"
          aria-label=${drawer ? t('返回详细信息') : t('查看时装')} onClick=${() => setDrawer(!drawer)}>${stageInner}</button>`
      : html`<div class="lo-od__stage" data-testid="loadout-detail-art">${stageInner}</div>`}
    <aside class="lo-od__side" ref=${sideRef}>
      ${drawer
        ? html`<${OutfitDrawer} key="drawer" rows=${rows} chosen=${chosen} ownArt=${ownArt} onWear=${(id) => wearOutfit(charId, id)} onClose=${() => setDrawer(false)}
            onVoice=${(id) => audio.previewVoice(charId, undefined, id)} />`
        : html`<${DetailInfo} key=${`info:${chess.chessId}`} m=${m} chess=${chess} golden=${golden} entries=${entries} ops=${ops} onChange=${onChange} onReset=${onReset}
            locked=${locked} level=${level} onLevel=${onLevel} notOwned=${notOwned} kit=${kit} />`}
    </aside>
  </section>`;
}

/**
 * The cards' outfit switch ([CUSTOM 2026-11-28], owner: "add a switch button on top right of card art, that switches the
 * operator to the next outfit. loops back to first outfit if its the last"): one press wears the operator's next look,
 * around to its own after the last. Nothing for an operator with one look.
 * @param {{ charId: string }} props
 */
export function OutfitCycle({ charId }) {
  useData('assets');
  const skins = useStore((v) => v[SKINS_KEY], Object.is, skinsStore);
  const [spin, setSpin] = useState(0);
  const rows = outfitRows(charId);
  if (rows.length < 2) return null;
  const chosen = chosenSkin(charId, skins);
  const at = Math.max(0, rows.findIndex((r) => (r.own ? !chosen : r.id === chosen)));
  const label = t('切换时装（{i}/{n}）', { i: at + 1, n: rows.length });
  return html`<button type="button" class="lo-op__outfit" data-testid="loadout-outfit-next" data-outfit=${chosen || ''} aria-label=${label} title=${label}
      onClick=${(e) => { e.stopPropagation(); wearOutfit(charId, nextOutfit(rows, chosen)); setSpin(spin + 1); }}>
    <${Icon} name="shirt" key=${spin} class=${cx('lo-op__outfiti', spin > 0 && 'is-spin')} />
  </button>`;
}

/**
 * A card's portrait wrapper that comes in again when the operator's look changes (the outfit switch): the child drawn
 * under a key of the look in use, so the new picture fades in (css .lo-op__look).
 * @param {{ charId: string, children?: any }} props
 */
export function LookSwap({ charId, children }) {
  const skins = useStore((v) => v[SKINS_KEY], Object.is, skinsStore);
  const chosen = charId ? (skins || {})[charId] || '' : '';
  // (not on the card's first draw: only a look changed since)
  const seen = useRef({ look: chosen, n: 0 });
  if (seen.current.look !== chosen) seen.current = { look: chosen, n: seen.current.n + 1 };
  return html`<span class=${cx('lo-op__look', seen.current.n > 0 && 'is-swap')} key=${seen.current.n}>${children}</span>`;
}
