// ui/avatarPick.js — the player avatar (头像) on one's seat name plate [CUSTOM: the owner's request of 2026-11-20]: an
// avatar of the official list (tools/local-extract/avatar_list.json — the EN client's display_meta_table
// playerAvatarData; the art: data/local-assets.json groups ui/avatar and ui/dynavatar), '' for none (the letter avatar).
// Kept in this browser (AVATAR_PREF) and sent as room.avatar (ui/loadoutSync.js installAvatarSync); everybody sees it as
// room.state seats[].avatar. Pure: no components here (ui/playerAvatar.js draws it).

import { createStore, loadPref, savePref } from '../store.js';
import { N_ } from '../../../shared/i18n.js';

export const AVATAR_PREF = 'room.avatar';
export const AVATAR_KEY = 'avatar';
export const AVATAR_SYNC_KEY = 'avatarSync';

/** An avatar id as the protocol takes it (shared/protocol.js isAvatarId). */
export const isAvatarId = (v) => typeof v === 'string' && /^avatar_[A-Za-z0-9_]{1,40}$/.test(v);

/** A stored pick as the store holds it: an avatar id, '' for none. */
export function parseStoredAvatar(v) {
  return isAvatarId(v) ? v : '';
}

/** This browser's pick and its sync state. */
export const avatarStore = createStore({ [AVATAR_KEY]: parseStoredAvatar(loadPref(AVATAR_PREF, '')), [AVATAR_SYNC_KEY]: 'idle' });

/** Pick the avatar ('' = none): persisted at once, the sync engine sends it. @param {string} avatarId */
export function setAvatar(avatarId) {
  const next = parseStoredAvatar(avatarId);
  try { savePref(AVATAR_PREF, next); } catch { /* private mode: the session keeps it */ }
  avatarStore.set({ [AVATAR_KEY]: next });
}

/** The official avatar types in their order (display_meta_table avatarTypeData sortId; ASSISTANT left out). N_ msgids. */
export const AVATAR_TYPES = Object.freeze([
  { type: 'DYNAMIC', label: N_('动态头像') },
  { type: 'SPECIAL', label: N_('特殊头像') },
  { type: 'ACTIVITY', label: N_('活动头像') },
  { type: 'DEFAULT', label: N_('默认头像') },
]);

/**
 * The extracted avatars in the official order: [{ id, type, name, path, dyn }] from the local manifest's ui/avatar group
 * (empty without the local art).
 * @param {any} local data/local-assets.json
 */
export function avatarCatalog(local) {
  const g = local?.groups?.['ui/avatar'];
  if (!g || typeof g !== 'object') return [];
  return Object.entries(g)
    .filter(([id, e]) => isAvatarId(id) && e && typeof e.path === 'string')
    .map(([id, e]) => ({ id, type: String(e.type || 'DEFAULT'), name: String(e.name || ''), path: e.path, dyn: typeof e.dyn === 'string' ? e.dyn : null, sort: Number(e.sort) || 0 }))
    .sort((a, b) => a.sort - b.sort);
}

/**
 * A dynamic avatar's files (ui/dynavatar): the skeleton, its effect description and the effect textures' URLs; null when
 * any is missing (the static picture is drawn then).
 * @param {any} local @param {string|null} dynId
 */
export function dynAvatarFiles(local, dynId) {
  const g = local?.groups?.['ui/dynavatar'];
  if (!g || !dynId) return null;
  const skel = g[`${dynId}.json`]?.path, atlas = g[`${dynId}.atlas`]?.path, fx = g[`${dynId}.fx.json`]?.path;
  if (!skel || !atlas || !fx) return null;
  const textures = {};
  for (const [k, e] of Object.entries(g)) if (e && e.kind === 'Texture2D' && typeof e.path === 'string') textures[k] = e.path;
  return { skel, atlas, fx, textures };
}
