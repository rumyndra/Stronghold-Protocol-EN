#!/usr/bin/env node
// tools/bot-ratings.mjs — fit the bots' learned operator table (server/match/botRatings.js) from botbench records.
//
// [CUSTOM 2026-12-04] (owner: "I think we train our own"; "competent bots, varied playstyles") The play styles
// (server/match/botStyles.js) value an operator by what it did in bot matches instead of by its tier alone:
//   UNIT_VALUES   a ridge regression of a seat's leak share in a round (rounds 5–13) on who stood on its board — one
//                 coefficient per chess id, shrunk towards its tier's mean (normal and elite apart) — next to the
//                 round, each active bond and its layers, and the equipped items. Points: a tier-1 operator = 10
//                 (bot.js TIER_POWER's scale), −SCALE per unit of leak share.
//   TIER_VALUES   the tier means of the same fit ('3' normal, '3e' elite): an operator with too few battles.
//   BOND_FX       bond id → [points for being active, points per layer] of the same fit.
//   BOSS_VALUES   chess id → the damage it dealt to the leader in the Final Assault (thousands / 10), shrunk towards
//                 its tier's mean (BOSS_TIER_VALUES).
//
// Usage:
//   node tools/botbench.mjs --configs coop4:ABYSS --seeds 100 --seed 3001 --bot adaptive --dials '{"taste":12}' --json a.json
//   node tools/bot-ratings.mjs --out server/match/botRatings.js a.json [b.json …] [--boss c.json …]
//     --lambda N   ridge penalty of an operator's deviation from its tier (default 40)
//     --scale N    points per unit of leak share (default 250)
//     --boss F…    more records for the boss table only (e.g. the evaluation runs)
// The records need botbench's per-board unit stats (`us`) — every botbench --json run has them. Exploration runs
// (`--dials '{"taste":12}'`: a large random taste per operator and seat) put operators on boards the bots would not
// pick, which is what makes their coefficients comparable; fit on other seeds than the ones you evaluate on.
import fs from 'node:fs';
import { getData } from '../server/data.js';
import { GameData } from '../server/match/gamedata.js';

const argv = process.argv.slice(2);
const opt = { lambda: 40, scale: 250, out: null };
const files = [];
const bossFiles = [];
for (let i = 0, boss = false; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--out') opt.out = argv[++i];
  else if (a === '--lambda') opt.lambda = Number(argv[++i]);
  else if (a === '--scale') opt.scale = Number(argv[++i]);
  else if (a === '--boss') boss = true;
  else (boss ? bossFiles : files).push(a);
}
if (!opt.out || !files.length) {
  console.error('usage: node tools/bot-ratings.mjs --out server/match/botRatings.js run.json [run.json …] [--boss run.json …]');
  process.exit(2);
}

const data = getData({ log: { warn() {}, info() {} } });
const gd = new GameData(data, 'coop');
const chess = new Map();
for (const x of Object.values(data.chess.chess || data.chess)) { const c = gd.chess(x.chessId || x.id); if (c) chess.set(c.chessId, c); }
const ids = [...chess.keys()].sort();
const ix = new Map(ids.map((k, i) => [k, i]));
const groupOf = (c) => `${Math.max(1, Math.min(6, c.tier || 1))}${c.isGolden ? 'e' : ''}`;
const GROUPS = [1, 2, 3, 4, 5, 6].flatMap((t) => [`${t}`, `${t}e`]);
const ROUNDS = [5, 6, 7, 8, 9, 10, 11, 12, 13];
const BOSS_ROUND = 14;
const LAYER_CLAMP = 300;

