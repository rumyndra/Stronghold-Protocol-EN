// Shared in-match building blocks (Preact + htm): data hook, images with fallbacks, rich text,
// unit thumbnails, LP tower, coin badge, official UI sprites. Styles: css/screens/game*.css.

import { hd, useHdSprites } from './hdSprites.js';
import { useState, useMemo, useEffect, useRef, useLayoutEffect } from '../../vendor/hooks.module.js';
import { html, Icon, TierChip, Tooltip, EliteMark } from './components.js';
import { data, useData, localAsset } from '../data.js';
import { parseRichText, rtClassName } from './richText.js';
import { openTermTip } from './termTip.js';
import { t as tr } from '../../../shared/i18n.js';
import { useStore, store } from '../store.js';
import { skinsStore, ownerSkin } from './skins.js';
import { settingsStore } from './settingsStore.js';
import { usePlayerPortrait, DynAvatar } from './playerAvatar.js';
import { DynArt } from './dynArt.js';
import {
  uiUrl, chessAvatarUrl, chessPortraitUrl, chessArtUrl, itemIconUrl, tokenAvatarUrl, enemyIconUrl, bondIconUrl, bandIconUrl, chessDynArt,
} from './assetUrls.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/** Data files the in-match screens use (`backups`: the 补位 stand-ins' bodies — cards, the board model, the detail card). */
export const GAME_FILES = ['config', 'assets', 'chess', 'bonds', 'items', 'bands', 'enemies', 'bosses', 'stages', 'tokens',
  'choices', 'effects', 'garrisons', 'factions', 'local', 'backups',
  // [CUSTOM 2026-11-22] the keyword glossary (ui/termTip.js): warmed with the rest, so a tapped term opens at once
  'terms'];

/**
 * Load every in-match data file; returns lookups (sync, null until loaded).
 * @returns {{ ready: boolean, m: any, config: any, chess: (id:string)=>any, bond: (id:string)=>any, item: (id:string)=>any,
 *   band: (id:string)=>any, enemy: (k:string)=>any, boss: (id:string)=>any, stage: (id:string)=>any, token: (id:string)=>any,
 *   effect: (id:string)=>any, garrison: (id:string)=>any, factions: any, choices: any, backups: any, list: (name:string)=>any[] }}
 */
export function useGameData() {
  const ready = useData(...GAME_FILES);
  // (config / factions / choices are read once per memo: a language switch reads them again in the new locale, a
  // content switch — a version or a plugin set — from the new files)
  return useMemo(() => makeLookups(ready), [ready, data.locale(), data.contentId()]);
}

/** A 自选 operator's summon record (data/backups.json `tokens`, 0.2.0), or null. */
export function diyToken(id) {
  const t = typeof id === 'string' ? data.get('backups')?.tokens : null;
  return t && Object.hasOwn(t, id) ? t[id] : null;
}

/** Non-hook lookups (for event handlers). */
export function makeLookups(ready = true) {
  return {
    ready,
    m: data.get('assets'),
    config: data.get('config'),
    chess: (id) => data.lookup('chess', id),
    bond: (id) => data.lookup('bonds', id),
    item: (id) => data.lookup('items', id),
    band: (id) => data.lookup('bands', id),
    enemy: (k) => data.lookup('enemies', k),
    boss: (id) => data.lookup('bosses', id),
    stage: (id) => data.lookup('stages', id),
    // (a 自选 operator's summons are data/backups.json tokens — 0.2.0, the hand piece of a placeable one)
    token: (id) => data.lookup('tokens', id) || diyToken(id),
    effect: (id) => data.lookup('effects', id),
    garrison: (id) => data.lookup('garrisons', id),
    factions: data.get('factions'),
    choices: data.get('choices'),
    backups: data.get('backups'),
    list: (name) => data.list(name),
  };
}

/**
 * <img> that swaps to a fallback node when the URL is missing or fails.
 * @param {{ src?: string|null, class?: string, alt?: string, fallback?: any, style?: string }} props
 */
/** Delays (ms) of the retries of a picture that failed to load ([CUSTOM 2026-12-01], Img). */
export const IMG_RETRY_MS = [1500, 4000, 10000, 20000, 30000, 60000];
export function Img({ src, class: cls, alt = '', fallback = null, style }) {
  const [bad, setBad] = useState(null);
  const [tries, setTries] = useState(0);
  // [CUSTOM 2026-12-01] (owner: card pictures stayed blank after an unstable connection) a failed load is tried again —
  // after IMG_RETRY_MS[n], and at once when the browser comes back online — not given up for as long as the card lives
  useEffect(() => {
    if (!bad || bad !== src || tries >= IMG_RETRY_MS.length) return undefined;
    const again = () => { setTries((n) => n + 1); setBad(null); };
    const t = setTimeout(again, IMG_RETRY_MS[tries]);
    globalThis.addEventListener?.('online', again);
    return () => { clearTimeout(t); globalThis.removeEventListener?.('online', again); };
  }, [bad, src, tries]);
  if (!src || bad === src) return fallback;
  // [CUSTOM] (owner's report 2026-11-13: the tilt as an operator card opens still laggy on a phone) decoded off the main
  // thread (`decoding="async"`): the card's full-size art does not hold up the frames of the camera's turn
  return html`<img class=${cls} src=${src} alt=${alt} draggable=${false} loading="lazy" decoding="async" style=${style} onError=${() => setBad(src)} />`;
}

/**
 * [CUSTOM 2026-11-23] (owner: "I see some red frames in frame time when I tap on an operator and the operator banner pops
 * up in game. Any way for this to be less impactful?") the card's full-size art (2048 × 2048 in the install, shown about
 * 324 css px wide on a phone) scaled once to the pixels it is drawn at — decoded and resized off the main thread
 * (createImageBitmap's resize), then kept as a small WebP (an object URL): opening the card decodes and uploads that
 * small picture, not the 16 MB one. Then (owner: "Something about interacting with an operator for the first time causes
 * the camera movement to feel stuttery … Yes") ui/operatorWarm.js makes these ahead of the first tap, in the quiet moments
 * of the prep. ART_CACHE_MAX [ASSUMED] pictures are kept (about 100 KB each). Where the browser cannot (no
 * createImageBitmap, a failed fetch) the plain <img> (Img) as before; a missing file still gives way to `fallback`.
 */
