// [CUSTOM 2026-12-03] (owner: "Audit lappland alter s2", the owner's clip of the game) 荒芜拉普兰德 S2's buff
// whitw2_s_2[effect_1] is the mark over each enemy her drones lock (sim 'tfx' with her as source): its effect
// whitw2_skill_02_buff_01 plays on that enemy, looped, until the lock ends — and not on her for the whole skill
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

const bind = JSON.parse(readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url), 'utf8'));
const rec = bind.chars.char_1038_whitw2;
const doc = { key: 'whitw2', prefabs: { whitw2_skill_02_buff_01: { nodes: [] } } };

test('the S2 lock mark plays on the locked enemy (source her) and stops with the lock', () => {
  const o = Object.create(OfxBattle.prototype);
  const played = [];
  Object.assign(o, {
    enabled: true, statusFx: new Map(), pending: [], _statusWait: new Set(),
    _rec: () => rec, _doc: () => doc, _docFor: (n, d) => (d?.prefabs?.[n] ? d : null),
    lib: { ready: () => true, prepare() {} },
    playFx: (v, d, name, opt) => { const g = { v, name, opt, stopped: false, stop() { this.stopped = true; } }; played.push(g); return g; },
  });
  const her = { id: 1, info: { spine: 'char_1038_whitw2' } }, enemy = { id: 9, isEnemy: true, alive: true };
  o.talent(enemy, 'whitw2_s_2[effect_1]', 1, 1, her);
  assert.equal(played.length, 1);
  assert.equal(played[0].name, 'whitw2_skill_02_buff_01');
  assert.equal(played[0].v, enemy);
  assert.ok(played[0].opt.loop);
  o.talent(enemy, 'whitw2_s_2[effect_1]', 0, 1, her);
  assert.ok(played[0].stopped);
});

test('her S2 skill loops leave the target buff out', () => {
  const src = readFileSync(new URL('../../public/js/render/ofx/battle.js', import.meta.url), 'utf8');
  assert.match(src, /const TARGET_BUFF_FX = new Set\(\['whitw2_s_2\[effect_1\]'\]\)/);
  assert.match(src, /!STATUS_FX\[b\[0\]\] && !TARGET_BUFF_FX\.has\(b\[0\]\)/);
  assert.ok(rec.modes.S2.buffs.some((b) => b[0] === 'whitw2_s_2[effect_1]' && b[1] === 'whitw2_skill_02_buff_01'));
});
