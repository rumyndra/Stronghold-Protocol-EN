// ui/nameCardPick.js — the name card banner (名片) behind one's seat name plate [CUSTOM: the owner's request of 2026-11-22
// — "theres a profile banner that comes with the profile avatar. find and import the profile banners from the game
// install"]: the game's seat card draws the player's name card skin's short banner (AutoChessPlayerInfoCardView
// _shortNameCardImg ← NameCardV2SkinStyle shortBg). The banners: data/local-assets.json group ui/namecard
// (tools/local-extract/namecards.py — the install's skin ids, one entry per template). '' = the default skin
// (nc_rhodes_default, the game's defaultNameCardSkinId). Kept in this browser (NAMECARD_PREF) and sent as room.nameCard
// (ui/loadoutSync.js installNameCardSync); everybody sees it as room.state seats[].nameCard. Pure: no components here.

import { createStore, loadPref, savePref } from '../store.js';
import { N_ } from '../../../shared/i18n.js';

export const NAMECARD_PREF = 'room.nameCard';
export const NAMECARD_KEY = 'nameCard';
export const NAMECARD_SYNC_KEY = 'nameCardSync';
/** The game's default skin (display_meta_table nameCardV2Data consts.defaultNameCardSkinId). */
export const DEFAULT_NAMECARD = 'nc_rhodes_default';

/** A banner key as the protocol takes it (shared/protocol.js isNameCardId). */
export const isNameCardId = (v) => typeof v === 'string' && /^nc_[A-Za-z0-9_]{1,60}$/.test(v);

/** A stored pick as the store holds it: a banner key, '' for the default. */
export function parseStoredNameCard(v) {
  return isNameCardId(v) ? v : '';
}

/** This browser's pick and its sync state. */
export const nameCardStore = createStore({ [NAMECARD_KEY]: parseStoredNameCard(loadPref(NAMECARD_PREF, '')), [NAMECARD_SYNC_KEY]: 'idle' });

/** Pick the banner ('' = the default): persisted at once, the sync engine sends it. @param {string} id */
export function setNameCard(id) {
  const next = parseStoredNameCard(id);
  try { savePref(NAMECARD_PREF, next); } catch { /* private mode: the session keeps it */ }
  nameCardStore.set({ [NAMECARD_KEY]: next });
}

/** The skin groups in the game's order (nameCardV2Data skinGroupDatas: 基础 BASE, then 特殊 SPECIAL). N_ msgids. */
export const NAMECARD_TYPES = Object.freeze([
  { type: 'BASE', label: N_('基础名片') },
  { type: 'SPECIAL', label: N_('特殊名片') },
]);

/**
 * The extracted banners in the game's order: [{ id, skin, tmpl, type, name, path, sort }] from the local manifest's
 * ui/namecard group (empty without the local art). A skin's templates follow one another.
 * @param {any} local data/local-assets.json
 */
export function nameCardCatalog(local) {
  const g = local?.groups?.['ui/namecard'];
  if (!g || typeof g !== 'object') return [];
  return Object.entries(g)
    .filter(([id, e]) => isNameCardId(id) && e && typeof e.path === 'string')
    .map(([id, e]) => ({ id, skin: String(e.skin || id), tmpl: Number(e.tmpl) || 0, type: e.type === 'SPECIAL' ? 'SPECIAL' : 'BASE',
      name: String(e.name || id), path: e.path, sort: Number.isFinite(Number(e.sort)) ? Number(e.sort) : 999 }))
    .sort((a, b) => a.sort - b.sort || a.skin.localeCompare(b.skin) || a.tmpl - b.tmpl);
}

/** The banner a seat shows: its key's entry, else the default skin's; null without the local art. */
export function nameCardEntry(local, id) {
  const list = nameCardCatalog(local);
  return list.find((e) => e.id === id) || list.find((e) => e.id === DEFAULT_NAMECARD) || null;
}

/**
 * [CUSTOM 2026-11-23] (owner: "when an ai joins, roll a random special banner for them. including when rerolled") an AI
 * teammate's banner: one of the 特殊名片 (type SPECIAL) drawn by its seat — a hash of its player id and its operator (room.state
 * seats[].card), so every client shows the same one, a new AI rolls its own and 重新随机 (a new operator) rolls again. '' (the
 * default) without the local art or a SPECIAL banner. [CUSTOM 2026-11-23] (owner: "make ai banner truly random, so rerolling
 * into same operator again won't always have the same banner") with the server's random `roll` (room.state seats[].roll,
 * drawn anew on every add and 重新随机) in the hash too.
 * @param {any} local data/local-assets.json @param {{ playerId?: any, card?: any, roll?: any }|null} seat
 */
export function botNameCard(local, seat) {
  const list = nameCardCatalog(local).filter((e) => e.type === 'SPECIAL');
  if (!list.length || !seat) return '';
  const key = `${seat.playerId ?? ''}|${seat.card ?? ''}|${seat.roll ?? ''}`;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  return list[(h >>> 0) % list.length].id;
}