const ART_CACHE_MAX = 48;
/** The size from which the picture is drawn as the file itself (the install's full pictures are 2048² mostly). */
const ART_FULL_PX = 2048;
const artCache = new Map();   // `${src}@${px}` → Promise<string | null> (an object URL)
/** The device px an art square `cssW` wide is scaled to (in steps of 64, so a card and the warm-up agree). */
export function artPxFor(cssW) {
  const raw = (cssW > 0 ? cssW : 324) * Math.min(3, globalThis.devicePixelRatio || 1);
  return Math.max(64, Math.min(2048, Math.ceil(raw / 64) * 64));
}
/**
 * The art square's css width on the card: css/screens/game-panels.css .dbanner__img (8.1rem), or — [CUSTOM 2026-11-25]
 * (owner: "operator cards art loads in too slow first time per round") with the game's placement `lay` (ui/assetUrls.js
 * chessArtLayout battle: [x, y, w, h] in UI units, drawn × 1.5 — ui/detailPanel.js bannerArtStyle) its placed width, so
 * the warm-up (ui/operatorWarm.js) scales the picture to the very size the card asks for.
 */
export function cardArtCssWidth(lay = null) {
  const rem = rootRem();
  return Array.isArray(lay) && lay[2] > 0 ? (1.5 * lay[2] * rem) / 100 : 8.1 * rem;
}
/**
 * [CUSTOM 2026-11-25] (owner: "the first time operator is clicked, frame drop … find the reason") the root font size (css
 * px per rem), read once and again after a resize: read on every card render it forced a style pass over the half-built
 * card in the middle of building it.
 */
let remCache = 0;
export function rootRem() {
  if (!remCache) {
    remCache = parseFloat(globalThis.getComputedStyle?.(document.documentElement)?.fontSize) || 100;
    if (typeof window !== 'undefined' && !rootRem.hooked) { rootRem.hooked = true; window.addEventListener('resize', () => { remCache = 0; }, { passive: true }); }
  }
  return remCache;
}
/** [CUSTOM 2026-11-25] whether the scaled picture of `src` at `px` is still kept (ui/operatorWarm.js warms it again once the
 *  cache has let it go — a later round's first tap was slow again after ART_CACHE_MAX newer pictures). */
export function artCached(src, px) { return artCache.has(`${src}@${px}`); }
const canScale = () => typeof createImageBitmap === 'function' && typeof fetch === 'function' && typeof document !== 'undefined';
/** @returns {Promise<string | null>} the scaled picture's object URL (null: not possible — use the file itself) */
export function scaledArtUrl(src, px) {
  if (!src || !canScale()) return Promise.resolve(null);
  const key = `${src}@${px}`;
  const hit = artCache.get(key);
  if (hit) { artCache.delete(key); artCache.set(key, hit); return hit; }
  // [CUSTOM 2026-11-25] (owner: "does our operator cards look alot blurrier than the games?") a picture drawn at or past the
  // install's own size (ART_FULL_PX — the game's placement draws most of them larger than their 2048² texture) is used as
  // it is: scaling gave nothing there but a second lossy WebP pass. The warm-up still fetches and decodes it once.
  const job = px >= ART_FULL_PX
    ? fetch(src).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((b) => createImageBitmap(b)).then((bm) => { bm.close?.(); return src; }).catch(() => null)
    : fetch(src)
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then((b) => createImageBitmap(b, { resizeWidth: px, resizeHeight: px, resizeQuality: 'high' }))
    .then((bm) => new Promise((resolve) => {
      const c = document.createElement('canvas');
      c.width = bm.width; c.height = bm.height;
      const g = c.getContext('2d');
      if (!g) { bm.close?.(); resolve(null); return; }
      g.drawImage(bm, 0, 0);
      bm.close?.();
      c.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : null), 'image/webp', 0.92);
    }))
    .catch(() => null)
    .then((url) => { if (!url) artCache.delete(key); return url; });
  artCache.set(key, job);
  while (artCache.size > ART_CACHE_MAX) {
    const [old, p] = artCache.entries().next().value;
    artCache.delete(old);
    p.then((u) => { if (u && u.startsWith('blob:')) URL.revokeObjectURL(u); }, () => {});
  }
  return job;
}
/**
 * [CUSTOM 2026-11-25] (owner: "the first time operator is clicked, frame drop, and operator card art is delayed still. Find
 * the reason" — "moving operators the art has the same delay" — "I want no art delay no lag spike") the placed card art
 * (ui/detailPanel.js BannerArt) is drawn from a picture made ahead, cropped to what the card shows and decoded:
 *   - the game's placement draws the picture ×1.5 (bannerArtStyle) — mostly larger than the screen — and the card's mask
 *     shows only its first 785 units across: an <img> of the whole file (or of it scaled down) decoded a 3–4 Mpx picture
 *     after every mount (decoding="async": blank meanwhile, after a frame the card drew empty while ScaledImg waited) and
 *     uploaded it whole — the hitch on the first tap, the late art on every tap and move;
 *   - here the warm-up (ui/operatorWarm.js) decodes the file off the main thread (createImageBitmap), crops it to the
 *     masked part at the screen's pixels (≤ 3 device px per css px, never past the file's own) and keeps that ImageBitmap
 *     (CROP_MAX of them); the card draws it into a <canvas> before its first paint (useLayoutEffect) — nothing to decode.
 * `plan` (cropPlan): the source fraction to keep and where the canvas sits in the art box (css px).
 */
const CROP_MAX = 24;
/**
 * [CUSTOM 2026-11-28] (owner: "after the operator card width reduction custom change, the art wasn't taken into account …
 * shift all card art to the left by the same amount") the card's art box sits this many canvas units left of the game's
 * panel_illust centre: the 2026-11-25 change (css/screens/game-panels.css .obanner .ob-ability: "the width is clearly way
 * way wayyyyyyy too wide") cut the card's plate and tab row from the panel's 803.4 units to 650 — 153.4 units narrower —
 * and the picture was left where the wider card had it. bannerArtStyle (ui/detailPanel.js) and cropPlan both take it.
 * (owner, after the full 153.4: "it appears all of them are too far left now … find a value shift that makes the face
 * appear somewhere closer to the middle of the card, or just a little to the right of that, like my game screenshot")
 * 65 units: the game's own card (余, the owner's screenshot) has her face 60 % of the way along its tab row; at 153.4 ours
 * had it at 46 %, at 0 at 70 % — 65 puts it at 60 % of our 650-unit row, the faces of the others a little right of centre.
 */
export const BANNER_ART_SHIFT = 65;
const cropCache = new Map();   // key → Promise<ImageBitmap | null>
const cropReady = new Map();   // key → ImageBitmap (resolved entries of cropCache)
/** The art box's height: the card spans the screen's height (css .obanner: top 0, bottom 0 of the full-screen match). */
const artBoxHeight = () => (typeof window !== 'undefined' ? window.innerHeight : 0) || 720;
/**
 * Where placement `lay` ([x, y, w, h] in UI units) shows in the card's mask (785 units × the screen's height), as
 * bannerArtStyle places it: { sx, sy, sw, sh } (the share of the picture kept), { dx, dy, dw, dh } (css px in the art box),
 * `out` [w, h] (device px wanted) — null when nothing of it shows.
 */
