// [CUSTOM 2026-11-25] (owner: "lucian blood diamond is missing some attack or skill gfx?") 卢西恩 / 不祥幻影's skills play the
// game's own effects (battle/enm_pfb_19.ab bindings): the Aoe wave enemy_csphtm_skill_02_range / enemy_csphts_skill_02_range
// (its ability's cast at ON_CAST_START, delay 0.4) and 卢西恩's Blink enemy_csphtm_skill_01_start. The data's prefabKey
// ('aoe', 'blink') is matched to the bindings' skill ('Aoe', 'Blink') without case; an Aoe cast that comes on its clip's
// strike (the sim's attack-turn cast) is advanced by that strike.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

const BIND = JSON.parse(fs.readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url), 'utf8'));
const A = JSON.parse(fs.readFileSync(new URL('../../data/assets.json', import.meta.url), 'utf8'));

function rig(key) {
  const b = Object.create(OfxBattle.prototype);
  const played = [];
  const doc = { key, prefabs: new Proxy({}, { get: () => ({ fx: {} }) }) };
  Object.assign(b, { enabled: true, pending: [], _rec: () => BIND.enemies[key], _doc: () => doc, _docFor: (n, d) => d, _face: () => 1,
    _key: () => key, playFx: (at, d, name, c) => { played.push([name, c.lead]); return {}; } });
  const view = { isEnemy: true, info: { defId: key }, actor: { entry: A.enemies[key].spine } };
  return { b, view, played };
}

test('卢西恩: the Aoe wave and the Blink burst; the wave advanced by Skill_2\'s strike when the cast came on it', () => {
  const { b, view, played } = rig('enemy_2016_csphtm');
  assert.equal(b.enemyCast(view, 'aoe', null, { strike: true }), 1);
  assert.deepEqual(played, [['enemy_csphtm_skill_02_range', 0.5]]);
  played.length = 0;
  assert.equal(b.enemyCast(view, 'aoe'), 1);
  assert.deepEqual(played, [['enemy_csphtm_skill_02_range', 0]], 'a cast at the clip\'s start: its own delay');
  played.length = 0;
  assert.equal(b.enemyCast(view, 'blink'), 1);
  assert.deepEqual(played, [['enemy_csphtm_skill_01_start', 0]]);
});

test('不祥幻影: the Aoe wave, advanced by Skill\'s strike', () => {
  const { b, view, played } = rig('enemy_2017_csphts');
  assert.equal(b.enemyCast(view, 'aoe', null, { strike: true }), 1);
  assert.deepEqual(played, [['enemy_csphts_skill_02_range', 0.467]]);
});
