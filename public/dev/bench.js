// public/dev/bench.js — [CUSTOM] test bench (dev): deploy any operators and send any enemies on the real battlefield,
// with the real sim (/sim/spec.js, the client's own battle code) driving the real field view (render/app.js: Spine
// models, official effects, damage numbers) and the battle sounds (js/audio.js). For checking an operator's animations,
// effects and sounds in isolation.
//
// The battle is built from a spec like the ones the server sends (the template: /dev/perf/hard-normal-r13.json — its
// stage, field rect and enemy route), with the operators / enemies picked here, no items, and stepped here (pause, ¼× …
// 2×, Fill SP). Options: enemies deal no damage (atkMul 0), enemies are unkillable (hpMul ×100000). Operators: the chess
// pieces and the 自选 (custom) operators (data/backups.json diy.ownedPool: 王, 陈 …), the latter placed in the 自选
// slots (chess_char_6/5_diy1/2, one pick each — four per form). Bonds (盟约): those the deployed operators reach (their
// distinct members per bond, the data's thresholds) and any added by hand with a tier and layers. Summons: the placeable
// ones (tokens.json / backups.json tokens `placeable`: 望's 棋子, 安赛尔's … ) of an operator already on the board, put on a
// tile like a piece placed in prep (a spec unit `kind: 'token'` with its owner's uid), at most its deploy limit.
// The picks are kept in localStorage.
// [CUSTOM] (user request 2026-10-31) Inspect: with "Click an operator to inspect" on, a click on an ally on the field
// lights the range the game's detail card draws for it in battle (screens/game/range.js inspectRange with the unit's
// live stats — shared/protocol.js unitStatsEntry — exactly as screens/game.js passes them), in red any tile the sim
// lets it attack that the overlay leaves out, and opens a small card: its stats now and whether the prep card's range
// (the same inspectRange without live stats: the loadout record's attackRangeGrid) is the one it fights with.

import { createFieldView } from '../js/render/app.js';
import { data } from '../js/data.js';
import { assets } from '../js/assets.js';
import { loadBrowserSim } from '../js/battle/runner.js';
import { audio, installAudio } from '../js/audio.js';
import { settingsStore } from '../js/ui/settings.js';
import { GAME_FILES } from '../js/ui/gameComponents.js';
import { inspectRange } from '../js/screens/game/range.js';
import { availableSkins } from '../js/ui/skins.js';
import { SEL_RANGE } from '../js/screens/game/marks.js';
import { showRange } from '../js/ui/facingWheel.js';
import { rangeTiles } from '../js/ui/facing.js';
import { diyRecordFor } from '../js/ui/gameLogic/diy.js';
import { unitStatsEntry } from '../../shared/protocol.js';
import { gfxFeatures } from '../js/graphics.js';
import { setFpsCap, setIdleHalf } from '../js/render/fpsCap.js';

/** [CUSTOM 2026-12-06] The bench's own graphics: the highest of every setting (main below). */
export const BENCH_FIDELITY = Object.freeze({ resolution: 1, powerSaver: false, prepIdleHalf: false, fpsCap: 0,
  gfx: Object.freeze(gfxFeatures({ powerSaver: false, hudAnim: true, gpuAccel: true, cpuThreads: true })) });

const $ = (id) => document.getElementById(id);
const TICK = 1 / 30;
// the battle template (stage, field rect, enemy route, player slot) of dev/perf/hard-normal-r13.json, inlined: release
// packages ship no public/dev/perf (tools/package.mjs)
const TEMPLATE = {"spec":{"v":1,"battleId":"7.13.58.n:p_0","fieldId":"n:p_0","kind":"normal","seed":720961930,"modeId":"mode_multi_hard","round":13,"stageId":"act2autochess_m01","rect":{"r0":9,"r1":12,"c0":0,"c1":10},"timeLimit":230,"players":[{"playerId":"p_0","seat":0,"side":"L","colOffset":0,"units":[],"bonds":{},"bandId":null,"playerEffects":[],"deviceOverrides":{},"contentInfo":{"round":13,"kind":"normal","shopLevel":6}}],"routes":[{"motion":"WALK","start":[9,10],"end":[9,2],"checkpoints":[[9,9]]}],"flags":{"layerGainsEnabled":true,"dpInit":10,"dpPerSec":1,"dpMax":99},"enemyOverrides":{},"waveId":"act1autochess_h06","bossId":null,"content":"full","boss":null,"spawns":[]}};
const KEY = 'sp.bench.v1';

let names = {};          // Chinese → English (data/i18n/en.json)
let cfg = load();
let sim = null, view = null, tmpl = null;
let battle = null, fieldId = 'bench', speed = 2, paused = false, acc = 0, last = 0, runId = 0;

