// [CUSTOM] (owner's report 2026-11-07: "for strategies that have special refresh, the refresh button should light up …
// playing pepe strategy right now it doesn't do that") the private shop view says when the next manual refresh is a
// strategy's special one (shop.specialRefresh: 佩佩 a waiting one, 杜遥夜 the round's first two, 梓兰 every one); the bar
// gives the refresh button the game's lit look (is-special).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeMatch } from '../match/harness.js';
import { createRegistry } from '../../server/match/effectsMeta.js';

const REG = createRegistry({ log: { warn() {}, error() {}, info() {} } });
function setup(band) {
  const h = makeMatch({ mode: 'solo', humans: 1, seed: 41, registry: REG, fake: true }).start();
  h.toPrep(1);
  const ps = h.ps('p_0');
  ps.bandId = band; ps.funds = 200; ps.shop.freeRefreshes = 0; ps.counters = {}; ps.round.refreshes = 0;
  return { m: h.m, ps };
}
const lit = (ps) => ps.privateView().shop.specialRefresh;
const refresh = (m) => assert.deepEqual(m.handle('p_0', { t: 'g.refresh' }), { ok: true });

test('佩佩: lit while a special refresh waits, dark once it is used', () => {
  const { m, ps } = setup('band_pepe');
  assert.equal(lit(ps), false);
  ps.counters['band:pepe:special'] = 1;
  assert.equal(lit(ps), true);
  refresh(m);
  assert.equal(lit(ps), false);
});

test('杜遥夜: lit for the round\'s first two refreshes', () => {
  const { m, ps } = setup('band_duyaoy');
  assert.equal(lit(ps), true);
  refresh(m); assert.equal(lit(ps), true);
  refresh(m); assert.equal(lit(ps), false);
});

test('梓兰: always lit; no special refresh otherwise', () => {
  assert.equal(lit(setup('band_orchid').ps), true);
  assert.equal(lit(setup('band_kirara').ps), false);
});

test('the bar lights the button from that flag', () => {
  const src = readFileSync(new URL('../../public/js/ui/shopBar.js', import.meta.url), 'utf8');
  assert.match(src, /shop\.specialRefresh && !refReason && 'is-special'/);
  const css = readFileSync(new URL('../../public/css/screens/game-shop.css', import.meta.url), 'utf8');
  assert.match(css, /\.toolbtn--amber\.is-special::after/);
});
