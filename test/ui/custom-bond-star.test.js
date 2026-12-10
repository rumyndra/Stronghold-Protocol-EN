// [CUSTOM 2026-12-04] (owner: "each player can star the main alliance they plan to go for … the star will be a little
// bookmark on the top right of the circle, persists through the strategy choosing and in game as well, when you view
// their board") the client side of the 主盟约 star: matchInfo.js starsByBond / starTip / MatchBondRow (bookmarks, the
// briefing's onStar), gameComponents.js BondMarks, bondStrip.js BondStrip `star`, and the briefing / draft / game wiring.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

globalThis.fetch = async (url) => {
  const name = String(url).split('/').pop();
  try {
    const body = readFileSync(path.join(ROOT, 'data', name), 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(body) };
  } catch {
    return { ok: false, status: 404, json: async () => ({}) };
  }
};

const { matchInfoModel, MatchBondRow, starsByBond, starTip } = await import('../../public/js/ui/matchInfo.js');
const { BondDisc } = await import('../../public/js/ui/components.js');
// ([CUSTOM 2026-12-10] BondMarks moved to gameComponents.js: owner: "just replace star with player icon")
const { BondMarks, PlayerAvatar } = await import('../../public/js/ui/gameComponents.js');
const { BondStrip } = await import('../../public/js/ui/bondStrip.js');
const { data } = await import('../../public/js/data.js');
await data.loadAll('chess', 'bonds', 'assets', 'config');

function* walk(v) {
  if (Array.isArray(v)) { for (const x of v) yield* walk(x); return; }
  if (!v || typeof v !== 'object') return;
  yield v;
  if (typeof v.type === 'function' && !v.props?.children) return;
  yield* walk(v.props?.children);
}
/** Render function components (hookless ones) one level at a time. */
function expand(v) {
  if (Array.isArray(v)) return v.map(expand);
  if (!v || typeof v !== 'object') return v;
  if (typeof v.type === 'function' && v.type !== BondDisc && v.type !== BondMarks) {
    try { return expand(v.type(v.props || {})); } catch { return v; }
  }
  return { ...v, props: { ...(v.props || {}), children: expand(v.props?.children) } };
}

const PLAYERS = [
  { playerId: 'p_0', seat: 0, name: 'Doc', isBot: false, star: 'yanShip' },
  { playerId: 'ai_0', seat: 1, name: 'AI0', isBot: true, star: 'victoriaShip' },
  { playerId: 'p_1', seat: 2, name: 'Kal', isBot: false, star: 'yanShip' },
  { playerId: 'ai_1', seat: 3, name: 'AI1', isBot: true },
];

test('starsByBond groups the players who starred each bond, in seat order; no star, no entry', () => {
  const m = starsByBond(PLAYERS);
  assert.deepEqual([...m.keys()].sort(), ['victoriaShip', 'yanShip']);
  assert.deepEqual(m.get('yanShip').map((p) => p.playerId), ['p_0', 'p_1']);
  assert.equal(starsByBond(null).size, 0);
});

test('starTip names who starred it and what a tap does', () => {
  assert.equal(starTip('炎'), '炎');
  assert.match(starTip('炎', [PLAYERS[0]], true, false), /Doc/);
  assert.notEqual(starTip('炎', [], true, true), starTip('炎', [], true, false));
});

