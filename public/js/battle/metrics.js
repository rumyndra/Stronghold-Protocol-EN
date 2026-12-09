// Read-only combat accounting. No event history. [CUSTOM 2026-11-28] Also run by the server on the battles it simulates
// (server/match/match/combatLog.js), and an authoritative client's record goes to the server (b.metrics) so every player's
// battles reach the analytics panel (shared/combatRecord.js is the wire check).
// [CUSTOM 2026-11-30] (owner: "dropdown list simplify to damage dealt, damage taken, healing done. those are the three
// options only … get rid of stale code for other calculations this tracks") each row counts only what the leaderboard
// shows: damage dealt (by type), damage taken (by type), healing done — was also kills, damage negated, block time, status
// time, alliance stacks (and a player's team row for them), the biggest hit, skills started, times downed.
export const DAMAGE_TYPES = Object.freeze(['phys', 'arts', 'true', 'elemental']);
const positive = (n) => Number.isFinite(n) && n > 0 ? n : 0;
const typeOf = (t) => (DAMAGE_TYPES.includes(t) ? t : 'true');
const zeroTypes = () => Object.fromEntries(DAMAGE_TYPES.map((t) => [t, 0]));

function operatorOf(source) {
  const seen = new Set();
  while (source && source.kind === 'token' && source.ownerUnit && !seen.has(source)) { // loop-cap: distinct units in the ownerUnit chain
    seen.add(source);
    source = source.ownerUnit;
  }
  return source?.side === 'ally' && source.ownerId != null && (source.kind === 'op' || source.kind === 'token') ? source : null;
}

const blankRow = (o) => ({ ...o, damage: 0, healing: 0, types: zeroTypes(), taken: zeroTypes() });

/** Attach before the first tick, including silent catch-up. The simulation's own counters define effective HP loss. */
export function trackCombat(battle) {
  const rows = new Map();
  const damageMarks = new WeakMap();
  for (const u of battle.allyUnits || []) damageMarks.set(u, positive(u.stats?.dmg));
  function rowOf(source) {
    const u = operatorOf(source);
    if (!u) return null;
    const key = JSON.stringify([u.ownerId, u.uid != null ? `uid:${u.uid}` : `unit:${u.id}:${u.defId}`]);
    if (!rows.has(key)) rows.set(key, blankRow({
      key, ownerId: u.ownerId, uid: u.uid, defId: u.defId, name: u.name, kind: u.kind,
      // B6: retain the effective body just like snapshot.unitInfo; defId alone is the original chess / DIY slot.
      picture: { charId: u.def?.charId, isGolden: !!u.def?.golden, assets: { avatar: u.def?.avatar ?? u.def?.charId } },
    }));
    return rows.get(key);
  }
  for (const u of battle.allyUnits || []) rowOf(u);
  const hooks = [];
  const on = (name, fn, priority = 0) => { const h = battle.on(name, fn, { priority }); if (h) hooks.push(h); };
  // Runs before gameplay damaged handlers can cause nested damage. This also sees loseHp and silent DoT.
  // Element gauge fill changes stats.elem, never stats.dmg, so it cannot inflate HP damage.
  on('damaged', ({ source, credit, type }) => {
    const src = credit || source;
    if (!src || src.side !== 'ally') return;
    const total = positive(src.stats?.dmg);
    const delta = positive(total - (damageMarks.get(src) || 0));
    damageMarks.set(src, total);
    const row = rowOf(src);
    if (!row || !delta) return;
    row.damage += delta;
    row.types[typeOf(type)] += delta;
  }, Number.MAX_VALUE);
  // damage taken: the HP an operator (or its summon) actually lost
  on('hpChanged', ({ target, delta, dmg }) => {
    if (!(delta < 0) || !target || target.side !== 'ally') return;
    const row = rowOf(target);
    if (row) row.taken[typeOf(dmg?.type)] += -delta;
  });
  // The heal hook is before mitigation/overheal. The return value is the actual restored HP, including silent regen.
  const heal = battle.heal;
  function wrappedHeal(source, target, amount, opts) {
    const actual = heal.call(this, source, target, amount, opts);
    if (target?.side === 'ally' && positive(actual)) {
      // [CUSTOM 2026-11-27] (owner: "Regen effects like tin man s2 should be credited to him not the operator that regened
      // health in healing done, also thorns the lodestar … Angelina and perfumer talents") a unit's natural regeneration
      // (Battle: heal(u, u, …, { regen: true })) is split among what gives it: each hpRegen / hpRegenRatio buff to its
      // source (锡人 S2's field, 荆棘·极境's alchemy units, 安洁莉娜's 兼职工作, 调香师's talent, a 吟游者's trait) by its
      // share of the regeneration, the unit's own base regeneration (and unsourced buffs) to the unit
      if (opts?.regen && source === target) { creditRegen(target, actual); return actual; }
      const row = rowOf(source);
      if (row) row.healing += actual;
    }
    return actual;
  }
  function creditRegen(unit, actual) {
    const maxHp = positive(unit.s?.maxHp);
    const parts = new Map();
    let own = positive(unit.s?.hpRecoveryPerSec ?? unit.base?.hpRecoveryPerSec ?? 0);
    for (const b of Array.isArray(unit.buffs) ? unit.buffs : []) {
      const m = b && b.mods;
      if (!m) continue;
      const w = positive(m.hpRegen) + positive(m.hpRegenRatio) * maxHp;
      if (!w) continue;
      const src = b.source && b.source !== unit && b.source.side === 'ally' ? b.source : null;
      if (src) parts.set(src, (parts.get(src) || 0) + w);
      else own += w;
    }
    const total = own + [...parts.values()].reduce((a, b) => a + b, 0);
    if (!(total > 0)) { const row = rowOf(unit); if (row) row.healing += actual; return; }
    for (const [src, w] of parts) { const row = rowOf(src); if (row) row.healing += (actual * w) / total; }
    if (own > 0) { const row = rowOf(unit); if (row) row.healing += (actual * own) / total; }
  }
  battle.heal = wrappedHeal;
  let stopped = false;
  const read = () => ({
    seconds: positive(battle.time),
    owners: (battle.players || []).map((p) => p.playerId),
    rows: [...rows.values()].map((r) => ({ ...r, types: { ...r.types }, taken: { ...r.taken } })),
  });
  // The settings switch turns the meter off mid-battle. Later damage is not counted; rows already taken stay readable.
  read.stop = () => {
    if (stopped) return;
    stopped = true;
    if (typeof battle.off === 'function') for (const h of hooks) battle.off(h);
    if (battle.heal !== wrappedHeal) return;
    const proto = Object.getPrototypeOf(battle);
    if (proto && proto.heal === heal) delete battle.heal;
    else battle.heal = heal;
  };
  return read;
}

