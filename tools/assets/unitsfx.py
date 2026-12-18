"""Official operator combat sounds per skill → public/assets/audio/_unitsfx.json (+ the files they need).

  python3 tools/assets/unitsfx.py <excel/audio_data.json> [--list] [--signals <projectile signals json>]

A projectile signs its banks with its own key, or the _overrideAudioSignal its prefab sets ([CUSTOM] --signals:
tools/ofx/projsignal.py — 荒芜拉普兰德's drones projectile_chr_whitw2_funnel_1 … _3 → projectile_chr_whitw2_funnel).

The game names an ability's sound banks by its signal id: battle.<EVENT>.<charId>.<ability>[.<mode index>] (the index
only for a mode with _addIndexToSignalId — 空弦's S3 mode → char_332_archet.attack.1), a skill's own ability by the
skill id (battle.ON_ABILITY_START.skchr_dusk_1) and a projectile by its key (battle.ON_PROJECTILE_HIT.projectile_chr_…).
The modes, their order, the skills' modes and the abilities' projectiles come from public/assets/ofx/_bindings.json
(tools/ofx/bindings.py); the mode a skill runs in follows battle.js _modeKey.

Out: { chars: { charId: { "<skill n, 0 = none running>": { start, on, hit, born, reach, proj } } } }, each a bank:
[[url or null (a chance of silence), weight, volume, delay, min pitch, max pitch], …] — start: ON_ABILITY_START (the swing begins), on:
ON_ABILITY_ON (the spell / shot goes off), hit: ON_ABILITY_HIT (the ability hits), born: ON_PROJECTILE_BORN, reach /
proj: ON_PROJECTILE_REACH / _HIT (the projectile lands), act: the skill's own non-attack ability (its activation),
drone: [CUSTOM] the hit of the mode's drone abilities (驭械术师: Funnel1 …, S1Funnel1 … — their projectiles' ON_PROJECTILE_HIT). --list prints the sound paths (under sound_beta_2) used.
"""
import json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
# [CUSTOM] (owner's report 2026-11-03: some skill sounds — 凛御银灰 S2 — should be much louder) the game's own mixer: each
# bank plays through its customMixerGroup, and the groups' default-snapshot volumes (MainMixer, sharedassets1.assets
# AudioMixerController; dB summed from the group up to Master's child, read 2026-11-03) set the loudness between
# kinds of sound — a skill's start (Battle_UI_Boost) is 5.7 dB over a normal attack (Battle_P_NAtk), an enemy's normal
# attack 6.6 dB under it. The client's volumes were tuned against operator attacks: the gain is over Battle_P_NAtk.
MIX_DB = {
    'Battle_P_NAtk': -9.3, 'Battle_P_NImp': -9.61, 'Battle_E_NAtk': -15.91, 'Battle_E_NImp': -13.89, 'Battle_P_Field': -11.6,
    'Battle_UI_Important': -4.38, 'Battle_Skill_Important': -6.64, 'Battle_UI_Boost': -3.62, 'Battle_BE_NImp': -9.84,
    'Battle_BE_NAtk': -9.42, 'Battle_P_SAtk': -7.5, 'Battle_P_SImp': -9.31, 'Battle_E_SAtk': -11.43, 'Battle_E_SImp': -10.12,
    'Battle_A_Global': -3.28, 'Fx_BattlenoUI': -3.28,
}


def mix_gain(group):
    db = MIX_DB.get(group)
    return 1.0 if db is None else round(10 ** ((db - MIX_DB['Battle_P_NAtk']) / 20), 3)


# [CUSTOM] the combos whose rounds ring their own start banks (charId → skill n → the signal of each round's ability)
STARTS = {'char_427_vigil': {3: ['attack.1', 'attack.2', 'attack.3']}}

OUT = os.path.join(ROOT, 'public', 'assets', 'audio', '_unitsfx.json')
BIND = os.path.join(ROOT, 'public', 'assets', 'ofx', '_bindings.json')
EVENTS = {'start': 'ON_ABILITY_START', 'on': 'ON_ABILITY_ON', 'hit': 'ON_ABILITY_HIT'}
PEVENTS = {'born': 'ON_PROJECTILE_BORN', 'reach': 'ON_PROJECTILE_REACH', 'proj': 'ON_PROJECTILE_HIT'}


def rel(asset):
    p = re.sub(r'^audio/sound_beta_2/', '', (asset or '').replace('\\', '/'), flags=re.I).lower()
    return (p if p.endswith('.mp3') else p + '.mp3') if p else None


