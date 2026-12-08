import { useCallback, useEffect, useRef, useState } from 'react';
import { ChatWorkspace } from './components/ChatWorkspace';
import { QuinnAssistant } from './components/QuinnAssistant';
import { QuinnLoader } from './components/QuinnLoader';
import { WelcomeScreen } from './components/WelcomeScreen';
import { useCallManager } from './hooks/useCallManager';
import { sanitizeAvatarValue } from './lib/avatars';
import { createMessageId, getDefaultWebSocketUrl, isValidFriendCode } from './lib/friendCode';
import { WebSocketTransport, type ChatTransport } from './lib/transport';
import type {
  AuthenticatedAccount,
  AutoMessageConfig,
  ChatMessage,
  ChatThread,
  ConnectionState,
  IncomingConnectionRequest,
  MediaItem,
  PerformanceMode,
  ScheduledMessageRecord,
  ServerOutboundEvent,
  UploadedAttachment,
  UserProfile,
} from './types/chat';

const SESSION_PROFILE_KEY = 'chatterlite_session_profile_v1';
const SESSION_AUTH_KEY = 'chatterlite_session_auth_v1';
const SESSION_AUTO_MESSAGE_KEY = 'chatterlite_auto_message_v1';
const SESSION_THREADS_PREFIX = 'chatterlite_threads_v1:';
const SESSION_ACTIVE_CHAT_PREFIX = 'chatterlite_active_chat_v1:';
const SESSION_SCHEDULED_PREFIX = 'chatterlite_scheduled_v1:';
const THEME_STORAGE_KEY = 'chatterlite_theme_v1';
const PERF_MODE_STORAGE_KEY = 'chatterlite_perf_mode_v1';
const COMPACT_MODE_STORAGE_KEY = 'chatterlite_compact_mode_v1';
const MAX_MESSAGES_PER_THREAD = 150;
const DEFAULT_AUTO_MESSAGE_TEXT =
  "I'm currently away and will reply as soon as I'm back.";

function appendCappedMessage(messages: ChatMessage[], nextMessage: ChatMessage): ChatMessage[] {
  const combined = [...messages, nextMessage];
  return combined.length > MAX_MESSAGES_PER_THREAD
    ? combined.slice(combined.length - MAX_MESSAGES_PER_THREAD)
    : combined;
}