const load = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const rows = [];
const bossUnits = new Map();
const bossGroups = new Map();
let matches = 0;
let bossBoards = 0;
function readBoss(recs) {
  for (const x of recs) {
    const rd = x.rounds[x.rounds.length - 1];
    if (!rd || rd.round !== BOSS_ROUND) continue;
    for (const p of Object.values(rd.players)) {
      const us = (p.us || []).filter((u) => chess.has(u[0]));
      if (us.length < 5) continue;
      bossBoards++;
      for (const u of us) {
        const k = u[1] / 1e3;
        if (!bossUnits.has(u[0])) bossUnits.set(u[0], []);
        bossUnits.get(u[0]).push(k);
        const g = groupOf(chess.get(u[0]));
        if (!bossGroups.has(g)) bossGroups.set(g, []);
        bossGroups.get(g).push(k);
      }
    }
  }
}
for (const f of files) {
  const recs = load(f);
  matches += recs.length;
  for (const x of recs) {
    for (const rd of x.rounds) {
      if (!ROUNDS.includes(rd.round)) continue;
      for (const p of Object.values(rd.players)) {
        if (!p.us || !p.total) continue;
        const us = p.us.filter((u) => chess.has(u[0]));
        if (us.length < 6) continue;
        const bonds = {};
        for (const [b, l, active] of p.blayers || []) if (active) bonds[b] = l;
        rows.push({ round: rd.round, y: Math.min(p.leaks, p.total) / p.total, us, bonds, items: p.items || 0 });
      }
    }
  }
  readBoss(recs);
}
for (const f of bossFiles) readBoss(load(f));
if (rows.length < 200) { console.error(`only ${rows.length} boards: not enough to fit`); process.exit(1); }

