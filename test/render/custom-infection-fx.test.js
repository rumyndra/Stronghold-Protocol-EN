// [CUSTOM 2026-12-05] (owner: "Active originium tile give an atk and atk spd buff or something and takes damage per second.
// This should have a status icon") 活性源石's effect on a unit is shown, with the game's own mark.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const has = (p) => fs.existsSync(new URL('../../' + p, import.meta.url));

test('the sim reports 活性源石\'s effect as a status (visible buff terrain:infection)', () => {
  assert.match(read('server/sim/content/devices.js'), /onTick: infectionDamage\(battle, I\.damage\), visible: true \}/);
});

test('the client wears common_acute_infection_buff_01 for it, installed in the common document', { skip: !has('public/assets/ofx/common.json') && 'no extracted effects' }, async () => {
  const { DOC_STATUS_FX } = await import('../../public/js/render/ofx/battle.js');
  const [dk, nm] = DOC_STATUS_FX['terrain:infection'];
  assert.equal(nm, 'common_acute_infection_buff_01');
  const d = JSON.parse(read(`public/assets/ofx/${dk}.json`));
  assert.ok(d.prefabs[nm], 'installed');
  assert.equal(d.prefabs[nm].fx.loop, 1);
  assert.ok(has('public/assets/ofx/tex/kuangre_01.webp'), 'the mark\'s texture');
  assert.equal(d.prefabs[nm].fx.loc, 4, 'a HEAD mark');
  assert.match(read('public/js/render/ofx/battle.js'), /loop: true, icon: pf\.fx\?\.loc === 4 \}/, 'stands over the HP bar');
});
