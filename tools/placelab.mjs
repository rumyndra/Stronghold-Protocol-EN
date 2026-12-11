// tools/placelab.mjs — the placement lab: where does each kind of operator fight best?
//
// [CUSTOM 2026-12-10] (owner: "I learn everything myself and judge based on operators kits, range, behavior,
// experience" — the bots should learn placement the same way: by trying it) For each subclass (one representative
// operator, or the ones named), controlled practice battles with the real simulation: the same round's enemies on the
// same map, the same supporting cast placed by the planner (bot.js planLayout: a defender, a guard, a sniper, a medic),
// and the operator under test on every legal free tile, facing every direction whose range differs. Each battle records
// the operator's damage dealt, healing, damage taken, kills, whether it lived, and the team's kills / leaks.
//
// The tiles are described by what a player would see: on the enemies' road, beside it (1 tile), off it (2+), on high
// ground; near the entrance / middle / near the objective (the road's progress at the nearest road tile); how many road
// tiles its range covers; entrance or objective side of the first blocker, on or off the road. The summary ranks those kinds of spot per subclass —
// the draft "placement profiles" for the owner to review. Nothing here changes the game or the bots.
//
// Usage:
//   node tools/placelab.mjs [--stages act1autochess_m01,act2autochess_m03] [--rounds 6] [--seeds 1]
//                           [--subclasses fortress,phalanx,blastcaster | --chess chess_char_4_xx_a,…] [--elite]
//                           [--jobs N] [--json out.json] [--limit N] [--entries N] [--types FLY,…]
//   --stages      maps to test on (default: two)        --rounds  rounds whose wave is fought (default 6)
//   --seeds       battle-luck seeds per tile (default 1) --elite   test the elite (_b) forms
//   --subclasses  only these subclasses (default: every subclass, its lowest-tier operator)
//   --jobs        worker processes (default: CPU cores − 0, at least 1)
//   --limit       at most N subjects (a quick look)
//   --entries N   fight each wave type separately: N enemy groups per type (FLY, TIMES, DOT …) per half of the match,
//                 reported per type (default: the match's own draw, one group)
//   --from F.json re-score the battles saved in F.json (--json of an earlier run) instead of fighting them
//   --groups K,…  only these enemy groups (factions.json entry keys, e.g. enemy_1112_emppnt), in the half they belong to
//   --scaled      keep the round's enemy stat multipliers (default: off, so placement decides the result)
//   --types       only these wave types (implies --entries 1), e.g. FLY,INVISIBLE
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { appendFileSync, existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = {};
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (!a.startsWith('--')) continue;
  const k = a.slice(2);
  const v = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : true;
  opt[k] = v;
}
const list = (v) => (typeof v === 'string' ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);

const SEAT = [{ seat: 0, playerId: 'p_0', name: 'Lab', isBot: false, connected: true }];
// [CUSTOM 2026-12-11] (owner, on the Tide controller test: the fixed tier-1/2 team was overrun on every tile from
// round 8, so the late rounds only compared least-bad tiles) The test team grows with the round, the way a player's
// board does: more operators, higher tiers, merged (elite, 精英) forms later. Each slot takes the strongest operator of
// its subclass within the round's tier cap (lowest chess id on a tie, so the team is the same every run).
const CAST_SLOTS = ['protector', 'centurion', 'fastshot', 'physician', 'splashcaster', 'guardian', 'healer'];
export function teamFor(round) {
  if (round <= 4) return { size: 4, tier: 2, elite: 0 };
  if (round <= 7) return { size: 5, tier: 3, elite: 0 };
  if (round <= 10) return { size: 6, tier: 4, elite: 3 };
  return { size: 7, tier: 5, elite: 7 };
}

async function load() {
  const H = await import('../test/match/harness.js');
  const bot = await import('../server/match/bot.js');
  const board = await import('../server/match/board.js');
  const reh = await import('../server/sim/rehearsal.js');
  const rng = await import('../server/sim/rng.js');
  const waves = await import('../server/match/waves.js');
  return { H, bot, board, reh, rng, waves };
}

