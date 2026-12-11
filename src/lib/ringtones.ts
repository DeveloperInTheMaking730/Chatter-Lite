export type RingtoneId =
  | 'chatter-chime'
  | 'classic-bell'
  | 'aurora-pulse'
  | 'bamboo-marimba'
  | 'retro-8bit'
  | 'crystal-harp'
  | 'urgent-beacon'
  | 'silent';

export type RingtoneCategory = 'Gentle' | 'Classic' | 'Playful' | 'Minimal';

interface RingNote {
  freq: number;
  start: number;
  duration: number;
  gain?: number;
  wave?: OscillatorType;
  harmonicFreq?: number;
  harmonicGain?: number;
  glideToFreq?: number;
}

export interface RingtoneDefinition {
  id: RingtoneId;
  name: string;
  category: RingtoneCategory;
  description: string;
  durationLabel: string;
  cycleMs: number;
  previewDurationMs: number;
  notes: readonly RingNote[];
}

export const DEFAULT_RINGTONE_ID: RingtoneId = 'chatter-chime';
export const DEFAULT_RINGTONE_VOLUME = 0.65;
export const MIN_RINGTONE_VOLUME = 0.1;
export const MAX_RINGTONE_VOLUME = 1.0;

export const RINGTONE_LIBRARY: readonly RingtoneDefinition[] = [
  {
    id: 'chatter-chime',
    name: 'Chatter Chime',
    category: 'Gentle',
    description: 'Bright modern bell triad with warm sustain',
    durationLabel: '2.4s',
    cycleMs: 2550,
    previewDurationMs: 1700,
    notes: [
      { freq: 587.33, start: 0.0, duration: 0.28, gain: 0.3, wave: 'sine', harmonicFreq: 1174.66, harmonicGain: 0.08 },
      { freq: 739.99, start: 0.14, duration: 0.28, gain: 0.3, wave: 'sine', harmonicFreq: 1479.98, harmonicGain: 0.08 },
      { freq: 880.0, start: 0.28, duration: 0.42, gain: 0.34, wave: 'sine', harmonicFreq: 1760.0, harmonicGain: 0.09 },
      { freq: 1174.66, start: 0.54, duration: 0.55, gain: 0.28, wave: 'triangle', harmonicFreq: 587.33, harmonicGain: 0.12 },
      { freq: 880.0, start: 1.02, duration: 0.48, gain: 0.24, wave: 'sine', harmonicFreq: 1318.51, harmonicGain: 0.07 },
    ],
  },
  {
    id: 'classic-bell',
    name: 'Classic Dual Ring',
    category: 'Classic',
    description: 'Traditional twin-tone desk telephone cadence',
    durationLabel: '2.8s',
    cycleMs: 2900,
    previewDurationMs: 1850,
    notes: [
      { freq: 440, start: 0.0, duration: 0.16, gain: 0.26, wave: 'triangle', harmonicFreq: 480, harmonicGain: 0.22 },
      { freq: 440, start: 0.19, duration: 0.16, gain: 0.26, wave: 'triangle', harmonicFreq: 480, harmonicGain: 0.22 },
      { freq: 440, start: 0.38, duration: 0.22, gain: 0.26, wave: 'triangle', harmonicFreq: 480, harmonicGain: 0.22 },
      { freq: 440, start: 0.85, duration: 0.16, gain: 0.26, wave: 'triangle', harmonicFreq: 480, harmonicGain: 0.22 },
      { freq: 440, start: 1.04, duration: 0.16, gain: 0.26, wave: 'triangle', harmonicFreq: 480, harmonicGain: 0.22 },
      { freq: 440, start: 1.23, duration: 0.24, gain: 0.26, wave: 'triangle', harmonicFreq: 480, harmonicGain: 0.22 },
    ],
  },
  {
    id: 'aurora-pulse',
    name: 'Aurora Synth',
    category: 'Gentle',
    description: 'Soft ambient chord shimmer with gentle fifths',
    durationLabel: '2.6s',
    cycleMs: 2700,
    previewDurationMs: 1800,
    notes: [
      { freq: 392.0, start: 0.0, duration: 0.68, gain: 0.24, wave: 'sine', harmonicFreq: 587.33, harmonicGain: 0.18 },
      { freq: 493.88, start: 0.22, duration: 0.62, gain: 0.22, wave: 'sine', harmonicFreq: 739.99, harmonicGain: 0.14 },
      { freq: 587.33, start: 0.72, duration: 0.8, gain: 0.26, wave: 'sine', harmonicFreq: 880.0, harmonicGain: 0.16 },
    ],
  },
  {
    id: 'bamboo-marimba',
    name: 'Warm Marimba',
    category: 'Playful',
    description: 'Crisp wooden percussion steps in major pentatonic',
    durationLabel: '2.3s',
    cycleMs: 2400,
    previewDurationMs: 1500,
    notes: [
      { freq: 523.25, start: 0.0, duration: 0.18, gain: 0.34, wave: 'triangle' },
      { freq: 659.25, start: 0.15, duration: 0.18, gain: 0.34, wave: 'triangle' },
      { freq: 783.99, start: 0.3, duration: 0.22, gain: 0.34, wave: 'triangle' },
      { freq: 1046.5, start: 0.48, duration: 0.28, gain: 0.32, wave: 'sine' },
      { freq: 783.99, start: 0.78, duration: 0.18, gain: 0.3, wave: 'triangle' },
      { freq: 1046.5, start: 0.96, duration: 0.36, gain: 0.34, wave: 'sine' },
    ],
  },
  {
    id: 'retro-8bit',
    name: 'Retro Arcade',
    category: 'Playful',
    description: 'Upbeat chiptune arpeggio with clean envelope',
    durationLabel: '2.2s',
    cycleMs: 2300,
    previewDurationMs: 1400,
    notes: [
      { freq: 523.25, start: 0.0, duration: 0.11, gain: 0.16, wave: 'square' },
      { freq: 659.25, start: 0.11, duration: 0.11, gain: 0.16, wave: 'square' },
      { freq: 783.99, start: 0.22, duration: 0.11, gain: 0.16, wave: 'square' },
      { freq: 1046.5, start: 0.33, duration: 0.22, gain: 0.18, wave: 'square' },
      { freq: 783.99, start: 0.62, duration: 0.11, gain: 0.15, wave: 'square' },
      { freq: 1046.5, start: 0.74, duration: 0.28, gain: 0.18, wave: 'square' },
    ],
  },
  {
    id: 'crystal-harp',
    name: 'Crystal Harp',
    category: 'Gentle',
    description: 'Airy plucked harp notes cascading upward',
    durationLabel: '2.7s',
    cycleMs: 2800,
    previewDurationMs: 1750,
    notes: [
      { freq: 440.0, start: 0.0, duration: 0.45, gain: 0.26, wave: 'sine', harmonicFreq: 880, harmonicGain: 0.08 },
      { freq: 554.37, start: 0.12, duration: 0.45, gain: 0.26, wave: 'sine', harmonicFreq: 1108.73, harmonicGain: 0.08 },
      { freq: 659.25, start: 0.24, duration: 0.45, gain: 0.28, wave: 'sine', harmonicFreq: 1318.51, harmonicGain: 0.08 },
      { freq: 880.0, start: 0.36, duration: 0.65, gain: 0.3, wave: 'sine', harmonicFreq: 1760, harmonicGain: 0.07 },
      { freq: 1108.73, start: 0.56, duration: 0.72, gain: 0.24, wave: 'sine' },
    ],
  },
  {
    id: 'urgent-beacon',
    name: 'Digital Beacon',
    category: 'Classic',
    description: 'Crisp double-pulse alert that cuts through noise',
    durationLabel: '2.1s',
    cycleMs: 2200,
    previewDurationMs: 1350,
    notes: [
      { freq: 880.0, start: 0.0, duration: 0.14, gain: 0.28, wave: 'triangle', glideToFreq: 987.77 },
      { freq: 987.77, start: 0.17, duration: 0.18, gain: 0.3, wave: 'triangle' },
      { freq: 880.0, start: 0.55, duration: 0.14, gain: 0.28, wave: 'triangle', glideToFreq: 987.77 },
      { freq: 987.77, start: 0.72, duration: 0.22, gain: 0.3, wave: 'triangle' },
    ],
  },
  {
    id: 'silent',
    name: 'Silent (No Sound)',
    category: 'Minimal',
    description: 'Visual call alerts only with zero audio ringing',
    durationLabel: '0s',
    cycleMs: 2500,
    previewDurationMs: 250,
    notes: [],
  },
];

