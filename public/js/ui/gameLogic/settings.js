// ui/gameLogic/settings.js — settings defaults and sanitising. Re-exported from ../gameLogic.js.

import { VOICE_LANGS, sanitizeVoiceOverrides } from '../../voicePrefs.js';
export { VOICE_LANGS } from '../../voicePrefs.js';

import { clamp, isObj } from './shared.js';
import { DEFAULT_HOTKEYS, sanitizeHotkeys } from './shortcuts.js';
import { GFX_DEFAULT, defaultPowerSaver, powerSaverOf, sanitizeGraphics } from '../../graphics.js';


// ---- settings ------------------------------------------------------------------------------------------------------

/**
 * The operator voice dubs (settings 语音语言): 'cn' 中文 (`audio.voice`, the default), 'jp' 日本語 (`audio.voiceJp`),
 * 'en' English (`audio.voiceEn`) and 'kr' 한국어 (`audio.voiceKr`), each falling back to the Chinese line it lacks
 * (public/js/audio.js voiceLine). Not tied to the interface language. `voiceNative` is the 本土语言 switch: an
 * operator who has `audio.voiceNative` speaks that dub unless their own override says otherwise.
 */


/**
 * The steps of 设置 →「文字大小」 (textSize): the interface text root `--t` of css/theme.css — 'sm' is the design's own
 * sizes (`--t: 1rem`), the others lift the phone's 40 px root by a floor and grow the desktop gently. Text only: the
 * layout root `1rem` (and with it the field camera, the detail card's side and the DOM fallback board) never moves.
 * [CUSTOM 2026-12-06] (owner: "remove medium text size as option, it does nothing. shift large extra L to medium large")
 * three steps — 小 'sm', 中 'lg', 大 'xl': the old 中 ('md', a floor of 64 px that a desktop's root already passes) is
 * gone and the two above it took the names below them; the stored ids stay, so a saved 大 / 特大 keeps its size (now
 * called 中 / 大) and a saved 'md' is 小.
 */
export const TEXT_SIZES = Object.freeze(['sm', 'lg', 'xl']);

/** keys: the in-match shortcuts' key map (ui/gameLogic/shortcuts.js; settings → 快捷键). voiceLang: VOICE_LANGS.
 *  voiceNative: the 本土语言 switch (default off). textSize: TEXT_SIZES (css/theme.css `--t`, applied by ui/settings.js
 *  applyTextSize). ammoEnergyCount: 设置「显示弹药与能量数量」 — the rounds left / the magazine under an ammo skill's
 *  bar and a 秘术师's stored attack energies as stored/cap (render/units.js). One switch for the old 「弹药数量」
 *  (`ammoCount`, PR #552) and 「秘术师能量」 (`mysticEnergy`, PR #636); off by default: the official HUD has neither
 *  number. A profile that still has either old key `true` migrates to on; those keys are not written back.
 *  [ASSUMED] a stored boolean `ammoEnergyCount` wins over the old keys, so turning the merged switch off stays off.
 *  bondTimers: selected-unit timed bond readouts (#746), off by default. [ASSUMED] Convenience HUD absent from
 *  the official game; maintainer approved 2026-10-18. Stored with the other preferences in sp.pref.settings.
 *  combatMetrics: 设置「作战统计」 (PR #618), off by default: the official HUD has no such panel.
 *  prepDeployFold: 设置「部署时收起商店」 — picking up a piece on the own prep board folds the shop and zooms
 *  (GitHub #602, PR #646). Default on (the 0.3.0 behaviour). Off: the pickup changes neither the shop's fold nor the
 *  camera. [ASSUMED] the label; only an explicit false turns it off (a missing or junk value stays on).
 *  powerSaver / gfx / resolution: [CUSTOM 2026-12-06] (owner: "remove graphics preset … one toggle named "Power Saver"")
 *  设置「省电模式」, the effective display features (省电模式's four and 界面动画 / GPU加速 / CPU多线程) and 设置「渲染分辨率」
 *  (public/js/graphics.js sanitizeGraphics, which also migrates a profile's old preset `graphics` / `gfxCustom` /
 *  `quality`; those keys are not written back). prepIdleHalf follows 省电模式 (POWER_SAVER): no switch of its own any more.
 *  fullscreenWakeLock: [CUSTOM 2026-12-06] (owner: "screen awake should be automatic detect device, if phone or soething
 *  always screen on, if pc then off") no switch either: true on a touch-first device (a phone, a tablet — the screen is
 *  kept awake in fullscreen, main.js), false on a desktop; a battle keeps the screen awake on both, as before.
 *  otherSkins: [CUSTOM 2026-12-06] (owner: "remove show other players outfits, always on") always true — the appearance
 *  another player chose is drawn (docs/SKINS.md); the 显示其他玩家的皮肤 switch is gone.
 *  liveArt: [CUSTOM 2026-11-28] 设置「播放动态立绘」, ON by default — an outfit's (or an operator's own 精英二) animated
 *  illustration plays where its full picture shows (ui/dynArt.js); off, the still picture alone.
 */
