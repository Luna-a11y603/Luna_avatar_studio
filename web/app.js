// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
import {chooseModel,loadProfile,applyProfile,profile} from './tuning.js';
import {setupFluid} from "/purupuru.js";
import {setupRecorder} from "/recorder.js";
import { AvatarMeshRenderer } from "/mesh_renderer.js";
import { LipSyncEngine } from "/lipsync.js";

const canvas = document.getElementById("avatar-canvas");
const viewport = document.getElementById("viewport");
const renderer = new AvatarMeshRenderer(canvas);
const lipSync = new LipSyncEngine();

// URL params for OBS mode (?obs=1&bg=green|transparent|blue|studio)
const urlParams = new URLSearchParams(window.location.search);
if (urlParams.get("obs") === "1") {
  document.body.classList.add("obs-mode");
}

let modelId="";
const modelSelect=document.getElementById("avatar-model");
modelSelect.addEventListener("change",()=>{
  const url=new URL(location.href);
  url.searchParams.set("model",modelSelect.value);
  location.assign(url);
});

// State
const state = {
  autoMotion: true,
  // OBS sends no pointer events, so tracking there would freeze the idle gaze.
  mouseTrack: urlParams.get("obs") !== "1",
  expr: "neutral",
  mouseNdcX: 0,
  mouseNdcY: 0,
  manualHeadX: 0,
  manualHeadY: 0,
  manualHeadZ: 0,
  manualMouth: 0,
  explodeTarget: 0,
  explodeVal: 0,
  // Blink scheduler
  blinkTimer: 2.2,
  blinkPhase: -1, // -1 = idle, 0..1 = active blink progress
  blinkDuration: 0.16,
  // Smooth expression targets (independent left/right eyes for real Wink!)
  exprVals: { happyL: 0, happyR: 0, mouthSmile: 0, blush: 0, surprised: 0, sleepy: 0, headTiltBias: 0 },
  // Viewport drag pan
  dragging: false,
  dragStartX: 0,
  dragStartY: 0,
  dragPanStartX: 0,
  dragPanStartY: 0,
};

// Restore saved TTS settings
const TTS_STORAGE_KEY = "luna_avatar_tts_v1";
const elEndpoint = document.getElementById("tts-endpoint");
const elModel = document.getElementById("tts-model");
const elVoice = document.getElementById("tts-voice");
const elText = document.getElementById("tts-text");
const elStatus = document.getElementById("tts-status");
const elVowelChip = document.getElementById("vowel-chip");
const elVolumeBar = document.getElementById("volume-bar");

try {
  const saved = JSON.parse(localStorage.getItem(TTS_STORAGE_KEY) || "null");
  if (saved) {
    if (saved.endpoint) elEndpoint.value = saved.endpoint;
    if (saved.model) elModel.value = saved.model;
    if (saved.voice) elVoice.value = saved.voice;
  }
} catch {
  // ignore
}

// The server only relays to the endpoints it was started with.
fetch("/api/health")
  .then((res) => res.json())
  .then(({ tts_endpoints: allowed = [] }) => {
    if (allowed.length && !allowed.includes(elEndpoint.value.trim())) elEndpoint.value = allowed[0];
  })
  .catch(() => {});

function saveTtsConfig() {
  try {
    localStorage.setItem(
      TTS_STORAGE_KEY,
      JSON.stringify({
        endpoint: elEndpoint.value.trim(),
        model: elModel.value.trim(),
        voice: elVoice.value.trim(),
      })
    );
  } catch {
    // ignore
  }
}

elEndpoint.addEventListener("change", saveTtsConfig);
elModel.addEventListener("change", saveTtsConfig);
elVoice.addEventListener("change", saveTtsConfig);

lipSync.onStatusChange = (msg) => {
  elStatus.textContent = msg;
};

// Background switcher
function setBgMode(mode) {
  renderer.bgMode = mode;
  viewport.className = "viewport";
  if (mode === "checker") viewport.classList.add("bg-checker");
  else if (mode === "transparent") viewport.classList.add("bg-transparent");
  else if (mode === "green") viewport.classList.add("bg-green");
  else if (mode === "blue") viewport.classList.add("bg-blue");

  document.querySelectorAll("#bg-switcher .pill-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.bg === mode);
  });
}

