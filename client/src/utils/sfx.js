const MUTE_KEY = 'arena-sfx-muted';

let audioCtx = null;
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
  if (playedSoundIds.size > 120) {
    const first = playedSoundIds.values().next().value;
    playedSoundIds.delete(first);
  }
  return true;
}

function playTone(ctx, { freq, endFreq = null, type = 'triangle', startOffset = 0, duration = 0.12, gain = 0.16 }) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const vol = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
  }
  vol.gain.setValueAtTime(0.001, now);
  vol.gain.exponentialRampToValueAtTime(gain, now + 0.012);
  vol.gain.exponentialRampToValueAtTime(0.0008, now + duration);

  osc.connect(vol);
  vol.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

/**
 * Crisp upward chime when placing or receiving a live bid.
 */
export function playBidSfx(dedupeKey = null) {
  if (isSfxMuted() || !rememberSoundKey(dedupeKey)) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, { freq: 560, endFreq: 760, type: 'triangle', startOffset: 0, duration: 0.08, gain: 0.16 });
  playTone(ctx, { freq: 840, endFreq: 960, type: 'sine', startOffset: 0.045, duration: 0.09, gain: 0.12 });
}

/**
 * Urgent alert beep for final 5..1 seconds when a player has no bids (about to go UNSOLD).
 */
export function playCountdownBeepSfx(dedupeKey = null, secondLeft = 5) {
  if (isSfxMuted() || !rememberSoundKey(dedupeKey)) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  const isFinal = secondLeft <= 1;
  playTone(ctx, {
    freq: isFinal ? 1120 : 860,
    endFreq: isFinal ? 980 : 820,
    type: 'square',
    startOffset: 0,
    duration: isFinal ? 0.16 : 0.09,
    gain: isFinal ? 0.14 : 0.1
  });
}

/**
 * Distinct glowing radar chime when the 5-second "DO YOU WANT TO USE RTM?" prompt starts.
 */
export function playRtmPromptSfx(dedupeKey = null) {
  if (isSfxMuted() || !rememberSoundKey(dedupeKey)) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, { freq: 740, type: 'sine', startOffset: 0, duration: 0.1, gain: 0.16 });
  playTone(ctx, { freq: 988, type: 'sine', startOffset: 0.09, duration: 0.1, gain: 0.16 });
  playTone(ctx, { freq: 1318, type: 'triangle', startOffset: 0.18, duration: 0.2, gain: 0.18 });
}

/**
 * Celebratory gavel strike + ascending gold triad when a player is SOLD.
 */
export function playSoldSfx(dedupeKey = null) {
  if (isSfxMuted() || !rememberSoundKey(dedupeKey)) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  // Gavel knock
  playTone(ctx, { freq: 170, endFreq: 75, type: 'triangle', startOffset: 0, duration: 0.11, gain: 0.24 });
  // Winning chime chord (C5 -> E5 -> G5 -> C6)
  playTone(ctx, { freq: 523.25, type: 'triangle', startOffset: 0.07, duration: 0.16, gain: 0.15 });
  playTone(ctx, { freq: 659.25, type: 'triangle', startOffset: 0.14, duration: 0.18, gain: 0.15 });
  playTone(ctx, { freq: 783.99, type: 'triangle', startOffset: 0.21, duration: 0.22, gain: 0.16 });
  playTone(ctx, { freq: 1046.5, type: 'sine', startOffset: 0.28, duration: 0.32, gain: 0.17 });
}

/**
 * Low descending two-tone gavel signal when a player goes UNSOLD.
 */
export function playUnsoldSfx(dedupeKey = null) {
  if (isSfxMuted() || !rememberSoundKey(dedupeKey)) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  playTone(ctx, { freq: 310, endFreq: 230, type: 'sawtooth', startOffset: 0, duration: 0.14, gain: 0.1 });
  playTone(ctx, { freq: 210, endFreq: 135, type: 'triangle', startOffset: 0.12, duration: 0.22, gain: 0.18 });
}
