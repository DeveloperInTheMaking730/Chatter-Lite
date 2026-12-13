import React from 'react';
import { MessageCirclePlus } from 'lucide-react';

interface MoodBubbleProps {
  mood?: string | null;
  editable?: boolean;
  isOpen?: boolean;
  onClick?: () => void;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

export const MoodBubble: React.FC<MoodBubbleProps> = ({
  mood,
  editable = false,
  isOpen = false,
  onClick,
  size = 'sm',
  className = '',
}) => {
  const text = mood?.trim() ?? '';
  if (!text && !editable) {
    return null;
  }

  const sizeStyles =
    size === 'xs'
      ? 'px-2 py-0.5 text-[10.5px] leading-tight max-w-[148px]'
      : size === 'md'
        ? 'px-3 py-1 text-xs leading-snug max-w-[240px]'
        : 'px-2.5 py-1 text-[11px] leading-tight max-w-[196px]';

  const tailOffset =
    size === 'xs'
      ? 'left-[-4px] top-1/2 h-2 w-2 -translate-y-1/2'
      : 'left-[-4.5px] top-1/2 h-2.5 w-2.5 -translate-y-1/2';

  const interactiveClasses = editable
    ? `cursor-pointer transition-colors hover:border-indigo-300 hover:bg-indigo-50/70 dark:hover:border-indigo-500/50 dark:hover:bg-indigo-500/15 ${
        isOpen
          ? 'border-indigo-400 bg-indigo-50/80 ring-2 ring-indigo-500/15 dark:border-indigo-500 dark:bg-indigo-500/20'
          : ''
      }`
    : '';

  const baseSurface = text
    ? 'border-slate-200 bg-white text-slate-700 shadow-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
    : 'border-dashed border-slate-300 bg-slate-50/90 text-slate-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-400';

  const tailSurface = text
    ? 'border-b border-l border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800'
    : 'border-b border-l border-dashed border-slate-300 bg-slate-50/90 dark:border-slate-700 dark:bg-slate-800/70';

  const content = (
    <>
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute rotate-45 ${tailOffset} ${tailSurface} ${
          editable && isOpen ? 'border-indigo-400 dark:border-indigo-500' : ''
        }`}
      />
      <span className="relative z-10 flex items-center gap-1 truncate">
        {!text && editable && <MessageCirclePlus className="h-3 w-3 shrink-0 text-indigo-500 dark:text-indigo-400" />}
        <span className="truncate">{text || 'Set mood'}</span>
      </span>
    </>
  );

  if (editable && onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={text ? `Mood: ${text} (click to edit)` : 'Set a short mood (up to 10 words)'}
        aria-expanded={isOpen}
        className={`relative ml-1.5 inline-flex items-center rounded-xl border font-medium ${sizeStyles} ${baseSurface} ${interactiveClasses} ${className}`}
      >
        {content}
      </button>
    );
  }

  return (
    <span
      title={text}
      className={`relative ml-1.5 inline-flex items-center rounded-xl border font-medium ${sizeStyles} ${baseSurface} ${className}`}
    >
      {content}
    </span>
  );
};
