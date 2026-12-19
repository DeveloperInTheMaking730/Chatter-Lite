import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Captions, Loader2, Pause, Play, RotateCcw } from 'lucide-react';
import {
  VoiceWaveformVisualizer,
  type VoiceVisualizerStyle,
} from './VoiceWaveformVisualizer';

interface VoiceMessagePlayerProps {
  audioDataUrl: string;
  durationSec?: number;
  isMine: boolean;
  visualizerStyle?: VoiceVisualizerStyle;
  lineDensity?: number;
  liveCaptionsEnabled?: boolean;
}

const MASTER_ENVELOPE_SAMPLES = 64;
const waveformCache = new Map<string, number[]>();
const transcriptCache = new Map<string, string>();

function setBoundedCache<K, V>(cache: Map<K, V>, key: K, value: V, maxEntries = 100) {
  if (cache.size >= maxEntries) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }
  cache.set(key, value);
}

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function buildDeterministicEnvelope(seedKey: string, count: number): number[] {
  let hash = 2166136261;
  const step = Math.max(1, Math.floor(seedKey.length / 64));
  for (let i = 0; i < seedKey.length; i += step) {
    hash ^= seedKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const result = new Array<number>(count);
  for (let i = 0; i < count; i++) {
    hash ^= i + 0x9e3779b9;
    hash = Math.imul(hash, 0x85ebca6b);
    const rand = ((hash >>> 0) % 1000) / 1000;
    const arch = 0.35 + 0.65 * Math.sin(((i + 0.5) / count) * Math.PI);
    result[i] = Math.min(1, Math.max(0.14, (0.28 + rand * 0.66) * arch));
  }
  return result;
}

function resampleLevels(source: number[], targetCount: number): number[] {
  const count = Math.max(12, Math.min(64, Math.round(targetCount)));
  if (source.length === 0) {
    return Array.from({ length: count }, () => 0.18);
  }
  const out = new Array<number>(count);
  for (let i = 0; i < count; i++) {
    const start = (i / count) * source.length;
    const end = ((i + 1) / count) * source.length;
    const lo = Math.floor(start);
    const hi = Math.max(lo + 1, Math.ceil(end));
    let peak = 0;
    let sum = 0;
    let n = 0;
    for (let j = lo; j < Math.min(source.length, hi); j++) {
      const val = source[j];
      if (val > peak) peak = val;
      sum += val;
      n++;
    }
    const avg = n > 0 ? sum / n : 0.16;
    out[i] = Math.min(1, Math.max(0.1, peak * 0.55 + avg * 0.45));
  }
  return out;
}

async function decodeAudioEnvelope(audioDataUrl: string): Promise<number[] | null> {
  const cached = waveformCache.get(audioDataUrl);
  if (cached) return cached;

  const AudioCtxCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtxCtor) return null;

  let ctx: AudioContext | null = null;
  try {
    const response = await fetch(audioDataUrl);
    const arrayBuffer = await response.arrayBuffer();
    ctx = new AudioCtxCtor();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const channelData = audioBuffer.getChannelData(0);
    if (!channelData || channelData.length === 0) return null;

    const bucketSize = Math.max(1, Math.floor(channelData.length / MASTER_ENVELOPE_SAMPLES));
    const rawPeaks = new Array<number>(MASTER_ENVELOPE_SAMPLES);
    let maxPeak = 0.001;

    for (let i = 0; i < MASTER_ENVELOPE_SAMPLES; i++) {
      const start = i * bucketSize;
      const end = Math.min(channelData.length, start + bucketSize);
      let sumSquares = 0;
      for (let j = start; j < end; j++) {
        const s = channelData[j];
        sumSquares += s * s;
      }
      const rms = Math.sqrt(sumSquares / Math.max(1, end - start));
      rawPeaks[i] = rms;
      if (rms > maxPeak) maxPeak = rms;
    }

    const normalized = rawPeaks.map((p) => Math.min(1, Math.max(0.12, p / maxPeak)));
    setBoundedCache(waveformCache, audioDataUrl, normalized);
    return normalized;
  } catch {
    return null;
  } finally {
    if (ctx && ctx.state !== 'closed') {
      ctx.close().catch(() => {});
    }
  }
}

