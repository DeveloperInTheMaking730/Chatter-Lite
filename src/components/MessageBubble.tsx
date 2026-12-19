import { Fragment, memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  BarChart3,
  Check,
  CheckCheck,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Film,
  Forward,
  Lock,
  Mail,
  MapPin,
  MapPinOff,
  MessageSquare,
  MoreHorizontal,
  Navigation,
  Phone,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Reply,
  RotateCcw,
  Route,
  ShieldAlert,
  SmilePlus,
  Sparkles,
  Square,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  DEFAULT_BUBBLE_GRADIENT_BRIGHTNESS,
  getBubbleGradientTheme,
  getBubbleGradientVisualStyle,
  type BubbleGradientApplyTo,
  type BubbleGradientId,
} from '../lib/bubbleThemes';
import { decryptUploadedFileToBlobUrl } from '../lib/e2ee';
import {
  AnimatedEmoji,
  isEmojiOnlyMessage,
  renderTextWithAnimatedEmojis,
  type AnimatedEmojiVariant,
} from '../lib/emojiAnim';
import { formatTime } from '../lib/friendCode';
import { extractGroupInviteTokenFromInput } from '../lib/groupInvite';
import {
  parseInlineFormattedText,
  tokenizeMessageText,
  type InlineFormattedSegment,
} from '../lib/messageParser';
import type {
  ChatMessage,
  MessageFontStyle,
  QuotedMessageRef,
  ThreadConnectionStatus,
} from '../types/chat';
import { VoiceMessagePlayer } from './VoiceMessagePlayer';
import type { VoiceVisualizerStyle } from './VoiceWaveformVisualizer';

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
  isMine: boolean,
  emojiVariant: AnimatedEmojiVariant = 'chat'
): ReactNode {
  const needle = query.trim();
  if (!needle || !text) return renderTextWithAnimatedEmojis(text, emojiVariant);
  const lowerText = text.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  let idx = lowerText.indexOf(lowerNeedle);
  if (idx === -1) return renderTextWithAnimatedEmojis(text, emojiVariant);

  const nodes: ReactNode[] = [];
  let cursor = 0;
  let keyCounter = 0;

  while (idx !== -1) {
    if (idx > cursor) {
      nodes.push(
        <Fragment key={`pre-${keyCounter}`}>
          {renderTextWithAnimatedEmojis(text.slice(cursor, idx), emojiVariant, `pre-${keyCounter}`)}
        </Fragment>
      );
    }
    const matchedSlice = text.slice(idx, idx + needle.length);
    nodes.push(
      <mark
        key={`mark-${keyCounter}`}
        className={`rounded-sm px-0.5 font-semibold ${
          isMine
            ? 'bg-amber-300 text-slate-950'
            : 'bg-amber-200 text-slate-950 dark:bg-amber-400/90 dark:text-slate-950'
        }`}
      >
        {renderTextWithAnimatedEmojis(matchedSlice, emojiVariant, `mk-${keyCounter}`)}
      </mark>
    );
    keyCounter++;
    cursor = idx + needle.length;
    idx = lowerText.indexOf(lowerNeedle, cursor);
  }

  if (cursor < text.length) {
    nodes.push(
      <Fragment key={`post-${keyCounter}`}>
        {renderTextWithAnimatedEmojis(text.slice(cursor), emojiVariant, `post-${keyCounter}`)}
      </Fragment>
    );
  }
  return <>{nodes}</>;
}

function renderInlineSegments(
  segments: InlineFormattedSegment[],
  searchQuery: string,
  isMine: boolean,
  keyPrefix = 'fmt',
  emojiVariant: AnimatedEmojiVariant = 'chat'
): ReactNode {
  const trimmedSearch = searchQuery.trim();
  return segments.map((node, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (node.type) {
      case 'plain':
        return (
          <Fragment key={key}>
            {trimmedSearch
              ? renderHighlightedSubstring(node.value, trimmedSearch, isMine, emojiVariant)
              : renderTextWithAnimatedEmojis(node.value, emojiVariant, key)}
          </Fragment>
        );
      case 'bold':
        return (
          <strong key={key} className="font-bold">
            {renderInlineSegments(node.children, searchQuery, isMine, key, emojiVariant)}
          </strong>
        );
      case 'italic':
        return (
          <em key={key} className="italic">
            {renderInlineSegments(node.children, searchQuery, isMine, key, emojiVariant)}
          </em>
        );
      case 'boldItalic':
        return (
          <strong key={key} className="font-bold italic">
            {renderInlineSegments(node.children, searchQuery, isMine, key, emojiVariant)}
          </strong>
        );
      case 'strike':
        return (
          <del key={key} className="line-through opacity-85">
            {renderInlineSegments(node.children, searchQuery, isMine, key, emojiVariant)}
          </del>
        );
      case 'code':
        return (
          <code
            key={key}
            className={`rounded px-1 py-0.5 font-mono text-[0.86em] break-words [overflow-wrap:anywhere] ${
              isMine
                ? 'bg-blue-500/45 text-white'
                : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100'
            }`}
          >
            {trimmedSearch
              ? renderHighlightedSubstring(node.value, trimmedSearch, isMine, emojiVariant)
              : renderTextWithAnimatedEmojis(node.value, emojiVariant, key)}
          </code>
        );
    }
  });
}

function getMessageFontClass(fontStyle?: MessageFontStyle): string {
  switch (fontStyle) {
    case 'serif':
      return 'msg-font-serif';
    case 'mono':
      return 'msg-font-mono';
    case 'rounded':
      return 'msg-font-rounded';
    case 'handwritten':
      return 'msg-font-handwritten';
    default:
      return 'msg-font-default';
  }
}

export function getQuotedSnippet(msg: ChatMessage): string {
  if (msg.e2eeStatus === 'key_pending') {
    return 'Encrypted message';
  }
  if (msg.e2eeStatus === 'decrypt_failed') {
    return 'Encrypted message (unavailable)';
  }
  if (msg.kind === 'voice') {
    return `Voice note (${msg.audioDurationSec ?? 0}s)`;
  }
  if (msg.kind === 'image') {
    return msg.fileName ? `Image: ${msg.fileName}` : msg.text || 'Shared image';
  }
  if (msg.kind === 'video') {
    return msg.fileName ? `Video: ${msg.fileName}` : msg.text || 'Shared video';
  }
  if (msg.kind === 'file') {
    return msg.fileName ? `File: ${msg.fileName}` : 'File attachment';
  }
  if (msg.kind === 'contact') {
    return msg.sharedName
      ? `Friend Code: ${msg.sharedName} (${msg.sharedCode ?? ''})`
      : `Friend Code: ${msg.sharedCode ?? ''}`;
  }
  if (msg.kind === 'poll' && msg.poll) {
    return `Poll: ${msg.poll.question}`;
  }
  if (msg.kind === 'location' && msg.location) {
    return `ChatLoc (${msg.location.lat.toFixed(4)}, ${msg.location.lng.toFixed(4)})`;
  }
  return msg.text;
}

