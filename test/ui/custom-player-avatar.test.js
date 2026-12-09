// [CUSTOM 2026-11-20] the player avatar (头像): the catalog from the local manifest, the protocol check, the server keeps
// it on the seat, and the dynamic avatar's particle helpers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { avatarCatalog, dynAvatarFiles, isAvatarId, AVATAR_TYPES } from '../../public/js/ui/avatarPick.js';
import { curveAt, mmc, mmg, shapeSpawn, ParticleSim } from '../../public/js/render/dynAvatar.js';
import { isAvatarId as protoAvatarId } from '../../shared/protocol.js';

const local = { groups: {
  'ui/avatar': {
    avatar_def_02: { path: '/a/def2.png', type: 'DEFAULT', sort: 5, name: 'B' },
    avatar_dyn_01: { path: '/a/dyn1.png', type: 'DYNAMIC', sort: 0, name: 'Organization', dyn: 'assets_avatar_dyn_01' },
    bogus: { path: '/x.png' },
  },
  'ui/dynavatar': {
    'assets_avatar_dyn_01.json': { path: '/d/1.json', kind: 'TextAsset' }, 'assets_avatar_dyn_01.atlas': { path: '/d/1.atlas', kind: 'TextAsset' },
    'assets_avatar_dyn_01.fx.json': { path: '/d/1.fx.json', kind: 'Effect' }, light_02: { path: '/d/light_02.png', kind: 'Texture2D' },
  },
} };

test('the catalog keeps the official order and only avatar ids; a dynamic one finds its files', () => {
  const list = avatarCatalog(local);
  assert.deepEqual(list.map((a) => a.id), ['avatar_dyn_01', 'avatar_def_02']);
  assert.equal(list[0].dyn, 'assets_avatar_dyn_01');
  const f = dynAvatarFiles(local, 'assets_avatar_dyn_01');
  assert.equal(f.skel, '/d/1.json');
  assert.equal(f.textures.light_02, '/d/light_02.png');
  assert.equal(dynAvatarFiles(local, 'assets_avatar_dyn_02'), null);
  assert.deepEqual(avatarCatalog(null), []);
  assert.deepEqual(AVATAR_TYPES.map((g) => g.type), ['DYNAMIC', 'SPECIAL', 'ACTIVITY', 'DEFAULT']);
});

test('avatar ids: the client and the protocol agree', () => {
  for (const v of ['avatar_def_01', 'avatar_activity_RL1_1', 'avatar_special_MissC']) { assert.ok(isAvatarId(v)); assert.ok(protoAvatarId(v)); }
  for (const v of ['', 'char_002_amiya', 'avatar_<x>', 42]) { assert.ok(!isAvatarId(v)); assert.ok(!protoAvatarId(v)); }
});

test('the server keeps room.avatar on the session and the seat and publishes it', () => {
  const lobby = readFileSync(new URL('../../server/lobby.js', import.meta.url), 'utf8');
  assert.match(lobby, /case 'room\.avatar': return this\.avatar\(session, msg\);/);
  assert.match(lobby, /\.\.\.\(!s\.isBot && s\.avatar \? \{ avatar: s\.avatar \} : \{\}\)/);
  assert.match(lobby, /avatar: session\.avatar \|\| null,/);
});

test('particle helpers: curves, ranges, gradients, shapes', () => {
  assert.equal(curveAt([[0, 0, 0, 1], [1, 1, 1, 0]], 0.5), 0.5);
  assert.equal(mmc(3, 0.4, 0.9), 3);
  assert.equal(mmc({ min: 2, max: 4 }, 0, 0.5), 3);
  assert.equal(mmc({ scalar: 2, curve: [[0, 0, 0, 1], [1, 1, 1, 0]] }, 1, 0), 2);
  assert.deepEqual(mmg({ gradient: { mode: 'blend', color: [[0, 0, 0, 0], [1, 1, 1, 1]], alpha: [[0, 1], [1, 0]] } }, 0.5, 0), [0.5, 0.5, 0.5, 0.5]);
  let r = 0; const R = () => ((r = (r + 0.37) % 1));
  const edge = shapeSpawn({ typeName: 'singleSidedEdge', radius: { value: 2 }, m_Scale: [1, 1, 1] }, R);
  assert.equal(edge.p[1], 0); assert.ok(Math.abs(edge.p[0]) <= 2); assert.deepEqual(edge.d, [0, 1, 0]);
});

test('a looping system emits at its rate, bursts once per loop and lets particles die', () => {
  const sim = new ParticleSim({ ps: { lengthInSec: 1, looping: true, simulationSpeed: 1, randomSeed: 7,
    InitialModule: { startLifetime: 0.5, startSpeed: 0, startSize: 1, maxNumParticles: 100 },
    ShapeModule: { typeName: 'box', m_Scale: [1, 1, 1] }, EmissionModule: { rateOverTime: 10, bursts: [{ time: 0.2, count: 5, cycles: 1 }] } } });
  for (let i = 0; i < 30; i++) sim.step(1 / 60); // 0.5 s
  const n = sim.particles.length;
  assert.ok(n >= 9 && n <= 11, `rate 10/s + one burst of 5 in 0.5 s (lifetime 0.5): ${n}`);
  for (let i = 0; i < 120; i++) sim.step(1 / 60);
  assert.ok(sim.particles.length < 15);
});