const RINGTONE_MAP = new Map<RingtoneId, RingtoneDefinition>(
  RINGTONE_LIBRARY.map((item) => [item.id, item])
);

export function sanitizeRingtoneId(raw: unknown): RingtoneId {
  if (typeof raw === 'string' && RINGTONE_MAP.has(raw as RingtoneId)) {
    return raw as RingtoneId;
  }
  return DEFAULT_RINGTONE_ID;
}

export function clampRingtoneVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_RINGTONE_VOLUME;
  return Math.max(MIN_RINGTONE_VOLUME, Math.min(MAX_RINGTONE_VOLUME, Math.round(value * 100) / 100));
}

export function getRingtoneById(id: RingtoneId): RingtoneDefinition {
  return RINGTONE_MAP.get(id) ?? RINGTONE_MAP.get(DEFAULT_RINGTONE_ID)!;
}

let sharedAudioContext: AudioContext | null = null;
let previewStopCallback: (() => void) | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    sharedAudioContext = new Ctor();
  }
  return sharedAudioContext;
}

export async function unlockRingtoneAudio(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return false;
    }
  }
  return ctx.state === 'running';
}

function scheduleNotes(
  ctx: AudioContext,
  notes: readonly RingNote[],
  masterGain: GainNode,
  scaleGain = 1
): OscillatorNode[] {
  const baseTime = ctx.currentTime + 0.015;
  const createdOscillators: OscillatorNode[] = [];

  for (const note of notes) {
    const startTime = baseTime + note.start;
    const stopTime = startTime + Math.max(0.05, note.duration);
    const peak = Math.max(0.001, (note.gain ?? 0.25) * scaleGain);

    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = note.wave ?? 'sine';
    osc.frequency.setValueAtTime(note.freq, startTime);
    if (note.glideToFreq) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(40, note.glideToFreq),
        stopTime
      );
    }

    const attack = Math.min(0.025, note.duration * 0.25);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, stopTime);

    osc.connect(env);
    env.connect(masterGain);
    osc.start(startTime);
    osc.stop(stopTime + 0.02);
    createdOscillators.push(osc);

    if (note.harmonicFreq && note.harmonicGain) {
      const harmOsc = ctx.createOscillator();
      const harmEnv = ctx.createGain();
      harmOsc.type = 'sine';
      harmOsc.frequency.setValueAtTime(note.harmonicFreq, startTime);
      const harmPeak = Math.max(0.001, note.harmonicGain * scaleGain);
      harmEnv.gain.setValueAtTime(0.0001, startTime);
      harmEnv.gain.linearRampToValueAtTime(harmPeak, startTime + attack);
      harmEnv.gain.exponentialRampToValueAtTime(0.0001, stopTime);
      harmOsc.connect(harmEnv);
      harmEnv.connect(masterGain);
      harmOsc.start(startTime);
      harmOsc.stop(stopTime + 0.02);
      createdOscillators.push(harmOsc);
    }
  }

  return createdOscillators;
}

