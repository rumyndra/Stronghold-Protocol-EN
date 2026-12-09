// render/drones.js — [CUSTOM] (user request 2026-10-14) the virtual drones of a battle (sim unit.mem.drones, b.snap
// `drones`, render/interp.js dronesAt): 荒芜拉普兰德 S3's 浮游单元 drawn as the official wolf head.
//
// The official drone is a small 3D model (battle/prefabs/effects/whitw2.ab: mesh `langtou` + texture `lap_wolftexture`,
// in prefab whitw2_skill_03_token_trail_01). It is baked into a 32-direction sprite atlas under the board camera's 30°
// pitch (public/assets/fx/whitw2_wolf.png: 8 × 4 cells of 128 px, cell k = heading k·360°/32 counter-clockwise from +col
// in the board plane, the model 0.85 of a cell long), so a drone costs one sprite: it faces where it flies, hovers above
// the road and leaves a violet streak. Without the atlas (not installed) a soft glowing orb stands in.
//
// 赤刃明霄陈 S3's 龙剑气 (kind 'dragon', battle/prefabs/effects/chen3.ab): the red dragon of her skill prefabs — the head
// (chen3_10, the dragon head of her skill flashes) leads, the body (chen3_02's long scaled streak, the S3 trail's
// `trail_1` / `longwei` material) follows the wave's own path as a rope of DRAGON_BODY tiles, and each enemy it cuts gets
// the S3 hit's dragon head (chen3_05, material `longt_01`) flaring over it.

import { unitDepthKey } from './units.js';

export const WOLF_ATLAS_URL = '/assets/fx/whitw2_wolf.png';
/** The red-and-black claw tear of her S3 drone hit (whitw2.ab whitw2_skill_03_token_hit_01: material spike01, the top cell of flipbook_227). */
export const WOLF_SLASH_URL = '/assets/fx/whitw2_slash.png';
/** Slash: width (tiles), lift above the road (tiles), swipe-in / hold / fade (real s). */
const SLASH_W = 1.3, SLASH_LIFT = 0.45, SLASH_IN = 0.07, SLASH_HOLD = 0.06, SLASH_OUT = 0.22;
const FRAMES = 32, COLS = 8, CELL = 128, MODEL_K = 0.85;
/** Head length (tiles) and hover height (tiles above the road). */
const WOLF_LEN = 0.8, HOVER = 0.75;
/** Trail: screen points kept per drone, their lifetime (real s), colours. */
const TRAIL_PTS = 22, TRAIL_LIFE = 0.42, TRAIL_COLOR = 0x6a3fd0, TRAIL_CORE = 0xd9ccff;
export const DRAGON_HEAD_URL = '/assets/fx/chen3_dragon_head.png';
export const DRAGON_BODY_URL = '/assets/fx/chen3_dragon_body.png';
export const DRAGON_HIT_URL = '/assets/fx/chen3_dragon_hit.png';
/** Dragon: head length, body length / thickness (tiles), flight height (tiles), rope points; hit flare life (real s). */
const DRAGON_HEAD = 1.15, DRAGON_BODY = 2.6, DRAGON_THICK = 0.5, DRAGON_Z = 0.55, DRAGON_PTS = 24, DRAGON_HIT_LIFE = 0.5;

export class DroneLayer {
  /**
   * @param {any} P PIXI
   * @param {any} unitLayer the depth-sorted units container (sortableChildren)
   * @param {any} addLayer the fx container under the units (the trails)
   * @param {any} [topLayer] a container over the units (the hit slashes)
   */
  constructor(P, unitLayer, addLayer, topLayer = null) {
    this.P = P;
    this.unitLayer = unitLayer;
    this.topLayer = topLayer || unitLayer;
    this.slashes = [];
    try { this.slashTex = P.Texture.from(WOLF_SLASH_URL); } catch { this.slashTex = null; }
    this._seed = 1;
    this.trail = new P.Graphics();
    addLayer.addChild(this.trail);
    this.views = new Map();   // key → { sprite, pts: [{x, y, age}], seen }
    this.frames = null;
    this._p = { x: 0, y: 0, s: 1 };
    this.dragons = new Map();   // key → { root, head, rope, ropeHost, pts (screen, scaled), path: [{x, y}] board points }
    this.flares = [];
    const tex = (url) => { try { return P.Texture.from(url); } catch { return null; } };
    this.dragonTex = { head: tex(DRAGON_HEAD_URL), body: tex(DRAGON_BODY_URL), hit: tex(DRAGON_HIT_URL) };
    try {
      const base = P.BaseTexture.from(WOLF_ATLAS_URL, { mipmap: P.MIPMAP_MODES?.ON });
      const make = () => {
        if (this.destroyed || this.frames) return;
        const out = [];
        for (let k = 0; k < FRAMES; k++) out.push(new P.Texture(base, new P.Rectangle((k % COLS) * CELL, Math.floor(k / COLS) * CELL, CELL, CELL)));
        this.frames = out;
        for (const v of this.views.values()) v.sprite.texture = out[0];
      };
      if (base.valid) make(); else base.once?.('loaded', make);
    } catch { this.frames = null; }
  }

