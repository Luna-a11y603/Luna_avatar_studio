// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
/**
 * Real-Time TTS & Audio Lip-Sync Engine
 *
 * Drives smooth mouthOpen (0..1) and mouthRound (0..1, A/E vs O/U vowel)
 * from:
 *   1. OpenAI-compatible /v1/audio/speech endpoint (via /api/tts proxy)
 *   2. Uploaded / dropped audio files (.wav, .mp3, .ogg, .m4a)
 *   3. Built-in synthetic Japanese speech-cadence test / Web Speech API fallback
 */

import { fromSound, fromText, mouthAt } from "./mouth.js";

// A tenth of a second of quiet, played in a tap so the phone lets the element play later.
function silence() {
  const rate = 8000, samples = rate / 10, view = new DataView(new ArrayBuffer(44 + samples * 2));
  const text = (at, word) => [...word].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF"); view.setUint32(4, 36 + samples * 2, true); text(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true);
  view.setUint16(34, 16, true); text(36, "data"); view.setUint32(40, samples * 2, true);
  return "data:audio/wav;base64," + btoa(String.fromCharCode(...new Uint8Array(view.buffer)));
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export class LipSyncEngine {
  constructor() {
    this.ctx = null;
    this.sourceNode = null;
    this.gainNode = null;
    this.audioEl = new Audio();
    this.audioEl.crossOrigin = "anonymous";
    this.mediaElSource = null;
    this.clip = null;
    this.log = null; // set by a page to see what playback does

    this.track = null; // how the mouth moves for what is playing now

    this.mouthOpen = 0;
    this.mouthRound = 0;
    this.volume = 0;
    this.vowelLabel = "閉";
    this.isPlaying = false;

    this.sensitivity = 2.4; // 2.4 = as analysed

    // Optional synthetic demo mode (for quick testing without audio files)
    this.demoActive = false;
    this.demoEndTime = 0;
    this.demoStartTime = 0;

    // Last loaded blob URL
    this.currentObjectUrl = null;
    this.onStatusChange = null;

    this.audioEl.addEventListener("play", () => {
      this.isPlaying = true;
      this.demoActive = false;
      this._emitStatus("再生中（リップシンク連動）");
    });
    this.audioEl.addEventListener("pause", () => {
      this.isPlaying = false;
      this._emitStatus("一時停止");
    });
    this.audioEl.addEventListener("ended", () => {
      this.isPlaying = false;
      this._emitStatus("再生完了");
    });
  }

  _emitStatus(msg) {
    if (this.onStatusChange) this.onStatusChange(msg, this.isPlaying);
  }

  _ensureAudioContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      this.gainNode = this.ctx.createGain();
      this.gainNode.connect(this.ctx.destination);
    }
    // Safari pauses ("suspended") or, after a call or the microphone, "interrupted".
    if (this.ctx.state !== "running") this.ctx.resume().catch(() => {});
  }

  // Wire the <audio> element in only when it is used: iPhone Safari has gone quiet with it attached.
  _ensureElementSource() {
    this._ensureAudioContext();
    if (!this.mediaElSource) {
      this.mediaElSource = this.ctx.createMediaElementSource(this.audioEl);
      this.mediaElSource.connect(this.gainNode);
    }
  }

  /**
   * Load an audio Blob or File and play it immediately.
   */
  async playBlob(blob, autoplay = true) {
    this._ensureElementSource();
    if (this.currentObjectUrl) {
      URL.revokeObjectURL(this.currentObjectUrl);
    }
    this.track = null;
    this.audioEl.pause();
    const url = (this.currentObjectUrl = URL.createObjectURL(blob));
    let track = null;
    try {
      track = this._analyse(await this.ctx.decodeAudioData(await blob.arrayBuffer()));
    } catch {
      // The browser may still play it; the mouth then stays closed.
    }
    if (this.currentObjectUrl !== url) return url; // replaced while decoding
    this.track = track;
    this.audioEl.src = this.currentObjectUrl;
    this.audioEl.currentTime = 0;
    if (autoplay) {
      await this.audioEl.play();
    }
    return this.currentObjectUrl;
  }

  _analyse(buffer) {
    return fromSound(buffer.getChannelData(0), buffer.sampleRate);
  }

  /** Call from a tap, so that phones let later clips play. */
  unlock() {
    this._ensureAudioContext();
    // Phones let a page play sound later only through an element it has played in a tap.
    if (!this.voiceEl) {
      this.voiceEl = new Audio();
      this.voiceEl.preload = "auto";
      this.voiceEl.playsInline = true;
    }
    if (!this.voiceBlessed && !this.clip) {
      this.voiceBlessed = true;
      this.voiceEl.src = this.quiet ??= silence();
      // Replacing it with a voice at once also aborts this; that still counts as played.
      this.voiceEl.play().then(
        () => this.log?.("unlock ok"),
        (e) => {
          this.log?.(`unlock ${e.name}`);
          if (e.name === "NotAllowedError") this.voiceBlessed = false;
        },
      );
    }
  }

  /**
   * Play one short recording and resolve when it ends or is replaced. Only one clip sounds at a time.
   * It plays through an <audio> element rather than Web Audio: iPhone Safari stops a Web Audio
   * context after the microphone or a while in the background, and mutes it with the ring switch.
   */
  playClip(bytes) {
    this.unlock();
    this.stopClip();
    const el = this.voiceEl;
    const url = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
    this.demoActive = false;
    this.isPlaying = true;
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (error) => {
        if (done) return;
        done = true;
        el.removeEventListener("ended", ended);
        el.removeEventListener("error", failed);
        URL.revokeObjectURL(url);
        if (this.clip === clip) {
          this.clip = null;
          this.isPlaying = false;
        }
        error ? reject(error) : resolve();
      };
      const ended = () => {
        this.log?.("ended");
        finish();
      };
      const failed = (e) => {
        this.log?.(`play ${e?.name ?? "error"} ${e?.message ?? el.error?.code ?? ""}`);
        finish(new Error("再生できません"));
      };
      const clip = (this.clip = { el, finish, track: null });
      el.addEventListener("ended", ended);
      el.addEventListener("error", failed);
      el.src = url;
      // Start in the same turn as the tap that asked for it, before the slow part.
      el.play().then(() => this.log?.(`play ok ctx=${this.ctx.state}`), failed);
      // Decoding empties the buffer it is given, so keep the caller's copy.
      this.ctx
        .decodeAudioData(bytes.slice(0))
        .then((buffer) => (clip.track = this._analyse(buffer)))
        .catch(() => {}); // It still plays; the mouth then stays closed.
    });
  }

  stopClip() {
    const clip = this.clip;
    this.demoActive = false;
    if (!clip) return;
    clip.el.pause();
    clip.finish();
  }

  /**
   * Call an OpenAI-compatible TTS endpoint through /api/tts proxy
   * and immediately play + lip-sync.
   */
  async speakViaTTS({ endpoint, text, model = "", voice = "default", speed = 1.0, apiKey = "" }) {
    const cleanText = (text || "").trim();
    if (!cleanText) {
      throw new Error("セリフを入力してください");
    }
    this._emitStatus("TTS音声を生成中...");

    const payload = {
      model,
      input: cleanText,
      voice,
      speed: Number(speed) || 1.0,
      response_format: "wav",
    };

    const res = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        endpoint,
        api_key: apiKey,
        payload,
      }),
    });

    if (!res.ok) {
      let errMsg = `HTTP ${res.status}`;
      try {
        const j = await res.json();
        if (j.error) errMsg = j.error;
      } catch {
        // ignore parse error
      }
      this._emitStatus(`TTSエラー: ${errMsg}`);
      throw new Error(errMsg);
    }

    const blob = await res.blob();
    await this.playBlob(blob, true);
    return blob;
  }

  /**
   * Fallback: speak with browser Web Speech API + natural syllable cadence mouth motion.
   */
  speakViaBrowserTTS(text) {
    const cleanText = (text || "").trim();
    if (!cleanText) return;
    if (!("speechSynthesis" in window)) {
      this.startDemoSpeech(3.5);
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(cleanText);
    utter.lang = "ja-JP";
    utter.rate = 1.05;

    utter.onstart = () => {
      this._mime(cleanText, Math.max(1.5, cleanText.length * 0.17));
      this._emitStatus("ブラウザTTS再生中（リップシンク）");
    };
    utter.onend = () => {
      this.demoActive = false;
      this._emitStatus("再生完了");
    };
    utter.onerror = () => {
      this.demoActive = false;
      this._emitStatus("再生終了");
    };
    window.speechSynthesis.speak(utter);
  }

  /** Move the mouth to a text without sound: a test, or a line that has no recording. */
  startDemoSpeech(durationSec = 4.0, text = "こんにちは、きょうはなにをしてあそぼうか。") {
    this._mime(text, durationSec);
    this._emitStatus("リップシンク・テスト再生中");
  }

  _mime(text, seconds) {
    this.demoTrack = fromText(text, seconds);
    this.demoActive = true;
    this.demoStartTime = performance.now();
    this.demoEndTime = this.demoStartTime + seconds * 1000;
  }

  stop() {
    this.audioEl.pause();
    this.audioEl.currentTime = 0;
    this.demoActive = false;
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    this.isPlaying = false;
    this._emitStatus("停止");
  }

  /**
   * Call once per animation frame to update mouthOpen, mouthRound, volume, and vowelLabel.
   */
  update(dt) {
    let target = [0, 0];
    if (this.isPlaying) {
      // What is heard now left the program a moment ago.
      const late = this.ctx?.outputLatency || 0;
      if (this.clip) target = this.clip.track ? mouthAt(this.clip.track, this.clip.el.currentTime) : [0, 0];
      else if (this.track) target = mouthAt(this.track, this.audioEl.currentTime - late);
    } else if (this.demoActive) {
      const now = performance.now();
      if (now >= this.demoEndTime) {
        this.demoActive = false;
        this._emitStatus("待機中");
      } else {
        target = mouthAt(this.demoTrack, (now - this.demoStartTime) / 1000);
      }
    }
    const [open, round] = target;
    // The track is smooth already. This only softens stopping and switching.
    const alpha = 1 - Math.exp(-45 * Math.min(dt, 0.05));
    this.mouthOpen += (clamp((open * this.sensitivity) / 2.4, 0, 1) - this.mouthOpen) * alpha;
    // Keep the last shape while the mouth closes.
    if (open > 0.05) this.mouthRound += (round - this.mouthRound) * alpha;
    this.volume = this.mouthOpen * 0.2;

    if (this.mouthOpen < 0.08) {
      this.vowelLabel = "閉";
    } else if (this.mouthRound > 0.56) {
      this.vowelLabel = this.mouthOpen > 0.45 ? "お" : "う";
    } else {
      this.vowelLabel = this.mouthOpen > 0.52 ? "あ" : "え";
    }

    return {
      mouthOpen: this.mouthOpen,
      mouthRound: this.mouthRound,
      volume: this.volume,
      vowelLabel: this.vowelLabel,
    };
  }
}
