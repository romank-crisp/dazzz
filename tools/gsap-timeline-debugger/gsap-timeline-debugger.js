/* =============================================================================
   GSAP Timeline Debugger — project-agnostic dev tool
   -----------------------------------------------------------------------------
   A self-contained Web Component (Shadow DOM, zero global CSS leakage) that
   inspects, scrubs, and live-edits ANY GSAP timeline.

   Designed to be one tool in a larger dev toolset. It has no dependency on any
   host project — it only needs a GSAP instance (peer dependency) and a timeline
   to inspect.

     • Visualises every child tween as a Gantt bar (one swimlane per target).
     • Transport: play / pause / restart / reverse / speed.
     • Click the track to seek to a time and play from there.
     • Drag a bar to reposition the tween (live `startTime()`).
     • Drag a bar's right grip to restretch it (live `duration()`).
     • Optional 16:9 preview pane (slot="preview") scaled to taste.
     • "Copy state" dumps the current timeline structure as JSON.

   Integration (see README.md for the full contract):

     import { manifest, mount } from './gsap-timeline-debugger.js';
     mount(hostEl, { gsap, timeline: myTimeline });

   or declaratively:

     <gsap-timeline-debugger></gsap-timeline-debugger>
     el.gsap = gsap; el.timeline = myTimeline;
   ========================================================================== */

export const manifest = {
  id: 'gsap-timeline-debugger',
  name: 'GSAP Timeline Debugger',
  version: '1.0.0',
  description:
    'Inspect, scrub, and live-edit any GSAP timeline on a Gantt-style track. ' +
    'Drag bars to reposition or restretch tweens; click the ruler to seek.',
  category: 'animation',
  keywords: ['gsap', 'timeline', 'animation', 'debug', 'gantt', 'scrub'],
  customElement: 'gsap-timeline-debugger',
  peerDependencies: { gsap: '>=3.0.0' },
  ui: { dock: 'bottom', resizable: true, minHeight: 360 },
  api: {
    properties: {
      timeline: 'GSAP Timeline or Tween to inspect (required).',
      gsap: 'GSAP instance. Defaults to window.gsap.',
      scale: 'Number 0–1. Preview-pane scale. Attribute or property. Default 0.4.',
      pps: 'Number. Horizontal pixels-per-second of the Gantt. Default 280.',
    },
    slots: {
      preview: 'Optional live element(s) shown, scaled, in a 16:9 preview pane.',
    },
    methods: {
      'refresh()': 'Re-read the timeline and redraw the Gantt.',
      'destroy()': 'Detach the ticker, remove listeners, and remove the element.',
    },
    events: {
      'tween-edit':
        'CustomEvent fired after a drag edit. detail: { index, startTime, duration }.',
      seek: 'CustomEvent fired on track click. detail: { time }.',
    },
  },
};

const PALETTE = ['#4cc9ff', '#b27aff', '#5ad07c', '#ffb066', '#ff8a8a', '#ff6aa9', '#7ee0d3', '#f5d76e'];

