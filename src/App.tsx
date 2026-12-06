import { useCallback, useEffect, useRef, useState } from 'react';
import { ChatWorkspace } from './components/ChatWorkspace';
import { ServerGuideModal } from './components/ServerGuideModal';
import { WelcomeScreen } from './components/WelcomeScreen';
import { useCallManager } from './hooks/useCallManager';
import { createMessageId, getDefaultWebSocketUrl } from './lib/friendCode';
import {
  BroadcastDemoTransport,
  WebSocketTransport,
  type ChatTransport,
} from './lib/transport';
import type {
  AutoMessageConfig,
  ChatThread,
  ConnectionState,
  IncomingConnectionRequest,
  ServerOutboundEvent,
  TransportMode,
  UserProfile,
} from './types/chat';

const SESSION_PROFILE_KEY = 'chatterlite_session_profile_v1';
const SESSION_MODE_KEY = 'chatterlite_session_mode_v1';
const SESSION_WS_URL_KEY = 'chatterlite_session_ws_url_v1';
const SESSION_AUTO_MESSAGE_KEY = 'chatterlite_auto_message_v1';
const THEME_STORAGE_KEY = 'chatterlite_theme_v1';
export const DEFAULT_AUTO_MESSAGE_TEXT =
  "I'm currently away and will reply as soon as I'm back.";

