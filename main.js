/* ============================================================================
   Dazzz Universe — Case Study (En Coulisses)
   Single-file architecture. Deterministic lifecycle.

   Lifecycle:
     1. bootstrap()       Plugins, Lenis, scroll-restore reset.
     2. runNavBehavior()  Word-mask + compact toggle (idle in hero phase).
     3. runHeroIntro()    Card collage → fullscreen expansion → text reveal.
     4. afterHero()       Unlock scroll, mount IntersectionObserver for theme.
     5. runSections()     gsap.context() for synopsis/gallery — runs after hero.

   Why this order:
     - bootstrap stops Lenis BEFORE the user can scroll (history restore).
     - Section animations register AFTER hero so layout is settled and
       ScrollTrigger reads accurate positions.
     - Nav behavior is independent — runs early but listens passively until
       afterHero() flips data-hero-active off.
   ============================================================================ */

(() => {
  'use strict';

  /* ── Capabilities ────────────────────────────────────────────────────── */
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const has = {
    gsap:          !!window.gsap,
    scrollTrigger: !!window.ScrollTrigger,
    flip:          !!window.Flip,
    lenis:         !!window.Lenis,
  };

  /* ── Debug flags — control the in-page GSAP HUD and ScrollTrigger markers.
     HUD     → `?gsapDebug=1`   or  `localStorage.gsapDebug = '1'`
     Markers → `?gsapMarkers=1` or  `localStorage.gsapMarkers = '1'`
     Markers are split off because they only attach at ScrollTrigger
     creation time (require a full reload to toggle) and tend to clutter. */
  const _qs = new URLSearchParams(location.search);
  const GSAP_DEBUG   = _qs.has('gsapDebug')   || localStorage.getItem('gsapDebug')   === '1';
  const GSAP_MARKERS = _qs.has('gsapMarkers') || localStorage.getItem('gsapMarkers') === '1';

  /* When the HUD is on, retain every named timeline ever created so the list
     stays populated after timelines complete (gsap removes finished children
     from globalTimeline). Patch `gsap.timeline` once at import time. */
  const _retainedTimelines = [];
  if (GSAP_DEBUG && window.gsap) {
    const _origTimeline = gsap.timeline.bind(gsap);
    gsap.timeline = function patchedTimeline(vars, ...rest) {
      const tl = _origTimeline(vars, ...rest);
      if (vars && vars.id) _retainedTimelines.push(tl);
      return tl;
    };
  }

  // Disable browser scroll restoration — we always start at 0 so the hero
  // intro plays from a clean state.
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  window.scrollTo(0, 0);

  let lenis = null;
  const ARROW_RIGHT_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M12 5l7 7-7 7"/></svg>';

  /* ── 1. Bootstrap ───────────────────────────────────────────────────── */
  function bootstrap() {
    if (!has.gsap) return;
    if (has.scrollTrigger) gsap.registerPlugin(ScrollTrigger);
    if (has.flip)          gsap.registerPlugin(Flip);
    gsap.defaults({ ease: 'expo.out', duration: 0.9 });

    if (GSAP_MARKERS && has.scrollTrigger) {
      ScrollTrigger.defaults({ markers: true });
    }

    if (has.lenis) {
      lenis = new Lenis({
        duration: reduced ? 0 : 1.1,
        easing: (t) => 1 - Math.pow(1 - t, 4),
        smoothWheel: !reduced,
        smoothTouch: false,
      });
      lenis.on('scroll', ScrollTrigger.update);
      gsap.ticker.add((time) => lenis.raf(time * 1000));
      gsap.ticker.lagSmoothing(0);

      // If hero intro is on the page, lock scroll until animation completes.
      if (document.getElementById('heroIntro')) lenis.stop();
    }
  }

  /* ── Word splitter (shared helper) ──────────────────────────────────── */
  function splitWords(el) {
    if (!el) return [];
    const out = [];
    const walk = (node) => {
      [...node.childNodes].forEach((child) => {
        if (child.nodeType === Node.TEXT_NODE) {
          const frag = document.createDocumentFragment();
          child.nodeValue.split(/(\s+)/).forEach((p) => {
            if (!p) return;
            if (/^\s+$/.test(p)) {
              frag.appendChild(document.createTextNode(p));
              return;
            }
            const span = document.createElement('span');
            span.className = 'split-word';
            span.textContent = p;
            frag.appendChild(span);
            out.push(span);
          });
          node.replaceChild(frag, child);
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          walk(child);
        }
      });
    };
    walk(el);
    return out;
  }

  /* Group split-word spans into visual lines by Y position. */
  function lineGroups(words, tolerance = 12) {
    if (!words.length) return [];
    const buckets = [];
    words.forEach((w) => {
      const y = w.getBoundingClientRect().top;
      const hit = buckets.find((b) => Math.abs(b.y - y) <= tolerance);
      if (hit) hit.words.push(w);
      else     buckets.push({ y, words: [w] });
    });
    buckets.sort((a, b) => a.y - b.y);
    return buckets.map((b) => b.words);
  }

  /* Counts a number from 0 → target, restoring original suffix. */
  function tweenCalloutNum(el, delay) {
    if (!el || !has.gsap) return;
    const raw = el.textContent.trim();

    const plusMatch = raw.match(/^([\d,]+)\s*\+\s*(\d+)(.*)$/);
    if (plusMatch) {
      const a = parseInt(plusMatch[1].replace(/,/g, ''), 10);
      const b = parseInt(plusMatch[2], 10);
      const suffix = plusMatch[3] || '';
      const obj = { a: 0, b: 0 };
      gsap.to(obj, {
        a, b, duration: 1.8, ease: 'power3.out', delay: delay || 0,
        onUpdate()   { el.textContent = Math.round(obj.a) + ' + ' + Math.round(obj.b) + suffix; },
        onComplete() { el.textContent = raw; },
      });
      return;
    }

    const m = raw.match(/^([\d,]+\.?\d*)(.*)/);
    if (!m) return;
    const target  = parseFloat(m[1].replace(/,/g, ''));
    const suffix  = m[2] || '';
    const isFloat = m[1].includes('.');
    const useComma = m[1].includes(',');
    const obj = { v: 0 };

    gsap.to(obj, {
      v: target, duration: 1.8, ease: 'power3.out', delay: delay || 0,
      onUpdate() {
        const n = isFloat
          ? obj.v.toFixed(1)
          : useComma
            ? Math.round(obj.v).toLocaleString('en-US')
            : String(Math.round(obj.v));
        el.textContent = n + suffix;
      },
      onComplete() { el.textContent = raw; },
    });
  }

  /* Measure nav height → --nav-h on root.
     Skip while nav is compact: --nav-h should always reflect the expanded
     reference, so heroIntro's negative margin-top stays stable when the
     nav transitions between compact and expanded (no layout jumps). */
  function syncNavHeight(nav) {
    if (nav.dataset.scrolled === 'true') return;
    const h = nav.offsetHeight;
    document.documentElement.style.setProperty('--nav-h', h + 'px');
  }

  /* ── 2. Nav behavior ────────────────────────────────────────────────── */
  function runNavBehavior() {
    const nav = document.querySelector('.site-nav');
    if (!nav) return;

    // ── DEBUG ──────────────────────────────────────────────────────────────
    // Hide the nav while iterating on lower sections. Set true to hide.
    const SKIP_NAV = false;
    if (SKIP_NAV) { nav.style.display = 'none'; return; }
    // ───────────────────────────────────────────────────────────────────────

    // Initial measurement + on every resize. ResizeObserver also catches
    // the height change when the nav transitions between expanded/compact.
    syncNavHeight(nav);
    window.addEventListener('resize', () => syncNavHeight(nav), { passive: true });
    if ('ResizeObserver' in window) {
      new ResizeObserver(() => syncNavHeight(nav)).observe(nav);
    }

    /* Compute the X distance the DAZZZ letters need to travel so the
       word's left edge lands at the nav's left padding. Measured once on
       init and again on resize. Must be read while the nav is EXPANDED
       (otherwise letters are already translated). */
    const syncLogoShift = () => {
      if (nav.dataset.scrolled === 'true') return;
      const logo = nav.querySelector('.site-nav__logo');
      if (!logo) return;
      const lr = logo.getBoundingClientRect();
      const nr = nav.getBoundingClientRect();
      const padL = parseFloat(getComputedStyle(nav).paddingLeft) || 0;
      const shift = (nr.left + padL) - lr.left;
      document.documentElement.style.setProperty('--logo-shift-x', shift + 'px');
    };
    syncLogoShift();
    window.addEventListener('resize', syncLogoShift, { passive: true });

    /* Word-mask hover: each link's text is wrapped as a SINGLE mask unit
       so multi-word labels ("Awards & Press", "Contact Us") render as one
       tight phrase — no per-word gaps. Whole phrase slides up to reveal
       the arrow + label. */
    nav.querySelectorAll('.site-nav__link').forEach((link) => {
      if (link.dataset.maskDone) return;
      const text = (link.textContent || '').trim().replace(/\s+/g, ' ');
      if (!text) return;
      link.textContent = '';

      const wrap = document.createElement('span');
      wrap.className = 'nav-word';
      wrap.style.setProperty('--i', '0');

      const inner = document.createElement('span');
      inner.className = 'nav-word__inner';

      const a = document.createElement('span');
      a.className = 'nav-word__row';
      a.textContent = text;

      const b = document.createElement('span');
      b.className = 'nav-word__row nav-word__row--alt';
      b.setAttribute('aria-hidden', 'true');
      const icon = document.createElement('span');
      icon.className = 'nav-word__icon';
      icon.innerHTML = ARROW_RIGHT_SVG;
      b.appendChild(icon);
      const txt = document.createElement('span');
      txt.textContent = text;
      b.appendChild(txt);

      inner.append(a, b);
      wrap.appendChild(inner);
      link.appendChild(wrap);
      link.dataset.maskDone = '1';
    });

    /* The legacy in-nav language drawer was removed in favour of the new
       language banner (runLangBanner). The handlers that used to toggle
       `data-lang-open` here were also bound to `[data-lang-toggle]`, which
       the new nav globe also uses — so every globe click both opened the
       banner AND set `data-lang-open="true"`, which the legacy CSS uses
       to hide the logo. Drop those handlers entirely. */

    /* ── Compact / expanded state machine ────────────────────────────────
       Goal: deterministic, smooth, user-intent-driven. Three layers
       eliminate jitter from Lenis frame-easing:

         · NOISE_PX     sub-pixel dy (bounce / momentum tail) is ignored
         · UP_DELTA     60 px cumulative upward scroll required to expand
         · COOLDOWN_MS  minimum interval between state flips. If a flip
                        is requested during cooldown, the desired state
                        is buffered and applied (or cancelled if intent
                        reverts) when the cooldown ends.

       Triggers:
         expand   when scrollY < THRESHOLD              (at top)
                  when accumulated up-scroll ≥ UP_DELTA  (scroll-up)
         compact  when scrolling DOWN past THRESHOLD

       Hero entrance (data-hero-active="true") locks state to expanded. */
    const THRESHOLD   = 80;
    const UP_DELTA    = 60;
    const NOISE_PX    = 0.5;
    const COOLDOWN_MS = 380;     // ≈ longest CSS nav transition (0.4 s)

    let lastY        = 0;
    let upAccum      = 0;
    let state        = null;     // applied state
    let pendingState = null;     // desired state buffered during cooldown
    let lastChangeAt = -Infinity;
    let pendingTimer = null;

    const applyState = (next) => {
      if (next === state) return;
      state = next;
      lastChangeAt = performance.now();
      nav.dataset.scrolled = (next === 'compact') ? 'true' : 'false';
    };

    // Hide / show — driven by scroll direction past THRESHOLD.
    // Scrolling up past UP_DELTA reveals AND expands the nav (logo returns
    // immediately); scrolling down hides + compacts it.
    const setHidden = (hide) => {
      const isHidden = nav.dataset.hidden === 'true';
      if (hide === isHidden) return;
      if (hide) nav.dataset.hidden = 'true';
      else      nav.removeAttribute('data-hidden');
    };

    const setState = (next) => {
      // Already at desired state → cancel any pending opposite flip.
      if (next === state) {
        if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = null; }
        pendingState = null;
        return;
      }
      // Outside cooldown → apply immediately.
      const wait = (lastChangeAt + COOLDOWN_MS) - performance.now();
      if (wait <= 0) {
        applyState(next);
        return;
      }
      // Inside cooldown → buffer the latest desired state for later.
      pendingState = next;
      if (pendingTimer) return;
      pendingTimer = setTimeout(() => {
        pendingTimer = null;
        const target = pendingState;
        pendingState = null;
        if (target && target !== state) applyState(target);
      }, wait);
    };

    applyState('expanded');

    /* ── Theme probe ─────────────────────────────────────────────────────
       Sample the element directly under the nav (centre x, navBottom + 1px),
       walk up to the nearest [data-theme]. If "ink" → dark; otherwise light.
       Runs on every scroll/resize and reacts to per-panel theme changes
       inside pinned horizontal scrolls (the gallery's --hl panel).        */
    let lastTheme = null;
    const setTheme = (next) => {
      if (next === lastTheme) return;
      lastTheme = next;
      document.body.dataset.navTheme = next;
    };

    const probeTheme = () => {
      const probeY = nav.getBoundingClientRect().bottom + 1;
      const probeX = window.innerWidth / 2;
      const els = document.elementsFromPoint(probeX, probeY);
      let theme = 'light';
      for (const el of els) {
        const themed = el.closest && el.closest('[data-theme]');
        if (themed) {
          theme = themed.dataset.theme === 'ink' ? 'dark' : 'light';
          break;
        }
      }
      setTheme(theme);
    };

    /* ── Scroll handler ──────────────────────────────────────────────── */
    const onScrollUpdate = (scrollY) => {
      const dy = scrollY - lastY;
      lastY = scrollY;

      // Hero entrance: always expanded + visible, no compact transitions.
      if (document.body.dataset.heroActive === 'true') {
        setState('expanded');
        setHidden(false);
        upAccum = 0;
      } else if (scrollY < THRESHOLD) {
        // At top: forced expanded + visible.
        setState('expanded');
        setHidden(false);
        upAccum = 0;
      } else if (Math.abs(dy) < NOISE_PX) {
        // Sub-pixel bounce / momentum tail — ignore for state, not for theme.
      } else if (dy > 0) {
        // Scrolling DOWN past threshold → compact + hide.
        upAccum = 0;
        setState('compact');
        setHidden(true);
      } else {
        // Scrolling UP → accumulate. Past UP_DELTA, reveal AND expand so the
        // logo comes back immediately (not only once the top is reached).
        upAccum += -dy;
        if (upAccum >= UP_DELTA) {
          setState('expanded');
          setHidden(false);
        }
      }

      probeTheme();
    };

    if (lenis) {
      lenis.on('scroll', ({ scroll }) => onScrollUpdate(scroll));
    } else {
      window.addEventListener('scroll', () => onScrollUpdate(window.scrollY), { passive: true });
    }

    // Re-probe on resize and when hero-active flips (entrance starts/ends).
    window.addEventListener('resize', probeTheme, { passive: true });
    if ('MutationObserver' in window) {
      new MutationObserver(probeTheme).observe(document.body, {
        attributes: true,
        attributeFilter: ['data-hero-active'],
      });
    }

    // Initial probe so first paint matches what's under the nav.
    probeTheme();
  }

  /* ── 3. Hero intro animation ───────────────────────────────────────── */
  function runHeroIntro() {
    const intro = document.getElementById('heroIntro');
    if (!intro || !has.gsap) return Promise.resolve();

    // index.html uses the two-image WebGL hero; about.html uses the original collage.
    if (intro.dataset.heroType === 'about') return runAboutHeroIntro(intro);

    // ── DEBUG SHORT-CIRCUIT ────────────────────────────────────────────
    // Skip the full hero collage/expansion animation so the page is
    // immediately interactive while iterating on later sections. Set
    // SKIP_HERO_INTRO = false to restore the production intro.
    const SKIP_HERO_INTRO = false;
    if (SKIP_HERO_INTRO) {
      intro.style.display = 'none';
      document.body.dataset.heroActive = 'false';
      return Promise.resolve();
    }

    // Mark page in "hero" theme — flips nav to dark/transparent variant.
    document.body.dataset.heroActive = 'true';

    const stackEl = document.getElementById('hiStack');
    if (!stackEl) return Promise.resolve();

    // Reduced motion: skip animation, jump to end state.
    if (reduced) {
      // Build only the video card at fullscreen and show title.
      const videoCard = document.createElement('div');
      videoCard.className = 'hi-card';
      Object.assign(videoCard.style, {
        position: 'absolute', inset: '0', width: '100%',
        borderRadius: '0', transform: 'none',
      });
      const vid = document.createElement('video');
      Object.assign(vid, { src: 'assets/video/vca-bolshoi-hero.mp4', autoplay: true, muted: true, loop: true, playsInline: true });
      vid.setAttribute('playsinline', '');
      Object.assign(vid.style, { width: '100%', height: '100%', objectFit: 'cover' });
      videoCard.appendChild(vid);
      stackEl.appendChild(videoCard);
      const overlay = document.getElementById('hiOverlay');
      const text = document.getElementById('hiText');
      if (overlay) overlay.style.opacity = '1';
      if (text) text.style.opacity = '1';
      return Promise.resolve();
    }

    const IMGS = [
      'assets/img/cases/vca-bolshoi/thumb/vca-1.png',
      'assets/img/cases/vca-bolshoi/thumb/vca-2.png',
      'assets/img/cases/vca-bolshoi/thumb/vca-3.png',
      'assets/img/cases/vca-bolshoi/thumb/vca-4.png',
      'assets/img/cases/vca-bolshoi/thumb/vca-5.png',
      'assets/img/cases/vca-bolshoi/thumb/vca-6.png',
      'assets/img/cases/vca-bolshoi/thumb/vca-7.png',
      'assets/img/cases/vca-bolshoi/thumb/vca-8.png',
      'assets/img/cases/vca-bolshoi/thumb/vca-9.png',
      'assets/img/cases/vca-bolshoi/thumb/vca-10.png',
      'assets/img/cases/vca-bolshoi/thumb/vca-11.png',
      'assets/img/cases/vca-bolshoi/thumb/vca-12.png',
    ];
    const VIDEO_SRC = 'assets/video/vca-bolshoi-hero.mp4';

    // Build image cards
    IMGS.forEach((src, i) => {
      const card = document.createElement('div');
      card.className = 'hi-card';
      card.style.zIndex = i + 1;
      const img = Object.assign(document.createElement('img'), { src, alt: '', draggable: false });
      card.appendChild(img);
      stackEl.appendChild(card);
    });

    // Build video card (last, highest z-index, expands to fill)
    const videoCard = document.createElement('div');
    videoCard.className = 'hi-card';
    videoCard.style.zIndex = IMGS.length + 1;
    const vid = document.createElement('video');
    Object.assign(vid, { src: VIDEO_SRC, autoplay: true, muted: true, loop: true, playsInline: true });
    vid.setAttribute('playsinline', '');
    videoCard.appendChild(vid);
    stackEl.appendChild(videoCard);

    const cards    = gsap.utils.toArray('.hi-card');
    const lastCard = cards[cards.length - 1];

    // Seed all cards: tiny, invisible, scattered.
    gsap.set(cards, {
      scale:    0.04,
      opacity:  0,
      rotation: () => gsap.utils.random(-15, 15),
      x:        () => gsap.utils.random(-40, 40),
      y:        () => gsap.utils.random(-30, 30),
      transformOrigin: 'center center',
    });

    // Title words — split + hide.
    const words = ['hiT1', 'hiT2', 'hiT3'].flatMap((id) => {
      const el = document.getElementById(id);
      if (!el) return [];
      // Mark them as hi-sw for the existing CSS hook.
      const ws = splitWords(el);
      ws.forEach((w) => w.classList.add('hi-sw'));
      return ws;
    });
    gsap.set(words, { y: 44, opacity: 0, rotation: 3 });

    // fillScale is evaluated at tween-start time so the video card has
    // its natural rendered dimensions. Final size = cover-fit × 1.95
    // (1.5 × 1.3 — scaled up 30% from the prior 1.5 ceiling).
    const fillScale = () => {
      const r = lastCard.getBoundingClientRect();
      const w = r.width  || 320;
      const h = r.height || 440;
      return Math.max(window.innerWidth / w, window.innerHeight / h) * 1.02 * 1.95;
    };

    return new Promise((resolve) => {
      const tl = gsap.timeline({
        id: 'heroIntro',
        delay: 0.35,
        defaults: { ease: 'power4.out' },
        onComplete: resolve,
      });

      // 1 — Cards appear stacked at center (x: 0). All deterministic, no
      //     randomness — every card lands at viewport center; the video
      //     card is the final layer that expands.
      cards.forEach((card, i) => {
        tl.to(card, {
          scale:    1,
          opacity:  1,
          rotation: 0,
          x:        0,
          y:        0,
          duration: 1.1,
        }, i * 0.13);
      });

      // 2 — Video card expands fullscreen
      tl.to(lastCard, {
        scale:        fillScale,
        x:            0,
        y:            0,
        rotation:     0,
        borderRadius: 0,
        duration:     1.8,
        ease:         'expo.inOut',
      }, '>-0.1');

      // 3 — Atmospheric overlay fades in mid-expansion
      tl.to('#hiOverlay', { opacity: 1, duration: 1.2 }, '-=1.2');

      // 4 — Title fades + word-stagger
      tl.set('#hiText', { opacity: 1 }, '-=1.0');
      tl.to(words, {
        y: 0, opacity: 1, rotation: 0,
        duration: 1.0, ease: 'power3.out',
        stagger: { each: 0.05, from: 'start' },
      }, '<');

      // 5 — Hold so user perceives the final composition
      tl.to({}, { duration: 0.8 });
    });
  }

  /* ── 3b. About-page hero — split panel text + SVG illustration ──────────
     Sequence:
       0. Fetch SVG inline so individual paths can be animated.
       1. Client label fades up                       (t=0.2)
       2. "El" title word clips up from overflow      (t=0.35)
       3. "Coulisse" clips up, slight offset           (t=0.48)
       4. Subtitle fades up                           (t=0.58)
       5. Dark right panel fades in                   (t=0.3)
       6. SVG paths stagger in, sorted bottom→top     (t=0.75)
          — the shoe "grows" upward from the ground
       7. 3 accent teal paths pop in last             (after base)
       8. Hold 0.6 s, resolve (scroll unlocks).
  */
  function runAboutHeroIntro(intro) {
    if (!has.gsap) return Promise.resolve();

    document.body.dataset.heroActive = 'true';

    const illustEl = document.getElementById('hiIllustration');

    // ── Reduced-motion: show everything immediately ───────────────────────
    if (reduced) {
      ['hiClient','hiSub'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.opacity = '1';
      });
      ['hiTW1','hiTW2'].forEach(id => {
        const el = document.getElementById(id);
        if (el) gsap.set(el, { y: 0 });
      });
      if (illustEl) illustEl.style.opacity = '1';
      return Promise.resolve();
    }

    // ── Set initial hidden states ─────────────────────────────────────────
    gsap.set('#hiClient', { opacity: 0, y: 18 });
    gsap.set('#hiTW1, #hiTW2', { y: '108%' });   // inside overflow:hidden clip
    gsap.set('#hiSub',   { opacity: 0, y: 18 });
    // illustEl opacity set to 0 via CSS

    // Hero illustration is either the default VCA SVG (per-path reveal) or,
    // for other cases, a single image via [data-hero-img]. [data-hero-svg]
    // can override the SVG source.
    const heroImg = illustEl && illustEl.dataset.heroImg;
    const svgSrc  = (illustEl && illustEl.dataset.heroSvg) || 'assets/img/cases/vca-bolshoi/vca-bolshoi-header.svg';

    // ── Load SVG inline for per-path animation ────────────────────────────
    return new Promise((resolve) => {
      const load = heroImg
        ? Promise.resolve('')                         // image hero — skip SVG fetch
        : fetch(svgSrc).then(r => r.text()).catch(() => '');
      load
        .then((svgText) => {
          let shapes = [];
          let drawOn = false;   // stroke draw-on (line-art) vs opacity fade (fills)

          if (heroImg && illustEl) {
            illustEl.innerHTML = `<img class="hi-illustration__img" src="${heroImg}" alt="" decoding="async">`;
          } else if (svgText && illustEl) {
            illustEl.innerHTML = svgText;
            const svgEl = illustEl.querySelector('svg');
            if (svgEl) {
              // Remove fixed dimensions so CSS controls the size
              svgEl.removeAttribute('width');
              svgEl.removeAttribute('height');
              // Let CSS flexbox center it — just strip inline sizing
              svgEl.style.cssText = 'pointer-events:none;';

              // Content-agnostic reveal: gather EVERY drawable shape (paths,
              // lines, basic shapes — fills or strokes), then order them
              // bottom→top by bounding-box centre (getBBox Y desc) so any
              // header SVG rises into place with the same principle.
              shapes = [...svgEl.querySelectorAll('path, line, polyline, polygon, circle, ellipse, rect')]
                .sort((a, b) => {
                  try {
                    const ba = a.getBBox(), bb = b.getBBox();
                    return (bb.y + bb.height / 2) - (ba.y + ba.height / 2);
                  } catch { return 0; }
                });

              // Pick the reveal style from the SVG's own nature, so it stays
              // agnostic to the file: if most shapes are stroked outlines with
              // a measurable length (line-art), DRAW each one on via
              // stroke-dashoffset; otherwise (solid fills) fall back to the
              // bottom→top opacity fade. Same ordering principle either way.
              const lengths = new Map();
              const strokable = shapes.filter((s) => {
                let len = 0;
                try { len = s.getTotalLength(); } catch { len = 0; }
                lengths.set(s, len);
                const stroke = getComputedStyle(s).stroke;
                return len > 0 && stroke && stroke !== 'none';
              });
              drawOn = shapes.length > 0 && strokable.length >= shapes.length / 2;

              if (drawOn) {
                // Prime each stroke fully "undrawn"; shapes stay opaque (their
                // fill is none, so only the hidden stroke is invisible).
                shapes.forEach((s) => {
                  const len = lengths.get(s) || 0;
                  s.style.strokeDasharray  = len;
                  s.style.strokeDashoffset = len;
                });
              } else {
                gsap.set(shapes, { opacity: 0 });
              }
            }
          }

          // ── GSAP timeline ──────────────────────────────────────────────
          // Full sequence is tuned to land at ~2.9s — text snaps in fast up
          // front, then the SVG path reveal (the staggered centerpiece) rises
          // bottom→top across the remaining time.
          const tl = gsap.timeline({
            id: 'aboutHeroIntro',
            delay: 0.15,
            defaults: { ease: 'power4.out' },
            onComplete: resolve,
          });

          // 1 — Client label fades up
          tl.to('#hiClient', { opacity: 1, y: 0, duration: 0.5 }, 0.1);

          // 2 — Title: "El" clips up from overflow hidden container
          tl.to('#hiTW1', { y: '0%', duration: 0.7, ease: 'expo.out' }, 0.22);

          // 3 — "Coulisse" follows with slight offset
          tl.to('#hiTW2', { y: '0%', duration: 0.7, ease: 'expo.out' }, 0.34);

          // 4 — Subtitle fades up
          tl.to('#hiSub', { opacity: 1, y: 0, duration: 0.6 }, 0.46);

          // 5 — Illustration layer fades in (just before the path reveal)
          tl.to('#hiIllustration', { opacity: 1, duration: 0.6, ease: 'power2.out' }, 0.3);

          // 6 — Reveal every shape bottom→top. The total stagger window is
          //     FIXED (independent of shape count), so a 12-shape or a
          //     200-shape header animate over the same duration with the
          //     same rhythm — fully agnostic to the SVG's content.
          if (shapes.length) {
            tl.to(shapes, drawOn
              ? {
                  strokeDashoffset: 0,            // draw each stroke on
                  duration: 1.0,
                  ease: 'power2.inOut',
                  stagger: { amount: 1.4, from: 0 },
                }
              : {
                  opacity: 1,                     // fade each fill in
                  duration: 0.5,
                  ease: 'power2.out',
                  stagger: { amount: 1.4, from: 0 },
                },
              0.55);
          }

          // 7 — Brief hold on the final frame
          tl.to({}, { duration: 0.3 });
        });
    });
  }

  /* ── 4. After hero — unlock scroll, drop the entrance lock ──────────────
     Theme detection is owned by the probe in runNavBehavior(); this only
     needs to release the entrance-state lock so compact-on-scroll resumes.
     The MutationObserver in runNavBehavior re-probes on this attribute flip. */
  function afterHero() {
    if (lenis) lenis.start();
    document.body.dataset.heroActive = 'false';
    // Hero locks Lenis, which freezes ScrollTrigger measurements. Now that
    // Lenis is alive and the layout is settled (gallery pin spacer in
    // place), re-measure every trigger so later sections (services, etc.)
    // fire at the correct scroll positions.
    if (window.ScrollTrigger) {
      requestAnimationFrame(() => ScrollTrigger.refresh());
    }
  }

  /* ── 5. Section animations (synopsis, gallery, etc.) ────────────────── */
  function runSections() {
    if (!has.gsap) return;

    const page = document.getElementById('page');
    if (!page) return;

    return gsap.context(() => {
      /* ABOUT — line-height scrub. Paragraphs start at 1.5× normal lh; as the
         user scrolls past, lh tightens to its resting value, so the block
         visually compacts vertically. Driven by ScrollTrigger scrub. */
      const aboutBody = document.querySelector('section[aria-label="About the project"] .intro__body');
      if (aboutBody && has.scrollTrigger) {
        const aboutParas = aboutBody.querySelectorAll('p');
        gsap.fromTo(aboutParas,
          { lineHeight: 2.175 },        /* 1.5 × 1.45 (resting body lh) */
          {
            lineHeight: 1.45,
            ease: 'none',
            scrollTrigger: {
              trigger: aboutBody,
              start: 'top 85%',
              end:   'bottom 40%',
              scrub: 0.6,
            },
          }
        );
      }

      /* SERVICES — list lines stagger up + fade in on scroll-into-view.
         Each <li> is wrapped once in an inner <span> so the parent's
         overflow:hidden masks the slide. Lists play SEQUENTIALLY:
         Creative Studio first, then Event Buro starts after Studio finishes.
         Uses IntersectionObserver instead of ScrollTrigger because the
         gallery's pin-spacer + Lenis combo confuses ScrollTrigger position
         math at the time we'd otherwise register this trigger. */
      const servicesLists = Array.from(document.querySelectorAll('[data-services-list]'));
      if (servicesLists.length && 'IntersectionObserver' in window) {
        const wrapped = servicesLists.map((list) => {
          const items = Array.from(list.querySelectorAll('li'));
          const inners = items.map((li) => {
            if (li.firstElementChild && li.firstElementChild.tagName === 'SPAN') {
              return li.firstElementChild;
            }
            const span = document.createElement('span');
            span.textContent = li.textContent;
            li.textContent = '';
            li.appendChild(span);
            return span;
          });
          gsap.set(inners, { yPercent: 110, opacity: 0 });
          return { list, inners };
        });

        const playList = (idx) => {
          if (idx >= wrapped.length) return;
          gsap.to(wrapped[idx].inners, {
            yPercent: 0, opacity: 1,
            duration: 0.9, ease: 'expo.out',
            stagger: 0.08,
            onComplete: () => playList(idx + 1),
          });
        };

        const io = new IntersectionObserver((entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              io.disconnect();
              playList(0);
              break;
            }
          }
        }, { rootMargin: '0px 0px -20% 0px' });
        io.observe(wrapped[0].list);
      }

      /* VIDEO BLEED — cinematic shutter reveal + slow settle ───────── */
      document.querySelectorAll('[data-video-bleed]').forEach((section) => {
        const media = section.querySelector('.video-bleed__media');
        if (!media || !has.scrollTrigger) return;

        // Closed letterbox + slight scale-up at rest.
        gsap.set(media, { clipPath: 'inset(50% 0 50% 0)', scale: 1.06 });

        ScrollTrigger.create({
          trigger: section,
          start: 'top 75%',
          once: true,
          onEnter() {
            const tl = gsap.timeline({ id: 'videoBleed', defaults: { ease: 'expo.out' } });
            tl.to(media, { clipPath: 'inset(0% 0 0% 0)', duration: 1.4 }, 0)
              .to(media, { scale: 1, duration: 2.0, ease: 'power3.out' }, 0);

            // Best-effort play in case autoplay was blocked until user interaction.
            const v = media;
            if (v.paused && v.tagName === 'VIDEO') v.play().catch(() => {});
          },
        });
      });

      /* SYNOPSIS — lead by lines + table rows ──────────────────────── */
      const synLead = document.querySelector('.synopsis .lead');
      const synRows = document.querySelectorAll('.synopsis__row');

      if (synLead && has.scrollTrigger) {
        const synWords = splitWords(synLead);
        ScrollTrigger.create({
          trigger: synLead,
          start: 'top 80%',
          once: true,
          onEnter() {
            const lines = lineGroups(synWords);
            lines.forEach((lineWords, i) => {
              gsap.from(lineWords, {
                y: 24, opacity: 0,
                duration: 0.78, ease: 'expo.out',
                stagger: 0.012,
                delay: i * 0.09,
              });
            });
          },
        });
      }

      if (synRows.length && has.scrollTrigger) {
        gsap.from(synRows, {
          y: 12, opacity: 0,
          duration: 0.6, ease: 'expo.out', stagger: 0.07,
          scrollTrigger: { trigger: '.synopsis__table', start: 'top 85%', once: true },
        });
      }


      /* GALLERY — pinned horizontal scroll + per-panel reveals ──────── */
      const pinSection = document.querySelector('[data-pin]');
      const rail       = pinSection ? pinSection.querySelector('.gallery__rail') : null;

      if (!pinSection || !rail || !has.scrollTrigger) return;

      const isWide      = window.matchMedia('(min-width: 900px)').matches;
      const getDistance = () => Math.max(0, rail.scrollWidth - window.innerWidth);

      // ── Full-bleed breakout ──────────────────────────────────────────────
      //    .gallery is 100vw wide but lives in the off-center 70% column, so
      //    its left edge sits at the column gutter, not viewport x:0. Reset
      //    the margin, measure the residual left offset, then pull it back so
      //    the section spans the true viewport (0 → 100vw). Recomputed on
      //    every ScrollTrigger refresh (resize, font load, layout settle).
      const gallerySection = pinSection.closest('.gallery');
      const fullBleed = () => {
        if (!gallerySection || !isWide) return;
        gallerySection.style.marginLeft = '0px';
        const left = gallerySection.getBoundingClientRect().left;
        gallerySection.style.marginLeft = (-left) + 'px';
      };
      fullBleed();
      if (has.scrollTrigger) ScrollTrigger.addEventListener('refreshInit', fullBleed);

      // ── Floating "next panel" arrow — centered in the viewport, visible
      //    only during the pinned horizontal scroll. Clicking jumps to the
      //    start of the next logical panel so the user can tap through
      //    instead of scrolling (also great on trackpads + touch).
      const galleryArrow = document.createElement('button');
      galleryArrow.className = 'gallery-arrow';
      galleryArrow.setAttribute('aria-label', 'Close highlights');
      galleryArrow.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
      document.body.appendChild(galleryArrow);

      // ── Horizontal scroll progress bar — spans the viewport bottom, fills in
      //    accent as the rail scrolls through the highlights (expanded state).
      const galleryProgress = document.createElement('div');
      galleryProgress.className = 'gallery-progress';
      galleryProgress.innerHTML = '<span class="gallery-progress__fill"></span>';
      document.body.appendChild(galleryProgress);
      const galleryProgressFill = galleryProgress.querySelector('.gallery-progress__fill');
      const updateGalleryProgress = () => {
        if (!galleryProgressFill || !rail) return;
        const dist = getDistance() || 1;
        const railX = -(gsap.getProperty(rail, 'x') || 0);
        const p = Math.min(1, Math.max(0, railX / dist));
        galleryProgressFill.style.transform = 'scaleX(' + p + ')';
      };

      let pinTween = null;
      let galleryST = null;

      if (isWide) {
        // The pinned element (pinSection) stays a true 100vh box so ScrollTrigger
        // measures it correctly. The scale/zoom is applied to the inner stage.
        const stage   = pinSection.querySelector('.gallery__stage') || pinSection;
        const mainCol = pinSection.closest('.page-cols__main');
        const colLeft = () => (mainCol ? mainCol.getBoundingClientRect().left : 0);
        // Resting card: full LEFT-COLUMN width, uniform scale so the content is
        // never squeezed (height just follows proportionally). It stays inside
        // the column and grows to the full viewport (scale 1) on scroll.
        const colScale = () => (mainCol ? mainCol.getBoundingClientRect().width / window.innerWidth : 1);

        // Default/resting transform — column-width card, anchored at its LEFT
        // edge and VERTICAL CENTRE (transform-origin 0% 50%). This single
        // choice does all the heavy lifting:
        //   • left-aligned  → the card sits in the left column (x = colLeft);
        //   • vertical-centre → the card is centred inside the 100vh pin, so
        //     when the pin is centred in the viewport the card is too;
        //   • growing scale colScale→1 fills the viewport symmetrically, so we
        //     need NO y-translate and NO dynamic start% (both were the source
        //     of the lag / stuck-expanded failures).
        gsap.set(stage, {
          transformOrigin: '0% 50%',
          x: colLeft,
          scale: colScale,
        });

        // The pin is a full 100vh box but the card is shorter and centred in
        // it, leaving (1-colScale)/2 of empty box above AND below. Pull the
        // surrounding blocks in by those halves so the 96px rhythm is kept on
        // both sides. Recomputed on every refresh.
        const tuneGap = () => {
          if (!gallerySection) return;
          const half = window.innerHeight * (1 - colScale()) / 2;
          gallerySection.style.marginTop    = (96 - half) + 'px';
          gallerySection.style.marginBottom = (-half) + 'px';
        };
        tuneGap();
        ScrollTrigger.addEventListener('refreshInit', tuneGap);

        // Rail offset of the first panel that shows numbers (first callout) so
        // the expand can land directly on it. offsetLeft is layout-based, so
        // it's unaffected by the pin's scale transform.
        const firstNumbersX = () => {
          const panel = rail.querySelector('.gallery__panel--callout');
          if (!panel) return 0;
          return Math.min(Math.max(0, panel.offsetLeft), getDistance());
        };

        // Scroll choreography, all in units of viewport height (vh):
        //   GROW   — expand to full viewport AND scroll the rail to the first
        //            numbers section simultaneously. The pin engages when the
        //            card is vertically CENTRED in the viewport (start below),
        //            so the grow begins from the middle — no top-edge snap.
        //   <rail> — horizontal panel scroll through the rest, full screen.
        //   SHRINK — collapse back to the card as the scroll ends.
        const vh     = () => window.innerHeight;
        const GROW   = 0.7, SHRINK = 0.6;

        pinTween = gsap.timeline({
          scrollTrigger: {
            trigger: pinSection,
            // Pin when the 100vh block is centred in the viewport — which, with
            // the centre-origin card, is exactly when the card is centred too.
            start: 'center center',
            end: () => '+=' + (vh() * (GROW + SHRINK) + (getDistance() - firstNumbersX())),
            pin: true,
            scrub: 0.6,
            invalidateOnRefresh: true,
            onEnter:      () => { galleryArrow.classList.add('gallery-arrow--visible'); galleryProgress.classList.add('gallery-progress--visible'); },
            onLeave:      () => { galleryArrow.classList.remove('gallery-arrow--visible'); galleryProgress.classList.remove('gallery-progress--visible'); },
            onEnterBack:  () => { galleryArrow.classList.add('gallery-arrow--visible'); galleryProgress.classList.add('gallery-progress--visible'); },
            onLeaveBack:  () => { galleryArrow.classList.remove('gallery-arrow--visible'); galleryProgress.classList.remove('gallery-progress--visible'); },
            onUpdate:     updateGalleryProgress,
          },
        });
        galleryST = pinTween.scrollTrigger;

        // Phase 1 — grow to full viewport AND scroll to the first numbers
        // section, simultaneously (both tweens share the 'grow' label).
        pinTween.addLabel('grow');
        pinTween.to(stage, {
          x: 0, scale: 1,
          ease: 'power2.inOut', duration: GROW,
        }, 'grow');
        pinTween.to(rail, {
          x: () => -firstNumbersX(),
          ease: 'power2.inOut', duration: GROW,
        }, 'grow');

        // Phase 2 — horizontal rail scroll through the remaining panels.
        pinTween.to(rail, {
          x: () => -getDistance(),
          ease: 'none',
          duration: (getDistance() - firstNumbersX()) / vh(),
        });

        // Phase 3 — shrink: full viewport → card once the scroll is over.
        pinTween.to(stage, {
          x: colLeft, scale: colScale,
          ease: 'power2.inOut', duration: SHRINK,
        });
      }

      // Arrow click: fast-forward past the entire gallery straight to the
      // Our Method block. Scroll affordance, not a panel stepper — the user
      // can already scroll panel-by-panel with the wheel/trackpad.
      galleryArrow.addEventListener('click', () => {
        if (!galleryST || !lenis) return;
        const methodEl = document.querySelector('.method--stack');
        const target   = methodEl || (galleryST.end + 100);
        lenis.scrollTo(target, {
          offset: -40,
          duration: 0.9,
          easing: t => 1 - Math.pow(1 - t, 3),
        });
      });

      const onReveal = (el, cb, hStart = 'left 88%', vStart = 'top 82%') => {
        if (pinTween) {
          ScrollTrigger.create({
            trigger: el, containerAnimation: pinTween,
            start: hStart, once: true, onEnter: cb,
          });
        } else {
          ScrollTrigger.create({
            trigger: el, start: vStart, once: true, onEnter: cb,
          });
        }
      };

      /* Opening text panel — HIGHLIGHTS title reveal */
      const textPanel = rail.querySelector('.gallery__panel--hl');
      if (textPanel) {
        const mark      = textPanel.querySelector('.hl-mark');
        const titleEl   = textPanel.querySelector('.hl-title');
        const rule      = textPanel.querySelector('.hl-rule');
        const caption   = textPanel.querySelector('.hl-caption');
        const titleWords = titleEl ? splitWords(titleEl) : [];

        // Initial state set immediately so there's no flash before reveal.
        if (mark)             gsap.set(mark,        { scaleX: 0, transformOrigin: 'left center' });
        if (titleWords.length) gsap.set(titleWords, { yPercent: 100, opacity: 0 });
        if (rule)             gsap.set(rule,        { scaleX: 0, transformOrigin: 'left center' });
        if (caption)          gsap.set(caption,     { y: 16, opacity: 0 });

        // The HIGHLIGHTS panel is the FIRST panel — it's on-screen from the
        // rail's start, so a containerAnimation 'enter from the right' trigger
        // never fires for it, and a 'top top' trigger on the pinned section is
        // unreliable (pin footgun). Trigger off the OUTER, non-pinned .gallery
        // section with a plain vertical start so it fires once on every page.
        const titleTrigger = gallerySection || textPanel;
        ScrollTrigger.create({
          trigger: titleTrigger,
          start: 'top 70%',
          once: true,
          onEnter() {
            const tl = gsap.timeline({ id: 'highlightsTitle', defaults: { ease: 'expo.out' } });
            if (mark)              tl.to(mark,        { scaleX: 1, duration: 0.7 }, 0);
            if (titleWords.length) tl.to(titleWords,  { yPercent: 0, opacity: 1, stagger: 0.06, duration: 1.0 }, 0.15);
            if (rule)              tl.to(rule,        { scaleX: 1, duration: 1.1, ease: 'power3.out' }, 0.35);
            if (caption)           tl.to(caption,     { y: 0, opacity: 1, duration: 0.6 }, 0.6);
          },
        });
      }

      /* Media panels — left-to-right curtain reveal */
      rail.querySelectorAll('.gallery__panel--media').forEach((fig) => {
        const img     = fig.querySelector('img, video');
        const caption = fig.querySelector('figcaption');

        gsap.set(fig, { clipPath: 'inset(0 100% 0 0)' });
        if (img) gsap.set(img, { scale: 1.08 });

        onReveal(fig, () => {
          const tl = gsap.timeline({ id: 'galleryPanelReveal' });
          tl.to(fig,       { clipPath: 'inset(0 0% 0 0)', duration: 0.85, ease: 'power2.inOut' }, 0)
            .to(img || {}, { scale: 1, duration: 1.4, ease: 'power3.out' }, 0);
          if (caption) tl.from(caption, { y: 10, opacity: 0, duration: 0.5, ease: 'expo.out' }, 0.6);
        }, 'left 95%', 'top 85%');
      });

      /* Per-panel parallax — light horizontal drag.
         As each panel scrolls past, the image inside slides from +X to -X
         within its frame, giving a "drag-behind" feel against the rail. */
      if (pinTween) {
        rail.querySelectorAll('.gallery__panel--media').forEach((fig) => {
          const img = fig.querySelector('img, video');
          if (!img) return;
          // Bigger range so the drag-behind reads — image translates +18%
          // → -18% across the panel's pass, plus a slight scale to hide the
          // edges that would otherwise be exposed by the translation.
          gsap.set(img, { scale: 1.18, transformOrigin: 'center center' });
          gsap.fromTo(img,
            { xPercent: 18 },
            {
              xPercent: -18,
              ease: 'none',
              scrollTrigger: {
                trigger: fig,
                containerAnimation: pinTween,
                start: 'left right',
                end: 'right left',
                scrub: true,
              },
            }
          );
        });
      }

      /* Callout panels — items + counters */
      rail.querySelectorAll('.gallery__panel--callout').forEach((panel) => {
        onReveal(panel, () => {
          panel.querySelectorAll('.callout-item').forEach((item, i) => {
            const numEl   = item.querySelector('.callout-num');
            const quoteEl = item.querySelector('.callout-quote');
            const labelEl = item.querySelector('.callout-label');
            const delay   = i * 0.13;

            gsap.from(item, { y: 28, opacity: 0, duration: 0.7, ease: 'expo.out', delay });
            if (numEl)   tweenCalloutNum(numEl, delay + 0.08);
            if (quoteEl) gsap.from(quoteEl, { yPercent: 30, opacity: 0, duration: 0.75, ease: 'expo.out', delay });
            if (labelEl) gsap.from(labelEl, { y: 8, opacity: 0, duration: 0.55, ease: 'expo.out', delay: delay + 0.22 });
          });
        }, 'left 90%', 'top 85%');
      });
    }, page);
  }

  /* ── Custom cursor — violet dot with lerp physics ───────────────────────
     Skipped on touch / coarse pointer devices (CSS handles default-cursor
     restore + display:none). On precise pointers, OS cursor is hidden via
     CSS and this dot follows with a soft lerp so it lags slightly behind
     the actual mouse position — gives the "physics" feel.
     Hover-targets (a, button, .tag, .site-nav__link) swap the dot to a
     larger ring via [data-hover="true"]. */
  function runCursor() {
    if (reduced) return;
    if (window.matchMedia('(hover: none), (pointer: coarse)').matches) return;

    const cursor = document.createElement('div');
    cursor.className = 'cursor';
    cursor.setAttribute('aria-hidden', 'true');
    cursor.dataset.hidden = 'true';
    // Rotating "PLAY PROJECT SHOWREEL" ring — visible only in [data-mode="play"]
    // state (hovering the video block). Text follows a clockwise circular path;
    // CSS keyframe rotates the whole SVG so the type orbits the play disc.
    cursor.innerHTML = `
      <svg class="cursor__ring" viewBox="0 0 100 100" aria-hidden="true">
        <defs>
          <path id="cursor-ring-path" d="M 50,15 a 35,35 0 1,1 0,70 a 35,35 0 1,1 0,-70"/>
        </defs>
        <text class="cursor__ring-text">
          <textPath href="#cursor-ring-path" startOffset="0">PLAY&#160;SHOWREEL&#160;·&#160;PLAY&#160;SHOWREEL&#160;·&#160;</textPath>
        </text>
      </svg>
    `;
    document.body.appendChild(cursor);

    let mx = window.innerWidth / 2, my = window.innerHeight / 2;
    let cx = mx, cy = my;
    const LERP = 0.18;     // higher = snappier, lower = laggier
    let firstMove = true;

    window.addEventListener('mousemove', (e) => {
      mx = e.clientX; my = e.clientY;
      if (firstMove) {
        cx = mx; cy = my; firstMove = false;
        cursor.dataset.hidden = 'false';
      }
    }, { passive: true });

    document.addEventListener('mouseleave', () => { cursor.dataset.hidden = 'true'; });
    document.addEventListener('mouseenter', () => { cursor.dataset.hidden = 'false'; });

    // Hover affordance — delegated to keep listeners cheap.
    const hoverSelector = 'a, button, .tag, [role="button"], input, textarea, select';
    document.addEventListener('mouseover', (e) => {
      if (e.target.closest?.(hoverSelector)) cursor.dataset.hover = 'true';
    });
    document.addEventListener('mouseout', (e) => {
      if (e.target.closest?.(hoverSelector)) cursor.dataset.hover = 'false';
    });

    // Cursor mode swap — over the full-bleed video the dot becomes a
    // play-button affordance (accent-filled disc + cream play triangle).
    // Direct enter/leave on the element avoids flickers from descendant
    // mouseover/mouseout bubbling.
    document.querySelectorAll('[data-video-bleed]').forEach((zone) => {
      zone.addEventListener('mouseenter', () => { cursor.dataset.mode = 'play'; });
      zone.addEventListener('mouseleave', () => { cursor.dataset.mode = ''; });
    });

    function tick() {
      cx += (mx - cx) * LERP;
      cy += (my - cy) * LERP;
      cursor.style.transform = `translate3d(${cx}px, ${cy}px, 0)`;
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }

  /* ── Footer mark — per-letter slide-in on hover ─────────────────────────
     Inline-fetch the horizontal wordmark SVG so each <path> (one per letter)
     becomes individually targetable. Letters are pushed outward from the
     wordmark's center at rest (so the mark visibly bleeds off-canvas) and
     gsap-staggered back to translateX:0 on hover.
     Bails silently if GSAP missing or fetch fails — the static <img>
     fallback continues to display the wordmark. */
  /* Footer wordmark — composed from 13 individual letter SVGs.
     Files numbered 1.svg … 12.svg + 14.svg (designer skipped 13).
     After all letters load we sum their (natural-width / natural-height)
     ratios and set --mark-h = 100vw / Σ ratios on the wrap. That makes
     the rendered widths sum to exactly 100 vw with no gaps. The hover
     compress (parent scaleX 0.7 + per-letter scaleX 1/0.7) is pure CSS. */
  async function runFooterMark() {
    const wrap = document.querySelector('[data-footer-mark]');
    if (!wrap) return;

    const BASE  = 'assets/img/logo/lets-dazz/';
    const FILES = ['l.svg', 'e.svg', 't.svg', 's.svg', 'Vector-1.svg', 'a.svg', 'z.svg', 'z.svg', 'exclamation.svg'];
    const GAP_BEFORE = 4; // word-gap before index 4 (the D)

    wrap.innerHTML = '';
    const line = document.createElement('div');
    line.className = 'footer__mark-line';

    const imgs = FILES.map((file, i) => {
      if (i === GAP_BEFORE) {
        const gap = document.createElement('span');
        gap.className = 'footer__word-gap';
        line.appendChild(gap);
      }
      const img = document.createElement('img');
      img.className = 'footer__letter';
      img.src = BASE + file;
      img.alt = '';
      img.draggable = false;
      line.appendChild(img);
      return img;
    });

    wrap.appendChild(line);

    await Promise.all(imgs.map((img) =>
      img.complete && img.naturalWidth
        ? Promise.resolve()
        : new Promise((r) => {
            img.addEventListener('load',  r, { once: true });
            img.addEventListener('error', r, { once: true });
          })
    ));

    // Letters fill 72.5% of wrap; gap fills 2.5% -> total 75% at rest.
    // Footer caps at 1600px so the mark is now container-relative.
    const totalAR = imgs.reduce((sum, img) => {
      const w = img.naturalWidth, h = img.naturalHeight;
      return sum + (w && h ? w / h : 0);
    }, 0);
    const setMarkH = () => {
      if (totalAR <= 0) return;
      const lettersPx = wrap.clientWidth * 0.725;
      wrap.style.setProperty('--mark-h', `${lettersPx / totalAR}px`);
    };
    setMarkH();
    window.addEventListener('resize', setMarkH, { passive: true });
  }

  /* ── Related projects — pinned horizontal scroll + pointer parallax ─────
     Mirrors the gallery pin pattern: ScrollTrigger pins the section and
     tweens the rail's translateX from 0 → -(rail width − viewport).
     Each card additionally listens for pointer movement and shifts its
     bg image opposite to the cursor — a small parallax depth effect.
     The accent overlay tint is pure CSS (mix-blend-mode: multiply). */
  function runRelated() {
    const section = document.querySelector('[data-pin-related]');
    const rail = section?.querySelector('.related__rail');
    if (!section || !rail || !has.scrollTrigger) return;

    // Static 3-up row — no pin, no horizontal scroll. The rail itself sits
    // at 100 vw and the three cards each take 1/3 of it (see CSS).

    // Slice-mask scroll reveal — cards wipe up via clip-path when the section
    // enters the viewport. ScrollTrigger.create with a standalone onEnter keeps
    // the animation tween separate from scroll tracking (avoids paused-tween
    // conflicts when Lenis fires ScrollTrigger.update incrementally).
    if (!reduced) {
      const cards = Array.from(section.querySelectorAll('[data-related-card]'));
      gsap.set(cards, { clipPath: 'inset(0 0 100% 0 round 4px)' });
      ScrollTrigger.create({
        trigger: section,
        start: 'top 80%',
        once: true,
        onEnter: () => gsap.to(cards, {
          clipPath: 'inset(0 0 0% 0 round 4px)',
          duration: 1.1,
          ease: 'expo.out',
          stagger: 0.12,
        }),
      });
    }

    // Pointer parallax — each card shifts its image opposite to the
    // pointer's position inside the card. Subtle (max ±14px) so it's
    // felt rather than seen. Skipped under reduced-motion.
    if (reduced) return;
    /* The CSS scale(1.08) + ±14px parallax that used to run here piped a
       fast unmanaged transform onto .related__card-img right at the moment
       of hover. With the WebGL Slice Mask (related-slice.js) mounted inside
       that element, the visual result was "card zooms instantly, THEN the
       slice mask plays" — not the parallel-zoom-and-slice the lab shows.
       Disabling so the shader is the only thing animating the cards. */
    // section.querySelectorAll('[data-related-card]').forEach((card) => { ... });

    // The earlier in-line "glitch displacement" WebGL hover (initWebGLHover
    // below) is superseded by /related-slice.js, which mounts a Slice Mask
    // shader on the same cards. Disabling here so we don't stack two canvases.
    // section.querySelectorAll('[data-default-img]').forEach(initWebGLHover);
  }

  /* ── WebGL hover crossfade ─────────────────────────────────────────────
     For a card with [data-default-img] + [data-hover-img], overlay a canvas
     that renders both textures via a fragment shader. On hover, animate a
     `progress` uniform 0→1 with GSAP — the shader warps and crossfades the
     two images for a "liquid" reveal. Falls back to the CSS bg image if
     WebGL is unavailable or images fail to load. */
  function initWebGLHover(card) {
    const defaultUrl = card.dataset.defaultImg;
    if (!defaultUrl || !window.gsap) return;

    const canvas = document.createElement('canvas');
    canvas.className = 'related__card-canvas';
    const cssImg = card.querySelector('.related__card-img');
    card.insertBefore(canvas, cssImg ? cssImg.nextSibling : card.firstChild);

    const gl = canvas.getContext('webgl', { premultipliedAlpha: false, antialias: true });
    if (!gl) return;                       // graceful fallback: CSS bg shows through

    const VERT = `
      attribute vec2 a_pos;
      varying vec2 v_uv;
      void main() {
        v_uv = a_pos * 0.5 + 0.5;
        v_uv.y = 1.0 - v_uv.y;
        gl_Position = vec4(a_pos, 0.0, 1.0);
      }`;
    // Self-displacement "glitch" morph on a SINGLE image (both texture units
    // hold the same photo). Each sample's X is dragged by the image's own red
    // channel × intensity × progress, so on hover the picture distorts through
    // itself. A teal overlay (#86B3B3) tints the resting state and clears on
    // hover to reveal the clean image.
    const FRAG = `
      precision mediump float;
      uniform sampler2D u_tex0;
      uniform sampler2D u_tex1;
      uniform float u_progress;
      uniform vec2 u_res0;
      uniform vec2 u_res1;
      uniform vec2 u_size;
      uniform vec3 u_overlay;
      varying vec2 v_uv;

      // cover-fit a texture into the quad
      vec2 coverUV(vec2 uv, vec2 texRes, vec2 boxRes) {
        float texAR = texRes.x / texRes.y;
        float boxAR = boxRes.x / boxRes.y;
        vec2 scale = (texAR > boxAR)
          ? vec2(boxAR / texAR, 1.0)
          : vec2(1.0, texAR / boxAR);
        return (uv - 0.5) * scale + 0.5;
      }

      void main() {
        vec2 uv0 = coverUV(v_uv, u_res0, u_size);
        vec2 uv1 = coverUV(v_uv, u_res1, u_size);

        float intensity = 0.3;
        vec4 orig1 = texture2D(u_tex0, uv0);
        vec4 orig2 = texture2D(u_tex1, uv1);

        // Displace each sample by the red channel as X offset (left↔right drag).
        vec4 c0 = texture2D(u_tex0, vec2(uv0.x + u_progress * (orig2.r * intensity), uv0.y));
        vec4 c1 = texture2D(u_tex1, vec2(uv1.x + (1.0 - u_progress) * (orig1.r * intensity), uv1.y));

        vec4 base = mix(c0, c1, u_progress);
        // Teal overlay at 70% on rest → 0% on hover (reveals the clean image).
        vec3 col = mix(base.rgb, u_overlay, 0.7 * (1.0 - u_progress));
        gl_FragColor = vec4(col, 1.0);
      }`;

    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.warn('shader fail:', gl.getShaderInfoLog(s));
        return null;
      }
      return s;
    };
    const vs = compile(gl.VERTEX_SHADER, VERT);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 1,-1, -1,1, 1,1]), gl.STATIC_DRAW);
    const posLoc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const uTex0 = gl.getUniformLocation(prog, 'u_tex0');
    const uTex1 = gl.getUniformLocation(prog, 'u_tex1');
    const uProg = gl.getUniformLocation(prog, 'u_progress');
    const uRes0 = gl.getUniformLocation(prog, 'u_res0');
    const uRes1 = gl.getUniformLocation(prog, 'u_res1');
    const uSize = gl.getUniformLocation(prog, 'u_size');
    const uOverlay = gl.getUniformLocation(prog, 'u_overlay');
    const OVERLAY = [134/255, 179/255, 179/255];   // #86B3B3

    const makeTex = (img, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      return tex;
    };

    let tex0Res = [1, 1], tex1Res = [1, 1];
    let ready = 0;
    const state = { progress: 0 };

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = card.clientWidth, h = card.clientHeight;
      canvas.width  = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    const render = () => {
      if (ready < 2) return;
      gl.uniform1i(uTex0, 0);
      gl.uniform1i(uTex1, 1);
      gl.uniform1f(uProg, state.progress);
      gl.uniform2f(uRes0, tex0Res[0], tex0Res[1]);
      gl.uniform2f(uRes1, tex1Res[0], tex1Res[1]);
      gl.uniform2f(uSize, canvas.width, canvas.height);
      gl.uniform3f(uOverlay, OVERLAY[0], OVERLAY[1], OVERLAY[2]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };

    const loadImg = (url, unit) => new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        makeTex(img, unit);
        if (unit === 0) tex0Res = [img.naturalWidth, img.naturalHeight];
        else            tex1Res = [img.naturalWidth, img.naturalHeight];
        ready++;
        res();
      };
      img.onerror = rej;
      img.src = url;
    });

    // Same image into BOTH units — the morph self-displaces one photo.
    Promise.all([loadImg(defaultUrl, 0), loadImg(defaultUrl, 1)])
      .then(() => {
        resize();
        render();
        // Hide the CSS background image now that WebGL has both frames.
        if (cssImg) cssImg.style.opacity = '0';
      })
      .catch(() => { /* fallback: CSS bg image stays visible */ });

    window.addEventListener('resize', () => { resize(); render(); }, { passive: true });

    const tweenTo = (target) => {
      gsap.to(state, {
        progress: target,
        duration: 1.0,
        ease: 'expo.inOut',
        onUpdate: render,
      });
    };
    card.addEventListener('mouseenter', () => tweenTo(1));
    card.addEventListener('mouseleave', () => tweenTo(0));
  }

  /* ── Method reveal — per-card text stagger.
     Each .method-card title is split into words; on scroll-into-view the
     words rise + fade in with a small stagger, body fades after. Images
     get a subtle scale-in. ScrollTrigger uses the card itself as trigger
     so the reveal fires when the card slides in to become visible. */
  // Hand-picked X positions (% of head width) that feel random but stay in-bounds.
  const NUM_X = [8, 55, 36, 62, 14, 44, 22];

  // Wrap a node's text in an inner span so the outer can mask the slide.
  function wrapInner(node, innerClass) {
    const inner = document.createElement('span');
    inner.className = innerClass;
    inner.textContent = node.textContent;
    node.textContent = '';
    node.appendChild(inner);
    return inner;
  }

  function runMethodReveal() {
    const cards = document.querySelectorAll('.method-card');
    if (!cards.length || !has.gsap) return;

    cards.forEach((card, i) => {
      const title = card.querySelector('.method-card__title');
      const body  = card.querySelector('.method-card__body');
      const figs  = card.querySelectorAll('.method-card__img');
      const imgs  = card.querySelectorAll('.method-card__img img');
      const num   = card.querySelector('.method-card__num');

      // Position number at its random X + wrap its digit for masked slide.
      let numInner = null;
      if (num) {
        num.style.left = NUM_X[i % NUM_X.length] + '%';
        numInner = wrapInner(num, 'method-card__num__inner');
      }

      // Split title into word spans for stagger animation
      const titleWords = title ? splitWords(title) : [];

      // Pre-hide animated elements
      if (numInner)           gsap.set(numInner,    { yPercent: 110 });
      if (titleWords.length)  gsap.set(titleWords,  { y: 28, opacity: 0 });
      if (body)               gsap.set(body,        { opacity: 0 });
      if (figs.length)        gsap.set(figs,        { clipPath: 'inset(100% 0% 0% 0%)' });
      if (imgs.length)        gsap.set(imgs,        { scale: 1.12 });

      const play = () => {
        const wordDur     = 0.65;
        const wordStagger = 0.045;
        const wordEnd     = titleWords.length
          ? wordDur + wordStagger * (titleWords.length - 1)
          : 0;

        const tl = gsap.timeline({ id: 'methodCard-' + i, defaults: { ease: 'expo.out' } });

        // 1. Number — mask pull up
        if (numInner) {
          tl.to(numInner, { yPercent: 0, duration: 1.4, ease: 'power3.out' }, 0);
        }

        // 2. Title — words stagger in
        if (titleWords.length) {
          tl.to(titleWords, {
            y: 0, opacity: 1,
            duration: wordDur,
            stagger: wordStagger,
          }, 0.15);
        }

        // 3. Body — fade in after title words finish
        if (body) {
          tl.to(body, { opacity: 1, duration: 0.7, ease: 'power2.out' }, 0.15 + wordEnd * 0.55);
        }

        // 4. Images — clip-path reveal
        if (figs.length) {
          tl.to(figs, {
            clipPath: 'inset(0% 0% 0% 0%)',
            duration: 1.3, ease: 'expo.inOut', stagger: 0.1,
          }, 0.2);
        }
        if (imgs.length) {
          tl.to(imgs, {
            scale: 1, duration: 1.6, ease: 'expo.inOut', stagger: 0.1,
          }, 0.2);
        }
      };

      if (has.scrollTrigger) {
        ScrollTrigger.create({
          trigger: card,
          start: 'top 85%',
          once: true,
          onEnter: play,
        });
      } else {
        play();
      }
    });
  }

  /* ── GSAP HUD — debug overlay listing every named timeline and
       ScrollTrigger on the page, with per-row controls. Self-contained
       in a Shadow DOM so site CSS can't leak in. Activated via
       `?gsapDebug=1` (see GSAP_DEBUG flag). ─────────────────────────── */
  function runGsapHUD() {
    if (!has.gsap || document.getElementById('gsap-hud-host')) return;

    const host = document.createElement('div');
    host.id = 'gsap-hud-host';
    host.style.cssText = 'all: initial; position: fixed; top: 12px; right: 12px; z-index: 2147483647; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;';
    document.body.appendChild(host);
    const root = host.attachShadow({ mode: 'open' });

    root.innerHTML = `
      <style>
        :host, * { box-sizing: border-box; }
        .panel {
          width: 300px; max-height: 80vh;
          background: rgba(10, 10, 12, 0.92);
          color: #EFEAE2; font-size: 11px; line-height: 1.4;
          border: 1px solid rgba(255,255,255,0.12);
          border-radius: 6px;
          backdrop-filter: blur(8px);
          display: flex; flex-direction: column;
          box-shadow: 0 8px 24px rgba(0,0,0,0.5);
        }
        .hdr {
          display: flex; align-items: center; gap: 8px;
          padding: 8px 10px;
          border-bottom: 1px solid rgba(255,255,255,0.08);
          cursor: move; user-select: none;
        }
        .title { flex: 1; font-weight: 600; letter-spacing: 0.04em; }
        .btn {
          background: rgba(255,255,255,0.08); color: #EFEAE2;
          border: 0; border-radius: 3px;
          font: inherit; padding: 2px 6px;
          cursor: pointer;
        }
        .btn:hover { background: rgba(255,255,255,0.16); }
        .btn[aria-pressed="true"] { background: #4f7cff; color: white; }
        .body { overflow: auto; padding: 6px 0; }
        .panel.collapsed .body { display: none; }
        .section-title {
          padding: 6px 10px 2px;
          font-size: 10px; text-transform: uppercase;
          letter-spacing: 0.1em; color: rgba(239,234,226,0.5);
        }
        .row {
          padding: 6px 10px;
          border-top: 1px solid rgba(255,255,255,0.04);
          cursor: pointer;
        }
        .row:hover { background: rgba(255,255,255,0.04); }
        .row-head { display: flex; align-items: center; gap: 6px; }
        .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .dot {
          width: 6px; height: 6px; border-radius: 50%;
          background: rgba(255,255,255,0.2);
        }
        .dot.active { background: #5cd672; }
        .tag {
          font-size: 9px; padding: 1px 4px; border-radius: 2px;
          background: rgba(255,255,255,0.08); color: rgba(239,234,226,0.7);
        }
        .bar {
          margin-top: 4px; height: 3px;
          background: rgba(255,255,255,0.08);
          border-radius: 2px; overflow: hidden;
        }
        .fill { height: 100%; background: #4f7cff; width: 0%; transition: width 0.06s linear; }
        .ctrls {
          margin-top: 4px; display: flex; gap: 4px; flex-wrap: wrap;
        }
        .ctrls .btn { font-size: 10px; padding: 1px 5px; }
        .empty { padding: 8px 10px; color: rgba(239,234,226,0.5); font-style: italic; }
        .ft {
          padding: 6px 10px;
          border-top: 1px solid rgba(255,255,255,0.08);
          display: flex; align-items: center; gap: 6px;
        }
        .ft .lbl { flex: 1; color: rgba(239,234,226,0.7); }
      </style>
      <div class="panel" data-collapsed="false">
        <div class="hdr">
          <span class="title">GSAP Debug</span>
          <button class="btn" data-act="collapse" title="Collapse">_</button>
          <button class="btn" data-act="close" title="Close">×</button>
        </div>
        <div class="body">
          <div class="section-title">Timelines</div>
          <div class="list-tl"></div>
          <div class="section-title">ScrollTriggers</div>
          <div class="list-st"></div>
        </div>
        <div class="ft">
          <span class="lbl">ST markers</span>
          <button class="btn" data-act="markers" aria-pressed="${GSAP_MARKERS}">${GSAP_MARKERS ? 'on' : 'off'}</button>
        </div>
      </div>
    `;

    const panel  = root.querySelector('.panel');
    const listTl = root.querySelector('.list-tl');
    const listSt = root.querySelector('.list-st');

    /* Drag the panel by its header. */
    (() => {
      const hdr = root.querySelector('.hdr');
      let dx = 0, dy = 0, dragging = false;
      hdr.addEventListener('mousedown', (e) => {
        dragging = true;
        const r = host.getBoundingClientRect();
        dx = e.clientX - r.left; dy = e.clientY - r.top;
        e.preventDefault();
      });
      window.addEventListener('mousemove', (e) => {
        if (!dragging) return;
        host.style.left = (e.clientX - dx) + 'px';
        host.style.top  = (e.clientY - dy) + 'px';
        host.style.right = 'auto';
      });
      window.addEventListener('mouseup', () => { dragging = false; });
    })();

    /* Header actions. */
    root.querySelector('[data-act=collapse]').addEventListener('click', () => {
      panel.classList.toggle('collapsed');
    });
    root.querySelector('[data-act=close]').addEventListener('click', () => {
      host.remove();
    });
    root.querySelector('[data-act=markers]').addEventListener('click', () => {
      const next = !GSAP_MARKERS;
      if (next) localStorage.setItem('gsapMarkers', '1');
      else      localStorage.removeItem('gsapMarkers');
      location.reload();
    });

    /* Briefly outline an element when its row is hovered. */
    let outlined = null;
    const setOutline = (el) => {
      if (outlined && outlined !== el) outlined.style.outline = outlined._oldOutline || '';
      if (el) {
        el._oldOutline = el.style.outline;
        el.style.outline = '2px solid #4f7cff';
        outlined = el;
      } else {
        outlined = null;
      }
    };

    /* Discover named timelines. Use the retained set (captured at create
       time) so completed timelines still appear. */
    const collectTimelines = () => _retainedTimelines.slice();

    /* Render the timeline list. Rebuild only when the set of IDs changes. */
    let lastTlSig = '';
    const renderTimelines = () => {
      const tls = collectTimelines();
      const sig = tls.map((t) => t.vars.id).join('|');
      if (sig !== lastTlSig) {
        lastTlSig = sig;
        if (!tls.length) {
          listTl.innerHTML = '<div class="empty">no named timelines</div>';
        } else {
          listTl.innerHTML = tls.map((_, i) => `
            <div class="row" data-tl="${i}">
              <div class="row-head">
                <span class="dot"></span>
                <span class="name"></span>
                <span class="tag tag-dur"></span>
              </div>
              <div class="bar"><div class="fill"></div></div>
              <div class="ctrls">
                <button class="btn" data-tact="play">▶</button>
                <button class="btn" data-tact="pause">⏸</button>
                <button class="btn" data-tact="restart">⟲</button>
                <button class="btn" data-tact="ts" data-v="0.25">¼×</button>
                <button class="btn" data-tact="ts" data-v="0.5">½×</button>
                <button class="btn" data-tact="ts" data-v="1">1×</button>
                <button class="btn" data-tact="ts" data-v="2">2×</button>
              </div>
            </div>
          `).join('');
          listTl.querySelectorAll('.row').forEach((row, i) => {
            const tl = tls[i];
            row.querySelector('.name').textContent = tl.vars.id;
            row.querySelector('.tag-dur').textContent = tl.duration().toFixed(2) + 's';
            row.querySelectorAll('[data-tact]').forEach((b) => {
              b.addEventListener('click', (e) => {
                e.stopPropagation();
                const a = b.dataset.tact;
                if (a === 'play')    tl.play();
                if (a === 'pause')   tl.pause();
                if (a === 'restart') tl.restart();
                if (a === 'ts')      tl.timeScale(parseFloat(b.dataset.v));
              });
            });
          });
        }
      }
      /* Update live progress on each timeline row. */
      listTl.querySelectorAll('.row').forEach((row, i) => {
        const tl = tls[i]; if (!tl) return;
        row.querySelector('.dot').classList.toggle('active', tl.isActive());
        row.querySelector('.fill').style.width = (tl.progress() * 100).toFixed(1) + '%';
      });
    };

    /* Render the ScrollTrigger list. */
    let lastStSig = '';
    const renderTriggers = () => {
      if (!has.scrollTrigger) {
        listSt.innerHTML = '<div class="empty">ScrollTrigger not loaded</div>';
        return;
      }
      const sts = ScrollTrigger.getAll();
      const sig = sts.length + ':' + sts.map((s) => s.trigger && s.trigger.tagName).join(',');
      if (sig !== lastStSig) {
        lastStSig = sig;
        if (!sts.length) {
          listSt.innerHTML = '<div class="empty">no triggers</div>';
        } else {
          listSt.innerHTML = sts.map((_, i) => `
            <div class="row" data-st="${i}">
              <div class="row-head">
                <span class="dot"></span>
                <span class="name"></span>
                <span class="tag tag-mode"></span>
              </div>
              <div class="bar"><div class="fill"></div></div>
            </div>
          `).join('');
          listSt.querySelectorAll('.row').forEach((row, i) => {
            const st = sts[i];
            const t = st.trigger;
            const label = t
              ? (t.id ? '#' + t.id
                : t.className && typeof t.className === 'string' && t.className.split(' ')[0]
                  ? '.' + t.className.split(' ').filter(Boolean)[0]
                  : t.tagName.toLowerCase())
              : '(no trigger)';
            row.querySelector('.name').textContent = label;
            row.querySelector('.tag-mode').textContent =
              st.vars.scrub ? 'scrub' : (st.vars.pin ? 'pin' : (st.vars.once ? 'once' : ''));
            row.addEventListener('mouseenter', () => setOutline(t));
            row.addEventListener('mouseleave', () => setOutline(null));
          });
        }
      }
      /* Update live progress on each ST row. */
      listSt.querySelectorAll('.row').forEach((row, i) => {
        const st = sts[i]; if (!st) return;
        row.querySelector('.dot').classList.toggle('active', st.isActive);
        row.querySelector('.fill').style.width = (st.progress * 100).toFixed(1) + '%';
      });
    };

    /* Tie updates to the GSAP ticker (cheap, frame-rate paced). */
    const update = () => { renderTimelines(); renderTriggers(); };
    update();
    gsap.ticker.add(update);
  }

  /* ── Dev page nav — temporary floating anchor menu ─────────────────────
     Auto-discovers page sections (by aria-label / class), builds a small
     fixed pill-list on the right edge. Active section highlighted via
     IntersectionObserver. Entire thing is inline-styled so it can't be
     broken by changes to style.css.
     To remove: delete this function and its call in init(). */
  function runDevNav() {
    /* Data-driven: any element with [data-section-anchor="Label"] is added
       to the dev nav, in document order. Falls back to the original hard-
       coded case-study list if a page hasn't been tagged yet. */
    const tagged = Array.from(document.querySelectorAll('[data-section-anchor]'));
    const SECTIONS = tagged.length
      ? tagged.map(el => ({ label: el.getAttribute('data-section-anchor'), el }))
      : ([
          { label: 'Hero',         sel: '#heroIntro' },
          { label: 'Credentials',  sel: '.intro[aria-label="Credentials"]' },
          { label: 'Video',        sel: '[data-video-bleed]' },
          { label: 'About',        sel: '.intro[aria-label="About the project"]' },
          { label: 'Highlights',   sel: '.gallery' },
          { label: 'Our Method',   sel: '.method--stack' },
          { label: 'Related',      sel: '.related' },
          { label: 'Footer',       sel: '.footer' },
        ]
          .map(s => ({ label: s.label, el: document.querySelector(s.sel) }))
          .filter(s => s.el));

    if (!SECTIONS.length) return;

    /* ── Container ───────────────────────────────────────────────────── */
    const wrap = document.createElement('nav');
    wrap.setAttribute('aria-label', 'Dev navigation');
    Object.assign(wrap.style, {
      position:        'fixed',
      top:             '50%',
      right:           '14px',
      transform:       'translateY(-50%)',
      zIndex:          '99998',
      display:         'flex',
      flexDirection:   'column',
      gap:             '1px',
      background:      'rgba(8,8,8,0.78)',
      backdropFilter:  'blur(14px)',
      WebkitBackdropFilter: 'blur(14px)',
      borderRadius:    '12px',
      padding:         '7px 5px',
      boxShadow:       '0 4px 24px rgba(0,0,0,0.45), inset 0 0 0 1px rgba(255,255,255,0.08)',
      pointerEvents:   'auto',
      userSelect:      'none',
    });

    /* ── Section buttons ─────────────────────────────────────────────── */
    const BTN_BASE  = { color: 'rgba(255,255,255,0.52)', background: 'transparent' };
    const BTN_HOVER = { color: 'rgba(255,255,255,0.9)',  background: 'rgba(255,255,255,0.08)' };
    const BTN_ACTIVE= { color: '#fff',                   background: 'rgba(14,31,216,0.55)' };  /* accent blue */

    SECTIONS.forEach(({ label, el }) => {
      const btn = document.createElement('button');
      btn.textContent = label;
      Object.assign(btn.style, {
        display:     'block',
        width:       '100%',
        padding:     '5px 11px',
        background:  BTN_BASE.background,
        border:      'none',
        borderRadius:'7px',
        color:       BTN_BASE.color,
        fontFamily:  'system-ui, -apple-system, "Helvetica Neue", sans-serif',
        fontSize:    '11px',
        fontWeight:  '500',
        lineHeight:  '1.3',
        letterSpacing: '0.01em',
        textAlign:   'left',
        cursor:      'pointer',
        whiteSpace:  'nowrap',
        transition:  'color 0.12s, background 0.12s',
        outline:     'none',
      });

      let isActive = false;

      const applyState = () => {
        const s = isActive ? BTN_ACTIVE : BTN_BASE;
        btn.style.color      = s.color;
        btn.style.background = s.background;
      };

      btn.addEventListener('mouseenter', () => {
        btn.style.color      = BTN_HOVER.color;
        btn.style.background = BTN_HOVER.background;
      });
      btn.addEventListener('mouseleave', applyState);

      btn.addEventListener('click', () => {
        const targetY = el.getBoundingClientRect().top + window.scrollY - 20;
        // If Lenis is running and not stopped, use it for smooth scroll.
        // On page load the hero locks Lenis, so fall back to native scroll.
        if (lenis && !lenis.isStopped) {
          lenis.scrollTo(el, { offset: -20, duration: 1.1,
            easing: t => 1 - Math.pow(1 - t, 4) });
        } else {
          window.scrollTo({ top: targetY, behavior: 'smooth' });
        }
      });

      el.__devNavBtn    = btn;
      el.__devNavActive = (v) => { isActive = v; applyState(); };
      wrap.appendChild(btn);
    });

    document.body.appendChild(wrap);

    /* ── Active tracking via IntersectionObserver ────────────────────── */
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        entries.forEach(e => {
          if (e.target.__devNavActive) e.target.__devNavActive(e.isIntersecting);
        });
      }, { threshold: 0.12 });
      SECTIONS.forEach(({ el }) => io.observe(el));
    }
  }

  /* ── Footer ghost buttons — perimeter stroke draw on hover ─────────────
     The inner <path> traces the button's actual rectangle in pixel-space (set
     by JS so it scales cleanly with the button). At rest the dash is offset by
     its full length so nothing renders. On mouseenter GSAP tweens dashoffset
     → 0 so the stroke draws clockwise starting at the top-left corner. */
  /* ── Sidebar sticky ────────────────────────────────────────────────
     Two modes depending on sidebar height vs viewport height:

     SHORT (sidebarH ≤ viewH − NAV):
       top = NAV  →  top of block sticks just below the nav bar.

     TALL (sidebarH > viewH − NAV):
       top = viewH − sidebarH  (can be negative)
       Sticky fires only when sidebarTop would reach that value, i.e.
       exactly when the bottom of the block hits the viewport bottom.
       The block then scrolls with the page until its bottom is visible,
       then it locks — natural "scroll-to-end, then pin" behaviour.
  ─────────────────────────────────────────────────────────────────── */
  function runSidebarSticky() {
    const sidebar = document.querySelector('.page-cols__sidebar');
    if (!sidebar) return;

    const NAV = 72;   /* px — clears the nav bar */

    function update() {
      const sidebarH = sidebar.offsetHeight;
      const viewH    = window.innerHeight;
      const top      = sidebarH <= viewH - NAV
        ? NAV                   /* short: pin top below nav */
        : viewH - sidebarH;     /* tall: scroll to bottom, then pin */
      sidebar.style.top = top + 'px';
    }

    update();
    window.addEventListener('resize', update);
  }

  function runFooterButtons() {
    if (!has.gsap) return;
    document.querySelectorAll('[data-ghost-cta]').forEach((btn) => {
      const svg  = btn.querySelector('.footer__cta-stroke');
      const path = svg && svg.querySelector('path');
      if (!path) return;

      const sync = () => {
        const r = btn.getBoundingClientRect();
        const w = r.width, h = r.height;
        if (w <= 0 || h <= 0) return;
        // Pixel-space viewBox so the path traces the button exactly. Inset by
        // stroke-width/2 (0.75) so the 1.5px stroke sits fully inside bounds.
        svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
        svg.setAttribute('preserveAspectRatio', 'none');
        const inset = 0.75;
        path.setAttribute('d',
          `M ${inset} ${inset} L ${w - inset} ${inset} L ${w - inset} ${h - inset} L ${inset} ${h - inset} Z`
        );
        const len = path.getTotalLength();
        path.style.strokeDasharray  = String(len);
        path.style.strokeDashoffset = String(len);
        btn._strokeLen = len;
      };
      sync();
      if ('ResizeObserver' in window) new ResizeObserver(sync).observe(btn);

      btn.addEventListener('mouseenter', () => {
        gsap.to(path, { strokeDashoffset: 0, duration: 0.65, ease: 'power2.out', overwrite: true });
      });
      btn.addEventListener('mouseleave', () => {
        gsap.to(path, { strokeDashoffset: btn._strokeLen, duration: 0.45, ease: 'power2.in', overwrite: true });
      });
    });
  }

  /* ── Footer city labels — scroll-into-view mask-up reveal ───────────────
     Mirrors the services-list reveal: text starts shifted off-canvas inside
     an overflow-hidden mask, slides up to 0 when the footer enters view. */
  function runFooterCities() {
    if (!has.gsap || !has.scrollTrigger) return;
    const inners = document.querySelectorAll('.footer__city-inner');
    if (!inners.length) return;

    gsap.set(inners, { yPercent: 110 });

    ScrollTrigger.create({
      trigger: '.footer',
      start: 'top 85%',
      once: true,
      onEnter() {
        gsap.to(inners, {
          yPercent: 0,
          duration: 0.95,
          ease: 'expo.out',
          stagger: 0.12,
        });
      },
    });
  }

  /* ── Menu overlay — full-screen contact + social ──────────────────────
     Three-phase reveal driven by a single paused GSAP timeline:
       1. Panel slides down from above (clip-style fill).
       2. Lead column + form fields stagger in (fade + y rise).
       3. Social links reveal one by one via yPercent mask pattern
          (same technique as runFooterCities).
     Close: just slides the panel back up; timeline rewinds to 0 so the
     next open replays the full sequence from scratch.                  */
  /* ── Language banner ─────────────────────────────────────────────────
     Temporary top bar. Auto-shows on a visitor's first visit (gated by
     localStorage); the nav globe toggles it; the close button dismisses
     it and marks the visitor as having seen it.                         */
  function runLangBanner() {
    const banner = document.querySelector('[data-lang-banner]');
    if (!banner) return;
    const toggles  = document.querySelectorAll('[data-lang-toggle]');
    const closeBtn = banner.querySelector('[data-lang-banner-close]');
    const select   = banner.querySelector('[data-lang-select]');
    const current  = banner.querySelector('[data-lang-current]');
    const SEEN_KEY = 'dazzz_lang_banner_seen';

    // Keep the nav offset in sync with the banner's measured height.
    const syncHeight = () => {
      document.documentElement.style.setProperty('--lang-banner-h', banner.offsetHeight + 'px');
    };
    syncHeight();
    if ('ResizeObserver' in window) new ResizeObserver(syncHeight).observe(banner);

    const show = () => {
      syncHeight();
      document.body.dataset.langBanner = 'true';
      banner.setAttribute('aria-hidden', 'false');
    };
    const hide = () => {
      document.body.dataset.langBanner = 'false';
      banner.setAttribute('aria-hidden', 'true');
    };

    toggles.forEach((t) => t.addEventListener('click', () => {
      (document.body.dataset.langBanner === 'true') ? hide() : show();
    }));
    if (closeBtn) closeBtn.addEventListener('click', () => {
      hide();
      try { localStorage.setItem(SEEN_KEY, 'true'); } catch (e) {}
    });
    if (select && current) select.addEventListener('change', () => {
      current.textContent = select.options[select.selectedIndex].text;
    });

    // Hide on scroll, and do NOT reappear on scroll-up — only the globe
    // re-opens it afterwards. (Mirrors how the nav recedes on scroll.)
    const hideOnScroll = () => {
      if (document.body.dataset.langBanner === 'true') hide();
    };
    if (lenis) lenis.on('scroll', hideOnScroll);
    else window.addEventListener('scroll', hideOnScroll, { passive: true });

    // New visitor → auto-show.
    let seen = false;
    try { seen = localStorage.getItem(SEEN_KEY) === 'true'; } catch (e) {}
    if (!seen) show();
  }

  function runMenuOverlay() {
    const overlay = document.querySelector('[data-menu]');
    const burger  = document.querySelector('[data-menu-toggle]');
    if (!overlay || !burger) return;

    let isOpen = false;

    // Collect reveal targets by role
    const headingEls = overlay.querySelectorAll('[data-reveal="heading"]');
    const leadEls    = overlay.querySelectorAll('[data-reveal="lead"]');
    const fieldEls   = overlay.querySelectorAll('[data-reveal="field"]');
    const submitEl   = overlay.querySelector('[data-reveal="submit"]');
    const socialEls  = overlay.querySelectorAll('[data-reveal="social"]');

    // Nav elements animated alongside the menu open/close.
    const navLinks    = document.querySelectorAll('.site-nav__links .site-nav__link');
    const logoLetters = document.querySelectorAll('.site-nav__logo .logo-mark__row--main .logo-mark__letter');

    if (!has.gsap) {
      // Non-GSAP fallback: just slide the overlay with CSS transitions.
      overlay.style.transform = 'translateY(-100%)';
      overlay.style.transition = 'transform 0.6s cubic-bezier(0.16,1,0.3,1)';
      burger.addEventListener('click', () => {
        isOpen = !isOpen;
        document.body.dataset.menuOpen = isOpen ? 'true' : 'false';
        overlay.style.transform = isOpen ? 'translateY(0)' : 'translateY(-100%)';
        if (isOpen) overlay.removeAttribute('aria-hidden');
        else overlay.setAttribute('aria-hidden', 'true');
      });
      return;
    }

    // Initial states. The overlay reveals via clip-path so it appears to
    // extend OUT of the nav (top → bottom), not as a separate panel
    // sliding in from above.
    gsap.set(overlay,    { clipPath: 'inset(0 0 100% 0)' });
    gsap.set([headingEls, leadEls, fieldEls, submitEl], { y: 28, opacity: 0 });
    // y: 0 resets the pixel value GSAP caches when it reads the CSS
    // rule `transform: translateY(110%)` on .site-menu__social-inner —
    // without it the tween's yPercent: 0 endpoint still leaves a
    // residual ~63 px translation and the links stay hidden.
    gsap.set(socialEls,  { yPercent: 110, y: 0 });

    // Build the open timeline once. Paused; .play(0) / .reverse() drive it.
    // Tuning config — absolute timeline positions, durations, eases per group.
    const MENU_TL = [
      { id: 'panel',   pos: 0,     duration: 0.85,  ease: 'expo.inOut' },
      { id: 'heading', pos: 0.239, duration: 1.25,  ease: 'expo.out' },
      { id: 'lead',    pos: 0.55,  duration: 1.425, ease: 'expo.out', stagger: 0.01 },
      { id: 'field',   pos: 0.863, duration: 0.904, ease: 'expo.out', stagger: 0.07 },
      { id: 'submit',  pos: 1.07,  duration: 0.564, ease: 'expo.out' },
      { id: 'social',  pos: 1.156, duration: 0.7,   ease: 'expo.out', stagger: 0.1 },
    ];
    const cfg = Object.fromEntries(MENU_TL.map(c => [c.id, c]));

    const tl = gsap.timeline({ paused: true });

    // Phase 1: panel extends downward from the nav
    tl.to(overlay, {
      clipPath: 'inset(0 0 0% 0)',
      duration: cfg.panel.duration,
      ease: cfg.panel.ease,
    }, cfg.panel.pos);

    // Phase 2: heading + lead column items rise into place
    tl.to(headingEls, {
      y: 0, opacity: 1,
      duration: cfg.heading.duration,
      ease: cfg.heading.ease,
    }, cfg.heading.pos);

    tl.to(leadEls, {
      y: 0, opacity: 1,
      duration: cfg.lead.duration,
      ease: cfg.lead.ease,
      stagger: cfg.lead.stagger,
    }, cfg.lead.pos);

    tl.to(fieldEls, {
      y: 0, opacity: 1,
      duration: cfg.field.duration,
      ease: cfg.field.ease,
      stagger: cfg.field.stagger,
    }, cfg.field.pos);

    tl.to(submitEl, {
      y: 0, opacity: 1,
      duration: cfg.submit.duration,
      ease: cfg.submit.ease,
    }, cfg.submit.pos);

    // Phase 3: socials reveal one by one
    tl.to(socialEls, {
      yPercent: 0, y: 0,
      duration: cfg.social.duration,
      ease: cfg.social.ease,
      stagger: cfg.social.stagger,
    }, cfg.social.pos);

    const open = () => {
      if (isOpen) return;
      isOpen = true;
      document.body.dataset.menuOpen = 'true';
      overlay.removeAttribute('aria-hidden');
      burger.setAttribute('aria-expanded', 'true');
      burger.setAttribute('aria-label', 'Close menu');
      if (lenis) lenis.stop();
      tl.timeScale(1).play(0);

      // Nav links fade OUT, staggered.
      gsap.to(navLinks, {
        opacity: 0, duration: 0.4, ease: 'power2.out',
        stagger: 0.06, overwrite: true,
      });
      // Logo letters slide right 36px, cascading from the last (Z) inward.
      // Disable the CSS transform-transition so GSAP owns the motion cleanly.
      logoLetters.forEach((l) => { l.style.transition = 'none'; });
      gsap.to(logoLetters, {
        x: 36, duration: 0.6, ease: 'power2.inOut',
        stagger: { each: 0.08, from: 'end' }, overwrite: true,
      });
    };

    const close = () => {
      if (!isOpen) return;
      isOpen = false;
      document.body.dataset.menuOpen = 'false';
      burger.setAttribute('aria-expanded', 'false');
      burger.setAttribute('aria-label', 'Open menu');

      // Nav links fade IN — reverse order vs. open (last link first).
      gsap.to(navLinks, {
        opacity: 1, duration: 0.4, ease: 'power2.out',
        stagger: { each: 0.06, from: 'end' }, overwrite: true,
      });
      // Logo letters slide back — reverse order vs. open (first D first).
      gsap.to(logoLetters, {
        x: 0, duration: 0.6, ease: 'power2.inOut',
        stagger: { each: 0.08, from: 'start' }, overwrite: true,
        onComplete: () => { logoLetters.forEach((l) => { l.style.transition = ''; }); },
      });

      // Reverse-clip: collapse the panel back up into the nav. We don't
      // reverse the content cascade — it looks awkward — content goes
      // with the panel; the next open replays the full sequence.
      gsap.to(overlay, {
        clipPath: 'inset(0 0 100% 0)',
        duration: 0.5,
        ease: 'expo.in',
        onComplete: () => {
          overlay.setAttribute('aria-hidden', 'true');
          tl.pause(0);   // resets all reveal targets to initial state
          if (lenis) lenis.start();
        },
      });
    };

    burger.addEventListener('click', () => isOpen ? close() : open());

    // "Contact Us" nav link triggers the same overlay as the burger menu.
    const contactLink = Array.from(navLinks).find((a) => /contact/i.test(a.textContent));
    if (contactLink) {
      contactLink.addEventListener('click', (e) => {
        e.preventDefault();
        isOpen ? close() : open();
      });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && isOpen) close();
    });

    overlay.addEventListener('touchmove', (e) => e.stopPropagation(), { passive: false });
  }

  /* ── Video-bleed → fullscreen player ─────────────────────────────────
     Clicking the [data-video-bleed] section spawns a fullscreen overlay
     that's FLIPped from the section's current rect up to inset:0 over
     ~0.85 s. The original looping autoplay stays in flow underneath; the
     overlay clone starts unmuted at the same currentTime so the open feels
     continuous. Close reverses the FLIP and removes the overlay.

     Controls — top-right: mute toggle + close (matching the burger ✕);
                bottom:    play/pause + scrubbable timeline. */
  function runVideoBleedPlayer() {
    document.querySelectorAll('[data-video-bleed]').forEach((section) => {
      const sourceMedia = section.querySelector('.video-bleed__media');
      if (!sourceMedia) return;

      let openOverlay = null;

      section.addEventListener('click', (ev) => {
        // Don't reopen if a player is already active for this section.
        if (openOverlay) return;
        ev.preventDefault();
        openOverlay = openPlayer(section, sourceMedia, () => {
          openOverlay = null;
        });
      });
    });
  }

  function openPlayer(section, sourceMedia, onClose) {
    const src = sourceMedia.currentSrc || sourceMedia.src;
    const startAt = sourceMedia.currentTime || 0;

    // ── Build overlay ───────────────────────────────────────────────
    const overlay = document.createElement('div');
    overlay.className = 'video-player';
    overlay.innerHTML = `
      <video class="video-player__media" src="${src}" playsinline></video>
      <div class="video-player__chrome">
        <div class="video-player__top">
          <button class="video-player__btn" type="button" data-mute aria-label="Toggle mute">
            <svg class="ico-sound" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>
            <svg class="ico-mute"  xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9"  x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>
          </button>
          <button class="video-player__btn" type="button" data-close aria-label="Close player">
            <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
          </button>
        </div>
        <div class="video-player__bottom">
          <button class="video-player__btn" type="button" data-playpause data-state="playing" aria-label="Play / pause">
            <svg class="ico-play"  xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
            <svg class="ico-pause" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
          </button>
          <input class="video-player__timeline" type="range" min="0" max="100" step="0.1" value="0" aria-label="Seek">
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    document.body.classList.add('has-video-player');

    const media     = overlay.querySelector('.video-player__media');
    const closeBtn  = overlay.querySelector('[data-close]');
    const muteBtn   = overlay.querySelector('[data-mute]');
    const playBtn   = overlay.querySelector('[data-playpause]');
    const timeline  = overlay.querySelector('.video-player__timeline');

    // Sync starting point with the looping background video so the open
    // reads as one continuous frame lifting off the page.
    const onMeta = () => {
      try { media.currentTime = startAt; } catch (e) {}
      media.removeEventListener('loadedmetadata', onMeta);
    };
    media.addEventListener('loadedmetadata', onMeta);

    media.muted = false;
    media.play().catch(() => { /* autoplay might be blocked; user can click play */ });

    // ── FLIP: from section rect to fullscreen ─────────────────────
    const r = section.getBoundingClientRect();
    const sx = Math.max(0.001, r.width  / window.innerWidth);
    const sy = Math.max(0.001, r.height / window.innerHeight);
    if (window.gsap) {
      gsap.fromTo(overlay,
        { x: r.left, y: r.top, scaleX: sx, scaleY: sy, transformOrigin: '0 0' },
        { x: 0, y: 0, scaleX: 1, scaleY: 1, duration: 0.85, ease: 'expo.inOut' }
      );
    } else {
      overlay.style.transform = 'none';
    }

    // ── Wire controls ────────────────────────────────────────────
    playBtn.addEventListener('click', () => {
      if (media.paused) {
        media.play();
        playBtn.dataset.state = 'playing';
      } else {
        media.pause();
        playBtn.dataset.state = 'paused';
      }
    });

    muteBtn.addEventListener('click', () => {
      media.muted = !media.muted;
      muteBtn.dataset.muted = String(media.muted);
    });

    media.addEventListener('play',  () => { playBtn.dataset.state = 'playing'; });
    media.addEventListener('pause', () => { playBtn.dataset.state = 'paused'; });

    media.addEventListener('timeupdate', () => {
      if (!media.duration) return;
      const p = (media.currentTime / media.duration) * 100;
      timeline.value = p;
      timeline.style.setProperty('--p', p + '%');
    });
    let scrubbing = false;
    timeline.addEventListener('input', () => {
      if (!media.duration) return;
      const t = (parseFloat(timeline.value) / 100) * media.duration;
      media.currentTime = t;
      timeline.style.setProperty('--p', timeline.value + '%');
    });
    timeline.addEventListener('pointerdown', () => { scrubbing = true; });
    timeline.addEventListener('pointerup',   () => { scrubbing = false; });

    // ── Close ────────────────────────────────────────────────────
    const close = () => {
      if (overlay._closing) return;
      overlay._closing = true;
      media.pause();
      const r2 = section.getBoundingClientRect();
      const sx2 = Math.max(0.001, r2.width  / window.innerWidth);
      const sy2 = Math.max(0.001, r2.height / window.innerHeight);
      const finish = () => {
        overlay.remove();
        document.body.classList.remove('has-video-player');
        document.removeEventListener('keydown', onKey);
        if (onClose) onClose();
      };
      if (window.gsap) {
        gsap.to(overlay, {
          x: r2.left, y: r2.top, scaleX: sx2, scaleY: sy2, transformOrigin: '0 0',
          duration: 0.6, ease: 'expo.in', onComplete: finish,
        });
      } else {
        finish();
      }
    };
    closeBtn.addEventListener('click', close);

    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);

    return overlay;
  }

  /* ── Init — run phases in order ─────────────────────────────────────── */
  function init() {
    bootstrap();
    runCursor();
    runNavBehavior();
    runMenuOverlay();
    runLangBanner();
    runVideoBleedPlayer();
    runDevNav();
    // Gate scroll-driven animations on motion preference.
    // gsap.matchMedia() auto-reverts all GSAP animations when the user's
    // preference changes live (no page-reload needed).
    if (has.gsap) {
      gsap.matchMedia().add('(prefers-reduced-motion: no-preference)', () => {
        runSections();
        runMethodReveal();
      });
    }
    runRelated();
    runSidebarSticky();
    runFooterMark();
    runFooterButtons();
    runFooterCities();
    runHeroIntro().then(afterHero);

    // Mount the HUD eagerly — it discovers timelines/triggers reactively, so
    // it doesn't need to wait for the hero to finish. Small delay gives the
    // initial wave of ScrollTrigger.create() calls a chance to register.
    if (GSAP_DEBUG) setTimeout(runGsapHUD, 100);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  /* Resize: ScrollTrigger refresh covers most cases. */
  window.addEventListener('resize', () => {
    if (window.ScrollTrigger) ScrollTrigger.refresh();
  }, { passive: true });

  /* Full-load refresh: images settle late so the page grows after the
     initial ScrollTrigger pass. Refresh once everything is in. If the
     document already finished loading by the time we reach this code,
     refresh on the next frame; otherwise wait for the load event. */
  const fullRefresh = () => { if (window.ScrollTrigger) ScrollTrigger.refresh(); };
  if (document.readyState === 'complete') {
    requestAnimationFrame(fullRefresh);
  } else {
    window.addEventListener('load', fullRefresh, { once: true });
  }

  /* Dev-console handle. */
  Object.defineProperty(window, '__dzzz', {
    value: { get lenis() { return lenis; }, reduced },
    writable: false,
    configurable: false,
  });
})();
