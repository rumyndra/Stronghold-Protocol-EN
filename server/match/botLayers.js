// [CUSTOM 2026-12-03] (owner: "teaching them how to stack alliances effectively while clearing the waves") The bots'
// model of alliance stacking: how many layers a piece's 特质 add per round, and to which bonds.
//
// Why: a bot used to count "has a recurring layer 特质" as a flat bonus (bot.js traitsOf → engineUnit / engineBuy, to
// R11), blind to which bond the layers go to, how many, and what triggers them. Measured on 终极 co-op (botbench, 4
// matches × 4 legacy bots): 31 % of the layers gained reached the bot's main bond, 20 % bonds that were not active.
//
// Prep-side families follow their handlers (server/sim/content/garrisons/meta.js) on the state the player sees — board,
// positions, bench, shop level, the round's buys / refreshes / spending. In-battle families (开启技能时, 击倒, 弹药,
// 冻结 …) use per-battle trigger counts [ASSUMED]: the bot cannot see a battle before it is fought.
// Nothing here acts: bot.js reads it for a play style with the `learnedLayers` / `layerValue` dials (0 = legacy,
// unchanged), and weighs each layer by what a layer on that bond is worth (botRatings.js BOND_FX).

/** Assumed per-battle triggers of the in-battle families (a dealer on a full late wave) [ASSUMED]. */
export const BATTLE_TRIGGERS = Object.freeze({
  skill: 2, kills: 3, ammo: 2, freeze: 3, stun: 4, death: 0.35, start: 1, extra: 1,
});
/** Assumed operators gained / refreshes / funds spent per prep, for the 本回合每… families [ASSUMED]. */
export const PREP_ACTIVITY = Object.freeze({ gained: 2.5, refreshes: 2, spent: 10, sameRow: 3 });
/** Rounds a layer gained now keeps paying for at most (layers persist all match) [ASSUMED]. */
export const LAYER_HORIZON = 8;
const LAST_ROUND = 14;

const ids = (s) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v) ? +v : d);

/** The bonds a trait names (bbStr.bond / bond_id; bond_self = its owner's), or null when it names none. */
function namedBonds(g, c) {
  const s = g.bbStr || {};
  if (s.bond_type === 'bond_self') return [...(c.bonds || [])];
  const list = ids(s.bond || s.bond_id);
  return list.length ? list : null;
}

/** Whether a trait only counts on the board (conditionkey character_target_inboard; in-battle ones always). */
const boardOnly = (g) => g.eventType === 'IN_BATTLE' || (g.bbStr && g.bbStr.conditionkey === 'character_target_inboard');

/**
 * Layers per round a chess record's 特质 add, as [target, n] pairs. A target is a bond id, or one of
 *   'top'    the active bond with the most layers
 *   'front' / 'behind'  the bonds of the operator in that tile (view.front / view.behind when known)
 *   'hand'   the active bonds of the bench pieces
 * `view`: { onBoard, front, behind (chess records or null), sameRow, handBonds: Map bond → pieces, tiersOf(bond) }.
 * One-shot 获得时 gains are not income: see gainLayers.
 */