/** Subjects: one operator per subclass (the lowest tier), or the named ones. */
function subjectsOf(DATA) {
  const all = Object.values(DATA.chess).filter((c) => c && c.chessId && c.visible !== false && !c.isGolden);
  if (opt.chess) return list(opt.chess).map((id) => DATA.chess[id]).filter(Boolean);
  const want = new Set(list(opt.subclasses));
  const by = new Map();
  for (const c of all) {
    if (want.size && !want.has(c.subProfessionId)) continue;
    const cur = by.get(c.subProfessionId);
    if (!cur || c.tier < cur.tier) by.set(c.subProfessionId, c);
  }
  let out = [...by.values()].sort((a, b) => a.subProfessionId.localeCompare(b.subProfessionId));
  if (opt.elite) out = out.map((c) => DATA.chess[c.chessId.replace(/_a$/, '_b')] || c);
  if (opt.limit) out = out.slice(0, Number(opt.limit));
  return out;
}

/** The trials of one subject on one map / round: every free legal tile × distinct facing × seed. */
function runSubject(L, subjectId, stageId, round, seeds, entryKey, scaled = false) {
  const { H, bot, board, reh, rng, waves } = L;
  const h = H.makeMatch({ mode: 'solo', difficulty: 'NORMAL', seats: SEAT, seed: 11 }).start().toPrep(1);
  const m = h.m;
  const ps = h.ps('p_0');
  const rows = [];
  try {
    h.setStage(stageId);
    m.startRound(round);
    if (!m.wave) return { error: `no wave at R${round}` };
    // [CUSTOM 2026-12-10] (owner: "It's best to separate each enemy wave type. One placement for one type won't make
    // sense for another.") The round's enemy group is forced to one entry of factions.json, so every result belongs to
    // one wave type (FLY, TIMES, DOT …) and one enemy group; the match's own draw would give the same group every time.
    if (entryKey) {
      const e = m.gd.factions.entries[entryKey];
      const first = (l) => (Array.isArray(l) ? l : []).map((x) => (typeof x === 'string' ? x : x && x.key)).find((k) => typeof k === 'string' && m.gd.enemy(k)) || null;
      const pick = { round, type: e.type, key: e.key, normal: first(e.N), elite: first(e.E), fly: typeof e.fly === 'boolean' ? e.fly : waves.isFlyKey(m.gd, e.key), firstHalf: !!e.firstHalf };
      const picks = [];
      picks[round] = pick;
      m.wave = waves.buildNormalWave(m.gd, () => 0.5, { picks }, round);
    }
    // [CUSTOM 2026-12-11] (owner: "there's a stat multiplier the further rounds goes in right? Disable that for the lab so
    // operators stand a chance and can make meaningful differences appear") the round's enemy HP / ATK / speed scaling
    // (waves.js roundMods) is taken off every spawn; --scaled keeps it
    if (!scaled) for (const sp of m.wave.spawns || []) if (sp.mods) for (const k of ['hpMul', 'atkMul', 'speedMul', 'supplyHpMul']) delete sp.mods[k];
    ps.lp = 999;
    for (const p of [...ps.board.values(), ...ps.hand.filter(Boolean)]) if (p.kind === 'chess') ps.returnCopies(p);
    ps.board.clear();
    ps.hand.fill(null);
    ps.recompute();
    ps.invalidateDeployMap();
    m._botPath = null;
    const DATA = H.DATA;
    const cp = teamFor(round);
    const pick = (sub, golden, avoid) => Object.values(DATA.chess)
      .filter((c) => c.visible !== false && !!c.isGolden === golden && c.subProfessionId === sub && c.tier <= cp.tier && !avoid.has(c.charId) && c.charId !== DATA.chess[subjectId]?.charId)
      .sort((a, b) => b.tier - a.tier || (a.chessId < b.chessId ? -1 : 1))[0]?.chessId;
    const castIds = [];
    const used = new Set();
    for (const [i, sub] of CAST_SLOTS.slice(0, cp.size).entries()) {
      const id = pick(sub, i < cp.elite, used) || pick(sub, false, used);
      if (id) { castIds.push(id); used.add(DATA.chess[id].charId); }
    }
    const cast = castIds.map((id) => H.give(m, ps, id, 'hand')).filter(Boolean);
    const subject = H.give(m, ps, subjectId, 'hand');
    if (!subject) return { error: 'could not give the subject' };
    const castPlan = bot.planLayout(m, ps, cast);
    const model = bot.fieldModel(m, ps);
    const map = ps.deployMap();
    const rec = bot.rangeRec(ps, ps.gd.chess(subjectId));
    const taken = new Set(castPlan.values());
    const castBoard = new Map();
    for (const p of cast) {
      const k = castPlan.get(p.uid);
      if (k) castBoard.set(k, { ...p, dir: castPlan.dirOf(p.uid) });
    }
    // the first blocker's progress along the road (where the cast's front line stands)
    let frontProg = 1;
    for (const [k, p] of castBoard) {
      const g = model.ground.get(k);
      const r = ps.gd.chess(p.id);
      if (g && r && (r.stats?.blockCnt ?? 0) > 0 && r.position === 'MELEE') frontProg = Math.min(frontProg, g.prog);
    }
    const road = [...model.ground.entries()].map(([k, e]) => { const [r, c] = k.split(',').map(Number); return { k, r, c, prog: e.prog }; });
    const cls = board.placeClass(ps, rec);
    for (const [r, c] of board.legalTiles(map, cls)) {
      const k = board.tileKey(r, c);
      if (taken.has(k)) continue;
      let near = null;
      let dist = Infinity;
      for (const t of road) {
        const d = Math.max(Math.abs(t.r - r), Math.abs(t.c - c));
        if (d < dist || (d === dist && near && t.prog < near.prog)) { dist = d; near = t; }
      }
      const seen = new Set();
      for (const dir of bot.PLAN_DIRS) {
        const cover = bot.rangeTiles(rec, r, c, dir);
        const sig = cover.slice().sort().join(' ');
        if (seen.has(sig)) continue;
        seen.add(sig);
        const covered = cover.filter((x) => model.ground.has(x)).length;
        for (let s = 0; s < seeds; s++) {
          const b = new Map(castBoard);
          b.set(k, { ...subject, dir });
          const o = { ...m._normalOpts(ps, { preview: true, board: b }), fieldId: 'lab' };
          // [CUSTOM 2026-12-11] (owner: "Disable alliance buffs too, in case they become too strong in some rounds") the
          // team's bonds (盟约) are taken out of the battle input, so a bond the test team happens to complete never skews it
          for (const pl of o.players) pl.bonds = {};
          o.seed = rng.deriveSeed(o.seed, `lab:${s}`);
          const battle = m.newBattle(o, { preview: true });
          const cap = reh.rehearsalCap(m.wave.timeLimit);
          for (let t = 0; t < cap && !battle.finished; t++) battle.step();
          if (!battle.finished) battle.forceEnd('timeout');
          const res = battle.result();
          const pp = res.perPlayer?.[ps.playerId] || {};
          const st = (pp.unitStats || []).find((u) => u.uid === subject.uid) || {};
          const end = (pp.unitsEnd || []).find((u) => u.uid === subject.uid);
          rows.push({
            tile: k, dir, seed: s,
            onPath: model.ground.has(k), dist: Number.isFinite(dist) ? dist : null, prog: near ? +near.prog.toFixed(2) : null,
            high: map.get(k) === 'ranged', covered, ahead: near ? near.prog < frontProg - 1e-9 : false,
            dmg: st.dmg || 0, heal: st.heal || 0, taken: st.taken || 0, kills: st.kills || 0, alive: end ? !!end.alive : null,
            teamKilled: res.killed, total: res.total, leaks: reh.rehearsalLeaks(battle, ps.playerId),
            allyDeaths: (pp.unitsEnd || []).filter((u) => u.uid !== subject.uid && u.alive === false).length,
            time: +battle.time.toFixed(1), cleared: res.killed >= res.total,
            layers: pp.layerGains || {},
          });
        }
      }
    }
    const E = H.DATA.enemies;
    let n = 0;
    let ranged = 0;
    for (const sp of m.wave.spawns) { const c = sp.count || 1; n += c; if (E[sp.enemyKey]?.applyWay === 'RANGED') ranged += c; }
    const pk = m.wave.pick;
    return { rows, cast: castIds, castTiles: [...castBoard.keys()], frontProg, wave: m.wave.templateId,
      waveType: pk ? pk.type : '?', group: pk ? (E[pk.key]?.name || pk.key) : '?', enemies: n, rangedShare: n ? +(ranged / n).toFixed(2) : 0 };
  } finally {
    m.dispose();
  }
}

