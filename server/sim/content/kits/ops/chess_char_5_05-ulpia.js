// server/sim/content/kits/ops/chess_char_5_05-ulpia.js — 乌尔比安 (char_4145_ulpia) kit, tier 5.
// Conventions of the tier-5 kits: ../shared/tier5.js; kit contract and rules: ../README.md.

import { COLS } from '../../../constants.js';
import { frontOf } from '../../../dir.js';
import { isHpLoss } from '../../../attack.js';
import {
  RING1, num, on, talent, traitBb, skillGrid, mods, dist, isAbyssal, isOp, selectedId, lazySkills, instantKind,
  permBuff, enemiesInGrid,
} from '../shared/tier5.js';

/** [CUSTOM 2026-11-22] S3's mode after the anchor (the client's `form`: render/units.js FORMS, render/ofx battle.js). */
const ULPIA_S3_FORM = 'S3_Respawn_A';
/** [CUSTOM 2026-11-22] The mode he returns in at S3's end (its Born clip: Skill_3_Back). */
const ULPIA_RESTORE_FORM = 'S3_Restore';
/** [CUSTOM 2026-11-22] S3's official sound banks (audio_data): the throw (AOEAttack start / on) and the anchor's landing. */
const ULPIA_S3_THROW_SFX = Object.freeze(['battle.ON_ABILITY_START.skchr_ulpia_3.2', 'battle.ON_ABILITY_ON.skchr_ulpia_3.2']);
const ULPIA_S3_REACH_SFX = 'battle.ON_PROJECTILE_REACH.projectile_chr_ulpia_s3';
/** [CUSTOM 2026-11-22] S3's timing (game s): Skill_3_Begin's length and its OnAttack (the throw), Skill_3_End's length
 *  (data/assets.json char_4145_ulpia: animations / hits — the skeleton's clips), the anchor's speed (tiles/s, _proj.json). */
const ULPIA_S3_BEGIN = 1, ULPIA_S3_THROW = 0.433, ULPIA_S3_END = 0.333, ULPIA_S3_PROJ_SPEED = 15;