test('MatchBondRow: bookmarks on the starred discs; with onStar a core disc stars it and the own one clears', () => {
  const pub = { modeId: 'mode_multi_hard', drawnDisabledBonds: [], disabledBonds: [], bannedChess: [], players: PLAYERS };
  const model = matchInfoModel(pub, { bonds: data.list('bonds'), chess: (id) => data.lookup('chess', id), mode: { inactiveBondIds: [] } });
  const calls = [];
  const tree = expand(MatchBondRow({ title: 'x', micro: 'y', bonds: model.core, model, myId: 'p_0', onStar: (id) => calls.push(id) }));
  const discs = [...walk(tree)].filter((v) => v.type === BondDisc);
  assert.equal(discs.length, model.core.length);
  const yan = discs.find((d) => d.props.name === data.lookup('bonds', 'yanShip').name);
  assert.ok(yan.props.mark, 'the starred bond carries bookmarks');
  assert.deepEqual(yan.props.mark.props.players.map((p) => p.playerId), ['p_0', 'p_1']);
  yan.props.onClick();
  assert.deepEqual(calls, [null], 'tapping the own star clears it');
  const other = discs.find((d) => !d.props.mark);
  other.props.onClick();
  assert.equal(typeof calls[1], 'string');
  const ro = expand(MatchBondRow({ title: 'x', micro: 'y', bonds: model.core, model, myId: 'p_0' }));
  assert.ok([...walk(ro)].filter((v) => v.type === BondDisc).every((d) => !d.props.onClick), 'read-only without onStar');
});

test('BondMarks: one ribbon per player in the seat colour, the viewer\'s own first', () => {
  const v = BondMarks({ players: [PLAYERS[2], PLAYERS[0]], myId: 'p_1' });
  const marks = [...walk(v)].filter((x) => typeof x.props?.class === 'string' && x.props.class.split(' ').includes('bond-mark'));
  assert.equal(marks.length, 2);
  assert.match(marks[0].props.class, /is-me/);
  assert.match(marks[0].props.style, /--seat-hue:38/);
  // (owner: "the bookmark shape can stay actually, just replace star with player icon") each ribbon holds the player's avatar
  const avatars = [...walk(v)].filter((x) => x.type === PlayerAvatar);
  assert.deepEqual(avatars.map((a) => a.props.player.playerId), ['p_1', 'p_0']);
  assert.ok(![...walk(v)].some((x) => x.props?.name === 'star'), 'no star any more');
  assert.equal(BondMarks({ players: [] }), null);
});

test('BondStrip: the owner\'s star gets the bookmark; with no member yet it leads the strip as a dim disc', () => {
  const bonds = [{ bondId: 'yanShip', count: 2, active: false, tier: 0, layers: 0 }];
  const withMember = expand(BondStrip({ bonds, onOpen() {}, star: PLAYERS[0], myId: 'p_0' }));
  const discs = [...walk(withMember)].filter((v) => v.type === BondDisc);
  assert.equal(discs.length, 1);
  assert.ok(discs[0].props.mark);
  const planned = expand(BondStrip({ bonds, onOpen() {}, star: PLAYERS[1], myId: 'p_0' }));
  const all = [...walk(planned)];
  const plan = all.find((v) => v.props && v.props['data-plan'] === '1');
  assert.ok(plan, 'the starred bond with no member leads the strip');
  assert.equal(all.filter((v) => v.type === BondDisc).length, 2);
  const none = expand(BondStrip({ bonds, onOpen() {} }));
  assert.ok([...walk(none)].filter((v) => v.type === BondDisc).every((d) => !d.props.mark));
});

test('wiring: the briefing stars with g.star; the draft shows each star; the game strip follows the board\'s owner', () => {
  assert.match(read('public/js/ui/gameActions.js'), /star: \(bondId = null\) => act\('g\.star', \{ bondId \}\)/);
  assert.match(read('public/js/screens/briefing.js'), /onStar=\$\{me \? star : null\}/);
  const draft = read('public/js/screens/bandDraft.js');
  assert.match(draft, /\$\{star \? html`<\$\{StarChip\} p=\$\{p\} bond=\$\{star\} myId=\$\{myId\} \/>` : null\}/);
  assert.match(draft, /model=\$\{info\} myId=\$\{myId\}/);
  assert.match(read('public/js/screens/game.js'), /star=\$\{players\.find\(\(p\) => p && p\.playerId === strip\.ownerId && p\.star\) \|\| null\} myId=\$\{myId\}/);
});
