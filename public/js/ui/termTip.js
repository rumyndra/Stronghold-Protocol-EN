// ui/termTip.js — [CUSTOM 2026-11-22] (owner: "for the blue text like Paralysis, i can't actually click on it … i think its
// supposed to bring up a tooltip … that explains what that status effect is") the game's glossary card of a keyword term
// (`<$id>…</>` in a game text: ui/richText.js `term`): tapping the blue word opens its official name and description
// (data/terms.json, tools/build-terms.mjs — gamedata_const termDescriptionDict, in the language shown) beside it; the next
// press anywhere closes it.
//
//   termEntry(id, lang)        → { name, desc } | null   (the language's official text, else zh_CN)
//   openTermTip(id, anchorEl)  opens the card for term `id` next to `anchorEl` (closes any other)
//   closeTermTip()
//
// The card is a plain element on <body> (not inside the screen), so the screen's own outside-press listeners (detail card,
// bond popup) never see a press on it; its text goes in as text nodes (rich-text styles as classes: ui/richText.js).

import { data } from '../data.js';
import { parseRichText, rtClassName } from './richText.js';

let card = null;
let unlisten = null;
let skipAnchor = null;

/** The glossary entry of term `id` in language `lang` (data/terms.json): the official translation, else zh_CN. */
export function termEntry(id, lang = data.locale(), terms = data.get('terms')?.terms) {
  const rec = terms && typeof id === 'string' ? terms[id] : null;
  if (!rec) return null;
  const tr = lang && lang !== 'zh' ? rec.i18n?.[lang] ?? null : null;
  const name = tr?.name || rec.name;
  const desc = tr?.desc || rec.desc;
  return name || desc ? { name: name || '', desc: desc || '' } : null;
}

export function closeTermTip() {
  if (unlisten) { unlisten(); unlisten = null; }
  if (card) { card.remove(); card = null; }
}

function richInto(el, text) {
  for (const s of parseRichText(text)) {
    if (s.br) { el.appendChild(document.createElement('br')); continue; }
    if (!s.cls.length) { el.appendChild(document.createTextNode(s.text)); continue; }
    const span = document.createElement('span');
    span.className = s.term ? 'rt-term' : s.cls.map((c) => rtClassName(c)).join(' ');
    span.textContent = s.text;
    el.appendChild(span);
  }
}

/**
 * Open term `id`'s card beside `anchor` (the tapped word). Nothing opens for a term the glossary lacks.
 * @param {string} id @param {Element} anchor
 */
export function openTermTip(id, anchor) {
  closeTermTip();
  if (typeof document === 'undefined' || !anchor?.getBoundingClientRect) return false;
  // (the press on the word that showed its card closed it: that tap only closes)
  if (skipAnchor === anchor) { skipAnchor = null; return false; }
  skipAnchor = null;
  if (!data.get('terms')) {
    // (the glossary loads on the first tap; the card opens once it is in, if the word is still on the page)
    Promise.resolve(data.load('terms')).then(() => { if (anchor.isConnected && data.get('terms')) openTermTip(id, anchor); }, () => {});
    return false;
  }
  const e = termEntry(id);
  if (!e) return false;
  card = document.createElement('div');
  card.className = 'termtip';
  card.setAttribute('role', 'tooltip');
  const h = document.createElement('div');
  h.className = 'termtip__name';
  h.textContent = e.name;
  const p = document.createElement('div');
  p.className = 'termtip__desc';
  richInto(p, e.desc);
  card.append(h, p);
  document.body.appendChild(card);
  // under the word, kept on screen (above it when there is no room below)
  const r = anchor.getBoundingClientRect();
  const W = window.innerWidth, H = window.innerHeight;
  const cw = card.offsetWidth, ch = card.offsetHeight;
  const x = Math.max(8, Math.min(W - cw - 8, r.left + r.width / 2 - cw / 2));
  const below = r.bottom + 6;
  const y = below + ch <= H - 8 ? below : Math.max(8, r.top - 6 - ch);
  card.style.left = `${Math.round(x)}px`;
  card.style.top = `${Math.round(y)}px`;
  // the next press anywhere (the card included) closes it; a press on the same word just closes it
  const onDown = (ev) => {
    if (ev.target instanceof Element && ev.target.closest?.('[data-term]') === anchor) skipAnchor = anchor;
    closeTermTip();
  };
  const onKey = (ev) => { if (ev.key === 'Escape') closeTermTip(); };
  setTimeout(() => {
    if (!card) return;
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', closeTermTip);
  }, 0);
  unlisten = () => {
    window.removeEventListener('pointerdown', onDown, true);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', closeTermTip);
  };
  return true;
}
