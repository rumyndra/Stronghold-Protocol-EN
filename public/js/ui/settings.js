// Player settings (BGM/SFX/voice volume, the voice dub 语音语言, mute, damage numbers, the optional 弹药数量 under an ammo
// skill's bar — not in the official HUD, off by default, PR #552 —, the optional 作战统计 panel — off by default,
// PR #618 —, render quality, 文字大小, the
// shortcut keys): a tiny observable store persisted in localStorage (`sp.pref.settings`), applied to the audio manager
// and to the document on every change, plus the settings modal — which also holds the language switch (ui/lang.js; kept
// apart in `sp.pref.lang`; under it a note while the current language's pack is a machine translation,
// `_meta.machineTranslated`) and the 快捷键 section that rebinds the in-match shortcuts (the key map:
// ui/gameLogic/shortcuts.js; the community request 「快捷键可不可以自己设置」, the owner's decision of 2026-10-07) and
// 问题反馈, which copies the diagnostics of this page for a bug report (diag.js: the error log, this browser, optionally
// the battle on screen; nothing is uploaded). 素材存储 asks the browser to keep this site's storage, where an imported asset
// pack lives (assetCache.js), and 清理旧版本素材 deletes the imported copies this server's version no longer uses
// (assetPack.js pruneImportedAssets; both the maintainer's requests of 2026-10-17). The lobby and the room open it from a 设置 button next to 玩法说明
// (SettingsButton, GitHub #238); the title screen and the match have their own gear.
// 外观插件 (DESIGN §32 P1a, the design study's §7.5): a switch for each cosmetic plugin of scope `personal` the server's
// catalogue lists (content.js) — kept in this browser (`sp.pref.cosmetics`), never sent, seen by this player alone and
// never part of a battle; the section is left out when the server has none. The switched-on ones form a set like a
// room's (content.js personalSet): one another needs is on as 「自动」 and cannot be switched off alone, a switch that
// would make a conflict is refused with the room's message, and a chosen one left out (it conflicts now) says so.
//
// 文字大小 (textSize, applied by applyTextSize): the interface text root `--t` of css/theme.css — a phone clamps the
// layout root `1rem` at 40 px (theme.css), which left the .18rem body text at 7.2 CSS px while the browser's own font
// settings only inflate the glyphs inside fixed boxes (and page zoom is off: index.html's viewport, ui/device.js).
// Only font-size declarations read `--t`, so the board, the HUD bands the prep camera keeps clear and the detail
// card's side do not move — the field is sized from the host element's clientWidth (render/app.js).
// 异形屏适配 (ui/screenFit.js): imported here, ahead of main.js's first render, so the stored offsets are on at boot.
// [CUSTOM 2026-12-06] (owner's reorganisation) the groups are 通用 / 显示 / 音频 / 操作 / 高级; no 画面预设, 抗锯齿, 棋盘边缘平滑,
// 显示其他玩家的皮肤 or 全屏时保持屏幕常亮 rows; 省电模式 packages five display costs (public/js/graphics.js POWER_SAVER); every
// on / off setting is one switch (Toggle), every three-step one the three-place switch (Tri) — see SettingsModal.

import { useEffect, useLayoutEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html, Modal, Button, Icon, Tooltip, confirmDialog } from './components.js';
import { GIcon } from './gameComponents.js';
import { useStore, savePref, store } from '../store.js';
import { settingsStore } from './settingsStore.js';
export { settingsStore } from './settingsStore.js';
import { sanitizeSettings, HOTKEY_ACTIONS, DEFAULT_HOTKEYS, hotkeyLabel, rebindHotkey, isDefaultHotkeys, captureHotkey, VOICE_LANGS, TEXT_SIZES, FPS_CAP_CHOICES } from './gameLogic.js';
import { audio } from '../audio.js';
import { detectFeatures } from './device.js';
import { t, tc, N_ } from '../../../shared/i18n.js';
import { errorCount, currentBattle, diagnosticsText } from '../diag.js';
import { copyText } from './clipboard.js';
import { catalog, loadCatalog, cosmeticPlugins, installedCount, isPersonalCosmetic, personal, personalApplied, personalSet, pluginName, setPersonalPlugin } from '../content.js';
import { resolveThemeVars, themeVarsOf } from '../../../shared/plugins/theme.js';
import { setUiPlugin, uiPluginEntries, uiPlugins } from './uiPlugins.js';
import { UI_LIMITS } from '../../../shared/plugins/ui.js';
import { toast, describeError } from './toasts.js';
import { RESOLUTIONS, gfxOf, gfxFeaturePatch } from '../graphics.js';
import { ScreenFitSection } from './screenFit.js';
import { askPersistStorage, importSupport, storagePersisted } from '../assetCache.js';
import { assetImport, pruneImportedAssets } from '../assetPack.js';
import { setPerfHud, perfHudOn } from '../render/perfHud.js';
import { setFpsCap, setIdleHalf } from '../render/fpsCap.js';
import { setPalmGuardEnabled } from './palmGuard.js';   // [CUSTOM 2026-11-26] 设置「防误触」

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/**
 * 设置 →「文字大小」: put the step on <html data-text> — css/theme.css turns it into the text root `--t`
 * (`:root[data-text="md"] { --t: … }`), which every readable font-size reads; no layout value does. The attribute
 * (not an inline style) keeps the default in the stylesheet: without it — no JavaScript, an old saved profile, a
 * value a future version dropped — the page is the design's own sizes. Values outside TEXT_SIZES fall back to 小.
 * @param {'sm'|'md'|'lg'|'xl'} v
 */
