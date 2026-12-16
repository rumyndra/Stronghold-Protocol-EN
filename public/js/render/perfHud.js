// [CUSTOM] (owner's report 2026-11-13: "the tilt is still not smooth" on a phone in Hermit) A frame meter for a device
// that has no developer tools: switched on in 设置 → 问题反馈 → 帧数计 (setPerfHud), or by `?perf=1` in the address,
// off by `?perf=0` (both remembered: localStorage 'sp:perf'). It shows the frames of the last second (time between frames and the frame's own script time, as bars),
// the board's share, the camera's side-by turn, and — kept until the next one — every frame of the last turn, so a
// screenshot taken after a tilt shows where its time went.

const KEY = 'sp:perf';

/** Is the meter on (the address first, then the remembered choice)? */
export function perfHudWanted(loc = globalThis.location, store = globalThis.localStorage) {
  let q = null;
  try { q = new URLSearchParams(loc?.search || '').get('perf'); } catch { q = null; }
  try {
    if (q === '1') store?.setItem(KEY, '1');
    else if (q === '0') store?.removeItem(KEY);
  } catch { /* storage off */ }
  if (q === '1') return true;
  if (q === '0') return false;
  try { return store?.getItem(KEY) === '1'; } catch { return false; }
}

/** Turn the meter on / off from the settings (remembered); a field view open now follows at once ('sp-perf' event). */
export function setPerfHud(on, store = globalThis.localStorage) {
  try { if (on) store?.setItem(KEY, '1'); else store?.removeItem(KEY); } catch { /* storage off */ }
  try { globalThis.dispatchEvent?.(new CustomEvent('sp-perf', { detail: !!on })); } catch { /* no events */ }
}

/** Is it remembered as on (the settings switch's state)? */
export function perfHudOn(store = globalThis.localStorage) {
  try { return store?.getItem(KEY) === '1'; } catch { return false; }
}

/** [CUSTOM 2026-12-16] Where two three.js program cache keys differ: the first differing field, its index and both values. */
export function diffKey(a, b) {
  if (a == null) return '(first)';
  const x = String(a).split(','), y = String(b).split(',');
  for (let i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) return `#${i} ${x[i]}→${y[i]}`;
  return 'same';
}

/** A frame record: the gap since the last frame, the frame body's own script time, the 3D board's part, the turn. */
export class PerfHud {
  constructor(doc = globalThis.document) {
    this.frames = [];     // { at, gap, cpu, b3, sb }
    this.turn = [];       // the frames of the turn running / last run
    this.turnOn = false;
    this.el = null;
    this.next = 0;
    this.lay = {}; this.layN = 0;   // ([CUSTOM 2026-12-02] per-layer draws / ms since the text was last drawn: _layLines)
    if (!doc?.createElement) return;
    const el = doc.createElement('div');
    el.className = 'perfhud';
    Object.assign(el.style, { position: 'fixed', left: '4px', top: '4px', zIndex: '99999', pointerEvents: 'none',
      font: '11px/1.25 ui-monospace, monospace', color: '#cfe', background: 'rgba(0,0,0,.72)', padding: '4px 6px',
      whiteSpace: 'pre', maxWidth: '96vw' });
    this.txt = doc.createElement('div');
    this.cv = doc.createElement('canvas');
    this.cv.width = 240; this.cv.height = 48;
    Object.assign(this.cv.style, { display: 'block', width: '240px', height: '48px', marginTop: '2px' });
    el.append(this.txt, this.cv);
    (doc.body || doc.documentElement).appendChild(el);
    this.el = el;
    this._watchTaps(doc);
    this._watchSlow();
  }

  /**
   * [CUSTOM 2026-12-15] (owner, Samsung A34: "in prep, it struggles when clicking … Its choppy regardless") the frames of
   * the second after the last tap (`last tap` lines), kept until the next tap — the `last turn` lines are the camera's.
   */
  _watchTaps(doc) {
    this.tap = []; this.tapUntil = 0;
    this._onTap = () => { this.tap = []; this.tapUntil = -1; };
    try { doc.addEventListener?.('pointerdown', this._onTap, { capture: true, passive: true }); this._doc = doc; } catch { /* no events */ }
  }