const STYLES = /* css */ `
  :host {
    --dbg-bg:     #0e0f12;
    --dbg-panel:  #14161b;
    --dbg-line:   #23262d;
    --dbg-text:   #e6e8ee;
    --dbg-muted:  #8a8f99;
    --dbg-accent: #4cc9ff;
    --dbg-warm:   #ffb066;
    --dbg-row-h:  22px;
    --dbg-mono:   ui-monospace, "SF Mono", Menlo, Consolas, monospace;
    display: block;
    background: var(--dbg-bg);
    color: var(--dbg-text);
    font-family: system-ui, sans-serif;
    font-size: 13px;
    line-height: 1.4;
    cursor: default;
  }
  * { box-sizing: border-box; }
  *, *::before, *::after { cursor: inherit; }

  .dbg { display: flex; flex-direction: column; height: 100%; min-height: 0; }

  /* Header */
  .top {
    display: flex; align-items: center; gap: 12px;
    padding: 10px 16px; background: var(--dbg-panel);
    border-bottom: 1px solid var(--dbg-line); flex: 0 0 auto;
  }
  .title { font-weight: 600; letter-spacing: .02em; }
  .title small { color: var(--dbg-muted); font-weight: 400; margin-left: 6px; }
  .top-right { margin-left: auto; display: flex; align-items: center; gap: 10px;
               color: var(--dbg-muted); font-family: var(--dbg-mono); }

  /* Preview (hidden until slotted content exists) */
  .preview { display: none; place-items: center; padding: 14px;
             background: #1a1c22; border-bottom: 1px solid var(--dbg-line);
             flex: 0 0 auto; }
  :host([data-has-preview]) .preview { display: grid; }
  .preview-frame {
    position: relative; aspect-ratio: 16 / 9;
    width: min(100%, calc(var(--preview-h, 240px) * 16 / 9));
    max-width: 100%; max-height: var(--preview-h, 240px);
    overflow: hidden; background: #efeae2; border: 1px solid var(--dbg-line);
    border-radius: 4px;
  }
  .preview-scale {
    position: absolute; top: 0; left: 0;
    width: calc(100% / var(--scale, .4)); height: calc(100% / var(--scale, .4));
    transform: scale(var(--scale, .4)); transform-origin: 0 0;
  }

  /* Transport */
  .transport { display: flex; align-items: center; gap: 10px; padding: 10px 16px;
               background: var(--dbg-panel); border-bottom: 1px solid var(--dbg-line);
               flex: 0 0 auto; }
  .btn { width: 34px; height: 30px; display: inline-flex; align-items: center;
         justify-content: center; background: var(--dbg-bg); color: var(--dbg-text);
         border: 1px solid var(--dbg-line); border-radius: 4px; cursor: pointer;
         font-family: var(--dbg-mono); font-size: 12px; }
  .btn:hover { border-color: var(--dbg-accent); color: var(--dbg-accent); }
  .btn:active { transform: scale(.96); }
  .btn--accent { border-color: var(--dbg-accent); color: var(--dbg-accent); width: auto; padding: 0 10px; }
  .time { font-family: var(--dbg-mono); font-size: 12px; color: var(--dbg-muted); min-width: 120px; }
  .time strong { color: var(--dbg-text); }
  .scrub { flex: 1; height: 6px; -webkit-appearance: none; appearance: none;
           background: var(--dbg-line); border-radius: 3px; outline: none; cursor: pointer; }
  .scrub::-webkit-slider-thumb { -webkit-appearance: none; width: 14px; height: 14px;
           border-radius: 50%; background: var(--dbg-accent); cursor: pointer; }
  .scrub::-moz-range-thumb { width: 14px; height: 14px; border-radius: 50%;
           background: var(--dbg-accent); border: 0; cursor: pointer; }
  .speed { display: flex; align-items: center; gap: 6px; color: var(--dbg-muted); }
  .speed select { background: var(--dbg-bg); color: var(--dbg-text); border: 1px solid var(--dbg-line);
           border-radius: 4px; padding: 4px 6px; font-family: var(--dbg-mono); font-size: 12px; cursor: pointer; }

  /* Timeline track */
  .tl { position: relative; background: var(--dbg-panel); overflow: auto; flex: 1 1 auto; min-height: 120px; }
  .tl-inner { position: relative; min-width: 100%; }
  .ruler { position: sticky; top: 0; z-index: 4; height: 26px; background: var(--dbg-panel);
           border-bottom: 1px solid var(--dbg-line); overflow: hidden; }
  .ruler-tick { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--dbg-line); }
  .ruler-tick--major { background: rgba(255,255,255,.18); }
  .ruler-label { position: absolute; top: 4px; transform: translateX(-50%);
                 font-family: var(--dbg-mono); font-size: 10px; color: var(--dbg-muted); }
  .tracks { position: relative; padding: 8px 0; }
  .row { position: relative; height: var(--dbg-row-h); display: flex; align-items: center; }
  .row-label { position: absolute; left: 8px; font-family: var(--dbg-mono); font-size: 11px;
               color: var(--dbg-muted); white-space: nowrap; z-index: 2; pointer-events: none;
               text-shadow: 0 0 4px var(--dbg-panel); }
  .bar { position: absolute; top: 3px; bottom: 3px; border-radius: 3px; opacity: .85;
         cursor: grab; outline: 1px solid transparent; outline-offset: 1px; user-select: none;
         transition: opacity .15s, outline-color .15s; }
  .bar:hover { opacity: 1; outline-color: rgba(255,255,255,.4); }
  .bar.is-active { outline-color: var(--dbg-text); }
  .bar.is-selected { outline: 1.5px solid #fff; outline-offset: 1px; }
  .bar.is-dragging { cursor: grabbing; opacity: 1; }
  .bar-text { position: absolute; inset: 0; display: flex; align-items: center; padding: 0 6px;
              font-size: 10px; font-family: var(--dbg-mono); color: rgba(0,0,0,.85);
              white-space: nowrap; overflow: hidden; pointer-events: none; }
  .grip { position: absolute; top: 0; bottom: 0; width: 7px; cursor: ew-resize;
          background: rgba(0,0,0,.18); z-index: 2; }
  .grip--l { left: 0; border-radius: 3px 0 0 3px; }
  .grip--r { right: 0; border-radius: 0 3px 3px 0; }
  .bar:hover .grip { background: rgba(0,0,0,.32); }
  .playhead { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--dbg-warm);
              z-index: 5; pointer-events: none; box-shadow: 0 0 8px rgba(255,176,102,.4); }

  /* Detail */
  .detail { margin: 0; padding: 10px 16px; background: var(--dbg-panel);
            border-top: 1px solid var(--dbg-line); flex: 0 0 auto;
            display: grid; grid-template-columns: max-content 1fr; gap: 6px 18px;
            font-family: var(--dbg-mono); font-size: 12px; max-height: 160px; overflow: auto; }
  .detail.is-empty { display: block; color: var(--dbg-muted); font-style: italic; }
  .detail dt { color: var(--dbg-muted); margin: 0; }
  .detail dd { color: var(--dbg-text); margin: 0; }

  .empty-state { padding: 24px 16px; color: var(--dbg-muted); font-style: italic; }
`;

