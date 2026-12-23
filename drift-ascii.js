(() => {
  "use strict";

  const panel = document.querySelector(".container");
  if (!panel || !window.matchMedia || !window.requestAnimationFrame) return;
  const enabled = window.matchMedia(
    "(hover: hover) and (pointer: fine) and (min-width: 945px) and (prefers-reduced-motion: no-preference)"
  );

  // A concealed field of small, randomized ASCII punctuation. Its
  // symbols and grid are fixed, with a tiny, deterministic drift during decay.
  const SYMBOLS = ["+", "&", "~", "*", "+", "~", "*", ":", ".", "-", "=", "#", "%", "/", "\\", "|", "^", "!"];
  const GRID_X = 7;
  const GRID_Y = 10;
  const HOLD_MS = 55;
  const FADE_MS = 400;
  const LIFETIME_MS = HOLD_MS + FADE_MS;
  const MIN_SPEED = 0.28;
  const MAX_CELLS = 680;
  const PALETTE = ["239, 249, 255", "190, 229, 255", "170, 240, 247", "215, 238, 255", "244, 251, 255"];
  const visible = new Map();

  let canvas = null;
  let context = null;
  let previous = null;
  let frame = 0;
  let width = 0;
  let height = 0;
  let panelLeft = 0;
  let panelRight = 0;

  function clearTrail() {
    previous = null;
    visible.clear();
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (context) context.clearRect(0, 0, width, height);
  }

  function resize() {
    if (!canvas || !context) return;
    clearTrail();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect?.();
    width = rect?.width || window.innerWidth;
    height = rect?.height || window.innerHeight;
    canvas.width = Math.ceil(width * ratio);
    canvas.height = Math.ceil(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    const panelRect = panel.getBoundingClientRect();
    panelLeft = panelRect.left;
    panelRight = panelRect.right;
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

  function smoothstep(t) {
    const v = Math.max(0, Math.min(1, t));
    return v * v * (3 - 2 * v);
  }

  function hashAt(col, row, seed = 0) {
    let h = Math.imul(col + 31 + seed, 374761393) + Math.imul(row + 17 - seed, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) >>> 0;
  }

  function densityAt(col, row) {
    // Interpolated coarse noise produces gentle patches, not a visible tile.
    const x = col / 9;
    const y = row / 7;
    const i = Math.floor(x);
    const j = Math.floor(y);
    const u = smoothstep(x - i);
    const v = smoothstep(y - j);
    const value = (a, b) => hashAt(a, b, 113) / 4294967295;
    const top = value(i, j) * (1 - u) + value(i + 1, j) * u;
    const bottom = value(i, j + 1) * (1 - u) + value(i + 1, j + 1) * u;
    return 0.42 + 0.54 * (top * (1 - v) + bottom * v);
  }

  function symbolAt(col, row) {
    const h = hashAt(col, row);
    if (h / 4294967295 > densityAt(col, row)) return null;
    return {
      char: SYMBOLS[(hashAt(col, row, 37) >>> 8) % SYMBOLS.length],
      color: PALETTE[(hashAt(col, row, 71) >>> 8) % PALETTE.length]
    };
  }

  function opacityAt(cell, now) {
    const age = now - cell.born;
    if (age <= HOLD_MS) return cell.brightness;
    return cell.brightness * (1 - smoothstep((age - HOLD_MS) / FADE_MS));
  }

  function render(now) {
    frame = 0;
    if (!context) return;
    context.clearRect(0, 0, width, height);
    if (!visible.size) return;
    context.save();
    context.beginPath();
    context.rect(0, 0, Math.max(0, panelLeft), height);
    context.rect(panelRight, 0, Math.max(0, width - panelRight), height);
    context.clip();
    context.font = '600 10.5px ui-monospace, Consolas, "Liberation Mono", monospace';
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.shadowBlur = 1.3;

    for (const [key, cell] of visible) {
      if (now - cell.born >= LIFETIME_MS) {
        visible.delete(key);
        continue;
      }
      const opacity = opacityAt(cell, now);
      context.fillStyle = `rgba(${cell.color}, ${opacity})`;
      context.shadowColor = `rgba(${cell.color}, ${opacity * 0.37})`;
      // Stay pinned during the short reveal hold, then drift just a couple
      // of pixels as the glyph fades. Its identity and grid origin never change.
      const drift = smoothstep((now - cell.born - HOLD_MS) / FADE_MS);
      context.fillText(cell.char, cell.x + cell.driftX * drift, cell.y + cell.driftY * drift);
    }
    context.restore();
    if (visible.size) frame = requestAnimationFrame(render);
  }

  function reveal(x0, y0, x1, y1, side, now, strength) {
    // A continuous, softly feathered brush sweeps along the pointer path.
    // Faster sweeps widen the brush, and each grid cell is evaluated just once.
    const radius = 11 + 10 * strength;
    const minCol = Math.max(0, Math.floor((Math.min(x0, x1) - radius) / GRID_X));
    const maxCol = Math.min(Math.floor(width / GRID_X), Math.ceil((Math.max(x0, x1) + radius) / GRID_X));
    const minRow = Math.max(0, Math.floor((Math.min(y0, y1) - radius) / GRID_Y));
    const maxRow = Math.min(Math.floor(height / GRID_Y), Math.ceil((Math.max(y0, y1) + radius) / GRID_Y));
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len2 = dx * dx + dy * dy;

    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const gx = col * GRID_X + GRID_X / 2;
        const gy = row * GRID_Y + GRID_Y / 2;
        if ((side < 0 && gx >= panelLeft) || (side > 0 && gx <= panelRight)) continue;
        if (gx > width || gy > height) continue;

        const t = len2 ? Math.max(0, Math.min(1, ((gx - x0) * dx + (gy - y0) * dy) / len2)) : 0;
        const distance = Math.hypot(gx - (x0 + dx * t), gy - (y0 + dy * t));
        if (distance >= radius) continue;
        const symbol = symbolAt(col, row);
        if (!symbol) continue;

        const feather = 1 - smoothstep(distance / radius);
        const brightness = (0.63 + 0.29 * strength) * feather;
        if (brightness < 0.012) continue;
        const key = col + "," + row;
        const old = visible.get(key);
        const existing = old ? opacityAt(old, now) : 0;
        visible.delete(key);
        const driftSeed = hashAt(col, row, 181);
        const driftX = ((driftSeed & 255) / 255 - 0.5) * 2.4;
        const driftY = -1.2 - ((driftSeed >>> 8) & 255) / 255 * 1.2;
        visible.set(key, { ...symbol, x: gx, y: gy, born: now, driftX, driftY, brightness: Math.max(brightness, existing) });
      }
    }
    while (visible.size > MAX_CELLS) visible.delete(visible.keys().next().value);
  }

  function move(event) {
    if (!canvas || !enabled.matches || event.pointerType !== "mouse") return;
    const { clientX: x, clientY: y } = event;
    const side = x < panelLeft ? -1 : x > panelRight ? 1 : 0;
    if (!side || y < 0 || y > height || x < 0 || x > width) {
      previous = null;
      return;
    }
    const now = performance.now();
    const point = { x, y, now, side };
    if (!previous || previous.side !== side || now - previous.now > 100) {
      previous = point;
      return;
    }
    const dx = x - previous.x;
    const dy = y - previous.y;
    const distance = Math.hypot(dx, dy);
    const speed = distance / Math.max(1, now - previous.now);
    if (speed >= MIN_SPEED && distance > 0) {
      const len = Math.min(distance, 110);
      const nx = dx / distance;
      const ny = dy / distance;
      const target = Math.min(1, (speed - MIN_SPEED) / 1.6);
      const strength = (previous.strength ?? target) * 0.58 + target * 0.42;
      point.strength = strength;
      reveal(x - nx * len, y - ny * len, x, y, side, now, strength);
      if (visible.size && !frame) frame = requestAnimationFrame(render);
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
