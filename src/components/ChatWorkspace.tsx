import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  ArrowLeft,
  AudioLines,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Expand,
  Feather,
  FileUp,
  Grid3X3,
  Image,
  ImagePlus,
  KeyRound,
  Link2,
  LogOut,
  Menu,
  MessageSquarePlus,
  Mic,
  Moon,
  Pencil,
  Phone,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Rows3,
  Search,
  Send,
  Settings2,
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
  isValidFriendCode,
  normalizeFriendCode,
} from '../lib/friendCode';
import type {
  AuthenticatedAccount,
  AutoMessageConfig,
  CallReaction,
  CallSession,
  CallType,
  ChatMessage,
  ChatThread,
  ConnectionState,
  EmojiItem,
  IncomingConnectionRequest,
  MediaItem,
  PerformanceMode,
  PresenceStatus,
  ScheduledMessageRecord,
  ThreadConnectionStatus,
  UploadedAttachment,
  UserProfile,
} from '../types/chat';
import { AccountPasswordModal } from './AccountPasswordModal';
import { CallOverlay } from './CallOverlay';
import { EmojiPicker } from './EmojiPicker';
import { GifMemePicker } from './GifMemePicker';
import { MessageBubble } from './MessageBubble';
import { NumericKeypad } from './NumericKeypad';
import { ProfileSettingsModal } from './ProfileSettingsModal';
import {
  formatScheduledCountdown,
  formatScheduledDateTime,
  ScheduleMessageModal,
} from './ScheduleMessageModal';
import { ThreadSidebarItem } from './ThreadSidebarItem';
import { UserAvatar } from './UserAvatar';
import {
  VoiceWaveformVisualizer,
  type VoiceVisualizerStyle,
} from './VoiceWaveformVisualizer';

const HOLD_SPACE_VOICE_STORAGE_KEY = 'chatterlite_hold_space_voice_v1';
const VOICE_VISUALIZER_STYLE_STORAGE_KEY = 'chatterlite_voice_line_style_v1';
const NON_TEXT_INPUT_TYPES = new Set(['button', 'submit', 'reset', 'checkbox', 'radio', 'range']);

function readInitialHoldSpaceToRecord(): boolean {
  try {
    const saved = localStorage.getItem(HOLD_SPACE_VOICE_STORAGE_KEY);
    return saved === null ? true : saved === 'true';
  } catch {
    return true;
  }
}

function readInitialVoiceVisualizerStyle(): VoiceVisualizerStyle {
  try {
    return localStorage.getItem(VOICE_VISUALIZER_STYLE_STORAGE_KEY) === 'wave'
      ? 'wave'
      : 'lines';
  } catch {
    return 'lines';
  }
}

function createIdleVoiceLevels(count: number): number[] {
  return Array.from({ length: count }, () => 0.08);
}

function isTextInputElement(el: EventTarget | Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const inputType = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(inputType);
  }
  return false;
}

function getThreadPresence(thread: ChatThread): PresenceStatus {
  if (thread.presence) return thread.presence;
  return thread.online ? 'online' : 'offline';
}

