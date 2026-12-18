// [CUSTOM 2026-12-08] (owner: "get the remaining banners like simulation interupted, or battle ended N lp lost from
// game's") The client's own round result, run-end and out dialogs (ui/officialPlates.js) from the baked prefabs
// (ui/officialPlateClips.js, tools/ui/official-plates.py): which plate each case draws, its words in its Text nodes, the
// EndingStatus sounds (AutoChessBattleUISettleEndingDialog._PlayAudio), and screens/game.js's wiring.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');
const C = await import('../../public/js/ui/officialPlateClips.js');
const P = await import('../../public/js/ui/officialPlates.js');

test('the baked prefabs: their clips, the Text nodes the dialogs fill, the run-time portraits', () => {
  assert.deepEqual(Object.keys(C.PERFECT.clips), ['round_result_dialog_perfect', 'round_result_dialog_perfect_emoji_loop']);
  assert.deepEqual(Object.keys(C.MISS.clips), ['round_result_dialog_miss', 'round_result_dialog_done', 'round_result_dialog_miss_emoji_loop']);
  assert.deepEqual(Object.keys(C.SELF_DEAD.clips), ['battle_lose_you_out_show', 'battle_lose_you_out_hide']);
  for (const k of ['PERFECT', 'MISS']) {
    assert.ok(C[k].nodes['panel_right/text_title'].text);
    assert.ok(C[k].nodes['panel_right/mask_desc/text_desc'].text);
    assert.equal(C[k].clips[Object.keys(C[k].clips)[0]].length, 3, 'the 3 s clip fades itself in and out');
  }
  assert.ok(C.MISS.nodes['panel_right/mask_desc/text_desc/text_blood'].text, 'the loss beside the blood icon');
  assert.equal(C.MISS.nodes['panel_right/mask_desc/text_desc/blood_icon'].sprite, 'blood_icon');
  for (const k of ['WIN_FIRST', 'LOSE_BREAK_ONE', 'LOSE_ALL_OUT']) assert.ok(C[k].nodes['group_main/text_desc'].text, k);
  assert.equal(C.WIN_ALL.nodes['group_main/img_text_win_all'].sprite, 'img_text_win_all', 'its words are a sprite');
  assert.ok(C.LOSE_BREAK_ONE.nodes['boss_info/bg/boss_img'].solid && C.LOSE_BREAK_ONE.nodes['boss_info_sp/bg/boss_img_sp'].solid,
    'the portraits are filled at run time (no sprite in the prefab)');
  // 30 fps keyframes, a constant track kept as its one value
  for (const k of ['PERFECT', 'LOSE_ALL_OUT']) for (const c of Object.values(C[k].clips)) assert.equal(c.fps, 30);
});

test('the plate of each case; the run-end sounds', () => {
  assert.equal(P.roundPlateKey('perfect'), 'PERFECT');
  assert.equal(P.roundPlateKey('done'), 'MISS');
  assert.equal(P.roundPlateKey('miss'), 'MISS');
  assert.deepEqual([1, 2, 3, 4].map(P.endingPlateKey), ['WIN_FIRST', 'LOSE_BREAK_ONE', 'WIN_ALL', 'LOSE_ALL_OUT']);
  assert.equal(P.endingPlateKey(0), null);
  assert.deepEqual([1, 2, 3, 4].map(P.endingSfx), ['killBossNormal', 'killBoss', 'killBossAll', 'disconnect']);
  assert.equal(P.endingSfx(0), null);
  assert.equal(P.officialPlateReady('PERFECT'), false, 'nothing drawn before its art is in');
  assert.ok(P.plateSprites(C.MISS).includes('blood_icon'));
});