export function cropPlan(lay, { rem = rootRem(), boxH = artBoxHeight(), dpr = globalThis.devicePixelRatio || 1 } = {}) {
  if (!Array.isArray(lay) || !(lay[2] > 0) || !(lay[3] > 0)) return null;
  const U = rem / 100, S = 1.5, cx0 = 785 / 2 - 20 - BANNER_ART_SHIFT, cy0 = 68;
  const [x, y, w, h] = lay;
  const W = U * S * w, H = U * S * h;
  const L = U * (cx0 + S * x - (S * w) / 2), T = boxH / 2 + U * (cy0 - S * y - (S * h) / 2);
  const x0 = Math.max(0, L), x1 = Math.min(785 * U, L + W), y0 = Math.max(0, T), y1 = Math.min(boxH, T + H);
  if (!(x1 - x0 > 1) || !(y1 - y0 > 1)) return null;
  const k = Math.min(3, dpr > 0 ? dpr : 1);
  const r = (n) => Math.round(n * 100) / 100;
  return { sx: (x0 - L) / W, sy: (y0 - T) / H, sw: (x1 - x0) / W, sh: (y1 - y0) / H,
    dx: r(x0), dy: r(y0), dw: r(x1 - x0), dh: r(y1 - y0), out: [Math.max(1, Math.round((x1 - x0) * k)), Math.max(1, Math.round((y1 - y0) * k))],
    bw: r(785 * U) };   // ([CUSTOM 2026-12-16] the art box's width: CroppedArt bakes the box's fade into the picture)
}
const cropKey = (src, p) => `${src}#${p.sx.toFixed(4)},${p.sy.toFixed(4)},${p.sw.toFixed(4)},${p.sh.toFixed(4)}@${p.out[0]}x${p.out[1]}`;
const canCrop = () => typeof createImageBitmap === 'function' && typeof fetch === 'function' && typeof document !== 'undefined';
/** Whether the cropped picture of `src` for `plan` is decoded and kept (ui/operatorWarm.js). */
export function cropCached(src, plan) { return !!(src && plan && cropReady.has(cropKey(src, plan))); }
/** @returns {Promise<ImageBitmap | null>} the decoded crop (null: not possible — the card falls back to the <img>) */
export function croppedArt(src, plan) {
  if (!src || !plan || !canCrop()) return Promise.resolve(null);
  const key = cropKey(src, plan);
  const hit = cropCache.get(key);
  if (hit) { cropCache.delete(key); cropCache.set(key, hit); return hit; }
  const job = fetch(src)
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`HTTP ${r.status}`))))
    .then((b) => createImageBitmap(b))
    .then((full) => {
      const sx = Math.round(plan.sx * full.width), sy = Math.round(plan.sy * full.height);
      const sw = Math.max(1, Math.min(full.width - sx, Math.round(plan.sw * full.width)));
      const sh = Math.max(1, Math.min(full.height - sy, Math.round(plan.sh * full.height)));
      // (never past the file's own pixels: the canvas scales a small source up itself)
      const ow = Math.min(plan.out[0], sw), oh = Math.min(plan.out[1], sh);
      return createImageBitmap(full, sx, sy, sw, sh, { resizeWidth: ow, resizeHeight: oh, resizeQuality: 'high' })
        .finally(() => full.close?.());
    })
    .then((bm) => { if (cropCache.get(key) === job) cropReady.set(key, bm); else bm.close?.(); return bm; })
    .catch(() => { cropCache.delete(key); return null; });
  cropCache.set(key, job);
  while (cropCache.size > CROP_MAX) {
    const [old] = cropCache.keys();
    cropCache.delete(old);
    const bm = cropReady.get(old);
    cropReady.delete(old);
    bm?.close?.();
  }
  return job;
}
/**
 * The placed card art as a <canvas> drawn from croppedArt's decoded crop — drawn before the first paint when the warm-up
 * made it (no blank frame, nothing decoded on the tap), else as soon as it is made; `fallback` where it cannot be made.
 */
/** [CUSTOM 2026-12-16] The card art box's fade (css .dbanner__art mask-image: [stop, alpha]) and the picture's opacity. */
export const ART_FADE = Object.freeze([[0, 1], [0.55, 1], [0.8, 0.5], [1, 0]]);
export const ART_ALPHA = 0.5;
export function CroppedArt({ src, plan, class: cls, fallback = null, bake = true }) {
  const ref = useRef(null);
  const key = src && plan ? cropKey(src, plan) : '';
  const [bad, setBad] = useState('');
  useLayoutEffect(() => {
    const c = ref.current;
    if (!c || !key || bad === key) return undefined;
    let dead = false;
    const draw = (bm) => {
      if (dead || !bm || !bm.width) return;
      c.width = bm.width; c.height = bm.height;
      const g = c.getContext('2d');
      if (!g) return;
      g.clearRect(0, 0, c.width, c.height);
      g.drawImage(bm, 0, 0);
      // [CUSTOM 2026-12-16] (owner, Samsung A34: "when operator is tapped, fps dips") the card's fade (css .dbanner__art's
      // mask) and the picture's 50 % (.dbanner__img) drawn into the picture once: the browser then blends one plain picture
      // over the board instead of a masked, half-transparent layer, again on every frame the board under it moves
      if (bake && plan.bw > 0 && plan.dw > 0 && typeof g.createLinearGradient === 'function') {
        const at = (p) => ((p - plan.dx) / plan.dw) * c.width;
        const fade = g.createLinearGradient(at(0), 0, at(plan.bw), 0);
        for (const [f, a] of ART_FADE) fade.addColorStop(f, `rgba(0,0,0,${a * ART_ALPHA})`);
        g.globalCompositeOperation = 'destination-in';
        g.fillStyle = fade;
        g.fillRect(0, 0, c.width, c.height);
        g.globalCompositeOperation = 'source-over';
        c.classList.add('is-baked');
      }
    };
    const ready = cropReady.get(key);
    if (ready && ready.width) draw(ready);
    else croppedArt(src, plan).then((bm) => { if (dead) return; if (bm && bm.width) draw(bm); else setBad(key); });
    return () => { dead = true; };
  }, [key, bad]);
  if (!key || !canCrop() || bad === key) return fallback;
  return html`<canvas ref=${ref} class=${cls} style=${`left:${plan.dx}px;top:${plan.dy}px;width:${plan.dw}px;height:${plan.dh}px`} aria-hidden="true"></canvas>`;
}
export function ScaledImg({ src, class: cls, fallback = null, style, cssW = 0 }) {
  const ref = useRef(null);
  const [state, setState] = useState(() => ({ src, url: null, mode: canScale() ? 'wait' : 'img' }));   // mode: 'wait' | 'url' | 'img'
  const cur = state.src === src ? state : { src, url: null, mode: canScale() ? 'wait' : 'img' };
  useEffect(() => {
    if (cur.mode !== 'wait' || !src) return undefined;
    let dead = false;
    // (`cssW`: the width the caller draws it at — the same figure the warm-up used, not the box's rounded clientWidth)
    const px = artPxFor(cssW > 0 ? cssW : ref.current?.clientWidth || cardArtCssWidth());
    scaledArtUrl(src, px).then((url) => { if (!dead) setState({ src, url, mode: url ? 'url' : 'img' }); });
    return () => { dead = true; };
  }, [src, cur.mode]);
  if (!src) return fallback;
  if (cur.mode === 'img') return html`<${Img} src=${src} class=${cls} style=${style} fallback=${fallback} />`;
  if (cur.mode === 'url') return html`<img class=${cls} src=${cur.url} alt="" draggable=${false} decoding="async" style=${style} />`;
  return html`<span ref=${ref} class=${cls} style=${style} aria-hidden="true"></span>`;
}

