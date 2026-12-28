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

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export class LipSyncEngine {
  constructor() {
    this.ctx = null;
    this.analyser = null;
    this.sourceNode = null;
    this.gainNode = null;
    this.audioEl = new Audio();
    this.audioEl.crossOrigin = "anonymous";
    this.mediaElSource = null;

    this.freqData = null;
    this.timeData = null;

    this.mouthOpen = 0;
    this.mouthRound = 0;
    this.volume = 0;
    this.vowelLabel = "閉";
    this.isPlaying = false;

    // Sensitivity & smoothing controls
    this.sensitivity = 2.4;
    this.noiseFloor = 0.015;
    this.smoothing = 0.28;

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
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.45;
      this.gainNode = this.ctx.createGain();

      this.mediaElSource = this.ctx.createMediaElementSource(this.audioEl);
      this.mediaElSource.connect(this.analyser);
      this.analyser.connect(this.gainNode);
      this.gainNode.connect(this.ctx.destination);

      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
      this.timeData = new Float32Array(this.analyser.fftSize);
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume();
    }
  }

  /**
   * Load an audio Blob or File and play it immediately.
   */
  async playBlob(blob, autoplay = true) {
    this._ensureAudioContext();
    if (this.currentObjectUrl) {
      URL.revokeObjectURL(this.currentObjectUrl);
    }
    this.currentObjectUrl = URL.createObjectURL(blob);
    this.audioEl.src = this.currentObjectUrl;
    this.audioEl.currentTime = 0;
    if (autoplay) {
      await this.audioEl.play();
    }
    return this.currentObjectUrl;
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
      this.demoActive = true;
      this.demoStartTime = performance.now();
      this.demoEndTime = this.demoStartTime + Math.max(1500, cleanText.length * 170);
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

  /**
   * Silent visual cadence test (lets you verify A/O/closed lip-sync immediately).
   */
  startDemoSpeech(durationSec = 4.0) {
    this.demoActive = true;
    this.demoStartTime = performance.now();
    this.demoEndTime = this.demoStartTime + durationSec * 1000;
    this._emitStatus("リップシンク・テスト再生中");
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
    let targetOpen = 0;
    let targetRound = 0;

    if (this.isPlaying && this.analyser && this.timeData && this.freqData) {
      this.analyser.getFloatTimeDomainData(this.timeData);
      this.analyser.getByteFrequencyData(this.freqData);

      // Compute RMS volume
      let sumSq = 0;
      for (let i = 0; i < this.timeData.length; i++) {
        const s = this.timeData[i];
        sumSq += s * s;
      }
      const rms = Math.sqrt(sumSq / this.timeData.length);
      this.volume = rms;

      if (rms > this.noiseFloor) {
        const norm = clamp((rms - this.noiseFloor) * this.sensitivity * 3.8, 0, 1);
        targetOpen = Math.pow(norm, 0.78);

        // Estimate vowel roundness (O/U have stronger low F1+F2 200..900Hz vs A/E/I 900..3000Hz)
        const sampleRate = this.ctx ? this.ctx.sampleRate : 44100;
        const binHz = sampleRate / this.analyser.fftSize;
        const lowStart = Math.max(1, Math.floor(180 / binHz));
        const lowEnd = Math.floor(850 / binHz);
        const midEnd = Math.floor(2600 / binHz);

        let lowEnergy = 0;
        let midEnergy = 0;
        for (let i = lowStart; i < lowEnd && i < this.freqData.length; i++) {
          lowEnergy += this.freqData[i];
        }
        for (let i = lowEnd; i < midEnd && i < this.freqData.length; i++) {
          midEnergy += this.freqData[i];
        }
        const ratio = lowEnergy / Math.max(1, lowEnergy + midEnergy);
        // Higher low-frequency dominance -> rounded O/U mouth shape
        targetRound = clamp((ratio - 0.38) * 3.1, 0, 1);
      }
    } else if (this.demoActive) {
      const now = performance.now();
      if (now >= this.demoEndTime) {
        this.demoActive = false;
        this._emitStatus("待機中");
      } else {
        const t = (now - this.demoStartTime) / 1000;
        // Natural Japanese syllable envelope (~4-6 syllables/sec)
        const env =
          0.5 +
          0.35 * Math.sin(t * 14.5) +
          0.25 * Math.sin(t * 9.2 + 1.1) +
          0.18 * Math.cos(t * 21.0);
        const pauseGate = Math.sin(t * 2.1) > -0.78 ? 1 : 0;
        targetOpen = clamp(env * pauseGate, 0, 1);
        targetRound = clamp(0.5 + 0.5 * Math.sin(t * 4.7 + 0.6), 0, 1);
        this.volume = targetOpen * 0.2;
      }
    } else {
      this.volume = 0;
    }

    // Smooth attack (fast open) / release (smooth close)
    const rate = targetOpen > this.mouthOpen ? 18.0 : 12.0;
    const alpha = 1 - Math.exp(-rate * Math.min(dt, 0.05));
    this.mouthOpen += (targetOpen - this.mouthOpen) * alpha;
    this.mouthRound += (targetRound - this.mouthRound) * (1 - Math.exp(-10.0 * Math.min(dt, 0.05)));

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
