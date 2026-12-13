/** Tiny WebAudio synth for retro game sound effects. No audio files needed. */

export type SfxName =
  | 'click'
  | 'catch'
  | 'miss'
  | 'hit'
  | 'shoot'
  | 'boom'
  | 'eat'
  | 'levelup'
  | 'gameover';

const MUTE_KEY = 'chatterlite_games_muted_v1';

let audioCtx: AudioContext | null = null;
let muted = false;
try {
  muted = localStorage.getItem(MUTE_KEY) === '1';
} catch {
  muted = false;
}

export function isGameSoundMuted(): boolean {
  return muted;
}

export function setGameSoundMuted(next: boolean): void {
  muted = next;
  try {
    localStorage.setItem(MUTE_KEY, next ? '1' : '0');
  } catch {
    // Storage may be unavailable (private mode); the setting just won't persist.
  }
}

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function tone(
  freq: number,
  duration: number,
  type: OscillatorType = 'square',
  volume = 0.05,
  slideTo?: number,
  delay = 0
) {
  const ctx = getContext();
  if (!ctx) return;
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), start + duration);
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

function noise(duration: number, volume = 0.06, delay = 0) {
  const ctx = getContext();
  if (!ctx) return;
  const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / length);
  }
  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  source.buffer = buffer;
  gain.gain.value = volume;
  source.connect(gain);
  gain.connect(ctx.destination);
  source.start(ctx.currentTime + delay);
}

export function playSfx(name: SfxName): void {
  if (muted) return;
  switch (name) {
    case 'click':
      tone(520, 0.05, 'square', 0.03);
      break;
    case 'catch':
      tone(880, 0.07, 'square', 0.04);
      tone(1320, 0.09, 'square', 0.04, undefined, 0.06);
      break;
    case 'miss':
      tone(220, 0.18, 'triangle', 0.06, 110);
      break;
    case 'hit':
      noise(0.25, 0.08);
      tone(160, 0.25, 'sawtooth', 0.06, 50);
      break;
    case 'shoot':
      tone(900, 0.08, 'square', 0.025, 300);
      break;
    case 'boom':
      noise(0.22, 0.07);
      tone(120, 0.2, 'square', 0.04, 40);
      break;
    case 'eat':
      tone(440, 0.05, 'square', 0.04);
      tone(660, 0.07, 'square', 0.04, undefined, 0.05);
      break;
    case 'levelup':
      tone(523, 0.1, 'square', 0.04);
      tone(659, 0.1, 'square', 0.04, undefined, 0.1);
      tone(784, 0.16, 'square', 0.04, undefined, 0.2);
      break;
    case 'gameover':
      tone(392, 0.18, 'triangle', 0.06);
      tone(330, 0.18, 'triangle', 0.06, undefined, 0.18);
      tone(262, 0.35, 'triangle', 0.06, 131, 0.36);
      break;
  }
}
