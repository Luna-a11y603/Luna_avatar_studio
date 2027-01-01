// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
import {computeSceneFrame, SceneController} from "./scene.js";
import {deformPortrait} from "./portrait.js";
import {stretch,closeLid,moveBlush} from "./tuning.js";
/**
 * WebGL2 2D Subdivided-Mesh Live2D-style Avatar Renderer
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

const PARTICLE_VERT_SRC = `#version 300 es
layout(location=0) in vec4 mote;
uniform vec2 viewport, center;
uniform float scale;
out float opacity;
void main() {
  gl_Position = vec4((mote.xy - center) * scale * vec2(2., -2.) / viewport, 0., 1.);
  gl_PointSize = max(1., mote.z * scale);
  opacity = mote.w;
}`;
const PARTICLE_FRAG_SRC = `#version 300 es
precision highp float;
in float opacity;
uniform vec3 color;
out vec4 pixel;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.;
  float a = opacity * (1. - smoothstep(0., 1., r));
  pixel = vec4(color * a, a);
}`;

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

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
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

    this.sceneBg = null;
    this.sceneController = null;
    this.sceneCalm = false;
    this.sceneFrame = null;
    if (gl.drawArrays && gl.uniform3f && gl.createVertexArray && gl.createBuffer && gl.vertexAttribPointer) {
      const program = createProgram(gl, PARTICLE_VERT_SRC, PARTICLE_FRAG_SRC);
      const uniform = name => gl.getUniformLocation(program, name);
      this.particles = {
        program, vao: gl.createVertexArray(), buffer: gl.createBuffer(),
        viewport: uniform("viewport"), center: uniform("center"), scale: uniform("scale"), color: uniform("color"),
      };
      gl.bindVertexArray(this.particles.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.particles.buffer);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
    }

    this.rig = null;
    this.cheek = null;
    this.layers = new Map();
    this.layerList = [];

    // Camera / viewport
    this.zoom = 1.0;
    this.panX = 0;
    this.panY = 0;
    this.rotated = 0; // 0 or 90 (CSS clockwise-rotated landscape stage on portrait phones)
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

    // Springs for hair & body secondary motion (stage 1 = root/mid, hairTips = stage 2 trailing tips).
    this.springs = {
      frontHairX: new Spring1D(130, 12),
      sideHairL: new Spring1D(95, 9),
      sideHairR: new Spring1D(95, 9),
      backHairL: new Spring1D(65, 7.5),
      backHairR: new Spring1D(65, 7.5),
      chestBounce: new Spring1D(120, 10),
      eyeWiggleX: new Spring1D(260, 15),
      eyeWiggleY: new Spring1D(260, 15),
    };
    this.hairTips = {
      frontHairX: new Spring1D(145, 12.5),
      sideHairL: new Spring1D(88, 8.2),
      sideHairR: new Spring1D(88, 8.2),
      backHairL: new Spring1D(52, 5.8),
      backHairR: new Spring1D(52, 5.8),
    };
    this.prevHeadX = 0;
    this.prevHeadY = 0;
    this.prevHeadZ = 0;
    this.prevEyeX = 0;
    this.prevEyeY = 0;
    this.prevBlink = 0;
    this.time = 0;
    this.deviceMotion = null;
    this.deviceMotionAt = -Infinity;
    this.hairWakeUntil = -Infinity;
  }

  async loadRig(rigUrl = "/assets/rig.json") {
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
    const previous = [...this.layers.values()];
    if (this.sceneBg) previous.push(this.sceneBg);
    this.sceneBg = this.sceneController = this.sceneFrame = this.sceneOptions = null;
    for (const layer of previous) {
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
    const [entries, background] = await Promise.all([
      Promise.all(rig.layers.map(async cfg => ({cfg, img: await loadImage(cfg.file)}))),
      rig.scene?.background ? loadImage(rig.scene.background) : null,
    ]);
    if (background) {
      this.sceneBg = this._buildLayerMesh({id: "scene_bg", bbox: [0, 0, ...rig.canvasSize]}, background, true);
      this.sceneController = new SceneController(rig.canvasSize, rig.scene, {calm: this.sceneCalm});
    }

    for (const { cfg, img } of entries) {
      const layerObj = this._buildLayerMesh(cfg, img);
      this.layers.set(cfg.id, layerObj);
      this.layerList.push(layerObj);
    }

    this.gazeRoom = this._measureGaze();
    this.crownDepth = this.layers.get("front_hair")?.cfg.depth ?? 0;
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

  _buildLayerMesh(cfg, img, quad = false) {
    const gl = this.gl;
    const cell = Math.max(...this.rig.canvasSize)/72;
    const cols = quad ? 1 : Math.max(cfg.meshCols || 14, Math.ceil(cfg.bbox[2]/cell));
    const rows = quad ? 1 : Math.max(cfg.meshRows || 18, Math.ceil(cfg.bbox[3]/cell));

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

  get hasScene() { return Boolean(this.rig?.scene && this.sceneBg); }
  get sceneActive() { return Boolean(this.sceneController?.active); }

  setSceneCalm(calm) {
    this.sceneCalm = Boolean(calm);
    this.sceneController?.setCalm(this.sceneCalm);
  }

  frameScene(opts = {}) {
    if (!this.rig) return;
    const [w, h] = this.rig.canvasSize, {width: W, height: H} = this.canvas;
    this.sceneOptions = opts;
    this.sceneFrame = computeSceneFrame([w, h], [W, H], this.rig.scene, opts);
    const {viewScale, centerX, centerY} = this.sceneFrame;
    this.zoom = viewScale / Math.min(W * 0.94 / w, H * 0.96 / h);
    this.panX = (w / 2 - centerX) * viewScale;
    this.panY = (h / 2 - centerY) * viewScale;
  }

  driveScene(input) {
    this.sceneController?.setInput(input?.source || "pointer", input?.x, input?.y);
  }

  _drawParticles(frame, layer) {
    const gl = this.gl, p = this.particles;
    if (!p || !this.rig.scene.particles) return;
    const data = this.sceneController.particleData(frame, layer);
    if (!data.length) return;
    const [r, g, b] = this.rig.scene.particles.color ?? [255, 228, 158];
    gl.useProgram(p.program);
    gl.bindVertexArray(p.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, p.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.uniform2f(p.viewport, this.canvas.width, this.canvas.height);
    gl.uniform2f(p.center, frame.centerX, frame.centerY);
    gl.uniform1f(p.scale, frame.viewScale);
    gl.uniform3f(p.color, r / 255, g / 255, b / 255);
    gl.drawArrays(gl.POINTS, 0, data.length / 4);
    gl.bindVertexArray(null);
    gl.useProgram(this.program);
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
    // clientWidth/clientHeight give the pre-transform layout box when the stage is rotated 90 deg.
    const cssW = this.canvas.clientWidth || (this.rotated === 90 ? rect.height : rect.width);
    const cssH = this.canvas.clientHeight || (this.rotated === 90 ? rect.width : rect.height);
    const w = Math.max(1, Math.round(cssW * dpr));
    const h = Math.max(1, Math.round(cssH * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      if (this.sceneFrame) this.frameScene(this.sceneOptions);
    }
    this.gl.viewport(0, 0, w, h);
  }

  get hairActive() {
    return this.time < this.hairWakeUntil;
  }

  driveMotion(input) {
    this.sceneController?.setInput("gyro", input?.tiltX, input?.tiltY);
    const prevTiltX = this.deviceMotion?.tiltX ?? 0;
    if (!input) {
      if (Math.abs(prevTiltX) > 0.01) this.hairWakeUntil = this.time + 1.0;
      this.deviceMotion = null;
      return;
    }
    const finite = v => Number.isFinite(v) ? v : 0;
    const next = {
      ax: finite(input.ax), ay: finite(input.ay),
      tiltX: clamp(finite(input.tiltX), -1, 1),
      tiltY: clamp(finite(input.tiltY), -1, 1),
      torque: finite(input.torque),
    };
    if (Math.abs(next.ax) + Math.abs(next.ay) > 0 || Math.abs(next.tiltX - prevTiltX) > 0.01) {
      this.hairWakeUntil = this.time + 1.0;
    }
    this.deviceMotion = next;
    this.deviceMotionAt = this.time;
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
    const age = this.time - this.deviceMotionAt;
    if (age > 0.6) this.deviceMotion = null;
    const {ax = 0, ay = 0, tiltX = 0} = (age <= 0.35 && this.deviceMotion) || {};
    // Scale external acceleration so brief handheld shakes visibly move both portrait hair locks and 19-part hair.
    const lateral = clamp(-ax, -18, 18);
    const vertical = clamp(ay, -18, 18);
    // Vertical bounces flare left/right hair softly outward; lateral shakes sweep all hair together.
    const flare = -vertical * 0.65;

    this.springs.frontHairX.step(
      (p.headZ * 0.65 - p.headX * 0.25 + breeze * 0.16 + tiltX * 0.45) * phys,
      (lateral * 11 - vHeadX * 0.14 - vHeadZ * 0.18) * phys,
      safeDt
    );
    this.springs.sideHairL.step(
      (p.headZ * 1.05 - p.headX * 0.35 + breeze * 0.28 + tiltX * 0.95) * phys,
      ((lateral - flare) * 20 - vHeadX * 0.24 - vHeadZ * 0.32) * phys,
      safeDt
    );
    this.springs.sideHairR.step(
      (p.headZ * 1.05 - p.headX * 0.35 + breeze * 0.24 + 0.08 * Math.cos(this.time * 1.7) + tiltX * 0.95) * phys,
      ((lateral + flare) * 20 - vHeadX * 0.22 - vHeadZ * 0.30) * phys,
      safeDt
    );
    this.springs.backHairL.step(
      (p.headZ * 0.9 - p.headX * 0.45 + breeze * 0.42 + tiltX * 1.35) * phys,
      ((lateral - flare) * 24 - vHeadX * 0.35 - vHeadZ * 0.28) * phys,
      safeDt
    );
    this.springs.backHairR.step(
      (p.headZ * 0.9 - p.headX * 0.45 + breeze * 0.38 - 0.1 * Math.cos(this.time * 1.5) + tiltX * 1.35) * phys,
      ((lateral + flare) * 24 - vHeadX * 0.35 - vHeadZ * 0.28) * phys,
      safeDt
    );
    // Soft-clamp hair springs so strong shakes never fold portrait lock ellipses.
    for (const [k, cap, lag] of [
      ["frontHairX", 2.2, 0.22],
      ["sideHairL", 2.8, 0.34],
      ["sideHairR", 2.8, 0.34],
      ["backHairL", 3.6, 0.48],
      ["backHairR", 3.6, 0.48],
    ]) {
      const s = this.springs[k];
      if (Math.abs(s.pos) > cap) { s.pos = Math.sign(s.pos) * cap; s.vel *= 0.5; }
      // Stage-2 hair tip pendulum lags behind stage 1 for natural overlapping action.
      const tip = this.hairTips[k];
      tip.step(s.pos * phys, -s.vel * lag * phys, safeDt);
      if (Math.abs(tip.pos) > cap * 1.15) { tip.pos = Math.sign(tip.pos) * cap * 1.15; tip.vel *= 0.5; }
    }
    // Subtle Live2D-style eye/iris wiggle reacting to rapid saccades, head motion, and blink reopening.
    const vEyeX = clamp((p.eyeX - this.prevEyeX) / safeDt, -15, 15);
    const vEyeY = clamp((p.eyeY - this.prevEyeY) / safeDt, -15, 15);
    const blinkNow = Math.max(p.blinkL, p.blinkR);
    const blinkReopen = Math.max(0, this.prevBlink - blinkNow) / safeDt;
    this.prevEyeX = p.eyeX;
    this.prevEyeY = p.eyeY;
    this.prevBlink = blinkNow;
    this.springs.eyeWiggleX.step(0, (-vEyeX * 14 - vHeadX * 4.5) * phys, safeDt);
    this.springs.eyeWiggleY.step(0, (-vEyeY * 12 - vHeadY * 4.5 + Math.min(blinkReopen, 12) * 10) * phys, safeDt);
    for (const k of ["eyeWiggleX", "eyeWiggleY"]) {
      const s = this.springs[k];
      if (Math.abs(s.pos) > 2.2) { s.pos = Math.sign(s.pos) * 2.2; s.vel *= 0.5; }
    }
    this.springs.chestBounce.step(
      (p.breath * p.breathScale) * 1.0,
      (vertical * 0.2 - vHeadY * 0.08) * phys,
      safeDt
    );
  }

  _deformLayer(layer) {
    if (this.fluid?.editing) {
      layer.deformedPos.set(layer.basePos);
    } else {
      this._poseLayer(layer);
      this.fluid?.apply(layer);
      this.cheek?.apply(layer);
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
    this._poseLayer(rest);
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
        const cx=mouth[0]+(this.rig.motion?0:4),cy=mouth[1]+(this.rig.motion?0:5);
        const f=this.mouthFit();
        [x,y]=stretch(x,y,cx,cy,f.width*t.width/100,f.height*t.height/100,this.rig.mouthAngle,t.mouthTilt);
      }else if(id==='mouth_smile'){ const s=this.mouthFit().smile*t.smileSize/100; [x,y]=stretch(x,y,...mouth,s,s,0,t.mouthTilt); }
      x+=t.mouthX;y+=t.mouthY;
    }else if(id==='eyes_closed'||id==='eyes_happy'){
      const left=baseX<(eyeLeft[0]+eyeRight[0])/2;
      x+=left?t.leftX:t.rightX;
      y+=left?t.leftY:t.rightY;
    }
    return [x,y];
  }

  _poseLayer(layer) {
    if (this.rig.motion) {
      deformPortrait(this, layer);
      return;
    }
    const rig = this.rig;
    const cfg = layer.cfg;
    const p = this.params;

    const [headPx, headPy] = rig.pivots.head;
    const [eyeLCx, eyeLCy] = rig.pivots.eyeLeft;
    const [eyeRCx, eyeRCy] = rig.pivots.eyeRight;
    const [mouthCx, mouthCy] = rig.pivots.mouth;

    // Head rotation & translation
    const headRoll = p.headZ * 0.14; // ~8 deg
    const cosR = Math.cos(headRoll);
    const sinR = Math.sin(headRoll);

    const depth = cfg.depth || 0;
    const inHead = Boolean(cfg.headGroup);
    const headShiftX = inHead ? p.headX * (16 + depth * 36) : p.headX * depth * 28;
    const headShiftY = inHead ? p.headY * (14 + depth * 24) : p.headY * depth * 16;

    // Breathing lift for head & torso
    const breathVal = this.springs.chestBounce.pos;
    const headBreathY = inHead ? -breathVal * 7.5 : 0;

    // Exploded layer view offset
    const explodeOffsetX = p.explode * (cfg.explodeX || 0);
    const explodeOffsetY = p.explode * (cfg.explodeY || 0);

    // Iris tracking offset (+ subtle physical eye wiggle)
    let irisDx = 0;
    let irisDy = 0;
    if (cfg.id === "iris_left" || cfg.id === "iris_right") {
      irisDx = this.gazeX((this.tune?.gaze??100)/100 * p.eyeX * 15) + this.springs.eyeWiggleX.pos;
      irisDy = (this.tune?.gaze??100)/100 * p.eyeY * 11 + this.springs.eyeWiggleY.pos;
    }

    // Per-eye blink/happy squash (viewer-left vs viewer-right independent!) + vertical lid saccade coupling
    const lidGaze = Math.max(0, p.eyeY) * 0.14;
    const lidGazeLift = Math.max(0, -p.eyeY) * 0.045;
    const closeL = clamp(Math.max(p.blinkL, p.sleepy * 0.45, this.happy(true), lidGaze), 0, 1);
    const closeR = clamp(Math.max(p.blinkR, p.sleepy * 0.45, this.happy(false), lidGaze), 0, 1);
    const surprisedBoost = p.surprised * 0.10 + lidGazeLift;
    const isEyeOpenPart =
      cfg.id === "eyes_sclera" ||
      cfg.id === "eye_mask" ||
      cfg.id === "iris_left" ||
      cfg.id === "iris_right";

    // Mouth stretch for organic lip-sync
    const isMouthOpenA = cfg.id === "mouth_a";
    const isMouthOpenO = cfg.id === "mouth_o";

    // Hair physics selection (2-stage pendulum: upper stage + lagging tip stage)
    let hairSway = 0;
    let hairTipSway = 0;
    let hairWave = 0;
    let hairRootY = cfg.bbox[1];
    let hairTipY = cfg.bbox[1] + cfg.bbox[3];
    let hairAmp = cfg.swayAmp || 0;
    if (cfg.swayGroup === "front") {
      hairSway = this.springs.frontHairX.pos;
      hairTipSway = this.hairTips.frontHairX.pos;
      hairWave = Math.sin(this.time * 2.4) * 3.0 * p.physicsScale;
    } else if (cfg.swayGroup === "sideL") {
      hairSway = this.springs.sideHairL.pos;
      hairTipSway = this.hairTips.sideHairL.pos;
      hairWave = Math.sin(this.time * 2.1 + 0.5) * 5.0 * p.physicsScale;
    } else if (cfg.swayGroup === "sideR") {
      hairSway = this.springs.sideHairR.pos;
      hairTipSway = this.hairTips.sideHairR.pos;
      hairWave = Math.sin(this.time * 2.2 + 1.4) * 5.0 * p.physicsScale;
    } else if (cfg.swayGroup === "backL") {
      hairSway = this.springs.backHairL.pos;
      hairTipSway = this.hairTips.backHairL.pos;
      hairWave = Math.sin(this.time * 1.65) * 9.0 * p.physicsScale;
    } else if (cfg.swayGroup === "backR") {
      hairSway = this.springs.backHairR.pos;
      hairTipSway = this.hairTips.backHairR.pos;
      hairWave = Math.sin(this.time * 1.7 + 1.1) * 9.0 * p.physicsScale;
    }
    if (cfg.rootY !== undefined) hairRootY = cfg.rootY;
    if (cfg.tipY !== undefined) hairTipY = cfg.tipY;

    const base = layer.basePos;
    const out = layer.deformedPos;
    const count = layer.vertCount;
    const userOx = cfg.offsetX || 0;
    const userOy = cfg.offsetY || 0;

    for (let i = 0; i < count; i++) {
      let x = base[i * 2] + userOx;
      let y = base[i * 2 + 1] + userOy;

      // 1. Body breathing warp (localized to upper torso/chest, anchored at cushion)
      if (cfg.id === "body") {
        // Vertical envelope: peaks around chest (y=1150..1500), zero below y=1950
        const upFactor = smoothstep(1980, 1400, y);
        const chestBand = Math.exp(-Math.pow((y - 1250) / 360, 2));
        const shoulderBand = Math.exp(-Math.pow((y - 920) / 220, 2));
        y -= breathVal * (8.5 * upFactor + 4.5 * chestBand);
        // Subtle radial chest expansion
        const dxFromMid = x - 800;
        x += dxFromMid * breathVal * (0.014 * chestBand + 0.006 * shoulderBand);
        // Subtle body sway following head yaw
        x += p.headX * 9.0 * upFactor;
      }

      // 2. Eye iris shift & eyelid blink squash (before head transform)
      if (cfg.id === "iris_left" || cfg.id === "iris_right") {
        x += irisDx;
        y += irisDy;
      }
      if (isEyeOpenPart) {
        const useLeft = base[i * 2] < (eyeLCx + eyeRCx) * 0.5;
        const eyeClose = useLeft ? closeL : closeR;
        if (eyeClose > 0.001 || surprisedBoost > 0.001) {
          const ecx = useLeft ? eyeLCx : eyeRCx;
          const ecy = useLeft ? eyeLCy : eyeRCy;
          // Normalize squash over [0..0.60] so open eye smoothly closes into a single thin line right before swap!
          const sq = clamp(eyeClose / 0.62, 0, 1);
          const scaleY = 1.0 - sq * 0.90 + surprisedBoost * (1.0 - sq);
          if (cfg.id === "iris_left" || cfg.id === "iris_right") {
            x = ecx + (x - ecx) * (1.0 - sq * 0.08);
          }
          const side = useLeft ? 0 : 1;
          [x, y] = closeLid(x, y, ecx, ecy, rig.eyeSlopes?.[side] ?? 0, sq, scaleY, 14, this.tune?.[side ? "rightTilt" : "leftTilt"]);
        }
      }

      // 3. Organic live mouth scaling based on lip-sync volume
      if (isMouthOpenA || isMouthOpenO) {
        // Align each source opening to the same closed-lip centre.
        const t = clamp((p.mouthOpen - 0.06) / 0.94, 0, 1);
        const round = clamp(p.mouthRound, 0, isMouthOpenA ? 0.57 : 1);
        const width = lerp(46 + 32 * t, 24 + 11 * t, round);
        const height = 6 + t * lerp(50, 34, round);
        const cx = mouthCx + (isMouthOpenO ? 2 : 6);
        const cy = mouthCy + (isMouthOpenO ? 6 : 5);
        [x, y] = stretch(x, y, cx, cy, width / (isMouthOpenO ? 33 : 76), height / (isMouthOpenO ? 38 : 54), rig.mouthAngle);
        x += mouthCx + 4 - cx;
        y += mouthCy + 5 - cy;
      }

      if (cfg.id.startsWith("mouth_") || cfg.id==="eyes_closed" || cfg.id==="eyes_happy") [x,y] = this.adjustFace(cfg.id,x,y,base[i*2]);

      if (cfg.id === "blush_extra") [x, y] = moveBlush(rig, this.tune, x, y, base[i * 2]);

      // 4. Hair 2-stage pendulum & wave bending
      if (hairAmp > 0) {
        const t = clamp((y - hairRootY) / Math.max(1, hairTipY - hairRootY), 0, 1);
        const bendUpper = Math.pow(t, 1.35);
        const bendTip = Math.pow(t, 2.15);
        const wave = Math.sin(this.time * 2.2 - t * 3.1) * hairWave * Math.pow(t, 1.4);
        const swayPx = (hairSway * 0.55 * bendUpper + hairTipSway * 0.45 * bendTip) * hairAmp + wave;
        x += swayPx;
        y -= Math.abs(swayPx) * 0.06 * t;
      }

      // Clear the right eye while leaving the crown and ear fixed.
      if (cfg.id === "front_hair") {
        const band = smoothstep(310, 433, y) * (1 - smoothstep(540, 640, y));
        x += 20 * band * smoothstep(935, 962, x) * (1 - smoothstep(995, 1050, x));
        y -= 14 * band * smoothstep(755, 862, x) * (1 - smoothstep(949, 991, x));
      }

      // 5. Head rotation & pseudo-3D parallax
      if (inHead) {
        let rx = x - headPx;
        let ry = y - headPy;

        // Subtle horizontal perspective foreshortening for yaw
        const yawScaleX = 1.0 - Math.abs(p.headX) * 0.035;
        rx *= yawScaleX;
        // Subtle pitch compression
        const pitchScaleY = 1.0 - Math.abs(p.headY) * 0.025;
        ry *= pitchScaleY;

        const rotX = rx * cosR - ry * sinR;
        const rotY = rx * sinR + ry * cosR;
        x = headPx + rotX + headShiftX;
        y = headPy + rotY + headShiftY + headBreathY;
      } else {
        // Back hair / non-head layers get subtle counter-parallax + anchor rotation near head
        if (cfg.id.startsWith("back_hair")) {
          // Lock the crown to the same transform as the front hair,
          // then relax toward the free-hanging lengths below the ear.
          const follow = 1 - smoothstep(410, 1340, y);
          const rx = (x - headPx) * (1 - Math.abs(p.headX) * 0.035);
          const ry = (y - headPy) * (1 - Math.abs(p.headY) * 0.025);
          const rootX = headPx + rx * cosR - ry * sinR + p.headX * (16 + this.crownDepth * 36);
          const rootY = headPy + rx * sinR + ry * cosR + p.headY * (14 + this.crownDepth * 24) - breathVal * 7.5;
          x = lerp(x + headShiftX, rootX, follow);
          y = lerp(y + headShiftY, rootY, follow);
        }
      }

      // 6. Exploded Layer View fan-out
      x += explodeOffsetX;
      y += explodeOffsetY;

      out[i * 2] = x;
      out[i * 2 + 1] = y;
    }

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
    const rect = this.canvas.getBoundingClientRect(), v = this.view;
    const cssW = this.canvas.clientWidth || (this.rotated === 90 ? rect.height : rect.width);
    const cssH = this.canvas.clientHeight || (this.rotated === 90 ? rect.width : rect.height);
    const k = this.canvas.width / cssW;
    const localX = cssW / 2 + ((x - v.x) * v.scale) / k;
    const localY = cssH / 2 + ((y - v.y) * v.scale) / k;
    if (this.rotated === 90) {
      return [rect.right - localY, rect.top + localX];
    }
    return [rect.left + localX, rect.top + localY];
  }

  // The point of the original picture drawn at this place of the page, following the moving mesh.
  // Null over the background.
  toCanvas(pageX, pageY) {
    if (!this.view) return null;
    const rect = this.canvas.getBoundingClientRect(), v = this.view;
    const cssW = this.canvas.clientWidth || (this.rotated === 90 ? rect.height : rect.width);
    const cssH = this.canvas.clientHeight || (this.rotated === 90 ? rect.width : rect.height);
    const k = this.canvas.width / cssW;
    const localX = this.rotated === 90 ? pageY - rect.top : pageX - rect.left;
    const localY = this.rotated === 90 ? rect.right - pageX : pageY - rect.top;
    return [
      v.x + ((localX - cssW / 2) * k) / v.scale,
      v.y + ((localY - cssH / 2) * k) / v.scale,
    ];
  }

  pick(pageX, pageY) {
    const pt = this.toCanvas(pageX, pageY);
    if (!pt) return null;
    const [x, y] = pt;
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
    // Where the chest is carried by breathing and the body's sway, for a shake that follows the body.
    const lift = this.springs.chestBounce.pos * 13, sway = this.params.headX * 9;
    this.fluid?.step(dt, [sway, -lift]);
    this.fluid?.drawMask?.();
    this.cheek?.step(dt);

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
    gl.uniform2f(this.uCanvasSize, this.canvas.width, this.canvas.height);
    let frame;
    if (this.hasScene) {
      this.sceneController.step(dt);
      if (this.sceneFrame) {
        frame = this.sceneFrame;
      } else {
        const scale = fitScale * this.zoom;
        frame = {viewScale: scale, centerX: imgW * 0.5 - this.panX / scale, centerY: imgH * 0.5 - this.panY / scale, maxAbsShift: 0};
      }
      const {bgX, bgY, charX, charY} = frame.maxAbsShift > 0
        ? this.sceneController.offsets(frame)
        : {bgX: 0, bgY: 0, charX: 0, charY: 0};
      this.view = {scale: frame.viewScale, x: frame.centerX + charX, y: frame.centerY + charY};
      gl.uniform1f(this.uViewScale, frame.viewScale);
      gl.uniform2f(this.uViewCenter, frame.centerX + bgX, frame.centerY + bgY);
      this._drawMesh(this.sceneBg, 1, 0);
      if (this.sceneFrame) this._drawParticles(frame, "back");
    } else {
      const scale = fitScale * this.zoom;
      this.view = {scale, x: imgW * 0.5 - this.panX / scale, y: imgH * 0.5 - this.panY / scale};
    }
    gl.uniform2f(this.uViewCenter, this.view.x, this.view.y);
    gl.uniform1f(this.uViewScale, this.view.scale);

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
    if (this.sceneFrame) this._drawParticles(frame, "front");
  }
}
