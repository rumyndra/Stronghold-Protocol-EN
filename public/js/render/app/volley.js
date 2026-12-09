// public/js/render/app/volley.js — [CUSTOM 2026-12-06] (owner: "lappland the decadenza s2 should not send multiple streaks to
// every enemy her drones hit, i finally know what you meant by the streak. that streak is her attack, not the drones attack.
// she herself still only attacks one enemy at a time, its her drones attacking more enemies")
import { CHAIN_KINDS } from './tune.js';

/** The operators whose attack volley is one attack of theirs plus their drones' strikes (荒芜拉普兰德). */
const ONE_ATTACK = /whitw2/;

/**
 * 荒芜拉普兰德's attack volley: the sim gives it one 'atk' per enemy her released drones strike (S2 逐猎狂飙: one per
 * locked enemy — server/sim/content/kits/ops/chess_char_6_18-whitw2.js), and each drew her own swing and shot and rang her
 * attack. She makes one attack, at the volley's first enemy: the volley's other 'atk' are dropped from the board frame's
 * events (`list`, in place), for the board and the sounds alike — those enemies show her drones' strikes alone (their
 * 'dmg' 'd': ofx droneHit, the drone's hit sound). A frame's batch holds one volley of hers at most: her attacks are a
 * second or more apart. Chain bounces and the later rounds of an attack (e[5] ≥ 1) are not attacks of hers.
 * @param {any[][]} list the frame's events
 * @param {(id: number) => any} infoOf battle unit id → UnitInfo
 */
export function oneAttackPerVolley(list, infoOf) {
  let seen = null;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e[0] !== 'atk' || CHAIN_KINDS.has(e[3]) || Number(e[5]) > 0) continue;
    const inf = infoOf(e[1]);
    if (!inf || !ONE_ATTACK.test(String(inf.spine ?? inf.defId ?? ''))) continue;
    if (!seen) seen = new Set();
    if (seen.has(e[1])) { list.splice(i, 1); i--; } else seen.add(e[1]);
  }
}
