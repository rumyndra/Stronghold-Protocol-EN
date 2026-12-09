// [CUSTOM 2026-12-05] (owner: "swire the elegant wit shouldn't be able to rapid fire s2, find timing and animation")
// 琳琅诗怀雅 S2: a champagne throw is one of her attacks — one per attack interval, the bomb at Skill_2's OnAttack
// (0.333 of the 1 s clip, fitted to the interval), the clip started with the throw (fx 'bombThrow').
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBattle } from '../helpers/battleHarness.js';

test('琳琅诗怀雅 S2: with coins to spare she throws once per attack interval, the bomb 0.333 × interval after the throw', () => {
  const id = 'chess_char_3_04_a';
  const h = makeBattle({ units: [{ chessId: id, row: 9, col: 5 }], timeLimit: 60, captureNoisy: true, autoFinish: false });
  const u = h.unit(id);
  h.step();
  u.mem.coins = 3;
  h.events.splice(0);
  h.run(u.s.interval * 3.2);
  const iv = u.s.interval;
  const throws = [], lands = [];
  for (const e of h.events) {
    if (e[0] === 'fx' && e[1] === 'bombThrow' && e[4]?.id === u.id) throws.push(e);
    if (e[0] === 'fx' && e[1] === 'summon' && e[4]?.src === u.id) lands.push(e);
  }
  assert.ok(throws.length >= 3, `three throws: ${throws.length}`);
  assert.ok(lands.length >= throws.length - 1, `a bomb for each finished throw: ${lands.length} / ${throws.length}`);
  assert.ok(Math.abs(throws[0][4].wind - iv * (1 / 3)) < 0.01 * iv, `wind ${throws[0][4].wind} of ${iv}`);
  assert.equal(throws[0][4].interval, iv);
});

test('琳琅诗怀雅 S2: throws spaced by her attack interval, not every tick', () => {
  const id = 'chess_char_3_04_a';
  const h = makeBattle({ units: [{ chessId: id, row: 9, col: 5 }], timeLimit: 60, captureNoisy: true, autoFinish: false });
  const u = h.unit(id);
  h.step();
  u.mem.coins = 4;
  const at = [], landAt = [];
  const fx = h.b.fx.bind(h.b);
  h.b.fx = (kind, x) => {
    if (kind === 'bombThrow' && x?.id === u.id) at.push(h.b.time);
    if (kind === 'summon' && x?.src === u.id) landAt.push(h.b.time);
    return fx(kind, x);
  };
  h.run(u.s.interval * 3.5);
  assert.ok(at.length >= 3, `throws ${at}`);
  for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= u.s.interval - 0.05, `throw gaps ${at}`);
  assert.ok(landAt.length >= 2);
  const land = landAt.find((t) => t >= at[0]);
  assert.ok(Math.abs((land - at[0]) - u.s.interval / 3) < 0.06, `bomb ${land - at[0]} s after the throw`);
});

test('client: the throw starts Skill_2 fitted to her interval (CLIP_ON_FX bombThrow), the bomb\'s summon plays no clip', () => {
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /kind: 'bombThrow', when: \(x\) => \/swire2_gdtrap\//);
  assert.ok(!/kind: 'summon', when: \(x\) => \/swire2_gdtrap\//.test(app));
});

test('client: playOnce(name, speed) plays the clip at that speed and stays in it for its fitted length', async () => {
  const { installFakePixi } = await import('../render/fakepixi.js');
  const fake = installFakePixi();
  try {
    const { SpineActor } = await import('../../public/js/render/spine.js');
    const assets = JSON.parse(readFileSync(new URL('../../data/assets.json', import.meta.url), 'utf8'));
    const entry = assets.chars.char_1033_swire2.spine.front;
    const a = new SpineActor({ animations: Object.keys(entry.animations).map((name) => ({ name })) }, entry);
    assert.ok(a.playOnce('Skill_2', 1 / 1.3));
    assert.equal(a.current, 'Skill_2');
    assert.ok(Math.abs(a.spine.state.tracks[0].timeScale - 1 / 1.3) < 1e-9);
    assert.ok(Math.abs(a.attackUntil - a.clock - 1.3) < 1e-6, 'the clip over one 1.3 s interval');
  } finally { fake.restore(); }
});

// [CUSTOM 2026-12-05] (owner: "what about s1 timings") S1's heal: the clip starts with the heal ('coinHeal'), not as it lands
test('client: the S1 heal starts Skill_1 fitted to her interval (CLIP_ON_FX coinHeal); the landing coin plays no clip', () => {
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /kind: 'coinHeal', when: \(\) => true, who: \(x\) => x\.id, clip: 'Skill_1'/);
  assert.ok(!/kind: 'coin', when: \(x\) => x\.skill === 'swire2_1'/.test(app));
});

// [CUSTOM 2026-12-05] (owner: "does s1 have a projectile when she heals ally") no projectile: her HealAlly ability's cast
// effect on her as the heal starts, its hit effect on the ally as it lands (the coin fx before the heal's own event)
test('S1 heal: the HealAlly ability\'s own effects, no projectile; the coin fx comes before the heal', async () => {
  const b = JSON.parse(readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url), 'utf8'));
  const rec = b.chars.char_1033_swire2;
  const ab = rec.modes.S1.abilities.find((a) => a.name === 'HealAlly');
  assert.deepEqual(ab.cast.map((c) => c[1]), [['swire2_skill_01_start']]);
  assert.deepEqual(ab.hit.map((c) => c[1]), [['swire2_skill_01_hit']]);
  assert.ok(!ab.proj && !rec.projRefs.some((p) => /_s_1/.test(p)), 'no projectile');
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.ok(app.includes("'S1', 'HealAlly', 'cast'") && app.includes("'S1', 'HealAlly', 'hit'"), 'both parts wired');
  const kit = readFileSync(new URL('../../server/sim/content/kits/ops/chess_char_3_04-swire2.js', import.meta.url), 'utf8');
  assert.ok(kit.indexOf("fx(battle, 'coin', unit, { n: unit.mem.coins, heal: best.id") < kit.indexOf('battle.heal(unit, best, unit.s.atk * hs)'));
});
