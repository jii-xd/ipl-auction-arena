const MUTE_KEY = 'arena-sfx-muted';

let audioCtx = null;
let masterGainNode = null;
const playedSoundIds = new Set();

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function getOutputNode(ctx) {
  if (masterGainNode) return masterGainNode;
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.setValueAtTime(-10, ctx.currentTime);
  compressor.knee.setValueAtTime(12, ctx.currentTime);
  compressor.ratio.setValueAtTime(8, ctx.currentTime);
  compressor.attack.setValueAtTime(0.002, ctx.currentTime);
  compressor.release.setValueAtTime(0.15, ctx.currentTime);

  const master = ctx.createGain();
  master.gain.setValueAtTime(1.15, ctx.currentTime);

  master.connect(compressor);
  compressor.connect(ctx.destination);
  masterGainNode = master;
  return masterGainNode;
}

export function isSfxMuted() {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSfxMuted(muted) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    }
  } catch {
    // Ignore storage restriction
  }
}

export function unlockSfx() {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

function rememberSoundKey(key) {
  if (!key) return true;
  if (playedSoundIds.has(key)) return false;
  playedSoundIds.add(key);
  if (playedSoundIds.size > 140) {
    const first = playedSoundIds.values().next().value;
    playedSoundIds.delete(first);
  }
  return true;
}

function playTone(
  ctx,
  { freq, endFreq = null, type = 'triangle', startOffset = 0, duration = 0.14, gain = 0.32 }
) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const vol = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
  }
  vol.gain.setValueAtTime(0.001, now);
  vol.gain.exponentialRampToValueAtTime(gain, now + 0.01);
  vol.gain.exponentialRampToValueAtTime(0.001, now + duration);

  osc.connect(vol);
  vol.connect(getOutputNode(ctx));
  osc.start(now);
  osc.stop(now + duration + 0.025);
}

function playMetallicNoise(ctx, { startOffset = 0, duration = 0.055, gain = 0.25, highpassHz = 2800 }) {
  const sampleCount = Math.floor(ctx.sampleRate * duration);
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < sampleCount; i += 1) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleCount * 0.35));
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.setValueAtTime(highpassHz, ctx.currentTime + startOffset);

  const vol = ctx.createGain();
  const now = ctx.currentTime + startOffset;
  vol.gain.setValueAtTime(gain, now);
  vol.gain.exponentialRampToValueAtTime(0.001, now + duration);

  src.connect(filter);
  filter.connect(vol);
  vol.connect(getOutputNode(ctx));
  src.start(now);
  src.stop(now + duration + 0.02);
}

/**
 * Punchy, tactile bid confirmation chime.
 */
export function playBidSfx(dedupeKey = null) {
  if (isSfxMuted() || !rememberSoundKey(dedupeKey)) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, { freq: 520, endFreq: 780, type: 'triangle', startOffset: 0, duration: 0.08, gain: 0.36 });
  playTone(ctx, { freq: 880, endFreq: 1175, type: 'sine', startOffset: 0.04, duration: 0.11, gain: 0.3 });
}

/**
 * Loud, urgent alert beep for final 5..1 seconds when a player has no bids (going UNSOLD).
 */
export function playCountdownBeepSfx(dedupeKey = null, secondLeft = 5) {
  if (isSfxMuted() || !rememberSoundKey(dedupeKey)) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  const isFinal = secondLeft <= 1;
  const baseFreq = isFinal ? 1320 : secondLeft === 2 ? 1120 : 940;
  playTone(ctx, {
    freq: baseFreq,
    endFreq: baseFreq * 0.94,
    type: 'square',
    startOffset: 0,
    duration: isFinal ? 0.22 : 0.12,
    gain: isFinal ? 0.38 : 0.3
  });
  playTone(ctx, {
    freq: baseFreq * 1.5,
    type: 'triangle',
    startOffset: 0,
    duration: isFinal ? 0.2 : 0.1,
    gain: 0.2
  });
}

/**
 * Loud, unmistakable glowing radar chime when the 5-second "DO YOU WANT TO USE RTM?" prompt starts.
 */
export function playRtmPromptSfx(dedupeKey = null) {
  if (isSfxMuted() || !rememberSoundKey(dedupeKey)) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, { freq: 784, type: 'square', startOffset: 0, duration: 0.1, gain: 0.26 });
  playTone(ctx, { freq: 1046.5, type: 'triangle', startOffset: 0.085, duration: 0.11, gain: 0.36 });
  playTone(ctx, { freq: 1318.5, type: 'triangle', startOffset: 0.17, duration: 0.14, gain: 0.36 });
  playTone(ctx, { freq: 1568, type: 'sine', startOffset: 0.25, duration: 0.28, gain: 0.38 });
}

/**
 * Loud celebratory gavel strike + cash-register "cha-ching" coin settling shimmer when SOLD.
 */
export function playSoldSfx(dedupeKey = null) {
  if (isSfxMuted() || !rememberSoundKey(dedupeKey)) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  // Crisp wooden gavel thump
  playTone(ctx, { freq: 190, endFreq: 68, type: 'triangle', startOffset: 0, duration: 0.12, gain: 0.55 });
  // Cash register drawer latch + mechanical snap ("cha-")
  playMetallicNoise(ctx, { startOffset: 0.09, duration: 0.06, gain: 0.35, highpassHz: 2400 });
  playTone(ctx, { freq: 1480, type: 'triangle', startOffset: 0.1, duration: 0.07, gain: 0.34 });
  // Bright shimmering bell ring ("-CHING!") + settling coins
  playTone(ctx, { freq: 2093, type: 'sine', startOffset: 0.16, duration: 0.42, gain: 0.42 });
  playTone(ctx, { freq: 2637, type: 'sine', startOffset: 0.16, duration: 0.48, gain: 0.34 });
  playTone(ctx, { freq: 3136, type: 'triangle', startOffset: 0.22, duration: 0.42, gain: 0.24 });
  // Extra coin clinks settling on the table
  playTone(ctx, { freq: 1760, type: 'sine', startOffset: 0.32, duration: 0.18, gain: 0.24 });
  playTone(ctx, { freq: 2349, type: 'sine', startOffset: 0.4, duration: 0.24, gain: 0.22 });
}

/**
 * Loud unmistakable "game lost" / sad descending horn buzzer when a player goes UNSOLD.
 */
export function playUnsoldSfx(dedupeKey = null) {
  if (isSfxMuted() || !rememberSoundKey(dedupeKey)) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  // Classic 4-step descending "waa-waa-waa-waaaaah" game-over brass fall
  playTone(ctx, { freq: 349.23, endFreq: 329.63, type: 'sawtooth', startOffset: 0, duration: 0.18, gain: 0.28 });
  playTone(ctx, { freq: 311.13, endFreq: 293.66, type: 'sawtooth', startOffset: 0.19, duration: 0.18, gain: 0.28 });
  playTone(ctx, { freq: 277.18, endFreq: 261.63, type: 'sawtooth', startOffset: 0.38, duration: 0.18, gain: 0.28 });
  playTone(ctx, { freq: 246.94, endFreq: 138, type: 'sawtooth', startOffset: 0.57, duration: 0.48, gain: 0.34 });
  playTone(ctx, { freq: 123.47, endFreq: 69, type: 'triangle', startOffset: 0.57, duration: 0.48, gain: 0.38 });
}
