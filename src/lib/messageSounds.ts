export type MessageSoundId =
  | 'chatter-pop'
  | 'vine-boom'
  | 'nudge'
  | 'samsung-whistle'
  | 'windows-xp-error'
  | 'discord-ping'
  | 'icq-uh-oh'
  | 'metal-pipe'
  | 'silent';

export type MessageSoundCategory = 'Chime' | 'Classic' | 'Meme' | 'Minimal';

interface MessageToneNote {
  freq: number;
  start: number;
  duration: number;
  gain?: number;
  wave?: OscillatorType;
}

export interface MessageSoundDefinition {
  id: MessageSoundId;
  name: string;
  category: MessageSoundCategory;
  description: string;
  durationLabel: string;
  previewDurationMs: number;
  notes?: readonly MessageToneNote[];
  audioUrl?: string;
}

export const DEFAULT_MESSAGE_SOUND_ID: MessageSoundId = 'chatter-pop';
export const DEFAULT_MESSAGE_SOUND_VOLUME = 0.7;
export const MIN_MESSAGE_SOUND_VOLUME = 0.1;
export const MAX_MESSAGE_SOUND_VOLUME = 1.0;

export const MESSAGE_SOUND_LIBRARY: readonly MessageSoundDefinition[] = [
  {
    id: 'chatter-pop',
    name: 'Chatter Pop',
    category: 'Chime',
    description: 'Clean, subtle two-note incoming message chime',
    durationLabel: '0.3s',
    previewDurationMs: 450,
    notes: [
      { freq: 659.25, start: 0.0, duration: 0.11, gain: 0.2, wave: 'sine' },
      { freq: 987.77, start: 0.08, duration: 0.18, gain: 0.24, wave: 'sine' },
    ],
  },
  {
    id: 'vine-boom',
    name: 'Vine Boom',
    category: 'Meme',
    description: 'Dramatic bass impact boom sound effect',
    durationLabel: '3.0s',
    previewDurationMs: 3100,
    audioUrl: '/assets/aistudio/Vine_Boom_4b34a81f.mp3',
  },
  {
    id: 'nudge',
    name: 'Nudge',
    category: 'Classic',
    description: 'Classic messenger nudge alert sound',
    durationLabel: '4.9s',
    previewDurationMs: 5000,
    audioUrl: '/assets/aistudio/nudge.mp4_56710154.mp3',
  },
  {
    id: 'samsung-whistle',
    name: 'Samsung Whistle',
    category: 'Classic',
    description: 'Iconic crisp notification whistle',
    durationLabel: '1.7s',
    previewDurationMs: 1800,
    audioUrl: '/assets/aistudio/Samsung_Whistle_Notification_-_Sound_Effect__HD__8aeda169.mp3',
  },
  {
    id: 'windows-xp-error',
    name: 'Windows XP Error',
    category: 'Classic',
    description: 'Nostalgic desktop error chord alert',
    durationLabel: '1.1s',
    previewDurationMs: 1200,
    audioUrl: '/assets/aistudio/Windows_XP_Error_Sound_d57b9079.mp3',
  },
  {
    id: 'discord-ping',
    name: 'Discord Ping',
    category: 'Classic',
    description: 'Sharp familiar chat ping chime',
    durationLabel: '0.8s',
    previewDurationMs: 900,
    audioUrl: '/assets/aistudio/Discord_Ping_Sound_32fb97cc.mp3',
  },
  {
    id: 'icq-uh-oh',
    name: 'ICQ Uh Oh',
    category: 'Classic',
    description: 'Retro ICQ "Uh-oh!" incoming message alert',
    durationLabel: '3.2s',
    previewDurationMs: 3300,
    audioUrl: '/assets/aistudio/ICQ_Uh_Oh__0d72097b.mp3',
  },
  {
    id: 'metal-pipe',
    name: 'Metal Pipe',
    category: 'Meme',
    description: 'Loud metallic pipe clatter sound effect',
    durationLabel: '4.4s',
    previewDurationMs: 4500,
    audioUrl: '/assets/aistudio/metal_pipe_falling_sound_effect_564c56a1.mp3',
  },
  {
    id: 'silent',
    name: 'Silent (No Sound)',
    category: 'Minimal',
    description: 'Mute incoming message sound alerts',
    durationLabel: '0s',
    previewDurationMs: 200,
  },
];

