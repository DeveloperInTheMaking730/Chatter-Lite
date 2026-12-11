import { memo } from 'react';
import { Lock, Users } from 'lucide-react';
import { formatTime } from '../lib/friendCode';
import type { ChatThread, PresenceStatus } from '../types/chat';
import { UserAvatar } from './UserAvatar';

function getThreadPresence(thread: ChatThread): PresenceStatus {
  if (thread.presence) return thread.presence;
  return thread.online ? 'online' : 'offline';
}

function formatSidebarTypingLabel(thread: ChatThread, fallbackName: string): string {
  const names = Object.values(thread.typingPeers ?? {})
    .map((name) => name.trim())
    .filter(Boolean);
  if (!thread.isGroup) {
    if (names.length > 0) return `${names[0]} is typing...`;
    return `${fallbackName} is typing...`;
  }
  if (names.length === 0) return 'Someone is typing...';
  if (names.length === 1) return `${names[0]} is typing...`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing...`;
  return `${names[0]}, ${names[1]} +${names.length - 2} typing...`;
}

interface ThreadSidebarItemProps {
  thread: ChatThread;
  isSelected: boolean;
  scheduledCount?: number;
  myCode?: string;
  onSelect: (code: string) => void;
}

export const ThreadSidebarItem = memo(function ThreadSidebarItem({
  thread,
  isSelected,
  scheduledCount = 0,
  myCode,
  onSelect,
}: ThreadSidebarItemProps) {
  const isGroup = Boolean(thread.isGroup);
  const lastMessage = thread.messages[thread.messages.length - 1];
  const displayName = isGroup
    ? thread.name
    : thread.name !== thread.code
    ? thread.name
    : `Peer ${thread.code}`;
  const presence = getThreadPresence(thread);

  const rawPreview = lastMessage
    ? lastMessage.e2eeStatus === 'key_pending'
      ? 'Encrypted message...'
      : lastMessage.e2eeStatus === 'decrypt_failed'
      ? 'Unable to decrypt message'
      : lastMessage.kind === 'poll' && lastMessage.poll
      ? `Poll · ${lastMessage.poll.question}`
      : lastMessage.kind === 'video'
      ? `Video · ${lastMessage.fileName || lastMessage.text}`
      : lastMessage.kind === 'file'
      ? `File · ${lastMessage.fileName || lastMessage.text}`
      : lastMessage.kind === 'image' && lastMessage.fileName
      ? `Image · ${lastMessage.fileName}`
      : lastMessage.text
    : null;

  const lastMessagePreview =
    isGroup && lastMessage && rawPreview
      ? `${
          myCode && lastMessage.senderCode === myCode ? 'You' : lastMessage.senderName
        }: ${rawPreview}`
      : rawPreview;

  const memberCount = thread.members?.length ?? 1;

  return (
    <button
      type="button"
      data-thread-item
      data-no-press-scale="true"
      onClick={() => onSelect(thread.code)}
      className={`chat-item-vis ui-press-subtle relative flex w-full items-start gap-3 px-4 py-3.5 text-left transition-[background-color,transform] duration-150 ${
        isSelected
          ? 'bg-blue-50/75 dark:bg-blue-950/45'
          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
      }`}
    >
      <span
        aria-hidden="true"
        className={`absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-blue-600 transition-transform duration-150 dark:bg-blue-400 ${
          isSelected ? 'scale-y-100 opacity-100' : 'scale-y-0 opacity-0'
        }`}
      />
      {isGroup ? (
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-100 text-blue-700 dark:bg-blue-950/80 dark:text-blue-300">
          <Users className="h-5 w-5" aria-hidden="true" />
        </div>
      ) : (
        <UserAvatar
          name={displayName}
          avatar={thread.avatar}
          size="md"
          presence={presence}
        />
      )}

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
          {isGroup ? (
            <>
              <span className="font-medium text-blue-600 dark:text-blue-400">Group</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {memberCount} {memberCount === 1 ? 'member' : 'members'}
              </span>
              {Boolean(thread.wrappedKeys && Object.keys(thread.wrappedKeys).length > 0) && (
                <Lock className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              )}
            </>
          ) : (
            <>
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
              {Boolean(thread.peerPublicKey) && (
                <Lock className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              )}
              {scheduledCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-blue-600 dark:text-blue-400 tabular-nums">
                    {scheduledCount} scheduled
                  </span>
                </>
              )}
            </>
          )}
        </div>

        <div className="mt-1 flex items-center justify-between gap-2">
          <p className="truncate text-xs text-slate-600 dark:text-slate-300">
            {thread.isTyping ? (
              <span className="font-medium text-blue-600 dark:text-blue-400">
                {formatSidebarTypingLabel(thread, displayName)}
              </span>
            ) : thread.connectionStatus === 'pending_outgoing' ? (
              <span className="text-amber-700 dark:text-amber-400">Awaiting acceptance...</span>
            ) : thread.connectionStatus === 'declined' ? (
              <span className="text-red-600 dark:text-red-400">Request declined</span>
            ) : thread.connectionStatus === 'offline' ? (
              <span className="text-slate-500 dark:text-slate-400">Peer offline</span>
            ) : lastMessagePreview ? (
              lastMessagePreview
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
