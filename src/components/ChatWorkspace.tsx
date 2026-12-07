import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Expand,
  Feather,
  Grid3X3,
  ImagePlus,
  KeyRound,
  Link2,
  LogOut,
  Menu,
  MessageSquarePlus,
  Mic,
  Moon,
  Phone,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Shrink,
  Smile,
  Sun,
  Trash2,
  UserCheck,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import {
  copyTextToClipboard,
  formatAccountCode,
  isValidFriendCode,
  normalizeFriendCode,
} from '../lib/friendCode';
import type {
  AuthenticatedAccount,
  AutoMessageConfig,
  CallReaction,
  CallSession,
  CallType,
  ChatThread,
  ConnectionState,
  EmojiItem,
  IncomingConnectionRequest,
  MediaItem,
  PerformanceMode,
  PresenceStatus,
  ThreadConnectionStatus,
  UserProfile,
} from '../types/chat';
import { AccountPasswordModal } from './AccountPasswordModal';
import { CallOverlay } from './CallOverlay';
import { EmojiPicker } from './EmojiPicker';
import { GifMemePicker } from './GifMemePicker';
import { MessageBubble } from './MessageBubble';
import { NumericKeypad } from './NumericKeypad';
import { ThreadSidebarItem } from './ThreadSidebarItem';

function getThreadPresence(thread: ChatThread): PresenceStatus {
  if (thread.presence) return thread.presence;
  return thread.online ? 'online' : 'offline';
}

interface ChatWorkspaceProps {
  profile: UserProfile;
  isDark: boolean;
  perfMode: PerformanceMode;
  isFullscreen: boolean;
  callExpandSignal: number;
  connectionState: ConnectionState;
  connectionDetail?: string;
  threads: Record<string, ChatThread>;
  incomingRequests: IncomingConnectionRequest[];
  activeChatCode: string | null;
  autoMessageConfig: AutoMessageConfig;
  defaultAutoMessageText: string;
  callSession: CallSession | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  isMuted: boolean;
  isCameraOff: boolean;
  callNotice: string | null;
  audioInputs: MediaDeviceInfo[];
  videoInputs: MediaDeviceInfo[];
  selectedAudioDeviceId: string;
  selectedVideoDeviceId: string;
  callReactions: CallReaction[];
  onDismissCallNotice: () => void;
  onStartCall: (peerCode: string, peerName: string, callType: CallType) => void;
  onAcceptCall: () => void;
  onDeclineCall: () => void;
  onEndCall: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onSwitchAudioDevice: (deviceId: string) => void;
  onSwitchVideoDevice: (deviceId: string) => void;
  onSendCallReaction: (emoji: string) => void;
  onToggleFullscreen: () => void;
  onToggleDark: () => void;
  onChangePerfMode: (mode: PerformanceMode) => void;
  onUpdateAutoMessage: (config: AutoMessageConfig) => void;
  onSelectChat: (code: string | null) => void;
  onStartChatWithCode: (targetCode: string, targetName?: string) => void;
  onRespondToConnection: (fromCode: string, accepted: boolean) => void;
  onSendMessage: (targetCode: string, text: string) => void;
  onSendVoiceMessage: (targetCode: string, audioDataUrl: string, durationSec: number) => void;
  onSendMediaMessage: (targetCode: string, item: MediaItem) => void;
  onSendContactMessage: (targetCode: string, sharedCode: string, sharedName?: string) => void;
  onToggleReaction: (targetCode: string, messageId: string, emoji: string) => void;
  onTypingChange: (targetCode: string, isTyping: boolean) => void;
  onLeaveSession: () => void;
  accountCode: string | null;
  authToken: string | null;
  onAccountAuthenticated: (account: AuthenticatedAccount, token: string) => void;
  onTokenRefreshed: (token: string) => void;
}

