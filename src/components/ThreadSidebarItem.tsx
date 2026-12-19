import { memo } from 'react';
import { Ban, Lock, Pin, PinOff, Users } from 'lucide-react';
import { CATEGORY_COLOR_META, type ChatCategory } from '../lib/chatCategories';
import { renderTextWithAnimatedEmojis } from '../lib/emojiAnim';
import { formatTime } from '../lib/friendCode';
import type { ChatThread, PresenceStatus } from '../types/chat';
import { MoodBubble } from './MoodBubble';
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
  isPinned?: boolean;
  isBlocked?: boolean;
  scheduledCount?: number;
  category?: ChatCategory;
  myCode?: string;
  onSelect: (code: string) => void;
  onTogglePin?: (code: string) => void;
}

export const ThreadSidebarItem = memo(function ThreadSidebarItem({
  thread,
  isSelected,
  isPinned = false,
  isBlocked = false,
  scheduledCount = 0,
  category,
  myCode,
  onSelect,
  onTogglePin,
}: ThreadSidebarItemProps) {
  const isGroup = Boolean(thread.isGroup);
  const lastMessage = thread.messages[thread.messages.length - 1];
  const displayName = isGroup
    ? thread.name
    : thread.name !== thread.code
    ? thread.name
    : `Peer ${thread.code}`;
  const presence = isBlocked ? 'offline' : getThreadPresence(thread);

  const rawPreview = lastMessage
    ? lastMessage.e2eeStatus === 'key_pending'
      ? 'Encrypted message...'
      : lastMessage.e2eeStatus === 'decrypt_failed'
      ? 'Unable to decrypt message'
      : lastMessage.kind === 'location'
      ? lastMessage.location?.active
        ? 'ChatLoc · Live location'
        : 'ChatLoc · Location snapshot'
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
    <div
      className={`chat-item-vis group/thread relative flex w-full items-stretch transition-colors duration-150 ${
        isSelected
          ? 'bg-blue-50/75 dark:bg-blue-950/45'
          : isPinned
          ? 'bg-amber-50/35 hover:bg-amber-50/60 dark:bg-amber-950/15 dark:hover:bg-slate-800/70'
          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
      }`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-blue-600 transition-transform duration-150 dark:bg-blue-400 ${
          isSelected ? 'scale-y-100 opacity-100' : 'scale-y-0 opacity-0'
        }`}
      />
      <button
        type="button"
        data-thread-item
        data-no-press-scale="true"
        onClick={() => onSelect(thread.code)}
        className={`ui-press-subtle relative flex min-w-0 flex-1 items-start gap-3 py-3.5 pl-4 ${
          onTogglePin ? 'pr-1.5' : 'pr-4'
        } text-left transition-transform duration-150`}
      >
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
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1">
              {isPinned && (
                <Pin
                  className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400"
                  aria-hidden="true"
                />
              )}
              <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                {displayName}
              </span>
              {!isGroup && !isBlocked && thread.mood && (
                <MoodBubble mood={thread.mood} size="xs" className="shrink-0 max-w-[110px]" />
              )}
            </div>
            {lastMessage && (
              <span className="shrink-0 font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums">
                {formatTime(lastMessage.timestamp)}
              </span>
            )}
          </div>

        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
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
              {category && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className={`inline-flex items-center gap-1 font-medium ${CATEGORY_COLOR_META[category.color].textClass}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${CATEGORY_COLOR_META[category.color].dotClass}`} />
                    <span className="truncate max-w-[90px]">{category.name}</span>
                  </span>
                </>
              )}
            </>
          ) : (
            <>
              <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">{thread.code}</span>
              <span aria-hidden="true">·</span>
              {isBlocked ? (
                <span className="inline-flex items-center gap-1 font-medium text-red-600 dark:text-red-400">
                  <Ban className="h-3 w-3" aria-hidden="true" />
                  <span>Blocked</span>
                </span>
              ) : (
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
              )}
              {Boolean(thread.peerPublicKey) && !isBlocked && (
                <Lock className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              )}
              {category && !isBlocked && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className={`inline-flex items-center gap-1 font-medium ${CATEGORY_COLOR_META[category.color].textClass}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${CATEGORY_COLOR_META[category.color].dotClass}`} />
                    <span className="truncate max-w-[90px]">{category.name}</span>
                  </span>
                </>
              )}
              {scheduledCount > 0 && !isBlocked && (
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
            {isBlocked ? (
              <span className="text-red-600/80 dark:text-red-400/80">Blocked number</span>
            ) : thread.isTyping ? (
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
              renderTextWithAnimatedEmojis(lastMessagePreview, 'chat', 'side')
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

      {onTogglePin && (
        <div className="flex shrink-0 items-start pr-2.5 pt-2.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTogglePin(thread.code);
            }}
            aria-pressed={isPinned}
            aria-label={isPinned ? `Unpin ${displayName}` : `Pin ${displayName} to top`}
            title={isPinned ? 'Unpin chat from top' : 'Pin chat to top'}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg transition-[opacity,background-color,color] duration-150 ${
              isPinned
                ? 'bg-amber-100/90 text-amber-700 hover:bg-amber-200/80 dark:bg-amber-950/70 dark:text-amber-300 dark:hover:bg-amber-900/70'
                : 'text-slate-400 opacity-65 hover:bg-slate-200/70 hover:text-slate-700 hover:opacity-100 focus-visible:opacity-100 sm:opacity-0 sm:group-hover/thread:opacity-100 sm:group-focus-within/thread:opacity-100 dark:text-slate-500 dark:hover:bg-slate-700/80 dark:hover:text-slate-200'
            }`}
          >
            {isPinned ? (
              <PinOff className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Pin className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      )}
    </div>
  );
});
