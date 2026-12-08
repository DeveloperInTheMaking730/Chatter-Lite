import { Fragment, memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  CheckCheck,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Film,
  MessageSquare,
  Pin,
  PinOff,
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

const UPLOAD_MEDIA_URL_REGEX =
  /^\/api\/uploads\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\?token=[0-9a-f]{32}$/i;

export function isSafeMediaUrl(url?: string): url is string {
  if (!url) return false;
  const trimmed = url.trim();
  if (UPLOAD_MEDIA_URL_REGEX.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function formatFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getFileDownloadHref(url: string): string {
  if (UPLOAD_MEDIA_URL_REGEX.test(url)) {
    return `${url}&download=1`;
  }
  return url;
}

function renderHighlightedSubstring(
  text: string,
  query: string,
  isMine: boolean
): ReactNode {
  const needle = query.trim();
  if (!needle || !text) return text;
  const lowerText = text.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  let idx = lowerText.indexOf(lowerNeedle);
  if (idx === -1) return text;

  const nodes: ReactNode[] = [];
  let cursor = 0;
  let keyCounter = 0;

  while (idx !== -1) {
    if (idx > cursor) {
      nodes.push(text.slice(cursor, idx));
    }
    const matchedSlice = text.slice(idx, idx + needle.length);
    nodes.push(
      <mark
        key={keyCounter++}
        className={`rounded-sm px-0.5 font-semibold ${
          isMine
            ? 'bg-amber-300 text-slate-950'
            : 'bg-amber-200 text-slate-950 dark:bg-amber-400/90 dark:text-slate-950'
        }`}
      >
        {matchedSlice}
      </mark>
    );
    cursor = idx + needle.length;
    idx = lowerText.indexOf(lowerNeedle, cursor);
  }

  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }
  return <>{nodes}</>;
}

interface MessageBubbleProps {
  message: ChatMessage;
  myCode: string;
  threadCode: string;
  perfMode: PerformanceMode;
  compactMode?: boolean;
  contactStatuses: Record<string, ThreadConnectionStatus>;
  isPickerOpen: boolean;
  isUrlCopied: boolean;
  searchQuery?: string;
  isSearchMatch?: boolean;
  isActiveSearchMatch?: boolean;
  isJumpHighlighted?: boolean;
  onTogglePicker: (messageId: string) => void;
  onClosePicker: () => void;
  onOpenFullReactionPicker: (messageId: string) => void;
  onToggleReaction: (targetCode: string, messageId: string, emoji: string) => void;
  onTogglePin: (targetCode: string, messageId: string) => void;
  onCopyMediaUrl: (messageId: string, url: string) => void;
  onPreviewImage?: (url: string, title: string) => void;
  onAddContact: (code: string, name?: string) => void;
  registerMessageRef?: (messageId: string, el: HTMLDivElement | null) => void;
}

export const MessageBubble = memo(function MessageBubble({
  message,
  myCode,
  threadCode,
  perfMode,
  compactMode = false,
  contactStatuses,
  isPickerOpen,
  isUrlCopied,
  searchQuery = '',
  isSearchMatch = false,
  isActiveSearchMatch = false,
  isJumpHighlighted = false,
  onTogglePicker,
  onClosePicker,
  onOpenFullReactionPicker,
  onToggleReaction,
  onTogglePin,
  onCopyMediaUrl,
  onPreviewImage,
  onAddContact,
  registerMessageRef,
}: MessageBubbleProps) {
  const isMine = message.senderCode === myCode;
  const isFeather = perfMode === 'feather';
  const trimmedSearch = searchQuery.trim();
  const reactionEntries = Object.entries(message.reactions ?? {}).filter(
    ([, users]) => users.length > 0
  );
  const pickerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const pickerMenuRef = useRef<HTMLDivElement | null>(null);
  const [pickerCoords, setPickerCoords] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);

  useLayoutEffect(() => {
    if (!isPickerOpen) {
      setPickerCoords(null);
      return;
    }

    const updatePosition = () => {
      const triggerEl = pickerTriggerRef.current;
      if (!triggerEl) return;
      const rect = triggerEl.getBoundingClientRect();
      const width = Math.min(252, window.innerWidth - 24);
      const menuHeight = pickerMenuRef.current?.offsetHeight || 224;
      const desiredLeft = isMine ? rect.right - width : rect.left;
      const left = Math.max(12, Math.min(desiredLeft, window.innerWidth - width - 12));
      const spaceAbove = rect.top - 12;
      const top =
        spaceAbove >= menuHeight
          ? rect.top - menuHeight - 8
          : Math.min(rect.bottom + 8, Math.max(12, window.innerHeight - menuHeight - 12));
      setPickerCoords({ top, left, width });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isPickerOpen, isMine]);

  const renderContactActionLabel = (code: string) => {
    if (code === myCode) return 'You';
    const status = contactStatuses[code];
    if (status === 'accepted') return 'Open Chat';
    if (status === 'pending_outgoing') return 'Request Sent';
    return 'Add Contact';
  };

  const renderRichText = (rawText: string) => {
    const segments = tokenizeMessageText(rawText);
    if (segments.length === 0) {
      return trimmedSearch
        ? renderHighlightedSubstring(rawText, trimmedSearch, isMine)
        : rawText;
    }

    return segments.map((seg, idx) => {
      if (seg.type === 'text') {
        return (
          <Fragment key={idx}>
            {trimmedSearch
              ? renderHighlightedSubstring(seg.value, trimmedSearch, isMine)
              : seg.value}
          </Fragment>
        );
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
            <span>
              {trimmedSearch
                ? renderHighlightedSubstring(seg.display, trimmedSearch, isMine)
                : seg.display}
            </span>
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
            {trimmedSearch
              ? renderHighlightedSubstring(seg.code, trimmedSearch, isMine)
              : seg.code}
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
          className={`mx-0.5 inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 align-baseline text-xs font-semibold transition-colors whitespace-nowrap sm:px-2 sm:py-0.5 ${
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
          <span className="font-mono tabular-nums">
            {trimmedSearch
              ? renderHighlightedSubstring(seg.code, trimmedSearch, isMine)
              : seg.code}
          </span>
          <span className="text-[11px] opacity-90">
            · {isAccepted ? 'Chat' : isPending ? 'Sent' : 'Add'}
          </span>
        </button>
      );
    });
  };

  const bubbleRingClass =
    isActiveSearchMatch || isJumpHighlighted
      ? 'ring-2 ring-amber-400 ring-offset-2 ring-offset-slate-50 dark:ring-amber-400 dark:ring-offset-slate-950'
      : isSearchMatch
      ? 'ring-1 ring-amber-400/75 dark:ring-amber-400/60'
      : message.pinned
      ? isMine
        ? 'ring-1 ring-amber-300/90 dark:ring-amber-400/60'
        : 'ring-1 ring-amber-300 dark:ring-amber-700/70'
      : '';

  const isLocalUpload = Boolean(message.mediaUrl && UPLOAD_MEDIA_URL_REGEX.test(message.mediaUrl));
  const formattedSize = formatFileSize(message.fileSize);

  return (
    <div
      ref={(el) => registerMessageRef?.(message.id, el)}
      data-message-id={message.id}
      className={`chat-item-vis group flex flex-col ${isMine ? 'items-end' : 'items-start'} ${
        isFeather ? '' : 'animate-msg-enter'
      }`}
    >
      <div
        className={`flex flex-wrap items-center px-1 text-slate-500 dark:text-slate-400 ${
          compactMode ? 'mb-0.5 gap-1.5 text-[11px]' : 'mb-1 gap-2 text-xs'
        }`}
      >
        <span className="font-medium text-slate-700 dark:text-slate-200">
          {isMine
            ? 'You'
            : trimmedSearch
            ? renderHighlightedSubstring(message.senderName, trimmedSearch, false)
            : message.senderName}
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
        {message.pinned && (
          <>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400">
              <Pin className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>
                {message.pinnedByCode === myCode
                  ? 'Pinned by you'
                  : message.pinnedByName
                  ? `Pinned by ${message.pinnedByName}`
                  : 'Pinned'}
              </span>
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
          className={`max-w-[76%] min-w-0 overflow-hidden whitespace-pre-wrap break-words sm:max-w-[70%] ${
            compactMode
              ? 'rounded-xl text-[13px] leading-snug'
              : 'rounded-2xl text-sm leading-relaxed'
          } ${
            message.kind === 'image' || message.kind === 'video'
              ? compactMode
                ? 'p-1.5'
                : 'p-2'
              : compactMode
              ? 'px-3 py-1.5'
              : 'px-4 py-2.5'
          } ${
            isMine
              ? `${compactMode ? 'rounded-tr-xs' : 'rounded-tr-sm'} bg-blue-600 text-white`
              : `${compactMode ? 'rounded-tl-xs' : 'rounded-tl-sm'} border border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100`
          } ${bubbleRingClass}`}
        >
          {message.kind === 'voice' && message.audioDataUrl ? (
            <VoiceMessagePlayer
              audioDataUrl={message.audioDataUrl}
              durationSec={message.audioDurationSec}
              isMine={isMine}
            />
          ) : message.kind === 'image' && isSafeMediaUrl(message.mediaUrl) ? (
            <div className={compactMode ? 'space-y-1' : 'space-y-1.5'}>
              <button
                type="button"
                onClick={() =>
                  onPreviewImage?.(
                    message.mediaUrl!,
                    message.fileName || message.text || 'Image'
                  )
                }
                aria-label={`View ${message.fileName || message.text || 'image'} full size`}
                className="block w-full overflow-hidden rounded-xl bg-slate-100/80 text-left dark:bg-slate-950/70"
              >
                <img
                  src={message.mediaUrl}
                  alt={message.fileName || message.text || 'Shared image'}
                  loading="lazy"
                  decoding="async"
                  className={`${compactMode ? 'max-h-56' : 'max-h-72'} w-full object-contain`}
                />
              </button>
              <div
                className={`flex items-center justify-between gap-2 px-1 text-[11px] ${
                  isMine ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <span className="truncate font-medium">
                  {trimmedSearch
                    ? renderHighlightedSubstring(
                        message.fileName || message.text,
                        trimmedSearch,
                        isMine
                      )
                    : message.fileName || message.text}
                  {formattedSize ? ` · ${formattedSize}` : ''}
                </span>
                {isLocalUpload ? (
                  <a
                    href={getFileDownloadHref(message.mediaUrl)}
                    download={message.fileName || 'image'}
                    className={`inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors whitespace-nowrap sm:min-h-0 sm:px-1.5 sm:py-0.5 ${
                      isMine
                        ? 'hover:bg-blue-500/50 text-white'
                        : 'hover:bg-slate-100 text-slate-600 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Download className="h-3 w-3" />
                    <span>Save</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => onCopyMediaUrl(message.id, message.mediaUrl!)}
                    title="Copy direct image URL"
                    className={`inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors whitespace-nowrap sm:min-h-0 sm:px-1.5 sm:py-0.5 ${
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
                )}
              </div>
            </div>
          ) : message.kind === 'video' && isSafeMediaUrl(message.mediaUrl) ? (
            <div className={compactMode ? 'space-y-1' : 'space-y-1.5'}>
              <video
                src={message.mediaUrl}
                controls
                playsInline
                preload="metadata"
                className={`${compactMode ? 'max-h-56' : 'max-h-72'} w-full rounded-xl bg-slate-950`}
              />
              <div
                className={`flex items-center justify-between gap-2 px-1 text-[11px] ${
                  isMine ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <span className="inline-flex min-w-0 items-center gap-1 truncate font-medium">
                  <Film className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    {trimmedSearch
                      ? renderHighlightedSubstring(
                          message.fileName || message.text || 'Video',
                          trimmedSearch,
                          isMine
                        )
                      : message.fileName || message.text || 'Video'}
                  </span>
                  {formattedSize && (
                    <span className="shrink-0 font-mono tabular-nums">· {formattedSize}</span>
                  )}
                </span>
                <a
                  href={getFileDownloadHref(message.mediaUrl)}
                  download={message.fileName || 'video'}
                  className={`inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors whitespace-nowrap sm:min-h-0 sm:px-1.5 sm:py-0.5 ${
                    isMine
                      ? 'hover:bg-blue-500/50 text-white'
                      : 'hover:bg-slate-100 text-slate-600 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <Download className="h-3 w-3" />
                  <span>Save</span>
                </a>
              </div>
            </div>
          ) : message.kind === 'file' && isSafeMediaUrl(message.mediaUrl) ? (
            <div className="flex w-full min-w-0 items-center justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                    isMine
                      ? 'bg-white/20 text-white'
                      : 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400'
                  }`}
                >
                  <FileText className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold">
                    {trimmedSearch
                      ? renderHighlightedSubstring(
                          message.fileName || message.text || 'Attachment',
                          trimmedSearch,
                          isMine
                        )
                      : message.fileName || message.text || 'Attachment'}
                  </p>
                  <p
                    className={`mt-0.5 font-mono text-[11px] tabular-nums ${
                      isMine ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {formattedSize || 'File attachment'}
                  </p>
                </div>
              </div>

              <a
                href={getFileDownloadHref(message.mediaUrl)}
                download={message.fileName || 'attachment'}
                aria-label={`Download ${message.fileName || 'file'}`}
                className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap sm:h-8 sm:px-2.5 ${
                  isMine
                    ? 'bg-white text-blue-700 hover:bg-blue-50'
                    : 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white'
                }`}
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download</span>
              </a>
            </div>
          ) : message.kind === 'contact' && message.sharedCode ? (
            <div className="min-w-[190px] space-y-2.5">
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
                    {trimmedSearch
                      ? renderHighlightedSubstring(
                          message.sharedName || `Friend ${message.sharedCode}`,
                          trimmedSearch,
                          isMine
                        )
                      : message.sharedName || `Friend ${message.sharedCode}`}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-lg px-2.5 py-1 font-mono text-sm font-bold tracking-[0.14em] tabular-nums ${
                    isMine
                      ? 'bg-blue-500/50 text-white'
                      : 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100'
                  }`}
                >
                  {trimmedSearch
                    ? renderHighlightedSubstring(message.sharedCode, trimmedSearch, isMine)
                    : message.sharedCode}
                </span>
              </div>

              <button
                type="button"
                disabled={message.sharedCode === myCode}
                onClick={() => onAddContact(message.sharedCode!, message.sharedName)}
                className={`inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition-colors disabled:opacity-60 whitespace-nowrap sm:min-h-[38px] ${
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

        {/* Compact Reaction & Pin Actions (stacked on mobile, inline on sm+ so zero overlap) */}
        <div
          className={`flex shrink-0 flex-col items-center gap-1 self-center sm:flex-row ${
            isMine ? 'sm:flex-row-reverse' : 'sm:flex-row'
          }`}
        >
          <div className="relative shrink-0" data-reaction-picker>
            <button
              ref={pickerTriggerRef}
              type="button"
              onClick={() => onTogglePicker(message.id)}
              aria-label="Add reaction"
              aria-expanded={isPickerOpen}
              title="React to message"
              className={`inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-opacity hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 sm:h-7 sm:w-7 ${
                isPickerOpen
                  ? 'opacity-100'
                  : 'opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100'
              }`}
            >
              <SmilePlus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            </button>

            {isPickerOpen &&
              typeof document !== 'undefined' &&
              createPortal(
                <div
                  ref={pickerMenuRef}
                  data-reaction-picker
                  role="menu"
                  aria-label="Choose an emoji reaction"
                  style={
                    pickerCoords
                      ? {
                          position: 'fixed',
                          top: pickerCoords.top,
                          left: pickerCoords.left,
                          width: pickerCoords.width,
                        }
                      : {
                          position: 'fixed',
                          top: -9999,
                          left: -9999,
                          width: 252,
                          visibility: 'hidden',
                        }
                  }
                  className="z-50 rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900"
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
                          className={`flex h-9 w-9 items-center justify-center rounded-lg text-base hover:bg-slate-100 dark:hover:bg-slate-800 sm:h-8 sm:w-8 ${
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
                    className="mt-2 flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-[34px] whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>More emojis...</span>
                  </button>
                </div>,
                document.body
              )}
          </div>

          <button
            type="button"
            onClick={() => onTogglePin(threadCode, message.id)}
            aria-label={message.pinned ? 'Unpin message' : 'Pin message'}
            aria-pressed={Boolean(message.pinned)}
            title={message.pinned ? 'Unpin message' : 'Pin message'}
            className={`inline-flex h-10 w-10 items-center justify-center rounded-lg border transition-opacity sm:h-7 sm:w-7 ${
              message.pinned
                ? 'border-amber-300 bg-amber-50 text-amber-700 opacity-100 hover:bg-amber-100 dark:border-amber-700/70 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-950'
                : `border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 ${
                    isPickerOpen
                      ? 'opacity-100'
                      : 'opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100'
                  }`
            }`}
          >
            {message.pinned ? (
              <PinOff className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            ) : (
              <Pin className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            )}
          </button>
        </div>
      </div>

      {reactionEntries.length > 0 && (
        <div
          className={`flex flex-wrap ${
            compactMode ? 'mt-1 gap-1' : 'mt-1.5 gap-1.5'
          } ${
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
                className={`inline-flex items-center gap-1 rounded-lg border font-medium transition-colors tabular-nums whitespace-nowrap ${
                  compactMode
                    ? 'min-h-[30px] px-2 py-0.5 text-[11px] sm:min-h-0 sm:px-1.5 sm:py-0'
                    : 'min-h-[34px] px-2.5 py-1 text-xs sm:min-h-0 sm:px-2 sm:py-0.5'
                } ${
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
        <span
          className={`${compactMode ? 'mt-0.5' : 'mt-1'} px-1 text-[11px] text-amber-700 dark:text-amber-400`}
        >
          Recipient was offline — not delivered
        </span>
      )}
    </div>
  );
});
