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

  /* ── Hero intro — Editorial cold open ──────────────────────────────────
     · 100 vh hero, no pin, no scroll-scrub.
     · Load:   eyebrow fade-in → slogan words mask-up (3 stagger groups) →
               cards clip-reveal → scroll cue fades in.
     · Scroll: cards parallax via a single requestAnimationFrame loop while
               the section is in view; slogan + eyebrow stay fixed.
     · A11y:   reduced-motion gates everything; the scroll cue is a real
               anchor link (#projects).
     · Perf:   transforms/clip-path/opacity only. No layout-property
               animation. Parallax loop self-suspends out of view.        */
  function runHomeIntro() {
    const section = document.querySelector('[data-home-intro]');
    if (!section) return;

    const eyebrow = section.querySelector('.home-intro__eyebrow');
    const lines   = Array.from(section.querySelectorAll('.home-intro__line'));
    const words   = Array.from(section.querySelectorAll('.home-intro__word'));
    const cards   = Array.from(section.querySelectorAll('[data-intro-card]'));
    const scroll  = section.querySelector('.home-intro__scroll');

    // ── Reduced motion: skip everything; final state is in CSS. ──
    if (reduced || !has.gsap) {
      [eyebrow, scroll].forEach((el) => { if (el) el.style.opacity = 1; });
      words.forEach((w) => { w.style.opacity = 1; w.style.transform = 'none'; });
      cards.forEach((c) => { c.style.clipPath = 'inset(0)'; });
      return;
    }

    /* ── Load timeline ─────────────────────────────────────────────────
       Eyebrow → slogan words by line → cards clip-reveal → scroll cue.   */
    const tl = gsap.timeline({ defaults: { ease: 'expo.out' }, delay: 0.1 });

    if (eyebrow) tl.to(eyebrow, { opacity: 1, duration: 0.6 }, 0);

    // Words mask-up — line-by-line so the sentence reads naturally.
    lines.forEach((line, li) => {
      const w = Array.from(line.querySelectorAll('.home-intro__word'));
      tl.to(w, {
        yPercent: 0, opacity: 1,
        duration: 0.85,
        stagger: 0.05,
      }, 0.25 + li * 0.18);
    });

    if (cards.length) {
      tl.to(cards, {
        clipPath: 'inset(0)',
        duration: 0.9,
        ease: 'power3.out',
        stagger: 0.18,
      }, 0.45);
    }

    if (scroll) tl.to(scroll, { opacity: 1, duration: 0.5 }, '-=0.3');

    /* ── Parallax ──────────────────────────────────────────────────────
       One requestAnimationFrame loop, only when the section is in the
       viewport (IntersectionObserver suspends the loop when off-screen).
       Each card moves at its own `--p` speed (multiplier of scrollY).    */
    if (!cards.length) return;
    const speeds = cards.map((c) => parseFloat(getComputedStyle(c).getPropertyValue('--p')) || 0.4);
    let ticking = false;
    let inView  = true;

    const update = () => {
      ticking = false;
      const r = section.getBoundingClientRect();
      // Use the section's own scroll progress so the parallax resets if the
      // user scrolls back up. progress goes 0 → 1 as the section leaves.
      const progress = Math.max(0, Math.min(1, -r.top / Math.max(1, r.height)));
      cards.forEach((c, i) => {
        const dy = -progress * window.innerHeight * speeds[i];
        c.style.transform = 'translate3d(0,' + dy.toFixed(1) + 'px,0)';
      });
    };
    const onScroll = () => {
      if (!inView || ticking) return;
      ticking = true;
      requestAnimationFrame(update);
    };

    if ('IntersectionObserver' in window) {
      new IntersectionObserver((entries) => {
        inView = entries[0].isIntersecting;
        if (inView) onScroll();
      }, { rootMargin: '50px' }).observe(section);
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    onScroll();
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
      const firstMedia = slides[0].querySelector('.home-hero__media img, .home-hero__placeholder');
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
        const media = to.querySelector('.home-hero__media img, .home-hero__placeholder');
        if (media) gsap.fromTo(media, { scale: 1.05 }, { scale: 1, duration: 1.4, ease: 'power2.out', overwrite: 'auto' });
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
  /* ── Filter dropdowns (Client / Location / Format / Deliverables) ──── */
  function runHomeFilters() {
    const filters = Array.from(document.querySelectorAll('.filter'));
    if (!filters.length) return;

    let openFilter = null;

    const closeAll = (except) => {
      filters.forEach((f) => {
        if (f === except) return;
        const trigger = f.querySelector('.filter__trigger');
        const panel   = f.querySelector('.filter__panel');
        trigger.setAttribute('aria-expanded', 'false');
        panel.hidden = true;
      });
      if (openFilter && openFilter !== except) openFilter = null;
    };

    filters.forEach((f) => {
      const isMulti  = f.dataset.multi === 'true';
      const trigger  = f.querySelector('.filter__trigger');
      const label    = f.querySelector('.filter__label');
      const panel    = f.querySelector('.filter__panel');
      const original = label.dataset.placeholder || label.textContent.trim();

      // Let the panel scroll internally — Lenis hijacks wheel events for
      // smooth page scroll, so without this the wheel scrolls the page
      // instead of the (taller-than-252px) options list. Lenis skips any
      // element flagged with data-lenis-prevent.
      if (panel) panel.setAttribute('data-lenis-prevent', '');

      trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = trigger.getAttribute('aria-expanded') === 'true';
        if (isOpen) {
          trigger.setAttribute('aria-expanded', 'false');
          panel.hidden = true;
          openFilter = null;
        } else {
          closeAll(f);
          trigger.setAttribute('aria-expanded', 'true');
          panel.hidden = false;
          openFilter = f;
        }
      });

      if (!isMulti) {
        // Single-select — clicking an option updates the trigger label and closes.
        panel.querySelectorAll('.filter__option').forEach((opt) => {
          opt.addEventListener('click', (e) => {
            e.stopPropagation();
            panel.querySelectorAll('.filter__option').forEach(o => o.classList.remove('is-selected'));
            const value = opt.dataset.value || '';
            if (value) {
              opt.classList.add('is-selected');
              label.textContent = opt.textContent.trim();
              label.classList.add('is-selected');
            } else {
              label.textContent = original;
              label.classList.remove('is-selected');
            }
            trigger.setAttribute('aria-expanded', 'false');
            panel.hidden = true;
            openFilter = null;
          });
        });
      } else {
        // Multi-select — checkboxes stay open while user picks several values.
        const boxes  = panel.querySelectorAll('input[type="checkbox"]');
        const clear  = panel.querySelector('.filter__clear');
        const baseLabel = original.replace(/…$/, '');

        const updateLabel = () => {
          const picked = Array.from(boxes).filter(b => b.checked);
          if (!picked.length) {
            label.textContent = original;
            label.classList.remove('is-selected');
          } else if (picked.length === 1) {
            label.textContent = picked[0].nextElementSibling.textContent.trim();
            label.classList.add('is-selected');
          } else {
            label.textContent = `${baseLabel} · ${picked.length}`;
            label.classList.add('is-selected');
          }
        };

        boxes.forEach((box) => {
          // Stop the click on the label from bubbling to the document/outside-handler.
          box.closest('label').addEventListener('click', (e) => e.stopPropagation());
          box.addEventListener('change', updateLabel);
        });
        if (clear) clear.addEventListener('click', (e) => {
          e.stopPropagation();
          boxes.forEach(b => { b.checked = false; });
          updateLabel();
        });
      }
    });

    // Outside click / Escape — close any open panel.
    document.addEventListener('click', (e) => {
      if (openFilter && !openFilter.contains(e.target)) closeAll(null);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && openFilter) closeAll(null);
    });
  }

  function runHomeLeadLineHeight() {
    // Scroll-scrub the lead paragraph's line-height open → tight, mirroring
    // the About paragraph on index.html. Gated by reduced-motion.
    const el = document.querySelector('[data-lead-lineheight]');
    if (!el || !has.gsap || !has.scrollTrigger || reduced) return;
    gsap.fromTo(el,
      { lineHeight: 2.1 },
      {
        lineHeight: 1.4, ease: 'none',
        scrollTrigger: { trigger: el, start: 'top 85%', end: 'bottom 40%', scrub: 0.6 },
      });
  }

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
    runHomeLeadLineHeight();
    runHomeProjectHover();
    runHomeFilters();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
