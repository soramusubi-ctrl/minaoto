const STORAGE_KEY = "mizuoto.keyboard.state";

const keyboardLayout = [
  ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
  ["Z", "X", "C", "V", "B", "N", "M", "Backspace"],
  ["Space", "Enter"]
];

const WATER_SAMPLE_URLS = [
  "./assets/water-drop-small.wav",
  "./assets/water-drop-stone.wav",
  "./assets/water-drop-soft.wav"
];

const defaultState = {
  text: "",
  volume: 55,
  reverb: 42,
  muted: false
};

const els = {
  canvas: document.getElementById("waterCanvas"),
  typingPad: document.getElementById("typingPad"),
  keyboard: document.getElementById("keyboard"),
  volumeRange: document.getElementById("volumeRange"),
  volumeValue: document.getElementById("volumeValue"),
  reverbRange: document.getElementById("reverbRange"),
  reverbValue: document.getElementById("reverbValue"),
  muteToggle: document.getElementById("muteToggle"),
  statusDot: document.getElementById("statusDot"),
  statusText: document.getElementById("statusText"),
  focusButton: document.getElementById("focusButton"),
  clearButton: document.getElementById("clearButton"),
  meter: document.querySelector(".meter")
};

const state = loadState();

class WaterAudio {
  constructor() {
    this.context = null;
    this.master = null;
    this.delay = null;
    this.feedback = null;
    this.reverbGain = null;
    this.activeVoices = 0;
    this.maxVoices = 12;
    this.volume = state.volume / 100;
    this.reverb = state.reverb / 100;
    this.muted = state.muted;
    this.buffers = [];
    this.bufferPromise = null;
  }

  async ensure() {
    if (!this.context) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      this.context = new AudioContext();
      this.master = this.context.createGain();
      this.master.connect(this.context.destination);

      this.delay = this.context.createDelay(1.2);
      this.feedback = this.context.createGain();
      this.reverbGain = this.context.createGain();

      this.delay.delayTime.value = 0.18;
      this.feedback.gain.value = 0.24;
      this.delay.connect(this.feedback);
      this.feedback.connect(this.delay);
      this.delay.connect(this.reverbGain);
      this.reverbGain.connect(this.master);
      this.applySettings();
      this.loadBuffers();
      setReady(true);
    }