  /**
   * [CUSTOM 2026-12-15] Where the browser's own time goes in a slow frame — what `browser/wait` cannot split: its Long
   * Animation Frame entries (frames over 50 ms; Chrome 123+, Android included), each split into scripts (with the
   * layout they forced), frame callbacks, and style + layout; what is left of the frame (paint, the GPU, waiting) is not
   * in the entry. The last few are kept (`slow` lines).
   */
  _watchSlow() {
    this.slow = []; this.slowN = 0;
    const PO = globalThis.PerformanceObserver;
    if (!PO?.supportedEntryTypes?.includes?.('long-animation-frame')) { this.slowOff = true; return; }
    try {
      this._po = new PO((list) => { for (const e of list.getEntries()) this._slowEntry(e); });
      this._po.observe({ type: 'long-animation-frame', buffered: false });
    } catch { this.slowOff = true; }
  }

  /**
   * [CUSTOM 2026-12-16] (owner's phone recording: three.js getProgram 288 ms in 15 s, under the board's _patchGates — never
   * on the PC) the board's shader programs chosen again, per second, and why: every material's program map is watched
   * (renderer.properties), and at each lookup the material's last state is compared with this draw's — the target's colour
   * space, tone mapping, the scene's fog and environment; none of those differing means its version changed (needsUpdate)
   * or the lights did. (`prog` lines.)
   */
  watchPrograms(R) {
    if (!R || this._progR === R || !R.properties?.get) return;
    this._progR = R;
    this.prog = { n: 0, why: new Map() };
    const P = R.properties, get = P.get.bind(P), hud = this;
    const label = (m) => `${m.name || m.type}#${m.id}${m.userData?.water ? ' water' : ''}${m.color?.getHexString ? ' #' + m.color.getHexString() : ''}${m.map ? ' map' : ''}${m.transparent ? ' t' : ''}`;
    P.get = function (obj) {
      const p = get(obj);
      if (obj?.isMaterial) {
        // (the state setProgram read, before getProgram updates it: the snapshot before the last one)
        p._spA = p._spB; p._spB = { fog: p.fog, env: p.envMap, ver: p.__version };
        if (p.programs instanceof Map && !p.programs._spWatch) {
          p.programs._spWatch = true;
          const mget = Map.prototype.get;
          p.programs.get = function (k) {
            const rt = R.getRenderTarget?.();
            const cs = !rt ? R.outputColorSpace : rt.isXRRenderTarget ? rt.texture.colorSpace : 'working';
            const a = p._spA || {};
            const why = p.outputColorSpace !== cs ? `colour space ${p.outputColorSpace}→${cs}`
              : a.ver !== undefined && a.ver !== p.__version ? `version ${a.ver}→${p.__version}`
                : a.fog !== undefined && a.fog !== p.fog ? 'fog'
                  : a.env !== undefined && a.env !== p.envMap ? 'environment'
                    : k !== p._spKey ? `key ${diffKey(p._spKey, k)}` : 'object flags / lights';
            p._spKey = k;
            const key = `${label(obj)}: ${why}`;
            hud.prog.n++; hud.prog.why.set(key, (hud.prog.why.get(key) || 0) + 1);
            return mget.call(this, k);
          };
        }
      }
      return p;
    };
  }