/**
 * [CUSTOM 2026-11-23] the card art's file(s) as OperatorImage `art` resolves them right now (the install's picture, then the
 * manifest's), for ui/operatorWarm.js — the same outfit choice, outside a component.
 * @returns {string[]}
 */
export function operatorArtSrcs(chess, { ownerId, skin = null, golden = false } = {}) {
  const m = data.get('assets');
  if (!m || !chess) return [];
  const selected = shownSkinNow(chess.charId, { ownerId, skin });
  const big = chessArtUrl(m, chess, { golden, skin: selected, local: data.get('local') });
  const web = chessArtUrl(m, chess, { golden, skin: selected, web: true });
  return [big, web].filter((u, i, a) => u && a.indexOf(u) === i);
}

/**
 * [CUSTOM 2026-11-28] (owner: "the operator card art position in game for outfits are not positioned correctly") the outfit
 * a card's operator is DRAWN in — the owner's latest public choice, this browser's own for an own card, 设置「显示其他玩家的
 * 皮肤」 (ui/skins.js ownerSkin) — the one OperatorImage / OperatorDynArt show. Anything placed with the picture (the battle
 * card's placement: ui/detailPanel.js BannerArt, the warm-up's crop: ui/operatorWarm.js) takes this outfit, not the card's
 * `skin` field: a shop or bench card has none (only a battle unit's snapshot carries one), so the outfit's picture was laid
 * out with the operator's own placement.
 */
export function shownSkinNow(charId, { ownerId, skin = null } = {}) {
  const s = store.get();
  return ownerSkin(charId, { ownerId, skin, myId: s.me?.playerId, players: s.match?.public?.players || [],
    localSkins: skinsStore.get().skins || {}, otherSkins: settingsStore.get().otherSkins });
}
/** [CUSTOM 2026-11-28] shownSkinNow as a hook (live: a choice or setting changed while the card is open). */
export function useShownSkin(charId, { ownerId, skin = null } = {}) {
  const localSkins = useStore((s) => s.skins, Object.is, skinsStore);
  const otherSkins = useStore((s) => s.otherSkins, Object.is, settingsStore);
  return useStore((s) => ownerSkin(charId, { ownerId, skin, myId: s.me.playerId, players: s.match.public?.players || [], localSkins, otherSkins }));
}

/** Owner-aware operator pictures, with live selection / settings updates even on an already open card.
 * `ownerId` omitted = local picker; null = unowned catalogue art. Callers resolve stand-ins / DIY first.
 * B6, maintainer option A (2026-10-18); docs/SKINS.md and §35.4. Model outfits retain their models.
 */
export function OperatorImage({ m, chess, ownerId, skin = null, portrait = false, avatarFallback = false,
  portraitClass, avatarClass, art: fullArt = false, golden = false, placed = null, ...props }) {
  useData('assets', 'local');
  m = data.get('assets') || m;
  const selected = useShownSkin(chess?.charId, { ownerId, skin });
  // `art`: the full-size illustration (the operator card's side banner), else the portrait (assetUrls chessArtUrl)
  // [CUSTOM 2026-11-22] the install's full-size picture (data/local-assets.json char/art) first, then the manifest's copy
  const big = fullArt ? chessArtUrl(m, chess, { golden, skin: selected, local: data.get('local') }) : null;
  const web = fullArt ? chessArtUrl(m, chess, { golden, skin: selected, web: true }) : null;
  const flat = html`<${Img} ...${props} src=${chessPortraitUrl(m, chess, { skin: selected })} class=${portraitClass ?? props.class} />`;
  // ([CUSTOM 2026-11-23] the full-size art scaled to its drawn size: ScaledImg)
  const scaled = big ? html`<${ScaledImg} ...${props} src=${big} class=${portraitClass ?? props.class}
    fallback=${web && web !== big ? html`<${ScaledImg} ...${props} src=${web} class=${portraitClass ?? props.class} fallback=${flat} />` : flat} />` : null;
  // ([CUSTOM 2026-11-25] `placed`: the card's placement plan (cropPlan) — the install's picture cropped and decoded ahead)
  if (big && placed) return html`<${CroppedArt} src=${big} plan=${placed} class=${props.class} fallback=${scaled} />`;
  if (big) return scaled;
  const art = portrait || fullArt ? chessPortraitUrl(m, chess, { skin: selected }) : null;
  const src = art || (!portrait || avatarFallback ? chessAvatarUrl(m, chess, { skin: selected }) : null);
  return html`<${Img} ...${props} src=${src} class=${art ? portraitClass ?? props.class : avatarClass ?? props.class} />`;
}

/**
 * [CUSTOM 2026-11-28] (owner: "there are live 2d skins as well, i want those as well") the animated illustration over the
 * full-size picture OperatorImage `art` shows — the same outfit choice (owner-aware, live) —, laid out as that picture is
 * (`class` / `style`); nothing when the picture has no animation or 设置「播放动态立绘」 is off (ui/dynArt.js).
 */
export function OperatorDynArt({ chess, ownerId, skin = null, golden = false, class: cls, style, clip = null }) {
  useData('assets', 'local');
  const selected = useShownSkin(chess?.charId, { ownerId, skin });
  const art = chess ? chessDynArt(data.get('assets'), chess, { golden, skin: selected, local: data.get('local') }) : null;
  return art ? html`<${DynArt} art=${art} class=${cls} style=${style} clip=${clip} />` : null;
}

/** Official UI sprite by 'group/key' with a fallback. */
export function Sprite({ k, class: cls, fallback = null }) {
  // ([CUSTOM 2026-12-06] a HUD sprite's sharp copy once it is ready — ui/hdSprites.js; the others as they are)
  useHdSprites();
  return html`<${Img} src=${hd(uiUrl(data.get('assets'), k))} class=${cx('sprite', cls)} fallback=${fallback} />`;
}

