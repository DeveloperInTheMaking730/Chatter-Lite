import type { ChatMessage, ChatThread, UserProfile } from '../types/chat';

export type ChatExportFormat = 'json' | 'txt';

function sanitizeFilenamePart(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.slice(0, 36) || 'chat';
}

function formatClockTime(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return 'Unknown time';
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
}

function formatDurationSeconds(totalSeconds?: number): string {
  if (typeof totalSeconds !== 'number' || !Number.isFinite(totalSeconds) || totalSeconds < 0) {
    return '0:00';
  }
  const rounded = Math.round(totalSeconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatFileSize(bytes?: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) {
    return '';
  }
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatMessageSummaryForText(msg: ChatMessage): string {
  const lines: string[] = [];
  const header = `[${formatClockTime(msg.timestamp)}] ${msg.senderName} (${msg.senderCode})${
    msg.isAutoMessage ? ' [Auto-reply]' : ''
  }${msg.pinned ? ' [Pinned]' : ''}:`;
  lines.push(header);

  if (msg.replyTo) {
    const replySnippet = msg.replyTo.text.replace(/\s+/g, ' ').trim().slice(0, 140);
    lines.push(`  > Replying to ${msg.replyTo.senderName}: ${replySnippet}`);
  }

  const kind = msg.kind ?? 'text';
  if (msg.callRecord) {
    const callLabel = msg.callRecord.callType === 'video' ? 'Video call' : 'Voice call';
    const dirLabel = msg.callRecord.direction === 'outgoing' ? 'Outgoing' : 'Incoming';
    const duration = formatDurationSeconds(msg.callRecord.durationSec);
    lines.push(`  [${dirLabel} ${callLabel} · ${duration}]`);
  } else if (kind === 'voice') {
    lines.push(`  [Voice message · ${formatDurationSeconds(msg.audioDurationSec)}]`);
  } else if (kind === 'image') {
    const label = msg.mediaProvider ? `Media (${msg.mediaProvider})` : 'Image';
    lines.push(msg.mediaUrl ? `  [${label}: ${msg.mediaUrl}]` : `  [${label}]`);
  } else if (kind === 'video') {
    lines.push(msg.fileName ? `  [Video: ${msg.fileName}]` : '  [Video]');
  } else if (kind === 'file') {
    const size = formatFileSize(msg.fileSize);
    lines.push(
      `  [File: ${msg.fileName || 'Attachment'}${size ? ` (${size})` : ''}]`
    );
  } else if (kind === 'contact') {
    lines.push(
      `  [Shared Contact: ${msg.sharedName || 'User'} (${msg.sharedCode || ''})]`
    );
  } else if (kind === 'poll' && msg.poll) {
    lines.push(`  [Poll: ${msg.poll.question}${msg.poll.closed ? ' (Closed)' : ''}]`);
    msg.poll.options.forEach((opt) => {
      lines.push(`    - ${opt.text} (${opt.votes.length} votes)`);
    });
  } else if (kind === 'location' && msg.location) {
    const coords = `${msg.location.lat.toFixed(5)}, ${msg.location.lng.toFixed(5)}`;
    lines.push(
      `  [ChatLoc: ${coords} · ${msg.location.active ? 'Live' : 'Ended'} · ${msg.location.trail.length} pts]`
    );
    if (msg.location.quinnGo?.summary) {
      lines.push(`  [QuinnGo: ${msg.location.quinnGo.summary}]`);
    }
  }

  if (msg.text && msg.text.trim().length > 0) {
    lines.push(`  ${msg.text}`);
  }

  if (msg.reactions && Object.keys(msg.reactions).length > 0) {
    const reactionSummary = Object.entries(msg.reactions)
      .filter(([, users]) => users.length > 0)
      .map(([emoji, users]) => `${emoji} ${users.length}`)
      .join('  ');
    if (reactionSummary) {
      lines.push(`  Reactions: ${reactionSummary}`);
    }
  }

  return lines.join('\n');
}

export function buildChatExportPayload(
  thread: ChatThread,
  selfProfile: UserProfile,
  format: ChatExportFormat
): { content: string; mimeType: string; filename: string } {
  const exportedAt = new Date().toISOString();
  const dateStamp = exportedAt.slice(0, 10);
  const displayChatName = thread.isGroup
    ? thread.name
    : thread.name !== thread.code
    ? thread.name
    : `Peer ${thread.code}`;
  const baseName = `chatter-lite-${sanitizeFilenamePart(displayChatName)}-${sanitizeFilenamePart(
    thread.code
  )}-${dateStamp}`;

  if (format === 'json') {
    const payload = {
      app: 'Chatter Lite',
      exportedAt,
      conversationType: thread.isGroup ? 'group' : 'direct',
      chatId: thread.code,
      chatName: displayChatName,
      self: {
        name: selfProfile.name,
        code: selfProfile.code,
      },
      ...(thread.isGroup && thread.members
        ? {
            members: thread.members.map((m) => ({
              name: m.name,
              code: m.code,
              role: m.role ?? 'member',
              joinedAt: new Date(m.joinedAt).toISOString(),
            })),
          }
        : {}),
      messageCount: thread.messages.length,
      messages: thread.messages.map((m) => ({
        id: m.id,
        timestamp: m.timestamp,
        isoTime: new Date(m.timestamp).toISOString(),
        senderName: m.senderName,
        senderCode: m.senderCode,
        kind: m.kind ?? 'text',
        text: m.text,
        ...(m.replyTo ? { replyTo: m.replyTo } : {}),
        ...(typeof m.audioDurationSec === 'number'
          ? { audioDurationSec: m.audioDurationSec }
          : {}),
        ...(m.mediaUrl ? { mediaUrl: m.mediaUrl } : {}),
        ...(m.mediaProvider ? { mediaProvider: m.mediaProvider } : {}),
        ...(m.fileName ? { fileName: m.fileName } : {}),
        ...(typeof m.fileSize === 'number' ? { fileSize: m.fileSize } : {}),
        ...(m.fileMime ? { fileMime: m.fileMime } : {}),
        ...(m.sharedName || m.sharedCode
          ? { sharedContact: { name: m.sharedName ?? '', code: m.sharedCode ?? '' } }
          : {}),
        ...(m.poll ? { poll: m.poll } : {}),
        ...(m.callRecord ? { callRecord: m.callRecord } : {}),
        ...(m.location ? { location: m.location } : {}),
        ...(m.reactions && Object.keys(m.reactions).length > 0
          ? { reactions: m.reactions }
          : {}),
        ...(m.pinned ? { pinned: true, pinnedAt: m.pinnedAt } : {}),
        ...(m.isAutoMessage ? { isAutoMessage: true } : {}),
        ...(m.status ? { status: m.status } : {}),
      })),
    };

    return {
      content: JSON.stringify(payload, null, 2),
      mimeType: 'application/json;charset=utf-8',
      filename: `${baseName}.json`,
    };
  }

  const headerLines = [
    'Chatter Lite — Conversation History',
    `Chat: ${displayChatName} (${thread.code})`,
    `Type: ${thread.isGroup ? 'Group Chat' : 'Direct Message'}`,
    `Exported by: ${selfProfile.name} (${selfProfile.code})`,
    `Exported at: ${formatClockTime(Date.now())}`,
    `Messages: ${thread.messages.length}`,
    '============================================================',
    '',
  ];

  const body =
    thread.messages.length === 0
      ? '(No messages in this conversation yet.)'
      : thread.messages.map(formatMessageSummaryForText).join('\n\n');

  return {
    content: `${headerLines.join('\n')}${body}\n`,
    mimeType: 'text/plain;charset=utf-8',
    filename: `${baseName}.txt`,
  };
}

export function downloadChatExport(
  thread: ChatThread,
  selfProfile: UserProfile,
  format: ChatExportFormat
): { filename: string; count: number } {
  const { content, mimeType, filename } = buildChatExportPayload(thread, selfProfile, format);
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
  return { filename, count: thread.messages.length };
}