const MESSAGE_SOUND_MAP = new Map<MessageSoundId, MessageSoundDefinition>(
  MESSAGE_SOUND_LIBRARY.map((item) => [item.id, item])
);

export function sanitizeMessageSoundId(raw: unknown): MessageSoundId {
  if (typeof raw === 'string' && MESSAGE_SOUND_MAP.has(raw as MessageSoundId)) {
    return raw as MessageSoundId;
  }
  return DEFAULT_MESSAGE_SOUND_ID;
}

export function clampMessageSoundVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_MESSAGE_SOUND_VOLUME;
  return Math.max(
    MIN_MESSAGE_SOUND_VOLUME,
    Math.min(MAX_MESSAGE_SOUND_VOLUME, Math.round(value * 100) / 100)
  );
}

export function getMessageSoundById(id: MessageSoundId): MessageSoundDefinition {
  return MESSAGE_SOUND_MAP.get(id) ?? MESSAGE_SOUND_MAP.get(DEFAULT_MESSAGE_SOUND_ID)!;
}

let sharedMsgAudioCtx: AudioContext | null = null;
let previewStopFn: (() => void) | null = null;
let previewVolumeFn: ((volume: number) => void) | null = null;
let activeNotificationAudio: HTMLAudioElement | null = null;
let lastNotificationPlayedAt = 0;

function getMessageAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedMsgAudioCtx || sharedMsgAudioCtx.state === 'closed') {
    sharedMsgAudioCtx = new Ctor();
  }
  return sharedMsgAudioCtx;
}

function disposeAudioElement(audio: HTMLAudioElement): void {
  try {
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
    audio.currentTime = 0;
    audio.removeAttribute('src');
    audio.load();
  } catch {
    // Ignore cleanup errors
  }
}

function playSynthNotes(
  ctx: AudioContext,
  notes: readonly MessageToneNote[],
  volume: number
): { stop: () => void; setVolume: (nextVol: number) => void } {
  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(clampMessageSoundVolume(volume), ctx.currentTime);
  masterGain.connect(ctx.destination);

  const baseTime = ctx.currentTime + 0.01;
  const oscs: OscillatorNode[] = [];

  for (const note of notes) {
    const startTime = baseTime + note.start;
    const stopTime = startTime + Math.max(0.04, note.duration);
    const peak = Math.max(0.001, note.gain ?? 0.22);

    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = note.wave ?? 'sine';
    osc.frequency.setValueAtTime(note.freq, startTime);

    const attack = Math.min(0.02, note.duration * 0.25);
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, stopTime);

    osc.connect(env);
    env.connect(masterGain);
    osc.start(startTime);
    osc.stop(stopTime + 0.02);
    oscs.push(osc);
  }

  return {
    setVolume: (nextVol: number) => {
      try {
        masterGain.gain.setTargetAtTime(clampMessageSoundVolume(nextVol), ctx.currentTime, 0.02);
      } catch {
        // Ignore
      }
    },
    stop: () => {
      try {
        const now = ctx.currentTime;
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setTargetAtTime(0.0001, now, 0.015);
      } catch {
        // Ignore
      }
      for (const osc of oscs) {
        try {
          osc.stop();
          osc.disconnect();
        } catch {
          // Ignore
        }
      }
    },
  };
}

export function stopMessageSoundPreview(): void {
  previewVolumeFn = null;
  if (previewStopFn) {
    const fn = previewStopFn;
    previewStopFn = null;
    fn();
  }
}