function load() {
  try { const c = JSON.parse(localStorage.getItem(KEY) || 'null'); if (c && Array.isArray(c.ops)) return c; } catch { /* none */ }
  return { ops: [], ens: [], bonds: [], autoBonds: true, noAtk: true, tanky: false, ofx: true, sound: true };
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* private mode */ } }
const en = (s) => (s && names[s]) || s || '';
function status(s) { $('status').textContent = s; }

// ---------------------------------------------------------------- pickers
const OPS = new Map(), ENS = new Map();   // label → record

/**
 * A searchable drop-down: typing shows every entry whose name (English, Chinese or id) contains the text, anywhere in
 * it ("sark" → every Sarkaz enemy). Tap / click or Enter picks one.
 * @param {string} inputId @param {string} dropId @param {{ label: string, sub?: string, find: string, value: any }[]} items
 * @param {(item) => void} onPick
 */
function combo(inputId, dropId, items, onPick) {
  const input = $(inputId), drop = $(dropId);
  let shown = [], act = -1;
  const close = () => { drop.hidden = true; act = -1; };
  const render = () => {
    const q = input.value.trim().toLowerCase();
    const words = q.split(/\s+/).filter(Boolean);
    shown = items.filter((it) => words.every((w) => it.find.includes(w)));
    // names starting with the text first
    if (q) shown.sort((a, b) => (b.label.toLowerCase().startsWith(q) ? 1 : 0) - (a.label.toLowerCase().startsWith(q) ? 1 : 0));
    shown = shown.slice(0, 200);
    drop.innerHTML = '';
    if (!shown.length) { const d = document.createElement('div'); d.className = 'none'; d.textContent = 'No match'; drop.appendChild(d); }
    shown.forEach((it, i) => {
      const d = document.createElement('div');
      d.textContent = it.label;
      if (it.sub) { const s = document.createElement('small'); s.textContent = it.sub; d.appendChild(s); }
      if (i === act) d.className = 'act';
      // pointerdown (not click): fires before the input's blur closes the list
      d.onpointerdown = (e) => { e.preventDefault(); pick(it); };
      drop.appendChild(d);
    });
    drop.hidden = false;
  };
  const pick = (it) => { input.value = it.label; close(); input.blur(); onPick(it); };
  input.addEventListener('focus', () => { input.select(); act = -1; render(); });
  input.addEventListener('input', () => { act = -1; render(); });
  input.addEventListener('blur', () => setTimeout(close, 150));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      act = Math.max(0, Math.min(shown.length - 1, act + (e.key === 'ArrowDown' ? 1 : -1)));
      render(); drop.children[act]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      const it = shown[act >= 0 ? act : 0];
      if (it && !drop.hidden) { e.preventDefault(); pick(it); }
    } else if (e.key === 'Escape') close();
  });
}

let pickedOpRec = null, pickedEnRec = null, pickedBondRec = null;

// 自选 (custom) operators: the slots (normal ids, tier 6 first) and the operator's own form record (data/backups.json)
const DIY_SLOTS = ['chess_char_6_diy1_a', 'chess_char_6_diy2_a', 'chess_char_5_diy1_a', 'chess_char_5_diy2_a'];
const DIY_FORM = '2/1/4/0';
function diyOp(charId) {
  const b = data.get('backups') || {};
  const u = b.units?.[charId], op = b.diy?.operators?.[charId];
  const form = u?.forms?.[DIY_FORM] || (u?.forms ? Object.values(u.forms)[0] : null);
  if (!u || !form) return null;
  return { diy: true, charId, appellation: u.appellation || u.name, name: u.name, position: u.position, skills: form.skills || [], skill: form.skills?.[0] ?? null, bonds: op?.bonds || [] };
}

/** The placeable summons of a bench operator entry (chess: tokens.json owners; custom: backups.json tokens `charId@form`). */
function summonsOf(o) {
  const out = [];
  const add = (t) => { if (t && t.placeable && !out.some((x) => x.tokenId === t.tokenId)) out.push(t); };
  if (o.diy) for (const t of Object.values((data.get('backups') || {}).tokens || {})) { if ((t.owners || []).some((w) => String(w).split('@')[0] === o.diy)) add(t); }
  else {
    const ids = [o.chessId, o.chessId.replace(/_a$/, '_b')];
    for (const t of Object.values(data.get('tokens') || {})) if ((t.owners || []).some((w) => ids.includes(w))) add(t);
  }
  return out;
}
const tokenName = (t) => t.appellation || en(t.name) || t.tokenId;
const limitOf = (t) => Number(t.deployLimit ?? t.stats?.deployLimit) || 1;

function updateSummons() {
  const sel = $('summon'); if (!sel) return;
  const prev = sel.value;
  sel.innerHTML = '';
  cfg.ops.forEach((o) => {
    if (o.token) return;
    for (const t of summonsOf(o)) sel.add(new Option(`${tokenName(t)} — ${o.name} (r${o.row} c${o.col})`, `${t.tokenId}|${o.row},${o.col}`));
  });
  if (!sel.options.length) sel.add(new Option('(no operator with placeable summons)', ''));
  if ([...sel.options].some((x) => x.value === prev)) sel.value = prev;
}

