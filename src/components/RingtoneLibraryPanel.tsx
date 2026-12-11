import { useEffect, useState } from 'react';
import { BellRing, Check, Play, RotateCcw, Square, Volume2, VolumeX } from 'lucide-react';
import {
  clampRingtoneVolume,
  getRingtoneById,
  MAX_RINGTONE_VOLUME,
  MIN_RINGTONE_VOLUME,
  playRingtonePreview,
  RINGTONE_LIBRARY,
  stopRingtonePreview,
  updateRingtonePreviewVolume,
  type RingtoneId,
} from '../lib/ringtones';

interface RingtoneLibraryPanelProps {
  selectedRingtoneId: RingtoneId;
  volume?: number;
  ringbackEnabled?: boolean;
  isCustomized?: boolean;
  compact?: boolean;
  onSelectRingtone: (id: RingtoneId) => void;
  onChangeVolume?: (volume: number) => void;
  onToggleRingback?: () => void;
  onResetOverride?: () => void;
}

export function RingtoneLibraryPanel({
  selectedRingtoneId,
  volume = 0.65,
  ringbackEnabled,
  isCustomized = false,
  compact = false,
  onSelectRingtone,
  onChangeVolume,
  onToggleRingback,
  onResetOverride,
}: RingtoneLibraryPanelProps) {
  const [previewingId, setPreviewingId] = useState<RingtoneId | null>(null);
  const effectiveVolume = clampRingtoneVolume(volume);

  useEffect(() => {
    return () => {
      stopRingtonePreview();
    };
  }, []);

  const handleTogglePreview = (id: RingtoneId) => {
    if (previewingId === id) {
      stopRingtonePreview();
      setPreviewingId(null);
      return;
    }

    setPreviewingId(id);
    void playRingtonePreview(id, effectiveVolume, () => {
      setPreviewingId((current) => (current === id ? null : current));
    });
  };

  const handlePickRingtone = (id: RingtoneId) => {
    onSelectRingtone(id);
    if (id === 'silent') {
      stopRingtonePreview();
      setPreviewingId(null);
      return;
    }
    setPreviewingId(id);
    void playRingtonePreview(id, effectiveVolume, () => {
      setPreviewingId((current) => (current === id ? null : current));
    });
  };

  const selectedDef = getRingtoneById(selectedRingtoneId);

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3'}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <BellRing className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              Call Ringtone Library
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
              htmlFor="ringtone-volume-slider"
              className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              {selectedRingtoneId === 'silent' ? (
                <VolumeX className="h-3.5 w-3.5 text-slate-400" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
              )}
              <span>Ringtone Volume</span>
            </label>
            <span className="font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
              {Math.round(effectiveVolume * 100)}%
            </span>
          </div>
          <input
            id="ringtone-volume-slider"
            type="range"
            min={MIN_RINGTONE_VOLUME}
            max={MAX_RINGTONE_VOLUME}
            step={0.05}
            value={effectiveVolume}
            onChange={(e) => {
              const nextVol = clampRingtoneVolume(Number(e.target.value));
              updateRingtonePreviewVolume(nextVol);
              onChangeVolume(nextVol);
            }}
            aria-label="Ringtone volume"
            className="h-2 w-full cursor-pointer accent-blue-600"
          />
        </div>
      )}

      <div
        role="radiogroup"
        aria-label="Call ringtone selection"
        className={`divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/60 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/50 ${
          compact ? 'max-h-52 overflow-y-auto' : 'max-h-72 overflow-y-auto'
        }`}
      >
        {RINGTONE_LIBRARY.map((tone) => {
          const isSelected = tone.id === selectedRingtoneId;
          const isPreviewing = previewingId === tone.id;
          return (
            <div
              key={tone.id}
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
                onClick={() => handlePickRingtone(tone.id)}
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
                      {tone.name}
                    </span>
                    <span className="shrink-0 text-[11px] text-slate-400 dark:text-slate-500">
                      {tone.category} · {tone.durationLabel}
                    </span>
                  </span>
                  {!compact && (
                    <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {tone.description}
                    </span>
                  )}
                </span>
              </button>

              {tone.id !== 'silent' && (
                <button
                  type="button"
                  onClick={() => handleTogglePreview(tone.id)}
                  aria-label={isPreviewing ? `Stop ${tone.name} preview` : `Preview ${tone.name}`}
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

      {onToggleRingback && typeof ringbackEnabled === 'boolean' && (
        <div className="flex items-center justify-between gap-3 pt-1">
          <div className="min-w-0">
            <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
              Outgoing Call Ringback
            </span>
            <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
              Play gentle ringback tone while waiting for an answer
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={ringbackEnabled}
            aria-label="Outgoing Call Ringback"
            onClick={(ev) => {
              if (ev.detail > 0) ev.currentTarget.blur();
              onToggleRingback();
            }}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
              ringbackEnabled ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                ringbackEnabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      )}
    </div>
  );
}
