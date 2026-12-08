import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { CalendarClock, Clock, Send, X } from 'lucide-react';
import type { PerformanceMode, ScheduledMessageRecord } from '../types/chat';
import { UserAvatar } from './UserAvatar';

export function formatScheduledDateTime(timestamp: number): string {
  const target = new Date(timestamp);
  const now = new Date();

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(
    target.getFullYear(),
    target.getMonth(),
    target.getDate()
  ).getTime();
  const dayDiff = Math.round((startOfTarget - startOfToday) / 86_400_000);

  const timeStr = target.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });

  if (dayDiff === 0) return `Today at ${timeStr}`;
  if (dayDiff === 1) return `Tomorrow at ${timeStr}`;

  const dateStr = target.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(target.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  });
  return `${dateStr} at ${timeStr}`;
}

export function formatScheduledCountdown(targetMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.ceil((targetMs - nowMs) / 1000));
  if (diffSec <= 5) return 'sending soon';
  if (diffSec < 60) return `in ${diffSec}s`;

  const totalMins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  if (totalMins < 60) {
    return secs > 0 ? `in ${totalMins}m ${secs}s` : `in ${totalMins}m`;
  }

  const totalHours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (totalHours < 24) {
    return mins > 0 ? `in ${totalHours}h ${mins}m` : `in ${totalHours}h`;
  }

  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  return hours > 0 ? `in ${days}d ${hours}h` : `in ${days}d`;
}