function readStoredProfile(): UserProfile | null {
  try {
    const raw = sessionStorage.getItem(SESSION_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserProfile;
    if (parsed?.name && parsed?.code) return parsed;
    return null;
  } catch {
    return null;
  }
}

function readStoredMode(): TransportMode {
  try {
    const raw = sessionStorage.getItem(SESSION_MODE_KEY);
    return raw === 'demo' ? 'demo' : 'websocket';
  } catch {
    return 'websocket';
  }
}

function readStoredWsUrl(): string {
  try {
    return sessionStorage.getItem(SESSION_WS_URL_KEY) || getDefaultWebSocketUrl();
  } catch {
    return getDefaultWebSocketUrl();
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
  const [profile, setProfile] = useState<UserProfile | null>(readStoredProfile);
  const [mode, setMode] = useState<TransportMode>(readStoredMode);
  const [wsUrl, setWsUrl] = useState<string>(readStoredWsUrl);
  const [isDark, setIsDark] = useState<boolean>(readInitialDarkMode);
  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [connectionDetail, setConnectionDetail] = useState<string | undefined>();
  const [threads, setThreads] = useState<Record<string, ChatThread>>({});
  const [incomingRequests, setIncomingRequests] = useState<IncomingConnectionRequest[]>([]);
  const [activeChatCode, setActiveChatCode] = useState<string | null>(null);
  const [isServerGuideOpen, setIsServerGuideOpen] = useState(false);
  const [autoMessageConfig, setAutoMessageConfig] =
    useState<AutoMessageConfig>(readStoredAutoMessage);

  const transportRef = useRef<ChatTransport | null>(null);
  const profileRef = useRef<UserProfile | null>(profile);
  const activeChatCodeRef = useRef<string | null>(null);
  const threadsRef = useRef<Record<string, ChatThread>>({});
  const typingClearTimersRef = useRef<Record<string, number>>({});
  const autoMessageConfigRef = useRef<AutoMessageConfig>(autoMessageConfig);
  const autoRepliedPeersRef = useRef<Set<string>>(new Set());

  const {
    callSession,
    localStream,
    remoteStream,
    isMuted,
    isCameraOff,
    callNotice,
    dismissNotice,
    startCall,
    acceptIncomingCall,
    declineIncomingCall,
    endCall,
    toggleMute,
    toggleCamera,
    handleCallEvent,
  } = useCallManager({ profile, transportRef });

  const handleCallEventRef = useRef(handleCallEvent);
  useEffect(() => {
    handleCallEventRef.current = handleCallEvent;
  }, [handleCallEvent]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [isDark]);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    activeChatCodeRef.current = activeChatCode;
  }, [activeChatCode]);

  useEffect(() => {
    threadsRef.current = threads;
  }, [threads]);

  useEffect(() => {
    autoMessageConfigRef.current = autoMessageConfig;
  }, [autoMessageConfig]);

  const handleToggleDark = useCallback(() => {
    setIsDark((prev) => !prev);
  }, []);

  const handleModeChange = useCallback((nextMode: TransportMode) => {
    setMode(nextMode);
    try {
      sessionStorage.setItem(SESSION_MODE_KEY, nextMode);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleWsUrlChange = useCallback((nextUrl: string) => {
    const cleaned = nextUrl.trim() || getDefaultWebSocketUrl();
    setWsUrl(cleaned);
    try {
      sessionStorage.setItem(SESSION_WS_URL_KEY, cleaned);
    } catch {
      // Ignore storage errors
    }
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
  }, []);

  const handleServerEvent = useCallback((event: ServerOutboundEvent) => {
    if (event.type === 'registered') {
      if (autoMessageConfigRef.current.enabled) {
        transportRef.current?.send({ type: 'set_presence', presence: 'away' });
      }
      return;
    }

    if (event.type === 'register_error') {
      setConnectionState('error');
      setConnectionDetail(event.message);
      return;
    }

    if (event.type === 'peer_status') {
      const nextPresence = event.presence ?? (event.online ? 'online' : 'offline');
      setThreads((prev) => {
        const existing = prev[event.code];
        if (!existing) return prev;
        return {
          ...prev,
          [event.code]: {
            ...existing,
            name: event.name || existing.name,
            online: event.online,
            presence: nextPresence,
            isTyping: event.online ? existing.isTyping : false,
          },
        };
      });
      return;
    }

    if (event.type === 'connect_request') {
      setIncomingRequests((prev) => {
        const filtered = prev.filter((req) => req.fromCode !== event.fromCode);
        return [
          ...filtered,
          {
            fromCode: event.fromCode,
            fromName: event.fromName || event.fromCode,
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
      setThreads((prev) => {
        const existing = prev[event.fromCode] ?? {
          code: event.fromCode,
          name: event.fromName || event.fromCode,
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
      const alreadyProcessed = Boolean(
        threadsRef.current[peerCode]?.messages.some((m) => m.id === event.id)
      );

      if (typingClearTimersRef.current[peerCode]) {
        window.clearTimeout(typingClearTimersRef.current[peerCode]);
        delete typingClearTimersRef.current[peerCode];
      }

      setThreads((prev) => {
        const existing = prev[peerCode] ?? {
          code: peerCode,
          name: event.fromName || peerCode,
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

        const isViewing = activeChatCodeRef.current === peerCode;
        return {
          ...prev,
          [peerCode]: {
            ...existing,
            name: event.fromName || existing.name,
            online: true,
            presence: existing.presence === 'away' ? 'away' : 'online',
            isTyping: false,
            connectionStatus: 'accepted',
            lastActivity: Math.max(existing.lastActivity, event.timestamp),
            unreadCount: isViewing ? 0 : existing.unreadCount + 1,
            messages: [
              ...existing.messages,
              {
                id: event.id,
                chatCode: peerCode,
                senderCode: peerCode,
                senderName: event.fromName || peerCode,
                kind: event.kind ?? 'text',
                text: event.text,
                audioDataUrl: event.audioDataUrl,
                audioDurationSec: event.audioDurationSec,
                timestamp: event.timestamp,
                isAutoMessage: event.isAutoMessage,
              },
            ],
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
              messages: [
                ...target.messages,
                {
                  id: autoId,
                  chatCode: peerCode,
                  senderCode: currentProfile.code,
                  senderName: currentProfile.name,
                  kind: 'text',
                  text: autoText,
                  timestamp: autoTimestamp,
                  status: 'sending',
                  isAutoMessage: true,
                },
              ],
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
            messages: thread.messages.map((m) =>
              m.id === event.id ? { ...m, status: event.delivered ? 'sent' : 'offline' } : m
            ),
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
          online: true,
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
            isTyping: event.isTyping,
          },
        };
      });
      return;
    }

    if (
      event.type === 'call_invite' ||
      event.type === 'call_ack' ||
      event.type === 'call_response' ||
      event.type === 'call_end' ||
      event.type === 'call_signal'
    ) {
      void handleCallEventRef.current(event);
    }
  }, []);

  // Connect active transport whenever profile, mode, or wsUrl changes
  useEffect(() => {
    if (!profile) {
      transportRef.current?.disconnect();
      transportRef.current = null;
      return;
    }

    const callbacks = {
      onStateChange: (state: ConnectionState, detail?: string) => {
        setConnectionState(state);
        setConnectionDetail(detail);
      },
      onEvent: handleServerEvent,
    };

    const transport: ChatTransport =
      mode === 'demo'
        ? new BroadcastDemoTransport(profile, callbacks)
        : new WebSocketTransport(wsUrl, profile, callbacks);

    transportRef.current = transport;
    transport.connect();

    Object.keys(threadsRef.current).forEach((code) => {
      transport.send({ type: 'lookup', targetCode: code });
    });

    return () => {
      transport.disconnect();
      transportRef.current = null;
    };
  }, [profile, mode, wsUrl, handleServerEvent]);

  const handleEnterWorkspace = (nextProfile: UserProfile) => {
    setProfile(nextProfile);
    try {
      sessionStorage.setItem(SESSION_PROFILE_KEY, JSON.stringify(nextProfile));
    } catch {
      // Ignore storage errors
    }
  };

  const handleLeaveSession = () => {
    endCall(true);
    transportRef.current?.disconnect();
    transportRef.current = null;
    autoRepliedPeersRef.current.clear();
    const resetAuto: AutoMessageConfig = {
      enabled: false,
      text: autoMessageConfigRef.current.text || DEFAULT_AUTO_MESSAGE_TEXT,
    };
    autoMessageConfigRef.current = resetAuto;
    setAutoMessageConfig(resetAuto);
    setProfile(null);
    setThreads({});
    setIncomingRequests([]);
    setActiveChatCode(null);
    try {
      sessionStorage.removeItem(SESSION_PROFILE_KEY);
      sessionStorage.setItem(SESSION_AUTO_MESSAGE_KEY, JSON.stringify(resetAuto));
    } catch {
      // Ignore storage errors
    }
  };

  const handleSelectChat = (code: string | null) => {
    setActiveChatCode(code);
    if (!code) return;

    setThreads((prev) => {
      const existing = prev[code];
      if (!existing) return prev;
      return {
        ...prev,
        [code]: { ...existing, unreadCount: 0 },
      };
    });

    transportRef.current?.send({ type: 'lookup', targetCode: code });
  };

  const handleStartChatWithCode = (targetCode: string) => {
    if (!profile) return;
    const existing = threadsRef.current[targetCode];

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
        name: existing?.name || targetCode,
        online: existing?.online ?? false,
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
      fromCode: profile.code,
      fromName: profile.name,
      toCode: targetCode,
      timestamp: Date.now(),
    });
  };

  const handleRespondToConnection = (fromCode: string, accepted: boolean) => {
    if (!profile) return;

    const req = incomingRequests.find((r) => r.fromCode === fromCode);
    setIncomingRequests((prev) => prev.filter((r) => r.fromCode !== fromCode));

    transportRef.current?.send({
      type: 'connect_response',
      fromCode: profile.code,
      fromName: profile.name,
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
            online: true,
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
  };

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
          messages: [
            ...existing.messages,
            {
              id,
              chatCode: targetCode,
              senderCode: profile.code,
              senderName: profile.name,
              kind: 'text',
              text,
              timestamp,
              status: 'sending',
            },
          ],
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
          messages: [
            ...existing.messages,
            {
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
            },
          ],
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

  const handleToggleReaction = (
    targetCode: string,
    messageId: string,
    emoji: string
  ) => {
    if (!profile) return;
    const thread = threadsRef.current[targetCode];
    const targetMsg = thread?.messages.find((m) => m.id === messageId);
    const alreadyReacted = Boolean(
      targetMsg?.reactions?.[emoji]?.includes(profile.code)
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
                  reactions: applyReaction(m.reactions, emoji, profile.code, action),
                }
              : m
          ),
        },
      };
    });

    transportRef.current?.send({
      type: 'reaction',
      messageId,
      fromCode: profile.code,
      toCode: targetCode,
      emoji,
      action,
    });
  };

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

  return (
    <>
      {!profile ? (
        <WelcomeScreen
          initialProfile={null}
          isDark={isDark}
          onToggleDark={handleToggleDark}
          onEnter={handleEnterWorkspace}
        />
      ) : (
        <ChatWorkspace
          profile={profile}
          mode={mode}
          wsUrl={wsUrl}
          isDark={isDark}
          connectionState={connectionState}
          connectionDetail={connectionDetail}
          threads={threads}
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
          onDismissCallNotice={dismissNotice}
          onStartCall={startCall}
          onAcceptCall={acceptIncomingCall}
          onDeclineCall={declineIncomingCall}
          onEndCall={() => endCall(true)}
          onToggleMute={toggleMute}
          onToggleCamera={toggleCamera}
          onToggleDark={handleToggleDark}
          onUpdateAutoMessage={handleUpdateAutoMessage}
          onSelectChat={handleSelectChat}
          onStartChatWithCode={handleStartChatWithCode}
          onRespondToConnection={handleRespondToConnection}
          onSendMessage={handleSendMessage}
          onSendVoiceMessage={handleSendVoiceMessage}
          onToggleReaction={handleToggleReaction}
          onTypingChange={handleTypingChange}
          onModeChange={handleModeChange}
          onWsUrlChange={handleWsUrlChange}
          onOpenServerGuide={() => setIsServerGuideOpen(true)}
          onLeaveSession={handleLeaveSession}
        />
      )}

      <ServerGuideModal
        isOpen={isServerGuideOpen}
        onClose={() => setIsServerGuideOpen(false)}
        currentWsUrl={wsUrl}
        onApplyLocalServerUrl={(url) => {
          handleModeChange('websocket');
          handleWsUrlChange(url);
        }}
      />
    </>
  );
}