  /**
   * @param {{ key: string, x: number, y: number, hx: number, hy: number }[]} list the drones at the render time
   * @param {any} cam render/projection.js Camera
   * @param {number} dt real seconds since the last frame
   */
  update(list, cam, dt) {
    if (this.destroyed) return;
    if (this.slashes.length) this._updateSlashes(cam, dt);
    const P = this.P;
    const live = new Set();
    for (const d of list || []) {
      live.add(d.key);
      if (d.kind === 'dragon') { this._dragon(d, cam, dt); continue; }
      let v = this.views.get(d.key);
      if (!v) {
        const sprite = new P.Sprite(this.frames ? this.frames[0] : P.Texture.WHITE);
        sprite.anchor.set(0.5, 0.55);
        if (!this.frames) { sprite.tint = 0xb48cff; sprite.blendMode = P.BLEND_MODES?.ADD ?? 1; }
        sprite.alpha = 0;
        this.unitLayer.addChild(sprite);
        v = { sprite, pts: [], fade: 0 };
        this.views.set(d.key, v);
      }
      v.gone = false;
      v.fade = Math.min(1, v.fade + dt * 6);
      const p = cam.project(d.x, d.y, HOVER, this._p);
      const sp = v.sprite;
      sp.position.set(p.x, p.y);
      sp.zIndex = unitDepthKey(cam, d.x, d.y, 1);
      if (this.frames) {
        const a = Math.atan2(d.hy, d.hx);
        const k = ((Math.round((a / (2 * Math.PI)) * FRAMES) % FRAMES) + FRAMES) % FRAMES;
        sp.texture = this.frames[k];
        const sc = (WOLF_LEN * p.s) / (MODEL_K * CELL);
        sp.scale.set(sc);
      } else {
        const sc = (0.28 * p.s) / 16;
        sp.scale.set(sc);
      }
      sp.alpha = v.fade;
      // trail: the head's screen path
      const last = v.pts[v.pts.length - 1];
      if (!last || Math.hypot(last.x - p.x, last.y - p.y) > 1.5) v.pts.push({ x: p.x, y: p.y, age: 0 });
      if (v.pts.length > TRAIL_PTS) v.pts.shift();
    }
    for (const [key, v] of this.dragons) {
      if (live.has(key)) continue;
      v.fade -= dt * 4;
      v.root.alpha = Math.max(0, v.fade);
      if (v.fade <= 0) { v.root.destroy({ children: true }); this.dragons.delete(key); }
    }
    if (this.flares.length) this._updateFlares(cam, dt);
    // drones that left: fade out, then go
    for (const [key, v] of this.views) {
      if (live.has(key)) continue;
      v.fade -= dt * 5;
      v.sprite.alpha = Math.max(0, v.fade);
      if (v.fade <= 0) { v.sprite.destroy(); this.views.delete(key); }
    }
    // trails
    const g = this.trail;
    g.clear();
    for (const v of this.views.values()) {
      for (const q of v.pts) q.age += dt;
      while (v.pts.length && v.pts[0].age > TRAIL_LIFE) v.pts.shift();
      const n = v.pts.length;
      if (n < 2) continue;
      const w = v.sprite.scale.x * CELL * 0.22;
      for (let i = 1; i < n; i++) {
        const a = v.pts[i - 1], b = v.pts[i];
        const k = (i / n) * Math.max(0, v.fade);
        g.lineStyle({ width: Math.max(1, w * k), color: TRAIL_COLOR, alpha: 0.6 * k, cap: 'round' }).moveTo(a.x, a.y).lineTo(b.x, b.y);
        g.lineStyle({ width: Math.max(0.5, w * 0.35 * k), color: TRAIL_CORE, alpha: 0.85 * k, cap: 'round' }).moveTo(a.x, a.y).lineTo(b.x, b.y);
      }
    }
  }

