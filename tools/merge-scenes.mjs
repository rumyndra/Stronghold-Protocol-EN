#!/usr/bin/env node
// tools/merge-scenes.mjs — [CUSTOM] copy the battlefield scene entries (groups `scene/…`) of another
// data/local-assets.json — e.g. the one in the official 0.2.5 release zip — into this install's data/local-assets.json,
// leaving every other entry of this install as it is. The scene files themselves (public/assets/local/scene/) are
// copied by hand from the same zip.
// Usage: node tools/merge-scenes.mjs <path to the 0.2.5 data/local-assets.json>
import { readFileSync, writeFileSync, existsSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const src = process.argv[2];
if (!src || !existsSync(src)) {
  console.error('usage: node tools/merge-scenes.mjs <path to the 0.2.5 data/local-assets.json>');
  process.exit(1);
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dst = path.join(root, 'data', 'local-assets.json');
const from = JSON.parse(readFileSync(src, 'utf8'));
const scenes = Object.entries(from.groups || {}).filter(([g]) => g.startsWith('scene/'));
if (!scenes.length) { console.error(`no scene entries in ${src}`); process.exit(1); }
let to;
if (existsSync(dst)) {
  copyFileSync(dst, dst + '.bak');
  to = JSON.parse(readFileSync(dst, 'utf8'));
} else {
  // no local art yet: the source's header fields, its scene groups only
  to = { ...from, groups: {} };
}
to.groups = to.groups || {};
for (const [g, files] of scenes) to.groups[g] = files;
writeFileSync(dst, JSON.stringify(to));
const stages = scenes.filter(([g]) => g !== 'scene/tex').map(([g]) => g.slice(6));
console.log(`merged ${scenes.length} scene groups into ${dst}${existsSync(dst + '.bak') ? ' (old file kept as local-assets.json.bak)' : ''}`);
console.log(`battlefields with a scene: ${stages.join(', ')}`);
