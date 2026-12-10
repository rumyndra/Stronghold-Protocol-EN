// [CUSTOM 2026-12-10] (owner: "Can you redraw everything in the top bar that is from the game? Those look blurry while
// ours are crisp" — the shapes redrawn, the pixel-art characters kept; matched closely) The top bar's official sprites
// come as vectors (tools/ui/hud-vectors.py → public/img/hud/<sprite>.svg) through ui/hdSprites.js hd().
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { hd, HUD_VECTORS } from '../../public/js/ui/hdSprites.js';

const root = new URL('../../', import.meta.url);

test('every redrawn sprite has its SVG, at its sprite\'s pixel size', () => {
  const local = JSON.parse(readFileSync(new URL('data/local-assets.json', root), 'utf8'))?.groups?.['ui/battle'] || {};
  for (const n of HUD_VECTORS) {
    const f = new URL(`public/img/hud/${n}.svg`, root);
    assert.ok(existsSync(f), `${n}.svg`);
    const s = readFileSync(f, 'utf8');
    const m = /viewBox="0 0 (\d+) (\d+)"/.exec(s);
    assert.ok(m, `${n}: a viewBox`);
    // (a client's art lists the bitmap's size: the vector keeps it, so the CSS nine-slices and sizes hold)
    if (local[n]) assert.deepEqual([+m[1], +m[2]], [local[n].w, local[n].h], `${n}: the bitmap's size`);
  }
});

test('hd() hands out the vector for a redrawn sprite, the bitmap for the rest (the scene characters stay pixels)', () => {
  assert.equal(hd('/assets/local/ui/battle/bg_battle.png'), '/img/hud/bg_battle.svg');
  // [CUSTOM 2026-12-10] (owner: "icon_battle, icon_coop, icon_boss, icon_rest are the ones that look noticeably worse")
  // the four capsule icons are redrawn (icon_rest from the owner's tracing, icon_boss a new emblem, coop / battle to notes)
  assert.equal(hd('/assets/~abc123/ui/hudPanel/icon_battle.png'), '/img/hud/icon_battle.svg');
  assert.equal(hd('/assets/~abc123/ui/hudPanel/icon_coop.png'), '/img/hud/icon_coop.svg');
  assert.equal(hd('/assets/~abc123/ui/hudPanel/icon_rest.png'), '/img/hud/icon_rest.svg');
  assert.equal(hd('/assets/~abc123/ui/hudPanel/icon_boss.png'), '/img/hud/icon_boss.svg');
  assert.equal(hd('/assets/~abc123/ui/hudPanel/trans_batte1.png'), '/assets/~abc123/ui/hudPanel/trans_batte1.png');
  assert.equal(hd('/assets/local/ui/battle/bg_miss_enemy.png'), '/assets/local/ui/battle/bg_miss_enemy.png');
  assert.equal(hd(null), null);
  for (const n of HUD_VECTORS) assert.ok(!n.startsWith('trans_'), n);
});