    if (this.context.state === "suspended") {
      await this.context.resume();
    }
  }

  setVolume(value) {
    this.volume = value / 100;
    this.applySettings();
  }

  setReverb(value) {
    this.reverb = value / 100;
    this.applySettings();
  }

  setMuted(value) {
    this.muted = value;
    this.applySettings();
  }

  applySettings() {
    if (!this.master) {
      return;
    }

    const now = this.context.currentTime;
    const gain = this.muted ? 0 : this.volume;
    this.master.gain.setTargetAtTime(gain, now, 0.018);
    this.reverbGain.gain.setTargetAtTime(this.reverb * 0.34, now, 0.02);
    this.feedback.gain.setTargetAtTime(0.12 + this.reverb * 0.25, now, 0.02);
  }

  async play(key) {
    if (this.muted) {
      return;
    }

    await this.ensure();

    if (this.activeVoices >= this.maxVoices) {
      return;
    }

    this.activeVoices += 1;
    const buffers = await this.loadBuffers();
    if (buffers.length > 0) {
      this.playSample(key, buffers);
      return;
    }

    const now = this.context.currentTime;
    const profile = waterProfileForKey(key);
    const duration = 0.42 + this.reverb * 0.24;

    const splash = this.createWaterNoise(0.18, profile, "splash");
    const body = this.createWaterNoise(duration, profile, "body");
    const tail = this.createWaterNoise(duration * 0.82, profile, "tail");
    const resonance = this.context.createOscillator();
    const splashGain = this.context.createGain();
    const bodyGain = this.context.createGain();
    const tailGain = this.context.createGain();
    const resonanceGain = this.context.createGain();
    const voiceGain = this.context.createGain();
    const splashFilter = this.context.createBiquadFilter();
    const bodyFilter = this.context.createBiquadFilter();
    const tailFilter = this.context.createBiquadFilter();

    splashFilter.type = "bandpass";
    splashFilter.frequency.setValueAtTime(profile.brightness, now);
    splashFilter.Q.value = 1.2;

    bodyFilter.type = "lowpass";
    bodyFilter.frequency.setValueAtTime(680 + profile.body * 180, now);
    bodyFilter.Q.value = 0.8;

    tailFilter.type = "bandpass";
    tailFilter.frequency.setValueAtTime(360 + profile.body * 92, now);
    tailFilter.Q.value = 0.7;

    resonance.type = "sine";
    resonance.frequency.setValueAtTime(profile.resonance * 1.012, now);
    resonance.frequency.exponentialRampToValueAtTime(profile.resonance, now + 0.11);

    splashGain.gain.setValueAtTime(0.0001, now);
    splashGain.gain.exponentialRampToValueAtTime(0.34 * profile.size, now + 0.006);
    splashGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);

    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.2 * profile.size, now + 0.018);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    tailGain.gain.setValueAtTime(0.0001, now);
    tailGain.gain.exponentialRampToValueAtTime(0.08 * profile.size, now + 0.034);
    tailGain.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.92);

    resonanceGain.gain.setValueAtTime(0.0001, now);
    resonanceGain.gain.exponentialRampToValueAtTime(0.018 * profile.size, now + 0.024);
    resonanceGain.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.55);

    voiceGain.gain.value = 0.46;

    splash.connect(splashFilter);
    splashFilter.connect(splashGain);
    body.connect(bodyFilter);
    bodyFilter.connect(bodyGain);
    tail.connect(tailFilter);
    tailFilter.connect(tailGain);
    resonance.connect(resonanceGain);
    splashGain.connect(voiceGain);
    bodyGain.connect(voiceGain);
    tailGain.connect(voiceGain);
    resonanceGain.connect(voiceGain);
    voiceGain.connect(this.master);
    voiceGain.connect(this.delay);

    splash.start(now);
    body.start(now);
    tail.start(now + 0.01);
    resonance.start(now + 0.012);
    splash.stop(now + 0.19);
    body.stop(now + duration + 0.02);
    tail.stop(now + duration);
    resonance.stop(now + duration * 0.62);

    body.addEventListener("ended", () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    });
  }

  createWaterNoise(duration, profile, mode) {
    const sampleRate = this.context.sampleRate;
    const frameCount = Math.floor(sampleRate * duration);
    const buffer = this.context.createBuffer(1, frameCount, sampleRate);
    const output = buffer.getChannelData(0);
    let smooth = 0;

    for (let i = 0; i < frameCount; i += 1) {
      const t = i / sampleRate;
      const progress = i / frameCount;
      const white = Math.random() * 2 - 1;
      smooth = smooth * 0.74 + white * 0.26;

      if (mode === "splash") {
        const slap = Math.exp(-t * 58);
        const spray = Math.exp(-t * 24) * (0.55 + Math.random() * 0.45);
        output[i] = white * slap + smooth * spray * 0.72;
        continue;
      }

      if (mode === "body") {
        const wobble = 0.72 + Math.sin(t * (38 + profile.body * 12)) * 0.18;
        const envelope = Math.exp(-t * 9.5) * (1 - progress * 0.25);
        output[i] = smooth * envelope * wobble;
        continue;
      }

      const tinyRipples = Math.sin(t * (95 + profile.body * 20)) * 0.12;
      const envelope = Math.exp(-t * 7.2) * (1 - progress);
      output[i] = (smooth + tinyRipples) * envelope * 0.48;
    }

    const source = this.context.createBufferSource();
    source.buffer = buffer;
    return source;
  }

  async loadBuffers() {
    if (this.buffers.length > 0) {
      return this.buffers;
    }

    if (!this.bufferPromise) {
      this.bufferPromise = Promise.all(
        WATER_SAMPLE_URLS.map(async (url) => {
          const response = await fetch(url);
          if (!response.ok) {
            throw new Error(`Could not load ${url}`);
          }
          const data = await response.arrayBuffer();
          return this.context.decodeAudioData(data);
        })
      )
        .then((buffers) => {
          this.buffers = buffers;
          return this.buffers;
        })
        .catch((error) => {
          console.warn("Falling back to generated water audio:", error);
          this.buffers = [];
          return this.buffers;
        });
    }

    return this.bufferPromise;
  }

  playSample(key, buffers) {
    const now = this.context.currentTime;
    const profile = waterProfileForKey(key);
    const source = this.context.createBufferSource();
    const filter = this.context.createBiquadFilter();
    const gain = this.context.createGain();
    const voiceGain = this.context.createGain();
    const index = sampleIndexForKey(key, buffers.length);

    source.buffer = buffers[index];
    source.playbackRate.value = 0.94 + profile.body * 0.1;

    filter.type = "lowpass";
    filter.frequency.setValueAtTime(2600 + profile.body * 900, now);
    filter.Q.value = 0.62;

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.66 * profile.size, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + source.buffer.duration + 0.04);

    voiceGain.gain.value = 0.58;

    source.connect(filter);
    filter.connect(gain);
    gain.connect(voiceGain);
    voiceGain.connect(this.master);
    voiceGain.connect(this.delay);

    source.start(now);
    source.addEventListener("ended", () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    });
  }
}