export function applyTextSize(v) {
  const el = globalThis.document?.documentElement;
  if (el) el.dataset.text = TEXT_SIZES.includes(v) ? v : 'sm';
}

/** [CUSTOM 2026-11-26] 设置「界面动画」 off: the shop's decorative loops stop (css .sp-hud-still). */
function applyHudStill(s) {
  try { document.documentElement.classList.toggle('sp-hud-still', s?.gfx?.hudAnim === false); } catch { /* no document */ }
}

settingsStore.subscribe((s) => {
  savePref('settings', sanitizeSettings(s));
  audio.setVolumes(s);
  audio.setVoiceLang(s.voiceLang, s.voiceOverrides);
  audio.setVoiceNative(s.voiceNative);
  applyTextSize(s.textSize);
  setFpsCap(s.fpsCap);
  setIdleHalf(s.prepIdleHalf);   // [CUSTOM 2026-11-26] 设置「准备阶段闲置时半帧率」
  setPalmGuardEnabled(s.palmGuard);   // [CUSTOM 2026-11-26] 设置「防误触」 (ui/palmGuard.js)
  applyHudStill(s);
});
audio.setVolumes(settingsStore.get());
audio.setVoiceLang(settingsStore.get().voiceLang, settingsStore.get().voiceOverrides);
audio.setVoiceNative(settingsStore.get().voiceNative);
// before the first render (main.js boot renders after its imports ran): the stored step is on screen without a flash
applyTextSize(settingsStore.get().textSize);
setFpsCap(settingsStore.get().fpsCap);   // [CUSTOM] 设置「帧率上限」 (render/fpsCap.js), on before the first field draws
setIdleHalf(settingsStore.get().prepIdleHalf);   // [CUSTOM 2026-11-26] 设置「准备阶段闲置时半帧率」
setPalmGuardEnabled(settingsStore.get().palmGuard);   // [CUSTOM 2026-11-26] 设置「防误触」
applyHudStill(settingsStore.get());

/** @param {Partial<ReturnType<typeof sanitizeSettings>>} patch */
export function updateSettings(patch) {
  settingsStore.set(sanitizeSettings({ ...settingsStore.get(), ...patch }));
}

/** Preact hook: current settings. */
export const useSettings = () => useStore((s) => s, Object.is, settingsStore);

/**
 * The label of the key a rebindable shortcut has right now ('R', 'Space' …) — the HUD's key hints (shop bar, ready /
 * pause, underframe). Read at render: the game screen re-renders when the settings dialog closes.
 * @param {'buy'|'refresh'|'freeze'|'levelUp'|'retreat'|'sell'|'ready'} action
 */
export const hotkeyLabelOf = (action) => hotkeyLabel(settingsStore.get().keys?.[action]);

function Slider({ label, value, onInput, icon }) {
  const pct = Math.round(value * 100);
  return html`<label class="set-row">
    <span class="set-row__label"><${Icon} name=${icon} />${label}</span>
    <input class="set-range" type="range" min="0" max="100" step="5" value=${pct} style=${`--pct:${pct}%`}
      onInput=${(e) => onInput(Number(e.currentTarget.value) / 100)} />
    <span class="set-row__val num">${pct}</span>
  </label>`;
}

/**
 * [CUSTOM 2026-12-06] (owner: "for the packaged toggles, add a question mark that shows the details after its name. shows
 * when tapped on mobile or hovered on pc") the 「?」 after a packaged switch's name: what the switch covers, in the
 * project's tooltip — on hover or keyboard focus, and on a tap (Tooltip `tap`: a second tap, or one elsewhere, closes it).
 */
function Help({ name, text }) {
  return html`<${Tooltip} text=${text} tap=${true} placement="top" tipClass="set-help__tip">
    <button type="button" class="set-help" aria-label=${t('「{name}」包含的内容', { name })}>?</button>
  <//>`;
}

/**
 * A switch row — [CUSTOM 2026-12-06] (owner: "all toggles use the style of damage numbers switch") every on / off
 * setting of the dialog is this one. `help`: the details behind the 「?」 after its name (Help).
 */
function Toggle({ label, value, onChange, help = null, testid = null, first = false }) {
  // (`first`: the dialog's first control — it takes the opening focus (Modal's data-autofocus), which would otherwise go
  // to the 「?」 before it and open its details unasked)
  return html`<div class="set-row" data-testid=${testid}>
    <span class="set-row__label">${label}${help ? html`<${Help} name=${label} text=${help} />` : null}</span>
    <button type="button" class=${`set-toggle${value ? ' is-on' : ''}`} role="switch" aria-checked=${value ? 'true' : 'false'} aria-label=${label}
      data-autofocus=${first ? '' : undefined} onClick=${() => onChange(!value)}><i></i><span>${value ? tc('toggle', '开启') : tc('toggle', '关闭')}</span></button>
  </div>`;
}

/**
 * [CUSTOM 2026-12-06] (owner: "all three options use an extended version of that switch with a left middle right option,
 * clicking one will go right one and loop back to one from three") a setting of three steps: the switch with three
 * places — its knob left, middle or right, the step's name beside it; a click (Enter / Space) moves one to the right
 * and from the last back to the first. `choices`: [value, text] × 3, the lowest first.
 */
function Tri({ label, value, choices, onPick, testid = null }) {
  const at = Math.max(0, choices.findIndex(([v]) => v === value));
  const text = choices[at][1];
  return html`<div class="set-row" data-testid=${testid}>
    <span class="set-row__label">${label}</span>
    <button type="button" class=${`set-toggle set-toggle--tri is-at-${at}`} data-at=${at} aria-label=${`${label}: ${text}`}
      onClick=${() => onPick(choices[(at + 1) % choices.length][0])}><i></i><span>${text}</span></button>
  </div>`;
}

