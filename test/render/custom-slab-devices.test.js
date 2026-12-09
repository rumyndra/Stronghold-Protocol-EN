// [CUSTOM] (user report 2026-10-13) a 远程位 platform is drawn in a bucket of its own, so the official-scene board
// (which skips the board / decal buckets) still shows it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBoard, AREAS } from '../../public/js/render/board3d/layout.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const raw = JSON.parse(readFileSync(path.join(ROOT, 'data/stages.json'), 'utf8'));
const stages = Array.isArray(raw) ? raw : raw.stages ? Object.values(raw.stages) : Object.values(raw);
const st = stages.find((s) => (s.devices || []).some((d) => d.role === 'platform'));

// (0.3.3 merge: upstream's #569 fix — the device slabs repeat in buckets.raised, which an official scene still draws)
test('an active platform goes into the raised bucket an official scene still draws', () => {
  assert.ok(st, 'a stage with a platform device');
  const off = { ...st, devices: st.devices.map((d) => ({ ...d, active: false })) };
  const on = { ...st, devices: st.devices.map((d, i) => ({ ...d, active: d.role === 'platform' && i === st.devices.findIndex((x) => x.role === 'platform') })) };
  const a = buildBoard(off, { area: AREAS?.all });
  const b = buildBoard(on, { area: AREAS?.all });
  assert.ok(b.buckets.raised.index.length > a.buckets.raised.index.length, 'the platform is in the raised bucket');
});
