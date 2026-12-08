import { Delete } from 'lucide-react';
import { normalizeFriendCode } from '../lib/friendCode';
import type { PerformanceMode } from '../types/chat';

interface NumericKeypadProps {
  value: string;
  onChange: (nextValue: string) => void;
  perfMode?: PerformanceMode;
  label?: string;
  onDone?: () => void;
  doneLabel?: string;
}

const KEYPAD_DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

export function NumericKeypad({
  value,
  onChange,
  perfMode = 'standard',
  label = '6-Digit Keypad',
  onDone,
  doneLabel = 'Done',
}: NumericKeypadProps) {
  const cleanValue = normalizeFriendCode(value);
  const isFeather = perfMode === 'feather';

  const handleDigit = (digit: string) => {
    if (cleanValue.length >= 6) return;
    onChange(`${cleanValue}${digit}`);
  };

  const handleBackspace = () => {
    if (cleanValue.length === 0) return;
    onChange(cleanValue.slice(0, -1));
  };

  const handleClear = () => {
    if (cleanValue.length === 0) return;
    onChange('');
  };

  const keyClass = `flex min-h-[48px] items-center justify-center rounded-xl border border-slate-200 bg-white font-mono text-lg font-semibold text-slate-900 select-none hover:bg-slate-100 active:bg-slate-200 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 dark:active:bg-slate-700 tabular-nums ${
    isFeather ? '' : 'transition-colors'
  }`;

  return (
    <div
      role="group"
      aria-label={label}
      className="rounded-2xl border border-slate-200 bg-slate-50/90 p-3.5 dark:border-slate-800 dark:bg-slate-950/90"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
          {label}
        </span>
        <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          {cleanValue.length}/6 digits
        </span>
      </div>

      {/* 6-slot numeric readout */}
      <div className="mb-3 grid grid-cols-6 gap-1.5" aria-hidden="true">
        {Array.from({ length: 6 }).map((_, idx) => {
          const digit = cleanValue[idx];
          const isCurrent = idx === cleanValue.length;
          return (
            <div
              key={idx}
              className={`flex h-10 items-center justify-center rounded-lg border font-mono text-base font-bold tabular-nums ${
                digit
                  ? 'border-blue-500 bg-white text-slate-900 dark:border-blue-500 dark:bg-slate-900 dark:text-slate-100'
                  : isCurrent
                  ? 'border-blue-400/70 bg-white text-slate-300 dark:border-blue-500/60 dark:bg-slate-900 dark:text-slate-600'
                  : 'border-slate-200 bg-slate-100/80 text-slate-300 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-600'
              }`}
            >
              {digit ?? '•'}
            </div>
          );
        })}
      </div>

      {/* 3x4 Numeric Keypad */}
      <div className="grid grid-cols-3 gap-2">
        {KEYPAD_DIGITS.map((digit) => (
          <button
            key={digit}
            type="button"
            disabled={cleanValue.length >= 6}
            onClick={() => handleDigit(digit)}
            className={`${keyClass} disabled:opacity-45`}
          >
            {digit}
          </button>
        ))}

        <button
          type="button"
          onClick={handleClear}
          disabled={cleanValue.length === 0}
          className={`flex min-h-[48px] items-center justify-center rounded-xl border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 ${
            isFeather ? '' : 'transition-colors'
          }`}
        >
          Clear
        </button>

        <button
          type="button"
          disabled={cleanValue.length >= 6}
          onClick={() => handleDigit('0')}
          className={`${keyClass} disabled:opacity-45`}
        >
          0
        </button>

        <button
          type="button"
          onClick={handleBackspace}
          disabled={cleanValue.length === 0}
          aria-label="Backspace digit"
          title="Delete last digit"
          className={`flex min-h-[48px] items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-45 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 ${
            isFeather ? '' : 'transition-colors'
          }`}
        >
          <Delete className="h-4 w-4" />
        </button>
      </div>

      {onDone && (
        <div className="mt-2.5 flex justify-end">
          <button
            type="button"
            onClick={onDone}
            className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-slate-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white sm:min-h-[40px] whitespace-nowrap"
          >
            {doneLabel}
          </button>
        </div>
      )}
    </div>
  );
}
