// [CUSTOM] (owner's report 2026-11-13, the frame meter on a 120 Hz phone: idle frames 8 ms apart, the camera's turn
// 11–13 ms — a mix of one- and two-refresh frames, which judders) The field's frame pacer: on a display faster than
// 60 Hz the field is drawn at about 60 frames a second, evenly — a refresh is drawn only when at least FRAME_TARGET_MS
// less half a refresh has passed since the last frame drawn (120 Hz → every second refresh; 144 Hz → 72 a second;
// 60 / 90 Hz → every one). The game itself runs at 60.

export const FRAME_TARGET_MS = 1000 / 60;

/** A pacer: call it on every animation frame with its timestamp; true = draw this one. */
export function framePacer(target = FRAME_TARGET_MS) {
  let lastRaf = 0, lastDrawn = 0, refreshMs = target;
  return (time) => {
    const gap = lastRaf ? time - lastRaf : target;
    lastRaf = time;
    // the display's refresh: the shortest recent gap between animation frames (a slow frame only lengthens gaps; a
    // longer refresh is taken up slowly — a monitor moved to, a power-saving mode)
    if (gap > 2 && gap < 40) refreshMs = gap < refreshMs ? gap : refreshMs + (gap - refreshMs) * 0.02;
    if (refreshMs < 12 && lastDrawn && time - lastDrawn < target - refreshMs / 2 - 0.5) return false;
    lastDrawn = time;
    return true;
  };
}