interface MessageBubbleProps {
  message: ChatMessage;
  myCode: string;
  threadCode: string;
  isGroup?: boolean;
  groupCreatorCode?: string;
  compactMode?: boolean;
  bubbleGradientEnabled?: boolean;
  bubbleGradientId?: BubbleGradientId;
  bubbleGradientApplyTo?: BubbleGradientApplyTo;
  bubbleGradientBrightness?: number;
  isDark?: boolean;
  voiceVisualizerStyle?: VoiceVisualizerStyle;
  voiceLineDensity?: number;
  liveVoiceCaptions?: boolean;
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
  onVotePoll?: (targetCode: string, messageId: string, optionId: string) => void;
  onToggleClosePoll?: (targetCode: string, messageId: string, closed: boolean) => void;
  onQuoteMessage?: (quote: QuotedMessageRef) => void;
  onReplyPrivately?: (quote: QuotedMessageRef) => void;
  onJumpToMessage?: (messageId: string) => void;
  onOpenLocationMap?: (messageId: string) => void;
  onRunQuinnGo?: (messageId: string) => void;
  onStopChatLoc?: (messageId: string) => void;
  isRunningQuinnGo?: boolean;
  quinnGoError?: string | null;
  isEditing?: boolean;
  onSaveEdit?: (messageId: string, nextText: string) => void;
  onCancelEdit?: () => void;
  onRetryMessage?: (targetCode: string, messageId: string) => void;
  onOpenContextMenu?: (messageId: string, clientX: number, clientY: number) => void;
  onOpenGroupInvite?: (token: string) => void;
  registerMessageRef?: (messageId: string, el: HTMLDivElement | null) => void;
  animateEnter?: boolean;
}