const initBg = urlParams.get("bg") || "studio";
setBgMode(initBg);

document.getElementById("bg-switcher").addEventListener("click", (e) => {
  const btn = e.target.closest(".pill-btn");
  if (!btn) return;
  setBgMode(btn.dataset.bg);
});

// Expression buttons
document.getElementById("expr-grid").addEventListener("click", (e) => {
  const btn = e.target.closest(".expr-btn");
  if (!btn) return;
  state.expr = btn.dataset.expr;
  document.querySelectorAll("#expr-grid .expr-btn").forEach((b) => {
    b.classList.toggle("active", b === btn);
  });
});

document.getElementById("btn-blink-now").addEventListener("click", () => {
  state.blinkPhase = 0;
});

// TTS actions
document.getElementById("btn-tts-speak").addEventListener("click", async () => {
  saveTtsConfig();
  try {
    await lipSync.speakViaTTS({
      endpoint: elEndpoint.value.trim(),
      text: elText.value,
      model: elModel.value.trim(),
      voice: elVoice.value.trim() || "default",
    });
    document.getElementById("audio-controls").style.display = "flex";
  } catch (err) {
    console.error(err);
  }
});

document.getElementById("btn-browser-tts").addEventListener("click", () => {
  lipSync.speakViaBrowserTTS(elText.value);
});

document.getElementById("btn-tts-stop").addEventListener("click", () => {
  lipSync.stop();
});

document.getElementById("btn-lipsync-demo").addEventListener("click", () => {
  lipSync.startDemoSpeech(4.5);
});

// Audio file dropzone
const dropzone = document.getElementById("audio-dropzone");
const fileInput = document.getElementById("audio-file-input");

async function handleAudioFile(file) {
  if (!file) return;
  elStatus.textContent = `読み込み中: ${file.name}`;
  await lipSync.playBlob(file, true);
  document.getElementById("audio-controls").style.display = "flex";
}

dropzone.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => {
  if (fileInput.files && fileInput.files[0]) {
    handleAudioFile(fileInput.files[0]);
  }
});
dropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropzone.classList.add("dragover");
});
dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropzone.classList.remove("dragover");
  const file = e.dataTransfer?.files?.[0];
  if (file) handleAudioFile(file);
});

document.getElementById("btn-audio-replay").addEventListener("click", () => {
  if (lipSync.audioEl.src) {
    lipSync.audioEl.currentTime = 0;
    lipSync.audioEl.play();
  }
});

document.getElementById("btn-audio-pause").addEventListener("click", () => {
  if (lipSync.audioEl.paused) lipSync.audioEl.play();
  else lipSync.audioEl.pause();
});

// Sliders & toggles
function bindSlider(id, valId, formatter, onChange) {
  const sl = document.getElementById(id);
  const valEl = document.getElementById(valId);
  const update = () => {
    const v = parseFloat(sl.value);
    valEl.textContent = formatter(v);
    onChange(v);
  };
  sl.addEventListener("input", update);
  update();
  return sl;
}

bindSlider("sl-lipsync-sens", "val-lipsync-sens", (v) => v.toFixed(1), (v) => {
  lipSync.sensitivity = v;
});
bindSlider("sl-headX", "val-headX", (v) => v.toFixed(2), (v) => {
  state.manualHeadX = v;
});
bindSlider("sl-headY", "val-headY", (v) => v.toFixed(2), (v) => {
  state.manualHeadY = v;
});
bindSlider("sl-headZ", "val-headZ", (v) => v.toFixed(2), (v) => {
  state.manualHeadZ = v;
});
bindSlider("sl-mouthManual", "val-mouthManual", (v) => v.toFixed(2), (v) => {
  state.manualMouth = v;
});
bindSlider("sl-physics", "val-physics", (v) => v.toFixed(2), (v) => {
  renderer.params.physicsScale = v;
});
bindSlider("sl-breath", "val-breath", (v) => v.toFixed(2), (v) => {
  renderer.params.breathScale = v;
});
const slExplode = bindSlider("sl-explode", "val-explode", (v) => `${Math.round(v * 100)}%`, (v) => {
  state.explodeTarget = v;
});

