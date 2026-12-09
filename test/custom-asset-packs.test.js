// [CUSTOM 2026-11-28] art packs (server/assetPacks.js): the tar files the operators' outfits arrive in, unpacked before
// the server starts.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { makeTar, tarEntries, packPathProblem, unpackAssetPacks, PACK_DIR } from '../server/assetPacks.js';

const quiet = { log() {}, error() {} };
const tmpRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sp-packs-'));

test('a pack round-trips: short and long paths, empty and block-sized files', () => {
  const long = 'public/assets/local/dyn/illust/char_249_mlyss_ambienceSynesthesia_6/dyn_illust_char_249_mlyss_ambienceSynesthesia_6.atlas';
  assert.ok(Buffer.byteLength(long) > 100);
  const files = [
    { path: 'public/assets/local/char/skin/a.webp', data: Buffer.from('hello') },
    { path: long, data: Buffer.alloc(1024, 7) },
    { path: 'public/assets/ofx/sk_texas2.json', data: Buffer.alloc(0) },
    { path: 'public/assets/ofx/tex/x.webp', data: Buffer.alloc(513, 1) },
  ];
  const got = [...tarEntries(makeTar(files))];
  assert.deepEqual(got.map((e) => [e.path, e.type, e.data.length]), files.map((f) => [f.path, 'file', f.data.length]));
  assert.ok(got.every((e, i) => e.data.equals(files[i].data)));
});

test('the system tar reads a pack the same way', (t) => {
  let has = true;
  try { execFileSync('tar', ['--version'], { stdio: 'ignore' }); } catch { has = false; }
  if (!has) { t.skip('no tar here'); return; }
  const dir = tmpRoot();
  const long = `public/assets/local/spine/skin/${'x'.repeat(60)}/front/${'y'.repeat(70)}.skel`;
  fs.writeFileSync(path.join(dir, 'p.tar'), makeTar([{ path: long, data: Buffer.from('abc') }, { path: 'public/assets/ofx/a.json', data: Buffer.from('{}') }]));
  const list = execFileSync('tar', ['-tf', path.join(dir, 'p.tar')], { encoding: 'utf8' }).trim().split('\n');
  assert.deepEqual(list, [long, 'public/assets/ofx/a.json']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('only the art folders are written; paths that leave them are skipped', () => {
  for (const ok of ['public/assets/local/a.png', 'public/assets/ofx/tex/a.webp']) assert.equal(packPathProblem(ok), null);
  for (const bad of ['', 'public/assets/local/', 'public/assets/local/../../server/index.js', '/etc/passwd', 'C:/x', 'server/index.js',
    'public/assets/local//a', 'public/assets/local/./a', 'public\\assets\\local\\a', 'data/local-assets.json', 'public/js/main.js']) {
    assert.ok(packPathProblem(bad), bad);
  }
});

test('unpackAssetPacks writes the files, deletes the packs it read and keeps a damaged one', () => {
  const root = tmpRoot();
  fs.mkdirSync(path.join(root, PACK_DIR));
  fs.writeFileSync(path.join(root, PACK_DIR, 'skins-001.tar'), makeTar([
    { path: 'public/assets/local/char/skin/a.webp', data: Buffer.from('A') },
    { path: 'public/assets/local/../../escape.txt', data: Buffer.from('no') },
    { path: 'server/index.js', data: Buffer.from('no') },
  ]));
  fs.writeFileSync(path.join(root, PACK_DIR, 'skins-002.tar'), makeTar([{ path: 'public/assets/ofx/sk_a.json', data: Buffer.from('{"v":1}') }]));
  const whole = makeTar([{ path: 'public/assets/local/char/skin/b.webp', data: Buffer.from('B') }, { path: 'public/assets/local/char/skin/c.webp', data: Buffer.alloc(2000, 3) }]);
  fs.writeFileSync(path.join(root, PACK_DIR, 'skins-003.tar'), whole.subarray(0, 1024 + 700));   // cut inside c.webp
  fs.writeFileSync(path.join(root, PACK_DIR, 'notes.txt'), 'not a pack');
  const res = unpackAssetPacks(root, { log: quiet });
  assert.equal(res.packs, 2);
  assert.equal(res.files, 3);
  assert.equal(res.skipped.length, 2);
  assert.deepEqual(res.failed.map((f) => f.pack), ['skins-003.tar']);
  assert.equal(fs.readFileSync(path.join(root, 'public/assets/local/char/skin/a.webp'), 'utf8'), 'A');
  assert.equal(fs.readFileSync(path.join(root, 'public/assets/local/char/skin/b.webp'), 'utf8'), 'B');
  assert.equal(fs.readFileSync(path.join(root, 'public/assets/ofx/sk_a.json'), 'utf8'), '{"v":1}');
  assert.ok(!fs.existsSync(path.join(root, 'escape.txt')) && !fs.existsSync(path.join(root, '..', 'escape.txt')));
  assert.ok(!fs.existsSync(path.join(root, 'server')));
  assert.ok(!fs.existsSync(path.join(root, 'public/assets/local/char/skin/c.webp')));
  assert.deepEqual(fs.readdirSync(path.join(root, PACK_DIR)).sort(), ['notes.txt', 'skins-003.tar']);
  // nothing to do the next time but the damaged pack
  const again = unpackAssetPacks(root, { log: quiet });
  assert.equal(again.packs, 0);
  assert.equal(again.failed.length, 1);
  fs.rmSync(root, { recursive: true, force: true });
});

test('an install without packs is left alone, and the pack tool packs what the server unpacks', () => {
  const root = tmpRoot();
  assert.deepEqual(unpackAssetPacks(root, { log: quiet }), { packs: 0, files: 0, bytes: 0, skipped: [], failed: [] });
  const src = tmpRoot();
  fs.mkdirSync(path.join(src, 'public/assets/local/char/skin'), { recursive: true });
  for (let i = 0; i < 5; i++) fs.writeFileSync(path.join(src, 'public/assets/local/char/skin', `f${i}.bin`), Buffer.alloc(300 * 1024, i));
  const tool = path.resolve('tools/asset-packs.mjs');
  execFileSync(process.execPath, [tool, 'pack', '--from', src, '--out', path.join(root, PACK_DIR), '--name', 'skins', '--max-mb', '1', 'public/assets/local/char/skin'], { stdio: 'ignore' });
  const packs = fs.readdirSync(path.join(root, PACK_DIR));
  assert.equal(packs.length, 2);
  assert.ok(packs.every((n) => fs.statSync(path.join(root, PACK_DIR, n)).size <= 1024 * 1024));
  const res = unpackAssetPacks(root, { log: quiet });
  assert.equal(res.files, 5);
  assert.ok(!fs.existsSync(path.join(root, PACK_DIR)));
  for (let i = 0; i < 5; i++) assert.ok(fs.readFileSync(path.join(root, 'public/assets/local/char/skin', `f${i}.bin`)).equals(Buffer.alloc(300 * 1024, i)));
  fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(src, { recursive: true, force: true });
});
