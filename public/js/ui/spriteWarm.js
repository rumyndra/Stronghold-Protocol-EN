// [CUSTOM 2026-11-25] (owner: "the first time operator is clicked, frame drop … find the reason" — "I want no art delay no
// lag spike") the first tap on an operator was the first time the page drew the operator card and the folded shop: their
// sprites (the card's HP slider, black plates, skill tags, class / elite icons, the 特质 plate; the folded shop's tab,
// shadow and robot matte …) were fetched and decoded right then, in the frame the card opened. This loads and decodes them
// once in the prep's quiet moments, and keeps the decoded images referenced (the CSS that draws them later finds them in
// the page's image cache, already decoded).
import { localAsset, data } from '../data.js';
import { uiUrl } from './assetUrls.js';
import { SHOP_SPRITES, SHOP_FX } from './shopBar.js';

const kept = new Set();   // url → kept decoded (the Image objects stay referenced in `imgs`)
const imgs = [];
const queue = [];
let busy = false;

/** The URLs the operator card and the folded shop draw (those the install has). */
export function cardSpriteUrls() {
  const BC = 'ui/battlecommon', AB = 'ui/battle';
  const out = [];
  const add = (u) => { if (typeof u === 'string' && u) out.push(u); };
  for (const n of ['slider_hp_back', 'slider_hp_fill', 'sprite_hp_thumb', 'black_back', 'light_black_over_black_back', 'btn_bg_black',
    'image_skill_tag_bkg', 'image_skill_duration_bkg', 'icon_evolve_0', 'icon_evolve_1', 'icon_evolve_2']) add(localAsset(BC, n));
  for (const p of ['pioneer', 'warrior', 'tank', 'sniper', 'caster', 'medic', 'support', 'special', 'token', 'trap']) add(localAsset(BC, `icon_profession_${p}_lighten`));
  for (const n of ['acbattle_img_bg_bond_desc', 'acbattle_img_bond_title', 'icon_sell']) add(localAsset(AB, n));
  for (const n of Object.values(SHOP_SPRITES)) add(localAsset(AB, n));
  for (const [g, n] of Object.values(SHOP_FX)) add(localAsset(g, n));
  const m = data.get('assets');
  for (let tier = 1; tier <= 6; tier++) add(uiUrl(m, `shopCard/img_chess_level_${tier}`));
  return [...new Set(out)];
}

/** Loads and decodes `urls` (each once per page), a few at a time in idle moments. */
export function warmSprites(urls) {
  if (typeof Image !== 'function') return;
  for (const u of Array.isArray(urls) ? urls : []) if (typeof u === 'string' && u && !kept.has(u)) { kept.add(u); queue.push(u); }
  pump();
}

function pump() {
  if (busy || !queue.length) return;
  busy = true;
  const idle = globalThis.requestIdleCallback;
  const go = () => {
    const batch = queue.splice(0, 4);
    Promise.all(batch.map((u) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = u;
      imgs.push(img);
      return typeof img.decode === 'function' ? img.decode().catch(() => {}) : null;
    })).finally(() => { busy = false; pump(); });
  };
  if (typeof idle === 'function') idle(go, { timeout: 1000 }); else setTimeout(go, 100);
}