document.getElementById("chk-auto-motion").addEventListener("change", (e) => {
  state.autoMotion = e.target.checked;
});
document.getElementById("chk-mouse-track").addEventListener("change", (e) => {
  state.mouseTrack = e.target.checked;
});

// Explode toggle button
const btnExplode = document.getElementById("btn-explode-toggle");
btnExplode.addEventListener("click", () => {
  state.explodeTarget = state.explodeTarget > 0.5 ? 0 : 1;
  slExplode.value = String(state.explodeTarget);
  document.getElementById("val-explode").textContent = `${Math.round(state.explodeTarget * 100)}%`;
  btnExplode.classList.toggle("active", state.explodeTarget > 0.5);
});

// Reset view
document.getElementById("btn-reset-view").addEventListener("click", () => {
  renderer.zoom = 1.0;
  renderer.panX = 0;
  renderer.panY = 0;
});

// OBS URL Copy
document.getElementById("btn-obs-link").addEventListener("click", async () => {
  const snapshot = renderer.fluid?.snapshot() || "off";
  const obsUrl = `${window.location.origin}/?obs=1&bg=transparent&model=${modelId}#fluid=${snapshot}&face=${encodeURIComponent(JSON.stringify(renderer.tune||{}))}`;
  try {
    await navigator.clipboard.writeText(obsUrl);
    elStatus.textContent = "モデルと表情設定・物理揺れを含むOBS URLをコピーしました";
  } catch {
    prompt("OBS Browser Source URL:", obsUrl);
  }
});

setupRecorder(renderer, lipSync, elStatus);

// Mouse tracking & viewport pan/zoom
window.addEventListener("pointermove", (e) => {
  if (e.target.id==="paint-layer") return;
  const rect = viewport.getBoundingClientRect();
  if (state.dragging) {
    renderer.panX = state.dragPanStartX + (e.clientX - state.dragStartX) * (window.devicePixelRatio || 1);
    renderer.panY = state.dragPanStartY + (e.clientY - state.dragStartY) * (window.devicePixelRatio || 1);
    return;
  }
  const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
  const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
  state.mouseNdcX = Math.max(-1, Math.min(1, nx));
  state.mouseNdcY = Math.max(-1, Math.min(1, ny));
});

canvas.addEventListener("pointerdown", (e) => {
  state.dragging = true;
  state.dragStartX = e.clientX;
  state.dragStartY = e.clientY;
  state.dragPanStartX = renderer.panX;
  state.dragPanStartY = renderer.panY;
});

window.addEventListener("pointerup", () => {
  state.dragging = false;
});

viewport.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.08 : 0.92;
    renderer.zoom = Math.max(0.35, Math.min(3.2, renderer.zoom * factor));
  },
  { passive: false }
);

// Build Layer List UI
function buildLayerList() {
  const listEl = document.getElementById("layer-list");
  listEl.innerHTML = "";
  const sorted = [...renderer.layerList].sort((a, b) => b.cfg.z - a.cfg.z);
  document.getElementById("hud-layers").textContent = String(sorted.length);

  for (const layer of sorted) {
    const row = document.createElement("label");
    row.className = "layer-item";

    const left = document.createElement("span");
    left.className = "layer-left";

    const chk = document.createElement("input");
    chk.type = "checkbox";
    chk.checked = layer.cfg.visible;
    chk.addEventListener("change", () => {
      layer.cfg.visible = chk.checked;
    });

    const name = document.createElement("span");
    name.className = "layer-name";
    name.textContent = layer.cfg.label || layer.cfg.id;

    left.appendChild(chk);
    left.appendChild(name);

    const zTag = document.createElement("span");
    zTag.className = "layer-z";
    zTag.textContent = `z:${layer.cfg.z}`;

    row.appendChild(left);
    row.appendChild(zTag);
    listEl.appendChild(row);
  }
}

