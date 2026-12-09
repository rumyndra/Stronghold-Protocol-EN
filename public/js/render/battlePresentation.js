/** Presentation-only completion: never infer an end from a missing/paused feed. */
// [CUSTOM] (owner's request 2026-11-02, made precise the same evening: "keep their current state, not literally freeze the
// screen") once the battle has ended every unit keeps its last state — its clip keeps playing (烈焰 S3's stance loops on,
// no skill-end clip, no idle swap), its effects keep running — and nothing moves on: the last snapshot stays, and
// 赤刃明霄陈's dragon keeps its length (render/app.js holdTrails: its body does not catch up to its head; [CUSTOM 2026-11-23]
// every other trail runs on as in the battle — the owner: "i want that [static streak] gone from everything").
// Upstream eased every live unit to Idle with its crowd control and skill flags cleared.
export class BattlePresentation {
  constructor() { this.reset(); }
  reset() { this.requested = false; this.ended = false; this.tail = 0; }
  finish() { this.requested = true; }
  update(renderT, newestT, dt) {
    const start = !this.ended && this.requested && Number.isFinite(newestT) && renderT >= newestT;
    if (start) this.ended = true;
    if (this.ended) this.tail += Math.max(0, dt);
    return start;
  }
  /** The field's clock step (the models' and effects' clocks run on after the end). */
  step(dt) { return dt; }
  sample(s) { return s; }
}
