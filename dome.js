/* =============================================================================
   dome.js — interactive 3D scrolling dome (vanilla Three.js port)
   -----------------------------------------------------------------------------
   Ported from the React (@react-three/fiber) prototype in /dome-vision.
   No React, no drei — standard Three.js + native scroll mapping.

   Camera sits at the origin looking out; 13 bent planes are distributed on a
   sphere of RADIUS around it (you're *inside* the dome). Scroll through the
   tall hero section maps to a 0→1 offset that drives three phases:

     Phase 1  offset ≈ 0     auto-spin (fast→slow), items + text fade in
     Phase 2  0 < offset<0.5 lock spin, lerp rotation so the target centres,
                             text fades 0.2→0.4, non-target items fade ~0.45
     Phase 3  offset ≥ 0.5   target flattens (bent → flat) + grows to fill FOV

   Media: 10 picsum images, 2 solid-colour "video" blocks, 1 solid target.
   Three.js is provided by an importmap in home.html.
   ========================================================================== */
import * as THREE from 'three';

const section = document.querySelector('[data-dome-hero]');
const canvas  = document.querySelector('[data-dome-canvas]');
const textEl  = document.querySelector('[data-dome-text]');

if (section && canvas) initDome();

function initDome() {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hasGsap = typeof window.gsap !== 'undefined';

  /* ── Constants (from the prototype) ─────────────────────────────────── */
  const TOTAL_ITEMS  = 13;
  const TOTAL_VIDEOS = 3;                 // last 3 items are "videos"; last one is the target
  const RADIUS       = 6;
  const MIN_DISTANCE = 3.6;
  const TARGET_COLOR = 0xDBD3C7;          // solid target block

  /* ── Renderer / scene / camera ──────────────────────────────────────── */
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));

  const scene  = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  camera.position.set(0, 0, 0);

  const dome = new THREE.Group();
  scene.add(dome);

  function resize() {
    const w = section.clientWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  /* ── Bent-plane geometry (exact port of updateBentGeometry) ─────────────
     Wraps a flat plane onto a sphere of `radius`. radius > 1e5 → flat.    */
  function updateBent(geo, width, height, radius) {
    const pos = geo.attributes.position;
    const ws  = geo.parameters.widthSegments;
    const hs  = geo.parameters.heightSegments;
    for (let i = 0; i < pos.count; i++) {
      const col = i % (ws + 1);
      const row = Math.floor(i / (ws + 1));
      const u = (col / ws) - 0.5;
      const v = 0.5 - (row / hs);
      const planeX = u * width;
      const planeY = v * height;
      if (radius > 100000) {
        pos.setXYZ(i, planeX, planeY, 0);
      } else {
        const theta = planeX / radius;
        const phi   = planeY / radius;
        const x = Math.sin(theta) * Math.cos(phi) * radius;
        const y = Math.sin(phi) * radius;
        const z = radius - Math.cos(theta) * Math.cos(phi) * radius;
        pos.setXYZ(i, x, y, z);
      }
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
  }

  /* ── Item distribution (sphere, rejection-sampled, target dead-centre) ── */
  const loader = new THREE.TextureLoader();
  loader.setCrossOrigin('anonymous');
  const items = [];
  const positions = [];

  for (let i = 0; i < TOTAL_ITEMS; i++) {
    const isTarget = i === TOTAL_ITEMS - 1;
    const isVideo  = i >= TOTAL_ITEMS - TOTAL_VIDEOS;

    const position = new THREE.Vector3();
    if (isTarget) {
      position.set(0, 0, -RADIUS);
    } else {
      let valid = false, attempts = 0;
      while (!valid && attempts < 2000) {
        attempts++;
        const u   = 0.15 + Math.random() * 0.7;     // avoid the poles
        const phi = Math.acos(1 - 2 * u);
        const th  = Math.random() * Math.PI * 2;
        position.set(
          RADIUS * Math.sin(phi) * Math.cos(th),
          RADIUS * Math.cos(phi),
          RADIUS * Math.sin(phi) * Math.sin(th),
        );
        valid = true;
        for (const p of positions) {
          if (p.distanceTo(position) < MIN_DISTANCE) { valid = false; break; }
        }
        if (valid && position.distanceTo(new THREE.Vector3(0, 0, -RADIUS)) < MIN_DISTANCE) valid = false;
      }
    }
    positions.push(position.clone());

    const scaleMult = isTarget ? 1 : (0.75 + Math.random() * 0.5);  // ±25 % size variance
    const baseW = 3 * scaleMult;
    const baseH = 2 * scaleMult;

    const segs = isTarget ? 64 : 32;
    const geo  = new THREE.PlaneGeometry(1, 1, segs, segs);
    updateBent(geo, baseW, baseH, RADIUS);

    // Every item is a solid warm-neutral placeholder — videos use the same
    // palette as images (no blue/black blocks), target keeps its own tone.
    const IMAGE_COLORS = [0xDBD3C7, 0xCFC6B7, 0xE3DDD1, 0xC7BDAC, 0xD3CABA];
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, opacity: 0 });
    mat.color = new THREE.Color(isTarget ? TARGET_COLOR : IMAGE_COLORS[i % IMAGE_COLORS.length]);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(position);
    mesh.lookAt(0, 0, 0);
    mesh.scale.set(-1, 1, 1);              // mirror so textures read correctly from inside
    mesh.frustumCulled = false;
    dome.add(mesh);

    items.push({
      mesh, geo, mat, baseW, baseH, isTarget,
      introProgress: 0,
      delay: Math.random() * 0.8 + 0.2,
      zoomProgress: 0,
    });
  }

  /* ── Foreground text — word stagger in (GSAP), scroll fade-out ────────── */
  const wordEls = textEl ? Array.from(textEl.querySelectorAll('.dome-hero__word')) : [];
  if (hasGsap && wordEls.length && !reduced) {
    gsap.set(wordEls, { yPercent: 120, opacity: 0 });
    gsap.to(wordEls, {
      yPercent: 0, opacity: 1,
      duration: 0.8, ease: 'power3.out',
      stagger: 0.15, delay: 0.2,
    });
  } else if (wordEls.length) {
    wordEls.forEach((w) => { w.style.transform = 'none'; w.style.opacity = '1'; });
  }

  /* ── Scroll offset (0→1) from the section's progress past the viewport ── */
  function getOffset() {
    const r = section.getBoundingClientRect();
    const scrollable = r.height - window.innerHeight;
    if (scrollable <= 0) return 0;
    return Math.min(1, Math.max(0, -r.top / scrollable));
  }

  /* ── Rotation state (port of Gallery useFrame) ──────────────────────── */
  let currentAutoRotationY = 0;
  let accumulatedTime = 0;
  let startRotationY = null;
  let targetRotationY = 0;

  const clock = new THREE.Clock();
  const damp  = THREE.MathUtils.damp;
  const lerp  = THREE.MathUtils.lerp;

  function frame() {
    const delta   = Math.min(0.05, clock.getDelta());   // clamp big tab-switch deltas
    const elapsed = clock.elapsedTime;
    const offset  = getOffset();

    /* Dome rotation */
    if (offset <= 0.0001) {
      if (!reduced) {
        accumulatedTime += delta;
        const speed = lerp(0.05, 0.4, Math.max(0, 1 - accumulatedTime * 0.3));
        currentAutoRotationY += speed * delta;
      }
      startRotationY = null;
      dome.rotation.set(0, currentAutoRotationY, 0);
    } else {
      if (startRotationY === null) {
        startRotationY = currentAutoRotationY;
        targetRotationY = startRotationY + 2 * Math.PI;
        const remainder = targetRotationY % (2 * Math.PI);
        if (remainder > 0) targetRotationY += (2 * Math.PI - remainder);
      }
      const phase = Math.min(1, offset / 0.5);
      const ease  = phase < 0.5 ? 2 * phase * phase : 1 - Math.pow(-2 * phase + 2, 2) / 2;
      dome.rotation.y = lerp(startRotationY, targetRotationY, ease);
      const align = 1 - ease;
      dome.rotation.x = Math.sin(phase * Math.PI) * 0.2 * align;
      dome.rotation.z = Math.cos(phase * Math.PI) * 0.1 * align;
    }

    /* FOV-fill bounds at z = RADIUS (for the target zoom) */
    const vFov    = THREE.MathUtils.degToRad(camera.fov);
    const targetH = 2 * Math.tan(vFov / 2) * RADIUS;
    const targetW = targetH * camera.aspect;

    /* Per-item updates */
    const isZooming = offset > 0.5;
    for (const it of items) {
      // Staggered intro fade-in
      if (it.introProgress < 1 && elapsed > it.delay) {
        it.introProgress = Math.min(1, it.introProgress + delta * 2);
      }

      if (it.isTarget) {
        it.zoomProgress = damp(it.zoomProgress, isZooming ? 1 : 0, 4, delta);
        const e = it.zoomProgress;
        const w = lerp(it.baseW, targetW, e);
        const h = lerp(it.baseH, targetH, e);
        const invR = lerp(1 / RADIUS, 0, e);
        const r = invR === 0 ? 100000 : 1 / invR;
        updateBent(it.geo, w, h, r);
        it.mat.opacity = it.introProgress;
      } else {
        const fadeOut = 1 - Math.max(0, Math.min(1, (offset - 0.45) / 0.1));
        it.mat.opacity = it.introProgress * fadeOut;
      }
    }

    /* Foreground text fade-out 0.2 → 0.4 */
    if (textEl) {
      const o = 1 - Math.max(0, Math.min(1, (offset - 0.2) / 0.2));
      textEl.style.opacity = String(o);
    }

    renderer.render(scene, camera);
  }

  resize();
  window.addEventListener('resize', resize, { passive: true });
  renderer.setAnimationLoop(frame);
}