document.getElementById("btn-save-layers").addEventListener("click", () => {
  if (!renderer.rig) return;
  const visible=Object.fromEntries(renderer.layerList.map(({cfg})=>[cfg.id,cfg.visible]));
  localStorage.setItem("luna.layers."+modelId,JSON.stringify(visible));
  elStatus.textContent="このブラウザに表示設定を保存しました";
});

// Animation Loop
let lastTime = performance.now();
let fpsAcc = 0;
let fpsFrames = 0;
const hudFps = document.getElementById("hud-fps");

function tick(now) {
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  fpsAcc += dt;
  fpsFrames++;
  if (fpsAcc >= 0.5) {
    hudFps.textContent = String(Math.round(fpsFrames / fpsAcc));
    fpsAcc = 0;
    fpsFrames = 0;
  }

  const t = now / 1000;
  const p = renderer.params;

  // 1. Breathing (slow natural ~3.8s cycle)
  const autoBreath = state.autoMotion ? 0.5 + 0.5 * Math.sin(t * 1.65) : 0;
  p.breath = autoBreath;

  // 2. Idle gentle head sway + mouse tracking + manual sliders
  const idleHeadX = state.autoMotion
    ? Math.sin(t * 0.55) * 0.16 + Math.sin(t * 1.15) * 0.06
    : 0;
  const idleHeadY = state.autoMotion
    ? Math.sin(t * 0.42 + 1.0) * 0.10 + Math.cos(t * 0.9) * 0.04
    : 0;
  const idleHeadZ = state.autoMotion
    ? Math.sin(t * 0.48 + 0.4) * 0.20 + Math.sin(t * 1.05) * 0.06
    : 0;

  const trackHeadX = state.mouseTrack ? state.mouseNdcX * 0.48 : 0;
  const trackHeadY = state.mouseTrack ? state.mouseNdcY * 0.34 : 0;
  const trackHeadZ = state.mouseTrack ? state.mouseNdcX * 0.24 : 0;

  const targetHeadX = Math.max(-1, Math.min(1, idleHeadX + trackHeadX + state.manualHeadX));
  const targetHeadY = Math.max(-1, Math.min(1, idleHeadY + trackHeadY + state.manualHeadY));
  const targetHeadZ = Math.max(-1, Math.min(1, idleHeadZ + trackHeadZ + state.manualHeadZ + state.exprVals.headTiltBias));

  const smoothHead = 1 - Math.exp(-7.5 * dt);
  p.headX += (targetHeadX - p.headX) * smoothHead;
  p.headY += (targetHeadY - p.headY) * smoothHead;
  p.headZ += (targetHeadZ - p.headZ) * smoothHead;

  // 3. Eye gaze tracking (faster than head!)
  const idleEyeX = state.autoMotion ? Math.sin(t * 0.72 + 0.5) * 0.22 : 0;
  const idleEyeY = state.autoMotion ? Math.cos(t * 0.58) * 0.12 : 0;
  const targetEyeX = Math.max(-1, Math.min(1, (state.mouseTrack ? state.mouseNdcX * 0.85 : idleEyeX) + state.manualHeadX * 0.5));
  const targetEyeY = Math.max(-1, Math.min(1, (state.mouseTrack ? state.mouseNdcY * 0.72 : idleEyeY) + state.manualHeadY * 0.5));
  const smoothEye = 1 - Math.exp(-15.0 * dt);
  p.eyeX += (targetEyeX - p.eyeX) * smoothEye;
  p.eyeY += (targetEyeY - p.eyeY) * smoothEye;

  // 4. Natural blinking (independent L/R so Wink keeps winking eye closed cleanly!)
  let blinkVal = 0;
  if (state.autoMotion && state.blinkPhase < 0) {
    state.blinkTimer -= dt;
    if (state.blinkTimer <= 0) {
      state.blinkPhase = 0;
      state.blinkTimer = Math.random() < 0.18 ? 0.28 : 2.4 + Math.random() * 3.0;
    }
  }
  if (state.blinkPhase >= 0) {
    state.blinkPhase += dt / state.blinkDuration;
    if (state.blinkPhase >= 1) {
      state.blinkPhase = -1;
      blinkVal = 0;
    } else if (state.blinkPhase < 0.38) {
      blinkVal = state.blinkPhase / 0.38;
    } else if (state.blinkPhase < 0.52) {
      blinkVal = 1.0;
    } else {
      blinkVal = 1.0 - (state.blinkPhase - 0.52) / 0.48;
    }
  }
  p.blinkL = blinkVal;
  p.blinkR = blinkVal;

  // 5. Expression targets (TRUE one-eye Wink + mutually exclusive clean transitions!)
  const targets = { happyL: 0, happyR: 0, mouthSmile: 0, blush: 0, surprised: 0, sleepy: 0, headTiltBias: 0 };
  if (state.expr === "happy") {
    targets.happyL = 1;
    targets.happyR = 1;
    targets.mouthSmile = 1;
    targets.blush = 0.6;
  } else if (state.expr === "shy") {
    targets.blush = 1.0;
    targets.sleepy = 0.16;
  } else if (state.expr === "surprised") {
    targets.surprised = 1.0;
  } else if (state.expr === "sleepy") {
    targets.sleepy = 1.0;
  } else if (state.expr === "wink") {
    // True anime wink: viewer-left eye curved happy (^), viewer-right eye wide open & tracking!
    targets.happyL = 1;
    targets.happyR = 0;
    targets.mouthSmile = 0.85;
    targets.blush = 0.45;
    targets.headTiltBias = -0.22;
  }
  const smoothExpr = 1 - Math.exp(-12.0 * dt);
  for (const k of Object.keys(targets)) {
    state.exprVals[k] += (targets[k] - state.exprVals[k]) * smoothExpr;
  }
  p.happyL = state.exprVals.happyL;
  p.happyR = state.exprVals.happyR;
  p.mouthSmile = state.exprVals.mouthSmile;
  p.blush = state.exprVals.blush;
  p.surprised = state.exprVals.surprised;
  p.sleepy = state.exprVals.sleepy;

  // 6. Lip-Sync update
  const ls = lipSync.update(dt);
  p.mouthOpen = Math.max(ls.mouthOpen, state.manualMouth);
  p.mouthRound = ls.mouthRound;

  elVowelChip.textContent = state.manualMouth > 0.1 ? "あ" : ls.vowelLabel;
  elVolumeBar.style.width = `${Math.min(100, Math.round(p.mouthOpen * 100))}%`;

  // 7. Explode animation
  state.explodeVal += (state.explodeTarget - state.explodeVal) * (1 - Math.exp(-7.0 * dt));
  p.explode = state.explodeVal;

  renderer.render(dt);
  requestAnimationFrame(tick);
}

// Boot
async function boot() {
  try {
    const {id,models,rig}=await chooseModel();
    modelId=id;
    document.getElementById('edit-face').href='/edit.html?model='+id;
    document.getElementById('open-home').href='/home.html?model='+id;
    for(const model of models) modelSelect.add(new Option(model.name,model.id));
    modelSelect.value=id;
    await renderer.loadRig(rig);
    const prefs=JSON.parse(localStorage.getItem("luna.layers."+id)||"{}");
    for(const {cfg} of renderer.layerList) cfg.visible=prefs[cfg.id]??cfg.visible;
    try {
      applyProfile(renderer,await loadProfile(id,urlParams.get('obs')==='1'?new URLSearchParams(location.hash.slice(1)).get('face'):null));
    } catch {
      applyProfile(renderer,profile(id));
      elStatus.textContent='表情設定を読めないため標準設定を使用中';
    }
    setupFluid(renderer,modelId,urlParams.get("obs")==="1");
    buildLayerList();
    document.body.dataset.modelReady = id;
    requestAnimationFrame(tick);
  } catch (err) {
    console.error(err);
    elStatus.textContent = `モデル読込エラー: ${err.message}`;
  }
}

boot();
