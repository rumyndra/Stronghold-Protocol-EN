#!/usr/bin/env node
// tools/asset-packs.mjs — [CUSTOM 2026-11-28] art packs (server/assetPacks.js): plain tar files of extracted art that the
// server unpacks into public/assets/ before it starts.
//
//   node tools/asset-packs.mjs unpack [--root <install>]
//       unpack <install>/asset-packs/*.tar now (what `npm start` does first)
//   node tools/asset-packs.mjs pack --from <dir> --out <dir> [--name skins] [--max-mb 24] [--list <file>] <path>…
//       pack the files under <dir>/<path> (folders or files, e.g. public/assets/local/char/skin) into
//       <out>/<name>-NN.tar, each at most --max-mb; --list: only the files named in <file> (one path a line)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTar, packPathProblem, unpackAssetPacks, PACK_DIR } from '../server/assetPacks.js';

const args = process.argv.slice(2);
const cmd = args.shift();
const opt = (name, def = null) => { const i = args.indexOf(name); if (i < 0) return def; const v = args[i + 1]; args.splice(i, 2); return v; };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walk(base, rel, out) {
  const abs = path.join(base, rel);
  const st = fs.lstatSync(abs);
  if (st.isFile()) out.push(rel.split(path.sep).join('/'));
  else if (st.isDirectory()) for (const n of fs.readdirSync(abs).sort()) walk(base, path.join(rel, n), out);
}

if (cmd === 'unpack') {
  const res = unpackAssetPacks(path.resolve(opt('--root', ROOT)));
  if (!res.packs && !res.failed.length) console.log(`no packs in ${PACK_DIR}/`);
  process.exitCode = res.failed.length ? 1 : 0;
} else if (cmd === 'pack') {
  const from = path.resolve(opt('--from', ROOT)), out = path.resolve(opt('--out', path.join(ROOT, PACK_DIR)));
  const name = opt('--name', 'art'), max = Number(opt('--max-mb', '24')) * 1024 * 1024;
  const listFile = opt('--list');
  let files = [];
  if (listFile) files = fs.readFileSync(listFile, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const p of args) walk(from, p, files);
  files = [...new Set(files)].sort();
  const bad = files.filter((f) => packPathProblem(f));
  if (bad.length) { console.error(`not packable (${packPathProblem(bad[0])}): ${bad.slice(0, 5).join(', ')}`); process.exit(1); }
  fs.mkdirSync(out, { recursive: true });
  let cur = [], size = 0, n = 0, total = 0;
  const flush = () => {
    if (!cur.length) return;
    n++;
    const file = path.join(out, `${name}-${String(n).padStart(3, '0')}.tar`);
    fs.writeFileSync(file, makeTar(cur));
    total += cur.length;
    cur = []; size = 0;
  };
  for (const rel of files) {
    const data = fs.readFileSync(path.join(from, ...rel.split('/')));
    const need = 512 + Math.ceil(data.length / 512) * 512;
    if (need + 1024 > max) { console.error(`${rel} alone is larger than --max-mb`); process.exit(1); }
    if (size + need + 1024 > max) flush();
    cur.push({ path: rel, data }); size += need;
  }
  flush();
  console.log(`${total} files in ${n} pack(s) → ${out}`);
} else {
  console.error('usage: node tools/asset-packs.mjs unpack [--root <install>] | pack --from <dir> --out <dir> [--name n] [--max-mb 24] [--list file] <path>…');
  process.exit(2);
}
