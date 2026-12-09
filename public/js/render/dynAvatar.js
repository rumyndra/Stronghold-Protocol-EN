// render/dynAvatar.js — a dynamic player avatar (动态头像) as the game draws the prefab assets_avatar_dyn_NN [CUSTOM: the
// owner's request of 2026-11-20]: its Spine skeleton (clip 'loop', 1 skeleton unit = 1 canvas px, origin at the centre
// of the 180 × 180 box) and the UI particle effects of its avatar_ui_fx branch, clipped to the box (its RectMask2D),
// drawn in one small PIXI canvas scaled to the element.
//
// The effects come from tools/local-extract/avatars.py (<dynId>.fx.json: every ParticleSystem's node position / scale in
// canvas px, its modules as fx.py encodes them, its renderer). This module simulates them in 2D, in the system's local
// space projected onto the canvas (the UIParticle canvas renderer is orthographic, so Z drops out):
//   * emission: rateOverTime (a constant, a random range or a curve over the loop) and bursts, per loop of lengthInSec,
//     after startDelay; prewarm runs one loop first; maxNumParticles caps the live count; simulationSpeed scales time;
//   * the start values: lifetime, speed, size (size3D: X / Y), rotation (and X / Y for rotation3D), colour (a colour, two
//     colours, a gradient sampled at random);
//   * shapes: box, cone / coneVolume (the base disc, the arc, the cone angle; the volume along its length),
//     singleSidedEdge, circle, sphere — scaled, rotated (Unity's Z-X-Y Euler order) and offset by the shape transform;
//   * over the lifetime: velocity (constant, range, curve, two curves), size, rotation (Z, and X / Y), colour, the texture
//     sheet frame, and the noise module as a smooth per-particle drift of the same strength and frequency;
//   * the renderer: the material's texture split into its sheet's tiles, tinted by 2 × _TintColor (the particle
//     shaders' convention), additive (_DstBlend One) or alpha blended, billboards; rotation about X / Y shows as the
//     quad's foreshortening.
// [ASSUMED] Not simulated: collision, sub-emitters, trails, the clamp-velocity module (its limits are far above these
// systems' speeds), maxParticleSize (a screen fraction the 180 px box never reaches), the noise module's exact field.

const BOX_DEFAULT = 180;

/** Seeded random (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hermite evaluation of an encoded curve [[t, v, inTan, outTan], ...] at x. */
export function curveAt(keys, x) {
  if (!Array.isArray(keys) || !keys.length) return 0;
  if (x <= keys[0][0]) return keys[0][1];
  const last = keys[keys.length - 1];
  if (x >= last[0]) return last[1];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (x > b[0]) continue;
    const dt = b[0] - a[0];
    if (!(dt > 0)) return b[1];
    const outT = Number.isFinite(a[3]) ? a[3] : null, inT = Number.isFinite(b[2]) ? b[2] : null;
    if (outT == null || inT == null) return a[1]; // a constant (stepped) key: Unity's infinite tangent
    const t = (x - a[0]) / dt, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * dt * outT + (-2 * t3 + 3 * t2) * b[1] + (t3 - t2) * dt * inT;
  }
  return last[1];
}

/** An encoded MinMaxCurve at normalised time n, with the particle's own random r ∈ [0, 1). */
export function mmc(v, n, r) {
  if (typeof v === 'number') return v;
  if (!v || typeof v !== 'object') return 0;
  if ('minCurve' in v || 'maxCurve' in v) {
    const s = Number.isFinite(v.scalar) ? v.scalar : 1;
    const a = curveAt(v.minCurve, n), b = curveAt(v.maxCurve, n);
    return s * (a + (b - a) * r);
  }
  if ('curve' in v) return (Number.isFinite(v.scalar) ? v.scalar : 1) * curveAt(v.curve, n);
  if ('min' in v || 'max' in v) {
    const a = Number(v.min) || 0, b = Number(v.max) || 0;
    return a + (b - a) * r;
  }
  if ('value' in v) return Number(v.value) || 0;
  return 0;
}

