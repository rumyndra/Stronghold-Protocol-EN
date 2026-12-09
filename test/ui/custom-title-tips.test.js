// [CUSTOM 2026-11-27] (owner: "As for tooltips, I like the dark window with a green line on the left instead of the generic
// browser one. Is it feasible and practical to make that the style of all tooltips") ui/titleTips.js: every native
// title="…" shown in the app's own tooltip box on mouse hover — the title-lending logic on a small fake DOM (the repo has
// no DOM library), and that it is installed at boot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTitleTips, canLend, TITLE_DATA, TITLE_DELAY_MS } from '../../public/js/ui/titleTips.js';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

// ---- a minimal DOM: elements with attributes, a tree, attribute / childList mutation records ------------------------
const XHTML = 'http://www.w3.org/1999/xhtml';
const SVG = 'http://www.w3.org/2000/svg';
const observers = new Set();
const record = (r) => { for (const o of observers) o.queue.push(r); };
class El {
  constructor(tag, attrs = {}, text = '', ns = XHTML) {
    this.nodeType = 1; this.tagName = tag.toUpperCase(); this.namespaceURI = ns; this.attrs = new Map(Object.entries(attrs));
    this.children = []; this.parentElement = null; this.parentNode = null; this.ownText = text; this.root = false;
    this.classList = { contains: (c) => String(this.attrs.get('class') || '').split(/\s+/).includes(c) };
  }
  get isConnected() { let n = this; while (n.parentElement) n = n.parentElement; return n.root; }
  get textContent() { return this.ownText + this.children.map((c) => c.textContent).join(''); }
  hasAttribute(a) { return this.attrs.has(a); }
  getAttribute(a) { return this.attrs.has(a) ? this.attrs.get(a) : null; }
  setAttribute(a, v) { this.attrs.set(a, String(v)); record({ type: 'attributes', target: this, attributeName: a }); }
  removeAttribute(a) { if (this.attrs.delete(a)) record({ type: 'attributes', target: this, attributeName: a }); }
  set title(v) { this.setAttribute('title', v); } // what Preact does (`dom.title = …`, '' for a removed prop)
  append(...cs) { for (const c of cs) { c.parentElement = this; c.parentNode = this; this.children.push(c); } return this; }
  remove() { const p = this.parentElement; p.children = p.children.filter((c) => c !== this); this.parentElement = null; this.parentNode = null; record({ type: 'childList', target: p, removedNodes: [this] }); }
  contains(n) { for (; n; n = n.parentElement) if (n === this) return true; return false; }
  getBoundingClientRect() { return { left: 10, top: 50, right: 60, bottom: 70, width: 50, height: 20 }; }
}
class FakeMO {
  constructor(cb) { this.cb = cb; this.queue = []; }
  observe() { observers.add(this); }
  disconnect() { observers.delete(this); this.queue = []; }
  takeRecords() { const q = this.queue; this.queue = []; return q; }
}
const flush = () => { for (const o of [...observers]) { const q = o.takeRecords(); if (q.length) o.cb(q); } };

function setup() {
  observers.clear();
  const html = new El('html'); html.root = true;
  const body = new El('body'); html.append(body);
  const handlers = {};
  const doc = { documentElement: html, addEventListener: (k, fn) => { handlers[k] = fn; }, removeEventListener: (k) => { delete handlers[k]; } };
  const timers = [];
  const calls = [];
  let active = null;
  let seq = 0;
  const tips = createTitleTips({
    doc, win: {}, MO: FakeMO,
    setTimer: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; },
    clearTimer: (t) => { if (t) t.live = false; },
    open: (spec) => { active = ++seq; calls.push(['open', spec.content, spec.placement]); return active; },
    update: (id, c) => { if (id === active) calls.push(['update', c]); },
    close: (id) => { if (id === active) { active = null; calls.push(['close']); } },
    active: () => active,
  });
  const run = () => { for (const t of timers.splice(0)) if (t.live) { assert.equal(t.ms, TITLE_DELAY_MS); t.fn(); } };
  const over = (target, pointerType = 'mouse') => handlers.pointerover({ target, pointerType });
  return { html, body, handlers, tips, calls, run, over, timers, isOpen: () => active != null };
}

test('hover lends the whole titled chain; the nearest text shows after the delay; leaving gives every title back', () => {
  const { body, tips, calls, run, over } = setup();
  const card = new El('button', { title: '购买鼠标指向的商品 · W', class: 'scard' }, '银灰');
  const skill = new El('span', { title: '技能 S3', class: 'scard__skill' });
  const icon = new El('svg', {}, '', SVG);
  skill.append(icon); card.append(skill); body.append(card);
  over(icon);
  for (const el of [card, skill]) assert.equal(el.hasAttribute('title'), false, 'no title left for the browser to show');
  assert.equal(skill.getAttribute(TITLE_DATA), '技能 S3');
  assert.equal(card.getAttribute(TITLE_DATA), '购买鼠标指向的商品 · W');
  assert.equal(skill.getAttribute('aria-label'), '技能 S3', 'title was its only name: copied to aria-label');
  assert.equal(card.getAttribute('aria-label'), null);
  assert.equal(card.getAttribute('aria-description'), '购买鼠标指向的商品 · W', 'named by its text: the title stays its description');
  assert.equal(calls.length, 0, 'nothing before the delay');
  run();
  assert.deepEqual(calls, [['open', '技能 S3', 'top']]);
  // out of the skill badge, still on the card: the card's text, the skill's title back
  over(card);
  assert.equal(skill.getAttribute('title'), '技能 S3');
  assert.equal(skill.hasAttribute(TITLE_DATA), false);
  assert.equal(skill.hasAttribute('aria-label'), false);
  assert.equal(card.hasAttribute('title'), false);
  run();
  assert.deepEqual(calls.slice(1), [['close'], ['open', '购买鼠标指向的商品 · W', 'top']]);
  over(body);
  assert.equal(card.getAttribute('title'), '购买鼠标指向的商品 · W');
  assert.equal(card.hasAttribute('aria-description'), false);
  assert.equal(tips.lentCount, 0);
  assert.deepEqual(calls.at(-1), ['close']);
  assert.equal(observers.size, 0, 'the observer is off while nothing is lent');
});

