// shared/combatRecord.js — [CUSTOM 2026-11-28] (owner: "battle analytics should be server based, not local, because viewing
// other players match shows no local battle records if i didn't view their battles before") the wire form of one battle's
// analytics record (public/js/battle/metrics.js trackCombat → read(): { owners, seconds, rows }): the field's authority
// reports it (C2S b.metrics), the server keeps it and sends it to the players watching the analytics (S2C m.combat).
// cleanCombatRecord is the one check of both directions: types, ranges and sizes only — a malformed row is dropped, a
// record with nothing left is null. It is analytics, not game state: nothing here decides an outcome.

export const COMBAT_RECORD_LIMITS = Object.freeze({ owners: 8, rows: 96, str: 160, id: 64, value: 1e13, seconds: 1e5 });

const TYPES = Object.freeze(['phys', 'arts', 'true', 'elemental']);
const KINDS = new Set(['op', 'token']);
const L = COMBAT_RECORD_LIMITS;

const num = (v) => (Number.isFinite(v) && v > 0 ? Math.min(L.value, v) : 0);
const str = (v, max = L.str) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : null);
const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function types(v) {
  const out = {};
  for (const t of TYPES) out[t] = num(isPlain(v) ? v[t] : 0);
  return out;
}

function picture(v) {
  if (!isPlain(v)) return null;
  const charId = str(v.charId, L.id);
  const avatar = isPlain(v.assets) ? str(v.assets.avatar, L.id) : null;
  if (!charId && !avatar) return null;
  return { charId, isGolden: v.isGolden === true, assets: { avatar: avatar ?? charId } };
}

function row(r) {
  if (!isPlain(r)) return null;
  const key = str(r.key);
  const ownerId = str(r.ownerId, L.id);
  const kind = KINDS.has(r.kind) ? r.kind : null;
  if (!key || !ownerId || !kind) return null;
  return {
    key, ownerId, kind,
    uid: Number.isInteger(r.uid) && r.uid >= 0 && r.uid < 2 ** 31 ? r.uid : null,
    defId: str(r.defId, L.id),
    name: str(r.name, L.id),
    picture: picture(r.picture),
    // ([CUSTOM 2026-11-30] owner: "dropdown list simplify to damage dealt, damage taken, healing done") only what the
    // leaderboard shows (was also kills, negated, block, status, layers, maxHit, skills, downs)
    damage: num(r.damage), healing: num(r.healing), types: types(r.types), taken: types(r.taken),
  };
}

/**
 * One battle's analytics record, checked: { owners: string[], seconds: number, rows: row[] } or null.
 * @param {any} rec
 */
export function cleanCombatRecord(rec) {
  if (!isPlain(rec) || !Array.isArray(rec.rows)) return null;
  const owners = [];
  for (const o of Array.isArray(rec.owners) ? rec.owners : []) {
    const id = str(o, L.id);
    if (id && !owners.includes(id) && owners.length < L.owners) owners.push(id);
  }
  const rows = [];
  for (const r of rec.rows) {
    if (rows.length >= L.rows) break;
    const c = row(r);
    if (c) rows.push(c);
  }
  const seconds = Number.isFinite(rec.seconds) && rec.seconds > 0 ? Math.min(L.seconds, rec.seconds) : 0;
  if (!rows.length && !owners.length) return null;
  return { owners, seconds, rows };
}
