#!/usr/bin/env node
// tools/build-terms.mjs — [CUSTOM 2026-11-22] (owner: "for the blue text like Paralysis, i can't actually click on it … i
// think its supposed to bring up a tooltip … that explains what that status effect is") the official glossary of the
// keyword terms the game texts mark with `<$id>…</>` (gamedata_const.json termDescriptionDict: termName + description),
// in zh_CN and in each language with an official client, as data/terms.json — read by ui/termTip.js when a term is tapped.
//
// Only the terms some data/**/*.json text names are kept (the glossary has ~150; the game texts here use fewer).
//
// Usage:  node tools/build-terms.mjs [--offline] [--out <file>]
//   zh_CN:  .cache/gamedata/excel/gamedata_const.json (else Kengxxiao/ArknightsGameData master zh_CN)
//   en / ja / ko / zh-TW:  .cache/gamedata-<lang>/excel/gamedata_const.json (else ArknightsAssets/ArknightsGamedata
//          en / jp / kr / tw — the sources tools/build-i18n.mjs uses)
//   --offline  never download (fail when a table is missing);  --out  default data/terms.json
// Determinism: sorted keys, no timestamps.

import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REL = 'excel/gamedata_const.json';
const SOURCES = Object.freeze({
  zh: { cache: '.cache/gamedata', url: 'https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/' },
  en: { cache: '.cache/gamedata-en', url: 'https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/master/en/gamedata/' },
  ja: { cache: '.cache/gamedata-ja', url: 'https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/master/jp/gamedata/' },
  ko: { cache: '.cache/gamedata-ko', url: 'https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/master/kr/gamedata/' },
  'zh-TW': { cache: '.cache/gamedata-zh-TW', url: 'https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/master/tw/gamedata/' },
});
const TERM = /<\$([A-Za-z0-9_.\-]{1,48})>/g;

function parseArgs(argv) {
  const o = { offline: false, out: join(ROOT, 'data', 'terms.json') };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--offline') o.offline = true;
    else if (argv[i] === '--out' && argv[i + 1]) o.out = resolve(argv[++i]);
    else { console.error('usage: node tools/build-terms.mjs [--offline] [--out <file>]'); process.exit(2); }
  }
  return o;
}

async function table(lang, offline) {
  const s = SOURCES[lang];
  const file = join(ROOT, s.cache, REL);
  if (!existsSync(file)) {
    if (offline) throw new Error(`${lang}: ${file} missing (--offline)`);
    const res = await fetch(s.url + REL);
    if (!res.ok) throw new Error(`${lang}: HTTP ${res.status}`);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, await res.text());
  }
  const j = JSON.parse(await readFile(file, 'utf8'));
  return j?.termDescriptionDict || {};
}

/** Every `<$id>` the data texts name (data/*.json, data/i18n/*.json, data/versions/<slug>/*.json). */
async function usedTerms() {
  const ids = new Set();
  const scan = async (dir) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) await scan(p);
      else if (e.name.endsWith('.json') && e.name !== 'terms.json') for (const m of (await readFile(p, 'utf8')).matchAll(TERM)) ids.add(m[1]);
    }
  };
  await scan(join(ROOT, 'data'));
  return [...ids].sort();
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const langs = Object.keys(SOURCES);
  const dicts = Object.fromEntries(await Promise.all(langs.map(async (l) => [l, await table(l, o.offline)])));
  const ids = await usedTerms();
  const terms = {};
  const missing = [];
  for (const id of ids) {
    const zh = dicts.zh[id];
    if (!zh) { missing.push(id); continue; }
    const rec = { name: zh.termName, desc: zh.description, i18n: {} };
    for (const l of langs.slice(1)) {
      const t = dicts[l][id];
      if (t && (t.termName || t.description)) rec.i18n[l] = { name: t.termName, desc: t.description };
    }
    terms[id] = rec;
  }
  const out = { version: 1, source: 'gamedata_const.json termDescriptionDict (zh_CN: Kengxxiao/ArknightsGameData; en / ja / ko / zh-TW: ArknightsAssets/ArknightsGamedata)', terms };
  await writeFile(o.out, JSON.stringify(out, null, 1) + '\n');
  console.log(`${Object.keys(terms).length} terms → ${o.out}${missing.length ? `; not in the glossary: ${missing.join(', ')}` : ''}`);
}

main().catch((e) => { console.error('build-terms failed:', e.message); process.exit(1); });
