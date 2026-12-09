// ui/pillMenu.js — a small choice menu that opens from its button [CUSTOM: the owner's request of 2026-11-20 — the room's
// difficulty and version buttons open a drop-up menu in place of the 选择模拟协议 and 游戏版本 dialogs; the lobby's
// version chip opens the same menu downward].
//
//   PillMenu — the button (its content: the caller's children) and, while open, the list of choices above it (dir 'up')
//   or below it ('down'). Each choice is { id, label, color?, icon?, disabled?, hint? }; its color tints the row (the
//   difficulty colors, the version colors). The current choice is marked. A pick calls onPick(id) and closes the menu; a
//   click outside it or Esc closes it. `readOnly` keeps the button inert (another doctor's view of the host's choice);
//   `attrs` adds attributes to the button (data-version, aria-busy).
// Texts go through t() at the callers (docs/I18N.md).

import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html } from './components.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/**
 * @param {{ items: { id: string, label: any, color?: string, icon?: any, disabled?: boolean, hint?: string|null }[],
 *   current: string, onPick?: (id: string) => void, dir?: 'up'|'down', disabled?: boolean, readOnly?: boolean,
 *   class?: string, menuClass?: string, title?: string|null, label?: string|null, testid?: string, color?: string|null,
 *   attrs?: Record<string, any>|null, children?: any }} props
 */
export function PillMenu({ items, current, onPick, dir = 'up', disabled = false, readOnly = false, class: cls, menuClass, title = null,
  label = null, testid, color = null, attrs = null, children }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (root.current && !root.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    addEventListener('pointerdown', away);
    addEventListener('keydown', onKey, true);
    return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', onKey, true); };
  }, [open]);
  useEffect(() => { if (disabled || readOnly) setOpen(false); }, [disabled, readOnly]);
  const list = Array.isArray(items) ? items : [];
  return html`<span class=${cx('pmenu', `pmenu--${dir}`, open && 'is-open')} ref=${root}>
    <button type="button" ...${attrs || {}} class=${cx(cls, readOnly && 'is-ro', open && 'is-on')} disabled=${disabled} data-testid=${testid}
        style=${color ? `--pm-color:${color}` : undefined} title=${title || undefined} aria-label=${label || undefined}
        aria-haspopup=${readOnly ? undefined : 'listbox'} aria-expanded=${readOnly ? undefined : open ? 'true' : 'false'}
        onClick=${() => { if (!readOnly) setOpen((v) => !v); }}>
      ${children}
    </button>
    ${open ? html`<ul class=${cx('pmenu__list', menuClass)} role="listbox" data-testid=${testid ? `${testid}-menu` : undefined}>
      ${list.map((it) => {
        const on = it.id === current;
        return html`<li key=${it.id} role="option" aria-selected=${on ? 'true' : 'false'}>
          <button type="button" class=${cx('pmenu__item', on && 'is-on')} data-id=${it.id} style=${it.color ? `--pm-color:${it.color}` : undefined}
              disabled=${!!it.disabled} title=${it.hint || undefined}
              onClick=${() => { setOpen(false); if (!on) onPick?.(it.id); }}>
            ${it.icon ?? null}<span class="pmenu__label">${it.label}</span>
          </button>
        </li>`;
      })}
    </ul>` : null}
  </span>`;
}
