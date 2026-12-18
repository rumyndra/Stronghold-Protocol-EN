// [CUSTOM 2026-12-02] (owner: "audit hateful avenger bounty enemy") “复仇者”'s official looks on the client: its 重生 plays
// its rebirth's effects (the looped one until the rebirth ends), not the generic telegraph; its charge's mode buff
// (named only by skills.Rush.buffs) loops its effect.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OfxBattle } from '../../public/js/render/ofx/battle.js';

const bind = JSON.parse(readFileSync(new URL('../../public/assets/ofx/_bindings.json', import.meta.url), 'utf8'));
const rec = bind.enemies.enemy_1539_reid;
const doc = JSON.parse(readFileSync(new URL('../../public/assets/ofx/enemy_1539_reid.json', import.meta.url), 'utf8'));

function battle() {
  const o = Object.create(OfxBattle.prototype);
  const played = [];
  Object.assign(o, {
    enabled: true, statusFx: new Map(), pending: [],
    _rec: () => rec, _doc: () => doc, _face: () => 'RIGHT',
    _docFor: (n, d) => (d?.prefabs?.[n] ? d : null),
    playFx: (v, d, name, opt) => { const g = { name, opt, stopped: false, stop() { this.stopped = true; } }; played.push(g); return g; },
  });
  return { o, played };
}
const view = { id: 7, isEnemy: true, info: { defId: 'enemy_1539_reid', spine: 'enemy_1539_reid' }, alive: true };

// ([CUSTOM 2026-12-18] its Talents/Reborn ability — bindings talentAbilities — and _02 at the ability's end, event 3: as it
// stands up)
test('its 重生: enemy_reid_revive_01 looped, then _02 once as it stands up; the loop stops then', () => {
  const { o, played } = battle();
  const v = view;
  assert.equal(o.enemyReborn(v, 5), true);
  assert.deepEqual(played.map((g) => [g.name, !!g.opt.loop]), [['enemy_reid_revive_01', true]]);
  assert.equal(o.rebornEnd(v), true);
  assert.ok(played.find((g) => g.name === 'enemy_reid_revive_01').stopped);
  assert.deepEqual(played.map((g) => [g.name, !!g.opt.loop]), [['enemy_reid_revive_01', true], ['enemy_reid_revive_02', false]]);
  assert.equal(o.rebornEnd(v), false, 'once');
});

test('the bindings: the charge mode buff names its loop; the ATK up its own', () => {
  assert.deepEqual(rec.skills.Rush.buffs[0], ['enemy_reid_switch_mode', 'enemy_reid_skill_01']);
  assert.ok(rec.modes.Default.buffs.some((b) => b[0] === 'enemy_reid_atkup_effect' && b[1] === 'enemy_reid_buff_01'));
  const src = readFileSync(new URL('../../public/js/render/ofx/battle.js', import.meta.url), 'utf8');
  assert.match(src, /for \(const sk of Object\.values\(rec\?\.skills \|\| \{\}\)\)/, 'talent(): a buff only its skills name');
});
