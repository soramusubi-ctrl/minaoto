const STORAGE_KEY = "mizuoto.keyboard.state";

const keyboardLayout = [
  ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
  ["Z", "X", "C", "V", "B", "N", "M", "Backspace"],
  ["Space", "Enter"]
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
    const now = this.context.currentTime;
    const pitch = pitchForKey(key);
    const duration = 0.58 + this.reverb * 0.18;

    const osc = this.context.createOscillator();
    const overtone = this.context.createOscillator();
    const noise = this.createNoise(0.09);
    const dropGain = this.context.createGain();
    const toneGain = this.context.createGain();
    const noiseGain = this.context.createGain();
    const voiceGain = this.context.createGain();
    const filter = this.context.createBiquadFilter();

    osc.type = "sine";
    overtone.type = "triangle";
    osc.frequency.setValueAtTime(pitch * 1.86, now);
    osc.frequency.exponentialRampToValueAtTime(pitch, now + 0.17);
    overtone.frequency.setValueAtTime(pitch * 2.72, now);
    overtone.frequency.exponentialRampToValueAtTime(pitch * 1.42, now + 0.13);

    filter.type = "bandpass";
    filter.frequency.setValueAtTime(880 + pitch * 1.4, now);
    filter.Q.value = 6.5;

    dropGain.gain.setValueAtTime(0.0001, now);
    dropGain.gain.exponentialRampToValueAtTime(0.42, now + 0.012);
    dropGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    toneGain.gain.setValueAtTime(0.0001, now);
    toneGain.gain.exponentialRampToValueAtTime(0.12, now + 0.02);
    toneGain.gain.exponentialRampToValueAtTime(0.0001, now + duration * 0.72);

    noiseGain.gain.setValueAtTime(0.0001, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.045, now + 0.006);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);

    voiceGain.gain.value = 0.22;

    osc.connect(dropGain);
    overtone.connect(toneGain);
    noise.connect(filter);
    filter.connect(noiseGain);
    dropGain.connect(voiceGain);
    toneGain.connect(voiceGain);
    noiseGain.connect(voiceGain);
    voiceGain.connect(this.master);
    voiceGain.connect(this.delay);

    osc.start(now);
    overtone.start(now);
    noise.start(now);
    osc.stop(now + duration + 0.02);
    overtone.stop(now + duration + 0.02);
    noise.stop(now + 0.14);

    osc.addEventListener("ended", () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    });
  }

  createNoise(duration) {
    const sampleRate = this.context.sampleRate;
    const frameCount = Math.floor(sampleRate * duration);
    const buffer = this.context.createBuffer(1, frameCount, sampleRate);
    const output = buffer.getChannelData(0);

    for (let i = 0; i < frameCount; i += 1) {
      output[i] = (Math.random() * 2 - 1) * (1 - i / frameCount);
    }

    const source = this.context.createBufferSource();
    source.buffer = buffer;
    return source;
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

function pitchForKey(key) {
  const normalized = key.toUpperCase();
  let hash = 0;
  for (let i = 0; i < normalized.length; i += 1) {
    hash = (hash * 31 + normalized.charCodeAt(i)) % 997;
  }
  const scale = [0, 2, 4, 7, 9, 12, 14, 16];
  const note = scale[hash % scale.length];
  const octaveShift = Math.floor(hash % 3) * 12;
  return 174.61 * 2 ** ((note + octaveShift) / 12);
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