const SKELETON = /* html */ `
  <div class="dbg">
    <div class="top">
      <span class="title">GSAP Timeline Debugger <small data-subtitle></small></span>
      <div class="top-right">
        <button class="btn btn--accent" data-copy title="Copy timeline state as JSON">Copy state</button>
        <span data-state>idle</span>
      </div>
    </div>

    <div class="preview" part="preview">
      <div class="preview-frame">
        <div class="preview-scale"><slot name="preview"></slot></div>
      </div>
    </div>

    <div class="transport">
      <button class="btn" data-play title="Play (space)">▶</button>
      <button class="btn" data-pause title="Pause (space)">⏸</button>
      <button class="btn" data-restart title="Restart (r)">⏮</button>
      <button class="btn" data-reverse title="Reverse">◀</button>
      <span class="time"><strong data-time>0.000s</strong> / <span data-dur>0.000s</span></span>
      <input class="scrub" data-scrub type="range" min="0" max="1" step="0.001" value="0">
      <label class="speed">Speed
        <select data-speed>
          <option value="0.1">0.1x</option><option value="0.25">0.25x</option>
          <option value="0.5">0.5x</option><option value="1" selected>1x</option>
          <option value="1.5">1.5x</option><option value="2">2x</option>
        </select>
      </label>
    </div>

    <div class="tl" data-tl>
      <div class="tl-inner" data-tl-inner>
        <div class="ruler" data-ruler></div>
        <div class="tracks" data-tracks></div>
        <div class="playhead" data-playhead style="left:0"></div>
      </div>
    </div>

    <dl class="detail is-empty" data-detail>No tween selected. Click a bar to inspect it.</dl>
  </div>
`;

/* Normalise a GSAP stagger value to a per-step seconds amount. */
function staggerStep(vars, n) {
  const s = vars && vars.stagger;
  if (s == null) return 0;
  if (typeof s === 'number') return s;
  if (typeof s === 'object') {
    if (s.each != null) return s.each;
    if (s.amount != null) return n > 1 ? s.amount / (n - 1) : 0;
  }
  return 0;
}