function readStoredProfile(): UserProfile | null {
  try {
    const raw = sessionStorage.getItem(SESSION_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserProfile;
    if (parsed?.name && parsed?.code && isValidFriendCode(parsed.code)) {
      return {
        name: String(parsed.name).trim().slice(0, 40),
        code: parsed.code,
        avatar: sanitizeAvatarValue(parsed.avatar),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function readStoredAuth(
  hasProfile: boolean
): { accountCode: string | null; authToken: string | null } {
  if (!hasProfile) return { accountCode: null, authToken: null };
  try {
    const raw = sessionStorage.getItem(SESSION_AUTH_KEY);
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
    return { accountCode, authToken };
  } catch {
    return { accountCode: null, authToken: null };
  }
}

function persistStoredAuth(accountCode: string | null, authToken: string | null): void {
  try {
    if (accountCode && authToken) {
      sessionStorage.setItem(SESSION_AUTH_KEY, JSON.stringify({ accountCode, authToken }));
    } else {
      sessionStorage.removeItem(SESSION_AUTH_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function readStoredThreads(profileCode: string | null): Record<string, ChatThread> {
  if (!profileCode || !isValidFriendCode(profileCode)) return {};
  try {
    const raw = sessionStorage.getItem(`${SESSION_THREADS_PREFIX}${profileCode}`);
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
  const key = `${SESSION_THREADS_PREFIX}${profileCode}`;
  try {
    sessionStorage.setItem(key, JSON.stringify(threads));
  } catch {
    // Strip large audio data URLs on quota overflow so text/contacts still persist
    try {
      const compact: Record<string, ChatThread> = {};
      for (const [code, thread] of Object.entries(threads)) {
        compact[code] = {
          ...thread,
          messages: thread.messages.slice(-50).map((m) =>
            m.audioDataUrl ? { ...m, audioDataUrl: undefined } : m
          ),
        };
      }
      sessionStorage.setItem(key, JSON.stringify(compact));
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
    if (raw && isValidFriendCode(raw) && storedThreads[raw]) {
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

function readInitialPerfMode(): PerformanceMode {
  try {
    const saved = localStorage.getItem(PERF_MODE_STORAGE_KEY);
    if (saved === 'feather' || saved === 'standard') return saved;
    const prefersReduced =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const lowCoreCount =
      typeof navigator.hardwareConcurrency === 'number' &&
      navigator.hardwareConcurrency <= 4;
    return prefersReduced || lowCoreCount ? 'feather' : 'standard';
  } catch {
    return 'standard';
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
    const storedProfile = readStoredProfile();
    const storedAuth = readStoredAuth(Boolean(storedProfile));
    const storedThreads = readStoredThreads(storedProfile?.code ?? null);
    const storedActiveChat = readStoredActiveChat(storedProfile?.code ?? null, storedThreads);
    const storedScheduled = readStoredScheduled(storedProfile?.code ?? null);
    return { storedProfile, storedAuth, storedThreads, storedActiveChat, storedScheduled };
  });

  const [profile, setProfile] = useState<UserProfile | null>(initialBootData.storedProfile);
  const [isDark, setIsDark] = useState<boolean>(readInitialDarkMode);
  const [perfMode, setPerfMode] = useState<PerformanceMode>(readInitialPerfMode);
  const [compactMode, setCompactMode] = useState<boolean>(readInitialCompactMode);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );
  const [callExpandSignal, setCallExpandSignal] = useState(0);
  const [isQuinnOpen, setIsQuinnOpen] = useState(false);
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

  const transportRef = useRef<ChatTransport | null>(null);
  const authTokenRef = useRef<string | null>(null);
  const profileRef = useRef<UserProfile | null>(profile);
  const activeChatCodeRef = useRef<string | null>(activeChatCode);
  const threadsRef = useRef<Record<string, ChatThread>>(threads);
  const incomingRequestsRef = useRef<IncomingConnectionRequest[]>(incomingRequests);
  const typingClearTimersRef = useRef<Record<string, number>>({});
  const autoMessageConfigRef = useRef<AutoMessageConfig>(autoMessageConfig);
  const autoRepliedPeersRef = useRef<Set<string>>(new Set());
  const sentReadReceiptIdsRef = useRef<Set<string>>(new Set());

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
    handleCallEvent,
    handlePeerStatusChange,
  } = useCallManager({ profile, transportRef, perfMode });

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
    document.documentElement.classList.toggle('feather-mode', perfMode === 'feather');
    try {
      localStorage.setItem(PERF_MODE_STORAGE_KEY, perfMode);
    } catch {
      // Ignore storage errors
    }
  }, [perfMode]);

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
    const handleVisibilityChange = () => {
      setIsPageVisible(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    profileRef.current = profile;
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
          if (syncedName !== current.name || syncedAvatar !== current.avatar) {
            const nextProfile: UserProfile = {
              ...current,
              name: syncedName,
              avatar: syncedAvatar,
            };
            profileRef.current = nextProfile;
            setProfile(nextProfile);
            try {
              sessionStorage.setItem(SESSION_PROFILE_KEY, JSON.stringify(nextProfile));
            } catch {
              // Ignore storage errors
            }
            transportRef.current?.updateProfile(nextProfile);
          }
        }

        if (account.autoMessageConfig) {
          const syncedAuto: AutoMessageConfig = {
            enabled: Boolean(account.autoMessageConfig.enabled),
            text:
              account.autoMessageConfig.text?.trim().slice(0, 280) ||
              DEFAULT_AUTO_MESSAGE_TEXT,
          };
          autoMessageConfigRef.current = syncedAuto;
          setAutoMessageConfig(syncedAuto);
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

  const handleToggleDark = useCallback(() => {
    setIsDark((prev) => !prev);
  }, []);

  const handleSetPerfMode = useCallback((nextMode: PerformanceMode) => {
    setPerfMode(nextMode);
  }, []);

  const handleToggleCompactMode = useCallback(() => {
    setCompactMode((prev) => !prev);
  }, []);

  const handleUpdateAutoMessage = useCallback((nextConfig: AutoMessageConfig) => {
    const normalized: AutoMessageConfig = {
      enabled: nextConfig.enabled,
      text: nextConfig.text.slice(0, 280),
    };
    const prev = autoMessageConfigRef.current;
    if (prev.enabled !== normalized.enabled || prev.text.trim() !== normalized.text.trim()) {
      autoRepliedPeersRef.current.clear();
    }
    autoMessageConfigRef.current = normalized;
    setAutoMessageConfig(normalized);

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
      if (autoMessageConfigRef.current.enabled) {
        transportRef.current?.send({ type: 'set_presence', presence: 'away' });
      }
      Object.keys(threadsRef.current).forEach((code) => {
        transportRef.current?.send({ type: 'lookup', targetCode: code });
      });
      return;
    }

    if (event.type === 'register_error') {
      setConnectionState('error');
      setConnectionDetail(event.message);
      return;
    }

    if (event.type === 'peer_status') {
      const nextPresence = event.presence ?? (event.online ? 'online' : 'offline');
      const incomingAvatar =
        'avatar' in event ? sanitizeAvatarValue(event.avatar) : undefined;
      handlePeerStatusChangeRef.current(event.code, event.online);
      setThreads((prev) => {
        const existing = prev[event.code];
        if (!existing) return prev;
        return {
          ...prev,
          [event.code]: {
            ...existing,
            name: event.name || existing.name,
            avatar: 'avatar' in event ? incomingAvatar : existing.avatar,
            online: event.online,
            presence: nextPresence,
            isTyping: event.online ? existing.isTyping : false,
          },
        };
      });
      return;
    }

    if (event.type === 'connect_request') {
      const currentProfile = profileRef.current;
      const existingThread = threadsRef.current[event.fromCode];
      const hasAvatarField = 'fromAvatar' in event;
      const incomingAvatar = hasAvatarField ? sanitizeAvatarValue(event.fromAvatar) : undefined;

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
      if (event.accepted) {
        setIncomingRequests((prev) => prev.filter((req) => req.fromCode !== event.fromCode));
      }
      const hasAvatarField = 'fromAvatar' in event;
      const incomingAvatar = hasAvatarField ? sanitizeAvatarValue(event.fromAvatar) : undefined;
      setThreads((prev) => {
        const existing = prev[event.fromCode] ?? {
          code: event.fromCode,
          name: event.fromName || event.fromCode,
          avatar: incomingAvatar,
          online: true,
          presence: 'online' as const,
          isTyping: false,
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
      const hasAvatarField = 'fromAvatar' in event;
      const incomingAvatar = hasAvatarField ? sanitizeAvatarValue(event.fromAvatar) : undefined;
      const alreadyProcessed = Boolean(
        threadsRef.current[peerCode]?.messages.some((m) => m.id === event.id)
      );

      setIncomingRequests((prev) => prev.filter((req) => req.fromCode !== peerCode));

      if (typingClearTimersRef.current[peerCode]) {
        window.clearTimeout(typingClearTimersRef.current[peerCode]);
        delete typingClearTimersRef.current[peerCode];
      }

      setThreads((prev) => {
        const existing = prev[peerCode] ?? {
          code: peerCode,
          name: event.fromName || peerCode,
          avatar: incomingAvatar,
          online: true,
          presence: 'online' as const,
          isTyping: false,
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
        return {
          ...prev,
          [peerCode]: {
            ...existing,
            name: event.fromName || existing.name,
            avatar: hasAvatarField ? incomingAvatar : existing.avatar,
            online: true,
            presence: existing.presence === 'away' ? 'away' : 'online',
            isTyping: false,
            connectionStatus: 'accepted',
            lastActivity: Math.max(existing.lastActivity, event.timestamp),
            unreadCount: isViewing ? 0 : existing.unreadCount + 1,
            messages: appendCappedMessage(existing.messages, {
              id: event.id,
              chatCode: peerCode,
              senderCode: peerCode,
              senderName: event.fromName || peerCode,
              kind: event.kind ?? 'text',
              text: event.text,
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
            }),
          },
        };
      });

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
        const autoId = createMessageId();
        const autoTimestamp = Math.max(Date.now(), event.timestamp + 1);

        setThreads((prev) => {
          const target = prev[peerCode];
          if (!target) return prev;
          return {
            ...prev,
            [peerCode]: {
              ...target,
              lastActivity: Math.max(target.lastActivity, autoTimestamp),
              messages: appendCappedMessage(target.messages, {
                id: autoId,
                chatCode: peerCode,
                senderCode: currentProfile.code,
                senderName: currentProfile.name,
                kind: 'text',
                text: autoText,
                timestamp: autoTimestamp,
                status: 'sending',
                isAutoMessage: true,
              }),
            },
          };
        });

        transportRef.current?.send({
          type: 'message',
          id: autoId,
          fromCode: currentProfile.code,
          fromName: currentProfile.name,
          toCode: peerCode,
          kind: 'text',
          text: autoText,
          timestamp: autoTimestamp,
          isAutoMessage: true,
        });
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

    if (event.type === 'typing') {
      const peerCode = event.fromCode;
      if (typingClearTimersRef.current[peerCode]) {
        window.clearTimeout(typingClearTimersRef.current[peerCode]);
      }

      if (event.isTyping) {
        typingClearTimersRef.current[peerCode] = window.setTimeout(() => {
          setThreads((prev) => {
            const target = prev[peerCode];
            if (!target) return prev;
            return {
              ...prev,
              [peerCode]: { ...target, isTyping: false },
            };
          });
        }, 4000);
      }

      setThreads((prev) => {
        const existing = prev[peerCode] ?? {
          code: peerCode,
          name: event.fromName || peerCode,
          avatar: undefined,
          online: true,
          presence: 'online' as const,
          isTyping: false,
          connectionStatus: 'accepted' as const,
          unreadCount: 0,
          lastActivity: Date.now(),
          messages: [],
        };

        return {
          ...prev,
          [peerCode]: {
            ...existing,
            name: event.fromName || existing.name,
            online: true,
            presence: existing.presence === 'away' ? 'away' : 'online',
            isTyping: event.isTyping,
          },
        };
      });
      return;
    }

    if (event.type === 'scheduled_sync') {
      const pendingList = Array.isArray(event.pending)
        ? [...event.pending].sort((a, b) => a.scheduledAt - b.scheduledAt)
        : [];
      setScheduledMessages(pendingList);

      const dispatchedList = Array.isArray(event.dispatched) ? event.dispatched : [];
      if (dispatchedList.length > 0) {
        const currentProfile = profileRef.current;
        setThreads((prev) => {
          let next = prev;
          for (const item of dispatchedList) {
            const targetCode = item.toCode;
            const existing = next[targetCode] ?? {
              code: targetCode,
              name: targetCode,
              avatar: undefined,
              online: false,
              presence: 'offline' as const,
              isTyping: false,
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
      return;
    }

    if (event.type === 'scheduled_saved') {
      const saved = event.scheduled;
      setScheduledMessages((prev) => {
        const filtered = prev.filter((item) => item.id !== saved.id);
        return [...filtered, saved].sort((a, b) => a.scheduledAt - b.scheduledAt);
      });
      return;
    }

    if (event.type === 'scheduled_cancelled') {
      setScheduledMessages((prev) => prev.filter((item) => item.id !== event.id));
      return;
    }

    if (event.type === 'scheduled_dispatched') {
      const { scheduled, delivered, sentAt } = event;
      const currentProfile = profileRef.current;
      autoRepliedPeersRef.current.delete(scheduled.toCode);
      setScheduledMessages((prev) => prev.filter((item) => item.id !== scheduled.id));

      setThreads((prev) => {
        const targetCode = scheduled.toCode;
        const existing = prev[targetCode] ?? {
          code: targetCode,
          name: targetCode,
          avatar: undefined,
          online: delivered,
          presence: delivered ? ('online' as const) : ('offline' as const),
          isTyping: false,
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
              text: scheduled.text,
              timestamp: sentAt,
              status: delivered ? 'sent' : 'offline',
            }),
          },
        };
      });
      return;
    }

    if (event.type === 'scheduled_error') {
      if (event.id) {
        setScheduledMessages((prev) => prev.filter((item) => item.id !== event.id));
      }
      setScheduleNotice(event.message);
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
      void handleCallEventRef.current(event);
    }
  }, []);

  // Connect WebSocket transport when active Friend Code session changes
  const activeProfileCode = profile?.code ?? null;
  useEffect(() => {
    const initialProfile = profileRef.current;
    if (!activeProfileCode || !initialProfile) {
      transportRef.current?.disconnect();
      transportRef.current = null;
      return;
    }

    const transport: ChatTransport = new WebSocketTransport(
      getDefaultWebSocketUrl(),
      initialProfile,
      {
        onStateChange: (state: ConnectionState, detail?: string) => {
          setConnectionState(state);
          setConnectionDetail(detail);
        },
        onEvent: handleServerEvent,
      }
    );

    transportRef.current = transport;
    transport.connect();

    Object.keys(threadsRef.current).forEach((code) => {
      transport.send({ type: 'lookup', targetCode: code });
    });

    return () => {
      transport.disconnect();
      transportRef.current = null;
    };
  }, [activeProfileCode, handleServerEvent]);

  // Send read receipts once the recipient opens and views a specific chat thread
  useEffect(() => {
    if (!profile || !activeChatCode || connectionState !== 'connected' || !isPageVisible) {
      return;
    }
    const thread = threads[activeChatCode];
    if (!thread || thread.connectionStatus !== 'accepted') return;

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

  const handleEnterWorkspace = (
    nextProfile: UserProfile,
    authSession?: { account: AuthenticatedAccount; token: string }
  ) => {
    const restoredThreads = readStoredThreads(nextProfile.code);
    const restoredActive = readStoredActiveChat(nextProfile.code, restoredThreads);
    const restoredScheduled = readStoredScheduled(nextProfile.code);
    threadsRef.current = restoredThreads;
    activeChatCodeRef.current = restoredActive;
    setThreads(restoredThreads);
    setActiveChatCode(restoredActive);
    setScheduledMessages(restoredScheduled);
    setScheduleNotice(null);
    setIncomingRequests([]);
    setProfile(nextProfile);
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
        };
        autoMessageConfigRef.current = restoredAuto;
        setAutoMessageConfig(restoredAuto);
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
    try {
      sessionStorage.setItem(SESSION_PROFILE_KEY, JSON.stringify(nextProfile));
    } catch {
      // Ignore storage errors
    }
  };

  const handleLeaveSession = () => {
    const leavingCode = profileRef.current?.code;
    endCall(true);
    clearAllTypingTimers();
    transportRef.current?.disconnect();
    transportRef.current = null;
    autoRepliedPeersRef.current.clear();
    sentReadReceiptIdsRef.current.clear();
    const resetAuto: AutoMessageConfig = {
      enabled: false,
      text: autoMessageConfigRef.current.text || DEFAULT_AUTO_MESSAGE_TEXT,
    };
    autoMessageConfigRef.current = resetAuto;
    setAutoMessageConfig(resetAuto);
    setAccountCode(null);
    setAuthToken(null);
    persistStoredAuth(null, null);
    setProfile(null);
    setThreads({});
    setScheduledMessages([]);
    setScheduleNotice(null);
    setIncomingRequests([]);
    setActiveChatCode(null);
    try {
      sessionStorage.removeItem(SESSION_PROFILE_KEY);
      if (leavingCode) {
        sessionStorage.removeItem(`${SESSION_THREADS_PREFIX}${leavingCode}`);
        sessionStorage.removeItem(`${SESSION_ACTIVE_CHAT_PREFIX}${leavingCode}`);
        sessionStorage.removeItem(`${SESSION_SCHEDULED_PREFIX}${leavingCode}`);
      }
      sessionStorage.setItem(SESSION_AUTO_MESSAGE_KEY, JSON.stringify(resetAuto));
    } catch {
      // Ignore storage errors
    }
  };

  const handleUpdateProfile = useCallback((updates: { name: string; avatar?: string }) => {
    const current = profileRef.current;
    if (!current) return;
    const cleanedName = updates.name.trim().slice(0, 40) || current.name;
    const cleanedAvatar = sanitizeAvatarValue(updates.avatar);
    const nextProfile: UserProfile = {
      ...current,
      name: cleanedName,
      avatar: cleanedAvatar,
    };
    profileRef.current = nextProfile;
    setProfile(nextProfile);

    try {
      sessionStorage.setItem(SESSION_PROFILE_KEY, JSON.stringify(nextProfile));
    } catch {
      // Ignore storage errors
    }

    transportRef.current?.updateProfile(nextProfile);

    if (authTokenRef.current) {
      void fetch('/api/auth/account', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authTokenRef.current}`,
        },
        body: JSON.stringify({
          name: cleanedName,
          avatar: cleanedAvatar ?? null,
        }),
      }).catch(() => {
        // Ignore transient sync errors
      });
    }
  }, []);

  const handleSelectChat = useCallback((code: string | null) => {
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

    transportRef.current?.send({ type: 'lookup', targetCode: code });
  }, []);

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
            online: true,
            presence: existing?.presence === 'away' ? 'away' : 'online',
            isTyping: false,
            connectionStatus: 'accepted',
            unreadCount: 0,
            lastActivity: Date.now(),
            messages: existing?.messages ?? [],
          },
        };
      });
      setActiveChatCode(fromCode);
      transportRef.current?.send({ type: 'lookup', targetCode: fromCode });
    }
  }, []);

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
          online: existing?.online ?? false,
          presence: existing?.presence ?? 'offline',
          isTyping: false,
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
        toCode: targetCode,
        timestamp: Date.now(),
      });
    },
    [handleRespondToConnection]
  );

  const handleSendMessage = (targetCode: string, text: string) => {
    if (!profile) return;
    autoRepliedPeersRef.current.delete(targetCode);
    const id = createMessageId();
    const timestamp = Date.now();

    setThreads((prev) => {
      const existing = prev[targetCode] ?? {
        code: targetCode,
        name: targetCode,
        online: false,
        presence: 'offline' as const,
        isTyping: false,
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
          messages: appendCappedMessage(existing.messages, {
            id,
            chatCode: targetCode,
            senderCode: profile.code,
            senderName: profile.name,
            kind: 'text',
            text,
            timestamp,
            status: 'sending',
          }),
        },
      };
    });

    transportRef.current?.send({
      type: 'message',
      id,
      fromCode: profile.code,
      fromName: profile.name,
      toCode: targetCode,
      kind: 'text',
      text,
      timestamp,
    });
  };

  const handleSendVoiceMessage = (
    targetCode: string,
    audioDataUrl: string,
    durationSec: number
  ) => {
    if (!profile) return;
    autoRepliedPeersRef.current.delete(targetCode);
    const id = createMessageId();
    const timestamp = Date.now();
    const mins = Math.floor(durationSec / 60);
    const secs = Math.max(1, durationSec) % 60;
    const summaryText = `Voice message (${mins}:${secs.toString().padStart(2, '0')})`;

    setThreads((prev) => {
      const existing = prev[targetCode] ?? {
        code: targetCode,
        name: targetCode,
        online: false,
        presence: 'offline' as const,
        isTyping: false,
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
          messages: appendCappedMessage(existing.messages, {
            id,
            chatCode: targetCode,
            senderCode: profile.code,
            senderName: profile.name,
            kind: 'voice',
            text: summaryText,
            audioDataUrl,
            audioDurationSec: Math.max(1, durationSec),
            timestamp,
            status: 'sending',
          }),
        },
      };
    });

    transportRef.current?.send({
      type: 'message',
      id,
      fromCode: profile.code,
      fromName: profile.name,
      toCode: targetCode,
      kind: 'voice',
      text: summaryText,
      audioDataUrl,
      audioDurationSec: Math.max(1, durationSec),
      timestamp,
    });
  };

  const handleSendMediaMessage = (targetCode: string, item: MediaItem) => {
    if (!profile) return;
    let isSafeUrl = false;
    try {
      const parsed = new URL(item.url);
      isSafeUrl = parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      isSafeUrl = false;
    }
    if (!isSafeUrl) return;

    autoRepliedPeersRef.current.delete(targetCode);
    const id = createMessageId();
    const timestamp = Date.now();
    const label =
      item.title.trim() || (item.provider === 'imgflip' ? 'Meme' : 'GIF');

    setThreads((prev) => {
      const existing = prev[targetCode] ?? {
        code: targetCode,
        name: targetCode,
        online: false,
        presence: 'offline' as const,
        isTyping: false,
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
          messages: appendCappedMessage(existing.messages, {
            id,
            chatCode: targetCode,
            senderCode: profile.code,
            senderName: profile.name,
            kind: 'image',
            text: label,
            mediaUrl: item.url,
            mediaProvider: item.provider,
            timestamp,
            status: 'sending',
          }),
        },
      };
    });

    transportRef.current?.send({
      type: 'message',
      id,
      fromCode: profile.code,
      fromName: profile.name,
      toCode: targetCode,
      kind: 'image',
      text: label,
      mediaUrl: item.url,
      mediaProvider: item.provider,
      timestamp,
    });
  };

  const handleSendAttachmentMessage = (
    targetCode: string,
    attachment: UploadedAttachment,
    caption?: string
  ) => {
    if (!profile) return;
    if (!attachment.url.startsWith('/api/uploads/')) return;

    autoRepliedPeersRef.current.delete(targetCode);
    const id = createMessageId();
    const timestamp = Date.now();
    const label = caption?.trim() || attachment.fileName;

    setThreads((prev) => {
      const existing = prev[targetCode] ?? {
        code: targetCode,
        name: targetCode,
        online: false,
        presence: 'offline' as const,
        isTyping: false,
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
          messages: appendCappedMessage(existing.messages, {
            id,
            chatCode: targetCode,
            senderCode: profile.code,
            senderName: profile.name,
            kind: attachment.kind,
            text: label,
            mediaUrl: attachment.url,
            fileName: attachment.fileName,
            fileSize: attachment.fileSize,
            fileMime: attachment.fileMime,
            timestamp,
            status: 'sending',
          }),
        },
      };
    });

    transportRef.current?.send({
      type: 'message',
      id,
      fromCode: profile.code,
      fromName: profile.name,
      toCode: targetCode,
      kind: attachment.kind,
      text: label,
      mediaUrl: attachment.url,
      fileName: attachment.fileName,
      fileSize: attachment.fileSize,
      fileMime: attachment.fileMime,
      timestamp,
    });
  };

  const handleSendContactMessage = (
    targetCode: string,
    sharedCode: string,
    sharedName?: string
  ) => {
    if (!profile || !isValidFriendCode(sharedCode)) return;
    autoRepliedPeersRef.current.delete(targetCode);
    const id = createMessageId();
    const timestamp = Date.now();
    const cleanName = sharedName?.trim().slice(0, 40) || undefined;
    const summaryText = cleanName
      ? `Shared contact: ${cleanName} (${sharedCode})`
      : `Shared Friend Code: ${sharedCode}`;

    setThreads((prev) => {
      const existing = prev[targetCode] ?? {
        code: targetCode,
        name: targetCode,
        online: false,
        presence: 'offline' as const,
        isTyping: false,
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
          messages: appendCappedMessage(existing.messages, {
            id,
            chatCode: targetCode,
            senderCode: profile.code,
            senderName: profile.name,
            kind: 'contact',
            text: summaryText,
            sharedCode,
            sharedName: cleanName,
            timestamp,
            status: 'sending',
          }),
        },
      };
    });

    transportRef.current?.send({
      type: 'message',
      id,
      fromCode: profile.code,
      fromName: profile.name,
      toCode: targetCode,
      kind: 'contact',
      text: summaryText,
      sharedCode,
      sharedName: cleanName,
      timestamp,
    });
  };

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

  const handleTypingChange = (targetCode: string, isTyping: boolean) => {
    if (!profile) return;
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
      const optimistic: ScheduledMessageRecord = {
        id,
        fromCode: currentProfile.code,
        fromName: currentProfile.name,
        fromAvatar: currentProfile.avatar,
        toCode: targetCode,
        text: cleanedText,
        scheduledAt: Math.round(scheduledAt),
        createdAt: Date.now(),
      };
      setScheduleNotice(null);
      setScheduledMessages((prev) =>
        [...prev, optimistic].sort((a, b) => a.scheduledAt - b.scheduledAt)
      );
      transportRef.current?.send({
        type: 'schedule_message',
        id,
        toCode: targetCode,
        text: cleanedText,
        scheduledAt: optimistic.scheduledAt,
      });
    },
    []
  );

  const handleUpdateScheduledMessage = useCallback(
    (id: string, targetCode: string, text: string, scheduledAt: number) => {
      const cleanedText = text.trim().slice(0, 4000);
      if (!id || !isValidFriendCode(targetCode) || !cleanedText) return;
      const roundedAt = Math.round(scheduledAt);
      setScheduleNotice(null);
      setScheduledMessages((prev) =>
        prev
          .map((item) =>
            item.id === id ? { ...item, text: cleanedText, scheduledAt: roundedAt } : item
          )
          .sort((a, b) => a.scheduledAt - b.scheduledAt)
      );
      transportRef.current?.send({
        type: 'update_scheduled_message',
        id,
        toCode: targetCode,
        text: cleanedText,
        scheduledAt: roundedAt,
      });
    },
    []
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
        <WelcomeScreen
          initialProfile={null}
          isDark={isDark}
          perfMode={perfMode}
          onToggleDark={handleToggleDark}
          onChangePerfMode={handleSetPerfMode}
          onEnter={handleEnterWorkspace}
        />
      ) : (
        <ChatWorkspace
          profile={profile}
          isDark={isDark}
          perfMode={perfMode}
          compactMode={compactMode}
          isFullscreen={isFullscreen}
          callExpandSignal={callExpandSignal}
          connectionState={connectionState}
          connectionDetail={connectionDetail}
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
          onSendCallReaction={sendCallReaction}
          onToggleFullscreen={() => void toggleFullscreen()}
          onToggleDark={handleToggleDark}
          onChangePerfMode={handleSetPerfMode}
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
          onScheduleMessage={handleScheduleMessage}
          onUpdateScheduledMessage={handleUpdateScheduledMessage}
          onCancelScheduledMessage={handleCancelScheduledMessage}
          onSendScheduledNow={handleSendScheduledNow}
          onToggleReaction={handleToggleReaction}
          onTogglePinMessage={handleTogglePinMessage}
          onTypingChange={handleTypingChange}
          onLeaveSession={handleLeaveSession}
          accountCode={accountCode}
          authToken={authToken}
          onAccountAuthenticated={(account, token) => {
            setAccountCode(account.accountCode);
            setAuthToken(token);
            persistStoredAuth(account.accountCode, token);
          }}
          onTokenRefreshed={(token) => {
            setAuthToken(token);
            persistStoredAuth(accountCode, token);
          }}
        />
      )}

            <button
        type="button"
        onClick={() => setIsQuinnOpen(true)}
        aria-label="Open Quinn AI Assistant"
        className="fixed right-5 bottom-20 z-40 flex items-center gap-2.5 rounded-full border border-slate-200/80 bg-white/95 py-1.5 pr-4 pl-2 text-sm font-semibold text-slate-800 shadow-lg backdrop-blur-md transition hover:-translate-y-0.5 hover:border-blue-400 hover:shadow-xl dark:border-slate-700/80 dark:bg-slate-900/95 dark:text-slate-100 dark:hover:border-sky-500"
      >
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-950">
          <QuinnLoader thinkingIntensity={22} size={30} label="Quinn AI" />
        </span>
        <span>Ask Quinn</span>
      </button>

      <QuinnAssistant isOpen={isQuinnOpen} onClose={() => setIsQuinnOpen(false)} />
    </>
  );
}
