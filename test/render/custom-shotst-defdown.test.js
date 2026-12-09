// [CUSTOM] (owner's request 2026-11-15) 流星's DEF shred (sim skill:shotst_shred) draws the game's buff_defdown (her skills'
// buff shotst_s_1 / _2 overrideEffectKey, battle/prefabs/[uc]skills.ab) from the buff document and no icon of ours.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STATUS_FX } from '../../public/js/render/ofx/battle.js';
import { statusIconKey } from '../../public/js/render/style.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('流星 DEF shred: buff_defdown, no stand-in icon', () => {
  assert.equal(STATUS_FX['skill:shotst_shred'], 'buff_defdown');
  assert.equal(statusIconKey('skill:shotst_shred'), null);
  assert.equal(statusIconKey('ab:frost'), null, '寒霜: its talent buff effect, no icon of ours (owner 2026-11-15)');
  const src = readFileSync(path.join(ROOT, 'server/sim/content/kits/ops/chess_char_3_17-shotst.js'), 'utf8');
  assert.match(src, /key: 'skill:shotst_shred'.*visible: true/);
});
