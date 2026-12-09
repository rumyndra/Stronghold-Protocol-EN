// [CUSTOM 2026-12-04] (owner: "Not just server side, client vfx sfx timings") 浊心斯卡蒂's client cues against the game
// install: her 海嗣's official effects (bindings chars.token_10017_skadi2_dedant: birth, its Default mode's range look;
// its effect document token_skadi2), its mode S<N> while her skill runs (render/units.js FORMS) with its Skill clip once
// (render/app.js CLIP_ON_FX), and her talent's eye (bindings talentFx skadi2_t_2[atk][2] → skadi2_buff_01_eye).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { installFakePixi } from './fakepixi.js';

const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const BIND = 'public/assets/ofx/_bindings.json';
const has = (p) => fs.existsSync(new URL('../../' + p, import.meta.url));

test('the 海嗣 forms S1–S3 swap no clip; its skill-buff ofx plays its Skill clip once', async () => {
  const fake = installFakePixi();
  try {
    const { FORMS } = await import('../../public/js/render/units.js');
    const f = FORMS.token_10017_skadi2_dedant;
    for (const k of ['S1', 'S2', 'S3']) { assert.ok(f[k]); assert.equal(f[k].change, null); assert.deepEqual(f[k].roles, {}); }
  } finally { fake.restore?.(); }
  const app = read('public/js/render/app.js');
  const m = app.match(/\{ kind: 'ofx', when: \(x\) => \/(.+?)\/\.test\(String\(x\.name \|\| ''\)\) && !x\.stop, who: \(x\) => x\.id, clip: 'Skill' \}/);
  assert.ok(m, 'CLIP_ON_FX entry');
  const re = new RegExp(m[1].replace(/\\\\/g, '\\'));
  assert.ok(re.test('token_skadi2_skill_03_buff') && !re.test('token_skadi2_buff_01_range'));
});

test('bindings: the 海嗣 (birth, Default-mode range look, modes S1–S3) and her eye', { skip: !has(BIND) && 'no extracted effects' }, () => {
  const b = JSON.parse(read(BIND));
  const t = b.chars.token_10017_skadi2_dedant;
  assert.equal(t.birth, 'token_skadi2_birth_01_start');
  assert.equal(t.fxDoc, 'token_skadi2');
  assert.deepEqual(t.modes.Default.aura, ['token_skadi2_buff_01_range']);
  assert.deepEqual(t.modeOrder, ['Default', 'S1', 'S2', 'S3']);
  assert.ok(!t.aura, 'the range look is its Default mode\'s, not always-on');
  assert.deepEqual(b.chars.char_1012_skadi2.talentFx, [['skadi2_t_2[atk][2]', 'skadi2_buff_01_eye', null]]);
  if (has('public/assets/ofx/token_skadi2.json')) {
    const d = JSON.parse(read('public/assets/ofx/token_skadi2.json'));
    for (const n of ['token_skadi2_birth_01_start', 'token_skadi2_buff_01_range', 'token_skadi2_skill_01_buff', 'token_skadi2_skill_02_buff', 'token_skadi2_skill_03_buff']) assert.ok(d.prefabs[n], n);
  }
});

