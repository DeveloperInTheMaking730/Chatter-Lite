import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Link2,
  LogOut,
  MessageSquarePlus,
  Moon,
  RefreshCw,
  Search,
  Send,
  Settings2,
  Sun,
  Terminal,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  formatTime,
  getDefaultWebSocketUrl,
  isValidFriendCode,
  normalizeFriendCode,
} from '../lib/friendCode';
import type {
  ChatThread,
  ConnectionState,
  IncomingConnectionRequest,
  TransportMode,
  UserProfile,
} from '../types/chat';

interface ChatWorkspaceProps {
  profile: UserProfile;
  mode: TransportMode;
  wsUrl: string;
  isDark: boolean;
  connectionState: ConnectionState;
  connectionDetail?: string;
  threads: Record<string, ChatThread>;
  incomingRequests: IncomingConnectionRequest[];
  activeChatCode: string | null;
  onToggleDark: () => void;
  onSelectChat: (code: string | null) => void;
  onStartChatWithCode: (targetCode: string) => void;
  onRespondToConnection: (fromCode: string, accepted: boolean) => void;
  onSendMessage: (targetCode: string, text: string) => void;
  onTypingChange: (targetCode: string, isTyping: boolean) => void;
  onModeChange: (mode: TransportMode) => void;
  onWsUrlChange: (url: string) => void;
  onOpenServerGuide: () => void;
  onLeaveSession: () => void;
}

