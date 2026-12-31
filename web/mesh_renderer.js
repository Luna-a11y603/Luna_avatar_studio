// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
import {deformPortrait} from "./portrait.js";
import {stretch} from "./tuning.js";
/**
 * WebGL2 mesh renderer for a single-picture avatar
 * Supports:
 *  - Per-layer subdivided triangle meshes (smooth hair bending, breathing warp, pseudo-3D head turn)
 *  - Stencil-clipped iris tracking inside eye_mask
 *  - Smooth eye blinking, expressions, and TTS single-pose vowel lip-sync
 *  - 2nd-order spring physics for front hair, side locks, and flowing back hair
 *  - Exploded Layer View (パーツ分解プレビュー)
 */

const VERT_SRC = `#version 300 es
precision highp float;

in vec2 a_pos;
in vec2 a_uv;
in float a_baseX;

uniform vec2 u_canvasSize;
uniform vec2 u_viewCenter;
uniform float u_viewScale;

out vec2 v_uv;
out float v_baseX;

void main() {
  vec2 p = (a_pos - u_viewCenter) * u_viewScale;
  vec2 ndc = vec2(
    (p.x / (u_canvasSize.x * 0.5)),
    -(p.y / (u_canvasSize.y * 0.5))
  );
  gl_Position = vec4(ndc, 0.0, 1.0);
  v_uv = a_uv;
  v_baseX = a_baseX;
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 v_uv;
in float v_baseX;

uniform sampler2D u_tex;
uniform float u_opacity;
uniform float u_alphaCutoff;
uniform vec2 u_xClip;

out vec4 outColor;

void main() {
  if (v_baseX < u_xClip.x || v_baseX > u_xClip.y) discard;
  vec4 c = texture(u_tex, v_uv);
  float a = c.a * u_opacity;
  if (a <= u_alphaCutoff) discard;
  outColor = c * u_opacity;
}
`;

function compileShader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(s) || "Shader compile failed");
  }
  return s;
}

