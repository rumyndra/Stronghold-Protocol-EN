// [CUSTOM 2026-11-26] the in-match player list's bot mark and the escaped-enemy tag's restyle.
// owner: "instead of the word ai on bottom right of portrait, put the icon to the right of the name. change the icon to the
// little robot shape in lobby, with the same style"
// owner: "the enemies leaked icon change it to the same style as pending lp loss, with the faded color back, remove the
// border. Keep the current running man and color. For both top bar and player"
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const css = read('public/css/screens/game.css');
const team = read('public/js/ui/teamPanel.js');

const { MissTag, missRunnerAlpha } = await import('../../public/js/ui/hud.js');
const { data } = await import('../../public/js/data.js');

function* walk(v) {
  if (Array.isArray(v)) { for (const x of v) yield* walk(x); return; }
  if (!v || typeof v !== 'object') return;
  yield v;
  yield* walk(v.props?.children);
}
const hasClass = (v, c) => typeof v?.props?.class === 'string' && v.props.class.split(/\s+/).includes(c);
const textOf = (v) => {
  if (v == null || typeof v === 'boolean') return '';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if (Array.isArray(v)) return v.map(textOf).join('');
  return typeof v === 'object' ? textOf(v.props?.children) : '';
};
/** The CSS rule body of one exact selector. */
const rule = (sel) => {
  const m = css.match(new RegExp(`(^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`));
  return m ? m[2] : null;
};

