import { memo } from 'react';
import { Check, CheckCheck, Copy, SmilePlus } from 'lucide-react';
import { formatTime } from '../lib/friendCode';
import type { ChatMessage, PerformanceMode } from '../types/chat';
import { VoiceMessagePlayer } from './VoiceMessagePlayer';

const QUICK_REACTIONS = [
  '👍', '❤️', '😂', '😮', '😢', '🎉',
  '🔥', '👏', '🙌', '🥳', '😍', '🤩',
  '🤔', '😅', '😭', '🤯', '💯', '✨',
  '🚀', '👀', '🙏', '🤝', '💪', '🫶',
  '💔', '😡', '😴', '🫡', '☕', '🎵',
];

export function isSafeHttpUrl(url?: string): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

interface MessageBubbleProps {
  message: ChatMessage;
  myCode: string;
  threadCode: string;
  perfMode: PerformanceMode;
  isPickerOpen: boolean;
  isUrlCopied: boolean;
  onTogglePicker: (messageId: string) => void;
  onClosePicker: () => void;
  onToggleReaction: (targetCode: string, messageId: string, emoji: string) => void;
  onCopyMediaUrl: (messageId: string, url: string) => void;
}

export const MessageBubble = memo(function MessageBubble({
  message,
  myCode,
  threadCode,
  perfMode,
  isPickerOpen,
  isUrlCopied,
  onTogglePicker,
  onClosePicker,
  onToggleReaction,
  onCopyMediaUrl,
}: MessageBubbleProps) {
  const isMine = message.senderCode === myCode;
  const isFeather = perfMode === 'feather';
  const reactionEntries = Object.entries(message.reactions ?? {}).filter(
    ([, users]) => users.length > 0
  );

  return (
    <div
      className={`chat-item-vis group flex flex-col ${isMine ? 'items-end' : 'items-start'} ${
        isFeather ? '' : 'animate-msg-enter'
      }`}
    >
      <div className="mb-1 flex items-center gap-2 px-1 text-xs text-slate-500 dark:text-slate-400">
        <span className="font-medium text-slate-700 dark:text-slate-200">
          {isMine ? 'You' : message.senderName}
        </span>
        <span aria-hidden="true">·</span>
        <span className="font-mono text-[11px] tabular-nums">
          {formatTime(message.timestamp)}
        </span>
        {message.isAutoMessage && (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-amber-700 dark:text-amber-400">
              Auto Message
            </span>
          </>
        )}
      </div>

      <div
        className={`flex w-full items-end gap-1.5 ${
          isMine ? 'flex-row-reverse' : 'flex-row'
        }`}
      >
        <div
          className={`max-w-[82%] min-w-0 overflow-hidden rounded-2xl text-sm leading-relaxed whitespace-pre-wrap break-words sm:max-w-[70%] ${
            message.kind === 'image' ? 'p-2' : 'px-4 py-2.5'
          } ${
            isMine
              ? 'rounded-tr-sm bg-blue-600 text-white'
              : 'rounded-tl-sm border border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100'
          }`}
        >
          {message.kind === 'voice' && message.audioDataUrl ? (
            <VoiceMessagePlayer
              audioDataUrl={message.audioDataUrl}
              durationSec={message.audioDurationSec}
              isMine={isMine}
            />
          ) : message.kind === 'image' && isSafeHttpUrl(message.mediaUrl) ? (
            <div className="space-y-1.5">
              <img
                src={message.mediaUrl}
                alt={message.text || 'GIF or Meme'}
                loading="lazy"
                decoding="async"
                className="max-h-72 w-full rounded-xl bg-slate-100/80 object-contain dark:bg-slate-950/70"
              />
              <div
                className={`flex items-center justify-between gap-2 px-1 text-[11px] ${
                  isMine ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <span className="truncate font-medium">{message.text}</span>
                <button
                  type="button"
                  onClick={() => onCopyMediaUrl(message.id, message.mediaUrl!)}
                  title="Copy direct image URL"
                  className={`inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 font-medium transition-colors ${
                    isMine
                      ? 'hover:bg-blue-500/50 text-white'
                      : 'hover:bg-slate-100 text-slate-600 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  {isUrlCopied ? (
                    <>
                      <Check className="h-3 w-3" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      Copy URL
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            message.text
          )}
        </div>

        {isMine && message.status === 'read' && (
          <span
            title={message.readAt ? `Read · ${formatTime(message.readAt)}` : 'Read'}
            aria-label="Read"
            className="inline-flex shrink-0 items-center pb-1 text-blue-600 dark:text-blue-400"
          >
            <CheckCheck className="h-4 w-4" />
          </span>
        )}

        {/* Emoji Reaction Trigger & Quick Picker */}
        <div className="relative shrink-0 self-center" data-reaction-picker>
          <button
            type="button"
            onClick={() => onTogglePicker(message.id)}
            aria-label="Add reaction"
            aria-expanded={isPickerOpen}
            title="React to message"
            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-opacity hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 ${
              isPickerOpen
                ? 'opacity-100'
                : 'opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100'
            }`}
          >
            <SmilePlus className="h-3.5 w-3.5" />
          </button>

          {isPickerOpen && (
            <div
              role="menu"
              aria-label="Choose an emoji reaction"
              className={`absolute bottom-9 z-30 grid w-60 max-w-[calc(100vw-3rem)] grid-cols-6 gap-1 rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900 ${
                isMine ? 'right-0' : 'left-0'
              }`}
            >
              {QUICK_REACTIONS.map((emoji) => {
                const hasReacted = Boolean(message.reactions?.[emoji]?.includes(myCode));
                return (
                  <button
                    key={emoji}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onToggleReaction(threadCode, message.id, emoji);
                      onClosePicker();
                    }}
                    className={`flex h-8 w-8 items-center justify-center rounded-lg text-base hover:bg-slate-100 dark:hover:bg-slate-800 ${
                      isFeather ? '' : 'transition-transform hover:scale-110'
                    } ${
                      hasReacted
                        ? 'bg-blue-50 ring-1 ring-blue-300 dark:bg-blue-950/70 dark:ring-blue-700'
                        : ''
                    }`}
                  >
                    {emoji}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {reactionEntries.length > 0 && (
        <div
          className={`mt-1.5 flex flex-wrap gap-1.5 ${
            isMine ? 'justify-end' : 'justify-start'
          }`}
        >
          {reactionEntries.map(([emoji, users]) => {
            const reactedByMe = users.includes(myCode);
            return (
              <button
                key={emoji}
                type="button"
                onClick={() => onToggleReaction(threadCode, message.id, emoji)}
                aria-pressed={reactedByMe}
                title={reactedByMe ? 'Remove your reaction' : 'Add reaction'}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-xs font-medium transition-colors tabular-nums ${
                  reactedByMe
                    ? 'border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span>{emoji}</span>
                <span className="font-mono text-[11px]">{users.length}</span>
              </button>
            );
          })}
        </div>
      )}

      {isMine && message.status === 'offline' && (
        <span className="mt-1 px-1 text-[11px] text-amber-700 dark:text-amber-400">
          Recipient was offline — not delivered
        </span>
      )}
    </div>
  );
});