ENEMY_NAMED = (
    'battle.ON_ABILITY_END.enemy_1112_emppnt.attack', 'battle.ON_ABILITY_END.enemy_1112_emppnt_2.attack',
    'battle.ON_PROJECTILE_HIT.projectile_enemy_emppnt',
    # [CUSTOM] (owner's report 2026-11-05) a prisoner's 解放 (enemies/archetypes.js LIBERTY_SFX): e_skill_unlock
    'battle.ON_BUFF_START.enemy_liberty[state]',
    # [CUSTOM] (owner's report 2026-11-07) 阿罗玛's talent lifting an enemy (kits/ops chess_char_4_10-aroma.js AROMA_LIFT_SFX):
    # aroma_t_1's PlayAudio signal `levitate` → p_atk_bublwlflat
    'battle.ON_CUSTOM_TRIGGER.levitate',
    # [CUSTOM] (owner's report 2026-11-11) 叙拉古's 6-member proc (bonds/core.js SIRACUSA_PROC_SFX): the bond buff's
    # PlayAudio signal `siracusa_ex_attack` → a_bat_xscthrtcl
    'battle.ON_CUSTOM_TRIGGER.siracusa_ex_attack',
    # [CUSTOM] (owner's report 2026-11-15) 卡西米尔's 6-member pulse (bonds/core.js KAZIMIERZ_PULSE_SFX): the hit buff's
    # audioSignal kazimierz_ex_attack → a_bat_kswdrn
    'battle.ON_BUFF_START.kazimierz_ex_attack',
    # [CUSTOM] (owner's report 2026-11-15) 卷心籽 lit / its blast, 灼藤's first-attack blast (enemies/element.js FTZLC_* / FTSJC_*)
    'battle.ON_ABILITY_START.enemy_10065_ftzlc.onfire', 'battle.ON_PROJECTILE_BORN.projectile_enemy_ftzlc',
    'battle.ON_CUSTOM_TRIGGER.enemy_ftsjc.aoe',
    # [CUSTOM] (owner's report 2026-11-15) 萨卡兹王庭军精锐术师's 死亡之眼 (enemies/element.js DEATH_EYE_SFX): its cast, each
    # tick of the line, the burst
    'battle.ON_ABILITY_START.enemy_1275_dwlock_2.DeathEye.1', 'battle.ON_PROJECTILE_HIT.projectile_enemy_dwlock_line',
    'battle.ON_PROJECTILE_HIT.projectile_enemy_dwlock_charge',
    # [CUSTOM 2026-12-06] (owner: "blaze alter has a fireball drop whenever the elemental burst fire procs") 烛煌's 熔点引爆
    # (kits/ops chess_char_5_03-blaze2.js): blaze2_t_1's PlayAudio signal `fire_ep_break` → p_imp_hcnsrfrbm
    'battle.ON_CUSTOM_TRIGGER.fire_ep_break',
)

SPINE_EV = 'battle.ON_SPINE_EVENT_TRIGGER.'
# [CUSTOM] (owner's report 2026-11-15: 灰毫's melee rang her gun) operators whose mode abilities sign their banks by their
# place in the mode (attack<mode>.<n>): checked one by one against audio_data — 灰毫's Default attack.0.1 BlockedMeleeAttack
# (p_imp_heavyshield_n), .0.2 RangedAttack (heavygun), .0.3 MeleeAttack
# ([CUSTOM] owner's report 2026-11-15: 焰尾 S3 rang her normal slash) 焰尾: Default attack.1 / .2 / .3 (Attack_T1+, Attack_T1,
# Attack), S3 attack.1.1 / .1.2 / .1.3 — no mode letter on Default; her place-signed banks come before the bare attack.1
# [CUSTOM] (owner's report 2026-11-15) enemy → (its ranged ability's signal, its melee one's): 萨卡兹骸骨拷打者 Attack / Combat
ENEMY_SPLIT = {'enemy_1364_spnaxe_2': ('attack', 'combat')}
# [CUSTOM 2026-11-27] (owner: "audit snow hunter, her s2 plays wrong sound") 雪猎: Default attack.0.1 Attack / .0.2
# ReloadAttack (p_atk_sncrbw_n wind-up, p_atk_sncrbwfr_n shot) — unsigned, her normal attack had no official row ('0') and
# rang only the manifest's wind-up file at the strike, never the shot going off
# [CUSTOM 2026-11-27] (owner: "fix the side bugs you found" — the 雪猎 audit's finding) 莱伊, the same gap: Default
# attack.0.1 Attack / .0.2 ReloadAttack ON (p_atk_sndshotgun_n, the shot) — unsigned, her normal attack had no official
# row ('0') and rang the manifest's attack, her reload's ON_ABILITY_START …attack.0.3 (p_atk_sndshotgun_nreload), at
# every shot; S2 attack.1.1 (…_h), S3 attack.4.1 (…_s, MODE_FOR)
PLACE_SIGNED = {'char_431_ashlok', 'char_420_flamtl', 'char_4211_snhunt', 'char_4117_ray'}
# [CUSTOM] the ability whose banks are the mode's attack sound, by name (焰尾: Attack — her T1 / T1+ abilities are the
# talent's double strikes after a dodge; the sim strikes with her plain attack)
MAIN_ABILITY = {'char_420_flamtl': 'Attack'}
# [CUSTOM] a skill whose mode the bindings do not tie to it (skills[…].modes empty): 灰毫 S2 runs her S2(U) / S2(D) /
# S2(LR) modes by facing (charpack S2(…) _replaceAnimPairs) — the three sign the same banks (attack.1 … .3: heavygun_h)
# ([CUSTOM 2026-11-27] 莱伊 S3 runs S3_Reload / S3_Attack and their _Down twins — skchr_ray_3 names none: its attacks are
# S3_Attack's, attack.4.1 / .4.2 → p_atk_sndshotgun_s, projectile_chr_ray_s3 → p_imp_sndshotgun_s; S2 is the S2 mode by
# name)
MODE_FOR = {'char_431_ashlok': {2: 'S2(LR)'}, 'char_4117_ray': {3: 'S3_Attack'}}