/** Replace each battle's snapshot by ID: switching fields / replaying an evicted replica never adds it twice. */
export function combineCombat(records, ownerId = null) {
  const rows = new Map();
  const elapsed = new Map();
  for (const record of records) {
    const owners = new Set((record.owners || []).filter((id) => ownerId == null || id === ownerId));
    for (const r of record.rows) {
      if (ownerId != null && r.ownerId !== ownerId) continue;
      owners.add(r.ownerId);
      // Keep per-piece records in the collector, but display same-name units together for each player.
      // Distinct definitions (including promoted copies) with the same display name share one row.
      const key = JSON.stringify([r.ownerId, r.kind, r.name || r.defId]);
      let row = rows.get(key);
      if (!row) {
        row = blankRow({ ...r, key });
        rows.set(key, row);
      }
      // Use the latest encountered definition for the combined row's portrait.
      if (r.picture || !row.picture) Object.assign(row, { defId: r.defId, name: r.name, kind: r.kind, picture: r.picture });
      row.damage += r.damage || 0;
      row.healing += r.healing || 0;
      for (const t of DAMAGE_TYPES) {
        row.types[t] += r.types?.[t] || 0;
        row.taken[t] += r.taken?.[t] || 0;
      }
    }
    for (const owner of owners) elapsed.set(owner, (elapsed.get(owner) || 0) + positive(record.seconds));
  }
  const list = [...rows.values()].map((r) => {
    const seconds = elapsed.get(r.ownerId) || 0;
    return { ...r, seconds, dps: seconds > 0 ? r.damage / seconds : 0, hps: seconds > 0 ? r.healing / seconds : 0 };
  }).sort((a, b) => b.damage - a.damage || b.healing - a.healing || a.key.localeCompare(b.key));
  return { rows: list, damage: list.reduce((n, r) => n + r.damage, 0), healing: list.reduce((n, r) => n + r.healing, 0),
    seconds: Math.max(0, ...elapsed.values()) };
}