test('the words: the client\'s own (main_text AUTO_CHESS_*), with English translations', () => {
  const src = read('public/js/ui/officialPlates.js');
  for (const w of ['作战结束', '完美作战!', '生命值减少', '卫戍完成！', '未能击破隐秘核心', '模拟中断', '协议已失效', '继续观战', '离开模拟']) {
    assert.ok(src.includes(`t('${w}')`), w);
  }
  // the English client's own words (main_text AUTO_CHESS_* of the EN client)
  const en = JSON.parse(read('public/i18n/en.json'));
  assert.deepEqual(['作战结束', '完美作战!', '生命值减少', '卫戍完成！', '未能击破隐秘核心', '模拟中断', '协议已失效', '继续观战'].map((w) => en[w]),
    ['Operation Ends', 'Perfect!', 'Life Points depleted', 'Stronghold Complete!', 'Unable to break through Hidden Core', 'Simulation Halted', 'Protocol expired', 'Continue viewing']);
  // the sprites: the ones tools/ui/official-plates.py writes from the client's own bundle
  assert.match(src, /const art = \(name\) => `\/assets\/local\/ui\/oplate\/\$\{name\}\.png`;/);
});

test('screens/game.js: the plates once their art is in, the CSS box / 0.3.x plates otherwise, the client\'s sounds', () => {
  const g = read('public/js/screens/game.js');
  assert.match(g, /const rr = roundResultView\(roundResultOf\(pub\?\.roundResult\?\.losses \|\| pub\?\.uniteResult\?\.losses, myId\)\);/);
  assert.match(g, /audio\.sfx\(rr\.sfx\);/);
  assert.match(g, /if \(officialPlateReady\(roundPlateKey\(rr\.kind\)\)\) setResultBox\(\{ official: rr, key: rkey \}\);\n\s+else setResultBox\(\{ \.\.\.roundResultViewBox\(rr\), key: rkey \}\);/);
  assert.match(g, /const officialEnd = ending && officialPlateReady\(endingPlateKey\(ending\)\) \? ending : 0;/);
  assert.match(g, /const sfx = endingSfx\(ending\);/);
  assert.match(g, /<\$\{EndingPlate\} key=\$\{bossPlate\.key\} status=\$\{bossPlate\.status\}/);
  assert.match(g, /if \(officialPlateReady\('SELF_DEAD'\)\) setDowned\('official'\);\n\s+else if \(downedArtReady\(\)\) setDowned\(true\);/);
  assert.match(g, /<\$\{DownedPlate\} open=\$\{downed === true\}/);
});

// [CUSTOM 2026-12-18] (owner: "the life points depleted banner doesn't fit on screen … the number gets cut off") the round
// result's "Life Points depleted" (longer than the client's 生命值减少) sizes to its words inside mask_desc, a clipping box,
// with the blood icon and the loss anchored after it: the words are set smaller so the loss ends inside the box.
test('a words-wide text in a clipping box gives up what runs over, so the loss after it stays in the box', async () => {
  const { overrunShrink } = await import('../../public/js/ui/transPlate.js');
  const n = C.MISS.nodes;
  const box = n['panel_right/mask_desc'].size[0];
  const x = n['panel_right/mask_desc/text_desc'].pos[0] + box / 2;   // (pivot x 0, from the box's centre)
  const blood = n['panel_right/mask_desc/text_desc/text_blood'];
  const tail = blood.pos[0] + blood.size[0];                          // (anchored to the words' end)
  assert.ok(n['panel_right/mask_desc'].clip && n['panel_right/mask_desc/text_desc'].fitWidth);
  // 生命值减少 (5 × 19): fits as it is
  assert.equal(overrunShrink(95, x, [95 + tail], box), 1);
  // "Life Points depleted" (~190): smaller, by exactly what ran over — the loss's right edge then at the box's
  const w = 190, k = overrunShrink(w, x, [w + tail], box);
  assert.ok(k < 1 && k >= 0.5);
  assert.ok(Math.abs(x + w * k + tail - box) < 1e-6);
  assert.equal(overrunShrink(2000, x, [2000 + tail], box), 0.5, 'never below half');
  assert.equal(overrunShrink(0, x, [], box), 1);
  // the shrink applies to such texts too, and the box says it clips
  const src = read('public/js/ui/transPlate.js');
  assert.match(src, /if \(shrink\) st\.push\(`font-size:calc\(/);
  assert.match(src, /data-clip=\$\{nd\.clip \? '' : null\}/);
});
