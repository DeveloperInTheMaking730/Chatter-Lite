import type { GroupHistoryPolicy } from '../types/chat';

export const GROUP_INVITE_TOKEN_REGEX = /^[A-Za-z0-9_-]{16,48}$/;

export function isValidGroupInviteToken(token: unknown): token is string {
  return typeof token === 'string' && GROUP_INVITE_TOKEN_REGEX.test(token.trim());
}

export function extractGroupInviteTokenFromInput(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (GROUP_INVITE_TOKEN_REGEX.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    const param = parsed.searchParams.get('groupInvite')?.trim() ?? '';
    if (GROUP_INVITE_TOKEN_REGEX.test(param)) {
      return param;
    }
  } catch {
    // Also check query-like string without origin
    const match = /[?&]groupInvite=([A-Za-z0-9_-]{16,48})/i.exec(trimmed);
    if (match && GROUP_INVITE_TOKEN_REGEX.test(match[1])) {
      return match[1];
    }
  }

  return null;
}

export function buildGroupInviteUrl(token: string): string {
  if (typeof window === 'undefined') {
    return `/?groupInvite=${encodeURIComponent(token)}`;
  }
  return `${window.location.origin}/?groupInvite=${encodeURIComponent(token)}`;
}

export function formatInviteExpiry(expiresAt: number): string {
  const diffMs = expiresAt - Date.now();
  if (diffMs <= 0) return 'Expired';
  const hours = Math.round(diffMs / (60 * 60 * 1000));
  if (hours < 24) {
    return `Expires in ${Math.max(1, hours)} hr${hours === 1 ? '' : 's'}`;
  }
  const days = Math.round(hours / 24);
  return `Expires in ${days} day${days === 1 ? '' : 's'}`;
}

export function formatHistoryPolicyLabel(policy?: GroupHistoryPolicy | null): string {
  if (!policy || policy.mode === 'none') {
    return 'New messages only (from join)';
  }
  if (policy.mode === 'all') {
    return 'All past messages';
  }
  if (policy.mode === 'hours_24') {
    return 'Last 24 hours of messages';
  }
  if (policy.mode === 'days_7') {
    return 'Last 7 days of messages';
  }
  if (policy.mode === 'days_30') {
    return 'Last 30 days of messages';
  }
  if (policy.mode === 'custom_date' && policy.since && Number.isFinite(policy.since)) {
    const formatted = new Date(policy.since).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    return `Old messages since ${formatted}`;
  }
  return 'New messages only (from join)';
}

export function dateInputValueToTimestamp(dateStr: string): number | undefined {
  const trimmed = dateStr.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(year, month - 1, day, 0, 0, 0, 0);
  const ts = dt.getTime();
  return Number.isFinite(ts) && ts > 0 ? ts : undefined;
}

export function timestampToDateInputValue(ts?: number): string {
  const target = ts && Number.isFinite(ts) && ts > 0 ? new Date(ts) : new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, '0');
  const d = String(target.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