/** An encoded gradient {mode, color: [[t, r, g, b]], alpha: [[t, a]]} at t → [r, g, b, a]. */
export function gradientAt(g, t) {
  const pick = (keys, n) => {
    if (!Array.isArray(keys) || !keys.length) return null;
    if (t <= keys[0][0]) return keys[0].slice(1, 1 + n);
    for (let i = 0; i < keys.length - 1; i++) {
      const a = keys[i], b = keys[i + 1];
      if (t <= b[0]) {
        if (g.mode === 'fixed') return b.slice(1, 1 + n);
        const k = b[0] > a[0] ? (t - a[0]) / (b[0] - a[0]) : 1;
        return a.slice(1, 1 + n).map((v, j) => v + (b[1 + j] - v) * k);
      }
    }
    return keys[keys.length - 1].slice(1, 1 + n);
  };
  const c = pick(g?.color, 3) || [1, 1, 1];
  const a = pick(g?.alpha, 1) || [1];
  return [c[0], c[1], c[2], a[0]];
}

/** An encoded MinMaxGradient (start colour / colour over lifetime) at t with the particle's random r. */
export function mmg(v, t, r) {
  if (Array.isArray(v)) return v.slice(0, 4);
  if (!v || typeof v !== 'object') return [1, 1, 1, 1];
  if (v.random) return gradientAt(v.random, r);
  if (v.gradient && !v.gradient.color && v.gradient.gradient) return gradientAt(v.gradient.gradient, t);
  if (v.gradient) return gradientAt(v.gradient, t);
  if (v.min && v.max && Array.isArray(v.min)) return v.min.map((a, i) => a + (v.max[i] - a) * r);
  if (v.min && v.max) return gradientAt(r < 0.5 ? v.min : v.max, t);
  if (v.color) return gradientAt(v, t);
  return [1, 1, 1, 1];
}

/** Unity's Euler rotation (degrees; applied Z, then X, then Y) of a vector. */
function euler(v, deg) {
  if (!deg) return v;
  const [rx, ry, rz] = deg.map((d) => (Number(d) || 0) * Math.PI / 180);
  let [x, y, z] = v;
  // Z
  let c = Math.cos(rz), s = Math.sin(rz);
  [x, y] = [x * c - y * s, x * s + y * c];
  // X
  c = Math.cos(rx); s = Math.sin(rx);
  [y, z] = [y * c - z * s, y * s + z * c];
  // Y
  c = Math.cos(ry); s = Math.sin(ry);
  [x, z] = [x * c + z * s, -x * s + z * c];
  return [x, y, z];
}

/** A spawn point and direction of a shape module (system local units). */
export function shapeSpawn(shape, R) {
  const type = shape?.typeName || 'cone';
  const radius = mmc(shape?.radius, 0, R()) || 1;
  const thick = Number.isFinite(shape?.radiusThickness) ? shape.radiusThickness : 1;
  const arc = (mmc(shape?.arc, 0, R()) || 360) * Math.PI / 180;
  let p = [0, 0, 0], d = [0, 0, 1];
  if (type === 'box' || type === 'boxShell' || type === 'boxEdge') {
    p = [R() - 0.5, R() - 0.5, R() - 0.5];
    d = [0, 0, 1];
  } else if (type === 'singleSidedEdge') {
    p = [(R() * 2 - 1) * radius, 0, 0];
    d = [0, 1, 0];
  } else if (type === 'circle' || type === 'circleEdge') {
    const a = R() * arc, rr = type === 'circleEdge' ? radius : radius * (1 - thick + thick * Math.sqrt(R()));
    p = [Math.cos(a) * rr, Math.sin(a) * rr, 0];
    d = [Math.cos(a), Math.sin(a), 0];
  } else if (type.startsWith('sphere') || type.startsWith('hemisphere')) {
    const u = R() * 2 - 1, a = R() * Math.PI * 2, k = Math.sqrt(1 - u * u);
    const dir = [k * Math.cos(a), k * Math.sin(a), type.startsWith('hemi') ? Math.abs(u) : u];
    const rr = radius * (1 - thick + thick * Math.cbrt(R()));
    p = dir.map((c) => c * rr);
    d = dir;
  } else { // cone, coneShell, coneVolume, coneVolumeShell
    const a = R() * arc;
    const f = type.endsWith('Shell') ? 1 : (1 - thick + thick * Math.sqrt(R()));
    const rr = radius * f;
    const tilt = (Number(shape?.angle) || 0) * Math.PI / 180 * f;
    p = [Math.cos(a) * rr, Math.sin(a) * rr, 0];
    d = [Math.cos(a) * Math.sin(tilt), Math.sin(a) * Math.sin(tilt), Math.cos(tilt)];
    if (type.startsWith('coneVolume')) {
      const along = R() * (Number(shape?.length) || 0);
      p = [p[0] + d[0] * along, p[1] + d[1] * along, along * d[2]];
    }
  }
  const sc = shape?.m_Scale || [1, 1, 1];
  p = euler([p[0] * sc[0], p[1] * sc[1], p[2] * sc[2]], shape?.m_Rotation);
  d = euler(d, shape?.m_Rotation);
  const off = shape?.m_Position || [0, 0, 0];
  return { p: [p[0] + off[0], p[1] + off[1], p[2] + off[2]], d };
}

