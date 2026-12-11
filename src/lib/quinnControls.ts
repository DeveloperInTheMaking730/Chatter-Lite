import type { QuinnAutomationSettings } from '../types/chat';

export const QUINN_SETTINGS_STORAGE_KEY = 'chatter_lite_quinn_controls_v1';

export const DEFAULT_QUINN_AUTOMATION_SETTINGS: QuinnAutomationSettings = {
  moderateUsernames: true,
  moderateAvatars: true,
  autoCompressImages: true,
  liveVoiceCaptions: true,
  autoAwayReply: false,
  adaptiveChatStyle: true,
  autoMinimizeCalls: false,
};

export function sanitizeQuinnAutomationSettings(
  raw: unknown,
  fallback: QuinnAutomationSettings = DEFAULT_QUINN_AUTOMATION_SETTINGS
): QuinnAutomationSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...fallback };
  }
  const obj = raw as Record<string, unknown>;
  return {
    moderateUsernames:
      typeof obj.moderateUsernames === 'boolean' ? obj.moderateUsernames : fallback.moderateUsernames,
    moderateAvatars:
      typeof obj.moderateAvatars === 'boolean' ? obj.moderateAvatars : fallback.moderateAvatars,
    autoCompressImages:
      typeof obj.autoCompressImages === 'boolean' ? obj.autoCompressImages : fallback.autoCompressImages,
    liveVoiceCaptions:
      typeof obj.liveVoiceCaptions === 'boolean' ? obj.liveVoiceCaptions : fallback.liveVoiceCaptions,
    autoAwayReply:
      typeof obj.autoAwayReply === 'boolean' ? obj.autoAwayReply : fallback.autoAwayReply,
    adaptiveChatStyle:
      typeof obj.adaptiveChatStyle === 'boolean' ? obj.adaptiveChatStyle : fallback.adaptiveChatStyle,
    autoMinimizeCalls:
      typeof obj.autoMinimizeCalls === 'boolean' ? obj.autoMinimizeCalls : fallback.autoMinimizeCalls,
  };
}

export function loadQuinnAutomationSettings(): QuinnAutomationSettings {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_QUINN_AUTOMATION_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(QUINN_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_QUINN_AUTOMATION_SETTINGS };
    return sanitizeQuinnAutomationSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_QUINN_AUTOMATION_SETTINGS };
  }
}

export function saveQuinnAutomationSettings(settings: QuinnAutomationSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(QUINN_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export interface QuinnModerationResponse {
  allowed: boolean;
  reason?: string;
  category?: string;
  skipped?: boolean;
}

export async function moderateContentWithQuinn(params: {
  name?: string;
  avatar?: string;
}): Promise<QuinnModerationResponse> {
  const payload: { name?: string; avatar?: string } = {};
  if (typeof params.name === 'string' && params.name.trim()) {
    payload.name = params.name.trim();
  }
  if (typeof params.avatar === 'string' && params.avatar.trim()) {
    payload.avatar = params.avatar.trim();
  }
  if (!payload.name && !payload.avatar) {
    return { allowed: true };
  }

  const res = await fetch('/api/quinn/moderate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = (await res.json().catch(() => ({}))) as QuinnModerationResponse & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Quinn safety check could not be completed.');
  }

  return {
    allowed: data.allowed !== false,
    reason: data.reason,
    category: data.category,
    skipped: data.skipped,
  };
}
