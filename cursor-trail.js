(() => {
  "use strict";

  const panel = document.querySelector(".container");
  if (!panel || !window.matchMedia || !window.requestAnimationFrame) return;

  const enabled = window.matchMedia(
    "(hover: hover) and (pointer: fine) and (min-width: 945px) and (prefers-reduced-motion: no-preference)"
  );

  const FADE_MS = 340;
  const MIN_SPEED = 0.48; // CSS pixels per millisecond
  const MAX_SEGMENTS = 72;
  let canvas = null;
  let context = null;
  let previous = null;
  let segments = [];
  let frame = 0;
  let width = 0;
  let height = 0;
  let panelLeft = 0;
  let panelRight = 0;

  function clearTrail() {
    previous = null;
    segments = [];
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (context) context.clearRect(0, 0, width, height);
  }

  function resize() {
    if (!canvas || !context) return;
    clearTrail();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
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
    segments = segments.filter(segment => now - segment.born < FADE_MS);
    if (!segments.length) return;

    // Explicitly clip the effect to the two gradient gutters, even behind
    // the opaque center panel. This also prevents trails crossing the page.
    context.save();
    context.beginPath();
    context.rect(0, 0, Math.max(0, panelLeft), height);
    context.rect(panelRight, 0, Math.max(0, width - panelRight), height);
    context.clip();
    context.lineCap = "round";
    context.lineJoin = "round";

    for (const segment of segments) {
      const life = Math.max(0, 1 - (now - segment.born) / FADE_MS);
      const opacity = (0.30 + 0.28 * segment.intensity) * life * life;
      context.beginPath();
      context.moveTo(segment.x0, segment.y0);
      context.lineTo(segment.x1, segment.y1);
      context.lineWidth = (1.2 + 1.4 * segment.intensity) * Math.max(0.3, life);
      context.strokeStyle = `rgba(225, 243, 255, ${opacity})`;
      context.shadowColor = `rgba(173, 219, 255, ${opacity * 0.6})`;
      context.shadowBlur = 6;
      context.stroke();
    }

    context.restore();
    frame = requestAnimationFrame(render);
  }

  function move(event) {
    if (!canvas || !enabled.matches || event.pointerType !== "mouse") return;
    const { clientX: x, clientY: y } = event;

    // Start a fresh stroke after crossing into or out of the central page.
    const side = x < panelLeft ? -1 : x > panelRight ? 1 : 0;
    if (!side || y < 0 || y > height || x < 0 || x > width) {
      previous = null;
      return;
    }

    const now = performance.now();
    const point = { x, y, now, side };
    if (!previous || previous.side !== side || now - previous.now > 90) {
      previous = point;
      return;
    }

    const dx = x - previous.x;
    const dy = y - previous.y;
    const distance = Math.hypot(dx, dy);
    const speed = distance / Math.max(1, now - previous.now);
    if (speed >= MIN_SPEED && distance >= 2) {
      // Very large pointer jumps produce a short streak, never a giant line.
      const scale = Math.min(1, 85 / distance);
      segments.push({
        x0: x - dx * scale,
        y0: y - dy * scale,
        x1: x,
        y1: y,
        born: now,
        intensity: Math.min(1, (speed - MIN_SPEED) / 1.7)
      });
      if (segments.length > MAX_SEGMENTS) segments.shift();
      if (!frame) frame = requestAnimationFrame(render);
    }
    previous = point;
  }

  window.addEventListener("pointermove", move, { passive: true });
  window.addEventListener("resize", resize, { passive: true });
  window.addEventListener("blur", clearTrail);
  document.addEventListener("pointerleave", () => { previous = null; });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clearTrail();
  });
  if (enabled.addEventListener) enabled.addEventListener("change", sync);
  else if (enabled.addListener) enabled.addListener(sync);
  sync();
})();