export function ChatWorkspace({
  profile,
  isDark,
  perfMode,
  isFullscreen,
  callExpandSignal,
  connectionState,
  connectionDetail,
  threads,
  incomingRequests,
  activeChatCode,
  autoMessageConfig,
  defaultAutoMessageText,
  callSession,
  localStream,
  remoteStream,
  isMuted,
  isCameraOff,
  callNotice,
  audioInputs,
  videoInputs,
  selectedAudioDeviceId,
  selectedVideoDeviceId,
  callReactions,
  onDismissCallNotice,
  onStartCall,
  onAcceptCall,
  onDeclineCall,
  onEndCall,
  onToggleMute,
  onToggleCamera,
  onSwitchAudioDevice,
  onSwitchVideoDevice,
  onSendCallReaction,
  onToggleFullscreen,
  onToggleDark,
  onChangePerfMode,
  onUpdateAutoMessage,
  onSelectChat,
  onStartChatWithCode,
  onRespondToConnection,
  onSendMessage,
  onSendVoiceMessage,
  onSendMediaMessage,
  onSendContactMessage,
  onToggleReaction,
  onTypingChange,
  onLeaveSession,
  accountCode,
  authToken,
  onAccountAuthenticated,
  onTokenRefreshed,
}: ChatWorkspaceProps) {
  const isFeather = perfMode === 'feather';
  const [friendCodeInput, setFriendCodeInput] = useState('');
  const [connectError, setConnectError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [copiedMyCode, setCopiedMyCode] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [openReactionMessageId, setOpenReactionMessageId] = useState<string | null>(null);
  const [fullReactionTargetMessageId, setFullReactionTargetMessageId] = useState<string | null>(null);
  const [isAutoPopoverOpen, setIsAutoPopoverOpen] = useState(false);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [isGifPickerOpen, setIsGifPickerOpen] = useState(false);
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [copiedMediaMessageId, setCopiedMediaMessageId] = useState<string | null>(null);
  const [autoDraftText, setAutoDraftText] = useState(autoMessageConfig.text);
  const [autoSavedNotice, setAutoSavedNotice] = useState(false);
  const [mobileShowChats, setMobileShowChats] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isMobileAutoEditorOpen, setIsMobileAutoEditorOpen] = useState(false);
  const [isKeypadMode, setIsKeypadMode] = useState(false);
  const [isShareContactOpen, setIsShareContactOpen] = useState(false);
  const [shareCodeInput, setShareCodeInput] = useState('');
  const [shareNameInput, setShareNameInput] = useState('');
  const [shareCodeError, setShareCodeError] = useState<string | null>(null);
  const [shareKeypadOpen, setShareKeypadOpen] = useState(false);
  const [isRetryingConnect, setIsRetryingConnect] = useState(false);
  const [retryFeedback, setRetryFeedback] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const friendCodeInputRef = useRef<HTMLInputElement | null>(null);
  const draftInputRef = useRef<HTMLTextAreaElement | null>(null);
  const prevActiveChatRef = useRef<string | null>(activeChatCode);
  const typingStopTimerRef = useRef<number | null>(null);
  const isTypingSentRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const recordingStartRef = useRef<number>(0);
  const discardRecordingRef = useRef(false);
  const mediaNoticeTimerRef = useRef<number | null>(null);
  const copiedMyCodeTimerRef = useRef<number | null>(null);
  const copiedUrlTimerRef = useRef<number | null>(null);
  const copiedMediaTimerRef = useRef<number | null>(null);
  const autoSavedTimerRef = useRef<number | null>(null);
  const retryConnectTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setAutoDraftText(autoMessageConfig.text);
  }, [autoMessageConfig.text]);

  useEffect(() => {
    if (
      !openReactionMessageId &&
      !fullReactionTargetMessageId &&
      !isAutoPopoverOpen &&
      !isGifPickerOpen &&
      !isEmojiPickerOpen &&
      !isMobileMenuOpen &&
      !isShareContactOpen
    ) {
      return;
    }
    const handlePointerDown = (ev: PointerEvent) => {
      const target = ev.target as HTMLElement | null;
      if (openReactionMessageId && !target?.closest('[data-reaction-picker]')) {
        setOpenReactionMessageId(null);
      }
      if (fullReactionTargetMessageId && !target?.closest('[data-emoji-picker]')) {
        setFullReactionTargetMessageId(null);
      }
      if (isAutoPopoverOpen && !target?.closest('[data-auto-message-popover]')) {
        setIsAutoPopoverOpen(false);
      }
      if (isGifPickerOpen && !target?.closest('[data-gif-picker]')) {
        setIsGifPickerOpen(false);
      }
      if (isEmojiPickerOpen && !target?.closest('[data-emoji-picker]')) {
        setIsEmojiPickerOpen(false);
      }
      if (isMobileMenuOpen && !target?.closest('[data-mobile-menu]')) {
        setIsMobileMenuOpen(false);
      }
      if (isShareContactOpen && !target?.closest('[data-share-contact-popover]')) {
        setIsShareContactOpen(false);
      }
    };
    const handleKeyDown = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setOpenReactionMessageId(null);
        setFullReactionTargetMessageId(null);
        setIsAutoPopoverOpen(false);
        setIsGifPickerOpen(false);
        setIsEmojiPickerOpen(false);
        setIsMobileMenuOpen(false);
        setIsShareContactOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [
    openReactionMessageId,
    fullReactionTargetMessageId,
    isAutoPopoverOpen,
    isGifPickerOpen,
    isEmojiPickerOpen,
    isMobileMenuOpen,
    isShareContactOpen,
  ]);

  const sortedThreads = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return Object.values(threads)
      .filter((t) => {
        if (!query) return true;
        return t.name.toLowerCase().includes(query) || t.code.toLowerCase().includes(query);
      })
      .sort((a, b) => b.lastActivity - a.lastActivity);
  }, [threads, searchQuery]);

  const contactStatuses = useMemo(() => {
    const map: Record<string, ThreadConnectionStatus> = {};
    for (const t of Object.values(threads)) {
      map[t.code] = t.connectionStatus;
    }
    return map;
  }, [threads]);

  const shareableContacts = useMemo(() => {
    return Object.values(threads)
      .filter((t) => t.connectionStatus === 'accepted' && t.code !== activeChatCode)
      .sort((a, b) => b.lastActivity - a.lastActivity);
  }, [threads, activeChatCode]);

  const activeThread = activeChatCode ? threads[activeChatCode] ?? null : null;
  const activeIncomingRequest = incomingRequests[0] ?? null;

  useEffect(() => {
    const isThreadSwitch = prevActiveChatRef.current !== activeChatCode;
    prevActiveChatRef.current = activeChatCode;
    messagesEndRef.current?.scrollIntoView({
      behavior: isFeather || isThreadSwitch ? 'auto' : 'smooth',
    });
  }, [activeChatCode, activeThread?.messages.length, isFeather]);

  const cleanupRecordingResources = () => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    audioChunksRef.current = [];
    setIsRecording(false);
    setRecordingSeconds(0);
  };

  useEffect(() => {
    isTypingSentRef.current = false;
    if (typingStopTimerRef.current !== null) {
      window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    setDraft('');
    setMicError(null);
    setIsGifPickerOpen(false);
    setIsEmojiPickerOpen(false);
    setIsShareContactOpen(false);
    setShareCodeInput('');
    setShareNameInput('');
    setShareCodeError(null);
    setShareKeypadOpen(false);
    setOpenReactionMessageId(null);
    setFullReactionTargetMessageId(null);
    setIsRetryingConnect(false);
    setRetryFeedback(null);
    if (retryConnectTimerRef.current !== null) {
      window.clearTimeout(retryConnectTimerRef.current);
      retryConnectTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      discardRecordingRef.current = true;
      mediaRecorderRef.current.stop();
    } else {
      cleanupRecordingResources();
    }
  }, [activeChatCode]);

  useEffect(() => {
    return () => {
      if (typingStopTimerRef.current !== null) window.clearTimeout(typingStopTimerRef.current);
      if (mediaNoticeTimerRef.current !== null) window.clearTimeout(mediaNoticeTimerRef.current);
      if (copiedMyCodeTimerRef.current !== null) window.clearTimeout(copiedMyCodeTimerRef.current);
      if (copiedUrlTimerRef.current !== null) window.clearTimeout(copiedUrlTimerRef.current);
      if (copiedMediaTimerRef.current !== null) window.clearTimeout(copiedMediaTimerRef.current);
      if (autoSavedTimerRef.current !== null) window.clearTimeout(autoSavedTimerRef.current);
      if (retryConnectTimerRef.current !== null) window.clearTimeout(retryConnectTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        discardRecordingRef.current = true;
        mediaRecorderRef.current.stop();
      }
      cleanupRecordingResources();
    };
  }, []);

  const handleCopyMyCode = async () => {
    const copied = await copyTextToClipboard(profile.code);
    if (!copied) return;
    setCopiedMyCode(true);
    if (copiedMyCodeTimerRef.current !== null) {
      window.clearTimeout(copiedMyCodeTimerRef.current);
    }
    copiedMyCodeTimerRef.current = window.setTimeout(() => setCopiedMyCode(false), 1800);
  };

  const handleCopyPreviewUrl = async () => {
    const copied = await copyTextToClipboard(window.location.href);
    if (!copied) return;
    setCopiedUrl(true);
    if (copiedUrlTimerRef.current !== null) {
      window.clearTimeout(copiedUrlTimerRef.current);
    }
    copiedUrlTimerRef.current = window.setTimeout(() => setCopiedUrl(false), 1800);
  };

  const handleOpenNewChat = () => {
    setMobileShowChats(false);
    setIsMobileMenuOpen(false);
    setConnectError(null);
    onSelectChat(null);
    window.requestAnimationFrame(() => {
      friendCodeInputRef.current?.focus();
    });
  };

  const handleConnectSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeFriendCode(friendCodeInput);

    if (!isValidFriendCode(cleaned)) {
      setConnectError('Enter a valid 6-digit Friend Code (numbers 0-9 only).');
      friendCodeInputRef.current?.focus();
      return;
    }
    if (cleaned === profile.code) {
      setConnectError('You entered your own Friend Code. Open another tab or ask a friend for theirs.');
      friendCodeInputRef.current?.focus();
      return;
    }

    setConnectError(null);
    setFriendCodeInput('');
    setIsKeypadMode(false);
    setMobileShowChats(false);
    onStartChatWithCode(cleaned);
  };

  const handleRetryConnectionRequest = (targetCode: string) => {
    setIsRetryingConnect(true);
    setRetryFeedback(null);
    onStartChatWithCode(targetCode);
    if (retryConnectTimerRef.current !== null) {
      window.clearTimeout(retryConnectTimerRef.current);
    }
    retryConnectTimerRef.current = window.setTimeout(() => {
      setIsRetryingConnect(false);
      setRetryFeedback('checked');
      retryConnectTimerRef.current = window.setTimeout(() => {
        setRetryFeedback(null);
      }, 2800);
    }, 350);
  };

  const emitTyping = (isTyping: boolean) => {
    if (!activeThread || activeThread.connectionStatus !== 'accepted') return;
    if (isTypingSentRef.current !== isTyping) {
      isTypingSentRef.current = isTyping;
      onTypingChange(activeThread.code, isTyping);
    }
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);
    if (!activeThread || activeThread.connectionStatus !== 'accepted') return;

    if (value.trim().length > 0) {
      emitTyping(true);
      if (typingStopTimerRef.current !== null) {
        window.clearTimeout(typingStopTimerRef.current);
      }
      typingStopTimerRef.current = window.setTimeout(() => {
        emitTyping(false);
      }, 2000);
    } else {
      emitTyping(false);
    }
  };

  const submitCurrentMessage = () => {
    if (!activeThread || activeThread.connectionStatus !== 'accepted') return;
    const trimmed = draft.trim();
    if (!trimmed) return;

    if (typingStopTimerRef.current !== null) {
      window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    emitTyping(false);
    onSendMessage(activeThread.code, trimmed);
    setDraft('');
  };

  const handleSelectGifOrMeme = async (item: MediaItem) => {
    if (!activeThread || activeThread.connectionStatus !== 'accepted') return;
    onSendMediaMessage(activeThread.code, item);
    setIsGifPickerOpen(false);

    const copied = await copyTextToClipboard(item.url);

    if (mediaNoticeTimerRef.current !== null) {
      window.clearTimeout(mediaNoticeTimerRef.current);
    }
    setMediaNotice(
      copied
        ? 'Inserted into chat & copied image URL to clipboard.'
        : 'Inserted into chat.'
    );
    mediaNoticeTimerRef.current = window.setTimeout(() => {
      setMediaNotice(null);
    }, 2800);
  };

  const handleInsertEmojiIntoDraft = (emoji: EmojiItem) => {
    const el = draftInputRef.current;
    if (el) {
      const start = el.selectionStart ?? draft.length;
      const end = el.selectionEnd ?? draft.length;
      const nextDraft = `${draft.slice(0, start)}${emoji.character}${draft.slice(end)}`;
      handleDraftChange(nextDraft);
      const nextCaret = start + emoji.character.length;
      window.requestAnimationFrame(() => {
        if (draftInputRef.current) {
          draftInputRef.current.focus();
          draftInputRef.current.setSelectionRange(nextCaret, nextCaret);
        }
      });
    } else {
      handleDraftChange(`${draft}${emoji.character}`);
    }
  };

  const handleToggleReactionPicker = useCallback((messageId: string) => {
    setOpenReactionMessageId((prev) => (prev === messageId ? null : messageId));
  }, []);

  const handleCloseReactionPicker = useCallback(() => {
    setOpenReactionMessageId(null);
  }, []);

  const handleOpenFullReactionPicker = useCallback((messageId: string) => {
    setFullReactionTargetMessageId(messageId);
  }, []);

  const handleSelectThread = useCallback(
    (code: string) => {
      setMobileShowChats(false);
      onSelectChat(code);
    },
    [onSelectChat]
  );

  const handleAddContactFromMessage = useCallback(
    (code: string, name?: string) => {
      if (!isValidFriendCode(code) || code === profile.code) return;
      setMobileShowChats(false);
      setIsShareContactOpen(false);
      onStartChatWithCode(code, name);
    },
    [onStartChatWithCode, profile.code]
  );

  const handleSendSharedContact = (sharedCode: string, sharedName?: string) => {
    if (!activeThread || activeThread.connectionStatus !== 'accepted') return;
    const cleaned = normalizeFriendCode(sharedCode);
    if (!isValidFriendCode(cleaned)) {
      setShareCodeError('Enter a valid 6-digit Friend Code (numbers 0-9 only).');
      return;
    }
    onSendContactMessage(activeThread.code, cleaned, sharedName);
    setShareCodeInput('');
    setShareNameInput('');
    setShareCodeError(null);
    setShareKeypadOpen(false);
    setIsShareContactOpen(false);
  };

  const handleCopyMessageMediaUrl = useCallback(async (messageId: string, url: string) => {
    const copied = await copyTextToClipboard(url);
    if (!copied) return;
    setCopiedMediaMessageId(messageId);
    if (copiedMediaTimerRef.current !== null) {
      window.clearTimeout(copiedMediaTimerRef.current);
    }
    copiedMediaTimerRef.current = window.setTimeout(() => {
      setCopiedMediaMessageId((prev) => (prev === messageId ? null : prev));
    }, 1800);
  }, []);

  const startVoiceRecording = async () => {
    if (!activeThread || activeThread.connectionStatus !== 'accepted') return;
    setIsGifPickerOpen(false);
    setIsEmojiPickerOpen(false);
    setIsShareContactOpen(false);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMicError('Voice recording is not supported in this browser.');
      return;
    }

    setMicError(null);
    discardRecordingRef.current = false;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      mediaStreamRef.current = stream;

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const supportedType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t));
      const targetAudioBitrate = isFeather ? 16000 : 32000;
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(
          stream,
          supportedType
            ? { mimeType: supportedType, audioBitsPerSecond: targetAudioBitrate }
            : { audioBitsPerSecond: targetAudioBitrate }
        );
      } catch {
        recorder = supportedType
          ? new MediaRecorder(stream, { mimeType: supportedType })
          : new MediaRecorder(stream);
      }

      const targetCode = activeThread.code;
      audioChunksRef.current = [];
      recordingStartRef.current = Date.now();
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const shouldDiscard = discardRecordingRef.current;
        const durationSec = Math.max(
          1,
          Math.round((Date.now() - recordingStartRef.current) / 1000)
        );
        const chunks = [...audioChunksRef.current];
        const mime = recorder.mimeType || 'audio/webm';
        cleanupRecordingResources();

        if (shouldDiscard || chunks.length === 0) return;

        const blob = new Blob(chunks, { type: mime });
        const reader = new FileReader();
        reader.onloadend = () => {
          if (typeof reader.result === 'string' && reader.result.startsWith('data:audio/')) {
            if (reader.result.length > 740_000) {
              setMicError('Voice recording is too large to send. Please keep voice notes under ~45 seconds.');
              return;
            }
            onSendVoiceMessage(targetCode, reader.result, durationSec);
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.start(250);
      setIsRecording(true);
      setRecordingSeconds(0);

      recordingTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - recordingStartRef.current) / 1000);
        setRecordingSeconds(elapsed);
        if (elapsed >= 60 && mediaRecorderRef.current?.state === 'recording') {
          mediaRecorderRef.current.stop();
        }
      }, 250);
    } catch {
      cleanupRecordingResources();
      setMicError('Microphone access was denied or unavailable.');
    }
  };

  const stopAndSendVoiceRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      discardRecordingRef.current = false;
      mediaRecorderRef.current.stop();
    }
  };

  const cancelVoiceRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      discardRecordingRef.current = true;
      mediaRecorderRef.current.stop();
    } else {
      cleanupRecordingResources();
    }
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitCurrentMessage();
    }
  };

  const connectionLabel =
    connectionState === 'connected'
      ? 'Connected'
      : connectionState === 'connecting'
      ? connectionDetail || 'Connecting...'
      : connectionState === 'error'
      ? 'Connection Error'
      : 'Disconnected';

  const connectionDotClass =
    connectionState === 'connected'
      ? 'bg-emerald-600 dark:bg-emerald-500'
      : connectionState === 'connecting'
      ? 'bg-amber-500'
      : 'bg-red-600 dark:bg-red-500';

  const canMessageActiveThread = activeThread?.connectionStatus === 'accepted';
  const activePresence = activeThread ? getThreadPresence(activeThread) : 'offline';

  const handleToggleAwayMode = () => {
    const nextEnabled = !autoMessageConfig.enabled;
    const resolvedText = autoDraftText.trim() || defaultAutoMessageText;
    setAutoDraftText(resolvedText);
    onUpdateAutoMessage({
      enabled: nextEnabled,
      text: resolvedText,
    });
  };

  const handleSaveAutoMessage = (e: FormEvent) => {
    e.preventDefault();
    const resolvedText = autoDraftText.trim() || defaultAutoMessageText;
    setAutoDraftText(resolvedText);
    onUpdateAutoMessage({
      enabled: autoMessageConfig.enabled,
      text: resolvedText,
    });
    setAutoSavedNotice(true);
    if (autoSavedTimerRef.current !== null) {
      window.clearTimeout(autoSavedTimerRef.current);
    }
    autoSavedTimerRef.current = window.setTimeout(() => setAutoSavedNotice(false), 1800);
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-slate-50 dark:bg-slate-950">
      {/* Top Workspace Header */}
      <header className="relative z-40 flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900 sm:px-6 sm:py-3">
        <div className="flex min-w-0 items-center gap-2.5 sm:gap-4">
          <span className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            Chatter Lite
          </span>
          <span className="hidden h-4 w-px bg-slate-200 dark:bg-slate-700 sm:block" aria-hidden="true" />
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <span className="hidden truncate font-medium text-slate-700 dark:text-slate-200 sm:inline">
              {profile.name}
            </span>
            <span className="hidden text-slate-300 dark:text-slate-600 sm:inline" aria-hidden="true">
              ·
            </span>
            <button
              type="button"
              onClick={handleCopyMyCode}
              title="Copy your 6-digit Friend Code"
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs font-semibold tracking-wider text-slate-900 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0 tabular-nums"
            >
              <span>{profile.code}</span>
              {copiedMyCode ? (
                <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Copy className="h-3 w-3 text-slate-500 dark:text-slate-400" />
              )}
            </button>
          </div>
        </div>

        {/* Desktop Toolbar (hidden on phone to eliminate overlap) */}
        <div className="hidden md:flex items-center gap-2 shrink-0">
          {/* Live Connection Status */}
          <div
            className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0"
            title={connectionDetail || connectionLabel}
          >
            <span className={`h-2 w-2 rounded-full ${connectionDotClass}`} aria-hidden="true" />
            <span>{connectionLabel}</span>
          </div>

          {/* Auto Message (Away) Popover Control */}
          <div className="relative" data-auto-message-popover>
            <button
              type="button"
              onClick={() => setIsAutoPopoverOpen((prev) => !prev)}
              aria-expanded={isAutoPopoverOpen}
              aria-haspopup="dialog"
              title="Configure Away status and Auto Message"
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                autoMessageConfig.enabled
                  ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100/80 dark:border-amber-800/80 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-950'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {autoMessageConfig.enabled ? (
                <span className="h-2 w-2 rounded-full bg-amber-500 shrink-0" aria-hidden="true" />
              ) : (
                <Clock className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
              )}
              <span>Auto Message</span>
              {autoMessageConfig.enabled && (
                <span className="hidden text-[11px] font-semibold text-amber-700 dark:text-amber-400 lg:inline">
                  · Away
                </span>
              )}
            </button>

            {isAutoPopoverOpen && (
              <div
                role="dialog"
                aria-label="Auto Message settings"
                className="absolute right-0 top-10 z-40 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-700 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Clock className="h-4 w-4 text-slate-600 dark:text-slate-300" />
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Auto Message
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsAutoPopoverOpen(false)}
                    aria-label="Close Auto Message settings"
                    className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Away Status
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {autoMessageConfig.enabled
                        ? 'Auto-replying to incoming chats'
                        : 'You appear Online to friends'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoMessageConfig.enabled}
                    aria-label="Toggle Away status and Auto Message"
                    onClick={handleToggleAwayMode}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-blue-600/30 ${
                      autoMessageConfig.enabled
                        ? 'bg-amber-500'
                        : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                        autoMessageConfig.enabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <form onSubmit={handleSaveAutoMessage} className="mt-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="auto-message-textarea"
                      className="text-xs font-medium text-slate-700 dark:text-slate-200"
                    >
                      Reply sent when you&apos;re away
                    </label>
                    <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                      {autoDraftText.length}/280
                    </span>
                  </div>
                  <textarea
                    id="auto-message-textarea"
                    rows={3}
                    maxLength={280}
                    value={autoDraftText}
                    onChange={(e) => {
                      setAutoDraftText(e.target.value);
                      if (autoSavedNotice) setAutoSavedNotice(false);
                    }}
                    placeholder={defaultAutoMessageText}
                    className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900"
                  />
                  <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                    Sent automatically once per chat when someone messages you while you&apos;re away.
                  </p>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setAutoDraftText(defaultAutoMessageText);
                        setAutoSavedNotice(false);
                      }}
                      className="rounded-lg px-2 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                    >
                      Reset default
                    </button>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700"
                    >
                      {autoSavedNotice ? (
                        <>
                          <Check className="h-3.5 w-3.5" />
                          Saved
                        </>
                      ) : (
                        'Save Message'
                      )}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>

          {/* Account Password / 15-Char Login Code Control */}
          <button
            type="button"
            onClick={() => setIsAccountModalOpen(true)}
            title={
              accountCode && authToken
                ? `Account protected · Login code ${formatAccountCode(accountCode)}`
                : 'Set an account password to log in later with a 15-character code'
            }
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              accountCode && authToken
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100/80 dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-950'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            {accountCode && authToken ? (
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <KeyRound className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
            )}
            <span>{accountCode && authToken ? 'Login Code' : 'Set Password'}</span>
          </button>

          {/* Smooth vs Feather Performance Mode Toggle */}
          <button
            type="button"
            onClick={() => onChangePerfMode(isFeather ? 'standard' : 'feather')}
            aria-pressed={isFeather}
            title={
              isFeather
                ? 'Feather Mode active (low-end optimized, animations off). Click for Smooth Mode.'
                : 'Smooth Mode active (full animations). Click for Feather Mode (low-end optimized).'
            }
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              isFeather
                ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100/80 dark:border-amber-800/80 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-950'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <Feather className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden lg:inline">{isFeather ? 'Feather' : 'Smooth'}</span>
          </button>

          {/* Fullscreen Toggle (F11) */}
          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen (F11)' : 'Enter fullscreen (F11)'}
            title={isFullscreen ? 'Exit fullscreen (F11)' : 'Enter fullscreen (F11)'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 shrink-0"
          >
            {isFullscreen ? <Shrink className="h-3.5 w-3.5" /> : <Expand className="h-3.5 w-3.5" />}
          </button>

          {/* Dark / Light Mode Toggle */}
          <button
            type="button"
            onClick={onToggleDark}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 shrink-0"
          >
            {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={onLeaveSession}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
            title="Switch name or Friend Code"
          >
            <LogOut className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <span>Switch</span>
          </button>
        </div>

        {/* Phone Menu Trigger */}
        <div className="flex items-center gap-2 md:hidden shrink-0" data-mobile-menu>
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen((prev) => !prev)}
            aria-expanded={isMobileMenuOpen}
            aria-controls="mobile-workspace-menu"
            aria-label={isMobileMenuOpen ? 'Close phone menu' : 'Open phone menu'}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
              isMobileMenuOpen
                ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            {isMobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            <span>Menu</span>
          </button>
        </div>

        {/* Phone Slide-Down Menu Drawer (anchored seamlessly to header bottom) */}
        {isMobileMenuOpen && (
          <nav
            id="mobile-workspace-menu"
            data-mobile-menu
            aria-label="Phone navigation menu"
            className="absolute inset-x-0 top-full z-40 max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-slate-200 bg-white px-4 py-4 shadow-2xl dark:border-slate-800 dark:bg-slate-900 md:hidden"
          >
            <div className="space-y-4">
              {/* Session Identity & Connection Status */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 dark:border-slate-800 dark:bg-slate-950/70">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {profile.name}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <span className={`h-2 w-2 rounded-full ${connectionDotClass}`} aria-hidden="true" />
                    <span>{connectionLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                      {profile.code}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyMyCode}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
                >
                  {copiedMyCode ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Code
                    </>
                  )}
                </button>
              </div>

              {/* Primary Phone Views */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMobileShowChats(true);
                    onSelectChat(null);
                    setIsMobileMenuOpen(false);
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <UserCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  Chats ({sortedThreads.length})
                </button>
                <button
                  type="button"
                  onClick={handleOpenNewChat}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <MessageSquarePlus className="h-4 w-4" />
                  Add Friend
                </button>
              </div>

              {/* Away / Auto Message Section */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Auto Message (Away)
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {autoMessageConfig.enabled ? 'Away auto-reply is active' : 'You appear Online'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoMessageConfig.enabled}
                    aria-label="Toggle Away status and Auto Message"
                    onClick={handleToggleAwayMode}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                      autoMessageConfig.enabled
                        ? 'bg-amber-500'
                        : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                        autoMessageConfig.enabled ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setIsMobileAutoEditorOpen((prev) => !prev)}
                  className="mt-2.5 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                >
                  {isMobileAutoEditorOpen ? 'Hide auto-reply message' : 'Edit auto-reply message'}
                </button>

                {isMobileAutoEditorOpen && (
                  <form onSubmit={handleSaveAutoMessage} className="mt-2.5 space-y-2">
                    <textarea
                      rows={2}
                      maxLength={280}
                      value={autoDraftText}
                      onChange={(e) => {
                        setAutoDraftText(e.target.value);
                        if (autoSavedNotice) setAutoSavedNotice(false);
                      }}
                      placeholder={defaultAutoMessageText}
                      className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setAutoDraftText(defaultAutoMessageText);
                          setAutoSavedNotice(false);
                        }}
                        className="text-xs font-medium text-slate-500 dark:text-slate-400"
                      >
                        Reset default
                      </button>
                      <button
                        type="submit"
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700"
                      >
                        {autoSavedNotice ? (
                          <>
                            <Check className="h-3.5 w-3.5" />
                            Saved
                          </>
                        ) : (
                          'Save Message'
                        )}
                      </button>
                    </div>
                  </form>
                )}
              </div>

              {/* Account, Performance & Theme Controls */}
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    setIsAccountModalOpen(true);
                  }}
                  className="flex min-h-[44px] w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <span className="flex items-center gap-2">
                    {accountCode && authToken ? (
                      <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <KeyRound className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                    )}
                    {accountCode && authToken ? 'View 15-Char Login Code' : 'Set Account Password'}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                    {accountCode && authToken ? 'Protected' : 'Optional'}
                  </span>
                </button>

                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2 dark:border-slate-700 dark:bg-slate-800">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Performance Mode
                  </span>
                  <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-900">
                    <button
                      type="button"
                      onClick={() => onChangePerfMode('standard')}
                      aria-pressed={!isFeather}
                      className={`min-h-[32px] rounded-md px-2.5 text-xs font-semibold transition-colors ${
                        !isFeather
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Smooth
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangePerfMode('feather')}
                      aria-pressed={isFeather}
                      className={`inline-flex min-h-[32px] items-center gap-1 rounded-md px-2.5 text-xs font-semibold transition-colors ${
                        isFeather
                          ? 'bg-white text-amber-700 shadow-sm dark:bg-slate-800 dark:text-amber-300'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <Feather className="h-3 w-3" />
                      Feather
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={onToggleDark}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                    {isDark ? 'Light Mode' : 'Dark Mode'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onToggleFullscreen();
                      setIsMobileMenuOpen(false);
                    }}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    {isFullscreen ? <Shrink className="h-4 w-4" /> : <Expand className="h-4 w-4" />}
                    {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    onLeaveSession();
                  }}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50/70 px-3.5 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70"
                >
                  <LogOut className="h-4 w-4" />
                  Switch Name or Friend Code
                </button>
              </div>
            </div>
          </nav>
        )}
      </header>

      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/45 md:hidden"
          aria-hidden="true"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      <AccountPasswordModal
        isOpen={isAccountModalOpen}
        perfMode={perfMode}
        onClose={() => setIsAccountModalOpen(false)}
        profile={profile}
        autoMessageConfig={autoMessageConfig}
        accountCode={accountCode}
        authToken={authToken}
        onAccountAuthenticated={onAccountAuthenticated}
        onTokenRefreshed={onTokenRefreshed}
      />

      {/* Call Overlay & Incoming Call Banner */}
      {callSession && (
        <CallOverlay
          session={callSession}
          perfMode={perfMode}
          localStream={localStream}
          remoteStream={remoteStream}
          isMuted={isMuted}
          isCameraOff={isCameraOff}
          audioInputs={audioInputs}
          videoInputs={videoInputs}
          selectedAudioDeviceId={selectedAudioDeviceId}
          selectedVideoDeviceId={selectedVideoDeviceId}
          callReactions={callReactions}
          isFullscreen={isFullscreen}
          expandSignal={callExpandSignal}
          onToggleFullscreen={onToggleFullscreen}
          onAccept={onAcceptCall}
          onDecline={onDeclineCall}
          onEndCall={onEndCall}
          onToggleMute={onToggleMute}
          onToggleCamera={onToggleCamera}
          onSwitchAudioDevice={onSwitchAudioDevice}
          onSwitchVideoDevice={onSwitchVideoDevice}
          onSendReaction={onSendCallReaction}
        />
      )}

      {/* Call Status Notice */}
      {callNotice && (
        <div
          role="status"
          className="shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/50 dark:text-amber-200 sm:px-6"
        >
          <div className="mx-auto flex items-center justify-between gap-3">
            <span>{callNotice}</span>
            <button
              type="button"
              onClick={onDismissCallNotice}
              aria-label="Dismiss call notice"
              className="rounded p-0.5 text-amber-700 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/60"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Persistent Top Notification Banner for Incoming Connection Requests */}
      {activeIncomingRequest && (
        <div
          role="region"
          aria-live="polite"
          aria-label="Incoming connection request"
          className="shrink-0 border-b border-blue-200 bg-blue-50 px-4 py-3 dark:border-blue-900/80 dark:bg-blue-950/60 sm:px-6"
        >
          <div className="mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
                <UserCheck className="h-4 w-4" />
              </div>
              <div className="min-w-0 text-sm">
                <p className="text-slate-900 dark:text-slate-100">
                  <span className="font-semibold">{activeIncomingRequest.fromName}</span>{' '}
                  <span className="font-mono text-xs text-slate-600 dark:text-slate-300">
                    ({activeIncomingRequest.fromCode})
                  </span>{' '}
                  is trying to connect with you
                  {incomingRequests.length > 1 && (
                    <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                      · 1 of {incomingRequests.length} pending
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onRespondToConnection(activeIncomingRequest.fromCode, false)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <X className="h-3.5 w-3.5" />
                Decline
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileShowChats(false);
                  onRespondToConnection(activeIncomingRequest.fromCode, true);
                }}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
              >
                <Check className="h-3.5 w-3.5" />
                Accept
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex min-h-0 flex-1">
        {/* Sidebar of Active Chats */}
        <aside
          className={`${
            !activeThread && mobileShowChats ? 'flex' : 'hidden md:flex'
          } w-full shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 md:w-80`}
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Active Chats</h2>
            <button
              type="button"
              onClick={handleOpenNewChat}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white whitespace-nowrap shrink-0"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              New Chat
            </button>
          </div>

          <div className="border-b border-slate-100 px-3 py-2.5 dark:border-slate-800">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by friend name or code..."
                aria-label="Search chats by friend name or code"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900 [&::-webkit-search-cancel-button]:hidden"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {sortedThreads.length === 0 ? (
              searchQuery.trim() ? (
                <div className="flex h-full flex-col items-center justify-center px-6 py-10 text-center">
                  <Search className="h-7 w-7 text-slate-300 dark:text-slate-600" />
                  <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-200">
                    No matching chats
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    No conversations match &ldquo;{searchQuery.trim()}&rdquo;.
                  </p>
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="mt-3 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    Clear search
                  </button>
                </div>
              ) : (
                <div className="flex h-full flex-col items-center justify-center px-6 py-10 text-center">
                  <UserPlus className="h-7 w-7 text-slate-300 dark:text-slate-600" />
                  <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-200">No active chats yet</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    Enter a friend&apos;s 6-digit numeric code to send a connection request.
                  </p>
                  <button
                    type="button"
                    onClick={handleOpenNewChat}
                    className="mt-4 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5" />
                    Add Friend Code
                  </button>
                </div>
              )
            ) : (
              sortedThreads.map((thread) => (
                <ThreadSidebarItem
                  key={thread.code}
                  thread={thread}
                  isSelected={thread.code === activeChatCode}
                  onSelect={handleSelectThread}
                />
              ))
            )}
          </div>
        </aside>

        {/* Main Viewport: Connect Screen or Active Chat */}
        <main
          className={`${
            !activeThread && mobileShowChats ? 'hidden md:flex' : 'flex'
          } min-w-0 flex-1 flex-col bg-slate-50 dark:bg-slate-950`}
        >
          {!activeThread ? (
            <div className="flex flex-1 items-center justify-center overflow-y-auto p-6">
              <div className="w-full max-w-xl space-y-6">
                {sortedThreads.length > 0 && (
                  <div className="flex items-center justify-between md:hidden">
                    <button
                      type="button"
                      onClick={() => setMobileShowChats(true)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Back to Chats ({sortedThreads.length})
                    </button>
                  </div>
                )}

                {/* Own Friend Code Banner */}
                <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Your 6-Digit Friend Code</p>
                      <p className="mt-1 font-mono text-3xl font-bold tracking-[0.22em] text-slate-900 dark:text-slate-100 tabular-nums">
                        {profile.code}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopyMyCode}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
                      >
                        {copiedMyCode ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            Copied Code
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                            Copy Code
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={handleCopyPreviewUrl}
                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
                        title="Copy page URL to open a second browser tab"
                      >
                        {copiedUrl ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            URL Copied
                          </>
                        ) : (
                          <>
                            <Link2 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                            Copy Tab URL
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    Share this 6-digit code with someone else, or open this URL in a second browser tab with a different display name to test connection requests and live typing indicators right away.
                  </p>
                </section>

                {/* Connect to Peer Form */}
                <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900">
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Start a private chat</h2>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    Enter another person&apos;s 6-digit Friend Code (numbers 0–9 only) to send them a connection request.
                  </p>

                  <form onSubmit={handleConnectSubmit} className="mt-5 space-y-4">
                    <div className="flex flex-col gap-3 sm:flex-row">
                      <input
                        ref={friendCodeInputRef}
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        maxLength={6}
                        value={friendCodeInput}
                        onChange={(e) => {
                          setFriendCodeInput(normalizeFriendCode(e.target.value));
                          if (connectError) setConnectError(null);
                        }}
                        placeholder="482910"
                        aria-label="Friend's 6-digit numeric code"
                        className="min-w-0 w-full flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 font-mono text-lg font-semibold tracking-[0.25em] text-slate-900 placeholder:text-slate-300 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-600 dark:focus:bg-slate-900 tabular-nums"
                      />
                      <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center shrink-0">
                        <button
                          type="button"
                          onClick={() => setIsKeypadMode((prev) => !prev)}
                          aria-pressed={isKeypadMode}
                          className={`inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border px-3.5 py-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                            isKeypadMode
                              ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          <Grid3X3 className="h-4 w-4 shrink-0" />
                          <span>Keypad Mode</span>
                        </button>
                        <button
                          type="submit"
                          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 whitespace-nowrap shrink-0"
                        >
                          Connect
                        </button>
                      </div>
                    </div>

                    {isKeypadMode && (
                      <NumericKeypad
                        value={friendCodeInput}
                        onChange={(nextVal) => {
                          setFriendCodeInput(nextVal);
                          if (connectError) setConnectError(null);
                        }}
                        perfMode={perfMode}
                        label="Friend Code Keypad"
                        onDone={() => setIsKeypadMode(false)}
                        doneLabel="Hide Keypad"
                      />
                    )}

                    {connectError && (
                      <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
                        {connectError}
                      </p>
                    )}
                  </form>
                </section>
              </div>
            </div>
          ) : (
            /* Active 1-on-1 Chat Interface */
            <>
              {/* Chat Header */}
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-3 py-3 dark:border-slate-800 dark:bg-slate-900 sm:px-6 sm:py-3.5">
                <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileShowChats(true);
                      onSelectChat(null);
                    }}
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 md:hidden"
                    aria-label="Back to chats"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>

                  <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    {(activeThread.name !== activeThread.code
                      ? activeThread.name
                      : activeThread.code
                    )
                      .slice(0, 2)
                      .toUpperCase()}
                    <span
                      className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white dark:border-slate-900 ${
                        activePresence === 'online'
                          ? 'bg-emerald-600 dark:bg-emerald-500'
                          : activePresence === 'away'
                          ? 'bg-amber-500'
                          : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                    />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {activeThread.name !== activeThread.code
                          ? activeThread.name
                          : `Peer ${activeThread.code}`}
                      </h2>
                      <span className="shrink-0 font-mono text-xs text-slate-400 dark:text-slate-500 tabular-nums">
                        {activeThread.code}
                      </span>
                    </div>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs">
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                          activePresence === 'online'
                            ? 'bg-emerald-600 dark:bg-emerald-500'
                            : activePresence === 'away'
                            ? 'bg-amber-500'
                            : 'bg-slate-400 dark:bg-slate-500'
                        }`}
                        aria-hidden="true"
                      />
                      <span
                        className={`truncate ${
                          activeThread.isTyping
                            ? 'font-medium text-blue-600 dark:text-blue-400'
                            : activePresence === 'online'
                            ? 'font-medium text-emerald-700 dark:text-emerald-400'
                            : activePresence === 'away'
                            ? 'font-medium text-amber-700 dark:text-amber-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {activeThread.isTyping
                          ? `${activeThread.name !== activeThread.code ? activeThread.name : activeThread.code} is typing...`
                          : activePresence === 'online'
                          ? 'Online'
                          : activePresence === 'away'
                          ? 'Away'
                          : 'Offline'}
                      </span>
                    </p>
                  </div>
                </div>

                {canMessageActiveThread && (
                  <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={!activeThread.online || Boolean(callSession)}
                      onClick={() =>
                        onStartCall(
                          activeThread.code,
                          activeThread.name !== activeThread.code
                            ? activeThread.name
                            : `Peer ${activeThread.code}`,
                          'voice'
                        )
                      }
                      aria-label="Start voice call"
                      title={
                        !activeThread.online
                          ? 'Friend is offline'
                          : callSession
                          ? 'Call already active'
                          : 'Start voice call'
                      }
                      className="inline-flex h-10 w-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:h-9 sm:w-auto sm:px-3 whitespace-nowrap"
                    >
                      <Phone className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span className="hidden sm:inline">Voice</span>
                    </button>
                    <button
                      type="button"
                      disabled={!activeThread.online || Boolean(callSession)}
                      onClick={() =>
                        onStartCall(
                          activeThread.code,
                          activeThread.name !== activeThread.code
                            ? activeThread.name
                            : `Peer ${activeThread.code}`,
                          'video'
                        )
                      }
                      aria-label="Start video call"
                      title={
                        !activeThread.online
                          ? 'Friend is offline'
                          : callSession
                          ? 'Call already active'
                          : 'Start video call'
                      }
                      className="inline-flex h-10 w-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:h-9 sm:w-auto sm:px-3 whitespace-nowrap"
                    >
                      <Video className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-blue-600 dark:text-blue-400" />
                      <span className="hidden sm:inline">Video</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Message Feed */}
              <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-6">
                {activeThread.connectionStatus !== 'accepted' ? (
                  <div className="flex h-full flex-col items-center justify-center text-center">
                    <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                      {activeThread.connectionStatus === 'pending_outgoing' && (
                        <>
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            Waiting for {activeThread.code} to accept
                          </p>
                          <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                            A connection request notification was sent to{' '}
                            <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                              {activeThread.code}
                            </span>
                            . Once they click Accept, you can start messaging.
                          </p>
                        </>
                      )}

                      {activeThread.connectionStatus === 'offline' && (
                        <>
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {activeThread.code} is currently offline
                          </p>
                          <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                            They must be online in Chatter Lite to receive and accept your connection request.
                          </p>
                        </>
                      )}

                      {activeThread.connectionStatus === 'declined' && (
                        <>
                          <p className="text-sm font-semibold text-red-700 dark:text-red-400">
                            Connection request declined
                          </p>
                          <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                            {activeThread.name !== activeThread.code
                              ? `${activeThread.name} (${activeThread.code})`
                              : activeThread.code}{' '}
                            declined your connection request.
                          </p>
                        </>
                      )}

                      <button
                        type="button"
                        disabled={isRetryingConnect}
                        onClick={() => handleRetryConnectionRequest(activeThread.code)}
                        className="mt-4 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${isRetryingConnect && !isFeather ? 'animate-spin' : ''}`} />
                        {isRetryingConnect ? 'Sending Request...' : 'Send Request Again'}
                      </button>

                      {retryFeedback && (
                        <p
                          role="status"
                          className={`mt-2 text-xs font-medium ${
                            activeThread.connectionStatus === 'offline'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {activeThread.connectionStatus === 'offline'
                            ? 'Peer is still offline'
                            : 'Connection request sent'}
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="mx-auto flex min-h-full max-w-3xl flex-col">
                    {activeThread.messages.length === 0 ? (
                      <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
                        <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                          Connected with{' '}
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {activeThread.name !== activeThread.code ? activeThread.name : activeThread.code}
                          </span>
                        </p>
                        <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                          {activePresence === 'away'
                            ? 'Your friend is currently away. Sending a message may trigger their Auto Message.'
                            : activeThread.online
                            ? 'Your friend is online. Send a message below to start talking.'
                            : 'This user is offline right now. Messages sent while offline will show a delivery notice.'}
                        </p>
                      </div>
                    ) : (
                      <div className="flex flex-col space-y-4">
                        {activeThread.messages.map((msg) => (
                          <MessageBubble
                            key={msg.id}
                            message={msg}
                            myCode={profile.code}
                            threadCode={activeThread.code}
                            perfMode={perfMode}
                            contactStatuses={contactStatuses}
                            isPickerOpen={openReactionMessageId === msg.id}
                            isUrlCopied={copiedMediaMessageId === msg.id}
                            onTogglePicker={handleToggleReactionPicker}
                            onClosePicker={handleCloseReactionPicker}
                            onOpenFullReactionPicker={handleOpenFullReactionPicker}
                            onToggleReaction={onToggleReaction}
                            onCopyMediaUrl={handleCopyMessageMediaUrl}
                            onAddContact={handleAddContactFromMessage}
                          />
                        ))}
                      </div>
                    )}

                    {/* Typing Indicator (always visible whether messages exist or not) */}
                    {activeThread.isTyping && (
                      <div className="mt-4 flex items-center gap-2 px-1 text-xs text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
                          <span
                            className={`h-1.5 w-1.5 rounded-full bg-slate-400 dark:bg-slate-500 ${
                              isFeather ? '' : 'animate-bounce [animation-delay:-0.2s]'
                            }`}
                          />
                          <span
                            className={`h-1.5 w-1.5 rounded-full bg-slate-400 dark:bg-slate-500 ${
                              isFeather ? '' : 'animate-bounce [animation-delay:-0.1s]'
                            }`}
                          />
                          <span
                            className={`h-1.5 w-1.5 rounded-full bg-slate-400 dark:bg-slate-500 ${
                              isFeather ? '' : 'animate-bounce'
                            }`}
                          />
                        </span>
                        <span>
                          {activeThread.name !== activeThread.code
                            ? activeThread.name
                            : activeThread.code}{' '}
                          is typing...
                        </span>
                      </div>
                    )}

                    <div ref={messagesEndRef} />
                  </div>
                )}
              </div>

              {/* Enter-to-Send Composer + GIF/Meme Picker + Voice Recording */}
              <div className="shrink-0 border-t border-slate-200 bg-white px-4 py-3.5 dark:border-slate-800 dark:bg-slate-900 sm:px-6">
                {micError && (
                  <div className="mx-auto mb-2.5 flex max-w-3xl items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
                    <span>{micError}</span>
                    <button
                      type="button"
                      onClick={() => setMicError(null)}
                      className="rounded p-0.5 hover:bg-red-100 dark:hover:bg-red-900/50"
                      aria-label="Dismiss microphone error"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {mediaNotice && (
                  <div
                    role="status"
                    className="mx-auto mb-2.5 flex max-w-3xl items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                  >
                    <span className="flex items-center gap-1.5">
                      <Check className="h-3.5 w-3.5 shrink-0" />
                      {mediaNotice}
                    </span>
                    <button
                      type="button"
                      onClick={() => setMediaNotice(null)}
                      className="rounded p-0.5 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
                      aria-label="Dismiss confirmation"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {isRecording ? (
                  <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2.5 rounded-xl border border-red-200 bg-red-50/70 px-3.5 py-2.5 dark:border-red-900/70 dark:bg-red-950/30 sm:flex-nowrap sm:px-4 sm:py-2">
                    <div className="flex items-center gap-2.5 text-sm">
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full bg-red-600 ${
                          isFeather ? '' : 'animate-pulse'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        Recording voice message
                      </span>
                      <span className="font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                        {Math.floor(recordingSeconds / 60)}:
                        {(recordingSeconds % 60).toString().padStart(2, '0')}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={cancelVoiceRecording}
                        className="inline-flex h-10 sm:h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={stopAndSendVoiceRecording}
                        className="inline-flex h-10 sm:h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Send Voice
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="relative mx-auto max-w-3xl">
                    <EmojiPicker
                      isOpen={isEmojiPickerOpen && canMessageActiveThread}
                      perfMode={perfMode}
                      variant="composer"
                      title="Emoji Library"
                      onClose={() => setIsEmojiPickerOpen(false)}
                      onSelectEmoji={handleInsertEmojiIntoDraft}
                    />

                    <GifMemePicker
                      isOpen={isGifPickerOpen && canMessageActiveThread}
                      perfMode={perfMode}
                      onClose={() => setIsGifPickerOpen(false)}
                      onSelectMedia={(item) => void handleSelectGifOrMeme(item)}
                    />

                    {/* Share Friend Code Popover */}
                    {isShareContactOpen && canMessageActiveThread && (
                      <div
                        data-share-contact-popover
                        role="dialog"
                        aria-label="Share a Friend Code"
                        className="absolute bottom-14 right-0 z-40 max-h-[70dvh] w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <UserPlus className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                              Share a Friend Code
                            </h3>
                          </div>
                          <button
                            type="button"
                            onClick={() => setIsShareContactOpen(false)}
                            aria-label="Close share friend code menu"
                            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>

                        {shareableContacts.length > 0 && (
                          <div className="mt-3 space-y-1.5">
                            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              Quick pick from your contacts
                            </p>
                            <div className="max-h-32 space-y-1 overflow-y-auto">
                              {shareableContacts.map((contact) => (
                                <button
                                  key={contact.code}
                                  type="button"
                                  onClick={() =>
                                    handleSendSharedContact(
                                      contact.code,
                                      contact.name !== contact.code ? contact.name : undefined
                                    )
                                  }
                                  className="flex min-h-[38px] w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-left text-xs transition-colors hover:bg-blue-50 hover:border-blue-300 dark:border-slate-800 dark:bg-slate-950/70 dark:hover:bg-blue-950/40"
                                >
                                  <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                                    {contact.name !== contact.code ? contact.name : `Peer ${contact.code}`}
                                  </span>
                                  <span className="shrink-0 font-mono font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                                    {contact.code}
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            handleSendSharedContact(shareCodeInput, shareNameInput);
                          }}
                          className="mt-3 space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <label
                              htmlFor="share-friend-code-input"
                              className="text-xs font-medium text-slate-700 dark:text-slate-200"
                            >
                              6-Digit Friend Code
                            </label>
                            <button
                              type="button"
                              onClick={() => setShareKeypadOpen((prev) => !prev)}
                              aria-pressed={shareKeypadOpen}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                                shareKeypadOpen
                                  ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              <Grid3X3 className="h-3 w-3" />
                              Keypad Mode
                            </button>
                          </div>

                          <input
                            id="share-friend-code-input"
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            maxLength={6}
                            value={shareCodeInput}
                            onChange={(e) => {
                              setShareCodeInput(normalizeFriendCode(e.target.value));
                              if (shareCodeError) setShareCodeError(null);
                            }}
                            placeholder="482910"
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm font-semibold tracking-[0.2em] text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 tabular-nums"
                          />

                          {shareKeypadOpen && (
                            <NumericKeypad
                              value={shareCodeInput}
                              onChange={(val) => {
                                setShareCodeInput(val);
                                if (shareCodeError) setShareCodeError(null);
                              }}
                              perfMode={perfMode}
                              label="Friend Code Keypad"
                            />
                          )}

                          <input
                            type="text"
                            maxLength={40}
                            value={shareNameInput}
                            onChange={(e) => setShareNameInput(e.target.value)}
                            placeholder="Friend's name (optional)"
                            aria-label="Friend's name (optional)"
                            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          />

                          {shareCodeError && (
                            <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
                              {shareCodeError}
                            </p>
                          )}

                          <button
                            type="submit"
                            className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-700"
                          >
                            <Send className="h-3.5 w-3.5" />
                            Send Friend Code
                          </button>
                        </form>
                      </div>
                    )}

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        submitCurrentMessage();
                      }}
                      className="flex flex-col gap-2 sm:flex-row sm:items-end"
                    >
                      <textarea
                        ref={draftInputRef}
                        rows={1}
                        value={draft}
                        disabled={!canMessageActiveThread}
                        onChange={(e) => handleDraftChange(e.target.value)}
                        onKeyDown={handleComposerKeyDown}
                        placeholder={
                          canMessageActiveThread
                            ? 'Type a message, link, or 6-digit code...'
                            : 'Waiting for connection acceptance...'
                        }
                        className="w-full min-w-0 max-h-36 min-h-[44px] resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900 sm:flex-1 sm:px-4"
                      />

                      <div className="flex items-center justify-between gap-1.5 sm:justify-end sm:gap-2 shrink-0">
                        <div className="flex items-center gap-1.5 sm:gap-2">
                          <div className="shrink-0" data-emoji-picker>
                            <button
                              type="button"
                              disabled={!canMessageActiveThread}
                              onClick={() => {
                                setIsEmojiPickerOpen((prev) => !prev);
                                setIsGifPickerOpen(false);
                                setIsShareContactOpen(false);
                              }}
                              aria-label="Open Emoji library"
                              aria-expanded={isEmojiPickerOpen}
                              aria-haspopup="dialog"
                              title="Insert an emoji"
                              className={`inline-flex h-[44px] w-[44px] items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:px-3 whitespace-nowrap ${
                                isEmojiPickerOpen
                                  ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                              }`}
                            >
                              <Smile className="h-4 w-4" />
                              <span className="hidden md:inline">Emoji</span>
                            </button>
                          </div>

                          <div className="shrink-0" data-share-contact-popover>
                            <button
                              type="button"
                              disabled={!canMessageActiveThread}
                              onClick={() => {
                                setIsShareContactOpen((prev) => !prev);
                                setIsGifPickerOpen(false);
                                setIsEmojiPickerOpen(false);
                              }}
                              aria-label="Share a Friend Code"
                              aria-expanded={isShareContactOpen}
                              aria-haspopup="dialog"
                              title="Share someone's 6-digit Friend Code"
                              className={`inline-flex h-[44px] w-[44px] items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:px-3 whitespace-nowrap ${
                                isShareContactOpen
                                  ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                              }`}
                            >
                              <UserPlus className="h-4 w-4" />
                              <span className="hidden md:inline">Contact</span>
                            </button>
                          </div>

                          <div className="shrink-0" data-gif-picker>
                            <button
                              type="button"
                              disabled={!canMessageActiveThread}
                              onClick={() => {
                                setIsGifPickerOpen((prev) => !prev);
                                setIsShareContactOpen(false);
                                setIsEmojiPickerOpen(false);
                              }}
                              aria-label="Open GIF and Meme picker"
                              aria-expanded={isGifPickerOpen}
                              aria-haspopup="dialog"
                              title="Send a GIF or Meme"
                              className={`inline-flex h-[44px] w-[44px] items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:px-3 whitespace-nowrap ${
                                isGifPickerOpen
                                  ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                              }`}
                            >
                              <ImagePlus className="h-4 w-4" />
                              <span className="hidden md:inline">GIF</span>
                            </button>
                          </div>

                          <button
                            type="button"
                            disabled={!canMessageActiveThread}
                            onClick={startVoiceRecording}
                            aria-label="Record voice message"
                            title="Record voice message"
                            className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 shrink-0"
                          >
                            <Mic className="h-4 w-4" />
                          </button>
                        </div>

                        <button
                          type="submit"
                          disabled={!canMessageActiveThread || !draft.trim()}
                          aria-label="Send message"
                          className="inline-flex h-[44px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 sm:px-5 whitespace-nowrap shrink-0"
                        >
                          <Send className="h-4 w-4" />
                          <span>Send</span>
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                {fullReactionTargetMessageId && activeThread && (
                  <div
                    className="fixed inset-0 z-40 bg-slate-950/35"
                    aria-hidden="true"
                  />
                )}
                <EmojiPicker
                  isOpen={Boolean(fullReactionTargetMessageId && activeThread)}
                  perfMode={perfMode}
                  variant="modal"
                  title="React with Emoji"
                  onClose={() => setFullReactionTargetMessageId(null)}
                  onSelectEmoji={(item) => {
                    if (activeThread && fullReactionTargetMessageId) {
                      onToggleReaction(
                        activeThread.code,
                        fullReactionTargetMessageId,
                        item.character
                      );
                    }
                    setFullReactionTargetMessageId(null);
                  }}
                />
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
