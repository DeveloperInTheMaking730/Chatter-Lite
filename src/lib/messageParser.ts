import { isValidFriendCode } from './friendCode';

export type MessageTextSegment =
  | { type: 'text'; value: string }
  | { type: 'link'; display: string; href: string }
  | { type: 'friendCode'; code: string };

// Universal regex with zero ES2018 lookbehinds so Safari / older WebViews never fail to load
const COMBINED_TOKEN_REGEX =
  /((?:https?:\/\/|www\.)[^\s<>"{}|\\^`[\]]+|(?:[a-zA-Z0-9-]+\.)+(?:com|org|net|io|dev|app|ai|co|edu|gov|me|gg|tv|xyz|info|biz|us|uk|ca|de|fr|jp|in|au|ly|to|so|be|cc|sh|fm|live|site|online|tech|store|cloud|wiki|news|pro|club|link|page|lol)(?:[/?#][^\s<>"{}|\\^`[\]]*)?|\d{6})/gi;

const TRAILING_PUNCTUATION_REGEX = /[.,!?;:)'"\]]+$/;
const BOUNDARY_WORD_CHAR_REGEX = /[a-zA-Z0-9._]/;

function normalizeToSafeHttpUrl(
  rawToken: string
): { href: string; cleanToken: string; trailing: string } | null {
  let cleanToken = rawToken;
  let trailing = '';

  const trailingMatch = cleanToken.match(TRAILING_PUNCTUATION_REGEX);
  if (trailingMatch) {
    const candidatePunct = trailingMatch[0];
    // Preserve balanced closing ')' if the URL contains '(' (e.g. Wikipedia links)
    let cutIndex = cleanToken.length - candidatePunct.length;
    if (candidatePunct.startsWith(')')) {
      const openParens = (cleanToken.slice(0, cutIndex).match(/\(/g) || []).length;
      const closeParens = (cleanToken.slice(0, cutIndex).match(/\)/g) || []).length;
      if (openParens > closeParens) {
        cutIndex += 1;
      }
    }
    trailing = cleanToken.slice(cutIndex);
    cleanToken = cleanToken.slice(0, cutIndex);
  }

  if (!cleanToken) return null;

  const candidateUrl = /^https?:\/\//i.test(cleanToken)
    ? cleanToken
    : `https://${cleanToken}`;

  try {
    const parsed = new URL(candidateUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return null;
    }
    return {
      href: parsed.toString(),
      cleanToken,
      trailing,
    };
  } catch {
    return null;
  }
}

export function tokenizeMessageText(text: string): MessageTextSegment[] {
  if (!text) return [];

  const segments: MessageTextSegment[] = [];
  let lastIndex = 0;

  COMBINED_TOKEN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = COMBINED_TOKEN_REGEX.exec(text)) !== null) {
    const rawToken = match[0];
    const startIndex = match.index;
    const endIndex = startIndex + rawToken.length;

    if (startIndex > lastIndex) {
      segments.push({
        type: 'text',
        value: text.slice(lastIndex, startIndex),
      });
    }

    if (isValidFriendCode(rawToken)) {
      const prevChar = startIndex > 0 ? text[startIndex - 1] : '';
      const nextChar = endIndex < text.length ? text[endIndex] : '';
      const hasWordBoundary =
        (!prevChar || !BOUNDARY_WORD_CHAR_REGEX.test(prevChar)) &&
        (!nextChar || !BOUNDARY_WORD_CHAR_REGEX.test(nextChar));

      if (hasWordBoundary) {
        segments.push({
          type: 'friendCode',
          code: rawToken,
        });
      } else {
        segments.push({
          type: 'text',
          value: rawToken,
        });
      }
    } else {
      const normalized = normalizeToSafeHttpUrl(rawToken);
      if (normalized) {
        segments.push({
          type: 'link',
          display: normalized.cleanToken,
          href: normalized.href,
        });
        if (normalized.trailing) {
          segments.push({
            type: 'text',
            value: normalized.trailing,
          });
        }
      } else {
        segments.push({
          type: 'text',
          value: rawToken,
        });
      }
    }

    lastIndex = endIndex;
  }

  if (lastIndex < text.length) {
    segments.push({
      type: 'text',
      value: text.slice(lastIndex),
    });
  }

  return segments;
}

export type InlineFormattedSegment =
  | { type: 'plain'; value: string }
  | { type: 'bold'; children: InlineFormattedSegment[] }
  | { type: 'italic'; children: InlineFormattedSegment[] }
  | { type: 'boldItalic'; children: InlineFormattedSegment[] }
  | { type: 'strike'; children: InlineFormattedSegment[] }
  | { type: 'code'; value: string };

const INLINE_FORMAT_REGEX =
  /(`[^`\n]+`|\*\*\*[^*\n]+?\*\*\*|\*\*[^*\n]+?\*\*|~~[^~\n]+?~~|\*[^*\n]+?\*)/g;

/**
 * Safely parses inline text formatting (**bold**, *italic*, ***bold italic***, ~~strike~~, `code`)
 * into a structured AST without raw HTML or XSS risk.
 */
export function parseInlineFormattedText(text: string, depth = 0): InlineFormattedSegment[] {
  if (!text) return [];
  if (depth >= 3) return [{ type: 'plain', value: text }];

  const result: InlineFormattedSegment[] = [];
  let lastIndex = 0;
  const regex = new RegExp(INLINE_FORMAT_REGEX.source, 'g');
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    const token = match[0];
    const start = match.index;
    const end = start + token.length;

    if (start > lastIndex) {
      result.push({ type: 'plain', value: text.slice(lastIndex, start) });
    }

    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      result.push({ type: 'code', value: token.slice(1, -1) });
    } else if (token.startsWith('***') && token.endsWith('***') && token.length > 6) {
      const inner = token.slice(3, -3);
      if (inner.trim()) {
        result.push({ type: 'boldItalic', children: parseInlineFormattedText(inner, depth + 1) });
      } else {
        result.push({ type: 'plain', value: token });
      }
    } else if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      const inner = token.slice(2, -2);
      if (inner.trim()) {
        result.push({ type: 'bold', children: parseInlineFormattedText(inner, depth + 1) });
      } else {
        result.push({ type: 'plain', value: token });
      }
    } else if (token.startsWith('~~') && token.endsWith('~~') && token.length > 4) {
      const inner = token.slice(2, -2);
      if (inner.trim()) {
        result.push({ type: 'strike', children: parseInlineFormattedText(inner, depth + 1) });
      } else {
        result.push({ type: 'plain', value: token });
      }
    } else if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      const inner = token.slice(1, -1);
      if (inner.trim()) {
        result.push({ type: 'italic', children: parseInlineFormattedText(inner, depth + 1) });
      } else {
        result.push({ type: 'plain', value: token });
      }
    } else {
      result.push({ type: 'plain', value: token });
    }

    lastIndex = end;
  }

  if (lastIndex < text.length) {
    result.push({ type: 'plain', value: text.slice(lastIndex) });
  }

  return result;
}