test('a re-render during the hover (Preact writes el.title) is taken in, refreshes the box, and an emptied title hides it', () => {
  const { body, calls, run, over, isOpen } = setup();
  const ping = new El('span', { title: '当前延迟 42ms', class: 'ping' }, '42ms');
  body.append(ping);
  over(ping); run();
  ping.title = '当前延迟 57ms\n第二行';
  flush();
  assert.equal(ping.hasAttribute('title'), false);
  assert.equal(ping.getAttribute(TITLE_DATA), '当前延迟 57ms\n第二行');
  assert.deepEqual(calls.at(-1), ['update', '当前延迟 57ms\n第二行'], 'newlines kept (the box is pre-line)');
  ping.title = '';
  flush();
  assert.equal(isOpen(), false);
  over(body);
  assert.equal(ping.getAttribute('title'), '', 'given back as the page last set it');
});

test('a title that appears under the pointer is lent too; one removed from the page hides the box', () => {
  const { body, calls, run, over, isOpen } = setup();
  const wrap = new El('div', { title: 'outer' });
  const btn = new El('button', {}, 'x');
  wrap.append(btn); body.append(wrap);
  over(btn); run();
  assert.deepEqual(calls.at(-1), ['open', 'outer', 'top']);
  btn.title = '撤退至整备区（Q）';
  flush();
  assert.equal(btn.hasAttribute('title'), false);
  run();
  assert.deepEqual(calls.at(-1), ['open', '撤退至整备区（Q）', 'top']);
  wrap.remove();
  flush();
  assert.equal(isOpen(), false);
});

test('inside a <Tooltip> with text the component wins: titles kept off, nothing shown here', () => {
  const { body, calls, run, over } = setup();
  const anchor = new El('span', { class: 'tt-anchor', 'data-tt-on': '' });
  const inner = new El('button', { title: 'native' }, 'b');
  anchor.append(inner); body.append(anchor);
  over(inner); run();
  assert.equal(inner.hasAttribute('title'), false);
  assert.equal(calls.length, 0);
  // a Tooltip without text (no data-tt-on) does not block it
  anchor.removeAttribute('data-tt-on');
  over(body); over(inner); run();
  assert.deepEqual(calls.at(-1), ['open', 'native', 'top']);
});

test('touch changes nothing; pointerdown / Escape hide until the pointer leaves; SVG and iframes stay native', () => {
  const { body, handlers, calls, run, over, isOpen } = setup();
  const btn = new El('button', { title: '设置', disabled: '' }, '');
  body.append(btn);
  over(btn, 'touch'); run();
  assert.equal(btn.getAttribute('title'), '设置');
  assert.equal(calls.length, 0);
  over(btn); run();
  assert.equal(isOpen(), true, 'a disabled button shows too (pointerover reaches it)');
  handlers.pointerdown({ target: btn, pointerType: 'mouse' });
  assert.equal(isOpen(), false);
  over(btn); run();
  assert.equal(isOpen(), false, 'still on the clicked element');
  over(body); over(btn); run();
  assert.equal(isOpen(), true, 'back after leaving');
  handlers.keydown({ key: 'Escape' });
  assert.equal(isOpen(), false);
  handlers.pointerout({ pointerType: 'mouse', relatedTarget: null });
  assert.equal(btn.getAttribute('title'), '设置', 'leaving the window gives it back');
  const gear = new El('button', { title: '设置', 'aria-label': '设置' });
  body.append(gear);
  over(gear);
  assert.equal(gear.hasAttribute('aria-description'), false, 'no description that only repeats the name');
  assert.equal(gear.getAttribute('aria-label'), '设置');
  over(body);
  assert.equal(gear.getAttribute('aria-label'), '设置', 'the page’s own aria-label is never taken off');
  assert.equal(canLend(new El('svg', { title: 'x' }, '', SVG)), false);
  assert.equal(canLend(new El('iframe', { title: 'x' })), false);
  assert.equal(canLend(new El('abbr', { title: 'x' })), true);
});

test('installed at boot (main.js, and the dev game mock); <Tooltip> marks its anchor; components exports the door', () => {
  const main = read('public/js/main.js');
  assert.match(main, /import \{ installTitleTips \} from '\.\/ui\/titleTips\.js'/);
  const boot = main.slice(main.indexOf('async function boot()'));
  assert.match(boot.slice(0, boot.indexOf('\n}\n')), /installTitleTips\(document, window\)/);
  assert.match(read('public/dev/game-mock.js'), /installTitleTips\(document, window\)/);
  const comp = read('public/js/ui/components.js');
  assert.match(comp, /data-tt-on=\$\{text != null && text !== '' \? '' : undefined\}/);
  for (const fn of ['openTip', 'updateTip', 'closeTip', 'activeTipId']) assert.match(comp, new RegExp(`export function ${fn}\\(`));
  assert.match(read('public/js/ui/titleTips.js'), /from '\.\/components\.js'/);
});