  /** One long animation frame: its parts (ms) and the script that took longest. */
  _slowEntry(e) {
    const end = e.startTime + e.duration;
    const scripts = e.scripts || [];
    const js = scripts.reduce((x, s) => x + s.duration, 0);
    const forced = scripts.reduce((x, s) => x + (s.forcedStyleAndLayoutDuration || 0), 0);
    const raf = e.renderStart && e.styleAndLayoutStart ? e.styleAndLayoutStart - e.renderStart : 0;
    const layout = e.styleAndLayoutStart ? end - e.styleAndLayoutStart : 0;
    const top = scripts.slice().sort((x, y) => y.duration - x.duration)[0];
    // ([CUSTOM 2026-12-15] where it is: its file, function and position — "FrameRequestCallback" alone names no code)
    const file = top?.sourceURL ? String(top.sourceURL).replace(/^https?:\/\/[^/]+/, '').replace(/\?.*$/, '').replace(/^\/(?:js\/)?/, '') : '';
    const where = top ? [file && `${file}${top.sourceCharPosition >= 0 ? ':' + top.sourceCharPosition : ''}`, top.sourceFunctionName].filter(Boolean).join(' ') : '';
    const name = top ? `${String(top.invoker || '?').replace(/^https?:\/\/[^/]+/, '').slice(0, 30)}${where ? ' @ ' + where : ''}`.slice(0, 90) : '';
    // (the scripts under 5 ms are not listed: what neither scripts nor rendering account for is `other`)
    const other = Math.max(0, e.duration - js - (layout || 0) - Math.max(0, raf - scripts.filter((x) => /FrameRequest/.test(x.invoker || '')).reduce((a, x) => a + x.duration, 0)));
    this.slowN++;
    this.slow.push({ ms: e.duration, js, forced, raf, layout, other, top: name, topMs: top ? top.duration : 0 });
    while (this.slow.length > 3) this.slow.shift();
  }

  /** One frame drawn. */
  frame(rec) {
    const f = { at: rec.at, gap: rec.gap, cpu: rec.cpu, b3: rec.b3, un: rec.un || 0, fx: rec.fx || 0, sb: rec.sb,
      // ([CUSTOM 2026-12-01] render/perfStats.js: the battle sync, this frame's draw submission, posing, the network, the
      // interface, the draw calls and uploads since the last frame)
      bt: rec.bt || 0, pd: rec.pxNow || 0, pose: rec.pose || 0, poses: rec.poses || 0, net: rec.net || 0, ui: rec.ui || 0, draws: rec.draws || 0, up: rec.up || 0,
      // ([CUSTOM 2026-12-01] the animated illustrations on this thread: posing, effect layers, drawing; how many)
      l2p: rec.l2p || 0, l2f: rec.l2f || 0, l2d: rec.l2d || 0, l2n: rec.l2n || 0 };
    this.l2w = rec.l2w || null;
    this.l2x = rec.l2x || '';
    this.fxw = rec.fxw ?? null; this.fxx = rec.fxx || '';
    this.psw = rec.psw || null; this.psx = rec.psx || '';
    this.px = rec.px || 0;
    // ([CUSTOM 2026-12-02] the draw calls and ms per layer: perfStats countLayer — summed over the last second)
    for (const [k, v] of Object.entries(rec.lay || {})) { const L = (this.lay[k] ||= [0, 0]); L[0] += v[0]; L[1] += v[1]; }
    this.layN++;
    this.frames.push(f);
    while (this.frames.length && f.at - this.frames[0].at > 1000) this.frames.shift();
    const moving = rec.sb > 0.001 && rec.sb < 0.999;
    if (moving && !this.turnOn) { this.turnOn = true; this.turn = []; }
    if (this.turnOn) this.turn.push(f);
    if (!moving && this.turnOn && this.turn.length) this.turnOn = false;
    // ([CUSTOM 2026-12-15] the second after a tap: from the first frame after it)
    if (this.tapUntil === -1) this.tapUntil = f.at + 1000;
    if (f.at <= this.tapUntil) this.tap.push(f);
    if (this.el && f.at >= this.next) { this.next = f.at + 250; this.draw(rec); }
  }

