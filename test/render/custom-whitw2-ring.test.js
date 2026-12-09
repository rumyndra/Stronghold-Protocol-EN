// [CUSTOM 2026-12-08] (owner: "When the wolf goes onto an enemy. The ring or aura on that enemy seems fainter? Or
// flickers?") 荒芜拉普兰德 S3: the ring under an enemy her wolves sit on (whitw2_s3_p[aura_effect] →
// whitw2_skill_03_mark_02) is ONE effect per enemy, kept while any wolf is on it — the game's buff has maxStackCnt 1
// ([uc]projectiles.ab projectile_chr_whitw2_funnel_s3_N_attach _extraBuffsInTheEnd). One per wolf stacked darker with
// every wolf and stepped lighter (and restarted) as each came and went.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

function fake() {
  const played = [];
  const o = Object.create(OfxBattle.prototype);
  o.ringed = new Map();
  o.playFx = (view, doc, name, opts) => { const inst = { name, view: view.id, opts, stopped: false, stop() { this.stopped = true; } }; played.push(inst); return inst; };
  return { o, played };
}

test('_ring / _unring: one ring an enemy, kept until the last wolf leaves', () => {
  const { o, played } = fake();
  const e = { id: 7 };
  assert.equal(o._ring(e, {}, 'whitw2_skill_03_mark_02'), true);
  assert.equal(o._ring(e, {}, 'whitw2_skill_03_mark_02'), true);
  assert.equal(o._ring(e, {}, 'whitw2_skill_03_mark_02'), true);
  assert.equal(played.length, 1, 'three wolves, one ring');
  assert.deepEqual(played[0].opts, { def: 'ground', loop: true });
  o._unring(7); o._unring(7);
  assert.equal(played[0].stopped, false, 'still a wolf on it');
  o._unring(7);
  assert.equal(played[0].stopped, true);
  assert.equal(o.ringed.size, 0);
  o._unring(7);   // (nothing left: no throw)
  // another enemy has its own
  o._ring({ id: 8 }, {}, 'whitw2_skill_03_mark_02');
  assert.equal(played.length, 2);
});

test('_ring: an effect not ready yet is not counted', () => {
  const { o } = fake();
  o.playFx = () => null;
  assert.equal(o._ring({ id: 1 }, {}, 'x'), false);
  assert.equal(o.ringed.size, 0);
});

test('the wolves use it: the drone keeps its enemy\'s id, not an effect of its own', () => {
  const src = readFileSync(new URL('../../public/js/render/ofx/battle.js', import.meta.url), 'utf8');
  assert.match(src, /if \(n0 && this\._ring\(tgt, doc, n0\)\) w\.ring = tgt\.id;/);
  assert.match(src, /if \(w\.ring != null\) \{ this\._unring\(w\.ring\); w\.ring = null; \}/);
  assert.match(src, /if \(w\.ring != null\) this\._unring\(w\.ring\);\n    if \(w\.inst\) w\.inst\.stop\(\);/);
  assert.match(src, /this\.traced\.clear\(\);\n    this\.ringed\.clear\(\);/);
});
