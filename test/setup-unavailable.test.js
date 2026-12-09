// test/setup-unavailable.test.js — (user report 2026-10-30) a start does not re-run the art download for files the last
// download found in no source (tools/setup.mjs knownUnavailable / recordUnavailable).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { knownUnavailable, recordUnavailable, UNAVAILABLE_RETRY_DAYS } from '../tools/setup.mjs';

test('known misses skip the download; a new miss, another manifest or an old record retries', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-unavail-'));
  const file = path.join(dir, 'assets-unavailable.json');
  const now = 1_800_000_000_000;
  const a = { ok: false, present: true, hash: 'h1', list: ['/assets/a.png', '/assets/b.png'] };
  assert.equal(knownUnavailable(a, now, file), false, 'no record: download');
  recordUnavailable(a, now, file);
  assert.equal(knownUnavailable(a, now + 1000, file), true, 'the same misses: skipped');
  assert.equal(knownUnavailable({ ...a, list: ['/assets/a.png'] }, now, file), true, 'fewer: skipped');
  assert.equal(knownUnavailable({ ...a, list: [...a.list, '/assets/c.png'] }, now, file), false, 'a new miss: download');
  assert.equal(knownUnavailable({ ...a, hash: 'h2' }, now, file), false, 'another manifest: download');
  assert.equal(knownUnavailable(a, now + UNAVAILABLE_RETRY_DAYS * 86400000 + 1, file), false, 'an old record: retried');
  assert.equal(knownUnavailable({ ...a, present: false }, now, file), false, 'no public/assets: download');
  fs.rmSync(dir, { recursive: true, force: true });
});