/** Official promotion phase from the resolved record's status (not its shop tier or normal / golden form). */
export function PromotionIcon({ m, phase, class: cls }) {
  if (!Number.isInteger(phase) || phase < 0 || phase > 2) return null;
  return html`<${Img} src=${uiUrl(m, `elite/elite_${phase}`)} class=${cls}
    fallback=${html`<small class=${cls}>E${phase}</small>`} />`;
}

/**
 * Official sprite from the local-client extraction (data/local-assets.json, DESIGN §13) with a fallback node when the
 * manifest / entry is missing or the image fails.
 * @param {{ group?: string, name: string, class?: string, fallback?: any }} props
 */
export function LocalSprite({ group = 'ui/battle', name, class: cls, fallback = null }) {
  return html`<${Img} src=${localAsset(group, name)} class=${cx('lsprite', cls)} fallback=${fallback} />`;
}

/**
 * Rich text (official markup) → spans. Newlines become <br>.
 * @param {{ text: any, class?: string, as?: string }} props
 */
export function RichText({ text, class: cls, as = 'span' }) {
  const segs = useMemo(() => parseRichText(text), [text]);
  // [CUSTOM 2026-11-22] a text with a term loads the glossary ahead of the tap (ui/termTip.js)
  const hasTerm = segs.some((s) => s.termId);
  useEffect(() => { if (hasTerm) data.load('terms'); }, [hasTerm]);
  const Tag = as;
  return html`<${Tag} class=${cx('rt', cls)}>${segs.map((s, i) => (s.br
    ? html`<br key=${i} />`
    : s.cls.length || s.term
      ? (s.termId
        // [CUSTOM 2026-11-22] (owner: tapping the blue word did nothing) a term opens its glossary card (ui/termTip.js)
        ? html`<span key=${i} class=${cx(s.cls.map((c) => rtClassName(c)), 'rt-term')} data-term=${s.termId} role="button" tabindex="0"
            onClick=${(e) => { e.stopPropagation(); openTermTip(s.termId, e.currentTarget); }}
            onKeyDown=${(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openTermTip(s.termId, e.currentTarget); } }}>${s.text}</span>`
        : html`<span key=${i} class=${cx(s.cls.map((c) => rtClassName(c)), s.term && 'rt-term')}>${s.text}</span>`)
      : s.text))}<//>`;
}

/** Golden (elite) chess? */
export const isGoldenPiece = (piece, chess) => !!(piece?.golden || chess?.isGolden || (typeof piece?.id === 'string' && /_b$/.test(piece.id) && piece.kind !== 'item'));

/**
 * Square unit thumbnail for a piece / chess / item / token / enemy: art + tier chip + elite frame.
 * @param {{ kind?: 'chess'|'item'|'token'|'enemy', id: string, golden?: boolean, size?: 'xs'|'sm'|'md'|'lg', tier?: number,
 *   showTier?: boolean, class?: string, dim?: boolean, badge?: any, title?: string, rec?: any, ownerId?: string|null, skin?: string|null }} props
 *   `rec`: the chess record to draw instead of the data's (a 自选 piece's composed record — 0.2.0, gameLogic/diy.js; a
 *   补位 stand-in's — gameLogic/standIn.js: drawn with a small 「替补」 mark in the corner)
 */
export function UnitThumb({ kind = 'chess', id, golden, size = 'md', tier, showTier = true, class: cls, dim = false, badge = null, title, rec = null, ownerId, skin = null, tokenTag = true }) {
  const m = data.get('assets');
  let src = null;
  let name = '';
  let t = tier;
  let si = null;
  if (kind === 'chess') {
    const c = rec || data.lookup('chess', id);
    si = rec && typeof rec.standInFor === 'string' && rec.standInFor ? rec : null;
    name = c?.name || '';
    t = t ?? c?.tier;
    golden = golden ?? !!c?.isGolden;
  } else if (kind === 'item') {
    const it = data.lookup('items', id);
    src = itemIconUrl(m, it);
    name = it?.name || '';
    t = t ?? it?.tier;
    golden = golden ?? !!it?.isGolden;
  } else if (kind === 'token') {
    const tk = data.lookup('tokens', id);
    src = tokenAvatarUrl(m, id);
    name = tk?.name || '';
  } else if (kind === 'enemy') {
    const e = data.lookup('enemies', id);
    src = enemyIconUrl(m, id);
    name = e?.name || '';
  }
  const glyph = [...(name || '?')][0] || '?';
  return html`<span class=${cx('uthumb', `uthumb--${size}`, `uthumb--${kind}`, golden && 'is-golden', dim && 'is-dim', t && `uthumb--t${Math.max(1, Math.min(6, t | 0))}`, cls)}
      title=${title ?? name}>
    <span class="uthumb__art">
      ${kind === 'chess'
        ? html`<${OperatorImage} m=${m} chess=${rec || data.lookup('chess', id)} ownerId=${ownerId} skin=${skin} fallback=${html`<span class="uthumb__glyph">${glyph}</span>`} />`
        : html`<${Img} src=${src} fallback=${html`<span class="uthumb__glyph">${glyph}</span>`} />`}
      ${kind === 'item' && golden ? html`<${EliteMark} />` : null}
    </span>
    ${showTier && t && kind !== 'enemy' && kind !== 'token' ? html`<${TierChip} tier=${t} golden=${golden && kind !== 'item'} size="sm" class="uthumb__tier" />` : null}
    ${kind === 'token' && tokenTag ? html`<span class="uthumb__tag">${tr('召唤')}</span>` : null}
    ${si ? html`<span class="uthumb__si" data-standin=${si.charId} aria-hidden="true">${tr('替补')}</span>` : null}
    ${badge}
  </span>`;
}

/** Thumbnail for an m.private Piece. */
export function PieceThumb({ piece, size = 'md', class: cls, badge }) {
  if (!piece) return null;
  return html`<${UnitThumb} kind=${piece.kind === 'item' ? 'item' : piece.kind === 'token' ? 'token' : 'chess'} id=${piece.id}
    golden=${!!piece.golden} tier=${piece.tier} size=${size} class=${cls} badge=${badge} />`;
}

/**
 * A regular gear centred in the 24×24 box (even-odd path): `teeth` trapezoid teeth (width tipW at the tip circle
 * rTip, rootW at the root circle rRoot; the first one straight up), arcs along both circles, and a round hole. The
 * settings button's gear (user playtest #5 item 8): the hand-written path it replaces had teeth of different sizes
 * and spacing on a rim that was not round (it bulged at 9 o'clock and was cut flat elsewhere) — a deformed icon.
 * @param {{ teeth?: number, rTip?: number, rRoot?: number, tipW?: number, rootW?: number, rHole?: number }} [o]
 */
