// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {deformPortrait} from '../web/portrait.js';
import {Motion} from '../web/motion.js';
import {AvatarMeshRenderer} from '../web/mesh_renderer.js';

const rig = JSON.parse(readFileSync(new URL('../assets/models/pink-hoodie/rig.json', import.meta.url)));

function makeGridLayer(cfg, cols = 48, rows = 64) {
  const [bx, by, bw, bh] = cfg.bbox;
  const basePos = new Float32Array((cols + 1) * (rows + 1) * 2);
  let k = 0;
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      basePos[k++] = bx + (c / cols) * bw;
      basePos[k++] = by + (r / rows) * bh;
    }
  }
  return {
    cfg: {offsetX: 0, offsetY: 0, ...cfg},
    cols, rows,
    vertCount: (cols + 1) * (rows + 1),
    basePos,
    deformedPos: new Float32Array(basePos.length),
  };
}

function makeRenderer(modelRig) {
  const gl = new Proxy({}, {get: () => () => true});
  const r = new AvatarMeshRenderer({getContext: () => gl});
  r.rig = modelRig;
  for (const cfg of modelRig.layers) r.layers.set(cfg.id, {cfg});
  return r;
}

function checkNoFold(layer, label) {
  const {deformedPos: d, cols, rows} = layer;
  const stride = (cols + 1) * 2;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * stride + c * 2;
      const b = a + 2;
      const e = a + stride;
      const f = e + 2;
      const area1 = (d[b] - d[a]) * (d[e + 1] - d[a + 1]) - (d[b + 1] - d[a + 1]) * (d[e] - d[a]);
      const area2 = (d[f] - d[b]) * (d[e + 1] - d[b + 1]) - (d[f + 1] - d[b + 1]) * (d[e] - d[b]);
      assert.ok(area1 > 0 && area2 > 0, `mesh folded (${label}) at r=${r}, c=${c}: ${area1}, ${area2}`);
    }
  }
}

// 1. Face XY 2.5D warp: foreshortening, zero body-to-face drift, zero mesh folding.
{
  const r = makeRenderer(rig);
  const bodyCfg = rig.layers.find(l => l.id === 'body');
  const body = makeGridLayer(bodyCfg, 52, 48);
  const [lx, ly] = rig.pivots.eyeLeft;
  const [rx, ry] = rig.pivots.eyeRight;
  const [mx, my] = rig.pivots.mouth;

  const spanPoints = {
    cfg: {id: 'eyes_closed', offsetX: 0, offsetY: 0},
    vertCount: 5,
    basePos: new Float32Array([lx - 20, ly, lx + 20, ly, rx - 20, ry, rx + 20, ry, mx, my]),
    deformedPos: new Float32Array(10),
  };
  r.params.headX = 1; r.params.headY = 0;
  deformPortrait(r, spanPoints);
  const nearEyeW = spanPoints.deformedPos[2] - spanPoints.deformedPos[0];
  const farEyeW = spanPoints.deformedPos[6] - spanPoints.deformedPos[4];
  assert.ok(farEyeW < nearEyeW * 0.97, `far eye (${farEyeW}) should foreshorten vs near eye (${nearEyeW})`);

  const bodyProbe = {cfg: {id: 'body', offsetX: 0, offsetY: 0}, vertCount: 2, basePos: new Float32Array([lx, ly, mx, my]), deformedPos: new Float32Array(4)};
  const faceProbe = {cfg: {id: 'mouth_closed', offsetX: 0, offsetY: 0}, vertCount: 2, basePos: new Float32Array([lx, ly, mx, my]), deformedPos: new Float32Array(4)};
  r.params.headX = 0.8; r.params.headY = -0.6; r.params.headZ = 0.5;
  deformPortrait(r, bodyProbe); deformPortrait(r, faceProbe);
  for (let i = 0; i < 4; i++) assert.ok(Math.abs(bodyProbe.deformedPos[i] - faceProbe.deformedPos[i]) < 1e-4);

  for (const hx of [-1, 0, 1]) for (const hy of [-1, 0, 1]) for (const hz of [-1, 1]) {
    r.params.headX = hx; r.params.headY = hy; r.params.headZ = hz;
    r.params.mouthOpen = 1; r.params.mouthRound = 0.8; r.params.surprised = 1;
    r.springs.backHairL.pos = 3.2; r.hairTips.backHairL.pos = -2.0;
    r.springs.sideHairR.pos = -2.6; r.hairTips.sideHairR.pos = 2.2;
    deformPortrait(r, body);
    checkNoFold(body, `corner ${hx},${hy},${hz}`);
  }
}

// 2. Two-stage hair pendulum: tip lags behind upper stage.
{
  const r = makeRenderer(rig);
  r.params.physicsScale = 1;
  r.driveMotion({ax: 14, ay: 0, tiltX: 0});
  let maxUpper = 0, upperPeakStep = 0, maxTip = 0, tipPeakStep = 0;
  for (let step = 1; step <= 90; step++) {
    if (step === 6) r.driveMotion({ax: 0, ay: 0, tiltX: 0});
    r.stepPhysics(1 / 60);
    const u = Math.abs(r.springs.backHairL.pos), t = Math.abs(r.hairTips.backHairL.pos);
    if (u > maxUpper) { maxUpper = u; upperPeakStep = step; }
    if (t > maxTip) { maxTip = t; tipPeakStep = step; }
  }
  assert.ok(maxUpper > 0.5 && maxTip > 0.5 && tipPeakStep > upperPeakStep);
}