/* Short, human label for an animated target element. */
function labelForTarget(target, k, total, fallback) {
  if (!target || typeof target !== 'object') return `${fallback}-${k + 1}`;
  let pick = '';
  if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
    pick = target.placeholder || '';
  } else if (target.querySelector) {
    const input = target.querySelector(':scope > input, :scope > textarea');
    pick = (input && input.placeholder) || (target.textContent || '').trim();
  }
  if (!pick && target.id) pick = '#' + target.id;
  if (!pick && target.className && typeof target.className === 'string') {
    pick = '.' + target.className.split(/\s+/)[0];
  }
  if (!pick && target.tagName) pick = target.tagName.toLowerCase();
  pick = pick.replace(/\s+/g, ' ').slice(0, 30);
  const prefix = total > 1 ? `${fallback} ${k + 1}` : fallback;
  return pick ? `${prefix} · ${pick}` : prefix;
}

/* Describe what a tween animates (for the detail panel). */
function describeVars(vars) {
  const skip = new Set(['duration', 'ease', 'stagger', 'delay', 'overwrite', 'data', 'onComplete', 'onStart', 'onUpdate']);
  return Object.keys(vars).filter((k) => !skip.has(k)).join(', ') || '—';
}

class GsapTimelineDebugger extends HTMLElement {
  constructor() {
    super();
    this._root = this.attachShadow({ mode: 'open' });
    this._gsap = null;
    this._tl = null;
    this._pps = 280;
    this._tickFn = null;
    this._scrubbing = false;
    this._selected = null;
    this._rendered = false;
  }

  static get observedAttributes() { return ['scale', 'pps']; }

  /* ── Public API ─────────────────────────────────────────────────────── */
  set gsap(v) { this._gsap = v; this._tryInit(); }
  get gsap() { return this._gsap || (typeof window !== 'undefined' ? window.gsap : null); }

  set timeline(tl) { this._tl = tl; this._tryInit(); }
  get timeline() { return this._tl; }

  set scale(v) { this.style.setProperty('--scale', String(v)); }
  get scale() { return parseFloat(getComputedStyle(this).getPropertyValue('--scale')) || 0.4; }

  set pps(v) { this._pps = Number(v) || 280; if (this._rendered) this.refresh(); }
  get pps() { return this._pps; }

  refresh() { if (this._tl && this.gsap) this._buildGantt(); }

  destroy() {
    this._teardown();
    this.remove();
  }

  /* ── Lifecycle ──────────────────────────────────────────────────────── */
  connectedCallback() {
    if (!this._rendered) {
      this._root.innerHTML = `<style>${STYLES}</style>${SKELETON}`;
      this._cacheRefs();
      this._wireControls();
      this._watchPreviewSlot();
      this._rendered = true;
    }
    if (this.hasAttribute('scale')) this.scale = this.getAttribute('scale');
    if (this.hasAttribute('pps')) this._pps = Number(this.getAttribute('pps')) || 280;
    this._tryInit();
  }

  disconnectedCallback() { this._teardown(); }

  attributeChangedCallback(name, _old, val) {
    if (name === 'scale') this.scale = val;
    if (name === 'pps') this.pps = val;
  }

  /* ── Internals ──────────────────────────────────────────────────────── */
  _cacheRefs() {
    const $ = (sel) => this._root.querySelector(sel);
    this._el = {
      subtitle: $('[data-subtitle]'),
      state: $('[data-state]'),
      copy: $('[data-copy]'),
      preview: $('.preview'),
      play: $('[data-play]'), pause: $('[data-pause]'),
      restart: $('[data-restart]'), reverse: $('[data-reverse]'),
      time: $('[data-time]'), dur: $('[data-dur]'),
      scrub: $('[data-scrub]'), speed: $('[data-speed]'),
      tl: $('[data-tl]'), tlInner: $('[data-tl-inner]'),
      ruler: $('[data-ruler]'), tracks: $('[data-tracks]'),
      playhead: $('[data-playhead]'), detail: $('[data-detail]'),
    };
  }

  _watchPreviewSlot() {
    const slot = this._root.querySelector('slot[name="preview"]');
    const sync = () => {
      const has = slot.assignedNodes({ flatten: true }).some((n) =>
        n.nodeType === 1 || (n.textContent || '').trim());
      this.toggleAttribute('data-has-preview', has);
    };
    slot.addEventListener('slotchange', sync);
    sync();
  }