/**
 * 设置「渲染分辨率」 (public/js/graphics.js RESOLUTIONS): the share of the screen's own density. [CUSTOM 2026-11-26] (owner:
 * "change the current render resolutions to actual numbers, remove the hover over number") each step as its share.
 */
const resolutionLabel = (v) => `${Math.round(v * 1000) / 10}%`;

/**
 * [CUSTOM 2026-12-06] The details behind the 「?」 of the three packaged switches (Help): what each one covers, a line an
 * item (the tooltip keeps line breaks).
 */
const HELP = {
  powerSaver: () => [t('开启后：'), t('· 准备阶段画面静止时降到 60 帧'), t('· 棋盘动画每秒 30 帧'), t('· 商店机器人每秒 30 帧'), t('· 缓存棋盘的静止部分'), t('· 同一处的相同特效过多时淡出多余的'), t('· 角色动作与特效每秒最多计算 60 次，隔帧计算并平滑过渡')].join('\n'),
  gpuAccel: () => [t('交给显卡处理：'), t('· 单位模型的骨骼蒙皮'), t('· 特效的批量绘制与专用渲染器'), t('· 动态立绘的骨骼蒙皮')].join('\n'),
  cpuThreads: () => [t('放到后台线程处理：'), t('· 特效模拟'), t('· 战斗模型的姿势计算'), t('· 动态立绘的绘制')].join('\n'),
  // [CUSTOM 2026-12-07] (owner: "Sorry not low, lite") 精简特效 (public/js/graphics.js liteFx)
  liteFx: () => [t('开启后：'), t('· 官方特效使用游戏自带的低配版本'), t('· 没有低配版本的特效，粒子较多的持续喷射减半')].join('\n'),
};
/** The patch of one of the display switches with its own feature (界面动画 / GPU加速 / CPU多线程: graphics.js). */
const setGfx = (key, v) => updateSettings(gfxFeaturePatch(settingsStore.get(), key, v));
/**
 * 文字大小: one step of TEXT_SIZES (ui/gameLogic/settings.js) with its label — 小 is the design's own sizes, the others
 * raise the text root `--t` (css/theme.css) and with it every readable font-size; the board and the HUD's boxes stay.
 */
// [CUSTOM 2026-12-06] (owner: "remove medium text size as option, it does nothing. shift large extra L to medium large")
const TEXT_SCALES = [['sm', N_('小')], ['lg', N_('中')], ['xl', N_('大')]];
/**
 * 语音语言: each dub named in its own language, like the interface language switch (ui/lang.js) — the owner's
 * 「中文 / 日本語 / English / 한국어」; VOICE_LANGS order. Each name is that language's own script.
 * The 本土语言 switch beside them is a separate boolean (voiceNative), not a fifth global dub.
 */
const VOICE_LANG_NAMES = { cn: '中文', jp: '日本語', en: 'English', kr: '한국어' }; // i18n-ignore
const VOICE_LANG_TAGS = { cn: 'zh', jp: 'ja', en: 'en', kr: 'ko' };
/** The rebindable shortcuts' names (msgids), by action. */
const HOTKEY_NAMES = { buy: N_('购买鼠标指向的商品'), refresh: N_('刷新商店'), freeze: N_('冻结 / 解冻商店'), levelUp: N_('升级调度中心'), retreat: N_('撤退干员（选中优先）'),
  sell: N_('出售干员（选中优先）'), ready: N_('准备就绪 / 暂停（独立模拟）') };

/**
 * 快捷键: each shortcut with its key. Click its key (or Enter / Space on it) and press the new one: Esc cancels (the
 * dialog stays open), Tab leaves, a key held with Ctrl / Alt / ⌘ or one the interface keeps is refused, a key another
 * shortcut has is swapped — the line under the list says what happened; 恢复默认 restores the keys of 0.1.4. Esc
 * (cancel / close) is fixed. On a touch-only device the section says the keys need a keyboard and folds the list (an
 * attached keyboard still uses it).
 * @param {{ keys: Record<string, string>, touchUi: boolean }} props
 */