function addSummon() {
  const v = $('summon').value;
  if (!v) { status('Add an operator with placeable summons (e.g. Wang) first.'); return; }
  const [tokenId, tile] = v.split('|');
  const [orow, ocol] = tile.split(',').map(Number);
  const owner = cfg.ops.find((o) => !o.token && o.row === orow && o.col === ocol);
  const t = owner && summonsOf(owner).find((x) => x.tokenId === tokenId);
  if (!t) { status('That summon\'s operator is gone — pick again.'); updateSummons(); return; }
  const row = Number($('row').value), col = Number($('col').value);
  if (row === orow && col === ocol) { status('That tile is the operator\'s own.'); return; }
  const mine = cfg.ops.filter((o) => o.token === tokenId && o.owner.row === orow && o.owner.col === ocol);
  if (mine.length >= limitOf(t)) { status(`At most ${limitOf(t)} ${tokenName(t)} for ${owner.name}.`); return; }
  cfg.lastRow = row; cfg.lastCol = col; cfg.lastDir = $('dir').value;
  cfg.ops = cfg.ops.filter((o) => !(o.row === row && o.col === col));   // one per tile
  cfg.ops.push({ token: tokenId, name: tokenName(t), owner: { row: orow, col: ocol }, ownerName: owner.name, skill: 0, elite: false, row, col, dir: $('dir').value });
  save(); renderLists(); status(`${tokenName(t)} placed — press Start / restart.`);
}

function fillPickers() {
  const chess = data.get('chess') || {};
  const seen = new Set();
  const ops = [];
  for (const v of Object.values(chess)) {
    if (!v || v.isGolden || !v.charId || seen.has(v.charId) || !v.appellation) continue;
    seen.add(v.charId);
    ops.push(v);
  }
  ops.sort((a, b) => a.appellation.localeCompare(b.appellation));
  const diyIds = (data.get('backups') || {}).diy?.ownedPool || [];
  for (const cid of diyIds) {
    if (seen.has(cid)) continue;
    const v = diyOp(cid);
    if (v && v.appellation) { seen.add(cid); ops.push(v); }
  }
  ops.sort((a, b) => a.appellation.localeCompare(b.appellation));
  for (const v of ops) OPS.set(v.appellation.toLowerCase(), v);
  combo('op', 'ops', ops.map((v) => {
    const cn = v.name || '';
    const sub = [cn && cn !== v.appellation ? cn : '', v.diy ? 'custom' : ''].filter(Boolean).join(' · ');
    return { label: v.appellation, sub, find: `${v.appellation} ${cn} ${v.charId} ${v.diy ? 'custom diy' : ''}`.toLowerCase(), value: v };
  }), (it) => { pickedOpRec = it.value; updateSkills(); });
  const bonds = data.get('bonds') || {};
  const bl = Object.values(bonds).filter((b) => b && b.bondId).map((b) => ({ label: en(b.name), sub: b.name !== en(b.name) ? b.name : '', find: `${en(b.name)} ${b.name} ${b.bondId}`.toLowerCase(), value: b }));
  bl.sort((a, b) => a.label.localeCompare(b.label));
  combo('bond', 'bondDrop', bl, (it) => { pickedBondRec = it.value; updateBondTiers(); });
  const enemies = data.get('enemies') || {};
  const list = Object.values(enemies).filter((e) => e && e.key).map((e) => {
    const name = en(e.name), id = e.key.replace(/^enemy_\d+_/, '');
    return { label: name, sub: id, find: `${name} ${e.name || ''} ${e.key}`.toLowerCase(), value: e };
  });
  list.sort((a, b) => a.label.localeCompare(b.label) || a.sub.localeCompare(b.sub));
  for (const it of list) ENS.set(`${it.label} (${it.sub})`.toLowerCase(), it.value);
  combo('en', 'ens', list, (it) => { pickedEnRec = it.value; });
  for (let r = 9; r <= 12; r++) $('row').add(new Option(`Row ${r}${r === 9 ? ' (road)' : ''}`, r));
  for (let c = 0; c <= 10; c++) $('col').add(new Option(`Col ${c}`, c));
  // the tile and facing of the last operator added (kept with the picks)
  $('row').value = String(cfg.lastRow ?? 10); $('col').value = String(cfg.lastCol ?? 4); $('dir').value = cfg.lastDir || 'RIGHT';
}

function pickedOp() {
  if (pickedOpRec && pickedOpRec.appellation === $('op').value.trim()) return pickedOpRec;
  return OPS.get($('op').value.trim().toLowerCase()) || null;
}

