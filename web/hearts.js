// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// Floating heart feedback spawned at touch points (tap, pet, cheek pinch, press bounce, shake).
const SVG_NS = 'http://www.w3.org/2000/svg';
const HEART_PATH = 'M12 21s-7.5-4.9-10-9.3C.4 8.6 2.3 5 5.7 5c2 0 3.4 1.1 4.3 2.4h4C15 6.1 16.4 5 18.3 5c3.4 0 5.3 3.6 3.7 6.7C19.5 16.1 12 21 12 21Z';
const SMALL_COLORS = ['#c9b3ec', '#f5b8d0', '#a8e6f5', '#ffffff'];
const BIG_COLORS = ['#f5b8d0', '#c9b3ec', '#f5b8d0', '#ffffff', '#7fd4e8'];

export function createHearts(container, {calm = false} = {}) {
  const layer = document.createElement('div');
  layer.className = 'tap-hearts';
  layer.setAttribute('aria-hidden', 'true');
  container?.appendChild(layer);

  function spawn(xPct, yPct, count = 3, big = false) {
    if (!layer || !Number.isFinite(xPct) || !Number.isFinite(yPct)) return;
    const n = calm ? Math.min(2, count) : count;
    const colors = big ? BIG_COLORS : SMALL_COLORS;
    while (layer.childElementCount + n > 24 && layer.firstElementChild) {
      layer.firstElementChild.remove();
    }
    for (let i = 0; i < n; i++) {
      const span = document.createElement('span');
      span.className = 'tap-heart';
      const x = Math.max(4, Math.min(96, xPct + (Math.random() - 0.5) * (big ? 16 : 9)));
      const y = Math.max(6, Math.min(94, yPct + (Math.random() - 0.5) * (big ? 9 : 5)));
      const size = Math.round((big ? 24 : 16) + Math.random() * (big ? 22 : 16));
      const drift = Math.round((Math.random() - 0.5) * 44);
      const rot = Math.round((Math.random() - 0.5) * 36);
      const duration = (calm ? 0.75 : 1.15 + Math.random() * 0.7).toFixed(2);
      span.style.left = x.toFixed(2) + '%';
      span.style.top = y.toFixed(2) + '%';
      span.style.width = size + 'px';
      span.style.height = size + 'px';
      span.style.color = colors[Math.floor(Math.random() * colors.length)];
      span.style.setProperty('--drift', drift + 'px');
      span.style.setProperty('--rot', rot + 'deg');
      span.style.animationDuration = duration + 's';

      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'currentColor');
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', HEART_PATH);
      path.setAttribute('transform', 'scale(0.92) translate(1 0)');
      svg.appendChild(path);
      span.appendChild(svg);
      layer.appendChild(span);
      setTimeout(() => span.remove(), Math.ceil(Number(duration) * 1000) + 120);
    }
  }

  return {
    spawn,
    destroy() { layer.remove(); },
  };
}
