// render/animRate.js — [CUSTOM 2026-12-31] (owner: "Does it need to be once per frame? Or can it be say, half, and
// extrapolate the middle?" → "How about instead of half rate, cap the rate to 60" → "What about half rate for effects
// too?" → "Yes all of these go into the power saving suite") under 省电模式 (graphics.js animHalf) the units' poses
// (render/gpuSkin.js) and the official effects' frames (render/ofx/remote.js) are worked out at most every other frame
// and at most 60 times a second; the frames between are drawn from the last ones: the poses blended between the last
// two, the effects' particles carried on along their velocity and their clocks moved on. One choice a frame, made by
// render/app.js before the units and the effects update (poseTick): POSE_RATE.now — this frame works them out (a unit
// updated on the frames between — the preview's figures drawn every other frame, half on each beat — asks on its own
// update once it missed one and 1/60 s has passed: askNow).
// Off: every frame, as before.

// (`seq`: the frame's number — render/gpuSkin.js: which models have updated this frame; `t`: real seconds, added up)
export const POSE_RATE = { half: false, now: true, acc: 0, last: true, seq: 0, t: 0 };

/** The frame's choice: `dtRaw` the frame's real seconds, `half` 省电模式's animHalf. */
export function poseTick(dtRaw, half) {
  const R = POSE_RATE;
  const d = Number.isFinite(dtRaw) && dtRaw > 0 ? dtRaw : 0;
  R.seq++;
  R.t += d;
  R.half = !!half;
  if (!R.half) { R.now = true; R.acc = 0; R.last = true; return; }
  R.acc += d;
  // (never two frames in a row; and at least 1/60 s apart, a little early allowed for the frame times' jitter)
  R.now = !R.last && R.acc >= 1 / 60 - 0.002;
  if (R.now) R.acc = 0;
  R.last = R.now;
}

/**
 * Does a model updated now ask for its pose? On the frames POSE_RATE.now picks; else when it did not ask on the frame
 * before and 1/60 s has passed since it last asked (`m.askSeq` / `m.askT`, kept by the caller) — so a model updated only
 * on the frames between is posed too, at most every other frame and 60 a second.
 */
export function askNow(m) {
  const R = POSE_RATE;
  return !R.half || R.now || (R.seq - m.askSeq >= 2 && R.t - m.askT >= 1 / 60 - 0.002);
}