  /**
   * [CUSTOM 2026-12-02] (owner: "Alright start") the draw calls and ms per frame of each layer since the last text
   * (perfStats countLayer; `board3d` the 3D board's canvas), the busiest first, a few to a line — then reset.
   */
  _layLines() {
    const n = Math.max(1, this.layN);
    const e = Object.entries(this.lay).map(([k, v]) => [k, v[0] / n, v[1] / n]).filter((x) => x[1] >= 0.5 || x[2] >= 0.05).sort((x, y) => y[1] - x[1]);
    this.lay = {}; this.layN = 0;
    const out = [];
    for (let i = 0; i < e.length; i += 4) {
      out.push((i ? '     ' : 'DRAW ') + e.slice(i, i + 4).map(([k, d, ms]) => `${k} ${Math.round(d)}/${ms.toFixed(1)}`).join('  '));
    }
    return out;
  }

  draw(rec) {
    const F = this.frames;
    if (!F.length) return;
    const gaps = F.map((f) => f.gap), cpus = F.map((f) => f.cpu);
    const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const r = (v) => Math.round(v);
    const a = (k) => avg(F.map((f) => f[k]));
    const d1 = (v) => v.toFixed(1);
    // [CUSTOM 2026-12-01] (owner: "Doing in game analysis is much easier") where a frame's time goes, ms per frame over the
    // last second: the field's own loop (each part), the work outside it, what remains for the browser (its compositor and
    // GPU process, garbage collection, waiting for the screen); then the draw calls and uploads handed to the GPU process
    const gap = avg(gaps), cpu = avg(cpus), pd = a('pd'), pose = a('pose');
    const parts = {
      posing: pose, 'units (rest)': Math.max(0, a('un') - pose), effects: a('fx'), battle: a('bt'), board: a('b3'),
      'loop (rest)': Math.max(0, cpu - a('un') - a('fx') - a('bt') - a('b3')), 'draw submit': pd, network: a('net'), interface: a('ui'),
      illustrations: a('l2p') + a('l2f') + a('l2d'),
    };
    const busy = Object.values(parts).reduce((x, y) => x + y, 0);
    parts['browser / wait'] = Math.max(0, gap - busy);
    const top = Object.entries(parts).sort((x, y) => y[1] - x[1])[0];
    const lines = [
      `fps ${F.length}  frame avg ${r(gap)} max ${r(Math.max(...gaps))} ms`,
      `LOOP ${d1(cpu + pd)}  pose ${d1(pose)} (${r(a('poses'))})  units ${d1(parts['units (rest)'])}  fx ${d1(parts.effects)}`,
      `     battle ${d1(parts.battle)}  board ${d1(parts.board)}  rest ${d1(parts['loop (rest)'])}  draw ${d1(pd)}`,
      `OUT  net ${d1(parts.network)}  ui ${d1(parts.interface)}  browser/wait ${d1(parts['browser / wait'])}`,
      `GPU  ${r(a('draws'))} draws  ${r(a('up') / 1024)} KB up /frame`,
      // ([CUSTOM 2026-12-02] where they go: draws / ms per frame of each layer, the busiest first)
      ...this._layLines(),
      // ([CUSTOM 2026-12-02] the effects' worker: its own time a frame — or why the page simulates them)
      ...(this.fxw != null ? [`FX   worker ${d1(this.fxw)} ms`] : this.fxx ? [`FX   worker off: ${String(this.fxx).slice(0, 60)}`] : []),
      // ([CUSTOM 2026-12-02] the units' posing worker: its own time a batch and how many models — or why the page poses them)
      ...(this.psw ? [`POSE worker ${d1(this.psw[0])} ms (${r(this.psw[1])})`] : this.psx ? [`POSE worker off: ${String(this.psx).slice(0, 60)}`] : []),
      // ([CUSTOM 2026-12-01] only while an animated illustration is mounted)
      ...(F.some((f) => f.l2n > 0) ? [`L2D  pose ${d1(a('l2p'))}  fx ${d1(a('l2f'))}  draw ${d1(a('l2d'))}  (${r(Math.max(...F.map((f) => f.l2n)))})`] : []),
      // (their worker was given up for this page: why — the page draws them)
      ...(this.l2x ? [`L2D  worker off: ${String(this.l2x).slice(0, 60)}`] : []),
      // (drawn by their worker — render/dynRemote.js: its own times, not this thread's)
      ...(this.l2w && F.some((f) => f.l2n > 0) ? [`     worker: pose ${d1(this.l2w[0])}  fx ${d1(this.l2w[1])}  draw ${d1(this.l2w[2])}`] : []),
      `most: ${top[0]} ${d1(top[1])} ms (${r((top[1] / Math.max(1, gap)) * 100)}%)`,
      `units ${rec.units}  dpr ${rec.dpr}  ${rec.w}×${rec.h}  sb ${rec.sb.toFixed(2)}`,
    ];
    // ([CUSTOM 2026-12-15] the second after the last tap, and the browser's own split of its slow frames)
    if (this.tap?.length) {
      lines.push(`last tap: ${this.tap.length} frames in 1 s, ms each:`);
      lines.push(` gap ${this.tap.map((f) => r(f.gap)).join(' ')}`);
      lines.push(` js  ${this.tap.map((f) => r(f.cpu)).join(' ')}`);
      lines.push(` ui  ${this.tap.map((f) => r(f.ui)).join(' ')}`);
    }
    // ([CUSTOM 2026-12-16] the board's shader programs chosen again in the last second, and why — watchPrograms)
    if (this.prog) {
      const now = F[F.length - 1].at;
      this._progSince ??= now;
      const sec = Math.max(0.25, (now - this._progSince) / 1000);
      lines.push(`PROG board shaders chosen again: ${d1(this.prog.n / sec)}/s (last ${r(sec)} s)`);
      for (const [k, n] of [...this.prog.why.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)) lines.push(`  ${n}× ${k}`.slice(0, 110));
      if (sec > 5) { this.prog.n = 0; this.prog.why.clear(); this._progSince = now; }
    }
    if (this.slowOff) lines.push('slow frames: this browser cannot split them');
    else if (this.slow?.length) {
      lines.push(`slow frames (>50 ms): ${this.slowN}, last ${this.slow.length}:`);
      for (const x of this.slow) {
        lines.push(` ${r(x.ms)} = scripts ${r(x.js)} (forced layout ${r(x.forced)})  frame cb ${r(x.raf)}  style+layout ${r(x.layout)}  other ${r(x.other)}`);
        if (x.top) lines.push(`   longest script ${r(x.topMs)}: ${x.top}`);
      }
    }
    if (this.turn.length) {
      lines.push(`last turn ${this.turn.length} frames:`);
      lines.push(` gap ${this.turn.map((f) => r(f.gap)).join(' ')}`);
      lines.push(` js  ${this.turn.map((f) => r(f.cpu)).join(' ')}`);
      lines.push(` 3d  ${this.turn.map((f) => r(f.b3)).join(' ')}`);
      lines.push(` unit ${this.turn.map((f) => r(f.un)).join(' ')}`);
      lines.push(` fx  ${this.turn.map((f) => r(f.fx)).join(' ')}`);
    }
    this.txt.textContent = lines.join('\n');
    const g = this.cv.getContext?.('2d');
    if (!g) return;
    const W = this.cv.width, H = this.cv.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,.15)';
    g.fillRect(0, H - 16.7 * (H / 50), W, 1);   // the 60 fps line (50 ms full height)
    const n = Math.min(F.length, W / 2);
    for (let i = 0; i < n; i++) {
      const f = F[F.length - n + i];
      const x = i * 2;
      const hg = Math.min(H, f.gap * (H / 50)), hc = Math.min(H, f.cpu * (H / 50));
      g.fillStyle = f.gap > 34 ? '#f55' : f.gap > 20 ? '#fb4' : '#4d8';
      g.fillRect(x, H - hg, 1, hg);
      g.fillStyle = '#6cf';
      g.fillRect(x + 1, H - hc, 1, hc);
    }
  }

  destroy() {
    try { this.el?.remove(); } catch { /* gone */ }
    this.el = null;
    try { this._po?.disconnect(); } catch { /* gone */ }
    try { this._doc?.removeEventListener?.('pointerdown', this._onTap, { capture: true }); } catch { /* gone */ }
  }
}