function updateSkills() {
  const v = pickedOp();
  const sel = $('skill');
  sel.innerHTML = '';
  if (!v) return;
  for (const s of v.skills || []) sel.add(new Option(`S${(s.index ?? 0) + 1} ${en(s.name)}`, s.index ?? 0));
  sel.value = String(v.skill?.index ?? 0);
  // before any operator was added: melee operators stand on the road (row 9), ranged ones behind it; after that the
  // last tile used is kept
  if (cfg.lastRow == null) $('row').value = v.position === 'MELEE' ? '9' : '10';
}

// ---------------------------------------------------------------- bonds
function thresholds(b) {
  if (Array.isArray(b.thresholds) && b.thresholds.length) return b.thresholds.filter(Number.isFinite).sort((x, y) => x - y);
  return Number.isFinite(b.activeCount) ? [b.activeCount] : [2];
}
/** Tier for a member count (server/match/bondsMeta.js tierFor: a downward bond is tier 1 while th[0] ≤ count ≤ maxCount). */
function tierFor(b, count) {
  const th = thresholds(b);
  if (b.thresholdTemplate === 'count_threshold_downward') return count >= th[0] && count <= (Number.isFinite(b.maxCount) ? b.maxCount : th[0]) ? 1 : 0;
  return th.filter((n) => count >= n).length;
}
function updateBondTiers() {
  const sel = $('bondTier'); sel.innerHTML = '';
  const b = pickedBondRec;
  if (!b) return;
  thresholds(b).forEach((n, i) => sel.add(new Option(`Tier ${i + 1} (${n})`, i + 1)));
}
function addBond() {
  const b = pickedBondRec && en(pickedBondRec.name) === $('bond').value.trim() ? pickedBondRec : null;
  if (!b) { status('Pick a bond from the list first.'); return; }
  const tier = Math.max(1, Number($('bondTier').value) || 1);
  const layers = Math.max(0, Math.min(999, Math.floor(Number($('bondLayers').value) || 0)));
  cfg.bonds = (cfg.bonds || []).filter((x) => x.bondId !== b.bondId);
  cfg.bonds.push({ bondId: b.bondId, name: en(b.name), tier, layers });
  save(); renderLists(); status(`${en(b.name)} added — press Start / restart.`);
}
/** The bond input of the bench player: the operators' own (if on), then the hand-added ones on top. */
function bondsInput(units) {
  const all = data.get('bonds') || {};
  const members = {};
  if (cfg.autoBonds) {
    for (const o of cfg.ops) {
      if (o.token) continue;
      const list = o.diy ? (diyOp(o.diy)?.bonds || []) : ((data.get('chess') || {})[o.chessId]?.bonds || []);
      const who = o.diy || o.chessId;
      for (const id of list) (members[id] || (members[id] = new Set())).add(who);
    }
  }
  const out = {};
  for (const [id, set] of Object.entries(members)) {
    const b = all[id]; if (!b) continue;
    const tier = tierFor(b, set.size);
    out[id] = { count: set.size, active: tier > 0, tier, layers: 0 };
  }
  for (const x of cfg.bonds || []) {
    const b = all[x.bondId]; if (!b) continue;
    const th = thresholds(b);
    const tier = Math.min(Math.max(1, x.tier), th.length);
    const count = Math.max(out[x.bondId]?.count ?? 0, th[tier - 1] ?? 1);
    out[x.bondId] = { count, active: true, tier: Math.max(tier, out[x.bondId]?.tier ?? 0), layers: x.layers };
  }
  return out;
}