// design: operator counts (penalised) | tier-group counts | items | round | bond active, bond layers / 10 (lightly penalised)
const BONDS = [...new Set(rows.flatMap((r) => Object.keys(r.bonds)))].sort();
const bx = new Map(BONDS.map((b, i) => [b, i]));
const nU = ids.length, nG = GROUPS.length, nR = ROUNDS.length, nB = BONDS.length;
const oG = nU, oI = oG + nG, oR = oI + 1, oBA = oR + nR, oBL = oBA + nB, K = oBL + nB;
const A = Array.from({ length: K }, () => new Float64Array(K));
const rhs = new Float64Array(K);
const appear = new Float64Array(nU);
for (const r of rows) {
  const f = new Map();
  const add = (j, v) => f.set(j, (f.get(j) || 0) + v);
  for (const u of r.us) { add(ix.get(u[0]), 1); add(oG + GROUPS.indexOf(groupOf(chess.get(u[0]))), 1); appear[ix.get(u[0])]++; }
  add(oI, r.items);
  add(oR + ROUNDS.indexOf(r.round), 1);
  for (const [b, l] of Object.entries(r.bonds)) { add(oBA + bx.get(b), 1); add(oBL + bx.get(b), Math.min(l, LAYER_CLAMP) / 10); }
  const e = [...f.entries()];
  for (const [i, vi] of e) { rhs[i] += vi * r.y; for (const [j, vj] of e) A[i][j] += vi * vj; }
}
for (let j = 0; j < K; j++) A[j][j] += (j < nU ? opt.lambda : j >= oBA ? 2 : 0) + 1e-6;
// Gaussian elimination with partial pivoting (K ≈ 340)
const M = A.map((row, i) => { const m = new Float64Array(K + 1); m.set(row); m[K] = rhs[i]; return m; });
for (let c = 0; c < K; c++) {
  let piv = c;
  for (let r = c + 1; r < K; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
  [M[c], M[piv]] = [M[piv], M[c]];
  const d = M[c][c];
  if (Math.abs(d) < 1e-12) continue;
  for (let r = c + 1; r < K; r++) {
    const k = M[r][c] / d;
    if (!k) continue;
    for (let j = c; j <= K; j++) M[r][j] -= k * M[c][j];
  }
}
const beta = new Float64Array(K);
for (let c = K - 1; c >= 0; c--) {
  let s = M[c][K];
  for (let j = c + 1; j < K; j++) s -= M[c][j] * beta[j];
  beta[c] = Math.abs(M[c][c]) < 1e-12 ? 0 : s / M[c][c];
}

const r1 = (v) => Math.round(v * 10) / 10;
const base = beta[oG + GROUPS.indexOf('1')];
const UNIT_VALUES = {};
for (const id of ids) {
  if (appear[ix.get(id)] < 1) continue;
  const eff = beta[oG + GROUPS.indexOf(groupOf(chess.get(id)))] + beta[ix.get(id)];
  UNIT_VALUES[id] = r1(10 - (eff - base) * opt.scale);
}
const TIER_VALUES = Object.fromEntries(GROUPS.map((g, i) => [g, r1(10 - (beta[oG + i] - base) * opt.scale)]));
const BOND_FX = Object.fromEntries(BONDS.map((b, i) => [b, [r1(-beta[oBA + i] * opt.scale), Math.round(-beta[oBL + i] * opt.scale / 10 * 1000) / 1000]]));
// boss points
const mean = (v) => v.reduce((s, x) => s + x, 0) / v.length;
const BOSS_PRIOR = 8;
const bossMean = new Map([...bossGroups.entries()].map(([g, v]) => [g, mean(v)]));
const BOSS_VALUES = Object.fromEntries([...bossUnits.entries()].sort().map(([k, v]) =>
  [k, r1(Math.min(150, (v.reduce((s, x) => s + x, 0) + BOSS_PRIOR * bossMean.get(groupOf(chess.get(k)))) / (v.length + BOSS_PRIOR) / 10))]));
const BOSS_TIER_VALUES = Object.fromEntries(GROUPS.filter((g) => bossMean.has(g)).map((g) => [g, r1(bossMean.get(g) / 10)]));

const js = (o) => JSON.stringify(o);
fs.writeFileSync(opt.out, `// GENERATED by tools/bot-ratings.mjs from ${matches} bot matches (${rows.length} boards of rounds 5-13, ${bossBoards} boss-round
// boards; docs/BOT_STRATEGIES.md "Learned operator values"). Do not edit by hand: re-run the fit.
// UNIT_VALUES: chess id -> points an operator on the board is worth (a ridge regression of a seat's leak share in a
//   round on who stood on its board, shrunk towards its tier's mean; bot.js TIER_POWER's scale: a tier-1 operator = 10).
// TIER_VALUES: the same per tier ('3' normal, '3e' elite) - for an operator with too few battles.
// BOND_FX: bond id -> [points for the bond being active, points per layer] from the same regression.
// BOSS_VALUES: chess id -> points for the Final Assault: the damage the operator dealt to the leader (thousands / 10,
//   shrunk towards its tier's mean); BOSS_TIER_VALUES: the tier means.
export const UNIT_VALUES = Object.freeze(${js(UNIT_VALUES)});
export const TIER_VALUES = Object.freeze(${js(TIER_VALUES)});
export const BOND_FX = Object.freeze(${js(BOND_FX)});
export const BOSS_VALUES = Object.freeze(${js(BOSS_VALUES)});
export const BOSS_TIER_VALUES = Object.freeze(${js(BOSS_TIER_VALUES)});
`);
const named = (id) => `${chess.get(id).name}${chess.get(id).isGolden ? '*' : ''} T${chess.get(id).tier}`;
const ranked = Object.entries(UNIT_VALUES).filter(([id]) => appear[ix.get(id)] >= 40).sort((a, b) => b[1] - a[1]);
console.log(`fitted ${Object.keys(UNIT_VALUES).length} operators from ${matches} matches (${rows.length} boards), ${bossBoards} boss boards → ${opt.out}`);
console.log('tier values:', js(TIER_VALUES));
console.log('best :', ranked.slice(0, 12).map(([id, v]) => `${named(id)} ${v}`).join(' | '));
console.log('worst:', ranked.slice(-8).map(([id, v]) => `${named(id)} ${v}`).join(' | '));
