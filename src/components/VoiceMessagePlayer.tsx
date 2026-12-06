import { useEffect, useRef, useState } from 'react';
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

export function VoiceMessagePlayer({
  audioDataUrl,
  durationSec = 0,
  isMine,
}: VoiceMessagePlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(durationSec);

  useEffect(() => {
    const audio = new Audio(audioDataUrl);
    audioRef.current = audio;

    const handleLoadedMetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setTotalDuration(audio.duration);
      }
    };

    const handleTimeUpdate = () => {
      setCurrentTime(audio.currentTime);
    };

    const handleEnded = () => {
      setIsPlaying(false);
      setCurrentTime(0);
    };

    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('ended', handleEnded);

    return () => {
      audio.pause();
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('ended', handleEnded);
      audioRef.current = null;
    };
  }, [audioDataUrl]);

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio) return;

    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      try {
        await audio.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
      }
    }
  };

  const progress =
    totalDuration > 0 ? Math.min(100, (currentTime / totalDuration) * 100) : 0;

  return (
    <div className="flex min-w-[210px] items-center gap-3 sm:min-w-[240px]">
      <button
        type="button"
        onClick={togglePlay}
        aria-label={isPlaying ? 'Pause voice message' : 'Play voice message'}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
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

      <div className="min-w-0 flex-1 space-y-1.5">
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
          className={`flex items-center justify-between font-mono text-[11px] tabular-nums ${
            isMine ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <span>Voice message</span>
          <span>
            {isPlaying ? formatDuration(currentTime) : formatDuration(totalDuration)}
          </span>
        </div>
      </div>
    </div>
  );
}