interface ChatWorkspaceProps {
  profile: UserProfile;
  isDark: boolean;
  perfMode: PerformanceMode;
  compactMode: boolean;
  isFullscreen: boolean;
  callExpandSignal: number;
  connectionState: ConnectionState;
  connectionDetail?: string;
  threads: Record<string, ChatThread>;
  scheduledMessages: ScheduledMessageRecord[];
  scheduleNotice: string | null;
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
  onDismissScheduleNotice: () => void;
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
  onToggleCompactMode: () => void;
  onUpdateAutoMessage: (config: AutoMessageConfig) => void;
  onUpdateProfile: (updates: { name: string; avatar?: string }) => void;
  onSelectChat: (code: string | null) => void;
  onStartChatWithCode: (targetCode: string, targetName?: string) => void;
  onRespondToConnection: (fromCode: string, accepted: boolean) => void;
  onSendMessage: (targetCode: string, text: string) => void;
  onSendVoiceMessage: (targetCode: string, audioDataUrl: string, durationSec: number) => void;
  onSendMediaMessage: (targetCode: string, item: MediaItem) => void;
  onSendAttachmentMessage: (
    targetCode: string,
    attachment: UploadedAttachment,
    caption?: string
  ) => void;
  onSendContactMessage: (targetCode: string, sharedCode: string, sharedName?: string) => void;
  onScheduleMessage: (targetCode: string, text: string, scheduledAt: number) => void;
  onUpdateScheduledMessage: (
    id: string,
    targetCode: string,
    text: string,
    scheduledAt: number
  ) => void;
  onCancelScheduledMessage: (id: string) => void;
  onSendScheduledNow: (id: string) => void;
  onToggleReaction: (targetCode: string, messageId: string, emoji: string) => void;
  onTogglePinMessage: (targetCode: string, messageId: string) => void;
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
  compactMode,
  isFullscreen,
  callExpandSignal,
  connectionState,
  connectionDetail,
  threads,
  scheduledMessages,
  scheduleNotice,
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
  onDismissScheduleNotice,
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
  onToggleCompactMode,
  onUpdateAutoMessage,
  onUpdateProfile,
  onSelectChat,
  onStartChatWithCode,
  onRespondToConnection,
  onSendMessage,
  onSendVoiceMessage,
  onSendMediaMessage,
  onSendAttachmentMessage,
  onSendContactMessage,
  onScheduleMessage,
  onUpdateScheduledMessage,
  onCancelScheduledMessage,
  onSendScheduledNow,
  onToggleReaction,
  onTogglePinMessage,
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
  const [recordingTrigger, setRecordingTrigger] = useState<'button' | 'spacebar'>('button');
  const [holdSpaceToRecord, setHoldSpaceToRecord] = useState<boolean>(
    readInitialHoldSpaceToRecord
  );
  const [voiceVisualizerStyle, setVoiceVisualizerStyle] = useState<VoiceVisualizerStyle>(
    readInitialVoiceVisualizerStyle
  );
  const [voiceLevels, setVoiceLevels] = useState<number[]>(() =>
    createIdleVoiceLevels(isFeather ? 20 : 28)
  );
  const [micError, setMicError] = useState<string | null>(null);
  const [openReactionMessageId, setOpenReactionMessageId] = useState<string | null>(null);
  const [fullReactionTargetMessageId, setFullReactionTargetMessageId] = useState<string | null>(null);
  const [isAutoPopoverOpen, setIsAutoPopoverOpen] = useState(false);
  const [isSettingsMenuOpen, setIsSettingsMenuOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [isAttachMenuOpen, setIsAttachMenuOpen] = useState(false);
  const [isGifPickerOpen, setIsGifPickerOpen] = useState(false);
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const [isDragOverChat, setIsDragOverChat] = useState(false);
  const [previewImage, setPreviewImage] = useState<{ url: string; title: string } | null>(null);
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
  const [isChatSearchOpen, setIsChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [activeSearchMatchIdx, setActiveSearchMatchIdx] = useState(0);
  const [activePinnedIdx, setActivePinnedIdx] = useState(0);
  const [isPinnedDrawerOpen, setIsPinnedDrawerOpen] = useState(false);
  const [jumpHighlightedMessageId, setJumpHighlightedMessageId] = useState<string | null>(null);
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [editingScheduledItem, setEditingScheduledItem] =
    useState<ScheduledMessageRecord | null>(null);
  const [isScheduledDrawerOpen, setIsScheduledDrawerOpen] = useState(false);
  const [scheduleClockTick, setScheduleClockTick] = useState(() => Date.now());

  const mediaFileInputRef = useRef<HTMLInputElement | null>(null);
  const anyFileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const chatSearchInputRef = useRef<HTMLInputElement | null>(null);
  const messageRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const jumpHighlightTimerRef = useRef<number | null>(null);
  const friendCodeInputRef = useRef<HTMLInputElement | null>(null);
  const draftInputRef = useRef<HTMLTextAreaElement | null>(null);
  const prevActiveChatRef = useRef<string | null>(activeChatCode);
  const activeChatCodeRef = useRef<string | null>(activeChatCode);
  activeChatCodeRef.current = activeChatCode;
  const recordingAttemptIdRef = useRef(0);
  const typingStopTimerRef = useRef<number | null>(null);
  const isTypingSentRef = useRef(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const recordingStartRef = useRef<number>(0);
  const discardRecordingRef = useRef(false);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserNodeRef = useRef<AnalyserNode | null>(null);
  const audioSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const analyserTimerRef = useRef<number | null>(null);
  const isStartingRecordingRef = useRef(false);
  const isRecordingRef = useRef(false);
  const spaceKeyHeldRef = useRef(false);
  const recordingTriggerRef = useRef<'button' | 'spacebar'>('button');
  const startVoiceRecordingRef = useRef<(opts?: { viaSpacebar?: boolean }) => Promise<void>>(
    async () => {}
  );
  const stopVoiceRecordingRef = useRef<() => void>(() => {});
  const cancelVoiceRecordingRef = useRef<() => void>(() => {});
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
      !isSettingsMenuOpen &&
      !isAttachMenuOpen &&
      !isGifPickerOpen &&
      !isEmojiPickerOpen &&
      !isMobileMenuOpen &&
      !isShareContactOpen &&
      !previewImage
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
      if (isSettingsMenuOpen && !target?.closest('[data-settings-menu]')) {
        setIsSettingsMenuOpen(false);
      }
      if (isAttachMenuOpen && !target?.closest('[data-attach-menu]')) {
        setIsAttachMenuOpen(false);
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
        setIsSettingsMenuOpen(false);
        setIsAttachMenuOpen(false);
        setIsGifPickerOpen(false);
        setIsEmojiPickerOpen(false);
        setIsMobileMenuOpen(false);
        setIsShareContactOpen(false);
        setPreviewImage(null);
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
    isSettingsMenuOpen,
    isAttachMenuOpen,
    isGifPickerOpen,
    isEmojiPickerOpen,
    isMobileMenuOpen,
    isShareContactOpen,
    previewImage,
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

  const scheduledCountByCode = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of scheduledMessages) {
      counts[item.toCode] = (counts[item.toCode] ?? 0) + 1;
    }
    return counts;
  }, [scheduledMessages]);

  const activeThreadScheduled = useMemo(() => {
    if (!activeChatCode) return [];
    return scheduledMessages
      .filter((item) => item.toCode === activeChatCode)
      .sort((a, b) => a.scheduledAt - b.scheduledAt);
  }, [scheduledMessages, activeChatCode]);

  useEffect(() => {
    if (activeThreadScheduled.length === 0) {
      setIsScheduledDrawerOpen(false);
      return;
    }
    setScheduleClockTick(Date.now());
    const interval = window.setInterval(() => {
      setScheduleClockTick(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, [activeThreadScheduled.length]);

  const activeThread = activeChatCode ? threads[activeChatCode] ?? null : null;
  const activeIncomingRequest = incomingRequests[0] ?? null;

  useEffect(() => {
    const isThreadSwitch = prevActiveChatRef.current !== activeChatCode;
    prevActiveChatRef.current = activeChatCode;
    messagesEndRef.current?.scrollIntoView({
      behavior: isFeather || isThreadSwitch ? 'auto' : 'smooth',
    });
  }, [activeChatCode, activeThread?.messages.length, isFeather]);

  const cleanupRecordingResources = useCallback(() => {
    recordingAttemptIdRef.current += 1;
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (analyserTimerRef.current !== null) {
      window.clearInterval(analyserTimerRef.current);
      analyserTimerRef.current = null;
    }
    if (audioSourceRef.current) {
      try {
        audioSourceRef.current.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      audioSourceRef.current = null;
    }
    analyserNodeRef.current = null;
    if (audioContextRef.current) {
      const ctx = audioContextRef.current;
      audioContextRef.current = null;
      ctx.close().catch(() => {});
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    audioChunksRef.current = [];
    isStartingRecordingRef.current = false;
    isRecordingRef.current = false;
    recordingTriggerRef.current = 'button';
    setIsRecording(false);
    setRecordingSeconds(0);
    setRecordingTrigger('button');
    setVoiceLevels(createIdleVoiceLevels(isFeather ? 20 : 28));
  }, [isFeather]);

  const cleanupRecordingResourcesRef = useRef(cleanupRecordingResources);
  cleanupRecordingResourcesRef.current = cleanupRecordingResources;

  useEffect(() => {
    isTypingSentRef.current = false;
    if (typingStopTimerRef.current !== null) {
      window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    setDraft('');
    setMicError(null);
    setAttachmentError(null);
    setIsDragOverChat(false);
    setIsAttachMenuOpen(false);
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
    setIsChatSearchOpen(false);
    setChatSearchQuery('');
    setActiveSearchMatchIdx(0);
    setActivePinnedIdx(0);
    setIsPinnedDrawerOpen(false);
    setJumpHighlightedMessageId(null);
    setIsScheduleModalOpen(false);
    setEditingScheduledItem(null);
    setIsScheduledDrawerOpen(false);
    if (jumpHighlightTimerRef.current !== null) {
      window.clearTimeout(jumpHighlightTimerRef.current);
      jumpHighlightTimerRef.current = null;
    }
    if (retryConnectTimerRef.current !== null) {
      window.clearTimeout(retryConnectTimerRef.current);
      retryConnectTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      discardRecordingRef.current = true;
      mediaRecorderRef.current.stop();
    } else {
      cleanupRecordingResourcesRef.current();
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
      if (jumpHighlightTimerRef.current !== null) window.clearTimeout(jumpHighlightTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        discardRecordingRef.current = true;
        mediaRecorderRef.current.stop();
      }
      cleanupRecordingResourcesRef.current();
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

  const handleOpenScheduleModal = (editItem: ScheduledMessageRecord | null = null) => {
    if (!activeThread || activeThread.connectionStatus !== 'accepted') return;
    setIsAttachMenuOpen(false);
    setIsEmojiPickerOpen(false);
    setIsGifPickerOpen(false);
    setIsShareContactOpen(false);
    setEditingScheduledItem(editItem);
    setIsScheduleModalOpen(true);
  };

  const handleConfirmScheduleModal = ({
    id,
    targetCode,
    text,
    scheduledAt,
  }: {
    id?: string;
    targetCode: string;
    text: string;
    scheduledAt: number;
  }) => {
    if (id) {
      onUpdateScheduledMessage(id, targetCode, text, scheduledAt);
    } else {
      onScheduleMessage(targetCode, text, scheduledAt);
      if (draft.trim()) {
        if (typingStopTimerRef.current !== null) {
          window.clearTimeout(typingStopTimerRef.current);
          typingStopTimerRef.current = null;
        }
        emitTyping(false);
        setDraft('');
      }
    }

    if (mediaNoticeTimerRef.current !== null) {
      window.clearTimeout(mediaNoticeTimerRef.current);
    }
    setMediaNotice(
      id
        ? `Updated scheduled message for ${formatScheduledDateTime(scheduledAt)}.`
        : `Message scheduled for ${formatScheduledDateTime(scheduledAt)}.`
    );
    mediaNoticeTimerRef.current = window.setTimeout(() => {
      setMediaNotice(null);
    }, 3200);
  };

  const uploadAndSendFiles = async (files: FileList | File[]) => {
    if (!activeThread || activeThread.connectionStatus !== 'accepted') return;
    const targetCode = activeThread.code;
    const fileArray = Array.from(files).slice(0, 5);
    if (fileArray.length === 0) return;

    setAttachmentError(null);
    setIsAttachMenuOpen(false);
    setIsUploadingAttachment(true);

    try {
      for (const file of fileArray) {
        if (file.size <= 0) {
          throw new Error(`"${file.name}" is empty.`);
        }
        if (file.size > 20 * 1024 * 1024) {
          throw new Error(`"${file.name}" exceeds the 20 MB limit.`);
        }

        const res = await fetch('/api/uploads', {
          method: 'POST',
          headers: {
            'Content-Type': file.type || 'application/octet-stream',
            'X-File-Name': encodeURIComponent(file.name || 'attachment'),
          },
          body: file,
        });
        const data = (await res.json().catch(() => ({}))) as UploadedAttachment & {
          error?: string;
        };
        if (!res.ok || !data.url || !data.kind) {
          throw new Error(data.error || `Unable to upload "${file.name}".`);
        }
        onSendAttachmentMessage(targetCode, {
          kind: data.kind,
          url: data.url,
          fileName: data.fileName || file.name,
          fileSize: data.fileSize || file.size,
          fileMime: data.fileMime || file.type || 'application/octet-stream',
        });
      }
    } catch (err: unknown) {
      setAttachmentError(err instanceof Error ? err.message : 'Unable to upload attachment.');
    } finally {
      setIsUploadingAttachment(false);
    }
  };

  const handleAttachmentFileInputChange = (ev: ChangeEvent<HTMLInputElement>) => {
    const files = ev.target.files;
    if (files && files.length > 0) {
      void uploadAndSendFiles(files);
    }
    ev.target.value = '';
  };

  const handleComposerPaste = (ev: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!activeThread || activeThread.connectionStatus !== 'accepted') return;
    const files = ev.clipboardData?.files;
    if (files && files.length > 0) {
      ev.preventDefault();
      void uploadAndSendFiles(files);
    }
  };

  const handleChatDragOver = (ev: DragEvent<HTMLElement>) => {
    if (!activeThread || activeThread.connectionStatus !== 'accepted') return;
    if (ev.dataTransfer?.types?.includes('Files')) {
      ev.preventDefault();
      if (!isDragOverChat) setIsDragOverChat(true);
    }
  };

  const handleChatDragLeave = (ev: DragEvent<HTMLElement>) => {
    if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) {
      setIsDragOverChat(false);
    }
  };

  const handleChatDrop = (ev: DragEvent<HTMLElement>) => {
    ev.preventDefault();
    setIsDragOverChat(false);
    if (!activeThread || activeThread.connectionStatus !== 'accepted') return;
    const files = ev.dataTransfer?.files;
    if (files && files.length > 0) {
      void uploadAndSendFiles(files);
    }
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

  const startVoiceRecording = async (options?: { viaSpacebar?: boolean }) => {
    const viaSpacebar = Boolean(options?.viaSpacebar);
    if (!activeThread || activeThread.connectionStatus !== 'accepted') return;
    if (isStartingRecordingRef.current || isRecordingRef.current) return;

    const targetCode = activeThread.code;
    const attemptId = ++recordingAttemptIdRef.current;

    setIsGifPickerOpen(false);
    setIsEmojiPickerOpen(false);
    setIsShareContactOpen(false);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMicError('Voice recording is not supported in this browser.');
      return;
    }

    setMicError(null);
    discardRecordingRef.current = false;
    isStartingRecordingRef.current = true;
    const barCount = isFeather ? 20 : 28;
    setVoiceLevels(createIdleVoiceLevels(barCount));

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });

      if (
        attemptId !== recordingAttemptIdRef.current ||
        activeChatCodeRef.current !== targetCode ||
        (viaSpacebar && !spaceKeyHeldRef.current)
      ) {
        stream.getTracks().forEach((track) => track.stop());
        isStartingRecordingRef.current = false;
        return;
      }

      mediaStreamRef.current = stream;

      // Live microphone loudness sampling for real-time voice lines visualizer
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtxCtor) {
        try {
          const audioCtx = new AudioCtxCtor();
          if (audioCtx.state === 'suspended') {
            audioCtx.resume().catch(() => {});
          }
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = isFeather ? 128 : 256;
          analyser.smoothingTimeConstant = 0.72;
          const source = audioCtx.createMediaStreamSource(stream);
          source.connect(analyser);

          audioContextRef.current = audioCtx;
          analyserNodeRef.current = analyser;
          audioSourceRef.current = source;

          const sampleBuffer = new Uint8Array(analyser.fftSize);
          analyserTimerRef.current = window.setInterval(() => {
            const activeAnalyser = analyserNodeRef.current;
            if (!activeAnalyser) return;
            activeAnalyser.getByteTimeDomainData(sampleBuffer);

            let sumSquares = 0;
            for (let i = 0; i < sampleBuffer.length; i++) {
              const centered = (sampleBuffer[i] - 128) / 128;
              sumSquares += centered * centered;
            }
            const rms = Math.sqrt(sumSquares / sampleBuffer.length);
            const normalizedLevel = Math.min(1, Math.max(0.06, rms * 4.4));

            setVoiceLevels((prev) => {
              const next = prev.length === barCount ? prev.slice(1) : createIdleVoiceLevels(barCount - 1);
              next.push(normalizedLevel);
              return next;
            });
          }, isFeather ? 75 : 42);
        } catch {
          // AudioContext optional; recording still proceeds without loudness meters
        }
      }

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
      isStartingRecordingRef.current = false;
      isRecordingRef.current = true;
      const triggerMode: 'button' | 'spacebar' = viaSpacebar ? 'spacebar' : 'button';
      recordingTriggerRef.current = triggerMode;
      setRecordingTrigger(triggerMode);
      setIsRecording(true);
      setRecordingSeconds(0);

      recordingTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - recordingStartRef.current) / 1000);
        setRecordingSeconds(elapsed);
        if (elapsed >= 60 && mediaRecorderRef.current?.state === 'recording') {
          spaceKeyHeldRef.current = false;
          mediaRecorderRef.current.stop();
        }
      }, 250);
    } catch {
      cleanupRecordingResources();
      setMicError('Microphone access was denied or unavailable.');
    }
  };

  const stopAndSendVoiceRecording = () => {
    spaceKeyHeldRef.current = false;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      discardRecordingRef.current = false;
      mediaRecorderRef.current.stop();
    }
  };

