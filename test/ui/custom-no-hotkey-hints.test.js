// [CUSTOM 2026-11-26] (owner: "remove all hotkey indicators on screen not needed") no on-screen keyboard hints in the game
// UI on any device: the LEVEL card's D, 冻结 / 刷新's F / R, the ready button's Space and the unit underframe's
// 撤退[Q] / 出售[X] are gone. The keys still work (game.js shortcutFor) and are still listed and rebound in 设置 → 快捷键
// (ui/settings.js, the one place a <kbd> is still drawn); hover titles and aria-keyshortcuts keep naming them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
const files = [];
(function visit(rel) {
  for (const e of readdirSync(path.join(ROOT, rel), { withFileTypes: true })) {
    const r = `${rel}/${e.name}`;
    if (e.isDirectory()) { if (e.name !== 'vendor') visit(r); } else if (r.endsWith('.js')) files.push(r);
  }
})('public/js');

test('no game screen draws a <kbd> key hint (only 设置 → 快捷键 lists the keys)', () => {
  assert.ok(files.length > 50);
  const withKbd = files.filter((f) => /<kbd\b/.test(read(f)));
  assert.deepEqual(withKbd, ['public/js/ui/settings.js']);
});

test('the shop, the ready button and the underframe show no key letters', () => {
  const bar = read('public/js/ui/shopBar.js'), hud = read('public/js/ui/hud.js'), uf = read('public/js/ui/underframe.js');
  assert.doesNotMatch(bar, /lvcard__key|<kbd/);
  assert.doesNotMatch(hud, /prepready__key|readybtn__key|<kbd/);
  assert.doesNotMatch(uf, /\[\{key\}\]/);
  assert.match(uf, /<span class="uframe__label">\$\{t\('撤退'\)\}<\/span>/);
  assert.match(uf, /<span class="uframe__label">\$\{t\('出售'\)\}<\/span>/);
  // the keys are still named off screen: titles / aria-keyshortcuts, from the player's own map
  assert.match(bar, /t\('刷新商店 · \{key\}', \{ key: hk\.refresh \}\)/);
  assert.match(hud, /aria-keyshortcuts=\$\{hotkeyLabelOf\('ready'\)\}/);
  assert.match(uf, /aria-keyshortcuts=\$\{keys\.sell\}/);
  // and they still act: game.js looks every key up in the player's map
  assert.match(read('public/js/screens/game.js'), /shortcutFor\(e, settingsStore\.get\(\)\.keys\)/);
});

test('the bracketed key labels left the language packs', () => {
  for (const lang of ['en', 'ja', 'ko', 'zh-TW']) {
    const pack = JSON.parse(read(`public/i18n/${lang}.json`));
    assert.equal(pack['撤退[{key}]'], undefined, lang);
    assert.equal(pack['出售[{key}]'], undefined, lang);
    assert.ok(pack['撤退'] && pack['出售'], `${lang}: the plain labels stay`);
  }
});
