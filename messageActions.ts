import type { ChatMessage, ReplyPreview } from '../types/chat';

const PREVIEW_MAX_LENGTH = 200;

type PreviewSource = Pick<
  ChatMessage,
  'kind' | 'text' | 'fileName' | 'poll' | 'sharedName' | 'sharedCode' | 'mediaProvider'
>;

/** Short, single-line description of a message used in reply quotes and the forward picker. */
export function getMessagePreviewText(message: PreviewSource): string {
  let preview: string;
  switch (message.kind) {
    case 'image':
      preview = message.mediaProvider ? '🖼️ GIF / Meme' : '📷 Photo';
      break;
    case 'video':
      preview = '🎬 Video';
      break;
    case 'file':
      preview = `📎 ${message.fileName || message.text || 'File attachment'}`;
      break;
    case 'voice':
      preview = '🎤 Voice message';
      break;
    case 'contact':
      preview = `👤 ${message.sharedName || 'Friend Code'}${
        message.sharedCode ? ` · ${message.sharedCode}` : ''
      }`;
      break;
    case 'poll':
      preview = `📊 ${message.poll?.question || message.text || 'Poll'}`;
      break;
    default:
      preview = message.text;
  }
  return preview.replace(/\s+/g, ' ').trim().slice(0, PREVIEW_MAX_LENGTH);
}

export function buildReplyPreview(message: ChatMessage): ReplyPreview {
  return {
    id: message.id,
    senderCode: message.senderCode,
    senderName: message.senderName,
    kind: message.kind ?? 'text',
    text: getMessagePreviewText(message),
  };
}

/** The text that "Copy" puts on the clipboard, or null when the message has nothing copyable. */
export function getCopyableText(message: ChatMessage): string | null {
  switch (message.kind) {
    case 'image':
    case 'video':
    case 'file':
      return message.mediaUrl
        ? message.mediaUrl.startsWith('/')
          ? `${window.location.origin}${message.mediaUrl}`
          : message.mediaUrl
        : message.text || null;
    case 'contact':
      return message.sharedCode || null;
    case 'poll':
      return message.poll
        ? [message.poll.question, ...message.poll.options.map((opt) => `• ${opt.text}`)].join('\n')
        : message.text || null;
    case 'voice':
      return null;
    default:
      return message.text || null;
  }
}

export function getCopyLabel(message: ChatMessage): string {
  switch (message.kind) {
    case 'image':
    case 'video':
    case 'file':
      return 'Copy link';
    case 'contact':
      return 'Copy Friend Code';
    default:
      return 'Copy text';
  }
}