function toLocalDateInputValue(ms: number): string {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toLocalTimeInputValue(ms: number): string {
  const d = new Date(ms);
  const h = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${h}:${min}`;
}

function parseLocalDateTimeInputs(dateStr: string, timeStr: string): number | null {
  const dateParts = dateStr.split('-').map((p) => Number(p));
  const timeParts = timeStr.split(':').map((p) => Number(p));
  if (dateParts.length !== 3 || timeParts.length < 2) return null;
  const [year, month, day] = dateParts;
  const [hour, minute] = timeParts;
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    !Number.isInteger(hour) ||
    !Number.isInteger(minute)
  ) {
    return null;
  }
  const dt = new Date(year, month - 1, day, hour, minute, 0, 0);
  const ms = dt.getTime();
  return Number.isFinite(ms) ? ms : null;
}

interface ScheduleMessageModalProps {
  isOpen: boolean;
  perfMode: PerformanceMode;
  recipientCode: string;
  recipientName: string;
  recipientAvatar?: string;
  initialText?: string;
  editingItem?: ScheduledMessageRecord | null;
  onClose: () => void;
  onConfirmSchedule: (payload: {
    id?: string;
    targetCode: string;
    text: string;
    scheduledAt: number;
  }) => void;
}

export function ScheduleMessageModal({
  isOpen,
  perfMode,
  recipientCode,
  recipientName,
  recipientAvatar,
  initialText = '',
  editingItem = null,
  onClose,
  onConfirmSchedule,
}: ScheduleMessageModalProps) {
  const isFeather = perfMode === 'feather';
  const [messageText, setMessageText] = useState('');
  const [dateValue, setDateValue] = useState('');
  const [timeValue, setTimeValue] = useState('');
  const [exactPresetMs, setExactPresetMs] = useState<number | null>(null);
  const [activePresetKey, setActivePresetKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const now = Date.now();
    const hasValidExistingTime = Boolean(editingItem && editingItem.scheduledAt > now + 10_000);
    const baseMs =
      hasValidExistingTime && editingItem
        ? editingItem.scheduledAt
        : now + 15 * 60_000;

    setMessageText(editingItem ? editingItem.text : initialText);
    setDateValue(toLocalDateInputValue(baseMs));
    setTimeValue(toLocalTimeInputValue(baseMs));
    setExactPresetMs(hasValidExistingTime && editingItem ? editingItem.scheduledAt : null);
    setActivePresetKey(null);
    setError(null);
    setNowTick(now);

    const focusTimer = window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(focusTimer);
  }, [isOpen, editingItem, initialText]);

  useEffect(() => {
    if (!isOpen) return;
    const interval = window.setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const resolvedTargetMs = useMemo(() => {
    if (exactPresetMs !== null) return exactPresetMs;
    return parseLocalDateTimeInputs(dateValue, timeValue);
  }, [exactPresetMs, dateValue, timeValue]);

  if (!isOpen) return null;

  const displayRecipient =
    recipientName && recipientName !== recipientCode ? recipientName : `Peer ${recipientCode}`;
  const minDateValue = toLocalDateInputValue(Date.now());
  const maxDateValue = toLocalDateInputValue(Date.now() + 30 * 24 * 60 * 60_000);

  const applyQuickPreset = (key: string, targetMs: number) => {
    setExactPresetMs(targetMs);
    setActivePresetKey(key);
    setDateValue(toLocalDateInputValue(targetMs));
    setTimeValue(toLocalTimeInputValue(targetMs));
    setError(null);
  };

  const quickPresets = [
    {
      key: '1m',
      label: 'In 1 min',
      compute: () => Date.now() + 60_000,
    },
    {
      key: '5m',
      label: 'In 5 min',
      compute: () => Date.now() + 5 * 60_000,
    },
    {
      key: '30m',
      label: 'In 30 min',
      compute: () => Date.now() + 30 * 60_000,
    },
    {
      key: '1h',
      label: 'In 1 hour',
      compute: () => Date.now() + 60 * 60_000,
    },
    {
      key: 'tomorrow9',
      label: 'Tomorrow 9:00 AM',
      compute: () => {
        const d = new Date();
        d.setDate(d.getDate() + 1);
        d.setHours(9, 0, 0, 0);
        return d.getTime();
      },
    },
  ];

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = messageText.trim();
    if (!cleaned) {
      setError('Please enter a message to schedule.');
      return;
    }
    const targetMs = resolvedTargetMs;
    const now = Date.now();
    if (!targetMs || !Number.isFinite(targetMs)) {
      setError('Please select a valid future date and time.');
      return;
    }
    if (targetMs < now + 10_000) {
      setError('Please pick a time at least 10 seconds in the future.');
      return;
    }
    if (targetMs > now + 30 * 24 * 60 * 60_000) {
      setError('Messages can be scheduled up to 30 days ahead.');
      return;
    }

    onConfirmSchedule({
      id: editingItem?.id,
      targetCode: recipientCode,
      text: cleaned.slice(0, 4000),
      scheduledAt: targetMs,
    });
    onClose();
  };

  const isTargetValidFuture =
    resolvedTargetMs !== null &&
    resolvedTargetMs >= nowTick + 5_000 &&
    resolvedTargetMs <= nowTick + 30 * 24 * 60 * 60_000;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={editingItem ? 'Edit scheduled message' : 'Schedule message'}
      onMouseDown={(ev) => {
        if (ev.target === ev.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className={`w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:p-6 ${
          isFeather ? '' : 'animate-overlay-enter'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <UserAvatar name={displayRecipient} avatar={recipientAvatar} size="md" />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {editingItem ? 'Edit Scheduled Message' : 'Schedule Message'}
              </h2>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                To <span className="font-medium text-slate-700 dark:text-slate-200">{displayRecipient}</span>{' '}
                <span aria-hidden="true">·</span>{' '}
                <span className="font-mono tabular-nums">{recipientCode}</span>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close schedule dialog"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label
                htmlFor="schedule-message-text"
                className="text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Message
              </label>
              <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                {messageText.length}/4000
              </span>
            </div>
            <textarea
              ref={textareaRef}
              id="schedule-message-text"
              rows={3}
              maxLength={4000}
              value={messageText}
              onChange={(e) => {
                setMessageText(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Write the message you want to send later..."
              className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
            />
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
              Quick Pick
            </p>
            <div className="flex flex-wrap gap-1.5">
              {quickPresets.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => applyQuickPreset(preset.key, preset.compute())}
                  className={`min-h-[40px] rounded-lg border px-3 text-xs font-medium transition-colors sm:min-h-[36px] sm:px-2.5 whitespace-nowrap ${
                    activePresetKey === preset.key
                      ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="schedule-date-input"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Date
              </label>
              <input
                id="schedule-date-input"
                type="date"
                min={minDateValue}
                max={maxDateValue}
                value={dateValue}
                onChange={(e) => {
                  setExactPresetMs(null);
                  setActivePresetKey(null);
                  setDateValue(e.target.value);
                  if (error) setError(null);
                }}
                className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-900 dark:[color-scheme:dark] tabular-nums"
              />
            </div>

            <div>
              <label
                htmlFor="schedule-time-input"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Time
              </label>
              <input
                id="schedule-time-input"
                type="time"
                value={timeValue}
                onChange={(e) => {
                  setExactPresetMs(null);
                  setActivePresetKey(null);
                  setTimeValue(e.target.value);
                  if (error) setError(null);
                }}
                className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:bg-slate-900 dark:[color-scheme:dark] tabular-nums"
              />
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
            <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
            <div className="min-w-0">
              {isTargetValidFuture && resolvedTargetMs !== null ? (
                <>
                  <p className="font-medium text-slate-800 dark:text-slate-100">
                    Will send {formatScheduledDateTime(resolvedTargetMs)}{' '}
                    <span className="font-mono text-blue-600 dark:text-blue-400 tabular-nums">
                      ({formatScheduledCountdown(resolvedTargetMs, nowTick)})
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Sent automatically at that time even if you close this tab.
                  </p>
                </>
              ) : (
                <p className="text-amber-700 dark:text-amber-400">
                  Choose a future date and time (at least 10 seconds ahead).
                </p>
              )}
            </div>
          </div>

          {error && (
            <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
              {error}
            </p>
          )}

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-[42px] whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 sm:min-h-[42px] whitespace-nowrap"
            >
              {editingItem ? <Clock className="h-3.5 w-3.5" /> : <Send className="h-3.5 w-3.5" />}
              <span>{editingItem ? 'Save Schedule' : 'Schedule Message'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