export function gearPath({ teeth = 8, rTip = 10, rRoot = 7.4, tipW = 3.2, rootW = 4.4, rHole = 3.3 } = {}) {
  const c = 12;
  const f = (v) => String(Math.round(v * 100) / 100 + 0);
  const pt = (a, r) => `${f(c + r * Math.cos(a))} ${f(c + r * Math.sin(a))}`;
  const at = Math.asin(tipW / 2 / rTip), ar = Math.asin(rootW / 2 / rRoot), step = (2 * Math.PI) / teeth;
  let d = `M${pt(-Math.PI / 2 - ar, rRoot)}`;
  for (let i = 0; i < teeth; i++) {
    const t = -Math.PI / 2 + i * step;
    d += `L${pt(t - at, rTip)}A${f(rTip)} ${f(rTip)} 0 0 1 ${pt(t + at, rTip)}L${pt(t + ar, rRoot)}`
      + `A${f(rRoot)} ${f(rRoot)} 0 0 1 ${pt(t + step - ar, rRoot)}`;
  }
  return `${d}ZM${f(c)} ${f(c - rHole)}A${f(rHole)} ${f(rHole)} 0 1 0 ${f(c)} ${f(c + rHole)}`
    + `A${f(rHole)} ${f(rHole)} 0 1 0 ${f(c)} ${f(c - rHole)}Z`;
}

/** Extra 24×24 glyphs used by the in-match HUD (original shapes). */
export const GLYPHS = Object.freeze({
  gear: gearPath(),
  eye: 'M12 5c5 0 9 4.5 10 7-1 2.5-5 7-10 7S3 14.5 2 12c1-2.5 5-7 10-7zm0 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
  emote: 'M8.2 2h7.6L22 8.2v7.6L15.8 22H8.2L2 15.8V8.2zM8.5 8.5v3h2v-3zm5 0v3h2v-3zM7.8 14.2a5.5 5.5 0 0 0 8.4 0l-1.5-1.3a3.5 3.5 0 0 1-5.4 0z',
  dp: 'M13 2 4 13.5h6.2L9 22l11-12.5h-6.4z',
  skull: 'M12 2a8.5 8.5 0 0 0-5 15.4V21h3v-2h1v2h2v-2h1v2h3v-3.6A8.5 8.5 0 0 0 12 2zM8.5 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm7 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  sell: 'M12 2 3 7v10l9 5 9-5V7zm-1 5h2v2.1c1.3.3 2.3 1.2 2.4 2.4h-2c-.1-.4-.6-.7-1.4-.7-.9 0-1.3.3-1.3.7 0 .4.3.6 1.6.9 1.9.4 3.2 1 3.2 2.6 0 1.2-1 2.1-2.5 2.4V19h-2v-1.6c-1.4-.3-2.5-1.2-2.6-2.6h2c.1.5.7.9 1.6.9 1 0 1.5-.3 1.5-.8 0-.4-.4-.6-1.8-.9-1.8-.4-3-1-3-2.5 0-1.2 1-2 2.3-2.3z',
  trash: 'M9 2h6l1 2h4v2H4V4h4zM5 7h14l-1.2 15H6.2zm4 3v9h2v-9zm4 0v9h2v-9z',
  back: 'M10 5 3 12l7 7 1.4-1.4L6.8 13H21v-2H6.8l4.6-4.6z',
  flag: 'M5 2h2v20H5zm3 1h11l-2.5 4.5L19 12H8z',
  target: 'M11 2h2v3.1A7 7 0 0 1 18.9 11H22v2h-3.1A7 7 0 0 1 13 18.9V22h-2v-3.1A7 7 0 0 1 5.1 13H2v-2h3.1A7 7 0 0 1 11 5.1zm1 5a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4z',
});

/** Extra HUD glyph. */
export function GIcon({ name, class: cls, title }) {
  const d = GLYPHS[name];
  if (!d) return html`<${Icon} name=${name} class=${cls} title=${title} />`;
  return html`<svg class=${cx('icon', cls)} viewBox="0 0 24 24" width="1em" height="1em" aria-hidden=${title ? undefined : 'true'} focusable="false">
    ${title ? html`<title>${title}</title>` : null}<path d=${d} fill-rule="evenodd" /></svg>`;
}

/**
 * How long an LP count-down takes, whatever the loss: the game's 0.8 s (AutoChessBattlePlayerStatusItemView
 * `_hpTweenDuration` in [uc]autochessbattle.ab; owner's request 2026-11-20 — was the 1 s of 2026-10-31).
 */
export const LP_COUNT_MS = 800;

/**
 * [CUSTOM] One count-down step: the delay before the next 1-point step of a count that started at `start` and stands
 * at `from`, going down to `to`. The official curve (owner's report 2026-11-06: quicker at first, slower at the end):
 * the player list's HP number is a DOTween number tween (AutoChessBattlePlayerStatusItemView._PlayHpTweenIfNeed →
 * TweenUtils.TweenNumStr) whose NumStrOptions.easeType is left 0 = Ease.Unset, i.e. DOTween's default Ease.OutQuad —
 * shown(t) = start − n·(1 − (1 − t/T)²), n = start − to, rounded to whole points [ASSUMED: the rounding; DOTween's int
 * tween rounds]. So the number shows start − k from t_k = T·(1 − √(1 − (k − ½)/n)), and the last point lands at
 * T·(1 − √(½/n)) — the tween's tail moves less than half a point. T = LP_COUNT_MS (the user's 1 s of 2026-10-31; the
 * official duration is a prefab value, _hpTweenDuration, not in the sources).
 */
export function lpCountStepMs(from, to, start = from) {
  const n = Math.max(1, start - to);
  const k = Math.max(1, Math.min(n, start - from + 1));   // the step about to be taken (1 … n)
  const at = (j) => (j <= 0 ? 0 : 1 - Math.sqrt(Math.max(0, 1 - (j - 0.5) / n)));
  return Math.max(1, Math.round(LP_COUNT_MS * (at(k) - at(k - 1))));
}

/**
 * [CUSTOM 2026-11-25] (owner: "make the lp drain count 0.8s (current) but make the number red for 1.5s") how long the LP
 * number stays red from the start of a drop: the count itself keeps LP_COUNT_MS, the red lasts this long (or the count's
 * own length, were that longer).
 */
export const LP_RED_MS = 1500;
/** [CUSTOM 2026-11-27] The red of an instant drop (LpTower `instant`, a boss fight): under a second, one flash per point. */
export const LP_RED_MS_INSTANT = 600;
/**
 * [CUSTOM 2026-11-27] (owner: "the red lp loss below player name has 0.8 number count speed and 1.5 red number duration,
 * decrease to 1.2 red number") the player list's LP (LpTower size 'sm', ui/teamPanel.js) stays red this long; the top
 * bar keeps LP_RED_MS. The count itself keeps LP_COUNT_MS everywhere.
 */