function HotkeySection({ keys, touchUi }) {
  const [waiting, setWaiting] = useState(null); // the action waiting for its new key
  const [note, setNote] = useState(null);       // { text, warn }: the result line
  // a layout effect: the key listener is on as soon as the key shows that it waits (an Esc right after the click must
  // end the wait, never reach the dialog's own Esc)
  useLayoutEffect(() => {
    if (!waiting) return undefined;
    const name = t(HOTKEY_NAMES[waiting]);
    const onKey = (e) => {
      const r = captureHotkey(e);
      if (r.kind === 'leave') { setWaiting(null); return; } // Tab: the focus moves on
      // ahead of the dialog's own Esc (it stays open), a focused button's Enter / Space and every other key handler
      e.preventDefault();
      e.stopImmediatePropagation();
      if (r.kind === 'ignore') return;
      const cur = settingsStore.get().keys;
      if (r.kind === 'cancel') {
        setWaiting(null);
        setNote({ text: t('已取消，「{action}」仍是 {key}', { action: name, key: hotkeyLabel(cur[waiting]) }) });
        return;
      }
      if (r.kind === 'refuse') {
        setNote({ warn: true, text: r.reason === 'modifier' ? t('快捷键只能是单个按键，不能搭配 Ctrl、Alt 或 ⌘')
          : t('{key} 不能设为快捷键：Esc、Tab、Enter、方向键和功能键留给界面使用', { key: r.name }) });
        return;
      }
      const res = rebindHotkey(cur, waiting, r.code);
      updateSettings({ keys: res.keys });
      setWaiting(null);
      const key = hotkeyLabel(r.code);
      setNote({ text: res.swapped
        ? t('「{action}」已改为 {key}；「{other}」原来用 {key}，已换成 {old}', { action: name, key, other: t(HOTKEY_NAMES[res.swapped]), old: hotkeyLabel(res.keys[res.swapped]) })
        : t('「{action}」已改为 {key}', { action: name, key }) });
    };
    // a press anywhere but the waiting key ends the wait (another key starts its own)
    const onDown = (e) => { if (!(e.target instanceof Element) || !e.target.closest('.set-key.is-waiting')) setWaiting(null); };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    return () => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('pointerdown', onDown, true); };
  }, [waiting]);

  const status = note ? note.text : waiting ? t('请按下「{action}」的新按键（Esc 取消）', { action: t(HOTKEY_NAMES[waiting]) }) : '';
  const list = html`<ul class="set-keys__list">
    ${HOTKEY_ACTIONS.map((a) => {
      const on = waiting === a;
      const label = hotkeyLabel(keys?.[a]);
      return html`<li key=${a} class="set-keys__row">
        <span class="set-keys__name">${t(HOTKEY_NAMES[a])}</span>
        <button type="button" class=${cx('set-key', on && 'is-waiting')} data-action=${a} aria-pressed=${on ? 'true' : 'false'}
          aria-label=${t('更改「{action}」的快捷键（当前：{key}）', { action: t(HOTKEY_NAMES[a]), key: label })}
          onClick=${() => { setNote(null); setWaiting((w) => (w === a ? null : a)); }}>
          ${on ? html`<span class="set-key__wait">${t('按下新按键…')}</span>` : html`<kbd>${label}</kbd>`}
        </button>
      </li>`;
    })}
    <li class="set-keys__row is-fixed">
      <span class="set-keys__name">${t('取消 / 关闭')}</span>
      <span class="set-key is-fixed"><kbd>Esc</kbd><small>${t('不可更改')}</small></span>
    </li>
  </ul>
  <p class=${cx('set-keys__note', note?.warn && 'is-warn')} role="status" aria-live="polite">${status}</p>`;
  return html`<section class="set-keys" aria-labelledby="set-keys-title">
    <div class="set-keys__head">
      <span class="set-row__label" id="set-keys-title">${t('快捷键')}</span>
      <${Button} variant="ghost" size="sm" icon="refresh" class="set-keys__reset" disabled=${isDefaultHotkeys(keys)}
        onClick=${() => { setWaiting(null); updateSettings({ keys: DEFAULT_HOTKEYS }); setNote({ text: t('已恢复默认快捷键') }); }}>${t('恢复默认')}<//>
    </div>
    ${touchUi ? html`<details class="set-keys__more"><summary>${t('查看 / 更改快捷键')}</summary>${list}</details>` : list}
  </section>`;
}

/** Where a report goes: the upstream issue tracker (shown as text the player can select; a link may open nothing). */
export const ISSUES_URL = 'https://github.com/sganggs/Stronghold-Protocol/issues';

/**
 * 问题反馈: copy the diagnostics of this page (diag.js) for a GitHub issue — the errors recorded since the page opened,
 * this browser and device, where the player is, and, switched on by default while a battle is on screen, that battle's
 * spec (the dev tools replay it). Player names, the room code and the token are replaced; nothing is uploaded. Laid out
 * like 快捷键 above it (a head with its button, a hint, the result line); the battle switch is the settings' Toggle, and
 * when the clipboard refuses (some in-app browsers), the report is shown selected in a box styled like 干员调配's 导出.
 */
/** The result line of 复制诊断信息, by outcome (msgids: translated when shown, so a language switch reaches it). */
const DIAG_NOTES = { copied: N_('已复制诊断信息，可以粘贴到 GitHub issue 中'), refused: N_('无法写入剪贴板，请手动复制下面的内容') };

function DiagSection() {
  const [attach, setAttach] = useState(true);
  const [note, setNote] = useState(null);       // 'copied' | 'refused' | null: the result line
  const [manual, setManual] = useState(null);   // the report, when the clipboard refused it
  const [meter, setMeter] = useState(() => perfHudOn());
  const boxRef = useRef(null);
  // the box opens selected for a manual copy, scrolled to its first line (select() leaves it at the end)
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (manual && el) { el.focus(); el.select(); el.scrollTop = 0; }
  }, [manual]);
  const n = errorCount();
  const battle = currentBattle();
  const copy = async () => {
    const text = diagnosticsText({ state: store.get(), settings: settingsStore.get(), attachBattle: attach && !!battle, personal: personalApplied() });
    const ok = await copyText(text);
    setManual(ok ? null : text);
    setNote(ok ? 'copied' : 'refused');
  };
  return html`<section class="set-diag" aria-labelledby="set-diag-title">
    <div class="set-keys__head">
      <span class="set-row__label" id="set-diag-title">${t('问题反馈')}</span>
      <${Button} variant="ghost" size="sm" icon="copy" class="set-diag__copy" data-testid="diag-copy" onClick=${copy}>${t('复制诊断信息')}<//>
    </div>
    <div class="set-diag__meta">
      <span class="set-diag__stat">${t('已记录的错误')}<b class=${cx('set-diag__count num', n > 0 && 'is-warn')} data-testid="diag-count">${n}</b></span>
      <span class="set-diag__url">${ISSUES_URL.replace(/^https:\/\//, '')}</span>
    </div>
    ${battle ? html`<${Toggle} label=${t('附上本场战斗')} value=${attach} onChange=${setAttach} />
