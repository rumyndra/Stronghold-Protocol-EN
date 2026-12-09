// [CUSTOM 2026-11-22] (owner: "import the burning effect that pompei inflicts on operators, remove the stand in") “庞贝”'s
// 灼烧 (sim leaders.js buff ab:burnDot) draws its prefab's Dot buff effect buff_burn (lslime_t_dot overrideEffectKey,
// battle/enm_pfb_4.ab) from the buff document and no icon of ours.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STATUS_FX } from '../../public/js/render/ofx/battle.js';
import { statusIconKey } from '../../public/js/render/style.js';

test('“庞贝” burn: buff_burn, no stand-in icon', () => {
  assert.equal(STATUS_FX['ab:burnDot'], 'buff_burn');
  assert.equal(statusIconKey('ab:burnDot'), null);
  const src = readFileSync(new URL('../../server/sim/content/enemies/leaders.js', import.meta.url), 'utf8');
  assert.match(src, /key: 'ab:burnDot'.*visible: true/);
});