def main(src, listing=False, signals=None):
    d = json.load(open(src, encoding='utf-8'))
    SIG = json.load(open(signals)) if signals else {}
    psig = lambda k: SIG.get(k, k)
    banks = {b['name']: b for b in d.get('soundFXBanks') or []}
    alias = d.get('bankAlias') or {}
    if isinstance(alias, list):
        alias = {a.get('alias') or a.get('key'): a.get('name') or a.get('value') for a in alias if isinstance(a, dict)}
    used = set()

    def bank(name):
        # (the bank itself: its mixer group's gain goes into every entry, MIX_DB)
        for _ in range(4):
            if name in banks or name not in alias:
                break
            name = alias[name]
        b = banks.get(name)
        if not b or not b.get('sounds'):
            return None
        out = []
        for s in b['sounds']:
            p = rel(s.get('asset'))
            w = float(s.get('weight') or 0)
            if w <= 0:
                continue
            lo, hi = float(s.get('minVolume', 1) or 0), float(s.get('maxVolume', 1) or 0)
            if p:
                used.add(p)
            # [url, weight, volume, delay s, min pitch, max pitch] — this bank's own delay and pitch (the same file is
            # timed differently per operator: 普罗旺斯's crossbow wind-up waits 0.5 s, another's none)
            # [CUSTOM] 7th: the bank's mixer group's gain over a normal operator attack's (MIX_DB)
            out.append(['/assets/audio/sfx/' + p if p else None, round(w, 3), round((lo + hi) / 2, 3),
                        round(float(s.get('delay', 0) or 0), 3), round(float(s.get('minPitch', 1) or 1), 3),
                        round(float(s.get('maxPitch', 1) or 1), 3), mix_gain(b.get('customMixerGroup'))])
        return out if any(x[0] for x in out) else None

    bind = json.load(open(BIND))
    chars = {}
    for cid, r in bind['chars'].items():
        modes, order = r.get('modes') or {}, r.get('modeOrder') or []
        base = r.get('baseMode') if r.get('baseMode') in modes else 'Default'
        short = cid.split('_', 2)[2] if cid.count('_') >= 2 else cid

        def mode_of(n):
            if not n:
                return base
            if MODE_FOR.get(cid, {}).get(n) in modes:
                return MODE_FOR[cid][n]
            sr = bind['skills'].get(f'skchr_{short}_{n}')
            sn = f'S{n}'
            if sr is None or not sr.get('modes'):
                return sn if sn in modes else base
            names = [order[i] for i in sr['modes'] if i < len(order) and order[i] in modes]
            return sn if sn in names else next((x for x in names if x not in ('Default', base)), base)

        def sounds(mname, n):
            m = modes.get(mname) or {}
            idx = (r.get('sigIdx') or {}).get(mname)
            suffix = ''
            if idx and mname in order:
                i = order.index(mname)
                if i > 0 or idx > 1:
                    suffix = f'.{i}'
            e = {}
            # [CUSTOM] (user report 2026-10-25: 荒芜拉普兰德's drone hits rang her own shot's) the drones' own hit
            drone = None
            for a in m.get('abilities') or []:
                # ([CUSTOM] 2026-11-03: Funnel_0 / Funnel_1 too — 耶拉 S2's drones were silent)
                if a.get('proj') and re.search(r'funnel_?\d*$', a.get('name') or '', re.I):
                    drone = bank(f"battle.ON_PROJECTILE_HIT.{psig(a['proj'])}")
                    if drone:
                        break
            # ([CUSTOM] 2026-11-03: a mode with no sigIdx entry still signs by its index — 伺夜's S3 mode, attack.1)
            sufs = list(dict.fromkeys([suffix] + ([f'.{order.index(mname)}'] if mname in order and order.index(mname) > 0 else [])))
            abl = m.get('abilities') or []
            # [CUSTOM] (owner's report 2026-11-15: 灰毫's melee rang her gun) a mode of several abilities signs each by its
            # place too (attack<mode>.<n>, 1-based: 灰毫's Default — attack.0.1 BlockedMeleeAttack, .0.2 RangedAttack, .0.3
            # MeleeAttack); its ranged ability (the projectile) is the attack's sound, the melee one `melee` (below)
            # (only for the operators checked against their banks: PLACE_SIGNED)
            placed = cid in PLACE_SIGNED
            sub = (lambda a: [f'.{abl.index(a) + 1}'] if placed and len(abl) > 1 else [])
            main = MAIN_ABILITY.get(cid)
            # [CUSTOM 2026-12-06] (owner: "audit ines thoroughly against game install") a mode with a ranged ability AND a
            # melee Combat one signs its attack sound by the ranged one, whatever their order — the Combat one is `melee`
            # (below), as for a 领主 whose Attack comes first: 伊内丝's modes list Combat first, so her shots rang her
            # melee banks (…ines.combat — p_atk_insasn_n_2) instead of …ines.attack / projectile_chr_ines_normal
            split = any(a.get('proj') for a in abl) and any((a.get('name') or '').lower() == 'combat' and not a.get('proj') for a in abl)
            order_ab = sorted(abl, key=lambda x: 0 if x.get('proj') else 1) if (placed or split) else abl
            if main:
                order_ab = sorted(order_ab, key=lambda x: 0 if x.get('name') == main else 1)
            for a in order_ab:
                # its signal id: the ability's name, else "attack" (小满's S2 mode ability "S2" signs attack.1)
                got = {}
                for nm in dict.fromkeys([(a.get('name') or 'attack').lower(), 'attack']):
                    # (a place-signed ability: its place first — 焰尾 S3's attack.1.3 before the Default's attack.1)
                    pl = [x + y for x in (sufs or ['']) for y in sub(a)]
                    for sf in (pl + sufs if placed else sufs + pl):
                        sig = f"{cid}.{nm}{sf}"
                        got = {k: bank(f'battle.{ev}.{sig}') for k, ev in EVENTS.items()}
                        if any(got.values()):
                            break
                    if any(got.values()):
                        break
                if any(got.values()):
                    e = {k: v for k, v in got.items() if v}
                    if a.get('proj'):
                        for k, ev in PEVENTS.items():
                            b = bank(f"battle.{ev}.{psig(a['proj'])}")
                            if b:
                                e[k] = b
                    break
            # [CUSTOM] (owner's report 2026-11-13: "lappland's melee attacks are playing the sfx of her ranged attack") a mode
            # with a ranged ability AND a melee one (a 领主: 拉普兰德's Attack — projectile_whitew_atk — and Combat): the melee
            # ability's own banks (`melee`: battle.ON_ABILITY_*.char_140_whitew.combat — p_atk_sword_n / p_imp_sword_n; S2's
            # mode signs combat.1 — p_imp_katanawave_n), rung for the sim's melee swings ('swing' e[4] 1, 'atk' kind 'none')
            abil = m.get('abilities') or []
            if any(a.get('proj') for a in abil):
                for a in abil:
                    nm = (a.get('name') or '').lower()
                    # ([CUSTOM] 2026-11-15 and a 要塞's melee ability by its place: 灰毫's BlockedMeleeAttack, attack.0.1)
                    if a.get('proj') or not (nm == 'combat' or (placed and 'melee' in nm)):
                        continue
                    sigs = [f'{cid}.combat{sf}' for sf in sufs] if nm == 'combat' else [f'{cid}.attack{x}{y}' for x in (sufs or ['']) for y in sub(a)]
                    for sig in sigs:
                        got = {k: bank(f'battle.{ev}.{sig}') for k, ev in EVENTS.items()}
                        if any(got.values()):
                            e['melee'] = {k: v for k, v in got.items() if v}
                            break
                    break
            # the skill's own ability (charge / instant skills: battle.ON_ABILITY_*.skchr_…_n) while it is used
            if n:
                sid = f'skchr_{short}_{n}'
                own = {k: bank(f'battle.{ev}.{sid}') for k, ev in EVENTS.items()}
                attacks = any(x.get('anim') or x.get('proj') for x in (bind['skills'].get(sid) or {}).get('abilities') or [])
                if any(own.values()) and attacks:
                    e = {**e, **{k: v for k, v in own.items() if v}}
                elif any(own.values()):
                    # a skill whose own ability is no attack (小满 S2 — a mode switch): its sound is the activation's,
                    # played once as the skill starts (`act`), never on the attacks
                    e['act'] = own.get('start') or own.get('on') or own.get('hit')
                for a in (bind['skills'].get(sid) or {}).get('abilities') or []:
                    if a.get('proj'):
                        for k, ev in PEVENTS.items():
                            b = bank(f"battle.{ev}.{psig(a['proj'])}")
                            if b:
                                e[k] = b
                        break
            if drone:
                e["drone"] = drone
            # [CUSTOM] (owner's report 2026-11-03: 伺夜 S3's shots) `starts`: one start bank per round of a combo whose rounds
            # are the mode's abilities in turn (STARTS: 伺夜 S3 Attack_A / _B / _C sign attack.1 / .2 / .3 —
            # p_atk_vwgun_h_1 … _3); the client rings round k's (audio.js 'atk' e[5])
            fix = STARTS.get(cid, {}).get(n)
            if fix:
                st = [bank(f'battle.ON_ABILITY_START.{cid}.{x}') for x in fix]
                if all(st):
                    e['starts'] = st
                    e['start'] = st[0]
            return e

        entry = {}
        for n in range(0, 4):
            s = sounds(mode_of(n), n)
            if s:
                entry[str(n)] = s
        if entry:
            chars[cid] = entry
    # [CUSTOM] (owner's report 2026-11-15) enemies with a melee and a ranged attack ability (sim ai.js ENEMY_ATTACK_SPLIT):
    # their table like an operator's — the ranged ability's banks, `melee` the melee one's (audio.js: swing e[6] 1)
    for eid, (rng, mel) in ENEMY_SPLIT.items():
        e = {k: v for k, v in ((k, bank(f'battle.{ev}.{eid}.{rng}')) for k, ev in EVENTS.items()) if v}
        m = {k: v for k, v in ((k, bank(f'battle.{ev}.{eid}.{mel}')) for k, ev in EVENTS.items()) if v}
        if e and m:
            chars[eid] = {'0': {**e, 'melee': m}}
    # [CUSTOM] (user report 2026-10-24) every bank of a bound operator's own projectiles (battle.ON_PROJECTILE_*.<its
    # projRefs>), buffs (battle.ON_BUFF_*.<short>_…), abilities by signal id (battle.ON_ABILITY_*.<charId>.…) and skills'
    # own abilities (battle.ON_ABILITY_*.skchr_<short>_<n>), by bank
    # name: a sim event that names one (fx `sfx`) plays it — 蕾缪安 S3's shells landing (ON_PROJECTILE_REACH.
    # projectile_chr_lemuen_s3_attack), each lock (ON_BUFF_START.lemuen_s3_audio_triggered), her S3_End clip (attack.4)
    named = {}
    for cid, r in bind['chars'].items():
        short = cid.split('_', 2)[2] if cid.count('_') >= 2 else cid
        refs = set(r.get('projRefs') or [])
        # (and the signals they ring under; [CUSTOM] every projectile_chr_<short>_… bank of its own — the drones the
        # sim flies itself: 荒芜拉普兰德 S3's funnel_s3 / funnel_s3_attach)
        for k, v in bind['skills'].items():
            if k.startswith(f'skchr_{short}_'):
                refs |= set(v.get('projRefs') or [])
        for name in banks:
            parts = name.split('.', 2)
            if len(parts) < 3 or parts[0] != 'battle':
                continue
            key = parts[2]
            # ([CUSTOM] 2026-11-03: and its tokens' abilities — 伺夜 S2's gifted bite, token_10028_vigil_wolf.attack.1)
            if key.startswith('token_') and f'_{short}_' in key.split('.', 1)[0] + '_' and parts[1].startswith('ON_ABILITY_'):
                b = bank(name)
                if b:
                    named[name] = b
                continue
            if not ((parts[1].startswith('ON_PROJECTILE_') and (key in refs or key in {psig(x) for x in refs} or key.startswith(f'projectile_chr_{short}_'))) or key.startswith(f'{short}_')
                    or key.startswith(f'{cid}.') or key.startswith(f'skchr_{short}_')):
                continue
            b = bank(name)
            if b:
                named[name] = b
    # [CUSTOM] (owner's report 2026-11-03) the engine's cold-to-freeze buff c2e_* banks (ON_BUFF_SHOW_EFFECT.c2e_freeze:
    # e_skill_icefreeze_u), rung by the sim as a cold pair freezes (battle/status.js)
    for name in banks:
        parts = name.split('.', 2)
        if len(parts) == 3 and parts[0] == 'battle' and parts[2].startswith('c2e_'):
            b = bank(name)
            if b:
                named[name] = b
    # [CUSTOM] (owner's report 2026-11-04) enemy banks the sim rings by name (fx `sfx`, ENEMY_NAMED): 帝国炮火先兆者's lock beep as its
    # shell is aimed (ON_ABILITY_END …attack: e_atk_aim) and the shell's landing (ON_PROJECTILE_HIT.projectile_enemy_emppnt)
    for name in ENEMY_NAMED:
        b = bank(name)
        if b:
            named[name] = b
    # [CUSTOM] (owner's report 2026-11-14: 杰斯顿·威廉姆斯's revive was silent) the sounds an enemy's Spine clip rings
    # through its events (battle.ON_SPINE_EVENT_TRIGGER.<enemy>.<event>: 杰斯顿's Revive stone_gather / sword_in /
    # reborn_bomb, “自在”'s xi_reborn …) for the roster's enemies — played by render/units.js onSpineEvent
    roster = json.load(open(os.path.join(ROOT, 'data', 'enemies.json'), encoding='utf-8'))
    for name in banks:
        if name.startswith(SPINE_EV) and name[len(SPINE_EV):].split('.')[0] in roster:
            b = bank(name)
            if b:
                named[name] = b
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    json.dump({'chars': chars, 'named': named}, open(OUT, 'w'), separators=(',', ':'), sort_keys=True)
    if listing:
        for p in sorted(used):
            print(p)
    else:
        print(len(chars), 'operators;', len(used), 'sound files')


