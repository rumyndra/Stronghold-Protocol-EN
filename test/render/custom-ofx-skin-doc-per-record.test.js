// [CUSTOM 2026-12-20] (owner: "the vigil with outfit is using the default outfit's red lanterns instead of the blue orbs" —
// "the issue persists through rounds") a summon's outfit document and its summoner's are made from different swap lists:
// each is kept under its own name, so whichever is asked for first does not decide the other's
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

const pf = (n) => ({ nodes: [{ n }], fx: {} });
const base = { key: 'vigil', prefabs: { vigil_skill_03_buff_f_1: pf('vigil_skill_03_buff_F_1'), vigil_token_sub_start_1: pf('vigil_token_sub_start_1') }, mats: {}, meshes: {}, clips: {} };
const sk = { key: 'sk_vigil', prefabs: { 'vigil_skill_03_buff_f_1_epoque#27': pf('vigil_skill_03_buff_F_1_epoque#27'), 'vigil_token_sub_start_1_epoque#27': pf('vigil_token_sub_start_1_epoque#27') }, mats: {}, meshes: {}, clips: {} };

test('_skinDoc: the wolf asked first does not leave 伺夜 with the wolf\'s swaps', () => {
  const self = { lib: { docs: new Map([['vigil', base], ['sk_vigil', sk]]), load() {} }, player: null };
  const skin = 'char_427_vigil@epoque#27';
  const wolf = { info: { spine: 'token_10028_vigil_wolf', skin, skinOf: 'char_427_vigil' } };
  const vigil = { info: { spine: 'char_427_vigil', skin } };
  const wd = OfxBattle.prototype._skinDoc.call(self, wolf, base, { vigil_token_sub_start_1: 'vigil_token_sub_start_1_epoque#27' });
  assert.equal(wd.prefabs.vigil_token_sub_start_1.nodes[0].n, 'vigil_token_sub_start_1_epoque#27');
  const vd = OfxBattle.prototype._skinDoc.call(self, vigil, base, { vigil_skill_03_buff_F_1: 'vigil_skill_03_buff_F_1_epoque#27' });
  assert.notEqual(vd, wd);
  assert.equal(vd.prefabs.vigil_skill_03_buff_f_1.nodes[0].n, 'vigil_skill_03_buff_F_1_epoque#27', 'his own swaps');
});