/** One particle system's simulation (no drawing): spawn / update in the system's local units. */
export class ParticleSim {
  constructor(sys, seed = 1) {
    this.sys = sys;
    this.ps = sys.ps || {};
    this.R = rng(this.ps.autoRandomSeed ? (Math.random() * 2 ** 31) | 0 : (this.ps.randomSeed | 0) || seed);
    this.loop = Math.max(0.05, Number(this.ps.lengthInSec) || 5);
    this.delay = mmc(this.ps.startDelay, 0, this.R());
    this.speed = Number(this.ps.simulationSpeed) || 1;
    this.t = 0;          // time since the start (s, simulation time)
    this.acc = 0;        // emission accumulator
    this.particles = [];
    this.max = Math.max(1, Number(this.ps.InitialModule?.maxNumParticles) || 1000);
    if (this.ps.prewarm && this.ps.looping) {
      this.delay = 0;
      for (let i = 0; i < Math.ceil(this.loop * 30); i++) this.step(1 / 30);
    }
  }

  spawn() {
    if (this.particles.length >= this.max) return;
    const im = this.ps.InitialModule || {}, R = this.R;
    const life = Math.max(0.01, mmc(im.startLifetime, 0, R()));
    const speed = mmc(im.startSpeed, 0, R());
    const { p, d } = shapeSpawn(this.ps.ShapeModule, R);
    const size = mmc(im.startSize, 0, R());
    const sizeY = im.size3D ? mmc(im.startSizeY, 0, R()) : size;
    this.particles.push({
      age: 0, life, p, v: [d[0] * speed, d[1] * speed, d[2] * speed], size, sizeY: im.size3D ? sizeY : null,
      rot: mmc(im.startRotation, 0, R()), rotX: im.rotation3D ? mmc(im.startRotationX, 0, R()) : 0,
      rotY: im.rotation3D ? mmc(im.startRotationY, 0, R()) : 0, color: mmg(im.startColor, 0, R()),
      r: [R(), R(), R(), R(), R(), R(), R(), R()], phase: R() * 1000,
    });
  }

  /** Advance by dt seconds (real time; simulationSpeed applied here). */
  step(dtReal) {
    const dt = Math.min(0.1, dtReal) * this.speed;
    const prev = this.t;
    this.t += dt;
    const ps = this.ps;
    // emission (after the start delay, per loop)
    if (this.t > this.delay && (ps.looping || this.t - this.delay <= this.loop)) {
      const lt0 = Math.max(0, prev - this.delay), lt1 = this.t - this.delay;
      const em = ps.EmissionModule;
      if (em) {
        const n = (lt1 % this.loop) / this.loop;
        const rate = mmc(em.rateOverTime, n, this.R());
        this.acc += Math.max(0, rate) * dt;
        while (this.acc >= 1) { this.acc -= 1; this.spawn(); }
        for (const b of em.bursts || []) {
          for (let c = 0; c < Math.max(1, b.cycles | 0 || 1); c++) {
            const bt = (Number(b.time) || 0) + c * (Number(b.interval) || 0);
            // crossed this loop's burst time?
            const k0 = Math.floor((lt0 - bt) / this.loop), k1 = Math.floor((lt1 - bt) / this.loop);
            if (k1 > k0 && lt1 >= bt && this.R() <= (b.probability ?? 1)) {
              const cnt = Math.round(mmc(b.count, 0, this.R()));
              for (let i = 0; i < cnt; i++) this.spawn();
            }
          }
        }
      }
    }
    // update
    const vel = ps.VelocityModule, rotM = ps.RotationModule, noise = ps.NoiseModule;
    const keep = [];
    for (const q of this.particles) {
      q.age += dt;
      if (q.age >= q.life) continue;
      const n = q.age / q.life;
      let vx = q.v[0], vy = q.v[1], vz = q.v[2];
      if (vel) {
        vx += mmc(vel.x, n, q.r[0]); vy += mmc(vel.y, n, q.r[1]); vz += mmc(vel.z, n, q.r[2]);
      }
      q.p[0] += vx * dt; q.p[1] += vy * dt; q.p[2] += vz * dt;
      if (noise) {
        const s = mmc(noise.strength, n, q.r[3]) * (noise.damping ? 1 : 1);
        const f = Number(noise.frequency) || 0.5;
        const w = Math.PI * 2 * f;
        const amt = (Number(noise.positionAmount) || 1) * s * dt;
        q.p[0] += Math.sin(q.phase + q.age * w) * amt;
        q.p[1] += Math.cos(q.phase * 1.7 + q.age * w * 1.3) * amt;
      }
      if (rotM) {
        if (rotM.separateAxes) {
          q.rotX += mmc(rotM.x, n, q.r[4]) * dt;
          q.rotY += mmc(rotM.y, n, q.r[5]) * dt;
        }
        q.rot += mmc(rotM.curve, n, q.r[6]) * dt;
      }
      keep.push(q);
    }
    this.particles = keep;
  }