  /** Whether the dragon art is installed (app.js then leaves out the procedural 'chen3Wave' blade). */
  get dragonReady() {
    const t = this.dragonTex;
    return !!(t.head && t.body && t.head.baseTexture?.valid && t.body.baseTexture?.valid);
  }

  _dragon(d, cam, dt) {
    if (!this.dragonReady) return;
    const P = this.P;
    let v = this.dragons.get(d.key);
    if (!v) {
      const root = new P.Container();
      const ropeHost = new P.Container();
      const pts = [];
      for (let i = 0; i < DRAGON_PTS; i++) pts.push(new P.Point(0, 0));
      const rope = new P.SimpleRope(this.dragonTex.body, pts);
      ropeHost.addChild(rope);
      const head = new P.Sprite(this.dragonTex.head);
      head.anchor.set(0.22, 0.6);   // the neck: where the body joins
      root.addChild(ropeHost, head);
      root.alpha = 0;
      this.topLayer.addChild(root);
      v = { root, head, rope, ropeHost, pts, path: [{ x: d.x, y: d.y }], fade: 0 };
      this.dragons.set(d.key, v);
    }
    v.fade = Math.min(1, v.fade + dt * 5);
    v.root.alpha = v.fade;
    // the board path behind the head (newest first), kept to the body's length
    const last = v.path[0];
    if (Math.hypot(last.x - d.x, last.y - d.y) > 0.04) v.path.unshift({ x: d.x, y: d.y });
    else { last.x = d.x; last.y = d.y; }
    let len = 0;
    for (let i = 1; i < v.path.length; i++) {
      len += Math.hypot(v.path[i].x - v.path[i - 1].x, v.path[i].y - v.path[i - 1].y);
      if (len > DRAGON_BODY + 0.5) { v.path.length = i + 1; break; }
    }
    // body: DRAGON_PTS points along the path from the head back, a gentle sway so it reads as a living dragon
    const p0 = cam.project(d.x, d.y, DRAGON_Z, { x: 0, y: 0, s: 1 });
    const k = (DRAGON_THICK * p0.s) / this.dragonTex.body.height;
    v.ropeHost.scale.set(k);
    v.t = (v.t || 0) + dt;
    const step = DRAGON_BODY / (DRAGON_PTS - 1);
    let seg = 1, acc = 0;
    let ax = v.path[0].x, ay = v.path[0].y;
    for (let i = 0; i < DRAGON_PTS; i++) {
      const want = i * step;
      while (seg < v.path.length) {
        const b = v.path[seg];
        const L = Math.hypot(b.x - ax, b.y - ay);
        if (acc + L >= want || seg === v.path.length - 1) {
          const f = L > 1e-6 ? Math.min(1, Math.max(0, (want - acc) / L)) : 0;
          const x = ax + (b.x - ax) * f, y = ay + (b.y - ay) * f;
          const q = cam.project(x, y, DRAGON_Z + Math.sin(v.t * 6 - i * 0.55) * 0.08 * (i / DRAGON_PTS), this._p);
          v.pts[i].set(q.x / k, q.y / k);
          break;
        }
        acc += L; ax = b.x; ay = b.y; seg++;
      }
      if (seg >= v.path.length) { const q = cam.project(ax, ay, DRAGON_Z, this._p); v.pts[i].set(q.x / k, q.y / k); }
    }
    // head: at the front, turned along the screen direction of flight (never upside down)
    const fx = cam.project(d.x + d.hx * 0.3, d.y + d.hy * 0.3, DRAGON_Z, this._p);
    const ang = Math.atan2(fx.y - p0.y, fx.x - p0.x);
    const hs = (DRAGON_HEAD * p0.s) / this.dragonTex.head.width;
    v.head.position.set(p0.x, p0.y);
    v.head.rotation = ang;
    v.head.scale.set(hs, Math.cos(ang) < 0 ? -hs : hs);
  }