test('ofx _updateLooks: the base mode loops its passive effect buffs (modes.Default.aura); the 海嗣\'s S<N> form takes it off', async () => {
  const { OfxBattle } = await import('../../public/js/render/ofx/battle.js');
  const rec = { modes: { Default: { abilities: [], buffs: [['skadi2_heal', '']], aura: ['token_skadi2_buff_01_range'] }, S1: { abilities: [], buffs: [['skadi2_heal', '']] }, S2: { abilities: [], buffs: [] }, S3: { abilities: [], buffs: [] } },
    modeOrder: ['Default', 'S1', 'S2', 'S3'] };
  const o = Object.create(OfxBattle.prototype);
  const playing = new Map();
  Object.assign(o, {
    enabled: true, bind: { skills: {} }, skills: new Map(), looks: new Map(),
    lib: { ready: () => true, prepare() {} },
    _rec: () => rec, _doc: () => ({ key: 'token_skadi2', prefabs: {} }), _docFor: (n, d) => d, _swapFx: (v, n) => n,
    playFx(v, d, n) { const g = { stopped: false, stop() { this.stopped = true; playing.delete(n); } }; playing.set(n, g); return g; },
  });
  const view = { id: 7, alive: true, form: null, info: { side: 'ally', kind: 'token', defId: 'token_10017_skadi2_dedant', spine: 'token_10017_skadi2_dedant' } };
  o.looks.set(view.id, { view, mode: undefined, on: new Map() });
  o._updateLooks();
  assert.deepEqual([...playing.keys()], ['token_skadi2_buff_01_range']);
  view.form = 'S1';
  o._updateLooks();
  assert.equal(playing.size, 0, 'off in its skill mode');
  view.form = null;
  o._updateLooks();
  assert.deepEqual([...playing.keys()], ['token_skadi2_buff_01_range'], 'back after the skill');
});

// [CUSTOM 2026-12-04] (owner: "There's a visible ring during s3, I don't think the ring border was visible in game")
// Torappu.Fx.FxUVRotation (tools/ofx/uvrot.py → material `uvr`; render/ofx/player.js uvRotations, stream.js packBlock)
test('FxUVRotation: the turn matrices per texture, only for the shader read; the stream block carries them', async () => {
  const { uvRotations } = await import('../../public/js/render/ofx/player.js');
  const { packBlock, MAT_VEC4 } = await import('../../public/js/render/ofx/stream.js');
  const ram = 'Torappu/Particles/Ram/Disturb(CustomData)';
  const r = uvRotations({ sh: ram, uvr: [0, 180, 90, 0] });
  assert.deepEqual(r.uRotM, [1, 0, 0, 1]);
  assert.deepEqual(r.uRotD.map((x) => Math.round(x)), [-1, 0, 0, -1], 'dissolve turned half round');
  assert.deepEqual(r.uRotR.map((x) => Math.round(x)), [0, 1, -1, 0], 'ramp a quarter');
  assert.deepEqual(uvRotations({ sh: 'Torappu/Particles/AlphaBlend', uvr: [0, 180, 0, 0] }).uRotD, [1, 0, 0, 1], 'another family: untouched');
  assert.deepEqual(uvRotations({ sh: ram }).uRotR, [1, 0, 0, 1]);
  assert.equal(MAT_VEC4, 23);
  const zero = [0, 0, 0, 0];
  const u = { uMainST: zero, uMainSpeed: [0, 0], uDistSpeed: [0, 0], uDistST: zero, uDistInt: [0, 0], uDistOrigin: 0, uRamMask: 0, uDissST: zero, uDissSpeed: [0, 0], uMode: [0, 0],
    uDiss: [0, 0, 0], uDiss2ST: zero, uDiss2: [0, 0, 0], uRamST: zero, uMaskST: zero, uWeightST: zero, uHG: zero, uTint: zero, uFlags: zero, uK: zero, uKa: zero, uKb: zero, uKt: zero, ...r };
  const o = packBlock(u, new Float32Array(MAT_VEC4 * 4));
  assert.deepEqual([...o.slice(76, 92)].map((x) => Math.round(x)), [1, 0, 0, 1, -1, 0, 0, -1, 0, 1, -1, 0, 1, 0, 0, 1]);
  const none = packBlock({ ...u, uRotM: undefined, uRotD: undefined, uRotR: undefined, uRotT: undefined }, new Float32Array(MAT_VEC4 * 4));
  assert.deepEqual([...none.slice(76, 92)], [1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1], 'identity without turns');
  assert.match(read('public/js/render/ofx/remote.js'), /BLK = 92/);
  assert.match(read('public/js/render/ofx/fxWorker.js'), /BLK = 92/);
});

