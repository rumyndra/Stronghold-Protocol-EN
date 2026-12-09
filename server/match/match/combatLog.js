// server/match/match/combatLog.js — Match methods: [CUSTOM 2026-11-28] (owner: "battle analytics should be server based, not
// local, because viewing other players match shows no local battle records if i didn't view their battles before") the
// match's battle analytics records — every field of every round, one record per battle (public/js/battle/metrics.js
// read(): { owners, seconds, rows }):
//   * a client-run field's authority reports its own (C2S b.metrics, about once a second and as it ends; _onMetrics);
//   * a server-run normal / 联防 field (bots, a takeover) is tracked by the server on its headless job, whose samples are
//     released on the field clock as its timeline is (_combatTick from the progress ticker, the last one at _fieldDone);
//   * a server-run boss field is read live (_combatTick).
// A seat with the analytics panel open subscribes (g.metricsSub): the whole set at once (m.combat full), then the
// changed records at most once a second. Analytics only: nothing here touches an outcome.
// Installed on Match.prototype by server/match/Match.js (a method container: never instantiated; `this` is the match).

import { cleanCombatRecord } from '../../../shared/combatRecord.js';
import { trackCombat } from '../../../public/js/battle/metrics.js';
import { timelineAt } from '../fields.js';
import { OK } from './common.js';

/** ms between two m.combat deltas to the subscribed seats. */
export const COMBAT_FLUSH_MS = 1000;
/** Records kept per match (the oldest go first): 14+ rounds × up to 4 fields, with room to spare. */
const MAX_RECORDS = 160;

export class MatchCombatLog {
  /** The match's analytics state, made on first use. */
  _combatLog() {
    if (!this._combatState) this._combatState = { records: new Map(), dirty: new Set(), subs: new Set(), timer: null };
    return this._combatState;
  }

  /** b.metrics from a client-run field's authority (anything else — a stale battle, a demoted client — is ignored). */
  _onMetrics(ps, msg) {
    const f = this._fieldByBattle(msg.battleId);
    if (!f || f.mode !== 'client' || f.authority !== ps.playerId) return OK;
    this._noteCombat(f, msg.record);
    return OK;
  }

  /**
   * Keep field `f`'s record (raw: checked here) — a shorter one than the record already kept (an older report arriving
   * late) is ignored — and queue it for the subscribed seats.
   */
  _noteCombat(f, raw) {
    const rec = cleanCombatRecord(raw);
    if (!rec || !f || typeof f.battleId !== 'string') return;
    // only the field's own players' rows (a report naming anyone else is cut to them)
    const players = new Set(Array.isArray(f.players) ? f.players : []);
    rec.rows = rec.rows.filter((r) => players.has(r.ownerId));
    rec.owners = rec.owners.filter((o) => players.has(o));
    for (const p of players) if (!rec.owners.includes(p)) rec.owners.push(p);
    const st = this._combatLog();
    const prev = st.records.get(f.battleId);
    if (prev && prev.record.seconds > rec.seconds + 1e-9) return;
    st.records.set(f.battleId, { battleId: f.battleId, round: this.round, kind: f.kind, fieldId: f.fieldId, record: rec });
    while (st.records.size > MAX_RECORDS) st.records.delete(st.records.keys().next().value); // loop-cap: MAX_RECORDS
    st.dirty.add(f.battleId);
    this._armCombatFlush();
  }

  _armCombatFlush() {
    const st = this._combatLog();
    if (st.timer || !st.subs.size || !st.dirty.size || this.disposed) return;
    st.timer = this.later(this.sched.instant ? 0 : COMBAT_FLUSH_MS, () => { st.timer = null; this._flushCombat(); });
  }

  /** The changed records to every subscribed seat. */
  _flushCombat() {
    const st = this._combatLog();
    if (!st.dirty.size || !st.subs.size) { st.dirty.clear(); return; }
    const records = [...st.dirty].map((id) => st.records.get(id)).filter(Boolean);
    st.dirty.clear();
    if (!records.length) return;
    for (const pid of st.subs) this.sendTo(pid, { t: 'm.combat', records });
  }

  /** g.metricsSub: the analytics panel opened (the whole set now, the changes after) or closed. */
  _subMetrics(ps, on) {
    const st = this._combatLog();
    if (!on) { st.subs.delete(ps.playerId); return OK; }
    st.subs.add(ps.playerId);
    this.sendTo(ps.playerId, { t: 'm.combat', full: true, records: [...st.records.values()] });
    return OK;
  }

  /** Track a server-run field's battle: a headless job samples its record each game second (fields.js HeadlessJob `metrics`). */
  _trackServerCombat(f, battle) {
    try { return trackCombat(battle); } catch (e) { this.reportError('combat metrics', e); return null; }
  }

  /**
   * The server-run fields' records on their field clock (from the progress ticker, ~5 Hz): a headless field's latest
   * sample at its field time, a live boss field's record now. `final`: the field's whole run (its result released).
   */
  _combatTick(f, final = false) {
    if (!f || f.mode !== 'server') return;
    if (Array.isArray(f.metricsTimeline) && f.metricsTimeline.length) {
      const tl = f.metricsTimeline;
      const s = final ? tl[tl.length - 1] : timelineAt(tl, this._fieldElapsed(f));
      if (!s || !s[1] || s === f.metricsShown) return;
      f.metricsShown = s;
      this._noteCombat(f, s[1]);
      return;
    }
    if (typeof f.metricsRead === 'function') {
      try { this._noteCombat(f, f.metricsRead()); } catch (e) { this.reportError('combat metrics', e); }
    }
  }
}
