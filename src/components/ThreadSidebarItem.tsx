import { memo } from 'react';
import { formatTime } from '../lib/friendCode';
import type { ChatThread, PresenceStatus } from '../types/chat';

function getThreadPresence(thread: ChatThread): PresenceStatus {
  if (thread.presence) return thread.presence;
  return thread.online ? 'online' : 'offline';
}

interface ThreadSidebarItemProps {
  thread: ChatThread;
  isSelected: boolean;
  onSelect: (code: string) => void;
}

export const ThreadSidebarItem = memo(function ThreadSidebarItem({
  thread,
  isSelected,
  onSelect,
}: ThreadSidebarItemProps) {
  const lastMessage = thread.messages[thread.messages.length - 1];
  const displayName = thread.name !== thread.code ? thread.name : `Peer ${thread.code}`;
  const initials = displayName.slice(0, 2).toUpperCase();
  const presence = getThreadPresence(thread);

  return (
    <button
      type="button"
      onClick={() => onSelect(thread.code)}
      className={`chat-item-vis flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors ${
        isSelected
          ? 'bg-blue-50/70 dark:bg-blue-950/40'
          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
      }`}
    >
      <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
        {initials}
        <span
          className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white dark:border-slate-900 ${
            presence === 'online'
              ? 'bg-emerald-600 dark:bg-emerald-500'
              : presence === 'away'
              ? 'bg-amber-500'
              : 'bg-slate-300 dark:bg-slate-600'
          }`}
          title={
            presence === 'online'
              ? 'Online'
              : presence === 'away'
              ? 'Away'
              : 'Offline'
          }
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
          <span
            className={
              presence === 'online'
                ? 'text-emerald-700 dark:text-emerald-400'
                : presence === 'away'
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-slate-400 dark:text-slate-500'
            }
          >
            {presence === 'online'
              ? 'Online'
              : presence === 'away'
              ? 'Away'
              : 'Offline'}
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
});