  _wireControls() {
    const e = this._el;
    e.play.addEventListener('click', () => this._tl && this._tl.play());
    e.pause.addEventListener('click', () => this._tl && this._tl.pause());
    e.restart.addEventListener('click', () => this._tl && this._tl.restart());
    e.reverse.addEventListener('click', () => this._tl && this._tl.reverse());
    e.speed.addEventListener('change', () => this._tl && this._tl.timeScale(parseFloat(e.speed.value)));

    e.scrub.addEventListener('input', () => {
      if (!this._tl) return;
      this._scrubbing = true;
      this._tl.pause();
      this._tl.progress(parseFloat(e.scrub.value));
    });
    e.scrub.addEventListener('change', () => { this._scrubbing = false; });

    // Click the track to seek + play from there.
    e.tlInner.addEventListener('click', (ev) => {
      if (!this._tl) return;
      if (ev.target.closest('.bar')) return;
      const x = ev.clientX - e.tlInner.getBoundingClientRect().left;
      const t = Math.max(0, Math.min(this._tl.duration(), x / this._pps));
      this._tl.time(t).play();
      this.dispatchEvent(new CustomEvent('seek', { detail: { time: t } }));
    });

    e.copy.addEventListener('click', () => this._copyState());

    this._keyHandler = (ev) => {
      if (!this._tl) return;
      const path = ev.composedPath();
      if (path.some((n) => n.matches && n.matches('input, textarea, select'))) return;
      if (ev.code === 'Space') { ev.preventDefault(); this._tl.paused() ? this._tl.play() : this._tl.pause(); }
      else if (ev.key === 'r' || ev.key === 'R') this._tl.restart();
    };
    // Listen on the host element so we don't hijack global keys unless focused-in.
    this.addEventListener('keydown', this._keyHandler);
    this.tabIndex = this.tabIndex < 0 ? 0 : this.tabIndex;
  }

  _tryInit() {
    if (!this._rendered || !this.isConnected) return;
    const gsap = this.gsap;
    if (!gsap || !this._tl) {
      if (this._el) {
        this._el.state.textContent = !gsap ? 'no gsap' : 'no timeline';
      }
      return;
    }
    this._el.subtitle.textContent = '· ' + (this._tl.getChildren ? `${this._tl.getChildren(false, true, false).length} tweens` : 'tween');
    this._buildGantt();
    this._startTicker();
  }

  /* Read the timeline's direct tween children into a normalised model. */
  _readModel() {
    const tl = this._tl;
    const tweens = tl.getChildren ? tl.getChildren(false, true, false) : [tl];
    return tweens.map((tw, i) => {
      const targets = (tw.targets && tw.targets()) || [];
      const n = Math.max(1, targets.length);
      const step = staggerStep(tw.vars, n);
      const total = tw.duration();
      const perItem = step ? Math.max(0.001, total - (n - 1) * step) : total;
      return { tween: tw, index: i, start: tw.startTime(), total, perItem, step, targets, n,
               ease: (tw.vars && tw.vars.ease) || 'power1.out' };
    });
  }

