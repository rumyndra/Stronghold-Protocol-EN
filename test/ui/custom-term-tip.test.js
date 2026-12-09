// [CUSTOM 2026-11-22] (owner: tapping a blue keyword like Paralysis did nothing) a term (`<$id>`) opens the game's glossary
// card: data/terms.json (tools/build-terms.mjs, gamedata_const termDescriptionDict) in the language shown
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { parseRichText } from '../../public/js/ui/richText.js';
import { termEntry } from '../../public/js/ui/termTip.js';

const TERMS = new URL('../../data/terms.json', import.meta.url);

test('a term segment carries its glossary id', () => {
  const segs = parseRichText('使目标获得1层<$ba.palsy>麻痹</>，<@ba.vup>3%</>');
  assert.deepEqual(segs.filter((s) => s.term).map((s) => [s.text, s.termId]), [['麻痹', 'ba.palsy']]);
  assert.equal(segs.find((s) => s.text === '3%').termId, undefined);
});

test('termEntry: the language\'s official text, else zh_CN; unknown ids none', () => {
  const terms = { 'ba.palsy': { name: '麻痹', desc: '每层…', i18n: { en: { name: 'Paralysis', desc: 'Each stack…' } } } };
  assert.deepEqual(termEntry('ba.palsy', 'en', terms), { name: 'Paralysis', desc: 'Each stack…' });
  assert.deepEqual(termEntry('ba.palsy', 'ko', terms), { name: '麻痹', desc: '每层…' });
  assert.deepEqual(termEntry('ba.palsy', 'zh', terms), { name: '麻痹', desc: '每层…' });
  assert.equal(termEntry('ba.none', 'en', terms), null);
});

test('data/terms.json covers every term the data texts name', { skip: !existsSync(TERMS) }, () => {
  const t = JSON.parse(readFileSync(TERMS, 'utf8')).terms;
  assert.equal(t['ba.palsy'].i18n.en.name, 'Paralysis');
  const chess = readFileSync(new URL('../../data/chess.json', import.meta.url), 'utf8');
  for (const m of chess.matchAll(/<\$([A-Za-z0-9_.\-]+)>/g)) assert.ok(t[m[1]], m[1]);
});
