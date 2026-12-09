// [CUSTOM 2026-11-23] (owner: "Something about interacting with an operator for the first time causes the camera movement
// to feel stuttery … Every subsequent interaction with that operator no longer gets stutters" — "Yes") the first tap on an
// operator loaded what its card shows — the full-size art (scaled down: gameComponents.js scaledArtUrl) and its 选中干员
// voice line (audio.preloadVoice) — while the camera turned to make room for the card. This makes them ahead, during
// the prep (screens/game.js): the operators on the own board and bench and in the shop, one at a time when the page has
// a quiet moment (requestIdleCallback, a short gap between them [ASSUMED] GAP_MS), each operator once per page — [CUSTOM
// 2026-11-25] (owner: "operator cards art loads in too slow first time per round") again once the art cache has dropped
// its picture, and at the size the card draws its placed art (gameComponents.js cardArtCssWidth).
import { data } from '../data.js';
import { audio } from '../audio.js';
import { operatorArtSrcs, scaledArtUrl, artPxFor, cardArtCssWidth, artCached, cropPlan, croppedArt, cropCached, shownSkinNow } from './gameComponents.js';
import { chessArtLayout, chessDynArt } from './assetUrls.js';
import { settingsStore } from './settingsStore.js';
import { liveArtOn } from './dynArt.js';

const GAP_MS = 120;
const done = new Map();   // key → the [src, px] it was warmed at (null: nothing to scale)
const queued = new Set();
const queue = [];
let busy = false;

/**
 * @param {Array<{ chessId: string, ownerId?: any, skin?: string|null, golden?: boolean }>} list
 */
export function warmOperators(list) {
  for (const e of Array.isArray(list) ? list : []) {
    if (!e || typeof e.chessId !== 'string') continue;
    const key = `${e.chessId}|${e.ownerId ?? ''}|${e.skin ?? ''}|${e.golden ? 1 : 0}`;
    // (warmed once per page — again when the art cache has since dropped its picture)
    const was = done.get(key);
    // ([CUSTOM 2026-11-25] a placed picture: its decoded crop, gameComponents.js croppedArt — again after a resize too)
    const kept = (w) => (w[2] ? cropCached(w[0], cropPlan(w[2])) : artCached(w[0], w[1]));
    if (queued.has(key) || (done.has(key) && (!was || kept(was)))) continue;
    queued.add(key);
    queue.push({ ...e, key });
  }
  pump();
}

function pump() {
  if (busy || !queue.length) return;
  busy = true;
  const idle = globalThis.requestIdleCallback;
  const go = () => {
    const e = queue.shift();
    Promise.resolve(e ? warmOne(e) : null).catch(() => {}).finally(() => {
      setTimeout(() => { busy = false; pump(); }, GAP_MS);
    });
  };
  if (typeof idle === 'function') idle(go, { timeout: 1500 }); else setTimeout(go, 200);
}

async function warmOne(e) {
  queued.delete(e.key);
  const chess = data.lookup('chess', e.chessId);
  if (!chess) { done.set(e.key, null); return; }
  const voice = chess.assets?.voice || chess.charId;
  // ([CUSTOM 2026-11-28] the line of the outfit the card will show, when that outfit has its own voice)
  if (voice && !done.has(e.key)) audio.preloadVoice(voice, 'select', audio.skinFor?.(voice, e.ownerId, e.skin ?? null) ?? null);
  const [src] = operatorArtSrcs(chess, { ownerId: e.ownerId, skin: e.skin ?? null, golden: !!e.golden });
  // (the card draws a placed picture at its placement's width: scaled to that, or the card scales it again on the tap)
  // ([CUSTOM 2026-11-28] the placement of the outfit the card draws — shownSkinNow, the picture's own choice)
  const lay = chessArtLayout(data.get('assets'), chess, { golden: !!e.golden, skin: shownSkinNow(chess.charId, { ownerId: e.ownerId, skin: e.skin ?? null }), local: data.get('local'), battle: true });
  const px = artPxFor(cardArtCssWidth(lay));
  done.set(e.key, src ? [src, px, lay] : null);
  // [CUSTOM 2026-11-25] (owner: "I want no art delay no lag spike") a placed picture is decoded and cropped to what the
  // card shows (gameComponents.js croppedArt): the card then draws it before its first paint
  const plan = lay ? cropPlan(lay) : null;
  if (src && plan) await croppedArt(src, plan);
  else if (src) await scaledArtUrl(src, px);
  // [CUSTOM 2026-11-28] (owner: "everytime click on a live 2d, the operator card opening the live2d art i think is what is
  // causing a stutter") the card's animated illustration too, when they play (设置「播放动态立绘」): skeleton parsed, its
  // pages and effect textures on the GPU (render/dynIllust.js warmDynIllust) — the tap then only builds it
  if (liveArtOn(settingsStore.get())) {
    const dyn = chessDynArt(data.get('assets'), chess, { golden: !!e.golden, skin: shownSkinNow(chess.charId, { ownerId: e.ownerId, skin: e.skin ?? null }), local: data.get('local') });
    if (dyn?.dyn) await import('../render/dynIllust.js').then((m) => m.warmDynIllust(dyn.dyn, { worker: settingsStore.get().gfx?.cpuThreads !== false })).catch(() => {});
  }
}
