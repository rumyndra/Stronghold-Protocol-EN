// [CUSTOM 2026-11-28] (owner: "for the mostima outfit i'm using shown in the image, the in game model looks the same as
// base outfit mostima, like no change no effect change nothing. is that normal?") the 音律联觉 outfits' battle prefabs are
// found without regard to case: the bundles' container paths are lower case (…_ambiencesynesthesia#6.prefab), the skin
// table spells ambienceSynesthesia#6 — compared case-sensitively all 16 were taken for picture-only outfits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const url = (p) => new URL(`../${p}`, import.meta.url);

test('skins.py looks the battle prefab and a summon\'s prefab up without regard to case', () => {
  const py = readFileSync(url('tools/local-extract/skins.py'), 'utf8');
  assert.match(py, /want = f'\/\{s\["battle"\]\.lower\(\)\}\.prefab'/);
  assert.match(py, /k\.lower\(\)\.endswith\(want\) and '\/battle\/prefabs\/skins\/' in k\.lower\(\)/);
  assert.match(py, /k\.lower\(\)\.endswith\(f'\/\{tskin\.lower\(\)\}\.prefab'\)/);
  assert.doesNotMatch(py, /k\.endswith\(f'\/\{s\["battle"\]\}\.prefab'\)/);
});

test('this install\'s manifest: every outfit has its battle model, 莫斯提马 幻语乐痕 included, with its effect swaps',
  { skip: !existsSync(url('data/local-assets.json')) && 'no local manifest' }, () => {
    const man = JSON.parse(readFileSync(url('data/local-assets.json'), 'utf8'));
    const all = Object.values(man.chars || {}).flatMap((c) => Object.entries(c.skins || {}));
    const bare = all.filter(([, s]) => !s.spine).map(([id]) => id);
    assert.deepEqual(bare, []);
    const m = man.chars.char_213_mostma?.skins?.['char_213_mostma@ambienceSynesthesia#6'];
    if (!m) return;
    assert.match(m.spine.front.skel, /char_213_mostma_ambienceSynesthesia_6\.skel$/);
    assert.equal(m.fx.effects.mostma_attack_01_hit, 'mostma_attack_01_hit_ambienceSynesthesia#6');
    const doc = JSON.parse(readFileSync(url('public/assets/ofx/sk_mostma.json'), 'utf8'));
    assert.ok(doc.prefabs['mostma_attack_01_hit_ambiencesynesthesia#6'] || doc.prefabs['mostma_attack_01_hit_ambienceSynesthesia#6']);
  });