describe('the player list\'s bot mark: the lobby robot after the name', () => {
  test('the portrait has no "AI" tag any more; a bot gets the robot chip right after its name', () => {
    assert.doesNotMatch(team, /class="team__ai"/);
    assert.doesNotMatch(css, /\n\.team__ai \{/);
    // ([CUSTOM 2026-11-27] owner: "The status icon, robot icon have fixed positions, on the right of name") the chip in its
    // own slot after the fixed-width name box
    assert.match(team, /<span class="team__namebox"><span class="team__name">\$\{p\.name \|\| t\('博士'\)\}<\/span><\/span><\/span><span class="team__botslot">\$\{p\.isBot\n\s*\? html`<span class="team__bot"[^`]*><\$\{StatusGlyph\} name="robot" \/><\/span>` : null\}<\/span>/);
  });
  test('the chip wears the lobby AI 队友 badge colours (room.css .rseat__bot)', () => {
    const lobby = read('public/css/screens/room.css').match(/\n\.rseat__bot \{([^}]*)\}/)[1];
    const chip = rule('.team__bot');
    assert.ok(chip, '.team__bot rule');
    for (const c of lobby.match(/#[0-9a-f]{6}/gi)) assert.ok(chip.includes(c), `${c} in .team__bot`);
    assert.match(rule('.team__nameline'), /display: flex; align-items: center;/);
  });
  // owner: "The bot symbol needs to be bigger, the rounded corner should just be circle, beside name", then (2026-11-27)
  // "the image you showed me also shows robot icon misaligned not middle, and make the robot a square like shield"
  test('the chip is the boxed status icons\' square (StatusGlyph) in the badge\'s purples, the robot on its exact middle', async () => {
    const last = (sel) => [...css.matchAll(new RegExp(`\\n${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`, 'g'))].at(-1)[1];
    const chip = last('.team__bot');
    assert.match(chip, /width: auto; height: auto; padding: 0; border-radius: 0; color: #c39bff; background: none;/, 'no disc: the square svg box is the chip');
    assert.match(last('.team__bot .team__box .team__boxbg'), /fill: rgba\(29, 16, 48, \.85\);/, 'the lobby badge\'s dark purple #1d1030 as the fill');
    assert.match(last('.team__box'), /width: \.2rem; height: \.2rem;/, 'the same .2rem square as the shield\'s');
    const { StatusGlyph, STATUS_GLYPH_CENTRE } = await import('../../public/js/ui/teamPanel.js');
    // the robot (ICONS.robot) is drawn x 1–23, y 2–19: centred on (12, 10.5), 1.5 units above its 24-unit box's middle
    assert.deepEqual(STATUS_GLYPH_CENTRE.robot, [12, 10.5]);
    const path = [...walk(StatusGlyph({ name: 'robot' }))].find((n) => n.type === 'path');
    // ([CUSTOM 2026-11-30] owner: "robot maybe just make it a square ish face … i meant the previous robot face") the list
    // draws its own robot (BOX_PATHS: a square face, centred on 12, 12) at 16 of the 20 units (was ICONS.robot at 14)
    assert.equal(path.props.transform, `translate(10 10) scale(${16 / 24}) translate(-12 -12)`);
    const { BOX_PATHS } = await import('../../public/js/ui/teamPanel.js');
    assert.equal(path.props.d, BOX_PATHS.robot.d);
    assert.equal(path.props['fill-rule'], 'evenodd', 'its eyes and mouth cut out as in Icon');
  });
});

// owner: "in the place where the ai icon was but removed, show a icon for the player's strategy, bit bigger than the ai
// icon was"
describe('the player list\'s strategy icon on the portrait corner', () => {
  test('each row\'s portrait carries the player\'s 策略 (m.public players[].bandId) as a BandIcon', () => {
    assert.match(team, /import \{[^}]*\bBandIcon\b[^}]*\} from '\.\/gameComponents\.js';/);
    assert.match(team, /\$\{p\.bandId \? html`<\$\{BandIcon\} bandId=\$\{p\.bandId\} size="xs" class="team__band" \/>` : null\}/);
    // inside the portrait button, where the AI tag sat; nothing covers it any more (the 机变 pick marks left the portrait:
    // owner, 2026-11-27: "during bounty pick, remove the checkmark circle that overlaps the strategy icon")
    const btn = team.slice(team.indexOf('<button type="button" class="team__btn"'), team.indexOf('</button>', team.indexOf('class="team__btn"')));
    assert.ok(btn.includes('class="team__band"'));
    assert.doesNotMatch(btn, /class="team__spmark/);
    // the server's public view carries every player's band
    assert.match(read('server/match/match/views.js'), /\n\s*bandId: ps\.bandId,/);
  });
  test('the bottom-right corner, a bit bigger than the old AI tag (~.17 × .15rem)', () => {
    const r = rule('.team__band');
    assert.match(r, /--bi: \.26rem; position: absolute; right: -\.05rem; bottom: -\.05rem;/);
  });
});

describe('the escaped-enemy tag: the pending-LP plate\'s look, the runner kept', () => {
  after(() => data.setContent(null));

  test('no border or pill: bg_lose_hp\'s feathered shape (the −N plate\'s art) as a mask in the tag\'s own colour', () => {
    const base = rule('.misstag');
    assert.ok(base);
    assert.doesNotMatch(base, /border(-radius)?:/);
    assert.match(base, /--miss-bg: #[0-9a-f]{6};/);
    assert.match(base, /height: 1\.53em;/, 'the −N plate\'s proportions (51 × 29 at a 19-unit number)');
    const plate = rule('.misstag::before');
    assert.match(plate, /background: var\(--miss-bg\);/);
    assert.match(plate, /\bmask: var\(--s-bg-lose-hp, radial-gradient\([^)]*\)\) center \/ 100% 100% no-repeat;/);
    assert.match(plate, /-webkit-mask: var\(--s-bg-lose-hp,/);
    assert.doesNotMatch(css, /\.misstag\.has-art \{[^}]*background/);
    // both places: the top bar at the −N plate's 19-unit type and its centring, the rows at the rows' −N plate's size
    assert.match(css, /\n\.ghud \.lp \.misstag \{[^}]*top: calc\(50% - var\(--u\) \* 14\.5\); font-size: calc\(var\(--u\) \* 19\); \}/);
    assert.match(rule('.team__line .misstag'), /font-size: calc\(\.19rem \* \.95\);/);
  });

  test('with the art: the runner × only (no pill background), then the number; without it the skull stand-in', () => {
    data.setContent(null);
    const plain = MissTag({ n: 4 });
    assert.ok([...walk(plain)].some((n) => hasClass(n, 'misstag__icon')));
    data.setContent({ id: 'custom-miss', values: { local: { groups: { 'ui/battle': { bg_miss_enemy: { path: '/assets/x/bg_miss_enemy.png' } } } } } });
    const tag = MissTag({ n: 14 });
    assert.ok(hasClass(tag, 'misstag') && hasClass(tag, 'has-art'));
    assert.equal(tag.props.style ?? null, null, 'the pill art is not the background any more');
    const nodes = [...walk(tag)];
    assert.ok(nodes.some((n) => hasClass(n, 'misstag__run')));
    assert.ok(!nodes.some((n) => hasClass(n, 'misstag__icon')));
    assert.match(textOf(tag), /^\s*14\s*$/);
    assert.match(rule('.misstag__run'), /background: var\(--miss-runner, none\) center \/ contain no-repeat;/);
  });

  test('the runner key keeps the art\'s orange glyph and drops its brown fill and tan border', () => {
    // pixels of ui/battle bg_miss_enemy (77 × 24): the runner, its edge, the fill, the border, the outer border glow
    assert.ok(missRunnerAlpha(255, 117, 49, 255) >= 230, 'runner');
    assert.ok(missRunnerAlpha(243, 111, 48, 255) >= 230, 'runner');
    assert.ok(missRunnerAlpha(155, 68, 25, 255) > 60, 'anti-aliased edge kept soft');
    assert.equal(missRunnerAlpha(58, 28, 6, 255), 0, 'fill');
    assert.equal(missRunnerAlpha(80, 30, 6, 231), 0, 'fill');
    assert.equal(missRunnerAlpha(189, 90, 8, 255), 0, 'border');
    assert.equal(missRunnerAlpha(150, 66, 4, 215), 0, 'border');
    assert.equal(missRunnerAlpha(207, 69, 20, 255), 0, 'border glow');
    assert.equal(missRunnerAlpha(0, 0, 0, 0), 0);
  });
});

// [CUSTOM 2026-11-27] owner: "properly align and space the lp numbers and ready state icons below the names on the left, they"
describe('the LP line under each name: one height, one left edge; the status column on the name line', () => {
  const lastRule = (sel) => {
    const all = [...css.matchAll(new RegExp(`\\n\\s*${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`, 'g'))];
    return all.length ? all.at(-1)[1] : null;
  };

  // owner: "C" (the status icon on the name line, in one column just past the list's longest name)
  // ([CUSTOM 2026-11-27] owner: "Remove eye icon from player list … When clicking another player, have the LP and icon
  // fadeout and the word view fadein, same place and style")
  test('the status cell sits on the name line (no eye); the LP line keeps only the LP, its plates and "View"', () => {
    const lineAt = team.indexOf("<div class=${cx('team__line', open && 'is-view')}>");
    assert.ok(lineAt > 0);
    const nameline = team.slice(team.indexOf('<span class="team__nameline">'), lineAt);
    assert.match(nameline, /<span class="team__namewrap"><span class="team__namebox">/);
    assert.ok(nameline.indexOf('team__namebox') < nameline.indexOf('team__botslot') && nameline.indexOf('team__botslot') < nameline.indexOf("'team__status'"));
    assert.doesNotMatch(team, /class="team__eye"/, 'the eye went');
    const line = team.slice(lineAt, team.indexOf('</div>', lineAt));
    assert.match(line, /<span class="team__lpgroup">\s*<\$\{LpTower\} value=\$\{lp\.lp\} count=\$\{p\.playerId\} size="sm" plate=\$\{true\}/);
    assert.match(line, /\$\{lp\.left != null \? html`<\$\{MissTag\} n=\$\{lp\.left\}[^`]*` : null\}/);
    assert.match(line, /class="team__view"[\s\S]*?if \(self\) observe\.onBack\(\); else onWatch\(p\); \}\}><span>\$\{self \? t\('返回己方'\) : t\('查看'\)\}<\/span><\/button>/);
    // ([CUSTOM 2026-11-27] owner: "Add a "home" text to player list when clicking self, act as confirm like view") your own row
    // while watching a teammate: a first click shows "Home", a second (or "Home") goes back
    assert.match(team, /if \(openPid === p\.playerId\) \{ setOpenPid\(null\); observe\.onBack\(\); return; \}/);
    assert.match(team, /const open = !!observe && openPid === p\.playerId && \(!self \|\| !!observe\.observing\);/);
    assert.doesNotMatch(line, /team__status/);
    assert.doesNotMatch(team, /team__ob|team__back|t\('前往查看'\)/, 'no buttons under the row');
    // no empty room kept for a plate a row doesn't show
    assert.doesNotMatch(team, /team__ph|lineSlots/);
    assert.doesNotMatch(css, /\n\.team__ph\b/, 'no slot rules (only a comment remembers them)');
    assert.match(team, /class=\$\{`team__sprite team__sprite--\$\{sprite\}`\}/);
    // ([CUSTOM 2026-11-30] owner: "make all the status icons and ai icon match the aesthetic of the checkmark") offline: the
    // boxed wifi glyph, not the lost-connection sprite
    assert.match(team, /\$\{offline \? html`<\$\{StatusGlyph\} name="wifiOff" \/>`/);
  });

  // [CUSTOM 2026-11-27] (owner: "I want all banners same length … the player nickname length is limited to 12, so make the
  // maximum width fit 12") was: every name box at least the list's widest (measured); now a fixed 12-character box
  // [CUSTOM 2026-11-27] (owner: "… you used Chinese character length instead of English letters") 12 English letters (12ch),
  // wide capitals scaled to fit
  test('the column: every name box a fixed 12 English letters; the robot slot and the status after it on every row', () => {
    assert.match(team, /const \[, setNameCol\] = useState\(0\);/);
    assert.doesNotMatch(team, /min-width:\$\{nameCol\}px/);
    assert.match(lastRule('.team__nameline'), /gap: \.08rem;/);
    assert.match(lastRule('.team__namewrap'), /width: calc\(12ch \+ \.4em\); font-size: \.15rem; overflow: hidden;/);
    assert.doesNotMatch(css, /\.team__namewrap \{ width: 12em/, 'not twelve CJK characters');
    assert.match(css, /\.team__namewrap \.team__name \{ font-size: calc\(1em \* var\(--name-fit, 1\)\); \}/);
    assert.match(team, /name\.style\.setProperty\('--name-fit', String\(fit\)\)/);
    assert.match(lastRule('.team__botslot'), /flex: none; display: flex; align-items: center; justify-content: center; width: \.2rem; height: \.2rem;/);
    assert.match(lastRule('.team__namebox'), /flex: none; display: inline-flex; align-items: center; gap: \.06rem;/);
  });

  test('AI names are rolled at 12 English letters or fewer (the game is English-only)', async () => {
    const { botNameFits } = await import('../../server/botNames.js');
    assert.equal(botNameFits('华法琳', 12, { 华法琳: 'Warfarin' }), true);
    assert.equal(botNameFits('缄默德克萨斯', 12, { 缄默德克萨斯: 'Texas the Omertosa' }), false, 'too long in English');
    assert.equal(botNameFits('一二三四五六七八九十一二三', 12, { 一二三四五六七八九十一二三: 'Short' }), true, 'the Chinese length no longer counts');
    assert.equal(botNameFits('Abcdefghijklm', 12, {}), false, 'no English name: the data name is what shows');
    assert.equal(botNameFits('', 12, {}), false);
    assert.equal(botNameFits('能天使'), true, 'Exusiai, from the real English overlay');
    const lobby = read('server/lobby.js');
    assert.equal((lobby.match(/if \(!botNameFits\(c\.name\)\) continue;/g) || []).length, 2, 'both pools (add / reroll and the names)');
  });

  // owner: "during bounty pick, remove the checkmark circle that overlaps the strategy icon and the ... use the status
  // symbol ... and checkmark"
  test('the shared draft\'s pick order in the status cell: ✓ picked, "…" deciding, hourglass waiting', async () => {
    const { spStatus, SP_STATUS_META } = await import('../../public/js/ui/teamPanel.js');
    const marks = new Map([['a', 'done'], ['b', 'turn']]);
    assert.equal(spStatus(marks, { playerId: 'a' }), 'spdone');
    assert.equal(spStatus(marks, { playerId: 'b' }), 'spturn');
    assert.equal(spStatus(marks, { playerId: 'c' }), 'spwait');
    assert.equal(spStatus(marks, { playerId: 'c', alive: false }), null);
    assert.equal(spStatus(new Map(), { playerId: 'a' }), null, 'solo / personal picks: the normal status');
    assert.equal(spStatus(null, { playerId: 'a' }), null);
    assert.deepEqual(SP_STATUS_META.spdone, { glyph: 'check', text: '已完成选择', tone: 'mint' });
    assert.deepEqual(SP_STATUS_META.spturn, { glyph: 'dots', text: '正在决策…', tone: 'gold' });
    assert.deepEqual(SP_STATUS_META.spwait, { glyph: 'hourglass', text: '等待中', tone: 'lo' });
    // ([CUSTOM 2026-11-30] owner: "make all the status icons and ai icon match the aesthetic of the checkmark") only ✓ stays a
    // sprite (the square one, not the green disc); hourglass, dead and offline are boxed glyphs in its style
    assert.match(team, /const STATUS_SPRITE = \{ ready: 'icon_ready', done: 'icon_ready', spdone: 'icon_ready' \};/);
    assert.match(team, /const sp = spStatus\(spMarks, p\);\n\s*const status = p\.alive === false \? 'dead' : sp \|\| p\.status;/);
    assert.doesNotMatch(css, /\n\.team__spmark|\{[^}]*\.team__spmark/, 'no portrait mark rules (only a comment remembers them)');
  });

  test('one fixed line height (the −N plate fits), the groups one gap apart', () => {
    const line = lastRule('.team__line');
    assert.match(line, /height: \.28rem;/);
    assert.match(line, /gap: \.08rem;/);
    // the plate: 1.53em of .95 × .19rem
    assert.ok(1.53 * 0.95 * 0.19 <= 0.28);
  });

  test('the tower\'s box is as wide as its art (icon_hp 12 × 19), so it starts at the name\'s left edge', () => {
    assert.match(lastRule('.team__line img.lp__icon'), /width: calc\(1\.1em \* 12 \/ 19\);/);
    const info = rule('.team__info');
    assert.match(info, /flex-direction: column;/, 'name line and LP line stack from the same left padding');
  });

  test('the LP number keeps a two-digit column, so the plates start at one x', () => {
    assert.match(lastRule('.team__line .lp__val'), /min-width: calc\(2ch \+ \.04em\);/);
    assert.match(read('public/css/theme.css'), /\n\.num \{[^}]*font-variant-numeric: tabular-nums; letter-spacing: \.02em; \}/, '.02em each: 2ch + .04em');
    assert.match(css, /\.team\.has-lose-hp \.lp__pend \{[^}]*margin: 0 0 0 \.1em;[^}]*height: 1\.53em; font-size: \.95em;/);
  });

  // owner: "space for the status: the -N and xN are unnecessarily wide"
  test('the −N plate and the ×N tag are cut to their text (.3em of plate each side)', () => {
    assert.match(css, /\n\.team\.has-lose-hp \.team__line \.lp__pend \{ box-sizing: border-box; width: auto; padding: 0 \.3em; \}/);
    assert.match(lastRule('.team__line .misstag.has-art'), /box-sizing: border-box; padding: 0 \.3em;/);
    assert.match(rule('.misstag'), /padding: 0 \.72em;/, 'the top bar\'s tag keeps its padding');
  });

  test('the digits are centred by their cap height, like the top bar\'s', () => {
    const sup = css.slice(css.indexOf('@supports (text-box: trim-both cap alphabetic) {\n  /* (the top bar\'s way'));
    const block = sup.slice(0, sup.indexOf('\n}'));
    assert.match(block, /\.team__line \.lp__val, \.team__line \.misstag__n \{ line-height: 1; text-box: trim-both cap alphabetic; \}/);
    assert.match(block, /\.team\.has-lose-hp \.team__line \.lp__pend \{ display: block; text-align: center; padding-top: calc\(\(1\.53em - 1cap\) \/ 2\); padding-inline: \.3em; text-box: trim-both cap alphabetic; \}/);
  });

  test('the status: a fixed cell, every state\'s ink .2rem tall (boxed glyphs and the official sprites alike)', () => {
    const cell = lastRule('.team__status');
    assert.match(cell, /width: \.24rem; height: \.24rem; display: flex; align-items: center; justify-content: center;/);
    assert.match(cell, /border: 0; background: none;/);
    assert.match(lastRule('.team__box'), /width: \.2rem; height: \.2rem; overflow: hidden;/);   // a .2rem box in the .24rem cell
    assert.match(css, /\.team__box \.team__boxbg \{ fill: rgba\(0, 0, 0, \.5\); stroke: currentColor;/);
    // ([CUSTOM 2026-11-30] owner: "with a bolder border and a slightly rounded corner") the edge BOX_EDGE units, drawn inside
    assert.match(lastRule('.team__box .team__boxbg'), /fill: rgba\(0, 0, 0, \.3\); stroke-width: 2\.4px; vector-effect: none;/);
    assert.doesNotMatch(css, /\.team__status:not\(\.has-sprite\)::before/, 'the box is no longer an html border apart from the glyph');
    // canvas × .2rem / solid ink px (alpha > 128 in ui/battle): ready 25 of 29, waiting 25 of 29, complete 17 of 21, dead / lost 39 of 57
    assert.match(css, /\.team__sprite--icon_ready, \.team__status\.has-sprite \.team__sprite--icon_waiting \{ width: calc\(\.2rem \* 29 \/ 25\); height: calc\(\.2rem \* 29 \/ 25\); \}/);
    assert.match(lastRule('.team__status.has-sprite .team__sprite--icon_complete'), /width: calc\(\.2rem \* 21 \/ 17\);/);
    assert.match(lastRule('.team__status.has-sprite .team__sprite--icon_dead'), /height: calc\(\.2rem \* 57 \/ 39\); translate: 0 calc\(\.2rem \* 7 \/ 39\);/);
    assert.match(lastRule('.team__status.has-sprite .team__sprite--icon_lost_connect'), /width: calc\(\.2rem \* 58 \/ 39\); height: calc\(\.2rem \* 57 \/ 39\); translate: 0 calc\(\.2rem \* 7 \/ 39\);/);
  });

  test('the top bar is left alone', () => {
    assert.match(css, /\n  \.ghud \.lp__val \{ top: 0; text-box: trim-both cap alphabetic; \}/);
    assert.doesNotMatch(css, /\n\.ghud[^{}\n]*\.team__/);
  });
});

// [CUSTOM 2026-11-27] owner: "in the images you sent me, the status icons are not all centered. ie. the shield is not center
// of square. try to center those too"
describe('the boxed status glyphs sit on their box\'s exact middle', () => {
  test('box and glyph are one svg; the glyph is scaled about its shape\'s centre onto the box\'s middle', async () => {
    const { StatusGlyph, STATUS_GLYPH_CENTRE } = await import('../../public/js/ui/teamPanel.js');
    const svg = StatusGlyph({ name: 'shield' });
    assert.equal(svg.type, 'svg');
    assert.equal(svg.props.viewBox, '0 0 20 20');
    const nodes = [...walk(svg)];
    assert.ok(nodes.some((n) => n.type === 'rect' && hasClass(n, 'team__boxbg')));
    const path = nodes.find((n) => n.type === 'path');
    assert.equal(path.props.transform, `translate(10 10) scale(${13 / 24}) translate(-12 -12)`);   // (owner: "shield and sword too big")
    // ([CUSTOM 2026-11-30] owner: "make the icons inside bigger, except for disconnected … for non complex shapes like the x or
    // ... make them bolder") 16 of 20 (was 14), the wifi glyph 12; an outline only on the simple shapes
    const wifi = [...walk(StatusGlyph({ name: 'wifiOff' }))].find((n) => n.type === 'path');
    assert.match(wifi.props.transform, new RegExp(`scale\\(${12 / 24}\\)`));
    const { BOX_BOLD } = await import('../../public/js/ui/teamPanel.js');
    for (const n of ['close', 'dots']) assert.equal([...walk(StatusGlyph({ name: n }))].find((x) => x.type === 'path').props['stroke-width'], BOX_BOLD[n]);
    for (const n of ['robot', 'hourglass', 'shield', 'wifiOff']) assert.equal([...walk(StatusGlyph({ name: n }))].find((x) => x.type === 'path').props['stroke-width'], undefined, n);
    const rect = nodes.find((n) => n.type === 'rect');
    assert.equal(rect.props.rx, 2.4);
    // the door glyph's shape is left of its box's middle (x 1–20): drawn 1.5 units right
    const exit = [...walk(StatusGlyph({ name: 'exit' }))].find((n) => n.type === 'path');
    assert.match(exit.props.transform, /translate\(-10\.5 -12\)$/);
    const check = [...walk(StatusGlyph({ name: 'check' }))].find((n) => n.type === 'path');
    assert.match(check.props.transform, /translate\(-12 -13\)$/);
    // every boxed status glyph (and the lost-connection stand-in) has its centre listed
    const { STATUS_META } = await import('../../public/js/ui/gameLogic.js');
    const { SP_STATUS_META } = await import('../../public/js/ui/teamPanel.js');
    for (const m of [...Object.values(STATUS_META), ...Object.values(SP_STATUS_META)]) assert.ok(STATUS_GLYPH_CENTRE[m.glyph], m.glyph);
    assert.ok(STATUS_GLYPH_CENTRE.wifiOff);
    // a GLYPHS glyph draws even-odd like GIcon, an ICONS one as its entry says
    assert.equal([...walk(StatusGlyph({ name: 'hourglass' }))].find((n) => n.type === 'path').props['fill-rule'], 'evenodd');
    assert.equal(path.props['fill-rule'], undefined);
  });
  test('the list draws every boxed status (and a missing sprite\'s stand-in) through StatusGlyph', () => {
    assert.match(team, /fallback=\$\{html`<\$\{StatusGlyph\} name=\$\{meta\.glyph\} \/>`\} \/>`\n\s*: html`<\$\{StatusGlyph\} name=\$\{meta\.glyph\} \/>`\}/);
  });
});

// [CUSTOM 2026-11-27] owner: "ensure this banner stays fully visible during bounty pick if it wasn't already"
describe('the player list stays clear of the 机变 pick screen', () => {
  // [CUSTOM 2026-11-27] (owner: "Player portrait banner status icons all that. Move to top right down to deployable units
  // left") the list is in the top-right corner: the overlay keeps its left column and ends .1rem short of the list's left edge
  test('the list is drawn over the overlay and reports its edges; the overlay ends before it', () => {
    const panels = read('public/css/screens/game-panels.css');
    const dev = read('public/css/devices.css');
    assert.match(panels, /\.gm\.has-sp > \.gm__hud > \.team \{ z-index: 21; \}/, 'above the overlay (20)');
    assert.match(team, /gm\.style\.setProperty\('--team-right', `\$\{x\}px`\);/);
    assert.match(team, /gm\.style\.setProperty\('--team-left', `\$\{x - el\.offsetWidth\}px`\);/);
    assert.match(team, /ro\.observe\(el\);/);
    assert.match(team, /addEventListener\('resize', noteRight\);/);
    assert.match(team, /for \(const v of \['--team-right', '--team-left'\]\) gm\?\.style\.removeProperty\(v\);/);
    // ([CUSTOM 2026-11-27] owner: "Bounty screen now cut off right side") the overlay to the right edge, the list over it
    assert.match(dev, /\n\.gm > \.spov \{ --spov-l: calc\(2\.8rem \+ var\(--sa-l\)\); left: var\(--spov-l\); right: var\(--sa-r\); \}/);
    // ([CUSTOM 2026-11-30] owner: "move the player list back to its original position") on the left again: the overlay
    // starts .1rem past its right edge when a long name widens it past the 2.8rem column
    assert.match(dev, /\n\.gm > \.spov \{ --spov-l: max\(calc\(2\.8rem \+ var\(--sa-l\)\), calc\(var\(--team-right, 0px\) \+ \.1rem\)\); \}/);
    const game = read('public/css/screens/game.css');
    // (owner: "… just make the list always sit at the location shown in the image … Make it not dependent on any other UI
    // elements. Always that location") one fixed place on the right edge
    assert.match(game, /\.team \{ left: auto; right: max\(\.3rem, var\(--sa-r, 0px\)\); top: 1\.38rem; gap: \.1rem; align-items: flex-end; \}/);
    assert.match(game, /\n\.team \{ left: max\(\.22rem, var\(--sa-l, 0px\)\); right: auto; top: 2\.36rem; align-items: flex-start; \}/, '[CUSTOM 2026-11-30] back on the left');
    assert.ok(!/--team-w/.test(game), 'no shifted countdown / ready any more');
    // (owner: "when in battle the cost pushes the list up, move this cost to bottom right corner")
    assert.match(game, /\.dpbox \{\n\s+position: absolute; right: \.3rem; bottom: \.3rem;\n/);
    assert.ok(!/\.dpbox \{[^}]*--team-bottom/.test(game), 'the DP counter no longer follows the list');
    // the pick screen's stage keeps .3rem inside the overlay's edge: .1rem clear of the list at least
    assert.match(panels, /\.spac__stage \{ --gp: min\(\.015rem, calc\(\(100vw - 2 \* \(var\(--spov-l, 2\.8rem\) \+ \.3rem\)\) \/ 1079\)/);
  });
});

// [CUSTOM 2026-11-27] (owner: "There's a weird bug that shifts the player list, so just make the list always sit at the
// location shown in the image … Make it not dependent on any other UI elements. Always that location")
test('the list\'s place is fixed in CSS: nothing measures the countdown, the ready block or the shop line', () => {
  const src = read('public/js/ui/teamPanel.js');
  assert.doesNotMatch(src, /function placeTeam|function teamPlacement|--team-top|--team-gap|--team-k|getAnimations/);
  assert.doesNotMatch(read('public/js/ui/shopBar.js'), /dataset\.shopK/);
  const css = read('public/css/screens/game.css');
  assert.doesNotMatch(css, /var\(--team-top|var\(--team-gap|var\(--team-k/);
  assert.match(css, /\.gtop__right \{ flex-direction: row-reverse; align-items: flex-start; \}/);
  assert.match(css, /\.gtop__right > \.readywrap\.is-official \{ position: static; \}/);
});