  /** 赤刃明霄陈 S3: the dragon head flares over an enemy the wave cuts. */
  dragonHit(x, y, cam) {
    const t = this.dragonTex.hit;
    if (this.destroyed || !t || !t.baseTexture?.valid || !cam) return false;
    const sp = new this.P.Sprite(t);
    sp.anchor.set(0.5);
    sp.alpha = 0;
    this.topLayer.addChild(sp);
    this.flares.push({ sp, x, y, t: 0, flip: this._rnd() < 0.5 ? -1 : 1 });
    if (this.flares.length > 24) this.flares.shift().sp.destroy();
    return true;
  }

  _updateFlares(cam, dt) {
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i];
      f.t += dt;
      if (f.t >= DRAGON_HIT_LIFE) { f.sp.destroy(); this.flares.splice(i, 1); continue; }
      const u = f.t / DRAGON_HIT_LIFE;
      const p = cam.project(f.x, f.y, 0.55 + u * 0.35, this._p);
      const sc = (1.1 * p.s) / this.dragonTex.hit.width * (0.8 + 0.3 * Math.min(1, u * 4));
      f.sp.position.set(p.x, p.y);
      f.sp.scale.set(sc * f.flip, sc);
      f.sp.alpha = u < 0.15 ? u / 0.15 : 1 - (u - 0.15) / 0.85;
    }
  }

  /** Pseudo-random 0..1 (cosmetic only; no Math.random in the render path). */
  _rnd() { this._seed = (this._seed * 16807) % 2147483647; return (this._seed - 1) / 2147483646; }

  /**
   * A drone hit at board (x, y): two crossing claw tears (a third, smaller one now and then) swipe in over the target,
   * hold for a beat and fade — the official S3 drone hit's red-and-black slash.
   */
  slash(x, y, cam) {
    if (this.destroyed || !this.slashTex || !cam) return false;
    const n = this._rnd() < 0.35 ? 3 : 2;
    const base = this._rnd() * Math.PI;
    for (let i = 0; i < n; i++) {
      const sp = new this.P.Sprite(this.slashTex);
      sp.anchor.set(0.5);
      const rot = base + (i === 1 ? Math.PI / 2 + (this._rnd() - 0.5) * 0.6 : (this._rnd() - 0.5) * 0.5) + (i === 2 ? Math.PI / 4 : 0);
      sp.rotation = rot;
      sp.alpha = 0;
      this.topLayer.addChild(sp);
      this.slashes.push({ sp, x, y, t: -i * 0.04, k: i === 2 ? 0.7 : 1, flip: this._rnd() < 0.5 ? -1 : 1 });
    }
    if (this.slashes.length > 48) this.slashes.splice(0, this.slashes.length - 48).forEach((s) => s.sp.destroy());
    return true;
  }

  _updateSlashes(cam, dt) {
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i];
      s.t += dt;
      const T = SLASH_IN + SLASH_HOLD + SLASH_OUT;
      if (s.t >= T) { s.sp.destroy(); this.slashes.splice(i, 1); continue; }
      if (s.t < 0) { s.sp.alpha = 0; continue; }
      const p = cam.project(s.x, s.y, SLASH_LIFT, this._p);
      const w = (SLASH_W * s.k * p.s) / this.slashTex.width;
      const grow = Math.min(1, s.t / SLASH_IN);
      const fade = s.t < SLASH_IN + SLASH_HOLD ? 1 : 1 - (s.t - SLASH_IN - SLASH_HOLD) / SLASH_OUT;
      s.sp.position.set(p.x, p.y);
      s.sp.scale.set(w * (0.35 + 0.65 * grow) * s.flip, w * (0.8 + 0.2 * grow));
      s.sp.alpha = Math.max(0, Math.min(1, fade * (0.4 + 0.6 * grow)));
    }
  }

  clear() {
    for (const f of this.flares) f.sp.destroy();
    this.flares.length = 0;
    for (const v of this.dragons.values()) v.root.destroy({ children: true });
    this.dragons.clear();
    for (const s of this.slashes) s.sp.destroy();
    this.slashes.length = 0;
    for (const v of this.views.values()) v.sprite.destroy();
    this.views.clear();
    this.trail.clear();
  }

  destroy() {
    this.destroyed = true;
    this.clear();
    this.trail.destroy();
  }
}