async function convertAudioDataUrlToWav(audioDataUrl: string): Promise<string | null> {
  const AudioCtxCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtxCtor) return null;

  let ctx: AudioContext | null = null;
  try {
    const response = await fetch(audioDataUrl);
    const arrayBuffer = await response.arrayBuffer();
    ctx = new AudioCtxCtor();
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    const targetRate = 16000;
    const targetLength = Math.max(1, Math.round(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, targetLength, targetRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);
    const rendered = await offline.startRendering();
    const pcm = rendered.getChannelData(0);

    const wavBuffer = new ArrayBuffer(44 + pcm.length * 2);
    const view = new DataView(wavBuffer);
    const writeStr = (offset: number, str: string) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + pcm.length * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, targetRate, true);
    view.setUint32(28, targetRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, pcm.length * 2, true);
    for (let i = 0; i < pcm.length; i++) {
      const sample = Math.max(-1, Math.min(1, pcm[i]));
      view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    }

    const bytes = new Uint8Array(wavBuffer);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return `data:audio/wav;base64,${btoa(binary)}`;
  } catch {
    return null;
  } finally {
    if (ctx && ctx.state !== 'closed') {
      ctx.close().catch(() => {});
    }
  }
}

export const VoiceMessagePlayer = memo(function VoiceMessagePlayer({
  audioDataUrl,
  durationSec = 0,
  isMine,
  visualizerStyle = 'lines',
  lineDensity = 28,
  liveCaptionsEnabled = true,
}: VoiceMessagePlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const transcribeAbortRef = useRef<AbortController | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(durationSec);
  const [masterEnvelope, setMasterEnvelope] = useState<number[]>(
    () => waveformCache.get(audioDataUrl) ?? buildDeterministicEnvelope(audioDataUrl, MASTER_ENVELOPE_SAMPLES)
  );

  const [transcript, setTranscript] = useState<string | null>(
    () => transcriptCache.get(audioDataUrl) ?? null
  );
  const [isTranscriptOpen, setIsTranscriptOpen] = useState<boolean>(
    () => liveCaptionsEnabled && transcriptCache.has(audioDataUrl)
  );
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcriptError, setTranscriptError] = useState<string | null>(null);

  useEffect(() => {
    setTotalDuration(durationSec);
  }, [durationSec]);

  useEffect(() => {
    if (!liveCaptionsEnabled) {
      transcribeAbortRef.current?.abort();
      transcribeAbortRef.current = null;
      setIsTranscribing(false);
      setIsTranscriptOpen(false);
    }
  }, [liveCaptionsEnabled]);

  useEffect(() => {
    setCurrentTime(0);
    setIsPlaying(false);
    setHasError(false);

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }

    transcribeAbortRef.current?.abort();
    transcribeAbortRef.current = null;
    setIsTranscribing(false);
    setTranscriptError(null);

    const cachedText = transcriptCache.get(audioDataUrl) ?? null;
    setTranscript(cachedText);
    setIsTranscriptOpen(liveCaptionsEnabled && cachedText !== null);

    let cancelled = false;
    const cachedWave = waveformCache.get(audioDataUrl);
    if (cachedWave) {
      setMasterEnvelope(cachedWave);
    } else {
      setMasterEnvelope(buildDeterministicEnvelope(audioDataUrl, MASTER_ENVELOPE_SAMPLES));
      void decodeAudioEnvelope(audioDataUrl).then((decoded) => {
        if (!cancelled && decoded) {
          setMasterEnvelope(decoded);
        }
      });
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioDataUrl]);

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      const audio = audioRef.current;
      if (audio && !audio.paused) {
        setCurrentTime(audio.currentTime);
        rafId = window.requestAnimationFrame(tick);
      }
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [isPlaying]);

  useEffect(() => {
    return () => {
      transcribeAbortRef.current?.abort();
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        audio.src = '';
        audioRef.current = null;
      }
    };
  }, []);

  const ensureAudio = (): HTMLAudioElement => {
    if (audioRef.current) return audioRef.current;

    const audio = new Audio(audioDataUrl);
    audio.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setTotalDuration(audio.duration);
      }
    });
    audio.addEventListener('timeupdate', () => {
      setCurrentTime(audio.currentTime);
    });
    audio.addEventListener('ended', () => {
      setIsPlaying(false);
      setCurrentTime(0);
    });
    audio.addEventListener('error', () => {
      setIsPlaying(false);
      setHasError(true);
    });
    audioRef.current = audio;
    return audio;
  };

  const requestTranscript = useCallback(
    async (forceRetry = false) => {
      if (!forceRetry) {
        const cached = transcriptCache.get(audioDataUrl);
        if (cached !== undefined) {
          setTranscript(cached);
          setTranscriptError(null);
          setIsTranscriptOpen(true);
          return;
        }
      }
      if (isTranscribing) return;

      transcribeAbortRef.current?.abort();
      const controller = new AbortController();
      transcribeAbortRef.current = controller;
      let didTimeout = false;
      const timeoutId = window.setTimeout(() => {
        didTimeout = true;
        controller.abort();
      }, 25000);

      setIsTranscriptOpen(true);
      setIsTranscribing(true);
      setTranscriptError(null);

      const postTranscribe = async (payloadUrl: string) => {
        const response = await fetch('/api/voice/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ audioDataUrl: payloadUrl }),
          signal: controller.signal,
        });
        const data = (await response.json().catch(() => ({}))) as {
          transcript?: string;
          error?: string;
        };
        return { ok: response.ok, status: response.status, data };
      };

      try {
        let result = await postTranscribe(audioDataUrl);
        if (
          !result.ok &&
          result.status !== 401 &&
          result.status !== 403 &&
          result.status !== 429 &&
          !audioDataUrl.startsWith('data:audio/wav')
        ) {
          const wavUrl = await convertAudioDataUrlToWav(audioDataUrl);
          if (wavUrl && !controller.signal.aborted) {
            result = await postTranscribe(wavUrl);
          }
        }
        if (!result.ok) {
          throw new Error(result.data.error || 'Could not transcribe voice message.');
        }
        const cleanTranscript = (result.data.transcript ?? '').trim();
        if (cleanTranscript) {
          setBoundedCache(transcriptCache, audioDataUrl, cleanTranscript);
        }
        setTranscript(cleanTranscript);
      } catch (err) {
        if (controller.signal.aborted) {
          if (didTimeout) {
            setTranscriptError('Transcription timed out. Please try again.');
          }
          return;
        }
        const message =
          err instanceof Error ? err.message : 'Unable to transcribe audio right now.';
        setTranscriptError(message);
      } finally {
        window.clearTimeout(timeoutId);
        if (!controller.signal.aborted || didTimeout) {
          setIsTranscribing(false);
        }
      }
    },
    [audioDataUrl, isTranscribing]
  );

  const prevLiveCaptionsRef = useRef(liveCaptionsEnabled);
  useEffect(() => {
    const toggledOn = !prevLiveCaptionsRef.current && liveCaptionsEnabled;
    prevLiveCaptionsRef.current = liveCaptionsEnabled;
    if (!liveCaptionsEnabled) return;
    if (isPlaying && (toggledOn || transcript === null)) {
      if (transcript !== null) {
        setIsTranscriptOpen(true);
      } else if (!isTranscribing && !transcriptError) {
        void requestTranscript();
      }
    }
  }, [liveCaptionsEnabled, isPlaying, transcript, isTranscribing, transcriptError, requestTranscript]);

  const togglePlay = async () => {
    setHasError(false);
    const audio = ensureAudio();

    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      try {
        await audio.play();
        setIsPlaying(true);
        if (liveCaptionsEnabled) {
          void requestTranscript();
        }
      } catch {
        setIsPlaying(false);
        setHasError(true);
      }
    }
  };

  const handleSeek = useCallback(
    (ratio: number) => {
      const audio = ensureAudio();
      const targetDur =
        Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : totalDuration;
      if (targetDur > 0) {
        const nextTime = Math.max(0, Math.min(targetDur, ratio * targetDur));
        audio.currentTime = nextTime;
        setCurrentTime(nextTime);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [audioDataUrl, totalDuration]
  );

  const handleToggleTranscript = () => {
    if (isTranscriptOpen) {
      setIsTranscriptOpen(false);
      return;
    }
    setIsTranscriptOpen(true);
    if (transcript === null && !isTranscribing) {
      void requestTranscript();
    }
  };

  const progressRatio =
    totalDuration > 0 ? Math.max(0, Math.min(1, currentTime / totalDuration)) : 0;

  const waveformLevels = useMemo(
    () => resampleLevels(masterEnvelope, lineDensity),
    [masterEnvelope, lineDensity]
  );

  const transcriptWords = useMemo(() => {
    if (!transcript) return [];
    return transcript.split(/\s+/).filter(Boolean);
  }, [transcript]);

  const activeWordCount =
    isPlaying && transcriptWords.length > 0 && progressRatio > 0
      ? Math.max(1, Math.ceil(progressRatio * transcriptWords.length))
      : transcriptWords.length;

  return (
    <div className="w-56 max-w-full min-w-0 space-y-2 sm:w-72">
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={() => void togglePlay()}
          aria-label={isPlaying ? 'Pause voice message' : 'Play voice message'}
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors sm:h-9 sm:w-9 ${
            isMine
              ? 'bg-white/20 text-white hover:bg-white/30'
              : 'bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-400 dark:hover:bg-blue-900/60'
          }`}
        >
          {isPlaying ? (
            <Pause className="h-4 w-4 fill-current" />
          ) : (
            <Play className="h-4 w-4 translate-x-[1px] fill-current" />
          )}
        </button>

        <div className="min-w-0 flex-1 space-y-1">
          <VoiceWaveformVisualizer
            levels={waveformLevels}
            styleType={visualizerStyle}
            density={lineDensity}
            tone={isMine ? 'mine' : 'theirs'}
            progress={progressRatio}
            onSeek={handleSeek}
          />

          <div
            className={`flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums ${
              isMine ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <span className="truncate">
              {hasError ? 'Playback unavailable' : 'Voice message'}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <span>
                {isPlaying ? formatDuration(currentTime) : formatDuration(totalDuration)}
              </span>
              <button
                type="button"
                onClick={handleToggleTranscript}
                aria-expanded={isTranscriptOpen}
                aria-label={
                  isTranscriptOpen ? 'Hide voice transcript' : 'Read speech-to-text transcript'
                }
                title={
                  isTranscriptOpen
                    ? 'Hide transcript'
                    : 'Read speech-to-text without listening'
                }
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-sans text-[10px] font-semibold transition-colors ${
                  isTranscriptOpen
                    ? isMine
                      ? 'bg-white text-blue-700'
                      : 'bg-blue-600 text-white dark:bg-blue-500'
                    : isMine
                    ? 'bg-white/15 text-white hover:bg-white/25'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                {isTranscribing ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Captions className="h-3 w-3" />
                )}
                <span>{isTranscriptOpen ? 'Hide' : 'Text'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {isTranscriptOpen && (
        <div
          className={`animate-panel-enter rounded-lg border px-2.5 py-2 text-xs leading-relaxed ${
            isMine
              ? 'border-white/20 bg-white/12 text-white'
              : 'border-slate-200/90 bg-slate-50 text-slate-800 dark:border-slate-700/80 dark:bg-slate-800/75 dark:text-slate-100'
          }`}
        >
          {isTranscribing ? (
            <div className="flex items-center gap-2 text-[11px] opacity-90">
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
              <span>Transcribing voice message...</span>
            </div>
          ) : transcriptError ? (
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className={isMine ? 'text-red-100' : 'text-red-600 dark:text-red-400'}>
                {transcriptError}
              </span>
              <button
                type="button"
                onClick={() => void requestTranscript(true)}
                className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-semibold ${
                  isMine
                    ? 'bg-white/20 text-white hover:bg-white/30'
                    : 'bg-slate-200 text-slate-800 hover:bg-slate-300 dark:bg-slate-700 dark:text-slate-100'
                }`}
              >
                <RotateCcw className="h-3 w-3" />
                Retry
              </button>
            </div>
          ) : transcript === '' ? (
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <p className="italic opacity-80">No speech detected in this recording.</p>
              <button
                type="button"
                onClick={() => void requestTranscript(true)}
                className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-semibold ${
                  isMine
                    ? 'bg-white/20 text-white hover:bg-white/30'
                    : 'bg-slate-200 text-slate-800 hover:bg-slate-300 dark:bg-slate-700 dark:text-slate-100'
                }`}
              >
                <RotateCcw className="h-3 w-3" />
                Retry
              </button>
            </div>
          ) : (
            <p className="min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
              {isPlaying && transcriptWords.length > 0
                ? transcriptWords.map((word, idx) => {
                    const spoken = idx < activeWordCount;
                    return (
                      <span
                        key={`${idx}-${word}`}
                        className={
                          spoken
                            ? isMine
                              ? 'text-white font-medium'
                              : 'text-slate-950 dark:text-white font-medium'
                            : isMine
                            ? 'text-blue-100/65'
                            : 'text-slate-400 dark:text-slate-500'
                        }
                      >
                        {word}
                        {idx < transcriptWords.length - 1 ? ' ' : ''}
                      </span>
                    );
                  })
                : transcript}
            </p>
          )}
        </div>
      )}
    </div>
  );
});
