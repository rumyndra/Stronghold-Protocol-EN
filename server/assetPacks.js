// server/assetPacks.js — [CUSTOM 2026-11-28] (owner: "update the extractor to include all relevant outfits to our project …
// I want to come back and see all skins implemented") art delivered as archives: thousands of extracted files (the
// operators' outfits: illustrations, battle models, animated illustrations, their effects) arrive as a few plain tar
// files in <install>/asset-packs/ and the server unpacks them before it starts — the same moment server/update.js
// finishes an update (server/http/boot.js runMain; `node tools/asset-packs.mjs unpack` does it by hand).
//
//   * only regular files under public/assets/local/ and public/assets/ofx/ are written (any other entry — a link, a
//     device, a path outside those folders, `..`, an absolute path — is skipped and named in the log);
//   * a file is written whole (temp name, then renamed), so a stopped unpack never leaves half a file under its name;
//   * a pack that was read to its end is deleted; a damaged one (a bad header checksum, a cut-off file) is left where it
//     is and reported — the files before the damage are kept, the next start tries it again.
// Node builtins only (like server/update.js): it must run whatever else the install holds.

import fs from 'node:fs';
import path from 'node:path';

export const PACK_DIR = 'asset-packs';
/** The folders a pack may write into (relative to the install, '/'-separated, with the trailing slash). */
export const PACK_ROOTS = Object.freeze(['public/assets/local/', 'public/assets/ofx/']);
const BLOCK = 512;

/** Why a pack entry's path is not written, or null. */
export function packPathProblem(rel) {
  if (typeof rel !== 'string' || !rel) return 'no path';
  if (rel.includes('\\') || rel.includes('\0')) return 'bad character';
  if (rel.startsWith('/') || /^[A-Za-z]:/.test(rel)) return 'absolute path';
  const parts = rel.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..')) return 'bad segment';
  if (!PACK_ROOTS.some((r) => rel.startsWith(r) && rel.length > r.length)) return 'outside the art folders';
  return null;
}

const text = (buf, from, len) => { const s = buf.subarray(from, from + len); const z = s.indexOf(0); return s.subarray(0, z < 0 ? len : z).toString('utf8'); };
const octal = (buf, from, len) => { const s = text(buf, from, len).trim(); return s ? parseInt(s, 8) : 0; };

/** The checksum of a 512-byte tar header (its own field counted as spaces). */
function headerSum(buf, at) {
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : buf[at + i];
  return sum;
}

/**
 * The entries of a ustar archive held in memory: { path, type ('file' | 'dir' | 'other'), data? }. Throws on a damaged
 * archive (after yielding the entries before the damage).
 * @param {Buffer} buf
 */
export function* tarEntries(buf) {
  let at = 0, longName = null;
  while (at + BLOCK <= buf.length) {
    // (the end of an archive: zero blocks)
    let zero = true;
    for (let i = 0; i < BLOCK; i++) if (buf[at + i] !== 0) { zero = false; break; }
    if (zero) return;
    if (octal(buf, at + 148, 8) !== headerSum(buf, at)) throw new Error(`bad header checksum at byte ${at}`);
    const size = octal(buf, at + 124, 12);
    const flag = String.fromCharCode(buf[at + 156] || 48);
    const prefix = text(buf, at + 345, 155), name = text(buf, at, 100);
    const data = at + BLOCK;
    if (!(size >= 0) || data + size > buf.length) throw new Error(`cut off inside ${name || 'an entry'}`);
    const next = data + Math.ceil(size / BLOCK) * BLOCK;
    if (flag === 'L') { longName = text(buf, data, size); at = next; continue; } // (GNU long name: the next entry's path)
    const p = longName ?? (prefix ? `${prefix}/${name}` : name);
    longName = null;
    if (flag === '0' || flag === '7') yield { path: p, type: 'file', data: buf.subarray(data, data + size) };
    else if (flag === '5') yield { path: p.replace(/\/+$/, ''), type: 'dir' };
    else yield { path: p, type: 'other' };
    at = next;
  }
  throw new Error('no end marker');
}

/**
 * A ustar archive of `files` ([{ path, data }], paths '/'-separated; a path over 100 bytes is split into the header's
 * prefix and name at a '/'). Throws for a path the format cannot hold.
 * @param {{ path: string, data: Buffer }[]} files @returns {Buffer}
 */