  /** The draw state of every live particle: local position, size (X, Y), rotation, foreshortening, colour, frame. */
  views() {
    const ps = this.ps, out = [];
    const uv = ps.UVModule, tiles = uv ? Math.max(1, (uv.tilesX | 0) * (uv.tilesY | 0)) : 1;
    for (const q of this.particles) {
      const n = q.age / q.life;
      const sz = ps.SizeModule ? mmc(ps.SizeModule.curve, n, q.r[7]) : 1;
      const col = ps.ColorModule ? mmg(ps.ColorModule.gradient, n, q.r[7]) : [1, 1, 1, 1];
      let frame = 0;
      if (uv && tiles > 1) {
        const cycles = Number(uv.cycles) || 1;
        const f = mmc(uv.frameOverTime, (n * cycles) % 1, q.r[2]) + mmc(uv.startFrame, 0, q.r[1]);
        frame = Math.min(tiles - 1, Math.floor((((f % 1) + 1) % 1) * tiles));
      }
      out.push({
        x: q.p[0], y: q.p[1], w: q.size * sz, h: (q.sizeY ?? q.size) * sz, rot: q.rot,
        fx: Math.abs(Math.cos(q.rotY)), fy: Math.abs(Math.cos(q.rotX)),
        color: [q.color[0] * col[0], q.color[1] * col[1], q.color[2] * col[2], q.color[3] * col[3]], frame,
      });
    }
    return out;
  }
}

/**
 * Mount a dynamic avatar into `el` (its CSS size is the drawn size). Returns a disposer.
 * @param {HTMLElement} el
 * @param {{ skel: string, atlas: string, fx: string, textures: Record<string, string> }} files
 */
