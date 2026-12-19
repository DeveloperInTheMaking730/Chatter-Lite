import React, { useEffect, useRef, useState } from 'react';
import { MessageCirclePlus } from 'lucide-react';
import { renderTextWithAnimatedEmojis } from '../lib/emojiAnim';

interface MoodBubbleProps {
  mood?: string | null;
  editable?: boolean;
  isOpen?: boolean;
  onClick?: () => void;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
  /** When true (default), smoothly appears, holds briefly, then smoothly fades/collapses away. */
  autoHide?: boolean;
  /** How long the mood stays visible before animating out (ms). */
  durationMs?: number;
  /** Changing this value replays the brief appear-then-disappear animation. */
  triggerKey?: string | number;
}

const DEFAULT_MOOD_VISIBLE_MS = 3200;
const MOOD_EXIT_MS = 460;

export const MoodBubble: React.FC<MoodBubbleProps> = ({
  mood,
  editable = false,
  isOpen = false,
  onClick,
  size = 'sm',
  className = '',
  autoHide = true,
  durationMs = DEFAULT_MOOD_VISIBLE_MS,
  triggerKey,
}) => {
  const text = mood?.trim() ?? '';
  const shouldRender = Boolean(text || editable);

  const [phase, setPhase] = useState<'visible' | 'leaving' | 'hidden'>(() =>
    shouldRender ? 'visible' : 'hidden'
  );
  const [animNonce, setAnimNonce] = useState(0);
  const mountedSignatureRef = useRef<string | null>(null);

  useEffect(() => {
    if (!shouldRender) {
      mountedSignatureRef.current = null;
      setPhase('hidden');
      return;
    }

    const sig = `${text}::${String(triggerKey ?? '')}`;
    if (mountedSignatureRef.current !== null && mountedSignatureRef.current !== sig) {
      setAnimNonce((prev) => prev + 1);
    }
    mountedSignatureRef.current = sig;
    setPhase('visible');

    if (!autoHide || isOpen) {
      return;
    }

    let hideTimer: number | null = null;
    const leaveTimer = window.setTimeout(() => {
      setPhase('leaving');
      hideTimer = window.setTimeout(() => {
        setPhase('hidden');
      }, MOOD_EXIT_MS);
    }, Math.max(800, durationMs));

    return () => {
      window.clearTimeout(leaveTimer);
      if (hideTimer !== null) {
        window.clearTimeout(hideTimer);
      }
    };
  }, [shouldRender, text, autoHide, durationMs, triggerKey, isOpen]);

  if (!shouldRender || phase === 'hidden') {
    return null;
  }

  const isLeaving = phase === 'leaving';

  const hasCustomMaxWidth = /\bmax-w-/.test(className);
  const sizeStyles =
    size === 'xs'
      ? `px-2 py-0.5 text-[10.5px] leading-tight ${hasCustomMaxWidth ? '' : 'max-w-[148px]'}`
      : size === 'md'
        ? `px-3 py-1 text-xs leading-snug ${hasCustomMaxWidth ? '' : 'max-w-[240px]'}`
        : `px-2.5 py-1 text-[11px] leading-tight ${hasCustomMaxWidth ? '' : 'max-w-[196px]'}`;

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

  const motionClass = isLeaving ? 'mood-bubble-exit overflow-hidden' : 'animate-mood-bubble-in';

  const content = (
    <>
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute rotate-45 transition-opacity duration-300 ${tailOffset} ${tailSurface} ${
          isLeaving ? 'opacity-0' : 'opacity-100'
        } ${editable && isOpen ? 'border-indigo-400 dark:border-indigo-500' : ''}`}
      />
      <span className="relative z-10 flex min-w-0 max-w-full items-center gap-1 overflow-hidden">
        {!text && editable && <MessageCirclePlus className="h-3 w-3 shrink-0 text-indigo-500 dark:text-indigo-400" />}
        <span className="min-w-0 truncate whitespace-nowrap">
          {text ? renderTextWithAnimatedEmojis(text, 'chat', 'mood') : 'Set mood'}
        </span>
      </span>
    </>
  );

  if (editable && onClick) {
    return (
      <button
        key={animNonce}
        type="button"
        onClick={onClick}
        title={text ? `Mood: ${text} (click to edit)` : 'Set a short mood (up to 10 words)'}
        aria-expanded={isOpen}
        className={`relative ml-1.5 inline-flex min-w-0 items-center rounded-xl border font-medium ${sizeStyles} ${baseSurface} ${interactiveClasses} ${motionClass} ${className}`}
      >
        {content}
      </button>
    );
  }

  return (
    <span
      key={animNonce}
      title={text}
      className={`relative ml-1.5 inline-flex min-w-0 items-center rounded-xl border font-medium ${sizeStyles} ${baseSurface} ${motionClass} ${className}`}
    >
      {content}
    </span>
  );
};