export function layerIncome(gd, c, view = {}) {
  const out = [];
  if (!c) return out;
  const onBoard = view.onBoard !== false;
  const own = c.bonds || [];
  const T = BATTLE_TRIGGERS;
  const A = PREP_ACTIVITY;
  for (const gid of Array.isArray(c.garrisonIds) ? c.garrisonIds : []) {
    const g = gd.garrison(gid);
    if (!g || typeof g.effectKey !== 'string') continue;
    if (boardOnly(g) && !onBoard) continue;
    const bb = g.bb || {};
    const s = g.bbStr || {};
    const add = (target, n) => { if (n > 0) out.push([target, n]); };
    const each = (list, n) => { for (const b of list) add(b, n); };
    if (g.eventType === 'SERVER_PREP_FIN' || g.eventType === 'SERVER_PREP_START') {
      const n = num(bb.count);
      switch (g.effectKey) {
        case 'SERVER_ADD_BOND': each(ids(s.bond), n); break;
        case 'SERVER_ADD_BOND_CHESS_ALL': each(own, n); break;
        case 'SERVER_ADD_MULTIPLE_BOND': { const k = ids(s.count).map((x) => num(x)); ids(s.bond).forEach((b, i) => add(b, k[i] ?? k[k.length - 1] ?? 0)); break; }
        case 'SERVER_ADD_BOND_ACTIVATED_MOST_LAYER': add('top', n); break;
        case 'SERVER_ADD_ACT_BOND_DIFF_LV_MOST_LAYER': add('top', num(bb.multi, 1) * (view.tiersOf ? view.tiersOf('top') : 3)); break;
        case 'SERVER_ADD_BOND_IN_HAND': add('hand', n); break;
        case 'SERVER_ADD_BOND_POSITION': each(own, n); add(s.dir === 'behind' ? 'behind' : 'front', n); break;
        case 'SERVER_ADD_BOND_ROUND_COIN_COST': each(ids(s.bond), Math.floor(A.spent / Math.max(1, num(bb.count, 1))) * num(bb.layer)); break;
        case 'SERVER_ADD_REFRESH_CNT_MULTIPLIER_BOND_LAYER': {
          let k = A.refreshes * num(bb.multiplier);
          if (num(bb.max_layer) > 0) k = Math.min(k, num(bb.max_layer));
          each(ids(s.bond), k);
          break;
        }
        case 'SERVER_ADD_BOND_METHOD': {
          const multi = num(bb.multi, 1);
          const bonds = ids(s.bond);
          if (s.add_method === 'round_gain_char') each(bonds, A.gained * multi);
          else if (s.add_method === 'hand_count') each(bonds, (view.handCount ?? 3) * multi);
          else if (s.add_method === 'same_row') each(bonds, (view.sameRow ?? A.sameRow) * multi);
          else if (s.add_method === 'same_bond_diff_lv') for (const b of bonds) add(b, (view.tiersOf ? view.tiersOf(b) : 3) * multi);
          // ('shoplv' is a 获得时 method: gainLayers)
          break;
        }
        default: break;
      }
    } else if (g.eventType === 'SERVER_REFRESH_SHOP' && g.effectKey === 'SERVER_GAIN_BOND_LAYER_BY_REFRESH_CNT') {
      if (A.refreshes >= num(bb.refresh_cnt, 1)) each(ids(s.bond), num(bb.layer));
    } else if (g.eventType === 'IN_BATTLE') {
      const k = String(g.effectKey);
      const per = num(bb.bond_add_count);
      const cap = num(bb.max_add_count_per_battle) || Infinity;
      const bonds = namedBonds(g, c) || (/层数最多/.test(g.desc || '') ? ['top'] : own);
      let n = 0;
      if (k.endsWith('_useskill')) {
        n = num(bb.bond_add_count_multi) ? num(bb.bond_add_count_multi) * (view.sameRow ?? A.sameRow) * T.skill : per * T.skill;
      } else if (k.endsWith('_selfkillenemy')) n = per * T.kills / Math.max(1, num(bb.check_cnt, 1));
      else if (k.endsWith('_consume_ammo')) n = per * T.ammo;
      else if (k.endsWith('_enemy_abflag_inrange')) n = per * T.freeze * num(bb.prob, 1);
      else if (k.endsWith('_sleepstun_inrange')) n = per * T.stun;
      else if (k.endsWith('_selfdead')) n = per * T.death;
      else if (k.endsWith('_onstart')) n = per * T.start;
      else if (k.endsWith('_addition_cnt')) { add('front', num(bb.extra_cnt) * T.extra); continue; }
      else if (g.effectKey === 'ADD_BOND' && s.give_garrison_id) {
        // 华法琳 / 寒芒克洛丝: the operator in front gains "开启技能时 … +N" (the given trait's own numbers)
        const given = gd.garrison(s.give_garrison_id);
        const gb = given ? given.bb || {} : {};
        const gper = num(gb.bond_add_count, /\+2/.test(g.desc || '') ? 2 : 1);
        const gcap = num(gb.max_add_count_per_battle) || (/至多(\d+)层/.exec(g.desc || '') ? +/至多(\d+)层/.exec(g.desc)[1] : Infinity);
        const named = given ? namedBonds(given, c) : null;
        const m = Math.min(gcap, gper * T.skill * 1.5);
        if (named && named.length && !(given.bbStr && given.bbStr.bond_type === 'bond_self')) each(named, m);
        else add('front', m);
        continue;
      }
      if (n > 0) each(bonds, Math.min(cap, n));
    }
  }
  return out;
}