` : null}
    ${/* [CUSTOM] (owner's report 2026-11-13) a frame meter for a phone without developer tools (render/perfHud.js) */ ''}
    ${/* [CUSTOM] (owner's settings overhaul 2026-11-19) named for what it draws: the frame times as bars */ ''}
    <${Toggle} label=${t('帧时间图')} value=${meter} onChange=${(v) => { setPerfHud(v); setMeter(!!v); }} />
    ${note ? html`<p class=${cx('set-keys__note', note === 'refused' && 'is-warn')} role="status" aria-live="polite">${t(DIAG_NOTES[note])}</p>` : null}
    ${manual ? html`<textarea ref=${boxRef} class="set-diag__text" data-testid="diag-text" spellcheck=${false} readOnly
      aria-label=${t('诊断信息')} value=${manual}></textarea>` : null}
  </section>`;
}

/**
 * 外观插件 (see the header): the server's cosmetic plugins of scope `personal`, each with its switch; nothing when there
 * is none. The catalogue is fetched again when the section opens (a plugin dropped in meanwhile shows) — on a server that
 * has plugins only (content.js installedCount: a server without any is never asked for it).
 */
function CosmeticSection() {
  const cat = useStore((s) => s, Object.is, catalog);
  const ids = useStore((s) => s.ids, Object.is, personal);
  const installed = useStore(installedCount);
  useEffect(() => { if (installed) loadCatalog({ force: true }); }, [installed]);
  const entries = installed ? cosmeticPlugins(cat.plugins, 'personal') : [];
  const list = entries.filter(isPersonalCosmetic);
  // ([CUSTOM 2026-12-06] 显示其他玩家的皮肤 is gone — always on — and 播放动态立绘 moved to 显示: nothing here without a plugin)
  if (!list.length) return null;
  const set = personalSet(ids, entries);
  const applied = new Set(set.order);
  const auto = new Set(set.auto);
  const winners = resolveThemeVars(set.order.map((id) => {
    const p = entries.find((x) => x.id === id);
    return { id, vars: themeVarsOf(p) };
  }));
  const flip = (id, on) => { const r = setPersonalPlugin(id, on); if ('error' in r) toast(describeError(r.error), 'warn'); };
  return html`<section class="set-plugins" aria-labelledby="set-plugins-title" data-testid="personal-plugins">
    <div class="set-keys__head">
      <span class="set-row__label" id="set-plugins-title">${t('外观插件')}</span>
    </div>
    ${winners.map((w) => html`<p key=${w.name} class="set-hint set-theme-win">${t('{token} 由「{name}」生效', { token: w.name, name: pluginName(list.find((p) => p.id === w.pluginId) || { id: w.pluginId }) })}</p>`)}
    ${list.map((p) => {
      // on: applied (chosen, or 「自动」: another one needs it) — or chosen but left out now (a conflict): switch it off
      const skipped = set.skipped.includes(p.id);
      const on = applied.has(p.id) || skipped;
      const isAuto = auto.has(p.id);
      return html`<div key=${p.id} class="set-row" data-plugin=${p.id}>
        <span class="set-row__label">${pluginName(p)}${isAuto ? html` <span class="plugrow__badge">${t('自动')}</span>` : null}
          ${skipped ? html`<span class="set-hint is-warn">${t('与其他已开启的插件冲突或缺少所需插件，没有生效')}</span>` : null}</span>
        <button type="button" class=${`set-toggle${on ? ' is-on' : ''}`} role="switch" aria-checked=${on ? 'true' : 'false'} aria-label=${pluginName(p)}
          disabled=${isAuto && !ids.includes(p.id)} onClick=${() => flip(p.id, !on)}><i></i><span>${on ? tc('toggle', '开启') : tc('toggle', '关闭')}</span></button>
      </div>`;
    })}
  </section>`;
}

/**
 * 界面插件 (DESIGN §32.8): each loaded ui plugin of scope `personal`, switched on in this browser only
 * (`sp.pref.ui-plugins`). It cannot play the match and it does not change what anyone else sees.
 */
function UiPluginSection() {
  const cat = useStore((s) => s, Object.is, catalog);
  const ids = useStore((s) => s.ids, Object.is, uiPlugins);
  const installed = useStore(installedCount);
  useEffect(() => { if (installed) loadCatalog({ force: true }); }, [installed]);
  const list = installed ? uiPluginEntries(cat.plugins) : [];
  if (!installed || (cat.status !== 'ready' && !list.length && !ids.length)) return null;
  if (!list.length && !ids.length) return null;
  const onIds = new Set(ids);
  const flip = (id, on) => {
    const r = setUiPlugin(id, on);
    if (!r.error) return;
    toast(r.error === 'PLUGIN_LIMIT' ? t('最多同时开启 {n} 个界面插件', { n: UI_LIMITS.maxPlugins }) : describeError(r.error), 'warn');
  };
  return html`<section class="set-plugins" aria-labelledby="set-ui-plugins-title" data-testid="ui-plugins">
    <div class="set-keys__head">
      <span class="set-row__label" id="set-ui-plugins-title">${t('界面插件')}</span>
    </div>
    ${!list.length ? html`<p class="set-hint">${t('本服务器没有可开启的界面插件')}</p>` : list.map((p) => {
      const on = onIds.has(p.id);
      return html`<div key=${p.id} class="set-row" data-plugin=${p.id}>
        <span class="set-row__label">${pluginName(p)}</span>
        <button type="button" class=${`set-toggle${on ? ' is-on' : ''}`} role="switch" aria-checked=${on ? 'true' : 'false'} aria-label=${pluginName(p)}
          onClick=${() => flip(p.id, !on)}><i></i><span>${on ? tc('toggle', '开启') : tc('toggle', '关闭')}</span></button>
      </div>`;
    })}
  </section>`;
}

