// [CUSTOM 2026-12-02] (owner: "sometimes I tap an operator on the board, it instantly retreats") the tap that selects a
// piece opens its underframe under the finger; that tap's click must not press the 撤退 / 出售 / 销毁 plate it lands on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../../public/js/ui/underframe.js', import.meta.url), 'utf8');

test('each plate acts only on a click whose press began on it (or a keyboard activation)', () => {
  for (const k of ['retreat', 'sell', 'destroy']) {
    assert.match(src, new RegExp(`onPointerDown=\\$\\{press\\('${k}'\\)\\}`), `${k}: armed by its own press`);
    assert.match(src, new RegExp(`onClick=\\$\\{act\\('${k}', on\\w+\\)\\}`), `${k}: acts through the check`);
  }
  assert.match(src, /e\.detail === 0 \|\| \(armUf && armUf\.k === k && armUf\.uid === uid/);
  assert.doesNotMatch(src, /onClick=\$\{\(e\) => \{ stop\(e\); on(Retreat|Sell|Destroy)\?\.\(\); \}\}/, 'no plate acts on any click');
});
