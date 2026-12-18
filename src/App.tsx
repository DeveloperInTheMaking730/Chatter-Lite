import { useCallback, useEffect, useRef, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { ChatWorkspace } from './components/ChatWorkspace';
import { JoinGroupInviteModal } from './components/JoinGroupInviteModal';
import { QuinnAssistant } from './components/QuinnAssistant';
import { QuinnFloatingButton } from './components/QuinnFloatingButton';
import { resolveMessageSoundForChat } from './components/SettingsPanels';
import { WelcomeScreen } from './components/WelcomeScreen';
import {
  formatCallDurationClock,
  useCallManager,
  type RecordedCallSummary,
} from './hooks/useCallManager';
import { sanitizeAvatarValue, shrinkAvatarDataUrlTo192 } from './lib/avatars';
import { clearChatCategoryAssignmentsStorage } from './lib/chatCategories';
import {
  createMessageId,
  getDefaultWebSocketUrl,
  isValidFriendCode,
  normalizeFriendCode,
} from './lib/friendCode';
import { playMessageNotificationSound } from './lib/messageSounds';
import { isValidGroupInviteToken } from './lib/groupInvite';
import { sanitizeMood } from './lib/mood';
import {
  loadQuinnAutomationSettings,
  moderateContentWithQuinn,
  saveQuinnAutomationSettings,
  sanitizeQuinnAutomationSettings,
} from './lib/quinnControls';
import {
  clearDecryptedBlobUrlCache,
  decryptChatMessageIfNeeded,
  decryptDirectEnvelope,
  encryptDirectMessage,
  encryptForSelf,
  encryptGroupMessage,
  ensureE2EEIdentity,
  generateGroupRoomKey,
  getCachedGroupRoomKey,
  getRawBytesFromGroupKey,
  importAndCacheGroupRoomKey,
  isValidSpkiPublicKeyFormat,
  loadCachedPeerPublicKeys,
  saveCachedPeerPublicKeys,
  unwrapGroupKeyEntry,
  wrapGroupKeyForMember,
  type DecryptedMessageContent,
  type E2EEIdentity,
} from './lib/e2ee';
import { WebSocketTransport, type ChatTransport } from './lib/transport';
import type {
  AuthenticatedAccount,
  AutoMessageConfig,
  ChatLocationData,
  ChatMessage,
  ChatThread,
  ConnectionState,
  GroupHistoryPolicy,
  GroupInvitePreview,
  GroupInviteRecord,
  GroupRoomRecord,
  IncomingConnectionRequest,
  MediaItem,
  MessageFontStyle,
  PollData,
  QuinnAutomationSettings,
  QuinnGoInsight,
  QuotedMessageRef,
  ScheduledMessageRecord,
  ServerOutboundEvent,
  UploadedAttachment,
  UserProfile,
  WrappedGroupKeyEntry,
} from './types/chat';

const SESSION_PROFILE_KEY = 'chatterlite_session_profile_v1';
const SESSION_AUTH_KEY = 'chatterlite_session_auth_v1';
const SESSION_AUTO_MESSAGE_KEY = 'chatterlite_auto_message_v1';
const SESSION_THREADS_PREFIX = 'chatterlite_threads_v1:';
const SESSION_ACTIVE_CHAT_PREFIX = 'chatterlite_active_chat_v1:';
const SESSION_SCHEDULED_PREFIX = 'chatterlite_scheduled_v1:';
const SESSION_BLOCKED_PREFIX = 'chatterlite_blocked_v1:';
const LOCAL_ACTIVE_PROFILE_KEY = 'chatterlite_active_profile_v1';
const LOCAL_ACTIVE_AUTH_KEY = 'chatterlite_active_auth_v1';
const LOCAL_ACTIVE_AUTO_KEY = 'chatterlite_active_auto_v1';
const LOCAL_THREADS_PREFIX = 'chatterlite_local_threads_v1:';
const LOCAL_BLOCKED_PREFIX = 'chatterlite_local_blocked_v1:';
const INVITE_BROADCAST_CHANNEL = 'chatterlite_invite_sync_v1';
const LOCAL_DELETED_FOR_ME_PREFIX = 'chatterlite_deleted_for_me_v1:';
const LOCAL_WIPED_GROUPS_PREFIX = 'chatterlite_wiped_groups_v1:';
const THEME_STORAGE_KEY = 'chatterlite_theme_v1';
const COMPACT_MODE_STORAGE_KEY = 'chatterlite_compact_mode_v1';
const MAX_MESSAGES_PER_THREAD = 150;
const DEFAULT_AUTO_MESSAGE_TEXT =
  "I'm currently away and will reply as soon as I'm back.";
const GROUP_ID_REGEX = /^GC-[A-Z0-9]{6,16}$/;

function extractInitialGroupInviteToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const url = new URL(window.location.href);
    const rawToken = url.searchParams.get('groupInvite')?.trim() ?? '';
    if (isValidGroupInviteToken(rawToken)) {
      url.searchParams.delete('groupInvite');
      window.history.replaceState({}, document.title, url.toString());
      return rawToken;
    }
  } catch {
    // Ignore malformed browser URL
  }
  return null;
}

function sanitizeBlockedCodesList(raw: unknown, selfCode?: string | null): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const normalizedSelf = selfCode ? normalizeFriendCode(selfCode) : '';
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = normalizeFriendCode(item);
    if (!isValidFriendCode(cleaned)) continue;
    if (normalizedSelf && cleaned === normalizedSelf) continue;
    seen.add(cleaned);
  }
  return Array.from(seen);
}

function readStoredBlockedCodes(profileCode: string | null, allowLocalFallback = false): string[] {
  if (!profileCode || !isValidFriendCode(profileCode)) return [];
  try {
    const raw =
      sessionStorage.getItem(`${SESSION_BLOCKED_PREFIX}${profileCode}`) ??
      (allowLocalFallback ? localStorage.getItem(`${LOCAL_BLOCKED_PREFIX}${profileCode}`) : null);
    if (!raw) return [];
    return sanitizeBlockedCodesList(JSON.parse(raw), profileCode);
  } catch {
    return [];
  }
}

function persistStoredBlockedCodes(profileCode: string, codes: string[]): void {
  if (!profileCode || !isValidFriendCode(profileCode)) return;
  try {
    const serialized = JSON.stringify(codes);
    sessionStorage.setItem(`${SESSION_BLOCKED_PREFIX}${profileCode}`, serialized);
    localStorage.setItem(`${LOCAL_BLOCKED_PREFIX}${profileCode}`, serialized);
  } catch {
    // Ignore storage errors
  }
}

