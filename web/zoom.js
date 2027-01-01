// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// Pure zoom and pan helpers (no DOM), inspired by Luna's paint-tools.js.
export const MAX_ZOOM = 8;
export const ZOOM_STEPS = Object.freeze([1, 1.5, 2, 3, 4, 6, 8]);

// Zoom is a CSS transform `translate(x, y) scale(scale)` with origin 0 0 on a box of width × height.
// Pan stays clamped so the zoomed picture always covers the box.
export function clampZoom({scale = 1, x = 0, y = 0} = {}, width = 0, height = 0) {
  const s = Math.max(1, Math.min(MAX_ZOOM, Number(scale) || 1));
  const minX = width - width * s;
  const minY = height - height * s;
  return {
    scale: s,
    x: Math.max(minX, Math.min(0, Number(x) || 0)),
    y: Math.max(minY, Math.min(0, Number(y) || 0)),
  };
}

export function zoomAtPoint(current, nextScale, focal, width, height) {
  const scale = Math.max(1, Math.min(MAX_ZOOM, Number(nextScale) || 1));
  const startScale = Math.max(1, Number(current?.scale) || 1);
  const startX = Number(current?.x) || 0;
  const startY = Number(current?.y) || 0;
  const fx = Number.isFinite(focal?.x) ? focal.x : width / 2;
  const fy = Number.isFinite(focal?.y) ? focal.y : height / 2;
  const cx = (fx - startX) / startScale;
  const cy = (fy - startY) / startScale;
  return clampZoom({scale, x: fx - cx * scale, y: fy - cy * scale}, width, height);
}

export function nextZoomStep(currentScale, direction = 1) {
  const scale = Number(currentScale) || 1;
  if (direction >= 0) return ZOOM_STEPS.find(step => step > scale + 0.05) || MAX_ZOOM;
  for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) {
    if (ZOOM_STEPS[i] < scale - 0.05) return ZOOM_STEPS[i];
  }
  return 1;
}

export function panZoom(current, dx, dy, width, height) {
  return clampZoom({
    scale: Number(current?.scale) || 1,
    x: (Number(current?.x) || 0) + (Number(dx) || 0),
    y: (Number(current?.y) || 0) + (Number(dy) || 0),
  }, width, height);
}

export function pinchZoom(start, startTouches, touches, width, height) {
  const [a0, b0] = startTouches;
  const [a1, b1] = touches;
  const dist0 = Math.max(1, Math.hypot(a0.x - b0.x, a0.y - b0.y));
  const dist1 = Math.hypot(a1.x - b1.x, a1.y - b1.y);
  const scale = Math.max(1, Math.min(MAX_ZOOM, start.scale * (dist1 / dist0)));
  const mid0 = {x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2};
  const mid1 = {x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2};
  const cx = (mid0.x - start.x) / start.scale;
  const cy = (mid0.y - start.y) / start.scale;
  return clampZoom({scale, x: mid1.x - cx * scale, y: mid1.y - cy * scale}, width, height);
}

export function zoomTransform({scale = 1, x = 0, y = 0} = {}) {
  return scale === 1 && x === 0 && y === 0 ? '' : `translate(${x}px, ${y}px) scale(${scale})`;
}
