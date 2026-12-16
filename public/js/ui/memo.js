// ui/memo.js — [CUSTOM 2026-12-16] (owner, Samsung A34: "in prep, it struggles when clicking") a panel that renders again
// only when what it is given changed. A tap that only opens or closes a card re-rendered the whole match screen — on the
// owner's phone 36–48 ms a tap, 183 of its ~300 components the shop bar's, none of which had changed.
//
//   * `stableMemo(Component)`: the props are compared one by one (Object.is; two Sets of the same members are equal);
//     a function prop never counts as a change — the panel is handed a stable stand-in that calls the caller's latest
//     function, so a skipped render never leaves it calling an old one. A function prop becoming null (or the reverse)
//     is a change.
//   * The panel's own state, its store subscriptions (useStore, useData) and its effects work as before: only the
//     renders its parent forces on it are skipped.

import { Component, h } from '../../vendor/preact.module.js';
import { useRef } from '../../vendor/hooks.module.js';

const sameSet = (a, b) => a instanceof Set && b instanceof Set && a.size === b.size && [...a].every((v) => b.has(v));

/** Whether two props objects would render the same (function props aside). */
export function sameProps(a, b) {
  if (a === b) return true;
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const k of keys) {
    if (k === 'children') { if (a.children !== b.children) return false; continue; }
    const x = a?.[k], y = b?.[k];
    if (Object.is(x, y)) continue;
    if (typeof x === 'function' && typeof y === 'function') continue;
    if (sameSet(x, y)) continue;
    return false;
  }
  return true;
}

/** `Comp` wrapped so a parent's render passes it by when its props are the same (sameProps). */
export function stableMemo(Comp) {
  class Pure extends Component {
    shouldComponentUpdate(next) { return !sameProps(this.props, next); }
    render(props) { return h(Comp, props); }
  }
  function Memo(props) {
    const latest = useRef(props);
    latest.current = props;
    const fns = useRef({});
    const out = {};
    for (const k of Object.keys(props)) {
      const v = props[k];
      out[k] = typeof v === 'function' && k !== 'children' ? (fns.current[k] ||= (...a) => latest.current[k]?.(...a)) : v;
    }
    return h(Pure, out);
  }
  Memo.displayName = `Memo(${Comp.displayName || Comp.name || 'Component'})`;
  return Memo;
}
