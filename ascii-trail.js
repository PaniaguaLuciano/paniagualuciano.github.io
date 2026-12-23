(() => {
  "use strict";

  const panel = document.querySelector(".container");
  if (!panel || !window.matchMedia || !window.requestAnimationFrame) return;
  const enabled = window.matchMedia(
    "(hover: hover) and (pointer: fine) and (min-width: 945px) and (prefers-reduced-motion: no-preference)"
  );

  // A hidden, fixed ASCII circuit diagram. The pointer acts as a small
  // revealing brush: characters never travel, rotate or change identities.
  const TILE = [
    "o-----+      +-----o    ",
    "      |  01  |          ",
    "  10  +--[R]-+---o      ",
    "  01       ..      |    ",
    "     o----+   +--[C]+   ",
    "          |   |         ",
    "  +-------+---+----o    ",
    "  |   1010       .      ",
    "  o       +------+      ",
    "       01 |      |  1   ",
    "     o----+      o  0   ",
    "  .         01     .    ",
    "o--[R]---+   +-----o    ",
    "         |   |          ",
    "   +-----+---+--[C]--o  ",
    "   |             10     ",
    "   o    0101            ",
    "         .    .      :  "
  ];
  const TILE_W = 24;
  const GRID_X = 10;
  const GRID_Y = 15;
  const FADE_MS = 640;
  const MIN_SPEED = 0.32;
  const MAX_CELLS = 350;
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

  function symbolAt(col, row) {
    const char = TILE[row % TILE.length][col % TILE_W] || " ";
    if (char !== " ") return char;
    // Stable, sparse data bits in the gaps; no random flicker on revisit.
    const hash = (Math.imul(col + 31, 73856093) ^ Math.imul(row + 17, 19349663)) >>> 0;
    if (hash % 9 === 0) return "1";
    if (hash % 9 === 1) return "0";
    if (hash % 9 === 2) return ".";
    return " ";
  }

  function opacityAt(cell, now) {
    const age = Math.max(0, Math.min(1, (now - cell.born) / FADE_MS));
    return cell.brightness * Math.pow(1 - age, 1.65);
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
    context.font = '600 14px ui-monospace, Consolas, "Liberation Mono", monospace';
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.shadowBlur = 3;

    for (const [key, cell] of visible) {
      if (now - cell.born >= FADE_MS) {
        visible.delete(key);
        continue;
      }
      const opacity = opacityAt(cell, now);
      context.fillStyle = `rgba(228, 247, 255, ${opacity})`;
      context.shadowColor = `rgba(151, 215, 255, ${opacity * 0.48})`;
      context.fillText(cell.char, cell.x, cell.y);
    }
    context.restore();
    if (visible.size) frame = requestAnimationFrame(render);
  }

  function reveal(x, y, side, now, strength) {
    const radius = 33 + 10 * strength;
    const minCol = Math.max(0, Math.floor((x - radius) / GRID_X));
    const maxCol = Math.min(Math.floor(width / GRID_X), Math.ceil((x + radius) / GRID_X));
    const minRow = Math.max(0, Math.floor((y - radius) / GRID_Y));
    const maxRow = Math.min(Math.floor(height / GRID_Y), Math.ceil((y + radius) / GRID_Y));

    for (let row = minRow; row <= maxRow; row++) {
      for (let col = minCol; col <= maxCol; col++) {
        const gx = col * GRID_X + GRID_X / 2;
        const gy = row * GRID_Y + GRID_Y / 2;
        if ((side < 0 && gx >= panelLeft) || (side > 0 && gx <= panelRight)) continue;
        const distance = Math.hypot(gx - x, gy - y);
        if (distance >= radius || gx > width || gy > height) continue;
        const char = symbolAt(col, row);
        if (char === " ") continue;

        // A soft brush edge illuminates the fixed character field.
        const feather = Math.pow(1 - distance / radius, 0.7);
        const brightness = (0.52 + 0.4 * strength) * feather;
        const key = col + "," + row;
        const old = visible.get(key);
        const existing = old ? opacityAt(old, now) : 0;
        visible.delete(key);
        visible.set(key, { char, x: gx, y: gy, born: now, brightness: Math.max(brightness, existing) });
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
      const strength = Math.min(1, (speed - MIN_SPEED) / 1.6);
      const samples = Math.max(1, Math.ceil(len / 8));
      for (let i = 0; i <= samples; i++) {
        const remaining = len * (1 - i / samples);
        reveal(x - nx * remaining, y - ny * remaining, side, now, strength);
      }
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