class WaterCanvas {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.ripples = [];
    this.pixelRatio = window.devicePixelRatio || 1;
    this.resize = this.resize.bind(this);
    this.draw = this.draw.bind(this);
    window.addEventListener("resize", this.resize);
    this.resize();
    requestAnimationFrame(this.draw);
  }

  resize() {
    this.pixelRatio = window.devicePixelRatio || 1;
    this.canvas.width = Math.floor(window.innerWidth * this.pixelRatio);
    this.canvas.height = Math.floor(window.innerHeight * this.pixelRatio);
    this.canvas.style.width = `${window.innerWidth}px`;
    this.canvas.style.height = `${window.innerHeight}px`;
    this.ctx.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
  }

  ripple(x, y, strength = 1) {
    this.ripples.push({
      x,
      y,
      radius: 4,
      alpha: 0.26,
      speed: 0.9 + Math.random() * 0.6,
      strength
    });

    if (this.ripples.length > 28) {
      this.ripples.shift();
    }
  }

  draw() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, width, height);

    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = "#d9ded1";
    ctx.beginPath();
    ctx.ellipse(width - 150, 128, 76, 18, -0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#577563";
    ctx.beginPath();
    ctx.ellipse(108, height - 64, 120, 18, 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    this.ripples = this.ripples.filter((ripple) => ripple.alpha > 0.01);
    for (const ripple of this.ripples) {
      ctx.save();
      ctx.strokeStyle = `rgba(31, 77, 90, ${ripple.alpha})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(ripple.x, ripple.y, ripple.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(ripple.x, ripple.y, ripple.radius * 0.58, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      ripple.radius += ripple.speed * ripple.strength;
      ripple.alpha *= 0.968;
    }

    requestAnimationFrame(this.draw);
  }
}

const audio = new WaterAudio();
const water = new WaterCanvas(els.canvas);

function loadState() {
  try {
    return { ...defaultState, ...JSON.parse(localStorage.getItem(STORAGE_KEY)) };
  } catch {
    return { ...defaultState };
  }
}

function saveState() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      text: els.typingPad.value,
      volume: Number(els.volumeRange.value),
      reverb: Number(els.reverbRange.value),
      muted: els.muteToggle.checked
    })
  );
}

function setReady(isReady) {
  els.statusDot.classList.toggle("ready", isReady);
  els.statusText.textContent = isReady ? "音が鳴ります" : "音の準備中";
}

function waterProfileForKey(key) {
  const normalized = key.toUpperCase();
  let hash = 0;
  for (let i = 0; i < normalized.length; i += 1) {
    hash = (hash * 31 + normalized.charCodeAt(i)) % 997;
  }

  const isWideKey = key === "Space" || key === "Enter";
  return {
    body: (hash % 17) / 17,
    brightness: 1800 + (hash % 9) * 170,
    resonance: 280 + (hash % 8) * 31,
    size: isWideKey ? 1.12 : 0.78 + (hash % 5) * 0.045
  };
}

function sampleIndexForKey(key, sampleCount) {
  const normalized = key.toUpperCase();
  let hash = 0;
  for (let i = 0; i < normalized.length; i += 1) {
    hash = (hash * 37 + normalized.charCodeAt(i)) % 997;
  }
  return hash % sampleCount;
}

function buildKeyboard() {
  els.keyboard.innerHTML = "";

  for (const row of keyboardLayout) {
    const rowEl = document.createElement("div");
    rowEl.className = "key-row";
    rowEl.style.setProperty("--columns", String(row.reduce((sum, key) => sum + keySpan(key), 0)));

    for (const key of row) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = `key ${keyClass(key)}`;
      button.dataset.key = key;
      button.textContent = keyLabel(key);
      button.addEventListener("click", () => pressVirtualKey(key, button));
      rowEl.append(button);
    }

    els.keyboard.append(rowEl);
  }
}

function keySpan(key) {
  if (key === "Space") {
    return 6;
  }
  if (key === "Backspace" || key === "Enter") {
    return 2;
  }
  return 1;
}

function keyClass(key) {
  if (key === "Space") {
    return "extra-wide";
  }
  if (key === "Backspace" || key === "Enter") {
    return "wide";
  }
  return "";
}

function keyLabel(key) {
  if (key === "Space") {
    return "空白";
  }
  if (key === "Backspace") {
    return "削除";
  }
  if (key === "Enter") {
    return "改行";
  }
  return key;
}

function pressVirtualKey(key, button) {
  els.typingPad.focus();
  const start = els.typingPad.selectionStart;
  const end = els.typingPad.selectionEnd;
  const value = els.typingPad.value;

  if (key === "Backspace") {
    if (start !== end) {
      els.typingPad.value = value.slice(0, start) + value.slice(end);
      els.typingPad.selectionStart = start;
      els.typingPad.selectionEnd = start;
    } else if (start > 0) {
      els.typingPad.value = value.slice(0, start - 1) + value.slice(end);
      els.typingPad.selectionStart = start - 1;
      els.typingPad.selectionEnd = start - 1;
    }
  } else {
    const inserted = key === "Space" ? " " : key === "Enter" ? "\n" : key.toLowerCase();
    els.typingPad.value = value.slice(0, start) + inserted + value.slice(end);
    els.typingPad.selectionStart = start + inserted.length;
    els.typingPad.selectionEnd = start + inserted.length;
  }

  handleSound(key, button);
  saveState();
}

function handleSound(key, target) {
  audio.play(key);
  activateKey(target || findKeyButton(key));
  pulseMeter();
  const rect = target ? target.getBoundingClientRect() : els.typingPad.getBoundingClientRect();
  const x = rect.left + rect.width * (0.28 + Math.random() * 0.44);
  const y = rect.top + rect.height * (0.32 + Math.random() * 0.32);
  water.ripple(x, y, key === "Space" || key === "Enter" ? 1.4 : 1);
}

function findKeyButton(key) {
  const normalized = key.length === 1 ? key.toUpperCase() : key;
  return els.keyboard.querySelector(`[data-key="${CSS.escape(normalized)}"]`);
}

function activateKey(button) {
  if (!button) {
    return;
  }
  button.classList.add("active");
  window.setTimeout(() => button.classList.remove("active"), 120);
}

function pulseMeter() {
  els.meter.classList.add("active");
  window.clearTimeout(pulseMeter.timer);
  pulseMeter.timer = window.setTimeout(() => els.meter.classList.remove("active"), 180);
}

function shouldSoundForKey(event) {
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return false;
  }
  return event.key.length === 1 || event.key === "Enter" || event.key === "Backspace" || event.key === " ";
}

function normalizeEventKey(key) {
  if (key === " ") {
    return "Space";
  }
  if (key.length === 1) {
    return key.toUpperCase();
  }
  return key;
}

function applyInitialState() {
  els.typingPad.value = state.text;
  els.volumeRange.value = state.volume;
  els.reverbRange.value = state.reverb;
  els.muteToggle.checked = state.muted;
  updateControlLabels();
  audio.setVolume(state.volume);
  audio.setReverb(state.reverb);
  audio.setMuted(state.muted);
}

function updateControlLabels() {
  els.volumeValue.textContent = `${els.volumeRange.value}%`;
  els.reverbValue.textContent = `${els.reverbRange.value}%`;
}

buildKeyboard();
applyInitialState();

els.typingPad.addEventListener("keydown", (event) => {
  if (!shouldSoundForKey(event)) {
    return;
  }
  handleSound(normalizeEventKey(event.key));
});

els.typingPad.addEventListener("input", saveState);

els.volumeRange.addEventListener("input", () => {
  updateControlLabels();
  audio.setVolume(Number(els.volumeRange.value));
  saveState();
});

els.reverbRange.addEventListener("input", () => {
  updateControlLabels();
  audio.setReverb(Number(els.reverbRange.value));
  saveState();
});

els.muteToggle.addEventListener("change", () => {
  audio.setMuted(els.muteToggle.checked);
  saveState();
});

els.focusButton.addEventListener("click", () => {
  els.typingPad.focus();
});

els.clearButton.addEventListener("click", () => {
  els.typingPad.value = "";
  els.typingPad.focus();
  saveState();
});

document.addEventListener("pointerdown", () => {
  audio.ensure();
}, { once: true });

els.typingPad.focus();