export default {
  // ---------------------------------------------------------------------------------------------------------------
  // 乌尔比安 — S3 必须开辟的通路 (25 s, CUSTOM_RANGE row ahead): max HP/ATK +, throws an anchor forward that stops on the
  // first enemy or at max distance — on his own tile while he blocks: 135 % ATK phys + 6 s stun around it
  // (projectile_range); moves onto the anchor tile when deployable (a tile of his own board) and not his own (a 从不混淆的方向
  // marker keeps his tile)
  // and returns at skill end — both 【移动】, i.e. free redeploys (Battle.moveRedeploy; the return empties his SP).
  // Knocked out while moved, he lies and redeploys on his deployment tile (Unit.downAtHome — the owner's decision of
  // 2026-10-07, a deliberate deviation from PRTS's "where it fell", DESIGN §25.17.3).
  // T1 本性的坚守: heal 100 (160 below 50 %) on every hit taken. T2 血脉的哺养: per kill +120 max HP / +30 ATK (×9),
  // other Abyssal Hunters +50 %. Module (elite): healing received ×1.2.
  // S1 必须促成的接触 (instant): the anchor lands on the best enemy of the skill range (beyond his own range, unblocked
  // first) and drags up to max_target enemies around it (RING1) in front of him (中等力度), atk_scale × ATK phys each;
  // a 捕网 — ground enemies only ([ASSUMED] like 雪雉's "不对空" net). S3's anchor blast has no such note: it hits air
  // units too [ASSUMED].
  // S2 必须维系的界限 (toggle, 持续时间无限): T1 ×talent_scale, block +1, max HP +, ATK +.
  chess_char_5_05_a: (bb, chess, def) => {
    const t0 = talent(chess, 0), t1 = talent(chess, 1), tb = traitBb(chess);
    const sid = selectedId(chess, def);
    const t0Scale = sid === 'skchr_ulpia_2' ? num(bb.talent_scale, 1) : 1;
    const tokenId = chess?.skill?.overrideTokenKey ?? def?.skill?.raw?.overrideTokenKey ?? 'token_10039_ulpia_block';
    const trig = def?.skill?.trigger?.grid ?? chess?.skill?.trigger?.customRangeGrid ?? [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6]];
    const reach = Math.max(1, ...trig.filter((p) => p[0] === 0).map((p) => p[1]));
    const radius = num(bb.projectile_range, 1.5);
    return {
      skills: lazySkills({
        skchr_ulpia_1: () => ({
          kind: instantKind(chess, def),
          onStart({ battle, unit }) {
            // "向前方扔出船锚": the ability's selector (charpack skchr_ulpia_1) is ground-only (_targetMotion 1) with
            // DIST_TO_SOURCE_DES (_postFilter 10): the farthest ground enemy in the skill grid (until r282: a heuristic —
            // beyond his reach, then unblocked, then his usual order)
            const list = enemiesInGrid(battle, unit, skillGrid(chess, def) ?? unit.rangeGrid)
              .sort((a, b) => dist(b, unit) - dist(a, unit) || a.spawnSeq - b.spawnSeq);
            // the anchor is a 捕网 (PRTS 备注 "实际效果为捕网而非拖拽"); 雪雉's 捕网 is "不对空" (PRTS 雪雉 备注) — [ASSUMED] the same
            // for this one: it never lands on or catches air units (FLY, 近地悬浮, 浮空)
            const main = list.find((e) => !e.isFlying);
            if (!main) return;
            const near = battle.foesInRadius(main.x, main.y, RING1).filter((e) => !e.isFlying && !e.s.flags.untargetable && !e.s.flags.sleep)
              .sort((a, b) => (a === main ? -1 : b === main ? 1 : 0) || dist(a, main) - dist(b, main) || a.spawnSeq - b.spawnSeq)
              .slice(0, Math.max(1, num(bb.max_target, 2)));
            const force = num(bb.force, 1);
            // [CUSTOM] (owner's request 2026-11-03: no fallbacks) the anchor is the skill's official projectile
            // projectile_chr_ulpia_s1 (bindings skills.skchr_ulpia_1.abilities proj: flight ulpia_skill_01_trail_01, reached
            // ulpia_skill_01_range_02) flown onto the enemy; 'anchor' stays as the landing marker, `nofx`
            battle.fx('shot', { x: main.x, y: main.y, id: unit.id, proj: 'projectile_chr_ulpia_s1', to: main.id });
            battle.fx('anchor', { x: main.x, y: main.y, id: unit.id, fromX: unit.x, fromY: unit.y, r: RING1, nofx: true });
            for (const e of near) {
              // "中等力度地拖拽至面前": the 捕网's pull uses the 拖拽 rules (PRTS 推与拉 §捕网 "力的大小：同拖拽") —
              // Battle.pullToFront, the official 力度 − 重量 pull
              battle.pullToFront(e, unit, force);
              if (e.alive) battle.dealDamage(unit, e, { amount: unit.s.atk * num(bb.atk_scale), type: 'phys', isSkill: true, tags: ['skill', 'anchorPull'] });
            }
          },
        }),
        skchr_ulpia_2: () => ({
          kind: 'toggle',
          mods: mods({ atkPct: num(bb.atk), hpPct: num(bb.max_hp), blockCnt: num(bb.block_cnt) }),
        }),
      }),
      skill: {
        kind: 'duration',
        mods: mods({ hpPct: num(bb.max_hp), atkPct: num(bb.atk) }),
        onStart({ battle, unit }) {
          // PRTS 备注 ② — the anchor's target: his own tile while he blocks an enemy (e.g. just after a 突袭 landing),
          // else the nearest tile ahead in the skill range (straight along his direction) with an enemy on it, else the
          // farthest one. His own tile is a candidate only while he blocks ("自身所在地块（仅阻挡敌人时）"); not taken: the
          // reading of the range's own tile (6-1 starts at [0,0]) as distance 0 for the second rule (a flyer over him)
          let stop = 0;
          if (!unit.blocking.some((e) => e.alive && e.blockedBy === unit)) {
            for (let d = 1; d <= reach; d++) {
              const [r, c] = frontOf(unit.tileR, unit.tileC, unit.dir, d);
              // the anchor stops at the field edge and in front of a ground obstacle (crates, roadblocks)
              if (!battle.grid.inRect(r, c) || battle.grid.isObstacle(r, c)) break;
              stop = d;
              if (battle.enemiesOnTiles([r * COLS + c], unit, { canHitFly: true }).length) break;
            }
          }
          const [sr, sc] = frontOf(unit.tileR, unit.tileC, unit.dir, stop);
          // [CUSTOM] (owner's request 2026-11-03: no fallbacks) the anchor is the skill's official projectile
          // projectile_chr_ulpia_s3 (bindings skills.skchr_ulpia_3.abilities AOEAttack proj: flight ulpia_skill_03_trail_01,
          // reached ulpia_skill_03_range_01; 15 tiles/s, _proj.json mv) flown to the landing tile; 'anchor' stays as the
          // landing marker, `nofx`
          // [CUSTOM 2026-11-22] (owner: "do both", the game's timing) skchr_ulpia_3 (battle/prefabs/[uc]skills.ab) is a combo
          // of two abilities: AOEAttack — clip Skill_3_Begin (1 s), the anchor thrown at its OnAttack (0.433 s), flying at
          // 15 tiles/s, its blast and stun where it lands — then RespawnEnd — clip Skill_3_End (0.333 s) under
          // ulpia_respawn_end (INVINCIBLE, SP_RECOVER_STOPPED, SKILL_NOT_ACTIVATABLE, BLOCK_FREE; immune to STUNNED /
          // FROZEN), whose cast end (event 3) redeploys him (RespawnCharacter). He makes no attack meanwhile.
          // Sounds: ON_ABILITY_START.skchr_ulpia_3.2 (p_atk_wtrbatnchr_s) as the throw begins, ON_ABILITY_ON (…fr_s) as it
          // flies, ON_PROJECTILE_REACH.projectile_chr_ulpia_s3 (p_imp_wtrbatnchr_s) as it lands
          const cast = (unit.mem.ulpiaCast = {});
          const live = () => unit.mem.ulpiaCast === cast && unit.alive && unit.deployed && unit.skill?.active;
          const flight = stop / ULPIA_S3_PROJ_SPEED;
          battle.addBuff(unit, { key: 'ulpia:s3cast', duration: ULPIA_S3_BEGIN + ULPIA_S3_END, flags: { disarm: true } });
          battle.fx('anchorThrow', { x: unit.x, y: unit.y, id: unit.id, nofx: true, sfx: ULPIA_S3_THROW_SFX[0] });
          battle.after(ULPIA_S3_THROW, () => {
            if (!live()) return;
            battle.fx('shot', { x: sc, y: sr, id: unit.id, proj: 'projectile_chr_ulpia_s3', t: flight, sfx: ULPIA_S3_THROW_SFX[1] });
          }, { owner: unit });
          battle.after(ULPIA_S3_THROW + flight, () => {
            if (!live()) return;
            battle.fx('anchor', { x: sc, y: sr, id: unit.id, fromX: unit.x, fromY: unit.y, r: radius, nofx: true, sfx: ULPIA_S3_REACH_SFX });
            for (const e of battle.foesInRadius(sc, sr, radius)) {
              battle.dealDamage(unit, e, { amount: unit.s.atk * num(bb.atk_scale), type: 'phys', isSkill: true, tags: ['skill', 'anchor'] });
              if (e.alive) battle.applyStatus(e, 'stun', { duration: num(bb.stun), source: unit });
            }
          }, { owner: unit });
          battle.after(ULPIA_S3_BEGIN, () => {
            if (!live()) return;
            // RespawnEnd: Skill_3_End (the client's 'anchorLeave' clip, render/app.js CLIP_ON_FX) under ulpia_respawn_end
            battle.fx('anchorLeave', { x: unit.x, y: unit.y, id: unit.id, nofx: true });
            battle.addBuff(unit, { key: 'ulpia:respawnEnd', duration: ULPIA_S3_END, flags: { invulnerable: true, noSp: true, noBlock: true } });
            battle.releaseBlocked(unit);
          }, { owner: unit });
          battle.after(ULPIA_S3_BEGIN + ULPIA_S3_END, () => { if (live()) respawn(); }, { owner: unit });
          const respawn = () => {
            // ③ 【移动】 — only a change of tile moves him and leaves the 从不混淆的方向 ("若目标地块不为当前地块，会在原地部署"): an
            // anchor on his own tile leaves him where he stands, no marker, nothing to return from [ASSUMED: the "tile one
            // beyond the landing" is not tried when the landing is his own tile]
            // [CUSTOM 2026-11-22] the anchor on his own tile: skchr_ulpia_3's RespawnEnd still redeploys him — RespawnCharacter
            // _canRespawnInPlace — in his S3_Respawn_A mode (its start effect ulpia_skill_03_bith_01, his official attacks of
            // that mode: `form`, render/ofx battle.js _formMode); the sim keeps him where he stands (nothing moves)
            if (stop === 0 && unit.alive) {
              unit.form = ULPIA_S3_FORM;
              battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, name: 'ulpia_skill_03_bith_01', form: ULPIA_S3_FORM });
            }
            if (stop === 0 || !unit.alive) return;
            // PRTS 备注: landing tile > the tile one beyond it > his own tile (a deployable, free, unreserved melee tile).
            // "可部署" is a tile his player may deploy on: his own board (Battle.onOwnBoard) — never the other half of a 联防 or
            // boss field nor a boss field's hand / 临时整备区 rows; a teammate's half stays closed to him even where the 突袭
            // landing may take it (Battle.onFieldBoard, DESIGN §26.1). Community report of 2026-10-06 (item 27) 「乌尔比安使用3技能会在
            // 联防阶段跳到红门后」: in a one-helper 联防 (escaped_single's enemies come out of the middle gate at col 10) an anchor
            // that met no enemy flew on to the right half, where no enemy ever walks, and he moved there for the whole skill
            const ok = ([r, c]) => (r !== unit.tileR || c !== unit.tileC) && battle.grid.inRect(r, c) && battle.onOwnBoard(unit.player, r, c) && battle.grid.canStand(r, c) && !battle.grid.isObstacle(r, c) && !battle.isReservedTile(r, c);
            const dest = [[sr, sc], frontOf(unit.tileR, unit.tileC, unit.dir, stop + 1)].find(ok);
            if (dest == null) return;
            const home = [unit.tileR, unit.tileC];
            // the 【移动】 is a redeploy on the new tile (Battle.moveRedeploy: a new deployment, deploy effects fire again,
            // no exit) that keeps the running skill — "【移动】后仅继承下列效果：技能进度、第二天赋叠加层数"; the rest of
            // his buffs are kept too (owner's deviation, DESIGN §22.3). The marker is deployed after the move (备注 ③)
            const fromX = unit.x, fromY = unit.y;
            if (!battle.moveRedeploy(unit, dest[0], dest[1]) || !unit.alive || !unit.skill?.active) return;
            // knocked out while moved, he lies and redeploys on his deployment tile (Battle._layBody) — the owner's decision
            // of 2026-10-07 (community report 28 「乌尔比安3技能期间死亡…应回到初始部署位复活」), a deliberate deviation from
            // PRTS's "where it fell" (帮助 「原地留下一个“倒地干员”」), for this 【移动】 only; the return or his next
            // deployment clears it
            unit.downAtHome = true;
            const marker = battle.spawnToken(unit, tokenId, home[0], home[1], { untargetable: true, kit: { skill: null, trait: { noAttack: true } } });
            // [CUSTOM 2026-12-09] (owner: "Audit every token against game install and wiki" — "Ok" to its fixes) 无敌, as
            // the game's token holds it (ulpia_block_passive: abnormal flags INVINCIBLE + ALLY_TARGET_FREE): no splash or
            // other damage reaches the marker
            if (marker) battle.addBuff(marker, { key: 'token:ulpiaBlock', flags: { invulnerable: true }, persist: true, allowDead: true });
            unit.mem.anchorHome = { r: home[0], c: home[1], marker };
            // [CUSTOM] (owner's request 2026-11-03: no fallbacks) the move is his S3_Respawn_A mode, whose begin effect is
            // ulpia_skill_03_bith_01 (bindings chars.char_4145_ulpia.modes.S3_Respawn_A.begin); 'teleport' stays `nofx`
            unit.form = ULPIA_S3_FORM;   // [CUSTOM 2026-11-22] (the in-place case above: his S3_Respawn_A mode)
            battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, name: 'ulpia_skill_03_bith_01', form: ULPIA_S3_FORM });
            battle.fx('teleport', { x: unit.x, y: unit.y, id: unit.id, fromX, fromY, nofx: true });
          };
        },
        onEnd({ battle, unit }) {
          const h = unit.mem.anchorHome;
          unit.mem.anchorHome = null;
          unit.mem.ulpiaCast = null;   // (a throw still under way: its later steps do nothing)
          // [CUSTOM 2026-11-22] out of his S3_Respawn_A mode with the skill (the return below, or knocked out)
          // (cleared on the next tick: the skill's own end event comes after onEnd, and the client must still see his form
          // then — its skill role has no Skill_3_End closing clip, render/units.js FORMS)
          const clear = () => { if (unit.form === ULPIA_S3_FORM || unit.form === ULPIA_RESTORE_FORM) { unit.form = null; battle.fx('teleport', { x: unit.x, y: unit.y, id: unit.id, form: null, nofx: true }); } };
          const unform = () => { if (unit.alive) battle.after(0, clear, { owner: unit }); else clear(); };
          if (!h || !unit.alive || !unit.deployed) unform();
          // the skill over with him standing: no longer moved by it (knocked out, the flag stays for Battle._layBody)
          if (unit.alive) unit.downAtHome = false;
          if (!h) return;
          if (h.marker && h.marker.alive) battle.retreat(h.marker, { reason: 'expired', permanent: true });
          if (unit.alive && unit.deployed) {
            // ④ 【返回】: a 【移动】 back to his tile "【返回】时将清空技力，但仍可以享受后续由其他效果提供的技力" — the SP is
            // emptied before the deploy effects of the return run (迅捷作战粮, 黄沙罗盘 … still give theirs, so do skillEnd
            // effects after it: 迅捷). Here in onEnd the skill's mods are still on (skills.js end) [ASSUMED: officially the
            // return comes "技能结束后"; none of the deploy effects that can reach him reads his stats]
            const fromX = unit.x, fromY = unit.y;
            // [CUSTOM] (owner's request 2026-11-03: no fallbacks) the return is his S3_Restore mode, begin effect
            // ulpia_skill_03_bith_01 (bindings chars.char_4145_ulpia.modes.S3_Restore.begin); 'teleport' stays `nofx`
            // [CUSTOM 2026-11-22] (owner: "do both") the return comes in his S3_Restore mode: its animator hooker swaps Born
            // for Skill_3_Back (charpack char_4145_ulpia) — the `form` the client's deploy clip reads (ofx deployClip)
            unit.form = ULPIA_RESTORE_FORM;
            battle.fx('teleport', { x: unit.x, y: unit.y, id: unit.id, form: ULPIA_RESTORE_FORM, nofx: true });
            if (battle.moveRedeploy(unit, h.r, h.c, { clearSp: true })) {
              battle.fx('ofx', { x: unit.x, y: unit.y, id: unit.id, name: 'ulpia_skill_03_bith_01' });
              battle.fx('teleport', { x: unit.x, y: unit.y, id: unit.id, fromX, fromY, nofx: true });
            }
            unform();
          } else {
            unform();
          }
        },
      },
      talents: [
        { install(battle, unit) { // 本性的坚守
          battle.on('damaged', (c) => {
            if (c.target !== unit || !on(unit) || unit.hp <= 0 || !(c.amount > 0) || c.type === 'element' || isHpLoss(c.dmg)) return; // (not a 流失)
            const v = (unit.hpRatio < num(t0.hp_ratio, 0.5) ? num(t0.value2) : num(t0.value1)) * (unit.skill?.active ? t0Scale : 1);
            if (v > 0) battle.heal(unit, unit, v, { self: true });
          }, { owner: unit });
        } },
        { install(battle, unit) { // 血脉的哺养
          battle.on('kill', (c) => {
            // CRU-Y stages 2/3: kills credited to any 深海猎人 count while Ulpianus is on the field.
            const hunterKill = num(t1.add_block_cnt_stack_cnt) > 0 && isOp(c.killer) && isAbyssal(c.killer);
            if ((c.killer !== unit && !hunterKill) || c.victim.side !== 'enemy' || !on(unit)) return;
            battle.addBuff(unit, { key: 'ulpia:blood', refresh: 'stack', maxStacks: Math.max(1, num(t1.max_stack_cnt, 9)), mods: mods({ hpFlat: num(t1.max_hp), atkFlat: num(t1.atk) }) });
            const threshold = num(t1.add_block_cnt_stack_cnt);
            if (threshold > 0 && unit.findBuff('ulpia:blood')?.stacks >= threshold) {
              battle.addBuff(unit, { key: 'ulpia:bloodBlock', mods: { blockCnt: num(t1.block_cnt) }, tags: ['talent'] });
            }
            const share = mods({ hpFlat: num(t1['ulpia_t_1[abyssal].max_hp']), atkFlat: num(t1['ulpia_t_1[abyssal].atk']) });
            if (!Object.keys(share).length) return;
            for (const a of battle.allies()) {
              if (a !== unit && isOp(a) && isAbyssal(a)) battle.addBuff(a, { key: 'ulpia:bloodShare', refresh: 'stack', maxStacks: Math.max(1, num(t1['ulpia_t_1[abyssal].max_stack_cnt'], 9)), mods: share });
            }
          }, { owner: unit });
        } },
      ],
      install(battle, unit) {
        // [CUSTOM 2026-11-22] S3's ulpia_respawn_end (the Skill_3_End before the redeploy): abnormalImmunes STUNNED, FROZEN
        battle.on('beforeStatus', (c) => {
          if (c.target === unit && (c.status === 'stun' || c.status === 'freeze') && unit.findBuff('ulpia:respawnEnd')) c.cancel = true;
        }, { owner: unit });
        // CRU-Y: all his damage against a blocked enemy is scaled, including anchor hits.
        const blockedScale = num(tb.damage_scale, 1);
        if (blockedScale !== 1) battle.on('hit', (c) => {
          if (c.source === unit && c.target?.side === 'enemy' && c.target.blockedBy) c.dmg.mul *= blockedScale;
        }, { owner: unit });
        if (num(tb.heal_scale) > 0) permBuff(battle, unit, 'ulpia:module', { healingTakenMul: num(tb.heal_scale) });
      },
    };
  },
};
