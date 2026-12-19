// [CUSTOM 2026-12-19] (owner: "then wire up the 6 effects?") 煌 S3's _extraEventGroup (bindings skchr_huang_3 play):
// its looping effects (huang_skill_03_start_01 / _02) run for the whole skill; its one-shots (huang_skill_03_range /
// huang_skill_03_end, fx.loop 0) are not looped — her kit places them at the finish burst (sim fx 'ofx', the range
// with `now`: played at once, its own 2.2 s delay being what led to that moment).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

const P = OfxBattle.prototype;
const DOC = { key: 'huang', prefabs: {
  huang_skill_03_start_02: { fx: { delay: 0.6, loop: 1 } },
  huang_skill_03_range: { fx: { delay: 2.2, loop: 0 } },
  huang_skill_03_end: { fx: { loop: 0 } },
} };
const me = { _docFor: (n, d) => (d.prefabs[n] ? d : null) };

test('_playOnce: a play entry whose prefab does not loop is a one-shot; a looping one or one not in the document is not', () => {
  assert.equal(P._playOnce.call(me, DOC, [7, 'huang_skill_03_range', 3, 0, '']), true);
  assert.equal(P._playOnce.call(me, DOC, [7, 'huang_skill_03_end', 3, 0, '']), true);
  assert.equal(P._playOnce.call(me, DOC, [2, 'huang_skill_03_start_02', 3, 1, '']), false);
  assert.equal(P._playOnce.call(me, DOC, [2, 'missing', 3, 1, '']), false);
});

test('named(): `now` reaches playFx; playFx skips the prefab delay for it', () => {
  const got = [];
  const m = { enabled: true, _doc: () => DOC, _docFor: me._docFor, playFx: (v, d, n, c) => { got.push([n, c.now]); return {}; } };
  assert.equal(P.named.call(m, { id: 1 }, 'huang_skill_03_range', { now: true }), true);
  assert.equal(P.named.call(m, { id: 1 }, 'huang_skill_03_end'), true);
  assert.deepEqual(got, [['huang_skill_03_range', true], ['huang_skill_03_end', false]]);
  const src = readFileSync(new URL('../../public/js/render/ofx/battle.js', import.meta.url), 'utf8');
  assert.match(src, /const wait = c\.now \? 0 :/);
  assert.match(src, /\(sr\?\.play \|\| \[\]\)\.filter\(\(e\) => !this\._playOnce\(doc, e\)\)/);
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /ofx\.named\?\.\(views\.get\(d\.id\), d\.name, \{ now: !!d\.now \}\)/);
});

test('bindings: skchr_huang_3 carries the _extraEventGroup entries (event, effect, stop event, stop on attack finished)', () => {
  for (const f of ['../../tools/ofx/tables/_bindings.json']) {
    const b = JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
    assert.deepEqual(b.skills.skchr_huang_3.play.slice(1).map((e) => e.slice(0, 4)),
      [[2, 'huang_skill_03_start_02', 3, 1], [7, 'huang_skill_03_range', 3, 0], [7, 'huang_skill_03_end', 3, 0]]);
  }
});
