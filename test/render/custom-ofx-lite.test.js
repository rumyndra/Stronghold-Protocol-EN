// [CUSTOM 2026-12-07] (owner: "can you make a low quality setting" — "Sorry not low, lite") 设置「精简特效」: the official
// effects as the game draws them on its LOW grading (Torappu.Fx.FxLODSetting: parts switched off, systems at a share of
// their emission — tools/ofx/fxlod.py → public/assets/ofx/_lod.json); an effect without one has its busy continuous
// sprays halved (render/ofx/player.js liteOf / ownLiteShare, render/ofx/core.js Emitter lod).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { liteOf, ownLiteShare, LITE_BUSY, LITE_SHARE } from '../../public/js/render/ofx/player.js';
import { Emitter, prepareSystem } from '../../public/js/render/ofx/core.js';
import { gfxFeatures, GFX_FEATURES } from '../../public/js/graphics.js';

const src = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('liteOf: the game\'s low-detail version by the prefab\'s name (any case), else our own thinning, else nothing', () => {
  const lib = { lod: { 'fx_skill_a': { h: [[3, 'glow']], p: [] }, 'fx_empty': { h: [], p: [] } } };
  assert.deepEqual(liteOf(lib, 'FX_Skill_A', {}), { lod: lib.lod.fx_skill_a });
  assert.deepEqual(liteOf(lib, 'fx_empty', {}), { own: true }, 'an entry with nothing in it is no version');
  assert.deepEqual(liteOf(lib, 'fx_other', {}), { own: true });
  assert.deepEqual(liteOf({ lod: null }, 'fx_skill_a', {}), { own: true }, 'the file not (yet) loaded');
  assert.equal(liteOf(lib, 'fx_other', null), null, 'no prefab');
});

test('ownLiteShare: half a continuous spray of LITE_BUSY+ live particles; trails, meshes, ribbons and the quiet ones whole', () => {
  const sys = (ps, pr = { m_RenderMode: 0 }) => ({ ps, pr, _prep: {} });
  const spray = (rate, life, extra = {}) => ({ EmissionModule: { enabled: 1, rateOverTime: rate }, InitialModule: { startLifetime: life }, ...extra });
  assert.deepEqual([LITE_BUSY, LITE_SHARE], [20, 0.5]);
  assert.equal(ownLiteShare(sys(spray(40, 0.5))), LITE_SHARE, '40 a second × 0.5 s = 20 alive');
  assert.equal(ownLiteShare(sys(spray(30, 0.5))), 1, '15 alive');
  assert.equal(ownLiteShare(sys(spray({ m: 1, s: 2, a: [[0, 5], [1, 20]] }, { m: 3, n: 0.2, s: 1 }))), LITE_SHARE, 'a curve: its top × the larger lifetime');
  assert.equal(ownLiteShare(sys(spray(100, 1, { TrailModule: { enabled: 1 } }))), 1, 'a trail');
  assert.equal(ownLiteShare(sys(spray(100, 1), { m_RenderMode: 4 })), 1, 'a mesh particle');
  assert.equal(ownLiteShare(sys(spray(100, 1), { m_RenderMode: 5 })), 1, 'a ribbon');
  assert.equal(ownLiteShare(sys({ EmissionModule: { enabled: 0, rateOverTime: 100 }, InitialModule: { startLifetime: 1 } })), 1, 'emission off');
  assert.equal(ownLiteShare({ ps: spray(100, 1), pr: {} }), 1, 'no system to run');
});

test('Emitter lod: the rate over time and the bursts at their shares; an animated rate is not scaled', () => {
  const ps = { lengthInSec: 1, looping: 1, InitialModule: { startLifetime: 5, maxNumParticles: 1000 },
    EmissionModule: { enabled: 1, rateOverTime: 100, m_Bursts: [{ time: 0.5, countCurve: 40, cycleCount: 1, repeatInterval: 1 }] } };
  const count = (lod, burstLod, ovr = null) => {
    const e = new Emitter(prepareSystem(ps), 7);
    e.lod = lod; e.burstLod = burstLod; e.ovr = ovr;
    for (let i = 0; i < 8; i++) e.step(0.125, null);   // one loop: the burst once, a second of the rate
    return e.alive;
  };
  assert.equal(count(1, 1), 140);
  assert.equal(count(0.5, 0.5), 70, 'the game\'s hooker: both');
  assert.equal(count(0.5, 1), 90, 'our own thinning: the rate only');
  assert.equal(count(0.5, 1, { rate: 100 }), 140, 'the animator\'s rate replaces the scaled one');
});

test('an instance takes the version: named parts off for good, named systems at their share; ours leaves the sub-emitters whole', () => {
  const p = src('public/js/render/ofx/player.js');
  assert.match(p, /for \(const \[i, name\] of lite\.lod\.h \|\| \[\]\) if \(nodes\[i\] && nodes\[i\]\.n === name\) this\.nodes\[i\]\.off = true;/);
  assert.match(p, /if \(em && pct >= 0\) \{ em\.lod = pct; em\.burstLod = pct; \}/);
  assert.match(p, /if \(this\.nodes\[i\]\.em\) this\.nodes\[i\]\.em\.lod = ownLiteShare\(nodes\[i\]\);/);
  assert.match(p, /if \(lite && lite\.own\) child\.em\.lod = 1;/);
  // an off part stays off: its activity is `on && !off` and the part list's own fx.off takes the same road
  assert.match(p, /st\.act = st\.on && !st\.off && pn\.act;/);
  // started with the player's switch, on the page and in the worker
  assert.match(p, /this\.lite \? liteOf\(this\.lib, prefab, pf\) : null/);
  assert.match(src('public/js/render/ofx/remote.js'), /lite: !!this\.lite[,}]/);   // ([CUSTOM 2026-12-31] the half rate's `coast` follows it)
  assert.match(src('public/js/render/ofx/fxWorker.js'), /player\.lite = !!f\.lite;/);
});

test('the switch: 精简特效 in 显示, off by default, the player follows it', () => {
  assert.deepEqual(GFX_FEATURES.liteFx, [true, false]);
  assert.equal(gfxFeatures({}).liteFx, false);
  assert.equal(gfxFeatures({ liteFx: true }).liteFx, true);
  assert.equal(gfxFeatures({ liteFx: 1 }).liteFx, false, 'only a real yes');
  const app = src('public/js/render/app.js');
  assert.ok((app.match(/ofx\.player\.lite = gfxOf\(settings\)\.liteFx === true;/g) || []).length >= 1);
  const ui = src('public/js/ui/settings.js');
  assert.match(ui, /<\$\{Toggle\} label=\$\{t\('精简特效'\)\} testid="gfx-liteFx"/);
  for (const l of ['en', 'ja', 'ko', 'zh-TW']) {
    const pack = JSON.parse(src(`public/i18n/${l}.json`));
    for (const k of ['精简特效', '· 官方特效使用游戏自带的低配版本', '· 没有低配版本的特效，粒子较多的持续喷射减半']) assert.ok(pack[k], `${l}: ${k}`);
  }
});
