import { Fragment, type CSSProperties, type ReactNode } from 'react';

export type EmojiAnimKind =
  | 'heartbeat'
  | 'spark'
  | 'bounce'
  | 'wave'
  | 'float'
  | 'idle';

export type AnimatedEmojiVariant = 'chat' | 'jumbo' | 'reaction' | 'picker' | 'call';

function buildEmojiRegex(): RegExp {
  try {
    return new RegExp(
      '(?:[0-9#*]\\uFE0F?\\u20E3|\\p{Regional_Indicator}{2}|\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})?(?:\\u200D\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier})?)*)',
      'gu'
    );
  } catch {
    // Fallback for legacy engines without Unicode property escapes
    return /(?:[\uD83C-\uDBFF][\uDC00-\uDFFF](?:\u200D[\uD83C-\uDBFF][\uDC00-\uDFFF])*|[\u2600-\u27BF]\uFE0F?)/g;
  }
}

const EMOJI_MATCH_REGEX = buildEmojiRegex();

const HEARTBEAT_SET = new Set([
  '❤️', '❤', '🩷', '🧡', '💛', '💚', '💙', '🩵', '💜', '🤎', '🖤', '🩶', '🤍',
  '💔', '❤️‍🔥', '❤️‍🩹', '💕', '💞', '💓', '💗', '💖', '💘', '💝', '💟',
  '🫶', '😍', '🥰', '😘', '😗', '😙', '😚', '😻', '🫂',
]);

const SPARK_SET = new Set([
  '🔥', '✨', '⚡', '💥', '🎉', '🥳', '🎊', '🌟', '⭐', '💫', '💯', '🚀',
  '🎆', '🎇', '🏆', '👑', '💎', '🪄', '🎯', '☄️', '☀️', '🌞',
]);

const BOUNCE_SET = new Set([
  '😂', '🤣', '😆', '😄', '😁', '😃', '😀', '😜', '🤪', '😝', '😛', '🤭',
  '🎵', '🎶', '🎸', '🥁', '💃', '🕺', '🎈', '🪩', '🐸', '🐶', '🐱', '🐰',
  '🦊', '🐝', '🦋',
]);

const WAVE_SET = new Set([
  '👋', '👏', '🙌', '👍', '👎', '🤝', '🙏', '💪', '🫡', '✌️', '✌', '🤞',
  '🤙', '👀', '🖐️', '✋', '🤚', '👌', '🤌', '🫰', '🫶', '💅', '✍️', '🙋',
]);

const FLOAT_SET = new Set([
  '😢', '😭', '🥺', '😮', '😲', '🤯', '😱', '🤔', '🧐', '😴', '💤', '🫠',
  '😔', '😞', '😌', '😇', '🥹', '☁️', '🌙', '🌈', '🌊', '☕', '🍵', '🍃',
  '🍂', '❄️', '🫧',
]);

export function getEmojiAnimKind(emoji: string): EmojiAnimKind {
  const normalized = emoji.trim();
  if (!normalized) return 'idle';
  if (HEARTBEAT_SET.has(normalized)) return 'heartbeat';
  if (SPARK_SET.has(normalized)) return 'spark';
  if (BOUNCE_SET.has(normalized)) return 'bounce';
  if (WAVE_SET.has(normalized)) return 'wave';
  if (FLOAT_SET.has(normalized)) return 'float';
  return 'idle';
}

export function isEmojiOnlyMessage(text: string): { isEmojiOnly: boolean; count: number } {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 48) {
    return { isEmojiOnly: false, count: 0 };
  }
  const regex = new RegExp(EMOJI_MATCH_REGEX.source, EMOJI_MATCH_REGEX.flags);
  const matches = trimmed.match(regex);
  if (!matches || matches.length === 0 || matches.length > 4) {
    return { isEmojiOnly: false, count: 0 };
  }
  const stripped = trimmed.replace(regex, '').replace(/\s+/g, '');
  if (stripped.length > 0) {
    return { isEmojiOnly: false, count: 0 };
  }
  return { isEmojiOnly: true, count: matches.length };
}

interface AnimatedEmojiProps {
  emoji: string;
  variant?: AnimatedEmojiVariant;
  className?: string;
  delayMs?: number;
}

export function AnimatedEmoji({
  emoji,
  variant = 'chat',
  className = '',
  delayMs,
}: AnimatedEmojiProps) {
  const kind = getEmojiAnimKind(emoji);
  const variantClass =
    variant === 'jumbo'
      ? 'emoji-anim-jumbo'
      : variant === 'reaction'
      ? 'emoji-anim-reaction'
      : variant === 'picker'
      ? 'emoji-anim-picker'
      : variant === 'call'
      ? 'emoji-anim-call'
      : 'emoji-anim-chat';

  const style: CSSProperties | undefined =
    typeof delayMs === 'number' && delayMs > 0
      ? { animationDelay: `${delayMs}ms` }
      : undefined;

  return (
    <span
      style={style}
      className={`emoji-glyph emoji-kind-${kind} ${variantClass}${className ? ` ${className}` : ''}`}
    >
      {emoji}
    </span>
  );
}

export function renderTextWithAnimatedEmojis(
  text: string,
  variant: AnimatedEmojiVariant = 'chat',
  keyPrefix = 'em'
): ReactNode {
  if (!text) return text;

  const regex = new RegExp(EMOJI_MATCH_REGEX.source, EMOJI_MATCH_REGEX.flags);
  let match: RegExpExecArray | null;
  let lastIndex = 0;
  let hasEmoji = false;
  const parts: ReactNode[] = [];
  let idx = 0;

  while ((match = regex.exec(text)) !== null) {
    const emojiToken = match[0];
    if (!emojiToken) {
      regex.lastIndex += 1;
      continue;
    }
    hasEmoji = true;
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    parts.push(
      <AnimatedEmoji
        key={`${keyPrefix}-${idx++}`}
        emoji={emojiToken}
        variant={variant}
      />
    );
    lastIndex = match.index + emojiToken.length;
  }

  if (!hasEmoji) return text;

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return <Fragment>{parts}</Fragment>;
}