function createProgram(gl, vsSrc, fsSrc) {
  const prog = gl.createProgram();
  gl.attachShader(prog, compileShader(gl, gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(prog, compileShader(gl, gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(prog) || "Program link failed");
  }
  return prog;
}

class Spring1D {
  constructor(stiffness = 140, damping = 14) {
    this.pos = 0;
    this.vel = 0;
    this.stiffness = stiffness;
    this.damping = damping;
  }
  step(target, impulse, dt) {
    const clampedDt = Math.min(dt, 0.04);
    const force = (target - this.pos) * this.stiffness - this.vel * this.damping + impulse;
    this.vel += force * clampedDt;
    this.pos += this.vel * clampedDt;
    return this.pos;
  }
}

// Where a mouth picture draws its lips, as fractions of the picture: [left, top, right, bottom].
// Some pictures paint a patch of skin around the lips; colours close to the edge of the patch are skin.
function inkBox(layer) {
  if (layer.ink) return layer.ink;
  const img = layer.source, w = img.width, h = img.height;
  layer.ink = [0, 0, 1, 1];
  try {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, w, h).data, solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && d[4 * (y * w + x) + 3] > 128;
    let sr = 0, sg = 0, sb = 0, edge = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!solid(x, y) || (solid(x - 1, y) && solid(x + 1, y) && solid(x, y - 1) && solid(x, y + 1))) continue;
      const i = 4 * (y * w + x);
      sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; edge++;
    }
    const box = (test) => {
      let x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (solid(x, y) && test(4 * (y * w + x))) {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      return x1 < 0 ? null : [x0 / w, y0 / h, (x1 + 1) / w, (y1 + 1) / h];
    };
    const all = box(() => true), [r, gr, b] = [sr / edge, sg / edge, sb / edge];
    const ink = edge ? box((i) => Math.hypot(d[i] - r, d[i + 1] - gr, d[i + 2] - b) > 40) : null;
    // A picture whose own outline is the lips gives a box almost as large as the whole; keep the whole then.
    layer.ink = ink && all && (ink[2] - ink[0]) < 0.85 * (all[2] - all[0]) ? ink : all ?? layer.ink;
  } catch {
    // A picture the page may not read keeps its whole box.
  }
  return layer.ink;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export class AvatarMeshRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      stencil: true,
      preserveDrawingBuffer: true,
    });
    if (!this.gl) {
      throw new Error("WebGL2 is required for Luna Avatar Studio");
    }

    const gl = this.gl;
    this.program = createProgram(gl, VERT_SRC, FRAG_SRC);
    this.locPos = gl.getAttribLocation(this.program, "a_pos");
    this.locUv = gl.getAttribLocation(this.program, "a_uv");
    this.locBaseX = gl.getAttribLocation(this.program, "a_baseX");
    this.uCanvasSize = gl.getUniformLocation(this.program, "u_canvasSize");
    this.uViewCenter = gl.getUniformLocation(this.program, "u_viewCenter");
    this.uViewScale = gl.getUniformLocation(this.program, "u_viewScale");
    this.uTex = gl.getUniformLocation(this.program, "u_tex");
    this.uOpacity = gl.getUniformLocation(this.program, "u_opacity");
    this.uAlphaCutoff = gl.getUniformLocation(this.program, "u_alphaCutoff");
    this.uXClip = gl.getUniformLocation(this.program, "u_xClip");

    this.rig = null;
    this.layers = new Map();
    this.layerList = [];

    // Camera / viewport
    this.zoom = 1.0;
    this.panX = 0;
    this.panY = 0;
    this.bgMode = "studio"; // studio | transparent | green | blue | checker

    // Live animation parameters (independent Left/Right eye states prevent double-eye overlap!)
    this.mouthMeetOpen = 0.3; // until this openness a mouth keeps the width of the mouth at rest; 0 turns it off
    this.mouthFadeSec = 0.07; // how long one mouth picture takes to replace another; 0 switches at once
    this.mouthFitOn = true; // false keeps every mouth at the size it was drawn
    this.params = {
      headX: 0,       // -1..1 (yaw)
      headY: 0,       // -1..1 (pitch)
      headZ: 0,       // -1..1 (roll)
      eyeX: 0,        // -1..1
      eyeY: 0,        // -1..1
      blinkL: 0,      // 0..1 (viewer's left eye)
      blinkR: 0,      // 0..1 (viewer's right eye)
      happyL: 0,      // 0..1 (viewer's left eye happy ^)
      happyR: 0,      // 0..1 (viewer's right eye happy ^)
      mouthSmile: 0,  // 0..1 happy smile mouth
      mouthOpen: 0,   // 0..1
      mouthRound: 0,  // 0..1 (0 = A/E wide, 1 = O/U rounded)
      breath: 0,      // 0..1
      blush: 0,       // 0..1 extra blush
      surprised: 0,   // 0..1 wide eyes
      sleepy: 0,      // 0..1 half-lidded eyes
      explode: 0,     // 0..1 exploded part view
      physicsScale: 1.0,
      breathScale: 1.0,
    };

    // Springs for hair & body secondary motion
    this.springs = {
      frontHairX: new Spring1D(130, 12),
      sideHairL: new Spring1D(95, 9),
      sideHairR: new Spring1D(95, 9),
      backHairL: new Spring1D(65, 7.5),
      backHairR: new Spring1D(65, 7.5),
      chestBounce: new Spring1D(120, 10),
    };
    this.prevHeadX = 0;
    this.prevHeadY = 0;
    this.prevHeadZ = 0;
    this.time = 0;
  }

  async loadRig(rigUrl) {
    const folder = rigUrl.slice(0,rigUrl.lastIndexOf("/"));
    const res = await fetch(`${rigUrl}?t=${Date.now()}`);
    if (!res.ok) throw new Error(`Failed to load ${rigUrl}: HTTP ${res.status}`);
    return this.setRig(await res.json(), (file) => this._loadImage(`${folder}/parts/${file}?t=${Date.now()}`));
  }

  /** Show a rig whose pictures come from loadImage(file), wherever they are kept. */
  async setRig(rig, loadImage) {
    this.rig = rig;
    this.fit = null;

    // Clean previous textures
    const gl = this.gl;
    for (const layer of this.layers.values()) {
      if (layer.texture) gl.deleteTexture(layer.texture);
      if (layer.vao) gl.deleteVertexArray(layer.vao);
      if (layer.posBuf) gl.deleteBuffer(layer.posBuf);
      if (layer.uvBuf) gl.deleteBuffer(layer.uvBuf);
      if (layer.baseXBuf) gl.deleteBuffer(layer.baseXBuf);
      if (layer.idxBuf) gl.deleteBuffer(layer.idxBuf);
    }
    this.layers.clear();
    this.layerList = [];

    // Load all part images in parallel
    const entries = await Promise.all(
      this.rig.layers.map(async (cfg) => {
        const img = await loadImage(cfg.file);
        return { cfg, img };
      })
    );

    for (const { cfg, img } of entries) {
      const layerObj = this._buildLayerMesh(cfg, img);
      this.layers.set(cfg.id, layerObj);
      this.layerList.push(layerObj);
    }

    this.gazeRoom = this._measureGaze();
    this.layerList.sort((a, b) => a.cfg.z - b.cfg.z);
    return this.rig;
  }

  // How far both irises can slide left and right before an eye corner cuts into them.
  _measureGaze() {
    const span = (id, y, half) => {
      const { cfg, source } = this.layers.get(id);
      const c = document.createElement("canvas");
      c.width = source.width; c.height = source.height;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(source, 0, 0);
      const row = clamp(Math.round(y - cfg.bbox[1]), 0, c.height - 1);
      const data = ctx.getImageData(0, row, c.width, 1).data;
      const split = (this.rig.pivots.eyeLeft[0] + this.rig.pivots.eyeRight[0]) / 2;
      const hit = [];
      for (let i = 0; i < c.width; i++) {
        const x = i + cfg.bbox[0];
        if (data[4 * i + 3] > 128 && (half ? x > split : x < split)) hit.push(x);
      }
      return hit.length ? [hit[0], hit.at(-1)] : null;
    };
    const room = [Infinity, Infinity];
    ["iris_left", "iris_right"].forEach((id, half) => {
      const cfg = this.layers.get(id)?.cfg;
      if (!cfg || !this.layers.has("eye_mask")) return;
      const y = cfg.bbox[1] + cfg.bbox[3] / 2;
      const iris = span(id, y, half), eye = span("eye_mask", y, half);
      if (!iris || !eye) return;
      const spare = (iris[1] - iris[0]) * 0.1;
      room[0] = Math.min(room[0], Math.max(0, iris[0] - eye[0]) + spare);
      room[1] = Math.min(room[1], Math.max(0, eye[1] - iris[1]) + spare);
    });
    return room;
  }

  gazeX(dx) {
    const limit = this.gazeRoom?.[dx < 0 ? 0 : 1] ?? Infinity;
    // Ease into the limit instead of stopping dead.
    return limit === Infinity ? dx : limit * Math.tanh(dx / limit);
  }

  _loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Failed to load part image: ${src}`));
      img.src = src;
    });
  }

  _buildLayerMesh(cfg, img) {
    const gl = this.gl;
    const cell = Math.max(...this.rig.canvasSize)/72;
    const cols = Math.max(cfg.meshCols || 14, Math.ceil(cfg.bbox[2]/cell));
    const rows = Math.max(cfg.meshRows || 18, Math.ceil(cfg.bbox[3]/cell));

    const x0 = cfg.bbox[0];
    const y0 = cfg.bbox[1];
    const w = cfg.bbox[2];
    const h = cfg.bbox[3];

    const vertCount = (cols + 1) * (rows + 1);
    const basePos = new Float32Array(vertCount * 2);
    const deformedPos = new Float32Array(vertCount * 2);
    const uvs = new Float32Array(vertCount * 2);
    const baseXArr = new Float32Array(vertCount);

    let vi = 0;
    for (let r = 0; r <= rows; r++) {
      const v = r / rows;
      for (let c = 0; c <= cols; c++) {
        const u = c / cols;
        const bx = x0 + u * w;
        const by = y0 + v * h;
        basePos[vi * 2] = bx;
        basePos[vi * 2 + 1] = by;
        uvs[vi * 2] = u;
        uvs[vi * 2 + 1] = v;
        baseXArr[vi] = bx;
        vi++;
      }
    }
    deformedPos.set(basePos);

    const indices = new Uint16Array(cols * rows * 6);
    let ii = 0;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i0 = r * (cols + 1) + c;
        const i1 = i0 + 1;
        const i2 = i0 + (cols + 1);
        const i3 = i2 + 1;
        indices[ii++] = i0;
        indices[ii++] = i2;
        indices[ii++] = i1;
        indices[ii++] = i1;
        indices[ii++] = i2;
        indices[ii++] = i3;
      }
    }

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const posBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferData(gl.ARRAY_BUFFER, deformedPos, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(this.locPos);
    gl.vertexAttribPointer(this.locPos, 2, gl.FLOAT, false, 0, 0);

    const uvBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
    gl.bufferData(gl.ARRAY_BUFFER, uvs, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(this.locUv);
    gl.vertexAttribPointer(this.locUv, 2, gl.FLOAT, false, 0, 0);

    const baseXBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, baseXBuf);
    gl.bufferData(gl.ARRAY_BUFFER, baseXArr, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(this.locBaseX);
    gl.vertexAttribPointer(this.locBaseX, 1, gl.FLOAT, false, 0, 0);

    const idxBuf = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    gl.bindVertexArray(null);

    return {
      cfg: {
        visible: true,
        offsetX: 0,
        offsetY: 0,
        ...cfg,
      },
      source: img,
      texture: tex,
      vao,
      posBuf,
      uvBuf,
      baseXBuf,
      idxBuf,
      basePos,
      deformedPos,
      cols,
      rows,
      vertCount,
      indices,
      indexCount: indices.length,
    };
  }

  /** Show the face large, keep the head on screen and let the feet run off the bottom. Percentages move it. */
  framePortrait({ scale: percent = 100, x = 0, y = 0 } = {}) {
    const [w, h] = this.rig.canvasSize, W = this.canvas.width, H = this.canvas.height;
    const contain = Math.min(W / w, H / h), cover = Math.max(W / w, H / h);
    const scale = Math.min(cover * 0.92, contain * 1.35) * percent / 100;
    const top = Math.max(H - h * scale, H * 0.03), head = (this.rig.pivots.head[0] + w / 2) / 2;
    this.zoom = scale / Math.min(W * 0.94 / w, H * 0.96 / h);
    this.panX = (w / 2 - head) * scale + W * x / 100;
    this.panY = top + h * scale / 2 - H / 2 + H * y / 100;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.gl.viewport(0, 0, w, h);
  }

  stepPhysics(dt) {
    this.time += dt;
    const p = this.params;
    const safeDt = Math.max(0.001, Math.min(dt, 0.05));

    const vHeadX = (p.headX - this.prevHeadX) / safeDt;
    const vHeadY = (p.headY - this.prevHeadY) / safeDt;
    const vHeadZ = (p.headZ - this.prevHeadZ) / safeDt;
    this.prevHeadX = p.headX;
    this.prevHeadY = p.headY;
    this.prevHeadZ = p.headZ;

    const breeze = Math.sin(this.time * 1.35) * 0.35 + Math.sin(this.time * 2.7 + 0.8) * 0.15;
    const phys = p.physicsScale;

    this.springs.frontHairX.step(
      (p.headZ * 0.65 - p.headX * 0.25 + breeze * 0.16) * phys,
      (-vHeadX * 0.14 - vHeadZ * 0.18) * phys,
      safeDt
    );
    this.springs.sideHairL.step(
      (p.headZ * 1.05 - p.headX * 0.35 + breeze * 0.28) * phys,
      (-vHeadX * 0.24 - vHeadZ * 0.32) * phys,
      safeDt
    );
    this.springs.sideHairR.step(
      (p.headZ * 1.05 - p.headX * 0.35 + breeze * 0.24 + 0.08 * Math.cos(this.time * 1.7)) * phys,
      (-vHeadX * 0.22 - vHeadZ * 0.30) * phys,
      safeDt
    );
    this.springs.backHairL.step(
      (p.headZ * 0.9 - p.headX * 0.45 + breeze * 0.42) * phys,
      (-vHeadX * 0.35 - vHeadZ * 0.28) * phys,
      safeDt
    );
    this.springs.backHairR.step(
      (p.headZ * 0.9 - p.headX * 0.45 + breeze * 0.38 - 0.1 * Math.cos(this.time * 1.5)) * phys,
      (-vHeadX * 0.35 - vHeadZ * 0.28) * phys,
      safeDt
    );
    this.springs.chestBounce.step(
      (p.breath * p.breathScale) * 1.0,
      (-vHeadY * 0.08) * phys,
      safeDt
    );
  }

  _deformLayer(layer) {
    if (this.fluid?.editing) {
      layer.deformedPos.set(layer.basePos);
    } else {
      deformPortrait(this, layer);
      this.fluid?.apply(layer);
      if (layer.cfg.id === "mouth_a" || layer.cfg.id === "mouth_o") this.meetRest(layer);
    }
    this.gl.bindBuffer(this.gl.ARRAY_BUFFER, layer.posBuf);
    this.gl.bufferSubData(this.gl.ARRAY_BUFFER, 0, layer.deformedPos);
  }

  // Whether an expression may be shown: drawn for this model, not hidden and not switched off.
  uses(id) {
    const layer=this.layers.get(id);
    return !!layer && layer.cfg.visible!==false && !this.tune?.off?.includes(id);
  }

  // Smiling eyes that are switched off leave the eyes as they are.
  happy(left) {
    return this.uses('eyes_happy') ? (left ? this.params.happyL : this.params.happyR) : 0;
  }

  // A barely open mouth takes the width and place of the mouth at rest, so that the two
  // pictures line up where one replaces the other; it grows into its own shape as it opens.
  meetRest(layer) {
    const t = clamp((this.params.mouthOpen - 0.06) / 0.94, 0, 1);
    const s = clamp(t / this.mouthMeetOpen, 0, 1), m = this.mouthMeetOpen > 0 ? 1 - s * s * (3 - 2 * s) : 0;
    const rest = this.layers.get(this.pickMouth("rest", this.smiling));
    if (m <= 0 || !rest) return;
    deformPortrait(this, rest);
    const a = (((this.rig.mouthAngle || 0) + (this.tune?.mouthTilt || 0)) * Math.PI) / 180, c = Math.cos(a), n = Math.sin(a);
    // Only the drawn lips count, not skin painted around them, so look where the mesh carries them.
    const span = (mesh) => {
      const [x0, y0, x1, y1] = inkBox(mesh), pos = mesh.deformedPos, cols = mesh.cols, rows = mesh.rows;
      const at = (fx, fy) => {
        const gx = Math.min(cols - 1e-6, fx * cols), gy = Math.min(rows - 1e-6, fy * rows);
        const i = Math.floor(gx), j = Math.floor(gy), tx = gx - i, ty = gy - j, k = (r, q) => 2 * (r * (cols + 1) + q);
        const mix = (o) => (pos[k(j, i) + o] * (1 - tx) + pos[k(j, i + 1) + o] * tx) * (1 - ty) + (pos[k(j + 1, i) + o] * (1 - tx) + pos[k(j + 1, i + 1) + o] * tx) * ty;
        return [mix(0), mix(1)];
      };
      let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
      for (const fx of [x0, (x0 + x1) / 2, x1]) for (const fy of [y0, (y0 + y1) / 2, y1]) {
        const [x, y] = at(fx, fy), u = x * c + y * n, v = y * c - x * n;
        u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
      }
      return { u: (u0 + u1) / 2, v: (v0 + v1) / 2, w: Math.max(1, u1 - u0) };
    };
    const own = span(layer), goal = span(rest), out = layer.deformedPos;
    const scale = 1 + m * (goal.w / own.w - 1), du = m * (goal.u - own.u), dv = m * (goal.v - own.v);
    for (let i = 0; i < out.length; i += 2) {
      const u = own.u + du + (out[i] * c + out[i + 1] * n - own.u) * scale, v = out[i + 1] * c - out[i] * n + dv;
      out[i] = u * c - v * n;
      out[i + 1] = u * n + v * c;
    }
  }

  // A new mouth picture fades in over the one it replaces, so that a switch never jumps.
  // Both stay fully drawn in the middle of the fade, so the face behind never shows through.
  fadeMouth(pose, dt) {
    if (pose !== this.mouthPose) {
      const back = pose === this.mouthFrom && this.mouthMix < 1;
      this.mouthMix = this.mouthPose === undefined ? 1 : back ? 1 - this.mouthMix : 0;
      this.mouthFrom = this.mouthPose;
      this.mouthPose = pose;
    }
    this.mouthMix = this.mouthFadeSec > 0 ? Math.min(1, this.mouthMix + (dt || 0) / this.mouthFadeSec) : 1;
  }

  mouthOpacity(id) {
    const k = this.mouthMix ?? 1;
    if (id === this.mouthPose) return Math.min(1, 2 * k);
    if (id && id === this.mouthFrom && k < 1) return Math.min(1, 2 * (1 - k));
    return 0;
  }

  // "O" falls back to "A"; anything else falls back to the mouth at rest.
  pickMouth(pose, smiling) {
    const rest=smiling&&this.uses('mouth_smile')?'mouth_smile':'mouth_closed';
    const order={mouth_o:['mouth_o','mouth_a'],mouth_a:['mouth_a']}[pose]??[];
    return order.find(id=>this.uses(id))??rest;
  }

  // A mouth drawn wide for its face looks too big wide open or smiling, so such faces open less.
  // The sliders' 100% is this fitted size. Mouths up to 0.18 of the eye gap keep their full size; from 0.29 they open 55% high and 85% wide,
  // and a smile is kept within 0.32 of the eye gap.
  mouthFit() {
    if (this.fit) return this.fit;
    const {eyeLeft:[lx,ly],eyeRight:[rx,ry]}=this.rig.pivots, gap=Math.hypot(rx-lx,ry-ly);
    const wide=(id)=>{ const l=this.layers.get(id); if(!l) return 0; const k=inkBox(l); return (k[2]-k[0])*l.cfg.bbox[2]; };
    const rest=wide('mouth_closed'), smile=wide('mouth_smile');
    if(!rest||!gap||!this.mouthFitOn) return this.fit={width:1,height:1,smile:1,share:rest/gap||0};
    const k=clamp((rest/gap-.18)/.11,0,1);
    return this.fit={width:1-.15*k,height:1-.45*k,smile:smile?1-k*(1-Math.min(1,.32*gap/smile)):1,share:rest/gap};
  }

  adjustFace(id,x,y,baseX) {
    const t=this.tune;
    if(!t) return [x,y];
    const {mouth,eyeLeft,eyeRight}=this.rig.pivots;
    if(id.startsWith('mouth_')){
      if(id==='mouth_a'||id==='mouth_o'){
        const f=this.mouthFit();
        [x,y]=stretch(x,y,...mouth,f.width*t.width/100,f.height*t.height/100,this.rig.mouthAngle,t.mouthTilt);
      }else if(id==='mouth_smile'){ const s=this.mouthFit().smile*t.smileSize/100; [x,y]=stretch(x,y,...mouth,s,s,0,t.mouthTilt); }
      x+=t.mouthX;y+=t.mouthY;
    }else if(id==='eyes_closed'||id==='eyes_happy'){
      const left=baseX<(eyeLeft[0]+eyeRight[0])/2;
      x+=left?t.leftX:t.rightX;
      y+=left?t.leftY:t.rightY;
    }
    return [x,y];
  }

  _drawMesh(layer, opacity, alphaCutoff = 0.002, xClipMin = -1e9, xClipMax = 1e9) {
    if (opacity <= 0.003 || !layer.cfg.visible) return;
    const gl = this.gl;
    gl.bindVertexArray(layer.vao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, layer.texture);
    gl.uniform1i(this.uTex, 0);
    gl.uniform1f(this.uOpacity, opacity);
    gl.uniform1f(this.uAlphaCutoff, alphaCutoff);
    gl.uniform2f(this.uXClip, xClipMin, xClipMax);
    gl.drawElements(gl.TRIANGLES, layer.indexCount, gl.UNSIGNED_SHORT, 0);
  }

  // Where a point of the original picture is on the page now, ignoring the pose.
  toPage(x, y) {
    const rect = this.canvas.getBoundingClientRect(), v = this.view, k = this.canvas.width / rect.width;
    return [
      rect.left + rect.width / 2 + ((x - v.x) * v.scale) / k,
      rect.top + rect.height / 2 + ((y - v.y) * v.scale) / k,
    ];
  }

  // The point of the original picture drawn at this place of the page, following the moving mesh.
  // Null over the background.
  pick(pageX, pageY) {
    if (!this.view) return null;
    const rect = this.canvas.getBoundingClientRect(), v = this.view, k = this.canvas.width / rect.width;
    const x = v.x + ((pageX - rect.left - rect.width / 2) * k) / v.scale;
    const y = v.y + ((pageY - rect.top - rect.height / 2) * k) / v.scale;
    for (const layer of [...this.layerList].reverse()) {
      // Parts of the face always lie on another layer, and hidden ones keep an old pose.
      if (!layer.cfg.visible || /^(eye|iris|mouth|blush)/.test(layer.cfg.id)) continue;
      const at = this._pointInMesh(layer, x, y);
      if (at && this._opaque(layer, at)) return at;
    }
    return null;
  }

  _pointInMesh(layer, x, y) {
    const { deformedPos: d, basePos: b, indices } = layer;
    for (let i = 0; i < indices.length; i += 3) {
      const [p, q, r] = [indices[i] * 2, indices[i + 1] * 2, indices[i + 2] * 2];
      const x1 = d[q] - d[p], y1 = d[q + 1] - d[p + 1], x2 = d[r] - d[p], y2 = d[r + 1] - d[p + 1];
      const area = x1 * y2 - x2 * y1;
      if (!area) continue;
      const s = ((x - d[p]) * y2 - (y - d[p + 1]) * x2) / area;
      const t = ((y - d[p + 1]) * x1 - (x - d[p]) * y1) / area;
      if (s < 0 || t < 0 || s + t > 1) continue;
      return [b[p] + s * (b[q] - b[p]) + t * (b[r] - b[p]), b[p + 1] + s * (b[q + 1] - b[p + 1]) + t * (b[r + 1] - b[p + 1])];
    }
    return null;
  }

  // A finger is wide, so gaps between strands of hair still count.
  _opaque(layer, [x, y]) {
    const size = 13, c = document.createElement("canvas");
    c.width = c.height = size;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    const [left, top, w, h] = layer.cfg.bbox, img = layer.source;
    const sx = img.width / w, sy = img.height / h;
    ctx.drawImage(img, (x - left) * sx - size / 2, (y - top) * sy - size / 2, size, size, 0, 0, size, size);
    return ctx.getImageData(0, 0, size, size).data.some((v, i) => i % 4 === 3 && v > 40);
  }

  // Draw a layer only where the mask layer is opaque.
  _drawInside(mask, layer, opacity, xMin = -1e9, xMax = 1e9) {
    const gl = this.gl;
    gl.enable(gl.STENCIL_TEST);
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.colorMask(false, false, false, false);
    gl.stencilFunc(gl.ALWAYS, 1, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    // Coverage keeps the edge smooth, which a plain stencil would cut in steps.
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    this._drawMesh(mask, 1.0, 0.1, xMin, xMax);
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.colorMask(true, true, true, true);
    gl.stencilFunc(gl.EQUAL, 1, 0xff);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    this._drawMesh(layer, opacity, 0.002, xMin, xMax);
    gl.disable(gl.STENCIL_TEST);
  }

  render(dt) {
    if (!this.rig) return;
    this.resize();
    this.stepPhysics(dt);
    this.fluid?.step(dt);
    this.fluid?.drawMask?.();

    const gl = this.gl;
    const [imgW, imgH] = this.rig.canvasSize;

    // Clear background according to bgMode
    if (this.bgMode === "green") {
      gl.clearColor(0.0, 1.0, 0.0, 1.0);
    } else if (this.bgMode === "blue") {
      gl.clearColor(0.0, 0.25, 1.0, 1.0);
    } else {
      gl.clearColor(0.0, 0.0, 0.0, 0.0);
    }
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);

    gl.useProgram(this.program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    // Fit full avatar comfortably in viewport
    const fitScale = Math.min(
      (this.canvas.width * 0.94) / imgW,
      (this.canvas.height * 0.96) / imgH
    );
    const viewScale = fitScale * this.zoom;
    const viewCenterX = imgW * 0.5 - this.panX / viewScale;
    const viewCenterY = imgH * 0.5 - this.panY / viewScale;
    this.view = { scale: viewScale, x: viewCenterX, y: viewCenterY };

    gl.uniform2f(this.uCanvasSize, this.canvas.width, this.canvas.height);
    gl.uniform2f(this.uViewCenter, viewCenterX, viewCenterY);
    gl.uniform1f(this.uViewScale, viewScale);

    // Per-eye MUTUALLY EXCLUSIVE eye state (ZERO double-eye ghosting when open, blinking, happy, or winking!)
    const p = this.params;
    const eyeSplitX = (this.rig.pivots.eyeLeft[0] + this.rig.pivots.eyeRight[0]) * 0.5; // ~790

    const hasHalf = this.layers.has("eyes_half");
    const stateForEye = (blinkV, happyV) => {
      if (happyV >= 0.55) return { mode: "happy", openOp: 0, closedOp: 0, happyOp: 1 };
      if (hasHalf && blinkV < 0.75 && Math.max(blinkV, p.sleepy * 0.45, happyV) >= 0.25) {
        return { mode: "half", openOp: 0, halfOp: 1, closedOp: 0, happyOp: 0 };
      }
      if (blinkV >= 0.60) return { mode: "closed", openOp: 0, closedOp: 1, happyOp: 0 };
      return { mode: "open", openOp: 1, closedOp: 0, happyOp: 0 };
    };
    const eyeL = stateForEye(p.blinkL, this.happy(true));
    const eyeR = stateForEye(p.blinkR, this.happy(false));

    // Each texture already includes a complete lip outline. Only deform
    // and draw one. Hysteresis prevents flickering at vowel boundaries.
    const wasTalking = this.mouthWish === "mouth_a" || this.mouthWish === "mouth_o";
    const talking = p.mouthOpen >= (wasTalking ? 0.06 : 0.09);
    const round = p.mouthRound >= (this.mouthWish === "mouth_o" ? 0.48 : 0.57);
    this.smiling = p.mouthSmile >= (this.smiling ? 0.42 : 0.55);
    this.mouthWish = talking ? (round ? "mouth_o" : "mouth_a")
                            : (this.smiling ? "mouth_smile" : "mouth_closed");
    this.fadeMouth(this.pickMouth(this.mouthWish, this.smiling), dt);

    // Update all visible deformed meshes
    for (const layer of this.layerList) {
      if (layer.cfg.visible && (!layer.cfg.id.startsWith("mouth_") || this.mouthOpacity(layer.cfg.id) > 0)) {
        this._deformLayer(layer);
      }
    }

    const eyeMaskLayer = this.layers.get("eye_mask");

    let mouthDrawn = false;
    // Draw in z-order with per-eye clean rendering & stencil masking for irises!
    for (const layer of this.layerList) {
      const id = layer.cfg.id;
      if (id === "eye_mask") continue;

      if (id === "eyes_sclera") {
        if (eyeL.openOp > 0) this._drawMesh(layer, eyeL.openOp, 0.002, -1e9, eyeSplitX);
        if (eyeR.openOp > 0) this._drawMesh(layer, eyeR.openOp, 0.002, eyeSplitX, 1e9);
        continue;
      }

      if (id === "iris_left" || id === "iris_right") {
        const isLeft = id === "iris_left";
        const op = isLeft ? eyeL.openOp : eyeR.openOp;
        if (op <= 0.005 || !layer.cfg.visible) continue;
        const xMin = isLeft ? -1e9 : eyeSplitX;
        const xMax = isLeft ? eyeSplitX : 1e9;
        if (eyeMaskLayer && eyeMaskLayer.cfg.visible && p.explode < 0.08) {
          this._drawInside(eyeMaskLayer, layer, op, xMin, xMax);
        } else {
          this._drawMesh(layer, op, 0.002, xMin, xMax);
        }
        continue;
      }

      if (id === "eyes_half") {
        if (eyeL.halfOp) this._drawMesh(layer, 1, 0.002, -1e9, eyeSplitX);
        if (eyeR.halfOp) this._drawMesh(layer, 1, 0.002, eyeSplitX, 1e9);
        continue;
      }
      if (id === "eyes_closed") {
        if (eyeL.closedOp > 0) this._drawMesh(layer, eyeL.closedOp, 0.002, -1e9, eyeSplitX);
        if (eyeR.closedOp > 0) this._drawMesh(layer, eyeR.closedOp, 0.002, eyeSplitX, 1e9);
        continue;
      }
      if (id === "eyes_happy") {
        if (eyeL.happyOp > 0) this._drawMesh(layer, eyeL.happyOp, 0.002, -1e9, eyeSplitX);
        if (eyeR.happyOp > 0) this._drawMesh(layer, eyeR.happyOp, 0.002, eyeSplitX, 1e9);
        continue;
      }
      if (id.startsWith("mouth_")) {
        // The outgoing mouth goes under the incoming one, wherever the two sit in the stack.
        if (!mouthDrawn) {
          mouthDrawn = true;
          for (const pose of [this.mouthFrom, this.mouthPose]) {
            const op = this.mouthOpacity(pose), mouthLayer = this.layers.get(pose);
            if (op > 0 && mouthLayer) this._drawMesh(mouthLayer, op);
          }
        }
        continue;
      }
      if (id === "blush_extra") {
        const blushOp = clamp(p.blush, 0, 1);
        // The first model has its face on a layer of its own, which keeps the blush off the hair behind it.
        const face = this.layers.get("head_face");
        if (face && blushOp > 0.003 && p.explode < 0.08) this._drawInside(face, layer, blushOp);
        else this._drawMesh(layer, blushOp);
        continue;
      }

      // All base structural layers
      this._drawMesh(layer, 1.0);
    }
  }
}
