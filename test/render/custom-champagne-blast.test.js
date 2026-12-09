// [CUSTOM 2026-12-08] (owner: "I think it has a standin explosion effect? Unsure though") A 香槟炸弹 going off (sim fx
// 'explode' `consumed`, `id` the bomb, `hits` 1 / 2) plays its own Attack's cast effects — the token prefab's
// (pkgrps/btl_pfb_tokens: Default token_swire2_attack_01_hit; M2, after duration_switch s, _hit and _hit_02), read
// through bindings chars[token_10031_swire2_gdtrap] from its document token_swire2 — instead of the generic blast
// (render/app.js → OfxBattle.champagne). Its birth effect is its own too (token_swire2_birth_01_start, deploy()), not
// the operators' generic drop; its M2 glow (token_swire2_buff_01_start) is M2's, not always-on (bindings.py token()).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

const P = OfxBattle.prototype;
const REC = {
  birth: 'token_swire2_birth_01_start', fxDoc: 'token_swire2', modeOrder: ['Default', 'M2'],
  modes: {
    Default: { abilities: [{ name: 'Attack', anim: 'Attack', cast: [[0, ['token_swire2_attack_01_hit'], 2, 3, 0]] }] },
    M2: { abilities: [{ name: 'Attack', anim: 'Attack', cast: [[0, ['token_swire2_attack_01_hit'], 2, 3, 0], [0, ['token_swire2_attack_01_hit_02'], 2, 3, 0]] }] },
  },
};
function rig() {
  const played = [];
  const me = { enabled: true, _rec: () => REC, _doc: () => ({ key: 'token_swire2' }), _key: () => 'token_swire2', lib: { load() {} },
    playFx: (v, d, name, o) => { played.push([name, o.def]); return {}; } };
  return { me, played };
}
const bomb = { id: 7, info: { spine: 'token_10031_swire2_gdtrap', kind: 'token' } };

test('its first-hit blast: Default\'s cast; its two-hit blast: M2\'s', () => {
  const a = rig();
  assert.equal(P.champagne.call(a.me, bomb, { id: 7, hits: 1, consumed: true }), true);
  assert.deepEqual(a.played, [['token_swire2_attack_01_hit', 'foot']]);
  const b = rig();
  assert.equal(P.champagne.call(b.me, bomb, { id: 7, hits: 2, consumed: true }), true);
  assert.deepEqual(b.played.map((x) => x[0]), ['token_swire2_attack_01_hit', 'token_swire2_attack_01_hit_02']);
  // another unit's blast is not its
  assert.equal(P.champagne.call(rig().me, { id: 8, info: { spine: 'token_10064_wang_stone1' } }, { hits: 1 }), false);
});

test('render/app.js sends a consumed blast to it before the generic one', () => {
  const app = readFileSync(new URL('../../public/js/render/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(e\[1\] === 'explode' && e\[4\]\?\.consumed && e\[4\]\.id != null && !\(late > 0\)\n\s+&& ofx\.champagne\?\.\(views\.get\(e\[4\]\.id\) \|\| null, e\[4\]\)\) break;/);
});

test('the installed bindings and document (public/assets: the local client\'s, when present)', { skip: !existsSync(new URL('../../public/assets/ofx/token_swire2.json', import.meta.url)) }, () => {
  const b = JSON.parse(readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url), 'utf8')).chars.token_10031_swire2_gdtrap;
  assert.equal(b.fxDoc, 'token_swire2');
  assert.equal(b.birth, 'token_swire2_birth_01_start');
  assert.equal(b.aura, undefined, 'its M2 glow is not always-on');
  const d = JSON.parse(readFileSync(new URL('../../public/assets/ofx/token_swire2.json', import.meta.url), 'utf8'));
  for (const n of ['token_swire2_attack_01_hit', 'token_swire2_attack_01_hit_02', 'token_swire2_birth_01_start', 'token_swire2_buff_01_start']) assert.ok(d.prefabs[n], n);
});
