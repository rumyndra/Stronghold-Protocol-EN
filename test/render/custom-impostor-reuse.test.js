// test/render/custom-impostor-reuse.test.js — [CUSTOM 2026-11-28] (owner: the bus interface load stayed at 100 % in the
// prep after every battle; the view's stats said impostorAtlas { pages: 5, slots: 4, drawn: 4, full: 115301 }) the
// impostor atlas (render/impostor.js) left shelves emptied below a live one at their old heights, and no slot of another
// height used them: the pages filled with empty shelves around a few live slots and every alloc failed (each failing unit
// drawn without its slot, every frame).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakePixi } from './fakepixi.js';

let fake, ImpostorAtlas;
before(async () => {
  fake = installFakePixi();
  ({ ImpostorAtlas } = await import('../../public/js/render/impostor.js'));
});
after(() => fake.restore());

const atlas = () => new ImpostorAtlas({ resolution: 1, render() {} });

test('adjacent empty shelves under a live one are merged for a taller slot', () => {
  const imp = atlas();
  const size = imp.sizeOf('main');
  // fill page 1 with 100-px-high shelves (one wide slot each), the last one kept live
  const slots = [];
  for (let y = 0; y + 112 <= size; y += 112) slots.push(imp.alloc(size - 8, 100));
  assert.ok(slots.every(Boolean) && new Set(slots.map((s) => s.page)).size === 1, 'one page of shelves');
  for (const s of slots.slice(0, -1)) imp.free(s);   // every shelf but the top one emptied: nothing popped
  const tall = imp.alloc(300, 300);
  assert.ok(tall, 'a 300-px slot fits into three merged empty shelves');
  assert.equal(tall.page, slots[0].page, 'on the same page — no new page used up');
  assert.equal(tall.cy, 0, 'from the first empty shelf');
});

test('pages filled by a crowd of small units, one survivor left at the top of each: the next, taller crowd still gets slots', () => {
  const imp = new ImpostorAtlas({ resolution: 2, render() {} });   // a 2× field: 1024-px pages (the owner's 2560-px screen)
  const crowd = [];
  for (let s = imp.alloc(40, 40); s; s = imp.alloc(40, 40)) crowd.push(s);   // every main page full of small cells
  const pages = [...new Set(crowd.map((s) => s.page))];
  assert.equal(pages.length, 3, 'all three main pages used');
  // the battle ends: one unit per page (its last cell) stays — say a clipped skeleton on the bench
  const keep = pages.map((pg) => crowd.filter((s) => s.page === pg).at(-1));
  for (const s of crowd) if (!keep.includes(s)) imp.free(s);
  const before = imp.stats.full;
  for (let i = 0; i < 34; i++) assert.ok(imp.alloc(110 + (i % 4) * 20, 150 + (i % 3) * 30), `pen figure ${i} gets a slot`);
  assert.equal(imp.stats.full, before, 'no failed allocation');
});