// 3. Coupled jaw drop during speech.
{
  const r = makeRenderer(rig);
  const [mx, my] = rig.pivots.mouth;
  const gap = Math.hypot(rig.pivots.eyeRight[0] - rig.pivots.eyeLeft[0], rig.pivots.eyeRight[1] - rig.pivots.eyeLeft[1]);
  const jawProbe = {cfg: {id: 'body', offsetX: 0, offsetY: 0}, vertCount: 1, basePos: new Float32Array([mx, my + gap * 0.34]), deformedPos: new Float32Array(2)};
  r.params.mouthOpen = 0; deformPortrait(r, jawProbe); const restY = jawProbe.deformedPos[1];
  r.params.mouthOpen = 1; r.params.mouthRound = 0; deformPortrait(r, jawProbe); const openY = jawProbe.deformedPos[1];
  assert.ok(openY - restY > 1.5, `jaw should drop: ${openY - restY}`);
}

// 4. Blink asymmetry, gaze-evoked blink, eye wiggle, lid saccades, and brow coupling.
{
  globalThis.matchMedia = () => ({matches: false});
  const r = makeRenderer(rig);
  const lip = {isPlaying: false, demoActive: false, update: () => ({mouthOpen: 0, mouthRound: 0})};
  const m = new Motion(r, lip, {dozeAfterMs: 0});
  delete globalThis.matchMedia;

  m.blinkIn = 0; m.blink = -1;
  const trace = [];
  for (let i = 0; i < 30; i++) { m.step(i * 10, 0.01); trace.push(r.params.blinkL); }
  const firstFull = trace.findIndex(v => v >= 0.999);
  const lastFull = trace.findLastIndex(v => v >= 0.999);
  const openDone = trace.findIndex((v, i) => i > lastFull && v < 0.05);
  assert.ok(firstFull > 0 && lastFull >= firstFull && openDone - lastFull > firstFull * 1.4);

  m.step(5000, 0.5); assert.equal(m.blink, -1);
  m.gaze = [-0.8, 0]; m.look(0.8, 0, 1000);
  assert.equal(m.blink, 0);

  r.params.eyeX = 0; r.stepPhysics(1 / 60);
  let wigglePeak = 0;
  for (let i = 1; i <= 15; i++) {
    r.params.eyeX = Math.min(0.8, i * 0.2); r.stepPhysics(1 / 60);
    wigglePeak = Math.max(wigglePeak, Math.abs(r.springs.eyeWiggleX.pos));
  }
  assert.ok(wigglePeak > 0.3 && wigglePeak <= 2.2);

  const [lx, ly] = rig.pivots.eyeLeft;
  const lidProbe = {cfg: {id: 'eye_mask', offsetX: 0, offsetY: 0}, vertCount: 1, basePos: new Float32Array([lx, ly - 15]), deformedPos: new Float32Array(2)};
  r.params.blinkL = 0; r.params.sleepy = 0; r.params.happyL = 0;
  if (r.layers.has('eyes_half')) {
    r.params.eyeY = 0; deformPortrait(r, lidProbe); const y0 = lidProbe.deformedPos[1];
    r.params.eyeY = 1; deformPortrait(r, lidProbe); assert.equal(lidProbe.deformedPos[1], y0);
  }
  r.layers.delete('eyes_half');
  r.params.eyeY = 0; deformPortrait(r, lidProbe); const y0 = lidProbe.deformedPos[1];
  r.params.eyeY = 1; deformPortrait(r, lidProbe); const yDown = lidProbe.deformedPos[1];
  r.params.eyeY = -1; deformPortrait(r, lidProbe); const yUp = lidProbe.deformedPos[1];
  assert.ok(yDown > y0 + 1.5 && yUp < y0 - 0.3);

  const gap = Math.hypot(rig.pivots.eyeRight[0] - lx, rig.pivots.eyeRight[1] - ly);
  const browProbe = {cfg: {id: 'body', offsetX: 0, offsetY: 0}, vertCount: 1, basePos: new Float32Array([lx, ly - gap * 0.42]), deformedPos: new Float32Array(2)};
  r.params.eyeY = 0; r.params.surprised = 0; r.params.blinkL = 0;
  deformPortrait(r, browProbe); const b0 = browProbe.deformedPos[1];
  r.params.surprised = 1; deformPortrait(r, browProbe); const bUp = browProbe.deformedPos[1];
  r.params.surprised = 0; r.params.blinkL = 1; deformPortrait(r, browProbe); const bDown = browProbe.deformedPos[1];
  assert.ok(bUp < b0 - 1.5 && bDown > b0 + 0.8);
}

console.log('imozuru_motion ok');