function stopOscillators(oscillators: OscillatorNode[], gainNode: GainNode | null, ctx: AudioContext | null) {
  if (gainNode && ctx) {
    try {
      const now = ctx.currentTime;
      gainNode.gain.cancelScheduledValues(now);
      gainNode.gain.setTargetAtTime(0.0001, now, 0.015);
    } catch {
      // Ignore audio cleanup errors
    }
  }
  for (const osc of oscillators) {
    try {
      osc.stop();
      osc.disconnect();
    } catch {
      // Oscillator already ended
    }
  }
}

export function stopRingtonePreview(): void {
  if (previewStopCallback) {
    const fn = previewStopCallback;
    previewStopCallback = null;
    fn();
  }
}

export async function playRingtonePreview(
  id: RingtoneId,
  volume: number,
  onEnded?: () => void
): Promise<boolean> {
  stopRingtonePreview();

  const ringtone = getRingtoneById(id);
  if (ringtone.id === 'silent' || ringtone.notes.length === 0) {
    onEnded?.();
    return true;
  }

  const ctx = getAudioContext();
  if (!ctx) {
    onEnded?.();
    return false;
  }

  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      onEnded?.();
      return false;
    }
  }
  if (ctx.state !== 'running') {
    onEnded?.();
    return false;
  }

  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(clampRingtoneVolume(volume), ctx.currentTime);
  masterGain.connect(ctx.destination);

  const activeOscillators = scheduleNotes(ctx, ringtone.notes, masterGain, 1);
  let finished = false;

  const endTimer = window.setTimeout(() => {
    if (finished) return;
    finished = true;
    previewStopCallback = null;
    try {
      masterGain.disconnect();
    } catch {
      // Ignore
    }
    onEnded?.();
  }, ringtone.previewDurationMs);

  previewStopCallback = () => {
    if (finished) return;
    finished = true;
    window.clearTimeout(endTimer);
    stopOscillators(activeOscillators, masterGain, ctx);
    onEnded?.();
  };

  return true;
}