  const cancelVoiceRecording = () => {
    spaceKeyHeldRef.current = false;
    recordingAttemptIdRef.current += 1;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      discardRecordingRef.current = true;
      mediaRecorderRef.current.stop();
    } else {
      cleanupRecordingResources();
    }
  };

  startVoiceRecordingRef.current = startVoiceRecording;
  stopVoiceRecordingRef.current = stopAndSendVoiceRecording;
  cancelVoiceRecordingRef.current = cancelVoiceRecording;

  const handleToggleHoldSpaceToRecord = useCallback(() => {
    setHoldSpaceToRecord((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(HOLD_SPACE_VOICE_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const handleSetVoiceVisualizerStyle = useCallback((nextStyle: VoiceVisualizerStyle) => {
    setVoiceVisualizerStyle(nextStyle);
    try {
      localStorage.setItem(VOICE_VISUALIZER_STYLE_STORAGE_KEY, nextStyle);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleToggleVoiceVisualizerStyle = useCallback(() => {
    setVoiceVisualizerStyle((prev) => {
      const next: VoiceVisualizerStyle = prev === 'wave' ? 'lines' : 'wave';
      try {
        localStorage.setItem(VOICE_VISUALIZER_STYLE_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape') {
      e.currentTarget.blur();
      return;
    }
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
  const isCallBlockingSpace = Boolean(callSession && callSession.status !== 'incoming');

  const registerMessageRef = useCallback((messageId: string, el: HTMLDivElement | null) => {
    if (el) {
      messageRowRefs.current.set(messageId, el);
    } else {
      messageRowRefs.current.delete(messageId);
    }
  }, []);

  const matchedMessageIds = useMemo(() => {
    if (!activeThread || activeThread.connectionStatus !== 'accepted') return [];
    const q = chatSearchQuery.trim().toLowerCase();
    if (!q) return [];
    return activeThread.messages
      .filter((msg) => {
        const haystackParts = [
          msg.text,
          msg.senderName,
          msg.fileName ?? '',
          msg.sharedName ?? '',
          msg.sharedCode ?? '',
          msg.kind === 'voice' ? 'voice note audio' : '',
          msg.kind === 'image' ? 'gif meme image' : '',
          msg.kind === 'video' ? 'video' : '',
          msg.kind === 'file' ? 'file attachment' : '',
        ];
        return haystackParts.some((part) => part.toLowerCase().includes(q));
      })
      .map((msg) => msg.id);
  }, [activeThread, chatSearchQuery]);

  const matchedMessageIdSet = useMemo(() => new Set(matchedMessageIds), [matchedMessageIds]);

  useEffect(() => {
    if (matchedMessageIds.length === 0) {
      setActiveSearchMatchIdx(0);
      return;
    }
    setActiveSearchMatchIdx(matchedMessageIds.length - 1);
  }, [chatSearchQuery, activeChatCode, matchedMessageIds.length]);

  const safeSearchMatchIdx =
    matchedMessageIds.length > 0
      ? Math.min(activeSearchMatchIdx, matchedMessageIds.length - 1)
      : 0;
  const activeSearchMatchId =
    matchedMessageIds.length > 0 ? matchedMessageIds[safeSearchMatchIdx] : null;

  useEffect(() => {
    if (!isChatSearchOpen || !activeSearchMatchId) return;
    const el = messageRowRefs.current.get(activeSearchMatchId);
    if (el) {
      el.scrollIntoView({
        behavior: isFeather ? 'auto' : 'smooth',
        block: 'center',
      });
    }
  }, [isChatSearchOpen, activeSearchMatchId, isFeather]);

  const pinnedMessages = useMemo(() => {
    if (!activeThread || activeThread.connectionStatus !== 'accepted') return [];
    return activeThread.messages
      .filter((m) => Boolean(m.pinned))
      .sort((a, b) => (b.pinnedAt ?? b.timestamp) - (a.pinnedAt ?? a.timestamp));
  }, [activeThread]);

  useEffect(() => {
    if (pinnedMessages.length <= 1) {
      setIsPinnedDrawerOpen(false);
    }
    setActivePinnedIdx((prev) =>
      pinnedMessages.length === 0 ? 0 : Math.min(prev, pinnedMessages.length - 1)
    );
  }, [pinnedMessages.length]);

  const currentPinnedMessage =
    pinnedMessages.length > 0
      ? pinnedMessages[Math.min(activePinnedIdx, pinnedMessages.length - 1)]
      : null;

  const handleJumpToMessage = useCallback(
    (messageId: string) => {
      const el = messageRowRefs.current.get(messageId);
      if (el) {
        el.scrollIntoView({
          behavior: isFeather ? 'auto' : 'smooth',
          block: 'center',
        });
      }
      setJumpHighlightedMessageId(messageId);
      if (jumpHighlightTimerRef.current !== null) {
        window.clearTimeout(jumpHighlightTimerRef.current);
      }
      jumpHighlightTimerRef.current = window.setTimeout(() => {
        setJumpHighlightedMessageId((prev) => (prev === messageId ? null : prev));
      }, 1800);
    },
    [isFeather]
  );

  const handleToggleChatSearch = useCallback(() => {
    setIsChatSearchOpen((prev) => {
      const next = !prev;
      if (next) {
        window.requestAnimationFrame(() => {
          chatSearchInputRef.current?.focus();
          chatSearchInputRef.current?.select();
        });
      } else {
        setChatSearchQuery('');
        setActiveSearchMatchIdx(0);
      }
      return next;
    });
  }, []);

  const handleCloseChatSearch = useCallback(() => {
    setIsChatSearchOpen(false);
    setChatSearchQuery('');
    setActiveSearchMatchIdx(0);
  }, []);

  const handleStepSearchMatch = useCallback(
    (delta: -1 | 1) => {
      if (matchedMessageIds.length === 0) return;
      setActiveSearchMatchIdx((prev) => {
        const len = matchedMessageIds.length;
        return (((prev + delta) % len) + len) % len;
      });
    },
    [matchedMessageIds.length]
  );

  const getMessagePreviewLabel = (msg: ChatMessage): string => {
    if (msg.kind === 'voice') {
      const dur = Math.max(1, msg.audioDurationSec ?? 1);
      const mins = Math.floor(dur / 60);
      const secs = dur % 60;
      return `Voice note (${mins}:${secs.toString().padStart(2, '0')})`;
    }
    if (msg.kind === 'image') {
      return msg.fileName ? `Image · ${msg.fileName}` : `GIF/Meme · ${msg.text || 'Image'}`;
    }
    if (msg.kind === 'video') {
      return `Video · ${msg.fileName || msg.text || 'Video'}`;
    }
    if (msg.kind === 'file') {
      return `File · ${msg.fileName || msg.text || 'Attachment'}`;
    }
    if (msg.kind === 'contact' && msg.sharedCode) {
      return msg.sharedName
        ? `Friend Code · ${msg.sharedName} (${msg.sharedCode})`
        : `Friend Code · ${msg.sharedCode}`;
    }
    return msg.text;
  };

  // Ctrl/Cmd+F opens in-chat search when viewing an active conversation
  useEffect(() => {
    if (!canMessageActiveThread) return;
    const handleFindShortcut = (ev: globalThis.KeyboardEvent) => {
      if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && ev.key.toLowerCase() === 'f') {
        ev.preventDefault();
        setIsChatSearchOpen(true);
        window.requestAnimationFrame(() => {
          chatSearchInputRef.current?.focus();
          chatSearchInputRef.current?.select();
        });
      }
    };
    window.addEventListener('keydown', handleFindShortcut);
    return () => window.removeEventListener('keydown', handleFindShortcut);
  }, [canMessageActiveThread]);

  // Hold-Spacebar-to-Record keyboard lifecycle (only when not typing or inside modals)
  useEffect(() => {
    if (!holdSpaceToRecord || !canMessageActiveThread) {
      if (spaceKeyHeldRef.current && recordingTriggerRef.current === 'spacebar') {
        spaceKeyHeldRef.current = false;
        cancelVoiceRecordingRef.current();
      }
      return;
    }

    const handleGlobalKeyDown = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === 'Escape' && isRecordingRef.current && recordingTriggerRef.current === 'spacebar') {
        ev.preventDefault();
        cancelVoiceRecordingRef.current();
        return;
      }

      if (ev.code !== 'Space' && ev.key !== ' ') return;
      if (ev.metaKey || ev.ctrlKey || ev.altKey || ev.shiftKey) return;
      if (
        isCallBlockingSpace ||
        isAccountModalOpen ||
        isProfileModalOpen ||
        isScheduleModalOpen ||
        isSettingsMenuOpen ||
        isAttachMenuOpen ||
        isEmojiPickerOpen ||
        isGifPickerOpen ||
        isShareContactOpen ||
        isAutoPopoverOpen ||
        isMobileMenuOpen ||
        Boolean(previewImage) ||
        Boolean(fullReactionTargetMessageId) ||
        Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'))
      ) {
        return;
      }

      const activeEl = document.activeElement;
      if (isTextInputElement(activeEl) || isTextInputElement(ev.target)) {
        return;
      }

      const interactiveControl =
        activeEl instanceof HTMLElement
          ? activeEl.closest('button, a[href], summary, [role="button"], [role="switch"], [role="tab"], [role="menuitem"]')
          : null;
      if (interactiveControl && !interactiveControl.hasAttribute('data-thread-item')) {
        return;
      }

      ev.preventDefault();
      if (ev.repeat || spaceKeyHeldRef.current) return;

      spaceKeyHeldRef.current = true;
      void startVoiceRecordingRef.current({ viaSpacebar: true });
    };

    const finishSpaceHold = () => {
      if (!spaceKeyHeldRef.current) return;
      spaceKeyHeldRef.current = false;
      if (recordingTriggerRef.current !== 'spacebar') return;

      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        const heldMs = Date.now() - recordingStartRef.current;
        if (heldMs < 350) {
          cancelVoiceRecordingRef.current();
        } else {
          stopVoiceRecordingRef.current();
        }
      }
    };

    const handleGlobalKeyUp = (ev: globalThis.KeyboardEvent) => {
      if (ev.code === 'Space' || ev.key === ' ') {
        if (recordingTriggerRef.current === 'spacebar' && isRecordingRef.current) {
          ev.preventDefault();
        }
        finishSpaceHold();
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    window.addEventListener('keyup', handleGlobalKeyUp);
    window.addEventListener('blur', finishSpaceHold);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
      window.removeEventListener('keyup', handleGlobalKeyUp);
      window.removeEventListener('blur', finishSpaceHold);
    };
  }, [
    holdSpaceToRecord,
    canMessageActiveThread,
    isCallBlockingSpace,
    isAccountModalOpen,
    isProfileModalOpen,
    isScheduleModalOpen,
    isSettingsMenuOpen,
    isAttachMenuOpen,
    isEmojiPickerOpen,
    isGifPickerOpen,
    isShareContactOpen,
    isAutoPopoverOpen,
    isMobileMenuOpen,
    previewImage,
    fullReactionTargetMessageId,
  ]);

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
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <span className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            Chatter Lite
          </span>
          <span className="hidden h-4 w-px bg-slate-200 dark:bg-slate-700 sm:block" aria-hidden="true" />
          <button
            type="button"
            onClick={() => setIsProfileModalOpen(true)}
            title="Edit display name and profile picture"
            aria-label="Edit display name and profile picture"
            className="hidden sm:inline-flex min-w-0 items-center gap-2 rounded-xl border border-transparent px-1.5 py-1 transition-colors hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-700 dark:hover:bg-slate-800"
          >
            <UserAvatar name={profile.name} avatar={profile.avatar} size="xs" />
            <span className="max-w-[140px] truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
              {profile.name}
            </span>
            <Pencil className="h-3 w-3 shrink-0 text-slate-400 dark:text-slate-500" />
          </button>
          <button
            type="button"
            onClick={handleCopyMyCode}
            title="Copy your 6-digit Friend Code"
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs font-semibold tracking-wider text-slate-900 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 sm:min-h-[34px] whitespace-nowrap shrink-0 tabular-nums"
          >
            <span>{profile.code}</span>
            {copiedMyCode ? (
              <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Copy className="h-3 w-3 text-slate-500 dark:text-slate-400" />
            )}
          </button>
        </div>

        {/* Streamlined Desktop Toolbar (zero crowding at any desktop/tablet width) */}
        <div className="hidden md:flex items-center gap-2 shrink-0">
          {/* Live Connection Status */}
          <div
            className="flex items-center gap-1.5 pr-1 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0"
            title={connectionDetail || connectionLabel}
          >
            <span className={`h-2 w-2 rounded-full ${connectionDotClass}`} aria-hidden="true" />
            <span className="hidden lg:inline">{connectionLabel}</span>
          </div>

          {/* Auto Message (Away) Popover Control */}
          <div className="relative" data-auto-message-popover>
            <button
              type="button"
              onClick={() => {
                setIsAutoPopoverOpen((prev) => !prev);
                setIsSettingsMenuOpen(false);
              }}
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
                    className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:h-7 sm:w-7 shrink-0"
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
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setAutoDraftText(defaultAutoMessageText);
                        setAutoSavedNotice(false);
                      }}
                      className="inline-flex min-h-[38px] items-center rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:min-h-[32px] whitespace-nowrap"
                    >
                      Reset default
                    </button>
                    <button
                      type="submit"
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 sm:min-h-[32px] whitespace-nowrap shrink-0"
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

          {/* Consolidated Workspace Options Popover */}
          <div className="relative" data-settings-menu>
            <button
              type="button"
              onClick={() => {
                setIsSettingsMenuOpen((prev) => !prev);
                setIsAutoPopoverOpen(false);
              }}
              aria-expanded={isSettingsMenuOpen}
              aria-haspopup="menu"
              aria-label="Open workspace options"
              className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                isSettingsMenuOpen
                  ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>Options</span>
            </button>

            {isSettingsMenuOpen && (
              <div
                role="menu"
                aria-label="Workspace options"
                className="absolute right-0 top-10 z-40 w-64 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsSettingsMenuOpen(false);
                    setIsProfileModalOpen(true);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2">
                    <UserAvatar name={profile.name} avatar={profile.avatar} size="xs" />
                    <span>Profile &amp; Picture</span>
                  </span>
                  <Pencil className="h-3.5 w-3.5 text-slate-400" />
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsSettingsMenuOpen(false);
                    setIsAccountModalOpen(true);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2">
                    {accountCode && authToken ? (
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <KeyRound className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                    )}
                    <span>{accountCode && authToken ? '15-Char Login Code' : 'Set Account Password'}</span>
                  </span>
                  {accountCode && authToken && (
                    <span className="font-mono text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                      Protected
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => onChangePerfMode(isFeather ? 'standard' : 'feather')}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2">
                    <Feather className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                    <span>Performance Mode</span>
                  </span>
                  <span className="font-semibold text-slate-500 dark:text-slate-400">
                    {isFeather ? 'Feather' : 'Smooth'}
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={compactMode}
                  onClick={onToggleCompactMode}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2">
                    <Rows3 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                    <span>Compact Mode</span>
                  </span>
                  <span
                    className={`font-semibold ${
                      compactMode
                        ? 'text-blue-600 dark:text-blue-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {compactMode ? 'On' : 'Off'}
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsSettingsMenuOpen(false);
                    onToggleFullscreen();
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2">
                    {isFullscreen ? (
                      <Shrink className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                    ) : (
                      <Expand className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                    )}
                    <span>{isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">F11</span>
                </button>

                <div className="my-1.5 border-t border-slate-100 dark:border-slate-800" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsSettingsMenuOpen(false);
                    onLeaveSession();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Switch Account / Code</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Phone Menu Trigger */}
        <div className="flex items-center gap-2 md:hidden shrink-0" data-mobile-menu>
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen((prev) => !prev)}
            aria-expanded={isMobileMenuOpen}
            aria-controls="mobile-workspace-menu"
            aria-label={isMobileMenuOpen ? 'Close phone menu' : 'Open phone menu'}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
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
              {/* Session Identity & Avatar Edit */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 dark:border-slate-800 dark:bg-slate-950/70">
                <div className="flex min-w-0 items-center gap-2.5">
                  <UserAvatar name={profile.name} avatar={profile.avatar} size="md" />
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
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      setIsProfileModalOpen(true);
                    }}
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyMyCode}
                    aria-label="Copy Friend Code"
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    {copiedMyCode ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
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
                  className="mt-2 inline-flex min-h-[36px] items-center text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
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
                        className="inline-flex min-h-[38px] items-center rounded-lg px-2 text-xs font-medium text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                      >
                        Reset default
                      </button>
                      <button
                        type="submit"
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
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
                      className={`min-h-[38px] rounded-md px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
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
                      className={`inline-flex min-h-[38px] items-center justify-center gap-1 rounded-md px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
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

                {/* Compact Mode Density Toggle */}
                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 dark:border-slate-700 dark:bg-slate-800">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Compact Mode
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {compactMode ? 'Tighter bubbles, more on screen' : 'Standard bubble spacing'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={compactMode}
                    aria-label="Toggle Compact Mode"
                    onClick={onToggleCompactMode}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                      compactMode ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                        compactMode ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {/* Voice Note Preferences */}
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 dark:border-slate-700 dark:bg-slate-800">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Hold Spacebar to Record
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {holdSpaceToRecord ? 'Active when not typing' : 'Disabled'}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={holdSpaceToRecord}
                      aria-label="Toggle hold Spacebar to record voice note"
                      onClick={handleToggleHoldSpaceToRecord}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        holdSpaceToRecord ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                          holdSpaceToRecord ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-2 dark:border-slate-700/70">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Voice Lines
                    </span>
                    <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-900">
                      <button
                        type="button"
                        onClick={() => handleSetVoiceVisualizerStyle('wave')}
                        aria-pressed={voiceVisualizerStyle === 'wave'}
                        className={`min-h-[38px] rounded-md px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          voiceVisualizerStyle === 'wave'
                            ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Wave
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetVoiceVisualizerStyle('lines')}
                        aria-pressed={voiceVisualizerStyle === 'lines'}
                        className={`min-h-[38px] rounded-md px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          voiceVisualizerStyle === 'lines'
                            ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-slate-100'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Lines
                      </button>
                    </div>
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

      <ProfileSettingsModal
        isOpen={isProfileModalOpen}
        perfMode={perfMode}
        profile={profile}
        onClose={() => setIsProfileModalOpen(false)}
        onSaveProfile={onUpdateProfile}
      />

      {/* Call Overlay & Incoming Call Banner */}
      {callSession && (
        <CallOverlay
          session={callSession}
          peerAvatar={threads[callSession.peerCode]?.avatar}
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
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-amber-700 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-900/60"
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
              <UserAvatar
                name={activeIncomingRequest.fromName}
                avatar={activeIncomingRequest.fromAvatar}
                size="sm"
              />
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

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onRespondToConnection(activeIncomingRequest.fromCode, false)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:min-h-[36px] whitespace-nowrap shrink-0"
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
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 sm:min-h-[36px] whitespace-nowrap shrink-0"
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
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white sm:min-h-[34px] whitespace-nowrap shrink-0"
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
                    className="mt-3 inline-flex min-h-[40px] items-center rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-[34px] whitespace-nowrap"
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
                    className="mt-4 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 sm:min-h-[40px] whitespace-nowrap"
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
                  scheduledCount={scheduledCountByCode[thread.code] ?? 0}
                  onSelect={handleSelectThread}
                />
              ))
            )}
          </div>
        </aside>

        {/* Main Viewport: Connect Screen or Active Chat */}
        <main
          onDragOver={handleChatDragOver}
          onDragLeave={handleChatDragLeave}
          onDrop={handleChatDrop}
          className={`${
            !activeThread && mobileShowChats ? 'hidden md:flex' : 'flex'
          } relative min-w-0 flex-1 flex-col bg-slate-50 dark:bg-slate-950`}
        >
          {!activeThread ? (
            <div className="flex flex-1 items-center justify-center overflow-y-auto p-6">
              <div className="w-full max-w-xl space-y-6">
                {sortedThreads.length > 0 && (
                  <div className="flex items-center justify-between md:hidden">
                    <button
                      type="button"
                      onClick={() => setMobileShowChats(true)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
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
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-[42px] whitespace-nowrap shrink-0"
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
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-[42px] whitespace-nowrap shrink-0"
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
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-3 dark:border-slate-800 dark:bg-slate-900 sm:gap-3 sm:px-6 sm:py-3.5">
                <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileShowChats(true);
                      onSelectChat(null);
                    }}
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 md:hidden"
                    aria-label="Back to chats"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>

                  <UserAvatar
                    name={
                      activeThread.name !== activeThread.code
                        ? activeThread.name
                        : `Peer ${activeThread.code}`
                    }
                    avatar={activeThread.avatar}
                    size="md"
                    presence={activePresence}
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {activeThread.name !== activeThread.code
                          ? activeThread.name
                          : `Peer ${activeThread.code}`}
                      </h2>
                      <span className="hidden shrink-0 font-mono text-xs text-slate-400 dark:text-slate-500 sm:inline tabular-nums">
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
                      onClick={handleToggleChatSearch}
                      aria-label={isChatSearchOpen ? 'Close message search' : 'Search messages in chat'}
                      aria-pressed={isChatSearchOpen}
                      title="Search messages in chat (Ctrl/Cmd+F)"
                      className={`inline-flex h-11 w-11 items-center justify-center gap-1.5 rounded-xl border text-xs font-medium transition-colors sm:h-9 sm:w-auto sm:px-3 md:w-9 md:px-0 lg:w-auto lg:px-3 whitespace-nowrap ${
                        isChatSearchOpen
                          ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      <Search className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                      <span className="hidden sm:inline md:hidden lg:inline">Search</span>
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
                      className="inline-flex h-11 w-11 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:h-9 sm:w-auto sm:px-3 md:w-9 md:px-0 lg:w-auto lg:px-3 whitespace-nowrap"
                    >
                      <Phone className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span className="hidden sm:inline md:hidden lg:inline">Voice</span>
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
                      className="inline-flex h-11 w-11 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:h-9 sm:w-auto sm:px-3 md:w-9 md:px-0 lg:w-auto lg:px-3 whitespace-nowrap"
                    >
                      <Video className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-blue-600 dark:text-blue-400" />
                      <span className="hidden sm:inline md:hidden lg:inline">Video</span>
                    </button>
                  </div>
                )}
              </div>

              {/* In-Chat Search Bar */}
              {canMessageActiveThread && isChatSearchOpen && (
                <div
                  role="search"
                  aria-label="Search messages in this chat"
                  className="shrink-0 border-b border-slate-200 bg-slate-50/90 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/95 sm:px-6"
                >
                  <div className="mx-auto flex max-w-3xl items-center gap-2">
                    <div className="relative min-w-0 flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                      <input
                        ref={chatSearchInputRef}
                        type="search"
                        value={chatSearchQuery}
                        onChange={(e) => setChatSearchQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            handleCloseChatSearch();
                          } else if (e.key === 'Enter') {
                            e.preventDefault();
                            handleStepSearchMatch(e.shiftKey ? -1 : 1);
                          }
                        }}
                        placeholder="Search messages in this chat..."
                        aria-label="Search messages in this chat"
                        className="h-9 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                      />
                    </div>

                    {chatSearchQuery.trim().length > 0 && (
                      <span className="shrink-0 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                        {matchedMessageIds.length > 0
                          ? `${safeSearchMatchIdx + 1} / ${matchedMessageIds.length}`
                          : '0 matches'}
                      </span>
                    )}

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={matchedMessageIds.length === 0}
                        onClick={() => handleStepSearchMatch(-1)}
                        aria-label="Previous match"
                        title="Previous match (Shift+Enter)"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 sm:h-8 sm:w-8"
                      >
                        <ChevronUp className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={matchedMessageIds.length === 0}
                        onClick={() => handleStepSearchMatch(1)}
                        aria-label="Next match"
                        title="Next match (Enter)"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 sm:h-8 sm:w-8"
                      >
                        <ChevronDown className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={handleCloseChatSearch}
                        aria-label="Close message search"
                        title="Close search (Esc)"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 sm:h-8 sm:w-8"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Pinned Messages Banner */}
              {canMessageActiveThread && currentPinnedMessage && (
                <div className="shrink-0 border-b border-amber-200/80 bg-amber-50/70 px-3 py-2 dark:border-amber-900/50 dark:bg-amber-950/25 sm:px-6">
                  <div className="mx-auto max-w-3xl">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          handleJumpToMessage(currentPinnedMessage.id);
                          if (pinnedMessages.length > 1) {
                            setActivePinnedIdx((prev) => (prev + 1) % pinnedMessages.length);
                          }
                        }}
                        title="Jump to pinned message"
                        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-1 py-0.5 text-left transition-colors hover:bg-amber-100/60 dark:hover:bg-amber-900/25"
                      >
                        <Pin
                          className="h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-400"
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                            <span>
                              {pinnedMessages.length > 1 ? 'Pinned Messages' : 'Pinned Message'}
                            </span>
                            {pinnedMessages.length > 1 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  {Math.min(activePinnedIdx, pinnedMessages.length - 1) + 1} /{' '}
                                  {pinnedMessages.length}
                                </span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="truncate font-medium text-amber-700/90 dark:text-amber-400/90">
                              {currentPinnedMessage.senderCode === profile.code
                                ? 'You'
                                : currentPinnedMessage.senderName}
                            </span>
                          </div>
                          <p className="truncate text-xs text-slate-700 dark:text-slate-200">
                            {getMessagePreviewLabel(currentPinnedMessage)}
                          </p>
                        </div>
                      </button>

                      <div className="flex shrink-0 items-center gap-1">
                        {pinnedMessages.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setIsPinnedDrawerOpen((prev) => !prev)}
                            aria-expanded={isPinnedDrawerOpen}
                            className="inline-flex h-10 items-center gap-1 rounded-lg border border-amber-200 bg-white/90 px-2.5 text-[11px] font-medium text-amber-800 transition-colors hover:bg-amber-100/70 dark:border-amber-800/70 dark:bg-slate-900/80 dark:text-amber-300 dark:hover:bg-amber-900/40 sm:h-7 sm:px-2 whitespace-nowrap"
                          >
                            <span>{isPinnedDrawerOpen ? 'Hide' : `All (${pinnedMessages.length})`}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            onTogglePinMessage(activeThread.code, currentPinnedMessage.id)
                          }
                          aria-label="Unpin message"
                          title="Unpin message"
                          className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-amber-800/80 transition-colors hover:bg-amber-200/70 hover:text-amber-950 dark:text-amber-300 dark:hover:bg-amber-900/50 dark:hover:text-amber-100 sm:h-7 sm:w-7"
                        >
                          <PinOff className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                        </button>
                      </div>
                    </div>

                    {isPinnedDrawerOpen && pinnedMessages.length > 1 && (
                      <div className="mt-2 max-h-40 space-y-1 overflow-y-auto border-t border-amber-200/70 pt-2 dark:border-amber-900/50">
                        {pinnedMessages.map((pinnedMsg, idx) => (
                          <div
                            key={pinnedMsg.id}
                            className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 hover:bg-amber-100/70 dark:hover:bg-amber-900/30"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setActivePinnedIdx(idx);
                                handleJumpToMessage(pinnedMsg.id);
                              }}
                              className="min-w-0 flex-1 py-1 text-left"
                            >
                              <span className="block truncate text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                                {pinnedMsg.senderCode === profile.code
                                  ? 'You'
                                  : pinnedMsg.senderName}
                              </span>
                              <span className="block truncate text-xs text-slate-700 dark:text-slate-300">
                                {getMessagePreviewLabel(pinnedMsg)}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onTogglePinMessage(activeThread.code, pinnedMsg.id)}
                              aria-label="Unpin message"
                              title="Unpin message"
                              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-amber-800/70 hover:bg-amber-200/70 hover:text-amber-950 dark:text-amber-300 dark:hover:bg-amber-900/50 sm:h-7 sm:w-7"
                            >
                              <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Message Feed */}
              <div
                className={`flex-1 overflow-y-auto ${
                  compactMode ? 'px-3 py-3 sm:px-5 sm:py-3.5' : 'px-4 py-6 sm:px-6'
                }`}
              >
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
                        className="mt-4 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-[38px] whitespace-nowrap"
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
                      <div className={`flex flex-col ${compactMode ? 'space-y-1.5' : 'space-y-4'}`}>
                        {activeThread.messages.map((msg) => (
                          <MessageBubble
                            key={msg.id}
                            message={msg}
                            myCode={profile.code}
                            threadCode={activeThread.code}
                            perfMode={perfMode}
                            compactMode={compactMode}
                            contactStatuses={contactStatuses}
                            isPickerOpen={openReactionMessageId === msg.id}
                            isUrlCopied={copiedMediaMessageId === msg.id}
                            searchQuery={isChatSearchOpen ? chatSearchQuery : ''}
                            isSearchMatch={isChatSearchOpen && matchedMessageIdSet.has(msg.id)}
                            isActiveSearchMatch={
                              isChatSearchOpen && activeSearchMatchId === msg.id
                            }
                            isJumpHighlighted={jumpHighlightedMessageId === msg.id}
                            onTogglePicker={handleToggleReactionPicker}
                            onClosePicker={handleCloseReactionPicker}
                            onOpenFullReactionPicker={handleOpenFullReactionPicker}
                            onToggleReaction={onToggleReaction}
                            onTogglePin={onTogglePinMessage}
                            onCopyMediaUrl={handleCopyMessageMediaUrl}
                            onPreviewImage={(url, title) => setPreviewImage({ url, title })}
                            onAddContact={handleAddContactFromMessage}
                            registerMessageRef={registerMessageRef}
                          />
                        ))}
                      </div>
                    )}

                    {/* Typing Indicator (always visible whether messages exist or not) */}
                    {activeThread.isTyping && (
                      <div
                        className={`${
                          compactMode ? 'mt-2' : 'mt-4'
                        } flex items-center gap-2 px-1 text-xs text-slate-500 dark:text-slate-400`}
                      >
                        <span
                          className={`inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 ${
                            compactMode ? 'px-2.5 py-1.5' : 'px-3 py-2'
                          }`}
                        >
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

              {/* Drag-and-Drop Overlay for Images, Videos & Files */}
              {isDragOverChat && canMessageActiveThread && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-4 z-40 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-blue-500 bg-blue-50/90 text-center dark:bg-slate-900/90"
                >
                  <FileUp className="h-9 w-9 text-blue-600 dark:text-blue-400" />
                  <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Drop images, videos, or files to send
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Up to 20 MB per file
                  </p>
                </div>
              )}

              {/* Image Lightbox Modal */}
              {previewImage && (
                <div
                  className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4"
                  role="dialog"
                  aria-modal="true"
                  aria-label={previewImage.title}
                  onMouseDown={(ev) => {
                    if (ev.target === ev.currentTarget) {
                      setPreviewImage(null);
                    }
                  }}
                >
                  <div className="relative flex max-h-[90dvh] max-w-4xl flex-col items-center gap-3">
                    <div className="flex w-full items-center justify-between gap-4 text-white">
                      <span className="truncate text-sm font-medium">{previewImage.title}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        {previewImage.url.startsWith('/api/uploads/') && (
                          <a
                            href={`${previewImage.url}&download=1`}
                            download={previewImage.title}
                            className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-white/15 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-white/25 sm:h-9 sm:px-3 whitespace-nowrap"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Download</span>
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => setPreviewImage(null)}
                          aria-label="Close image preview"
                          className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-white/15 text-white transition-colors hover:bg-white/25 sm:h-9 sm:w-9"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                    <img
                      src={previewImage.url}
                      alt={previewImage.title}
                      className="max-h-[80dvh] max-w-full rounded-2xl object-contain shadow-2xl"
                    />
                  </div>
                </div>
              )}

              {/* Schedule Message Modal */}
              {activeThread && (
                <ScheduleMessageModal
                  isOpen={isScheduleModalOpen}
                  perfMode={perfMode}
                  recipientCode={activeThread.code}
                  recipientName={activeThread.name}
                  recipientAvatar={activeThread.avatar}
                  initialText={draft}
                  editingItem={editingScheduledItem}
                  onClose={() => {
                    setIsScheduleModalOpen(false);
                    setEditingScheduledItem(null);
                  }}
                  onConfirmSchedule={handleConfirmScheduleModal}
                />
              )}

              {/* Scheduled Messages Queue Bar & Drawer */}
              {canMessageActiveThread && activeThreadScheduled.length > 0 && (
                <div
                  role="region"
                  aria-label="Scheduled messages"
                  className="shrink-0 border-t border-slate-200 bg-slate-50/90 px-4 py-2 dark:border-slate-800 dark:bg-slate-900/95 sm:px-6"
                >
                  <div className="mx-auto max-w-3xl">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setIsScheduledDrawerOpen((prev) => !prev)}
                        aria-expanded={isScheduledDrawerOpen}
                        className="flex min-w-0 flex-1 items-center gap-2 rounded-lg py-0.5 text-left transition-colors hover:text-slate-950 dark:hover:text-white"
                      >
                        <Clock className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
                            <span className="font-semibold text-slate-800 dark:text-slate-100 tabular-nums">
                              {activeThreadScheduled.length === 1
                                ? '1 Scheduled Message'
                                : `${activeThreadScheduled.length} Scheduled Messages`}
                            </span>
                            <span aria-hidden="true" className="text-slate-400 dark:text-slate-500">
                              ·
                            </span>
                            <span className="font-mono text-[11px] font-medium text-blue-600 dark:text-blue-400 tabular-nums">
                              {formatScheduledDateTime(activeThreadScheduled[0].scheduledAt)} (
                              {formatScheduledCountdown(
                                activeThreadScheduled[0].scheduledAt,
                                scheduleClockTick
                              )}
                              )
                            </span>
                          </div>
                          {!isScheduledDrawerOpen && (
                            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {activeThreadScheduled[0].text}
                            </p>
                          )}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsScheduledDrawerOpen((prev) => !prev)}
                        aria-expanded={isScheduledDrawerOpen}
                        className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-[32px] sm:px-2.5 whitespace-nowrap"
                      >
                        <span>{isScheduledDrawerOpen ? 'Hide' : 'Manage'}</span>
                        {isScheduledDrawerOpen ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronUp className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>

                    {isScheduledDrawerOpen && (
                      <div className="mt-2 max-h-52 divide-y divide-slate-200/80 overflow-y-auto border-t border-slate-200 pt-1 dark:divide-slate-800 dark:border-slate-800">
                        {activeThreadScheduled.map((item) => (
                          <div
                            key={item.id}
                            className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="break-words text-xs font-medium text-slate-800 dark:text-slate-100">
                                {item.text}
                              </p>
                              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                                <span className="font-mono text-blue-600 dark:text-blue-400 tabular-nums">
                                  {formatScheduledDateTime(item.scheduledAt)}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  {formatScheduledCountdown(item.scheduledAt, scheduleClockTick)}
                                </span>
                              </p>
                            </div>

                            <div className="flex flex-wrap shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => onSendScheduledNow(item.id)}
                                className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-[34px] sm:px-2.5 whitespace-nowrap"
                              >
                                <Send className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                                <span>Send Now</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenScheduleModal(item)}
                                aria-label="Edit scheduled message"
                                className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-[34px] sm:px-2.5 whitespace-nowrap"
                              >
                                <Pencil className="h-3 w-3" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => onCancelScheduledMessage(item.id)}
                                aria-label="Cancel scheduled message"
                                className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-red-200 bg-red-50/70 px-3 text-[11px] font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70 sm:min-h-[34px] sm:px-2.5 whitespace-nowrap"
                              >
                                <Trash2 className="h-3 w-3" />
                                <span>Cancel</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Streamlined Enter-to-Send Composer + Unified Attach Menu + Voice Recording */}
              <div className="shrink-0 border-t border-slate-200 bg-white px-3 py-3 dark:border-slate-800 dark:bg-slate-900 sm:px-6 sm:py-3.5">
                <input
                  ref={mediaFileInputRef}
                  type="file"
                  accept="image/*,video/*"
                  multiple
                  onChange={handleAttachmentFileInputChange}
                  className="sr-only"
                  aria-label="Send images or videos"
                />
                <input
                  ref={anyFileInputRef}
                  type="file"
                  multiple
                  onChange={handleAttachmentFileInputChange}
                  className="sr-only"
                  aria-label="Send any file"
                />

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

                {scheduleNotice && (
                  <div
                    role="alert"
                    className="mx-auto mb-2.5 flex max-w-3xl items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300"
                  >
                    <span>{scheduleNotice}</span>
                    <button
                      type="button"
                      onClick={onDismissScheduleNotice}
                      className="rounded p-0.5 hover:bg-amber-100 dark:hover:bg-amber-900/50"
                      aria-label="Dismiss schedule notice"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {attachmentError && (
                  <div className="mx-auto mb-2.5 flex max-w-3xl items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
                    <span>{attachmentError}</span>
                    <button
                      type="button"
                      onClick={() => setAttachmentError(null)}
                      className="rounded p-0.5 hover:bg-red-100 dark:hover:bg-red-900/50"
                      aria-label="Dismiss attachment error"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {isUploadingAttachment && (
                  <div
                    role="status"
                    className="mx-auto mb-2.5 flex max-w-3xl items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${isFeather ? '' : 'animate-spin'}`} />
                    <span>Uploading attachment...</span>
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
                  <div className="mx-auto flex max-w-3xl flex-col gap-2.5 rounded-xl border border-red-200 bg-red-50/75 px-3.5 py-2.5 dark:border-red-900/70 dark:bg-red-950/35 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-4">
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full bg-red-600 ${
                          isFeather ? '' : 'animate-pulse'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="shrink-0 font-mono text-xs font-semibold text-red-700 dark:text-red-300 tabular-nums">
                        {Math.floor(recordingSeconds / 60)}:
                        {(recordingSeconds % 60).toString().padStart(2, '0')}
                      </span>

                      <VoiceWaveformVisualizer
                        levels={voiceLevels}
                        styleType={voiceVisualizerStyle}
                        perfMode={perfMode}
                        onToggleStyle={handleToggleVoiceVisualizerStyle}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                      {recordingTrigger === 'spacebar' && (
                        <span className="hidden text-xs font-medium text-red-800 dark:text-red-200 md:inline whitespace-nowrap">
                          Release Space to send
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={cancelVoiceRecording}
                        className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:h-9 sm:px-3 whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>{recordingTrigger === 'spacebar' ? 'Cancel (Esc)' : 'Cancel'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={stopAndSendVoiceRecording}
                        className="inline-flex h-11 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-700 sm:h-9 whitespace-nowrap"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Send Voice</span>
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

                    {/* Unified + Attach Menu Popover */}
                    {isAttachMenuOpen && canMessageActiveThread && (
                      <div
                        data-attach-menu
                        role="menu"
                        aria-label="Send attachment or media"
                        className="absolute bottom-full left-0 z-40 mb-3 w-60 max-w-full rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setIsAttachMenuOpen(false);
                            mediaFileInputRef.current?.click();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Image className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                          <div className="min-w-0">
                            <span className="block font-semibold">Photo or Video</span>
                            <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                              JPG, PNG, GIF, MP4, WebM
                            </span>
                          </div>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setIsAttachMenuOpen(false);
                            anyFileInputRef.current?.click();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <FileUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <div className="min-w-0">
                            <span className="block font-semibold">File / Document</span>
                            <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                              PDF, ZIP, TXT, Docs (up to 20 MB)
                            </span>
                          </div>
                        </button>

                        <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setIsAttachMenuOpen(false);
                            setIsGifPickerOpen(true);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <ImagePlus className="h-4 w-4 text-purple-600 dark:text-purple-400 shrink-0" />
                          <span className="font-semibold">GIF &amp; Memes</span>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setIsAttachMenuOpen(false);
                            setIsShareContactOpen(true);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <UserPlus className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span className="font-semibold">Share Friend Code</span>
                        </button>
                      </div>
                    )}

                    {/* Share Friend Code Popover */}
                    {isShareContactOpen && canMessageActiveThread && (
                      <div
                        data-share-contact-popover
                        role="dialog"
                        aria-label="Share a Friend Code"
                        className="absolute bottom-full left-0 z-40 mb-3 max-h-[70dvh] w-80 max-w-full overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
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
                            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200 sm:h-7 sm:w-7 shrink-0"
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
                                  className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-left text-xs transition-colors hover:bg-blue-50 hover:border-blue-300 dark:border-slate-800 dark:bg-slate-950/70 dark:hover:bg-blue-950/40 sm:min-h-[38px]"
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
                              className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors sm:min-h-[28px] sm:px-2 whitespace-nowrap shrink-0 ${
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
                            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-700 sm:min-h-[40px] whitespace-nowrap"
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
                      className="flex flex-col gap-2 sm:flex-row sm:items-end md:flex-col md:items-stretch lg:flex-row lg:items-end"
                    >
                      <textarea
                        ref={draftInputRef}
                        rows={1}
                        value={draft}
                        disabled={!canMessageActiveThread}
                        onChange={(e) => handleDraftChange(e.target.value)}
                        onKeyDown={handleComposerKeyDown}
                        onPaste={handleComposerPaste}
                        placeholder={
                          canMessageActiveThread
                            ? 'Type a message, paste an image, or drop a file...'
                            : 'Waiting for connection acceptance...'
                        }
                        className="w-full min-w-0 max-h-36 min-h-[44px] resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900 sm:flex-1 sm:px-4 md:flex-none lg:flex-1"
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end md:justify-between lg:justify-end shrink-0">
                        <div className="flex items-center gap-1.5 sm:gap-2">
                          <div className="shrink-0" data-attach-menu>
                            <button
                              type="button"
                              disabled={!canMessageActiveThread || isUploadingAttachment}
                              onClick={() => {
                                setIsAttachMenuOpen((prev) => !prev);
                                setIsEmojiPickerOpen(false);
                                setIsGifPickerOpen(false);
                                setIsShareContactOpen(false);
                              }}
                              aria-label="Send image, video, file, GIF, or contact"
                              aria-expanded={isAttachMenuOpen}
                              aria-haspopup="menu"
                              title="Send photo, video, file, GIF, or Friend Code"
                              className={`inline-flex h-[44px] w-[44px] items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 lg:w-auto lg:px-3 whitespace-nowrap ${
                                isAttachMenuOpen
                                  ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                              }`}
                            >
                              <Plus className="h-4 w-4" />
                              <span className="hidden lg:inline">Attach</span>
                            </button>
                          </div>

                          <div className="shrink-0" data-emoji-picker>
                            <button
                              type="button"
                              disabled={!canMessageActiveThread}
                              onClick={() => {
                                setIsEmojiPickerOpen((prev) => !prev);
                                setIsAttachMenuOpen(false);
                                setIsGifPickerOpen(false);
                                setIsShareContactOpen(false);
                              }}
                              aria-label="Open Emoji library"
                              aria-expanded={isEmojiPickerOpen}
                              aria-haspopup="dialog"
                              title="Insert an emoji"
                              className={`inline-flex h-[44px] w-[44px] items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 lg:w-auto lg:px-3 whitespace-nowrap ${
                                isEmojiPickerOpen
                                  ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                              }`}
                            >
                              <Smile className="h-4 w-4" />
                              <span className="hidden lg:inline">Emoji</span>
                            </button>
                          </div>

                          <button
                            type="button"
                            disabled={!canMessageActiveThread}
                            onClick={() => void startVoiceRecording()}
                            aria-label="Record voice message"
                            title="Record voice message"
                            className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 shrink-0"
                          >
                            <Mic className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={!canMessageActiveThread}
                            onClick={() => handleOpenScheduleModal(null)}
                            aria-label="Schedule message"
                            title="Schedule message for later"
                            className="inline-flex h-[44px] w-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 lg:w-auto lg:px-3 whitespace-nowrap shrink-0"
                          >
                            <Clock className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                            <span className="hidden lg:inline">Schedule</span>
                          </button>

                          <button
                            type="submit"
                            disabled={!canMessageActiveThread || !draft.trim()}
                            aria-label="Send message"
                            className="inline-flex h-[44px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-3.5 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 sm:px-5 whitespace-nowrap shrink-0"
                          >
                            <Send className="h-4 w-4" />
                            <span>Send</span>
                          </button>
                        </div>
                      </div>
                    </form>

                    {canMessageActiveThread && (
                      <div className="mt-2 hidden items-center justify-between gap-4 text-[11px] text-slate-500 dark:text-slate-400 sm:flex">
                        <div className="flex min-w-0 items-center gap-2">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={holdSpaceToRecord}
                            onClick={handleToggleHoldSpaceToRecord}
                            className="inline-flex items-center gap-2 rounded-md py-0.5 font-medium text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100 whitespace-nowrap"
                          >
                            <span
                              className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                                holdSpaceToRecord
                                  ? 'bg-blue-600'
                                  : 'bg-slate-300 dark:bg-slate-700'
                              }`}
                            >
                              <span
                                className={`inline-block h-3 w-3 transform rounded-full bg-white shadow transition-transform ${
                                  holdSpaceToRecord ? 'translate-x-3.5' : 'translate-x-0.5'
                                }`}
                              />
                            </span>
                            <span>
                              Hold Spacebar to record: {holdSpaceToRecord ? 'On' : 'Off'}
                            </span>
                          </button>
                          {holdSpaceToRecord && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">
                                Works outside text boxes (Esc blurs input)
                              </span>
                            </>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="inline-flex items-center gap-1 whitespace-nowrap">
                            <AudioLines className="h-3.5 w-3.5" />
                            <span>Voice lines</span>
                          </span>
                          <div
                            role="group"
                            aria-label="Voice visualizer line style"
                            className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800"
                          >
                            <button
                              type="button"
                              onClick={() => handleSetVoiceVisualizerStyle('wave')}
                              aria-pressed={voiceVisualizerStyle === 'wave'}
                              className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                                voiceVisualizerStyle === 'wave'
                                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                              }`}
                            >
                              Wave
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSetVoiceVisualizerStyle('lines')}
                              aria-pressed={voiceVisualizerStyle === 'lines'}
                              className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                                voiceVisualizerStyle === 'lines'
                                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                              }`}
                            >
                              Lines
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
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
