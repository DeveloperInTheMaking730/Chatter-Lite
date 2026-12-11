import { useEffect, useState } from 'react';
import { Check, MessageSquareMore, Play, RotateCcw, Square, Volume2, VolumeX } from 'lucide-react';
import {
  clampMessageSoundVolume,
  getMessageSoundById,
  MAX_MESSAGE_SOUND_VOLUME,
  MESSAGE_SOUND_LIBRARY,
  MIN_MESSAGE_SOUND_VOLUME,
  playMessageSoundPreview,
  stopMessageSoundPreview,
  updateMessageSoundPreviewVolume,
  type MessageSoundId,
} from '../lib/messageSounds';

interface MessageSoundLibraryPanelProps {
  selectedSoundId: MessageSoundId;
  volume?: number;
  isCustomized?: boolean;
  compact?: boolean;
  onSelectSound: (id: MessageSoundId) => void;
  onChangeVolume?: (volume: number) => void;
  onResetOverride?: () => void;
}

export function MessageSoundLibraryPanel({
  selectedSoundId,
  volume = 0.7,
  isCustomized = false,
  compact = false,
  onSelectSound,
  onChangeVolume,
  onResetOverride,
}: MessageSoundLibraryPanelProps) {
  const [previewingId, setPreviewingId] = useState<MessageSoundId | null>(null);
  const effectiveVolume = clampMessageSoundVolume(volume);

  useEffect(() => {
    return () => {
      stopMessageSoundPreview();
    };
  }, []);

  const handleTogglePreview = (id: MessageSoundId) => {
    if (previewingId === id) {
      stopMessageSoundPreview();
      setPreviewingId(null);
      return;
    }

    setPreviewingId(id);
    void playMessageSoundPreview(id, effectiveVolume, () => {
      setPreviewingId((current) => (current === id ? null : current));
    });
  };

  const handlePickSound = (id: MessageSoundId) => {
    onSelectSound(id);
    if (id === 'silent') {
      stopMessageSoundPreview();
      setPreviewingId(null);
      return;
    }
    setPreviewingId(id);
    void playMessageSoundPreview(id, effectiveVolume, () => {
      setPreviewingId((current) => (current === id ? null : current));
    });
  };

  const selectedDef = getMessageSoundById(selectedSoundId);

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3'}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <MessageSquareMore className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              Message Sounds
            </span>
            {isCustomized && (
              <span className="text-[10px] font-medium text-blue-600 dark:text-blue-400">
                Custom
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
            Active: {selectedDef.name}
          </p>
        </div>

        {onResetOverride && isCustomized && (
          <button
            type="button"
            onClick={onResetOverride}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-blue-600 transition-colors hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/50 whitespace-nowrap"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Default</span>
          </button>
        )}
      </div>

      {onChangeVolume && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="message-sound-volume-slider"
              className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              {selectedSoundId === 'silent' ? (
                <VolumeX className="h-3.5 w-3.5 text-slate-400" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
              )}
              <span>Message Sound Volume</span>
            </label>
            <span className="font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
              {Math.round(effectiveVolume * 100)}%
            </span>
          </div>
          <input
            id="message-sound-volume-slider"
            type="range"
            min={MIN_MESSAGE_SOUND_VOLUME}
            max={MAX_MESSAGE_SOUND_VOLUME}
            step={0.05}
            value={effectiveVolume}
            onChange={(e) => {
              const nextVol = clampMessageSoundVolume(Number(e.target.value));
              updateMessageSoundPreviewVolume(nextVol);
              onChangeVolume(nextVol);
            }}
            aria-label="Message sound volume"
            className="h-2 w-full cursor-pointer accent-blue-600"
          />
        </div>
      )}

      <div
        role="radiogroup"
        aria-label="Message sound selection"
        className={`divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/60 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/50 ${
          compact ? 'max-h-52 overflow-y-auto' : 'max-h-72 overflow-y-auto'
        }`}
      >
        {MESSAGE_SOUND_LIBRARY.map((sound) => {
          const isSelected = sound.id === selectedSoundId;
          const isPreviewing = previewingId === sound.id;
          return (
            <div
              key={sound.id}
              className={`flex items-center justify-between gap-2 px-3 py-2 transition-colors ${
                isSelected
                  ? 'bg-blue-50/80 dark:bg-blue-950/35'
                  : 'hover:bg-white/70 dark:hover:bg-slate-900/60'
              }`}
            >
              <button
                type="button"
                role="radio"
                data-no-press-scale="true"
                aria-checked={isSelected}
                onClick={() => handlePickSound(sound.id)}
                className="ui-press-subtle flex min-w-0 flex-1 items-center gap-2.5 text-left"
              >
                <span
                  className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                    isSelected
                      ? 'border-blue-600 bg-blue-600 text-white dark:border-blue-500 dark:bg-blue-500'
                      : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900'
                  }`}
                >
                  {isSelected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {sound.name}
                    </span>
                    <span className="shrink-0 text-[11px] text-slate-400 dark:text-slate-500">
                      {sound.category} · {sound.durationLabel}
                    </span>
                  </span>
                  {!compact && (
                    <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {sound.description}
                    </span>
                  )}
                </span>
              </button>

              {sound.id !== 'silent' && (
                <button
                  type="button"
                  onClick={() => handleTogglePreview(sound.id)}
                  aria-label={isPreviewing ? `Stop ${sound.name} preview` : `Preview ${sound.name}`}
                  title={isPreviewing ? 'Stop preview' : 'Play preview'}
                  className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
                    isPreviewing
                      ? 'border-blue-600 bg-blue-600 text-white dark:border-blue-500 dark:bg-blue-500'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  {isPreviewing ? (
                    <Square className="h-3 w-3 fill-current" />
                  ) : (
                    <Play className="h-3 w-3 translate-x-[0.5px] fill-current" />
                  )}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
