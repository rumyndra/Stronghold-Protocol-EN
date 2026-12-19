// render/ofx/core.js — [CUSTOM] the official effect player's simulation (no PIXI): Unity particle systems, transform
// hierarchies and animation clips exported from the game's battle effect prefabs (tools/ofx-export.py → /assets/ofx/<key>.json).
//
// Everything is simulated in Arknights' Unity battle frame: x = col, y = row (away from the camera), z = −height (DESIGN
// §15; render/projection.js OFFICIAL). One unit = one tile. render/ofx/player.js draws the result through the battle
// camera.
//
// Coverage (enough for the battle effects; not a general Unity port): the Initial, Emission (rate + bursts), Shape
// (sphere / hemisphere / cone / box / circle / edge / donut / rectangle / mesh vertices), Velocity, Limit Velocity,
// Force, Color, Size, Rotation, Texture Sheet, Custom Data and Noise (approximate) modules, local / world simulation
// space, sub emitters (birth / death), Mecanim and legacy animation clips (transform, active state, material
// properties, a few particle properties).

export const DEG = Math.PI / 180;

// ---------------------------------------------------------------- random
/** Small deterministic PRNG (mulberry32). */
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- curves
/** Hermite evaluation of exported keys [[t, v, inSlope, outSlope], …] (null slope = step). */
export function evalKeys(keys, t) {
  const n = keys ? keys.length : 0;
  if (!n) return 0;
  if (n === 1 || t <= keys[0][0]) return keys[0][1];
  const last = keys[n - 1];
  if (t >= last[0]) return last[1];
  let i = 1;
  while (i < n && keys[i][0] < t) i++;
  const a = keys[i - 1], b = keys[i];
  const dt = b[0] - a[0];
  if (dt <= 0) return b[1];
  if (a[3] == null || b[2] == null) return a[1];
  const s = (t - a[0]) / dt, s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * a[1] + (s3 - 2 * s2 + s) * a[3] * dt + (-2 * s3 + 3 * s2) * b[1] + (s3 - s2) * b[2] * dt;
}

/** MinMaxCurve (exported: number | {m, s, n, a, b}) at normalized time t with random lerp r ∈ [0,1). */
export function evalCurve(c, t, r) {
  if (c == null) return 0;
  if (typeof c === 'number') return c;
  switch (c.m) {
    case 1: return evalKeys(c.a, t) * c.s;
    case 2: { const a = evalKeys(c.a, t), b = evalKeys(c.b, t); return (b + (a - b) * r) * c.s; }
    case 3: return c.n + (c.s - c.n) * r;
    default: return c.s ?? 0;
  }
}

/** Is the curve constant (no time dependence)? */
export function curveConst(c) { return c == null || typeof c === 'number' || c.m === 3 || c.m === 0; }

function gradAt(g, t, out) {
  const cs = g.c, as = g.a;
  const fixed = g.f === 1;
  // colour
  if (!cs.length) { out[0] = out[1] = out[2] = 1; }
  else if (t <= cs[0][0]) { out[0] = cs[0][1]; out[1] = cs[0][2]; out[2] = cs[0][3]; }
  else if (t >= cs[cs.length - 1][0]) { const k = cs[cs.length - 1]; out[0] = k[1]; out[1] = k[2]; out[2] = k[3]; }
  else {
    let i = 1; while (i < cs.length && cs[i][0] < t) i++;
    const a = cs[i - 1], b = cs[i];
    if (fixed) { out[0] = b[1]; out[1] = b[2]; out[2] = b[3]; }
    else { const u = (t - a[0]) / Math.max(1e-6, b[0] - a[0]); out[0] = a[1] + (b[1] - a[1]) * u; out[1] = a[2] + (b[2] - a[2]) * u; out[2] = a[3] + (b[3] - a[3]) * u; }
  }
  if (!as.length) out[3] = 1;
  else if (t <= as[0][0]) out[3] = as[0][1];
  else if (t >= as[as.length - 1][0]) out[3] = as[as.length - 1][1];
  else {
    let i = 1; while (i < as.length && as[i][0] < t) i++;
    const a = as[i - 1], b = as[i];
    out[3] = fixed ? b[1] : a[1] + (b[1] - a[1]) * ((t - a[0]) / Math.max(1e-6, b[0] - a[0]));
  }
  return out;
}

const _g1 = [0, 0, 0, 0], _g2 = [0, 0, 0, 0];
/** MinMaxGradient (exported: [r,g,b,a] | {m, g, h, a, b}) at t with random r → out [r,g,b,a]. */
export function evalGradient(c, t, r, out) {
  if (c == null) { out[0] = out[1] = out[2] = out[3] = 1; return out; }
  if (Array.isArray(c)) { out[0] = c[0]; out[1] = c[1]; out[2] = c[2]; out[3] = c[3]; return out; }
  switch (c.m) {
    case 1: return gradAt(c.g, t, out);
    case 2: for (let i = 0; i < 4; i++) out[i] = c.b[i] + (c.a[i] - c.b[i]) * r; return out;
    case 3: gradAt(c.g, t, _g1); gradAt(c.h, t, _g2); for (let i = 0; i < 4; i++) out[i] = _g2[i] + (_g1[i] - _g2[i]) * r; return out;
    case 4: return gradAt(c.g, r, out);
    default: out[0] = out[1] = out[2] = out[3] = 1; return out;
  }
}

// ---------------------------------------------------------------- 4×4 matrices (column-major) / quaternions
export function mat4() { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; }

