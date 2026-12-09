// ui/versionPicker.js — the official version switch (DESIGN §35.23, M1; versions.js): the lobby's chip.
//
//   * VersionSwitch — the chip at the lobby's top right (screens/lobby.js, before 恢复本机对局): only when the server
//     enables other versions (welcome.versions); the version the lobby shows (this browser's choice) and, while the page
//     loads or checks its data, how far it is (载入中 n%) or that it failed (校验失败 · 重试). A server that enables one
//     version only, not 第二期下半, shows it as a plain tag (nothing to choose). A tap opens a drop-down menu of the
//     versions (ui/pillMenu.js) [CUSTOM: the owner's request of 2026-11-20, in place of the 游戏版本 dialog]; a pick is
//     this browser's choice at once (setLobbyVersion). The room's version pill opens the same menu upward
//     (screens/room.js).
// Texts go through t() (docs/I18N.md). [ASSUMED] The existing book glyph represents an archived event period;
// the room's version controls use the same glyph.

import { html, Icon, Spinner } from './components.js';
import { PillMenu } from './pillMenu.js';
import { useStore } from '../store.js';
import { contentSet, retryContentSet } from '../content.js';
import { DEFAULT_VERSION, lobbyVersion, setLobbyVersion, versionColor, versionLabel } from '../versions.js';
import { t } from '../../../shared/i18n.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/** The load state of a version on this page, as the chip shows it ('' when its data is on screen or not needed). */
export function versionLoadText(c, id) {
  if (!c || c.kind !== 'version' || c.version !== id) return '';
  if (c.status === 'loading') return t('载入中 {pct}%', { pct: c.total > 0 ? Math.min(100, Math.floor((c.loaded / c.total) * 100)) : 0 });
  if (c.status === 'failed') return t('校验失败');
  return '';
}

/** The lobby's chip (see the header). */
export function VersionSwitch() {
  const versions = useStore((s) => s.versions);
  const current = useStore(lobbyVersion);
  const c = useStore((s) => s, Object.is, contentSet);
  if (!Array.isArray(versions) || !versions.length) return null;
  const load = versionLoadText(c, current);
  const failed = c.kind === 'version' && c.version === current && c.status === 'failed';
  const loading = c.kind === 'version' && c.version === current && c.status === 'loading';
  // one version only (not 第二期下半): what the server plays, nothing to choose
  if (versions.length === 1) {
    return html`<span class="verchip verchip--ro" data-testid="version-switch" data-version=${current} title=${t('本服务器的游戏版本')}>
      <${Icon} name="book" /><span class="verchip__label">${versionLabel(current)}</span>${load ? html`<small class="verchip__state">${load}</small>` : null}
    </span>`;
  }
  return html`<span class="verchip-wrap">
    <${PillMenu} dir="down" class=${cx('verchip', current !== DEFAULT_VERSION && 'is-other', failed && 'is-failed')} testid="version-switch"
        items=${versions.map((v) => ({ id: v.id, label: versionLabel(v.id), color: versionColor(v.id) }))} current=${current}
        color=${versionColor(current)} onPick=${setLobbyVersion} title=${t('切换大厅版本（只影响本机）')}
        attrs=${{ 'data-version': current, 'aria-busy': loading ? 'true' : 'false' }}>
      <${Icon} name="book" /><span class="verchip__k">${t('版本')}</span><span class="verchip__label">${versionLabel(current)}</span>
      ${loading ? html`<${Spinner} size="sm" />` : null}${load ? html`<small class="verchip__state">${load}</small>` : null}
    <//>
    ${failed ? html`<button type="button" class="verchip__retry" data-testid="version-retry" onClick=${retryContentSet}>${t('重试')}</button>` : null}
  </span>`;
}
