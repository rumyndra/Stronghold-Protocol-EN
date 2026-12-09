// ui/playerAvatar.js — the player avatar (头像) on a seat's name plate and its picker [CUSTOM: the owner's request of
// 2026-11-20; the data: ui/avatarPick.js].
//
//   * PlayerAvatar — the seat plate's AvatarFrame showing the player's avatar: the official picture, or for a dynamic
//     avatar (动态头像) its animation (render/dynAvatar.js: the Spine loop and its particle effects); the letter avatar
//     when the player chose none or this client lacks the art (data/local-assets.json ui/avatar). A dynamic avatar that
//     fails to load shows its picture.
//   * AvatarPicker — 更换头像: the avatars in the official order and groups (动态 / 特殊 / 活动 / 默认), a preview of the
//     one selected (animated for a dynamic one) with its official name, 默认 (no avatar: the plate shows the seat card
//     operator's square icon — `defaultSrc` previews it), and 确认.
// Texts go through t() (docs/I18N.md); the avatar names are the EN client's (display_meta_table avatarItemName).

import { useEffect, useMemo, useRef, useState } from '../../vendor/hooks.module.js';
import { html, AvatarFrame, Button, Modal } from './components.js';
import { data, useData } from '../data.js';
import { AVATAR_TYPES, AVATAR_KEY, avatarCatalog, avatarStore, dynAvatarFiles } from './avatarPick.js';
import { NAMECARD_TYPES, nameCardCatalog, DEFAULT_NAMECARD } from './nameCardPick.js';
import { useStore } from '../store.js';
import { settingsStore } from './settingsStore.js';
import { cardStore, CARD_KEY, cardOperators, cardContext, seatOperator } from './seatArt.js';
import { chessAvatarUrl } from './assetUrls.js';
import { t } from '../../../shared/i18n.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/** The animated avatar (render/dynAvatar.js) filling its box; `onFail` when it cannot load. */
export function DynAvatar({ files, onFail = null, class: cls }) {
  const host = useRef(null);
  useEffect(() => {
    const el = host.current;
    if (!el || !files) return undefined;
    let dead = false, dispose = null;
    import('../render/dynAvatar.js')
      .then(({ mountDynAvatar }) => mountDynAvatar(el, files))
      .then((d) => { if (dead) d(); else dispose = d; })
      .catch((e) => { console.warn('[avatar] dynamic avatar', e); if (!dead) onFail?.(); });
    return () => { dead = true; dispose?.(); };
  }, [files?.skel]);
  return html`<span class=${cx('dynav', cls)} ref=${host} aria-hidden="true"></span>`;
}

/**
 * 设置「画面预设」 界面动画 (public/js/graphics.js hudAnim — [CUSTOM 2026-11-26] was 动态头像): off, an animated avatar shows its
 * still image everywhere (no Spine, no particles) — the hooks below then hand out no `files`.
 */
const useAnimatedAvatars = () => useStore((s) => s.gfx?.hudAnim !== false, Object.is, settingsStore);

/** The catalog entry of an avatar id on this client (null without the art). */
export function useAvatarEntry(avatarId) {
  useData('local');
  const local = data.get('local');
  const anim = useAnimatedAvatars();
  return useMemo(() => {
    if (!avatarId) return null;
    const list = avatarCatalog(local);
    const e = list.find((a) => a.id === avatarId);
    return e ? { ...e, files: e.dyn && anim ? dynAvatarFiles(local, e.dyn) : null } : null;
  }, [avatarId, local, anim]);
}

/**
 * A seat's AvatarFrame with the player's avatar (see the header). Props as AvatarFrame, plus `avatarId` and
 * `fallbackSrc` — [CUSTOM 2026-11-20] with no avatar chosen, the square icon of the seat card's operator (an AI teammate's
 * always: its name's operator), the one the card picker shows.
 */
export function PlayerAvatar({ avatarId = null, fallbackSrc = null, ...frame }) {
  const entry = useAvatarEntry(frame.bot ? null : avatarId);
  const [dynBad, setDynBad] = useState(null);
  if (!entry) return html`<${AvatarFrame} ...${frame} src=${fallbackSrc || frame.src} />`;
  const dyn = entry.files && dynBad !== entry.id;
  return html`<${AvatarFrame} ...${frame} class=${cx(frame.class, 'has-avatar')} src=${dyn ? null : entry.path}
    media=${dyn ? html`<${DynAvatar} key=${entry.id} files=${entry.files} onFail=${() => setDynBad(entry.id)} />` : null} />`;
}