  _buildGantt() {
    const e = this._el;
    const tl = this._tl;
    const model = this._readModel();
    const totalDuration = tl.duration();

    e.ruler.innerHTML = '';
    e.tracks.innerHTML = '';
    const pxTotal = Math.max(e.tl.clientWidth, Math.ceil(totalDuration * this._pps) + 80);
    e.tlInner.style.width = pxTotal + 'px';

    // Ruler — ticks every 0.1s, labels every 0.5s.
    for (let t = 0; t <= totalDuration + 1e-6; t = +(t + 0.1).toFixed(2)) {
      const x = t * this._pps;
      const tick = document.createElement('div');
      const major = Math.abs(Math.round(t * 2) / 2 - t) < 1e-3;
      tick.className = 'ruler-tick' + (major ? ' ruler-tick--major' : '');
      tick.style.left = x + 'px';
      e.ruler.appendChild(tick);
      if (major) {
        const lab = document.createElement('div');
        lab.className = 'ruler-label';
        lab.style.left = x + 'px';
        lab.textContent = t.toFixed(1) + 's';
        e.ruler.appendChild(lab);
      }
    }

    // One swimlane per target.
    model.forEach((m) => {
      const color = PALETTE[m.index % PALETTE.length];
      const fallback = `t${m.index}`;
      const targets = m.n ? m.targets : [null];
      for (let k = 0; k < m.n; k++) {
        const row = document.createElement('div');
        row.className = 'row';
        e.tracks.appendChild(row);

        const label = document.createElement('div');
        label.className = 'row-label';
        label.textContent = labelForTarget(targets[k], k, m.n, fallback);
        row.appendChild(label);

        const bar = document.createElement('div');
        bar.className = 'bar';
        bar.style.background = color;
        bar.style.left = ((m.start + k * m.step) * this._pps) + 'px';
        bar.style.width = (m.perItem * this._pps) + 'px';
        bar.dataset.index = m.index;
        bar.dataset.iter = k;

        if (k === 0) {
          const txt = document.createElement('div');
          txt.className = 'bar-text';
          txt.textContent = m.n > 1 ? `#${m.index} ×${m.n} @${m.step}s` : `#${m.index}`;
          bar.appendChild(txt);
        }
        const gl = document.createElement('div'); gl.className = 'grip grip--l';
        const gr = document.createElement('div'); gr.className = 'grip grip--r';
        bar.appendChild(gl); bar.appendChild(gr);

        this._attachDrag(bar, m);
        row.appendChild(bar);
      }
    });

    e.dur.textContent = totalDuration.toFixed(3) + 's';
    if (this._selected != null) this._select(this._selected);
  }

  /* Drag a bar to move the tween; drag a grip to restretch it.
     Edits go straight to the live tween via startTime()/duration(). */
  _attachDrag(bar, m) {
    let mode = null, startX = 0, initStart = 0, initTotal = 0, moved = 0, down = false;

    const onDown = (ev) => {
      if (ev.button !== 0) return;
      down = true; moved = 0; startX = ev.clientX;
      initStart = m.tween.startTime();
      initTotal = m.tween.duration();
      if (ev.target.classList.contains('grip--l')) mode = 'resize-l';
      else if (ev.target.classList.contains('grip--r')) mode = 'resize-r';
      else mode = 'move';
      bar.classList.add('is-dragging');
      ev.preventDefault();
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    };

    const onMove = (ev) => {
      if (!down) return;
      const dx = ev.clientX - startX;
      moved = Math.abs(dx);
      const dt = dx / this._pps;
      const group = this._el.tracks.querySelectorAll(`.bar[data-index="${m.index}"]`);
      if (mode === 'move') {
        group.forEach((b) => {
          const k = +b.dataset.iter;
          b.style.left = ((initStart + k * m.step + dt) * this._pps) + 'px';
        });
      } else if (mode === 'resize-r') {
        const newTotal = Math.max(0.05, initTotal + dt);
        const newPer = m.step ? Math.max(0.001, newTotal - (m.n - 1) * m.step) : newTotal;
        group.forEach((b) => { b.style.width = (newPer * this._pps) + 'px'; });
      } else if (mode === 'resize-l') {
        const newTotal = Math.max(0.05, initTotal - dt);
        const newPer = m.step ? Math.max(0.001, newTotal - (m.n - 1) * m.step) : newTotal;
        group.forEach((b) => {
          const k = +b.dataset.iter;
          b.style.left = ((initStart + dt + k * m.step) * this._pps) + 'px';
          b.style.width = (newPer * this._pps) + 'px';
        });
      }
    };

    const onUp = (ev) => {
      if (!down) return;
      down = false;
      bar.classList.remove('is-dragging');
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);

      if (moved < 4) { this._select(m.index); return; }   // treat as click

      const dt = (ev.clientX - startX) / this._pps;
      if (mode === 'move') {
        m.tween.startTime(Math.max(0, initStart + dt));
      } else if (mode === 'resize-r') {
        m.tween.duration(Math.max(0.05, initTotal + dt));
      } else if (mode === 'resize-l') {
        m.tween.duration(Math.max(0.05, initTotal - dt));
        m.tween.startTime(Math.max(0, initStart + dt));
      }
      this.dispatchEvent(new CustomEvent('tween-edit', {
        detail: { index: m.index, startTime: m.tween.startTime(), duration: m.tween.duration() },
      }));
      this._buildGantt();
      this._select(m.index);
    };

