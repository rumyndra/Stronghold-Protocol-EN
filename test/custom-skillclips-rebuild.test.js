// [CUSTOM 2026-12-23] (owner: "executer s1 is using s2 animation? when did this change to wrong") a data/assets.json
// rebuilt from the name rules alone (setup's fetch-assets --client run) lost tools/assets/skillclips.mjs's corrections —
// 送葬人 S1 on his S2's Skill_Right_* clips. fetch-assets and setup now apply them (fixSkillClips / fixManifestFile).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fixSkillClips, fixManifestFile } from '../tools/assets/skillclips.mjs';
import { contentHash } from '../tools/assets/manifest.mjs';

const chess = { c: { charId: 'char_279_excu', skills: [{ skillId: 'skchr_excu_1', index: 0 }, { skillId: 'skchr_excu_2', index: 1 }] } };
const bindings = {
  chars: { char_279_excu: { modeOrder: ['Default', 'S1', 'S2'], modes: {
    Default: { abilities: [{ name: 'Attack', anim: 'Attack' }] },
    S1: { abilities: [{ name: 'Attack', anim: 'Attack' }] },
    S2: { abilities: [{ name: 'Attack' }] } } } },
  skills: { skchr_excu_1: { anims: [], modes: [1] }, skchr_excu_2: { anims: [], modes: [2] } },
};
const right = { begin: 'Skill_Right_Begin', loop: 'Skill_Right_Loop', end: 'Skill_Right_End', idle: null };
const nameRuled = () => ({ chars: { char_279_excu: { spine: { front: {
  animations: { Attack: 1.633, Idle: 2, Skill_Right_Begin: 0.667, Skill_Right_Loop: 2, Skill_Right_End: 0.167 },
  anims: { attack: { begin: null, loop: 'Attack', end: null }, skill: { ...right, index: 1 },
    skills: { 0: { ...right, index: 0 }, 1: { ...right, index: 1 } } } } } } } });

test('送葬人 S1 gets his attack clip back; S2 keeps its own; a second pass changes nothing', () => {
  const a = nameRuled();
  const r = fixSkillClips(a, chess, bindings);
  assert.equal(r.length, 1);
  const sk = a.chars.char_279_excu.spine.front.anims.skills;
  assert.equal(sk[0].loop, 'Attack');
  assert.equal(sk[0].via, 'attack');
  assert.equal(sk[1].loop, 'Skill_Right_Loop');
  assert.equal(fixSkillClips(a, chess, bindings).length, 0);
});

test('fixManifestFile corrects the file in place with its hash; nothing without the bindings', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skc-'));
  fs.mkdirSync(path.join(root, 'data'));
  const body = nameRuled();
  fs.writeFileSync(path.join(root, 'data', 'assets.json'), JSON.stringify({ version: 1, hash: contentHash(body), generator: 'x', stats: {}, ...body }));
  fs.writeFileSync(path.join(root, 'data', 'chess.json'), JSON.stringify(chess));
  assert.equal(await fixManifestFile(root), 0, 'no bindings yet');
  fs.mkdirSync(path.join(root, 'public', 'assets', 'ofx'), { recursive: true });
  fs.writeFileSync(path.join(root, 'public', 'assets', 'ofx', '_bindings.json'), JSON.stringify(bindings));
  assert.equal(await fixManifestFile(root), 1);
  const m = JSON.parse(fs.readFileSync(path.join(root, 'data', 'assets.json'), 'utf8'));
  assert.equal(m.chars.char_279_excu.spine.front.anims.skills[0].loop, 'Attack');
  const { version, hash, generator, stats, ...rest } = m;
  assert.equal(hash, contentHash(rest));
  assert.equal(await fixManifestFile(root), 0);
});

// [CUSTOM 2026-12-23] (owner: "What did you do for executor? I still his s1 using wrong attack") his outfit (boc#1, in
// data/local-assets.json chars[id].skins) kept S1 on Skill_Right_*: the outfits are corrected the same way
test('an outfit model is corrected as the character; fixManifestFile also fixes data/local-assets.json', async () => {
  const skinned = () => ({ chars: { char_279_excu: { skins: { 'char_279_excu@boc#1': { spine: nameRuled().chars.char_279_excu.spine } } } } });
  const a = skinned();
  assert.equal(fixSkillClips(a, chess, bindings).length, 1);
  assert.equal(a.chars.char_279_excu.skins['char_279_excu@boc#1'].spine.front.anims.skills[0].loop, 'Attack');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skc-'));
  fs.mkdirSync(path.join(root, 'public', 'assets', 'ofx'), { recursive: true });
  fs.mkdirSync(path.join(root, 'data'));
  fs.writeFileSync(path.join(root, 'data', 'chess.json'), JSON.stringify(chess));
  fs.writeFileSync(path.join(root, 'public', 'assets', 'ofx', '_bindings.json'), JSON.stringify(bindings));
  fs.writeFileSync(path.join(root, 'data', 'local-assets.json'), JSON.stringify({ version: 1, source: 'x', count: 1, groups: {}, ...skinned() }));
  assert.equal(await fixManifestFile(root), 1, 'no data/assets.json: the outfits alone');
  const l = JSON.parse(fs.readFileSync(path.join(root, 'data', 'local-assets.json'), 'utf8'));
  assert.equal(l.chars.char_279_excu.skins['char_279_excu@boc#1'].spine.front.anims.skills[0].via, 'attack');
  assert.equal(l.hash, undefined);
  assert.equal(await fixManifestFile(root), 0);
});

test('fetch-assets and setup both apply it', () => {
  const fa = fs.readFileSync(new URL('../tools/fetch-assets.mjs', import.meta.url), 'utf8');
  assert.match(fa, /fixSkillClips\(body,/);
  const su = fs.readFileSync(new URL('../tools/setup.mjs', import.meta.url), 'utf8');
  assert.match(su, /fixManifestFile\(ROOT\)/);
});