// ---- summary ---------------------------------------------------------------------------------------------------
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
function spotOf(r) {
  const where = r.high ? 'high ground' : r.onPath ? 'on the road' : r.dist === 1 ? 'beside the road' : 'off the road (2+)';
  const along = r.prog == null ? '' : r.prog < 0.34 ? 'entrance end' : r.prog < 0.67 ? 'middle' : 'objective end';
  return { where, along };
}

// [CUSTOM 2026-12-10] (owner: "I think it's better to give each class archetype its own definition of effectiveness.")
// What doing its job means per archetype, as reviewed by the owner: each goal is a weighted mix of measures (higher is
// better), each scaled 0–1 within its own scenario. Owner's corrections: vanguards are blockers and melee damage
// dealers (every operator deploys for free at the start, so the cost they generate does not matter); Lord is judged
// by damage (squishy as a blocker).
const GOALS = {
  hold: { label: 'holds the line (fewest leaks, stays alive)', mix: { leaks: -1, alive: 0.3 } },
  fortress: { label: 'damage while the line holds', mix: { dmg: 1 } },
  ranged: { label: 'shortens the fight (clear time, own damage as tie-breaker)', mix: { time: -1, dmg: 0.5 } },
  phalanx: { label: 'damage while nothing touches it', mix: { dmg: 1 } },
  medic: { label: 'allies alive at the end', mix: { allyDeaths: -1, alive: 0.3 } },
  melee: { label: 'kills and damage while blocking, staying alive', mix: { dmg: 0.6, kills: 0.2, alive: 0.2 } },
  support: { label: 'team result (clear time, leaks)', mix: { time: -0.5, leaks: -0.5 } },
  assassin: { label: 'kills', mix: { kills: 1, dmg: 0.3 } },
  hook: { label: 'leaks prevented', mix: { leaks: -1 } },
};
const ARCHETYPE = {
  protector: 'hold', guardian: 'hold', unyield: 'hold', primprotector: 'hold', centurion: 'hold', fighter: 'hold', sword: 'hold',
  fortress: 'fortress', shotprotector: 'fortress',
  phalanx: 'phalanx',
  lord: 'ranged',
  musha: 'melee', reaper: 'melee', instructor: 'melee', fearless: 'melee', crusher: 'melee', artsfghter: 'melee', librator: 'melee', hammer: 'melee',
  pioneer: 'melee', charger: 'melee', tactician: 'melee', agent: 'melee', counsellor: 'melee',
  executor: 'assassin', stalker: 'assassin', hookmaster: 'hook',
};
function goalOf(c) {
  if (ARCHETYPE[c.subProfessionId]) return ARCHETYPE[c.subProfessionId];
  if (c.profession === 'MEDIC') return 'medic';
  if (c.profession === 'SNIPER' || c.profession === 'CASTER') return 'ranged';
  return 'support'; // supporters and the remaining specialists
}
// team first: every leak or lost ally beyond the scenario's best tile costs, whatever the archetype's own goal says
const LEAK_COST = 0.1;
const MIN_PER_SCENARIO = 2;
const DEATH_COST = 0.05;

