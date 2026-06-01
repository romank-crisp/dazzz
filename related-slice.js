/* =============================================================================
   related-slice.js — Slice Mask hover effect for the Related Projects rail
   -----------------------------------------------------------------------------
   Auto-attaches to every [data-related-card] on the page. Each card gets a
   WebGL canvas overlaying its existing .related__card-img background. At rest
   the canvas shows the image with a teal-multiply duotone covering it. On
   pointer enter, 16 horizontal slices cascade open top→bottom to reveal the
   underlying photo at full saturation. Pointer leave reverses.

   Shader is the "Slice Mask" effect from /hover-lab.html, extracted and pinned
   to one configuration:
     · 16 slices · alternating ±2.5 % slide · soft staggered reveal
     · Multiply blend with --accent (#9AC5C4) at 100 % overlay strength
     · No teal seam hairline (removed earlier)

   Performance:
     · One shared requestAnimationFrame loop. Only cards that are actively
       hovered OR mid-tween render. Idle cards cost zero.
     · DPR capped at 2.
     · Single canvas per card; no offscreen buffers.

   ========================================================================== */
(function () {
  'use strict';

  // Skip entirely if reduced motion is preferred — the CSS background image
  // stays visible and there's no canvas to overlay it.
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const cards = document.querySelectorAll('[data-related-card]');
  if (!cards.length) return;

  /* ── Config (matches the lab's "Multiply / Cartier I / 100 % / accent") ── */
  const DPR       = Math.min(window.devicePixelRatio || 1, 2);
  const BLEND     = 1;                                   // 1 = multiply
  const OSTRENGTH = 1.0;
  const TINT      = [0x9A / 255, 0xC5 / 255, 0xC4 / 255]; // --accent

  /* ── Vertex shader (fullscreen quad) ─────────────────────────────────── */
  const VERT = `
    attribute vec2 a_pos;
    varying vec2 v_uv;
    void main(){
      v_uv = a_pos * 0.5 + 0.5;
      v_uv.y = 1.0 - v_uv.y;
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }`;

  /* ── Shared GLSL header (uniforms, blend helpers, cover-fit, zoom) ──── */
  const HEADER = `
    precision highp float;
    uniform sampler2D u_tex;
    uniform float u_progress;
    uniform float u_time;
    uniform vec2  u_res;
    uniform vec2  u_imgRes;
    uniform vec3  u_overlay;
    uniform float u_ostrength;
    uniform int   u_blend;
    varying vec2 v_uv;

    vec2 coverUV(vec2 uv, vec2 texRes, vec2 boxRes){
      float tA = texRes.x/texRes.y, bA = boxRes.x/boxRes.y;
      vec2 s = (tA > bA) ? vec2(bA/tA, 1.0) : vec2(1.0, tA/bA);
      return (uv - 0.5)*s + 0.5;
    }
    float bLum(vec3 c){ return dot(c, vec3(0.3, 0.59, 0.11)); }
    vec3 hardLight(vec3 base, vec3 c){
      return vec3(
        c.r<0.5? 2.0*base.r*c.r : 1.0-2.0*(1.0-base.r)*(1.0-c.r),
        c.g<0.5? 2.0*base.g*c.g : 1.0-2.0*(1.0-base.g)*(1.0-c.g),
        c.b<0.5? 2.0*base.b*c.b : 1.0-2.0*(1.0-base.b)*(1.0-c.b));
    }
    vec3 blendColor(vec3 base, vec3 c, int m){
      // Only the modes actually used for the Slice Mask multiply default.
      // Full lab repertoire isn't needed here — multiply is the production look.
      vec3 r;
      if(m == 0)      r = c;                          // normal
      else if(m == 1) r = base * c;                   // multiply
      else if(m == 2) r = 1.0 - (1.0 - base)*(1.0 - c); // screen
      else if(m == 3) r = hardLight(c, base);          // overlay
      else            r = base * c;
      return clamp(r, 0.0, 1.0);
    }
    vec2 zoomUV(vec2 uv){
      float z = 1.0 + 0.10 * u_progress;
      return (uv - 0.5)/z + 0.5;
    }
    vec3 overlaid(vec3 img){
      vec3 b = blendColor(img, u_overlay, u_blend);
      return mix(img, b, u_ostrength);
    }
  `;

  /* ── Fragment shader: Slice Mask (16 slices, no seam) ──────────────── */
  const FRAG = HEADER + `
    void main(){
      float slices = 16.0;
      float idx   = floor(v_uv.y * slices);
      float order = idx / (slices - 1.0);
      float span  = 0.5;
      float local = clamp(u_progress*(1.0+span) - order*span, 0.0, 1.0);
      float reveal = smoothstep(0.0, 1.0, local);

      // gentle alternating slide
      float dir   = mod(idx, 2.0) < 0.5 ? 1.0 : -1.0;
      float slide = dir * (1.0 - reveal) * 0.025;
      vec2 suv = vec2(v_uv.x + slide, v_uv.y);

      vec2 zuv  = coverUV(zoomUV(suv), u_imgRes, u_res);
      vec3 img  = texture2D(u_tex, zuv).rgb;
      vec3 base = texture2D(u_tex, coverUV(suv, u_imgRes, u_res)).rgb;

      // Default state: DESATURATED image under the accent overlay. Build the
      // overlay from the GRAYSCALE base (not colour) so no original hue leaks
      // through — the hover slice reveal then clears it to the colour image.
      vec3 gray = vec3(bLum(base));
      vec3 duo  = u_overlay * (0.30 + 0.75 * bLum(base));
      vec3 ov   = mix(overlaid(gray), duo, 0.6);
      vec3 rest = mix(gray, ov, 0.85);
      vec3 col  = mix(rest, img, reveal);
      gl_FragColor = vec4(col, 1.0);
    }`;

  /* ── WebGL helpers ──────────────────────────────────────────────────── */
  function buildProgram(gl, vsrc, fsrc) {
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.warn('[related-slice] shader error:', gl.getShaderInfoLog(s));
        return null;
      }
      return s;
    };
    const vs = compile(gl.VERTEX_SHADER, vsrc);
    const fs = compile(gl.FRAGMENT_SHADER, fsrc);
    if (!vs || !fs) return null;
    const p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      console.warn('[related-slice] link error:', gl.getProgramInfoLog(p));
      return null;
    }
    return p;
  }

  function loadTexture(card, url) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const gl = card.gl;
      gl.bindTexture(gl.TEXTURE_2D, card.tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      card.imgRes = [img.naturalWidth, img.naturalHeight];
      card.ready = true;
      // Hide the CSS background now that the canvas owns the image,
      // so we don't paint it twice.
      if (card.stage) card.stage.style.backgroundImage = 'none';
      renderCard(card, performance.now() / 1000);
    };
    img.onerror = () => {
      console.warn('[related-slice] image failed:', url);
    };
    img.src = url;
  }

  function sizeCanvas(card) {
    const r = card.stage.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width  * DPR));
    const h = Math.max(1, Math.round(r.height * DPR));
    if (card.canvas.width !== w || card.canvas.height !== h) {
      card.canvas.width  = w;
      card.canvas.height = h;
    }
  }

  function renderCard(card, t) {
    if (!card.ready) return;
    const { gl, prog, U } = card;
    gl.useProgram(prog);
    gl.viewport(0, 0, card.canvas.width, card.canvas.height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, card.tex);
    gl.uniform1i(U.tex, 0);
    gl.uniform1f(U.progress, card.progress);
    gl.uniform1f(U.time, t);
    gl.uniform2f(U.res, card.canvas.width, card.canvas.height);
    gl.uniform2f(U.imgRes, card.imgRes[0], card.imgRes[1]);
    gl.uniform3f(U.overlay, TINT[0], TINT[1], TINT[2]);
    gl.uniform1f(U.ostr, OSTRENGTH);
    gl.uniform1i(U.blend, BLEND);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function easeInOutCubic(x) {
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  }

  function setTarget(card, to, dur) {
    if (card.target === to && card.animDur) return;
    card.animFrom  = card.progress;
    card.target    = to;
    card.animStart = performance.now();
    card.animDur   = dur;
  }

  /* ── Shared rAF loop ────────────────────────────────────────────────── */
  const instances = [];
  let running = false;
  function kick() { if (!running) { running = true; requestAnimationFrame(loop); } }

  function loop(now) {
    const t = now / 1000;
    let active = false;
    for (const card of instances) {
      let animating = false;
      if (card.animDur) {
        const tt = Math.min(1, (now - card.animStart) / card.animDur);
        card.progress = card.animFrom + (card.target - card.animFrom) * easeInOutCubic(tt);
        animating = tt < 1;
        if (!animating) card.progress = card.target;
      }
      if (animating || card.hovered || card.progress > 0.002) {
        renderCard(card, t);
        active = true;
      }
    }
    if (active) requestAnimationFrame(loop);
    else        running = false;
  }

  /* ── Build one instance per card ───────────────────────────────────── */
  cards.forEach((cardEl) => {
    const stage = cardEl.querySelector('.related__card-img');
    if (!stage) return;

    // Pull the image URL from data-default-img or parse it out of the
    // existing inline background-image style.
    let url = cardEl.dataset.defaultImg || '';
    if (!url) {
      const bg = stage.style.backgroundImage || '';
      const m  = bg.match(/url\((['"]?)([^'")]+)\1\)/);
      if (m) url = m[2];
    }
    if (!url) return;

    const canvas = document.createElement('canvas');
    canvas.style.cssText =
      'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;';

    // Ensure the stage establishes a containing block for the canvas.
    if (getComputedStyle(stage).position === 'static') stage.style.position = 'relative';
    stage.appendChild(canvas);

    const gl = canvas.getContext('webgl', { premultipliedAlpha: false, antialias: true });
    if (!gl) return;

    const prog = buildProgram(gl, VERT, FRAG);
    if (!prog) return;
    gl.useProgram(prog);

    // Fullscreen triangle
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const U = {
      progress: gl.getUniformLocation(prog, 'u_progress'),
      time:     gl.getUniformLocation(prog, 'u_time'),
      res:      gl.getUniformLocation(prog, 'u_res'),
      imgRes:   gl.getUniformLocation(prog, 'u_imgRes'),
      overlay:  gl.getUniformLocation(prog, 'u_overlay'),
      ostr:     gl.getUniformLocation(prog, 'u_ostrength'),
      blend:    gl.getUniformLocation(prog, 'u_blend'),
      tex:      gl.getUniformLocation(prog, 'u_tex'),
    };

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE,
                  new Uint8Array([20, 20, 20, 255]));

    const card = {
      el: cardEl, stage, canvas, gl, prog, U, tex,
      ready: false,
      imgRes: [1, 1],
      progress: 0, target: 0, hovered: false,
      animFrom: 0, animStart: 0, animDur: 0,
    };

    loadTexture(card, url);
    sizeCanvas(card);
    instances.push(card);

    // Same easing window as /hover-lab.html — longer on the way in than
    // on the way out so the slow zoom reads as deliberate.
    cardEl.addEventListener('pointerenter', () => {
      card.hovered = true;
      setTarget(card, 1, 1300);
      kick();
    });
    cardEl.addEventListener('pointerleave', () => {
      card.hovered = false;
      setTarget(card, 0, 1000);
      kick();
    });
  });

  /* ── Resize handling (debounced) ───────────────────────────────────── */
  let rsT;
  window.addEventListener('resize', () => {
    clearTimeout(rsT);
    rsT = setTimeout(() => {
      instances.forEach((c) => {
        sizeCanvas(c);
        renderCard(c, performance.now() / 1000);
      });
    }, 120);
  });
})();