def add_skcom(src):
    """[CUSTOM 2026-11-23] (owner: "Ashlock s1 should have a generic skill sound activation I think. Verify") the shared
    skills (skcom_*: 攻击力强化·γ型 …) sign their activation by the skill id — battle.ON_SKILL_START.skcom_quickattack[3] /
    battle.ON_ABILITY_START.skcom_atk_up[3] (b_char_atkboost), the healing ones b_char_healboost — which main()'s
    skchr_<char>_<n> lookup never reaches: those skills started in silence (灰毫 S1, 斯卡蒂 S1 …). Adds each operator's
    skcom skill's bank to its skill entry as `act` (audio.js plays it once as the skill starts) in the existing
    _unitsfx.json, the rest of the file as it is:

      python3 tools/assets/unitsfx.py <excel/audio_data.json> --skcom
    """
    d = json.load(open(src, encoding='utf-8'))
    banks = {b['name']: b for b in d.get('soundFXBanks') or []}

    def bank(name):
        b = banks.get(name)
        if not b or not b.get('sounds'):
            return None
        out = []
        for x in b['sounds']:
            p = rel(x.get('asset'))
            w = float(x.get('weight') or 0)
            if w <= 0:
                continue
            lo, hi = float(x.get('minVolume', 1) or 0), float(x.get('maxVolume', 1) or 0)
            out.append(['/assets/audio/sfx/' + p if p else None, round(w, 3), round((lo + hi) / 2, 3),
                        round(float(x.get('delay', 0) or 0), 3), round(float(x.get('minPitch', 1) or 1), 3),
                        round(float(x.get('maxPitch', 1) or 1), 3), mix_gain(b.get('customMixerGroup'))])
        return out if any(y[0] for y in out) else None

    table = json.load(open(OUT, encoding='utf-8'))
    chars = table.setdefault('chars', {})
    added = []
    files = [os.path.join(ROOT, 'data', 'chess.json')]
    vdir = os.path.join(ROOT, 'data', 'versions')
    if os.path.isdir(vdir):
        files += sorted(os.path.join(vdir, v, 'chess.json') for v in os.listdir(vdir) if os.path.isfile(os.path.join(vdir, v, 'chess.json')))
    seen = set()
    for f in files:
        raw = json.load(open(f, encoding='utf-8'))
        recs = raw.get('chess', raw) if isinstance(raw, dict) else {}
        for c in (recs.values() if isinstance(recs, dict) else recs):
            cid = c.get('charId') if isinstance(c, dict) else None
            if not cid:
                continue
            for i, sk in enumerate(c.get('skills') or []):
                sid = sk.get('skillId') if isinstance(sk, dict) else None
                if not sid or not sid.startswith('skcom_') or (cid, i) in seen:
                    continue
                seen.add((cid, i))
                act = bank(f'battle.ON_SKILL_START.{sid}') or bank(f'battle.ON_ABILITY_START.{sid}')
                if not act:
                    continue
                entry = chars.setdefault(cid, {}).setdefault(str(i + 1), {})
                if entry.get('act') == act:
                    continue
                if 'act' in entry:   # (a skill whose own bank main() found keeps it)
                    continue
                entry['act'] = act
                added.append(f'{cid} S{i + 1} {sid}')
    json.dump(table, open(OUT, 'w'), separators=(',', ':'), sort_keys=True)
    print(len(added), 'skcom activations added')
    for x in added:
        print(' ', x)


