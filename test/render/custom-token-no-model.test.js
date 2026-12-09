// [CUSTOM 2026-12-09] (owner: "Ulpianus s3 still has a diamond token") A summon whose game prefab has no model (its Graphic
// holds an EmptyAnimator: 乌尔比安's 锚点 token_10039_ulpia_block, 圣聆初雪's frozen gate token_10058_sbell2_icetgt) is
// drawn by its always-on effects alone (bindings `aura` — token_ulpia_buff_01): they play without waiting for a model
// that never loads, and no placeholder diamond shows once they do (`noModel` → view.ofxBody). The outfit its summoner
// wears swaps them (bindings `outfitFx`, skinpack/<token id>.ab _replaceEffectPairs: epoque#48 → …_epoque#48).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

const P = OfxBattle.prototype;
const REC = { fxDoc: 'token_ulpia', aura: ['token_ulpia_buff_01'], noModel: true, outfitFx: { 'epoque#48': { token_ulpia_buff_01: 'token_ulpia_buff_01_epoque#48' } } };
function rig(rec = REC) {
  const played = [];
  const doc = { key: 'token_ulpia', prefabs: { token_ulpia_buff_01: {}, 'token_ulpia_buff_01_epoque#48': {} } };
  const me = {
    enabled: true, statusFx: new Map(), pending: [], _rec: () => rec, _doc: () => doc, _key: () => 'token_ulpia',
    _swapFx: (v, n) => n, _docFor: (n, d) => (d.prefabs[n] ? d : null), lib: { ready: () => true, prepare() {} },
    playFx: (v, d, name, o) => { played.push([name, o.loop]); return {}; },
  };
  return { me, played };
}

test('a model-less summon: its effect plays at once (no model to wait for) and the diamond goes', () => {
  const { me, played } = rig();
  const v = { id: 5, info: { defId: 'token_10039_ulpia_block', kind: 'token' }, spineReady: false };
  P._always.call(me, v);
  assert.deepEqual(played, [['token_ulpia_buff_01', true]]);
  assert.equal(v.ofxBody, true);
  assert.equal(me.pending.length, 0);
});

test('its summoner\'s outfit swaps the effect', () => {
  const { me, played } = rig();
  P._always.call(me, { id: 6, info: { defId: 'token_10039_ulpia_block', kind: 'token', skin: 'char_4145_ulpia@epoque#48', skinOf: 'char_4145_ulpia' }, spineReady: false });
  assert.deepEqual(played, [['token_ulpia_buff_01_epoque#48', true]]);
});

test('a summon with a model still waits for it and keeps its own drawing', () => {
  const { me, played } = rig({ aura: ['x'] });
  const v = { id: 7, info: { defId: 't' }, spineReady: false };
  P._always.call(me, v);
  assert.deepEqual(played, []);
  assert.equal(me.pending.length, 1);
  assert.notEqual(v.ofxBody, true);
});

test('the installed bindings and document (public/assets: the local client\'s, when present)', { skip: !existsSync(new URL('../../public/assets/ofx/token_ulpia.json', import.meta.url)) }, () => {
  const B = JSON.parse(readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url), 'utf8')).chars;
  assert.deepEqual(B.token_10039_ulpia_block.aura, ['token_ulpia_buff_01']);
  assert.equal(B.token_10039_ulpia_block.noModel, true);
  assert.equal(B.token_10039_ulpia_block.outfitFx['epoque#48'].token_ulpia_buff_01, 'token_ulpia_buff_01_epoque#48');
  assert.equal(B.token_10058_sbell2_icetgt.noModel, true);
  const d = JSON.parse(readFileSync(new URL('../../public/assets/ofx/token_ulpia.json', import.meta.url), 'utf8'));
  for (const n of ['token_ulpia_buff_01', 'token_ulpia_buff_01_epoque#48']) assert.ok(d.prefabs[n], n);
});