export function makeTar(files) {
  const out = [];
  for (const f of files) {
    const h = Buffer.alloc(BLOCK);
    let name = f.path, prefix = '';
    if (Buffer.byteLength(name) > 100) {
      let cut = -1;
      for (let i = name.indexOf('/'); i >= 0; i = name.indexOf('/', i + 1)) {
        if (Buffer.byteLength(name.slice(0, i)) <= 155 && Buffer.byteLength(name.slice(i + 1)) <= 100) cut = i;
      }
      if (cut < 0) throw new Error(`path too long for a tar header: ${f.path}`);
      prefix = name.slice(0, cut); name = name.slice(cut + 1);
    }
    h.write(name, 0, 100, 'utf8');
    h.write('0000644\0', 100, 8, 'ascii'); h.write('0000000\0', 108, 8, 'ascii'); h.write('0000000\0', 116, 8, 'ascii');
    h.write(f.data.length.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
    h.write('00000000000\0', 136, 12, 'ascii');
    h.write('0', 156, 1, 'ascii');
    h.write('ustar\0', 257, 6, 'ascii'); h.write('00', 263, 2, 'ascii');
    h.write(prefix, 345, 155, 'utf8');
    h.write(headerSum(h, 0).toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
    out.push(h, f.data);
    const pad = (BLOCK - (f.data.length % BLOCK)) % BLOCK;
    if (pad) out.push(Buffer.alloc(pad));
  }
  out.push(Buffer.alloc(BLOCK * 2));
  return Buffer.concat(out);
}

/**
 * Unpack every <root>/asset-packs/*.tar (in name order). → { packs, files, bytes, skipped: [paths], failed: [{ pack,
 * error }] }; never throws.
 * @param {string} root the install @param {{ log?: { log: Function, error: Function } }} [o]
 */
export function unpackAssetPacks(root, { log = console } = {}) {
  const res = { packs: 0, files: 0, bytes: 0, skipped: [], failed: [] };
  const dir = path.join(root, PACK_DIR);
  let names = [];
  try { names = fs.readdirSync(dir).filter((n) => n.toLowerCase().endsWith('.tar')).sort(); } catch { return res; }
  if (!names.length) return res;
  log.log(`[assets] unpacking ${names.length} art pack(s) from ${PACK_DIR}/ …`);
  const made = new Set();
  for (const name of names) {
    const file = path.join(dir, name);
    let n = 0;
    try {
      const st = fs.lstatSync(file);
      if (!st.isFile()) continue;
      for (const e of tarEntries(fs.readFileSync(file))) {
        if (e.type === 'dir') continue;
        const problem = e.type !== 'file' ? 'not a regular file' : packPathProblem(e.path);
        if (problem) { res.skipped.push(`${name}: ${e.path} (${problem})`); continue; }
        const dst = path.join(root, ...e.path.split('/'));
        const folder = path.dirname(dst);
        if (!made.has(folder)) { fs.mkdirSync(folder, { recursive: true }); made.add(folder); }
        // (never through a link somebody put in the art folders)
        let link = false;
        try { link = fs.lstatSync(dst).isSymbolicLink(); } catch { /* new file */ }
        if (link) { res.skipped.push(`${name}: ${e.path} (a link is in its place)`); continue; }
        const tmp = `${dst}.unpack-tmp`;
        fs.writeFileSync(tmp, e.data);
        fs.renameSync(tmp, dst);
        n++; res.bytes += e.data.length;
      }
      res.files += n; res.packs++;
      fs.rmSync(file, { force: true });
    } catch (err) {
      res.files += n;
      res.failed.push({ pack: name, error: String(err && err.message || err) });
      log.error(`[assets] ${PACK_DIR}/${name}: ${err && err.message || err} — left in place (${n} file(s) of it written)`);
    }
  }
  if (res.skipped.length) log.error(`[assets] ${res.skipped.length} pack entr${res.skipped.length === 1 ? 'y' : 'ies'} not written: ${res.skipped.slice(0, 5).join('; ')}${res.skipped.length > 5 ? ' …' : ''}`);
  log.log(`[assets] ${res.files} file(s), ${(res.bytes / 1e6).toFixed(1)} MB from ${res.packs} pack(s)`);
  try { if (!fs.readdirSync(dir).length) fs.rmdirSync(dir); } catch { /* kept */ }
  return res;
}
