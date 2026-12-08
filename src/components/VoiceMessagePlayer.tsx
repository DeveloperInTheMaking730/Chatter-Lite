import { memo, useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

interface VoiceMessagePlayerProps {
  audioDataUrl: string;
  durationSec?: number;
  isMine: boolean;
}

function formatDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const VoiceMessagePlayer = memo(function VoiceMessagePlayer({
  audioDataUrl,
  durationSec = 0,
  isMine,
}: VoiceMessagePlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(durationSec);

  useEffect(() => {
    setTotalDuration(durationSec);
    setCurrentTime(0);
    setIsPlaying(false);
    setHasError(false);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
  }, [audioDataUrl, durationSec]);

  useEffect(() => {
    return () => {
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
      } catch {
        setIsPlaying(false);
        setHasError(true);
      }
    }
  };

  const progress =
    totalDuration > 0 ? Math.min(100, (currentTime / totalDuration) * 100) : 0;

  return (
    <div className="flex w-52 max-w-full min-w-0 items-center gap-3 sm:w-64">
      <button
        type="button"
        onClick={() => void togglePlay()}
        aria-label={isPlaying ? 'Pause voice message' : 'Play voice message'}
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors sm:h-9 sm:w-9 ${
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

      <div className="min-w-0 flex-1 space-y-1.5 overflow-hidden">
        <div
          className={`h-1.5 w-full overflow-hidden rounded-full ${
            isMine ? 'bg-white/25' : 'bg-slate-200 dark:bg-slate-700'
          }`}
        >
          <div
            className={`h-full rounded-full transition-[width] duration-100 ${
              isMine ? 'bg-white' : 'bg-blue-600 dark:bg-blue-400'
            }`}
            style={{ width: `${progress}%` }}
          />
        </div>
        <div
          className={`flex items-center justify-between gap-2 font-mono text-[11px] tabular-nums ${
            isMine ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <span className="truncate">{hasError ? 'Playback unavailable' : 'Voice message'}</span>
          <span className="shrink-0">
            {isPlaying ? formatDuration(currentTime) : formatDuration(totalDuration)}
          </span>
        </div>
      </div>
    </div>
  );
});