/**
 * Settings modal.
 * @param {{ open: boolean, onClose: Function }} props
 */
/**
 * 素材存储: the 导入素材包 dialog asks for persistent storage once, as an import ends (ui/assetImport.js); this button asks
 * again whenever the player wants, and the line under it says what the browser answers now (navigator.storage.persisted).
 * Chrome and Edge decide silently from their own signals, Firefox asks the player; neither answer outlives a manual clear
 * of the site's data. StorageManager exists only in a secure context: on plain http to a LAN IP the line says so and
 * there is no button. Laid out like 问题反馈 below it.
 */
const PERSIST_NOTES = {
  on: N_('已持久保存：存储空间不足时，浏览器不会自动清掉导入的素材。'),
  off: N_('未持久保存：存储空间不足时，浏览器可能清掉导入的素材。'),
  refused: N_('浏览器没有同意。Chrome 和 Edge 会根据本站的使用情况自行决定，常用或安装为应用后更容易同意，可以之后再试。'),
  insecure: N_('需要通过 https 或 localhost 打开本站，才能申请持久保存。'),
  unsupported: N_('这个浏览器不支持持久保存。'),
};
/** The result line of 清理旧版本素材 (msgids: translated when shown). */
const PRUNE_NOTES = {
  done: N_('已清理 {n} 个旧版本文件。'),
  none: N_('没有需要清理的旧版本文件。'),
  failed: N_('读不到服务器的素材清单，没有删除任何文件。'),
};