    bar.addEventListener('mousedown', onDown);
  }

  _select(index) {
    this._selected = index;
    this._el.tracks.querySelectorAll('.bar').forEach((b) =>
      b.classList.toggle('is-selected', +b.dataset.index === index));
    const m = this._readModel()[index];
    if (!m) return;
    const d = this._el.detail;
    d.classList.remove('is-empty');
    d.innerHTML = `
      <dt>index</dt>     <dd>#${m.index}</dd>
      <dt>start</dt>     <dd>${m.start.toFixed(3)}s</dd>
      <dt>duration</dt>  <dd>${m.total.toFixed(3)}s${m.step ? ` (per-item ${m.perItem.toFixed(3)}s)` : ''}</dd>
      <dt>ease</dt>      <dd>${typeof m.ease === 'function' ? '(fn)' : m.ease}</dd>
      <dt>stagger</dt>   <dd>${m.step ? m.step + 's' : '—'}</dd>
      <dt>targets</dt>   <dd>${m.n}</dd>
      <dt>animates</dt>  <dd>${describeVars(m.tween.vars || {})}</dd>
    `;
  }

  _copyState() {
    const model = this._readModel();
    const out = '[\n' + model.map((m) => {
      const parts = [
        `index: ${m.index}`,
        `start: ${+m.start.toFixed(3)}`,
        `duration: ${+m.total.toFixed(3)}`,
        `ease: '${typeof m.ease === 'function' ? 'fn' : m.ease}'`,
      ];
      if (m.step) parts.push(`stagger: ${m.step}`);
      parts.push(`targets: ${m.n}`);
      return '  { ' + parts.join(', ') + ' }';
    }).join(',\n') + '\n]';
    const done = () => {
      const btn = this._el.copy, orig = btn.textContent;
      btn.textContent = 'Copied!'; setTimeout(() => { btn.textContent = orig; }, 1200);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(out).then(done).catch(() => console.log(out));
    } else { console.log(out); done(); }
  }

  _startTicker() {
    const gsap = this.gsap;
    if (this._tickFn) gsap.ticker.remove(this._tickFn);
    const e = this._el;
    this._tickFn = () => {
      const tl = this._tl; if (!tl) return;
      const dur = tl.duration(), t = tl.time();
      const p = dur ? t / dur : 0;
      if (!this._scrubbing) e.scrub.value = p;
      e.time.textContent = t.toFixed(3) + 's';
      e.playhead.style.left = (t * this._pps) + 'px';
      e.state.textContent = tl.paused() ? 'paused' : (tl.reversed() ? 'reversing' : 'playing');
      e.tracks.querySelectorAll('.bar').forEach((b) => {
        const m = this._readModel()[+b.dataset.index];
        if (!m) return;
        const end = m.start + m.total + (m.step ? (m.n - 1) * m.step : 0);
        b.classList.toggle('is-active', t >= m.start && t <= end && !tl.paused());
      });
    };
    gsap.ticker.add(this._tickFn);
  }

  _teardown() {
    if (this._tickFn && this.gsap) { this.gsap.ticker.remove(this._tickFn); this._tickFn = null; }
    if (this._keyHandler) this.removeEventListener('keydown', this._keyHandler);
  }
}

if (typeof customElements !== 'undefined' && !customElements.get(manifest.customElement)) {
  customElements.define(manifest.customElement, GsapTimelineDebugger);
}

/* Programmatic mount helper. Returns the element (call .destroy() to remove). */
export function mount(target, options = {}) {
  const el = document.createElement(manifest.customElement);
  if (options.gsap) el.gsap = options.gsap;
  if (options.scale != null) el.setAttribute('scale', options.scale);
  if (options.pps != null) el.setAttribute('pps', options.pps);
  (target || document.body).appendChild(el);
  if (options.timeline) el.timeline = options.timeline;
  return el;
}

export { GsapTimelineDebugger };
export default GsapTimelineDebugger;