function renderLists() {
  const ops = $('opList'); ops.innerHTML = '';
  cfg.ops.forEach((o, i) => {
    const d = document.createElement('div'); d.className = 'item';
    d.innerHTML = o.token
      ? `<span>↳ ${o.name} of ${o.ownerName} · r${o.row} c${o.col} ${o.dir[0]}</span>`
      : `<span>${o.name}${o.diy ? ' (custom)' : ''}${o.elite ? ' ★' : ''} · S${o.skill + 1} · r${o.row} c${o.col} ${o.dir[0]}</span>`;
    const b = document.createElement('button'); b.textContent = '✕'; b.onclick = () => {
      const gone = cfg.ops.splice(i, 1)[0];
      // (an operator takes its summons with it)
      if (gone && !gone.token) cfg.ops = cfg.ops.filter((x) => !(x.token && x.owner.row === gone.row && x.owner.col === gone.col));
      save(); renderLists();
    };
    // [CUSTOM 2026-12-01] (owner: "I have no option in test bench to change outfits" — "Yes add it") the operator's
    // outfit: Default or one of its outfits with a model (ui/skins.js availableSkins), worn in the next start (the spec
    // unit's `skin`, as a player's chosen outfit; its summons wear it too — sim snapshot.js)
    if (!o.token) {
      const charId = o.diy || (data.get('chess') || {})[o.chessId]?.charId;
      // (the outfits with a model; the English name where the outfit has one — the bench's own language)
      const recs = (data.get('assets') || {}).chars?.[charId]?.skins || {};
      const list = availableSkins(charId).filter((x) => x.id && !x.pictureOnly)
        .map((x) => ({ id: x.id, name: recs[x.id]?.i18n?.en?.name || x.name }));
      if (list.length) {
        const sel = document.createElement('select');
        sel.className = 'skinpick'; sel.title = 'Outfit (applies on Start / restart)';
        sel.innerHTML = `<option value="">Default</option>${list.map((x) => `<option value="${x.id.replace(/"/g, '&quot;')}">${x.name.replace(/</g, '&lt;')}</option>`).join('')}`;
        sel.value = o.skin && list.some((x) => x.id === o.skin) ? o.skin : '';
        sel.onchange = () => { o.skin = sel.value || null; save(); };
        d.appendChild(sel);
      }
    }
    d.appendChild(b); ops.appendChild(d);
  });
  const ens = $('enList'); ens.innerHTML = '';
  cfg.ens.forEach((e, i) => {
    const d = document.createElement('div'); d.className = 'item';
    d.innerHTML = `<span>${e.name} ×${e.count} / ${e.interval}s</span>`;
    const b = document.createElement('button'); b.textContent = '✕'; b.onclick = () => { cfg.ens.splice(i, 1); save(); renderLists(); };
    d.appendChild(b); ens.appendChild(d);
  });
  const bl = $('bondList'); bl.innerHTML = '';
  (cfg.bonds || []).forEach((x, i) => {
    const d = document.createElement('div'); d.className = 'item';
    d.innerHTML = `<span>${x.name} · tier ${x.tier} · ${x.layers} layer${x.layers === 1 ? '' : 's'}</span>`;
    const b = document.createElement('button'); b.textContent = '✕'; b.onclick = () => { cfg.bonds.splice(i, 1); save(); renderLists(); };
    d.appendChild(b); bl.appendChild(d);
  });
  updateSummons();
}

function addOp() {
  const v = pickedOp();
  if (!v) { status('Pick an operator from the list first.'); return; }
  const row = Number($('row').value), col = Number($('col').value);
  cfg.lastRow = row; cfg.lastCol = col; cfg.lastDir = $('dir').value;
  cfg.ops = cfg.ops.filter((o) => !(o.row === row && o.col === col) && !(o.token && o.owner.row === row && o.owner.col === col));   // one per tile (a replaced operator's summons go too)
  const elite = $('elite').value === '1';
  if (v.diy && cfg.ops.filter((o) => o.diy && !!o.elite === elite).length >= DIY_SLOTS.length) {
    status(`At most ${DIY_SLOTS.length} custom operators per form (the custom-operator slots).`); return;
  }
  const entry = v.diy ? { diy: v.charId } : { chessId: v.chessId.replace(/_b$/, '_a') };
  cfg.ops.push({ ...entry, name: v.appellation, skill: Number($('skill').value) || 0, elite, row, col, dir: $('dir').value });
  save(); renderLists(); status(`${v.appellation} added — press Start / restart.`);
}

function addEn() {
  const e = pickedEnRec && en(pickedEnRec.name) === $('en').value.trim() ? pickedEnRec : ENS.get($('en').value.trim().toLowerCase());
  if (!e) { status('Pick an enemy from the list first.'); return; }
  const count = Math.max(1, Math.min(999, Number($('count').value) || 1));
  const interval = Math.max(0.5, Math.min(60, Number($('interval').value) || 4));
  cfg.ens.push({ key: e.key, name: en(e.name), count, interval });
  save(); renderLists(); status(`${en(e.name)} added — press Start / restart.`);
}