export function updateMessageSoundPreviewVolume(volume: number): void {
  previewVolumeFn?.(clampMessageSoundVolume(volume));
}

export async function playMessageSoundPreview(
  id: MessageSoundId,
  volume: number,
  onEnded?: () => void
): Promise<boolean> {
  stopMessageSoundPreview();

  const sound = getMessageSoundById(id);
  if (sound.id === 'silent') {
    onEnded?.();
    return true;
  }

  if (sound.audioUrl) {
    if (typeof Audio === 'undefined') {
      onEnded?.();
      return false;
    }

    const audio = new Audio(sound.audioUrl);
    audio.preload = 'auto';
    audio.loop = false;
    audio.volume = clampMessageSoundVolume(volume);

    let finished = false;
    let endTimer: number | null = null;

    const cleanup = (notify: boolean) => {
      if (finished) return;
      finished = true;
      if (endTimer !== null) {
        window.clearTimeout(endTimer);
        endTimer = null;
      }
      if (previewStopFn === stopFn) {
        previewStopFn = null;
      }
      previewVolumeFn = null;
      disposeAudioElement(audio);
      if (notify) {
        onEnded?.();
      }
    };

    const stopFn = () => cleanup(true);
    previewStopFn = stopFn;
    previewVolumeFn = (nextVol) => {
      if (!finished) {
        audio.volume = clampMessageSoundVolume(nextVol);
      }
    };

    audio.onended = () => cleanup(true);
    audio.onerror = () => cleanup(true);

    if (sound.previewDurationMs > 0) {
      endTimer = window.setTimeout(() => cleanup(true), sound.previewDurationMs);
    }

    try {
      await audio.play();
      if (finished) {
        disposeAudioElement(audio);
        return false;
      }
      return true;
    } catch {
      cleanup(true);
      return false;
    }
  }

  if (!sound.notes || sound.notes.length === 0) {
    onEnded?.();
    return true;
  }

  const ctx = getMessageAudioContext();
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

  const playback = playSynthNotes(ctx, sound.notes, volume);
  let finished = false;

  const endTimer = window.setTimeout(() => {
    if (finished) return;
    finished = true;
    previewStopFn = null;
    previewVolumeFn = null;
    onEnded?.();
  }, sound.previewDurationMs);

  previewVolumeFn = playback.setVolume;
  previewStopFn = () => {
    if (finished) return;
    finished = true;
    previewVolumeFn = null;
    window.clearTimeout(endTimer);
    playback.stop();
    onEnded?.();
  };

  return true;
}

export async function playMessageNotificationSound(
  id: MessageSoundId,
  volume: number
): Promise<void> {
  const sound = getMessageSoundById(id);
  if (sound.id === 'silent') return;

  const now = Date.now();
  if (now - lastNotificationPlayedAt < 250) {
    return;
  }
  lastNotificationPlayedAt = now;

  if (sound.audioUrl) {
    if (typeof Audio === 'undefined') return;
    if (activeNotificationAudio) {
      disposeAudioElement(activeNotificationAudio);
      activeNotificationAudio = null;
    }

    const audio = new Audio(sound.audioUrl);
    audio.preload = 'auto';
    audio.loop = false;
    audio.volume = clampMessageSoundVolume(volume);
    activeNotificationAudio = audio;

    const cleanup = () => {
      if (activeNotificationAudio === audio) {
        activeNotificationAudio = null;
      }
      disposeAudioElement(audio);
    };

    audio.onended = cleanup;
    audio.onerror = cleanup;

    try {
      await audio.play();
    } catch {
      cleanup();
    }
    return;
  }

  if (!sound.notes || sound.notes.length === 0) return;
  const ctx = getMessageAudioContext();
  if (!ctx) return;

  if (ctx.state === 'suspended') {
    try {
      await ctx.resume();
    } catch {
      return;
    }
  }
  if (ctx.state !== 'running') return;
  playSynthNotes(ctx, sound.notes, volume);
}