export function compose(m, t, q, s) {
  const x = q[0], y = q[1], z = q[2], w = q[3];   // ([CUSTOM 2026-12-01] by index: the destructuring went through the iterator)
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
  const sx = s[0], sy = s[1], sz = s[2];
  m[0] = (1 - (yy + zz)) * sx; m[1] = (xy + wz) * sx; m[2] = (xz - wy) * sx; m[3] = 0;
  m[4] = (xy - wz) * sy; m[5] = (1 - (xx + zz)) * sy; m[6] = (yz + wx) * sy; m[7] = 0;
  m[8] = (xz + wy) * sz; m[9] = (yz - wx) * sz; m[10] = (1 - (xx + yy)) * sz; m[11] = 0;
  m[12] = t[0]; m[13] = t[1]; m[14] = t[2]; m[15] = 1;
  return m;
}

export function mul(out, a, b) {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3], a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11], a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
  for (let i = 0; i < 4; i++) {
    const b0 = b[i * 4], b1 = b[i * 4 + 1], b2 = b[i * 4 + 2], b3 = b[i * 4 + 3];
    out[i * 4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
    out[i * 4 + 1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
    out[i * 4 + 2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
    out[i * 4 + 3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
  }
  return out;
}

export function xformPoint(m, x, y, z, out, o = 0) {
  out[o] = m[0] * x + m[4] * y + m[8] * z + m[12];
  out[o + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
  out[o + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  return out;
}

export function xformDir(m, x, y, z, out, o = 0) {
  out[o] = m[0] * x + m[4] * y + m[8] * z;
  out[o + 1] = m[1] * x + m[5] * y + m[9] * z;
  out[o + 2] = m[2] * x + m[6] * y + m[10] * z;
  return out;
}

export function invertAffine(out, m) {
  const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  let det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) det = 1e-12;
  const inv = 1 / det;
  out[0] = A * inv; out[1] = -(b * i - c * h) * inv; out[2] = (b * f - c * e) * inv; out[3] = 0;
  out[4] = B * inv; out[5] = (a * i - c * g) * inv; out[6] = -(a * f - c * d) * inv; out[7] = 0;
  out[8] = C * inv; out[9] = -(a * h - b * g) * inv; out[10] = (a * e - b * d) * inv; out[11] = 0;
  const tx = m[12], ty = m[13], tz = m[14];
  out[12] = -(out[0] * tx + out[4] * ty + out[8] * tz);
  out[13] = -(out[1] * tx + out[5] * ty + out[9] * tz);
  out[14] = -(out[2] * tx + out[6] * ty + out[10] * tz);
  out[15] = 1;
  return out;
}

export function det3(m) {
  return m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
}

/** Unity euler (degrees, applied Z, then X, then Y) → quaternion [x,y,z,w]. */
export function eulerToQuat(ex, ey, ez, out = [0, 0, 0, 1]) {
  const hx = ex * DEG / 2, hy = ey * DEG / 2, hz = ez * DEG / 2;
  const cx = Math.cos(hx), sx = Math.sin(hx), cy = Math.cos(hy), sy = Math.sin(hy), cz = Math.cos(hz), sz = Math.sin(hz);
  // q = qy * qx * qz
  out[0] = cy * sx * cz + sy * cx * sz;
  out[1] = sy * cx * cz - cy * sx * sz;
  out[2] = cy * cx * sz - sy * sx * cz;
  out[3] = cy * cx * cz + sy * sx * sz;
  return out;
}

export function quatRotate(q, x, y, z, out, o = 0) {
  const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
  const ix = qw * x + qy * z - qz * y, iy = qw * y + qz * x - qx * z, iz = qw * z + qx * y - qy * x, iw = -qx * x - qy * y - qz * z;
  out[o] = ix * qw + iw * -qx + iy * -qz - iz * -qy;
  out[o + 1] = iy * qw + iw * -qy + iz * -qx - ix * -qz;
  out[o + 2] = iz * qw + iw * -qz + ix * -qy - iy * -qx;
  return out;
}

// ---------------------------------------------------------------- animation tracks
/** Sample a decoded clip track (t: times, v: rows) at time `time` → row (shared scratch). */
export function sampleTrack(tr, time, out) {
  const t = tr.t, v = tr.v, n = t.length;
  if (n === 1 || time <= t[0]) { const r = v[0]; for (let k = 0; k < r.length; k++) out[k] = r[k]; return out; }
  if (time >= t[n - 1]) { const r = v[n - 1]; for (let k = 0; k < r.length; k++) out[k] = r[k]; return out; }
  let i = 1; while (i < n && t[i] < time) i++;
  const a = v[i - 1], b = v[i], u = (time - t[i - 1]) / Math.max(1e-6, t[i] - t[i - 1]);
  for (let k = 0; k < a.length; k++) out[k] = a[k] + (b[k] - a[k]) * u;
  return out;
}

// ---------------------------------------------------------------- particle system
const SHAPE = { sphere: 0, shell: 1, hemi: 2, hemiShell: 3, cone: 4, box: 5, mesh: 6, coneShell: 7, coneVol: 8, coneVolShell: 9,
  circle: 10, circleEdge: 11, edge: 12, meshRenderer: 13, skinned: 14, boxShell: 15, boxEdge: 16, donut: 17, rect: 18 };

/** Per-system static data derived once from the exported ParticleSystem. */
export function prepareSystem(ps) {
  const im = ps.InitialModule || {};
  const em = ps.EmissionModule || {};
  const sh = ps.ShapeModule && ps.ShapeModule.enabled ? ps.ShapeModule : null;
  const prep = {
    dur: Math.max(0.0001, ps.lengthInSec || 1),
    loop: !!ps.looping,
    prewarm: !!ps.prewarm,
    delay: ps.startDelay,
    speed: ps.simulationSpeed ?? 1,
    world: ps.moveWithTransform === 1,      // simulationSpace: 0 local, 1 world
    scaling: ps.scalingMode ?? 1,
    max: Math.min(im.maxNumParticles ?? 1000, 400),
    im, em, sh,
    shapeQ: sh ? eulerToQuat(...(sh.m_Rotation || [0, 0, 0])) : null,
    vel: ps.VelocityModule || null,
    clamp: ps.ClampVelocityModule || null,
    force: ps.ForceModule || null,
    color: ps.ColorModule || null,
    size: ps.SizeModule || null,
    rot: ps.RotationModule || null,
    uv: ps.UVModule || null,
    noise: ps.NoiseModule || null,
    custom: ps.CustomDataModule || null,
    inherit: ps.InheritVelocityModule || null,
  };
  return prep;
}

/** Spawn position + direction from the shape module (system-local), into p.pos / p.dir. */
export function shapeSample(prep, R, pos, dir, mesh, emitT) {
  const sh = prep.sh;
  pos[0] = pos[1] = pos[2] = 0; dir[0] = 0; dir[1] = 0; dir[2] = 1;
  if (!sh) return;
  const rad = sh.radius && typeof sh.radius === 'object' && !Array.isArray(sh.radius) ? (sh.radius.value ?? 1) : (sh.radius ?? 1);
  const thick = sh.radiusThickness ?? 1;
  const arcV = sh.arc && typeof sh.arc === 'object' ? (sh.arc.value ?? 360) : (sh.arc ?? 360);
  const arcMode = sh.arc && typeof sh.arc === 'object' ? (sh.arc.mode ?? 0) : 0;
  const arc = arcV * DEG;
  const pickAngle = () => {
    if (arcMode === 1 && sh.arc.speed != null) {   // loop around the arc
      const sp = evalCurve(sh.arc.speed, 0, R());
      const f = ((emitT * sp) % 1 + 1) % 1;
      return f * arc;
    }
    return R() * arc;
  };
  const radial = () => rad * (1 - thick * (1 - Math.sqrt(R())));
  switch (sh.type) {
    case SHAPE.sphere: case SHAPE.shell: case SHAPE.hemi: case SHAPE.hemiShell: {
      const u = R() * 2 - 1, a = R() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      dir[0] = s * Math.cos(a); dir[1] = s * Math.sin(a); dir[2] = u;
      if (sh.type === SHAPE.hemi || sh.type === SHAPE.hemiShell) dir[2] = Math.abs(dir[2]);
      const r = sh.type === SHAPE.shell || sh.type === SHAPE.hemiShell ? rad : rad * (1 - thick * (1 - Math.cbrt(R())));
      pos[0] = dir[0] * r; pos[1] = dir[1] * r; pos[2] = dir[2] * r;
      break;
    }
    case SHAPE.cone: case SHAPE.coneShell: case SHAPE.coneVol: case SHAPE.coneVolShell: {
      const ang = (sh.angle ?? 25) * DEG;
      const a = pickAngle();
      const rr = sh.type === SHAPE.coneShell || sh.type === SHAPE.coneVolShell ? rad : radial();
      const f = rad > 0 ? rr / rad : 0;
      const cx = Math.cos(a), cy = Math.sin(a);
      pos[0] = cx * rr; pos[1] = cy * rr; pos[2] = 0;
      const spread = Math.sin(ang) * (rad > 0 ? f : Math.sqrt(R()));
      dir[0] = cx * spread; dir[1] = cy * spread; dir[2] = Math.cos(ang * (rad > 0 ? f : 1));
      const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1; dir[0] /= dl; dir[1] /= dl; dir[2] /= dl;
      if (sh.type === SHAPE.coneVol || sh.type === SHAPE.coneVolShell) {
        const L = (sh.length ?? 5) * R();
        pos[0] += dir[0] * L; pos[1] += dir[1] * L; pos[2] += dir[2] * L;
      }
      break;
    }
    case SHAPE.box: case SHAPE.boxShell: case SHAPE.boxEdge: {
      pos[0] = R() - 0.5; pos[1] = R() - 0.5; pos[2] = R() - 0.5;
      if (sh.type !== SHAPE.box) { const k = Math.floor(R() * 3); pos[k] = pos[k] < 0 ? -0.5 : 0.5; }
      dir[0] = 0; dir[1] = 0; dir[2] = 1;
      break;
    }
    case SHAPE.circle: case SHAPE.circleEdge: {
      const a = pickAngle();
      const r = sh.type === SHAPE.circleEdge ? rad : radial();
      pos[0] = Math.cos(a) * r; pos[1] = Math.sin(a) * r; pos[2] = 0;
      dir[0] = Math.cos(a); dir[1] = Math.sin(a); dir[2] = 0;
      break;
    }
    case SHAPE.edge: {
      pos[0] = (R() * 2 - 1) * rad; pos[1] = 0; pos[2] = 0;
      dir[0] = 0; dir[1] = 1; dir[2] = 0;
      break;
    }
    case SHAPE.donut: {
      const a = pickAngle(), b = R() * Math.PI * 2, dr = sh.donutRadius ?? 0.2;
      const cx = Math.cos(a), cy = Math.sin(a);
      const rr = dr * Math.sqrt(R());
      pos[0] = cx * (rad + Math.cos(b) * rr); pos[1] = cy * (rad + Math.cos(b) * rr); pos[2] = Math.sin(b) * rr;
      dir[0] = cx * Math.cos(b); dir[1] = cy * Math.cos(b); dir[2] = Math.sin(b);
      break;
    }
    case SHAPE.rect: {
      pos[0] = R() - 0.5; pos[1] = R() - 0.5; pos[2] = 0;
      dir[0] = 0; dir[1] = 0; dir[2] = 1;
      break;
    }
    case SHAPE.mesh: case SHAPE.meshRenderer: case SHAPE.skinned: {
      if (mesh && mesh.v && mesh.v.length >= 3) {
        const n = mesh.v.length / 3, i = Math.floor(R() * n) * 3;
        pos[0] = mesh.v[i]; pos[1] = mesh.v[i + 1]; pos[2] = mesh.v[i + 2];
        const l = Math.hypot(pos[0], pos[1], pos[2]) || 1;
        dir[0] = pos[0] / l; dir[1] = pos[1] / l; dir[2] = pos[2] / l;
      }
      break;
    }
    default: break;
  }
  // randomise direction / position
  const rd = sh.randomDirectionAmount || 0, sd = sh.sphericalDirectionAmount || 0;
  if (rd > 0 || sd > 0) {
    let rx = R() * 2 - 1, ry = R() * 2 - 1, rz = R() * 2 - 1;
    const rl = Math.hypot(rx, ry, rz) || 1; rx /= rl; ry /= rl; rz /= rl;
    const pl = Math.hypot(pos[0], pos[1], pos[2]) || 1;
    dir[0] += (rx - dir[0]) * rd + (pos[0] / pl - dir[0]) * sd;
    dir[1] += (ry - dir[1]) * rd + (pos[1] / pl - dir[1]) * sd;
    dir[2] += (rz - dir[2]) * rd + (pos[2] / pl - dir[2]) * sd;
    const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1; dir[0] /= dl; dir[1] /= dl; dir[2] /= dl;
  }
  const rp = sh.randomPositionAmount || 0;
  if (rp > 0) { pos[0] += (R() * 2 - 1) * rp; pos[1] += (R() * 2 - 1) * rp; pos[2] += (R() * 2 - 1) * rp; }
  // shape transform (position, rotation, scale)
  const sc = sh.m_Scale || [1, 1, 1];
  pos[0] *= sc[0]; pos[1] *= sc[1]; pos[2] *= sc[2];
  if (sh.type === SHAPE.box || sh.type === SHAPE.boxShell || sh.type === SHAPE.boxEdge || sh.type === SHAPE.rect) { /* unit box scaled */ }
  dir[0] *= Math.sign(sc[0]) || 1; dir[1] *= Math.sign(sc[1]) || 1; dir[2] *= Math.sign(sc[2]) || 1;
  if (prep.shapeQ) { quatRotate(prep.shapeQ, pos[0], pos[1], pos[2], pos); quatRotate(prep.shapeQ, dir[0], dir[1], dir[2], dir); }
  const sp = sh.m_Position;
  if (sp) { pos[0] += sp[0]; pos[1] += sp[1]; pos[2] += sp[2]; }
}

// [CUSTOM 2026-12-01] (owner: the effects' CPU time — "you can start on 3a and gpu particle simulation") step()'s scratch:
// the vectors it turned between spaces were new arrays for every particle of every system, every frame (the garbage
// collector's 9 ms a frame of a 775-effect bench fight). The same sums, written into these.
const _sd = [0, 0, 0], _sp = [0, 0, 0];

/**
 * One running particle system. `node` gives the world matrix each step (set by the instance), `mesh` = shape mesh.
 * Particle storage: plain objects in a pooled array (≤ prep.max).
 */
export class Emitter {
  constructor(prep, seed, mesh = null) {
    this.prep = prep;
    this.R = rng(seed);
    this.mesh = mesh;
    this.parts = [];
    this.pool = [];
    this.t = 0;              // system time since play (incl. delay)
    this.emitAcc = 0;
    this.bursts = (prep.em.m_Bursts || []).map(() => ({ done: 0, next: 0 }));
    this.delay = evalCurve(prep.delay, 0, this.R());
    this.stopped = false;    // no more emission
    this.playing = true;
    this.subs = null;        // [{ emitter, type }] set by the instance
    this.lastPos = null;
    this.ovr = null;         // animated overrides (startColor, startSize, emission rate …)
    // ([CUSTOM 2026-12-01] every field a system can come to hold, in one order: one object layout for step() to read)
    this._sub = null; this._Wk = null; this._inv = null; this._inv2 = null; this._W0 = null;
    this.held = 0; this.burstOwed = null; this.sustain = false;
    // [CUSTOM 2026-12-07] (owner: "can you make a low quality setting" — "lite") 设置「精简特效」: the share of its emission this
    // system keeps — the game's own (FxLODSetting ParticleDetailsHooker._detailPercentage: rate over time and every
    // burst's count × it, ApplyLowDetailPS) or ours for a busy spray of an effect without one (player.js liteOf)
    this.lod = 1;
    this.burstLod = 1;   // (the bursts' share: the game's hooker scales them too; our own thinning leaves them whole)
  }

  get alive() { return this.parts.length; }

  /** Finished: emission over and no particle left. */
  get done() {
    if (this.parts.length) return false;
    if (this.stopped) return true;
    return !this.prep.loop && this.t >= this.delay + this.prep.dur;
  }

  stop() { this.stopped = true; }

  _new() { return this.pool.pop() || { p: [0, 0, 0], v: [0, 0, 0], sv: [0, 0, 0], c: [1, 1, 1, 1], sz: [1, 1, 1], r: [0, 0, 0], rs: [0, 0, 0], age: 0, life: 1, rnd: 0, rnd2: 0, rnd3: 0, frame0: 0, cd: [0, 0, 0, 0], _sm: 1, th: null, thAge: 0 }; }

  /**
   * Emit `n` particles at system time fraction `nt`. W = system world matrix (used for world-space spawns),
   * at = optional world position override (sub emitters).
   */
  emit(n, nt, W, at = null, inheritVel = null) {
    const prep = this.prep, im = prep.im, R = this.R, ov = this.ovr;
    const pos = [0, 0, 0], dir = [0, 0, 1];
    for (let k = 0; k < n; k++) {
      if (this.parts.length >= prep.max) return;
      const p = this._new();
      shapeSample(prep, R, pos, dir, this.mesh, this.t);
      const speed = (ov && ov.startSpeed != null ? ov.startSpeed : evalCurve(im.startSpeed, nt, R()));
      p.life = Math.max(0.01, ov && ov.startLifetime != null ? ov.startLifetime : evalCurve(im.startLifetime, nt, R()));
      p.age = 0;
      p.v[0] = dir[0] * speed; p.v[1] = dir[1] * speed; p.v[2] = dir[2] * speed;
      // [CUSTOM] (user report 2026-10-17) a world-space system that moved during the step spawns its particles along
      // that movement and spread over the step's time, as Unity does: the ones due in one frame no longer share the
      // emitter's end position and age (夕's sword-tip ribbon zig-zagged between them)
      let Wk = W;
      const sub = this._sub;
      if (!at && prep.world && sub && n > 1 && W) {
        const f = (k + 1) / n;
        Wk = this._Wk || (this._Wk = mat4());
        for (let i = 0; i < 16; i++) Wk[i] = sub.W0[i] + (W[i] - sub.W0[i]) * f;
        p.age = (1 - f) * sub.dt;
      } else if (!at && prep.world && sub && n === 1 && W) {
        // one particle in the step: born at a random moment of it
        const f = R();
        Wk = this._Wk || (this._Wk = mat4());
        for (let i = 0; i < 16; i++) Wk[i] = sub.W0[i] + (W[i] - sub.W0[i]) * f;
        p.age = (1 - f) * sub.dt;
      }
      if (at) {
        // world position (sub emitter birth / death): keep it in the space the system simulates in
        if (prep.world) { p.p[0] = at[0] + pos[0]; p.p[1] = at[1] + pos[1]; p.p[2] = at[2] + pos[2]; }
        else { const inv = this._inv || (this._inv = mat4()); invertAffine(inv, W); xformPoint(inv, at[0], at[1], at[2], p.p); p.p[0] += pos[0]; p.p[1] += pos[1]; p.p[2] += pos[2]; }
      } else if (prep.world) {
        xformPoint(Wk, pos[0], pos[1], pos[2], p.p);
        xformDir(Wk, p.v[0], p.v[1], p.v[2], p.v);
        if (prep.scaling !== 0) {
          // velocity is not scaled by the hierarchy in local / shape scaling: renormalise to the unscaled speed
          const l = Math.hypot(p.v[0], p.v[1], p.v[2]);
          if (l > 1e-6) { const f = Math.abs(speed) / l; p.v[0] *= f; p.v[1] *= f; p.v[2] *= f; }
        }
      } else { p.p[0] = pos[0]; p.p[1] = pos[1]; p.p[2] = pos[2]; }
      if (inheritVel && prep.inherit) { const m = evalCurve(prep.inherit.m_Curve, 0, R()); p.v[0] += inheritVel[0] * m; p.v[1] += inheritVel[1] * m; p.v[2] += inheritVel[2] * m; }
      const s = ov && ov.startSize != null ? ov.startSize : evalCurve(im.startSize, nt, R());
      if (im.size3D) {
        p.sz[0] = s; p.sz[1] = evalCurve(im.startSizeY, nt, R()); p.sz[2] = evalCurve(im.startSizeZ, nt, R());
      } else { p.sz[0] = p.sz[1] = p.sz[2] = s; }
      const flipRot = (im.randomizeRotationDirection || 0) > 0 && R() < im.randomizeRotationDirection * 0.5 ? -1 : 1;
      if (im.rotation3D) {
        p.r[0] = evalCurve(im.startRotationX, nt, R()) * flipRot; p.r[1] = evalCurve(im.startRotationY, nt, R()) * flipRot;
      } else { p.r[0] = 0; p.r[1] = 0; }
      p.r[2] = evalCurve(im.startRotation, nt, R()) * flipRot;
      p.rs[0] = p.rs[1] = p.rs[2] = 0;
      evalGradient(ov && ov.startColor ? ov.startColor : im.startColor, nt, R(), p.c);
      if (ov && ov.startColorMul) { for (let i = 0; i < 4; i++) p.c[i] *= ov.startColorMul[i]; }
      p.rnd = R(); p.rnd2 = R(); p.rnd3 = R();
      p.frame0 = prep.uv ? evalCurve(prep.uv.startFrame, 0, R()) : 0;
      // [CUSTOM 2026-12-19] (owner: "civilight eterna s3 … looks like the swords on the border of her skill turning 90
      // degrees for like one or two frames, then quickly fixes upright") a particle is born moving at its start
      // velocity: drawn before its first update with none, a stretched one had no direction and lay along the screen's
      // x — her outfit's (epoque#50) eight range swords (one particle each, reborn together every 5 s) turned 90° for
      // a frame
      p.sv[0] = p.v[0]; p.sv[1] = p.v[1]; p.sv[2] = p.v[2];
      this.parts.push(p);
      if (this.subs) for (const s2 of this.subs) if (s2.type === 0) s2.pending.push([p, 0]);
    }
  }

  /** Advance by dt (seconds of effect time). W = current system world matrix (for local → world on spawn). */
  step(dt, W) {
    const prep = this.prep;
    dt *= prep.speed;
    const t0 = this.t, t1 = t0 + dt;
    this.t = t1;
    let owed = 0, owedNt = 0;
    const delay = this.delay;
    // [CUSTOM 2026-12-01] nothing alive and nothing to emit any more (stopped, or a one-shot system past its duration)
    // with nothing owed: every block below would do nothing — two thirds of a busy fight's systems, every frame
    if (this.parts.length === 0 && !this.burstOwed && (this.stopped || (!prep.loop && t0 - delay >= prep.dur))) {
      if (prep.world && W) { if (!this._W0) this._W0 = new Float32Array(16); this._W0.set(W); }
      return;
    }
    // ---- emission
    if (!this.stopped && t1 >= delay) {
      const dur = prep.dur;
      const a = Math.max(0, t0 - delay), b = t1 - delay;
      const active = prep.loop || a < dur;
      if (active) {
        const tl = prep.loop ? (b % dur) : Math.min(b, dur);
        const nt = tl / dur;
        const em = prep.em;
        if (em.enabled !== 0) {
          // (an animated rate replaces the module's curve, the game's low-detail share with it — Unity's animator writes
          // the property the hooker scaled [ASSUMED])
          const rate = this.ovr && this.ovr.rate != null ? this.ovr.rate : evalCurve(em.rateOverTime, nt, this.R()) * this.lod;
          const span = prep.loop ? (b - a) : Math.max(0, Math.min(b, dur) - a);
          this.emitAcc += rate * span;
          // rate over distance
          if (em.rateOverDistance && W) {
            const lp = this.lastPos;
            if (lp) {
              const d = Math.hypot(W[12] - lp[0], W[13] - lp[1], W[14] - lp[2]);
              this.emitAcc += evalCurve(em.rateOverDistance, nt, this.R()) * d;
              lp[0] = W[12]; lp[1] = W[13]; lp[2] = W[14];
            } else this.lastPos = [W[12], W[13], W[14]];
          }
          const n = Math.floor(this.emitAcc);
          if (n > 0) {
            this.emitAcc -= n;
            const k = Math.min(n, 60, Math.max(0, prep.max - this.parts.length));
            // (a world-space system: where the emitter was at the step's start, for spawning along its movement)
            this._sub = prep.world && this._W0 && W ? { W0: this._W0, dt } : null;
            if (k > 0) this.emit(k, nt, W);
            this._sub = null;
            // full (max particles): hold one back for the first free slot instead of dropping it, so a continuous
            // system at its cap (maxNumParticles 1, e.g. Angelina's S3 ground glow) is refilled the frame its
            // particle dies rather than up to 1 / rate later (a visible blink)
            if (n > k) this.held = 1;
          }
          if (this.held && rate > 0) { owed += this.held; owedNt = nt; }
          const bursts = em.m_Bursts || [];
          for (let i = 0; i < bursts.length; i++) {
            const bu = bursts[i], st = this.bursts[i];
            const cycles = bu.cycleCount || 1, iv = Math.max(0.01, bu.repeatInterval || 0.01);
            // burst times within this loop iteration
            const loopIdx = prep.loop ? Math.floor(b / dur) : 0;
            if (st.loop !== loopIdx) { st.loop = loopIdx; st.done = 0; }
            const lt = prep.loop ? b - loopIdx * dur : b;
            // sustain (a continuous aura, render/ofx/battle.js CONTINUOUS): a single-shot burst of a looping system also
            // fires half a loop later, so the next particle is already up while the last one fades out
            if (this.sustain && prep.loop && cycles === 1) {
              if (st.half !== loopIdx && lt >= bu.time + dur / 2) {
                st.half = loopIdx;
                const cnt = Math.round(evalCurve(bu.countCurve, nt, this.R()) * this.burstLod);
                if (cnt > 0) this.emit(cnt, nt, W);
              }
            }
            while (st.done < cycles && lt >= bu.time + st.done * iv) {
              st.done++;
              if ((bu.probability ?? 1) >= 1 || this.R() < bu.probability) {
                const cnt = Math.round(this.ovr && this.ovr.burst != null ? this.ovr.burst : evalCurve(bu.countCurve, nt, this.R()) * this.burstLod);
                const k = Math.min(cnt, Math.max(0, prep.max - this.parts.length));
                if (k > 0) this.emit(k, nt, W);
                if (cnt > k) {
                  owed += cnt - k; owedNt = nt;
                  // [CUSTOM 2026-11-23] (owner's report: 焰影苇草's S3 light flickered, her wings vanished at times) kept past
                  // this step: a capped burst (maxNumParticles 1, lifetime 3 s, one burst a 1 s loop — her wings
                  // reed2_skill_03_buff_04 `wine`, the `grow` / `darkglow` lights) whose particle dies a frame after the
                  // next burst — ours are born at the step's end, not on the burst's time as Unity's — refills the slot
                  // the frame it frees, not a whole loop later (Unity's particle dies on the burst's own frame)
                  this.burstOwed = { n: cnt - k, nt, until: t1 + (prep.loop ? dur : 0) };
                }
              }
            }
          }
        }
      }
    }
    // ---- simulate
    const parts = this.parts;
    const vel = prep.vel, clamp = prep.clamp, force = prep.force, noise = prep.noise;
    const g = (prep.im.gravityModifier != null ? evalCurve(prep.im.gravityModifier, 0, 0.5) : 0) * 9.81;
    let inv = null;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.age += dt;
      if (p.age >= p.life) {
        if (this.subs) for (const s2 of this.subs) if (s2.type === 1) {
          const wp = prep.world ? [p.p[0], p.p[1], p.p[2]] : xformPoint(W, p.p[0], p.p[1], p.p[2], [0, 0, 0]);
          s2.deaths.push(wp);
        }
        parts[i] = parts[parts.length - 1]; parts.pop(); this.pool.push(p);
        continue;
      }
      const lt = p.age / p.life;
      // gravity (world −y in Unity; for local simulation transform the world gravity into local space)
      if (g) {
        if (prep.world) p.v[1] -= g * dt;
        else {
          if (!inv) { inv = this._inv2 || (this._inv2 = mat4()); invertAffine(inv, W); }
          const d = xformDir(inv, 0, -g * dt, 0, _sd);
          p.v[0] += d[0]; p.v[1] += d[1]; p.v[2] += d[2];
        }
      }
      if (force && force.enabled !== 0) {
        const fx = evalCurve(force.x, lt, p.rnd), fy = evalCurve(force.y, lt, p.rnd), fz = evalCurve(force.z, lt, p.rnd);
        if (force.inWorldSpace && !prep.world) {
          if (!inv) { inv = this._inv2 || (this._inv2 = mat4()); invertAffine(inv, W); }
          const d = xformDir(inv, fx, fy, fz, _sd);
          p.v[0] += d[0] * dt; p.v[1] += d[1] * dt; p.v[2] += d[2] * dt;
        } else if (!force.inWorldSpace && prep.world) {
          const d = xformDir(W, fx, fy, fz, _sd);
          p.v[0] += d[0] * dt; p.v[1] += d[1] * dt; p.v[2] += d[2] * dt;
        } else { p.v[0] += fx * dt; p.v[1] += fy * dt; p.v[2] += fz * dt; }
      }
      // velocity over lifetime (added, not accumulated)
      let ax = 0, ay = 0, az = 0;
      if (vel && vel.enabled !== 0) {
        ax = evalCurve(vel.x, lt, p.rnd3); ay = evalCurve(vel.y, lt, p.rnd3); az = evalCurve(vel.z, lt, p.rnd3);
        if (vel.inWorldSpace && !prep.world) {
          if (!inv) { inv = this._inv2 || (this._inv2 = mat4()); invertAffine(inv, W); }
          const d = xformDir(inv, ax, ay, az, _sd); ax = d[0]; ay = d[1]; az = d[2];
        } else if (!vel.inWorldSpace && prep.world) {
          const d = xformDir(W, ax, ay, az, _sd); ax = d[0]; ay = d[1]; az = d[2];
        }
        // orbital / radial (system-local, approximate)
        const ox = evalCurve(vel.orbitalX, lt, p.rnd3), oy = evalCurve(vel.orbitalY, lt, p.rnd3), oz = evalCurve(vel.orbitalZ, lt, p.rnd3);
        if (ox || oy || oz) {
          const px = p.p[0], py = p.p[1], pz = p.p[2];
          ax += oy * pz - oz * py; ay += oz * px - ox * pz; az += ox * py - oy * px;
        }
        const rad = evalCurve(vel.radial, lt, p.rnd3);
        if (rad) { const l = Math.hypot(p.p[0], p.p[1], p.p[2]) || 1; ax += p.p[0] / l * rad; ay += p.p[1] / l * rad; az += p.p[2] / l * rad; }
        const sm = vel.speedModifier != null ? evalCurve(vel.speedModifier, lt, p.rnd3) : 1;
        if (sm !== 1) { p.v[0] *= 1; }
        p._sm = sm;
      } else p._sm = 1;
      // limit velocity over lifetime — on the particle's whole velocity, its velocity-over-lifetime part included
      // [CUSTOM] (user report 2026-10-31, against the official footage: 拉普兰德 S2's sparks and wave flew 3–10 tiles
      // ahead) the limit acted on the start velocity only, so a velocity-over-lifetime of 10–20 u/s (her xingdian /
      // trail) was never held back; the official ones stop within about a tile. The excess of the total is damped and the
      // stored velocity takes the difference, so the next frame's added velocity is held back as well.
      if (clamp && clamp.enabled !== 0) {
        const lim = evalCurve(clamp.magnitude, lt, p.rnd2);
        const sm0 = p._sm || 1;
        const tx = p.v[0] * sm0 + ax, ty = p.v[1] * sm0 + ay, tz = p.v[2] * sm0 + az;
        const sp = Math.hypot(tx, ty, tz);
        if (sp > lim && sp > 1e-6) {
          const damp = clamp.dampen ?? 1;
          const ns = sp - (sp - lim) * damp * Math.min(1, dt * 30);
          const f = ns / sp;
          p.v[0] = (tx * f - ax) / sm0; p.v[1] = (ty * f - ay) / sm0; p.v[2] = (tz * f - az) / sm0;
        }
      }
      let nx = 0, ny = 0, nz = 0;
      if (noise && noise.enabled !== 0) {
        const st = evalCurve(noise.strength, lt, p.rnd2) * (noise.positionAmount != null ? evalCurve(noise.positionAmount, lt, 0.5) : 1);
        const fq = (noise.frequency || 0.5) * 2.5, ph = p.rnd * 100 + this.t * (noise.scrollSpeed ? evalCurve(noise.scrollSpeed, 0, 0.5) : 0) * 2;
        nx = Math.sin(p.p[1] * fq + ph) * st; ny = Math.sin(p.p[2] * fq + ph * 1.3) * st; nz = Math.sin(p.p[0] * fq + ph * 0.7) * st;
      }
      const sm = p._sm;
      p.sv[0] = p.v[0] * sm + ax + nx; p.sv[1] = p.v[1] * sm + ay + ny; p.sv[2] = p.v[2] * sm + az + nz;
      p.p[0] += p.sv[0] * dt; p.p[1] += p.sv[1] * dt; p.p[2] += p.sv[2] * dt;
      // rotation over lifetime (degrees→radians in export: Unity stores radians in curves)
      const rot = prep.rot;
      if (rot && rot.enabled !== 0) {
        if (rot.separateAxes) { p.r[0] += evalCurve(rot.x, lt, p.rnd2) * dt; p.r[1] += evalCurve(rot.y, lt, p.rnd2) * dt; }
        p.r[2] += evalCurve(rot.curve, lt, p.rnd2) * dt;
      }
    }
    if (owed > 0 && !this.stopped && parts.length < prep.max) {
      const k = Math.min(owed, prep.max - parts.length);
      this.emit(k, owedNt, W);
      if (this.held) this.held = 0;
      if (this.burstOwed) this.burstOwed = null;
    } else if (this.burstOwed) {
      // (a capped burst still owed from an earlier step: its slot freed now, or given up once a loop has gone by)
      const bo = this.burstOwed;
      if (this.stopped || this.t > bo.until) this.burstOwed = null;
      else if (parts.length < prep.max) {
        const k = Math.min(bo.n, prep.max - parts.length);
        this.emit(k, bo.nt, W);
        bo.n -= k;
        if (bo.n <= 0) this.burstOwed = null;
      }
    }
    // (where a world-space emitter is now: the next step spawns along its movement from here)
    if (prep.world && W) { if (!this._W0) this._W0 = new Float32Array(16); this._W0.set(W); }
    // ---- sub emitters
    if (this.subs) {
      for (const s2 of this.subs) {
        if (s2.type === 1 && s2.deaths.length) {
          for (const wp of s2.deaths) s2.emitter.emit(Math.max(1, s2.count || 1), 0, s2.W || W, wp);
          s2.deaths.length = 0;
        }
        if (s2.type === 0 && s2.pending.length) {
          // birth: continuous emission following each parent particle → approximate with a burst at birth
          for (const [p] of s2.pending) {
            const wp = prep.world ? [p.p[0], p.p[1], p.p[2]] : xformPoint(W, p.p[0], p.p[1], p.p[2], [0, 0, 0]);
            s2.emitter.emit(Math.max(1, s2.count || 1), 0, s2.W || W, wp);
          }
          s2.pending.length = 0;
        }
      }
    }
  }

  /** Simulate `sec` instantly (prewarm). */
  prewarm(W) {
    const n = Math.min(60, Math.ceil(this.prep.dur / 0.05));
    for (let i = 0; i < n; i++) this.step(0.05, W);
  }
}

/** Per-particle visual state at its current age: colour, size (3), rotation, sheet frame, custom data. */
export function particleLook(prep, p, outC, outS) {
  const lt = p.age / p.life;
  outC[0] = p.c[0]; outC[1] = p.c[1]; outC[2] = p.c[2]; outC[3] = p.c[3];
  const cm = prep.color;
  if (cm && cm.enabled !== 0) {
    evalGradient(cm.gradient, lt, p.rnd, _g1);
    outC[0] *= _g1[0]; outC[1] *= _g1[1]; outC[2] *= _g1[2]; outC[3] *= _g1[3];
  }
  outS[0] = p.sz[0]; outS[1] = p.sz[1]; outS[2] = p.sz[2];
  const sm = prep.size;
  if (sm && sm.enabled !== 0) {
    if (sm.separateAxes) {
      outS[0] *= evalCurve(sm.curve, lt, p.rnd); outS[1] *= evalCurve(sm.y, lt, p.rnd); outS[2] *= evalCurve(sm.z, lt, p.rnd);
    } else {
      const f = evalCurve(sm.curve, lt, p.rnd); outS[0] *= f; outS[1] *= f; outS[2] *= f;
    }
  }
  return lt;
}

/** Texture sheet frame (0…tiles−1) of a particle, or −1 without a sheet. */
export function sheetFrame(prep, p, lt) {
  const uv = prep.uv;
  if (!uv || uv.enabled === 0) return -1;
  const tx = uv.tilesX || 1, ty = uv.tilesY || 1;
  const total = uv.animationType === 1 ? tx : tx * ty;
  const cyc = uv.cycles || 1;
  let f = evalCurve(uv.frameOverTime, (lt * cyc) % 1, p.rnd2) ;
  // frameOverTime is normalised (0…1 of the sheet) in the serialized data
  f *= total;
  f = Math.floor(f + p.frame0) % total;
  if (f < 0) f += total;
  if (uv.animationType === 1) {
    const row = uv.rowMode === 1 ? Math.floor(p.rnd3 * ty) : (uv.rowIndex || 0);
    return row * tx + f;
  }
  return f;
}

/** Custom data (Custom1 → out[0..3], Custom2 → out[4..7]) of a particle at lifetime fraction lt. */
export function customData(prep, p, lt, out) {
  out.fill(0);
  const cd = prep.custom;
  if (!cd || cd.enabled === 0) return out;
  for (let s = 0; s < 2; s++) {
    const mode = s === 0 ? cd.mode0 : cd.mode1;
    if (mode === 1) {   // vector
      const n = s === 0 ? (cd.vectorComponentCount0 ?? 4) : (cd.vectorComponentCount1 ?? 4);
      for (let k = 0; k < Math.min(4, n); k++) out[s * 4 + k] = evalCurve(cd[`vector${s}_${k}`], lt, p.rnd);
    } else if (mode === 2) {   // colour
      evalGradient(s === 0 ? cd.color0 : cd.color1, lt, p.rnd, _g1);
      for (let k = 0; k < 4; k++) out[s * 4 + k] = _g1[k];
    }
  }
  return out;
}