export const DEFAULT_SETTINGS = Object.freeze({ bgm: 0.6, sfx: 0.8, voice: 0.8, voiceLang: 'cn', voiceNative: false, voiceOverrides: Object.freeze({}), muted: false, damageNumbers: true, officialDamageNumbers: false, ammoEnergyCount: false, fullscreenWakeLock: false, bondTimers: false, combatMetrics: true, prepDeployFold: true, dynamicCamera: true, palmGuard: true, powerSaver: false, gfx: GFX_DEFAULT, resolution: 1, fpsCap: 0, prepIdleHalf: false, otherSkins: true, liveArt: true, textSize: 'sm', keys: DEFAULT_HOTKEYS });
/** [CUSTOM] (owner's request 2026-11-19) 设置「帧率上限」 choices: 0 = unlimited (render/fpsCap.js FPS_CAPS). */
// [CUSTOM 2026-12-06] (owner: "remove 45 90 fps options, change screen to native") 60, 120 and 0 = the screen's own rate
// (「原生」), last ("highest settings at the end lowest at left", 2026-11-26)
export const FPS_CAP_CHOICES = Object.freeze([60, 120, 0]);
/** Saved limits no longer offered → the nearest choice (144: the screen itself on the screens it was for). */
const FPS_CAP_MOVED = Object.freeze({ 30: 60, 45: 60, 72: 60, 90: 120, 144: 0 });

/**
 * Sanitize persisted settings. Retired keys `ammoCount` and `mysticEnergy` are read here and never returned.
 * @param {any} raw
 * @returns {{ bgm: number, sfx: number, voice: number, voiceLang: 'cn'|'jp'|'en'|'kr', voiceNative: boolean, voiceOverrides: Record<string, string>, muted: boolean, damageNumbers: boolean, officialDamageNumbers: boolean, ammoEnergyCount: boolean, fullscreenWakeLock: boolean, bondTimers: boolean, combatMetrics: boolean, prepDeployFold: boolean, dynamicCamera: boolean, palmGuard: boolean, graphics: string, gfx: Record<string, any>, gfxCustom: Record<string, any>|null, resolution: number, fpsCap: number, prepIdleHalf: boolean, otherSkins: boolean,
 *   textSize: 'sm'|'lg'|'xl', keys: Record<'buy'|'refresh'|'freeze'|'levelUp'|'retreat'|'sell'|'ready', string> }}
 */