const OUTGOING_RINGBACK_NOTES: readonly RingNote[] = [
  { freq: 440, start: 0.0, duration: 0.55, gain: 0.16, wave: 'sine', harmonicFreq: 480, harmonicGain: 0.12 },
];

export function startCallRingLoop(
  id: RingtoneId,
  mode: 'incoming' | 'outgoing',
  volume: number,
  onBlockedChange?: (blocked: boolean) => void
): () => void {
  const ringtone = getRingtoneById(id);
  if (ringtone.id === 'silent') {
    onBlockedChange?.(false);
    return () => {};
  }

  const ctx = getAudioContext();
  if (!ctx) {
    onBlockedChange?.(false);
    return () => {};
  }

  let disposed = false;
  let intervalId: number | null = null;
  let currentOscillators: OscillatorNode[] = [];
  let currentMasterGain: GainNode | null = null;

  const cycleMs = mode === 'outgoing' ? 2800 : ringtone.cycleMs;
  const notes = mode === 'outgoing' ? OUTGOING_RINGBACK_NOTES : ringtone.notes;
  const clampedVolume = clampRingtoneVolume(volume) * (mode === 'outgoing' ? 0.65 : 1);

  const playCycle = async () => {
    if (disposed) return;

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Browser autoplay blocked until user interacts
      }
    }

    if (disposed) return;

    if (ctx.state !== 'running') {
      onBlockedChange?.(true);
      return;
    }

    onBlockedChange?.(false);

    if (currentOscillators.length > 0) {
      stopOscillators(currentOscillators, currentMasterGain, ctx);
      currentOscillators = [];
    }

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(clampedVolume, ctx.currentTime);
    masterGain.connect(ctx.destination);
    currentMasterGain = masterGain;

    currentOscillators = scheduleNotes(ctx, notes, masterGain, 1);
  };

  void playCycle();
  intervalId = window.setInterval(() => {
    void playCycle();
  }, cycleMs);

  return () => {
    disposed = true;
    if (intervalId !== null) {
      window.clearInterval(intervalId);
      intervalId = null;
    }
    stopOscillators(currentOscillators, currentMasterGain, ctx);
    currentOscillators = [];
    currentMasterGain = null;
  };
}
