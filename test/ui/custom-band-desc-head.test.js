// [CUSTOM 2026-11-22] a strategy's description tagged `[Effect]` (the translated packs) gets no second 【Effect】.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bandDescText } from '../../public/js/screens/bandDraft.js';

test('the effect name shows once, with no gap before it', () => {
  assert.deepEqual(bandDescText({ effectName: 'Noble Sacrifice', descRaw: '[Noble Sacrifice] When an <Ægir> Operator is defeated' }),
    { head: '', text: '[Noble Sacrifice] When an <Ægir> Operator is defeated' });
  assert.deepEqual(bandDescText({ effectName: '重点监护', descRaw: '【重点监护】开始作战时' }), { head: '', text: '【重点监护】开始作战时' });
  assert.deepEqual(bandDescText({ effectName: 'X', desc: '  untagged' }), { head: '【X】', text: 'untagged' });
});