function summarize(DATA, results) {
  // Every number is compared WITHIN its own scenario (map × round × enemy group): maps and waves differ in how hard
  // they are; averaging raw numbers across them mixed the scenario's difficulty into the kind of spot.
  const bySubject = new Map();
  for (const job of results) {
    if (!job.rows) continue;
    const arr = bySubject.get(job.subject) || [];
    arr.push(job);
    bySubject.set(job.subject, arr);
  }
  const out = [];
  for (const [id, jobs] of bySubject) {
    const c = DATA.chess[id];
    const goalKey = goalOf(c);
    const goal = GOALS[goalKey];
    const best = [];
    for (const job of jobs) {
      // tile × facing, averaged over the battle-luck seeds
      const cells = new Map();
      for (const r of job.rows) {
        const k = `${r.tile}|${r.dir}`;
        const d = cells.get(k) || [];
        d.push(r);
        cells.set(k, d);
      }
      const xs = [...cells.values()].map((d) => ({
        ...d[0],
        dmg: mean(d.map((y) => y.dmg)), kills: mean(d.map((y) => y.kills)), leaks: mean(d.map((y) => y.leaks)),
        allyDeaths: mean(d.map((y) => y.allyDeaths || 0)), alive: mean(d.map((y) => (y.alive ? 1 : 0))),
        time: mean(d.map((y) => (y.time ?? 0))),
      }));
      const lo = {};
      const hi = {};
      for (const m of [...Object.keys(goal.mix), 'leaks', 'allyDeaths']) {
        lo[m] = Math.min(...xs.map((x) => x[m]));
        hi[m] = Math.max(...xs.map((x) => x[m]));
      }
      const norm = (m, v) => (hi[m] - lo[m] > 1e-9 ? (v - lo[m]) / (hi[m] - lo[m]) : 1);
      const wsum = Object.values(goal.mix).reduce((t, w) => t + Math.abs(w), 0);
      for (const x of xs) {
        let g = 0;
        for (const [m, w] of Object.entries(goal.mix)) g += Math.abs(w) * (w > 0 ? norm(m, x[m]) : 1 - norm(m, x[m]));
        x.goal = g / wsum;
        x.extraLeaks = x.leaks - lo.leaks;
        x.extraDeaths = x.allyDeaths - lo.allyDeaths;
        x.score = x.goal - LEAK_COST * x.extraLeaks - DEATH_COST * x.extraDeaths;
      }
      // the best facing of each tile
      const tiles = new Map();
      for (const x of xs) if (!tiles.has(x.tile) || x.score > tiles.get(x.tile).score) tiles.set(x.tile, x);
      for (const x of tiles.values()) best.push({ ...x, stage: job.stage, round: job.round, waveType: job.waveType || '?', group: job.group || '?' });
    }
  const groups = new Map();
    for (const b of best) {
      const s = spotOf(b);
      const side = `${b.ahead ? 'entrance side' : 'objective side'} of the blocker, ${b.onPath ? 'on' : 'off'} the road`;
      for (const key of [s.where, `${s.where} · ${s.along}`, side, `${b.waveType} | ${s.where}`, `${b.waveType} | ${side}`]) {
        const g = groups.get(key) || [];
        g.push(b);
        groups.set(key, g);
      }
    }
    const kinds = [...groups.entries()].map(([kind, g]) => ({
      kind, tiles: g.length, perScenario: +(g.length / new Set(g.map((b) => `${b.stage}|${b.round}|${b.group}`)).size).toFixed(1), score: +mean(g.map((b) => b.score)).toFixed(2), goal: +mean(g.map((b) => b.goal)).toFixed(2),
      extraLeaks: +mean(g.map((b) => b.extraLeaks)).toFixed(1), extraDeaths: +mean(g.map((b) => b.extraDeaths)).toFixed(1),
      alive: +mean(g.map((b) => b.alive)).toFixed(2),
    }));
    kinds.sort((a, b) => b.score - a.score);
    best.sort((a, b) => b.score - a.score);
    out.push({
      chessId: id, name: c.name, subclass: c.subProfessionId, profession: c.profession, tier: c.tier,
      archetype: goalKey, measure: goal.label,
      tiles: best.length, top5: best.slice(0, 5).map((b) => ({ stage: b.stage, round: b.round, waveType: b.waveType, tile: b.tile, dir: b.dir, ...spotOf(b), covered: b.covered, score: +b.score.toFixed(2), extraLeaks: b.extraLeaks })),
      kinds,
    });
  }
  return out.sort((a, b) => a.subclass.localeCompare(b.subclass));
}