// ---------------------------------------------------------------- battle
function buildSpec() {
  const base = tmpl.spec;
  const p0 = base.players[0];
  const chess = data.get('chess') || {};
  const used = { false: 0, true: 0 };
  const uidAt = new Map(cfg.ops.map((o, i) => [o.token ? null : `${o.row},${o.col}`, 1000 + i]));
  const units = cfg.ops.map((o, i) => {
    if (o.token) {
      // a summon placed in prep: its owner's uid (the board's piece link: server/match/player/round.js)
      const ownerUid = uidAt.get(`${o.owner.row},${o.owner.col}`);
      return ownerUid == null ? null : { uid: 1000 + i, kind: 'token', tokenId: o.token, row: o.row, col: o.col, dir: o.dir, ownerUid };
    }
    if (o.diy) {
      // a 自选 pick: the next free slot of its form (tier 6 first)
      const slot = DIY_SLOTS[used[!!o.elite]++];
      if (!slot) return null;
      const id = o.elite ? slot.replace(/_a$/, '_b') : slot;
      return { uid: 1000 + i, kind: 'chess', chessId: id, row: o.row, col: o.col, dir: o.dir, items: [], diy: { charId: o.diy, skillIndex: o.skill }, skin: o.skin || null };
    }
    const id = o.elite ? o.chessId.replace(/_a$/, '_b') : o.chessId;
    return { uid: 1000 + i, kind: 'chess', chessId: chess[id] ? id : o.chessId, row: o.row, col: o.col, dir: o.dir, items: [], skillIndex: o.skill, skin: o.skin || null };
  }).filter(Boolean);
  const enemies = data.get('enemies') || {};
  const walk = base.routes[0];
  const fly = { ...walk, motion: 'FLY' };
  const routes = [walk, fly];
  const spawns = cfg.ens.map((e, i) => {
    const flying = enemies[e.key]?.stats?.motion === 'FLY';
    return {
      time: 1 + i * 0.7, enemyKey: e.key, routeIndex: flying ? 1 : 0, count: e.count, interval: e.interval,
      mods: { hpMul: cfg.tanky ? 100000 : 1, atkMul: cfg.noAtk ? 0 : 1, speedMul: 1, slot: 'N' },
      actionIndex: i, preview: { gate: 'lower', start: walk.start, fly: flying, elite: false, boss: false }, ownerPlayerId: p0.playerId,
    };
  });
  return {
    ...base, battleId: `bench:${++runId}`, fieldId, seed: 12345, timeLimit: 99999, spawns, routes,
    players: [{ ...p0, units, bonds: bondsInput(units), bandId: null, playerEffects: [], deviceOverrides: {} }],
  };
}

function start() {
  if (!sim || !view) return;
  if (!cfg.ops.length && !cfg.ens.length) { status('Add an operator and / or an enemy first.'); return; }
  let b;
  try { b = sim.spec.createBattleFromSpec(buildSpec(), sim.ds); } catch (err) { console.error(err); status(`Could not build the battle: ${err.message}`); return; }
  clearInspect();
  battle = b;
  acc = 0; last = performance.now();
  let meta;
  try { meta = b.fieldMeta(); } catch { meta = { units: [] }; }
  const field = {
    t: 'm.field', ...meta, fieldId, kind: 'normal', rect: meta.rect ?? tmpl.spec.rect, stageId: meta.stageId ?? tmpl.spec.stageId,
    live: true, battleId: `bench:${runId}`, players: [tmpl.spec.players[0].playerId], local: true, speed,
    sides: { [tmpl.spec.players[0].playerId]: 'L' },
  };
  view.enterBattle(field);
  view.setCamera('normal', { rect: field.rect, side: 'L', instant: true });
  try { audio.setFieldUnits(field.units || []); } catch { /* ignore */ }
  try { b.drainEvents(); } catch { /* ignore */ }
  pushFrame(b);
  if (globalThis.__ofx) globalThis.__ofx.enabled = cfg.ofx;
  const act = Object.entries(b.getPlayer?.(tmpl.spec.players[0].playerId)?.bonds || {}).filter(([, x]) => x.active)
    .map(([id, x]) => `${en((data.get('bonds') || {})[id]?.name) || id} ${x.tier}${x.layers ? ` (${x.layers})` : ''}`);
  status(`Running: ${cfg.ops.map((o) => o.name).join(', ') || 'no operators'} vs ${cfg.ens.map((e) => e.name).join(', ') || 'no enemies'}`
    + (act.length ? `\nBonds: ${act.join(', ')}` : ''));
  if (innerWidth < 900) { $('panel').classList.add('hidden'); document.body.classList.add('full'); }
}

function pushFrame(b) {
  const gt = Number(b.time) || 0;
  let ev = [];
  try { ev = b.drainEvents() || []; } catch { ev = []; }
  if (ev.length) {
    view.pushEvents({ t: 'b.ev', fieldId, gt, ev });
    // (the sounds take the events as the view plays them: setEventSink, set up with the view — as the match screen)
  }
  const snap = b.snapshot();
  const { t: st, ...rest } = snap || {};
  view.pushSnapshot({ ...rest, t: 'b.snap', fieldId, gt: Number.isFinite(st) ? st : gt });
  drawInspect();
}

function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  const b = battle;
  if (!b || paused || b.finished) return;
  acc += dt * speed;
  let n = 0;
  while (acc >= TICK && n < 16) { acc -= TICK; n++; try { b.step(); } catch (err) { console.error(err); status(`Battle error: ${err.message}`); battle = null; return; } }
  if (n) pushFrame(b);
  if (b.finished) status('The battle ended (every enemy left or died). Start / restart to run it again.');
}

function fillSp() {
  if (!battle) return;
  let k = 0;
  for (const u of battle.units || []) {
    if (u.side !== 'ally' || !u.alive || !u.skill) continue;
    try { if (u.skill.gainSp(9999, 'init', true) > 0) k++; } catch { /* passive */ }
  }
  status(k ? `SP filled for ${k} operator(s).` : 'No skill to charge right now (running, passive or already full).');
}

