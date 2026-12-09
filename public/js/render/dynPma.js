// render/dynPma.js — [CUSTOM 2026-12-01] the animated illustrations' premultiplied atlas pages (moved out of
// render/dynIllust.js as it was, so the illustrations' worker — render/dynWorker.js — loads it without the page's
// modules).

/**
 * [CUSTOM 2026-11-28] (owner: "theres some weird lines on rosmontis l2d") some illustrations' atlas pages hold
 * PREMULTIPLIED colour (迷迭香 拥抱新生, 陈 / 年 / 令 精英二 … — about one in five; their .atlas does not say so). PIXI
 * premultiplies every page again on upload, which darkens each part's soft edge: a grey line wherever two parts of the
 * picture overlap. A page counts as premultiplied when almost none of its half-transparent texels is brighter than its
 * own alpha (measured on the install: ≤ 6 % on those pages, ≥ 21 % on every straight one); such a page is uploaded as it
 * is (decoded without premultiplying, alphaMode PMA). Once per page; best effort (a page it cannot read stays as it was).
 * @returns {Promise<number>} pages changed
 */
const PMA_MAX = 0.12, PMA_SIDE = 192;
export function looksPremultiplied(rgba) {
  let semi = 0, over = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a <= 20 || a >= 200) continue;
    semi++;
    if (Math.max(rgba[i], rgba[i + 1], rgba[i + 2]) > a + 8) over++;
  }
  return semi >= 200 && over / semi < PMA_MAX;
}
/**
 * [CUSTOM 2026-12-02] (owner: "l2d appear … jagged … if the mouth is like a thin black line parts of it would cut out")
 * the illustrations' atlas pages are mipmapped. Every .atlas of the install says `filter: Linear,Linear` (pixi-spine:
 * plain linear sampling, no mipmaps), but an illustration — a ~2048 px square of art — is shown at a few hundred
 * screen px: each screen pixel then samples ONE spot of a 2.5–5× larger texture, the texels between are skipped, and a
 * line a texel or two wide (a mouth, an outline) breaks up and flickers as the art moves. The still picture is scaled
 * down by the browser from all of its pixels. With mipmaps the GPU reads a level made at the size drawn (trilinear).
 * Cost: a third more texture memory per page, built once on upload. DYN_MIPMAP.on: the switch (dev pages).
 */
export const DYN_MIPMAP = { on: true };
function smoothPage(PIXI, bt) {
  if (!DYN_MIPMAP.on || bt._spMip || !PIXI.MIPMAP_MODES) return;
  bt._spMip = true;
  bt.mipmap = PIXI.MIPMAP_MODES.ON;   // (WebGL 2: any size; WebGL 1: a power-of-two page only — PIXI's own rule)
  bt.scaleMode = PIXI.SCALE_MODES.LINEAR;
  bt.update();
}

export async function fixPmaPages(PIXI, spineData) {
  const pages = new Set();
  for (const skin of spineData?.skins || []) {
    for (const slot of skin.attachments || []) {
      for (const k of Object.keys(slot || {})) { const bt = slot[k]?.region?.texture?.baseTexture; if (bt && !bt._spPmaSeen) pages.add(bt); }
    }
  }
  let n = 0;
  for (const bt of pages) {
    bt._spPmaSeen = true;
    try { smoothPage(PIXI, bt); } catch (e) { console.warn('[dyn illust] mipmaps', e); }
    try {
      const src = bt.resource?.source, url = bt.resource?.url || bt.resource?.src || src?.src || bt.cacheId;
      // ([CUSTOM 2026-12-01] in the illustrations' worker — render/dynWorker.js — the page is read on an OffscreenCanvas)
      const c = typeof document !== 'undefined' ? document.createElement('canvas') : typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(PMA_SIDE, PMA_SIDE) : null;
      if (!src || !c) continue;
      c.width = PMA_SIDE; c.height = PMA_SIDE;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingEnabled = false;
      g.drawImage(src, 0, 0, PMA_SIDE, PMA_SIDE);
      if (!looksPremultiplied(g.getImageData(0, 0, PMA_SIDE, PMA_SIDE).data)) continue;
      if (typeof url !== 'string' || typeof createImageBitmap !== 'function') continue;
      const bmp = await createImageBitmap(await (await fetch(url)).blob(), { premultiplyAlpha: 'none' });
      // (a base texture's resource is set once: the page's own resource gets the new bitmap)
      const res = bt.resource;
      res.source = bmp;
      if ('bitmap' in res) res.bitmap = bmp;
      res.alphaMode = PIXI.ALPHA_MODES.PMA;
      bt.alphaMode = PIXI.ALPHA_MODES.PMA;
      bt.update();
      n++;
    } catch (e) { console.warn('[dyn illust] premultiplied page', e); }
  }
  return n;
}
