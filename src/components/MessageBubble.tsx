import { Fragment, memo } from 'react';
import {
  Check,
  CheckCheck,
  Copy,
  ExternalLink,
  MessageSquare,
  Plus,
  SmilePlus,
  UserPlus,
} from 'lucide-react';
import { formatTime } from '../lib/friendCode';
import { tokenizeMessageText } from '../lib/messageParser';
import type {
  ChatMessage,
  PerformanceMode,
  ThreadConnectionStatus,
} from '../types/chat';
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
  contactStatuses: Record<string, ThreadConnectionStatus>;
  isPickerOpen: boolean;
  isUrlCopied: boolean;
  onTogglePicker: (messageId: string) => void;
  onClosePicker: () => void;
  onOpenFullReactionPicker: (messageId: string) => void;
  onToggleReaction: (targetCode: string, messageId: string, emoji: string) => void;
  onCopyMediaUrl: (messageId: string, url: string) => void;
  onAddContact: (code: string, name?: string) => void;
}

export const MessageBubble = memo(function MessageBubble({
  message,
  myCode,
  threadCode,
  perfMode,
  contactStatuses,
  isPickerOpen,
  isUrlCopied,
  onTogglePicker,
  onClosePicker,
  onOpenFullReactionPicker,
  onToggleReaction,
  onCopyMediaUrl,
  onAddContact,
}: MessageBubbleProps) {
  const isMine = message.senderCode === myCode;
  const isFeather = perfMode === 'feather';
  const reactionEntries = Object.entries(message.reactions ?? {}).filter(
    ([, users]) => users.length > 0
  );

  const renderContactActionLabel = (code: string) => {
    if (code === myCode) return 'You';
    const status = contactStatuses[code];
    if (status === 'accepted') return 'Open Chat';
    if (status === 'pending_outgoing') return 'Request Sent';
    return 'Add Contact';
  };

  const renderRichText = (rawText: string) => {
    const segments = tokenizeMessageText(rawText);
    if (segments.length === 0) return rawText;

    return segments.map((seg, idx) => {
      if (seg.type === 'text') {
        return <Fragment key={idx}>{seg.value}</Fragment>;
      }

      if (seg.type === 'link') {
        return (
          <a
            key={idx}
            href={seg.href}
            target="_blank"
            rel="noopener noreferrer"
            title={`Open ${seg.href}`}
            className={`inline items-center gap-0.5 font-medium underline underline-offset-2 break-all ${
              isMine
                ? 'text-white decoration-blue-200 hover:text-blue-100'
                : 'text-blue-600 decoration-blue-500/60 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300'
            }`}
          >
            <span>{seg.display}</span>
            <ExternalLink className="ml-1 inline h-3 w-3 align-text-bottom opacity-80" aria-hidden="true" />
          </a>
        );
      }

      const isSelfCode = seg.code === myCode;
      if (isSelfCode) {
        return (
          <span
            key={idx}
            className={`mx-0.5 inline-flex items-center rounded-md px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums ${
              isMine
                ? 'bg-blue-500/45 text-white'
                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            {seg.code}
          </span>
        );
      }

      const status = contactStatuses[seg.code];
      const isAccepted = status === 'accepted';
      const isPending = status === 'pending_outgoing';

      return (
        <button
          key={idx}
          type="button"
          onClick={() => onAddContact(seg.code)}
          title={
            isAccepted
              ? `Open chat with ${seg.code}`
              : isPending
              ? `Connection request sent to ${seg.code}`
              : `Click to add ${seg.code} as a contact`
          }
          className={`mx-0.5 inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 align-baseline text-xs font-semibold transition-colors whitespace-nowrap ${
            isMine
              ? 'border-white/30 bg-white/15 text-white hover:bg-white/25'
              : isAccepted
              ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-950'
              : 'border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60'
          }`}
        >
          {isAccepted ? (
            <MessageSquare className="h-3 w-3 shrink-0" />
          ) : (
            <UserPlus className="h-3 w-3 shrink-0" />
          )}
          <span className="font-mono tabular-nums">{seg.code}</span>
          <span className="text-[11px] opacity-90">
            · {isAccepted ? 'Chat' : isPending ? 'Sent' : 'Add'}
          </span>
        </button>
      );
    });
  };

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
          ) : message.kind === 'contact' && message.sharedCode ? (
            <div className="min-w-[200px] space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p
                    className={`text-[11px] font-medium ${
                      isMine ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    Shared Friend Code
                  </p>
                  <p className="truncate text-sm font-semibold">
                    {message.sharedName || `Friend ${message.sharedCode}`}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-lg px-2.5 py-1 font-mono text-sm font-bold tracking-[0.14em] tabular-nums ${
                    isMine
                      ? 'bg-blue-500/50 text-white'
                      : 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                  }`}
                >
                  {message.sharedCode}
                </span>
              </div>

              <button
                type="button"
                disabled={message.sharedCode === myCode}
                onClick={() => onAddContact(message.sharedCode!, message.sharedName)}
                className={`inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition-colors disabled:opacity-60 whitespace-nowrap ${
                  isMine
                    ? 'bg-white text-blue-700 hover:bg-blue-50'
                    : contactStatuses[message.sharedCode] === 'accepted'
                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                    : 'bg-blue-600 text-white hover:bg-blue-700'
                }`}
              >
                {contactStatuses[message.sharedCode] === 'accepted' ? (
                  <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <UserPlus className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>{renderContactActionLabel(message.sharedCode)}</span>
              </button>
            </div>
          ) : (
            renderRichText(message.text)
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
              className={`absolute bottom-9 z-30 w-60 max-w-[calc(100vw-3rem)] rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900 ${
                isMine ? 'right-0' : 'left-0'
              }`}
            >
              <div className="grid grid-cols-6 gap-1">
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

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onClosePicker();
                  onOpenFullReactionPicker(message.id);
                }}
                className="mt-2 flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>More emojis...</span>
              </button>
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