export const LP_RED_MS_LIST = 1200;

/**
 * [CUSTOM] The LP number on screen: `target` itself, except that a drop while `key` (whose LP it is) stays the same
 * counts down 1 by 1 to it. A rise, a new key, a null key or an unknown value shows at once.
 * → { shown, red, start, seq }: `red` while the drop's LP_RED_MS runs; `start` the number the latest drop counts from,
 * `seq` that drop's serial (one per drop).
 */
// [CUSTOM 2026-11-27] (owner: "Ensure during boss fight, that the timer, -N, LP, flashes when number decrease, all sync")
// `instant`: a drop shows at once — the number, its red flash and the drop's seq (the −N tick's pop) on the same frame —
// instead of counting down a point at a time after it
function useCountDown(target, key, redMs = LP_RED_MS, instant = false) {
  const [shown, setShown] = useState(target);
  const [, bump] = useState(0);
  const st = useRef({ key, shown: target, start: target, to: target, redUntil: 0, seq: 0 });
  if (key == null || st.current.key !== key || !Number.isFinite(target) || !Number.isFinite(st.current.shown) || target > st.current.shown) {
    if (st.current.key !== key) st.current.redUntil = 0;
    st.current.key = key;
    st.current.shown = target;
  }
  // a new drop starts a new eased count from the number on screen (and its red time)
  if (st.current.to !== target) {
    const drop = Number.isFinite(target) && Number.isFinite(st.current.shown) && target < st.current.shown;
    st.current.to = target;
    st.current.start = st.current.shown;
    if (drop) { st.current.redUntil = Date.now() + redMs; st.current.seq += 1; }
    if (drop && instant) st.current.shown = target;
  }
  useEffect(() => {
    const cur = st.current.shown;
    if (!Number.isFinite(cur) || !Number.isFinite(target) || cur <= target) {
      if (shown !== target) setShown(target);
      return undefined;
    }
    const id = setTimeout(() => {
      st.current.shown = Math.max(target, cur - 1);
      setShown(st.current.shown);
    }, lpCountStepMs(cur, target, st.current.start));
    return () => clearTimeout(id);
  }, [target, key, shown]);
  const left = st.current.redUntil - Date.now();
  useEffect(() => {
    if (!(left > 0)) return undefined;
    const id = setTimeout(() => bump((n) => n + 1), left + 16);
    return () => clearTimeout(id);
  }, [st.current.redUntil]);
  return { shown: st.current.shown, red: left > 0, start: st.current.start, seq: st.current.seq };
}

/**
 * Green LP tower + number. `pending` (> 0): the loss the running battle's leaks will cost at settlement (user
 * playtest #3 item 2) — the number keeps the settled LP (owner-approved #479 / #504),
 * shown in red with a −N tick that pops again on every change (keyed); `note` a
 * small tag after it (联防中); `tip` the title text.
 * [CUSTOM 2026-11-25] (owner: "make the pending lp loss count live on the left side beside players lp" / "move pending
 * enemies count at top bar to beside lp and pending lp on the right") `pendLeft`: the −N tick before the LP; `after`: what
 * follows the LP (the top bar's ×N escaped-enemy tag). (owner: "during boss fight have the red pending lp loss counter be
 * the live lp drain counter … this ones counts up at the same time") `drainFrom`: the LP the boss fight started with —
 * the tick shows the loss since then, counting up step for step with the number counting down.
 * @param {{ value: any, size?: 'sm'|'md'|'lg', class?: string, tone?: string|null, pending?: number, note?: string|null, tip?: string|null,
 *   count?: any, pendLeft?: boolean, drainFrom?: number|null, after?: any }} props
 */
// [CUSTOM 2026-11-27] (owner: "For LP have the same fading color style as running man but the green color") `plate`: the
// tower and the number in one .lp__plate (the player list draws the leak tag's feathered plate behind it, in green)
export function LpTower({ value, size = 'md', class: cls, tone, pending = 0, note = null, tip = null, count = null, pendLeft = false, drainFrom = null, before = null, after = null, plate = false, instant = false }) {
  const ok = Number.isFinite(value);
  // [CUSTOM] (user request 2026-10-13) the number is the real 生命值 — a pending loss never moves it (the −N tag
  // carries it); `count` (whose LP this is): a drop of the real value counts down 1 by 1 (useCountDown)
  // (an instance either always passes `count` or never does: the hooks run only for the counting ones)
  // ([CUSTOM 2026-11-27] instant drops flash red for LP_RED_MS_INSTANT: shorter than the boss drain's 1 s step, so each
  // point lost flashes on its own instead of one long red)
  const cd = count != null ? useCountDown(ok ? value : null, count, instant ? LP_RED_MS_INSTANT : size === 'sm' ? LP_RED_MS_LIST : LP_RED_MS, instant) : null;
  const shown = cd ? cd.shown : value;
  const counting = ok && (shown !== value || !!cd?.red);
  const drain = ok && Number.isFinite(drainFrom);
  // [CUSTOM 2026-11-27] (owner: "The -N during boss fight the number change is out of sync with the flash timing") the drain
  // tick shows the whole drop at once — drainFrom less the real value, not the number counting down 1 by 1 — so its number
  // changes on the same frame as its pop (keyed by the drop below); was: it popped at the drop, then crept up a point at a
  // time with the counting LP, after the flash had gone
  const p = drain ? Math.max(0, Math.trunc(drainFrom - value))
    : ok && Number(pending) > 0 ? Math.min(value, Math.trunc(Number(pending))) : 0;
  // (the drain tick pops once per drop — keyed by the drop —, not at each of its 1-point steps)
  const pend = p > 0 ? html`<span key=${drain ? `d${cd?.seq ?? 0}` : p} class=${cx('lp__pend', 'num', drain && 'is-drain')}
      aria-label=${drain ? `${tr('已流失')} ${p}` : tr('结算时扣除 {p}', { p })}>−${p}</span>` : null;
  return html`<span class=${cx('lp', `lp--${size}`, tone && `lp--${tone}`, p > 0 && !drain && 'is-pending', counting && 'is-counting', pendLeft && 'is-pend-left', cls)} title=${tip || tr('目标生命值')}
      data-pending=${p > 0 && !drain ? p : null}>
    ${before}
    ${pendLeft ? pend : null}
    ${plate ? html`<span class="lp__plate">${lpCore(ok, counting, shown, value, true)}</span>` : lpCore(ok, counting, shown, value)}
    ${pendLeft ? null : pend}
    ${note ? html`<span class="lp__note">${note}</span>` : null}
    ${after}
  </span>`;
}

