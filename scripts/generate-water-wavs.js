const fs = require("node:fs");
const path = require("node:path");

const sampleRate = 44100;
const outDir = path.resolve(__dirname, "..", "src", "assets");

const presets = [
  {
    file: "water-drop-small.wav",
    duration: 0.42,
    impact: 1.0,
    body: 0.65,
    resonance: 392,
    splash: 0.9
  },
  {
    file: "water-drop-stone.wav",
    duration: 0.58,
    impact: 0.92,
    body: 0.9,
    resonance: 315,
    splash: 0.72
  },
  {
    file: "water-drop-soft.wav",
    duration: 0.5,
    impact: 0.72,
    body: 0.78,
    resonance: 468,
    splash: 0.55
  }
];

fs.mkdirSync(outDir, { recursive: true });

for (const preset of presets) {
  const samples = renderDrop(preset);
  const wav = encodeWav(samples);
  fs.writeFileSync(path.join(outDir, preset.file), wav);
}

function renderDrop(preset) {
  const length = Math.floor(sampleRate * preset.duration);
  const samples = new Float32Array(length);
  let low = 0;
  let mid = 0;
  let high = 0;

  const microDrops = Array.from({ length: 7 }, (_, index) => ({
    at: 0.006 + index * 0.009 + Math.random() * 0.006,
    gain: (0.32 + Math.random() * 0.42) * preset.splash,
    decay: 32 + Math.random() * 42
  }));

  for (let i = 0; i < length; i += 1) {
    const t = i / sampleRate;
    const p = i / length;
    const white = Math.random() * 2 - 1;

    low = low * 0.985 + white * 0.015;
    mid = mid * 0.82 + white * 0.18;
    high = white - mid;

    const impact = Math.exp(-t * 82) * preset.impact;
    const bowl = Math.sin(Math.PI * 2 * preset.resonance * t) * Math.exp(-t * 9.2) * 0.055;
    const bowl2 = Math.sin(Math.PI * 2 * preset.resonance * 1.52 * t) * Math.exp(-t * 12.5) * 0.026;
    const waterBody = low * Math.exp(-t * 6.2) * preset.body;
    const spray = high * Math.exp(-t * 36) * preset.splash * 0.72;
    let droplets = 0;

    for (const drop of microDrops) {
      if (t >= drop.at) {
        const dt = t - drop.at;
        droplets += (Math.random() * 2 - 1) * Math.exp(-dt * drop.decay) * drop.gain;
      }
    }

    const surface = Math.sin(t * 76 + low * 3) * Math.exp(-t * 10) * 0.035;
    const envelope = Math.max(0, 1 - p * 0.12);
    samples[i] = softLimit((impact * high * 0.55 + spray + waterBody * 0.46 + droplets * 0.18 + bowl + bowl2 + surface) * envelope);
  }

  return normalize(samples, 0.82);
}

function softLimit(value) {
  return Math.tanh(value * 1.15);
}

function normalize(samples, peak) {
  let max = 0;
  for (const sample of samples) {
    max = Math.max(max, Math.abs(sample));
  }
  if (max < 0.001) {
    return samples;
  }
  const scale = peak / max;
  for (let i = 0; i < samples.length; i += 1) {
    samples[i] *= scale;
  }
  return samples;
}

function encodeWav(samples) {
  const bytesPerSample = 2;
  const dataSize = samples.length * bytesPerSample;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * bytesPerSample, 28);
  buffer.writeUInt16LE(bytesPerSample, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < samples.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(sample * 32767), 44 + i * bytesPerSample);
  }

  return buffer;
}
