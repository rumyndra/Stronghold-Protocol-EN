// render/halfLayer.js — [CUSTOM 2026-11-26] (owner: "draw effects at half resolution is probably not noticeable. make that
// a toggle") 设置「画面预设」 特效半分辨率 (public/js/graphics.js halfFx): a whole effect layer drawn into a render texture at half
// the field's resolution each frame, and that texture drawn where the layer was. Soft, glowing effects look the same
// stretched back up; a quarter of their pixels are filled.
//   Only layers that are not sorted in between the units can go this way: the official effects' ground and over-the-units
// layers (ofx: their additive mode already leaves the canvas alpha alone, and normal is premultiplied — the texture
// composited premultiplied gives the same picture as drawing them on the field) and the field's own effects' normal and
// additive layers (the additive one composited additively). An official effect that sorts with the units (in the units
// layer: most operator-attached skill effects) stays at full resolution.
//   The field's world / layer containers carry no transform of their own (render/app.js), so the layer is drawn as a root
// into a texture the size of the screen and that texture sits at (0, 0).

/** The share of the field's resolution the layers draw at. */
export const HALF_FX_SCALE = 0.5;

export class HalfLayer {
  /**
   * @param {any} P PIXI
   * @param {any} renderer the field's renderer
   * @param {any} layer the container drawn at half resolution
   * @param {{ blend: number }} o the blend mode the texture is drawn with
   */
  constructor(P, renderer, layer, o) {
    this.P = P;
    this.renderer = renderer;
    this.layer = layer;
    this.blend = o.blend;
    this.on = false;
    this.rt = null;
    this.sprite = null;
  }

  /** Turn the half-resolution path on or off (off: the layer draws itself, as before). */
  set(on) {
    on = !!on;
    if (on === this.on) return;
    this.on = on;
    if (!on) {
      this.layer.renderable = true;
      if (this.sprite) this.sprite.visible = false;
      return;
    }
    if (!this.sprite) {
      const parent = this.layer.parent;
      if (!parent) { this.on = false; return; }
      this.rt = this.P.RenderTexture.create({ width: 1, height: 1, resolution: 1 });
      this.sprite = new this.P.Sprite(this.rt);
      this.sprite.blendMode = this.blend;
      parent.addChildAt(this.sprite, parent.getChildIndex(this.layer) + 1);
    }
    this.sprite.visible = true;
    this.layer.renderable = false;
  }

  /** Draw the layer into its texture (once a frame, before the field renders). @param {number} w @param {number} h CSS px */
  update(w, h) {
    if (!this.on || !this.rt) return;
    const res = Math.max(0.25, (this.renderer.resolution || 1) * HALF_FX_SCALE);
    if (this.rt.width !== w || this.rt.height !== h || this.rt.baseTexture.resolution !== res) {
      this.rt.baseTexture.setResolution(res);
      this.rt.resize(w, h, true);
    }
    // an empty layer: nothing to draw, nothing to show
    const empty = !this.layer.children.some((c) => c.visible !== false);
    this.sprite.visible = !empty;
    if (empty) return;
    this.layer.renderable = true;
    try { this.renderer.render(this.layer, { renderTexture: this.rt, clear: true }); }
    finally { this.layer.renderable = false; }
  }

  destroy() {
    this.set(false);
    this.sprite?.destroy();
    this.rt?.destroy(true);
    this.sprite = this.rt = null;
  }
}