# [CUSTOM 2026-12-18] (owner: "do them all, then notify me") the enemies' own sounds the sim rings by name (fx `sfx`):
# their talent abilities (enemies/helpers.js TALENT_SFX), the PlayAudio signals / ON_BUFF_START banks of the buffs and
# effects wired to them (enemies/*.js, bosses.js) — each checked against audio_data
ENEMY_NAMED_2 = (
    'battle.ON_ABILITY_START.enemy_1525_blkswb.T.Reborn', 'battle.ON_ABILITY_START.enemy_1525_blkswb.T.ClearSp',
    'battle.ON_ABILITY_START.enemy_1535_wlfmster.T.Reborn', 'battle.ON_ABILITY_CHECK_POINT.enemy_1535_wlfmster.T.Reborn',
    'battle.ON_ABILITY_START.enemy_1539_reid.T.Reborn', 'battle.ON_ABILITY_ON.enemy_1539_reid.T.Reborn',
    'battle.ON_ABILITY_START.enemy_10098_crhro.T.reborn', 'battle.ON_ABILITY_ON.enemy_10098_crhro.T.reborn',
    'battle.ON_ABILITY_START.enemy_1172_dugago.T.reborn', 'battle.ON_ABILITY_START.enemy_1172_dugago_2.T.reborn',
    'battle.ON_ABILITY_START.enemy_1288_duskls.T.Born', 'battle.ON_ABILITY_START.enemy_1288_duskls_2.T.Born',
    'battle.ON_ABILITY_START.enemy_1292_duskld.T.Born',
    'battle.ON_CUSTOM_TRIGGER.parrot_fly', 'battle.ON_CUSTOM_TRIGGER.hlegle_steal_bullet_audio',
    'battle.ON_CUSTOM_TRIGGER.enemy_cjhot_hit[audio]', 'battle.ON_CUSTOM_TRIGGER.acpupp_revive_1',
    'battle.ON_BUFF_START.enemy_acbunn[cute]', 'battle.ON_BUFF_START.enemy_acbunn[horror]', 'battle.ON_BUFF_START.duckmi_speed_up',
    'battle.ON_CUSTOM_TRIGGER.actrpa_t_1.shield_hit', 'battle.ON_CUSTOM_TRIGGER.acdums_audio[aoe]',
    'battle.ON_CUSTOM_TRIGGER.acdums_audio[passion]', 'battle.ON_CUSTOM_TRIGGER.acdums_audio[depassion]',
    'battle.ON_CUSTOM_TRIGGER.enemy_9023_acdums.switch_a', 'battle.ON_CUSTOM_TRIGGER.enemy_9023_acdums.switch_b',
    'battle.ON_CUSTOM_TRIGGER.achunt_line_damage.chain_hit', 'battle.ON_CUSTOM_TRIGGER.enemy_vtsk_skillRange',
    'battle.ON_BUFF_START.csdcr_skill[audio]', 'battle.ON_CUSTOM_TRIGGER.ymgtop_hit_audio',
    'battle.ON_BUFF_START.balloon_s[land]', 'battle.ON_CUSTOM_TRIGGER.smgrd_t_blackfog', 'battle.ON_CUSTOM_TRIGGER.smgrd_damage',
    'battle.ON_CUSTOM_TRIGGER.smgrd_damage_up', 'battle.ON_BUFF_START.enemy_lrrook_take_dmg',
    'battle.ON_BUFF_START.acstma_s_1[special_stun]', 'battle.ON_BUFF_START.acstmb_s_1[special_stun]',
    'battle.ON_CUSTOM_TRIGGER.acdums_audio[passion][delay]', 'battle.ON_CUSTOM_TRIGGER.acdums_audio[depassion][delay]',
    'battle.ON_ABILITY_END.enemy_10141_xdpeng_2.switch',
)