export function ChatWorkspace({
  profile,
  mode,
  wsUrl,
  isDark,
  connectionState,
  connectionDetail,
  threads,
  incomingRequests,
  activeChatCode,
  onToggleDark,
  onSelectChat,
  onStartChatWithCode,
  onRespondToConnection,
  onSendMessage,
  onTypingChange,
  onModeChange,
  onWsUrlChange,
  onOpenServerGuide,
  onLeaveSession,
}: ChatWorkspaceProps) {
  const [friendCodeInput, setFriendCodeInput] = useState('');
  const [connectError, setConnectError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [copiedMyCode, setCopiedMyCode] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [showWsPopover, setShowWsPopover] = useState(false);
  const [tempWsUrl, setTempWsUrl] = useState(wsUrl);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const typingStopTimerRef = useRef<number | null>(null);
  const isTypingSentRef = useRef(false);

  const sortedThreads = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return Object.values(threads)
      .filter((t) => {
        if (!query) return true;
        return t.name.toLowerCase().includes(query) || t.code.toLowerCase().includes(query);
      })
      .sort((a, b) => b.lastActivity - a.lastActivity);
  }, [threads, searchQuery]);

  const activeThread = activeChatCode ? threads[activeChatCode] ?? null : null;
  const activeIncomingRequest = incomingRequests[0] ?? null;

  useEffect(() => {
    setTempWsUrl(wsUrl);
  }, [wsUrl]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeThread?.messages.length, activeThread?.isTyping]);

  useEffect(() => {
    isTypingSentRef.current = false;
    if (typingStopTimerRef.current !== null) {
      window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    setDraft('');
  }, [activeChatCode]);

  const handleCopyMyCode = async () => {
    try {
      await navigator.clipboard.writeText(profile.code);
      setCopiedMyCode(true);
      window.setTimeout(() => setCopiedMyCode(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleCopyPreviewUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleConnectSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeFriendCode(friendCodeInput);

    if (!isValidFriendCode(cleaned)) {
      setConnectError('Enter a valid 6-character Friend Code (letters and numbers).');
      return;
    }
    if (cleaned === profile.code) {
      setConnectError('You entered your own Friend Code. Open another tab or ask a friend for theirs.');
      return;
    }

    setConnectError(null);
    setFriendCodeInput('');
    onStartChatWithCode(cleaned);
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

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitCurrentMessage();
    }
  };

  const connectionLabel =
    connectionState === 'connected'
      ? mode === 'demo'
        ? 'Demo Active'
        : 'Connected'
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

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-50 dark:bg-slate-950">
      {/* Top Workspace Header */}
      <header className="relative z-20 flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900 sm:px-6">
        <div className="flex min-w-0 items-center gap-4">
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
              title="Copy your Friend Code"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs font-semibold tracking-wider text-slate-900 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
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

        <div className="flex items-center gap-2 shrink-0">
          {/* Live Connection Status */}
          <div
            className="hidden items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 md:flex whitespace-nowrap shrink-0"
            title={connectionDetail || connectionLabel}
          >
            <span className={`h-2 w-2 rounded-full ${connectionDotClass}`} aria-hidden="true" />
            <span>{connectionLabel}</span>
          </div>

          {/* Real-time Transport Toggle */}
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => onModeChange('websocket')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'websocket'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              WebSocket
            </button>
            <button
              type="button"
              onClick={() => onModeChange('demo')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'demo'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-950 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Demo Mode
            </button>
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

          {mode === 'websocket' && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowWsPopover((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
                title="Configure WebSocket Server URL"
              >
                <Settings2 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                <span className="hidden lg:inline">Endpoint</span>
              </button>

              {showWsPopover && (
                <div className="absolute right-0 top-10 z-30 w-80 rounded-xl border border-slate-200 bg-white p-4 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">WebSocket Server URL</p>
                  <input
                    type="text"
                    value={tempWsUrl}
                    onChange={(e) => setTempWsUrl(e.target.value)}
                    className="mt-2 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <div className="mt-2 flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={() => setTempWsUrl(getDefaultWebSocketUrl())}
                      className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                    >
                      Built-in (/ws)
                    </button>
                    <button
                      type="button"
                      onClick={() => setTempWsUrl('ws://localhost:8080')}
                      className="text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
                    >
                      Standalone :8080
                    </button>
                  </div>
                  <div className="mt-3 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowWsPopover(false)}
                      className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onWsUrlChange(tempWsUrl.trim());
                        setShowWsPopover(false);
                      }}
                      className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                    >
                      Reconnect
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onOpenServerGuide}
            className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 sm:inline-flex whitespace-nowrap shrink-0"
          >
            <Terminal className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            Server Code
          </button>

          <button
            type="button"
            onClick={onLeaveSession}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
            title="Switch name or Friend Code"
          >
            <LogOut className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <span className="hidden md:inline">Switch</span>
          </button>
        </div>
      </header>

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
                onClick={() => onRespondToConnection(activeIncomingRequest.fromCode, true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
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
            activeThread ? 'hidden md:flex' : 'flex'
          } w-full shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 md:w-80`}
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Active Chats</h2>
            <button
              type="button"
              onClick={() => onSelectChat(null)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white whitespace-nowrap shrink-0"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              New Chat
            </button>
          </div>

          {Object.keys(threads).length > 0 && (
            <div className="border-b border-slate-100 px-3 py-2.5 dark:border-slate-800">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter by name or code..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
              </div>
            </div>
          )}

          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {sortedThreads.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center px-6 py-10 text-center">
                <UserPlus className="h-7 w-7 text-slate-300 dark:text-slate-600" />
                <p className="mt-3 text-sm font-medium text-slate-700 dark:text-slate-200">No active chats yet</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  Enter a friend&apos;s 6-character code to send a connection request.
                </p>
              </div>
            ) : (
              sortedThreads.map((thread) => {
                const isSelected = thread.code === activeChatCode;
                const lastMessage = thread.messages[thread.messages.length - 1];
                const displayName = thread.name !== thread.code ? thread.name : `Peer ${thread.code}`;
                const initials = displayName.slice(0, 2).toUpperCase();

                return (
                  <button
                    key={thread.code}
                    type="button"
                    onClick={() => onSelectChat(thread.code)}
                    className={`flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {initials}
                      <span
                        className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white dark:border-slate-900 ${
                          thread.online ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                        }`}
                        title={thread.online ? 'Online' : 'Offline'}
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {displayName}
                        </span>
                        {lastMessage && (
                          <span className="shrink-0 font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                            {formatTime(lastMessage.timestamp)}
                          </span>
                        )}
                      </div>

                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">{thread.code}</span>
                        <span aria-hidden="true">·</span>
                        <span className={thread.online ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}>
                          {thread.online ? 'Online' : 'Offline'}
                        </span>
                      </div>

                      <div className="mt-1 flex items-center justify-between gap-2">
                        <p className="truncate text-xs text-slate-600 dark:text-slate-300">
                          {thread.isTyping ? (
                            <span className="font-medium text-blue-600 dark:text-blue-400">Typing...</span>
                          ) : thread.connectionStatus === 'pending_outgoing' ? (
                            <span className="text-amber-700 dark:text-amber-400">Awaiting acceptance...</span>
                          ) : thread.connectionStatus === 'declined' ? (
                            <span className="text-red-600 dark:text-red-400">Request declined</span>
                          ) : thread.connectionStatus === 'offline' ? (
                            <span className="text-slate-500 dark:text-slate-400">Peer offline</span>
                          ) : lastMessage ? (
                            lastMessage.text
                          ) : (
                            <span className="text-slate-400 dark:text-slate-500">No messages yet</span>
                          )}
                        </p>
                        {thread.unreadCount > 0 && (
                          <span className="shrink-0 font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                            {thread.unreadCount} new
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Main Viewport: Connect Screen or Active Chat */}
        <main className="flex min-w-0 flex-1 flex-col bg-slate-50 dark:bg-slate-950">
          {!activeThread ? (
            <div className="flex flex-1 items-center justify-center overflow-y-auto p-6">
              <div className="w-full max-w-xl space-y-6">
                {/* Own Friend Code Banner */}
                <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Your Friend Code</p>
                      <p className="mt-1 font-mono text-3xl font-bold tracking-[0.22em] text-slate-900 dark:text-slate-100">
                        {profile.code}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopyMyCode}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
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
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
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
                    Share this code with someone else, or open this URL in a second browser tab with a different display name to test connection requests and live typing indicators right away.
                  </p>
                </section>

                {/* Connect to Peer Form */}
                <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">Start a private chat</h2>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    Enter another person&apos;s 6-character Friend Code to send them a connection request.
                  </p>

                  <form onSubmit={handleConnectSubmit} className="mt-5 space-y-4">
                    <div className="flex flex-col gap-3 sm:flex-row">
                      <input
                        type="text"
                        maxLength={6}
                        value={friendCodeInput}
                        onChange={(e) => {
                          setFriendCodeInput(normalizeFriendCode(e.target.value));
                          if (connectError) setConnectError(null);
                        }}
                        placeholder="X9K4M2"
                        aria-label="Friend's 6-character code"
                        className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 font-mono text-lg font-semibold tracking-[0.25em] text-slate-900 placeholder:text-slate-300 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-600"
                      />
                      <button
                        type="submit"
                        className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
                      >
                        Connect
                      </button>
                    </div>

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
              <div className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3.5 dark:border-slate-800 dark:bg-slate-900 sm:px-6">
                <div className="flex min-w-0 items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onSelectChat(null)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 md:hidden"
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
                        activeThread.online ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                    />
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {activeThread.name !== activeThread.code
                          ? activeThread.name
                          : `Peer ${activeThread.code}`}
                      </h2>
                      <span className="font-mono text-xs text-slate-400 dark:text-slate-500">{activeThread.code}</span>
                    </div>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          activeThread.online ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-slate-400 dark:bg-slate-500'
                        }`}
                        aria-hidden="true"
                      />
                      <span
                        className={
                          activeThread.isTyping
                            ? 'font-medium text-blue-600 dark:text-blue-400'
                            : activeThread.online
                            ? 'font-medium text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {activeThread.isTyping
                          ? `${activeThread.name !== activeThread.code ? activeThread.name : activeThread.code} is typing...`
                          : activeThread.online
                          ? 'Online'
                          : 'Offline'}
                      </span>
                    </p>
                  </div>
                </div>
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
                        onClick={() => onStartChatWithCode(activeThread.code)}
                        className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Send Request Again
                      </button>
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
                          {activeThread.online
                            ? 'Your friend is online. Send a message below to start talking.'
                            : 'This user is offline right now. Messages sent while offline will show a delivery notice.'}
                        </p>
                      </div>
                    ) : (
                      <div className="flex flex-col space-y-4">
                        {activeThread.messages.map((msg) => {
                          const isMine = msg.senderCode === profile.code;
                          return (
                            <div
                              key={msg.id}
                              className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                            >
                              <div className="mb-1 flex items-center gap-2 px-1 text-xs text-slate-500 dark:text-slate-400">
                                <span className="font-medium text-slate-700 dark:text-slate-200">
                                  {isMine ? 'You' : msg.senderName}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-[11px] tabular-nums">
                                  {formatTime(msg.timestamp)}
                                </span>
                              </div>
                              <div
                                className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words sm:max-w-[70%] ${
                                  isMine
                                    ? 'rounded-tr-sm bg-blue-600 text-white'
                                    : 'rounded-tl-sm border border-slate-200 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100'
                                }`}
                              >
                                {msg.text}
                              </div>
                              {isMine && msg.status === 'offline' && (
                                <span className="mt-1 px-1 text-[11px] text-amber-700 dark:text-amber-400">
                                  Recipient was offline — not delivered
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Typing Indicator (always visible whether messages exist or not) */}
                    {activeThread.isTyping && (
                      <div className="mt-4 flex items-center gap-2 px-1 text-xs text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900">
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 dark:bg-slate-500 [animation-delay:-0.2s]" />
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 dark:bg-slate-500 [animation-delay:-0.1s]" />
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-slate-400 dark:bg-slate-500" />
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

              {/* Enter-to-Send Composer */}
              <div className="shrink-0 border-t border-slate-200 bg-white px-4 py-3.5 dark:border-slate-800 dark:bg-slate-900 sm:px-6">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitCurrentMessage();
                  }}
                  className="mx-auto flex max-w-3xl items-end gap-3"
                >
                  <textarea
                    rows={1}
                    value={draft}
                    disabled={!canMessageActiveThread}
                    onChange={(e) => handleDraftChange(e.target.value)}
                    onKeyDown={handleComposerKeyDown}
                    placeholder={
                      canMessageActiveThread
                        ? 'Type a message (Enter to send, Shift+Enter for new line)...'
                        : 'Waiting for connection acceptance...'
                    }
                    className="max-h-36 min-h-[44px] flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
                  />
                  <button
                    type="submit"
                    disabled={!canMessageActiveThread || !draft.trim()}
                    className="inline-flex h-[44px] items-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 whitespace-nowrap shrink-0"
                  >
                    <Send className="h-4 w-4" />
                    <span>Send</span>
                  </button>
                </form>
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
