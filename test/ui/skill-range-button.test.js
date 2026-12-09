// [CUSTOM] (user request 2026-10-31) "add an icon that shows the skill's range if a skill changes the operator's range":
// the official skill-range button (client ui/skillrange/common_skill_range_button_black.ab, local group ui/skillrange)
// sits under a skill with its own range grid (the official rangeId) and nowhere else.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
globalThis.fetch = async (url) => {
  const name = String(url).split('/').pop();
  try {
    const body = readFileSync(path.join(ROOT, 'data', name), 'utf8');
    return { ok: true, status: 200, json: async () => JSON.parse(body) };
  } catch {
    return { ok: false, status: 404, json: async () => ({}) };
  }
};

const { ChessDetail, SkillRangeButton, skillRangeGrid } = await import('../../public/js/ui/detailPanel.js');
const { data } = await import('../../public/js/data.js');

function* walk(v) {
  if (Array.isArray(v)) { for (const x of v) yield* walk(x); return; }
  if (!v || typeof v !== 'object') return;
  yield v;
  yield* walk(v.props?.children);
}
const buttonOf = (blocks) => [...walk(blocks.find((b) => b.key === 'skill'))].find((n) => n.type === SkillRangeButton) || null;

test('skillRangeGrid: a skill\'s own grid, else null', () => {
  assert.deepEqual(skillRangeGrid({ rangeGrid: [[0, 0], [0, 1]] }), [[0, 0], [0, 1]]);
  assert.equal(skillRangeGrid({ rangeGrid: [] }), null);
  assert.equal(skillRangeGrid({ rangeGrid: null }), null);
  assert.equal(skillRangeGrid(null), null);
});

// [CUSTOM 2026-11-27] (owner: "Remove the skill range button inside operator card skill description") was: the card showed
// it under a skill that changes the range; the field's skill-range toggle (by the item slots) is the only one now
test('the operator card shows no range button under any skill', async () => {
  await data.loadAll('chess', 'garrisons', 'assets', 'bonds', 'items');
  const chess = data.get('chess');
  const cardSkill = (c, idx) => {
    const lo = { [c.baseId || c.chessId]: { skill: idx } };
    return ChessDetail({ chess: c, piece: null, editable: false, bonds: [], loadout: lo, live: null });
  };
  let n = 0;
  for (const c of Object.values(chess)) {
    if (c.isGolden || c.isDiy || !Array.isArray(c.skills)) continue;
    for (const sk of c.skills) { assert.equal(buttonOf(cardSkill(c, sk.index)), null, `${c.chessId} ${sk.skillId}`); n++; }
  }
  assert.ok(n > 20, String(n));
  assert.doesNotMatch(readFileSync(new URL('../../public/js/ui/detailPanel.js', import.meta.url), 'utf8'), /<\$\{SkillRangeButton\}/);
});
