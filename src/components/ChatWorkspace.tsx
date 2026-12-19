import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Ban,
  BarChart3,
  Bold,
  Check,
  Gamepad2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Expand,
  ExternalLink,
  Eye,
  EyeOff,
  FileUp,
  FolderKanban,
  Forward,
  Grid3X3,
  History,
  Image,
  ImagePlus,
  Italic,
  KeyRound,
  Layers,
  ListFilter,
  Lock,
  LogOut,
  Menu,
  MessageSquarePlus,
  Mic,
  Moon,
  Navigation,
  Pencil,
  Phone,
  Pin,
  PinOff,
  Plus,
  QrCode,
  RefreshCw,
  Reply,
  Search,
  Send,
  Settings2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Shrink,
  SlidersHorizontal,
  Smile,
  SmilePlus,
  Sparkles,
  Sun,
  Trash2,
  Type,
  UserCheck,
  UserPlus,
  Users,
  Video,
  Captions,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { useShoulderSurfDetector } from '../hooks/useShoulderSurfDetector';
import {
  closeIncomingCallPushNotification,
  ensureCallNotificationServiceWorker,
  getCallNotificationPermission,
  showIncomingCallPushNotification,
} from '../lib/callNotifications';
import {
  CHATLOC_PRIVACY_NOTICE,
  evaluateChatLocSample,
  fetchQuinnGoInsights,
  getOneShotCurrentPosition,
  type ChatLocMovementFilterState,
} from '../lib/chatLoc';
import {
  CATEGORY_COLOR_META,
  clearChatCategoryAssignmentsStorage,
  createCustomCategoryId,
  getAllChatCategories,
  getCategoriesForScope,
  persistChatCategoryPreferences,
  readChatCategoryPreferences,
  type CategoryColorId,
  type CategoryScope,
  type ChatCategory,
  type ChatCategoryPreferences,
} from '../lib/chatCategories';
import { computeSafetyFingerprint, encryptFileForUpload } from '../lib/e2ee';
import { renderTextWithAnimatedEmojis } from '../lib/emojiAnim';
import { downloadChatExport } from '../lib/exportChat';
import {
  copyTextToClipboard,
  isValidFriendCode,
  normalizeFriendCode,
} from '../lib/friendCode';
import {
  dateInputValueToTimestamp,
  formatHistoryPolicyLabel,
  timestampToDateInputValue,
} from '../lib/groupInvite';
import {
  compressImageForChat,
  formatReadableBytes,
  inferImageMimeType,
} from '../lib/imageCompression';
import {
  getRingtoneById,
  startCallRingLoop,
  stopRingtonePreview,
  unlockRingtoneAudio,
} from '../lib/ringtones';
import type {
  AuthenticatedAccount,
  AutoMessageConfig,
  CallReaction,
  CallSession,
  CallType,
  ChatLocationData,
  ChatLocationPoint,
  ChatMessage,
  ChatThread,
  ConnectionState,
  EmojiItem,
  GroupHistoryPolicy,
  GroupHistoryShareMode,
  GroupInviteRecord,
  IncomingConnectionRequest,
  MediaItem,
  MessageFontStyle,
  PollData,
  PresenceStatus,
  QuinnAutomationSettings,
  QuinnGoInsight,
  QuotedMessageRef,
  ScheduledMessageRecord,
  ThreadConnectionStatus,
  UploadedAttachment,
  UserProfile,
} from '../types/chat';
import { AccountPasswordModal } from './AccountPasswordModal';
import { BackgroundDoodles } from './BackgroundDoodles';
import { CallOverlay } from './CallOverlay';
import { CreateGroupModal } from './CreateGroupModal';
import { CreatePollModal } from './CreatePollModal';
import { EmojiPicker } from './EmojiPicker';
import { GifMemePicker } from './GifMemePicker';
import { GroupInviteModal } from './GroupInviteModal';
import { ManageCategoriesModal } from './ManageCategoriesModal';
import { getQuotedSnippet, MessageBubble } from './MessageBubble';
import { MoodBubble } from './MoodBubble';
import { NumericKeypad } from './NumericKeypad';
import { ProfileSettingsModal } from './ProfileSettingsModal';
import {
  QuickMessagePanel,
  persistQuickMessagesByChat,
  readQuickMessagesByChat,
  resolveQuickMessagesForChat,
  type QuickMessagesViewMode,
} from './QuickMessagePanel';
import {
  formatScheduledCountdown,
  formatScheduledDateTime,
  ScheduleMessageModal,
} from './ScheduleMessageModal';
import {
  AppSettingsModal,
  ChatSettingsPopover,
  persistAppPreference,
  persistAppPreferences,
  persistPerChatOverrides,
  readInitialAppPreferences,
  readPerChatOverrides,
  resolveEffectiveChatSettings,
  type AppPreferences,
  type ChatPreferencesOverride,
} from './SettingsPanels';
import type { ScreenShareControls } from '../hooks/useCallManager';
import { ThreadSidebarItem } from './ThreadSidebarItem';
import { UserAvatar } from './UserAvatar';
import { VoiceWaveformVisualizer } from './VoiceWaveformVisualizer';

const LazyChatLocMapModal = lazy(() => import('./ChatLocMapModal'));
const LazyGameLibrary = lazy(() =>
  import('./games/GameLibrary').then((module) => ({ default: module.GameLibrary }))
);

const NON_TEXT_INPUT_TYPES = new Set(['button', 'submit', 'reset', 'checkbox', 'radio', 'range']);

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