/** 更换头像 (see the header). */
export function AvatarPicker({ current = '', onPick, onClose, defaultSrc = null }) {
  useData('local');
  const list = avatarCatalog(data.get('local'));
  const [sel, setSel] = useState(current || '');
  const entry = useAvatarEntry(sel);
  const groups = AVATAR_TYPES.map((g) => ({ ...g, items: list.filter((a) => a.type === g.type) })).filter((g) => g.items.length);
  return html`<${Modal} open=${true} onClose=${onClose} class="avpick" micro="PLAYER AVATAR" title=${t('更换头像')} width="min(9.6rem, 96vw)"
      actions=${html`<${Button} variant="ghost" onClick=${onClose}>${t('取消')}<//><${Button} variant="primary" data-testid="avatar-confirm" onClick=${() => onPick(sel)}>${t('确认')}<//>`}>
    ${list.length ? null : html`<p class="t-dim">${t('本机没有提取头像素材')}</p>`}
    <div class="avpick__body">
      <aside class="avpick__preview">
        <span class="avpick__big">
          ${entry
            ? entry.files ? html`<${DynAvatar} key=${entry.id} files=${entry.files} />` : html`<img src=${entry.path} alt="" draggable=${false} />`
            : defaultSrc ? html`<img src=${defaultSrc} alt="" draggable=${false} />` : html`<span class="avpick__none">${t('默认')}</span>`}
        </span>
        <b class="avpick__name">${entry ? entry.name : t('默认')}</b>
      </aside>
      <div class="avpick__lists" data-testid="avatar-picker">
        <button type="button" class=${cx('avpick__item', 'avpick__item--none', !sel && 'is-on')} onClick=${() => setSel('')} title=${t('默认')}>
          ${defaultSrc ? html`<img src=${defaultSrc} alt="" draggable=${false} />` : null}<span>${t('默认')}</span>
        </button>
        ${groups.map((g) => html`<section key=${g.type} class="avpick__group">
          <h4>${t(g.label)}</h4>
          <div class="avpick__grid">
            ${g.items.map((a) => html`<button type="button" key=${a.id} data-avatar=${a.id} class=${cx('avpick__item', sel === a.id && 'is-on', a.dyn && 'is-dyn')}
                onClick=${() => setSel(a.id)} title=${a.name}><img src=${a.path} alt=${a.name} loading="lazy" draggable=${false} /></button>`)}
          </div>
        </section>`)}
      </div>
    </div>
  <//>`;
}

/**
 * [CUSTOM 2026-11-22] 更换名片: the name card banners in the game's order and groups (基础名片 / 特殊名片 — a skin's templates
 * one after another), a preview of the one selected with its official name, 默认 (the game's default skin) and 确认.
 * The banners: ui/nameCardPick.js nameCardCatalog (the install's own skin ids).
 */
export function NameCardPicker({ current = '', onPick, onClose }) {
  useData('local');
  const list = nameCardCatalog(data.get('local'));
  const [sel, setSel] = useState(current || '');
  const shown = list.find((e) => e.id === (sel || DEFAULT_NAMECARD)) || null;
  const label = (e) => (e.tmpl ? `${e.name} · ${e.tmpl + 1}` : e.name);
  const groups = NAMECARD_TYPES.map((g) => ({ ...g, items: list.filter((e) => e.type === g.type) })).filter((g) => g.items.length);
  return html`<${Modal} open=${true} onClose=${onClose} class="avpick ncpick" micro="BANNER" title=${t('更换名片')} width="min(10.4rem, 96vw)"
      actions=${html`<${Button} variant="ghost" onClick=${onClose}>${t('取消')}<//><${Button} variant="primary" data-testid="namecard-confirm" onClick=${() => onPick(sel)}>${t('确认')}<//>`}>
    ${list.length ? null : html`<p class="t-dim">${t('本机没有提取名片素材')}</p>`}
    <div class="avpick__body ncpick__body">
      <aside class="avpick__preview">
        <span class="ncpick__big">${shown ? html`<img src=${shown.path} alt="" draggable=${false} />` : null}</span>
        <b class="avpick__name">${!sel ? t('默认') : shown ? label(shown) : ''}</b>
      </aside>
      <div class="avpick__lists" data-testid="namecard-picker">
        ${groups.map((g) => html`<section key=${g.type} class="avpick__group">
          <h4>${t(g.label)}</h4>
          <div class="ncpick__grid">
            ${g.items.map((e) => html`<button type="button" key=${e.id} data-namecard=${e.id}
                class=${cx('avpick__item', 'ncpick__item', (sel || DEFAULT_NAMECARD) === e.id && 'is-on')}
                onClick=${() => setSel(e.id === DEFAULT_NAMECARD ? '' : e.id)} title=${label(e)}><img src=${e.path} alt=${label(e)} loading="lazy" draggable=${false} /></button>`)}
          </div>
        </section>`)}
      </div>
    </div>
  <//>`;
}

/**
 * [CUSTOM 2026-11-20] A match player's portrait for the strategy draft's and the match's player avatars
 * (ui/gameComponents.js PlayerAvatar): the avatar the player chose (room.state seats[].avatar; one's own from this browser),
 * else the square icon of their seat card operator (an AI teammate's: its name's operator) — what the room's name plate
 * shows. { src, files } (files: a dynamic avatar's, for an animated one), or null when the room's seats do not name the
 * player (a replay, a spectator page that left the room) or the art is missing.
 * @param {any} player a match player record ({ playerId, isBot })
 */
export function usePlayerPortrait(player) {
  useData('local', 'chess', 'assets');
  const seats = useStore((s) => s.room?.seats);
  const myId = useStore((s) => s.me?.playerId);
  const myAvatar = useStore((s) => s[AVATAR_KEY], Object.is, avatarStore);
  const myCard = useStore((s) => s[CARD_KEY], Object.is, cardStore);
  const local = data.get('local'), chess = data.get('chess'), assets = data.get('assets');
  const anim = useAnimatedAvatars();
  const cards = useMemo(() => cardContext(cardOperators(data.list('chess'))), [chess]);
  const pid = player?.playerId;
  const seat = Array.isArray(seats) ? seats.find((x) => x && x.playerId === pid) : null;
  return useMemo(() => {
    if (!seat) return null;
    const avatarId = seat.isBot ? null : pid === myId ? myAvatar : seat.avatar;
    if (avatarId) {
      const e = avatarCatalog(local).find((a) => a.id === avatarId);
      if (e) return { src: e.path, files: e.dyn && anim ? dynAvatarFiles(local, e.dyn) : null };
    }
    const op = seatOperator(seat, cards, { myId, myCard });
    const src = op ? chessAvatarUrl(assets, op.chess) : null;
    return src ? { src, files: null } : null;
  }, [seat?.avatar, seat?.card, seat?.isBot, pid, myId, myAvatar, myCard, local, cards, assets, anim]);
}