export function sanitizeSettings(raw, touch) {
  const r = isObj(raw) ? raw : {};
  const g = sanitizeGraphics(r, touch);
  const saver = powerSaverOf(g.powerSaver);
  const vol = (v, d) => (Number.isFinite(v) ? clamp(Math.round(v * 100) / 100, 0, 1) : d);
  const out = {
    bgm: vol(r.bgm, DEFAULT_SETTINGS.bgm),
    sfx: vol(r.sfx, DEFAULT_SETTINGS.sfx),
    voice: vol(r.voice, DEFAULT_SETTINGS.voice),
    voiceLang: VOICE_LANGS.includes(r.voiceLang) ? r.voiceLang : DEFAULT_SETTINGS.voiceLang,
    // [CUSTOM 2026-11-26] (owner: "remove native in voice language. unnecessary") the 本土语言 switch is gone: always off
    voiceNative: false,
    voiceOverrides: sanitizeVoiceOverrides(r.voiceOverrides),
    // [CUSTOM] (owner's settings overhaul 2026-11-19) fixed, no switch any more: never muted, no ammo / energy counts, no bond
    // timers; 作战统计 always available (the bottom-left button opens and closes its panel)
    muted: false,
    damageNumbers: typeof r.damageNumbers === 'boolean' ? r.damageNumbers : DEFAULT_SETTINGS.damageNumbers,
    officialDamageNumbers: typeof r.officialDamageNumbers === 'boolean' ? r.officialDamageNumbers : false,
    ammoEnergyCount: false,
    bondTimers: false,
    combatMetrics: true,
    prepDeployFold: typeof r.prepDeployFold === 'boolean' ? r.prepDeployFold : true,
    // [CUSTOM 2026-11-26] (owner: "under gameplay, have a toggle for camera movement on interaction with operator and items and
    // tokens") 设置「动态镜头」 (default on): off, a selected piece is not framed and an open card / a pickup does not turn the
    // camera to the side (screens/game.js)
    dynamicCamera: typeof r.dynamicCamera === 'boolean' ? r.dynamicCamera : true,
    // [CUSTOM 2026-11-26] (owner: "add a accidental touch if possible, where putting hand across the screen won't trigger may
    // actions a lot of times") 设置「防误触」 (ui/palmGuard.js, default on): a hand on the screen triggers nothing
    palmGuard: r.palmGuard !== false,
    // [CUSTOM 2026-12-06] (owner: "package 60fps idl prep … into one toggle named "Power Saver"") 设置「省电模式」
    // (public/js/graphics.js POWER_SAVER) and the setting that follows it: 60 frames a second while preparation stands
    // still (render/fpsCap.js idleCap)
    powerSaver: g.powerSaver,
    prepIdleHalf: saver.prepIdleHalf,
    // [CUSTOM 2026-12-06] (owner: "screen awake should be automatic detect device, if phone or soething always screen on, if pc
    // then off. not in power saver package") by the device, no switch: the screen kept awake in fullscreen (main.js) on a
    // touch-first device, not on a desktop
    fullscreenWakeLock: touchDefault(touch),
    gfx: g.gfx,
    resolution: g.resolution,
    // (no saved limit: 60 on a touch-first device, the screen's own rate on a desktop — what the default presets set)
    fpsCap: FPS_CAP_CHOICES.includes(r.fpsCap) ? r.fpsCap : (Object.hasOwn(FPS_CAP_MOVED, r.fpsCap) ? FPS_CAP_MOVED[r.fpsCap] : (touchDefault(touch) ? 60 : DEFAULT_SETTINGS.fpsCap)),
    // [CUSTOM 2026-12-06] (owner: "remove show other players outfits, always on")
    otherSkins: true,
    // [CUSTOM 2026-11-28] 设置「播放动态立绘」: animated illustrations (ui/dynArt.js) — only an explicit false turns them off
    liveArt: r.liveArt !== false,
    textSize: TEXT_SIZES.includes(r.textSize) ? r.textSize : DEFAULT_SETTINGS.textSize,
    keys: sanitizeHotkeys(r.keys),
  };
  return out;
}

/** Whether the defaults are a touch-first device's (given, else asked of the device: graphics.js defaultPowerSaver). */
function touchDefault(touch) { return typeof touch === 'boolean' ? touch : defaultPowerSaver(); }