async function main() {
  const L = await load();
  if (opt.from) {
    // re-score saved battles (e.g. after a change of goals) without fighting them again
    const saved = JSON.parse(readFileSync(opt.from, 'utf8'));
    printSummary(summarize(L.H.DATA, saved.results), saved.results, Date.now(), 1, { ...opt, json: opt.json }, saved.stages, saved.rounds, saved.seeds);
    return;
  }
  if (!L.H.DATA.factions) L.H.DATA.factions = (await import('../data/factions.json', { with: { type: 'json' } })).default;
  const DATA = L.H.DATA;
  const stages = list(opt.stages).length ? list(opt.stages) : ['act1autochess_m01', 'act2autochess_m03'];
  const rounds = list(String(opt.rounds || '6')).map(Number);
  const seeds = Math.max(1, Number(opt.seeds) || 1);
  const subjects = subjectsOf(DATA);
  const jobs = [];
  // the wave entries to fight: every type (or --types), --entries groups per type, each in its own half of the match
  const half = (r) => r <= (L.H.DATA.factions?.generation?.firstHalfMaxRound ?? 7);
  const allEntries = Object.values(L.H.DATA.factions?.entries || {}).filter((e) => e && typeof e.key === 'string' && L.H.DATA.enemies[e.key]).sort((a, b) => (a.key < b.key ? -1 : 1));
  const wantTypes = new Set(list(opt.types));
  const wantGroups = new Set(list(opt.groups)); // [CUSTOM 2026-12-11] named enemy groups (factions.json entry keys)
  const perType = Math.max(1, Number(opt.entries) || 1);
  const entriesFor = (round) => {
    if (opt.types === undefined && opt.entries === undefined && opt.groups === undefined) return [null];
    if (wantGroups.size) return allEntries.filter((e) => wantGroups.has(e.key) && !!e.firstHalf === half(round)).map((e) => e.key);
    const by = new Map();
    for (const e of allEntries) {
      if (!!e.firstHalf !== half(round) || (wantTypes.size && !wantTypes.has(e.type))) continue;
      const a = by.get(e.type) || [];
      if (a.length < perType) a.push(e.key);
      by.set(e.type, a);
    }
    return [...by.values()].flat();
  };
  for (const s of subjects) for (const stage of stages) for (const round of rounds) for (const entry of entriesFor(round)) jobs.push({ subject: s.chessId, stage, round, seeds, entry, scaled: !!opt.scaled });
  const n = Math.max(1, Math.min(jobs.length, Number(opt.jobs) || availableParallelism()));
  console.log(`placement lab: ${subjects.length} operator(s) × ${stages.length} map(s) × ${rounds.length} round(s) × wave groups, ${seeds} seed(s) per tile — ${jobs.length} jobs on ${n} worker(s)`);
  const t0 = Date.now();
  const results = [];
  // [CUSTOM 2026-12-10] (owner: "it did 5000 battles and I close it by accident, is it lost") Every finished job is
  // appended to <json>.progress.jsonl as it lands; running the same command again picks those up and fights only the
  // rest. The progress file is deleted once the full result is written.
  const progress = opt.json ? `${opt.json}.progress.jsonl` : null;
  const keyOf = (j) => `${j.subject}|${j.stage}|${j.round}|${j.seeds}|${j.entry ?? ''}|${j.scaled ? 'scaled' : ''}`;
  if (progress && existsSync(progress)) {
    const want = new Set(jobs.map(keyOf));
    for (const line of readFileSync(progress, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      let r;
      try { r = JSON.parse(line); } catch { continue; } // a line cut off by the close
      if (want.has(keyOf(r)) && !results.some((x) => keyOf(x) === keyOf(r))) results.push(r);
    }
    const done = new Set(results.map(keyOf));
    jobs.splice(0, jobs.length, ...results.map((r) => ({ ...r, resumed: true })), ...jobs.filter((j) => !done.has(keyOf(j))));
    console.log(`  resuming: ${results.length} job(s) already done in ${progress}`);
  }
  let next = results.length;
  const self = fileURLToPath(import.meta.url);
  await Promise.all(Array.from({ length: n }, () => new Promise((resolve) => {
    const w = fork(self, ['--worker'], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    const feed = () => { if (next < jobs.length) w.send(jobs[next++]); else { w.send('done'); } };
    w.on('message', (msg) => {
      if (!msg.ready) {
        results.push(msg);
        if (progress) appendFileSync(progress, `${JSON.stringify(msg)}\n`);
        const c = DATA.chess[msg.subject];
        console.log(`  ${String(results.length).padStart(4)}/${jobs.length}  ${c?.name ?? msg.subject} (${c?.subProfessionId}) · ${msg.stage} R${msg.round} ${msg.waveType ?? ''} ${msg.group ?? ''} · ${msg.rows ? `${msg.rows.length} battles` : `error: ${String(msg.error).split('\n')[0]}`} · ${(msg.ms / 1000).toFixed(1)} s`);
      }
      feed();
    });
    w.on('exit', resolve);
  })));
  printSummary(summarize(DATA, results), results, t0, n, opt, stages, rounds, seeds);
}

function printSummary(summary, results, t0, n, opt, stages, rounds, seeds) {
  const secs = (Date.now() - t0) / 1000;
  const battles = results.reduce((s, r) => s + (r.rows ? r.rows.length : 0), 0);
  console.log(`\n${battles} battles in ${secs.toFixed(0)} s (${(secs / Math.max(1, battles) * n).toFixed(2)} s per battle per worker)\n`);
  const fmt = (k) => `score ${k.score.toFixed(2)} (goal ${Math.round(k.goal * 100)}%, +${k.extraLeaks} leaks, +${k.extraDeaths} allies lost, lives ${Math.round(k.alive * 100)}%)`;
  for (const s of summary) {
    console.log(`== ${s.name} — ${s.subclass} (${s.profession}, tier ${s.tier}) · ${s.archetype}: ${s.measure} · ${s.tiles} tiles`);
    // a kind of spot with only one tile per scenario is that one tile, not a kind: left out (MIN_PER_SCENARIO)
    for (const k of s.kinds.filter((x) => !x.kind.includes('·') && !x.kind.includes('|') && x.perScenario >= MIN_PER_SCENARIO).slice(0, 8)) console.log(`   ${k.kind.padEnd(44)} ${fmt(k)}`);
    const types = [...new Set(s.kinds.filter((x) => x.kind.includes('|')).map((x) => x.kind.split(' | ')[0]))].sort();
    if (types.length > 1 || (types.length === 1 && types[0] !== '?')) {
      for (const ty of types) {
        const ks = s.kinds.filter((x) => x.kind.startsWith(`${ty} | `) && x.perScenario >= MIN_PER_SCENARIO);
        if (!ks.length) continue;
        console.log(`   vs ${ty.padEnd(10)} best: ${ks[0].kind.split(' | ')[1]} ${fmt(ks[0])}`);
        console.log(`   ${''.padEnd(13)} worst: ${ks[ks.length - 1].kind.split(' | ')[1]} ${fmt(ks[ks.length - 1])}`);
      }
    }
    const t = s.top5[0];
    if (t) console.log(`   best tile: ${t.stage} R${t.round} ${t.waveType} ${t.tile} facing ${t.dir} — ${t.where}, ${t.along}, covers ${t.covered} road tiles`);
  }
  if (opt.json) {
    writeFileSync(opt.json, JSON.stringify({ args: opt, stages, rounds, seeds, summary, results }));
    const progress = `${opt.json}.progress.jsonl`;
    if (!opt.from && existsSync(progress)) unlinkSync(progress);
  }
}

// ---- worker ----------------------------------------------------------------------------------------------------
if (opt.worker) {
  const L = await load();
  process.on('message', (job) => {
    if (job === 'done') { process.exit(0); return; }
    const t0 = Date.now();
    let out;
    try { out = runSubject(L, job.subject, job.stage, job.round, job.seeds, job.entry, job.scaled); } catch (e) { out = { error: String(e && e.stack || e) }; }
    process.send({ ...job, ...out, ms: Date.now() - t0 });
  });
  process.send({ ready: true });
} else {
  await main();
}
