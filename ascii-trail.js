(() => {
  "use strict";

  const panel = document.querySelector(".container");
  if (!panel || !window.matchMedia || !window.requestAnimationFrame) return;

  const enabled = window.matchMedia(
    "(hover: hover) and (pointer: fine) and (min-width: 945px) and (prefers-reduced-motion: no-preference)"
  );

  const FADE_MS = 480;
  const MIN_SPEED = 0.42; // CSS pixels per millisecond
  const GAP = 10;
  const MAX_GLYPHS = 100;
  let canvas = null;
  let context = null;
  let previous = null;
  let glyphs = [];
  let stepRemainder = 0;
  let sequence = 0;
  let frame = 0;
  let width = 0;
  let height = 0;
  let panelLeft = 0;
  let panelRight = 0;

  function clearTrail() {
    previous = null;
    glyphs = [];
    stepRemainder = 0;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (context) context.clearRect(0, 0, width, height);
  }

  function resize() {
    if (!canvas || !context) return;
    clearTrail();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const surfaceRect = canvas.getBoundingClientRect?.();
    width = surfaceRect?.width || window.innerWidth;
    height = surfaceRect?.height || window.innerHeight;
    canvas.width = Math.ceil(width * ratio);
    canvas.height = Math.ceil(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const rect = panel.getBoundingClientRect();
    panelLeft = rect.left;
    panelRight = rect.right;
  }

  function sync() {
    if (!enabled.matches) {
      clearTrail();
      if (canvas) canvas.remove();
      canvas = null;
      context = null;
      return;
    }
    if (!canvas) {
      const surface = document.createElement("canvas");
      const ctx = surface.getContext("2d");
      if (!ctx) return;
      surface.id = "gradient-trail";
      surface.setAttribute("aria-hidden", "true");
      document.body.prepend(surface);
      canvas = surface;
      context = ctx;
    }
    resize();
  }

  function render(now) {
    frame = 0;
    if (!context) return;
    context.clearRect(0, 0, width, height);
    glyphs = glyphs.filter(glyph => now - glyph.born < FADE_MS);
    if (!glyphs.length) return;

    // Even animated glyphs are clipped to the gradient, never the content.
    context.save();
    context.beginPath();
    context.rect(0, 0, Math.max(0, panelLeft), height);
    context.rect(panelRight, 0, Math.max(0, width - panelRight), height);
    context.clip();
    context.textAlign = "center";
    context.textBaseline = "middle";

    for (const glyph of glyphs) {
      const age = Math.max(0, (now - glyph.born) / FADE_MS);
      const life = 1 - age;
      const opacity = glyph.brightness * life * life;
      const drift = 1 - Math.pow(life, 2);
      context.font = `600 ${glyph.size}px ui-monospace, Consolas, "Liberation Mono", monospace`;
      context.fillStyle = `rgba(232, 247, 255, ${opacity})`;
      context.shadowColor = `rgba(161, 220, 255, ${opacity * 0.6})`;
      context.shadowBlur = glyph.size > 12 ? 5 : 2;
      context.fillText(glyph.char, glyph.x + glyph.vx * drift, glyph.y + glyph.vy * drift);
    }
    context.restore();
    frame = requestAnimationFrame(render);
  }

  function traceCharacter(dx, dy, index) {
    // Binary bits and junctions are woven into the directional trace.
    if (index % 11 === 0) return "o";
    if (index % 7 === 0) return "0";
    if (index % 7 === 1) return "1";
    if (index % 5 === 0) return "+";
    if (Math.abs(dx) > Math.abs(dy) * 2) return "-";
    if (Math.abs(dy) > Math.abs(dx) * 2) return "|";
    return dx * dy > 0 ? "\\" : "/";
  }

  function move(event) {
    if (!canvas || !enabled.matches || event.pointerType !== "mouse") return;
    const { clientX: x, clientY: y } = event;
    const side = x < panelLeft ? -1 : x > panelRight ? 1 : 0;
    if (!side || y < 0 || y > height || x < 0 || x > width) {
      previous = null;
      stepRemainder = 0;
      return;
    }

    const now = performance.now();
    const point = { x, y, now, side };
    if (!previous || previous.side !== side || now - previous.now > 90) {
      previous = point;
      stepRemainder = 0;
      return;
    }

    const dx = x - previous.x;
    const dy = y - previous.y;
    const distance = Math.hypot(dx, dy);
    const speed = distance / Math.max(1, now - previous.now);
    if (speed >= MIN_SPEED && distance > 0) {
      const len = Math.min(distance, 95);
      const nx = dx / distance;
      const ny = dy / distance;
      const strength = Math.min(1, (speed - MIN_SPEED) / 1.6);
      if (distance > 95) stepRemainder = 0;

      // Space characters along the real motion, not by event frequency.
      // The shape resembles an animated little ASCII circuit trace.
      for (let along = GAP - stepRemainder; along <= len; along += GAP) {
        const index = sequence++;
        const px = x - nx * (len - along);
        const py = y - ny * (len - along);
        const char = traceCharacter(dx, dy, index);
        const branch = index % 3 === 0 ? 1 : -1;
        glyphs.push({
          char,
          x: px,
          y: py,
          vx: -ny * branch * 3,
          vy: nx * branch * 3,
          born: now,
          size: char === "0" || char === "1" || char === "+" ? 15 : 14,
          brightness: 0.6 + 0.3 * strength
        });
        // Occasional tiny one-character branch sparks at high speed.
        if (strength > 0.24 && index % 3 === 0) {
          const offset = (8 + 4 * strength) * branch;
          glyphs.push({
            char: index % 2 ? "." : "*",
            x: px - ny * offset,
            y: py + nx * offset,
            vx: -ny * branch * 6,
            vy: nx * branch * 6,
            born: now - 40,
            size: 10,
            brightness: 0.46 + 0.2 * strength
          });
        }
      }
      stepRemainder = (stepRemainder + len) % GAP;
      if (glyphs.length > MAX_GLYPHS) glyphs.splice(0, glyphs.length - MAX_GLYPHS);
      if (glyphs.length && !frame) frame = requestAnimationFrame(render);
    } else {
      stepRemainder = 0;
    }
    previous = point;
  }

  window.addEventListener("pointermove", move, { passive: true });
  window.addEventListener("resize", resize, { passive: true });
  window.addEventListener("blur", clearTrail);
  document.addEventListener("pointerleave", () => { previous = null; stepRemainder = 0; });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearTrail();
  });
  if (enabled.addEventListener) enabled.addEventListener("change", sync);
  else if (enabled.addListener) enabled.addListener(sync);
  sync();
})();