function StorageSection() {
  const [state, setState] = useState(null);  // a PERSIST_NOTES key, null while the browser is asked
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    const unknown = () => (globalThis.isSecureContext ? 'unsupported' : 'insecure');
    storagePersisted().then((kept) => { if (live) setState(kept === null ? unknown() : kept ? 'on' : 'off'); });
    return () => { live = false; };
  }, []);
  const ask = async () => {
    setBusy(true);
    const kept = await askPersistStorage();
    setBusy(false);
    setState(kept === null ? 'unsupported' : kept ? 'on' : 'refused');
  };
  const askable = state === 'on' || state === 'off' || state === 'refused';
  // 清理旧版本素材: only where an import can exist (a secure context with Cache Storage), never while one runs
  const [importing, setImporting] = useState(() => ['reading', 'importing'].includes(assetImport.get().phase));
  useEffect(() => assetImport.subscribe((s) => setImporting(['reading', 'importing'].includes(s.phase))), []);
  const [pruning, setPruning] = useState(false);
  const [pruned, setPruned] = useState(null); // { kind: 'done' | 'none' | 'failed', n }
  const prune = async () => {
    const ok = await confirmDialog({ title: t('清理旧版本素材'), text: t('删除这台浏览器里、当前服务器版本已经用不到的导入素材；仍在使用的会保留。'), okText: t('清理') });
    if (!ok) return;
    setPruning(true);
    try {
      const r = await pruneImportedAssets();
      setPruned(r.removedFiles > 0 ? { kind: 'done', n: r.removedFiles } : { kind: 'none' });
    } catch {
      setPruned({ kind: 'failed' });
    } finally { setPruning(false); }
  };
  return html`<section class="set-storage" aria-labelledby="set-storage-title" data-testid="storage-section">
    <div class="set-keys__head">
      <span class="set-row__label" id="set-storage-title">${t('素材存储')}</span>
      <span class="set-storage__actions">
        ${importSupport().ok ? html`<${Button} variant="ghost" size="sm" icon="refresh" data-testid="storage-prune" disabled=${pruning || importing}
          loading=${pruning} onClick=${prune}>${t('清理旧版本素材')}<//>` : null}
        ${askable ? html`<${Button} variant="ghost" size="sm" icon="shield" data-testid="storage-persist" disabled=${state === 'on' || busy}
          loading=${busy} onClick=${ask}>${state === 'on' ? t('已持久保存') : t('申请持久保存')}<//>` : null}
      </span>
    </div>
    ${state ? html`<p class=${cx('set-keys__note', state !== 'on' && state !== 'off' && 'is-warn')} role="status" aria-live="polite"
      data-testid="storage-note">${t(PERSIST_NOTES[state])}</p>` : null}
    ${pruned ? html`<p class=${cx('set-keys__note', pruned.kind === 'failed' && 'is-warn')} role="status" aria-live="polite"
      data-testid="storage-prune-note">${t(PRUNE_NOTES[pruned.kind], { n: pruned.n })}</p>` : null}
  </section>`;
}

export function SettingsModal({ open, onClose }) {
  const s = useSettings();
  const g = gfxOf(s);
  const [tested, setTested] = useState(false);
  const [touchUi] = useState(() => detectFeatures().coarse && !detectFeatures().fine);
  // [CUSTOM 2026-12-06] (owner: "I want reorganized. general, display, audio, controls, advanced in this order") the groups
  // — 通用 / 显示 / 音频 / 操作 / 高级 — with no explanations in the rows (the packaged switches' 「?」 aside). Since the
  // overhaul of 2026-11-19: 静音, 显示弹药与能量数量, 盟约效果剩余时间 and 作战统计 have no switch (ui/gameLogic/settings.js
  // fixes them). Since 2026-12-06: no 画面预设 (省电模式 packages what its presets cut), no 抗锯齿 / 棋盘边缘平滑 (always
  // smoothed), no 显示其他玩家的皮肤 (always shown); every on / off setting is the same switch (Toggle), every setting of
  // three steps the three-place switch (Tri); 语音语言, of four, keeps its buttons
  const group = (title, body) => html`<section class="set-group"><h3 class="set-group__title">${title}</h3>${body}</section>`;
  return html`<${Modal} open=${open} onClose=${onClose} title=${t('设置')} width="min(11rem, 94vw)"
                        actions=${html`<${Button} variant="primary" icon="check" onClick=${onClose}>${t('完成')}<//>`}>
    <div class="set-list">
      ${/* [CUSTOM] (owner's decision 2026-11-16) English only: no language row (ui/lang.js FORCED_LANG) */ null}
      ${group(t('通用'), html`
        ${/* [CUSTOM 2026-12-06] (owner) 省电模式: 准备阶段闲置时60帧, 棋盘动画 流畅, 棋盘缓存, 官方特效叠加 淡出多余
          in one switch (public/js/graphics.js POWER_SAVER); 全屏时保持屏幕常亮 has no switch: by the device (gameLogic/settings.js) */ ''}
        <${Toggle} label=${t('省电模式')} testid="power-saver" first=${true} help=${HELP.powerSaver()} value=${s.powerSaver} onChange=${(v) => updateSettings({ powerSaver: v })} />
        <${Toggle} label=${t('部署时收起商店')} value=${s.prepDeployFold} onChange=${(v) => updateSettings({ prepDeployFold: v })} />
        ${/* [CUSTOM 2026-11-26] (owner: "a toggle for camera movement on interaction with operator and items and tokens, you
          can come up with a fitting name") 动态镜头: the camera framing a selected piece and turning aside for its card */ ''}
        <${Toggle} label=${t('动态镜头')} value=${s.dynamicCamera} onChange=${(v) => updateSettings({ dynamicCamera: v })} />`)}
      ${group(t('显示'), html`
        ${/* [CUSTOM 2026-11-26] (owner: "highest settings at the end lowest at left") from the lowest to the highest */ ''}
        <${Tri} label=${t('渲染分辨率')} testid="render-scale" value=${s.resolution}
          choices=${[...RESOLUTIONS].reverse().map((v) => [v, resolutionLabel(v)])} onPick=${(v) => updateSettings({ resolution: v })} />
        ${/* [CUSTOM 2026-12-06] (owner: "remove 45 90 fps options, change screen to native, remove the bracket details") */ ''}
        <${Tri} label=${t('帧率上限')} testid="fps-cap" value=${s.fpsCap}
          choices=${FPS_CAP_CHOICES.map((n) => [n, n ? String(n) : t('原生')])} onPick=${(n) => updateSettings({ fpsCap: n })} />
        <${Tri} label=${t('文字大小')} testid="text-size" value=${s.textSize}
          choices=${TEXT_SCALES.map(([id, label]) => [id, t(label)])} onPick=${(id) => updateSettings({ textSize: id })} />
        ${/* [CUSTOM 2026-11-26] (owner: "can the animated avatars just be hud animations toggle?") the avatars, the shop robot,
          the shop's decorative loops */ ''}
        <${Toggle} label=${t('界面动画')} testid="gfx-hudAnim" value=${g.hudAnim !== false} onChange=${(v) => setGfx('hudAnim', v)} />
        ${/* [CUSTOM 2026-12-07] (owner: "can you make a low quality setting" — "Sorry not low, lite") the official effects'
          light versions (public/js/graphics.js liteFx, render/ofx/player.js liteOf) */ ''}
        <${Toggle} label=${t('精简特效')} testid="gfx-liteFx" help=${HELP.liteFx()} value=${g.liteFx === true} onChange=${(v) => setGfx('liteFx', v)} />
        ${/* [CUSTOM 2026-11-28] 播放动态立绘 (owner: "there are live 2d skins as well" — [CUSTOM 2026-12-06] "l2d move to display"):
          an outfit's, or an operator's own 精英二, animated illustration plays where its full picture shows (ui/dynArt.js) */ ''}
        <${Toggle} label=${t('播放动态立绘')} testid="live-art" value=${s.liveArt !== false} onChange=${(v) => updateSettings({ liveArt: v })} />
        <${Toggle} label=${t('显示伤害数字')} value=${s.damageNumbers} onChange=${(v) => updateSettings({ damageNumbers: v })} />
        <${Toggle} label=${t('官方伤害数字')} value=${s.officialDamageNumbers} onChange=${(v) => updateSettings({ officialDamageNumbers: v })} />
        <${ScreenFitSection} />`)}
      ${group(t('音频'), html`
        <${Slider} label=${t('背景音乐')} icon="play" value=${s.bgm} onInput=${(v) => updateSettings({ bgm: v })} />
        <${Slider} label=${t('干员语音')} icon="mic" value=${s.voice} onInput=${(v) => updateSettings({ voice: v })} />
        <${Slider} label=${t('音效')} icon="signal" value=${s.sfx}
                   onInput=${(v) => { updateSettings({ sfx: v }); if (!tested) { setTested(true); setTimeout(() => setTested(false), 400); audio.sfx('click'); } }} />
        <div class="set-row">
          <span class="set-row__label">${t('语音语言')}</span>
          ${/* [CUSTOM 2026-11-26] (owner: "remove native in voice language. unnecessary") the 本土语言 switch is gone */ ''}
          <div class="set-voice">
            <div class="set-seg" role="radiogroup" aria-label=${t('语音语言')} data-testid="voice-lang">
              ${VOICE_LANGS.map((id) => html`<button key=${id} type="button" role="radio" aria-checked=${s.voiceLang === id ? 'true' : 'false'}
                lang=${VOICE_LANG_TAGS[id]} class=${s.voiceLang === id ? 'is-on' : ''} onClick=${() => updateSettings({ voiceLang: id })}>${VOICE_LANG_NAMES[id]}</button>`)}
            </div>
          </div>
        </div>`)}
      ${group(t('操作'), html`
        ${/* [CUSTOM 2026-11-26] (owner: "add a accidental touch if possible, where putting hand across the screen won't trigger may
          actions a lot of times") 防误触 (ui/palmGuard.js): touch screens only */ ''}
        ${touchUi ? html`<${Toggle} label=${t('防误触')} value=${s.palmGuard} onChange=${(v) => updateSettings({ palmGuard: v })} />` : ''}
        <${HotkeySection} keys=${s.keys} touchUi=${touchUi} />`)}
      ${group(t('高级'), html`
        ${/* [CUSTOM 2026-12-05] (owner: "have one toggle for GPU acceleration, includes all the gpu effects skinning and stuff" /
          "also have one toggle for CPU Multi-Threading, includes all cpu workers and stuff") public/js/graphics.js gpuAccel, cpuThreads */ ''}
        <${Toggle} label=${t('GPU加速')} testid="gfx-gpuAccel" help=${HELP.gpuAccel()} value=${g.gpuAccel !== false} onChange=${(v) => setGfx('gpuAccel', v)} />
        <${Toggle} label=${t('CPU多线程')} testid="gfx-cpuThreads" help=${HELP.cpuThreads()} value=${g.cpuThreads !== false} onChange=${(v) => setGfx('cpuThreads', v)} />
        <${CosmeticSection} />
        <${UiPluginSection} />
        <${StorageSection} /><${DiagSection} />`)}
    </div>
  <//>`;
}