test('installed: the outfit S3 floor turns its dissolve 180° / ramp 90°; the 海嗣 effects carry their placement', { skip: !has('public/assets/ofx/sk_skadi2.json') && 'no extracted effects' }, () => {
  const d = JSON.parse(read('public/assets/ofx/sk_skadi2.json'));
  const bg = d.prefabs['skadi2_skill_03_buff_iteration#2'].nodes.find((n) => n.n === 'bg_01');
  assert.deepEqual(d.mats[bg.mr.mats[0]].uvr, [0, 180, 90, 0]);
  if (has('public/assets/ofx/token_skadi2.json')) {
    const t = JSON.parse(read('public/assets/ofx/token_skadi2.json'));
    for (const n of ['token_skadi2_birth_01_start', 'token_skadi2_buff_01_range', 'token_skadi2_skill_03_buff']) assert.equal(t.prefabs[n].fx?.loc, 5, `${n}: on the ground (fxmeta)`);
  }
});

// [CUSTOM 2026-12-04] (owner: "If you found a rule that didn't read before, apply to all and not just the operator I
// pointed out") the rules found on 浊心斯卡蒂, everywhere they apply
test('rollout: FxUVRotation on every shader that reads it (the RT one turns no main texture; slot 3 = ramp or weight)', async () => {
  const { uvRotations, UV_ROT_SHADERS } = await import('../../public/js/render/ofx/player.js');
  assert.equal(UV_ROT_SHADERS.size, 7);
  for (const sh of UV_ROT_SHADERS) assert.deepEqual(uvRotations({ sh, uvr: [0, 180, 0, 0] }).uRotD.map((x) => Math.round(x)), [-1, 0, 0, -1], sh);
  assert.deepEqual(uvRotations({ sh: 'Torappu/Particles/Disturb/Disturb(CustomData-RT)', uvr: [90, 0, 0, 0] }).uRotM, [1, 0, 0, 1]);
  assert.deepEqual(uvRotations({ sh: 'Torappu/Particles/Disturb/Disturb(CustomData)', uvr: [90, 0, 0, 0] }).uRotM.map((x) => Math.round(x)), [0, 1, -1, 0]);
  const p = read('public/js/render/ofx/player.js');
  assert.match(p, /tex\(uWeight, rt\(uRotR, vUV \* uWeightST\.xy \+ uWeightST\.zw\)\)/, 'the weight texture takes slot 3');
  const tool = read('tools/ofx/uvrot.py');
  for (const sh of UV_ROT_SHADERS) assert.ok(tool.includes(`'${sh}'`), `uvrot.py patches ${sh}`);
});

test('rollout: installed documents carry turns only on the shaders that read them', { skip: !has('public/assets/ofx/sk_skadi2.json') && 'no extracted effects' }, async () => {
  const { UV_ROT_SHADERS } = await import('../../public/js/render/ofx/player.js');
  const dir = new URL('../../public/assets/ofx/', import.meta.url);
  let docs = 0;
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json') || f.startsWith('_')) continue;
    const txt = fs.readFileSync(new URL(f, dir), 'utf8');
    if (!txt.includes('|uvr:')) continue;
    docs++;
    for (const [id, m] of Object.entries(JSON.parse(txt).mats || {})) {
      if (!id.includes('|uvr:')) continue;
      assert.ok(UV_ROT_SHADERS.has(m.sh), `${f} ${id}: ${m.sh}`);
      assert.equal(m.uvr.length, 4);
    }
  }
  assert.ok(docs > 50, `turned documents: ${docs}`);
});

test('rollout: 斥罪\'s piles show their mode looks through a form (no always-on aura)', { skip: !has(BIND) && 'no extracted effects' }, async () => {
  const fake = installFakePixi();
  try {
    const { FORMS } = await import('../../public/js/render/units.js');
    assert.ok(FORMS.token_10027_ironmn_pile1.S1 && FORMS.token_10027_ironmn_pile2.S2);
  } finally { fake.restore?.(); }
  const b = JSON.parse(read(BIND));
  for (const k of ['token_10027_ironmn_pile1', 'token_10027_ironmn_pile2']) assert.ok(!b.chars[k]?.aura?.length, `${k}: no top-level aura`);
  assert.match(read('server/sim/content/kits/ops/op-ironmn.js'), /modeLook\(battle, 'S1', s1On\)/);
});