export async function mountDynAvatar(el, files, { ensurePixi, loadSpineData, capTicker } = {}) {
  const [pixiMod, assetsMod, capMod] = await Promise.all([
    ensurePixi ? null : import('./app/pixi.js'), loadSpineData ? null : import('../assets.js'), capTicker ? null : import('./fpsCap.js'),
  ]);
  const PIXI = await (ensurePixi || pixiMod.ensurePixi)();
  const desc = await (await fetch(files.fx)).json();
  const spineData = await (loadSpineData || assetsMod.loadSpineData)({ skel: files.skel });
  const size = el.clientWidth || 48;
  const box = Array.isArray(desc.box) ? desc.box : [BOX_DEFAULT, BOX_DEFAULT];
  const res = Math.min(3, Math.max(1, globalThis.devicePixelRatio || 1));
  const app = new PIXI.Application({ width: size, height: size, backgroundAlpha: 0, antialias: true, autoDensity: true, resolution: res });
  (capTicker || capMod.capTicker)(app.ticker);
  el.prepend(app.view);
  app.view.classList.add('dynav__canvas');
  const k = size / box[0];
  const root = new PIXI.Container();
  root.position.set(size / 2, size / 2);
  root.scale.set(k, k);
  const mask = new PIXI.Graphics().beginFill(0xffffff).drawRect(-box[0] / 2, -box[1] / 2, box[0], box[1]).endFill();
  root.addChild(mask);
  root.mask = mask;
  app.stage.addChild(root);
  // the skeleton
  const spine = new PIXI.spine.Spine(spineData);
  spine.autoUpdate = false;
  const anim = desc.spine?.animation && spine.state.hasAnimation(desc.spine.animation) ? desc.spine.animation : spineData.animations[0]?.name;
  if (anim) spine.state.setAnimation(0, anim, true);
  spine.position.set(Number(desc.spine?.x) || 0, -(Number(desc.spine?.y) || 0));
  // the effects
  const fxLayer = new PIXI.Container();
  const sims = [];
  const systems = [...(desc.systems || [])].map((s, i) => ({ s, i })).sort((a, b) => (a.s.renderer?.order || 0) - (b.s.renderer?.order || 0) || a.i - b.i);
  for (const { s } of systems) {
    const url = s.renderer?.texture ? files.textures[s.renderer.texture] : null;
    if (!url) continue;
    const base = PIXI.BaseTexture.from(url);
    const uv = s.ps?.UVModule;
    const tx = uv ? Math.max(1, uv.tilesX | 0) : 1, ty = uv ? Math.max(1, uv.tilesY | 0) : 1;
    const frames = [];
    const ready = () => {
      const fw = base.width / tx, fh = base.height / ty;
      for (let j = 0; j < ty; j++) for (let i2 = 0; i2 < tx; i2++) frames.push(new PIXI.Texture(base, new PIXI.Rectangle(i2 * fw, j * fh, fw, fh)));
    };
    if (base.valid) ready(); else base.once('loaded', ready);
    const layer = new PIXI.Container();
    fxLayer.addChild(layer);
    const blend = s.renderer?.blend === 'add' ? PIXI.BLEND_MODES.ADD : PIXI.BLEND_MODES.NORMAL;
    const tint = (s.renderer?.tint || [0.5, 0.5, 0.5, 1]).map((v) => v * 2);
    sims.push({ sim: new ParticleSim(s, sims.length + 1), s, layer, frames, blend, tint, pool: [] });
  }
  const order = Array.isArray(desc.order) && desc.order.length ? desc.order : ['spine', 'fx'];
  for (const part of order) root.addChild(part === 'spine' ? spine : fxLayer);
  const draw = () => {
    for (const e of sims) {
      const views = e.sim.views();
      const sx = e.s.scale?.[0] || 1, sy = e.s.scale?.[1] || 1;
      const px = e.s.pos?.[0] || 0, py = e.s.pos?.[1] || 0;
      while (e.pool.length < views.length) {
        const sp = new PIXI.Sprite(PIXI.Texture.EMPTY);
        sp.anchor.set(0.5); sp.blendMode = e.blend;
        e.layer.addChild(sp); e.pool.push(sp);
      }
      e.pool.forEach((sp, i) => {
        const v = views[i];
        if (!v || !e.frames.length) { sp.visible = false; return; }
        sp.visible = true;
        sp.texture = e.frames[v.frame] || e.frames[0];
        sp.position.set(px + v.x * sx, -(py + v.y * sy));
        const tw = sp.texture.orig.width || 1, th = sp.texture.orig.height || 1;
        sp.scale.set((v.w * sx * v.fx) / tw, (v.h * sx * v.fy) / th);
        sp.rotation = v.rot; // (a billboard particle's rotation turns clockwise on screen, as PIXI's does)
        const c = v.color;
        const r = Math.min(1, c[0] * e.tint[0]), g = Math.min(1, c[1] * e.tint[1]), b = Math.min(1, c[2] * e.tint[2]);
        sp.tint = ((r * 255) << 16) | ((g * 255) << 8) | (b * 255 | 0);
        sp.alpha = Math.max(0, Math.min(1, c[3] * (e.blend === PIXI.BLEND_MODES.ADD ? 1 : 1)));
      });
    }
  };
  app.ticker.add(() => {
    const dt = Math.min(0.1, app.ticker.deltaMS / 1000);
    spine.update(dt * (Number(desc.spine?.timeScale) || 1));
    for (const e of sims) e.sim.step(dt);
    draw();
  });
  return () => { try { app.destroy(true, { children: true, texture: false, baseTexture: false }); } catch { /* gone */ } };
}