/** One-shot layers of acquiring a copy (获得时), as [target, n] pairs (投资人 repeats them: × gainMult). */
export function gainLayers(gd, c, shopLevel = 1) {
  const out = [];
  if (!c) return out;
  for (const gid of Array.isArray(c.garrisonIds) ? c.garrisonIds : []) {
    const g = gd.garrison(gid);
    if (!g || g.eventType !== 'SERVER_GAIN') continue;
    const bb = g.bb || {};
    const s = g.bbStr || {};
    if (g.effectKey === 'SERVER_ADD_BOND_CHESS_ALL') for (const b of c.bonds || []) out.push([b, num(bb.count)]);
    else if (g.effectKey === 'SERVER_ADD_BOND') for (const b of ids(s.bond)) out.push([b, num(bb.count)]);
    else if (g.effectKey === 'SERVER_ADD_MULTIPLE_BOND') { const k = ids(s.count).map((x) => num(x)); ids(s.bond).forEach((b, i) => out.push([b, k[i] ?? 0])); }
    else if (g.effectKey === 'SERVER_ADD_BOND_ACTIVATED_MOST_LAYER') out.push(['top', num(bb.count)]);
    else if (g.effectKey === 'SERVER_ADD_BOND_METHOD' && s.add_method === 'shoplv') for (const b of ids(s.bond)) out.push([b, shopLevel * num(bb.multi, 1)]);
  }
  return out;
}

/** 获得时 triggers under 投资人 (×2, ×3 from 100 layers) — what the dispatcher does (effectsMeta onGain). */
export function gainMult(ps) {
  const b = ps && ps.bonds && ps.bonds.investShip;
  if (!b || !b.active) return 1;
  return (ps.layers && ps.layers.investShip >= 100) ? 3 : 2;
}

/**
 * Points (bot.js unit-value scale) of a [target, n] list per round over the rounds left: layerValue × Σ weight × n ×
 * min(LAYER_HORIZON, rounds left). `weights`: { w(target), best } (bot.js learnedLayerWeights). 'front' / 'behind' /
 * 'hand' resolve through `view` (the bonds there), else to an assumed placement next to an operator of the bond a
 * layer is worth the most on (`neighbour` share of it).
 */
export function incomePoints(pairs, weights, round, layerValue, view = {}, neighbour = 0.7) {
  if (!(layerValue > 0) || !pairs.length) return 0;
  const horizon = Math.max(1, Math.min(LAYER_HORIZON, LAST_ROUND + 1 - round));
  let v = 0;
  for (const [t, n] of pairs) {
    if (t === 'front' || t === 'behind') {
      const rec = view[t];
      v += rec ? n * (rec.bonds || []).reduce((s, b) => s + weights.w(b), 0) : n * neighbour * (weights.best ?? 0);
    } else if (t === 'hand') {
      v += n * (view.handWeight ?? 0.5);
    } else v += n * weights.w(t);
  }
  return layerValue * v * horizon;
}