export const MessageBubble = memo(function MessageBubble({
  message,
  myCode,
  threadCode,
  isGroup = false,
  groupCreatorCode,
  compactMode = false,
  bubbleGradientEnabled = false,
  bubbleGradientId = 'night_sky',
  bubbleGradientApplyTo = 'all',
  bubbleGradientBrightness = DEFAULT_BUBBLE_GRADIENT_BRIGHTNESS,
  isDark = false,
  voiceVisualizerStyle = 'lines',
  voiceLineDensity = 28,
  liveVoiceCaptions = true,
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
  onVotePoll,
  onToggleClosePoll,
  onQuoteMessage,
  onReplyPrivately,
  onJumpToMessage,
  onOpenLocationMap,
  onRunQuinnGo,
  onStopChatLoc,
  isRunningQuinnGo = false,
  quinnGoError = null,
  isEditing = false,
  onSaveEdit,
  onCancelEdit,
  onRetryMessage,
  onOpenContextMenu,
  onOpenGroupInvite,
  registerMessageRef,
  animateEnter = true,
}: MessageBubbleProps) {
  const isMine = message.senderCode === myCode;
  const isCopyBlocked = !isMine && message.allowCopy === false;
  const trimmedSearch = searchQuery.trim();
  const reactionEntries = Object.entries(message.reactions ?? {}).filter(
    ([, users]) => users.length > 0
  );
  const pickerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const pickerMenuRef = useRef<HTMLDivElement | null>(null);
  const editInputRef = useRef<HTMLTextAreaElement | null>(null);
  const latestMessageTextRef = useRef(message.text);
  latestMessageTextRef.current = message.text;
  const prevEditingIdRef = useRef<string | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const touchStartPointRef = useRef<{ x: number; y: number } | null>(null);
  const [shouldAnimateEnter] = useState(animateEnter);
  const [editDraft, setEditDraft] = useState(message.text);
  const [pickerCoords, setPickerCoords] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    touchStartPointRef.current = null;
  };

  useEffect(() => {
    return () => clearLongPressTimer();
  }, []);

  useEffect(() => {
    if (!isEditing) {
      prevEditingIdRef.current = null;
      return;
    }
    if (prevEditingIdRef.current === message.id) return;
    prevEditingIdRef.current = message.id;
    setEditDraft(latestMessageTextRef.current);
    const raf = requestAnimationFrame(() => {
      const el = editInputRef.current;
      if (el) {
        el.focus();
        const len = el.value.length;
        el.setSelectionRange(len, len);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [isEditing, message.id]);

  const needsFileDecryption = Boolean(
    message.fileEncryption &&
      isSafeMediaUrl(message.mediaUrl) &&
      message.e2eeStatus !== 'key_pending' &&
      message.e2eeStatus !== 'decrypt_failed'
  );
  const [decryptedMediaUrl, setDecryptedMediaUrl] = useState<string | null>(null);
  const [mediaDecryptError, setMediaDecryptError] = useState(false);

  useEffect(() => {
    if (!needsFileDecryption || !message.mediaUrl || !message.fileEncryption) {
      setDecryptedMediaUrl(null);
      setMediaDecryptError(false);
      return;
    }
    let cancelled = false;
    setDecryptedMediaUrl(null);
    setMediaDecryptError(false);
    void decryptUploadedFileToBlobUrl(message.mediaUrl, message.fileEncryption)
      .then((blobUrl) => {
        if (!cancelled) {
          setDecryptedMediaUrl(blobUrl);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setMediaDecryptError(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [needsFileDecryption, message.mediaUrl, message.fileEncryption]);

  // Track real-time poll vote changes so bars and vote counters animate smoothly
  const [animatedPollOptionIds, setAnimatedPollOptionIds] = useState<string[]>([]);
  const prevPollCountsRef = useRef<Record<string, number> | null>(null);

  useEffect(() => {
    if (message.kind !== 'poll' || !message.poll) {
      prevPollCountsRef.current = null;
      return;
    }

    const nextCounts: Record<string, number> = {};
    for (const opt of message.poll.options) {
      nextCounts[opt.id] = opt.votes.length;
    }

    const prevCounts = prevPollCountsRef.current;
    prevPollCountsRef.current = nextCounts;

    if (!prevCounts) {
      return;
    }

    const changed = message.poll.options
      .filter((opt) => prevCounts[opt.id] !== nextCounts[opt.id])
      .map((opt) => opt.id);

    if (changed.length === 0) return;

    setAnimatedPollOptionIds(changed);
    const timer = window.setTimeout(() => {
      setAnimatedPollOptionIds([]);
    }, 850);
    return () => window.clearTimeout(timer);
  }, [message.kind, message.poll]);

  useLayoutEffect(() => {
    if (!isPickerOpen) {
      setPickerCoords(null);
      return;
    }

    let rafId: number | null = null;

    const updatePosition = () => {
      const triggerEl = pickerTriggerRef.current;
      if (!triggerEl) return;
      const rect = triggerEl.getBoundingClientRect();
      const width = Math.min(252, window.innerWidth - 24);
      const menuHeight = pickerMenuRef.current?.offsetHeight || 224;
      const desiredLeft = isMine ? rect.right - width : rect.left;
      const left = Math.round(Math.max(12, Math.min(desiredLeft, window.innerWidth - width - 12)));
      const spaceAbove = rect.top - 12;
      const top = Math.round(
        spaceAbove >= menuHeight
          ? rect.top - menuHeight - 8
          : Math.min(rect.bottom + 8, Math.max(12, window.innerHeight - menuHeight - 12))
      );
      setPickerCoords((prev) =>
        prev &&
        Math.abs(prev.top - top) < 1 &&
        Math.abs(prev.left - left) < 1 &&
        prev.width === width
          ? prev
          : { top, left, width }
      );
    };

    const schedulePositionUpdate = (ev?: Event) => {
      if (
        ev &&
        pickerMenuRef.current &&
        ev.target instanceof Node &&
        pickerMenuRef.current.contains(ev.target)
      ) {
        return;
      }
      if (rafId === null) {
        rafId = requestAnimationFrame(() => {
          rafId = null;
          updatePosition();
        });
      }
    };

    updatePosition();
    window.addEventListener('resize', schedulePositionUpdate);
    window.addEventListener('scroll', schedulePositionUpdate, true);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', schedulePositionUpdate);
      window.removeEventListener('scroll', schedulePositionUpdate, true);
    };
  }, [isPickerOpen, isMine]);

  const renderContactActionLabel = (code: string) => {
    if (code === myCode) return 'You';
    const status = contactStatuses[code];
    if (status === 'accepted') return 'Open Chat';
    if (status === 'pending_outgoing') return 'Request Sent';
    return 'Add Contact';
  };

  const renderRichText = (rawText: string, emojiVariant: AnimatedEmojiVariant = 'chat') => {
    const segments = tokenizeMessageText(rawText);
    if (segments.length === 0) {
      return renderInlineSegments(
        parseInlineFormattedText(rawText),
        trimmedSearch,
        isMine,
        'empty',
        emojiVariant
      );
    }

    return segments.map((seg, idx) => {
      if (seg.type === 'text') {
        const inlineAst = parseInlineFormattedText(seg.value);
        return (
          <Fragment key={idx}>
            {renderInlineSegments(inlineAst, trimmedSearch, isMine, `seg-${idx}`, emojiVariant)}
          </Fragment>
        );
      }

      if (seg.type === 'link') {
        const inviteToken = onOpenGroupInvite ? extractGroupInviteTokenFromInput(seg.href) : null;
        if (inviteToken && onOpenGroupInvite) {
          return (
            <a
              key={idx}
              href={seg.href}
              onClick={(e) => {
                e.preventDefault();
                onOpenGroupInvite(inviteToken);
              }}
              title="Open group invite in this account"
              className={`inline items-center gap-0.5 font-medium underline underline-offset-2 break-all [overflow-wrap:anywhere] ${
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
              <Users className="ml-1 inline h-3 w-3 align-text-bottom opacity-85" aria-hidden="true" />
            </a>
          );
        }
        return (
          <a
            key={idx}
            href={seg.href}
            target="_blank"
            rel="noopener noreferrer"
            title={`Open ${seg.href}`}
            className={`inline items-center gap-0.5 font-medium underline underline-offset-2 break-all [overflow-wrap:anywhere] ${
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
            className={`mx-0.5 inline-flex max-w-full items-center rounded-md px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums break-all ${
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
          className={`mx-0.5 inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg border px-2.5 py-1 align-baseline text-xs font-semibold transition-colors sm:px-2 sm:py-0.5 ${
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
  const resolvedMediaUrl = needsFileDecryption ? decryptedMediaUrl : message.mediaUrl;
  const isEncryptedUploadReady = Boolean(needsFileDecryption && decryptedMediaUrl);
  const formattedSize = formatFileSize(message.fileSize);
  const messageFontClass = getMessageFontClass(message.fontStyle);

  const buildQuoteRef = (fromGroup?: boolean): QuotedMessageRef => ({
    id: message.id,
    senderCode: message.senderCode,
    senderName: message.senderName,
    kind: message.kind ?? 'text',
    text: getQuotedSnippet(message).slice(0, 260),
    ...(fromGroup && isGroup ? { fromGroupCode: threadCode } : {}),
  });

  return (
    <div
      ref={(el) => registerMessageRef?.(message.id, el)}
      data-message-id={message.id}
      className={`chat-item-vis ${
        shouldAnimateEnter ? 'animate-msg-row-enter ' : ''
      }group flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
    >
      <div
        className={`${
          shouldAnimateEnter ? 'animate-msg-meta-enter ' : ''
        }flex max-w-full flex-wrap items-center px-1 text-slate-500 dark:text-slate-400 ${
          isMine ? 'justify-end' : 'justify-start'
        } ${
          compactMode ? 'mb-0.5 gap-1.5 text-[11px]' : 'mb-1 gap-2 text-xs'
        }`}
      >
        <span
          className={
            isGroup && !isMine
              ? 'font-semibold text-blue-700 dark:text-blue-300'
              : 'font-medium text-slate-700 dark:text-slate-200'
          }
        >
          {isMine
            ? 'You'
            : trimmedSearch
            ? renderHighlightedSubstring(message.senderName, trimmedSearch, false)
            : message.senderName}
        </span>
        {isGroup && !isMine && (
          <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
            #{message.senderCode}
          </span>
        )}
        <span aria-hidden="true">·</span>
        <span className="font-mono text-[11px] tabular-nums">
          {formatTime(message.timestamp)}
        </span>
        {(message.e2ee || message.e2eeStatus === 'decrypted') && (
          <span
            title={
              message.e2eeStatus === 'key_pending'
                ? 'Waiting for peer encryption key'
                : message.e2eeStatus === 'decrypt_failed'
                ? 'Unable to decrypt message'
                : 'End-to-end encrypted'
            }
            className={`inline-flex items-center ${
              message.e2eeStatus === 'decrypt_failed'
                ? 'text-red-500 dark:text-red-400'
                : message.e2eeStatus === 'key_pending'
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-600/85 dark:text-emerald-400/85'
            }`}
          >
            <Lock className="h-2.5 w-2.5 shrink-0" aria-label="End-to-end encrypted" />
          </span>
        )}
        {message.forwarded && (
          <>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 font-medium text-slate-500 dark:text-slate-400">
              <Forward className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Forwarded</span>
            </span>
          </>
        )}
        {message.editedAt && (
          <span
            title={`Edited at ${formatTime(message.editedAt)}`}
            className="text-[11px] italic text-slate-400 dark:text-slate-500"
          >
            (edited)
          </span>
        )}
        {message.allowCopy === false && (
          <span
            title="Copying disabled by sender"
            className="inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-400 dark:text-slate-500"
          >
            <Lock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
            <span>Copy off</span>
          </span>
        )}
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
        className={`flex w-full min-w-0 items-end gap-1.5 ${
          isMine ? 'flex-row-reverse' : 'flex-row'
        }`}
      >
        <div
          onContextMenu={(e) => {
            if (isEditing || !onOpenContextMenu) return;
            e.preventDefault();
            e.stopPropagation();
            onOpenContextMenu(message.id, e.clientX, e.clientY);
          }}
          onTouchStart={(e) => {
            if (isEditing || !onOpenContextMenu || e.touches.length !== 1) return;
            const touch = e.touches[0];
            const startX = touch.clientX;
            const startY = touch.clientY;
            clearLongPressTimer();
            touchStartPointRef.current = { x: startX, y: startY };
            longPressTimerRef.current = window.setTimeout(() => {
              longPressTimerRef.current = null;
              touchStartPointRef.current = null;
              onOpenContextMenu(message.id, startX, startY);
            }, 480);
          }}
          onTouchMove={(e) => {
            const start = touchStartPointRef.current;
            if (!start || e.touches.length !== 1) {
              clearLongPressTimer();
              return;
            }
            const touch = e.touches[0];
            if (Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 8) {
              clearLongPressTimer();
            }
          }}
          onTouchEnd={clearLongPressTimer}
          onTouchCancel={clearLongPressTimer}
          onCopy={(e) => {
            if (isCopyBlocked) {
              e.preventDefault();
            }
          }}
          {...(() => {
            const shouldApplyGradient =
              bubbleGradientEnabled && (isMine || bubbleGradientApplyTo === 'all');
            if (!shouldApplyGradient) return {};
            const visual = getBubbleGradientVisualStyle(
              bubbleGradientId,
              bubbleGradientBrightness,
              { isDark, isPeer: !isMine }
            );
            return {
              'data-bubble-tone': visual.tone,
              style: {
                backgroundColor: visual.backgroundColor,
                backgroundImage: visual.backgroundImage,
                borderColor: visual.borderColor,
                boxShadow: visual.boxShadow,
                color: visual.color,
              },
            };
          })()}
          className={`${
            shouldAnimateEnter ? (isMine ? 'animate-msg-enter-mine ' : 'animate-msg-enter-peer ') : ''
          }max-w-[78%] min-w-0 overflow-hidden break-words [overflow-wrap:anywhere] sm:max-w-[70%] ${
            isCopyBlocked ? 'select-none' : ''
          } ${
            message.kind === 'poll'
              ? 'w-[270px] sm:w-[300px]'
              : message.kind === 'location'
              ? 'w-[280px] sm:w-[320px]'
              : ''
          } ${
            compactMode
              ? 'rounded-[18px] text-[13px] leading-snug'
              : 'rounded-[22px] text-sm leading-relaxed'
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
              ? `${compactMode ? 'rounded-tr-md' : 'rounded-tr-lg'} ${
                  bubbleGradientEnabled
                    ? getBubbleGradientTheme(bubbleGradientId).bubbleClass
                    : 'bg-blue-600 text-white'
                }`
              : `${compactMode ? 'rounded-tl-md' : 'rounded-tl-lg'} ${
                  bubbleGradientEnabled && bubbleGradientApplyTo === 'all'
                    ? getBubbleGradientTheme(bubbleGradientId).peerBubbleClass
                    : 'border border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100'
                }`
          } ${bubbleRingClass}`}
        >
          {message.replyTo && (
            <button
              type="button"
              disabled={Boolean(message.replyTo.fromGroupCode && !isGroup) || !onJumpToMessage}
              onClick={() => {
                if (!message.replyTo?.fromGroupCode || isGroup) {
                  onJumpToMessage?.(message.replyTo!.id);
                }
              }}
              className={`mb-2 block w-full min-w-0 overflow-hidden rounded-xl border-l-2 px-2.5 py-1.5 text-left transition-colors disabled:cursor-default ${
                isMine
                  ? 'border-white/75 bg-white/15 text-blue-50 hover:bg-white/20 disabled:hover:bg-white/15'
                  : 'border-blue-500 bg-slate-100/85 text-slate-700 hover:bg-slate-200/70 disabled:hover:bg-slate-100/85 dark:border-blue-400 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                <span className="min-w-0 truncate">
                  {message.replyTo.senderCode === myCode
                    ? 'You'
                    : trimmedSearch
                    ? renderHighlightedSubstring(
                        message.replyTo.senderName,
                        trimmedSearch,
                        isMine
                      )
                    : message.replyTo.senderName}
                </span>
                {message.replyTo.fromGroupName && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      isMine
                        ? 'bg-white/20 text-white'
                        : 'bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300'
                    }`}
                  >
                    Private reply · {message.replyTo.fromGroupName}
                  </span>
                )}
              </div>
              <p
                className={`mt-0.5 line-clamp-2 break-words [overflow-wrap:anywhere] text-xs ${
                  isMine ? 'text-blue-100/95' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {trimmedSearch
                  ? renderHighlightedSubstring(message.replyTo.text, trimmedSearch, isMine)
                  : renderTextWithAnimatedEmojis(message.replyTo.text, 'chat', 'reply')}
              </p>
            </button>
          )}
          {message.e2eeStatus === 'key_pending' ? (
            <span
              className={`inline-flex items-center gap-1.5 italic ${
                isMine ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span>Encrypted message — waiting for key exchange</span>
            </span>
          ) : message.e2eeStatus === 'decrypt_failed' ? (
            <span
              className={`inline-flex items-center gap-1.5 italic ${
                isMine ? 'text-blue-100' : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              <span>Unable to decrypt this message (different encryption key)</span>
            </span>
          ) : message.kind === 'voice' && message.audioDataUrl ? (
            <VoiceMessagePlayer
              audioDataUrl={message.audioDataUrl}
              durationSec={message.audioDurationSec}
              isMine={isMine}
              visualizerStyle={voiceVisualizerStyle}
              lineDensity={voiceLineDensity}
              liveCaptionsEnabled={liveVoiceCaptions}
            />
          ) : (message.kind === 'image' || message.kind === 'video' || message.kind === 'file') &&
            needsFileDecryption &&
            !resolvedMediaUrl ? (
            <div
              className={`flex items-center gap-2 text-xs ${
                isMine ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span>
                {mediaDecryptError
                  ? `Unable to decrypt ${message.fileName || 'attachment'}.`
                  : `Decrypting ${message.fileName || 'attachment'}...`}
              </span>
            </div>
          ) : message.kind === 'image' && resolvedMediaUrl && (isEncryptedUploadReady || isSafeMediaUrl(resolvedMediaUrl)) ? (
            <div className={compactMode ? 'space-y-1' : 'space-y-1.5'}>
              <button
                type="button"
                onClick={() =>
                  onPreviewImage?.(
                    resolvedMediaUrl,
                    message.fileName || message.text || 'Image'
                  )
                }
                aria-label={`View ${message.fileName || message.text || 'image'} full size`}
                className="block w-full overflow-hidden rounded-xl bg-slate-100/80 text-left dark:bg-slate-950/70"
              >
                <img
                  src={resolvedMediaUrl}
                  alt={message.fileName || message.text || 'Shared image'}
                  loading="lazy"
                  decoding="async"
                  className={`${compactMode ? 'max-h-56' : 'max-h-72'} w-full object-contain`}
                />
              </button>
              <div
                className={`flex min-w-0 items-center justify-between gap-2 px-1 text-[11px] ${
                  isMine ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <span className="min-w-0 truncate font-medium">
                  {trimmedSearch
                    ? renderHighlightedSubstring(
                        message.fileName || message.text,
                        trimmedSearch,
                        isMine
                      )
                    : message.fileName || message.text}
                  {formattedSize ? ` · ${formattedSize}` : ''}
                </span>
                {isEncryptedUploadReady ? (
                  <a
                    href={resolvedMediaUrl}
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
                ) : isLocalUpload ? (
                  <a
                    href={getFileDownloadHref(resolvedMediaUrl)}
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
                ) : message.fileName ? (
                  <a
                    href={resolvedMediaUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    download={message.fileName}
                    className={`inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors whitespace-nowrap sm:min-h-0 sm:px-1.5 sm:py-0.5 ${
                      isMine
                        ? 'hover:bg-blue-500/50 text-white'
                        : 'hover:bg-slate-100 text-slate-600 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>Open</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => onCopyMediaUrl(message.id, resolvedMediaUrl)}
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
          ) : message.kind === 'video' && resolvedMediaUrl && (isEncryptedUploadReady || isSafeMediaUrl(resolvedMediaUrl)) ? (
            <div className={compactMode ? 'space-y-1' : 'space-y-1.5'}>
              <video
                src={resolvedMediaUrl}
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
                  href={isEncryptedUploadReady ? resolvedMediaUrl : getFileDownloadHref(resolvedMediaUrl)}
                  download={message.fileName || 'video'}
                  target={isLocalUpload || isEncryptedUploadReady ? undefined : '_blank'}
                  rel={isLocalUpload || isEncryptedUploadReady ? undefined : 'noopener noreferrer'}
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
          ) : message.kind === 'file' && resolvedMediaUrl && (isEncryptedUploadReady || isSafeMediaUrl(resolvedMediaUrl)) ? (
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
                href={isEncryptedUploadReady ? resolvedMediaUrl : getFileDownloadHref(resolvedMediaUrl)}
                download={message.fileName || 'attachment'}
                target={isLocalUpload || isEncryptedUploadReady ? undefined : '_blank'}
                rel={isLocalUpload || isEncryptedUploadReady ? undefined : 'noopener noreferrer'}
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
            <div className="w-[220px] max-w-full min-w-0 space-y-2.5">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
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
          ) : message.kind === 'poll' && message.poll ? (
            (() => {
              const poll = message.poll;
              const isClosed = Boolean(poll.closed);
              const canManagePoll = Boolean(
                onToggleClosePoll &&
                  isGroup &&
                  (isMine || (groupCreatorCode && myCode === groupCreatorCode))
              );
              const totalVotes = poll.options.reduce((sum, opt) => sum + opt.votes.length, 0);
              const uniqueVoters = new Set<string>();
              for (const opt of poll.options) {
                for (const voter of opt.votes) {
                  uniqueVoters.add(voter);
                }
              }
              return (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                        isMine ? 'text-blue-100' : 'text-blue-600 dark:text-blue-400'
                      }`}
                    >
                      <BarChart3 className="h-3.5 w-3.5 shrink-0" />
                      <span>Community Poll</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                          isMine
                            ? 'bg-white/15 text-blue-50'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {poll.allowMultiple ? 'Multiple choice' : 'Single choice'}
                      </span>
                      {isClosed && (
                        <span
                          className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                            isMine
                              ? 'bg-amber-300/25 text-amber-100'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          }`}
                        >
                          <Lock className="h-2.5 w-2.5" />
                          <span>Closed</span>
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="break-words [overflow-wrap:anywhere] text-sm font-semibold leading-snug">
                    {trimmedSearch
                      ? renderHighlightedSubstring(poll.question, trimmedSearch, isMine)
                      : renderTextWithAnimatedEmojis(poll.question, 'chat', 'pollq')}
                  </p>

                  <div className="space-y-1.5">
                    {poll.options.map((opt) => {
                      const count = opt.votes.length;
                      const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                      const isVotedByMe = opt.votes.includes(myCode);
                      const isDisabled = isClosed || !isGroup || !onVotePoll;
                      const isOptionAnimating = animatedPollOptionIds.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={isDisabled}
                          data-no-press-scale="true"
                          aria-pressed={isVotedByMe}
                          onClick={() => onVotePoll?.(threadCode, message.id, opt.id)}
                          className={`ui-press-subtle relative block w-full overflow-hidden rounded-xl border px-3 py-2 text-left text-xs transition-[background-color,border-color,box-shadow,transform] duration-200 disabled:cursor-default ${
                            isMine
                              ? isVotedByMe
                                ? 'border-white/70 bg-white/20 text-white shadow-sm'
                                : 'border-white/20 bg-white/10 text-white hover:bg-white/15'
                              : isVotedByMe
                              ? 'border-blue-500 bg-blue-50/75 text-slate-900 shadow-sm dark:border-blue-500 dark:bg-blue-950/55 dark:text-slate-100'
                              : 'border-slate-200 bg-slate-50/80 text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950/50 dark:text-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          <div
                            aria-hidden="true"
                            style={{ width: `${pct}%` }}
                            className={`pointer-events-none absolute inset-y-0 left-0 overflow-hidden transition-[width] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                              isMine
                                ? isVotedByMe
                                  ? 'bg-white/28'
                                  : 'bg-white/14'
                                : isVotedByMe
                                ? 'bg-blue-500/22 dark:bg-blue-500/30'
                                : 'bg-slate-200/75 dark:bg-slate-800/85'
                            }`}
                          >
                            {isOptionAnimating && pct > 0 && (
                              <span
                                className={`animate-poll-bar-shimmer absolute inset-0 bg-gradient-to-r from-transparent ${
                                  isMine ? 'via-white/35' : 'via-blue-400/25 dark:via-sky-300/25'
                                } to-transparent`}
                              />
                            )}
                          </div>
                          <div className="relative z-10 flex min-w-0 items-center justify-between gap-2">
                            <span className="flex min-w-0 flex-1 items-center gap-1.5 font-medium">
                              {isVotedByMe && (
                                <Check
                                  className={`animate-poll-check-pop h-3.5 w-3.5 shrink-0 ${
                                    isMine ? 'text-white' : 'text-blue-600 dark:text-blue-400'
                                  }`}
                                />
                              )}
                              <span className="min-w-0 break-words [overflow-wrap:anywhere]">
                                {trimmedSearch
                                  ? renderHighlightedSubstring(opt.text, trimmedSearch, isMine)
                                  : renderTextWithAnimatedEmojis(opt.text, 'chat', `poll-${opt.id}`)}
                              </span>
                            </span>
                            <span
                              className={`shrink-0 font-mono text-[11px] font-semibold tabular-nums transition-transform duration-300 ${
                                isOptionAnimating ? 'animate-poll-vote-pop' : ''
                              } ${
                                isMine ? 'text-blue-100' : 'text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {count} ({pct}%)
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div
                    className={`flex items-center justify-between gap-2 pt-0.5 text-[11px] ${
                      isMine ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <span
                      className={`tabular-nums transition-transform duration-300 ${
                        animatedPollOptionIds.length > 0 ? 'animate-poll-vote-pop' : ''
                      }`}
                    >
                      {uniqueVoters.size} {uniqueVoters.size === 1 ? 'voter' : 'voters'} ·{' '}
                      {totalVotes} {totalVotes === 1 ? 'vote' : 'votes'}
                    </span>
                    {canManagePoll && (
                      <button
                        type="button"
                        onClick={() => onToggleClosePoll?.(threadCode, message.id, !isClosed)}
                        className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                          isMine
                            ? 'bg-white/15 text-white hover:bg-white/25'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        {isClosed ? 'Reopen Poll' : 'Close Poll'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })()
          ) : message.kind === 'location' && message.location ? (
            (() => {
              const loc = message.location;
              const pts =
                loc.trail.length > 0
                  ? loc.trail
                  : [{ lat: loc.lat, lng: loc.lng, t: loc.updatedAt }];
              const lats = pts.map((p) => p.lat);
              const lngs = pts.map((p) => p.lng);
              const minLat = Math.min(...lats);
              const maxLat = Math.max(...lats);
              const minLng = Math.min(...lngs);
              const maxLng = Math.max(...lngs);
              const spanLat = Math.max(0.0004, maxLat - minLat);
              const spanLng = Math.max(0.0004, maxLng - minLng);
              const project = (lat: number, lng: number) => ({
                x: 20 + ((lng - minLng) / spanLng) * 200,
                y: 66 - ((lat - minLat) / spanLat) * 48,
              });
              const polyPoints = pts
                .map((p) => {
                  const pt = project(p.lat, p.lng);
                  return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
                })
                .join(' ');
              const head = project(loc.lat, loc.lng);

              return (
                <div className="space-y-2.5" data-chatloc-card={message.id}>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${
                        isMine ? 'text-blue-100' : 'text-blue-600 dark:text-blue-400'
                      }`}
                    >
                      <Navigation className="h-3.5 w-3.5 shrink-0" />
                      <span>ChatLoc</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                          loc.active
                            ? isMine
                              ? 'bg-emerald-400/25 text-emerald-100'
                              : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : isMine
                            ? 'bg-white/15 text-blue-100'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {loc.active ? (
                          <>
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                            <span>Live</span>
                          </>
                        ) : (
                          <span>Ended</span>
                        )}
                      </span>
                      {isMine && loc.active && onStopChatLoc && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onStopChatLoc(message.id);
                          }}
                          className="keep-light-ink inline-flex items-center gap-1 rounded-md bg-red-500/85 px-1.5 py-0.5 text-[10px] font-semibold text-white transition-colors hover:bg-red-600"
                        >
                          <Square className="h-2.5 w-2.5 fill-current" />
                          <span>Stop</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {loc.active ? (
                    <>
                      {/* Clickable Card Surface to expand lazy-loaded 3D MapLibre viewer */}
                      <button
                        type="button"
                        onClick={() => onOpenLocationMap?.(message.id)}
                        className={`group block w-full min-w-0 overflow-hidden rounded-xl border text-left transition-colors ${
                          isMine
                            ? 'keep-light-ink border-white/25 bg-slate-950/60 hover:bg-slate-950/70'
                            : 'border-slate-200 bg-slate-50 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950/70 dark:hover:bg-slate-800/80'
                        }`}
                      >
                        <div className="relative h-20 w-full overflow-hidden bg-slate-900">
                          <svg
                            viewBox="0 0 240 84"
                            className="h-full w-full"
                            aria-hidden="true"
                          >
                            <defs>
                              <pattern
                                id={`grid-${message.id}`}
                                width="20"
                                height="20"
                                patternUnits="userSpaceOnUse"
                              >
                                <path
                                  d="M 20 0 L 0 0 0 20"
                                  fill="none"
                                  stroke="rgba(148,163,184,0.16)"
                                  strokeWidth="0.75"
                                />
                              </pattern>
                            </defs>
                            <rect width="240" height="84" fill={`url(#grid-${message.id})`} />
                            {pts.length > 1 && (
                              <polyline
                                fill="none"
                                stroke="#60a5fa"
                                strokeWidth="3"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                points={polyPoints}
                              />
                            )}
                            <circle cx={head.x} cy={head.y} r="9" fill="rgba(59,130,246,0.28)" />
                            <circle
                              cx={head.x}
                              cy={head.y}
                              r="4.5"
                              fill="#2563eb"
                              stroke="#ffffff"
                              strokeWidth="2"
                            />
                          </svg>
                          <span className="keep-light-ink absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-md bg-slate-950/80 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-xs">
                            <MapPin className="h-2.5 w-2.5 text-sky-400" />
                            <span>Open 3D Map</span>
                          </span>
                        </div>

                        <div className="px-2.5 py-2">
                          <p
                            className={`font-mono text-xs font-semibold tabular-nums ${
                              isMine ? 'text-white' : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}
                          </p>
                          <p
                            className={`mt-0.5 text-[11px] tabular-nums ${
                              isMine ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {typeof loc.accuracyMeters === 'number'
                              ? `±${Math.round(loc.accuracyMeters)}m accuracy · `
                              : ''}
                            {loc.trail.length} trail pt{loc.trail.length === 1 ? '' : 's'}
                          </p>
                        </div>
                      </button>

                      {/* On-demand QuinnGo button & output */}
                      <div className="space-y-1.5">
                        <button
                          type="button"
                          disabled={isRunningQuinnGo}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRunQuinnGo?.(message.id);
                          }}
                          className={`inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                            isMine
                              ? 'bg-white text-blue-700 hover:bg-blue-50'
                              : 'bg-blue-600 text-white hover:bg-blue-700'
                          }`}
                        >
                          {isRunningQuinnGo ? (
                            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" />
                          )}
                          <span>{isRunningQuinnGo ? 'Fetching OSRM & QuinnGo...' : 'QuinnGo'}</span>
                        </button>

                        {quinnGoError && (
                          <p
                            role="alert"
                            className={`rounded-lg px-2.5 py-1.5 text-[11px] break-words [overflow-wrap:anywhere] ${
                              isMine
                                ? 'keep-light-ink bg-red-950/75 text-red-100'
                                : 'border border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300'
                            }`}
                          >
                            {quinnGoError}
                          </p>
                        )}

                        {loc.quinnGo && (
                          <div
                            className={`rounded-xl px-2.5 py-2 text-[11px] leading-relaxed ${
                              isMine
                                ? 'bg-white/15 text-blue-50'
                                : 'border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200'
                            }`}
                          >
                            <div className="mb-1 flex items-center gap-1 font-semibold">
                              <Route className="h-3 w-3 shrink-0" />
                              <span>QuinnGo Brief</span>
                            </div>
                            <p className="whitespace-pre-line break-words [overflow-wrap:anywhere]">
                              {loc.quinnGo.summary}
                            </p>
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <div
                      data-testid={`chatloc-ended-${message.id}`}
                      className={`flex items-center gap-2.5 rounded-xl border px-3 py-3 ${
                        isMine
                          ? 'keep-light-ink border-white/20 bg-slate-950/55 text-blue-50'
                          : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-200'
                      }`}
                    >
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                          isMine
                            ? 'bg-white/15 text-white'
                            : 'bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        <MapPinOff className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold">Location ended</p>
                        <p
                          className={`text-[11px] ${
                            isMine ? 'text-blue-100/85' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          Stopped sharing at {formatTime(loc.updatedAt)}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()
          ) : message.callRecord ? (
            (() => {
              const callRec = message.callRecord;
              const secs = Math.max(0, Math.floor(callRec.durationSec));
              const hrs = Math.floor(secs / 3600);
              const mins = Math.floor((secs % 3600) / 60);
              const remSecs = secs % 60;
              const formattedDur =
                hrs > 0
                  ? `${hrs}:${mins.toString().padStart(2, '0')}:${remSecs.toString().padStart(2, '0')}`
                  : `${mins.toString().padStart(2, '0')}:${remSecs.toString().padStart(2, '0')}`;
              return (
                <div className="flex items-center gap-2.5">
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                      isMine
                        ? 'bg-white/20 text-white'
                        : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    }`}
                  >
                    {callRec.callType === 'video' ? (
                      <Video className="h-4 w-4" />
                    ) : (
                      <Phone className="h-4 w-4" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold">
                      {callRec.callType === 'video' ? 'Video Call' : 'Voice Call'} ·{' '}
                      {callRec.direction === 'outgoing' ? 'Outgoing' : 'Incoming'}
                    </p>
                    <p
                      className={`font-mono text-[11px] tabular-nums ${
                        isMine ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Call duration: {formattedDur}
                    </p>
                  </div>
                </div>
              );
            })()
          ) : isEditing ? (
            <div className="w-[260px] max-w-full min-w-0 space-y-2 sm:w-[320px]">
              <textarea
                ref={editInputRef}
                rows={Math.min(6, Math.max(2, editDraft.split('\n').length))}
                maxLength={4000}
                value={editDraft}
                onChange={(e) => setEditDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    onCancelEdit?.();
                  } else if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    const trimmed = editDraft.trim();
                    if (trimmed) {
                      onSaveEdit?.(message.id, trimmed);
                    }
                  }
                }}
                aria-label="Edit message"
                className={`w-full resize-y rounded-xl border px-3 py-2 text-sm leading-relaxed focus:outline-none focus:ring-2 ${
                  isMine
                    ? 'border-white/35 bg-white/15 text-white placeholder:text-blue-100 focus:ring-white/40'
                    : 'border-slate-300 bg-slate-50 text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100'
                }`}
              />
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => onCancelEdit?.()}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                    isMine
                      ? 'text-blue-100 hover:bg-white/15 hover:text-white'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <X className="h-3 w-3" />
                  <span>Cancel</span>
                </button>
                <button
                  type="button"
                  disabled={!editDraft.trim()}
                  onClick={() => {
                    const trimmed = editDraft.trim();
                    if (trimmed) {
                      onSaveEdit?.(message.id, trimmed);
                    }
                  }}
                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-1 text-xs font-semibold transition-colors disabled:opacity-50 ${
                    isMine
                      ? 'bg-white text-blue-700 hover:bg-blue-50'
                      : 'bg-blue-600 text-white hover:bg-blue-700'
                  }`}
                >
                  <Check className="h-3 w-3" />
                  <span>Save</span>
                </button>
              </div>
            </div>
          ) : (
            (() => {
              const emojiOnly = isEmojiOnlyMessage(message.text);
              if (emojiOnly.isEmojiOnly) {
                return (
                  <span
                    className={`${messageFontClass} inline-block max-w-full whitespace-pre-wrap break-words px-0.5 py-0.5 tracking-normal ${
                      emojiOnly.count <= 2
                        ? compactMode
                          ? 'text-2xl leading-snug'
                          : 'text-3xl leading-snug'
                        : compactMode
                        ? 'text-xl leading-snug'
                        : 'text-2xl leading-snug'
                    }`}
                  >
                    {renderRichText(message.text, 'jumbo')}
                  </span>
                );
              }
              return (
                <span className={`${messageFontClass} block max-w-full whitespace-pre-wrap break-words [overflow-wrap:anywhere]`}>
                  {renderRichText(message.text, 'chat')}
                </span>
              );
            })()
          )}
        </div>

        {!isGroup && isMine && message.status === 'read' && (
          <span
            title={message.readAt ? `Read · ${formatTime(message.readAt)}` : 'Read'}
            aria-label="Read"
            className="inline-flex shrink-0 items-center pb-1 text-blue-600 dark:text-blue-400"
          >
            <CheckCheck className="h-4 w-4" />
          </span>
        )}

        {/* Compact Reaction, Options & Pin Actions (stacked on mobile, inline on sm+ so zero overlap) */}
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
              className={`inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-[opacity,background-color,color,transform] duration-150 hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 sm:h-7 sm:w-7 ${
                isPickerOpen
                  ? 'opacity-100'
                  : 'opacity-75 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 focus:opacity-100'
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
                  className={`${
                    pickerCoords ? 'animate-popover-enter' : ''
                  } z-50 rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900`}
                >
                  <div className="grid grid-cols-6 gap-1">
                    {QUICK_REACTIONS.map((emoji, idx) => {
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
                          className={`flex h-9 w-9 items-center justify-center rounded-lg text-base transition-colors hover:bg-slate-100 dark:hover:bg-slate-800 sm:h-8 sm:w-8 ${
                            hasReacted
                              ? 'bg-blue-50 ring-1 ring-blue-300 dark:bg-blue-950/70 dark:ring-blue-700'
                              : ''
                          }`}
                        >
                          <AnimatedEmoji emoji={emoji} variant="picker" delayMs={(idx % 12) * 80} />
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

          {onQuoteMessage && (
            <button
              type="button"
              onClick={() => onQuoteMessage(buildQuoteRef(false))}
              aria-label="Quote or reply to message"
              title="Quote / Reply"
              className={`inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-[opacity,background-color,color,transform] duration-150 hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 sm:h-7 sm:w-7 ${
                isPickerOpen
                  ? 'opacity-100'
                  : 'opacity-75 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 focus:opacity-100'
              }`}
            >
              <Reply className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            </button>
          )}

          {isGroup && !isMine && onReplyPrivately && (
            <button
              type="button"
              onClick={() => onReplyPrivately(buildQuoteRef(true))}
              aria-label={`Reply privately to ${message.senderName}`}
              title={`Reply privately to ${message.senderName} in 1-on-1 DM`}
              className={`inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-[opacity,background-color,color,transform] duration-150 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-blue-950/60 dark:hover:text-blue-300 sm:h-7 sm:w-7 ${
                isPickerOpen
                  ? 'opacity-100'
                  : 'opacity-75 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 focus:opacity-100'
              }`}
            >
              <Mail className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => onTogglePin(threadCode, message.id)}
            aria-label={message.pinned ? 'Unpin message' : 'Pin message'}
            aria-pressed={Boolean(message.pinned)}
            title={message.pinned ? 'Unpin message' : 'Pin message'}
            className={`inline-flex h-10 w-10 items-center justify-center rounded-lg border transition-[opacity,background-color,border-color,color,transform] duration-150 sm:h-7 sm:w-7 ${
              message.pinned
                ? 'border-amber-300 bg-amber-50 text-amber-700 opacity-100 hover:bg-amber-100 dark:border-amber-700/70 dark:bg-amber-950/50 dark:text-amber-300 dark:hover:bg-amber-950'
                : `border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 ${
                    isPickerOpen
                      ? 'opacity-100'
                      : 'opacity-75 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 focus:opacity-100'
                  }`
            }`}
          >
            {message.pinned ? (
              <PinOff className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            ) : (
              <Pin className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            )}
          </button>

          {onOpenContextMenu && !isEditing && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                onOpenContextMenu(message.id, rect.left, rect.bottom + 4);
              }}
              aria-label="Message options"
              aria-haspopup="menu"
              title="More message actions"
              className={`inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-[opacity,background-color,color,transform] duration-150 hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 sm:h-7 sm:w-7 ${
                isPickerOpen
                  ? 'opacity-100'
                  : 'opacity-75 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 focus:opacity-100'
              }`}
            >
              <MoreHorizontal className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
            </button>
          )}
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
                className={`animate-chip-enter hover-lift inline-flex items-center gap-1 rounded-lg border font-medium tabular-nums whitespace-nowrap ${
                  compactMode
                    ? 'min-h-[30px] px-2 py-0.5 text-[11px] sm:min-h-0 sm:px-1.5 sm:py-0'
                    : 'min-h-[34px] px-2.5 py-1 text-xs sm:min-h-0 sm:px-2 sm:py-0.5'
                } ${
                  reactedByMe
                    ? 'border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-900/60'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <AnimatedEmoji emoji={emoji} variant="reaction" />
                <span className="font-mono text-[11px]">{users.length}</span>
              </button>
            );
          })}
        </div>
      )}

      {isMine &&
        (message.status === 'offline' ||
          message.e2eeStatus === 'key_pending' ||
          message.e2eeStatus === 'decrypt_failed') && (
          <div
            className={`${compactMode ? 'mt-0.5' : 'mt-1'} flex flex-wrap items-center justify-end gap-2 px-1 text-[11px] text-amber-700 dark:text-amber-400`}
          >
            <span>
              {message.e2eeStatus === 'key_pending'
                ? 'Encrypted key pending — not sent'
                : message.e2eeStatus === 'decrypt_failed'
                ? 'Encryption failed — not sent'
                : 'Recipient was offline — not delivered'}
            </span>
            {onRetryMessage && (
              <button
                type="button"
                onClick={() => onRetryMessage(threadCode, message.id)}
                className="inline-flex items-center gap-1 rounded-md border border-amber-300/80 bg-amber-50 px-2 py-0.5 font-semibold text-amber-800 transition-colors hover:bg-amber-100 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-200 dark:hover:bg-amber-900/60"
              >
                <RotateCcw className="h-2.5 w-2.5" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}
    </div>
  );
});