// ---------------------------------------------------------------- inspect
const MISSED = Object.freeze({ group: 'benchMissed', color: 0xff3b3b, fill: 0.45, line: 1 });
let inspected = null;   // unit id
const tileKeyOf = ([r, c]) => `${r},${c}`;

/** The detail record + loadout the game would use for a bench unit (its op entry: uid 1000 + index). */
function inspectDetail(u) {
  const o = cfg.ops[(u.uid ?? 0) - 1000];
  const chess = data.get('chess') || {};
  if (u.kind === 'token') {
    const tok = data.lookup('tokens', u.defId);
    // ([CUSTOM 2026-12-06] the token skill the battle gave it — its owner's skill's — as the game's card resolves it:
    // ui/gameLogic/loadout.js tokenVariantFor, the UnitInfo skillPrefab)
    const sid = typeof u.def?.skill?.id === 'string' ? u.def.skill.id : null;
    return tok ? { detail: { type: 'token', token: tok, ownerId: null, tokenPick: sid ? { skillId: sid } : null }, loadout: null, o } : null;
  }
  const rec = chess[u.defId];
  if (!rec) return null;
  if (rec.isDiy && o?.diy) {
    const d = diyRecordFor(rec, { charId: o.diy, skillIndex: o.skill }, { chess, backups: data.get('backups') });
    return d ? { detail: { type: 'chess', chess: d, diy: { charId: o.diy, skillIndex: o.skill } }, loadout: null, o } : null;
  }
  const base = rec.baseId || rec.chessId;
  return { detail: { type: 'chess', chess: rec }, loadout: { [base]: { skill: o?.skill ?? u.skill?.spec?.index ?? null } }, o };
}

/** The grid inspectRange gives (live: the battle card; null: the prep card's record range). */
function inspectGrid(u, info, live) {
  const unit = { side: 'ally', kind: u.kind === 'token' ? 'token' : 'op', x: u.tileC, y: u.tileR, dir: u.dir };
  const snapshot = [u.id, u.tileC, u.tileR, Math.max(1, u.hp)];
  return inspectRange({ target: { kind: 'unit', unit }, detail: info.detail, pieces: null, showPrep: false, field: {}, snapshot, live,
    loadout: info.loadout, getChess: (id) => (data.get('chess') || {})[id] || null, backups: data.get('backups') });
}

function clearInspect() {
  inspected = null;
  showRange(view, null, 0, 0, null, SEL_RANGE);
  showRange(view, null, 0, 0, null, MISSED);
  $('inspectCard').hidden = true;
}

/** Redraw the inspected unit's overlay + card (each frame pushed: skills switch ranges, units move). */
function drawInspect() {
  if (inspected == null || !battle) return;
  const u = (battle.units || []).find((x) => x.id === inspected);
  if (!u || !u.alive || !u.deployed) { clearInspect(); return; }
  const info = inspectDetail(u);
  if (!info) { clearInspect(); return; }
  const live = unitStatsEntry(u, u.s);
  const shown = inspectGrid(u, info, live);
  const prep = inspectGrid(u, info, null);
  const tiles = shown ? showRange(view, shown.grid, shown.row, shown.col, shown.dir, SEL_RANGE) : (showRange(view, null, 0, 0, null, SEL_RANGE), []);
  const lit = new Set(tiles.map(tileKeyOf));
  const W = 21;   // server/sim/constants.js COLS: rangeKeys = row * COLS + col
  const reach = [...(u.rangeKeySet || [])].map((k) => [Math.floor(k / W), k % W]);
  const missed = reach.filter((t) => !lit.has(tileKeyOf(t)));
  try { view.highlightTiles(missed, MISSED); } catch { /* cosmetic */ }
  const prepTiles = prep ? new Set(rangeTiles(prep.grid, prep.row, prep.col, prep.dir).map(tileKeyOf)) : new Set();
  const prepMissing = reach.filter((t) => !prepTiles.has(tileKeyOf(t))).length;
  const prepExtra = [...prepTiles].filter((k) => !reach.some((t) => tileKeyOf(t) === k)).length;
  const o = info.o;
  const rec = info.detail.chess || info.detail.token || {};
  const skRec = u.skill ? [...(rec.skills || []), rec.skill].find((x) => x && x.skillId === u.skill.id) : null;
  const lines = [
    `${o?.name || rec.appellation || en(rec.name) || u.defId}${o?.elite ? ' (elite)' : ''}`,
    `${u.defId}${u.skill ? ` · ${skRec ? `S${(skRec.index ?? 0) + 1} ${en(skRec.name)}` : u.skill.id}${u.skill.active ? ' — running' : ''}` : ''}`,
    `HP ${live.hp}/${live.maxHp}  ATK ${live.atk}  DEF ${live.def}  RES ${live.res}`,
    `Interval ${live.interval ?? '—'}s  Block ${live.blockCnt}  Facing ${u.dir}`,
    `Range tiles: ${reach.length} reached, ${tiles.length} shown${missed.length ? ` — ${missed.length} reached but NOT shown (red)` : ''}`,
    ...(shown?.skillGrid ? [`Skill range (the card's skill-range toggle): ${shown.skillGrid.length} tiles`] : []),
    `Prep card range: ${!prepMissing && !prepExtra ? 'same tiles as the sim' : `${prepMissing} reached tile(s) missing, ${prepExtra} extra`}${u.skill?.active ? ' (a skill is running)' : ''}`,
  ];
  $('inspectCard').textContent = lines.join('\n');
  $('inspectCard').hidden = false;
}

