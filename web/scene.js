// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
const finite = (v, fallback = 0) => Number.isFinite(v) ? v : fallback;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const axis = v => clamp(finite(v), -1, 1);
const wrap = (v, n) => ((v % n) + n) % n;

function parallax(scene) {
  const p = scene?.parallax;
  return {
    background: finite(p?.background, 1),
    character: finite(p?.character, 0.32),
    maxShift: Math.max(0, finite(p?.maxShift, 36)),
  };
}

export function computeSceneFrame([w, h], [W, H], scene, {scale = 100, x = 0, y = 0} = {}) {
  const {background, character, maxShift} = parallax(scene);
  const maxAbsShift = Math.max(Math.abs(background), Math.abs(character)) * maxShift;
  W = Math.max(1, finite(W));
  H = Math.max(1, finite(H));
  const cover = Math.max(W / Math.max(1, w - 2 * maxAbsShift), H / Math.max(1, h - 2 * maxAbsShift));
  const viewScale = cover * (clamp(finite(scale, 100), 100, 200) / 100);
  function center(size, viewport, focus, pan) {
    const visible = viewport / viewScale;
    const edge = visible / 2 + maxAbsShift;
    return edge >= size / 2 ? size / 2 : clamp(size * focus - visible * finite(pan) / 100, edge, size - edge);
  }
  return {
    viewScale, maxAbsShift,
    centerX: center(w, W, finite(scene?.focus?.[0], 0.5), x),
    centerY: center(h, H, finite(scene?.focus?.[1], 0.45), y),
  };
}

export class SceneController {
  constructor([w, h], scene, {calm = false} = {}) {
    this.w = w;
    this.h = h;
    this.parallax = parallax(scene);
    this.inputs = {pointer: [0, 0], gyro: [0, 0]};
    this.x = this.y = this.time = 0;
    this.driftEnabled = this.parallax.maxShift > 0 && !!(this.parallax.background || this.parallax.character);
    this.setCalm(calm);

    let seed = 7919;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const count = scene?.particles ? clamp(Math.floor(finite(scene.particles.count, 34)), 0, 4096) : 0;
    this.layers = {back: [], front: []};
    for (let i = 0; i < count; i++) {
      const front = i % 4 === 3;
      this.layers[front ? 'front' : 'back'].push({
        x: random() * w, y: random() * h, phase: random() * 2 * Math.PI,
        radius: (front ? 6 : 2) + random() * (front ? 10 : 5),
        alpha: (front ? 0.22 : 0.42) * (0.5 + random() / 2),
        speed: 3 + random() * 8, factor: (front ? 0.1 : 0.55) + random() * 0.25,
      });
    }
    this.data = {
      back: new Float32Array(this.layers.back.length * 4),
      front: new Float32Array(this.layers.front.length * 4),
    };
  }

  setCalm(calm) {
    this.calm = Boolean(calm);
    this._target();
  }

  setInput(source, x, y) {
    if (source !== 'pointer' && source !== 'gyro') return;
    this.inputs[source] = x == null ? [0, 0] : [axis(x), axis(y)];
    this._target();
  }

  _target() {
    const {pointer, gyro} = this.inputs;
    const drift = this.calm || !this.driftEnabled ? 0 : 0.18;
    this.targetX = axis(pointer[0] + gyro[0] + drift * Math.sin(this.time * 0.14));
    this.targetY = axis(pointer[1] + gyro[1] + drift * Math.sin(this.time * 0.097));
  }

  get active() {
    // Full frame rate while parallax is actively moving; slow idle drift and motes run cleanly at the idle cadence.
    return Math.hypot(this.targetX - this.x, this.targetY - this.y) > 0.002;
  }

  step(dt) {
    dt = Math.max(0, finite(dt));
    const elapsed = dt * (this.calm ? 0.15 : 1);
    this.time += elapsed;
    this._target();
    const blend = -Math.expm1(-8 * dt);
    this.x += (this.targetX - this.x) * blend;
    this.y += (this.targetY - this.y) * blend;
    for (const layer of [this.layers.back, this.layers.front]) {
      for (const p of layer) {
        p.phase = wrap(p.phase + elapsed * 0.7, Math.PI * 2);
        p.x = wrap(p.x + elapsed * (2 + Math.sin(p.phase)), this.w);
        p.y = wrap(p.y - elapsed * p.speed, this.h);
      }
    }
  }

  offsets(frame) {
    const {background, character, maxShift} = this.parallax;
    const distance = maxShift * (this.calm ? 0.5 : 1);
    const shift = (v, gain, size) => {
      const limit = Math.min(frame.maxAbsShift, (size - 1) / 2);
      return clamp(v * gain * distance, -limit, limit);
    };
    return {
      bgX: shift(this.x, background, this.w), bgY: shift(this.y, background, this.h),
      charX: shift(this.x, character, this.w), charY: shift(this.y, character, this.h),
    };
  }

  particleData(frame, layerName) {
    const out = this.data[layerName];
    const {bgX, bgY} = this.offsets(frame);
    let i = 0;
    for (const p of this.layers[layerName]) {
      out[i++] = wrap(p.x - bgX * p.factor, this.w);
      out[i++] = wrap(p.y - bgY * p.factor, this.h);
      out[i++] = p.radius * 2;
      out[i++] = p.alpha * (0.75 + 0.25 * Math.sin(p.phase));
    }
    return out;
  }
}