def add_enemy(src, table_path=None):
    """[CUSTOM 2026-12-18] (owner: "do them all, then notify me") The enemies' skill sounds: an enemy skill's ability signs
    its banks by the enemy and the skill's key (battle.ON_ABILITY_START.enemy_2052_smgia.StunAttack), which no table
    read — every enemy skill was cast in silence. Adds to the existing _unitsfx.json, the rest of the file as it is:
      `casts` { enemy id: [the bank its skill in data slot i rings as it is cast (START, else ON, else a numbered
                round's .1), or null] } — audio.js plays it on the sim's ['cast', id, slot]
      `named` the banks of ENEMY_NAMED_2 (the sim rings them by name)
    and prints the sound files they use that the asset plan (tools/assets/client-plan.json) does not list yet.

      python3 tools/assets/unitsfx.py <excel/audio_data.json> --enemy [<table>]
    """
    d = json.load(open(src, encoding='utf-8'))
    banks = {b['name']: b for b in d.get('soundFXBanks') or []}
    used = set()

    def bank(name):
        b = banks.get(name)
        if not b or not b.get('sounds'):
            return None
        out = []
        for x in b['sounds']:
            p = rel(x.get('asset'))
            w = float(x.get('weight') or 0)
            if w <= 0:
                continue
            if p:
                used.add(p)
            lo, hi = float(x.get('minVolume', 1) or 0), float(x.get('maxVolume', 1) or 0)
            out.append(['/assets/audio/sfx/' + p if p else None, round(w, 3), round((lo + hi) / 2, 3),
                        round(float(x.get('delay', 0) or 0), 3), round(float(x.get('minPitch', 1) or 1), 3),
                        round(float(x.get('maxPitch', 1) or 1), 3), mix_gain(b.get('customMixerGroup'))])
        return out if any(y[0] for y in out) else None

    path = table_path or os.path.join(ROOT, 'tools', 'assets', 'tables', '_unitsfx.json')
    table = json.load(open(path, encoding='utf-8'))
    named = table.setdefault('named', {})
    casts = {}
    roster = json.load(open(os.path.join(ROOT, 'data', 'enemies.json'), encoding='utf-8'))
    bind = json.load(open(os.path.join(ROOT, 'tools', 'ofx', 'tables', '_bindings.json'), encoding='utf-8'))['enemies']
    lower = {n.lower(): n for n in banks}

    def first(*cands):
        for c in cands:
            n = lower.get(c.lower())
            if n and bank(n):
                named[n] = bank(n)
                return n
        return None
    # [CUSTOM 2026-12-18] (owner: "anything else that isn't wired properly?") a skill's sounds are four banks, as the
    # game rings them: `start` as it is cast (ON_ABILITY_START), `on` as its shot / blow goes off (ON_ABILITY_ON),
    # `hit` as it hits (ON_ABILITY_HIT), `proj` as its projectile lands (ON_PROJECTILE_HIT / _REACH of the skill's own
    # projectile: 鼠王's SandStorm projectile_mousek_s2, “萨米的意志”'s Lasso) — each the plain bank, else its first round's
    for eid, e in sorted(roster.items()):
        r = bind.get(eid) or bind.get('_'.join(eid.split('_')[:3])) or {}
        row, any_ = [], False
        for sk in e.get('skills') or []:
            pk = sk.get('prefabKey') if isinstance(sk, dict) else None
            ent = None
            if pk:
                ab = lambda ev: first(f'battle.{ev}.{eid}.{pk}', f'battle.{ev}.{eid}.{pk}.1')
                sks = {k.lower(): v for k, v in (r.get('skills') or {}).items()}   # (暴鸰's data key 'boomb', its prefab's Boomb)
                pj = next((a.get('proj') for a in (sks.get(pk.lower()) or {}).get('abilities') or [] if a.get('proj')), None)
                ent = {'start': ab('ON_ABILITY_START'), 'on': ab('ON_ABILITY_ON'), 'hit': ab('ON_ABILITY_HIT'),
                       'proj': first(f'battle.ON_PROJECTILE_HIT.{pj}', f'battle.ON_PROJECTILE_REACH.{pj}') if pj else None}
                ent = {k: v for k, v in ent.items() if v} or None
            if ent:
                any_ = True
            row.append(ent)
        if any_:
            casts[eid] = row
    table['casts'] = casts
    # [CUSTOM 2026-12-18] (owner: "the water splash caster bounty enemy has no splash sound on attack, same with the water
    # aoe crab") an enemy's attack projectile lands with its own bank (battle.ON_PROJECTILE_HIT.projectile_enemy_tidmag:
    # 控潮术师's splash), which no table read — no enemy projectile made its landing sound. `projs` { enemy id: the
    # ON_PROJECTILE_HIT (else _REACH) bank of its base mode's attack projectile } — audio.js rings it at the impact
    projs = {}
    for eid in sorted(roster):
        r = bind.get(eid) or bind.get('_'.join(eid.split('_')[:3]))
        if not r:
            continue
        modes = r.get('modes') or {}
        base = r.get('baseMode') or 'Default'
        order = ([modes[base]] if base in modes else []) + [m for k, m in modes.items() if k != base]
        # (the attack projectile of its base mode, else of its first mode that has one — 暴鸰's S1 bomb …)
        pj = next((a.get('proj') for m in order for a in m.get('abilities') or [] if a.get('proj')), None)
        if not pj:
            continue
        got = [n for n in (f'battle.ON_PROJECTILE_HIT.{pj}', f'battle.ON_PROJECTILE_REACH.{pj}') if bank(n) and n not in ENEMY_NAMED]
        for n in got:
            named[n] = bank(n)
        if got:
            projs[eid] = got
    table['projs'] = projs
    print(len(projs), 'enemies with a projectile landing sound')
    for n in ENEMY_NAMED_2:
        b = bank(n)
        if b:
            named[n] = b
        else:
            print('  (no bank)', n)
    json.dump(table, open(path, 'w'), separators=(',', ':'), sort_keys=True)
    plan = json.load(open(os.path.join(ROOT, 'tools', 'assets', 'client-plan.json'), encoding='utf-8'))
    have = {f.get('rel') for f in plan.get('files') or []}
    print(sum(1 for r in casts.values() for x in r if x), 'enemy skill casts with a sound,', len(casts), 'enemies')
    for p in sorted(used):
        if 'audio/sfx/' + p not in have:
            print('NEW', p)


if __name__ == '__main__':
    a = sys.argv
    if '--enemy' in a:
        i = a.index('--enemy')
        add_enemy(a[1], a[i + 1] if len(a) > i + 1 else None)
    elif '--skcom' in a:
        add_skcom(a[1])
    else:
        main(a[1], '--list' in a, a[a.index('--signals') + 1] if '--signals' in a else None)
