export const MAX_MOOD_WORDS = 10;
export const MAX_MOOD_CHARS = 120;

export function countMoodWords(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function sanitizeMood(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const normalized = raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return undefined;
  const words = normalized.split(' ').filter(Boolean).slice(0, MAX_MOOD_WORDS);
  const joined = words.join(' ').slice(0, MAX_MOOD_CHARS).trim();
  return joined || undefined;
}

/**
 * Input helper for controlled mood fields: enforces a strict 10-word cap
 * while preserving natural trailing space only while under the word limit.
 */
export function clampMoodInput(raw: string): string {
  const cleaned = raw.replace(/[\r\n\t]+/g, ' ').replace(/^\s+/, '').replace(/\s{2,}/g, ' ');
  if (!cleaned) return '';
  const hasTrailingSpace = cleaned.endsWith(' ');
  const words = cleaned.trim().split(' ').filter(Boolean);
  if (words.length === 0) return '';
  if (words.length >= MAX_MOOD_WORDS) {
    return words.slice(0, MAX_MOOD_WORDS).join(' ').slice(0, MAX_MOOD_CHARS);
  }
  const base = words.join(' ');
  const next = hasTrailingSpace ? `${base} ` : base;
  return next.slice(0, MAX_MOOD_CHARS);
}