function readStoredDeletedForMeIds(profileCode: string | null): Set<string> {
  if (!profileCode || !isValidFriendCode(profileCode)) return new Set();
  try {
    const raw = localStorage.getItem(`${LOCAL_DELETED_FOR_ME_PREFIX}${profileCode}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string' && item.length > 0));
  } catch {
    return new Set();
  }
}

function persistStoredDeletedForMeIds(profileCode: string, ids: Set<string>): void {
  if (!profileCode || !isValidFriendCode(profileCode)) return;
  try {
    const arr = Array.from(ids).slice(-2000);
    localStorage.setItem(`${LOCAL_DELETED_FOR_ME_PREFIX}${profileCode}`, JSON.stringify(arr));
  } catch {
    // Ignore storage errors
  }
}

function readStoredWipedGroupCutoffs(profileCode: string | null): Record<string, number> {
  if (!profileCode || !isValidFriendCode(profileCode)) return {};
  try {
    const raw = localStorage.getItem(`${LOCAL_WIPED_GROUPS_PREFIX}${profileCode}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [groupId, ts] of Object.entries(parsed)) {
      if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) {
        out[groupId] = ts;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function persistStoredWipedGroupCutoffs(
  profileCode: string,
  cutoffs: Record<string, number>
): void {
  if (!profileCode || !isValidFriendCode(profileCode)) return;
  try {
    if (Object.keys(cutoffs).length === 0) {
      localStorage.removeItem(`${LOCAL_WIPED_GROUPS_PREFIX}${profileCode}`);
    } else {
      localStorage.setItem(`${LOCAL_WIPED_GROUPS_PREFIX}${profileCode}`, JSON.stringify(cutoffs));
    }
  } catch {
    // Ignore storage errors
  }
}

function isGroupCode(code?: string | null): boolean {
  return Boolean(code && GROUP_ID_REGEX.test(code));
}

function appendCappedMessage(messages: ChatMessage[], nextMessage: ChatMessage): ChatMessage[] {
  const combined = [...messages, nextMessage];
  return combined.length > MAX_MESSAGES_PER_THREAD
    ? combined.slice(combined.length - MAX_MESSAGES_PER_THREAD)
    : combined;
}

function groupToChatThread(
  group: GroupRoomRecord,
  existing?: ChatThread,
  deletedForMeIds?: Set<string>
): ChatThread {
  const byId = new Map<string, ChatMessage>();
  const existingById = new Map<string, ChatMessage>();
  if (existing) {
    for (const msg of existing.messages) {
      existingById.set(msg.id, msg);
    }
  }
  for (const msg of group.messages) {
    if (deletedForMeIds?.has(msg.id)) {
      continue;
    }
    const prevMsg = existingById.get(msg.id);
    const sameCiphertext =
      Boolean(prevMsg?.e2ee) &&
      Boolean(msg.e2ee) &&
      prevMsg?.e2ee?.iv === msg.e2ee?.iv &&
      (prevMsg?.editedAt ?? 0) === (msg.editedAt ?? 0);
    if (prevMsg && prevMsg.e2ee && prevMsg.e2eeStatus === 'decrypted' && sameCiphertext) {
      byId.set(msg.id, {
        ...prevMsg,
        reactions: msg.reactions ?? prevMsg.reactions,
        pinned: msg.pinned ?? prevMsg.pinned,
        pinnedByCode: msg.pinnedByCode ?? prevMsg.pinnedByCode,
        pinnedByName: msg.pinnedByName ?? prevMsg.pinnedByName,
        pinnedAt: msg.pinnedAt ?? prevMsg.pinnedAt,
        forwarded: msg.forwarded || prevMsg.forwarded ? true : undefined,
        editedAt: msg.editedAt ?? prevMsg.editedAt,
        allowCopy: msg.allowCopy === false ? false : undefined,
        chatCode: group.id,
        status: 'sent',
      });
    } else {
      byId.set(msg.id, {
        ...msg,
        chatCode: group.id,
        status: 'sent',
      });
    }
  }
  if (existing) {
    for (const msg of existing.messages) {
      if (!byId.has(msg.id) && (msg.status === 'sending' || msg.e2eeStatus === 'key_pending')) {
        byId.set(msg.id, msg);
      }
    }
  }
  const mergedMessages = Array.from(byId.values())
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(-MAX_MESSAGES_PER_THREAD);

  const typingPeers = existing?.typingPeers ?? {};

  return {
    code: group.id,
    name: group.name,
    online: true,
    presence: 'online',
    isTyping: Object.keys(typingPeers).length > 0,
    typingPeers,
    connectionStatus: 'accepted',
    unreadCount: existing?.unreadCount ?? 0,
    lastActivity: Math.max(group.lastActivity, existing?.lastActivity ?? 0),
    messages: mergedMessages,
    isGroup: true,
    createdByCode: group.createdByCode,
    historyPolicy: group.historyPolicy,
    wrappedKeys: group.wrappedKeys ?? existing?.wrappedKeys,
    members: group.members,
  };
}

function toDecryptedContent(msg: ChatMessage): DecryptedMessageContent {
  return {
    kind: msg.kind ?? 'text',
    text: msg.text,
    fontStyle: msg.fontStyle,
    replyTo: msg.replyTo,
    audioDataUrl: msg.audioDataUrl,
    audioDurationSec: msg.audioDurationSec,
    mediaUrl: msg.mediaUrl,
    mediaProvider: msg.mediaProvider,
    fileName: msg.fileName,
    fileSize: msg.fileSize,
    fileMime: msg.fileMime,
    fileEncryption: msg.fileEncryption,
    sharedCode: msg.sharedCode,
    sharedName: msg.sharedName,
    location: msg.location,
    forwarded: msg.forwarded ? true : undefined,
    allowCopy: msg.allowCopy === false ? false : undefined,
  };
}

function readStoredProfile(allowLocalFallback = false): UserProfile | null {
  try {
    const raw =
      sessionStorage.getItem(SESSION_PROFILE_KEY) ??
      (allowLocalFallback ? localStorage.getItem(LOCAL_ACTIVE_PROFILE_KEY) : null);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserProfile;
    if (parsed?.name && parsed?.code && isValidFriendCode(parsed.code)) {
      const normalized: UserProfile = {
        name: String(parsed.name).trim().slice(0, 40),
        code: parsed.code,
        avatar: sanitizeAvatarValue(parsed.avatar),
        mood: sanitizeMood(parsed.mood),
      };
      if (allowLocalFallback && !sessionStorage.getItem(SESSION_PROFILE_KEY)) {
        sessionStorage.setItem(SESSION_PROFILE_KEY, JSON.stringify(normalized));
      }
      return normalized;
    }
    return null;
  } catch {
    return null;
  }
}

function persistStoredProfile(profile: UserProfile | null): void {
  try {
    if (profile) {
      const serialized = JSON.stringify(profile);
      sessionStorage.setItem(SESSION_PROFILE_KEY, serialized);
      localStorage.setItem(LOCAL_ACTIVE_PROFILE_KEY, serialized);
    } else {
      sessionStorage.removeItem(SESSION_PROFILE_KEY);
      localStorage.removeItem(LOCAL_ACTIVE_PROFILE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function readStoredAuth(
  hasProfile: boolean,
  allowLocalFallback = false
): { accountCode: string | null; authToken: string | null } {
  if (!hasProfile) return { accountCode: null, authToken: null };
  try {
    const raw =
      sessionStorage.getItem(SESSION_AUTH_KEY) ??
      (allowLocalFallback ? localStorage.getItem(LOCAL_ACTIVE_AUTH_KEY) : null);
    if (!raw) return { accountCode: null, authToken: null };
    const parsed = JSON.parse(raw) as { accountCode?: unknown; authToken?: unknown };
    const accountCode =
      typeof parsed?.accountCode === 'string' && parsed.accountCode.trim().length > 0
        ? parsed.accountCode.trim()
        : null;
    const authToken =
      typeof parsed?.authToken === 'string' && parsed.authToken.trim().length > 0
        ? parsed.authToken.trim()
        : null;
    if (!accountCode || !authToken) return { accountCode: null, authToken: null };
    if (allowLocalFallback && !sessionStorage.getItem(SESSION_AUTH_KEY)) {
      sessionStorage.setItem(SESSION_AUTH_KEY, JSON.stringify({ accountCode, authToken }));
    }
    return { accountCode, authToken };
  } catch {
    return { accountCode: null, authToken: null };
  }
}

function persistStoredAuth(accountCode: string | null, authToken: string | null): void {
  try {
    if (accountCode && authToken) {
      const serialized = JSON.stringify({ accountCode, authToken });
      sessionStorage.setItem(SESSION_AUTH_KEY, serialized);
      localStorage.setItem(LOCAL_ACTIVE_AUTH_KEY, serialized);
    } else {
      sessionStorage.removeItem(SESSION_AUTH_KEY);
      localStorage.removeItem(LOCAL_ACTIVE_AUTH_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function readStoredThreads(
  profileCode: string | null,
  allowLocalFallback = false
): Record<string, ChatThread> {
  if (!profileCode || !isValidFriendCode(profileCode)) return {};
  try {
    const raw =
      sessionStorage.getItem(`${SESSION_THREADS_PREFIX}${profileCode}`) ??
      (allowLocalFallback ? localStorage.getItem(`${LOCAL_THREADS_PREFIX}${profileCode}`) : null);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ChatThread>;
    if (!parsed || typeof parsed !== 'object') return {};
    const sanitized: Record<string, ChatThread> = {};
    for (const [code, thread] of Object.entries(parsed)) {
      if (!isValidFriendCode(code) || !thread || !Array.isArray(thread.messages)) continue;
      sanitized[code] = {
        ...thread,
        code,
        avatar: sanitizeAvatarValue(thread.avatar),
        mood: sanitizeMood(thread.mood),
        online: false,
        presence: 'offline',
        isTyping: false,
        messages: thread.messages.slice(-MAX_MESSAGES_PER_THREAD).map((m) =>
          m.status === 'sending' ? { ...m, status: 'offline' as const } : m
        ),
      };
    }
    return sanitized;
  } catch {
    return {};
  }
}

function persistStoredThreads(profileCode: string, threads: Record<string, ChatThread>): void {
  if (!profileCode || !isValidFriendCode(profileCode)) return;
  const directThreads: Record<string, ChatThread> = {};
  for (const [code, thread] of Object.entries(threads)) {
    if (!thread.isGroup && isValidFriendCode(code)) {
      directThreads[code] = thread;
    }
  }
  const sessionKey = `${SESSION_THREADS_PREFIX}${profileCode}`;
  const localKey = `${LOCAL_THREADS_PREFIX}${profileCode}`;
  try {
    const serialized = JSON.stringify(directThreads);
    sessionStorage.setItem(sessionKey, serialized);
    localStorage.setItem(localKey, serialized);
  } catch {
    // Strip large audio data URLs on quota overflow so text/contacts still persist
    try {
      const compact: Record<string, ChatThread> = {};
      for (const [code, thread] of Object.entries(directThreads)) {
        compact[code] = {
          ...thread,
          messages: thread.messages.slice(-50).map((m) =>
            m.audioDataUrl ? { ...m, audioDataUrl: undefined } : m
          ),
        };
      }
      const compactSerialized = JSON.stringify(compact);
      sessionStorage.setItem(sessionKey, compactSerialized);
      localStorage.setItem(localKey, compactSerialized);
    } catch {
      // Ignore storage errors
    }
  }
}

function readStoredActiveChat(
  profileCode: string | null,
  storedThreads: Record<string, ChatThread>
): string | null {
  if (!profileCode) return null;
  try {
    const raw = sessionStorage.getItem(`${SESSION_ACTIVE_CHAT_PREFIX}${profileCode}`);
    if (raw && ((isValidFriendCode(raw) && storedThreads[raw]) || isGroupCode(raw))) {
      return raw;
    }
    return null;
  } catch {
    return null;
  }
}

function readStoredScheduled(profileCode: string | null): ScheduledMessageRecord[] {
  if (!profileCode || !isValidFriendCode(profileCode)) return [];
  try {
    const raw = sessionStorage.getItem(`${SESSION_SCHEDULED_PREFIX}${profileCode}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ScheduledMessageRecord[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item) =>
          item &&
          typeof item.id === 'string' &&
          isValidFriendCode(item.toCode) &&
          typeof item.text === 'string' &&
          item.text.trim().length > 0 &&
          typeof item.scheduledAt === 'number' &&
          Number.isFinite(item.scheduledAt)
      )
      .sort((a, b) => a.scheduledAt - b.scheduledAt);
  } catch {
    return [];
  }
}

function persistStoredScheduled(
  profileCode: string,
  items: ScheduledMessageRecord[]
): void {
  if (!profileCode || !isValidFriendCode(profileCode)) return;
  try {
    sessionStorage.setItem(`${SESSION_SCHEDULED_PREFIX}${profileCode}`, JSON.stringify(items));
  } catch {
    // Ignore storage errors
  }
}

function readInitialDarkMode(): boolean {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  } catch {
    return false;
  }
}

function readInitialCompactMode(): boolean {
  try {
    return localStorage.getItem(COMPACT_MODE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function readStoredAutoMessage(): AutoMessageConfig {
  try {
    const raw = sessionStorage.getItem(SESSION_AUTO_MESSAGE_KEY);
    if (!raw) {
      return { enabled: false, text: DEFAULT_AUTO_MESSAGE_TEXT };
    }
    const parsed = JSON.parse(raw) as Partial<AutoMessageConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      text:
        typeof parsed.text === 'string' && parsed.text.trim().length > 0
          ? parsed.text.slice(0, 280)
          : DEFAULT_AUTO_MESSAGE_TEXT,
      quinnSmartReply: Boolean(parsed.quinnSmartReply),
      quinnTone:
        parsed.quinnTone === 'friendly' ||
        parsed.quinnTone === 'professional' ||
        parsed.quinnTone === 'brief' ||
        parsed.quinnTone === 'witty'
          ? parsed.quinnTone
          : 'friendly',
      quinnContext:
        typeof parsed.quinnContext === 'string' ? parsed.quinnContext.slice(0, 140) : '',
    };
  } catch {
    return { enabled: false, text: DEFAULT_AUTO_MESSAGE_TEXT };
  }
}

function applyReaction(
  existing: Record<string, string[]> | undefined,
  emoji: string,
  userCode: string,
  action: 'add' | 'remove'
): Record<string, string[]> | undefined {
  const next: Record<string, string[]> = { ...(existing ?? {}) };
  const currentUsers = next[emoji] ?? [];

  if (action === 'add') {
    if (!currentUsers.includes(userCode)) {
      next[emoji] = [...currentUsers, userCode];
    }
  } else {
    const filtered = currentUsers.filter((code) => code !== userCode);
    if (filtered.length > 0) {
      next[emoji] = filtered;
    } else {
      delete next[emoji];
    }
  }

  return Object.keys(next).length > 0 ? next : undefined;
}

export default function App() {
  const [initialBootData] = useState(() => {
    const initialInviteToken = extractInitialGroupInviteToken();
    const allowLocalRestore = Boolean(initialInviteToken);
    const storedProfile = readStoredProfile(allowLocalRestore);
    const storedAuth = readStoredAuth(Boolean(storedProfile), allowLocalRestore);
    const storedThreads = readStoredThreads(storedProfile?.code ?? null, allowLocalRestore);
    const storedActiveChat = readStoredActiveChat(storedProfile?.code ?? null, storedThreads);
    const storedScheduled = readStoredScheduled(storedProfile?.code ?? null);
    const storedBlocked = readStoredBlockedCodes(storedProfile?.code ?? null, allowLocalRestore);
    return {
      initialInviteToken,
      storedProfile,
      storedAuth,
      storedThreads,
      storedActiveChat,
      storedScheduled,
      storedBlocked,
    };
  });

  const [profile, setProfile] = useState<UserProfile | null>(initialBootData.storedProfile);
  const [isDark, setIsDark] = useState<boolean>(readInitialDarkMode);
  const [compactMode, setCompactMode] = useState<boolean>(readInitialCompactMode);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );
  const [callExpandSignal, setCallExpandSignal] = useState(0);
  const [isQuinnOpen, setIsQuinnOpen] = useState(false);
  const [quinnInitialTab, setQuinnInitialTab] = useState<'chat' | 'controls'>('chat');
  const [quinnSettings, setQuinnSettings] = useState<QuinnAutomationSettings>(
    loadQuinnAutomationSettings
  );
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [connectionDetail, setConnectionDetail] = useState<string | undefined>();
  const [threads, setThreads] = useState<Record<string, ChatThread>>(
    initialBootData.storedThreads
  );
  const [scheduledMessages, setScheduledMessages] = useState<ScheduledMessageRecord[]>(
    initialBootData.storedScheduled
  );
  const [scheduleNotice, setScheduleNotice] = useState<string | null>(null);
  const [incomingRequests, setIncomingRequests] = useState<IncomingConnectionRequest[]>([]);
  const [blockedCodes, setBlockedCodes] = useState<string[]>(initialBootData.storedBlocked);
  const [activeChatCode, setActiveChatCode] = useState<string | null>(
    initialBootData.storedActiveChat
  );
  const [accountCode, setAccountCode] = useState<string | null>(
    initialBootData.storedAuth.accountCode
  );
  const [authToken, setAuthToken] = useState<string | null>(
    initialBootData.storedAuth.authToken
  );
  const [autoMessageConfig, setAutoMessageConfig] =
    useState<AutoMessageConfig>(readStoredAutoMessage);
  const [isPageVisible, setIsPageVisible] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.visibilityState === 'visible' : true
  );
  const [isInternetConnected, setIsInternetConnected] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(
    () => initialBootData.initialInviteToken
  );
  const [pendingInvitePreview, setPendingInvitePreview] =
    useState<GroupInvitePreview | null>(null);
  const [pendingInviteError, setPendingInviteError] = useState<string | null>(null);

  const transportRef = useRef<ChatTransport | null>(null);
  const authTokenRef = useRef<string | null>(null);
  const accountCodeRef = useRef<string | null>(accountCode);
  const profileRef = useRef<UserProfile | null>(profile);
  const activeChatCodeRef = useRef<string | null>(activeChatCode);
  const threadsRef = useRef<Record<string, ChatThread>>(threads);
  const scheduledMessagesRef = useRef<ScheduledMessageRecord[]>(scheduledMessages);
  const incomingRequestsRef = useRef<IncomingConnectionRequest[]>(incomingRequests);
  const blockedCodesRef = useRef<string[]>(blockedCodes);
  useEffect(() => {
    blockedCodesRef.current = blockedCodes;
  }, [blockedCodes]);
  const typingClearTimersRef = useRef<Record<string, number>>({});
  const autoMessageConfigRef = useRef<AutoMessageConfig>(autoMessageConfig);
  const quinnSettingsRef = useRef<QuinnAutomationSettings>(quinnSettings);
  const autoRepliedPeersRef = useRef<Set<string>>(new Set());
  const sentReadReceiptIdsRef = useRef<Set<string>>(new Set());
  const e2eeIdentityRef = useRef<E2EEIdentity | null>(null);
  const [myPublicKey, setMyPublicKey] = useState<string | null>(null);
  const peerPublicKeysRef = useRef<Record<string, string>>(
    loadCachedPeerPublicKeys(initialBootData.storedProfile?.code ?? '')
  );
  const deletedForMeRef = useRef<Set<string>>(
    readStoredDeletedForMeIds(initialBootData.storedProfile?.code ?? null)
  );
  const wipedGroupCutoffsRef = useRef<Record<string, number>>(
    readStoredWipedGroupCutoffs(initialBootData.storedProfile?.code ?? null)
  );
  const sendEncryptedDirectMessageRef = useRef<
    ((targetCode: string, message: ChatMessage) => Promise<void>) | null
  >(null);
  const syncGroupE2EEKeysRef = useRef<
    ((group: {
      id: string;
      members?: { code: string }[];
      wrappedKeys?: Record<string, WrappedGroupKeyEntry>;
      allowCreateKey?: boolean;
    }) => Promise<CryptoKey | null>) | null
  >(null);

  const handleCallRecorded = useCallback((summary: RecordedCallSummary) => {
    const me = profileRef.current;
    if (!me) return;
    const durationText = formatCallDurationClock(summary.durationSec);
    const callLabel = summary.callType === 'video' ? 'Video call' : 'Voice call';
    const recordId = `call_${summary.callId}`;

    setThreads((prev) => {
      const existing = prev[summary.peerCode];
      if (!existing) return prev;
      if (existing.messages.some((m) => m.id === recordId)) {
        return prev;
      }
      const isOutgoing = summary.direction === 'outgoing';
      const entry: ChatMessage = {
        id: recordId,
        chatCode: summary.peerCode,
        senderCode: isOutgoing ? me.code : summary.peerCode,
        senderName: isOutgoing ? me.name : summary.peerName,
        kind: 'text',
        text: `${callLabel} · ${durationText}`,
        callRecord: {
          callType: summary.callType,
          direction: summary.direction,
          durationSec: summary.durationSec,
          endedBy: summary.endedBy,
        },
        e2eeStatus: 'unencrypted',
        timestamp: summary.endedAt,
        status: 'sent',
      };
      return {
        ...prev,
        [summary.peerCode]: {
          ...existing,
          lastActivity: Math.max(existing.lastActivity, summary.endedAt),
          messages: appendCappedMessage(existing.messages, entry),
        },
      };
    });
  }, []);

  const {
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
    dismissNotice,
    startCall,
    acceptIncomingCall,
    declineIncomingCall,
    endCall,
    toggleMute,
    toggleCamera,
    switchAudioDevice,
    switchVideoDevice,
    sendCallReaction,
    screenShare,
    handleCallEvent,
    handlePeerStatusChange,
  } = useCallManager({ profile, transportRef, onCallRecorded: handleCallRecorded });

  const handleCallEventRef = useRef(handleCallEvent);
  const handlePeerStatusChangeRef = useRef(handlePeerStatusChange);
  const hasActiveCallRef = useRef(Boolean(callSession));
  useEffect(() => {
    handleCallEventRef.current = handleCallEvent;
  }, [handleCallEvent]);
  useEffect(() => {
    handlePeerStatusChangeRef.current = handlePeerStatusChange;
  }, [handlePeerStatusChange]);
  useEffect(() => {
    hasActiveCallRef.current = Boolean(callSession);
  }, [callSession]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [isDark]);

  useEffect(() => {
    try {
      localStorage.setItem(COMPACT_MODE_STORAGE_KEY, String(compactMode));
    } catch {
      // Ignore storage errors
    }
  }, [compactMode]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Ignore if fullscreen is blocked by browser or iframe policy
    }
  }, []);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    const handleGlobalKeyDown = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === 'F11') {
        ev.preventDefault();
        if (hasActiveCallRef.current) {
          setCallExpandSignal((n) => n + 1);
        }
        void toggleFullscreen();
      }
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('keydown', handleGlobalKeyDown);
    };
  }, [toggleFullscreen]);

  useEffect(() => {
    const syncNetworkAndVisibility = () => {
      setIsPageVisible(document.visibilityState === 'visible');
      setIsInternetConnected(typeof navigator !== 'undefined' ? navigator.onLine : true);
    };
    const handleOnline = () => {
      setIsInternetConnected(true);
      if (profileRef.current && transportRef.current) {
        transportRef.current.connect();
      }
    };
    const handleOffline = () => {
      setIsInternetConnected(false);
    };

    document.addEventListener('visibilitychange', syncNetworkAndVisibility);
    window.addEventListener('focus', syncNetworkAndVisibility);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      document.removeEventListener('visibilitychange', syncNetworkAndVisibility);
      window.removeEventListener('focus', syncNetworkAndVisibility);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    profileRef.current = profile;
    deletedForMeRef.current = readStoredDeletedForMeIds(profile?.code ?? null);
    wipedGroupCutoffsRef.current = readStoredWipedGroupCutoffs(profile?.code ?? null);
  }, [profile]);

  useEffect(() => {
    activeChatCodeRef.current = activeChatCode;
    if (!profile) return;
    try {
      if (activeChatCode) {
        sessionStorage.setItem(`${SESSION_ACTIVE_CHAT_PREFIX}${profile.code}`, activeChatCode);
      } else {
        sessionStorage.removeItem(`${SESSION_ACTIVE_CHAT_PREFIX}${profile.code}`);
      }
    } catch {
      // Ignore storage errors
    }
  }, [activeChatCode, profile]);

  useEffect(() => {
    threadsRef.current = threads;
    if (profile) {
      persistStoredThreads(profile.code, threads);
    }
  }, [threads, profile]);

  useEffect(() => {
    scheduledMessagesRef.current = scheduledMessages;
    if (profile) {
      persistStoredScheduled(profile.code, scheduledMessages);
    }
  }, [scheduledMessages, profile]);

  useEffect(() => {
    incomingRequestsRef.current = incomingRequests;
  }, [incomingRequests]);

  useEffect(() => {
    autoMessageConfigRef.current = autoMessageConfig;
  }, [autoMessageConfig]);

  useEffect(() => {
    authTokenRef.current = authToken;
  }, [authToken]);

  useEffect(() => {
    accountCodeRef.current = accountCode;
  }, [accountCode]);

  useEffect(() => {
    quinnSettingsRef.current = quinnSettings;
  }, [quinnSettings]);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/quinn/settings', { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok || controller.signal.aborted) return;
        const data = (await res.json().catch(() => ({}))) as {
          settings?: Partial<QuinnAutomationSettings>;
        };
        if (!data.settings || controller.signal.aborted) return;
        const hydrated = sanitizeQuinnAutomationSettings(data.settings);
        quinnSettingsRef.current = hydrated;
        setQuinnSettings(hydrated);
        saveQuinnAutomationSettings(hydrated);
        if (hydrated.autoAwayReply !== autoMessageConfigRef.current.enabled) {
          const nextAuto: AutoMessageConfig = {
            ...autoMessageConfigRef.current,
            enabled: hydrated.autoAwayReply,
          };
          autoMessageConfigRef.current = nextAuto;
          setAutoMessageConfig(nextAuto);
          try {
            sessionStorage.setItem(SESSION_AUTO_MESSAGE_KEY, JSON.stringify(nextAuto));
          } catch {
            // Ignore storage errors
          }
          transportRef.current?.send({
            type: 'set_presence',
            presence: nextAuto.enabled ? 'away' : 'online',
          });
        }
      })
      .catch(() => {
        // Keep local Quinn settings if offline
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const bootProfile = initialBootData.storedProfile;
    const bootToken = initialBootData.storedAuth.authToken;
    if (!bootProfile || !bootToken) return;

    const controller = new AbortController();
    fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${bootToken}` },
      signal: controller.signal,
    })
      .then(async (res) => {
        if (res.status === 401) {
          setAccountCode(null);
          setAuthToken(null);
          persistStoredAuth(null, null);
          return;
        }
        if (!res.ok) return;
        const data = (await res.json().catch(() => ({}))) as {
          account?: AuthenticatedAccount;
        };
        const account = data.account;
        if (!account || controller.signal.aborted) return;

        setAccountCode(account.accountCode);
        persistStoredAuth(account.accountCode, bootToken);

        const current = profileRef.current;
        if (current && current.code === account.friendCode) {
          const syncedName = account.name?.trim().slice(0, 40) || current.name;
          const syncedAvatar = sanitizeAvatarValue(account.avatar);
          const syncedMood = 'mood' in account ? sanitizeMood(account.mood) : current.mood;
          if (
            syncedName !== current.name ||
            syncedAvatar !== current.avatar ||
            syncedMood !== current.mood
          ) {
            const nextProfile: UserProfile = {
              ...current,
              name: syncedName,
              avatar: syncedAvatar,
              mood: syncedMood,
            };
            profileRef.current = nextProfile;
            setProfile(nextProfile);
            persistStoredProfile(nextProfile);
            transportRef.current?.updateProfile(nextProfile);
          }
          if (Array.isArray(account.blockedCodes)) {
            const syncedBlocked = sanitizeBlockedCodesList(account.blockedCodes, current.code);
            blockedCodesRef.current = syncedBlocked;
            setBlockedCodes(syncedBlocked);
            persistStoredBlockedCodes(current.code, syncedBlocked);
            transportRef.current?.send({
              type: 'sync_blocked',
              blockedCodes: syncedBlocked,
            });
          }
        }

        if (account.autoMessageConfig) {
          const syncedAuto: AutoMessageConfig = {
            enabled: Boolean(account.autoMessageConfig.enabled),
            text:
              account.autoMessageConfig.text?.trim().slice(0, 280) ||
              DEFAULT_AUTO_MESSAGE_TEXT,
            quinnSmartReply: Boolean(account.autoMessageConfig.quinnSmartReply),
            quinnTone: account.autoMessageConfig.quinnTone ?? 'friendly',
            quinnContext:
              typeof account.autoMessageConfig.quinnContext === 'string'
                ? account.autoMessageConfig.quinnContext.slice(0, 140)
                : '',
          };
          autoMessageConfigRef.current = syncedAuto;
          setAutoMessageConfig(syncedAuto);
          if (quinnSettingsRef.current.autoAwayReply !== syncedAuto.enabled) {
            const syncedQuinn: QuinnAutomationSettings = {
              ...quinnSettingsRef.current,
              autoAwayReply: syncedAuto.enabled,
            };
            quinnSettingsRef.current = syncedQuinn;
            setQuinnSettings(syncedQuinn);
            saveQuinnAutomationSettings(syncedQuinn);
          }
          try {
            sessionStorage.setItem(SESSION_AUTO_MESSAGE_KEY, JSON.stringify(syncedAuto));
          } catch {
            // Ignore storage errors
          }
          transportRef.current?.send({
            type: 'set_presence',
            presence: syncedAuto.enabled ? 'away' : 'online',
          });
        }
      })
      .catch(() => {
        // Ignore transient offline boot errors
      });

    return () => controller.abort();
  }, [initialBootData]);

  const clearAllTypingTimers = useCallback(() => {
    Object.values(typingClearTimersRef.current).forEach((timerId) => {
      window.clearTimeout(timerId);
    });
    typingClearTimersRef.current = {};
  }, []);

  useEffect(() => {
    return () => {
      clearAllTypingTimers();
    };
  }, [clearAllTypingTimers]);

  const buildGroupHeaders = useCallback((friendCode: string): Record<string, string> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Friend-Code': friendCode,
    };
    if (authTokenRef.current) {
      headers.Authorization = `Bearer ${authTokenRef.current}`;
    }
    return headers;
  }, []);

  const getOrInitE2EEIdentity = useCallback(async (friendCode: string): Promise<E2EEIdentity> => {
    if (e2eeIdentityRef.current && e2eeIdentityRef.current.friendCode === friendCode) {
      return e2eeIdentityRef.current;
    }
    const identity = await ensureE2EEIdentity(friendCode);
    e2eeIdentityRef.current = identity;
    setMyPublicKey(identity.publicKeySpki);
    transportRef.current?.setPublicKey(identity.publicKeySpki);
    return identity;
  }, []);

  const fetchPeerPublicKeys = useCallback(async (codes: string[]): Promise<Record<string, string>> => {
    const clean = Array.from(new Set(codes.filter((c) => isValidFriendCode(c))));
    if (clean.length === 0) return {};
    try {
      const res = await fetch(`/api/e2ee/keys?codes=${encodeURIComponent(clean.join(','))}`);
      if (!res.ok) return {};
      const data = (await res.json().catch(() => ({}))) as { keys?: Record<string, unknown> };
      const out: Record<string, string> = {};
      if (data.keys && typeof data.keys === 'object') {
        for (const [code, rawKey] of Object.entries(data.keys)) {
          if (isValidFriendCode(code) && isValidSpkiPublicKeyFormat(rawKey)) {
            out[code] = rawKey;
          }
        }
      }
      return out;
    } catch {
      return {};
    }
  }, []);

  const retryDecryptPendingMessages = useCallback(
    async (threadCode: string) => {
      const currentProfile = profileRef.current;
      const thread = threadsRef.current[threadCode];
      if (!currentProfile || !thread) return;
      const pending = thread.messages.filter(
        (m) => m.e2ee && (m.e2eeStatus === 'key_pending' || m.e2eeStatus === 'decrypt_failed')
      );
      if (pending.length === 0) return;

      const identity = await getOrInitE2EEIdentity(currentProfile.code).catch(() => null);
      if (!identity) return;

      const peerPub =
        peerPublicKeysRef.current[threadCode] ?? thread.peerPublicKey;
      const decryptedMap = new Map<string, ChatMessage>();
      await Promise.all(
        pending.map(async (msg) => {
          const dec = await decryptChatMessageIfNeeded({
            identity,
            message: msg,
            peerCode: threadCode,
            peerPublicKey: peerPub,
            isGroup: thread.isGroup,
            groupWrappedKeys: thread.wrappedKeys,
          });
          if (dec.e2eeStatus === 'decrypted') {
            decryptedMap.set(dec.id, dec);
          }
        })
      );

      if (decryptedMap.size === 0) return;
      setThreads((prev) => {
        const latest = prev[threadCode];
        if (!latest) return prev;
        return {
          ...prev,
          [threadCode]: {
            ...latest,
            messages: latest.messages.map((m) => decryptedMap.get(m.id) ?? m),
          },
        };
      });
    },
    [getOrInitE2EEIdentity]
  );

  const recordPeerPublicKey = useCallback(
    (peerCode: string, rawKey?: string | null) => {
      if (!isValidFriendCode(peerCode) || !isValidSpkiPublicKeyFormat(rawKey)) {
        return;
      }
      const changed = peerPublicKeysRef.current[peerCode] !== rawKey;
      if (changed) {
        const nextKeys = { ...peerPublicKeysRef.current, [peerCode]: rawKey };
        peerPublicKeysRef.current = nextKeys;
        const myCode = profileRef.current?.code;
        if (myCode) {
          saveCachedPeerPublicKeys(myCode, nextKeys);
        }
      }
      setThreads((prev) => {
        const existing = prev[peerCode];
        if (!existing || existing.peerPublicKey === rawKey) return prev;
        return {
          ...prev,
          [peerCode]: {
            ...existing,
            peerPublicKey: rawKey,
          },
        };
      });
      if (changed) {
        void retryDecryptPendingMessages(peerCode);

        const myCode = profileRef.current?.code;
        const directThread = threadsRef.current[peerCode];
        if (myCode && directThread && !directThread.isGroup) {
          const pendingOutgoing = directThread.messages.filter(
            (m) => m.senderCode === myCode && m.e2eeStatus === 'key_pending'
          );
          if (pendingOutgoing.length > 0 && sendEncryptedDirectMessageRef.current) {
            setThreads((prev) => {
              const latest = prev[peerCode];
              if (!latest) return prev;
              const pendingIds = new Set(pendingOutgoing.map((m) => m.id));
              return {
                ...prev,
                [peerCode]: {
                  ...latest,
                  messages: latest.messages.map((m) =>
                    pendingIds.has(m.id) ? { ...m, status: 'sending' as const } : m
                  ),
                },
              };
            });
            pendingOutgoing.forEach((msg) => {
              void sendEncryptedDirectMessageRef.current?.(peerCode, { ...msg, status: 'sending' });
            });
          }
        }

        if (syncGroupE2EEKeysRef.current) {
          for (const thread of Object.values(threadsRef.current)) {
            if (
              thread.isGroup &&
              thread.members?.some((member) => member.code === peerCode) &&
              !thread.wrappedKeys?.[peerCode]
            ) {
              void syncGroupE2EEKeysRef.current({
                id: thread.code,
                members: thread.members,
                wrappedKeys: thread.wrappedKeys,
              });
            }
          }
        }
      }
    },
    [retryDecryptPendingMessages]
  );

  const resolvePeerPublicKey = useCallback(
    async (peerCode: string): Promise<string | null> => {
      const cached =
        peerPublicKeysRef.current[peerCode] ?? threadsRef.current[peerCode]?.peerPublicKey;
      if (isValidSpkiPublicKeyFormat(cached)) {
        return cached;
      }
      const fetched = await fetchPeerPublicKeys([peerCode]);
      const remoteKey = fetched[peerCode];
      if (isValidSpkiPublicKeyFormat(remoteKey)) {
        recordPeerPublicKey(peerCode, remoteKey);
        return remoteKey;
      }
      transportRef.current?.send({ type: 'lookup', targetCode: peerCode });
      return null;
    },
    [fetchPeerPublicKeys, recordPeerPublicKey]
  );

  const syncGroupE2EEKeys = useCallback(
    async (group: {
      id: string;
      members?: { code: string }[];
      wrappedKeys?: Record<string, WrappedGroupKeyEntry>;
      allowCreateKey?: boolean;
    }): Promise<CryptoKey | null> => {
      const currentProfile = profileRef.current;
      if (!currentProfile) return null;
      const myCode = currentProfile.code;
      const identity = await getOrInitE2EEIdentity(myCode).catch(() => null);
      if (!identity) return null;

      let wrappedMap: Record<string, WrappedGroupKeyEntry> = { ...(group.wrappedKeys ?? {}) };
      let roomKey = getCachedGroupRoomKey(group.id, 1);

      if (!roomKey && wrappedMap[myCode]) {
        try {
          const unwrapped = await unwrapGroupKeyEntry({
            identity,
            groupId: group.id,
            entry: wrappedMap[myCode],
          });
          roomKey = unwrapped.cryptoKey;
        } catch {
          roomKey = null;
        }
      }

      if (!roomKey && Object.keys(wrappedMap).length === 0 && group.allowCreateKey) {
        const rawBytes = await generateGroupRoomKey();
        roomKey = await importAndCacheGroupRoomKey(group.id, 1, rawBytes);
      }

      if (!roomKey) return null;

      const memberCodes = Array.from(
        new Set([myCode, ...(group.members ?? []).map((m) => m.code)].filter((c) => isValidFriendCode(c)))
      );
      const missingCodes = memberCodes.filter((c) => !wrappedMap[c]);
      if (missingCodes.length > 0) {
        const needFetch = missingCodes.filter(
          (c) => c !== myCode && !isValidSpkiPublicKeyFormat(peerPublicKeysRef.current[c])
        );
        const fetched = needFetch.length > 0 ? await fetchPeerPublicKeys(needFetch) : {};
        for (const [c, k] of Object.entries(fetched)) {
          recordPeerPublicKey(c, k);
        }

        const rawBytes = await getRawBytesFromGroupKey(roomKey);
        const newEntries: Record<string, WrappedGroupKeyEntry> = {};
        for (const memberCode of missingCodes) {
          const pubKey =
            memberCode === myCode
              ? identity.publicKeySpki
              : peerPublicKeysRef.current[memberCode] ?? fetched[memberCode];
          if (!isValidSpkiPublicKeyFormat(pubKey)) continue;
          newEntries[memberCode] = await wrapGroupKeyForMember({
            identity,
            groupId: group.id,
            recipientCode: memberCode,
            recipientPublicKey: pubKey,
            rawRoomKey: rawBytes,
            keyVersion: 1,
          });
        }

        if (Object.keys(newEntries).length > 0) {
          wrappedMap = { ...wrappedMap, ...newEntries };
          setThreads((prev) => {
            const existing = prev[group.id];
            if (!existing) return prev;
            return {
              ...prev,
              [group.id]: {
                ...existing,
                wrappedKeys: { ...(existing.wrappedKeys ?? {}), ...newEntries },
              },
            };
          });
          void fetch(`/api/groups/${encodeURIComponent(group.id)}/keys`, {
            method: 'POST',
            headers: buildGroupHeaders(myCode),
            body: JSON.stringify({
              callerCode: myCode,
              wrappedKeys: newEntries,
            }),
          }).catch(() => {});
        }
      }

      return roomKey;
    },
    [buildGroupHeaders, fetchPeerPublicKeys, getOrInitE2EEIdentity, recordPeerPublicKey]
  );

  syncGroupE2EEKeysRef.current = syncGroupE2EEKeys;

  const hydrateGroupWithDecryption = useCallback(
    async (group: GroupRoomRecord) => {
      const currentProfile = profileRef.current;
      if (!currentProfile) return;
      const wipedCutoff = wipedGroupCutoffsRef.current[group.id] ?? 0;
      if (wipedCutoff > 0 && group.lastActivity <= wipedCutoff) {
        return;
      }
      const identity = await getOrInitE2EEIdentity(currentProfile.code).catch(() => null);

      setThreads((prev) => ({
        ...prev,
        [group.id]: groupToChatThread(group, prev[group.id], deletedForMeRef.current),
      }));

      await syncGroupE2EEKeys({
        id: group.id,
        members: group.members,
        wrappedKeys: group.wrappedKeys,
      });

      if (!identity) return;

      const decryptedById = new Map<string, ChatMessage>();
      const encryptedMsgs = group.messages.filter(
        (m) => Boolean(m.e2ee) && !deletedForMeRef.current.has(m.id)
      );
      if (encryptedMsgs.length === 0) return;

      await Promise.all(
        encryptedMsgs.map(async (m) => {
          const msgWithChat: ChatMessage = { ...m, chatCode: group.id, status: 'sent' };
          const dec = await decryptChatMessageIfNeeded({
            identity,
            message: msgWithChat,
            isGroup: true,
            groupWrappedKeys: group.wrappedKeys,
          });
          decryptedById.set(dec.id, dec);
        })
      );

      setThreads((prev) => {
        const existing = prev[group.id];
        if (!existing) return prev;
        return {
          ...prev,
          [group.id]: {
            ...existing,
            messages: existing.messages.map((m) => decryptedById.get(m.id) ?? m),
          },
        };
      });
    },
    [getOrInitE2EEIdentity, syncGroupE2EEKeys]
  );

  const applyPeerTypingState = useCallback(
    (threadCode: string, senderCode: string, senderName: string, isTyping: boolean, createIfMissing = false) => {
      const timerKey = `${threadCode}:${senderCode}`;
      if (typingClearTimersRef.current[timerKey]) {
        window.clearTimeout(typingClearTimersRef.current[timerKey]);
        delete typingClearTimersRef.current[timerKey];
      }

      if (isTyping) {
        typingClearTimersRef.current[timerKey] = window.setTimeout(() => {
          delete typingClearTimersRef.current[timerKey];
          setThreads((prev) => {
            const target = prev[threadCode];
            if (!target) return prev;
            const nextPeers = { ...(target.typingPeers ?? {}) };
            if (!(senderCode in nextPeers)) return prev;
            delete nextPeers[senderCode];
            return {
              ...prev,
              [threadCode]: {
                ...target,
                typingPeers: nextPeers,
                isTyping: Object.keys(nextPeers).length > 0,
              },
            };
          });
        }, 4200);
      }

      setThreads((prev) => {
        let existing = prev[threadCode];
        if (!existing) {
          if (!createIfMissing) return prev;
          existing = {
            code: threadCode,
            name: senderName || threadCode,
            avatar: undefined,
            online: true,
            presence: 'online' as const,
            isTyping: false,
            typingPeers: {},
            connectionStatus: 'accepted' as const,
            unreadCount: 0,
            lastActivity: Date.now(),
            messages: [],
          };
        }
        const nextPeers = { ...(existing.typingPeers ?? {}) };
        if (isTyping) {
          nextPeers[senderCode] = senderName || senderCode;
        } else {
          delete nextPeers[senderCode];
        }
        return {
          ...prev,
          [threadCode]: {
            ...existing,
            ...(createIfMissing
              ? {
                  name: senderName || existing.name,
                  online: true,
                  presence: existing.presence === 'away' ? 'away' : 'online',
                }
              : {}),
            typingPeers: nextPeers,
            isTyping: Object.keys(nextPeers).length > 0,
          },
        };
      });
    },
    []
  );

  const sendEncryptedDirectMessage = useCallback(
    async (targetCode: string, message: ChatMessage) => {
      const currentProfile = profileRef.current;
      if (!currentProfile) return;
      try {
        const [identity, peerPub] = await Promise.all([
          getOrInitE2EEIdentity(currentProfile.code),
          resolvePeerPublicKey(targetCode),
        ]);
        if (!peerPub) {
          setThreads((prev) => {
            const existing = prev[targetCode];
            if (!existing) return prev;
            return {
              ...prev,
              [targetCode]: {
                ...existing,
                messages: existing.messages.map((m) =>
                  m.id === message.id
                    ? { ...m, status: 'offline' as const, e2eeStatus: 'key_pending' as const }
                    : m
                ),
              },
            };
          });
          setScheduleNotice(
            `Waiting for ${targetCode}'s end-to-end encryption key. Ask them to come online or refresh before sending.`
          );
          return;
        }

        const e2ee = await encryptDirectMessage({
          identity,
          recipientCode: targetCode,
          recipientPublicKey: peerPub,
          messageId: message.id,
          content: toDecryptedContent(message),
        });

        setThreads((prev) => {
          const existing = prev[targetCode];
          if (!existing) return prev;
          return {
            ...prev,
            [targetCode]: {
              ...existing,
              messages: existing.messages.map((m) =>
                m.id === message.id ? { ...m, e2ee, e2eeStatus: 'decrypted' as const } : m
              ),
            },
          };
        });

        transportRef.current?.send({
          type: 'message',
          id: message.id,
          fromCode: currentProfile.code,
          fromName: currentProfile.name,
          toCode: targetCode,
          kind: 'text',
          text: '[Encrypted message]',
          e2ee,
          timestamp: message.timestamp,
          isAutoMessage: message.isAutoMessage,
          ...(message.forwarded ? { forwarded: true } : {}),
          ...(message.allowCopy === false ? { allowCopy: false } : {}),
        });
      } catch {
        setThreads((prev) => {
          const existing = prev[targetCode];
          if (!existing) return prev;
          return {
            ...prev,
            [targetCode]: {
              ...existing,
              messages: existing.messages.map((m) =>
                m.id === message.id
                  ? { ...m, status: 'offline' as const, e2eeStatus: 'decrypt_failed' as const }
                  : m
              ),
            },
          };
        });
        setScheduleNotice('Unable to end-to-end encrypt message in this browser.');
      }
    },
    [getOrInitE2EEIdentity, resolvePeerPublicKey]
  );

  sendEncryptedDirectMessageRef.current = sendEncryptedDirectMessage;

  const handleToggleDark = useCallback(() => {
    setIsDark((prev) => !prev);
  }, []);

  const handleToggleCompactMode = useCallback(() => {
    setCompactMode((prev) => !prev);
  }, []);

  const handleUpdateQuinnSetting = useCallback(
    <K extends keyof QuinnAutomationSettings>(key: K, value: QuinnAutomationSettings[K]) => {
      if (
        key === 'moderateUsernames' ||
        key === 'moderateAvatars' ||
        key === 'autoCompressImages'
      ) {
        return;
      }
      setQuinnSettings((prev) => {
        const next = {
          ...prev,
          [key]: value,
          moderateUsernames: true,
          moderateAvatars: true,
          autoCompressImages: true,
        };
        quinnSettingsRef.current = next;
        saveQuinnAutomationSettings(next);
        return next;
      });

      if (key === 'autoAwayReply' && typeof value === 'boolean') {
        const prevAuto = autoMessageConfigRef.current;
        if (prevAuto.enabled !== value) {
          const nextAuto: AutoMessageConfig = {
            ...prevAuto,
            enabled: value,
          };
          autoRepliedPeersRef.current.clear();
          autoMessageConfigRef.current = nextAuto;
          setAutoMessageConfig(nextAuto);
          try {
            sessionStorage.setItem(SESSION_AUTO_MESSAGE_KEY, JSON.stringify(nextAuto));
          } catch {
            // Ignore storage errors
          }
          transportRef.current?.send({
            type: 'set_presence',
            presence: value ? 'away' : 'online',
          });
          if (authTokenRef.current) {
            void fetch('/api/auth/account', {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${authTokenRef.current}`,
              },
              body: JSON.stringify({ autoMessageConfig: nextAuto }),
            }).catch(() => {
              // Ignore transient network sync failures
            });
          }
        }
      }

      void fetch('/api/quinn/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [key]: value }),
      }).catch(() => {
        // Ignore transient network sync failures
      });
    },
    []
  );

  const handleUpdateAutoMessage = useCallback((nextConfig: AutoMessageConfig) => {
    const normalized: AutoMessageConfig = {
      enabled: nextConfig.enabled,
      text: nextConfig.text.slice(0, 280),
      quinnSmartReply: Boolean(nextConfig.quinnSmartReply),
      quinnTone: nextConfig.quinnTone ?? 'friendly',
      quinnContext:
        typeof nextConfig.quinnContext === 'string'
          ? nextConfig.quinnContext.slice(0, 140)
          : '',
    };
    const prev = autoMessageConfigRef.current;
    if (
      prev.enabled !== normalized.enabled ||
      prev.text.trim() !== normalized.text.trim() ||
      Boolean(prev.quinnSmartReply) !== Boolean(normalized.quinnSmartReply) ||
      (prev.quinnContext ?? '') !== (normalized.quinnContext ?? '')
    ) {
      autoRepliedPeersRef.current.clear();
    }
    autoMessageConfigRef.current = normalized;
    setAutoMessageConfig(normalized);

    if (quinnSettingsRef.current.autoAwayReply !== normalized.enabled) {
      const nextQuinn: QuinnAutomationSettings = {
        ...quinnSettingsRef.current,
        autoAwayReply: normalized.enabled,
      };
      quinnSettingsRef.current = nextQuinn;
      setQuinnSettings(nextQuinn);
      saveQuinnAutomationSettings(nextQuinn);
      void fetch('/api/quinn/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ autoAwayReply: normalized.enabled }),
      }).catch(() => {
        // Ignore transient network sync failures
      });
    }

    try {
      sessionStorage.setItem(SESSION_AUTO_MESSAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore storage errors
    }

    transportRef.current?.send({
      type: 'set_presence',
      presence: normalized.enabled ? 'away' : 'online',
    });

    if (authTokenRef.current) {
      void fetch('/api/auth/account', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authTokenRef.current}`,
        },
        body: JSON.stringify({ autoMessageConfig: normalized }),
      }).catch(() => {
        // Ignore transient network sync failures
      });
    }
  }, []);

  const handleServerEvent = useCallback((event: ServerOutboundEvent) => {
    if (event.type === 'registered') {
      if (blockedCodesRef.current.length > 0) {
        transportRef.current?.send({
          type: 'sync_blocked',
          blockedCodes: blockedCodesRef.current,
        });
      }
      if (autoMessageConfigRef.current.enabled) {
        transportRef.current?.send({ type: 'set_presence', presence: 'away' });
      }
      const myCode = profileRef.current?.code;
      const dmCodes = Object.entries(threadsRef.current)
        .filter(([code, thread]) => !thread.isGroup && isValidFriendCode(code))
        .map(([code]) => code);
      dmCodes.forEach((code) => {
        transportRef.current?.send({ type: 'lookup', targetCode: code });
      });
      if (dmCodes.length > 0 && myCode) {
        void fetchPeerPublicKeys(dmCodes).then((fetched) => {
          for (const [code, key] of Object.entries(fetched)) {
            recordPeerPublicKey(code, key);
          }
        });
      }
      return;
    }

    if (event.type === 'group_poll_updated') {
      const { groupId, messageId, poll } = event;
      setThreads((prev) => {
        const existing = prev[groupId];
        if (!existing) return prev;
        return {
          ...prev,
          [groupId]: {
            ...existing,
            messages: existing.messages.map((m) =>
              m.id === messageId
                ? {
                    ...m,
                    poll,
                    text: `Poll: ${poll.question}`,
                  }
                : m
            ),
          },
        };
      });
      return;
    }

    if (event.type === 'group_history_policy_updated') {
      const { groupId, historyPolicy } = event;
      setThreads((prev) => {
        const existing = prev[groupId];
        if (!existing) return prev;
        return {
          ...prev,
          [groupId]: {
            ...existing,
            historyPolicy,
          },
        };
      });
      return;
    }

    if (event.type === 'register_error') {
      setConnectionState('error');
      setConnectionDetail(event.message);
      return;
    }

    if (event.type === 'profile_update_error') {
      setScheduleNotice(event.message);
      return;
    }

    if (event.type === 'peer_status') {
      if (blockedCodesRef.current.includes(event.code)) {
        return;
      }
      const nextPresence = event.presence ?? (event.online ? 'online' : 'offline');
      const incomingAvatar =
        'avatar' in event ? sanitizeAvatarValue(event.avatar) : undefined;
      const incomingMood = 'mood' in event ? sanitizeMood(event.mood) : undefined;
      handlePeerStatusChangeRef.current(event.code, event.online);
      if (event.publicKey) {
        recordPeerPublicKey(event.code, event.publicKey);
      }
      if (!event.online) {
        const timerKey = `${event.code}:${event.code}`;
        if (typingClearTimersRef.current[timerKey]) {
          window.clearTimeout(typingClearTimersRef.current[timerKey]);
          delete typingClearTimersRef.current[timerKey];
        }
      }
      setThreads((prev) => {
        const existing = prev[event.code];
        if (!existing) return prev;
        return {
          ...prev,
          [event.code]: {
            ...existing,
            name: event.name || existing.name,
            avatar: 'avatar' in event ? incomingAvatar : existing.avatar,
            mood: 'mood' in event ? incomingMood : existing.mood,
            peerPublicKey:
              event.publicKey && isValidSpkiPublicKeyFormat(event.publicKey)
                ? event.publicKey
                : existing.peerPublicKey,
            online: event.online,
            presence: nextPresence,
            isTyping: event.online ? existing.isTyping : false,
            typingPeers: event.online ? existing.typingPeers : {},
          },
        };
      });
      return;
    }

    if (event.type === 'key_exchange') {
      if (blockedCodesRef.current.includes(event.fromCode)) return;
      recordPeerPublicKey(event.fromCode, event.publicKey);
      return;
    }

    if (event.type === 'connect_request') {
      if (blockedCodesRef.current.includes(event.fromCode)) {
        return;
      }
      const currentProfile = profileRef.current;
      const existingThread = threadsRef.current[event.fromCode];
      const hasAvatarField = 'fromAvatar' in event;
      const incomingAvatar = hasAvatarField ? sanitizeAvatarValue(event.fromAvatar) : undefined;
      const hasMoodField = 'fromMood' in event;
      const incomingMood = hasMoodField ? sanitizeMood(event.fromMood) : undefined;
      if (event.fromPublicKey) {
        recordPeerPublicKey(event.fromCode, event.fromPublicKey);
      }

      // Auto-accept mutual connection requests so neither peer gets stuck waiting
      if (
        currentProfile &&
        existingThread &&
        (existingThread.connectionStatus === 'pending_outgoing' ||
          existingThread.connectionStatus === 'accepted')
      ) {
        setIncomingRequests((prev) => prev.filter((req) => req.fromCode !== event.fromCode));
        transportRef.current?.send({
          type: 'connect_response',
          fromCode: currentProfile.code,
          fromName: currentProfile.name,
          fromAvatar: currentProfile.avatar ?? null,
          fromMood: currentProfile.mood ?? null,
          toCode: event.fromCode,
          accepted: true,
        });
        setThreads((prev) => {
          const target = prev[event.fromCode];
          if (!target) return prev;
          return {
            ...prev,
            [event.fromCode]: {
              ...target,
              name: event.fromName || target.name,
              avatar: hasAvatarField ? incomingAvatar : target.avatar,
              mood: hasMoodField ? incomingMood : target.mood,
              peerPublicKey:
                event.fromPublicKey && isValidSpkiPublicKeyFormat(event.fromPublicKey)
                  ? event.fromPublicKey
                  : target.peerPublicKey,
              online: true,
              presence: target.presence === 'away' ? 'away' : 'online',
              connectionStatus: 'accepted',
              lastActivity: Math.max(target.lastActivity, event.timestamp),
            },
          };
        });
        return;
      }

      setIncomingRequests((prev) => {
        const filtered = prev.filter((req) => req.fromCode !== event.fromCode);
        return [
          ...filtered,
          {
            fromCode: event.fromCode,
            fromName: event.fromName || event.fromCode,
            fromAvatar: incomingAvatar,
            fromMood: incomingMood,
            fromPublicKey:
              event.fromPublicKey && isValidSpkiPublicKeyFormat(event.fromPublicKey)
                ? event.fromPublicKey
                : undefined,
            timestamp: event.timestamp,
          },
        ];
      });
      return;
    }

    if (event.type === 'connect_ack') {
      setThreads((prev) => {
        const existing = prev[event.toCode];
        if (!existing) return prev;
        return {
          ...prev,
          [event.toCode]: {
            ...existing,
            online: event.delivered,
            presence: event.delivered
              ? existing.presence === 'away'
                ? 'away'
                : 'online'
              : 'offline',
            connectionStatus:
              existing.connectionStatus === 'accepted'
                ? 'accepted'
                : event.delivered
                ? 'pending_outgoing'
                : 'offline',
          },
        };
      });
      return;
    }

    if (event.type === 'connect_response') {
      if (blockedCodesRef.current.includes(event.fromCode)) {
        return;
      }
      if (event.accepted) {
        setIncomingRequests((prev) => prev.filter((req) => req.fromCode !== event.fromCode));
      }
      const hasAvatarField = 'fromAvatar' in event;
      const incomingAvatar = hasAvatarField ? sanitizeAvatarValue(event.fromAvatar) : undefined;
      const hasMoodField = 'fromMood' in event;
      const incomingMood = hasMoodField ? sanitizeMood(event.fromMood) : undefined;
      if (event.fromPublicKey) {
        recordPeerPublicKey(event.fromCode, event.fromPublicKey);
      }
      setThreads((prev) => {
        const existing = prev[event.fromCode] ?? {
          code: event.fromCode,
          name: event.fromName || event.fromCode,
          avatar: incomingAvatar,
          mood: incomingMood,
          peerPublicKey:
            event.fromPublicKey && isValidSpkiPublicKeyFormat(event.fromPublicKey)
              ? event.fromPublicKey
              : undefined,
          online: true,
          presence: 'online' as const,
          isTyping: false,
          typingPeers: {},
          connectionStatus: event.accepted ? 'accepted' : 'declined',
          unreadCount: 0,
          lastActivity: Date.now(),
          messages: [],
        };

        return {
          ...prev,
          [event.fromCode]: {
            ...existing,
            name: event.fromName || existing.name,
            avatar: hasAvatarField ? incomingAvatar : existing.avatar,
            mood: hasMoodField ? incomingMood : existing.mood,
            peerPublicKey:
              event.fromPublicKey && isValidSpkiPublicKeyFormat(event.fromPublicKey)
                ? event.fromPublicKey
                : existing.peerPublicKey,
            online: true,
            presence: existing.presence === 'away' ? 'away' : 'online',
            connectionStatus: event.accepted ? 'accepted' : 'declined',
            lastActivity: Date.now(),
          },
        };
      });
      return;
    }

    if (event.type === 'message') {
      const peerCode = event.fromCode;
      if (blockedCodesRef.current.includes(peerCode)) {
        return;
      }
      const hasAvatarField = 'fromAvatar' in event;
      const incomingAvatar = hasAvatarField ? sanitizeAvatarValue(event.fromAvatar) : undefined;
      const alreadyProcessed = Boolean(
        threadsRef.current[peerCode]?.messages.some((m) => m.id === event.id)
      );

      if (event.e2ee?.senderPublicKey) {
        recordPeerPublicKey(peerCode, event.e2ee.senderPublicKey);
      }

      setIncomingRequests((prev) => prev.filter((req) => req.fromCode !== peerCode));
      applyPeerTypingState(peerCode, peerCode, event.fromName || peerCode, false);

      const baseMsg: ChatMessage = {
        id: event.id,
        chatCode: peerCode,
        senderCode: peerCode,
        senderName: event.fromName || peerCode,
        kind: event.kind ?? 'text',
        text: event.text,
        e2ee: event.e2ee,
        e2eeStatus: event.e2ee ? 'key_pending' : 'unencrypted',
        fontStyle: event.fontStyle,
        replyTo: event.replyTo,
        audioDataUrl: event.audioDataUrl,
        audioDurationSec: event.audioDurationSec,
        mediaUrl: event.mediaUrl,
        mediaProvider: event.mediaProvider,
        fileName: event.fileName,
        fileSize: event.fileSize,
        fileMime: event.fileMime,
        sharedCode: event.sharedCode,
        sharedName: event.sharedName,
        timestamp: event.timestamp,
        isAutoMessage: event.isAutoMessage,
        forwarded: event.forwarded === true ? true : undefined,
        allowCopy: event.allowCopy === false ? false : undefined,
      };

      const appendIncomingDm = (finalMsg: ChatMessage) => {
        setThreads((prev) => {
          const existing = prev[peerCode] ?? {
            code: peerCode,
            name: event.fromName || peerCode,
            avatar: incomingAvatar,
            peerPublicKey:
              event.e2ee?.senderPublicKey &&
              isValidSpkiPublicKeyFormat(event.e2ee.senderPublicKey)
                ? event.e2ee.senderPublicKey
                : peerPublicKeysRef.current[peerCode],
            online: true,
            presence: 'online' as const,
            isTyping: false,
            typingPeers: {},
            connectionStatus: 'accepted',
            unreadCount: 0,
            lastActivity: event.timestamp,
            messages: [],
          };

          if (existing.messages.some((m) => m.id === event.id)) {
            return prev;
          }

          const isViewing =
            activeChatCodeRef.current === peerCode &&
            (typeof document === 'undefined' || document.visibilityState === 'visible');
          const nextTypingPeers = { ...(existing.typingPeers ?? {}) };
          delete nextTypingPeers[peerCode];

          return {
            ...prev,
            [peerCode]: {
              ...existing,
              name: event.fromName || existing.name,
              avatar: hasAvatarField ? incomingAvatar : existing.avatar,
              online: true,
              presence: existing.presence === 'away' ? 'away' : 'online',
              typingPeers: nextTypingPeers,
              isTyping: Object.keys(nextTypingPeers).length > 0,
              connectionStatus: 'accepted',
              lastActivity: Math.max(existing.lastActivity, event.timestamp),
              unreadCount: isViewing ? 0 : existing.unreadCount + 1,
              messages: appendCappedMessage(existing.messages, finalMsg),
            },
          };
        });
      };

      const dispatchAutoReply = (replyText: string) => {
        const currentMe = profileRef.current;
        if (!currentMe) return;
        const autoId = createMessageId();
        const autoTimestamp = Math.max(Date.now(), event.timestamp + 1);
        const autoMsg: ChatMessage = {
          id: autoId,
          chatCode: peerCode,
          senderCode: currentMe.code,
          senderName: currentMe.name,
          kind: 'text',
          text: replyText,
          timestamp: autoTimestamp,
          status: 'sending',
          e2eeStatus: 'decrypted',
          isAutoMessage: true,
        };

        setThreads((prev) => {
          const target = prev[peerCode];
          if (!target) return prev;
          return {
            ...prev,
            [peerCode]: {
              ...target,
              lastActivity: Math.max(target.lastActivity, autoTimestamp),
              messages: appendCappedMessage(target.messages, autoMsg),
            },
          };
        });

        void sendEncryptedDirectMessage(peerCode, autoMsg);
      };

      const incomingDecryptionPromise =
        baseMsg.e2ee && profileRef.current
          ? (async (): Promise<ChatMessage> => {
              const myCode = profileRef.current!.code;
              const identity = await getOrInitE2EEIdentity(myCode).catch(() => null);
              const resolved = await decryptChatMessageIfNeeded({
                identity,
                message: baseMsg,
                peerCode,
                peerPublicKey:
                  event.e2ee?.senderPublicKey ?? peerPublicKeysRef.current[peerCode],
              });
              appendIncomingDm(resolved);
              return resolved;
            })()
          : (() => {
              appendIncomingDm(baseMsg);
              return Promise.resolve(baseMsg);
            })();

      if (!alreadyProcessed && !hasActiveCallRef.current) {
        const { soundId, volume } = resolveMessageSoundForChat(peerCode);
        void playMessageNotificationSound(soundId, volume);
      }

      const currentProfile = profileRef.current;
      const currentAuto = autoMessageConfigRef.current;
      const autoText = currentAuto.text.trim();
      if (
        !alreadyProcessed &&
        !event.isAutoMessage &&
        currentProfile &&
        currentAuto.enabled &&
        autoText.length > 0 &&
        !autoRepliedPeersRef.current.has(peerCode)
      ) {
        autoRepliedPeersRef.current.add(peerCode);
        if (currentAuto.quinnSmartReply) {
          void (async () => {
            let replyText = autoText;
            try {
              const resolvedMsg = await incomingDecryptionPromise;
              const incomingPreview =
                resolvedMsg.text?.trim() ||
                (resolvedMsg.kind && resolvedMsg.kind !== 'text'
                  ? `[${resolvedMsg.kind}]`
                  : '');
              const res = await fetch('/api/quinn/auto-message', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: AbortSignal.timeout(4500),
                body: JSON.stringify({
                  scenario: currentAuto.quinnContext || autoText,
                  tone: currentAuto.quinnTone || 'friendly',
                  currentDraft: autoText,
                  senderName: event.fromName || peerCode,
                  userName: currentProfile.name,
                  incomingPreview,
                }),
              });
              if (res.ok) {
                const data = (await res.json().catch(() => ({}))) as { message?: string };
                if (typeof data.message === 'string' && data.message.trim().length > 0) {
                  replyText = data.message.trim().slice(0, 280);
                }
              }
            } catch {
              // Fall back cleanly to static auto-reply text on timeout or API errors
            }
            dispatchAutoReply(replyText);
          })();
        } else {
          dispatchAutoReply(autoText);
        }
      }
      return;
    }

    if (event.type === 'message_ack') {
      setThreads((prev) => {
        const thread = prev[event.toCode];
        if (!thread) return prev;
        return {
          ...prev,
          [event.toCode]: {
            ...thread,
            online: event.delivered,
            presence: event.delivered
              ? thread.presence === 'away'
                ? 'away'
                : 'online'
              : 'offline',
            messages: thread.messages.map((m) =>
              m.id === event.id && m.status !== 'read'
                ? { ...m, status: event.delivered ? 'sent' : 'offline' }
                : m
            ),
          },
        };
      });
      return;
    }

    if (event.type === 'read_receipt') {
      const peerCode = event.fromCode;
      const currentProfile = profileRef.current;
      if (!currentProfile || !Array.isArray(event.messageIds) || event.messageIds.length === 0) {
        return;
      }
      const idSet = new Set(event.messageIds);
      const readAt =
        typeof event.readAt === 'number' && Number.isFinite(event.readAt)
          ? event.readAt
          : Date.now();
      setThreads((prev) => {
        const thread = prev[peerCode];
        if (!thread) return prev;
        let changed = false;
        const nextMessages = thread.messages.map((m) => {
          if (
            m.senderCode === currentProfile.code &&
            idSet.has(m.id) &&
            (m.status !== 'read' || !m.readAt)
          ) {
            changed = true;
            return {
              ...m,
              status: 'read' as const,
              readAt: m.readAt ?? readAt,
            };
          }
          return m;
        });
        if (!changed) return prev;
        return {
          ...prev,
          [peerCode]: {
            ...thread,
            messages: nextMessages,
          },
        };
      });
      return;
    }

    if (event.type === 'reaction') {
      const peerCode = event.fromCode;
      setThreads((prev) => {
        const thread = prev[peerCode];
        if (!thread) return prev;
        return {
          ...prev,
          [peerCode]: {
            ...thread,
            messages: thread.messages.map((m) =>
              m.id === event.messageId
                ? {
                    ...m,
                    reactions: applyReaction(
                      m.reactions,
                      event.emoji,
                      event.fromCode,
                      event.action
                    ),
                  }
                : m
            ),
          },
        };
      });
      return;
    }

    if (event.type === 'pin_message') {
      const peerCode = event.fromCode;
      const pinned = Boolean(event.pinned);
      const pinnedAt =
        typeof event.pinnedAt === 'number' && Number.isFinite(event.pinnedAt) && event.pinnedAt > 0
          ? event.pinnedAt
          : Date.now();

      setThreads((prev) => {
        const thread = prev[peerCode];
        if (!thread) return prev;
        let changed = false;
        const nextMessages = thread.messages.map((m) => {
          if (m.id !== event.messageId) return m;
          changed = true;
          return {
            ...m,
            pinned,
            pinnedByCode: pinned ? event.fromCode : undefined,
            pinnedByName: pinned ? event.fromName || thread.name || event.fromCode : undefined,
            pinnedAt: pinned ? pinnedAt : undefined,
          };
        });
        if (!changed) return prev;
        return {
          ...prev,
          [peerCode]: {
            ...thread,
            messages: nextMessages,
          },
        };
      });
      return;
    }

    if (event.type === 'edit_message') {
      const peerCode = event.fromCode;
      const currentProfile = profileRef.current;
      const existingMsg = threadsRef.current[peerCode]?.messages.find(
        (m) => m.id === event.messageId && m.senderCode === peerCode
      );
      if (!existingMsg) return;
      const editedAt =
        typeof event.editedAt === 'number' && Number.isFinite(event.editedAt)
          ? event.editedAt
          : Date.now();

      if (event.e2ee && currentProfile) {
        if (event.e2ee.senderPublicKey) {
          recordPeerPublicKey(peerCode, event.e2ee.senderPublicKey);
        }
        void (async () => {
          const identity = await getOrInitE2EEIdentity(currentProfile.code).catch(() => null);
          const resolved = await decryptChatMessageIfNeeded({
            identity,
            message: {
              ...existingMsg,
              e2ee: event.e2ee,
              editedAt,
            },
            peerCode,
            peerPublicKey:
              event.e2ee?.senderPublicKey ?? peerPublicKeysRef.current[peerCode],
          });
          setThreads((prev) => {
            const thread = prev[peerCode];
            if (!thread) return prev;
            return {
              ...prev,
              [peerCode]: {
                ...thread,
                messages: thread.messages.map((m) =>
                  m.id === event.messageId && m.senderCode === peerCode
                    ? {
                        ...m,
                        text: resolved.text,
                        e2ee: event.e2ee,
                        e2eeStatus: resolved.e2eeStatus,
                        editedAt,
                      }
                    : m
                ),
              },
            };
          });
        })();
      } else {
        setThreads((prev) => {
          const thread = prev[peerCode];
          if (!thread) return prev;
          return {
            ...prev,
            [peerCode]: {
              ...thread,
              messages: thread.messages.map((m) =>
                m.id === event.messageId && m.senderCode === peerCode
                  ? { ...m, text: event.text, editedAt }
                  : m
              ),
            },
          };
        });
      }
      return;
    }

    if (event.type === 'delete_message') {
      const peerCode = event.fromCode;
      setThreads((prev) => {
        const thread = prev[peerCode];
        if (!thread) return prev;
        const nextMessages = thread.messages.filter(
          (m) => !(m.id === event.messageId && m.senderCode === peerCode)
        );
        if (nextMessages.length === thread.messages.length) return prev;
        return {
          ...prev,
          [peerCode]: {
            ...thread,
            messages: nextMessages,
          },
        };
      });
      return;
    }

    if (event.type === 'toggle_message_copy') {
      const peerCode = event.fromCode;
      const nextAllowCopy = event.allowCopy !== false;
      setThreads((prev) => {
        const thread = prev[peerCode];
        if (!thread) return prev;
        let changed = false;
        const nextMessages = thread.messages.map((m) => {
          if (m.id === event.messageId && m.senderCode === peerCode) {
            changed = true;
            return { ...m, allowCopy: nextAllowCopy ? undefined : false };
          }
          return m;
        });
        if (!changed) return prev;
        return {
          ...prev,
          [peerCode]: {
            ...thread,
            messages: nextMessages,
          },
        };
      });
      return;
    }

    if (event.type === 'typing') {
      applyPeerTypingState(
        event.fromCode,
        event.fromCode,
        event.fromName || event.fromCode,
        event.isTyping,
        true
      );
      return;
    }

    if (event.type === 'scheduled_sync') {
      const pendingList = Array.isArray(event.pending)
        ? [...event.pending].sort((a, b) => a.scheduledAt - b.scheduledAt)
        : [];
      const dispatchedList = Array.isArray(event.dispatched) ? event.dispatched : [];
      const currentProfile = profileRef.current;

      const decryptScheduledCollection = async () => {
        const identity = currentProfile
          ? await getOrInitE2EEIdentity(currentProfile.code).catch(() => null)
          : null;
        const localById = new Map(
          scheduledMessagesRef.current.map((item) => [item.id, item.text])
        );

        const resolvedPending = await Promise.all(
          pendingList.map(async (item) => {
            const envelope = item.selfE2ee ?? item.e2ee;
            if (!envelope || !identity) {
              const cachedText = localById.get(item.id);
              return cachedText && item.text === '[Encrypted message]'
                ? { ...item, text: cachedText }
                : item;
            }
            try {
              const dec = await decryptDirectEnvelope({
                identity,
                senderCode: item.fromCode,
                recipientCode: item.toCode,
                messageId: item.id,
                envelope,
                fallbackPeerPublicKey: peerPublicKeysRef.current[item.toCode],
                isSelfCopy: Boolean(item.selfE2ee),
              });
              return { ...item, text: dec.text || item.text };
            } catch {
              const cachedText = localById.get(item.id);
              return cachedText ? { ...item, text: cachedText } : item;
            }
          })
        );
        setScheduledMessages(resolvedPending);

        if (dispatchedList.length > 0) {
          const resolvedDispatched = await Promise.all(
            dispatchedList.map(async (item) => {
              const envelope = item.selfE2ee ?? item.e2ee;
              if (!envelope || !identity) {
                const cachedText = localById.get(item.id);
                return cachedText && item.text === '[Encrypted message]'
                  ? { ...item, text: cachedText }
                  : item;
              }
              try {
                const dec = await decryptDirectEnvelope({
                  identity,
                  senderCode: item.fromCode,
                  recipientCode: item.toCode,
                  messageId: item.id,
                  envelope,
                  fallbackPeerPublicKey: peerPublicKeysRef.current[item.toCode],
                  isSelfCopy: Boolean(item.selfE2ee),
                });
                return { ...item, text: dec.text || item.text };
              } catch {
                const cachedText = localById.get(item.id);
                return cachedText ? { ...item, text: cachedText } : item;
              }
            })
          );

          setThreads((prev) => {
            let next = prev;
            for (const item of resolvedDispatched) {
              const targetCode = item.toCode;
              const existing = next[targetCode] ?? {
                code: targetCode,
                name: targetCode,
                avatar: undefined,
                online: false,
                presence: 'offline' as const,
                isTyping: false,
                typingPeers: {},
                connectionStatus: 'accepted' as const,
                unreadCount: 0,
                lastActivity: item.dispatchedAt,
                messages: [],
              };
              if (existing.messages.some((m) => m.id === item.id)) {
                continue;
              }
              const nextMsg: ChatMessage = {
                id: item.id,
                chatCode: targetCode,
                senderCode: currentProfile?.code || item.fromCode,
                senderName: currentProfile?.name || item.fromName,
                kind: 'text',
                text: item.text,
                e2ee: item.e2ee,
                e2eeStatus: item.e2ee
                  ? item.text === '[Encrypted message]'
                    ? 'key_pending'
                    : 'decrypted'
                  : 'unencrypted',
                timestamp: item.dispatchedAt,
                status: item.delivered ? 'sent' : 'offline',
              };
              next = {
                ...next,
                [targetCode]: {
                  ...existing,
                  lastActivity: Math.max(existing.lastActivity, item.dispatchedAt),
                  messages: appendCappedMessage(existing.messages, nextMsg),
                },
              };
            }
            return next;
          });
        }
      };

      void decryptScheduledCollection();
      return;
    }

    if (event.type === 'scheduled_saved') {
      const saved = event.scheduled;
      const currentProfile = profileRef.current;
      const existingPlain = scheduledMessagesRef.current.find((i) => i.id === saved.id)?.text;
      const applySaved = (finalItem: ScheduledMessageRecord) => {
        setScheduledMessages((prev) => {
          const filtered = prev.filter((item) => item.id !== finalItem.id);
          return [...filtered, finalItem].sort((a, b) => a.scheduledAt - b.scheduledAt);
        });
      };

      if ((saved.selfE2ee || saved.e2ee) && currentProfile) {
        void (async () => {
          const identity = await getOrInitE2EEIdentity(currentProfile.code).catch(() => null);
          const envelope = saved.selfE2ee ?? saved.e2ee;
          if (identity && envelope) {
            try {
              const dec = await decryptDirectEnvelope({
                identity,
                senderCode: saved.fromCode,
                recipientCode: saved.toCode,
                messageId: saved.id,
                envelope,
                fallbackPeerPublicKey: peerPublicKeysRef.current[saved.toCode],
                isSelfCopy: Boolean(saved.selfE2ee),
              });
              applySaved({ ...saved, text: dec.text || saved.text });
              return;
            } catch {
              // Fall back to locally cached plaintext if available
            }
          }
          applySaved(
            existingPlain && saved.text === '[Encrypted message]'
              ? { ...saved, text: existingPlain }
              : saved
          );
        })();
      } else {
        applySaved(saved);
      }
      return;
    }

    if (event.type === 'scheduled_cancelled') {
      setScheduledMessages((prev) => prev.filter((item) => item.id !== event.id));
      return;
    }

    if (event.type === 'scheduled_dispatched') {
      const { scheduled, delivered, sentAt } = event;
      const currentProfile = profileRef.current;
      const cachedPlainText = scheduledMessagesRef.current.find(
        (item) => item.id === scheduled.id
      )?.text;
      autoRepliedPeersRef.current.delete(scheduled.toCode);
      setScheduledMessages((prev) => prev.filter((item) => item.id !== scheduled.id));

      const appendDispatched = (resolvedText: string) => {
        setThreads((prev) => {
          const targetCode = scheduled.toCode;
          const existing = prev[targetCode] ?? {
            code: targetCode,
            name: targetCode,
            avatar: undefined,
            online: delivered,
            presence: delivered ? ('online' as const) : ('offline' as const),
            isTyping: false,
            typingPeers: {},
            connectionStatus: 'accepted' as const,
            unreadCount: 0,
            lastActivity: sentAt,
            messages: [],
          };
          if (existing.messages.some((m) => m.id === scheduled.id)) {
            return prev;
          }
          return {
            ...prev,
            [targetCode]: {
              ...existing,
              online: delivered,
              presence: delivered
                ? existing.presence === 'away'
                  ? 'away'
                  : 'online'
                : 'offline',
              lastActivity: Math.max(existing.lastActivity, sentAt),
              messages: appendCappedMessage(existing.messages, {
                id: scheduled.id,
                chatCode: targetCode,
                senderCode: currentProfile?.code || scheduled.fromCode,
                senderName: currentProfile?.name || scheduled.fromName,
                kind: 'text',
                text: resolvedText,
                e2ee: scheduled.e2ee,
                e2eeStatus: scheduled.e2ee
                  ? resolvedText === '[Encrypted message]'
                    ? 'key_pending'
                    : 'decrypted'
                  : 'unencrypted',
                timestamp: sentAt,
                status: delivered ? 'sent' : 'offline',
              }),
            },
          };
        });
      };

      const envelope = scheduled.selfE2ee ?? scheduled.e2ee;
      if (envelope && currentProfile && (!cachedPlainText || scheduled.text === '[Encrypted message]')) {
        void (async () => {
          const identity = await getOrInitE2EEIdentity(currentProfile.code).catch(() => null);
          if (identity) {
            try {
              const dec = await decryptDirectEnvelope({
                identity,
                senderCode: scheduled.fromCode,
                recipientCode: scheduled.toCode,
                messageId: scheduled.id,
                envelope,
                fallbackPeerPublicKey: peerPublicKeysRef.current[scheduled.toCode],
                isSelfCopy: Boolean(scheduled.selfE2ee),
              });
              appendDispatched(dec.text || cachedPlainText || scheduled.text);
              return;
            } catch {
              // Fall back to cached plaintext
            }
          }
          appendDispatched(cachedPlainText || scheduled.text);
        })();
      } else {
        appendDispatched(cachedPlainText || scheduled.text);
      }
      return;
    }

    if (event.type === 'scheduled_error') {
      if (event.id) {
        setScheduledMessages((prev) => prev.filter((item) => item.id !== event.id));
      }
      setScheduleNotice(event.message);
      return;
    }

    if (event.type === 'groups_sync') {
      const rawGroups = Array.isArray(event.groups) ? event.groups : [];
      const incomingGroups = rawGroups.filter((group) => {
        const cutoff = wipedGroupCutoffsRef.current[group.id] ?? 0;
        return cutoff === 0 || group.lastActivity > cutoff;
      });
      const activeCode = activeChatCodeRef.current;
      if (
        activeCode &&
        isGroupCode(activeCode) &&
        !incomingGroups.some((group) => group.id === activeCode)
      ) {
        setActiveChatCode(null);
      }
      setThreads((prev) => {
        const next: Record<string, ChatThread> = {};
        for (const [code, thread] of Object.entries(prev)) {
          if (!thread.isGroup) {
            next[code] = thread;
          }
        }
        for (const group of incomingGroups) {
          next[group.id] = groupToChatThread(group, prev[group.id], deletedForMeRef.current);
        }
        return next;
      });
      incomingGroups.forEach((group) => {
        void hydrateGroupWithDecryption(group);
      });
      return;
    }

    if (event.type === 'group_joined') {
      void hydrateGroupWithDecryption(event.group);
      return;
    }

    if (event.type === 'group_members_updated') {
      setThreads((prev) => {
        const existing = prev[event.groupId];
        if (!existing) return prev;
        return {
          ...prev,
          [event.groupId]: {
            ...existing,
            members: event.members,
          },
        };
      });
      const existingThread = threadsRef.current[event.groupId];
      if (existingThread) {
        void syncGroupE2EEKeys({
          id: event.groupId,
          members: event.members,
          wrappedKeys: existingThread.wrappedKeys,
        });
      }
      return;
    }

    if (event.type === 'group_keys_updated') {
      setThreads((prev) => {
        const existing = prev[event.groupId];
        if (!existing) return prev;
        return {
          ...prev,
          [event.groupId]: {
            ...existing,
            wrappedKeys: {
              ...(existing.wrappedKeys ?? {}),
              ...event.wrappedKeys,
            },
          },
        };
      });
      void (async () => {
        await syncGroupE2EEKeys({
          id: event.groupId,
          members: threadsRef.current[event.groupId]?.members,
          wrappedKeys: event.wrappedKeys,
        });
        await retryDecryptPendingMessages(event.groupId);
      })();
      return;
    }

    if (event.type === 'group_message') {
      const { groupId, message } = event;
      if (deletedForMeRef.current.has(message.id)) {
        return;
      }
      applyPeerTypingState(groupId, message.senderCode, message.senderName, false);
      if (message.e2ee?.senderPublicKey) {
        recordPeerPublicKey(message.senderCode, message.e2ee.senderPublicKey);
      }

      const appendGroupMsg = (finalMsg: ChatMessage) => {
        setThreads((prev) => {
          const existing = prev[groupId];
          if (!existing) return prev;
          if (existing.messages.some((m) => m.id === finalMsg.id)) {
            return prev;
          }
          const isViewing =
            activeChatCodeRef.current === groupId &&
            (typeof document === 'undefined' || document.visibilityState === 'visible');
          const isMine = finalMsg.senderCode === profileRef.current?.code;
          const nextTypingPeers = { ...(existing.typingPeers ?? {}) };
          delete nextTypingPeers[finalMsg.senderCode];
          return {
            ...prev,
            [groupId]: {
              ...existing,
              typingPeers: nextTypingPeers,
              isTyping: Object.keys(nextTypingPeers).length > 0,
              lastActivity: Math.max(existing.lastActivity, finalMsg.timestamp),
              unreadCount: isViewing || isMine ? 0 : existing.unreadCount + 1,
              messages: appendCappedMessage(existing.messages, finalMsg),
            },
          };
        });
      };

      const msgWithChat: ChatMessage = {
        ...message,
        chatCode: groupId,
        status: 'sent',
      };

      const existingGroup = threadsRef.current[groupId];
      const alreadyExistsGroupMsg = Boolean(
        existingGroup?.messages.some((m) => m.id === msgWithChat.id)
      );
      const isOwnGroupMsg = msgWithChat.senderCode === profileRef.current?.code;

      if (msgWithChat.e2ee && profileRef.current) {
        const myCode = profileRef.current.code;
        void (async () => {
          const identity = await getOrInitE2EEIdentity(myCode).catch(() => null);
          const groupThread = threadsRef.current[groupId];
          const decrypted = await decryptChatMessageIfNeeded({
            identity,
            message: msgWithChat,
            isGroup: true,
            groupWrappedKeys: groupThread?.wrappedKeys,
          });
          appendGroupMsg(decrypted);
        })();
      } else {
        appendGroupMsg(msgWithChat);
      }

      if (!alreadyExistsGroupMsg && !isOwnGroupMsg && !hasActiveCallRef.current) {
        const { soundId, volume } = resolveMessageSoundForChat(groupId);
        void playMessageNotificationSound(soundId, volume);
      }
      return;
    }

    if (event.type === 'group_typing') {
      const { groupId, fromCode, fromName, isTyping } = event;
      if (fromCode === profileRef.current?.code) return;
      applyPeerTypingState(groupId, fromCode, fromName || fromCode, isTyping, false);
      return;
    }

    if (event.type === 'group_reaction') {
      const { groupId, messageId, fromCode, emoji, action } = event;
      setThreads((prev) => {
        const existing = prev[groupId];
        if (!existing) return prev;
        return {
          ...prev,
          [groupId]: {
            ...existing,
            messages: existing.messages.map((m) =>
              m.id === messageId
                ? {
                    ...m,
                    reactions: applyReaction(m.reactions, emoji, fromCode, action),
                  }
                : m
            ),
          },
        };
      });
      return;
    }

    if (event.type === 'group_pin_message') {
      const { groupId, messageId, fromCode, fromName, pinned } = event;
      const pinnedAt =
        typeof event.pinnedAt === 'number' && Number.isFinite(event.pinnedAt) && event.pinnedAt > 0
          ? event.pinnedAt
          : Date.now();
      setThreads((prev) => {
        const existing = prev[groupId];
        if (!existing) return prev;
        return {
          ...prev,
          [groupId]: {
            ...existing,
            messages: existing.messages.map((m) =>
              m.id === messageId
                ? {
                    ...m,
                    pinned,
                    pinnedByCode: pinned ? fromCode : undefined,
                    pinnedByName: pinned ? fromName || fromCode : undefined,
                    pinnedAt: pinned ? pinnedAt : undefined,
                  }
                : m
            ),
          },
        };
      });
      return;
    }

    if (event.type === 'group_edit_message') {
      const { groupId, messageId, fromCode } = event;
      const currentProfile = profileRef.current;
      const existingGroup = threadsRef.current[groupId];
      const existingMsg = existingGroup?.messages.find(
        (m) => m.id === messageId && m.senderCode === fromCode
      );
      if (!existingMsg) return;
      const editedAt =
        typeof event.editedAt === 'number' && Number.isFinite(event.editedAt)
          ? event.editedAt
          : Date.now();

      if (event.e2ee && currentProfile) {
        void (async () => {
          const identity = await getOrInitE2EEIdentity(currentProfile.code).catch(() => null);
          const groupThread = threadsRef.current[groupId];
          const resolved = await decryptChatMessageIfNeeded({
            identity,
            message: {
              ...existingMsg,
              e2ee: event.e2ee,
              editedAt,
            },
            isGroup: true,
            groupWrappedKeys: groupThread?.wrappedKeys,
          });
          setThreads((prev) => {
            const thread = prev[groupId];
            if (!thread) return prev;
            return {
              ...prev,
              [groupId]: {
                ...thread,
                messages: thread.messages.map((m) =>
                  m.id === messageId && m.senderCode === fromCode
                    ? {
                        ...m,
                        text: resolved.text,
                        e2ee: event.e2ee,
                        e2eeStatus: resolved.e2eeStatus,
                        editedAt,
                      }
                    : m
                ),
              },
            };
          });
        })();
      } else {
        setThreads((prev) => {
          const thread = prev[groupId];
          if (!thread) return prev;
          return {
            ...prev,
            [groupId]: {
              ...thread,
              messages: thread.messages.map((m) =>
                m.id === messageId && m.senderCode === fromCode
                  ? { ...m, text: event.text, editedAt }
                  : m
              ),
            },
          };
        });
      }
      return;
    }

    if (event.type === 'group_delete_message') {
      const { groupId, messageId, fromCode } = event;
      setThreads((prev) => {
        const existing = prev[groupId];
        if (!existing) return prev;
        const nextMessages = existing.messages.filter(
          (m) => !(m.id === messageId && m.senderCode === fromCode)
        );
        if (nextMessages.length === existing.messages.length) return prev;
        return {
          ...prev,
          [groupId]: {
            ...existing,
            messages: nextMessages,
          },
        };
      });
      return;
    }

    if (event.type === 'group_toggle_message_copy') {
      const { groupId, messageId, fromCode } = event;
      const nextAllowCopy = event.allowCopy !== false;
      setThreads((prev) => {
        const existing = prev[groupId];
        if (!existing) return prev;
        let changed = false;
        const nextMessages = existing.messages.map((m) => {
          if (m.id === messageId && m.senderCode === fromCode) {
            changed = true;
            return { ...m, allowCopy: nextAllowCopy ? undefined : false };
          }
          return m;
        });
        if (!changed) return prev;
        return {
          ...prev,
          [groupId]: {
            ...existing,
            messages: nextMessages,
          },
        };
      });
      return;
    }

    if (event.type === 'location_update') {
      const peerCode = event.fromCode;
      const currentProfile = profileRef.current;
      if (!currentProfile) return;
      if (event.e2ee.senderPublicKey) {
        recordPeerPublicKey(peerCode, event.e2ee.senderPublicKey);
      }
      void (async () => {
        const identity = await getOrInitE2EEIdentity(currentProfile.code).catch(() => null);
        if (!identity) return;
        try {
          const dec = await decryptDirectEnvelope({
            identity,
            senderCode: peerCode,
            recipientCode: currentProfile.code,
            messageId: event.messageId,
            envelope: event.e2ee,
            fallbackPeerPublicKey:
              event.e2ee.senderPublicKey ?? peerPublicKeysRef.current[peerCode],
          });
          if (dec.kind !== 'location' || !dec.location) return;
          setThreads((prev) => {
            const existing = prev[peerCode];
            if (!existing) return prev;
            const hasMsg = existing.messages.some((m) => m.id === event.messageId);
            if (!hasMsg) return prev;
            return {
              ...prev,
              [peerCode]: {
                ...existing,
                lastActivity: Math.max(existing.lastActivity, event.timestamp),
                messages: existing.messages.map((m) =>
                  m.id === event.messageId
                    ? {
                        ...m,
                        kind: 'location',
                        text: dec.text || m.text,
                        location: dec.location,
                        e2ee: event.e2ee,
                        e2eeStatus: 'decrypted',
                      }
                    : m
                ),
              },
            };
          });
        } catch {
          // Ignore malformed/outdated location updates
        }
      })();
      return;
    }

    if (event.type === 'group_location_update') {
      const { groupId, messageId, fromCode, e2ee, timestamp } = event;
      const currentProfile = profileRef.current;
      if (!currentProfile) return;
      void (async () => {
        const identity = await getOrInitE2EEIdentity(currentProfile.code).catch(() => null);
        if (!identity) return;
        const groupThread = threadsRef.current[groupId];
        if (!groupThread) return;
        try {
          const decryptedMsg = await decryptChatMessageIfNeeded({
            identity,
            message: {
              id: messageId,
              chatCode: groupId,
              senderCode: fromCode,
              senderName: fromCode,
              kind: 'location',
              text: '[Encrypted message]',
              e2ee,
              timestamp,
            },
            isGroup: true,
            groupWrappedKeys: groupThread.wrappedKeys,
          });
          if (decryptedMsg.e2eeStatus !== 'decrypted' || !decryptedMsg.location) return;
          setThreads((prev) => {
            const existing = prev[groupId];
            if (!existing) return prev;
            if (!existing.messages.some((m) => m.id === messageId)) return prev;
            return {
              ...prev,
              [groupId]: {
                ...existing,
                lastActivity: Math.max(existing.lastActivity, timestamp),
                messages: existing.messages.map((m) =>
                  m.id === messageId
                    ? {
                        ...m,
                        kind: 'location',
                        text: decryptedMsg.text || m.text,
                        location: decryptedMsg.location,
                        e2ee,
                        e2eeStatus: 'decrypted',
                      }
                    : m
                ),
              },
            };
          });
        } catch {
          // Ignore malformed group location updates
        }
      })();
      return;
    }

    if (
      event.type === 'call_invite' ||
      event.type === 'call_ack' ||
      event.type === 'call_response' ||
      event.type === 'call_end' ||
      event.type === 'call_signal' ||
      event.type === 'call_reaction'
    ) {
      if (event.type === 'call_invite' && blockedCodesRef.current.includes(event.fromCode)) {
        return;
      }
      void handleCallEventRef.current(event);
    }
  }, [
    applyPeerTypingState,
    fetchPeerPublicKeys,
    getOrInitE2EEIdentity,
    hydrateGroupWithDecryption,
    recordPeerPublicKey,
    retryDecryptPendingMessages,
    sendEncryptedDirectMessage,
    syncGroupE2EEKeys,
  ]);

  // Connect WebSocket transport when active Friend Code session changes
  const activeProfileCode = profile?.code ?? null;
  useEffect(() => {
    const initialProfile = profileRef.current;
    if (!activeProfileCode || !initialProfile) {
      transportRef.current?.disconnect();
      transportRef.current = null;
      return;
    }

    let cancelled = false;
    peerPublicKeysRef.current = loadCachedPeerPublicKeys(activeProfileCode);

    const transport: ChatTransport = new WebSocketTransport(
      getDefaultWebSocketUrl(),
      initialProfile,
      {
        onStateChange: (state: ConnectionState, detail?: string) => {
          setConnectionState(state);
          setConnectionDetail(detail);
        },
        onEvent: handleServerEvent,
      },
      e2eeIdentityRef.current?.friendCode === activeProfileCode
        ? e2eeIdentityRef.current.publicKeySpki
        : null
    );

    transportRef.current = transport;
    transport.connect();

    void getOrInitE2EEIdentity(activeProfileCode).then((identity) => {
      if (cancelled) return;
      transport.setPublicKey(identity.publicKeySpki);
      Object.entries(threadsRef.current).forEach(([code, thread]) => {
        if (!thread.isGroup && thread.messages.some((m) => m.e2ee && m.e2eeStatus !== 'decrypted')) {
          void retryDecryptPendingMessages(code);
        }
      });
    }).catch(() => {});

    const dmCodes = Object.entries(threadsRef.current)
      .filter(([code, thread]) => !thread.isGroup && isValidFriendCode(code))
      .map(([code]) => code);
    dmCodes.forEach((code) => {
      transport.send({ type: 'lookup', targetCode: code });
    });
    if (dmCodes.length > 0) {
      void fetchPeerPublicKeys(dmCodes).then((fetched) => {
        if (cancelled) return;
        for (const [code, key] of Object.entries(fetched)) {
          recordPeerPublicKey(code, key);
        }
      });
    }

    const controller = new AbortController();
    const headers: Record<string, string> = {
      'X-Friend-Code': activeProfileCode,
    };
    if (authTokenRef.current) {
      headers.Authorization = `Bearer ${authTokenRef.current}`;
    }
    fetch(`/api/groups?memberCode=${encodeURIComponent(activeProfileCode)}`, {
      headers,
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok || controller.signal.aborted) return;
        const data = (await res.json().catch(() => ({}))) as { groups?: GroupRoomRecord[] };
        if (!Array.isArray(data.groups) || controller.signal.aborted) return;
        for (const group of data.groups) {
          void hydrateGroupWithDecryption(group);
        }
      })
      .catch(() => {
        // Ignore transient offline errors; WebSocket syncs on reconnect
      });

    return () => {
      cancelled = true;
      controller.abort();
      transport.disconnect();
      transportRef.current = null;
    };
  }, [
    activeProfileCode,
    fetchPeerPublicKeys,
    getOrInitE2EEIdentity,
    handleServerEvent,
    hydrateGroupWithDecryption,
    recordPeerPublicKey,
    retryDecryptPendingMessages,
  ]);

  // Send read receipts once the recipient opens and views a specific 1-on-1 chat thread
  useEffect(() => {
    if (!profile || !activeChatCode || connectionState !== 'connected' || !isPageVisible) {
      return;
    }
    const thread = threads[activeChatCode];
    if (!thread || thread.connectionStatus !== 'accepted' || thread.isGroup) return;

    const unreadIncomingIds = thread.messages
      .filter(
        (m) =>
          m.senderCode === activeChatCode &&
          !m.readReceiptSent &&
          !sentReadReceiptIdsRef.current.has(m.id)
      )
      .map((m) => m.id);

    if (unreadIncomingIds.length === 0) return;

    unreadIncomingIds.forEach((id) => sentReadReceiptIdsRef.current.add(id));
    const readAt = Date.now();

    transportRef.current?.send({
      type: 'read_receipt',
      fromCode: profile.code,
      toCode: activeChatCode,
      messageIds: unreadIncomingIds,
      readAt,
    });

    const idSet = new Set(unreadIncomingIds);
    setThreads((prev) => {
      const current = prev[activeChatCode];
      if (!current) return prev;
      return {
        ...prev,
        [activeChatCode]: {
          ...current,
          unreadCount: 0,
          messages: current.messages.map((m) =>
            idSet.has(m.id) ? { ...m, readReceiptSent: true } : m
          ),
        },
      };
    });
  }, [profile, activeChatCode, connectionState, isPageVisible, threads]);

  const joinGroupWithProfile = useCallback(
    async (
      token: string,
      targetProfile: UserProfile,
      overrideAuthToken?: string | null
    ): Promise<GroupRoomRecord> => {
      if (!isValidGroupInviteToken(token)) {
        throw new Error('Invalid group invite link.');
      }
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Friend-Code': targetProfile.code,
      };
      const effectiveToken =
        overrideAuthToken !== undefined ? overrideAuthToken : authTokenRef.current;
      if (effectiveToken) {
        headers.Authorization = `Bearer ${effectiveToken}`;
      }
      const res = await fetch(`/api/groups/invite/${encodeURIComponent(token)}/join`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          callerCode: targetProfile.code,
          callerName: targetProfile.name,
          callerAvatar: targetProfile.avatar ?? null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        group?: GroupRoomRecord;
        error?: string;
      };
      if (!res.ok || !data.group) {
        throw new Error(data.error || 'Unable to join group chat.');
      }
      setPendingInviteToken(null);
      setPendingInvitePreview(null);
      setPendingInviteError(null);
      void hydrateGroupWithDecryption(data.group);
      setActiveChatCode(data.group.id);
      if (typeof BroadcastChannel !== 'undefined') {
        try {
          const ch = new BroadcastChannel(INVITE_BROADCAST_CHANNEL);
          ch.postMessage({
            type: 'group_joined',
            friendCode: targetProfile.code,
            group: data.group,
          });
          ch.close();
        } catch {
          // Ignore BroadcastChannel errors
        }
      }
      return data.group;
    },
    [hydrateGroupWithDecryption]
  );

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(INVITE_BROADCAST_CHANNEL);
      channel.onmessage = (ev: MessageEvent) => {
        const msg = ev.data as {
          type?: string;
          friendCode?: string;
          group?: GroupRoomRecord;
        } | null;
        if (
          msg?.type === 'group_joined' &&
          msg.friendCode &&
          msg.group &&
          profileRef.current?.code === msg.friendCode
        ) {
          void hydrateGroupWithDecryption(msg.group);
        }
      };
    } catch {
      return;
    }
    return () => {
      try {
        channel?.close();
      } catch {
        // Ignore close errors
      }
    };
  }, [hydrateGroupWithDecryption]);

  useEffect(() => {
    if (!pendingInviteToken) {
      setPendingInvitePreview(null);
      setPendingInviteError(null);
      return;
    }

    const controller = new AbortController();
    setPendingInviteError(null);

    fetch(`/api/groups/invite/${encodeURIComponent(pendingInviteToken)}`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          invite?: GroupInvitePreview;
          error?: string;
        };
        if (controller.signal.aborted) return;
        if (!res.ok || !data.invite) {
          setPendingInvitePreview(null);
          setPendingInviteError(
            data.error || 'This group invite link is invalid or has expired.'
          );
          return;
        }
        setPendingInvitePreview(data.invite);
        setPendingInviteError(null);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setPendingInvitePreview(null);
          setPendingInviteError('Unable to verify group invite link right now.');
        }
      });

    return () => controller.abort();
  }, [pendingInviteToken]);

  const handleEnterWorkspace = (
    nextProfile: UserProfile,
    authSession?: { account: AuthenticatedAccount; token: string }
  ) => {
    const normalizedProfile: UserProfile = {
      ...nextProfile,
      avatar: sanitizeAvatarValue(nextProfile.avatar),
      mood: sanitizeMood(nextProfile.mood),
    };
    const restoredThreads = readStoredThreads(normalizedProfile.code);
    const restoredActive = readStoredActiveChat(normalizedProfile.code, restoredThreads);
    const restoredScheduled = readStoredScheduled(normalizedProfile.code);
    const restoredBlocked = authSession?.account.blockedCodes
      ? sanitizeBlockedCodesList(authSession.account.blockedCodes, normalizedProfile.code)
      : readStoredBlockedCodes(normalizedProfile.code);
    peerPublicKeysRef.current = loadCachedPeerPublicKeys(normalizedProfile.code);
    void getOrInitE2EEIdentity(normalizedProfile.code).catch(() => {});
    threadsRef.current = restoredThreads;
    activeChatCodeRef.current = restoredActive;
    blockedCodesRef.current = restoredBlocked;
    setThreads(restoredThreads);
    setActiveChatCode(restoredActive);
    setScheduledMessages(restoredScheduled);
    setBlockedCodes(restoredBlocked);
    persistStoredBlockedCodes(normalizedProfile.code, restoredBlocked);
    setScheduleNotice(null);
    setIncomingRequests([]);
    setProfile(normalizedProfile);
    if (authSession) {
      setAccountCode(authSession.account.accountCode);
      setAuthToken(authSession.token);
      persistStoredAuth(authSession.account.accountCode, authSession.token);
      if (authSession.account.autoMessageConfig) {
        const restoredAuto: AutoMessageConfig = {
          enabled: Boolean(authSession.account.autoMessageConfig.enabled),
          text:
            authSession.account.autoMessageConfig.text?.trim() ||
            DEFAULT_AUTO_MESSAGE_TEXT,
          quinnSmartReply: Boolean(authSession.account.autoMessageConfig.quinnSmartReply),
          quinnTone: authSession.account.autoMessageConfig.quinnTone ?? 'friendly',
          quinnContext:
            typeof authSession.account.autoMessageConfig.quinnContext === 'string'
              ? authSession.account.autoMessageConfig.quinnContext.slice(0, 140)
              : '',
        };
        autoMessageConfigRef.current = restoredAuto;
        setAutoMessageConfig(restoredAuto);
        if (quinnSettingsRef.current.autoAwayReply !== restoredAuto.enabled) {
          const syncedQuinn: QuinnAutomationSettings = {
            ...quinnSettingsRef.current,
            autoAwayReply: restoredAuto.enabled,
          };
          quinnSettingsRef.current = syncedQuinn;
          setQuinnSettings(syncedQuinn);
          saveQuinnAutomationSettings(syncedQuinn);
          void fetch('/api/quinn/settings', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ autoAwayReply: restoredAuto.enabled }),
          }).catch(() => {});
        }
        try {
          sessionStorage.setItem(SESSION_AUTO_MESSAGE_KEY, JSON.stringify(restoredAuto));
        } catch {
          // Ignore storage errors
        }
      }
    } else {
      setAccountCode(null);
      setAuthToken(null);
      persistStoredAuth(null, null);
    }
    persistStoredProfile(normalizedProfile);
    if (normalizedProfile.avatar && !normalizedProfile.avatar.startsWith('preset:')) {
      const targetCode = normalizedProfile.code;
      const originalAvatar = normalizedProfile.avatar;
      void shrinkAvatarDataUrlTo192(originalAvatar).then((shrunkAvatar) => {
        if (!shrunkAvatar || shrunkAvatar === originalAvatar) return;
        const current = profileRef.current;
        if (!current || current.code !== targetCode || current.avatar !== originalAvatar) return;
        const updatedProfile: UserProfile = { ...current, avatar: shrunkAvatar };
        profileRef.current = updatedProfile;
        setProfile(updatedProfile);
        persistStoredProfile(updatedProfile);
        transportRef.current?.updateProfile(updatedProfile);
      });
    }

    if (pendingInviteToken && !pendingInviteError) {
      void joinGroupWithProfile(
        pendingInviteToken,
        normalizedProfile,
        authSession?.token ?? null
      ).catch((err: unknown) => {
        setPendingInviteError(
          err instanceof Error ? err.message : 'Unable to join invited group chat.'
        );
      });
    }
  };

  const handleLeaveSession = () => {
    const leavingCode = profileRef.current?.code;
    endCall(true);
    clearAllTypingTimers();
    clearDecryptedBlobUrlCache();
    transportRef.current?.disconnect();
    transportRef.current = null;
    e2eeIdentityRef.current = null;
    setMyPublicKey(null);
    peerPublicKeysRef.current = {};
    autoRepliedPeersRef.current.clear();
    sentReadReceiptIdsRef.current.clear();
    const resetAuto: AutoMessageConfig = {
      enabled: false,
      text: autoMessageConfigRef.current.text || DEFAULT_AUTO_MESSAGE_TEXT,
      quinnSmartReply: Boolean(autoMessageConfigRef.current.quinnSmartReply),
      quinnTone: autoMessageConfigRef.current.quinnTone ?? 'friendly',
      quinnContext: autoMessageConfigRef.current.quinnContext ?? '',
    };
    autoMessageConfigRef.current = resetAuto;
    setAutoMessageConfig(resetAuto);
    setAccountCode(null);
    setAuthToken(null);
    persistStoredAuth(null, null);
    persistStoredProfile(null);
    setProfile(null);
    setThreads({});
    setScheduledMessages([]);
    setScheduleNotice(null);
    setIncomingRequests([]);
    blockedCodesRef.current = [];
    setBlockedCodes([]);
    setActiveChatCode(null);
    try {
      if (leavingCode) {
        sessionStorage.removeItem(`${SESSION_THREADS_PREFIX}${leavingCode}`);
        sessionStorage.removeItem(`${SESSION_ACTIVE_CHAT_PREFIX}${leavingCode}`);
        sessionStorage.removeItem(`${SESSION_SCHEDULED_PREFIX}${leavingCode}`);
        sessionStorage.removeItem(`${SESSION_BLOCKED_PREFIX}${leavingCode}`);
        localStorage.removeItem(`${LOCAL_THREADS_PREFIX}${leavingCode}`);
        localStorage.removeItem(`${LOCAL_BLOCKED_PREFIX}${leavingCode}`);
      }
      sessionStorage.setItem(SESSION_AUTO_MESSAGE_KEY, JSON.stringify(resetAuto));
      localStorage.removeItem(LOCAL_ACTIVE_AUTO_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  const handleWipeAllChats = useCallback(() => {
    const currentCode = profileRef.current?.code;
    const now = Date.now();
    endCall(true);
    clearAllTypingTimers();
    clearDecryptedBlobUrlCache();
    autoRepliedPeersRef.current.clear();
    sentReadReceiptIdsRef.current.clear();

    const currentScheduled = scheduledMessagesRef.current;
    for (const item of currentScheduled) {
      transportRef.current?.send({
        type: 'cancel_scheduled_message',
        id: item.id,
      });
    }

    const currentThreads = threadsRef.current;
    const nextWipedCutoffs: Record<string, number> = { ...wipedGroupCutoffsRef.current };
    for (const thread of Object.values(currentThreads)) {
      for (const msg of thread.messages) {
        deletedForMeRef.current.add(msg.id);
      }
      if (thread.isGroup) {
        nextWipedCutoffs[thread.code] = Math.max(now, thread.lastActivity);
      }
    }
    wipedGroupCutoffsRef.current = nextWipedCutoffs;

    threadsRef.current = {};
    activeChatCodeRef.current = null;
    scheduledMessagesRef.current = [];
    incomingRequestsRef.current = [];

    setThreads({});
    setActiveChatCode(null);
    setScheduledMessages([]);
    setScheduleNotice(null);
    setIncomingRequests([]);

    try {
      if (currentCode) {
        sessionStorage.removeItem(`${SESSION_THREADS_PREFIX}${currentCode}`);
        sessionStorage.removeItem(`${SESSION_ACTIVE_CHAT_PREFIX}${currentCode}`);
        sessionStorage.removeItem(`${SESSION_SCHEDULED_PREFIX}${currentCode}`);
        localStorage.removeItem(`${LOCAL_THREADS_PREFIX}${currentCode}`);
        persistStoredDeletedForMeIds(currentCode, deletedForMeRef.current);
        persistStoredWipedGroupCutoffs(currentCode, nextWipedCutoffs);
        clearChatCategoryAssignmentsStorage(currentCode);
      }
      localStorage.removeItem('chatterlite_per_chat_settings_v1');
      localStorage.removeItem('chatterlite_quick_messages_by_chat_v1');
    } catch {
      // Ignore storage errors
    }
  }, [clearAllTypingTimers, endCall]);

  const handleUpdateProfile = useCallback(
    async (updates: { name: string; avatar?: string; mood?: string }) => {
      const current = profileRef.current;
      if (!current) return;
      const cleanedName = updates.name.trim().slice(0, 40) || current.name;
      const cleanedAvatar = sanitizeAvatarValue(updates.avatar);
      const cleanedMood = 'mood' in updates ? sanitizeMood(updates.mood) : current.mood;

      const checkAvatar = Boolean(cleanedAvatar && !cleanedAvatar.startsWith('preset:'));
      const mod = await moderateContentWithQuinn({
        name: cleanedName,
        avatar: checkAvatar ? cleanedAvatar : undefined,
      });
      if (!mod.allowed) {
        throw new Error(mod.reason || 'Profile blocked by Quinn safety moderation.');
      }

      if (authTokenRef.current) {
        const res = await fetch('/api/auth/account', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authTokenRef.current}`,
          },
          body: JSON.stringify({
            name: cleanedName,
            avatar: cleanedAvatar ?? null,
            mood: cleanedMood ?? null,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Unable to update profile right now.');
        }
      }

      const nextProfile: UserProfile = {
        ...current,
        name: cleanedName,
        avatar: cleanedAvatar,
        mood: cleanedMood,
      };
      profileRef.current = nextProfile;
      setProfile(nextProfile);
      persistStoredProfile(nextProfile);

      transportRef.current?.updateProfile(nextProfile);
    },
    []
  );

  const handleBlockNumber = useCallback(
    (rawCode: string) => {
      const current = profileRef.current;
      if (!current) return;
      const targetCode = normalizeFriendCode(rawCode);
      if (!isValidFriendCode(targetCode) || targetCode === current.code) return;
      if (blockedCodesRef.current.includes(targetCode)) return;

      const nextBlocked = [...blockedCodesRef.current, targetCode];
      blockedCodesRef.current = nextBlocked;
      setBlockedCodes(nextBlocked);
      persistStoredBlockedCodes(current.code, nextBlocked);

      setIncomingRequests((prev) => prev.filter((req) => req.fromCode !== targetCode));
      setThreads((prev) => {
        const existing = prev[targetCode];
        if (!existing) return prev;
        return {
          ...prev,
          [targetCode]: {
            ...existing,
            online: false,
            presence: 'offline',
            isTyping: false,
            typingPeers: {},
            mood: undefined,
          },
        };
      });

      if (callSession?.peerCode === targetCode) {
        endCall(true);
      }

      transportRef.current?.send({
        type: 'block_user',
        targetCode,
      });

      if (authTokenRef.current) {
        void fetch('/api/auth/account', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authTokenRef.current}`,
          },
          body: JSON.stringify({ blockedCodes: nextBlocked }),
        }).catch(() => {});
      }
    },
    [callSession?.peerCode, endCall]
  );

  const handleUnblockNumber = useCallback((rawCode: string) => {
    const current = profileRef.current;
    if (!current) return;
    const targetCode = normalizeFriendCode(rawCode);
    if (!isValidFriendCode(targetCode)) return;
    if (!blockedCodesRef.current.includes(targetCode)) return;

    const nextBlocked = blockedCodesRef.current.filter((code) => code !== targetCode);
    blockedCodesRef.current = nextBlocked;
    setBlockedCodes(nextBlocked);
    persistStoredBlockedCodes(current.code, nextBlocked);

    transportRef.current?.send({
      type: 'unblock_user',
      targetCode,
    });

    if (authTokenRef.current) {
      void fetch('/api/auth/account', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authTokenRef.current}`,
        },
        body: JSON.stringify({ blockedCodes: nextBlocked }),
      }).catch(() => {});
    }
  }, []);

  const handleAccountUpdated = useCallback(
    (account: AuthenticatedAccount, newToken?: string) => {
      const effectiveToken = newToken ?? authTokenRef.current;
      setAccountCode(account.accountCode);
      if (newToken) {
        setAuthToken(newToken);
      }
      persistStoredAuth(account.accountCode, effectiveToken);

      const current = profileRef.current;
      if (!current) return;

      const oldCode = current.code;
      const nextName = account.name?.trim().slice(0, 40) || current.name;
      const nextCode =
        account.friendCode && isValidFriendCode(account.friendCode)
          ? account.friendCode
          : current.code;
      const nextAvatar =
        'avatar' in account ? sanitizeAvatarValue(account.avatar) : current.avatar;
      const nextMood = 'mood' in account ? sanitizeMood(account.mood) : current.mood;

      const nextProfile: UserProfile = {
        name: nextName,
        code: nextCode,
        avatar: nextAvatar,
        mood: nextMood,
      };

      if (oldCode !== nextCode) {
        try {
          const oldThreads = sessionStorage.getItem(`${SESSION_THREADS_PREFIX}${oldCode}`);
          if (oldThreads !== null) {
            sessionStorage.setItem(`${SESSION_THREADS_PREFIX}${nextCode}`, oldThreads);
            sessionStorage.removeItem(`${SESSION_THREADS_PREFIX}${oldCode}`);
          }
          const oldActive = sessionStorage.getItem(`${SESSION_ACTIVE_CHAT_PREFIX}${oldCode}`);
          if (oldActive !== null) {
            sessionStorage.setItem(`${SESSION_ACTIVE_CHAT_PREFIX}${nextCode}`, oldActive);
            sessionStorage.removeItem(`${SESSION_ACTIVE_CHAT_PREFIX}${oldCode}`);
          }
          const oldScheduled = sessionStorage.getItem(`${SESSION_SCHEDULED_PREFIX}${oldCode}`);
          if (oldScheduled !== null) {
            sessionStorage.setItem(`${SESSION_SCHEDULED_PREFIX}${nextCode}`, oldScheduled);
            sessionStorage.removeItem(`${SESSION_SCHEDULED_PREFIX}${oldCode}`);
          }
          const oldBlocked = sessionStorage.getItem(`${SESSION_BLOCKED_PREFIX}${oldCode}`);
          if (oldBlocked !== null) {
            sessionStorage.setItem(`${SESSION_BLOCKED_PREFIX}${nextCode}`, oldBlocked);
            sessionStorage.removeItem(`${SESSION_BLOCKED_PREFIX}${oldCode}`);
          }
        } catch {
          // Ignore storage migration errors
        }
        profileRef.current = nextProfile;
        e2eeIdentityRef.current = null;
        setProfile(nextProfile);
        setScheduledMessages(readStoredScheduled(nextCode));
        void getOrInitE2EEIdentity(nextCode).catch(() => {});
        persistStoredProfile(nextProfile);
      } else if (
        nextName !== current.name ||
        nextAvatar !== current.avatar ||
        nextMood !== current.mood
      ) {
        profileRef.current = nextProfile;
        setProfile(nextProfile);
        persistStoredProfile(nextProfile);
        transportRef.current?.updateProfile(nextProfile);
      }
    },
    []
  );

  const handleSelectChat = useCallback(
    (code: string | null) => {
      setActiveChatCode(code);
      if (!code) return;

      setThreads((prev) => {
        const existing = prev[code];
        if (!existing || existing.unreadCount === 0) return prev;
        return {
          ...prev,
          [code]: { ...existing, unreadCount: 0 },
        };
      });

      if (isGroupCode(code) || threadsRef.current[code]?.isGroup) {
        const currentProfile = profileRef.current;
        if (currentProfile) {
          const headers: Record<string, string> = {
            'X-Friend-Code': currentProfile.code,
          };
          if (authTokenRef.current) {
            headers.Authorization = `Bearer ${authTokenRef.current}`;
          }
          void fetch(
            `/api/groups/${encodeURIComponent(code)}/messages?memberCode=${encodeURIComponent(currentProfile.code)}`,
            { headers }
          )
            .then(async (res) => {
              if (!res.ok) return;
              const data = (await res.json().catch(() => ({}))) as { group?: GroupRoomRecord };
              if (!data.group) return;
              void hydrateGroupWithDecryption(data.group);
            })
            .catch(() => {
              // Keep existing local messages if refresh fails
            });
        }
        return;
      }

      transportRef.current?.send({ type: 'lookup', targetCode: code });
      void resolvePeerPublicKey(code);
    },
    [hydrateGroupWithDecryption, resolvePeerPublicKey]
  );

  const handleRespondToConnection = useCallback((fromCode: string, accepted: boolean) => {
    const currentProfile = profileRef.current;
    if (!currentProfile) return;

    const req = incomingRequestsRef.current.find((r) => r.fromCode === fromCode);
    setIncomingRequests((prev) => prev.filter((r) => r.fromCode !== fromCode));

    transportRef.current?.send({
      type: 'connect_response',
      fromCode: currentProfile.code,
      fromName: currentProfile.name,
      fromAvatar: currentProfile.avatar ?? null,
      fromMood: currentProfile.mood ?? null,
      toCode: fromCode,
      accepted,
    });

    if (accepted) {
      setThreads((prev) => {
        const existing = prev[fromCode];
        return {
          ...prev,
          [fromCode]: {
            code: fromCode,
            name: req?.fromName || existing?.name || fromCode,
            avatar: req?.fromAvatar ?? existing?.avatar,
            mood: req?.fromMood ?? existing?.mood,
            peerPublicKey: req?.fromPublicKey ?? existing?.peerPublicKey ?? peerPublicKeysRef.current[fromCode],
            online: true,
            presence: existing?.presence === 'away' ? 'away' : 'online',
            isTyping: false,
            typingPeers: {},
            connectionStatus: 'accepted',
            unreadCount: 0,
            lastActivity: Date.now(),
            messages: existing?.messages ?? [],
          },
        };
      });
      setActiveChatCode(fromCode);
      transportRef.current?.send({ type: 'lookup', targetCode: fromCode });
      void resolvePeerPublicKey(fromCode);
    }
  }, [resolvePeerPublicKey]);

  const handleStartChatWithCode = useCallback(
    (targetCode: string, targetName?: string) => {
      const currentProfile = profileRef.current;
      if (!currentProfile) return;
      if (targetCode === currentProfile.code) return;

      // If target already sent us an incoming request, accept it immediately
      const pendingInbound = incomingRequestsRef.current.find((r) => r.fromCode === targetCode);
      if (pendingInbound) {
        handleRespondToConnection(targetCode, true);
        return;
      }

      const existing = threadsRef.current[targetCode];
      const cleanTargetName = targetName?.trim();

      // If already accepted, open the existing chat directly
      if (existing && existing.connectionStatus === 'accepted') {
        setThreads((prev) => ({
          ...prev,
          [targetCode]: { ...prev[targetCode], unreadCount: 0 },
        }));
        setActiveChatCode(targetCode);
        transportRef.current?.send({ type: 'lookup', targetCode });
        void resolvePeerPublicKey(targetCode);
        return;
      }

      setThreads((prev) => ({
        ...prev,
        [targetCode]: {
          code: targetCode,
          name:
            existing?.name && existing.name !== targetCode
              ? existing.name
              : cleanTargetName || targetCode,
          avatar: existing?.avatar,
          mood: existing?.mood,
          peerPublicKey: existing?.peerPublicKey ?? peerPublicKeysRef.current[targetCode],
          online: existing?.online ?? false,
          presence: existing?.presence ?? 'offline',
          isTyping: false,
          typingPeers: {},
          connectionStatus: 'pending_outgoing',
          unreadCount: 0,
          lastActivity: Date.now(),
          messages: existing?.messages ?? [],
        },
      }));
      setActiveChatCode(targetCode);

      transportRef.current?.send({
        type: 'connect_request',
        fromCode: currentProfile.code,
        fromName: currentProfile.name,
        fromAvatar: currentProfile.avatar ?? null,
        fromMood: currentProfile.mood ?? null,
        toCode: targetCode,
        timestamp: Date.now(),
      });
      void resolvePeerPublicKey(targetCode);
    },
    [handleRespondToConnection, resolvePeerPublicKey]
  );

  const persistGroupMessage = useCallback(
    async (groupId: string, message: ChatMessage) => {
      const currentProfile = profileRef.current;
      if (!currentProfile) return;
      try {
        let requestBody: Record<string, unknown>;

        if (message.kind === 'poll' && message.poll) {
          requestBody = {
            id: message.id,
            senderCode: currentProfile.code,
            senderName: currentProfile.name,
            kind: 'poll',
            text: message.text,
            poll: message.poll,
            ...(message.forwarded ? { forwarded: true } : {}),
            ...(message.allowCopy === false ? { allowCopy: false } : {}),
            timestamp: message.timestamp,
          };
        } else {
          const identity = await getOrInitE2EEIdentity(currentProfile.code);
          const groupThread = threadsRef.current[groupId];
          const roomKey = await syncGroupE2EEKeys({
            id: groupId,
            members: groupThread?.members,
            wrappedKeys: groupThread?.wrappedKeys,
            allowCreateKey: true,
          });
          if (!roomKey) {
            setThreads((prev) => {
              const existing = prev[groupId];
              if (!existing) return prev;
              return {
                ...prev,
                [groupId]: {
                  ...existing,
                  messages: existing.messages.map((m) =>
                    m.id === message.id
                      ? { ...m, status: 'offline' as const, e2eeStatus: 'key_pending' as const }
                      : m
                  ),
                },
              };
            });
            setScheduleNotice(
              'Waiting for the group encryption key from an existing member before sending.'
            );
            return;
          }

          const e2ee = await encryptGroupMessage({
            identity,
            groupId,
            roomKey,
            keyVersion: 1,
            messageId: message.id,
            content: toDecryptedContent(message),
          });
          requestBody = {
            id: message.id,
            senderCode: currentProfile.code,
            senderName: currentProfile.name,
            kind: 'text',
            text: '[Encrypted message]',
            e2ee,
            ...(message.forwarded ? { forwarded: true } : {}),
            ...(message.allowCopy === false ? { allowCopy: false } : {}),
            timestamp: message.timestamp,
          };
        }

        const res = await fetch(`/api/groups/${encodeURIComponent(groupId)}/messages`, {
          method: 'POST',
          headers: buildGroupHeaders(currentProfile.code),
          body: JSON.stringify(requestBody),
        });
        if (!res.ok) {
          throw new Error('Failed to save message');
        }
        setThreads((prev) => {
          const existing = prev[groupId];
          if (!existing) return prev;
          return {
            ...prev,
            [groupId]: {
              ...existing,
              messages: existing.messages.map((m) =>
                m.id === message.id
                  ? {
                      ...m,
                      status: 'sent' as const,
                      e2eeStatus:
                        m.kind === 'poll' ? 'unencrypted' : ('decrypted' as const),
                    }
                  : m
              ),
            },
          };
        });
      } catch {
        setThreads((prev) => {
          const existing = prev[groupId];
          if (!existing) return prev;
          return {
            ...prev,
            [groupId]: {
              ...existing,
              messages: existing.messages.map((m) =>
                m.id === message.id ? { ...m, status: 'offline' as const } : m
              ),
            },
          };
        });
      }
    },
    [buildGroupHeaders, getOrInitE2EEIdentity, syncGroupE2EEKeys]
  );

  const handleCreateGroup = useCallback(
    async (payload: {
      name: string;
      memberCodes: string[];
      memberNames: Record<string, string>;
      historyPolicy?: GroupHistoryPolicy;
    }) => {
      const currentProfile = profileRef.current;
      if (!currentProfile) {
        throw new Error('Please enter a workspace profile first.');
      }

      const preGroupId = `GC-${crypto
        .randomUUID()
        .replace(/-/g, '')
        .slice(0, 8)
        .toUpperCase()}`;

      let wrappedKeys: Record<string, WrappedGroupKeyEntry> | undefined;
      let rawRoomKey: Uint8Array | null = null;
      try {
        const identity = await getOrInitE2EEIdentity(currentProfile.code);
        rawRoomKey = await generateGroupRoomKey();
        await importAndCacheGroupRoomKey(preGroupId, 1, rawRoomKey);

        const missingFetch = payload.memberCodes.filter(
          (c) =>
            isValidFriendCode(c) &&
            c !== currentProfile.code &&
            !isValidSpkiPublicKeyFormat(peerPublicKeysRef.current[c])
        );
        const fetched = missingFetch.length > 0 ? await fetchPeerPublicKeys(missingFetch) : {};
        for (const [c, k] of Object.entries(fetched)) {
          recordPeerPublicKey(c, k);
        }

        const nextWrapped: Record<string, WrappedGroupKeyEntry> = {
          [currentProfile.code]: await wrapGroupKeyForMember({
            identity,
            groupId: preGroupId,
            recipientCode: currentProfile.code,
            recipientPublicKey: identity.publicKeySpki,
            rawRoomKey,
            keyVersion: 1,
          }),
        };

        for (const memberCode of payload.memberCodes) {
          if (!isValidFriendCode(memberCode) || memberCode === currentProfile.code) continue;
          const pubKey = peerPublicKeysRef.current[memberCode] ?? fetched[memberCode];
          if (!isValidSpkiPublicKeyFormat(pubKey)) continue;
          nextWrapped[memberCode] = await wrapGroupKeyForMember({
            identity,
            groupId: preGroupId,
            recipientCode: memberCode,
            recipientPublicKey: pubKey,
            rawRoomKey,
            keyVersion: 1,
          });
        }
        wrappedKeys = nextWrapped;
      } catch {
        wrappedKeys = undefined;
      }

      const res = await fetch('/api/groups', {
        method: 'POST',
        headers: buildGroupHeaders(currentProfile.code),
        body: JSON.stringify({
          id: preGroupId,
          name: payload.name,
          creatorCode: currentProfile.code,
          creatorName: currentProfile.name,
          creatorAvatar: currentProfile.avatar ?? null,
          memberCodes: payload.memberCodes,
          memberNames: payload.memberNames,
          historyPolicy: payload.historyPolicy,
          wrappedKeys,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        group?: GroupRoomRecord;
        error?: string;
      };
      if (!res.ok || !data.group) {
        throw new Error(data.error || 'Unable to create group chat.');
      }
      if (rawRoomKey && data.group.id !== preGroupId) {
        await importAndCacheGroupRoomKey(data.group.id, 1, rawRoomKey);
      }
      await hydrateGroupWithDecryption(data.group);
      setActiveChatCode(data.group.id);
      return data.group.id;
    },
    [
      buildGroupHeaders,
      fetchPeerPublicKeys,
      getOrInitE2EEIdentity,
      hydrateGroupWithDecryption,
      recordPeerPublicKey,
    ]
  );

  const handleAddGroupMembers = useCallback(
    async (
      groupId: string,
      payload: {
        memberCodes: string[];
        memberNames?: Record<string, string>;
        historyPolicy?: GroupHistoryPolicy;
      }
    ) => {
      const currentProfile = profileRef.current;
      if (!currentProfile) {
        throw new Error('Session expired.');
      }
      const res = await fetch(`/api/groups/${encodeURIComponent(groupId)}/members`, {
        method: 'POST',
        headers: buildGroupHeaders(currentProfile.code),
        body: JSON.stringify({
          callerCode: currentProfile.code,
          memberCodes: payload.memberCodes,
          memberNames: payload.memberNames ?? {},
          historyPolicy: payload.historyPolicy,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        group?: GroupRoomRecord;
        error?: string;
      };
      if (!res.ok || !data.group) {
        throw new Error(data.error || 'Unable to add members to this group.');
      }
      await hydrateGroupWithDecryption(data.group);
    },
    [buildGroupHeaders, hydrateGroupWithDecryption]
  );

  const handleUpdateGroupHistoryPolicy = useCallback(
    async (
      groupId: string,
      historyPolicy: GroupHistoryPolicy,
      applyToExistingMembers = false
    ): Promise<void> => {
      const currentProfile = profileRef.current;
      if (!currentProfile) {
        throw new Error('Session expired.');
      }
      const res = await fetch(`/api/groups/${encodeURIComponent(groupId)}/history-policy`, {
        method: 'PATCH',
        headers: buildGroupHeaders(currentProfile.code),
        body: JSON.stringify({
          callerCode: currentProfile.code,
          historyPolicy,
          applyToExistingMembers,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        group?: GroupRoomRecord;
        error?: string;
      };
      if (!res.ok || !data.group) {
        throw new Error(data.error || 'Unable to update message history settings.');
      }
      await hydrateGroupWithDecryption(data.group);
    },
    [buildGroupHeaders, hydrateGroupWithDecryption]
  );

  const handleFetchGroupInvite = useCallback(
    async (groupId: string): Promise<GroupInviteRecord | null> => {
      const currentProfile = profileRef.current;
      if (!currentProfile) {
        throw new Error('Session expired.');
      }
      const headers: Record<string, string> = {
        'X-Friend-Code': currentProfile.code,
      };
      if (authTokenRef.current) {
        headers.Authorization = `Bearer ${authTokenRef.current}`;
      }
      const res = await fetch(
        `/api/groups/${encodeURIComponent(groupId)}/invite?memberCode=${encodeURIComponent(currentProfile.code)}`,
        { headers }
      );
      const data = (await res.json().catch(() => ({}))) as {
        invite?: GroupInviteRecord | null;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Unable to load group invite.');
      }
      return data.invite ?? null;
    },
    []
  );

  const handleCreateGroupInvite = useCallback(
    async (
      groupId: string,
      options?: {
        expiresInHours?: number;
        regenerate?: boolean;
        historyPolicy?: GroupHistoryPolicy;
      }
    ): Promise<GroupInviteRecord> => {
      const currentProfile = profileRef.current;
      if (!currentProfile) {
        throw new Error('Session expired.');
      }
      const res = await fetch(`/api/groups/${encodeURIComponent(groupId)}/invite`, {
        method: 'POST',
        headers: buildGroupHeaders(currentProfile.code),
        body: JSON.stringify({
          callerCode: currentProfile.code,
          expiresInHours: options?.expiresInHours ?? 168,
          regenerate: Boolean(options?.regenerate),
          historyPolicy: options?.historyPolicy,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        invite?: GroupInviteRecord;
        error?: string;
      };
      if (!res.ok || !data.invite) {
        throw new Error(data.error || 'Unable to generate group invite link.');
      }
      return data.invite;
    },
    [buildGroupHeaders]
  );

  const handleRevokeGroupInvite = useCallback(
    async (groupId: string): Promise<void> => {
      const currentProfile = profileRef.current;
      if (!currentProfile) {
        throw new Error('Session expired.');
      }
      const res = await fetch(`/api/groups/${encodeURIComponent(groupId)}/invite`, {
        method: 'DELETE',
        headers: buildGroupHeaders(currentProfile.code),
        body: JSON.stringify({ callerCode: currentProfile.code }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Unable to revoke group invite link.');
      }
    },
    [buildGroupHeaders]
  );

  const handleJoinGroupByInvite = useCallback(
    async (token: string): Promise<void> => {
      const currentProfile = profileRef.current;
      if (!currentProfile) {
        throw new Error('Please enter a workspace profile first.');
      }
      await joinGroupWithProfile(token, currentProfile);
    },
    [joinGroupWithProfile]
  );

  const handleSendMessage = (
    targetCode: string,
    text: string,
    options?: {
      replyTo?: QuotedMessageRef;
      fontStyle?: MessageFontStyle;
      forwarded?: boolean;
      allowCopy?: boolean;
    }
  ) => {
    if (!profile) return;
    const isGroup = Boolean(threadsRef.current[targetCode]?.isGroup || isGroupCode(targetCode));
    if (!isGroup) {
      autoRepliedPeersRef.current.delete(targetCode);
    }
    const id = createMessageId();
    const timestamp = Date.now();
    const optimisticMsg: ChatMessage = {
      id,
      chatCode: targetCode,
      senderCode: profile.code,
      senderName: profile.name,
      kind: 'text',
      text,
      fontStyle: options?.fontStyle,
      replyTo: options?.replyTo,
      forwarded: options?.forwarded ? true : undefined,
      allowCopy: options?.allowCopy === false ? false : undefined,
      timestamp,
      status: 'sending',
      e2eeStatus: 'decrypted',
    };

    setThreads((prev) => {
      const existing = prev[targetCode] ?? {
        code: targetCode,
        name: targetCode,
        online: false,
        presence: 'offline' as const,
        isTyping: false,
        typingPeers: {},
        connectionStatus: 'accepted' as const,
        unreadCount: 0,
        lastActivity: timestamp,
        messages: [],
      };

      return {
        ...prev,
        [targetCode]: {
          ...existing,
          lastActivity: timestamp,
          messages: appendCappedMessage(existing.messages, optimisticMsg),
        },
      };
    });

    if (isGroup) {
      void persistGroupMessage(targetCode, optimisticMsg);
      return;
    }

    void sendEncryptedDirectMessage(targetCode, optimisticMsg);
  };

  const handleSendVoiceMessage = (
    targetCode: string,
    audioDataUrl: string,
    durationSec: number,
    options?: { replyTo?: QuotedMessageRef; forwarded?: boolean; allowCopy?: boolean }
  ) => {
    if (!profile) return;
    const isGroup = Boolean(threadsRef.current[targetCode]?.isGroup || isGroupCode(targetCode));
    if (!isGroup) {
      autoRepliedPeersRef.current.delete(targetCode);
    }
    const id = createMessageId();
    const timestamp = Date.now();
    const mins = Math.floor(durationSec / 60);
    const secs = Math.max(1, durationSec) % 60;
    const summaryText = `Voice message (${mins}:${secs.toString().padStart(2, '0')})`;
    const optimisticMsg: ChatMessage = {
      id,
      chatCode: targetCode,
      senderCode: profile.code,
      senderName: profile.name,
      kind: 'voice',
      text: summaryText,
      replyTo: options?.replyTo,
      forwarded: options?.forwarded ? true : undefined,
      allowCopy: options?.allowCopy === false ? false : undefined,
      audioDataUrl,
      audioDurationSec: Math.max(1, durationSec),
      timestamp,
      status: 'sending',
      e2eeStatus: 'decrypted',
    };

    setThreads((prev) => {
      const existing = prev[targetCode] ?? {
        code: targetCode,
        name: targetCode,
        online: false,
        presence: 'offline' as const,
        isTyping: false,
        typingPeers: {},
        connectionStatus: 'accepted' as const,
        unreadCount: 0,
        lastActivity: timestamp,
        messages: [],
      };

      return {
        ...prev,
        [targetCode]: {
          ...existing,
          lastActivity: timestamp,
          messages: appendCappedMessage(existing.messages, optimisticMsg),
        },
      };
    });

    if (isGroup) {
      void persistGroupMessage(targetCode, optimisticMsg);
      return;
    }

    void sendEncryptedDirectMessage(targetCode, optimisticMsg);
  };

  const handleSendMediaMessage = (
    targetCode: string,
    item: MediaItem,
    options?: { replyTo?: QuotedMessageRef; forwarded?: boolean; allowCopy?: boolean }
  ) => {
    if (!profile) return;
    let isSafeUrl = false;
    try {
      const parsed = new URL(item.url);
      isSafeUrl = parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      isSafeUrl = false;
    }
    if (!isSafeUrl) return;

    const isGroup = Boolean(threadsRef.current[targetCode]?.isGroup || isGroupCode(targetCode));
    if (!isGroup) {
      autoRepliedPeersRef.current.delete(targetCode);
    }
    const id = createMessageId();
    const timestamp = Date.now();
    const label =
      item.title.trim() || (item.provider === 'imgflip' ? 'Meme' : 'GIF');
    const optimisticMsg: ChatMessage = {
      id,
      chatCode: targetCode,
      senderCode: profile.code,
      senderName: profile.name,
      kind: 'image',
      text: label,
      replyTo: options?.replyTo,
      forwarded: options?.forwarded ? true : undefined,
      allowCopy: options?.allowCopy === false ? false : undefined,
      mediaUrl: item.url,
      mediaProvider: item.provider,
      timestamp,
      status: 'sending',
      e2eeStatus: 'decrypted',
    };

    setThreads((prev) => {
      const existing = prev[targetCode] ?? {
        code: targetCode,
        name: targetCode,
        online: false,
        presence: 'offline' as const,
        isTyping: false,
        typingPeers: {},
        connectionStatus: 'accepted' as const,
        unreadCount: 0,
        lastActivity: timestamp,
        messages: [],
      };

      return {
        ...prev,
        [targetCode]: {
          ...existing,
          lastActivity: timestamp,
          messages: appendCappedMessage(existing.messages, optimisticMsg),
        },
      };
    });

    if (isGroup) {
      void persistGroupMessage(targetCode, optimisticMsg);
      return;
    }

    void sendEncryptedDirectMessage(targetCode, optimisticMsg);
  };

  const handleSendAttachmentMessage = (
    targetCode: string,
    attachment: UploadedAttachment,
    caption?: string,
    options?: {
      replyTo?: QuotedMessageRef;
      fontStyle?: MessageFontStyle;
      forwarded?: boolean;
      allowCopy?: boolean;
    }
  ) => {
    if (!profile) return;
    const isLocalUpload = attachment.url.startsWith('/api/uploads/');
    let isSafeRemote = false;
    if (!isLocalUpload) {
      try {
        const parsed = new URL(attachment.url);
        isSafeRemote = parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {
        isSafeRemote = false;
      }
    }
    if (!isLocalUpload && !isSafeRemote) return;

    const isGroup = Boolean(threadsRef.current[targetCode]?.isGroup || isGroupCode(targetCode));
    if (!isGroup) {
      autoRepliedPeersRef.current.delete(targetCode);
    }
    const id = createMessageId();
    const timestamp = Date.now();
    const label = caption?.trim() || attachment.fileName;
    const optimisticMsg: ChatMessage = {
      id,
      chatCode: targetCode,
      senderCode: profile.code,
      senderName: profile.name,
      kind: attachment.kind,
      text: label,
      fontStyle: options?.fontStyle,
      replyTo: options?.replyTo,
      forwarded: options?.forwarded ? true : undefined,
      allowCopy: options?.allowCopy === false ? false : undefined,
      mediaUrl: attachment.url,
      fileName: attachment.fileName,
      fileSize: attachment.fileSize,
      fileMime: attachment.fileMime,
      fileEncryption: attachment.fileEncryption,
      timestamp,
      status: 'sending',
      e2eeStatus: 'decrypted',
    };

    setThreads((prev) => {
      const existing = prev[targetCode] ?? {
        code: targetCode,
        name: targetCode,
        online: false,
        presence: 'offline' as const,
        isTyping: false,
        typingPeers: {},
        connectionStatus: 'accepted' as const,
        unreadCount: 0,
        lastActivity: timestamp,
        messages: [],
      };

      return {
        ...prev,
        [targetCode]: {
          ...existing,
          lastActivity: timestamp,
          messages: appendCappedMessage(existing.messages, optimisticMsg),
        },
      };
    });

    if (isGroup) {
      void persistGroupMessage(targetCode, optimisticMsg);
      return;
    }

    void sendEncryptedDirectMessage(targetCode, optimisticMsg);
  };

  const handleSendContactMessage = (
    targetCode: string,
    sharedCode: string,
    sharedName?: string,
    options?: { replyTo?: QuotedMessageRef; forwarded?: boolean; allowCopy?: boolean }
  ) => {
    if (!profile || !isValidFriendCode(sharedCode)) return;
    const isGroup = Boolean(threadsRef.current[targetCode]?.isGroup || isGroupCode(targetCode));
    if (!isGroup) {
      autoRepliedPeersRef.current.delete(targetCode);
    }
    const id = createMessageId();
    const timestamp = Date.now();
    const cleanName = sharedName?.trim().slice(0, 40) || undefined;
    const summaryText = cleanName
      ? `Shared contact: ${cleanName} (${sharedCode})`
      : `Shared Friend Code: ${sharedCode}`;
    const optimisticMsg: ChatMessage = {
      id,
      chatCode: targetCode,
      senderCode: profile.code,
      senderName: profile.name,
      kind: 'contact',
      text: summaryText,
      replyTo: options?.replyTo,
      forwarded: options?.forwarded ? true : undefined,
      allowCopy: options?.allowCopy === false ? false : undefined,
      sharedCode,
      sharedName: cleanName,
      timestamp,
      status: 'sending',
      e2eeStatus: 'decrypted',
    };

    setThreads((prev) => {
      const existing = prev[targetCode] ?? {
        code: targetCode,
        name: targetCode,
        online: false,
        presence: 'offline' as const,
        isTyping: false,
        typingPeers: {},
        connectionStatus: 'accepted' as const,
        unreadCount: 0,
        lastActivity: timestamp,
        messages: [],
      };

      return {
        ...prev,
        [targetCode]: {
          ...existing,
          lastActivity: timestamp,
          messages: appendCappedMessage(existing.messages, optimisticMsg),
        },
      };
    });

    if (isGroup) {
      void persistGroupMessage(targetCode, optimisticMsg);
      return;
    }

    void sendEncryptedDirectMessage(targetCode, optimisticMsg);
  };

  const handleSendPollMessage = useCallback(
    async (groupId: string, poll: PollData) => {
      const currentProfile = profileRef.current;
      if (!currentProfile) return;
      const isGroup = Boolean(threadsRef.current[groupId]?.isGroup || isGroupCode(groupId));
      if (!isGroup) return;

      const id = createMessageId();
      const timestamp = Date.now();
      const optimisticMsg: ChatMessage = {
        id,
        chatCode: groupId,
        senderCode: currentProfile.code,
        senderName: currentProfile.name,
        kind: 'poll',
        text: `Poll: ${poll.question}`,
        poll,
        timestamp,
        status: 'sending',
      };

      setThreads((prev) => {
        const existing = prev[groupId];
        if (!existing) return prev;
        return {
          ...prev,
          [groupId]: {
            ...existing,
            lastActivity: timestamp,
            messages: appendCappedMessage(existing.messages, optimisticMsg),
          },
        };
      });

      await persistGroupMessage(groupId, optimisticMsg);
    },
    [persistGroupMessage]
  );

  const sendEncryptedLocationUpdate = useCallback(
    async (targetCode: string, updatedMsg: ChatMessage) => {
      const currentProfile = profileRef.current;
      if (!currentProfile) return;
      const isGroup = Boolean(threadsRef.current[targetCode]?.isGroup || isGroupCode(targetCode));

      try {
        const identity = await getOrInitE2EEIdentity(currentProfile.code);
        if (isGroup) {
          const groupThread = threadsRef.current[targetCode];
          const roomKey = await syncGroupE2EEKeys({
            id: targetCode,
            members: groupThread?.members,
            wrappedKeys: groupThread?.wrappedKeys,
            allowCreateKey: false,
          });
          if (!roomKey) return;
          const e2ee = await encryptGroupMessage({
            identity,
            groupId: targetCode,
            roomKey,
            keyVersion: 1,
            messageId: updatedMsg.id,
            content: toDecryptedContent(updatedMsg),
          });
          transportRef.current?.send({
            type: 'group_location_update',
            groupId: targetCode,
            messageId: updatedMsg.id,
            fromCode: currentProfile.code,
            e2ee,
            timestamp: Date.now(),
          });
          return;
        }

        const peerPub = await resolvePeerPublicKey(targetCode);
        if (!peerPub) return;
        const e2ee = await encryptDirectMessage({
          identity,
          recipientCode: targetCode,
          recipientPublicKey: peerPub,
          messageId: updatedMsg.id,
          content: toDecryptedContent(updatedMsg),
        });
        transportRef.current?.send({
          type: 'location_update',
          messageId: updatedMsg.id,
          fromCode: currentProfile.code,
          toCode: targetCode,
          e2ee,
          timestamp: Date.now(),
        });
      } catch {
        // Keep local live state intact if transient encryption/network error occurs
      }
    },
    [getOrInitE2EEIdentity, resolvePeerPublicKey, syncGroupE2EEKeys]
  );

  const handleStartChatLocMessage = useCallback(
    (targetCode: string, initialLocation: ChatLocationData): string | null => {
      const currentProfile = profileRef.current;
      if (!currentProfile) return null;
      const isGroup = Boolean(threadsRef.current[targetCode]?.isGroup || isGroupCode(targetCode));
      if (!isGroup) {
        autoRepliedPeersRef.current.delete(targetCode);
      }
      const id = createMessageId();
      const timestamp = Date.now();
      const normalizedLocation: ChatLocationData = {
        ...initialLocation,
        sessionId: id,
      };
      const optimisticMsg: ChatMessage = {
        id,
        chatCode: targetCode,
        senderCode: currentProfile.code,
        senderName: currentProfile.name,
        kind: 'location',
        text: 'ChatLoc live location',
        location: normalizedLocation,
        timestamp,
        status: 'sending',
        e2eeStatus: 'decrypted',
      };

      setThreads((prev) => {
        const existing = prev[targetCode] ?? {
          code: targetCode,
          name: targetCode,
          online: false,
          presence: 'offline' as const,
          isTyping: false,
          typingPeers: {},
          connectionStatus: 'accepted' as const,
          unreadCount: 0,
          lastActivity: timestamp,
          messages: [],
        };
        return {
          ...prev,
          [targetCode]: {
            ...existing,
            lastActivity: timestamp,
            messages: appendCappedMessage(existing.messages, optimisticMsg),
          },
        };
      });

      if (isGroup) {
        void persistGroupMessage(targetCode, optimisticMsg);
      } else {
        void sendEncryptedDirectMessage(targetCode, optimisticMsg);
      }
      return id;
    },
    [persistGroupMessage, sendEncryptedDirectMessage]
  );

  const handleUpdateChatLocMessage = useCallback(
    (targetCode: string, messageId: string, nextLocation: ChatLocationData) => {
      const currentProfile = profileRef.current;
      if (!currentProfile) return;
      const existingThread = threadsRef.current[targetCode];
      const existingMsg = existingThread?.messages.find((m) => m.id === messageId);
      if (!existingMsg) return;

      const updatedMsg: ChatMessage = {
        ...existingMsg,
        kind: 'location',
        text: nextLocation.active ? 'ChatLoc live location' : 'ChatLoc location ended',
        location: nextLocation,
      };

      setThreads((prev) => {
        const thread = prev[targetCode];
        if (!thread) return prev;
        return {
          ...prev,
          [targetCode]: {
            ...thread,
            lastActivity: Math.max(thread.lastActivity, nextLocation.updatedAt),
            messages: thread.messages.map((m) => (m.id === messageId ? updatedMsg : m)),
          },
        };
      });

      void sendEncryptedLocationUpdate(targetCode, updatedMsg);
    },
    [sendEncryptedLocationUpdate]
  );

  const handleSaveChatLocQuinnGo = useCallback(
    (targetCode: string, messageId: string, quinnGo: QuinnGoInsight) => {
      const existingThread = threadsRef.current[targetCode];
      const existingMsg = existingThread?.messages.find((m) => m.id === messageId);
      if (!existingMsg?.location) return;
      const nextLocation: ChatLocationData = {
        ...existingMsg.location,
        quinnGo,
      };
      const updatedMsg: ChatMessage = {
        ...existingMsg,
        location: nextLocation,
      };
      setThreads((prev) => {
        const thread = prev[targetCode];
        if (!thread) return prev;
        return {
          ...prev,
          [targetCode]: {
            ...thread,
            messages: thread.messages.map((m) => (m.id === messageId ? updatedMsg : m)),
          },
        };
      });
      if (existingMsg.senderCode === profileRef.current?.code) {
        void sendEncryptedLocationUpdate(targetCode, updatedMsg);
      }
    },
    [sendEncryptedLocationUpdate]
  );

  const handleVoteGroupPoll = useCallback(
    (groupId: string, messageId: string, optionId: string) => {
      const currentProfile = profileRef.current;
      if (!currentProfile) return;

      const prevThread = threadsRef.current[groupId];
      const prevMsg = prevThread?.messages.find((m) => m.id === messageId);
      const previousPoll = prevMsg?.poll;

      setThreads((prev) => {
        const existing = prev[groupId];
        if (!existing) return prev;
        return {
          ...prev,
          [groupId]: {
            ...existing,
            messages: existing.messages.map((m) => {
              if (m.id !== messageId || !m.poll || m.poll.closed) return m;
              const targetOpt = m.poll.options.find((opt) => opt.id === optionId);
              if (!targetOpt) return m;
              const alreadyVoted = targetOpt.votes.includes(currentProfile.code);
              const nextOptions = m.poll.options.map((opt) => {
                if (m.poll!.allowMultiple) {
                  if (opt.id !== optionId) return opt;
                  return {
                    ...opt,
                    votes: alreadyVoted
                      ? opt.votes.filter((c) => c !== currentProfile.code)
                      : [...opt.votes, currentProfile.code],
                  };
                }
                const withoutMe = opt.votes.filter((c) => c !== currentProfile.code);
                if (opt.id === optionId && !alreadyVoted) {
                  return { ...opt, votes: [...withoutMe, currentProfile.code] };
                }
                return { ...opt, votes: withoutMe };
              });
              return {
                ...m,
                poll: {
                  ...m.poll,
                  options: nextOptions,
                },
              };
            }),
          },
        };
      });

      void fetch(
        `/api/groups/${encodeURIComponent(groupId)}/polls/${encodeURIComponent(messageId)}/vote`,
        {
          method: 'POST',
          headers: buildGroupHeaders(currentProfile.code),
          body: JSON.stringify({
            callerCode: currentProfile.code,
            optionId,
          }),
        }
      )
        .then(async (res) => {
          const data = (await res.json().catch(() => ({}))) as { poll?: PollData };
          if (res.ok && data.poll) {
            setThreads((prev) => {
              const existing = prev[groupId];
              if (!existing) return prev;
              return {
                ...prev,
                [groupId]: {
                  ...existing,
                  messages: existing.messages.map((m) =>
                    m.id === messageId ? { ...m, poll: data.poll } : m
                  ),
                },
              };
            });
          } else if (!res.ok && previousPoll) {
            setThreads((prev) => {
              const existing = prev[groupId];
              if (!existing) return prev;
              return {
                ...prev,
                [groupId]: {
                  ...existing,
                  messages: existing.messages.map((m) =>
                    m.id === messageId ? { ...m, poll: previousPoll } : m
                  ),
                },
              };
            });
          }
        })
        .catch(() => {
          if (previousPoll) {
            setThreads((prev) => {
              const existing = prev[groupId];
              if (!existing) return prev;
              return {
                ...prev,
                [groupId]: {
                  ...existing,
                  messages: existing.messages.map((m) =>
                    m.id === messageId ? { ...m, poll: previousPoll } : m
                  ),
                },
              };
            });
          }
        });
    },
    [buildGroupHeaders]
  );

  const handleCloseGroupPoll = useCallback(
    (groupId: string, messageId: string, closed: boolean) => {
      const currentProfile = profileRef.current;
      if (!currentProfile) return;

      void fetch(
        `/api/groups/${encodeURIComponent(groupId)}/polls/${encodeURIComponent(messageId)}/close`,
        {
          method: 'POST',
          headers: buildGroupHeaders(currentProfile.code),
          body: JSON.stringify({
            callerCode: currentProfile.code,
            closed,
          }),
        }
      )
        .then(async (res) => {
          const data = (await res.json().catch(() => ({}))) as { poll?: PollData };
          if (res.ok && data.poll) {
            setThreads((prev) => {
              const existing = prev[groupId];
              if (!existing) return prev;
              return {
                ...prev,
                [groupId]: {
                  ...existing,
                  messages: existing.messages.map((m) =>
                    m.id === messageId ? { ...m, poll: data.poll } : m
                  ),
                },
              };
            });
          }
        })
        .catch(() => {
          // Ignore transient network errors
        });
    },
    [buildGroupHeaders]
  );

  const handleToggleReaction = useCallback(
    (targetCode: string, messageId: string, emoji: string) => {
      const currentProfile = profileRef.current;
      if (!currentProfile) return;
      const thread = threadsRef.current[targetCode];
      const targetMsg = thread?.messages.find((m) => m.id === messageId);
      const alreadyReacted = Boolean(
        targetMsg?.reactions?.[emoji]?.includes(currentProfile.code)
      );
      const action = alreadyReacted ? 'remove' : 'add';
      const isGroup = Boolean(thread?.isGroup || isGroupCode(targetCode));

      setThreads((prev) => {
        const existing = prev[targetCode];
        if (!existing) return prev;
        return {
          ...prev,
          [targetCode]: {
            ...existing,
            messages: existing.messages.map((m) =>
              m.id === messageId
                ? {
                    ...m,
                    reactions: applyReaction(
                      m.reactions,
                      emoji,
                      currentProfile.code,
                      action
                    ),
                  }
                : m
            ),
          },
        };
      });

      if (isGroup) {
        transportRef.current?.send({
          type: 'group_reaction',
          groupId: targetCode,
          messageId,
          fromCode: currentProfile.code,
          emoji,
          action,
        });
        return;
      }

      transportRef.current?.send({
        type: 'reaction',
        messageId,
        fromCode: currentProfile.code,
        toCode: targetCode,
        emoji,
        action,
      });
    },
    []
  );

  const handleTogglePinMessage = useCallback((targetCode: string, messageId: string) => {
    const currentProfile = profileRef.current;
    if (!currentProfile) return;
    const thread = threadsRef.current[targetCode];
    const targetMsg = thread?.messages.find((m) => m.id === messageId);
    if (!targetMsg) return;

    const nextPinned = !targetMsg.pinned;
    const pinnedAt = Date.now();
    const isGroup = Boolean(thread?.isGroup || isGroupCode(targetCode));

    setThreads((prev) => {
      const existing = prev[targetCode];
      if (!existing) return prev;
      return {
        ...prev,
        [targetCode]: {
          ...existing,
          messages: existing.messages.map((m) =>
            m.id === messageId
              ? {
                  ...m,
                  pinned: nextPinned,
                  pinnedByCode: nextPinned ? currentProfile.code : undefined,
                  pinnedByName: nextPinned ? currentProfile.name : undefined,
                  pinnedAt: nextPinned ? pinnedAt : undefined,
                }
              : m
          ),
        },
      };
    });

    if (isGroup) {
      transportRef.current?.send({
        type: 'group_pin_message',
        groupId: targetCode,
        messageId,
        fromCode: currentProfile.code,
        fromName: currentProfile.name,
        pinned: nextPinned,
        pinnedAt,
      });
      return;
    }

    transportRef.current?.send({
      type: 'pin_message',
      messageId,
      fromCode: currentProfile.code,
      fromName: currentProfile.name,
      toCode: targetCode,
      pinned: nextPinned,
      pinnedAt,
    });
  }, []);

  const handleEditMessage = useCallback(
    (targetCode: string, messageId: string, newText: string) => {
      const currentProfile = profileRef.current;
      if (!currentProfile) return;
      const cleanedText = newText.trim().slice(0, 4000);
      if (!cleanedText) return;

      const thread = threadsRef.current[targetCode];
      const targetMsg = thread?.messages.find((m) => m.id === messageId);
      if (!targetMsg || targetMsg.senderCode !== currentProfile.code) return;
      if (
        (targetMsg.kind && targetMsg.kind !== 'text') ||
        targetMsg.callRecord ||
        targetMsg.e2eeStatus === 'key_pending' ||
        targetMsg.e2eeStatus === 'decrypt_failed'
      ) {
        return;
      }
      if (cleanedText === targetMsg.text) return;

      const editedAt = Date.now();
      const isGroup = Boolean(thread?.isGroup || isGroupCode(targetCode));
      const updatedMsg: ChatMessage = {
        ...targetMsg,
        text: cleanedText,
        editedAt,
      };

      setThreads((prev) => {
        const existing = prev[targetCode];
        if (!existing) return prev;
        return {
          ...prev,
          [targetCode]: {
            ...existing,
            messages: existing.messages.map((m) =>
              m.id === messageId ? { ...m, text: cleanedText, editedAt } : m
            ),
          },
        };
      });

      const rollbackEdit = (noticeText: string) => {
        setThreads((prev) => {
          const existing = prev[targetCode];
          if (!existing) return prev;
          return {
            ...prev,
            [targetCode]: {
              ...existing,
              messages: existing.messages.map((m) => (m.id === messageId ? targetMsg : m)),
            },
          };
        });
        setScheduleNotice(noticeText);
      };

      void (async () => {
        try {
          const identity = await getOrInitE2EEIdentity(currentProfile.code);
          if (isGroup) {
            const groupThread = threadsRef.current[targetCode];
            const roomKey = await syncGroupE2EEKeys({
              id: targetCode,
              members: groupThread?.members,
              wrappedKeys: groupThread?.wrappedKeys,
              allowCreateKey: true,
            });
            if (!roomKey) {
              rollbackEdit(
                'Group encryption key is unavailable right now — your edit was not saved.'
              );
              return;
            }
            const e2ee = await encryptGroupMessage({
              identity,
              groupId: targetCode,
              roomKey,
              keyVersion: targetMsg.e2ee?.keyVersion ?? 1,
              messageId,
              content: toDecryptedContent(updatedMsg),
            });
            setThreads((prev) => {
              const existing = prev[targetCode];
              if (!existing) return prev;
              return {
                ...prev,
                [targetCode]: {
                  ...existing,
                  messages: existing.messages.map((m) =>
                    m.id === messageId ? { ...m, e2ee, e2eeStatus: 'decrypted' as const } : m
                  ),
                },
              };
            });
            transportRef.current?.send({
              type: 'group_edit_message',
              groupId: targetCode,
              messageId,
              fromCode: currentProfile.code,
              text: '[Encrypted message]',
              e2ee,
              editedAt,
            });
            return;
          }

          const peerPub = await resolvePeerPublicKey(targetCode);
          if (!peerPub) {
            rollbackEdit(
              `Waiting for ${targetCode}'s encryption key — your edit was not saved.`
            );
            return;
          }
          const e2ee = await encryptDirectMessage({
            identity,
            recipientCode: targetCode,
            recipientPublicKey: peerPub,
            messageId,
            content: toDecryptedContent(updatedMsg),
          });
          setThreads((prev) => {
            const existing = prev[targetCode];
            if (!existing) return prev;
            return {
              ...prev,
              [targetCode]: {
                ...existing,
                messages: existing.messages.map((m) =>
                  m.id === messageId ? { ...m, e2ee, e2eeStatus: 'decrypted' as const } : m
                ),
              },
            };
          });
          transportRef.current?.send({
            type: 'edit_message',
            messageId,
            fromCode: currentProfile.code,
            toCode: targetCode,
            text: '[Encrypted message]',
            e2ee,
            editedAt,
          });
        } catch {
          rollbackEdit('Unable to end-to-end encrypt message edit — reverted to original.');
        }
      })();
    },
    [getOrInitE2EEIdentity, resolvePeerPublicKey, syncGroupE2EEKeys]
  );

  const handleRetryMessage = useCallback(
    (targetCode: string, messageId: string) => {
      const currentProfile = profileRef.current;
      if (!currentProfile || !messageId) return;
      const thread = threadsRef.current[targetCode];
      const targetMsg = thread?.messages.find((m) => m.id === messageId);
      if (!targetMsg || targetMsg.senderCode !== currentProfile.code) return;
      if (
        targetMsg.status !== 'offline' &&
        targetMsg.e2eeStatus !== 'key_pending' &&
        targetMsg.e2eeStatus !== 'decrypt_failed'
      ) {
        return;
      }

      const isGroup = Boolean(thread?.isGroup || isGroupCode(targetCode));
      const retryMsg: ChatMessage = {
        ...targetMsg,
        status: 'sending',
        ...(targetMsg.e2eeStatus === 'key_pending' || targetMsg.e2eeStatus === 'decrypt_failed'
          ? { e2eeStatus: 'decrypted' as const }
          : {}),
      };

      setScheduleNotice(null);
      setThreads((prev) => {
        const existing = prev[targetCode];
        if (!existing) return prev;
        return {
          ...prev,
          [targetCode]: {
            ...existing,
            messages: existing.messages.map((m) => (m.id === messageId ? retryMsg : m)),
          },
        };
      });

      if (isGroup) {
        void persistGroupMessage(targetCode, retryMsg);
      } else {
        void sendEncryptedDirectMessage(targetCode, retryMsg);
      }
    },
    [persistGroupMessage, sendEncryptedDirectMessage]
  );

  const handleDeleteMessageForMe = useCallback((targetCode: string, messageId: string) => {
    const currentProfile = profileRef.current;
    if (!currentProfile || !messageId) return;
    deletedForMeRef.current.add(messageId);
    persistStoredDeletedForMeIds(currentProfile.code, deletedForMeRef.current);

    setThreads((prev) => {
      const existing = prev[targetCode];
      if (!existing) return prev;
      const nextMessages = existing.messages.filter((m) => m.id !== messageId);
      if (nextMessages.length === existing.messages.length) return prev;
      return {
        ...prev,
        [targetCode]: {
          ...existing,
          messages: nextMessages,
        },
      };
    });
  }, []);

  const handleDeleteMessageForEveryone = useCallback((targetCode: string, messageId: string) => {
    const currentProfile = profileRef.current;
    if (!currentProfile || !messageId) return;
    const thread = threadsRef.current[targetCode];
    const targetMsg = thread?.messages.find((m) => m.id === messageId);
    if (!targetMsg || targetMsg.senderCode !== currentProfile.code) return;
    const isGroup = Boolean(thread?.isGroup || isGroupCode(targetCode));

    setThreads((prev) => {
      const existing = prev[targetCode];
      if (!existing) return prev;
      return {
        ...prev,
        [targetCode]: {
          ...existing,
          messages: existing.messages.filter((m) => m.id !== messageId),
        },
      };
    });

    if (isGroup) {
      transportRef.current?.send({
        type: 'group_delete_message',
        groupId: targetCode,
        messageId,
        fromCode: currentProfile.code,
      });
      return;
    }

    transportRef.current?.send({
      type: 'delete_message',
      messageId,
      fromCode: currentProfile.code,
      toCode: targetCode,
    });
  }, []);

  const handleToggleMessageCopy = useCallback((targetCode: string, messageId: string) => {
    const currentProfile = profileRef.current;
    if (!currentProfile || !messageId) return;
    const thread = threadsRef.current[targetCode];
    const targetMsg = thread?.messages.find((m) => m.id === messageId);
    if (!targetMsg || targetMsg.senderCode !== currentProfile.code) return;

    const nextAllowCopy = targetMsg.allowCopy === false;
    const isGroup = Boolean(thread?.isGroup || isGroupCode(targetCode));

    setThreads((prev) => {
      const existing = prev[targetCode];
      if (!existing) return prev;
      return {
        ...prev,
        [targetCode]: {
          ...existing,
          messages: existing.messages.map((m) =>
            m.id === messageId ? { ...m, allowCopy: nextAllowCopy ? undefined : false } : m
          ),
        },
      };
    });

    if (isGroup) {
      transportRef.current?.send({
        type: 'group_toggle_message_copy',
        groupId: targetCode,
        messageId,
        fromCode: currentProfile.code,
        allowCopy: nextAllowCopy,
      });
      return;
    }

    transportRef.current?.send({
      type: 'toggle_message_copy',
      messageId,
      fromCode: currentProfile.code,
      toCode: targetCode,
      allowCopy: nextAllowCopy,
    });
  }, []);

  const handleForwardMessage = (targetCodes: string[], sourceMsg: ChatMessage) => {
    if (!profile || targetCodes.length === 0) return;
    const uniqueTargets = Array.from(new Set(targetCodes)).filter((code) => {
      const thread = threadsRef.current[code];
      if (!thread || thread.connectionStatus !== 'accepted') return false;
      if (!thread.isGroup && blockedCodesRef.current.includes(code)) return false;
      return true;
    });

    for (const targetCode of uniqueTargets) {
      if (sourceMsg.kind === 'voice' && sourceMsg.audioDataUrl) {
        handleSendVoiceMessage(
          targetCode,
          sourceMsg.audioDataUrl,
          sourceMsg.audioDurationSec ?? 1,
          { forwarded: true }
        );
      } else if (
        sourceMsg.kind === 'image' &&
        sourceMsg.mediaUrl &&
        sourceMsg.mediaProvider &&
        !sourceMsg.fileEncryption
      ) {
        handleSendMediaMessage(
          targetCode,
          {
            id: sourceMsg.id,
            title: sourceMsg.text || 'Image',
            previewUrl: sourceMsg.mediaUrl,
            url: sourceMsg.mediaUrl,
            provider: sourceMsg.mediaProvider,
          },
          { forwarded: true }
        );
      } else if (
        (sourceMsg.kind === 'image' || sourceMsg.kind === 'video' || sourceMsg.kind === 'file') &&
        sourceMsg.mediaUrl
      ) {
        handleSendAttachmentMessage(
          targetCode,
          {
            kind: sourceMsg.kind,
            url: sourceMsg.mediaUrl,
            fileName: sourceMsg.fileName || sourceMsg.text || 'attachment',
            fileSize: sourceMsg.fileSize ?? 0,
            fileMime: sourceMsg.fileMime || 'application/octet-stream',
            fileEncryption: sourceMsg.fileEncryption,
          },
          sourceMsg.text && sourceMsg.text !== sourceMsg.fileName ? sourceMsg.text : undefined,
          { fontStyle: sourceMsg.fontStyle, forwarded: true }
        );
      } else if (sourceMsg.kind === 'contact' && sourceMsg.sharedCode) {
        handleSendContactMessage(targetCode, sourceMsg.sharedCode, sourceMsg.sharedName, {
          forwarded: true,
        });
      } else if (sourceMsg.kind === 'poll' && sourceMsg.poll) {
        const pollSummary = `Poll: ${sourceMsg.poll.question}\n${sourceMsg.poll.options
          .map((opt, idx) => `${idx + 1}. ${opt.text}`)
          .join('\n')}`;
        handleSendMessage(targetCode, pollSummary, { forwarded: true });
      } else if (sourceMsg.kind === 'location' && sourceMsg.location) {
        handleSendMessage(
          targetCode,
          `Shared location: ${sourceMsg.location.lat.toFixed(5)}, ${sourceMsg.location.lng.toFixed(5)}`,
          { forwarded: true }
        );
      } else if (sourceMsg.callRecord) {
        const dur = formatCallDurationClock(sourceMsg.callRecord.durationSec);
        handleSendMessage(
          targetCode,
          `${sourceMsg.callRecord.callType === 'video' ? 'Video' : 'Voice'} call · ${dur}`,
          { forwarded: true }
        );
      } else if (sourceMsg.text.trim()) {
        handleSendMessage(targetCode, sourceMsg.text, {
          fontStyle: sourceMsg.fontStyle,
          forwarded: true,
        });
      }
    }
  };

  const handleTypingChange = (targetCode: string, isTyping: boolean) => {
    if (!profile) return;
    const isGroup = Boolean(threadsRef.current[targetCode]?.isGroup || isGroupCode(targetCode));
    if (isGroup) {
      transportRef.current?.send({
        type: 'group_typing',
        groupId: targetCode,
        fromCode: profile.code,
        fromName: profile.name,
        isTyping,
      });
      return;
    }
    transportRef.current?.send({
      type: 'typing',
      fromCode: profile.code,
      fromName: profile.name,
      toCode: targetCode,
      isTyping,
    });
  };

  const handleScheduleMessage = useCallback(
    (targetCode: string, text: string, scheduledAt: number) => {
      const currentProfile = profileRef.current;
      const cleanedText = text.trim().slice(0, 4000);
      if (!currentProfile || !isValidFriendCode(targetCode) || !cleanedText) return;
      const id = createMessageId();
      const roundedAt = Math.round(scheduledAt);
      const optimistic: ScheduledMessageRecord = {
        id,
        fromCode: currentProfile.code,
        fromName: currentProfile.name,
        fromAvatar: currentProfile.avatar,
        toCode: targetCode,
        text: cleanedText,
        scheduledAt: roundedAt,
        createdAt: Date.now(),
      };
      setScheduleNotice(null);
      setScheduledMessages((prev) =>
        [...prev, optimistic].sort((a, b) => a.scheduledAt - b.scheduledAt)
      );

      void (async () => {
        try {
          const [identity, peerPub] = await Promise.all([
            getOrInitE2EEIdentity(currentProfile.code),
            resolvePeerPublicKey(targetCode),
          ]);
          if (!peerPub) {
            setScheduledMessages((prev) => prev.filter((item) => item.id !== id));
            setScheduleNotice(
              `Waiting for ${targetCode}'s end-to-end encryption key before scheduling encrypted messages.`
            );
            return;
          }
          const [e2ee, selfE2ee] = await Promise.all([
            encryptDirectMessage({
              identity,
              recipientCode: targetCode,
              recipientPublicKey: peerPub,
              messageId: id,
              content: { kind: 'text', text: cleanedText },
            }),
            encryptForSelf({
              identity,
              messageId: id,
              recipientCode: targetCode,
              content: { kind: 'text', text: cleanedText },
            }),
          ]);
          transportRef.current?.send({
            type: 'schedule_message',
            id,
            toCode: targetCode,
            text: '[Encrypted message]',
            e2ee,
            selfE2ee,
            scheduledAt: roundedAt,
          });
        } catch {
          setScheduledMessages((prev) => prev.filter((item) => item.id !== id));
          setScheduleNotice('Unable to end-to-end encrypt scheduled message.');
        }
      })();
    },
    [getOrInitE2EEIdentity, resolvePeerPublicKey]
  );

  const handleUpdateScheduledMessage = useCallback(
    (id: string, targetCode: string, text: string, scheduledAt: number) => {
      const currentProfile = profileRef.current;
      const cleanedText = text.trim().slice(0, 4000);
      if (!currentProfile || !id || !isValidFriendCode(targetCode) || !cleanedText) return;
      const roundedAt = Math.round(scheduledAt);
      setScheduleNotice(null);
      setScheduledMessages((prev) =>
        prev
          .map((item) =>
            item.id === id ? { ...item, text: cleanedText, scheduledAt: roundedAt } : item
          )
          .sort((a, b) => a.scheduledAt - b.scheduledAt)
      );

      void (async () => {
        try {
          const [identity, peerPub] = await Promise.all([
            getOrInitE2EEIdentity(currentProfile.code),
            resolvePeerPublicKey(targetCode),
          ]);
          if (!peerPub) {
            setScheduleNotice(
              `Waiting for ${targetCode}'s end-to-end encryption key to update this scheduled message.`
            );
            return;
          }
          const [e2ee, selfE2ee] = await Promise.all([
            encryptDirectMessage({
              identity,
              recipientCode: targetCode,
              recipientPublicKey: peerPub,
              messageId: id,
              content: { kind: 'text', text: cleanedText },
            }),
            encryptForSelf({
              identity,
              messageId: id,
              recipientCode: targetCode,
              content: { kind: 'text', text: cleanedText },
            }),
          ]);
          transportRef.current?.send({
            type: 'update_scheduled_message',
            id,
            toCode: targetCode,
            text: '[Encrypted message]',
            e2ee,
            selfE2ee,
            scheduledAt: roundedAt,
          });
        } catch {
          setScheduleNotice('Unable to encrypt updated scheduled message.');
        }
      })();
    },
    [getOrInitE2EEIdentity, resolvePeerPublicKey]
  );

  const handleCancelScheduledMessage = useCallback((id: string) => {
    if (!id) return;
    setScheduleNotice(null);
    setScheduledMessages((prev) => prev.filter((item) => item.id !== id));
    transportRef.current?.send({
      type: 'cancel_scheduled_message',
      id,
    });
  }, []);

  const handleSendScheduledNow = useCallback((id: string) => {
    if (!id) return;
    setScheduleNotice(null);
    transportRef.current?.send({
      type: 'send_scheduled_now',
      id,
    });
  }, []);

  return (
    <>
      {!profile ? (
        <div className="flex min-h-dvh flex-col">
          {!isInternetConnected && isPageVisible && (
            <div
              role="alert"
              aria-live="assertive"
              className="animate-banner-enter sticky top-0 z-50 border-b border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-900 dark:border-red-900/80 dark:bg-red-950/90 dark:text-red-100 sm:px-6"
            >
              <div className="mx-auto flex max-w-5xl items-center justify-center gap-2 text-center font-medium">
                <WifiOff className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                <span>
                  You&apos;re not connected to the internet — reconnect to sign in, message friends, or place calls.
                </span>
              </div>
            </div>
          )}
          <div className="flex min-h-0 flex-1 flex-col">
            <WelcomeScreen
              initialProfile={null}
              isDark={isDark}
              onToggleDark={handleToggleDark}
              quinnSettings={quinnSettings}
              pendingGroupInvite={pendingInvitePreview}
              pendingGroupInviteError={pendingInviteError}
              onDismissGroupInvite={() => {
                setPendingInviteToken(null);
                setPendingInvitePreview(null);
                setPendingInviteError(null);
              }}
              onEnter={handleEnterWorkspace}
            />
          </div>
        </div>
      ) : (
        <>
          <ChatWorkspace
            profile={profile}
            myPublicKey={myPublicKey}
            onRefreshPeerKey={(code) => {
              void resolvePeerPublicKey(code);
            }}
            isDark={isDark}
            compactMode={compactMode}
            isFullscreen={isFullscreen}
            callExpandSignal={callExpandSignal}
            connectionState={connectionState}
            connectionDetail={connectionDetail}
            isInternetConnected={isInternetConnected}
            isPageVisible={isPageVisible}
            threads={threads}
            scheduledMessages={scheduledMessages}
            scheduleNotice={scheduleNotice}
            incomingRequests={incomingRequests}
            activeChatCode={activeChatCode}
            autoMessageConfig={autoMessageConfig}
            defaultAutoMessageText={DEFAULT_AUTO_MESSAGE_TEXT}
            callSession={callSession}
            localStream={localStream}
            remoteStream={remoteStream}
            isMuted={isMuted}
            isCameraOff={isCameraOff}
            callNotice={callNotice}
            audioInputs={audioInputs}
            videoInputs={videoInputs}
            selectedAudioDeviceId={selectedAudioDeviceId}
            selectedVideoDeviceId={selectedVideoDeviceId}
            callReactions={callReactions}
            onDismissCallNotice={dismissNotice}
            onDismissScheduleNotice={() => setScheduleNotice(null)}
            onStartCall={startCall}
            onAcceptCall={acceptIncomingCall}
            onDeclineCall={declineIncomingCall}
            onEndCall={() => endCall(true)}
            onToggleMute={toggleMute}
            onToggleCamera={toggleCamera}
            onSwitchAudioDevice={(id) => void switchAudioDevice(id)}
            onSwitchVideoDevice={(id) => void switchVideoDevice(id)}
            screenShare={screenShare}
            onSendCallReaction={sendCallReaction}
            onToggleFullscreen={() => void toggleFullscreen()}
            onToggleDark={handleToggleDark}
            onToggleCompactMode={handleToggleCompactMode}
            onUpdateAutoMessage={handleUpdateAutoMessage}
            onUpdateProfile={handleUpdateProfile}
            onSelectChat={handleSelectChat}
            onStartChatWithCode={handleStartChatWithCode}
            onRespondToConnection={handleRespondToConnection}
            onSendMessage={handleSendMessage}
            onSendVoiceMessage={handleSendVoiceMessage}
            onSendMediaMessage={handleSendMediaMessage}
            onSendAttachmentMessage={handleSendAttachmentMessage}
            onSendContactMessage={handleSendContactMessage}
            onStartChatLoc={handleStartChatLocMessage}
            onUpdateChatLoc={handleUpdateChatLocMessage}
            onSaveChatLocQuinnGo={handleSaveChatLocQuinnGo}
            onSendPollMessage={handleSendPollMessage}
            onVoteGroupPoll={handleVoteGroupPoll}
            onCloseGroupPoll={handleCloseGroupPoll}
            onScheduleMessage={handleScheduleMessage}
            onUpdateScheduledMessage={handleUpdateScheduledMessage}
            onCancelScheduledMessage={handleCancelScheduledMessage}
            onSendScheduledNow={handleSendScheduledNow}
            onToggleReaction={handleToggleReaction}
            onTogglePinMessage={handleTogglePinMessage}
            onEditMessage={handleEditMessage}
            onRetryMessage={handleRetryMessage}
            onDeleteMessageForMe={handleDeleteMessageForMe}
            onDeleteMessageForEveryone={handleDeleteMessageForEveryone}
            onToggleMessageCopy={handleToggleMessageCopy}
            onForwardMessage={handleForwardMessage}
            onTypingChange={handleTypingChange}
            onCreateGroup={handleCreateGroup}
            onAddGroupMembers={handleAddGroupMembers}
            onUpdateGroupHistoryPolicy={handleUpdateGroupHistoryPolicy}
            onFetchGroupInvite={handleFetchGroupInvite}
            onCreateGroupInvite={handleCreateGroupInvite}
            onRevokeGroupInvite={handleRevokeGroupInvite}
            onJoinGroupByInvite={handleJoinGroupByInvite}
            onOpenGroupInvite={(token) => setPendingInviteToken(token)}
            onLeaveSession={handleLeaveSession}
            onWipeAllChats={handleWipeAllChats}
            accountCode={accountCode}
            authToken={authToken}
            onAccountAuthenticated={(account, token) => {
              setAccountCode(account.accountCode);
              setAuthToken(token);
              persistStoredAuth(account.accountCode, token);
            }}
            onAccountUpdated={handleAccountUpdated}
            onTokenRefreshed={(token) => {
              setAuthToken(token);
              persistStoredAuth(accountCodeRef.current, token);
            }}
            blockedCodes={blockedCodes}
            onBlockNumber={handleBlockNumber}
            onUnblockNumber={handleUnblockNumber}
            quinnSettings={quinnSettings}
            onUpdateQuinnSetting={handleUpdateQuinnSetting}
            onOpenQuinnControls={() => {
              setQuinnInitialTab('controls');
              setIsQuinnOpen(true);
            }}
          />

          <JoinGroupInviteModal
            invite={pendingInvitePreview}
            error={pendingInviteError}
            isAlreadyMember={Boolean(
              pendingInvitePreview && threads[pendingInvitePreview.groupId]
            )}
            currentProfile={profile}
            onDismiss={() => {
              setPendingInviteToken(null);
              setPendingInvitePreview(null);
              setPendingInviteError(null);
            }}
            onJoin={handleJoinGroupByInvite}
            onOpenExisting={(groupId) => {
              setActiveChatCode(groupId);
            }}
          />
        </>
      )}

      <QuinnFloatingButton
        onOpen={() => {
          setQuinnInitialTab('chat');
          setIsQuinnOpen(true);
        }}
      />

      <QuinnAssistant
        isOpen={isQuinnOpen}
        initialTab={quinnInitialTab}
        settings={quinnSettings}
        autoAwayText={autoMessageConfig.text}
        onUpdateSetting={handleUpdateQuinnSetting}
        onClose={() => setIsQuinnOpen(false)}
      />

      {callSession?.status === 'incoming' && (
        <div
          data-testid="incoming-call-border-flash"
          aria-hidden="true"
          className="incoming-call-border-flash pointer-events-none fixed inset-0 z-[90]"
        />
      )}
    </>
  );
}
