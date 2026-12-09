// [CUSTOM 2026-12-09] (owner: "record keeper's s1 is not supposed to have the generic skill activation sound … find the rule
// that determines whether the skill plays a generic activation sound") The game's rule (il2cpp: BasicSkill.OnSkillStart /
// PlayBeginAudio → BattleController.PlayAudioAtPos("ON_SKILL_START", SkillData.skillId)): the activation sound is the bank
// battle.ON_SKILL_START.<skillId>; a skill without one makes none (no generic fallback). 录武官 S1 has none — its boosted
// heal's own sounds are its sound; her S2 (ON_SKILL_START.skchr_reckpr_2) rings b_char_healboost. A skill whose own start
// sound is listed per skill (德克萨斯 S2: its ability's p_skill_swordrain) keeps it; 阿罗玛 S2 has its bank.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AudioManager } from '../../public/js/audio.js';

const HEAL = '/assets/audio/sfx/battle/b_char/b_char_healboost.mp3', ATK = '/assets/audio/sfx/battle/b_char/b_char_atkboost.mp3';
const SWORD = '/assets/audio/sfx/player/p_skill/p_skill_swordrain.mp3';
function audio() {
  const units = {
    char_4196_reckpr: { attack: '/a.mp3', hit: '/h.mp3', skill: HEAL },
    char_213_mostma: { attack: '/a2.mp3', hit: '/h2.mp3', skill: ATK },
    char_446_aroma: { attack: '/a3.mp3', hit: '/h3.mp3', skill: ATK },
    char_102_texas: { attack: '/a4.mp3', hit: '/h4.mp3' },
  };
  const a = new AudioManager({ win: null, getManifest: () => ({ audio: { sfx: { ui: {}, battle: {}, units } } }) });
  a.ctx = {};
  a.official = {};
  a.namedBanks = { 'battle.ON_SKILL_START.skchr_reckpr_2': [[HEAL, 1, 1, 0, 1, 1]], 'battle.ON_SKILL_START.skchr_aroma_2': [[ATK, 1, 1, 0, 1, 1]] };
  const played = [];
  a._play = (url) => { played.push(url); };
  a._playUnitUrl = (url) => { played.push(url); };
  a._bankOf = () => null;
  a.voice = () => {};
  return { a, played };
}
const cast = (a, id) => { a.handleBattleEvents([['skill', id, 1]]); a.handleBattleEvents([['skill', id, 0]]); };
const one = (spine, skillIndex, skillPrefab) => {
  const s = audio();
  s.a._track({ id: 1, spine, defId: 'x', kind: 'op', side: 'ally', skillIndex, skillPrefab });
  cast(s.a, 1);
  return s.played;
};

test('录武官 S1: no activation sound; S2: its own', () => {
  assert.ok(!one('char_4196_reckpr', 0, 'skchr_reckpr_1').includes(HEAL), 'S1 rings nothing of S2\'s');
  assert.ok(one('char_4196_reckpr', 1, 'skchr_reckpr_2').includes(HEAL), 'S2 rings its own');
});

test('德克萨斯 S2 keeps its listed start sound; 阿罗玛 S2 rings its bank', () => {
  assert.ok(one('char_102_texas', 1, 'skchr_texas_2').includes(SWORD));
  assert.ok(one('char_446_aroma', 1, 'skchr_aroma_2').includes(ATK));
});

test('a common skill keeps its buff sound; a table not yet loaded, the old way', () => {
  assert.ok(one('char_213_mostma', 0, 'skcom_atk_up[3]').includes(ATK));
  const n = audio();
  n.a.namedBanks = null;
  n.a._track({ id: 1, spine: 'char_4196_reckpr', defId: 'x', kind: 'op', side: 'ally', skillIndex: 0, skillPrefab: 'skchr_reckpr_1' });
  cast(n.a, 1);
  assert.ok(n.played.includes(HEAL));
});
