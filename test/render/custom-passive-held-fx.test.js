// [CUSTOM 2026-12-09] (owner: "For Hoshiguma outfit s2, swire the elegant wit outfit s2, they have an effect that plays.
// For hoshiguma it's a spiky effect, swire a cross shape on tiles. Right now they play on deploy and disappear. Is that
// normal?") A deploy-time passive (sim kind 'passive' with no duration) fires the skill's clip window at the deployment
// (skills.js _startPassive: ['skill', id, 1], then ['skill', id, 0, 1] after 0.5 s). The off only ends the clip: the
// official effects of the skill's buffs the game keeps as long as the unit stays (lifeTimeType INFINITY — [uc]skills.ab
// skchr_hsguma_2 hsguma_skill_2 → hsguma_skill_02_buff, skchr_swire2_2 swire2_skill_on → swire2_skill_02_range; bindings
// `inf`) stay on (render/ofx battle.js skill `held`); they end with the unit (knocked out, gone).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

const P = OfxBattle.prototype;
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

function rig(inf) {
  const log = [];
  const handle = (name) => ({ _fxName: name, stop() { log.push(['stop', name]); } });
  const me = {
    enabled: true, _doc: () => ({ key: 'hsguma', prefabs: {} }), skills: new Map(), marks: new Map(),
    _skillRec: () => ({ buffs: [['b', 'keep_me'], ['c', 'window_only']], inf }),
  };
  return { me, log, handle };
}

test('held: the INFINITY buff effects stay, the others end with the clip window; a full off ends the rest', () => {
  const { me, log, handle } = rig(['keep_me']);
  const view = { id: 7 };
  const st = { num: 2, loops: [handle('keep_me'), handle('window_only')], names: new Set(['keep_me', 'window_only']), view };
  me.skills.set(7, st);
  P.skill.call(me, view, false, { held: true });
  assert.deepEqual(log, [['stop', 'window_only']]);
  assert.equal(me.skills.get(7), st, 'the skill state stays with its held effect');
  assert.deepEqual(st.loops.map((g) => g._fxName), ['keep_me']);
  // knocked out / gone: the plain off
  log.length = 0;
  P.skill.call(me, view, false);
  assert.deepEqual(log, [['stop', 'keep_me']]);
  assert.equal(me.skills.has(7), false);
});

test('held with nothing INFINITY: everything ends with the window, as before', () => {
  const { me, log, handle } = rig(undefined);
  const view = { id: 8 };
  me.skills.set(8, { num: 1, loops: [handle('keep_me')], names: new Set(['keep_me']), view });
  P.skill.call(me, view, false, { held: true });
  assert.deepEqual(log, [['stop', 'keep_me']]);
  assert.equal(me.skills.has(8), false);
});

test('the sim marks a deploy-time passive\'s off (e[3] 1) and its UnitInfo; render/app.js holds its effects', () => {
  const sk = read('server/sim/skills.js');
  assert.match(sk, /b\.after\(SKILL_ANIM_WINDOW, \(\) => \{ if \(u\.alive\) b\._ev\(\['skill', u\.id, 0, 1\]\); \}, \{ owner: u \}\);/);
  const snap = read('server/sim/snapshot.js');
  assert.match(snap, /passiveSkill: u\.side === 'ally' && u\.skill\?\.kind === 'passive' && !u\.skill\.noSkill && !\(u\.skill\.duration > 0\) \? true : undefined,/);
  assert.match(read('public/js/render/app/info.js'), /passiveSkill: u\.passiveSkill === true \? true : undefined,/);
  const app = read('public/js/render/app.js');
  assert.match(app, /if \(v\) skillFx\(v, !!e\[2\], false, !e\[2\] && e\[3\] === 1\);/);
  assert.match(app, /ofx\.skill\(v, false, \{ held: true \}\);/);
  assert.match(app, /ofx\.skill\(v, true, \{ resume: true, thenHold: true \}\);/);
  assert.match(app, /if \(v\.info\?\.passiveSkill && v\._skillFxOn\) skillFx\(v, false\);/);
});

test('the sim: 星熊 S2 and 琳琅诗怀雅 S2 are deploy-time passives', () => {
  assert.match(read('server/sim/content/kits/ops/chess_char_4_17-hsguma.js'), /skill: \{ kind: 'passive', mods: \{ defPct: num\(bb\.def\) \} \}/);
  assert.match(read('server/sim/content/kits/ops/chess_char_3_04-swire2.js'), /skill: \{ kind: 'passive' \}/);
});

test('the installed bindings (public/assets: the local client\'s) name their INFINITY effects', (t) => {
  const u = new URL('../../public/assets/ofx/_bindings.json', import.meta.url);
  if (!existsSync(u)) { t.skip('no local effects installed'); return; }
  const b = JSON.parse(readFileSync(u, 'utf8')).skills;
  assert.deepEqual(b.skchr_hsguma_2?.inf, ['hsguma_skill_02_buff']);
  assert.deepEqual(b.skchr_swire2_2?.inf, ['swire2_skill_02_range']);
  // a deployment passive that runs for a time (LIMITED) holds nothing: 砾 / 斯卡蒂 / 宴
  for (const k of ['skchr_gravel_1', 'skchr_gravel_2', 'skchr_skadi_2', 'skchr_utage_2']) assert.equal(b[k]?.inf, undefined, k);
});
