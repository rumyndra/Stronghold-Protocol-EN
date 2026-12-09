// [CUSTOM 2026-11-26] (owner) Battle Analytics' three filter levels; the card's lift / tabs / no equipment list; the game's two
// equipment slots beside the operator; the top-left tools and version.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('analytics: a measure\'s value for one split or all; the splits offered', async () => {
  globalThis.document ??= { documentElement: {} };
  const { metricValue, metricSplits } = await import('../../public/js/ui/combatMetrics.js');
  const row = { types: { phys: 10, arts: 5, true: 0, elemental: 1 }, taken: { phys: 3 }, healing: 7 };
  assert.equal(metricValue(row, 'dealt'), 16);
  assert.equal(metricValue(row, 'dealt', 'arts'), 5);
  assert.equal(metricValue(row, 'taken'), 3);
  assert.equal(metricValue(row, 'healing'), 7);
  assert.deepEqual(metricSplits('dealt'), ['phys', 'arts', 'true', 'elemental']);
  assert.deepEqual(metricSplits('taken'), ['phys', 'arts', 'true', 'elemental']);
  assert.deepEqual(metricSplits('healing'), []);
});

test('analytics panel: no ✕, no subtitle, no 上一场, no footer; only its button closes it; reads the player on screen', () => {
  const js = read('public/js/ui/combatMetrics.js');
  assert.ok(!/COMBAT ANALYSIS|combat-metrics__close|'last'|combat-metrics__note/.test(js));
  // [CUSTOM 2026-11-27] (owner: "Make it so that only the button can close the banner") no onClose at all: a press outside
  // or Escape folds only the stat menu; a card / alliance banner at its place hides it (covered) instead of closing it
  assert.ok(!/onClose/.test(js));
  assert.match(js, /window\.addEventListener\('pointerdown', onDown, true\)/);
  assert.match(js, /if \(menuOpen\.current && !e\.target\?\.closest\?\.\('\.combat-metrics__menu, \.combat-metrics__pick'\)\) setMenu\(false\);/);
  const game = read('public/js/screens/game.js');
  assert.match(game, /<\$\{CombatMetricsPanel\} ownerId=\$\{viewedP\?\.playerId \?\? myId\} players=\$\{pub\?\.players\} covered=\$\{metricsCovered\} \/>/);
  // ([CUSTOM 2026-11-30] owner: "make the operator have an icon on the bottom right that shows the player icon of its owner …
  // in "all"")
  assert.match(js, /\$\{who === 'all' && ownerOf\(r\.ownerId\) \? html`<\$\{PlayerAvatar\} player=\$\{ownerOf\(r\.ownerId\)\} size="sm" class="combat-metrics__owner" \/>` : null\}/);
  assert.match(game, /const metricsCovered = !!\(cardNow \|\| bondPop \|\| \(resolved && dSide === 'left'\)\);/);
  // ([CUSTOM 2026-11-30] owner: "make it so that bringing up a banner doesn't hide it, and make it the same opacity as a
  // operator card during dragging operator") covered: shown at 40 %; the button just toggles it
  assert.doesNotMatch(game, /metricsPressCovered|metricsCoveredNow/);
  assert.match(game, /setMetricsOpen\(!metricsOpen\);/);
  assert.match(read('public/css/screens/game.css'), /\.combat-metrics\.is-covered \{ opacity: \.4;/);
  assert.match(game, /gm__effects gm__effects--corner"><\$\{EffectsList\} effects=\$\{viewedEffects\} row=\$\{true\} \/>/);
  // ([CUSTOM 2026-11-30] owner: "change battle analysis to leaderboard")
  assert.equal(JSON.parse(read('public/i18n/en.json'))['排行榜'], 'Leaderboard');
  assert.match(game, /aria-label=\$\{t\('排行榜'\)\} title=\$\{t\('排行榜'\)\}/);
});

test('card: status lifted, tab labels trimmed, no equipment list; tools in the top-left row', () => {
  assert.match(read('public/js/ui/operatorBanner.js'), /lift: 8,/);
  assert.match(read('public/js/ui/detailPanel.js'), /else if \(k === 'equip'\) continue;/);
  const game = read('public/js/screens/game.js');
  assert.match(game, /tools=\$\{html`<button type="button" class="gm__gear gtop__tool"/);
  // [CUSTOM 2026-11-26] (owner: "4 bubbles ping fps then row two ultimate part 2 … in a grid shape") the grid of fixed cells
  const hud = read('public/js/ui/hud.js');
  assert.match(hud, /<div class="gtop__grid">\s*<\$\{PingPill\}[^\n]*class="gtop__cell" \/>\s*<\$\{FpsPill\} class="gtop__cell" \/>/);
  assert.match(hud, /<\$\{ModeBubbles\} difficulty=\$\{pub\.difficulty\} version=\$\{pub\?\.version \?\? null\} \/>/);
  assert.match(hud, /const DIFFICULTY_SHORT = Object\.freeze\(\{ FUNNY: N_\('标准'\), NORMAL: N_\('险境'\), HARD: N_\('绝境'\), ABYSS: N_\('终极'\) \}\);/);
  assert.match(read('public/css/screens/game.css'), /grid-template-columns: var\(--gcell\) var\(--gcell\) auto;/);
  assert.match(read('public/css/screens/game.css'), /\.gtop__left \{ position: relative; z-index: 10; \}/);
});

test('top bar: the LP number as thin as the round number', () => {
  assert.match(read('public/css/screens/game.css'), /\.ghud \.ghud__rnum, \.ghud \.lp__val \{ -webkit-text-stroke-width: \.022em; \}/);
});

// [CUSTOM 2026-11-27] (owner: "come up with proper categories … Come up with a good way to switch categories … make the
// battle analytics button go on top left, below settings, in the 2x2 grid … open similar position to alliance banner, goes
// down to chat, only scrollable if blocking")
// [CUSTOM 2026-11-27] (owner: "Remove overview, biggest hit, enemies killed, block duration, skill used, status duration.
// Remove offense defense support … Remove arrows") six stats, one flat list, no categories, no ‹ / ›
// [CUSTOM 2026-11-30] (owner: "dropdown list simplify to damage dealt, damage taken, healing done. those are the three
// options only. no need for second column") was: six stats
test('leaderboard: three stats in one column; no categories, no steps, no overview', async () => {
  const mod = await import('../../public/js/ui/combatMetrics.js');
  assert.deepEqual(mod.METRIC_ORDER, ['dealt', 'taken', 'healing']);
  for (const gone of ['CATEGORIES', 'stepMetric', 'overviewRows']) assert.equal(mod[gone], undefined, gone);
  for (const gone of ['downs', 'negated', 'layers', 'maxHit', 'kills', 'block', 'skills', 'status']) assert.equal(mod.metricValue({ [gone]: 5 }, gone), 0, gone);
  const js = read('public/js/ui/combatMetrics.js');
  assert.ok(!/combat-metrics__step|combat-metrics__group|combat-metrics__mini/.test(js), 'no arrows, no category groups, no overview line');
  assert.match(js, /useState\('dealt'\)/);
  // ([CUSTOM 2026-11-27] owner: "remove total and dps line, remove all dps or hps remove the percentage remove the ranking
  // number. I want just the portrait, name, bars, and number")
  assert.doesNotMatch(js, /combat-metrics__totals|combat-metrics__rank|DPS \$\{|HPS \$\{|pct\(/, 'no total line, rank, rate or share');
  assert.match(js, /<span class="combat-metrics__val">\$\{number\(v\)\}<\/span>/, 'the row: its number alone');
  const css = read('public/css/screens/game.css');
  assert.match(css, /\.combat-metrics__bar \{[^}]*background: transparent;/, 'no track behind the bar');
  // ([CUSTOM 2026-11-27] owner: "Make the colored bar skinny like the tooltips green line") 2 px, the tooltip's edge
  assert.match(css, /\.combat-metrics__chips button\.combat-metrics__type::before \{ position: absolute; left: 0; right: 0; top: 0; width: auto; height: 2px; \}/);
  // ([CUSTOM 2026-11-27] owner: "Change to a skinny text like the names of operators when choosing assistant … Make sure the
  // row fits") the 名片干员 names' narrow light face, tight padding, sharing the row
  assert.match(css, /\.combat-metrics__chips button \{\n\s+flex: 1 0 auto;[^}]*min-height: 0; padding: 3px 5px;[^}]*font-family: var\(--font-num\); font-weight: 300;/);
  // ([CUSTOM 2026-11-27] owner: "make battle and match two lines, aligned with the drop down lists one line")
  assert.match(css, /\.combat-metrics__scopes \{ display: flex; flex: none; flex-direction: column; align-self: stretch; \}/);
  assert.match(css, /\.combat-metrics__head \.combat-metrics__scopes button \{ flex: 1 1 0; min-height: 0;/);
  // the right edge a little left of the 🔍 button's bracket
  assert.match(js, /querySelectorAll\('\.ghud__chk--l, \.gtop__frame--l'\)/);
});

test('leaderboard: the recorder counts only dealt / taken / healing; one header line with Self / All on the right', () => {
  const rec = read('public/js/battle/metrics.js');
  assert.match(rec, /const blankRow = \(o\) => \(\{ \.\.\.o, damage: 0, healing: 0, types: zeroTypes\(\), taken: zeroTypes\(\) \}\);/);
  for (const gone of ['maxHit', 'downs', 'skillStart', "'kill'", 'layerGain', 'statusApplied', 'prepLayerRecord', 'row.negated']) assert.ok(!rec.includes(gone), gone);
  const ui = read('public/js/ui/combatMetrics.js');
  // ([CUSTOM 2026-11-30] owner: "self would show a leaderboard of your own units, all shows leaderboard for every players
  // units … make self and all on the right side, battle match left")
  assert.match(ui, /who === 'all' \? runner\?\.combatMetrics\(\{ scope, all: true \}\)/);
  assert.ok(ui.indexOf("['battle', t('本战')]") < ui.indexOf("['self', t('自己')], ['all', t('全部')]"));
  assert.doesNotMatch(read('public/js/battle/runner.js'), /prepLayers|prepLayerRecord/);
  assert.doesNotMatch(read('server/match/match/views.js'), /prepLayers/);
  const js = read('public/js/ui/combatMetrics.js');
  assert.ok(!/combat-metrics__cats|combat-metrics__measures|<h2>/.test(js), 'no category / measure tab rows, no title line');
  assert.match(js, /class="combat-metrics__pick" aria-haspopup="menu"/);
  assert.match(js, /const stop = observeDock\(el, run\);\n\s+globalThis\.addEventListener\?\.\('sp:shopline', run\);/, 'docked like the alliance popup');
  // [CUSTOM 2026-11-27] (owner: "Resize this window. The width: ends at where the shop is … bottom stretch to where the chat
  // starts") right edge on the shop line, height stretched to the cap above 交流
  // ([CUSTOM 2026-11-30] owner: "move battle analysis window to the right side, position mirrored … bottom is above the
  // deployable units left tag, with the same space between it as the right side and screen border")
  assert.match(js, /dockPopup\(el, 'left'\);/);
  assert.match(js, /el\.style\.left = `\$\{Math\.round\(hostW - gap - el\.offsetWidth\)\}px`;/);
  assert.match(js, /el\.style\.height = `\$\{Math\.max\(METRICS_MIN_H \* rem, metricsBottom\(root, hr, hostW, hostH\) - gap - top\)\}px`;/);
  // ([CUSTOM 2026-11-30] owner: "make it so that the size is static, doesn't extend in battle phase") the tag's place kept
  assert.match(js, /if \(floorAt && floorAt\.w === hostW && floorAt\.h === hostH\) return floorAt\.y;/);
  // ([CUSTOM 2026-11-30] owner: "make it slim. as slim as possible without the filters spillover to second line")
  assert.match(js, /Math\.max\(meas\.offsetWidth, headWidth\(el\)\)/);
  assert.match(js, /class=\$\{`combat-metrics combat-metrics--right brackets\$\{covered \? ' is-covered' : ''\}`\}/);
  assert.match(read('public/js/ui/shopBar.js'), /host\.querySelector\(':scope > \.combat-metrics:not\(\.combat-metrics--right\)'\)/, 'the shop no longer shrinks for it');
  const css = read('public/css/screens/game.css');
  assert.match(css, /\.combat-metrics\.combat-metrics--left \{ left: \.26rem; top: 1\.3rem; max-height: calc\(100% - 1\.6rem\); \}/);
  assert.match(css, /\.combat-metrics__list \{\n\s+flex: 1 1 auto; min-height: 0;[^\n]*\n\s+overflow-y: auto;/, 'only the list scrolls');
  assert.match(css, /\.combat-metrics\.combat-metrics--right \{ right: \.26rem; top: 1\.3rem; max-height: calc\(100% - 1\.6rem\); \}/);
  assert.ok(!/gm__metrics--top/.test(css));
});

test('analytics: the button is the top bar\'s third tool, below ⚙ in the 2 × 2 grid', () => {
  const game = read('public/js/screens/game.js');
  const tools = game.slice(game.indexOf('tools=${html`'), game.indexOf('lpOf=${viewedLp'));
  const gear = tools.indexOf('name="gear"'), fs = tools.indexOf('<${FullscreenButton}'), metrics = tools.indexOf('class="gm__gear gtop__tool gm__metrics"');
  assert.ok(gear > 0 && fs > gear && metrics > fs, '⚙, ⛶, then 作战统计 (the grid fills row by row: the third cell is under ⚙)');
  assert.ok(!/gm__metrics--top/.test(game));
  assert.match(game, /const openBond = \(id, ownerId, from\) => \{ setBondOpen\(/, 'an alliance banner hides the panel (covered), never closes it');
});

test('analytics panel width: the shop line less the gap, clamped; the shop shrinks to stay right of the panel', async () => {
  globalThis.document ??= { documentElement: {} };
  const { metricsWidth, METRICS_GAP, METRICS_W_MIN, METRICS_W_MAX } = await import('../../public/js/ui/combatMetrics.js');
  assert.equal(metricsWidth(300, 10, 44.7), 300 - 10 - METRICS_GAP * 44.7);
  assert.equal(metricsWidth(80, 10, 44.7), METRICS_W_MIN * 44.7);
  assert.equal(metricsWidth(5000, 10, 44.7), METRICS_W_MAX * 44.7);
  assert.equal(metricsWidth(NaN, 10, 44.7), null, 'no shop line yet: the css width');
  const bar = read('public/js/ui/shopBar.js');
  assert.match(bar, /const panel = host \? host\.querySelector\(':scope > \.combat-metrics:not\(\.combat-metrics--right\)'\) : null;/);
  assert.match(bar, /host\.dataset\.shopLine = String\(line\);/);
});

test('chat over the panel while open; effect tips open on a tap; tools a little lower', () => {
  const css = read('public/css/screens/game.css');
  assert.match(css, /\.gm__corner\.is-chat-open \{ z-index: 13; \}/);
  assert.match(read('public/js/ui/effectsList.js'), /placement=\$\{row \? 'top' : 'bottom'\} tap=\$\{true\}/);
  assert.match(read('public/css/screens/game-shop.css'), /\.shopbar\.is-game \.shopbar__tools \{ translate: 0 \.12rem; \}/);
});
