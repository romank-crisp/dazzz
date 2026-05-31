/* =============================================================================
   home.js — page-specific behaviour for home.html
   -----------------------------------------------------------------------------
     · Hero slider     — GSAP crossfade carousel, auto-advance 5s
     · Project hover   — image scale + meta shift (mostly CSS; this adds
                         hover targets for the custom cursor)
     · Scroll reveals  — fade-in for [data-reveal-fade]; word stagger for
                         [data-reveal-words] (mask reveal, same pattern as
                         the case-study sections)

   GSAP, ScrollTrigger and Lenis are loaded by the host page before this
   script. main.js handles all shared chrome (nav, menu, lang banner, footer).
   ========================================================================== */
(function () {
  'use strict';

  const has = {
    gsap: typeof window.gsap !== 'undefined',
    scrollTrigger: typeof window.ScrollTrigger !== 'undefined',
  };
  if (has.scrollTrigger) gsap.registerPlugin(ScrollTrigger);

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ── Hero intro (pinned + scroll-scrubbed) ─────────────────────────── */
  function runHomeIntro() {
    const section = document.querySelector('[data-home-intro]');
    if (!section) return;
    if (!has.gsap || !has.scrollTrigger) return;

    const stage  = section.querySelector('.home-intro__stage');
    const imgs   = Array.from(section.querySelectorAll('[data-intro-img]'));
    const eyebrow = section.querySelector('.home-intro__eyebrow');
    const words  = Array.from(section.querySelectorAll('.home-intro__word'));

    /* Stage 1 — random scatter positions + size variance (±15 %).
       Constraints: all share 4:5 aspect (CSS); width ≤ 30 vw (CSS cap).
       Positions are computed so each image is fully inside the viewport
       with a margin, and the bounding boxes avoid overlapping the slogan
       column in the centre. */
    const baseSize = 22;                 // base width in vw
    const margin   = 3;                  // viewport edge margin in vw/vh
    // Central "safe zone" the images should avoid so the slogan reads.
    const safeXmin = 28, safeXmax = 72;
    const safeYmin = 30, safeYmax = 70;

    const rand = (min, max) => Math.random() * (max - min) + min;

    imgs.forEach((img) => {
      const sizeVw = baseSize * (1 + (Math.random() - 0.5) * 0.30);   // ±15 % → 30 % spread
      // Approximate height in vh from the 4:5 portrait aspect at this width.
      const sizeVh = sizeVw * (5 / 4) * (window.innerWidth / window.innerHeight);

      // Pick a position outside the central slogan zone. Try up to 12 times.
      let x = 0, y = 0;
      for (let n = 0; n < 12; n++) {
        x = rand(margin, 100 - sizeVw - margin);
        y = rand(margin, 100 - sizeVh - margin);
        const cx = x + sizeVw / 2;
        const cy = y + sizeVh / 2;
        const inSafe = cx > safeXmin && cx < safeXmax && cy > safeYmin && cy < safeYmax;
        if (!inSafe) break;
      }

      img.style.setProperty('--x',    x      + 'vw');
      img.style.setProperty('--y',    y      + 'vh');
      img.style.setProperty('--size', sizeVw + 'vw');
    });

    /* Stage 1 entrance — images fade + drift in, randomised stagger. */
    gsap.fromTo(imgs,
      { opacity: 0, scale: 0.9 },
      { opacity: 1, scale: 1, duration: 0.95, ease: 'expo.out',
        stagger: { each: 0.16, from: 'random' } }
    );

    /* Stage 2 — wordmark + slogan fade in after the scatter settles. */
    if (eyebrow) gsap.to(eyebrow, { opacity: 1, duration: 0.7, ease: 'expo.out', delay: 1.25 });
    gsap.to(words, {
      opacity: 1, duration: 0.7, ease: 'expo.out',
      stagger: 0.045, delay: 1.45,
    });

    /* Stage 3 — scroll-scrubbed: each word zooms in then fades out as the
       user scrolls down. Pinned for the whole section height. */
    const tl = gsap.timeline({
      scrollTrigger: {
        trigger:  section,
        start:    'top top',
        end:      'bottom bottom',
        scrub:    1,
      },
    });

    const STEP = 1;                       // arbitrary timeline units per word
    words.forEach((w, i) => {
      tl.to(w, { scale: 2.4, duration: STEP * 0.6, ease: 'power2.in' },  i * STEP)
        .to(w, { opacity: 0,  duration: STEP * 0.4, ease: 'power1.out' }, i * STEP + STEP * 0.5);
    });

    /* Stage 4 — at the end of the scrubbed sequence, one image (the first)
       expands to fill the viewport. The slider section follows in the page
       flow, so the user naturally lands on it as the intro pin releases. */
    const heroImage = imgs[0];
    if (heroImage) {
      tl.to(heroImage, {
        left: '0vw', top: '0vh', width: '100vw', height: '100vh',
        maxWidth: '100vw', borderRadius: 0,
        duration: STEP * 2, ease: 'power2.inOut',
      }, words.length * STEP);
    }
  }

  /* ── Hero slider ───────────────────────────────────────────────────── */
  function runHomeHero() {
    const hero = document.querySelector('[data-home-hero]');
    if (!hero) return;
    const slides = Array.from(hero.querySelectorAll('[data-slide]'));
    if (!slides.length) return;

    const total = slides.length;
    let current = 0;
    let timer = null;

    const counterCur   = hero.querySelector('[data-slide-current]');
    const counterTotal = hero.querySelector('[data-slide-total]');
    if (counterTotal) counterTotal.textContent = String(total).padStart(2, '0');

    // Initial state — only the first slide visible
    if (has.gsap) {
      gsap.set(slides, { autoAlpha: 0 });
      gsap.set(slides[0], { autoAlpha: 1 });
      // First-slide intro: subtle scale-down for a more cinematic open
      const firstMedia = slides[0].querySelector('.home-hero__media img');
      if (firstMedia) gsap.from(firstMedia, { scale: 1.06, duration: 1.4, ease: 'power2.out' });
    } else {
      slides.forEach((s, i) => { s.style.opacity = i === 0 ? '1' : '0'; s.style.visibility = i === 0 ? 'visible' : 'hidden'; });
    }

    const goTo = (next) => {
      next = ((next % total) + total) % total;
      if (next === current) return;
      const from = slides[current];
      const to   = slides[next];
      if (has.gsap) {
        gsap.to(from, { autoAlpha: 0, duration: 0.9, ease: 'power2.inOut' });
        gsap.to(to,   { autoAlpha: 1, duration: 0.9, ease: 'power2.inOut' });
        const img = to.querySelector('.home-hero__media img');
        if (img) gsap.fromTo(img, { scale: 1.05 }, { scale: 1, duration: 1.4, ease: 'power2.out', overwrite: 'auto' });
      } else {
        from.style.opacity = '0'; from.style.visibility = 'hidden';
        to.style.opacity   = '1'; to.style.visibility   = 'visible';
      }
      current = next;
      if (counterCur) counterCur.textContent = String(next + 1).padStart(2, '0');
    };

    const start = () => { stop(); if (!reduced) timer = setInterval(() => goTo(current + 1), 5000); };
    const stop  = () => { if (timer) { clearInterval(timer); timer = null; } };

    hero.querySelector('[data-prev]')?.addEventListener('click', () => { goTo(current - 1); start(); });
    hero.querySelector('[data-next]')?.addEventListener('click', () => { goTo(current + 1); start(); });

    // Pause autoplay while hovered — feels more polite on desktop.
    hero.addEventListener('mouseenter', stop);
    hero.addEventListener('mouseleave', start);

    // Showreel play button — placeholder, no real player wired up here.
    hero.querySelector('.home-hero__play')?.addEventListener('click', () => {
      // Hook a lightbox / video player in later. For now: announce.
      console.log('[home] Showreel play clicked');
    });

    start();
  }

  /* ── Scroll-triggered reveals ─────────────────────────────────────── */
  function runHomeReveals() {
    if (!has.gsap || !has.scrollTrigger) return;
    if (reduced) return;

    // Fade-up reveal
    document.querySelectorAll('[data-reveal-fade]').forEach((el) => {
      gsap.from(el, {
        opacity: 0, y: 36,
        duration: 0.85,
        ease: 'expo.out',
        scrollTrigger: { trigger: el, start: 'top 88%', once: true },
      });
    });

    // Word-stagger mask reveal — wraps each word so it can clip up.
    document.querySelectorAll('[data-reveal-words]').forEach((el) => {
      const raw = el.textContent.trim();
      if (!raw) return;
      el.innerHTML = raw.split(/\s+/).map((w) =>
        `<span class="reveal-word"><span class="reveal-word__inner">${w}</span></span>`
      ).join(' ');
      const inners = el.querySelectorAll('.reveal-word__inner');
      gsap.set(inners, { yPercent: 110 });
      gsap.to(inners, {
        yPercent: 0,
        duration: 0.85, ease: 'expo.out',
        stagger: 0.06,
        scrollTrigger: { trigger: el, start: 'top 88%', once: true },
      });
    });
  }

  /* ── Project card hover scale (lightweight extra to the CSS hover) ── */
  function runHomeProjectHover() {
    // The CSS handles image scale + meta shift on :hover. This function only
    // exists to mark hover targets so the custom cursor (main.js) can react.
    document.querySelectorAll('[data-project-card]').forEach((el) => {
      el.classList.add('cursor-target');     // picked up by main.js if present
    });
  }

  /* ── Init ──────────────────────────────────────────────────────────── */
  function init() {
    runHomeIntro();
    runHomeHero();
    runHomeReveals();
    runHomeProjectHover();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
