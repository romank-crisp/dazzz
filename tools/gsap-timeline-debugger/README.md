# GSAP Timeline Debugger

A **project-agnostic** dev tool, packaged as a self-contained Web Component, for
inspecting and live-editing any [GSAP](https://gsap.com) timeline. Built to be
one tool inside a larger dev toolset — it has no dependency on any host project.

- Visualises every child tween as a **Gantt bar**, one swimlane per target.
- **Transport**: play / pause / restart / reverse / speed.
- **Click the track** to seek to a time and play from there.
- **Drag a bar** to reposition the tween (live `startTime()`).
- **Drag a bar's grip** to restretch it (live `duration()`).
- **Optional 16:9 preview pane** (`slot="preview"`), scaled to taste.
- **Copy state** dumps the current timeline structure as JSON.

Isolation is via **Shadow DOM**, so the tool injects no global CSS and cannot
collide with the host page.

---

## Why this shape

The tool is a custom element so a host platform can mount it three ways without
adopting any framework:

| Need | How |
|------|-----|
| Drop into static HTML | `<gsap-timeline-debugger>` |
| Mount from JS / a framework | `mount(target, opts)` |
| Discover & describe at build time | `manifest` export / `manifest.json` |

GSAP is a **peer dependency** — the host provides it (so the tool inspects the
host's *real* timeline instances rather than a separate copy).

---

## Quick start

```html
<script type="module">
  import gsap from 'https://cdn.jsdelivr.net/npm/gsap@3.13.0/+esm';
  import { mount } from './gsap-timeline-debugger.js';

  const tl = gsap.timeline()
    .to('.a', { x: 200, duration: 0.6 })
    .to('.b', { y: 100, duration: 0.5 }, '-=0.2')
    .to('.c', { opacity: 1, stagger: 0.1, duration: 0.4 });

  mount(document.querySelector('#dock'), { gsap, timeline: tl });
</script>
```

Declarative equivalent:

```html
<gsap-timeline-debugger scale="0.4"></gsap-timeline-debugger>
<script type="module">
  import './gsap-timeline-debugger.js';
  const el = document.querySelector('gsap-timeline-debugger');
  el.gsap = window.gsap;     // or any GSAP instance
  el.timeline = myTimeline;
</script>
```

---

## API

### Properties

| Property   | Type                | Default        | Notes |
|------------|---------------------|----------------|-------|
| `timeline` | GSAP Timeline/Tween | —              | **Required.** The thing to inspect. |
| `gsap`     | GSAP instance       | `window.gsap`  | Needed for the ticker + setters. |
| `scale`    | number `0–1`        | `0.4`          | Preview-pane scale. Also a reflected attribute. |
| `pps`      | number              | `280`          | Gantt horizontal pixels-per-second. Also an attribute. |

### Slots

| Slot      | Purpose |
|-----------|---------|
| `preview` | Optional live element(s) shown, scaled, in a 16:9 pane. The pane stays hidden until something is slotted. |

```html
<gsap-timeline-debugger>
  <div slot="preview"><!-- the elements your timeline animates --></div>
</gsap-timeline-debugger>
```

### Methods

| Method       | Effect |
|--------------|--------|
| `refresh()`  | Re-read the timeline and redraw the Gantt. |
| `destroy()`  | Detach the GSAP ticker, remove listeners, remove the element. |

### Events

| Event        | `detail` | When |
|--------------|----------|------|
| `tween-edit` | `{ index, startTime, duration }` | After a drag edit lands. |
| `seek`       | `{ time }` | On track click-to-seek. |

---

## Editing model

Edits are applied **directly to the live tween** via GSAP's public setters
(`tween.startTime(s)`, `tween.duration(s)`), so they work on any timeline with no
rebuild step:

- **Move** — drag a bar's body → `startTime()`.
- **Stretch** — drag the right grip → `duration()`.
- **Stretch from start** — drag the left grip → `startTime()` + `duration()`.

For staggered tweens the per-item bar width is derived as
`duration() − (n−1)·staggerStep`, so the displayed bars stay consistent after a
resize. Ease is shown read-only (GSAP has no clean live-ease setter); use
**Copy state** to export tuned values back into source.

---

## Mounting into a toolset platform

The platform agent only needs the `manifest.json` to register the tool and the
ES module entry to load it:

```js
import { manifest, mount } from './tools/gsap-timeline-debugger/gsap-timeline-debugger.js';

platform.register(manifest, {
  // platform decides where the dock lives; the tool fills it
  open: (container, ctx) => mount(container, { gsap: ctx.gsap, timeline: ctx.activeTimeline }),
});
```

Contract summary for the platform:

- **Entry**: `gsap-timeline-debugger.js` (ES module, side-effect: defines the
  custom element on import).
- **Isolation**: Shadow DOM. Safe to mount anywhere; no global styles.
- **Peer dep**: a GSAP `>=3` instance, supplied by the host.
- **Lifecycle**: `mount()` returns the element; call `.destroy()` to clean up.
- **Sizing**: fills its container (`height: 100%` friendly). Suggested dock:
  bottom, `minHeight: 360`.

This is the first tool in the set; future tools should follow the same shape —
ES module + `manifest.json` + Shadow-DOM custom element + `mount()` helper — so
the platform can treat them uniformly.