/**
 * [CUSTOM 2026-11-27] (owner: "Idk the icon just looks so fuzzy, can you make the shape sharper") on the plate the tower is
 * icon_hp's own 12 × 19 pixel shape traced as a vector — the crown with its two notches, the band, the body flaring at the
 * foot — so it stays sharp at any size (the 12 × 19 sprite was scaled up 1.5–3 × and blurred).
 */
const LP_TOWER_PATH = 'M0 0H3V1H4V0H10V1H11V0H12V5H0Z M1 6H11V7H10V8H2V7H1Z M2 9H10V15.5L11 16V19H1V16L2 15.5Z';
/** LpTower's tower icon and number (in or out of its plate; `vec`: the traced tower). */
function lpCore(ok, counting, shown, value, vec = false) {
  const icon = vec
    ? html`<svg class="lp__icon lp__icon--vec" viewBox="0 0 12 19" aria-hidden="true"><path d=${LP_TOWER_PATH} /></svg>`
    : html`<${Sprite} k="hudPanel/icon_hp" class="lp__icon" fallback=${html`<${Icon} name="rook" class="lp__icon" />`} />`;
  return html`${icon}<b class="num lp__val">${ok ? Math.max(0, counting ? shown : value) : '--'}</b>`;
}

/** Coin glyph (three stacked gold triangles). */
export function CoinGlyph({ class: cls }) {
  return html`<svg class=${cx('coin-glyph', cls)} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M12 3.5 16.2 10H7.8z" /><path d="M7 11.5 11.2 18H2.8z" /><path d="M17 11.5 21.2 18h-8.4z" />
  </svg>`;
}

/** Bond glyph image (white mask tinted by CSS) or first-letter fallback. */
export function BondGlyph({ bondId, class: cls }) {
  const b = data.lookup('bonds', bondId);
  const src = bondIconUrl(data.get('assets'), bondId);
  return html`<span class=${cx('bglyph', cls)} title=${b?.name || bondId}>
    <${Img} src=${src} fallback=${html`<span class="bglyph__txt">${[...(b?.name || '?')][0]}</span>`} />
  </span>`;
}

/** Band (strategy) icon. */
export function BandIcon({ bandId, class: cls, size = 'md' }) {
  const b = data.lookup('bands', bandId);
  return html`<span class=${cx('bandicon', `bandicon--${size}`, cls)} title=${b?.name || ''}>
    <${Img} src=${bandIconUrl(data.get('assets'), bandId)} fallback=${html`<span class="bandicon__txt">${[...(b?.name || '?')][0]}</span>`} />
  </span>`;
}

/** Item (equipment) icon with tier chip. */
export function ItemIcon({ itemId, class: cls, size = 'md', showTier = true }) {
  return html`<${UnitThumb} kind="item" id=${itemId} size=${size} class=${cls} showTier=${showTier} />`;
}

/** Tooltip-wrapped help text with rich markup. */
export function RichTip({ text, children, placement = 'top' }) {
  return html`<${Tooltip} text=${text ? html`<${RichText} text=${text} />` : null} placement=${placement}>${children}<//>`;
}

/**
 * [CUSTOM 2026-12-04] (owner: "the star will be a little bookmark on the top right of the circle") the 主盟约 bookmarks
 * on a bond disc (BondDisc `mark`): one ribbon per player who starred the bond, in the player's seat colour, the viewer's
 * own first (and larger), at most 4. [CUSTOM 2026-12-10] (owner: "the starring thing for bookmarking is too unintuitive
 * because you don't know which color you are … the bookmark shape can stay actually, just replace star with player
 * icon") each ribbon carries the player's avatar (PlayerAvatar) where the star was. (Moved here from components.js.)
 * @param {{ players?: Array<{ playerId: string, seat?: number, name?: string, isBot?: boolean }>, myId?: string|null }} props
 */
export function BondMarks({ players = [], myId = null }) {
  if (!players.length) return null;
  const list = players.slice().sort((a, b) => (b.playerId === myId) - (a.playerId === myId) || (a.seat | 0) - (b.seat | 0)).slice(0, 4);
  return html`<span class="bond-marks" aria-label=${tr('{names} 的主盟约', { names: list.map((p) => p.name || '').join('、') })}>
    ${list.map((p, i) => html`<i key=${p.playerId} class=${cx('bond-mark', p.playerId === myId && 'is-me', p.isBot && 'is-bot')}
      style=${`--seat-hue:${[162, 196, 38, 280][((p.seat | 0) % 4 + 4) % 4]};--i:${i}`}><${PlayerAvatar} player=${p} size="sm" class="bond-mark__pa" /></i>`)}
  </span>`;
}

/**
 * Seat-coloured player avatar: [CUSTOM 2026-11-20] the player's portrait (ui/playerAvatar.js usePlayerPortrait: the chosen
 * avatar, else the seat card operator's icon), else the band icon when a band is picked, else glyph/robot. `animated`: a
 * dynamic avatar plays (the strategy draft; [CUSTOM 2026-11-22] the in-match team panel, owner's request); elsewhere in a
 * match its picture stands in (one WebGL canvas per avatar is too many beside the battlefield's).
 * @param {{ player: any, size?: 'sm'|'md', self?: boolean, class?: string, animated?: boolean }} props
 */
export function PlayerAvatar({ player, size = 'md', self = false, class: cls, animated = false }) {
  const portrait = usePlayerPortrait(player);
  const [dynBad, setDynBad] = useState(false);
  const src = portrait?.src || (player?.bandId ? bandIconUrl(data.get('assets'), player.bandId) : null);
  const dyn = animated && portrait?.files && !dynBad;
  const glyph = [...(player?.name || '').trim()][0] || '?';
  const dead = player?.alive === false || player?.status === 'dead';
  const left = player?.status === 'left';
  const hue = [162, 196, 38, 280][((player?.seat | 0) % 4 + 4) % 4];
  return html`<span class=${cx('pavatar', `pavatar--${size}`, self && 'is-self', dead && 'is-dead', left && 'is-left', player?.isBot && 'is-bot',
      player?.connected === false && !player?.isBot && 'is-offline', portrait && 'has-portrait', cls)} style=${`--seat-hue:${hue}`}>
    <span class="pavatar__img">
      ${dyn ? html`<${DynAvatar} files=${portrait.files} onFail=${() => setDynBad(true)} />`
        : html`<${Img} src=${src} fallback=${player?.isBot ? html`<${Icon} name="robot" class="pavatar__bot" />` : html`<span class="pavatar__glyph">${glyph}</span>`} />`}
    </span>
    ${dead ? html`<span class="pavatar__x" aria-label=${tr('已淘汰')}><${Icon} name="close" /></span>` : null}
    ${left ? html`<span class="pavatar__door" aria-label=${tr('已离开')}><${Icon} name="exit" /></span>` : null}
  </span>`;
}