function onFieldClick(e) {
  if (!cfg.inspect || !battle || !e) return;
  const u = e.unitId != null ? (battle.units || []).find((x) => x.id === e.unitId) : null;
  if (!u || u.side !== 'ally') { clearInspect(); return; }
  inspected = u.id;
  drawInspect();
}

// ---------------------------------------------------------------- setup
async function main() {
  $('toggle').onclick = () => { $('panel').classList.toggle('hidden'); document.body.classList.toggle('full', $('panel').classList.contains('hidden')); };
  $('addOp').onclick = addOp;
  $('addEn').onclick = addEn;
  $('addBond').onclick = addBond;
  $('addSummon').onclick = addSummon;
  $('start').onclick = start;
  $('sp').onclick = fillSp;
  $('pause').onclick = () => { paused = !paused; $('pause').textContent = paused ? 'Play' : 'Pause'; $('pause').classList.toggle('on', paused); last = performance.now(); };
  for (const b of document.querySelectorAll('[data-speed]')) {
    b.onclick = () => {
      speed = Number(b.dataset.speed);
      for (const x of document.querySelectorAll('[data-speed]')) x.classList.toggle('on', x === b);
    };
  }
  if (!Array.isArray(cfg.bonds)) cfg.bonds = [];
  if (cfg.autoBonds == null) cfg.autoBonds = true;
  if (cfg.inspect == null) cfg.inspect = true;
  for (const id of ['noAtk', 'tanky', 'ofx', 'sound', 'autoBonds', 'inspect']) {
    $(id).checked = !!cfg[id];
    $(id).onchange = () => {
      cfg[id] = $(id).checked; save();
      if (id === 'ofx' && globalThis.__ofx) globalThis.__ofx.enabled = cfg.ofx;
      if (id === 'inspect' && !cfg.inspect) clearInspect();
    };
  }

  // every in-match data file, like the game (the audio manifest is in 'assets')
  await data.loadAll(GAME_FILES);
  try { names = await fetch('/data/i18n/en.json').then((r) => (r.ok ? r.json() : {})); } catch { names = {}; }
  names = (names && typeof names === 'object' && names.names) || {};
  await assets.ready();
  fillPickers();
  renderLists();
  tmpl = TEMPLATE;
  sim = await loadBrowserSim();
  // [CUSTOM 2026-12-06] (owner: "test bench make it full resolution, everything at max fidelity") the bench draws at its
  // best whatever the game's settings say (it took them all — 渲染分辨率 50 %, 省电模式, a frame cap): native resolution,
  // 省电模式 off (full board animation, no board cache, no effect stacking, effects at full resolution), every feature on,
  // no frame cap. The sound / voice settings stay the game's.
  const settings = { ...(settingsStore.get?.() || {}), damageNumbers: true, ...BENCH_FIDELITY };
  // (the frame cap is a module setting the game's settings put on as they load: off here)
  setFpsCap(0);
  setIdleHalf(false);
  try { installAudio({ getManifest: () => data.get('assets'), settings }); } catch { /* no audio */ }
  view = await createFieldView($('field'), { data, assets, settings: { ...settings, officialFx: cfg.ofx } });
  // [CUSTOM] (owner's report 2026-11-18) the battle sounds in step with the board, as screens/game.js does
  view.setEventSink?.((evs) => { if (cfg.sound) { try { audio.handleBattleEvents(evs); } catch { /* ignore */ } } });
  view.setStage(data.lookup('stages', tmpl.spec.stageId));
  view.on('pieceClick', onFieldClick);
  $('inspectCard').onclick = clearInspect;
  status('Ready. Add operators and enemies, then Start. (Tap the page once if there is no sound — browsers need a tap first.)');
  window.__bench = { get battle() { return battle; }, view, start, fillSp, cfg };
  last = performance.now();
  requestAnimationFrame(loop);
}

main().catch((err) => { console.error(err); status(`Failed to load: ${err.message}`); });