/**
 * The 设置 button of the lobby and the room (GitHub #238 — before it the settings were reachable only from the title
 * screen and a running match): the twin of the 玩法说明 button (ui/guide.js GuideButton), with the settings modal behind it
 * (mounted only while open). The same modal as the title screen's and the match's: nothing in it is match-only.
 * `square`: the gear alone (the lobby's top bar), the name stays title / aria-label — like GuideButton's.
 * @param {{ class?: string, size?: 'sm'|'md'|'lg'|'xl', variant?: string, label?: string, square?: boolean }} props
 */
export function SettingsButton({ class: cls, size = 'sm', variant = 'ghost', label = t('设置'), square = false, placement = 'bottom' }) {
  const [open, setOpen] = useState(false);
  // the gear's turn: 0 none yet, else a counter whose parity says which way (odd: opening, even: closing)
  const [turn, setTurn] = useState(0);
  const toggle = (next) => { if (next === open) return; setTurn((n) => n + 1); setOpen(next); };
  const wrapRef = useRef(null);
  // [CUSTOM 2026-11-22] (owner: "the reroll and remove ai buttons are also not effected by the blur and are drawing over
  // the settings menu") 设置 is drawn where its button is: while it is open every positioned ancestor with a z-index of
  // its own (the room's top row, the hub's toolbar …) rises to the window's layer, so nothing else on the screen is
  // painted over its veil; put back as it closes
  useLayoutEffect(() => {
    if (!open) return undefined;
    const raised = [];
    for (let el = wrapRef.current?.parentElement; el && el !== document.body; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (cs.position !== 'static' && cs.zIndex !== 'auto') { raised.push([el, el.style.zIndex]); el.style.zIndex = 'var(--z-modal)'; }
    }
    return () => { for (const [el, z] of raised) el.style.zIndex = z; };
  }, [open]);
  const modal = open ? html`<${SettingsModal} open=${true} onClose=${() => toggle(false)} />` : null;
  if (square) {
    // [CUSTOM 2026-11-22] (owner: "for settings icon, it looks thicker and larger than the other two buttons beside it …
    // make it white be default like the other two. when hovering over it, have the text "settings" in a box under it …
    // remove the white generic browser popup … when the gear is clicked or tapped, do a little spin animation and turn it
    // green"; then "when the settings menu pops up, it blurs everything else. make the settings button an exception, and
    // when the settings menu closes, make the reverse animation") the toolbar's square gear: the line gear of its
    // neighbours, white, the project's tooltip (no native title); opening turns it half a turn and green, closing turns it
    // back and white; while 设置 is open it stands above the window's blurred veil (is-open: z-index over --z-modal) and a
    // press on it closes 设置
    const dir = turn === 0 ? null : turn % 2 === 1 ? 'is-spin' : 'is-unspin';
    return html`<span ref=${wrapRef} class=${cx('settings-btn-wrap', open && 'is-open')}><${Tooltip} text=${t('设置')} placement=${placement}>
        <${Button} variant=${variant} size=${size} square=${true} class=${cx('settings-btn', 'settings-btn--line', open && 'is-open', cls)}
          aria-label=${t('设置')} aria-pressed=${open ? 'true' : 'false'} data-testid="settings-btn" onClick=${() => toggle(!open)}>
          <span key=${turn} class=${cx('btn__icon', 'settings-btn__gear', dir)} aria-hidden="true"><${Icon} name="gear" /></span>
        <//>
      <//></span>
      ${modal}`;
  }
  return html`<${Button} variant=${variant} size=${size} square=${square} class=${cx('settings-btn', cls)} onClick=${() => setOpen(true)}
      title=${t('设置')} aria-label=${t('设置')} data-testid="settings-btn"><${GIcon} name="gear" class="btn__icon" />${label}<//>
    ${modal}`;
}
