// [CUSTOM 2026-12-09] (owner: "Entelechias candle didn't show. It's just a diamond") 隐德来希 S3's 心烛
// (enemy_5601_entlec: its battle prefab holds an EmptyAnimator, no model) is drawn by her effects: entlec_effect's
// etlchi_skill_03_ghosting_01 looping on it, its CreateLineEffect etlchi_skill_03_line_01 to the enemy it copies, and as
// it goes the ghosting effect's finish etlchi_skill_03_ghosting_01_end and the line's end etlchi_skill_03_ghosting_02
// (render/app.js fx 'candle' → OfxBattle.candleLink; candleFx every frame). No diamond while it shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle, CANDLE_FX } from '../../public/js/render/ofx/battle.js';

const P = OfxBattle.prototype;
const NAMES = Object.values(CANDLE_FX).filter((n) => n !== 'etlchi');

function rig() {
  const log = [];
  const doc = { key: 'etlchi@winter', prefabs: Object.fromEntries(NAMES.map((n) => [n, {}])) };
  const handle = (name) => ({ name, stopped: false, stop() { this.stopped = true; log.push(['stop', name]); } });
  const me = {
    enabled: true, _doc: () => doc, lib: { doc: () => null, load() {}, ready: () => true, prepare() {} },
    _bodyZ: () => 0.5, _placeFx: () => ({}), _spot: (x, y) => ({ x, y, spot: true }),
    playFx: (v, d, name, o) => { log.push(['fx', name, v.spot ? 'spot' : v.id, d.key, o.loop]); return handle(name); },
    player: { play: (key, name, o) => { log.push(['line', name, key, typeof o.line]); return handle(name); } },
  };
  return { me, log, doc };
}

test('a lit candle: its candle effect and its line from her document, no diamond; its finish effects as it goes', () => {
  const { me, log } = rig();
  const her = { id: 1, info: { defId: 'chess_char_5_06_a' }, x: 6, y: 10 };
  const orig = { id: 3, info: { defId: 'enemy_1000_gopro' }, x: 7.2, y: 9 };
  const cd = { id: 5, info: { defId: 'enemy_5601_entlec' }, x: 7.58, y: 9 };
  const views = new Map([[1, her], [3, orig], [5, cd]]);
  P.candleLink.call(me, 5, 3, 1);
  P.candleFx.call(me, views);
  assert.deepEqual(log, [['fx', CANDLE_FX.body, 5, 'etlchi@winter', true], ['line', CANDLE_FX.line, 'etlchi@winter', 'function']]);
  assert.equal(cd.ofxBody, true, 'no diamond');
  // the enemy it copies falls: the line finishes, the candle stays
  log.length = 0;
  orig.alive = false;
  P.candleFx.call(me, views);
  assert.deepEqual(log, [['stop', CANDLE_FX.line]]);
  // the candle goes out
  log.length = 0;
  views.delete(5);
  P.candleFx.call(me, views);
  assert.deepEqual(log, [['stop', CANDLE_FX.body], ['fx', CANDLE_FX.end, 'spot', 'etlchi@winter', false], ['fx', CANDLE_FX.out, 'spot', 'etlchi@winter', false]]);
  assert.equal(cd.ofxBody, false);
});

test('render/app.js links the candle (no generic glow) and runs candleFx every frame; the sim names her', () => {
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(e\[1\] === 'candle' && e\[4\]\?\.id != null\) \{ ofx\.candleLink\?\.\(e\[4\]\.id, e\[4\]\.of, e\[4\]\.by\); if \(ofx\.enabled\) break; \}/);
  assert.match(app, /ofx\.candleFx\(views\);/);
  const kit = readFileSync(new URL('../../server/sim/content/kits/ops/chess_char_5_06-etlchi.js', import.meta.url), 'utf8');
  assert.match(kit, /battle\.fx\('candle', \{ x: cd\.x, y: cd\.y, id: cd\.id, of: e\.id, by: unit\.id \}\)/);
});

test('the installed document holds them (public/assets: the local client\'s)', () => {
  const u = new URL('../../public/assets/ofx/etlchi.json', import.meta.url);
  let d;
  try { d = JSON.parse(readFileSync(u, 'utf8')); } catch { return; }
  for (const n of NAMES) assert.ok(d.prefabs[n], n);
});