function formatTypingStatusLabel(thread: ChatThread): string {
  const names = Object.values(thread.typingPeers ?? {})
    .map((name) => name.trim())
    .filter(Boolean);
  if (!thread.isGroup) {
    const fallback = thread.name !== thread.code ? thread.name : thread.code;
    return `${names[0] || fallback} is typing...`;
  }
  if (names.length === 0) return 'Someone is typing...';
  if (names.length === 1) return `${names[0]} is typing...`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing...`;
  return `${names[0]}, ${names[1]} +${names.length - 2} typing...`;
}

type ChatSearchMode = 'filter' | 'highlight';
type ChatSearchTypeFilter = 'all' | 'text' | 'media' | 'files' | 'voice' | 'polls';

const CHAT_SEARCH_TYPE_OPTIONS: ReadonlyArray<{ id: ChatSearchTypeFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'text', label: 'Text' },
  { id: 'media', label: 'Media' },
  { id: 'files', label: 'Files' },
  { id: 'voice', label: 'Voice' },
  { id: 'polls', label: 'Polls' },
];

interface ChatWorkspaceProps {
  profile: UserProfile;
  isDark: boolean;
  compactMode: boolean;
  isFullscreen: boolean;
  callExpandSignal: number;
  connectionState: ConnectionState;
  connectionDetail?: string;
  isInternetConnected?: boolean;
  isPageVisible?: boolean;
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
  screenShare: ScreenShareControls;
  onSendCallReaction: (emoji: string) => void;
  onToggleFullscreen: () => void;
  onToggleDark: () => void;
  onToggleCompactMode: () => void;
  onUpdateAutoMessage: (config: AutoMessageConfig) => void;
  onUpdateProfile: (updates: { name: string; avatar?: string; mood?: string }) => Promise<void> | void;
  onSelectChat: (code: string | null) => void;
  onStartChatWithCode: (targetCode: string, targetName?: string) => void;
  onRespondToConnection: (fromCode: string, accepted: boolean) => void;
  onSendMessage: (
    targetCode: string,
    text: string,
    options?: { replyTo?: QuotedMessageRef; fontStyle?: MessageFontStyle }
  ) => void;
  onSendVoiceMessage: (
    targetCode: string,
    audioDataUrl: string,
    durationSec: number,
    options?: { replyTo?: QuotedMessageRef }
  ) => void;
  onSendMediaMessage: (
    targetCode: string,
    item: MediaItem,
    options?: { replyTo?: QuotedMessageRef }
  ) => void;
  onSendAttachmentMessage: (
    targetCode: string,
    attachment: UploadedAttachment,
    caption?: string,
    options?: { replyTo?: QuotedMessageRef; fontStyle?: MessageFontStyle }
  ) => void;
  onSendContactMessage: (
    targetCode: string,
    sharedCode: string,
    sharedName?: string,
    options?: { replyTo?: QuotedMessageRef }
  ) => void;
  onStartChatLoc?: (targetCode: string, initialLocation: ChatLocationData) => string | null;
  onUpdateChatLoc?: (
    targetCode: string,
    messageId: string,
    nextLocation: ChatLocationData
  ) => void;
  onSaveChatLocQuinnGo?: (
    targetCode: string,
    messageId: string,
    quinnGo: QuinnGoInsight
  ) => void;
  onSendPollMessage: (groupId: string, poll: PollData) => Promise<void> | void;
  onVoteGroupPoll: (groupId: string, messageId: string, optionId: string) => void;
  onCloseGroupPoll: (groupId: string, messageId: string, closed: boolean) => void;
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
  onEditMessage: (targetCode: string, messageId: string, newText: string) => void;
  onRetryMessage?: (targetCode: string, messageId: string) => void;
  onDeleteMessageForMe: (targetCode: string, messageId: string) => void;
  onDeleteMessageForEveryone: (targetCode: string, messageId: string) => void;
  onToggleMessageCopy: (targetCode: string, messageId: string) => void;
  onForwardMessage: (targetCodes: string[], message: ChatMessage) => void;
  onTypingChange: (targetCode: string, isTyping: boolean) => void;
  onCreateGroup: (payload: {
    name: string;
    memberCodes: string[];
    memberNames: Record<string, string>;
    historyPolicy?: GroupHistoryPolicy;
    categoryId?: string;
  }) => Promise<string | void>;
  onAddGroupMembers: (
    groupId: string,
    payload: {
      memberCodes: string[];
      memberNames?: Record<string, string>;
      historyPolicy?: GroupHistoryPolicy;
    }
  ) => Promise<void>;
  onUpdateGroupHistoryPolicy: (
    groupId: string,
    historyPolicy: GroupHistoryPolicy,
    applyToExistingMembers?: boolean
  ) => Promise<void>;
  onFetchGroupInvite: (groupId: string) => Promise<GroupInviteRecord | null>;
  onCreateGroupInvite: (
    groupId: string,
    options?: {
      expiresInHours?: number;
      regenerate?: boolean;
      historyPolicy?: GroupHistoryPolicy;
    }
  ) => Promise<GroupInviteRecord>;
  onRevokeGroupInvite: (groupId: string) => Promise<void>;
  onJoinGroupByInvite: (token: string) => Promise<void>;
  onOpenGroupInvite?: (token: string) => void;
  onLeaveSession: () => void;
  onWipeAllChats: () => void;
  accountCode: string | null;
  authToken: string | null;
  onAccountAuthenticated: (account: AuthenticatedAccount, token: string) => void;
  onAccountUpdated: (account: AuthenticatedAccount, newToken?: string) => void;
  onTokenRefreshed: (token: string) => void;
  blockedCodes: string[];
  onBlockNumber: (code: string) => void;
  onUnblockNumber: (code: string) => void;
  quinnSettings: QuinnAutomationSettings;
  onUpdateQuinnSetting: <K extends keyof QuinnAutomationSettings>(
    key: K,
    value: QuinnAutomationSettings[K]
  ) => void;
  onOpenQuinnControls: () => void;
  myPublicKey?: string | null;
  onRefreshPeerKey?: (code: string) => void;
}

export function ChatWorkspace({
  profile,
  isDark,
  compactMode,
  isFullscreen,
  callExpandSignal,
  connectionState,
  connectionDetail,
  isInternetConnected = true,
  isPageVisible = true,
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
  screenShare,
  onSendCallReaction,
  onToggleFullscreen,
  onToggleDark,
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
  onStartChatLoc,
  onUpdateChatLoc,
  onSaveChatLocQuinnGo,
  onSendPollMessage,
  onVoteGroupPoll,
  onCloseGroupPoll,
  onScheduleMessage,
  onUpdateScheduledMessage,
  onCancelScheduledMessage,
  onSendScheduledNow,
  onToggleReaction,
  onTogglePinMessage,
  onEditMessage,
  onRetryMessage,
  onDeleteMessageForMe,
  onDeleteMessageForEveryone,
  onToggleMessageCopy,
  onForwardMessage,
  onTypingChange,
  onCreateGroup,
  onAddGroupMembers,
  onUpdateGroupHistoryPolicy,
  onFetchGroupInvite,
  onCreateGroupInvite,
  onRevokeGroupInvite,
  onJoinGroupByInvite,
  onOpenGroupInvite,
  onLeaveSession,
  onWipeAllChats,
  accountCode,
  authToken,
  onAccountAuthenticated,
  onAccountUpdated,
  onTokenRefreshed,
  blockedCodes,
  onBlockNumber,
  onUnblockNumber,
  quinnSettings,
  onUpdateQuinnSetting,
  onOpenQuinnControls,
  myPublicKey,
  onRefreshPeerKey,
}: ChatWorkspaceProps) {
  const [friendCodeInput, setFriendCodeInput] = useState('');
  const [connectError, setConnectError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [replyingTo, setReplyingTo] = useState<QuotedMessageRef | null>(null);
  const [composerFontStyle, setComposerFontStyle] = useState<MessageFontStyle>('default');
  const [copiedMyCode, setCopiedMyCode] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isPreparingRecording, setIsPreparingRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordingTrigger, setRecordingTrigger] = useState<'button' | 'spacebar'>('button');
  const [appPrefs, setAppPrefs] = useState<AppPreferences>(readInitialAppPreferences);
  const [perChatOverrides, setPerChatOverrides] = useState<
    Record<string, ChatPreferencesOverride>
  >(readPerChatOverrides);
  const [quickMessagesByChat, setQuickMessagesByChat] = useState<Record<string, string[]>>(
    readQuickMessagesByChat
  );
  const [categoryPrefs, setCategoryPrefs] = useState<ChatCategoryPreferences>(() =>
    readChatCategoryPreferences(profile.code)
  );
  const [isManageCategoriesOpen, setIsManageCategoriesOpen] = useState(false);
  const [newChatCategoryId, setNewChatCategoryId] = useState('');
  const [profileMoodPeek, setProfileMoodPeek] = useState(0);
  const [peerMoodPeek, setPeerMoodPeek] = useState(0);
  const [isSpaceRecordConfirmOpen, setIsSpaceRecordConfirmOpen] = useState(false);

  const activeChatOverride = activeChatCode ? perChatOverrides[activeChatCode] : undefined;
  const { resolved: effectiveChatSettings, customCount: activeChatCustomCount } = useMemo(
    () => resolveEffectiveChatSettings(compactMode, appPrefs, activeChatOverride),
    [compactMode, appPrefs, activeChatOverride]
  );

  const effectiveCompactMode = effectiveChatSettings.compactMode;
  const holdSpaceToRecord = effectiveChatSettings.holdSpaceToRecord;
  const askBeforeSpaceRecord = effectiveChatSettings.askBeforeSpaceRecord;
  const voiceVisualizerStyle = effectiveChatSettings.voiceVisualizerStyle;
  const voiceLineDensity = effectiveChatSettings.voiceLineDensity;
  const liveVoiceCaptions = effectiveChatSettings.liveVoiceCaptions;
  const quickMessagesMode = effectiveChatSettings.quickMessagesMode;

  const { messages: activeChatQuickMessages, isCustomized: isActiveChatQuickCustomized } = useMemo(
    () => resolveQuickMessagesForChat(quickMessagesByChat, activeChatCode),
    [quickMessagesByChat, activeChatCode]
  );

  const [voiceLevels, setVoiceLevels] = useState<number[]>(() =>
    createIdleVoiceLevels(effectiveChatSettings.voiceLineDensity)
  );
  const voiceLineDensityRef = useRef(voiceLineDensity);
  voiceLineDensityRef.current = voiceLineDensity;
  const [micError, setMicError] = useState<string | null>(null);
  const [openReactionMessageId, setOpenReactionMessageId] = useState<string | null>(null);
  const [fullReactionTargetMessageId, setFullReactionTargetMessageId] = useState<string | null>(null);
  const [isAutoPopoverOpen, setIsAutoPopoverOpen] = useState(false);
  const [isAppSettingsOpen, setIsAppSettingsOpen] = useState(false);
  const [isGameLibraryOpen, setIsGameLibraryOpen] = useState(false);
  const [isChatSettingsOpen, setIsChatSettingsOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isAccountModalOpen, setIsAccountModalOpen] = useState(false);
  const [isCreateGroupOpen, setIsCreateGroupOpen] = useState(false);
  const [isCreatePollOpen, setIsCreatePollOpen] = useState(false);
  const [isGroupMembersOpen, setIsGroupMembersOpen] = useState(false);
  const [isGroupInviteOpen, setIsGroupInviteOpen] = useState(false);
  const [addMemberCodeInput, setAddMemberCodeInput] = useState('');
  const [addMemberError, setAddMemberError] = useState<string | null>(null);
  const [isAddingGroupMember, setIsAddingGroupMember] = useState(false);
  const [addMemberHistoryMode, setAddMemberHistoryMode] = useState<'group_default' | GroupHistoryShareMode>('group_default');
  const [addMemberHistoryDateStr, setAddMemberHistoryDateStr] = useState<string>(() =>
    timestampToDateInputValue()
  );
  const [policyMode, setPolicyMode] = useState<GroupHistoryShareMode>('none');
  const [policyDateStr, setPolicyDateStr] = useState<string>(() => timestampToDateInputValue());
  const [applyToExistingMembers, setApplyToExistingMembers] = useState(false);
  const [isSavingHistoryPolicy, setIsSavingHistoryPolicy] = useState(false);
  const [historyPolicyError, setHistoryPolicyError] = useState<string | null>(null);
  const [historyPolicySaved, setHistoryPolicySaved] = useState(false);
  const [isTopRibbonMenuOpen, setIsTopRibbonMenuOpen] = useState(false);
  const [isComposerMenuOpen, setIsComposerMenuOpen] = useState(false);
  const [isGifPickerOpen, setIsGifPickerOpen] = useState(false);
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
  const [isQuickMessagesOpen, setIsQuickMessagesOpen] = useState(false);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const [isDragOverChat, setIsDragOverChat] = useState(false);
  const [previewImage, setPreviewImage] = useState<{ url: string; title: string } | null>(null);
  const [copiedMediaMessageId, setCopiedMediaMessageId] = useState<string | null>(null);
  const [autoDraftText, setAutoDraftText] = useState(autoMessageConfig.text);
  const [quinnAutoScenario, setQuinnAutoScenario] = useState(
    autoMessageConfig.quinnContext ?? ''
  );
  const [quinnAutoTone, setQuinnAutoTone] = useState<
    NonNullable<AutoMessageConfig['quinnTone']>
  >(autoMessageConfig.quinnTone ?? 'friendly');
  const [quinnSmartReply, setQuinnSmartReply] = useState<boolean>(
    Boolean(autoMessageConfig.quinnSmartReply)
  );
  const [isGeneratingAutoMsg, setIsGeneratingAutoMsg] = useState(false);
  const [quinnAutoError, setQuinnAutoError] = useState<string | null>(null);
  const [isPrivacyCurtainOn, setIsPrivacyCurtainOn] = useState(false);
  const [isPanicConfirmOpen, setIsPanicConfirmOpen] = useState(false);
  const [panicWipeNotice, setPanicWipeNotice] = useState<string | null>(null);
  const [pendingGuardPermission, setPendingGuardPermission] = useState<
    | { scope: 'all' }
    | { scope: 'chat'; chatCode: string; chatName: string }
    | null
  >(null);
  const [quickCycleIndex, setQuickCycleIndex] = useState<number | null>(null);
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
  const [chatSearchMode, setChatSearchMode] = useState<ChatSearchMode>('filter');
  const [chatSearchTypeFilter, setChatSearchTypeFilter] = useState<ChatSearchTypeFilter>('all');
  const [activeSearchMatchIdx, setActiveSearchMatchIdx] = useState(0);
  const [activePinnedIdx, setActivePinnedIdx] = useState(0);
  const [isPinnedDrawerOpen, setIsPinnedDrawerOpen] = useState(false);
  const [jumpHighlightedMessageId, setJumpHighlightedMessageId] = useState<string | null>(null);
  const [isCallRingtoneMuted, setIsCallRingtoneMuted] = useState(false);
  const [isCallRingtoneBlocked, setIsCallRingtoneBlocked] = useState(false);
  const [ringtoneUnlockNonce, setRingtoneUnlockNonce] = useState(0);
  const [isScheduleModalOpen, setIsScheduleModalOpen] = useState(false);
  const [editingScheduledItem, setEditingScheduledItem] =
    useState<ScheduledMessageRecord | null>(null);
  const [isScheduledDrawerOpen, setIsScheduledDrawerOpen] = useState(false);
  const [scheduleClockTick, setScheduleClockTick] = useState(() => Date.now());
  const [isE2EEPopoverOpen, setIsE2EEPopoverOpen] = useState(false);
  const [safetyFingerprint, setSafetyFingerprint] = useState<string | null>(null);
  const [isRefreshingPeerKey, setIsRefreshingPeerKey] = useState(false);
  const [isChatLocOn, setIsChatLocOn] = useState(false);
  const [chatLocThreadCode, setChatLocThreadCode] = useState<string | null>(null);
  const [chatLocPrivacyNotice, setChatLocPrivacyNotice] = useState<string | null>(null);
  const [chatLocError, setChatLocError] = useState<string | null>(null);
  const [openLocationModalMsgId, setOpenLocationModalMsgId] = useState<string | null>(null);
  const [quinnGoLoadingMsgId, setQuinnGoLoadingMsgId] = useState<string | null>(null);
  const [quinnGoErrors, setQuinnGoErrors] = useState<Record<string, string>>({});
  const [messageContextMenu, setMessageContextMenu] = useState<{
    messageId: string;
    x: number;
    y: number;
  } | null>(null);
  const [contextMenuCoords, setContextMenuCoords] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [forwardingMessage, setForwardingMessage] = useState<ChatMessage | null>(null);
  const [forwardTargetCodes, setForwardTargetCodes] = useState<string[]>([]);
  const [forwardSearchQuery, setForwardSearchQuery] = useState('');

  const messageContextMenuRef = useRef<HTMLDivElement | null>(null);
  const mediaFileInputRef = useRef<HTMLInputElement | null>(null);
  const anyFileInputRef = useRef<HTMLInputElement | null>(null);
  const messagesContainerRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const knownMsgIdsRef = useRef<Set<string>>(new Set());
  const seenMsgThreadCodeRef = useRef<string | null>(activeChatCode);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const chatSearchInputRef = useRef<HTMLInputElement | null>(null);
  const headerChatSearchInputRef = useRef<HTMLInputElement | null>(null);
  const messageRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const jumpHighlightTimerRef = useRef<number | null>(null);
  const friendCodeInputRef = useRef<HTMLInputElement | null>(null);
  const draftInputRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingReplyRef = useRef<{ targetCode: string; quote: QuotedMessageRef } | null>(null);
  const replyingToRef = useRef<QuotedMessageRef | null>(replyingTo);
  replyingToRef.current = replyingTo;
  const prevActiveChatRef = useRef<string | null>(activeChatCode);
  const prevLastMsgIdRef = useRef<string | null>(null);
  const prevIsTypingRef = useRef<boolean>(false);
  const activeChatCodeRef = useRef<string | null>(activeChatCode);
  activeChatCodeRef.current = activeChatCode;
  const onTypingChangeRef = useRef(onTypingChange);
  onTypingChangeRef.current = onTypingChange;
  const recordingAttemptIdRef = useRef(0);
  const typingStopTimerRef = useRef<number | null>(null);
  const isTypingSentRef = useRef(false);
  const typingLastSentAtRef = useRef(0);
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
  const spaceHoldStartTimeRef = useRef(0);
  const spaceInEmptyComposerTimerRef = useRef<number | null>(null);
  const askBeforeSpaceRecordRef = useRef(askBeforeSpaceRecord);
  askBeforeSpaceRecordRef.current = askBeforeSpaceRecord;
  const isSpaceRecordConfirmOpenRef = useRef(isSpaceRecordConfirmOpen);
  isSpaceRecordConfirmOpenRef.current = isSpaceRecordConfirmOpen;
  const recordingTriggerRef = useRef<'button' | 'spacebar'>('button');
  const startVoiceRecordingRef = useRef<(opts?: { viaSpacebar?: boolean }) => Promise<void>>(
    async () => {}
  );
  const stopVoiceRecordingRef = useRef<() => void>(() => {});
  const cancelVoiceRecordingRef = useRef<() => void>(() => {});
  const mediaNoticeTimerRef = useRef<number | null>(null);
  const panicNoticeTimerRef = useRef<number | null>(null);
  const escapeSeqTimestampsRef = useRef<number[]>([]);
  const shiftTapTimestampsRef = useRef<number[]>([]);
  const shiftTapCandidateRef = useRef(false);
  const executePanicWipeRef = useRef<() => void>(() => {});
  const altTapCandidateRef = useRef(false);
  const quickCycleIndexRef = useRef<number | null>(null);
  quickCycleIndexRef.current = quickCycleIndex;
  const copiedMyCodeTimerRef = useRef<number | null>(null);
  const copiedMediaTimerRef = useRef<number | null>(null);
  const autoSavedTimerRef = useRef<number | null>(null);
  const retryConnectTimerRef = useRef<number | null>(null);
  const chatLocWatchIdRef = useRef<number | null>(null);
  const chatLocSessionRef = useRef<{
    targetCode: string;
    messageId: string | null;
    startedAt: number;
    lastBroadcastAt: number;
    lastLat: number | null;
    lastLng: number | null;
    trail: ChatLocationPoint[];
    latestLocation: ChatLocationData | null;
    filterState: ChatLocMovementFilterState | null;
  } | null>(null);
  const onStartChatLocRef = useRef(onStartChatLoc);
  onStartChatLocRef.current = onStartChatLoc;
  const onUpdateChatLocRef = useRef(onUpdateChatLoc);
  onUpdateChatLocRef.current = onUpdateChatLoc;

  useEffect(() => {
    setAutoDraftText(autoMessageConfig.text);
    setQuinnSmartReply(Boolean(autoMessageConfig.quinnSmartReply));
    if (autoMessageConfig.quinnTone) {
      setQuinnAutoTone(autoMessageConfig.quinnTone);
    }
    if (autoMessageConfig.quinnContext !== undefined) {
      setQuinnAutoScenario(autoMessageConfig.quinnContext);
    }
  }, [
    autoMessageConfig.text,
    autoMessageConfig.quinnSmartReply,
    autoMessageConfig.quinnTone,
    autoMessageConfig.quinnContext,
  ]);

  useEffect(() => {
    setAppPrefs((prev) => {
      if (
        prev.liveVoiceCaptions === quinnSettings.liveVoiceCaptions &&
        prev.autoMinimizeOnSwitch === quinnSettings.autoMinimizeCalls
      ) {
        return prev;
      }
      persistAppPreference('liveVoiceCaptions', quinnSettings.liveVoiceCaptions);
      persistAppPreference('autoMinimizeOnSwitch', quinnSettings.autoMinimizeCalls);
      return {
        ...prev,
        liveVoiceCaptions: quinnSettings.liveVoiceCaptions,
        autoMinimizeOnSwitch: quinnSettings.autoMinimizeCalls,
      };
    });
  }, [quinnSettings.liveVoiceCaptions, quinnSettings.autoMinimizeCalls]);

  useEffect(() => {
    if (!isRecordingRef.current) {
      setVoiceLevels(createIdleVoiceLevels(voiceLineDensity));
    }
  }, [voiceLineDensity]);

  useEffect(() => {
    if (
      !openReactionMessageId &&
      !fullReactionTargetMessageId &&
      !messageContextMenu &&
      !forwardingMessage &&
      !isAutoPopoverOpen &&
      !isTopRibbonMenuOpen &&
      !isChatSettingsOpen &&
      !isGroupMembersOpen &&
      !isComposerMenuOpen &&
      !isGifPickerOpen &&
      !isEmojiPickerOpen &&
      !isQuickMessagesOpen &&
      !isMobileMenuOpen &&
      !isShareContactOpen &&
      !isE2EEPopoverOpen &&
      !previewImage &&
      !isPanicConfirmOpen &&
      !pendingGuardPermission
    ) {
      return;
    }
    const handlePointerDown = (ev: PointerEvent) => {
      const target = ev.target instanceof Element ? ev.target : null;
      if (messageContextMenu && !target?.closest('[data-message-context-menu]')) {
        setMessageContextMenu(null);
      }
      if (openReactionMessageId && !target?.closest('[data-reaction-picker]')) {
        setOpenReactionMessageId(null);
      }
      if (fullReactionTargetMessageId && !target?.closest('[data-emoji-picker]')) {
        setFullReactionTargetMessageId(null);
      }
      if (isAutoPopoverOpen && !target?.closest('[data-auto-message-popover]')) {
        setIsAutoPopoverOpen(false);
      }
      if (isTopRibbonMenuOpen && !target?.closest('[data-top-ribbon-menu]')) {
        setIsTopRibbonMenuOpen(false);
      }
      if (isChatSettingsOpen && !target?.closest('[data-chat-settings-popover]')) {
        setIsChatSettingsOpen(false);
      }
      if (isGroupMembersOpen && !target?.closest('[data-group-members-popover]')) {
        setIsGroupMembersOpen(false);
      }
      if (isComposerMenuOpen && !target?.closest('[data-composer-menu]')) {
        setIsComposerMenuOpen(false);
      }
      if (isGifPickerOpen && !target?.closest('[data-gif-picker]')) {
        setIsGifPickerOpen(false);
      }
      if (isEmojiPickerOpen && !target?.closest('[data-emoji-picker]')) {
        setIsEmojiPickerOpen(false);
      }
      if (isQuickMessagesOpen && !target?.closest('[data-quick-messages-panel]')) {
        setIsQuickMessagesOpen(false);
      }
      if (isMobileMenuOpen && !target?.closest('[data-mobile-menu]')) {
        setIsMobileMenuOpen(false);
      }
      if (isShareContactOpen && !target?.closest('[data-share-contact-popover]')) {
        setIsShareContactOpen(false);
      }
      if (isE2EEPopoverOpen && !target?.closest('[data-e2ee-popover]')) {
        setIsE2EEPopoverOpen(false);
      }
    };
    const handleKeyDown = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setMessageContextMenu(null);
        setForwardingMessage(null);
        setOpenReactionMessageId(null);
        setFullReactionTargetMessageId(null);
        setIsAutoPopoverOpen(false);
        setIsTopRibbonMenuOpen(false);
        setIsChatSettingsOpen(false);
        setIsGroupMembersOpen(false);
        setIsComposerMenuOpen(false);
        setIsGifPickerOpen(false);
        setIsEmojiPickerOpen(false);
        setIsQuickMessagesOpen(false);
        setIsMobileMenuOpen(false);
        setIsShareContactOpen(false);
        setIsE2EEPopoverOpen(false);
        setPreviewImage(null);
        setIsPanicConfirmOpen(false);
        setPendingGuardPermission(null);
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
    messageContextMenu,
    forwardingMessage,
    isAutoPopoverOpen,
    isTopRibbonMenuOpen,
    isChatSettingsOpen,
    isGroupMembersOpen,
    isComposerMenuOpen,
    isGifPickerOpen,
    isEmojiPickerOpen,
    isQuickMessagesOpen,
    isMobileMenuOpen,
    isShareContactOpen,
    isE2EEPopoverOpen,
    previewImage,
    isPanicConfirmOpen,
    pendingGuardPermission,
  ]);

  useLayoutEffect(() => {
    if (!messageContextMenu) {
      setContextMenuCoords(null);
      return;
    }

    const updatePosition = () => {
      const menuEl = messageContextMenuRef.current;
      const width = menuEl?.offsetWidth || 236;
      const height = menuEl?.offsetHeight || 320;
      const left = Math.round(
        Math.max(12, Math.min(messageContextMenu.x, window.innerWidth - width - 12))
      );
      const fitsBelow = messageContextMenu.y + height <= window.innerHeight - 12;
      const top = Math.round(
        fitsBelow
          ? messageContextMenu.y
          : Math.max(12, messageContextMenu.y - height)
      );
      setContextMenuCoords({ top, left });
    };

    updatePosition();

    const handleScrollOrResize = (ev: Event) => {
      if (
        ev.type === 'scroll' &&
        messageContextMenuRef.current &&
        ev.target instanceof Node &&
        messageContextMenuRef.current.contains(ev.target)
      ) {
        return;
      }
      setMessageContextMenu(null);
    };

    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [messageContextMenu]);

  useEffect(() => {
    if (!messageContextMenu || !contextMenuCoords) return;
    const raf = requestAnimationFrame(() => {
      const firstItem = messageContextMenuRef.current?.querySelector<HTMLButtonElement>(
        '[role="menuitem"]:not(:disabled)'
      );
      firstItem?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [messageContextMenu, contextMenuCoords]);

  useEffect(() => {
    setCategoryPrefs(readChatCategoryPreferences(profile.code));
  }, [profile.code]);

  const allCategories = useMemo(
    () => getAllChatCategories(categoryPrefs.customCategories),
    [categoryPrefs.customCategories]
  );

  const categoryById = useMemo(() => {
    const map: Record<string, ChatCategory> = {};
    for (const cat of allCategories) {
      map[cat.id] = cat;
    }
    return map;
  }, [allCategories]);

  const contactCategoryOptions = useMemo(
    () => getCategoriesForScope(allCategories, 'contacts').map((c) => ({ id: c.id, name: c.name })),
    [allCategories]
  );

  const groupCategoryOptions = useMemo(
    () => getCategoriesForScope(allCategories, 'groups').map((c) => ({ id: c.id, name: c.name })),
    [allCategories]
  );

  const visibleSidebarCategories = useMemo(
    () => getCategoriesForScope(allCategories, categoryPrefs.typeFilter),
    [allCategories, categoryPrefs.typeFilter]
  );

  const updateCategoryPrefs = useCallback(
    (updater: (prev: ChatCategoryPreferences) => ChatCategoryPreferences) => {
      setCategoryPrefs((prev) => {
        const next = updater(prev);
        persistChatCategoryPreferences(profile.code, next);
        return next;
      });
    },
    [profile.code]
  );

  const handleAssignThreadCategory = useCallback(
    (threadCode: string, categoryId: string | null) => {
      updateCategoryPrefs((prev) => {
        const nextAssignments = { ...prev.assignments };
        if (categoryId) {
          nextAssignments[threadCode] = categoryId;
        } else {
          delete nextAssignments[threadCode];
        }
        return { ...prev, assignments: nextAssignments };
      });
    },
    [updateCategoryPrefs]
  );

  const handleCreateCategory = useCallback(
    (name: string, color: CategoryColorId, appliesTo: CategoryScope): string => {
      const id = createCustomCategoryId(name, allCategories);
      const nextCat: ChatCategory = {
        id,
        name: name.trim().slice(0, 24),
        color,
        appliesTo,
        builtIn: false,
      };
      updateCategoryPrefs((prev) => ({
        ...prev,
        customCategories: [...prev.customCategories, nextCat],
      }));
      return id;
    },
    [allCategories, updateCategoryPrefs]
  );

  const handleDeleteCustomCategory = useCallback(
    (categoryId: string) => {
      updateCategoryPrefs((prev) => {
        const nextCustom = prev.customCategories.filter((c) => c.id !== categoryId);
        const nextAssignments: Record<string, string> = {};
        for (const [code, assigned] of Object.entries(prev.assignments)) {
          if (assigned !== categoryId) {
            nextAssignments[code] = assigned;
          }
        }
        return {
          ...prev,
          customCategories: nextCustom,
          assignments: nextAssignments,
          categoryFilter: prev.categoryFilter === categoryId ? 'all' : prev.categoryFilter,
        };
      });
    },
    [updateCategoryPrefs]
  );

  const handleToggleSectionCollapse = useCallback(
    (sectionKey: string) => {
      updateCategoryPrefs((prev) => {
        const exists = prev.collapsedSections.includes(sectionKey);
        return {
          ...prev,
          collapsedSections: exists
            ? prev.collapsedSections.filter((k) => k !== sectionKey)
            : [...prev.collapsedSections, sectionKey],
        };
      });
    },
    [updateCategoryPrefs]
  );

  const handleTogglePinThread = useCallback(
    (threadCode: string) => {
      updateCategoryPrefs((prev) => {
        const exists = prev.pinnedCodes.includes(threadCode);
        return {
          ...prev,
          pinnedCodes: exists
            ? prev.pinnedCodes.filter((c) => c !== threadCode)
            : [threadCode, ...prev.pinnedCodes],
        };
      });
    },
    [updateCategoryPrefs]
  );

  const pinnedCodeSet = useMemo(
    () => new Set(categoryPrefs.pinnedCodes),
    [categoryPrefs.pinnedCodes]
  );

  const pinnedRankMap = useMemo(() => {
    const map = new Map<string, number>();
    categoryPrefs.pinnedCodes.forEach((code, idx) => {
      map.set(code, idx);
    });
    return map;
  }, [categoryPrefs.pinnedCodes]);

  const sortedThreads = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return Object.values(threads)
      .filter((t) => {
        if (!query) return true;
        return t.name.toLowerCase().includes(query) || t.code.toLowerCase().includes(query);
      })
      .sort((a, b) => {
        const aPinned = pinnedCodeSet.has(a.code);
        const bPinned = pinnedCodeSet.has(b.code);
        if (aPinned !== bPinned) return aPinned ? -1 : 1;
        if (b.lastActivity !== a.lastActivity) return b.lastActivity - a.lastActivity;
        if (aPinned && bPinned) {
          return (pinnedRankMap.get(a.code) ?? 0) - (pinnedRankMap.get(b.code) ?? 0);
        }
        return 0;
      });
  }, [threads, searchQuery, pinnedCodeSet, pinnedRankMap]);

  const threadScopeCounts = useMemo(() => {
    let contacts = 0;
    let groups = 0;
    for (const t of sortedThreads) {
      if (t.isGroup) groups += 1;
      else contacts += 1;
    }
    return {
      all: sortedThreads.length,
      contacts,
      groups,
    };
  }, [sortedThreads]);

  const sidebarFilteredThreads = useMemo(() => {
    return sortedThreads.filter((t) => {
      if (categoryPrefs.typeFilter === 'contacts' && t.isGroup) return false;
      if (categoryPrefs.typeFilter === 'groups' && !t.isGroup) return false;
      const assignedId = categoryPrefs.assignments[t.code];
      const validAssigned = assignedId && categoryById[assignedId] ? assignedId : null;
      if (categoryPrefs.categoryFilter === 'uncategorized') {
        return !validAssigned;
      }
      if (categoryPrefs.categoryFilter !== 'all') {
        return validAssigned === categoryPrefs.categoryFilter;
      }
      return true;
    });
  }, [sortedThreads, categoryPrefs.typeFilter, categoryPrefs.categoryFilter, categoryPrefs.assignments, categoryById]);

  const groupedSidebarSections = useMemo(() => {
    if (!categoryPrefs.groupByCategory) return [];
    const buckets: Record<string, ChatThread[]> = {};
    for (const t of sidebarFilteredThreads) {
      const assignedId = categoryPrefs.assignments[t.code];
      const key = assignedId && categoryById[assignedId] ? assignedId : '__uncategorized__';
      if (!buckets[key]) buckets[key] = [];
      buckets[key].push(t);
    }
    const sections: Array<{ key: string; title: string; category?: ChatCategory; threads: ChatThread[] }> = [];
    for (const cat of visibleSidebarCategories) {
      const list = buckets[cat.id];
      if (list && list.length > 0) {
        sections.push({ key: cat.id, title: cat.name, category: cat, threads: list });
      }
    }
    if (buckets['__uncategorized__'] && buckets['__uncategorized__'].length > 0) {
      sections.push({
        key: '__uncategorized__',
        title: 'Uncategorized',
        threads: buckets['__uncategorized__'],
      });
    }
    return sections;
  }, [
    categoryPrefs.groupByCategory,
    categoryPrefs.assignments,
    sidebarFilteredThreads,
    categoryById,
    visibleSidebarCategories,
  ]);

  const contactStatuses = useMemo(() => {
    const map: Record<string, ThreadConnectionStatus> = {};
    for (const t of Object.values(threads)) {
      if (!t.isGroup) {
        map[t.code] = t.connectionStatus;
      }
    }
    return map;
  }, [threads]);

  const acceptedDirectContacts = useMemo(() => {
    return Object.values(threads)
      .filter((t) => !t.isGroup && t.connectionStatus === 'accepted')
      .sort((a, b) => b.lastActivity - a.lastActivity);
  }, [threads]);

  const shareableContacts = useMemo(() => {
    return acceptedDirectContacts.filter((t) => t.code !== activeChatCode);
  }, [acceptedDirectContacts, activeChatCode]);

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
    if (!isE2EEPopoverOpen || !activeThread || activeThread.isGroup) {
      setSafetyFingerprint(null);
      return;
    }
    if (!myPublicKey || !activeThread.peerPublicKey) {
      setSafetyFingerprint(null);
      return;
    }
    let cancelled = false;
    void computeSafetyFingerprint(
      profile.code,
      myPublicKey,
      activeThread.code,
      activeThread.peerPublicKey
    )
      .then((fp) => {
        if (!cancelled) setSafetyFingerprint(fp);
      })
      .catch(() => {
        if (!cancelled) setSafetyFingerprint(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isE2EEPopoverOpen, activeThread, myPublicKey, profile.code]);

  useEffect(() => {
    const policy = activeThread?.historyPolicy;
    setPolicyMode(policy?.mode ?? 'none');
    setPolicyDateStr(timestampToDateInputValue(policy?.since));
    setHistoryPolicyError(null);
    setHistoryPolicySaved(false);
  }, [activeThread?.code, activeThread?.historyPolicy]);

  useEffect(() => {
    setIsCallRingtoneMuted(false);
    setIsCallRingtoneBlocked(false);
  }, [callSession?.callId]);

  const callRingtonePeerCode = callSession?.peerCode;
  const callRingtoneStatus = callSession?.status;
  const callRingtoneOverrideId = callRingtonePeerCode
    ? perChatOverrides[callRingtonePeerCode]?.ringtoneId
    : undefined;
  const effectiveCallRingtoneId = callRingtoneOverrideId ?? appPrefs.ringtoneId;

  useEffect(() => {
    const shouldRingIncoming = callRingtoneStatus === 'incoming';
    const shouldRingOutgoing =
      callRingtoneStatus === 'outgoing' && appPrefs.ringbackEnabled;

    if (!shouldRingIncoming && !shouldRingOutgoing) {
      setIsCallRingtoneBlocked(false);
      return;
    }

    stopRingtonePreview();

    if (isCallRingtoneMuted || effectiveCallRingtoneId === 'silent') {
      setIsCallRingtoneBlocked(false);
      return;
    }

    const stopLoop = startCallRingLoop(
      effectiveCallRingtoneId,
      shouldRingIncoming ? 'incoming' : 'outgoing',
      appPrefs.ringtoneVolume,
      (blocked) => setIsCallRingtoneBlocked(blocked)
    );
    return () => {
      stopLoop();
    };
  }, [
    appPrefs.ringbackEnabled,
    appPrefs.ringtoneVolume,
    callRingtoneStatus,
    effectiveCallRingtoneId,
    isCallRingtoneMuted,
    ringtoneUnlockNonce,
  ]);

  const incomingCallPushPeerCode = callSession?.peerCode;
  const incomingCallPushEnabled = incomingCallPushPeerCode
    ? perChatOverrides[incomingCallPushPeerCode]?.callPushNotifications ??
      appPrefs.callPushNotifications
    : appPrefs.callPushNotifications;

  const callSessionRef = useRef(callSession);
  const onAcceptCallRef = useRef(onAcceptCall);
  const onDeclineCallRef = useRef(onDeclineCall);
  callSessionRef.current = callSession;
  onAcceptCallRef.current = onAcceptCall;
  onDeclineCallRef.current = onDeclineCall;

  useEffect(() => {
    if (getCallNotificationPermission() === 'granted') {
      void ensureCallNotificationServiceWorker();
    }
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    const handleSwMessage = (ev: MessageEvent) => {
      const payload = ev.data as {
        type?: string;
        callId?: string | null;
        action?: string;
      } | null;
      if (!payload || payload.type !== 'call_notification_action') return;
      const active = callSessionRef.current;
      if (!active || active.status !== 'incoming') return;
      if (payload.callId && payload.callId !== active.callId) return;
      if (payload.action === 'accept') {
        onAcceptCallRef.current();
      } else if (payload.action === 'decline') {
        onDeclineCallRef.current();
      }
    };
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, []);

  useEffect(() => {
    if (!callSession || callSession.status !== 'incoming' || !incomingCallPushEnabled) {
      return;
    }
    const activeCallId = callSession.callId;
    void showIncomingCallPushNotification({
      callId: activeCallId,
      peerName: callSession.peerName,
      peerCode: callSession.peerCode,
      callType: callSession.callType,
    });
    return () => {
      void closeIncomingCallPushNotification(activeCallId);
    };
  }, [
    callSession?.callId,
    callSession?.callType,
    callSession?.peerCode,
    callSession?.peerName,
    callSession?.status,
    incomingCallPushEnabled,
  ]);

  const shoulderGuardEnabled = Boolean(
    activeThread
      ? activeThread.connectionStatus === 'accepted'
        ? effectiveChatSettings.shoulderSurfingGuard
        : appPrefs.guardMode
      : appPrefs.guardMode
  );

  const shoulderGuard = useShoulderSurfDetector({
    enabled: shoulderGuardEnabled,
    suspended: Boolean(callSession),
    chatCode: activeThread?.code ?? null,
  });

  useEffect(() => {
    if (!shoulderGuardEnabled) {
      setIsPrivacyCurtainOn(false);
    }
  }, [shoulderGuardEnabled, activeChatCode]);

  useLayoutEffect(() => {
    seenMsgThreadCodeRef.current = activeChatCode;
    if (activeThread) {
      knownMsgIdsRef.current = new Set(activeThread.messages.map((m) => m.id));
    } else {
      knownMsgIdsRef.current = new Set();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeChatCode]);

  useEffect(() => {
    if (!activeThread) return;
    for (const m of activeThread.messages) {
      knownMsgIdsRef.current.add(m.id);
    }
  }, [activeThread]);

  const activeMessages = activeThread?.messages;
  const activeMessageCount = activeMessages?.length ?? 0;
  const lastActiveMessage =
    activeMessageCount > 0 ? activeMessages![activeMessageCount - 1] : null;
  const lastActiveMessageId = lastActiveMessage?.id ?? null;
  const lastActiveSenderCode = lastActiveMessage?.senderCode ?? null;
  const activeIsTyping = Boolean(activeThread?.isTyping);

  useEffect(() => {
    const isThreadSwitch = prevActiveChatRef.current !== activeChatCode;
    const isNewLastMessage =
      lastActiveMessageId !== null && lastActiveMessageId !== prevLastMsgIdRef.current;
    const isTypingNewlyShown = activeIsTyping && !prevIsTypingRef.current;

    prevActiveChatRef.current = activeChatCode;
    prevLastMsgIdRef.current = lastActiveMessageId;
    prevIsTypingRef.current = activeIsTyping;

    if (isThreadSwitch) {
      setChatSearchQuery('');
      setChatSearchTypeFilter('all');
      setActiveSearchMatchIdx(0);
      isNearBottomRef.current = true;
    } else if (chatSearchQuery.trim().length > 0 || chatSearchTypeFilter !== 'all') {
      return;
    }

    if (!isThreadSwitch && !isNewLastMessage && !isTypingNewlyShown) {
      return;
    }

    const sentByMe = isNewLastMessage && lastActiveSenderCode === profile.code;
    if (!isThreadSwitch && !isNearBottomRef.current && !sentByMe) {
      return;
    }
    messagesEndRef.current?.scrollIntoView({
      behavior: isThreadSwitch ? 'auto' : 'smooth',
    });
  }, [
    activeChatCode,
    activeMessageCount,
    lastActiveMessageId,
    lastActiveSenderCode,
    activeIsTyping,
    chatSearchQuery,
    chatSearchTypeFilter,
    profile.code,
  ]);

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
    setIsPreparingRecording(false);
    setIsRecording(false);
    setRecordingSeconds(0);
    setRecordingTrigger('button');
    setVoiceLevels(createIdleVoiceLevels(voiceLineDensityRef.current));
  }, []);

  const cleanupRecordingResourcesRef = useRef(cleanupRecordingResources);
  cleanupRecordingResourcesRef.current = cleanupRecordingResources;

  useEffect(() => {
    isTypingSentRef.current = false;
    typingLastSentAtRef.current = 0;
    if (typingStopTimerRef.current !== null) {
      window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    setDraft('');
    setComposerFontStyle('default');
    if (pendingReplyRef.current && pendingReplyRef.current.targetCode === activeChatCode) {
      setReplyingTo(pendingReplyRef.current.quote);
      pendingReplyRef.current = null;
    } else {
      setReplyingTo(null);
    }
    setMicError(null);
    setAttachmentError(null);
    setIsDragOverChat(false);
    setIsComposerMenuOpen(false);
    setIsGifPickerOpen(false);
    setIsEmojiPickerOpen(false);
    setIsQuickMessagesOpen(false);
    setIsShareContactOpen(false);
    setShareCodeInput('');
    setShareNameInput('');
    setShareCodeError(null);
    setShareKeypadOpen(false);
    setOpenReactionMessageId(null);
    setFullReactionTargetMessageId(null);
    setMessageContextMenu(null);
    setEditingMessageId(null);
    setForwardingMessage(null);
    setForwardTargetCodes([]);
    setForwardSearchQuery('');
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
    setIsChatSettingsOpen(false);
    setIsGroupMembersOpen(false);
    setIsGroupInviteOpen(false);
    setIsCreatePollOpen(false);
    setIsE2EEPopoverOpen(false);
    setIsRefreshingPeerKey(false);
    setOpenLocationModalMsgId(null);
    setAddMemberCodeInput('');
    setAddMemberError(null);
    setIsAddingGroupMember(false);
    setAddMemberHistoryMode('group_default');
    setApplyToExistingMembers(false);
    setHistoryPolicyError(null);
    setHistoryPolicySaved(false);
    setIsSpaceRecordConfirmOpen(false);
    setQuickCycleIndex(null);
    if (spaceInEmptyComposerTimerRef.current !== null) {
      window.clearTimeout(spaceInEmptyComposerTimerRef.current);
      spaceInEmptyComposerTimerRef.current = null;
    }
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
    return () => {
      if (activeChatCode && isTypingSentRef.current) {
        isTypingSentRef.current = false;
        typingLastSentAtRef.current = 0;
        onTypingChangeRef.current(activeChatCode, false);
      }
    };
  }, [activeChatCode]);

  useEffect(() => {
    return () => {
      if (
        chatLocWatchIdRef.current !== null &&
        typeof navigator !== 'undefined' &&
        navigator.geolocation
      ) {
        navigator.geolocation.clearWatch(chatLocWatchIdRef.current);
        chatLocWatchIdRef.current = null;
      }
      if (typingStopTimerRef.current !== null) window.clearTimeout(typingStopTimerRef.current);
      if (mediaNoticeTimerRef.current !== null) window.clearTimeout(mediaNoticeTimerRef.current);
      if (panicNoticeTimerRef.current !== null) window.clearTimeout(panicNoticeTimerRef.current);
      if (copiedMyCodeTimerRef.current !== null) window.clearTimeout(copiedMyCodeTimerRef.current);
      if (copiedMediaTimerRef.current !== null) window.clearTimeout(copiedMediaTimerRef.current);
      if (autoSavedTimerRef.current !== null) window.clearTimeout(autoSavedTimerRef.current);
      if (retryConnectTimerRef.current !== null) window.clearTimeout(retryConnectTimerRef.current);
      if (jumpHighlightTimerRef.current !== null) window.clearTimeout(jumpHighlightTimerRef.current);
      if (spaceInEmptyComposerTimerRef.current !== null) {
        window.clearTimeout(spaceInEmptyComposerTimerRef.current);
      }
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

  const handleOpenNewChat = () => {
    if (!isInternetConnected) return;
    setMobileShowChats(false);
    setIsMobileMenuOpen(false);
    setConnectError(null);
    onSelectChat(null);
    window.requestAnimationFrame(() => {
      friendCodeInputRef.current?.focus();
    });
  };

  const handleOpenCreateGroup = () => {
    if (!isInternetConnected) return;
    setMobileShowChats(false);
    setIsMobileMenuOpen(false);
    setIsCreateGroupOpen(true);
  };

  const handleConnectSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!isInternetConnected) {
      setConnectError('No Wi-Fi / internet connection. Reconnect to start a new chat.');
      return;
    }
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
    if (newChatCategoryId) {
      handleAssignThreadCategory(cleaned, newChatCategoryId);
      setNewChatCategoryId('');
    }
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
    if (isTyping) {
      const now = Date.now();
      if (!isTypingSentRef.current || now - typingLastSentAtRef.current >= 1800) {
        isTypingSentRef.current = true;
        typingLastSentAtRef.current = now;
        onTypingChange(activeThread.code, true);
      }
    } else if (isTypingSentRef.current) {
      isTypingSentRef.current = false;
      typingLastSentAtRef.current = 0;
      onTypingChange(activeThread.code, false);
    }
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);
    setQuickCycleIndex(null);
    if (!activeThread || activeThread.connectionStatus !== 'accepted') return;

    if (value.trim().length > 0) {
      emitTyping(true);
      if (typingStopTimerRef.current !== null) {
        window.clearTimeout(typingStopTimerRef.current);
      }
      typingStopTimerRef.current = window.setTimeout(() => {
        emitTyping(false);
      }, 2500);
    } else {
      if (typingStopTimerRef.current !== null) {
        window.clearTimeout(typingStopTimerRef.current);
        typingStopTimerRef.current = null;
      }
      emitTyping(false);
    }
  };

  const handleComposerBlur = () => {
    if (typingStopTimerRef.current !== null) {
      window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    emitTyping(false);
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
    const activeReply = replyingTo ?? undefined;
    const activeFont = composerFontStyle !== 'default' ? composerFontStyle : undefined;
    onSendMessage(activeThread.code, trimmed, {
      replyTo: activeReply,
      fontStyle: activeFont,
    });
    setDraft('');
    setQuickCycleIndex(null);
    setReplyingTo(null);
  };

  const applyFormatWrap = (marker: '**' | '*') => {
    const el = draftInputRef.current;
    if (!el) {
      handleDraftChange(`${draft}${marker}${marker}`);
      return;
    }
    const start = el.selectionStart ?? draft.length;
    const end = el.selectionEnd ?? draft.length;
    const selected = draft.slice(start, end);
    const wrapped = selected.length > 0 ? `${marker}${selected}${marker}` : `${marker}${marker}`;
    const nextDraft = `${draft.slice(0, start)}${wrapped}${draft.slice(end)}`;
    handleDraftChange(nextDraft);
    const cursorPos =
      selected.length > 0 ? start + wrapped.length : start + marker.length;
    window.requestAnimationFrame(() => {
      if (draftInputRef.current) {
        draftInputRef.current.focus();
        draftInputRef.current.setSelectionRange(cursorPos, cursorPos);
      }
    });
  };

  const handleOpenScheduleModal = (editItem: ScheduledMessageRecord | null = null) => {
    if (!activeThread || activeThread.connectionStatus !== 'accepted') return;
    setIsComposerMenuOpen(false);
    setIsEmojiPickerOpen(false);
    setIsGifPickerOpen(false);
    setIsQuickMessagesOpen(false);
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
    setIsComposerMenuOpen(false);
    setIsUploadingAttachment(true);
    let replyForBatch = replyingToRef.current ?? undefined;
    let compressedNote: string | null = null;

    try {
      for (const rawFile of fileArray) {
        if (rawFile.size <= 0) {
          throw new Error(`"${rawFile.name}" is empty.`);
        }
        const initialImageMime = inferImageMimeType(rawFile);
        const isImage = initialImageMime !== null;
        const rawCeiling =
          isImage && quinnSettings.autoCompressImages
            ? 80 * 1024 * 1024
            : isImage
            ? 30 * 1024 * 1024
            : 20 * 1024 * 1024;
        if (rawFile.size > rawCeiling) {
          throw new Error(
            isImage && quinnSettings.autoCompressImages
              ? `"${rawFile.name}" exceeds the 80 MB raw image limit.`
              : isImage
              ? `"${rawFile.name}" exceeds the 30 MB image limit.`
              : `"${rawFile.name}" exceeds the 20 MB limit.`
          );
        }

        let file = rawFile;
        if (isImage && quinnSettings.autoCompressImages) {
          const compressed = await compressImageForChat(rawFile);
          file = compressed.file;
          if (compressed.wasCompressed) {
            compressedNote = `Optimized image (${formatReadableBytes(
              compressed.originalSize
            )} -> ${formatReadableBytes(compressed.compressedSize)}).`;
          }
        }

        const resolvedImageMime = inferImageMimeType(file) ?? (isImage ? initialImageMime : null);
        const maxPreUploadBytes = resolvedImageMime ? 30 * 1024 * 1024 : 19.5 * 1024 * 1024;
        if (file.size > maxPreUploadBytes) {
          throw new Error(`"${file.name}" exceeds the 20 MB encrypted upload limit.`);
        }

        const sendOptions = replyForBatch ? { replyTo: replyForBatch } : undefined;
        const inferredKind: 'image' | 'video' | 'file' = resolvedImageMime
          ? 'image'
          : file.type.startsWith('video/')
          ? 'video'
          : 'file';
        const resolvedMime =
          resolvedImageMime || file.type || 'application/octet-stream';

        const { encryptedBlob, meta } = await encryptFileForUpload(
          file,
          inferredKind,
          resolvedMime
        );

        if (encryptedBlob.size > 20 * 1024 * 1024) {
          throw new Error(`"${file.name}" exceeds the 20 MB encrypted upload limit.`);
        }

        if (
          inferredKind === 'image' &&
          !compressedNote &&
          meta.compression === 'gzip' &&
          typeof meta.originalSize === 'number' &&
          typeof meta.compressedSize === 'number'
        ) {
          compressedNote =
            meta.compressedSize < meta.originalSize
              ? `Compressed image for transport (${formatReadableBytes(
                  meta.originalSize
                )} -> ${formatReadableBytes(meta.compressedSize)}).`
              : 'Compressed image for transport.';
        }

        const res = await fetch('/api/uploads', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-File-Name': 'encrypted.bin',
          },
          body: encryptedBlob,
        });
        const data = (await res.json().catch(() => ({}))) as UploadedAttachment & {
          error?: string;
        };
        if (!res.ok || !data.url) {
          throw new Error(data.error || `Unable to upload "${file.name}".`);
        }
        onSendAttachmentMessage(
          targetCode,
          {
            kind: inferredKind,
            url: data.url,
            fileName: file.name || 'attachment',
            fileSize: file.size,
            fileMime: resolvedMime,
            fileEncryption: meta,
          },
          undefined,
          sendOptions
        );
        if (replyForBatch) {
          replyForBatch = undefined;
          setReplyingTo(null);
        }
      }

      if (compressedNote) {
        if (mediaNoticeTimerRef.current !== null) {
          window.clearTimeout(mediaNoticeTimerRef.current);
        }
        setMediaNotice(compressedNote);
        mediaNoticeTimerRef.current = window.setTimeout(() => {
          setMediaNotice(null);
        }, 3200);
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
    const currentReply = replyingTo ?? undefined;
    onSendMediaMessage(activeThread.code, item, currentReply ? { replyTo: currentReply } : undefined);
    setReplyingTo(null);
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
    const currentReply = replyingTo ?? undefined;
    onSendContactMessage(
      activeThread.code,
      cleaned,
      sharedName,
      currentReply ? { replyTo: currentReply } : undefined
    );
    setReplyingTo(null);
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

    if (typingStopTimerRef.current !== null) {
      window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    emitTyping(false);

    setIsGifPickerOpen(false);
    setIsEmojiPickerOpen(false);
    setIsQuickMessagesOpen(false);
    setIsShareContactOpen(false);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMicError('Voice recording is not supported in this browser.');
      return;
    }

    const triggerMode: 'button' | 'spacebar' = viaSpacebar ? 'spacebar' : 'button';
    setIsSpaceRecordConfirmOpen(false);
    setMicError(null);
    discardRecordingRef.current = false;
    isStartingRecordingRef.current = true;
    recordingTriggerRef.current = triggerMode;
    setRecordingTrigger(triggerMode);
    setIsPreparingRecording(true);
    const barCount = voiceLineDensityRef.current;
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
        setIsPreparingRecording(false);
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
          analyser.fftSize = 256;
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
              const targetCount = voiceLineDensityRef.current;
              let next: number[];
              if (prev.length === targetCount) {
                next = prev.slice(1);
              } else if (prev.length > targetCount) {
                next = prev.slice(prev.length - targetCount + 1);
              } else {
                next = [
                  ...createIdleVoiceLevels(Math.max(0, targetCount - 1 - prev.length)),
                  ...prev,
                ];
              }
              next.push(normalizedLevel);
              return next;
            });
          }, 42);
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
      const targetAudioBitrate = 32000;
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
            const voiceReply = replyingToRef.current ?? undefined;
            onSendVoiceMessage(
              targetCode,
              reader.result,
              durationSec,
              voiceReply ? { replyTo: voiceReply } : undefined
            );
            setReplyingTo(null);
          }
        };
        reader.readAsDataURL(blob);
      };

      recorder.start(100);
      isStartingRecordingRef.current = false;
      isRecordingRef.current = true;
      setIsPreparingRecording(false);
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
      try {
        if (mediaRecorderRef.current.state === 'recording') {
          mediaRecorderRef.current.requestData();
        }
      } catch {
        // Ignore if requestData is unsupported in browser
      }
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

  const handleUpdateAppPref = useCallback(
    <K extends keyof AppPreferences>(key: K, value: AppPreferences[K]) => {
      setAppPrefs((prev) => ({ ...prev, [key]: value }));
      persistAppPreference(key, value);
      if (key === 'holdSpaceToRecord' && value === false) {
        setIsSpaceRecordConfirmOpen(false);
      }
      if (key === 'liveVoiceCaptions' && typeof value === 'boolean') {
        onUpdateQuinnSetting('liveVoiceCaptions', value);
      }
      if (key === 'autoMinimizeOnSwitch' && typeof value === 'boolean') {
        onUpdateQuinnSetting('autoMinimizeCalls', value);
      }
    },
    [onUpdateQuinnSetting]
  );

  const handleUpdateAppPrefs = useCallback(
    (updates: Partial<AppPreferences>) => {
      setAppPrefs((prev) => ({ ...prev, ...updates }));
      persistAppPreferences(updates);
      if (updates.holdSpaceToRecord === false) {
        setIsSpaceRecordConfirmOpen(false);
      }
      if (typeof updates.liveVoiceCaptions === 'boolean') {
        onUpdateQuinnSetting('liveVoiceCaptions', updates.liveVoiceCaptions);
      }
      if (typeof updates.autoMinimizeOnSwitch === 'boolean') {
        onUpdateQuinnSetting('autoMinimizeCalls', updates.autoMinimizeOnSwitch);
      }
    },
    [onUpdateQuinnSetting]
  );

  const handleUpdateChatSetting = useCallback(
    <K extends keyof ChatPreferencesOverride>(
      chatCode: string,
      key: K,
      value: NonNullable<ChatPreferencesOverride[K]>
    ) => {
      setPerChatOverrides((prev) => {
        const next: Record<string, ChatPreferencesOverride> = {
          ...prev,
          [chatCode]: {
            ...(prev[chatCode] ?? {}),
            [key]: value,
          },
        };
        persistPerChatOverrides(next);
        return next;
      });
      if (key === 'holdSpaceToRecord' && value === false) {
        setIsSpaceRecordConfirmOpen(false);
      }
    },
    []
  );

  const handleClearChatSetting = useCallback(
    <K extends keyof ChatPreferencesOverride>(chatCode: string, key: K) => {
      setPerChatOverrides((prev) => {
        const current = prev[chatCode];
        if (!current || current[key] === undefined) return prev;
        const updatedEntry = { ...current };
        delete updatedEntry[key];
        const next = { ...prev };
        if (Object.keys(updatedEntry).length === 0) {
          delete next[chatCode];
        } else {
          next[chatCode] = updatedEntry;
        }
        persistPerChatOverrides(next);
        return next;
      });
    },
    []
  );

  const handleResetChatSettings = useCallback((chatCode: string) => {
    setPerChatOverrides((prev) => {
      if (!prev[chatCode]) return prev;
      const next = { ...prev };
      delete next[chatCode];
      persistPerChatOverrides(next);
      return next;
    });
  }, []);

  const handleSaveChatQuickMessages = useCallback((chatCode: string, messages: string[]) => {
    setQuickMessagesByChat((prev) => {
      const next = { ...prev, [chatCode]: messages };
      persistQuickMessagesByChat(next);
      return next;
    });
  }, []);

  const handleResetChatQuickMessages = useCallback((chatCode: string) => {
    setQuickMessagesByChat((prev) => {
      if (!prev[chatCode]) return prev;
      const next = { ...prev };
      delete next[chatCode];
      persistQuickMessagesByChat(next);
      return next;
    });
  }, []);

  const showTransientMediaNotice = useCallback((notice: string) => {
    if (mediaNoticeTimerRef.current !== null) {
      window.clearTimeout(mediaNoticeTimerRef.current);
    }
    setMediaNotice(notice);
    mediaNoticeTimerRef.current = window.setTimeout(() => {
      setMediaNotice(null);
    }, 2800);
  }, []);

  const executePanicWipe = useCallback(() => {
    cancelVoiceRecordingRef.current();
    setIsPanicConfirmOpen(false);
    setPendingGuardPermission(null);
    setIsAppSettingsOpen(false);
    setIsTopRibbonMenuOpen(false);
    setIsMobileMenuOpen(false);
    setIsChatSettingsOpen(false);
    setIsAutoPopoverOpen(false);
    setIsComposerMenuOpen(false);
    setIsEmojiPickerOpen(false);
    setIsGifPickerOpen(false);
    setIsQuickMessagesOpen(false);
    setIsShareContactOpen(false);
    setIsE2EEPopoverOpen(false);
    setIsGroupMembersOpen(false);
    setIsGroupInviteOpen(false);
    setIsCreateGroupOpen(false);
    setIsCreatePollOpen(false);
    setIsScheduleModalOpen(false);
    setOpenReactionMessageId(null);
    setFullReactionTargetMessageId(null);
    setMessageContextMenu(null);
    setForwardingMessage(null);
    setPreviewImage(null);
    setReplyingTo(null);
    setEditingMessageId(null);
    setDraft('');
    setQuickCycleIndex(null);
    setSearchQuery('');
    setChatSearchQuery('');
    setIsChatSearchOpen(false);
    setIsPrivacyCurtainOn(false);
    setMobileShowChats(false);
    setPerChatOverrides({});
    setQuickMessagesByChat({});
    persistPerChatOverrides({});
    persistQuickMessagesByChat({});
    clearChatCategoryAssignmentsStorage(profile.code);
    setCategoryPrefs((prev) => ({
      ...prev,
      assignments: {},
      pinnedCodes: [],
      categoryFilter: 'all',
    }));
    onWipeAllChats();

    if (panicNoticeTimerRef.current !== null) {
      window.clearTimeout(panicNoticeTimerRef.current);
    }
    setPanicWipeNotice('All chats wiped.');
    panicNoticeTimerRef.current = window.setTimeout(() => {
      setPanicWipeNotice(null);
    }, 3200);
  }, [onWipeAllChats, profile.code]);

  executePanicWipeRef.current = executePanicWipe;

  const handleRequestToggleGuardMode = useCallback(
    (
      scope: 'all' | 'chat',
      nextEnabled: boolean,
      targetChat?: { chatCode: string; chatName: string }
    ) => {
      if (nextEnabled) {
        if (scope === 'chat' && targetChat) {
          setPendingGuardPermission({
            scope: 'chat',
            chatCode: targetChat.chatCode,
            chatName: targetChat.chatName,
          });
        } else {
          setPendingGuardPermission({ scope: 'all' });
        }
        return;
      }

      // Disabling Guard Mode happens immediately without asking permission
      if (scope === 'all') {
        handleUpdateAppPref('guardMode', false);
      } else if (targetChat) {
        handleUpdateChatSetting(targetChat.chatCode, 'shoulderSurfingGuard', false);
      }
    },
    [handleUpdateAppPref, handleUpdateChatSetting]
  );

  const handleConfirmGuardPermission = useCallback(() => {
    if (!pendingGuardPermission) return;
    if (pendingGuardPermission.scope === 'all') {
      handleUpdateAppPref('guardMode', true);
    } else {
      handleUpdateChatSetting(pendingGuardPermission.chatCode, 'shoulderSurfingGuard', true);
    }
    setPendingGuardPermission(null);
  }, [handleUpdateAppPref, handleUpdateChatSetting, pendingGuardPermission]);

  const handleQuoteMessage = useCallback((quote: QuotedMessageRef) => {
    setReplyingTo(quote);
    setIsComposerMenuOpen(false);
    setIsEmojiPickerOpen(false);
    setIsGifPickerOpen(false);
    setIsQuickMessagesOpen(false);
    setIsShareContactOpen(false);
    window.requestAnimationFrame(() => {
      draftInputRef.current?.focus();
    });
  }, []);

  const handleReplyPrivately = useCallback(
    (quote: QuotedMessageRef) => {
      if (!isValidFriendCode(quote.senderCode) || quote.senderCode === profile.code) return;
      const currentActive = activeChatCodeRef.current ? threads[activeChatCodeRef.current] : undefined;
      const enriched: QuotedMessageRef = currentActive?.isGroup
        ? {
            ...quote,
            fromGroupCode: quote.fromGroupCode || currentActive.code,
            fromGroupName: quote.fromGroupName || currentActive.name,
          }
        : quote;
      pendingReplyRef.current = { targetCode: quote.senderCode, quote: enriched };
      if (activeChatCodeRef.current === quote.senderCode) {
        setReplyingTo(enriched);
        pendingReplyRef.current = null;
      }
      setMobileShowChats(false);
      onStartChatWithCode(quote.senderCode, quote.senderName);
      window.requestAnimationFrame(() => {
        draftInputRef.current?.focus();
      });
    },
    [onStartChatWithCode, profile.code, threads]
  );

  const handleSendQuickMessage = useCallback(
    (text: string) => {
      if (!activeThread || activeThread.connectionStatus !== 'accepted') return;
      const clean = text.trim();
      if (!clean) return;
      if (typingStopTimerRef.current !== null) {
        window.clearTimeout(typingStopTimerRef.current);
        typingStopTimerRef.current = null;
      }
      if (isTypingSentRef.current) {
        isTypingSentRef.current = false;
        typingLastSentAtRef.current = 0;
        onTypingChange(activeThread.code, false);
      }
      const currentReply = replyingTo ?? undefined;
      const currentFont = composerFontStyle !== 'default' ? composerFontStyle : undefined;
      onSendMessage(activeThread.code, clean, {
        replyTo: currentReply,
        fontStyle: currentFont,
      });
      setQuickCycleIndex(null);
      setReplyingTo(null);
    },
    [activeThread, composerFontStyle, onSendMessage, onTypingChange, replyingTo]
  );

  const handleConfirmSpaceRecordStart = useCallback(() => {
    spaceKeyHeldRef.current = false;
    setIsSpaceRecordConfirmOpen(false);
    void startVoiceRecordingRef.current({ viaSpacebar: false });
  }, []);

  const handleCancelSpaceRecordConfirm = useCallback(() => {
    spaceKeyHeldRef.current = false;
    setIsSpaceRecordConfirmOpen(false);
  }, []);

  const handleToggleVoiceTranscription = useCallback(() => {
    const nextEnabled = !liveVoiceCaptions;
    if (activeChatCode && perChatOverrides[activeChatCode]?.liveVoiceCaptions !== undefined) {
      handleUpdateChatSetting(activeChatCode, 'liveVoiceCaptions', nextEnabled);
    } else {
      handleUpdateAppPref('liveVoiceCaptions', nextEnabled);
    }
  }, [
    activeChatCode,
    handleUpdateAppPref,
    handleUpdateChatSetting,
    liveVoiceCaptions,
    perChatOverrides,
  ]);

  const handleToggleVoiceVisualizerStyle = useCallback(() => {
    const nextStyle = voiceVisualizerStyle === 'wave' ? 'lines' : 'wave';
    if (activeChatCode && perChatOverrides[activeChatCode]?.voiceVisualizerStyle !== undefined) {
      handleUpdateChatSetting(activeChatCode, 'voiceVisualizerStyle', nextStyle);
    } else {
      handleUpdateAppPref('voiceVisualizerStyle', nextStyle);
    }
  }, [
    activeChatCode,
    handleUpdateAppPref,
    handleUpdateChatSetting,
    perChatOverrides,
    voiceVisualizerStyle,
  ]);

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      applyFormatWrap('**');
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      applyFormatWrap('*');
      return;
    }
    if (e.key === 'Escape') {
      if (replyingTo) {
        e.preventDefault();
        setReplyingTo(null);
        return;
      }
      if (quickCycleIndex !== null) {
        e.preventDefault();
        setQuickCycleIndex(null);
        setDraft('');
        return;
      }
      e.currentTarget.blur();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitCurrentMessage();
    }
  };

  const connectionLabel = !isInternetConnected
    ? 'No Wi-Fi'
    : connectionState === 'connected'
    ? 'Connected'
    : connectionState === 'connecting'
    ? connectionDetail || 'Connecting...'
    : connectionState === 'error'
    ? 'Connection Error'
    : 'Disconnected';

  const connectionDotClass = !isInternetConnected
    ? 'bg-red-600 dark:bg-red-500'
    : connectionState === 'connected'
    ? 'bg-emerald-600 dark:bg-emerald-500'
    : connectionState === 'connecting'
    ? 'bg-amber-500'
    : 'bg-red-600 dark:bg-red-500';

  const canMessageActiveThread = activeThread?.connectionStatus === 'accepted';
  const isActiveBlocked = Boolean(
    activeThread && !activeThread.isGroup && blockedCodes.includes(activeThread.code)
  );
  const canSendActiveThread = canMessageActiveThread && !isActiveBlocked;
  const activePresence = activeThread
    ? isActiveBlocked
      ? 'offline'
      : getThreadPresence(activeThread)
    : 'offline';
  const isCallBlockingSpace = Boolean(callSession && callSession.status !== 'incoming');

  const registerMessageRef = useCallback((messageId: string, el: HTMLDivElement | null) => {
    if (el) {
      messageRowRefs.current.set(messageId, el);
    } else {
      messageRowRefs.current.delete(messageId);
    }
  }, []);

  const isSearchFilterActive = Boolean(
    chatSearchQuery.trim().length > 0 || chatSearchTypeFilter !== 'all'
  );

  const matchedMessages = useMemo(() => {
    if (!activeThread || activeThread.connectionStatus !== 'accepted') return [];
    const trimmed = chatSearchQuery.trim().toLowerCase();
    const hasQuery = trimmed.length > 0;
    const hasTypeFilter = chatSearchTypeFilter !== 'all';
    if (!hasQuery && !hasTypeFilter) return [];

    const queryTerms = hasQuery ? trimmed.split(/\s+/).filter(Boolean) : [];

    return activeThread.messages.filter((msg) => {
      if (hasTypeFilter) {
        const msgKind = msg.kind ?? 'text';
        if (chatSearchTypeFilter === 'text' && msgKind !== 'text' && msgKind !== 'contact') {
          return false;
        }
        if (chatSearchTypeFilter === 'media' && msgKind !== 'image' && msgKind !== 'video') {
          return false;
        }
        if (chatSearchTypeFilter === 'files' && msgKind !== 'file') {
          return false;
        }
        if (chatSearchTypeFilter === 'voice' && msgKind !== 'voice') {
          return false;
        }
        if (chatSearchTypeFilter === 'polls' && msgKind !== 'poll') {
          return false;
        }
      }

      if (!hasQuery) return true;

      const haystack = [
        msg.text,
        msg.senderName,
        msg.senderCode,
        msg.fileName ?? '',
        msg.sharedName ?? '',
        msg.sharedCode ?? '',
        msg.replyTo?.text ?? '',
        msg.replyTo?.senderName ?? '',
        msg.replyTo?.fromGroupName ?? '',
        msg.poll ? [msg.poll.question, ...msg.poll.options.map((o) => o.text)].join(' ') : '',
        msg.kind === 'poll' ? 'poll' : '',
        msg.kind === 'voice' ? 'voice note audio' : '',
        msg.kind === 'image' ? 'gif meme image photo' : '',
        msg.kind === 'video' ? 'video' : '',
        msg.kind === 'file' ? 'file attachment document' : '',
      ]
        .join(' ')
        .toLowerCase();

      if (haystack.includes(trimmed)) return true;
      return queryTerms.every((term) => haystack.includes(term));
    });
  }, [activeThread, chatSearchQuery, chatSearchTypeFilter]);

  const matchedMessageIds = useMemo(
    () => matchedMessages.map((msg) => msg.id),
    [matchedMessages]
  );

  const matchedMessageIdSet = useMemo(() => new Set(matchedMessageIds), [matchedMessageIds]);

  const displayedMessages = useMemo(() => {
    if (!activeThread) return [];
    if (isSearchFilterActive && chatSearchMode === 'filter') {
      return matchedMessages;
    }
    return activeThread.messages;
  }, [activeThread, chatSearchMode, isSearchFilterActive, matchedMessages]);

  useEffect(() => {
    if (matchedMessageIds.length === 0) {
      setActiveSearchMatchIdx(0);
      return;
    }
    setActiveSearchMatchIdx(matchedMessageIds.length - 1);
  }, [chatSearchQuery, chatSearchTypeFilter, activeChatCode, matchedMessageIds.length]);

  const safeSearchMatchIdx =
    matchedMessageIds.length > 0
      ? Math.min(activeSearchMatchIdx, matchedMessageIds.length - 1)
      : 0;
  const activeSearchMatchId =
    matchedMessageIds.length > 0 ? matchedMessageIds[safeSearchMatchIdx] : null;

  useEffect(() => {
    if (!isSearchFilterActive || !activeSearchMatchId) return;
    const el = messageRowRefs.current.get(activeSearchMatchId);
    if (el) {
      el.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [isSearchFilterActive, activeSearchMatchId, chatSearchMode]);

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
          behavior: 'smooth',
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
    []
  );

  const handleShowMatchInChat = useCallback(
    (messageId: string) => {
      setChatSearchMode('highlight');
      const idx = matchedMessageIds.indexOf(messageId);
      if (idx !== -1) {
        setActiveSearchMatchIdx(idx);
      }
      window.requestAnimationFrame(() => {
        handleJumpToMessage(messageId);
      });
    },
    [handleJumpToMessage, matchedMessageIds]
  );

  const stopChatLocSharing = useCallback(() => {
    if (
      chatLocWatchIdRef.current !== null &&
      typeof navigator !== 'undefined' &&
      navigator.geolocation
    ) {
      navigator.geolocation.clearWatch(chatLocWatchIdRef.current);
      chatLocWatchIdRef.current = null;
    }
    const session = chatLocSessionRef.current;
    chatLocSessionRef.current = null;
    setIsChatLocOn(false);
    setChatLocThreadCode(null);
    if (session?.messageId && session.latestLocation) {
      onUpdateChatLocRef.current?.(session.targetCode, session.messageId, {
        ...session.latestLocation,
        active: false,
        updatedAt: Date.now(),
      });
    }
  }, []);

  const handleToggleChatLoc = useCallback(() => {
    if (!activeThread || activeThread.connectionStatus !== 'accepted') return;
    if (isChatLocOn) {
      const sameThread = chatLocThreadCode === activeThread.code;
      stopChatLocSharing();
      if (sameThread) return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setChatLocError('Live location (geolocation) is unavailable in this browser.');
      return;
    }

    setChatLocError(null);
    setChatLocPrivacyNotice(CHATLOC_PRIVACY_NOTICE);
    const targetCode = activeThread.code;
    const startedAt = Date.now();

    chatLocSessionRef.current = {
      targetCode,
      messageId: null,
      startedAt,
      lastBroadcastAt: 0,
      lastLat: null,
      lastLng: null,
      trail: [],
      latestLocation: null,
      filterState: null,
    };
    setIsChatLocOn(true);
    setChatLocThreadCode(targetCode);

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const session = chatLocSessionRef.current;
        if (!session || session.targetCode !== targetCode) return;

        const now = Date.now();
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        const accuracyMeters = Number.isFinite(position.coords.accuracy)
          ? position.coords.accuracy
          : undefined;
        const rawSpeedMps =
          typeof position.coords.speed === 'number' && Number.isFinite(position.coords.speed)
            ? position.coords.speed
            : null;
        const headingDeg =
          typeof position.coords.heading === 'number' && Number.isFinite(position.coords.heading)
            ? position.coords.heading
            : null;

        if (!session.messageId || !session.filterState) {
          session.filterState = {
            anchorLat: lat,
            anchorLng: lng,
            anchorAccuracyMeters: accuracyMeters,
            candidateLat: null,
            candidateLng: null,
            candidateAt: 0,
          };
          session.trail = [{ lat, lng, t: now, accuracyMeters }];
          const initialLocation: ChatLocationData = {
            sessionId: 'pending',
            active: true,
            lat,
            lng,
            accuracyMeters,
            speedMps: rawSpeedMps !== null && rawSpeedMps >= 1.2 ? rawSpeedMps : 0,
            headingDeg,
            startedAt: session.startedAt,
            updatedAt: now,
            trail: session.trail,
          };
          session.latestLocation = initialLocation;
          const createdId = onStartChatLocRef.current?.(targetCode, initialLocation) ?? null;
          if (createdId) {
            session.messageId = createdId;
            session.latestLocation = { ...initialLocation, sessionId: createdId };
            session.lastBroadcastAt = now;
            session.lastLat = lat;
            session.lastLng = lng;
          }
          return;
        }

        const evaluation = evaluateChatLocSample({
          state: session.filterState,
          lat,
          lng,
          accuracyMeters,
          speedMps: rawSpeedMps,
          now,
          trailLength: session.trail.length,
        });
        session.filterState = evaluation.nextState;

        if (evaluation.refineInitialFix) {
          session.trail = [
            {
              lat: evaluation.effectiveLat,
              lng: evaluation.effectiveLng,
              t: now,
              accuracyMeters: evaluation.effectiveAccuracyMeters,
            },
          ];
        } else if (evaluation.acceptedMove) {
          session.trail = [
            ...session.trail,
            {
              lat: evaluation.effectiveLat,
              lng: evaluation.effectiveLng,
              t: now,
              accuracyMeters: evaluation.effectiveAccuracyMeters,
            },
          ].slice(-200);
        }

        const nextLocation: ChatLocationData = {
          sessionId: session.messageId,
          active: true,
          lat: evaluation.effectiveLat,
          lng: evaluation.effectiveLng,
          accuracyMeters: evaluation.effectiveAccuracyMeters,
          speedMps: evaluation.effectiveSpeedMps,
          headingDeg: evaluation.acceptedMove ? headingDeg : null,
          startedAt: session.startedAt,
          updatedAt: now,
          trail: session.trail,
        };
        session.latestLocation = nextLocation;

        if (
          evaluation.refineInitialFix ||
          (evaluation.acceptedMove && now - session.lastBroadcastAt >= 2000) ||
          now - session.lastBroadcastAt >= 15000
        ) {
          session.lastBroadcastAt = now;
          session.lastLat = evaluation.effectiveLat;
          session.lastLng = evaluation.effectiveLng;
          onUpdateChatLocRef.current?.(targetCode, session.messageId, nextLocation);
        }
      },
      (geoErr) => {
        const msg =
          geoErr.code === 1
            ? 'Location permission was denied. Allow location access in your browser to use ChatLoc.'
            : geoErr.code === 2
            ? 'Current position is unavailable right now.'
            : 'Timed out waiting for a high-accuracy GPS fix.';
        setChatLocError(msg);
        stopChatLocSharing();
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 15000,
      }
    );

    chatLocWatchIdRef.current = watchId;
  }, [activeThread, chatLocThreadCode, isChatLocOn, stopChatLocSharing]);

  const handleStopChatLocByMessage = useCallback(
    (messageId: string) => {
      if (chatLocSessionRef.current?.messageId === messageId) {
        stopChatLocSharing();
        return;
      }
      if (!activeThread) return;
      const msg = activeThread.messages.find((m) => m.id === messageId);
      if (msg?.location && msg.senderCode === profile.code && msg.location.active) {
        onUpdateChatLoc?.(activeThread.code, messageId, {
          ...msg.location,
          active: false,
          updatedAt: Date.now(),
        });
      }
    },
    [activeThread, onUpdateChatLoc, profile.code, stopChatLocSharing]
  );

  const handleRunQuinnGo = useCallback(
    async (messageId: string) => {
      if (!activeThread || quinnGoLoadingMsgId === messageId) return;
      const targetMsg = activeThread.messages.find((m) => m.id === messageId);
      if (!targetMsg?.location) return;

      setQuinnGoLoadingMsgId(messageId);
      setQuinnGoErrors((prev) => {
        const next = { ...prev };
        delete next[messageId];
        return next;
      });

      try {
        const senderIsMe = targetMsg.senderCode === profile.code;
        const senderLabel = senderIsMe ? 'You' : targetMsg.senderName || targetMsg.senderCode;

        const otherLocationMsg = [...activeThread.messages]
          .reverse()
          .find((m) => m.kind === 'location' && m.location && m.senderCode !== targetMsg.senderCode);

        let peerCoords = otherLocationMsg?.location
          ? { lat: otherLocationMsg.location.lat, lng: otherLocationMsg.location.lng }
          : null;
        let peerLabel = otherLocationMsg
          ? otherLocationMsg.senderCode === profile.code
            ? 'You'
            : otherLocationMsg.senderName || otherLocationMsg.senderCode
          : senderIsMe
          ? activeThread.name !== activeThread.code
            ? activeThread.name
            : `Peer ${activeThread.code}`
          : 'You';

        if (!peerCoords && !senderIsMe) {
          peerCoords = await getOneShotCurrentPosition(5500);
          peerLabel = 'You';
        }

        const insight = await fetchQuinnGoInsights({
          senderLabel,
          senderCoords: { lat: targetMsg.location.lat, lng: targetMsg.location.lng },
          peerLabel,
          peerCoords,
        });

        onSaveChatLocQuinnGo?.(activeThread.code, messageId, insight);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reach QuinnGo right now.';
        setQuinnGoErrors((prev) => ({ ...prev, [messageId]: msg }));
      } finally {
        setQuinnGoLoadingMsgId((prev) => (prev === messageId ? null : prev));
      }
    },
    [activeThread, onSaveChatLocQuinnGo, profile.code, quinnGoLoadingMsgId]
  );

  const focusVisibleChatSearchInput = useCallback((selectAll = false) => {
    const headerInput = headerChatSearchInputRef.current;
    const drawerInput = chatSearchInputRef.current;
    const target =
      headerInput && headerInput.offsetParent !== null
        ? headerInput
        : drawerInput && drawerInput.offsetParent !== null
        ? drawerInput
        : headerInput ?? drawerInput;
    if (!target) return;
    target.focus();
    if (selectAll) {
      target.select();
    }
  }, []);

  const handleToggleChatSearch = useCallback(() => {
    setIsChatSearchOpen((prev) => {
      const next = !prev;
      if (next) {
        window.requestAnimationFrame(() => {
          focusVisibleChatSearchInput(true);
        });
      } else {
        setChatSearchQuery('');
        setChatSearchTypeFilter('all');
        setActiveSearchMatchIdx(0);
      }
      return next;
    });
  }, [focusVisibleChatSearchInput]);

  const handleCloseChatSearch = useCallback(() => {
    setIsChatSearchOpen(false);
    setChatSearchQuery('');
    setChatSearchTypeFilter('all');
    setActiveSearchMatchIdx(0);
  }, []);

  const handleResetChatSearchFilters = useCallback(() => {
    setChatSearchQuery('');
    setChatSearchTypeFilter('all');
    setActiveSearchMatchIdx(0);
    window.requestAnimationFrame(() => {
      focusVisibleChatSearchInput(false);
    });
  }, [focusVisibleChatSearchInput]);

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
    if (msg.e2eeStatus === 'key_pending') {
      return 'Encrypted message';
    }
    if (msg.e2eeStatus === 'decrypt_failed') {
      return 'Unable to decrypt message';
    }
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
    if (msg.kind === 'poll' && msg.poll) {
      return `Poll · ${msg.poll.question}`;
    }
    if (msg.kind === 'contact' && msg.sharedCode) {
      return msg.sharedName
        ? `Friend Code · ${msg.sharedName} (${msg.sharedCode})`
        : `Friend Code · ${msg.sharedCode}`;
    }
    return msg.text;
  };

  // Ctrl/Cmd+F focuses the header keyword search input (or opens search drawer on mobile)
  useEffect(() => {
    if (!canMessageActiveThread) return;
    const handleFindShortcut = (ev: globalThis.KeyboardEvent) => {
      if ((ev.metaKey || ev.ctrlKey) && !ev.altKey && ev.key.toLowerCase() === 'f') {
        ev.preventDefault();
        const headerInput = headerChatSearchInputRef.current;
        if (headerInput && headerInput.offsetParent !== null) {
          headerInput.focus();
          headerInput.select();
          return;
        }
        setIsChatSearchOpen(true);
        window.requestAnimationFrame(() => {
          focusVisibleChatSearchInput(true);
        });
      }
    };
    window.addEventListener('keydown', handleFindShortcut);
    return () => window.removeEventListener('keydown', handleFindShortcut);
  }, [canMessageActiveThread, focusVisibleChatSearchInput]);

  // Panic Mode instant wipe key sequence (NO confirmation): Esc -> Esc -> Backspace OR Shift tapped 3x
  useEffect(() => {
    const resetSequences = () => {
      escapeSeqTimestampsRef.current = [];
      shiftTapTimestampsRef.current = [];
      shiftTapCandidateRef.current = false;
    };

    const handlePanicSeqKeyDown = (ev: globalThis.KeyboardEvent) => {
      const now = Date.now();
      if (ev.key === 'Shift') {
        if (!ev.repeat && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
          shiftTapCandidateRef.current = true;
        }
        return;
      }

      shiftTapCandidateRef.current = false;
      shiftTapTimestampsRef.current = [];

      if (ev.key === 'Escape') {
        if (!ev.repeat) {
          const recent = escapeSeqTimestampsRef.current.filter((t) => now - t <= 1500);
          recent.push(now);
          escapeSeqTimestampsRef.current = recent.slice(-3);
        }
        return;
      }

      if (
        (ev.key === 'Backspace' || ev.key === 'Delete') &&
        !ev.repeat &&
        !ev.ctrlKey &&
        !ev.metaKey &&
        !ev.altKey
      ) {
        const recentEscs = escapeSeqTimestampsRef.current.filter((t) => now - t <= 1500);
        if (recentEscs.length >= 2) {
          ev.preventDefault();
          resetSequences();
          executePanicWipeRef.current();
          return;
        }
      }

      if (ev.key !== 'Control' && ev.key !== 'Meta' && ev.key !== 'Alt') {
        escapeSeqTimestampsRef.current = [];
      }
    };

    const handlePanicSeqKeyUp = (ev: globalThis.KeyboardEvent) => {
      if (ev.key !== 'Shift' || !shiftTapCandidateRef.current) return;
      shiftTapCandidateRef.current = false;
      const now = Date.now();
      const recentShifts = shiftTapTimestampsRef.current.filter((t) => now - t <= 1200);
      recentShifts.push(now);
      shiftTapTimestampsRef.current = recentShifts;
      if (recentShifts.length >= 3) {
        resetSequences();
        executePanicWipeRef.current();
      }
    };

    window.addEventListener('keydown', handlePanicSeqKeyDown, true);
    window.addEventListener('keyup', handlePanicSeqKeyUp, true);
    window.addEventListener('blur', resetSequences);
    return () => {
      window.removeEventListener('keydown', handlePanicSeqKeyDown, true);
      window.removeEventListener('keyup', handlePanicSeqKeyUp, true);
      window.removeEventListener('blur', resetSequences);
    };
  }, []);

  // Keep quickCycleIndex bounded if quick messages list is edited
  useEffect(() => {
    setQuickCycleIndex((prev) => {
      if (prev === null) return null;
      if (activeChatQuickMessages.length === 0) return null;
      return prev % activeChatQuickMessages.length;
    });
  }, [activeChatQuickMessages.length]);

  // Press Alt to cycle through quick messages in the active chat composer
  useEffect(() => {
    if (!canSendActiveThread || activeChatQuickMessages.length === 0) {
      altTapCandidateRef.current = false;
      return;
    }

    const canTriggerAltCycle = () => {
      if (
        isCallBlockingSpace ||
        isRecordingRef.current ||
        isStartingRecordingRef.current ||
        isSpaceRecordConfirmOpenRef.current ||
        Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'))
      ) {
        return false;
      }
      const activeEl = document.activeElement;
      if (activeEl && activeEl !== draftInputRef.current) {
        const tag = activeEl.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          (activeEl instanceof HTMLElement && activeEl.isContentEditable)
        ) {
          return false;
        }
      }
      return true;
    };

    const handleAltKeyDown = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === 'Alt') {
        if (
          !ev.repeat &&
          !ev.ctrlKey &&
          !ev.metaKey &&
          !ev.shiftKey &&
          canTriggerAltCycle()
        ) {
          altTapCandidateRef.current = true;
          ev.preventDefault();
        } else {
          altTapCandidateRef.current = false;
        }
        return;
      }
      altTapCandidateRef.current = false;
    };

    const handleAltKeyUp = (ev: globalThis.KeyboardEvent) => {
      if (ev.key !== 'Alt' || !altTapCandidateRef.current) return;
      altTapCandidateRef.current = false;
      if (!canTriggerAltCycle() || activeChatQuickMessages.length === 0) return;
      ev.preventDefault();

      const currentIdx = quickCycleIndexRef.current;
      const nextIdx =
        currentIdx === null ? 0 : (currentIdx + 1) % activeChatQuickMessages.length;
      const nextMsg = activeChatQuickMessages[nextIdx];
      setQuickCycleIndex(nextIdx);
      setDraft(nextMsg);
      window.requestAnimationFrame(() => {
        const el = draftInputRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(nextMsg.length, nextMsg.length);
        }
      });
    };

    const resetAltCandidate = () => {
      altTapCandidateRef.current = false;
    };

    window.addEventListener('keydown', handleAltKeyDown, true);
    window.addEventListener('keyup', handleAltKeyUp, true);
    window.addEventListener('blur', resetAltCandidate);
    return () => {
      window.removeEventListener('keydown', handleAltKeyDown, true);
      window.removeEventListener('keyup', handleAltKeyUp, true);
      window.removeEventListener('blur', resetAltCandidate);
    };
  }, [activeChatQuickMessages, canSendActiveThread, isCallBlockingSpace]);

  // Hold-Spacebar-to-Record keyboard lifecycle (works outside text boxes and on empty composer hold)
  useEffect(() => {
    if (!holdSpaceToRecord || !canMessageActiveThread) {
      if (spaceInEmptyComposerTimerRef.current !== null) {
        window.clearTimeout(spaceInEmptyComposerTimerRef.current);
        spaceInEmptyComposerTimerRef.current = null;
      }
      setIsSpaceRecordConfirmOpen(false);
      if (spaceKeyHeldRef.current && recordingTriggerRef.current === 'spacebar') {
        spaceKeyHeldRef.current = false;
        cancelVoiceRecordingRef.current();
      }
      return;
    }

    const beginSpaceHoldFlow = () => {
      if (isStartingRecordingRef.current || isRecordingRef.current || isSpaceRecordConfirmOpenRef.current) {
        return;
      }
      if (askBeforeSpaceRecordRef.current) {
        spaceKeyHeldRef.current = false;
        setIsSpaceRecordConfirmOpen(true);
        return;
      }
      spaceKeyHeldRef.current = true;
      spaceHoldStartTimeRef.current = Date.now();
      void startVoiceRecordingRef.current({ viaSpacebar: true });
    };

    const clearEmptyComposerHoldTimer = () => {
      if (spaceInEmptyComposerTimerRef.current !== null) {
        window.clearTimeout(spaceInEmptyComposerTimerRef.current);
        spaceInEmptyComposerTimerRef.current = null;
      }
    };

    const handleGlobalKeyDown = (ev: globalThis.KeyboardEvent) => {
      if (isSpaceRecordConfirmOpenRef.current) {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          setIsSpaceRecordConfirmOpen(false);
          return;
        }
        if (ev.key === 'Enter' || ev.key.toLowerCase() === 'y') {
          ev.preventDefault();
          setIsSpaceRecordConfirmOpen(false);
          void startVoiceRecordingRef.current({ viaSpacebar: false });
          return;
        }
        if (ev.code === 'Space' || ev.key === ' ') {
          ev.preventDefault();
          return;
        }
      }

      if (
        ev.key === 'Escape' &&
        (isRecordingRef.current || isStartingRecordingRef.current) &&
        recordingTriggerRef.current === 'spacebar'
      ) {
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
        isCreateGroupOpen ||
        isCreatePollOpen ||
        isGroupMembersOpen ||
        isGroupInviteOpen ||
        isAppSettingsOpen ||
        isChatSettingsOpen ||
        isComposerMenuOpen ||
        isTopRibbonMenuOpen ||
        isEmojiPickerOpen ||
        isGifPickerOpen ||
        isQuickMessagesOpen ||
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
      const composerEl = draftInputRef.current;
      const isFocusedInComposer = Boolean(
        composerEl && (activeEl === composerEl || ev.target === composerEl)
      );

      if (isFocusedInComposer && composerEl) {
        if (composerEl.value.trim().length > 0) {
          return;
        }
        if (ev.repeat) {
          ev.preventDefault();
          clearEmptyComposerHoldTimer();
          setDraft('');
          composerEl.blur();
          beginSpaceHoldFlow();
          return;
        }
        if (spaceInEmptyComposerTimerRef.current === null) {
          spaceInEmptyComposerTimerRef.current = window.setTimeout(() => {
            spaceInEmptyComposerTimerRef.current = null;
            const currentBox = draftInputRef.current;
            if (!currentBox || currentBox.value.trim().length > 0) return;
            setDraft('');
            currentBox.blur();
            beginSpaceHoldFlow();
          }, 220);
        }
        return;
      }

      if (isTextInputElement(activeEl) || isTextInputElement(ev.target)) {
        return;
      }

      const interactiveControl =
        activeEl instanceof HTMLElement
          ? activeEl.closest(
              'button, a[href], summary, [role="button"], [role="switch"], [role="tab"], [role="menuitem"]'
            )
          : null;
      if (
        interactiveControl &&
        !interactiveControl.hasAttribute('data-thread-item') &&
        !interactiveControl.closest('[data-composer-area]')
      ) {
        return;
      }
      if (interactiveControl instanceof HTMLElement && interactiveControl.closest('[data-composer-area]')) {
        interactiveControl.blur();
      }

      ev.preventDefault();
      if (ev.repeat || spaceKeyHeldRef.current) return;

      beginSpaceHoldFlow();
    };

    const finishSpaceHold = () => {
      clearEmptyComposerHoldTimer();
      if (!spaceKeyHeldRef.current) return;
      spaceKeyHeldRef.current = false;
      if (recordingTriggerRef.current !== 'spacebar') return;

      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        const heldMs = Date.now() - spaceHoldStartTimeRef.current;
        if (heldMs < 260) {
          cancelVoiceRecordingRef.current();
        } else {
          stopVoiceRecordingRef.current();
        }
      }
    };

    const handleGlobalKeyUp = (ev: globalThis.KeyboardEvent) => {
      if (ev.code === 'Space' || ev.key === ' ') {
        clearEmptyComposerHoldTimer();
        if (
          recordingTriggerRef.current === 'spacebar' &&
          (isRecordingRef.current || isStartingRecordingRef.current)
        ) {
          ev.preventDefault();
        }
        finishSpaceHold();
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    window.addEventListener('keyup', handleGlobalKeyUp);
    window.addEventListener('blur', finishSpaceHold);
    return () => {
      clearEmptyComposerHoldTimer();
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
    isCreateGroupOpen,
    isCreatePollOpen,
    isGroupMembersOpen,
    isGroupInviteOpen,
    isAppSettingsOpen,
    isChatSettingsOpen,
    isComposerMenuOpen,
    isTopRibbonMenuOpen,
    isEmojiPickerOpen,
    isGifPickerOpen,
    isQuickMessagesOpen,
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
      quinnSmartReply,
      quinnTone: quinnAutoTone,
      quinnContext: quinnAutoScenario,
    });
  };

  const handleSaveAutoMessage = (e: FormEvent) => {
    e.preventDefault();
    const resolvedText = autoDraftText.trim() || defaultAutoMessageText;
    setAutoDraftText(resolvedText);
    onUpdateAutoMessage({
      enabled: autoMessageConfig.enabled,
      text: resolvedText,
      quinnSmartReply,
      quinnTone: quinnAutoTone,
      quinnContext: quinnAutoScenario,
    });
    setAutoSavedNotice(true);
    if (autoSavedTimerRef.current !== null) {
      window.clearTimeout(autoSavedTimerRef.current);
    }
    autoSavedTimerRef.current = window.setTimeout(() => setAutoSavedNotice(false), 1800);
  };

  const handleToggleQuinnSmartReply = () => {
    const nextSmart = !quinnSmartReply;
    setQuinnSmartReply(nextSmart);
    const resolvedText = autoDraftText.trim() || defaultAutoMessageText;
    onUpdateAutoMessage({
      enabled: autoMessageConfig.enabled,
      text: resolvedText,
      quinnSmartReply: nextSmart,
      quinnTone: quinnAutoTone,
      quinnContext: quinnAutoScenario,
    });
  };

  const handleGenerateAutoMessageWithQuinn = async (presetScenario?: string) => {
    if (isGeneratingAutoMsg) return;
    const effectiveScenario = (presetScenario ?? quinnAutoScenario).trim();
    if (presetScenario !== undefined) {
      setQuinnAutoScenario(presetScenario);
    }
    setIsGeneratingAutoMsg(true);
    setQuinnAutoError(null);
    setAutoSavedNotice(false);
    try {
      const res = await fetch('/api/quinn/auto-message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scenario: effectiveScenario,
          tone: quinnAutoTone,
          currentDraft: autoDraftText,
          userName: profile.name,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.message) {
        throw new Error(data.error || 'Quinn could not write an auto-reply right now.');
      }
      setAutoDraftText(data.message.slice(0, 280));
    } catch (err) {
      setQuinnAutoError(
        err instanceof Error ? err.message : 'Unable to reach Quinn right now.'
      );
    } finally {
      setIsGeneratingAutoMsg(false);
    }
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-slate-50 dark:bg-slate-950">
      {/* Top Workspace Header */}
      <header
        className={`relative ${
          isMobileMenuOpen ? 'z-50' : 'z-40'
        } flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900 sm:px-6 sm:py-3`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-3">
          <span className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            Chatter Lite
          </span>
          <span className="hidden h-4 w-px bg-slate-200 dark:bg-slate-700 sm:block" aria-hidden="true" />
          <div
            className="inline-flex min-w-0 items-center gap-0.5"
            onMouseEnter={() => {
              if (profile.mood) setProfileMoodPeek((n) => n + 1);
            }}
          >
            <button
              type="button"
              onClick={() => setIsProfileModalOpen(true)}
              title="Edit display name, profile picture, and mood"
              aria-label="Edit display name, profile picture, and mood"
              className="inline-flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-2 rounded-xl border border-transparent px-1 py-1 sm:px-1.5 transition-colors hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-700 dark:hover:bg-slate-800"
            >
              <UserAvatar name={profile.name} avatar={profile.avatar} size="xs" />
              <span className="hidden max-w-[130px] truncate text-xs font-semibold text-slate-800 dark:text-slate-100 sm:inline">
                {profile.name}
              </span>
              <Pencil className="hidden h-3 w-3 shrink-0 text-slate-400 dark:text-slate-500 sm:inline" />
            </button>
            <MoodBubble
              mood={profile.mood}
              editable
              isOpen={isProfileModalOpen}
              triggerKey={profileMoodPeek}
              size="xs"
              className="min-w-0 max-w-[88px] sm:max-w-[148px]"
              onClick={() => setIsProfileModalOpen(true)}
            />
          </div>
          <button
            type="button"
            onClick={handleCopyMyCode}
            title="Copy your 6-digit Friend Code"
            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] sm:text-xs font-semibold tracking-wider text-slate-900 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 sm:min-h-[34px] sm:px-2.5 whitespace-nowrap shrink-0 tabular-nums"
          >
            <span>{profile.code}</span>
            {copiedMyCode ? (
              <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Copy className="h-3 w-3 text-slate-500 dark:text-slate-400" />
            )}
          </button>
        </div>

        {/* Streamlined Desktop Top-Ribbon Menu */}
        <div className="hidden md:flex items-center gap-2.5 shrink-0">
          {/* Live Connection / No Wi-Fi Indicator */}
          <div
            data-testid="connection-status-indicator"
            className={`flex items-center gap-1.5 text-xs whitespace-nowrap shrink-0 ${
              !isInternetConnected
                ? 'rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 font-semibold text-red-700 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-300'
                : 'pr-1 text-slate-600 dark:text-slate-300'
            }`}
            title={!isInternetConnected ? 'No Wi-Fi / internet connection' : connectionDetail || connectionLabel}
          >
            {!isInternetConnected ? (
              <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <span className={`h-2 w-2 rounded-full ${connectionDotClass}`} aria-hidden="true" />
            )}
            <span className={!isInternetConnected ? 'inline' : 'hidden lg:inline'}>
              {connectionLabel}
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              setIsTopRibbonMenuOpen(false);
              setIsAutoPopoverOpen(false);
              setIsChatSettingsOpen(false);
              setIsPanicConfirmOpen(true);
            }}
            aria-label="Panic Mode — wipe all chats after confirmation"
            title="Panic Mode: wipe all chats after confirmation (Instant shortcut without confirmation: Esc → Esc → Backspace or Shift 3×)"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-900/70 dark:bg-red-950/50 dark:text-red-300 dark:hover:bg-red-950 whitespace-nowrap shrink-0"
          >
            <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden lg:inline">Panic Mode</span>
          </button>

          <div className="relative" data-top-ribbon-menu data-auto-message-popover>
            <button
              type="button"
              onClick={() => {
                setIsTopRibbonMenuOpen((prev) => !prev);
                setIsAutoPopoverOpen(false);
                setIsChatSettingsOpen(false);
              }}
              aria-expanded={isTopRibbonMenuOpen}
              aria-haspopup="menu"
              aria-label="Open workspace options menu"
              title="Options menu (Auto Message, Guard Mode, Theme, Games, App Settings)"
              className={`relative inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                isTopRibbonMenuOpen
                  ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {isTopRibbonMenuOpen ? <X className="h-3.5 w-3.5" /> : <Menu className="h-3.5 w-3.5" />}
              <span>Menu</span>
              {autoMessageConfig.enabled && (
                <span
                  aria-label="Away Auto Message enabled"
                  className="h-2 w-2 rounded-full bg-amber-500 shrink-0"
                />
              )}
              {appPrefs.guardMode && (
                <span
                  aria-label="Guard Mode enabled across all chats"
                  className="h-2 w-2 rounded-full bg-emerald-500 shrink-0"
                />
              )}
            </button>

            {isTopRibbonMenuOpen && (
              <div
                role="menu"
                aria-label="Workspace options"
                className="animate-popover-enter absolute right-0 top-10 z-50 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
              >
                <div className="mb-1 flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Auto Message (Away)
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {autoMessageConfig.enabled ? 'Away auto-reply active' : 'Online to friends'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoMessageConfig.enabled}
                    aria-label="Toggle Away status and Auto Message"
                    onClick={handleToggleAwayMode}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                      autoMessageConfig.enabled
                        ? 'bg-amber-500'
                        : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                        autoMessageConfig.enabled ? 'translate-x-4.5' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>

                <div className="mb-1 flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      <Shield className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span>Guard Mode (All Chats)</span>
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {appPrefs.guardMode ? 'Webcam guard active across all chats' : 'Asks permission to enable'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={appPrefs.guardMode}
                    aria-label="Toggle Guard Mode across all chats"
                    onClick={() => {
                      const next = !appPrefs.guardMode;
                      if (next) setIsTopRibbonMenuOpen(false);
                      handleRequestToggleGuardMode('all', next);
                    }}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                      appPrefs.guardMode
                        ? 'bg-emerald-600'
                        : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                        appPrefs.guardMode ? 'translate-x-4.5' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsTopRibbonMenuOpen(false);
                    setIsAutoPopoverOpen(true);
                    setIsChatSettingsOpen(false);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2.5">
                    <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>Configure Auto Message...</span>
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onToggleDark();
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2.5">
                    {isDark ? (
                      <Sun className="h-4 w-4 text-amber-500 shrink-0" />
                    ) : (
                      <Moon className="h-4 w-4 text-indigo-500 shrink-0" />
                    )}
                    <span>{isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}</span>
                  </span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsTopRibbonMenuOpen(false);
                    setIsGameLibraryOpen(true);
                    setIsAutoPopoverOpen(false);
                    setIsChatSettingsOpen(false);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2.5">
                    <Gamepad2 className="h-4 w-4 text-fuchsia-600 dark:text-fuchsia-400 shrink-0" />
                    <span>Games</span>
                  </span>
                  {!isInternetConnected && (
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                      Offline ready
                    </span>
                  )}
                </button>

                <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsTopRibbonMenuOpen(false);
                    setIsAppSettingsOpen(true);
                    setIsAutoPopoverOpen(false);
                    setIsChatSettingsOpen(false);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2.5">
                    <Settings2 className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>App Settings</span>
                  </span>
                </button>
              </div>
            )}

            {isAutoPopoverOpen && (
              <div
                role="dialog"
                aria-label="Auto Message settings"
                className="animate-popover-enter absolute right-0 top-10 z-50 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-700 dark:bg-slate-900"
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

                  {/* Quinn AI Auto-Message Generator */}
                  <div className="space-y-2 rounded-xl border border-blue-200/80 bg-blue-50/60 p-2.5 dark:border-blue-900/50 dark:bg-blue-950/25">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-800 dark:text-blue-300">
                        <Sparkles className="h-3.5 w-3.5 shrink-0" />
                        <span>Write with Quinn</span>
                      </span>
                      <div className="flex items-center gap-1">
                        {(['friendly', 'brief', 'professional', 'witty'] as const).map((toneOpt) => (
                          <button
                            key={toneOpt}
                            type="button"
                            onClick={() => setQuinnAutoTone(toneOpt)}
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold capitalize transition-colors ${
                              quinnAutoTone === toneOpt
                                ? 'bg-blue-600 text-white'
                                : 'bg-white/90 text-slate-600 hover:bg-white dark:bg-slate-900 dark:text-slate-300'
                            }`}
                          >
                            {toneOpt === 'professional' ? 'Pro' : toneOpt}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1">
                      {(['In a meeting', 'Studying', 'Driving', 'Busy today'] as const).map(
                        (preset) => (
                          <button
                            key={preset}
                            type="button"
                            disabled={isGeneratingAutoMsg}
                            onClick={() => void handleGenerateAutoMessageWithQuinn(preset)}
                            className="rounded-lg border border-blue-200/90 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 transition-colors hover:border-blue-400 hover:text-blue-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-600"
                          >
                            {preset}
                          </button>
                        )
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        maxLength={140}
                        value={quinnAutoScenario}
                        onChange={(e) => {
                          setQuinnAutoScenario(e.target.value);
                          if (quinnAutoError) setQuinnAutoError(null);
                        }}
                        placeholder="Custom note (e.g. out at lunch until 2pm)"
                        aria-label="Custom scenario for Quinn auto message"
                        className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        disabled={isGeneratingAutoMsg}
                        onClick={() => void handleGenerateAutoMessageWithQuinn()}
                        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 dark:bg-blue-600 dark:hover:bg-blue-500 whitespace-nowrap"
                      >
                        <Sparkles className={`h-3 w-3 ${isGeneratingAutoMsg ? 'animate-spin' : ''}`} />
                        <span>{isGeneratingAutoMsg ? 'Writing...' : 'Generate'}</span>
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-blue-200/70 pt-2 dark:border-blue-900/40">
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                          Smart AI Reply when Away
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          Quinn tailors replies to incoming DMs
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={quinnSmartReply}
                        aria-label="Toggle Quinn smart AI auto-reply when away"
                        onClick={handleToggleQuinnSmartReply}
                        className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                          quinnSmartReply ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                            quinnSmartReply ? 'translate-x-4.5' : 'translate-x-0.5'
                          }`}
                        />
                      </button>
                    </div>

                    {quinnAutoError && (
                      <p role="alert" className="text-[11px] font-medium text-red-600 dark:text-red-400">
                        {quinnAutoError}
                      </p>
                    )}
                  </div>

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
        </div>

        {/* Phone No Wi-Fi Badge + Menu Trigger */}
        <div className="flex items-center gap-1.5 md:hidden shrink-0" data-mobile-menu>
          {!isInternetConnected && (
            <span
              data-testid="mobile-no-wifi-indicator"
              title="No Wi-Fi / internet connection"
              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-300 whitespace-nowrap"
            >
              <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>No Wi-Fi</span>
            </span>
          )}
          <button
            type="button"
            data-no-press-scale="true"
            onClick={() => setIsMobileMenuOpen((prev) => !prev)}
            aria-expanded={isMobileMenuOpen}
            aria-controls="mobile-workspace-menu"
            aria-label={isMobileMenuOpen ? 'Close phone menu' : 'Open phone menu'}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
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
            className="animate-drawer-enter absolute inset-x-0 top-full z-50 max-h-[calc(100dvh-4.25rem)] touch-pan-y overscroll-contain overflow-y-auto border-b border-slate-200 bg-white px-4 py-4 shadow-2xl dark:border-slate-800 dark:bg-slate-900 md:hidden"
          >
            <div className="space-y-4">
              {/* Session Identity & Avatar Edit */}
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 dark:border-slate-800 dark:bg-slate-950/70">
                <div className="flex min-w-0 items-center gap-2.5">
                  <UserAvatar name={profile.name} avatar={profile.avatar} size="md" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {profile.name}
                      </p>
                      <MoodBubble
                        mood={profile.mood}
                        editable
                        isOpen={isProfileModalOpen}
                        triggerKey={profileMoodPeek}
                        size="xs"
                        onClick={() => {
                          setIsMobileMenuOpen(false);
                          setIsProfileModalOpen(true);
                        }}
                      />
                    </div>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                      {!isInternetConnected ? (
                        <WifiOff className="h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
                      ) : (
                        <span className={`h-2 w-2 rounded-full ${connectionDotClass}`} aria-hidden="true" />
                      )}
                      <span className={!isInternetConnected ? 'font-semibold text-red-600 dark:text-red-400' : ''}>
                        {connectionLabel}
                      </span>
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
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMobileShowChats(true);
                    onSelectChat(null);
                    setIsMobileMenuOpen(false);
                  }}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <UserCheck className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span className="truncate">Chats ({sortedThreads.length})</span>
                </button>
                <button
                  type="button"
                  disabled={!isInternetConnected}
                  onClick={handleOpenNewChat}
                  title={!isInternetConnected ? 'Requires Wi-Fi / internet connection' : 'Add Contact'}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
                >
                  <MessageSquarePlus className="h-4 w-4 shrink-0" />
                  <span className="truncate">Add Contact</span>
                </button>
                <button
                  type="button"
                  disabled={!isInternetConnected}
                  onClick={handleOpenCreateGroup}
                  title={!isInternetConnected ? 'Requires Wi-Fi / internet connection' : 'Create Group'}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-2.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-950 dark:disabled:border-slate-800 dark:disabled:bg-slate-800 dark:disabled:text-slate-500"
                >
                  <Users className="h-4 w-4 shrink-0" />
                  <span className="truncate">Group</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  setIsGameLibraryOpen(true);
                }}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-fuchsia-200 bg-fuchsia-50 px-3 text-xs font-semibold text-fuchsia-700 hover:bg-fuchsia-100 dark:border-fuchsia-900 dark:bg-fuchsia-950/50 dark:text-fuchsia-300 dark:hover:bg-fuchsia-950"
              >
                <Gamepad2 className="h-4 w-4 shrink-0" />
                <span>Game Library</span>
              </button>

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
                  <form onSubmit={handleSaveAutoMessage} className="animate-panel-enter mt-2.5 space-y-2.5">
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
                    <div className="space-y-2 rounded-xl border border-blue-200/80 bg-blue-50/60 p-2.5 dark:border-blue-900/50 dark:bg-blue-950/25">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-800 dark:text-blue-300">
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>Ask Quinn to write</span>
                        </span>
                        <div className="flex items-center gap-1">
                          {(['friendly', 'brief', 'professional', 'witty'] as const).map((toneOpt) => (
                            <button
                              key={toneOpt}
                              type="button"
                              onClick={() => setQuinnAutoTone(toneOpt)}
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold capitalize ${
                                quinnAutoTone === toneOpt
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-white text-slate-600 dark:bg-slate-900 dark:text-slate-300'
                              }`}
                            >
                              {toneOpt === 'professional' ? 'Pro' : toneOpt}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {(['In a meeting', 'Studying', 'Driving', 'Busy today'] as const).map(
                          (preset) => (
                            <button
                              key={preset}
                              type="button"
                              disabled={isGeneratingAutoMsg}
                              onClick={() => void handleGenerateAutoMessageWithQuinn(preset)}
                              className="rounded-lg border border-blue-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            >
                              {preset}
                            </button>
                          )
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          maxLength={140}
                          value={quinnAutoScenario}
                          onChange={(e) => {
                            setQuinnAutoScenario(e.target.value);
                            if (quinnAutoError) setQuinnAutoError(null);
                          }}
                          placeholder="Custom note for Quinn..."
                          aria-label="Custom scenario for Quinn auto message"
                          className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          disabled={isGeneratingAutoMsg}
                          onClick={() => void handleGenerateAutoMessageWithQuinn()}
                          className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white disabled:opacity-60 dark:bg-blue-600 whitespace-nowrap"
                        >
                          <Sparkles className={`h-3.5 w-3.5 ${isGeneratingAutoMsg ? 'animate-spin' : ''}`} />
                          <span>{isGeneratingAutoMsg ? 'Writing...' : 'Generate'}</span>
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t border-blue-200/70 pt-2 dark:border-blue-900/40">
                        <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                          Smart AI Reply when Away
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={quinnSmartReply}
                          aria-label="Toggle Quinn smart AI auto-reply when away"
                          onClick={handleToggleQuinnSmartReply}
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                            quinnSmartReply ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                              quinnSmartReply ? 'translate-x-4.5' : 'translate-x-0.5'
                            }`}
                          />
                        </button>
                      </div>
                      {quinnAutoError && (
                        <p role="alert" className="text-[11px] font-medium text-red-600 dark:text-red-400">
                          {quinnAutoError}
                        </p>
                      )}
                    </div>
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

              {/* Account & Theme Controls */}
              <div className="space-y-2">
                <button
                  type="button"
                  data-no-press-scale="true"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    setIsAccountModalOpen(true);
                  }}
                  className="ui-press-subtle flex min-h-[44px] w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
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

                {/* App-wide Settings & Quick Controls */}
                <button
                  type="button"
                  data-no-press-scale="true"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    setIsAppSettingsOpen(true);
                  }}
                  className="ui-press-subtle flex min-h-[44px] w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                >
                  <span className="flex items-center gap-2">
                    <Settings2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    <span>App Settings</span>
                  </span>
                  <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                    Voice, layout &amp; calls
                  </span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-no-press-scale="true"
                    onClick={() => {
                      onToggleDark();
                      setIsMobileMenuOpen(false);
                    }}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                    {isDark ? 'Light Mode' : 'Dark Mode'}
                  </button>
                  <button
                    type="button"
                    data-no-press-scale="true"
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

                {/* Guard Mode (All Chats) & Panic Mode Mobile Controls */}
                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      <Shield className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>Guard Mode (All Chats)</span>
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {appPrefs.guardMode ? 'Webcam guard active' : 'Asks permission to enable'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={appPrefs.guardMode}
                    aria-label="Toggle Guard Mode across all chats"
                    onClick={() => {
                      const next = !appPrefs.guardMode;
                      if (next) setIsMobileMenuOpen(false);
                      handleRequestToggleGuardMode('all', next);
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                      appPrefs.guardMode ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                        appPrefs.guardMode ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                <button
                  type="button"
                  data-no-press-scale="true"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    setIsPanicConfirmOpen(true);
                  }}
                  className="ui-press-subtle flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-red-300 bg-red-600 px-3.5 text-xs font-semibold text-white hover:bg-red-700 dark:border-red-800"
                >
                  <ShieldAlert className="h-4 w-4" />
                  <span>Panic Mode · Wipe All Chats</span>
                </button>

                <button
                  type="button"
                  data-no-press-scale="true"
                  onClick={() => {
                    setIsMobileMenuOpen(false);
                    onLeaveSession();
                  }}
                  className="ui-press-subtle flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50/70 px-3.5 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70"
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
          className="animate-backdrop-enter fixed inset-0 z-30 bg-slate-950/45 md:hidden"
          aria-hidden="true"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      <AccountPasswordModal
        isOpen={isAccountModalOpen}
        onClose={() => setIsAccountModalOpen(false)}
        profile={profile}
        autoMessageConfig={autoMessageConfig}
        accountCode={accountCode}
        authToken={authToken}
        quinnSettings={quinnSettings}
        onAccountAuthenticated={onAccountAuthenticated}
        onAccountUpdated={onAccountUpdated}
        onTokenRefreshed={onTokenRefreshed}
      />

      <ProfileSettingsModal
        isOpen={isProfileModalOpen}
        profile={profile}
        quinnSettings={quinnSettings}
        onClose={() => setIsProfileModalOpen(false)}
        onSaveProfile={onUpdateProfile}
      />

      <CreateGroupModal
        isOpen={isCreateGroupOpen}
        profile={profile}
        existingContacts={acceptedDirectContacts}
        categoryOptions={groupCategoryOptions}
        onClose={() => setIsCreateGroupOpen(false)}
        onCreateGroup={async (payload) => {
          const createdGroupId = await onCreateGroup(payload);
          if (createdGroupId && payload.categoryId) {
            handleAssignThreadCategory(createdGroupId, payload.categoryId);
          }
          setMobileShowChats(false);
        }}
        onJoinGroupByInvite={async (token) => {
          await onJoinGroupByInvite(token);
          setMobileShowChats(false);
        }}
      />

      <ManageCategoriesModal
        isOpen={isManageCategoriesOpen}
        categories={allCategories}
        threads={Object.values(threads).sort((a, b) => b.lastActivity - a.lastActivity)}
        assignments={categoryPrefs.assignments}
        initialScope={categoryPrefs.typeFilter}
        onClose={() => setIsManageCategoriesOpen(false)}
        onCreateCategory={handleCreateCategory}
        onDeleteCustomCategory={handleDeleteCustomCategory}
        onAssignThreadCategory={handleAssignThreadCategory}
      />

      {activeThread?.isGroup && (
        <GroupInviteModal
          isOpen={isGroupInviteOpen}
          groupId={activeThread.code}
          groupName={activeThread.name}
          memberCount={activeThread.members?.length ?? 1}
          defaultHistoryPolicy={activeThread.historyPolicy}
          onClose={() => setIsGroupInviteOpen(false)}
          onFetchInvite={onFetchGroupInvite}
          onCreateInvite={onCreateGroupInvite}
          onRevokeInvite={onRevokeGroupInvite}
        />
      )}

      {activeThread?.isGroup && (
        <CreatePollModal
          isOpen={isCreatePollOpen}
          groupName={activeThread.name}
          onClose={() => setIsCreatePollOpen(false)}
          onCreatePoll={(poll) => onSendPollMessage(activeThread.code, poll)}
        />
      )}

      {isGameLibraryOpen && (
        <Suspense fallback={null}>
          <LazyGameLibrary onClose={() => setIsGameLibraryOpen(false)} />
        </Suspense>
      )}

      <AppSettingsModal
        isOpen={isAppSettingsOpen}
        profile={profile}
        accountCode={accountCode}
        authToken={authToken}
        autoMessageConfig={autoMessageConfig}
        isDark={isDark}
        compactMode={compactMode}
        isFullscreen={isFullscreen}
        appPrefs={appPrefs}
        blockedCodes={blockedCodes}
        threads={threads}
        onClose={() => setIsAppSettingsOpen(false)}
        onOpenProfileModal={() => setIsProfileModalOpen(true)}
        onOpenAccountModal={() => setIsAccountModalOpen(true)}
        onOpenAutoMessage={() => setIsAutoPopoverOpen(true)}
        onOpenQuinnControls={() => {
          setIsAppSettingsOpen(false);
          onOpenQuinnControls();
        }}
        onToggleAwayMode={handleToggleAwayMode}
        onToggleDark={onToggleDark}
        onToggleCompactMode={onToggleCompactMode}
        onToggleFullscreen={onToggleFullscreen}
        onUpdateAppPref={handleUpdateAppPref}
        onUpdateAppPrefs={handleUpdateAppPrefs}
        onRequestToggleGuardMode={(nextEnabled) =>
          handleRequestToggleGuardMode('all', nextEnabled)
        }
        onRequestPanicMode={() => setIsPanicConfirmOpen(true)}
        onBlockNumber={onBlockNumber}
        onUnblockNumber={onUnblockNumber}
        onLeaveSession={onLeaveSession}
      />

      {/* Guard Mode Enable Permission Modal */}
      {pendingGuardPermission && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Enable Guard Mode permission"
          className="animate-backdrop-enter fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPendingGuardPermission(null);
          }}
        >
          <div className="animate-overlay-enter w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                <Shield className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Enable Guard Mode?
                </h3>
                <p className="mt-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  {pendingGuardPermission.scope === 'all'
                    ? 'Applies across all chats'
                    : `Applies to ${pendingGuardPermission.chatName}`}
                </p>
              </div>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Guard Mode requests local webcam access to detect if someone else is looking over your shoulder at the screen. Everything stays in your browser—no video is recorded or sent anywhere, and you can turn Guard Mode off anytime with one click and no confirmation.
            </p>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingGuardPermission(null)}
                className="inline-flex min-h-[40px] items-center rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                autoFocus
                onClick={handleConfirmGuardPermission}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>Allow Webcam &amp; Enable</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Panic Mode Confirmation Modal */}
      {isPanicConfirmOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirm Panic Mode"
          className="animate-backdrop-enter fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setIsPanicConfirmOpen(false);
          }}
        >
          <div className="animate-overlay-enter w-full max-w-md rounded-2xl border border-red-200 bg-white p-5 shadow-2xl dark:border-red-900/60 dark:bg-slate-900">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600 dark:bg-red-950/70 dark:text-red-400">
                <ShieldAlert className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Activate Panic Mode?
                </h3>
                <p className="mt-0.5 text-xs font-medium text-red-600 dark:text-red-400">
                  This will wipe all chats immediately
                </p>
              </div>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              All active conversations, messages, drafts, scheduled messages, incoming requests, and per-chat customizations will be cleared right away.
            </p>

            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                Instant wipe without confirmation:
              </span>{' '}
              press{' '}
              <kbd className="rounded border border-slate-300 bg-white px-1 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800">
                Esc
              </kbd>{' '}
              →{' '}
              <kbd className="rounded border border-slate-300 bg-white px-1 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800">
                Esc
              </kbd>{' '}
              →{' '}
              <kbd className="rounded border border-slate-300 bg-white px-1 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800">
                Backspace
              </kbd>{' '}
              or tap{' '}
              <kbd className="rounded border border-slate-300 bg-white px-1 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800">
                Shift
              </kbd>{' '}
              3×.
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsPanicConfirmOpen(false)}
                className="inline-flex min-h-[40px] items-center rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                autoFocus
                onClick={executePanicWipe}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-red-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-red-700"
              >
                <Trash2 className="h-4 w-4" />
                <span>Wipe All Chats</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Call Overlay & Incoming Call Banner */}
      {callSession && (() => {
        const callOverride = perChatOverrides[callSession.peerCode];
        const { resolved: effectiveCallSettings } = resolveEffectiveChatSettings(
          compactMode,
          appPrefs,
          callOverride
        );
        const activeRingtoneDef = getRingtoneById(effectiveCallSettings.ringtoneId);
        return (
          <CallOverlay
            session={callSession}
            selfName={profile.name}
            selfAvatar={profile.avatar}
            peerAvatar={threads[callSession.peerCode]?.avatar}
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
            showPfpWhenVideoOff={effectiveCallSettings.showPfpWhenVideoOff}
            autoMinimizeOnSwitch={effectiveCallSettings.autoMinimizeOnSwitch}
            keepVoiceBarOnSwitch={effectiveCallSettings.keepVoiceBarOnSwitch}
            ringtoneName={activeRingtoneDef.name}
            isRingtoneSilent={activeRingtoneDef.id === 'silent'}
            isRingtoneMuted={isCallRingtoneMuted}
            isRingtoneBlocked={isCallRingtoneBlocked}
            onToggleMuteRingtone={() => setIsCallRingtoneMuted((prev) => !prev)}
            onUnlockRingtoneAudio={() => {
              void unlockRingtoneAudio().then((unlocked) => {
                if (unlocked) {
                  setIsCallRingtoneBlocked(false);
                  setRingtoneUnlockNonce((n) => n + 1);
                }
              });
            }}
            onToggleShowPfpWhenVideoOff={() => {
              const next = !effectiveCallSettings.showPfpWhenVideoOff;
              if (callOverride?.showPfpWhenVideoOff !== undefined) {
                handleUpdateChatSetting(callSession.peerCode, 'showPfpWhenVideoOff', next);
              } else {
                handleUpdateAppPref('showPfpWhenVideoOff', next);
              }
            }}
            onToggleAutoMinimizeOnSwitch={() => {
              const next = !effectiveCallSettings.autoMinimizeOnSwitch;
              if (callOverride?.autoMinimizeOnSwitch !== undefined) {
                handleUpdateChatSetting(callSession.peerCode, 'autoMinimizeOnSwitch', next);
              } else {
                handleUpdateAppPref('autoMinimizeOnSwitch', next);
              }
            }}
            onToggleKeepVoiceBarOnSwitch={() => {
              const next = !effectiveCallSettings.keepVoiceBarOnSwitch;
              if (callOverride?.keepVoiceBarOnSwitch !== undefined) {
                handleUpdateChatSetting(callSession.peerCode, 'keepVoiceBarOnSwitch', next);
              } else {
                handleUpdateAppPref('keepVoiceBarOnSwitch', next);
              }
            }}
            onToggleFullscreen={onToggleFullscreen}
            onAccept={onAcceptCall}
            onDecline={onDeclineCall}
            onEndCall={onEndCall}
            onToggleMute={onToggleMute}
            onToggleCamera={onToggleCamera}
            onSwitchAudioDevice={onSwitchAudioDevice}
            onSwitchVideoDevice={onSwitchVideoDevice}
            screenShare={screenShare}
            onSendReaction={onSendCallReaction}
          />
        );
      })()}

      {/* Offline Internet Banner (shown while user is actively viewing this tab) */}
      {!isInternetConnected && isPageVisible && (
        <div
          role="alert"
          aria-live="assertive"
          className="animate-banner-enter shrink-0 border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-900 dark:border-red-900/80 dark:bg-red-950/70 dark:text-red-100 sm:px-6"
        >
          <div className="mx-auto flex items-center justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-2 font-medium">
              <WifiOff className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
              <span className="truncate sm:whitespace-normal">
                No Wi-Fi — you&apos;re not connected to the internet
                <span className="hidden sm:inline font-normal text-red-800/90 dark:text-red-200/90">
                  {' '}— you can still play Games while New Chat and Group buttons are paused.
                </span>
              </span>
            </div>
            <span className="shrink-0 text-[11px] font-semibold text-red-700 dark:text-red-300 whitespace-nowrap">
              No Wi-Fi
            </span>
          </div>
        </div>
      )}

      {/* Call Status Notice */}
      {callNotice && (
        <div
          role="status"
          className="animate-banner-enter shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/50 dark:text-amber-200 sm:px-6"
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
          className="animate-banner-enter shrink-0 border-b border-blue-200 bg-blue-50 px-4 py-3 dark:border-blue-900/80 dark:bg-blue-950/60 sm:px-6"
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
          <div className="flex items-center justify-end gap-2 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
            <div className="grid w-full grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!isInternetConnected}
                onClick={handleOpenCreateGroup}
                title={
                  !isInternetConnected
                    ? 'Requires Wi-Fi / internet connection'
                    : 'Create a permanent group chat'
                }
                className="group inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:disabled:border-slate-800 dark:disabled:bg-slate-800/60 dark:disabled:text-slate-500 sm:min-h-[34px] whitespace-nowrap"
              >
                <Users className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 group-disabled:text-slate-400 dark:group-disabled:text-slate-500" />
                <span>Group</span>
              </button>
              <button
                type="button"
                disabled={!isInternetConnected}
                onClick={handleOpenNewChat}
                title={!isInternetConnected ? 'Requires Wi-Fi / internet connection' : 'Start a new chat'}
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white dark:disabled:bg-slate-800 dark:disabled:text-slate-500 sm:min-h-[34px] whitespace-nowrap"
              >
                <MessageSquarePlus className="h-3.5 w-3.5" />
                New Chat
              </button>
            </div>
          </div>

          <div className="space-y-2 border-b border-slate-100 px-3 py-2.5 dark:border-slate-800">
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

            {/* Type Tabs: All | Contacts | Groups */}
            <div
              role="tablist"
              aria-label="Filter by contacts or groups"
              className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-950"
            >
              {(
                [
                  { id: 'all', label: 'All', count: threadScopeCounts.all },
                  { id: 'contacts', label: 'Contacts', count: threadScopeCounts.contacts },
                  { id: 'groups', label: 'Groups', count: threadScopeCounts.groups },
                ] as const
              ).map((tab) => {
                const active = categoryPrefs.typeFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      updateCategoryPrefs((prev) => {
                        const nextAllowed = getCategoriesForScope(allCategories, tab.id);
                        const isFilterStillValid =
                          prev.categoryFilter === 'all' ||
                          prev.categoryFilter === 'uncategorized' ||
                          nextAllowed.some((c) => c.id === prev.categoryFilter);
                        return {
                          ...prev,
                          typeFilter: tab.id,
                          categoryFilter: isFilterStillValid ? prev.categoryFilter : 'all',
                        };
                      });
                    }}
                    className={`inline-flex items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className="font-mono text-[10px] opacity-70 tabular-nums">{tab.count}</span>
                  </button>
                );
              })}
            </div>

            {/* Category Filter + Group by Category + Manage */}
            <div className="flex items-center gap-1.5">
              <select
                value={categoryPrefs.categoryFilter}
                aria-label="Filter chats by category"
                onChange={(e) =>
                  updateCategoryPrefs((prev) => ({
                    ...prev,
                    categoryFilter: e.target.value,
                  }))
                }
                className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="all">
                  {categoryPrefs.typeFilter === 'contacts'
                    ? 'All Contact Categories'
                    : categoryPrefs.typeFilter === 'groups'
                    ? 'All Group Categories'
                    : 'All Categories'}
                </option>
                {visibleSidebarCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
                <option value="uncategorized">Uncategorized</option>
              </select>

              <button
                type="button"
                aria-pressed={categoryPrefs.groupByCategory}
                title={
                  categoryPrefs.groupByCategory
                    ? 'Switch to flat list sorted by recent activity'
                    : 'Group list by category'
                }
                onClick={() =>
                  updateCategoryPrefs((prev) => ({
                    ...prev,
                    groupByCategory: !prev.groupByCategory,
                  }))
                }
                className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors ${
                  categoryPrefs.groupByCategory
                    ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                <Layers className="h-3 w-3" />
                <span className="hidden sm:inline">Group</span>
              </button>

              <button
                type="button"
                title="Manage & assign contact and group categories"
                aria-label="Manage categories"
                onClick={() => setIsManageCategoriesOpen(true)}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <FolderKanban className="h-3 w-3 text-blue-600 dark:text-blue-400" />
              </button>
            </div>
          </div>

          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {sidebarFilteredThreads.length === 0 ? (
              searchQuery.trim() ||
              categoryPrefs.typeFilter !== 'all' ||
              categoryPrefs.categoryFilter !== 'all' ? (
                <div className="flex h-full flex-col items-center justify-center px-6 py-10 text-center">
                  <Search className="h-7 w-7 text-slate-300 dark:text-slate-600" />
                  <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-200">
                    No matching chats
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    {searchQuery.trim()
                      ? `No conversations match "${searchQuery.trim()}" in the current filter.`
                      : 'No conversations in this category filter yet.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      updateCategoryPrefs((prev) => ({
                        ...prev,
                        typeFilter: 'all',
                        categoryFilter: 'all',
                      }));
                    }}
                    className="mt-3 inline-flex min-h-[40px] items-center rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:min-h-[34px] whitespace-nowrap"
                  >
                    Reset filters
                  </button>
                </div>
              ) : (
                <div className="flex h-full flex-col items-center justify-center px-6 py-10 text-center">
                  <UserPlus className="h-7 w-7 text-slate-300 dark:text-slate-600" />
                  <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-200">No active chats yet</p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    Enter a friend&apos;s 6-digit numeric code or create a permanent group chat.
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      disabled={!isInternetConnected}
                      onClick={handleOpenNewChat}
                      title={!isInternetConnected ? 'Requires Wi-Fi / internet connection' : 'Add Contact'}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 sm:min-h-[40px] whitespace-nowrap"
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" />
                      Add Contact
                    </button>
                    <button
                      type="button"
                      disabled={!isInternetConnected}
                      onClick={handleOpenCreateGroup}
                      title={!isInternetConnected ? 'Requires Wi-Fi / internet connection' : 'Create Group'}
                      className="group inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:disabled:border-slate-800 dark:disabled:bg-slate-800/60 dark:disabled:text-slate-500 sm:min-h-[40px] whitespace-nowrap"
                    >
                      <Users className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 group-disabled:text-slate-400 dark:group-disabled:text-slate-500" />
                      Create Group
                    </button>
                  </div>
                </div>
              )
            ) : categoryPrefs.groupByCategory ? (
              groupedSidebarSections.map((section) => {
                const isCollapsed = categoryPrefs.collapsedSections.includes(section.key);
                const dotClass = section.category
                  ? CATEGORY_COLOR_META[section.category.color].dotClass
                  : 'bg-slate-400 dark:bg-slate-500';
                return (
                  <div key={section.key} className="divide-y divide-slate-100 dark:divide-slate-800">
                    <button
                      type="button"
                      onClick={() => handleToggleSectionCollapse(section.key)}
                      aria-expanded={!isCollapsed}
                      className="flex w-full items-center justify-between gap-2 bg-slate-50/90 px-4 py-2 text-left text-[11px] font-semibold text-slate-600 transition-colors hover:bg-slate-100 dark:bg-slate-950/60 dark:text-slate-300 dark:hover:bg-slate-800/70"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} />
                        <span className="truncate">{section.title}</span>
                        <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">
                          ({section.threads.length})
                        </span>
                      </span>
                      {isCollapsed ? (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      ) : (
                        <ChevronUp className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      )}
                    </button>
                    {!isCollapsed &&
                      section.threads.map((thread) => (
                        <ThreadSidebarItem
                          key={thread.code}
                          thread={thread}
                          isSelected={thread.code === activeChatCode}
                          isPinned={pinnedCodeSet.has(thread.code)}
                          isBlocked={blockedCodes.includes(thread.code)}
                          scheduledCount={scheduledCountByCode[thread.code] ?? 0}
                          category={categoryById[categoryPrefs.assignments[thread.code] ?? '']}
                          myCode={profile.code}
                          onSelect={handleSelectThread}
                          onTogglePin={handleTogglePinThread}
                        />
                      ))}
                  </div>
                );
              })
            ) : (
              (() => {
                const pinnedThreads = sidebarFilteredThreads.filter((t) =>
                  pinnedCodeSet.has(t.code)
                );
                const unpinnedThreads = sidebarFilteredThreads.filter(
                  (t) => !pinnedCodeSet.has(t.code)
                );
                if (pinnedThreads.length === 0) {
                  return unpinnedThreads.map((thread) => (
                    <ThreadSidebarItem
                      key={thread.code}
                      thread={thread}
                      isSelected={thread.code === activeChatCode}
                      isPinned={false}
                      isBlocked={blockedCodes.includes(thread.code)}
                      scheduledCount={scheduledCountByCode[thread.code] ?? 0}
                      category={categoryById[categoryPrefs.assignments[thread.code] ?? '']}
                      myCode={profile.code}
                      onSelect={handleSelectThread}
                      onTogglePin={handleTogglePinThread}
                    />
                  ));
                }
                return (
                  <>
                    <div className="flex items-center justify-between bg-amber-50/70 px-4 py-1.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                      <span className="inline-flex items-center gap-1.5">
                        <Pin className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>Pinned</span>
                      </span>
                      <span className="font-mono text-[10px] opacity-80 tabular-nums">
                        {pinnedThreads.length}
                      </span>
                    </div>
                    {pinnedThreads.map((thread) => (
                      <ThreadSidebarItem
                        key={thread.code}
                        thread={thread}
                        isSelected={thread.code === activeChatCode}
                        isPinned={true}
                        isBlocked={blockedCodes.includes(thread.code)}
                        scheduledCount={scheduledCountByCode[thread.code] ?? 0}
                        category={categoryById[categoryPrefs.assignments[thread.code] ?? '']}
                        myCode={profile.code}
                        onSelect={handleSelectThread}
                        onTogglePin={handleTogglePinThread}
                      />
                    ))}
                    {unpinnedThreads.length > 0 && (
                      <>
                        <div className="flex items-center justify-between bg-slate-50/90 px-4 py-1.5 text-[11px] font-semibold text-slate-500 dark:bg-slate-950/60 dark:text-slate-400">
                          <span>All Chats</span>
                          <span className="font-mono text-[10px] opacity-80 tabular-nums">
                            {unpinnedThreads.length}
                          </span>
                        </div>
                        {unpinnedThreads.map((thread) => (
                          <ThreadSidebarItem
                            key={thread.code}
                            thread={thread}
                            isSelected={thread.code === activeChatCode}
                            isPinned={false}
                            isBlocked={blockedCodes.includes(thread.code)}
                            scheduledCount={scheduledCountByCode[thread.code] ?? 0}
                            category={categoryById[categoryPrefs.assignments[thread.code] ?? '']}
                            myCode={profile.code}
                            onSelect={handleSelectThread}
                            onTogglePin={handleTogglePinThread}
                          />
                        ))}
                      </>
                    )}
                  </>
                );
              })()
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
          } relative min-w-0 flex-1 flex-col overflow-hidden bg-slate-50 dark:bg-slate-950`}
        >
          <BackgroundDoodles
            enabled={appPrefs.doodlesEnabled}
            density={appPrefs.doodleDensity}
            motion={appPrefs.doodleMotion}
            hue={appPrefs.doodleHue}
            saturation={appPrefs.doodleSaturation}
          />
          {panicWipeNotice && (
            <div
              role="status"
              aria-live="polite"
              className="animate-banner-enter relative z-20 flex shrink-0 items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50/95 px-4 py-2 text-xs font-medium text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-200 sm:px-6"
            >
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>{panicWipeNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setPanicWipeNotice(null)}
                aria-label="Dismiss wipe confirmation"
                className="inline-flex h-6 w-6 items-center justify-center rounded-md text-emerald-700 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {!canMessageActiveThread &&
            shoulderGuardEnabled &&
            (shoulderGuard.isAlertActive || shoulderGuard.errorMessage) && (
              <div
                role="status"
                className={`animate-banner-enter relative z-20 shrink-0 border-b px-4 py-2 sm:px-6 ${
                  shoulderGuard.isAlertActive
                    ? 'border-red-200 bg-red-50/95 dark:border-red-900/60 dark:bg-red-950/45'
                    : 'border-amber-200 bg-amber-50/90 dark:border-amber-900/50 dark:bg-amber-950/35'
                }`}
              >
                <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <ShieldAlert
                      className={`h-4 w-4 shrink-0 ${
                        shoulderGuard.isAlertActive
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    />
                    <p className="text-xs font-medium text-slate-800 dark:text-slate-100">
                      {shoulderGuard.isAlertActive
                        ? `Guard Mode alert: someone may be looking at your screen (${shoulderGuard.extraViewerCount} extra ${
                            shoulderGuard.extraViewerCount === 1 ? 'person' : 'people'
                          } detected locally).`
                        : shoulderGuard.errorMessage}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {shoulderGuard.isAlertActive && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setIsPrivacyCurtainOn(true);
                            shoulderGuard.dismissAlert();
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded-lg bg-red-600 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-red-700 whitespace-nowrap"
                        >
                          <EyeOff className="h-3 w-3" />
                          <span>Hide Screen</span>
                        </button>
                        <button
                          type="button"
                          onClick={shoulderGuard.dismissAlert}
                          className="inline-flex h-7 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                        >
                          Dismiss
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRequestToggleGuardMode('all', false)}
                      className="inline-flex h-7 items-center rounded-lg px-2 text-[11px] font-medium text-slate-600 hover:bg-black/5 dark:text-slate-300 dark:hover:bg-white/10 whitespace-nowrap"
                    >
                      Turn Off
                    </button>
                  </div>
                </div>
              </div>
            )}
          {!activeThread ? (
            <>
            <div className={`relative z-10 flex flex-1 items-center justify-center overflow-y-auto p-6 transition-[filter] duration-200 ${isPrivacyCurtainOn ? 'blur-md select-none pointer-events-none' : ''}`}>
              <div className="animate-panel-enter w-full max-w-xl space-y-6">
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
                    </div>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    Share this 6-digit code with someone else to start a private chat.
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
                          disabled={!isInternetConnected}
                          title={!isInternetConnected ? 'Requires Wi-Fi / internet connection' : 'Send connection request'}
                          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 whitespace-nowrap shrink-0"
                        >
                          Connect
                        </button>
                      </div>
                    </div>

                    {contactCategoryOptions.length > 0 && (
                      <div className="flex items-center gap-2.5">
                        <label
                          htmlFor="new-chat-category-select"
                          className="shrink-0 text-xs font-medium text-slate-500 dark:text-slate-400"
                        >
                          Category (optional):
                        </label>
                        <select
                          id="new-chat-category-select"
                          value={newChatCategoryId}
                          onChange={(e) => setNewChatCategoryId(e.target.value)}
                          className="w-44 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        >
                          <option value="">Uncategorized</option>
                          {contactCategoryOptions.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {isKeypadMode && (
                      <NumericKeypad
                        value={friendCodeInput}
                        onChange={(nextVal) => {
                          setFriendCodeInput(nextVal);
                          if (connectError) setConnectError(null);
                        }}
                        label="Friend Code Keypad"
                        onDone={() => setIsKeypadMode(false)}
                        doneLabel="Hide Keypad"
                      />
                    )}

                    {connectError && (
                      <p role="alert" className="animate-banner-enter text-xs font-medium text-red-600 dark:text-red-400">
                        {connectError}
                      </p>
                    )}
                  </form>
                </section>
              </div>
            </div>
            {isPrivacyCurtainOn && !activeThread && (
              <div className="pointer-events-auto absolute inset-x-0 bottom-8 z-20 flex justify-center px-4">
                <button
                  type="button"
                  onClick={() => setIsPrivacyCurtainOn(false)}
                  className="animate-panel-enter inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white/95 px-4 py-2.5 text-xs font-semibold text-slate-900 shadow-lg backdrop-blur-xs transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100 dark:hover:bg-slate-800"
                >
                  <Eye className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  <span>Privacy Curtain Active · Click to Reveal</span>
                </button>
              </div>
            )}
            </>
          ) : (
            /* Active 1-on-1 Chat Interface */
            <>
              {/* Chat Header */}
              <div className="relative z-20 flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-3 dark:border-slate-800 dark:bg-slate-900 sm:gap-3 sm:px-6 sm:py-3.5">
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

                  {activeThread.isGroup ? (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-700 dark:bg-blue-950/80 dark:text-blue-300">
                      <Users className="h-5 w-5" aria-hidden="true" />
                    </div>
                  ) : (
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
                  )}

                  <div
                    className="min-w-0 flex-1"
                    onMouseEnter={() => {
                      if (!activeThread.isGroup && !isActiveBlocked && activeThread.mood) {
                        setPeerMoodPeek((n) => n + 1);
                      }
                    }}
                  >
                    <div className="flex items-center gap-2">
                      <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {activeThread.isGroup
                          ? activeThread.name
                          : activeThread.name !== activeThread.code
                          ? activeThread.name
                          : `Peer ${activeThread.code}`}
                      </h2>
                      <span className="hidden shrink-0 font-mono text-xs text-slate-400 dark:text-slate-500 sm:inline tabular-nums">
                        {activeThread.code}
                      </span>
                      {!activeThread.isGroup && !isActiveBlocked && activeThread.mood && (
                        <MoodBubble
                          mood={activeThread.mood}
                          triggerKey={`${activeThread.code}:${peerMoodPeek}`}
                          size="xs"
                          className="max-w-[115px] sm:max-w-[150px]"
                        />
                      )}
                    </div>
                    {activeThread.isGroup ? (
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                        {activeThread.isTyping && (
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500 animate-pulse"
                            aria-hidden="true"
                          />
                        )}
                        <span
                          className={`truncate ${
                            activeThread.isTyping
                              ? 'font-medium text-blue-600 dark:text-blue-400'
                              : ''
                          }`}
                        >
                          {activeThread.isTyping
                            ? formatTypingStatusLabel(activeThread)
                            : `${activeThread.members?.length ?? 1} ${
                                (activeThread.members?.length ?? 1) === 1 ? 'member' : 'members'
                              } · Permanent Group`}
                        </span>
                        <span aria-hidden="true">·</span>
                        <div className="relative shrink-0" data-e2ee-popover>
                          <button
                            type="button"
                            onClick={() => {
                              setIsE2EEPopoverOpen((prev) => !prev);
                              setIsGroupMembersOpen(false);
                              setIsChatSettingsOpen(false);
                              setIsAutoPopoverOpen(false);
                            }}
                            aria-expanded={isE2EEPopoverOpen}
                            aria-haspopup="dialog"
                            title="View group encryption info"
                            className="inline-flex items-center gap-1 font-medium text-emerald-700 transition-colors hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
                          >
                            <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span className="hidden sm:inline">E2EE</span>
                          </button>
                          {isE2EEPopoverOpen && (
                              <div
                              role="dialog"
                              aria-label="Group encryption verification"
                              className="animate-popover-enter fixed inset-x-3 top-24 z-50 w-auto max-w-sm rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-xl dark:border-slate-700 dark:bg-slate-900 sm:absolute sm:inset-x-auto sm:left-0 sm:top-6 sm:w-80"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                                  <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                  <span>End-to-End Encrypted Group</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setIsE2EEPopoverOpen(false)}
                                  aria-label="Close encryption details"
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                              <p className="mt-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                                All text, voice notes, images, videos, and files are encrypted in your browser using a 256-bit AES-GCM group key wrapped individually for each member.
                              </p>
                              <p className="mt-2 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                {Object.keys(activeThread.wrappedKeys ?? {}).length} of{' '}
                                {activeThread.members?.length ?? 1} members hold wrapped room keys
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs">
                        {isActiveBlocked ? (
                          <span className="inline-flex items-center gap-1 font-medium text-red-600 dark:text-red-400">
                            <Ban className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>Blocked</span>
                          </span>
                        ) : (
                          <>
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
                                ? formatTypingStatusLabel(activeThread)
                                : activePresence === 'online'
                                ? 'Online'
                                : activePresence === 'away'
                                ? 'Away'
                                : 'Offline'}
                            </span>
                          </>
                        )}
                        {canMessageActiveThread && (
                          <>
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                              ·
                            </span>
                            <div className="relative shrink-0" data-e2ee-popover>
                              <button
                                type="button"
                                onClick={() => {
                                  setIsE2EEPopoverOpen((prev) => !prev);
                                  setIsGroupMembersOpen(false);
                                  setIsChatSettingsOpen(false);
                                  setIsAutoPopoverOpen(false);
                                }}
                                aria-expanded={isE2EEPopoverOpen}
                                aria-haspopup="dialog"
                                title={
                                  activeThread.peerPublicKey
                                    ? 'View encryption safety number'
                                    : 'Waiting for peer encryption key'
                                }
                                className={`inline-flex items-center gap-1 font-medium transition-colors ${
                                  activeThread.peerPublicKey
                                    ? 'text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300'
                                    : 'text-amber-700 hover:text-amber-800 dark:text-amber-400 dark:hover:text-amber-300'
                                }`}
                              >
                                {activeThread.peerPublicKey ? (
                                  <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                                ) : (
                                  <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
                                )}
                                <span className="hidden sm:inline">
                                  {activeThread.peerPublicKey ? 'Encrypted' : 'Pending key'}
                                </span>
                              </button>

                              {isE2EEPopoverOpen && (
                                <div
                                  role="dialog"
                                  aria-label="Encryption safety number verification"
                                  className="animate-popover-enter fixed inset-x-3 top-24 z-50 w-auto max-w-sm rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-xl dark:border-slate-700 dark:bg-slate-900 sm:absolute sm:inset-x-auto sm:left-0 sm:top-6 sm:w-80"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                                      {activeThread.peerPublicKey ? (
                                        <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                                      ) : (
                                        <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                                      )}
                                      <span>End-to-End Encryption</span>
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => setIsE2EEPopoverOpen(false)}
                                      aria-label="Close safety number"
                                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  </div>

                                  {activeThread.peerPublicKey ? (
                                    <>
                                      <p className="mt-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                                        Messages, media, and files use ECDH P-256 + AES-256-GCM. Compare this 60-digit safety number with{' '}
                                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                                          {activeThread.name !== activeThread.code
                                            ? activeThread.name
                                            : activeThread.code}
                                        </span>{' '}
                                        to verify your keys:
                                      </p>
                                      <pre className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-center font-mono text-[11px] font-semibold tracking-wider text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">
                                        {safetyFingerprint || 'Calculating...'}
                                      </pre>
                                    </>
                                  ) : (
                                    <>
                                      <p className="mt-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                                        Waiting for this friend&apos;s public encryption key before encrypted messages can be sent.
                                      </p>
                                      {onRefreshPeerKey && (
                                        <button
                                          type="button"
                                          disabled={isRefreshingPeerKey}
                                          onClick={() => {
                                            setIsRefreshingPeerKey(true);
                                            onRefreshPeerKey(activeThread.code);
                                            window.setTimeout(() => setIsRefreshingPeerKey(false), 900);
                                          }}
                                          className="mt-2.5 inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                                        >
                                          <RefreshCw
                                            className={`h-3 w-3 ${isRefreshingPeerKey ? 'animate-spin' : ''}`}
                                          />
                                          <span>{isRefreshingPeerKey ? 'Checking...' : 'Refresh Peer Key'}</span>
                                        </button>
                                      )}
                                    </>
                                  )}
                                </div>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {canMessageActiveThread && (
                  <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                    {/* Mobile compact search toggle */}
                    <button
                      type="button"
                      onClick={handleToggleChatSearch}
                      aria-label={isChatSearchOpen ? 'Close message search' : 'Search messages in chat'}
                      aria-pressed={isChatSearchOpen}
                      title="Search messages in chat (Ctrl/Cmd+F)"
                      className={`inline-flex h-11 w-11 items-center justify-center rounded-xl border text-xs font-medium transition-colors sm:hidden ${
                        isChatSearchOpen || isSearchFilterActive
                          ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      <Search className="h-4 w-4" />
                    </button>

                    {/* Desktop/tablet inline keyword search filter input inside chat header */}
                    <div
                      role="search"
                      aria-label="Filter messages by keyword"
                      className={`hidden sm:flex h-9 items-center gap-1.5 rounded-xl border bg-slate-50/90 pl-2.5 pr-1.5 transition-colors focus-within:border-blue-600 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-600/15 dark:bg-slate-950/80 dark:focus-within:border-blue-500 dark:focus-within:bg-slate-950 ${
                        isSearchFilterActive
                          ? 'w-48 border-blue-500/70 bg-white md:w-44 lg:w-60 xl:w-72 dark:border-blue-500/70'
                          : 'w-40 border-slate-200 md:w-36 lg:w-52 xl:w-64 dark:border-slate-700'
                      }`}
                    >
                      <Search
                        className="pointer-events-none h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500"
                        aria-hidden="true"
                      />
                      <input
                        ref={headerChatSearchInputRef}
                        type="search"
                        value={chatSearchQuery}
                        onChange={(e) => setChatSearchQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            if (isSearchFilterActive) {
                              handleResetChatSearchFilters();
                            } else {
                              setIsChatSearchOpen(false);
                              headerChatSearchInputRef.current?.blur();
                            }
                          } else if (e.key === 'Enter') {
                            e.preventDefault();
                            handleStepSearchMatch(e.shiftKey ? -1 : 1);
                          }
                        }}
                        placeholder="Filter messages..."
                        aria-label="Filter messages by keyword"
                        title="Filter messages by keyword (Ctrl/Cmd+F)"
                        className="min-w-0 flex-1 bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-500 [&::-webkit-search-cancel-button]:hidden"
                      />
                      {isSearchFilterActive && (
                        <span
                          aria-live="polite"
                          className={`shrink-0 font-mono text-[11px] tabular-nums whitespace-nowrap ${
                            matchedMessageIds.length === 0
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {matchedMessageIds.length > 0
                            ? chatSearchMode === 'filter'
                              ? `${matchedMessageIds.length}`
                              : `${safeSearchMatchIdx + 1}/${matchedMessageIds.length}`
                            : '0'}
                        </span>
                      )}
                      {isSearchFilterActive && matchedMessageIds.length > 1 && (
                        <div className="hidden lg:flex items-center shrink-0">
                          <button
                            type="button"
                            onClick={() => handleStepSearchMatch(-1)}
                            aria-label="Previous match"
                            title="Previous match (Shift+Enter)"
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                          >
                            <ChevronUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStepSearchMatch(1)}
                            aria-label="Next match"
                            title="Next match (Enter)"
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                          >
                            <ChevronDown className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                      {chatSearchQuery.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setChatSearchQuery('');
                            setActiveSearchMatchIdx(0);
                            headerChatSearchInputRef.current?.focus();
                          }}
                          aria-label="Clear message filter"
                          title="Clear keyword"
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setIsChatSearchOpen((prev) => !prev)}
                        aria-expanded={isChatSearchOpen}
                        aria-label={
                          isChatSearchOpen
                            ? 'Hide message filter options'
                            : 'Show message filter options'
                        }
                        title="Message type & display filters"
                        className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors ${
                          isChatSearchOpen || chatSearchTypeFilter !== 'all'
                            ? 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                            : 'text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        <ListFilter className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {activeThread.isGroup ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setIsGroupInviteOpen(true);
                            setIsGroupMembersOpen(false);
                            setIsChatSettingsOpen(false);
                            setIsAutoPopoverOpen(false);
                            setIsE2EEPopoverOpen(false);
                          }}
                          aria-label="Share group invite link or QR code"
                          title="Invite via link or QR code"
                          className="inline-flex h-11 w-11 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:h-9 sm:w-auto sm:px-3 md:w-9 md:px-0 lg:w-auto lg:px-3 whitespace-nowrap"
                        >
                          <QrCode className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-blue-600 dark:text-blue-400" />
                          <span className="hidden sm:inline md:hidden lg:inline">Invite</span>
                        </button>

                        <div className="relative" data-group-members-popover>
                          <button
                            type="button"
                            onClick={() => {
                              setIsGroupMembersOpen((prev) => !prev);
                              setIsChatSettingsOpen(false);
                              setIsAutoPopoverOpen(false);
                              setIsE2EEPopoverOpen(false);
                              setAddMemberError(null);
                            }}
                            aria-expanded={isGroupMembersOpen}
                            aria-haspopup="dialog"
                            aria-label="View and add group members"
                            title="Group members"
                            className={`inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors sm:h-9 whitespace-nowrap ${
                              isGroupMembersOpen
                                ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                            }`}
                          >
                            <Users className="h-4 w-4 sm:h-3.5 sm:w-3.5 text-blue-600 dark:text-blue-400" />
                            <span className="tabular-nums">{activeThread.members?.length ?? 1}</span>
                          </button>

                          {isGroupMembersOpen && (
                            <div
                              role="dialog"
                              aria-label="Group members"
                              className="animate-popover-enter absolute right-0 top-11 z-40 max-h-[80dvh] w-84 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <Users className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                    Group Members ({activeThread.members?.length ?? 1})
                                  </h3>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setIsGroupMembersOpen(false)}
                                  aria-label="Close group members"
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              </div>

                              <button
                                type="button"
                                data-no-press-scale="true"
                                onClick={() => {
                                  setIsGroupMembersOpen(false);
                                  setIsGroupInviteOpen(true);
                                }}
                                className="ui-press-subtle mt-3 flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/80 px-3 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-950"
                              >
                                <QrCode className="h-3.5 w-3.5" />
                                <span>Share Invite Link &amp; QR Code</span>
                              </button>

                              <div className="mt-3 max-h-40 space-y-1.5 overflow-y-auto pr-0.5">
                              {(activeThread.members ?? []).map((member) => (
                                <div
                                  key={member.code}
                                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-2.5 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                                >
                                  <div className="flex min-w-0 items-center gap-2">
                                    <UserAvatar name={member.name} avatar={member.avatar} size="xs" />
                                    <div className="min-w-0">
                                      <p className="truncate font-semibold text-slate-800 dark:text-slate-100">
                                        {member.code === profile.code ? `${member.name} (You)` : member.name}
                                      </p>
                                      <p className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                                        {member.code}
                                      </p>
                                    </div>
                                  </div>
                                  {member.role === 'admin' && (
                                    <span className="shrink-0 rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-950/70 dark:text-blue-300">
                                      Creator
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>

                            {/* Default History Sharing Policy Section */}
                            <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                              <div className="flex items-center justify-between gap-2">
                                <label
                                  htmlFor="gc-default-history-mode"
                                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                                >
                                  <History className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                                  <span>Share Old Messages</span>
                                </label>
                                {historyPolicySaved && (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                                    <Check className="h-3 w-3" />
                                    Saved
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                Default for new members:{' '}
                                <span className="font-medium text-slate-700 dark:text-slate-200">
                                  {formatHistoryPolicyLabel(activeThread.historyPolicy)}
                                </span>
                              </p>
                              <select
                                id="gc-default-history-mode"
                                disabled={isSavingHistoryPolicy}
                                value={policyMode}
                                onChange={(e) => {
                                  setPolicyMode(e.target.value as GroupHistoryShareMode);
                                  setHistoryPolicyError(null);
                                  setHistoryPolicySaved(false);
                                }}
                                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                              >
                                <option value="none">New messages only (from join)</option>
                                <option value="hours_24">Last 24 hours</option>
                                <option value="days_7">Last 7 days</option>
                                <option value="days_30">Last 30 days</option>
                                <option value="custom_date">From a specific date...</option>
                                <option value="all">All past messages</option>
                              </select>
                              {policyMode === 'custom_date' && (
                                <input
                                  type="date"
                                  disabled={isSavingHistoryPolicy}
                                  max={timestampToDateInputValue(Date.now())}
                                  value={policyDateStr}
                                  onChange={(e) => {
                                    setPolicyDateStr(e.target.value);
                                    setHistoryPolicyError(null);
                                    setHistoryPolicySaved(false);
                                  }}
                                  aria-label="Default old messages start date"
                                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                                />
                              )}
                              <div className="flex items-center justify-between gap-2">
                                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                                  <input
                                    type="checkbox"
                                    checked={applyToExistingMembers}
                                    disabled={isSavingHistoryPolicy}
                                    onChange={(e) => setApplyToExistingMembers(e.target.checked)}
                                    className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                                  />
                                  <span>Apply to current members</span>
                                </label>
                                <button
                                  type="button"
                                  disabled={isSavingHistoryPolicy}
                                  onClick={() => {
                                    let nextPolicy: GroupHistoryPolicy = { mode: policyMode };
                                    if (policyMode === 'custom_date') {
                                      const since = dateInputValueToTimestamp(policyDateStr);
                                      if (!since) {
                                        setHistoryPolicyError('Pick a valid start date.');
                                        return;
                                      }
                                      nextPolicy = { mode: 'custom_date', since };
                                    }
                                    setHistoryPolicyError(null);
                                    setHistoryPolicySaved(false);
                                    setIsSavingHistoryPolicy(true);
                                    void onUpdateGroupHistoryPolicy(
                                      activeThread.code,
                                      nextPolicy,
                                      applyToExistingMembers
                                    )
                                      .then(() => {
                                        setHistoryPolicySaved(true);
                                        setApplyToExistingMembers(false);
                                      })
                                      .catch((err: unknown) => {
                                        setHistoryPolicyError(
                                          err instanceof Error ? err.message : 'Unable to save history setting.'
                                        );
                                      })
                                      .finally(() => {
                                        setIsSavingHistoryPolicy(false);
                                      });
                                  }}
                                  className="inline-flex h-7 shrink-0 items-center rounded-lg bg-slate-900 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
                                >
                                  {isSavingHistoryPolicy ? 'Saving...' : 'Save'}
                                </button>
                              </div>
                              {historyPolicyError && (
                                <p role="alert" className="text-[11px] font-medium text-red-600 dark:text-red-400">
                                  {historyPolicyError}
                                </p>
                              )}
                            </div>

                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                if (isAddingGroupMember) return;
                                const cleaned = normalizeFriendCode(addMemberCodeInput);
                                if (!isValidFriendCode(cleaned)) {
                                  setAddMemberError('Enter a valid 6-digit Friend Code.');
                                  return;
                                }
                                if (activeThread.members?.some((m) => m.code === cleaned)) {
                                  setAddMemberError(`Friend ${cleaned} is already in this group.`);
                                  return;
                                }
                                let memberHistoryPolicy: GroupHistoryPolicy | undefined;
                                if (addMemberHistoryMode !== 'group_default') {
                                  if (addMemberHistoryMode === 'custom_date') {
                                    const since = dateInputValueToTimestamp(addMemberHistoryDateStr);
                                    if (!since) {
                                      setAddMemberError('Pick a valid start date for past messages.');
                                      return;
                                    }
                                    memberHistoryPolicy = { mode: 'custom_date', since };
                                  } else {
                                    memberHistoryPolicy = { mode: addMemberHistoryMode };
                                  }
                                }
                                const known = threads[cleaned];
                                const memberNames: Record<string, string> = {};
                                if (known && known.name !== known.code) {
                                  memberNames[cleaned] = known.name;
                                }
                                setAddMemberError(null);
                                setIsAddingGroupMember(true);
                                void onAddGroupMembers(activeThread.code, {
                                  memberCodes: [cleaned],
                                  memberNames,
                                  historyPolicy: memberHistoryPolicy,
                                })
                                  .then(() => {
                                    setAddMemberCodeInput('');
                                    setAddMemberHistoryMode('group_default');
                                  })
                                  .catch((err: unknown) => {
                                    setAddMemberError(
                                      err instanceof Error ? err.message : 'Failed to add member.'
                                    );
                                  })
                                  .finally(() => {
                                    setIsAddingGroupMember(false);
                                  });
                              }}
                              className="mt-3 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800"
                            >
                              <label
                                htmlFor="add-gc-member-input"
                                className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                              >
                                Add Friend by 6-Digit Code
                              </label>
                              <div className="flex items-center gap-1.5">
                                <input
                                  id="add-gc-member-input"
                                  type="text"
                                  inputMode="numeric"
                                  pattern="[0-9]*"
                                  maxLength={6}
                                  value={addMemberCodeInput}
                                  onChange={(e) => {
                                    setAddMemberCodeInput(normalizeFriendCode(e.target.value));
                                    if (addMemberError) setAddMemberError(null);
                                  }}
                                  placeholder="482910"
                                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs font-semibold tracking-wider text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 tabular-nums"
                                />
                                <button
                                  type="submit"
                                  disabled={isAddingGroupMember}
                                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
                                >
                                  <UserPlus className="h-3.5 w-3.5" />
                                  <span>{isAddingGroupMember ? 'Adding...' : 'Add'}</span>
                                </button>
                              </div>
                              <select
                                aria-label="Old messages shared with added member"
                                value={addMemberHistoryMode}
                                disabled={isAddingGroupMember}
                                onChange={(e) => {
                                  setAddMemberHistoryMode(
                                    e.target.value as 'group_default' | GroupHistoryShareMode
                                  );
                                  if (addMemberError) setAddMemberError(null);
                                }}
                                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                              >
                                <option value="group_default">
                                  Old messages: Use group default ({formatHistoryPolicyLabel(activeThread.historyPolicy)})
                                </option>
                                <option value="none">New messages only (from join)</option>
                                <option value="hours_24">Last 24 hours</option>
                                <option value="days_7">Last 7 days</option>
                                <option value="days_30">Last 30 days</option>
                                <option value="custom_date">From a specific date...</option>
                                <option value="all">All past messages</option>
                              </select>
                              {addMemberHistoryMode === 'custom_date' && (
                                <input
                                  type="date"
                                  disabled={isAddingGroupMember}
                                  max={timestampToDateInputValue(Date.now())}
                                  value={addMemberHistoryDateStr}
                                  onChange={(e) => {
                                    setAddMemberHistoryDateStr(e.target.value);
                                    if (addMemberError) setAddMemberError(null);
                                  }}
                                  aria-label="Share old messages from date for new member"
                                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                                />
                              )}
                              {addMemberError && (
                                <p role="alert" className="text-[11px] font-medium text-red-600 dark:text-red-400">
                                  {addMemberError}
                                </p>
                              )}
                            </form>
                          </div>
                        )}
                        </div>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={!activeThread.online || Boolean(callSession) || isActiveBlocked}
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
                            isActiveBlocked
                              ? 'Unblock this number to start a call'
                              : !activeThread.online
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
                          disabled={!activeThread.online || Boolean(callSession) || isActiveBlocked}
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
                            isActiveBlocked
                              ? 'Unblock this number to start a video call'
                              : !activeThread.online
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
                      </>
                    )}

                    {effectiveChatSettings.shoulderSurfingGuard && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsPrivacyCurtainOn((prev) => !prev);
                          if (shoulderGuard.isAlertActive) {
                            shoulderGuard.dismissAlert();
                          }
                        }}
                        aria-pressed={isPrivacyCurtainOn}
                        title={
                          shoulderGuard.status === 'monitoring'
                            ? 'Guard Mode active locally — click to toggle Privacy Curtain'
                            : shoulderGuard.status === 'paused'
                            ? 'Guard Mode paused during call/inactive tab — click to toggle Privacy Curtain'
                            : shoulderGuard.errorMessage || 'Camera permission needed for Guard Mode — click to toggle Privacy Curtain'
                        }
                        className={`inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-colors sm:h-9 whitespace-nowrap ${
                          shoulderGuard.isAlertActive
                            ? 'border-red-400 bg-red-50 text-red-700 dark:border-red-700 dark:bg-red-950/60 dark:text-red-300'
                            : isPrivacyCurtainOn
                            ? 'border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                            : shoulderGuard.status === 'denied' || shoulderGuard.status === 'unsupported'
                            ? 'border-amber-300 bg-amber-50/70 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                            : 'border-emerald-200 bg-emerald-50/80 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300'
                        }`}
                      >
                        {isPrivacyCurtainOn ? (
                          <EyeOff className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" />
                        ) : (
                          <Shield className="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" />
                        )}
                        <span className="hidden lg:inline">
                          {shoulderGuard.isAlertActive
                            ? 'Peeking!'
                            : isPrivacyCurtainOn
                            ? 'Hidden'
                            : shoulderGuard.status === 'monitoring'
                            ? 'Guard Mode On'
                            : shoulderGuard.status === 'paused'
                            ? 'Guard Paused'
                            : shoulderGuard.status === 'initializing'
                            ? 'Starting Cam'
                            : shoulderGuard.status === 'off'
                            ? 'Guard Mode Off'
                            : 'Cam Blocked'}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleTogglePinThread(activeThread.code)}
                      aria-pressed={pinnedCodeSet.has(activeThread.code)}
                      aria-label={
                        pinnedCodeSet.has(activeThread.code)
                          ? 'Unpin chat from top of sidebar'
                          : 'Pin chat to top of sidebar'
                      }
                      title={
                        pinnedCodeSet.has(activeThread.code)
                          ? 'Unpin chat from top'
                          : 'Pin chat to top'
                      }
                      className={`inline-flex h-11 w-11 items-center justify-center rounded-xl border text-xs font-medium transition-colors sm:h-9 sm:w-9 whitespace-nowrap ${
                        pinnedCodeSet.has(activeThread.code)
                          ? 'border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:border-amber-700/80 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-900/60'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {pinnedCodeSet.has(activeThread.code) ? (
                        <PinOff className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                      ) : (
                        <Pin className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                      )}
                    </button>

                    <div className="relative" data-chat-settings-popover>
                      <button
                        type="button"
                        onClick={() => {
                          setIsChatSettingsOpen((prev) => !prev);
                          setIsGroupMembersOpen(false);
                          setIsAutoPopoverOpen(false);
                          setIsE2EEPopoverOpen(false);
                        }}
                        aria-expanded={isChatSettingsOpen}
                        aria-haspopup="dialog"
                        aria-label="Open settings for this chat"
                        title="Settings for this chat"
                        className={`relative inline-flex h-11 w-11 items-center justify-center gap-1.5 rounded-xl border text-xs font-medium transition-colors sm:h-9 sm:w-auto sm:px-3 md:w-9 md:px-0 lg:w-auto lg:px-3 whitespace-nowrap ${
                          isChatSettingsOpen
                            ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        <SlidersHorizontal className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                        <span className="hidden sm:inline md:hidden lg:inline">Chat Settings</span>
                        {activeChatCustomCount > 0 && (
                          <span
                            aria-hidden="true"
                            className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-blue-600 dark:bg-blue-400"
                          />
                        )}
                      </button>

                      <ChatSettingsPopover
                        isOpen={isChatSettingsOpen}
                        peerName={
                          activeThread.isGroup
                            ? activeThread.name
                            : activeThread.name !== activeThread.code
                            ? activeThread.name
                            : `Peer ${activeThread.code}`
                        }
                        peerCode={activeThread.code}
                        messageCount={activeThread.messages.length}
                        override={activeChatOverride}
                        resolved={effectiveChatSettings}
                        customCount={activeChatCustomCount}
                        isBlocked={isActiveBlocked}
                        isPinned={pinnedCodeSet.has(activeThread.code)}
                        appGuardModeEnabled={appPrefs.guardMode}
                        categoryOptions={
                          activeThread.isGroup ? groupCategoryOptions : contactCategoryOptions
                        }
                        selectedCategoryId={categoryPrefs.assignments[activeThread.code] ?? null}
                        onChangeCategory={(catId) =>
                          handleAssignThreadCategory(activeThread.code, catId)
                        }
                        onOpenManageCategories={() => setIsManageCategoriesOpen(true)}
                        onTogglePin={() => handleTogglePinThread(activeThread.code)}
                        onToggleBlock={
                          !activeThread.isGroup
                            ? () =>
                                isActiveBlocked
                                  ? onUnblockNumber(activeThread.code)
                                  : onBlockNumber(activeThread.code)
                            : undefined
                        }
                        onRequestToggleGuardMode={(nextEnabled) => {
                          const targetName = activeThread.isGroup
                            ? activeThread.name
                            : activeThread.name !== activeThread.code
                            ? activeThread.name
                            : `Peer ${activeThread.code}`;
                          handleRequestToggleGuardMode('chat', nextEnabled, {
                            chatCode: activeThread.code,
                            chatName: targetName,
                          });
                        }}
                        onClose={() => setIsChatSettingsOpen(false)}
                        onUpdateChatSetting={(key, value) =>
                          handleUpdateChatSetting(activeThread.code, key, value)
                        }
                        onClearChatSetting={(key) =>
                          handleClearChatSetting(activeThread.code, key)
                        }
                        onResetChatSettings={() => handleResetChatSettings(activeThread.code)}
                        onExportHistory={(format) => {
                          downloadChatExport(activeThread, profile, format);
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {isActiveBlocked && (
                <div
                  role="status"
                  className="relative z-10 flex shrink-0 items-center justify-between gap-3 border-b border-red-200 bg-red-50/90 px-4 py-2 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/45 dark:text-red-200 sm:px-6"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Ban className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />
                    <span className="truncate font-medium">
                      You blocked {activeThread.name !== activeThread.code ? `${activeThread.name} (${activeThread.code})` : activeThread.code}. New messages and calls are muted.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onUnblockNumber(activeThread.code)}
                    className="inline-flex min-h-[36px] shrink-0 items-center rounded-lg border border-red-300 bg-white px-3 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800 dark:bg-slate-900 dark:text-red-300 dark:hover:bg-red-950 whitespace-nowrap"
                  >
                    Unblock
                  </button>
                </div>
              )}

              {/* In-Chat Keyword Search & Filter Bar */}
              {canMessageActiveThread && isChatSearchOpen && (
                <div
                  role="search"
                  aria-label="Filter and search messages in this chat"
                  className="animate-drawer-enter relative z-10 shrink-0 border-b border-slate-200 bg-slate-50/90 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900/95 sm:px-6"
                >
                  <div className="mx-auto max-w-3xl space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative min-w-[180px] flex-1 sm:hidden">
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
                          placeholder="Filter by keyword, sender, filename, or quote..."
                          aria-label="Filter messages by keyword"
                          className="h-9 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 [&::-webkit-search-cancel-button]:hidden"
                        />
                        {chatSearchQuery.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setChatSearchQuery('');
                              chatSearchInputRef.current?.focus();
                            }}
                            aria-label="Clear search text"
                            className="absolute right-2 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>

                      <div
                        role="group"
                        aria-label="Search display mode"
                        className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800 shrink-0"
                      >
                        <button
                          type="button"
                          onClick={() => setChatSearchMode('filter')}
                          aria-pressed={chatSearchMode === 'filter'}
                          className={`inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                            chatSearchMode === 'filter'
                              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                              : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                          }`}
                        >
                          <ListFilter className="h-3 w-3" />
                          <span>Filter</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setChatSearchMode('highlight')}
                          aria-pressed={chatSearchMode === 'highlight'}
                          className={`inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                            chatSearchMode === 'highlight'
                              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                              : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                          }`}
                        >
                          <span>Highlight</span>
                        </button>
                      </div>

                      {isSearchFilterActive && (
                        <span className="shrink-0 font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                          {matchedMessageIds.length > 0
                            ? chatSearchMode === 'filter'
                              ? `${matchedMessageIds.length} ${matchedMessageIds.length === 1 ? 'match' : 'matches'}`
                              : `${safeSearchMatchIdx + 1} / ${matchedMessageIds.length}`
                            : '0 matches'}
                        </span>
                      )}

                      <div className="flex items-center gap-1 shrink-0 sm:ml-auto">
                        <button
                          type="button"
                          disabled={matchedMessageIds.length === 0}
                          onClick={() => handleStepSearchMatch(-1)}
                          aria-label="Previous match"
                          title="Previous match (Shift+Enter)"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 sm:h-8 sm:w-8"
                        >
                          <ChevronUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={matchedMessageIds.length === 0}
                          onClick={() => handleStepSearchMatch(1)}
                          aria-label="Next match"
                          title="Next match (Enter)"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 sm:h-8 sm:w-8"
                        >
                          <ChevronDown className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={handleCloseChatSearch}
                          aria-label="Close message filter"
                          title="Close search (Esc)"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 sm:h-8 sm:w-8"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div
                        role="group"
                        aria-label="Filter by message type"
                        className="flex flex-wrap items-center gap-1"
                      >
                        {CHAT_SEARCH_TYPE_OPTIONS.map((opt) => {
                          const active = chatSearchTypeFilter === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setChatSearchTypeFilter(opt.id)}
                              aria-pressed={active}
                              className={`min-h-[28px] rounded-md px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                                active
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-white text-slate-600 hover:bg-slate-200/70 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>

                      {isSearchFilterActive && (
                        <button
                          type="button"
                          onClick={handleResetChatSearchFilters}
                          className="text-[11px] font-semibold text-blue-600 hover:underline dark:text-blue-400 whitespace-nowrap"
                        >
                          Clear filter
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Pinned Messages Banner */}
              {canMessageActiveThread && currentPinnedMessage && (
                <div className="animate-banner-enter shrink-0 border-b border-amber-200/80 bg-amber-50/70 px-3 py-2 dark:border-amber-900/50 dark:bg-amber-950/25 sm:px-6">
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
                            {renderTextWithAnimatedEmojis(
                              getMessagePreviewLabel(currentPinnedMessage),
                              'chat',
                              'pin'
                            )}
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
                      <div className="animate-panel-enter mt-2 max-h-40 space-y-1 overflow-y-auto border-t border-amber-200/70 pt-2 dark:border-amber-900/50">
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
                                {renderTextWithAnimatedEmojis(
                                  getMessagePreviewLabel(pinnedMsg),
                                  'chat',
                                  `pin-${pinnedMsg.id}`
                                )}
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

              {/* Guard Mode Alert / Camera Status Banner */}
              {canMessageActiveThread &&
                effectiveChatSettings.shoulderSurfingGuard &&
                (shoulderGuard.isAlertActive || shoulderGuard.errorMessage) && (
                  <div
                    role="status"
                    className={`animate-banner-enter shrink-0 border-b px-3 py-2 sm:px-6 ${
                      shoulderGuard.isAlertActive
                        ? 'border-red-200 bg-red-50/90 dark:border-red-900/60 dark:bg-red-950/35'
                        : 'border-amber-200 bg-amber-50/85 dark:border-amber-900/50 dark:bg-amber-950/25'
                    }`}
                  >
                    <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <ShieldAlert
                          className={`h-4 w-4 shrink-0 ${
                            shoulderGuard.isAlertActive
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        />
                        <p className="text-xs font-medium text-slate-800 dark:text-slate-100">
                          {shoulderGuard.isAlertActive
                            ? `Guard Mode alert: someone may be looking over your shoulder (${shoulderGuard.extraViewerCount} extra ${
                                shoulderGuard.extraViewerCount === 1 ? 'person' : 'people'
                              } noticed locally).`
                            : shoulderGuard.errorMessage}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {shoulderGuard.isAlertActive && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setIsPrivacyCurtainOn(true);
                                shoulderGuard.dismissAlert();
                              }}
                              className="inline-flex h-7 items-center gap-1 rounded-lg bg-red-600 px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-red-700 whitespace-nowrap"
                            >
                              <EyeOff className="h-3 w-3" />
                              <span>Hide Chat</span>
                            </button>
                            <button
                              type="button"
                              onClick={shoulderGuard.dismissAlert}
                              className="inline-flex h-7 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                            >
                              Dismiss
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            handleRequestToggleGuardMode('chat', false, {
                              chatCode: activeThread.code,
                              chatName: activeThread.name,
                            })
                          }
                          className="inline-flex h-7 items-center rounded-lg px-2 text-[11px] font-medium text-slate-600 hover:bg-black/5 dark:text-slate-300 dark:hover:bg-white/10 whitespace-nowrap"
                        >
                          Turn Off
                        </button>
                      </div>
                    </div>
                  </div>
                )}

              {/* Message Feed */}
              <div
                ref={messagesContainerRef}
                onScroll={() => {
                  const el = messagesContainerRef.current;
                  if (!el) return;
                  isNearBottomRef.current =
                    el.scrollHeight - el.scrollTop - el.clientHeight < 160;
                }}
                className={`relative z-10 flex-1 overflow-y-auto overflow-x-hidden ${
                  effectiveCompactMode ? 'px-3 py-3 sm:px-5 sm:py-3.5' : 'px-4 py-6 sm:px-6'
                }`}
              >
                {activeThread.connectionStatus !== 'accepted' ? (
                  <div className="flex h-full flex-col items-center justify-center text-center">
                    <div className="animate-panel-enter max-w-md rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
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
                        <RefreshCw className={`h-3.5 w-3.5 ${isRetryingConnect ? 'animate-spin' : ''}`} />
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
                  <div className="mx-auto flex min-h-full w-full min-w-0 max-w-3xl flex-col">
                    {activeThread.messages.length === 0 ? (
                      <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
                        {activeThread.isGroup ? (
                          <>
                            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                              Group chat:{' '}
                              <span className="font-semibold text-slate-900 dark:text-slate-100">
                                {activeThread.name}
                              </span>
                            </p>
                            <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                              {activeThread.members?.length ?? 1} members in this permanent group. Send a message, photo, or file below.
                            </p>
                          </>
                        ) : (
                          <>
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
                          </>
                        )}
                      </div>
                    ) : isSearchFilterActive && chatSearchMode === 'filter' && displayedMessages.length === 0 ? (
                      <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
                        <div className="animate-panel-enter max-w-sm rounded-2xl border border-slate-200 bg-white px-6 py-5 dark:border-slate-800 dark:bg-slate-900">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            No messages match your filter
                          </p>
                          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                            {chatSearchQuery.trim()
                              ? `No messages containing "${chatSearchQuery.trim()}" were found in this chat.`
                              : 'No messages of that type exist in this chat yet.'}
                          </p>
                          <button
                            type="button"
                            onClick={handleResetChatSearchFilters}
                            className="mt-4 inline-flex min-h-[38px] items-center justify-center rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-700"
                          >
                            Clear Search &amp; Filters
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div key={activeThread.code} className="animate-thread-enter space-y-3">
                        {isSearchFilterActive && chatSearchMode === 'filter' && (
                          <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 pb-2 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                            <span className="tabular-nums">
                              Showing{' '}
                              <span className="font-semibold text-slate-800 dark:text-slate-200">
                                {displayedMessages.length}
                              </span>{' '}
                              of {activeThread.messages.length} messages
                            </span>
                            <button
                              type="button"
                              onClick={() => setChatSearchMode('highlight')}
                              className="font-semibold text-blue-600 hover:underline dark:text-blue-400 whitespace-nowrap"
                            >
                              Show all in chat
                            </button>
                          </div>
                        )}
                        <div
                          className={`relative flex flex-col ${
                            effectiveCompactMode ? 'space-y-1.5' : 'space-y-4'
                          } transition-[filter] duration-200 ${
                            isPrivacyCurtainOn ? 'blur-md select-none pointer-events-none' : ''
                          }`}
                        >
                          {displayedMessages.map((msg) => {
                            const isKnown =
                              seenMsgThreadCodeRef.current !== activeChatCode ||
                              knownMsgIdsRef.current.has(msg.id);
                            return (
                              <div key={msg.id} className="min-w-0 space-y-1">
                                {isSearchFilterActive && chatSearchMode === 'filter' && (
                                  <div
                                    className={`flex ${
                                      msg.senderCode === profile.code ? 'justify-end' : 'justify-start'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => handleShowMatchInChat(msg.id)}
                                      className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
                                    >
                                      Show in chat
                                    </button>
                                  </div>
                                )}
                                <MessageBubble
                                  message={msg}
                                  animateEnter={!isKnown}
                                  myCode={profile.code}
                                  threadCode={activeThread.code}
                                  isGroup={activeThread.isGroup}
                                  groupCreatorCode={activeThread.createdByCode}
                                  compactMode={effectiveCompactMode}
                                  bubbleGradientEnabled={effectiveChatSettings.bubbleGradientEnabled}
                                  bubbleGradientId={effectiveChatSettings.bubbleGradientId}
                                  bubbleGradientApplyTo={effectiveChatSettings.bubbleGradientApplyTo}
                                  bubbleGradientBrightness={effectiveChatSettings.bubbleGradientBrightness}
                                  isDark={isDark}
                                  voiceVisualizerStyle={voiceVisualizerStyle}
                                  voiceLineDensity={voiceLineDensity}
                                  liveVoiceCaptions={liveVoiceCaptions}
                                  contactStatuses={contactStatuses}
                                  isPickerOpen={openReactionMessageId === msg.id}
                                  isUrlCopied={copiedMediaMessageId === msg.id}
                                  searchQuery={chatSearchQuery}
                                  isSearchMatch={isSearchFilterActive && matchedMessageIdSet.has(msg.id)}
                                  isActiveSearchMatch={
                                    isSearchFilterActive && activeSearchMatchId === msg.id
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
                                  onVotePoll={activeThread.isGroup ? onVoteGroupPoll : undefined}
                                  onToggleClosePoll={activeThread.isGroup ? onCloseGroupPoll : undefined}
                                  onQuoteMessage={handleQuoteMessage}
                                  onReplyPrivately={activeThread.isGroup ? handleReplyPrivately : undefined}
                                  onJumpToMessage={handleJumpToMessage}
                                  onOpenLocationMap={(msgId) => setOpenLocationModalMsgId(msgId)}
                                  onRunQuinnGo={(msgId) => void handleRunQuinnGo(msgId)}
                                  onStopChatLoc={handleStopChatLocByMessage}
                                  isRunningQuinnGo={quinnGoLoadingMsgId === msg.id}
                                  quinnGoError={quinnGoErrors[msg.id] ?? null}
                                  isEditing={editingMessageId === msg.id}
                                  onSaveEdit={(msgId, nextText) => {
                                    onEditMessage(activeThread.code, msgId, nextText);
                                    setEditingMessageId(null);
                                  }}
                                  onCancelEdit={() => setEditingMessageId(null)}
                                  onRetryMessage={onRetryMessage}
                                  onOpenContextMenu={(msgId, clientX, clientY) => {
                                    setOpenReactionMessageId(null);
                                    setMessageContextMenu({
                                      messageId: msgId,
                                      x: clientX,
                                      y: clientY,
                                    });
                                  }}
                                  onOpenGroupInvite={onOpenGroupInvite}
                                  registerMessageRef={registerMessageRef}
                                />
                              </div>
                            );
                          })}
                        </div>
                        {isPrivacyCurtainOn && (
                          <div className="sticky bottom-6 z-20 flex justify-center pt-2">
                            <button
                              type="button"
                              onClick={() => setIsPrivacyCurtainOn(false)}
                              className="animate-panel-enter inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white/95 px-4 py-2.5 text-xs font-semibold text-slate-900 shadow-lg backdrop-blur-xs transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100 dark:hover:bg-slate-800"
                            >
                              <Eye className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                              <span>Privacy Curtain Active · Click to Reveal</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Typing Indicator (always visible whether messages exist or not) */}
                    {activeThread.isTyping && (
                      <div
                        className={`animate-msg-enter ${
                          effectiveCompactMode ? 'mt-2' : 'mt-4'
                        } flex items-center gap-2 px-1 text-xs text-slate-500 dark:text-slate-400`}
                      >
                        <span
                          className={`inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 ${
                            effectiveCompactMode ? 'px-2.5 py-1.5' : 'px-3 py-2'
                          }`}
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-slate-400 dark:bg-slate-500 animate-bounce [animation-delay:-0.2s]" />
                          <span className="h-1.5 w-1.5 rounded-full bg-slate-400 dark:bg-slate-500 animate-bounce [animation-delay:-0.1s]" />
                          <span className="h-1.5 w-1.5 rounded-full bg-slate-400 dark:bg-slate-500 animate-bounce" />
                        </span>
                        <span className="min-w-0 truncate">{formatTypingStatusLabel(activeThread)}</span>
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
                  className="animate-backdrop-enter pointer-events-none absolute inset-4 z-40 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-blue-500 bg-blue-50/90 text-center dark:bg-slate-900/90"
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
                  className="animate-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-xs"
                  role="dialog"
                  aria-modal="true"
                  aria-label={previewImage.title}
                  onMouseDown={(ev) => {
                    if (ev.target === ev.currentTarget) {
                      setPreviewImage(null);
                    }
                  }}
                >
                  <div className="animate-overlay-enter relative flex max-h-[90dvh] max-w-4xl flex-col items-center gap-3">
                    <div className="flex w-full items-center justify-between gap-4 text-white">
                      <span className="truncate text-sm font-medium">{previewImage.title}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        {previewImage.url.startsWith('blob:') ? (
                          <a
                            href={previewImage.url}
                            download={previewImage.title}
                            className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-white/15 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-white/25 sm:h-9 sm:px-3 whitespace-nowrap"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Download</span>
                          </a>
                        ) : previewImage.url.startsWith('/api/uploads/') ? (
                          <a
                            href={`${previewImage.url}&download=1`}
                            download={previewImage.title}
                            className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-white/15 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-white/25 sm:h-9 sm:px-3 whitespace-nowrap"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Download</span>
                          </a>
                        ) : (previewImage.url.startsWith('https://') ||
                            previewImage.url.startsWith('http://')) && (
                          <a
                            href={previewImage.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            download={previewImage.title}
                            className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-white/15 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-white/25 sm:h-9 sm:px-3 whitespace-nowrap"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            <span>Open</span>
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

              {/* Lazy-loaded 3D MapLibre GL ChatLoc Modal */}
              {activeThread && openLocationModalMsgId && (() => {
                const locMsg = activeThread.messages.find((m) => m.id === openLocationModalMsgId);
                if (!locMsg?.location) return null;
                const peerLocMsg = [...activeThread.messages]
                  .reverse()
                  .find((m) => m.kind === 'location' && m.location && m.senderCode !== locMsg.senderCode);
                const isMineLoc = locMsg.senderCode === profile.code;
                return (
                  <Suspense
                    fallback={
                      <div
                        role="status"
                        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
                      >
                        <div className="flex items-center gap-2.5 rounded-2xl border border-slate-700 bg-slate-900 px-5 py-3 text-xs font-semibold text-white shadow-2xl">
                          <RefreshCw className="h-4 w-4 animate-spin text-blue-400" />
                          <span>Loading 3D MapLibre view...</span>
                        </div>
                      </div>
                    }
                  >
                    <LazyChatLocMapModal
                      isOpen={true}
                      isDark={isDark}
                      senderName={locMsg.senderName}
                      isMine={isMineLoc}
                      location={locMsg.location}
                      peerLocation={peerLocMsg?.location ?? null}
                      peerLabel={
                        peerLocMsg
                          ? peerLocMsg.senderCode === profile.code
                            ? 'You'
                            : peerLocMsg.senderName
                          : 'Peer'
                      }
                      isRunningQuinnGo={quinnGoLoadingMsgId === locMsg.id}
                      quinnGoError={quinnGoErrors[locMsg.id] ?? null}
                      onRunQuinnGo={() => void handleRunQuinnGo(locMsg.id)}
                      onStopSharing={
                        isMineLoc && locMsg.location.active
                          ? () => handleStopChatLocByMessage(locMsg.id)
                          : undefined
                      }
                      onClose={() => setOpenLocationModalMsgId(null)}
                    />
                  </Suspense>
                );
              })()}

              {/* Schedule Message Modal */}
              {activeThread && (
                <ScheduleMessageModal
                  isOpen={isScheduleModalOpen}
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
                  className="animate-panel-enter shrink-0 border-t border-slate-200 bg-slate-50/90 px-4 py-2 dark:border-slate-800 dark:bg-slate-900/95 sm:px-6"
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
                      <div className="animate-panel-enter mt-2 max-h-52 divide-y divide-slate-200/80 overflow-y-auto border-t border-slate-200 pt-1 dark:divide-slate-800 dark:border-slate-800">
                        {activeThreadScheduled.map((item) => (
                          <div
                            key={item.id}
                            className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="break-words [overflow-wrap:anywhere] text-xs font-medium text-slate-800 dark:text-slate-100">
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
              <div className="relative z-20 shrink-0 border-t border-slate-200 bg-white px-3 py-3 dark:border-slate-800 dark:bg-slate-900 sm:px-6 sm:py-3.5">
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
                  <div className="animate-toast-enter mx-auto mb-2.5 flex max-w-3xl items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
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
                    className="animate-toast-enter mx-auto mb-2.5 flex max-w-3xl items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-300"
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
                  <div className="animate-toast-enter mx-auto mb-2.5 flex max-w-3xl items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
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
                    className="animate-toast-enter mx-auto mb-2.5 flex max-w-3xl items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300"
                  >
                    <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    <span>Uploading attachment...</span>
                  </div>
                )}

                {mediaNotice && (
                  <div
                    role="status"
                    className="animate-toast-enter mx-auto mb-2.5 flex max-w-3xl items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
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

                {chatLocPrivacyNotice && (
                  <div
                    role="status"
                    data-testid="chatloc-privacy-notice"
                    className="animate-toast-enter mx-auto mb-2.5 flex max-w-3xl items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-200"
                  >
                    <span className="flex items-center gap-1.5">
                      <Lock className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                      <span>{chatLocPrivacyNotice}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setChatLocPrivacyNotice(null)}
                      className="rounded p-0.5 hover:bg-blue-100 dark:hover:bg-blue-900/50"
                      aria-label="Dismiss ChatLoc privacy notice"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {chatLocError && (
                  <div
                    role="alert"
                    className="animate-toast-enter mx-auto mb-2.5 flex max-w-3xl items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300"
                  >
                    <span>{chatLocError}</span>
                    <button
                      type="button"
                      onClick={() => setChatLocError(null)}
                      className="rounded p-0.5 hover:bg-red-100 dark:hover:bg-red-900/50"
                      aria-label="Dismiss location error"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {isRecording ? (
                  <div className="animate-panel-enter mx-auto flex max-w-3xl flex-col gap-2.5 rounded-xl border border-red-200 bg-red-50/75 px-3.5 py-2.5 dark:border-red-900/70 dark:bg-red-950/35 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-4">
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full bg-red-600 animate-pulse"
                        aria-hidden="true"
                      />
                      <span className="shrink-0 font-mono text-xs font-semibold text-red-700 dark:text-red-300 tabular-nums">
                        {Math.floor(recordingSeconds / 60)}:
                        {(recordingSeconds % 60).toString().padStart(2, '0')}
                      </span>

                      <VoiceWaveformVisualizer
                        levels={voiceLevels}
                        styleType={voiceVisualizerStyle}
                        density={voiceLineDensity}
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
                ) : isPreparingRecording ? (
                  <div
                    role="status"
                    className="animate-panel-enter mx-auto flex max-w-3xl items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50/75 px-3.5 py-2.5 dark:border-red-900/70 dark:bg-red-950/35 sm:px-4"
                  >
                    <div className="flex items-center gap-2.5 text-xs font-semibold text-red-700 dark:text-red-300">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-red-600 animate-pulse" aria-hidden="true" />
                      <span>Starting microphone...</span>
                    </div>
                    <button
                      type="button"
                      onClick={cancelVoiceRecording}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>Cancel</span>
                    </button>
                  </div>
                ) : isSpaceRecordConfirmOpen ? (
                  <div
                    role="region"
                    aria-label="Confirm Spacebar voice recording"
                    className="animate-panel-enter mx-auto flex max-w-3xl flex-col gap-2.5 rounded-xl border border-blue-200 bg-blue-50/85 px-3.5 py-2.5 dark:border-blue-900/70 dark:bg-blue-950/45 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-4"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
                        <Mic className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Start voice note?
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                          Press Enter to start recording or Esc to cancel.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleCancelSpaceRecordConfirm}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:h-9 whitespace-nowrap"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>Cancel</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleConfirmSpaceRecordStart}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-700 sm:h-9 whitespace-nowrap"
                      >
                        <Mic className="h-3.5 w-3.5" />
                        <span>Start Recording</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="relative mx-auto max-w-3xl" data-composer-area>
                    <EmojiPicker
                      isOpen={isEmojiPickerOpen && canMessageActiveThread}
                      variant="composer"
                      title="Emoji Library"
                      onClose={() => setIsEmojiPickerOpen(false)}
                      onSelectEmoji={handleInsertEmojiIntoDraft}
                    />

                    <GifMemePicker
                      isOpen={isGifPickerOpen && canMessageActiveThread}
                      onClose={() => setIsGifPickerOpen(false)}
                      onSelectMedia={(item) => void handleSelectGifOrMeme(item)}
                    />

                    {activeThread && (
                      <QuickMessagePanel
                        isOpen={isQuickMessagesOpen && canMessageActiveThread}
                        peerName={
                          activeThread.name !== activeThread.code
                            ? activeThread.name
                            : `Peer ${activeThread.code}`
                        }
                        peerCode={activeThread.code}
                        mode={quickMessagesMode}
                        messages={activeChatQuickMessages}
                        isCustomized={isActiveChatQuickCustomized}
                        cycledIdx={quickCycleIndex}
                        onClose={() => setIsQuickMessagesOpen(false)}
                        onChangeMode={(nextMode: QuickMessagesViewMode) =>
                          handleUpdateChatSetting(activeThread.code, 'quickMessagesMode', nextMode)
                        }
                        onSendQuickMessage={handleSendQuickMessage}
                        onSaveChatMessages={(msgs) =>
                          handleSaveChatQuickMessages(activeThread.code, msgs)
                        }
                        onResetChatMessages={() =>
                          handleResetChatQuickMessages(activeThread.code)
                        }
                      />
                    )}

                    {/* Unified Composer Options Menu Popover */}
                    {isComposerMenuOpen && canMessageActiveThread && (
                      <div
                        data-composer-menu
                        role="menu"
                        aria-label="Composer tools and message options"
                        className="animate-popover-enter absolute bottom-full left-0 z-40 mb-3 max-h-[65dvh] w-72 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
                      >
                        {/* Formatting & Font Controls */}
                        <div className="mb-1.5 flex items-center justify-between gap-1.5 rounded-xl border border-slate-100 bg-slate-50/80 p-1.5 dark:border-slate-800 dark:bg-slate-950/60">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => applyFormatWrap('**')}
                              title="Bold (Ctrl/Cmd+B)"
                              aria-label="Make selected text bold"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            >
                              <Bold className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => applyFormatWrap('*')}
                              title="Italic (Ctrl/Cmd+I)"
                              aria-label="Make selected text italic"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            >
                              <Italic className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <label htmlFor="composer-font-select" className="sr-only">
                            Message font style
                          </label>
                          <div className="inline-flex min-w-0 flex-1 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                            <Type className="h-3 w-3 shrink-0 text-slate-500 dark:text-slate-400" />
                            <select
                              id="composer-font-select"
                              value={composerFontStyle}
                              onChange={(e) =>
                                setComposerFontStyle(e.target.value as MessageFontStyle)
                              }
                              className="w-full min-w-0 bg-transparent text-[11px] font-medium text-slate-800 focus:outline-none dark:text-slate-100"
                            >
                              <option value="default" className="bg-white dark:bg-slate-900">
                                Default Font
                              </option>
                              <option value="serif" className="bg-white dark:bg-slate-900">
                                Editorial Serif
                              </option>
                              <option value="mono" className="bg-white dark:bg-slate-900">
                                Monospace
                              </option>
                              <option value="rounded" className="bg-white dark:bg-slate-900">
                                Rounded
                              </option>
                              <option value="handwritten" className="bg-white dark:bg-slate-900">
                                Handwritten
                              </option>
                            </select>
                          </div>
                        </div>

                        <button
                          type="button"
                          role="menuitem"
                          data-no-press-scale="true"
                          onClick={() => {
                            setIsComposerMenuOpen(false);
                            mediaFileInputRef.current?.click();
                          }}
                          className="ui-press-subtle flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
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
                          data-no-press-scale="true"
                          onClick={() => {
                            setIsComposerMenuOpen(false);
                            anyFileInputRef.current?.click();
                          }}
                          className="ui-press-subtle flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <FileUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <div className="min-w-0">
                            <span className="block font-semibold">File / Document</span>
                            <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                              PDF, ZIP, TXT, Docs (up to 20 MB)
                            </span>
                          </div>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          data-no-press-scale="true"
                          onClick={() => {
                            setIsComposerMenuOpen(false);
                            setIsGifPickerOpen(true);
                          }}
                          className="ui-press-subtle flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <ImagePlus className="h-4 w-4 text-purple-600 dark:text-purple-400 shrink-0" />
                          <span className="font-semibold">GIF &amp; Memes</span>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          data-no-press-scale="true"
                          onClick={() => {
                            setIsComposerMenuOpen(false);
                            setIsEmojiPickerOpen(true);
                          }}
                          className="ui-press-subtle flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Smile className="h-4 w-4 text-amber-500 shrink-0" />
                          <span className="font-semibold">Emoji Library</span>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          data-no-press-scale="true"
                          onClick={() => {
                            setIsComposerMenuOpen(false);
                            setIsQuickMessagesOpen(true);
                          }}
                          className="ui-press-subtle flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Zap className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                          <span className="font-semibold">Quick Messages</span>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          data-no-press-scale="true"
                          onClick={() => {
                            setIsComposerMenuOpen(false);
                            setIsShareContactOpen(true);
                          }}
                          className="ui-press-subtle flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <UserPlus className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span className="font-semibold">Share Friend Code</span>
                        </button>

                        {!activeThread.isGroup && (
                          <button
                            type="button"
                            role="menuitem"
                            data-no-press-scale="true"
                            onClick={() => {
                              setIsComposerMenuOpen(false);
                              handleOpenScheduleModal(null);
                            }}
                            className="ui-press-subtle flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <Clock className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                            <span className="font-semibold">Schedule Message</span>
                          </button>
                        )}

                        {activeThread?.isGroup && (
                          <button
                            type="button"
                            role="menuitem"
                            data-no-press-scale="true"
                            onClick={() => {
                              setIsComposerMenuOpen(false);
                              setIsCreatePollOpen(true);
                            }}
                            className="ui-press-subtle flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <BarChart3 className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                            <span className="font-semibold">Community Poll</span>
                          </button>
                        )}

                        <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                        <button
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={isChatLocOn && chatLocThreadCode === activeThread?.code}
                          onClick={() => {
                            handleToggleChatLoc();
                            setIsComposerMenuOpen(false);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <span className="flex items-center gap-2.5">
                            <Navigation className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            <span className="font-semibold">ChatLoc</span>
                          </span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                              isChatLocOn && chatLocThreadCode === activeThread?.code
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                                : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                            }`}
                          >
                            {isChatLocOn && chatLocThreadCode === activeThread?.code ? 'On' : 'Off'}
                          </span>
                        </button>

                        <button
                          type="button"
                          role="menuitemcheckbox"
                          aria-checked={liveVoiceCaptions}
                          onClick={handleToggleVoiceTranscription}
                          className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <span className="flex items-center gap-2.5">
                            <Captions className="h-4 w-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                            <span className="font-semibold">Voice Transcription</span>
                          </span>
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                              liveVoiceCaptions
                                ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300'
                                : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                            }`}
                          >
                            {liveVoiceCaptions ? 'On' : 'Off'}
                          </span>
                        </button>

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setIsComposerMenuOpen(false);
                            onOpenQuinnControls();
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-blue-600 transition-colors hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/40"
                        >
                          <Sparkles className="h-4 w-4 shrink-0" />
                          <span className="font-semibold">Quinn Auto</span>
                        </button>
                      </div>
                    )}

                    {/* Share Friend Code Popover */}
                    {isShareContactOpen && canMessageActiveThread && (
                      <div
                        data-share-contact-popover
                        role="dialog"
                        aria-label="Share a Friend Code"
                        className="animate-popover-enter absolute bottom-full left-0 z-40 mb-3 max-h-[70dvh] w-80 max-w-full overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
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
                            data-no-press-scale="true"
                            className="ui-press-subtle inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-700 sm:min-h-[40px] whitespace-nowrap"
                          >
                            <Send className="h-3.5 w-3.5" />
                            Send Friend Code
                          </button>
                        </form>
                      </div>
                    )}

                    {replyingTo && (
                      <div
                        role="status"
                        className="animate-banner-enter mb-2 flex items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/75 px-3 py-2 text-xs dark:border-blue-900/60 dark:bg-blue-950/35"
                      >
                        <div className="min-w-0 flex-1 border-l-2 border-blue-600 pl-2.5 dark:border-blue-400">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Reply className="h-3 w-3 shrink-0 text-blue-600 dark:text-blue-400" />
                            <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                              Replying to{' '}
                              {replyingTo.senderCode === profile.code ? 'You' : replyingTo.senderName}
                            </span>
                            {replyingTo.fromGroupName && (
                              <span className="rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-semibold text-purple-700 dark:bg-purple-950/70 dark:text-purple-300">
                                Private reply · {replyingTo.fromGroupName}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-slate-600 dark:text-slate-300">
                            {renderTextWithAnimatedEmojis(replyingTo.text, 'chat', 'reply-bar')}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setReplyingTo(null)}
                          aria-label="Cancel quote reply"
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-blue-100 hover:text-slate-700 dark:hover:bg-blue-900/50 dark:hover:text-slate-200"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                    {quickCycleIndex !== null && activeChatQuickMessages[quickCycleIndex] && (
                      <div
                        role="status"
                        className="animate-banner-enter mb-2 flex items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/75 px-3 py-1.5 text-xs dark:border-blue-900/60 dark:bg-blue-950/35"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <Zap className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                          <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                            Quick message {quickCycleIndex + 1}/{activeChatQuickMessages.length}
                          </span>
                          <span className="hidden text-[11px] text-slate-500 dark:text-slate-400 sm:inline">
                            · Press Alt to cycle · Enter to send
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setQuickCycleIndex(null);
                            setDraft('');
                          }}
                          aria-label="Clear quick message selection"
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 hover:bg-blue-100 hover:text-slate-700 dark:hover:bg-blue-900/50 dark:hover:text-slate-200"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        submitCurrentMessage();
                      }}
                      className="flex items-end gap-1.5 sm:gap-2"
                    >
                      <div className="shrink-0" data-composer-menu>
                        <button
                          type="button"
                          disabled={!canSendActiveThread || isUploadingAttachment}
                          onClick={() => {
                            setIsComposerMenuOpen((prev) => !prev);
                            setIsEmojiPickerOpen(false);
                            setIsGifPickerOpen(false);
                            setIsQuickMessagesOpen(false);
                            setIsShareContactOpen(false);
                          }}
                          aria-label="Open message options menu"
                          aria-expanded={isComposerMenuOpen}
                          aria-haspopup="menu"
                          title="Attachments, emoji, formatting, ChatLoc, transcription & tools"
                          className={`relative inline-flex h-[44px] w-[44px] items-center justify-center rounded-xl border text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 shrink-0 ${
                            isComposerMenuOpen
                              ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-300'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          <Plus className="h-4 w-4" />
                          {isChatLocOn && chatLocThreadCode === activeThread?.code && (
                            <span
                              aria-hidden="true"
                              className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-emerald-500"
                            />
                          )}
                        </button>
                      </div>

                      <textarea
                        ref={draftInputRef}
                        rows={1}
                        value={draft}
                        disabled={!canSendActiveThread}
                        onChange={(e) => handleDraftChange(e.target.value)}
                        onBlur={handleComposerBlur}
                        onKeyDown={handleComposerKeyDown}
                        onPaste={handleComposerPaste}
                        placeholder={
                          isActiveBlocked
                            ? 'Unblock this number to send messages...'
                            : canMessageActiveThread
                            ? 'Type a message, paste an image, or drop a file...'
                            : 'Waiting for connection acceptance...'
                        }
                        className={`msg-font-${composerFontStyle} w-full min-w-0 flex-1 max-h-36 min-h-[44px] resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:bg-slate-900 sm:px-4`}
                      />

                      <button
                        type="button"
                        disabled={!canSendActiveThread}
                        onClick={() => void startVoiceRecording()}
                        aria-label="Record voice message"
                        title="Record voice message"
                        className="inline-flex h-[44px] w-[44px] items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 shrink-0"
                      >
                        <Mic className="h-4 w-4" />
                      </button>

                      <button
                        type="submit"
                        disabled={!canSendActiveThread || !draft.trim()}
                        aria-label="Send message"
                        className="inline-flex h-[44px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-3.5 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 sm:px-5 whitespace-nowrap shrink-0"
                      >
                        <Send className="h-4 w-4" />
                        <span className="hidden sm:inline">Send</span>
                      </button>
                    </form>
                  </div>
                )}

                {fullReactionTargetMessageId && activeThread && (
                  <div
                    className="animate-backdrop-enter fixed inset-0 z-40 bg-slate-950/35 backdrop-blur-xs"
                    aria-hidden="true"
                  />
                )}
                <EmojiPicker
                  isOpen={Boolean(fullReactionTargetMessageId && activeThread)}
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

                {/* Right-Click Message Context Menu */}
                {(() => {
                  if (!messageContextMenu || !activeThread || typeof document === 'undefined') {
                    return null;
                  }
                  const ctxMsg = activeThread.messages.find(
                    (m) => m.id === messageContextMenu.messageId
                  );
                  if (!ctxMsg) return null;

                  const isSender = ctxMsg.senderCode === profile.code;
                  const isUnreadableE2EE =
                    ctxMsg.e2eeStatus === 'key_pending' ||
                    ctxMsg.e2eeStatus === 'decrypt_failed';
                  const isEditableText =
                    isSender &&
                    (!ctxMsg.kind || ctxMsg.kind === 'text') &&
                    !ctxMsg.callRecord &&
                    !isUnreadableE2EE;
                  const allowCopyEnabled = ctxMsg.allowCopy !== false;
                  const canCopyThisMsg = !isUnreadableE2EE && (isSender || allowCopyEnabled);

                  const getCopyPayload = (): string => {
                    if (ctxMsg.kind === 'poll' && ctxMsg.poll) {
                      return `${ctxMsg.poll.question}\n${ctxMsg.poll.options
                        .map((o, idx) => `${idx + 1}. ${o.text}`)
                        .join('\n')}`;
                    }
                    if (ctxMsg.kind === 'location' && ctxMsg.location) {
                      return `${ctxMsg.location.lat.toFixed(5)}, ${ctxMsg.location.lng.toFixed(5)}`;
                    }
                    if (ctxMsg.kind === 'contact' && ctxMsg.sharedCode) {
                      return ctxMsg.sharedName
                        ? `${ctxMsg.sharedName} (${ctxMsg.sharedCode})`
                        : ctxMsg.sharedCode;
                    }
                    if (
                      (ctxMsg.kind === 'image' || ctxMsg.kind === 'video') &&
                      ctxMsg.mediaUrl &&
                      !ctxMsg.fileEncryption &&
                      !ctxMsg.mediaUrl.startsWith('/api/uploads/')
                    ) {
                      return ctxMsg.mediaUrl;
                    }
                    return ctxMsg.text || getQuotedSnippet(ctxMsg);
                  };

                  return createPortal(
                    <div
                      ref={messageContextMenuRef}
                      data-message-context-menu
                      role="menu"
                      aria-label="Message actions"
                      style={
                        contextMenuCoords
                          ? {
                              position: 'fixed',
                              top: contextMenuCoords.top,
                              left: contextMenuCoords.left,
                            }
                          : {
                              position: 'fixed',
                              top: -9999,
                              left: -9999,
                              visibility: 'hidden',
                            }
                      }
                      className={`${
                        contextMenuCoords ? 'animate-popover-enter' : ''
                      } z-[80] w-60 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xl dark:border-slate-700 dark:bg-slate-900`}
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          handleQuoteMessage({
                            id: ctxMsg.id,
                            senderCode: ctxMsg.senderCode,
                            senderName: ctxMsg.senderName,
                            kind: ctxMsg.kind ?? 'text',
                            text: getQuotedSnippet(ctxMsg).slice(0, 260),
                          });
                          setMessageContextMenu(null);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Reply className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                        <span>Reply</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        disabled={isUnreadableE2EE}
                        onClick={() => {
                          setForwardingMessage(ctxMsg);
                          setForwardTargetCodes([]);
                          setForwardSearchQuery('');
                          setMessageContextMenu(null);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <Forward className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                        <span>Forward</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          const targetId = ctxMsg.id;
                          setMessageContextMenu(null);
                          setOpenReactionMessageId(targetId);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <SmilePlus className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                        <span>React</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onTogglePinMessage(activeThread.code, ctxMsg.id);
                          setMessageContextMenu(null);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        {ctxMsg.pinned ? (
                          <PinOff className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                        ) : (
                          <Pin className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                        )}
                        <span>{ctxMsg.pinned ? 'Unpin' : 'Pin'}</span>
                      </button>

                      {isSender && (
                        <button
                          type="button"
                          role="menuitem"
                          disabled={!isEditableText}
                          title={
                            isEditableText
                              ? 'Edit message'
                              : 'Only decrypted text messages can be edited'
                          }
                          onClick={() => {
                            if (!isEditableText) return;
                            setEditingMessageId(ctxMsg.id);
                            setMessageContextMenu(null);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <Pencil className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                          <span>Edit</span>
                        </button>
                      )}

                      <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                      <button
                        type="button"
                        role="menuitem"
                        disabled={!canCopyThisMsg}
                        onClick={async () => {
                          if (!canCopyThisMsg) return;
                          const copied = await copyTextToClipboard(getCopyPayload());
                          setMessageContextMenu(null);
                          if (copied) {
                            showTransientMediaNotice('Copied message to clipboard.');
                          }
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        {canCopyThisMsg ? (
                          <Copy className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                        ) : (
                          <Lock className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                        )}
                        <span>
                          {!isSender && !allowCopyEnabled
                            ? 'Copy disabled by sender'
                            : 'Copy'}
                        </span>
                      </button>

                      {isSender && (
                        <button
                          type="button"
                          role="switch"
                          aria-checked={allowCopyEnabled}
                          onClick={() => onToggleMessageCopy(activeThread.code, ctxMsg.id)}
                          className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
                            <span className="truncate">Allow copying</span>
                          </span>
                          <span
                            aria-hidden="true"
                            className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                              allowCopyEnabled
                                ? 'bg-blue-600'
                                : 'bg-slate-300 dark:bg-slate-700'
                            }`}
                          >
                            <span
                              className={`inline-block h-3 w-3 transform rounded-full bg-white shadow transition-transform ${
                                allowCopyEnabled ? 'translate-x-3.5' : 'translate-x-0.5'
                              }`}
                            />
                          </span>
                        </button>
                      )}

                      <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          if (isSender) {
                            onDeleteMessageForEveryone(activeThread.code, ctxMsg.id);
                          } else {
                            onDeleteMessageForMe(activeThread.code, ctxMsg.id);
                          }
                          if (editingMessageId === ctxMsg.id) {
                            setEditingMessageId(null);
                          }
                          setMessageContextMenu(null);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5 shrink-0" />
                        <span>{isSender ? 'Delete for everyone' : 'Delete for me'}</span>
                      </button>
                    </div>,
                    document.body
                  );
                })()}

                {/* Forward Message Modal */}
                {forwardingMessage && (
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-label="Forward message"
                    className="animate-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-xs"
                    onClick={() => setForwardingMessage(null)}
                  >
                    <div
                      className="animate-panel-enter w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Forward className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            Forward Message
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={() => setForwardingMessage(null)}
                          aria-label="Close forward modal"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>

                      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          From {forwardingMessage.senderCode === profile.code ? 'You' : forwardingMessage.senderName}
                        </p>
                        <p className="mt-0.5 line-clamp-2 break-words">
                          {getQuotedSnippet(forwardingMessage)}
                        </p>
                      </div>

                      <div className="relative mt-3">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={forwardSearchQuery}
                          onChange={(e) => setForwardSearchQuery(e.target.value)}
                          placeholder="Search contacts or groups..."
                          aria-label="Search chats to forward to"
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                        />
                      </div>

                      <div className="mt-3 max-h-60 space-y-1 overflow-y-auto pr-0.5">
                        {(() => {
                          const q = forwardSearchQuery.trim().toLowerCase();
                          const eligible = sortedThreads.filter((t) => {
                            if (t.connectionStatus !== 'accepted') return false;
                            if (!t.isGroup && blockedCodes.includes(t.code)) return false;
                            if (!q) return true;
                            return (
                              t.name.toLowerCase().includes(q) ||
                              t.code.toLowerCase().includes(q)
                            );
                          });
                          if (eligible.length === 0) {
                            return (
                              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                                No matching accepted chats or groups found.
                              </p>
                            );
                          }
                          return eligible.map((t) => {
                            const selected = forwardTargetCodes.includes(t.code);
                            return (
                              <button
                                key={t.code}
                                type="button"
                                onClick={() =>
                                  setForwardTargetCodes((prev) =>
                                    prev.includes(t.code)
                                      ? prev.filter((c) => c !== t.code)
                                      : [...prev, t.code]
                                  )
                                }
                                className={`flex w-full items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors ${
                                  selected
                                    ? 'border-blue-600 bg-blue-50/75 dark:border-blue-500 dark:bg-blue-950/50'
                                    : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/80'
                                }`}
                              >
                                <div className="flex min-w-0 items-center gap-2.5">
                                  {t.isGroup ? (
                                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-700 dark:bg-blue-950/80 dark:text-blue-300">
                                      <Users className="h-4 w-4" />
                                    </div>
                                  ) : (
                                    <UserAvatar
                                      name={t.name !== t.code ? t.name : `Peer ${t.code}`}
                                      avatar={t.avatar}
                                      size="sm"
                                      presence={getThreadPresence(t)}
                                    />
                                  )}
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                                      {t.isGroup
                                        ? t.name
                                        : t.name !== t.code
                                        ? t.name
                                        : `Peer ${t.code}`}
                                    </p>
                                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                      {t.isGroup ? `${t.members?.length ?? 1} members` : t.code}
                                    </p>
                                  </div>
                                </div>
                                <span
                                  aria-hidden="true"
                                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                                    selected
                                      ? 'border-blue-600 bg-blue-600 text-white'
                                      : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-950'
                                  }`}
                                >
                                  {selected && <Check className="h-3.5 w-3.5" />}
                                </span>
                              </button>
                            );
                          });
                        })()}
                      </div>

                      <div className="mt-4 flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setForwardingMessage(null)}
                          className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={forwardTargetCodes.length === 0 || !isInternetConnected}
                          onClick={() => {
                            if (forwardTargetCodes.length === 0) return;
                            const count = forwardTargetCodes.length;
                            onForwardMessage(forwardTargetCodes, forwardingMessage);
                            setForwardingMessage(null);
                            setForwardTargetCodes([]);
                            showTransientMediaNotice(
                              `Message forwarded to ${count} chat${count === 1 ? '' : 's'}.`
                            );
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>
                            Forward{forwardTargetCodes.length > 0 ? ` (${forwardTargetCodes.length})` : ''}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </main>
      </div>

      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white px-4 py-1.5 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400 sm:px-6">
        <span>Chatter Lite · Private 1-on-1 &amp; group messaging</span>
        <span>Made by Riddhimaan Dev and Krithikesh Sarkar</span>
      </footer>
    </div>
  );
}
