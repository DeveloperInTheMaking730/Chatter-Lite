import { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Ban,
  Bell,
  Check,
  Clock,
  Download,
  Expand,
  FileJson,
  FileText,
  KeyRound,
  LogOut,
  Pencil,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Shrink,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  ensureCallNotificationServiceWorker,
  getCallNotificationPermission,
  requestCallNotificationPermission,
  sendTestCallPushNotification,
  type CallNotificationPermissionState,
} from '../lib/callNotifications';
import type { ChatExportFormat } from '../lib/exportChat';
import {
  clampMessageSoundVolume,
  DEFAULT_MESSAGE_SOUND_ID,
  DEFAULT_MESSAGE_SOUND_VOLUME,
  getMessageSoundById,
  sanitizeMessageSoundId,
  stopMessageSoundPreview,
  type MessageSoundId,
} from '../lib/messageSounds';
import {
  clampRingtoneVolume,
  DEFAULT_RINGTONE_ID,
  DEFAULT_RINGTONE_VOLUME,
  getRingtoneById,
  sanitizeRingtoneId,
  stopRingtonePreview,
  type RingtoneId,
} from '../lib/ringtones';
import {
  ACCENT_COLOR_STORAGE_KEY,
  ACCENT_CUSTOM_HUE_STORAGE_KEY,
  ACCENT_THEME_PRESETS,
  applyAccentThemeToDocument,
  clampAccentHue,
  DEFAULT_ACCENT_COLOR_ID,
  DEFAULT_ACCENT_CUSTOM_HUE,
  getAccentThemeLabel,
  MAX_ACCENT_HUE,
  MIN_ACCENT_HUE,
  readInitialAccentSettings,
  sanitizeAccentColorId,
  type AccentColorId,
} from '../lib/accentThemes';
import {
  BUBBLE_GRADIENT_THEMES,
  clampBubbleGradientBrightness,
  DEFAULT_BUBBLE_GRADIENT_APPLY_TO,
  DEFAULT_BUBBLE_GRADIENT_BRIGHTNESS,
  DEFAULT_BUBBLE_GRADIENT_ID,
  getBubbleGradientBrightnessLabel,
  getBubbleGradientSliderTrackCss,
  getBubbleGradientTheme,
  getBubbleGradientVisualStyle,
  MAX_BUBBLE_GRADIENT_BRIGHTNESS,
  MIN_BUBBLE_GRADIENT_BRIGHTNESS,
  sanitizeBubbleGradientApplyTo,
  sanitizeBubbleGradientId,
  type BubbleGradientApplyTo,
  type BubbleGradientId,
} from '../lib/bubbleThemes';
import { ThemePaletteSection } from './ThemePaletteSection';
import type { ThemePaletteSnapshot } from '../lib/themePresets';
import { isValidFriendCode, normalizeFriendCode } from '../lib/friendCode';
import type { AutoMessageConfig, ChatThread, UserProfile } from '../types/chat';
import { MessageSoundLibraryPanel } from './MessageSoundLibraryPanel';
import type { QuickMessagesViewMode } from './QuickMessagePanel';
import { RingtoneLibraryPanel } from './RingtoneLibraryPanel';
import { UserAvatar } from './UserAvatar';
import type { VoiceVisualizerStyle } from './VoiceWaveformVisualizer';

export const MIN_VOICE_LINE_DENSITY = 12;
export const MAX_VOICE_LINE_DENSITY = 64;
export const DEFAULT_VOICE_LINE_DENSITY = 28;

export const MIN_DOODLE_DENSITY = 1;
export const MAX_DOODLE_DENSITY = 5;
export const DEFAULT_DOODLE_DENSITY = 2;
export const MIN_DOODLE_HUE = 0;
export const MAX_DOODLE_HUE = 360;
export const DEFAULT_DOODLE_HUE = 234;
export const MIN_DOODLE_SATURATION = 0;
export const MAX_DOODLE_SATURATION = 100;
export const DEFAULT_DOODLE_SATURATION = 65;
export const DOODLE_DENSITY_LABELS = ['Sparse', 'Light', 'Balanced', 'Cozy', 'Crowded'] as const;
export const DOODLE_COLOR_PRESETS = [
  { id: 'indigo', label: 'Indigo', hue: 234, saturation: 65 },
  { id: 'sky', label: 'Sky', hue: 204, saturation: 82 },
  { id: 'teal', label: 'Teal', hue: 174, saturation: 72 },
  { id: 'emerald', label: 'Emerald', hue: 150, saturation: 66 },
  { id: 'amber', label: 'Amber', hue: 36, saturation: 86 },
  { id: 'rose', label: 'Rose', hue: 346, saturation: 78 },
  { id: 'violet', label: 'Violet', hue: 272, saturation: 70 },
  { id: 'slate', label: 'Slate', hue: 220, saturation: 10 },
] as const;
export const DOODLE_PREFS_EVENT = 'chatterlite-doodle-prefs-changed';

const HOLD_SPACE_VOICE_STORAGE_KEY = 'chatterlite_hold_space_voice_v1';
const ASK_BEFORE_SPACE_VOICE_STORAGE_KEY = 'chatterlite_ask_before_space_voice_v1';
const VOICE_VISUALIZER_STYLE_STORAGE_KEY = 'chatterlite_voice_line_style_v1';
const VOICE_LINE_DENSITY_STORAGE_KEY = 'chatterlite_voice_line_density_v1';
const VOICE_LIVE_CAPTIONS_STORAGE_KEY = 'chatterlite_voice_live_captions_v1';
const SHOW_PFP_WHEN_CAM_OFF_STORAGE_KEY = 'chatterlite_call_pfp_cam_off_v1';
const VIDEO_AUTO_MINIMIZE_STORAGE_KEY = 'chatterlite_video_auto_minimize_v1';
const VOICE_BAR_PERSIST_ON_SWITCH_STORAGE_KEY = 'chatterlite_voice_bar_persist_switch_v1';
const CALL_PUSH_NOTIFICATIONS_STORAGE_KEY = 'chatterlite_call_push_notifications_v1';
const QUICK_MESSAGES_MODE_STORAGE_KEY = 'chatterlite_quick_msg_mode_v1';
const RINGTONE_ID_STORAGE_KEY = 'chatterlite_ringtone_id_v1';
const RINGTONE_VOLUME_STORAGE_KEY = 'chatterlite_ringtone_volume_v1';
const RINGBACK_ENABLED_STORAGE_KEY = 'chatterlite_ringback_enabled_v1';
const MESSAGE_SOUND_ID_STORAGE_KEY = 'chatterlite_message_sound_id_v1';
const MESSAGE_SOUND_VOLUME_STORAGE_KEY = 'chatterlite_message_sound_volume_v1';
const DOODLES_ENABLED_STORAGE_KEY = 'chatterlite_doodles_enabled_v1';
const DOODLE_DENSITY_STORAGE_KEY = 'chatterlite_doodle_density_v1';
const DOODLE_MOTION_STORAGE_KEY = 'chatterlite_doodle_motion_v1';
const DOODLE_HUE_STORAGE_KEY = 'chatterlite_doodle_hue_v1';
const DOODLE_SATURATION_STORAGE_KEY = 'chatterlite_doodle_saturation_v1';
const GUARD_MODE_STORAGE_KEY = 'chatterlite_guard_mode_v1';
const BUBBLE_GRADIENT_ENABLED_STORAGE_KEY = 'chatterlite_bubble_gradient_enabled_v1';
const BUBBLE_GRADIENT_ID_STORAGE_KEY = 'chatterlite_bubble_gradient_id_v1';
const BUBBLE_GRADIENT_APPLY_TO_STORAGE_KEY = 'chatterlite_bubble_gradient_apply_to_v1';
const BUBBLE_GRADIENT_BRIGHTNESS_STORAGE_KEY = 'chatterlite_bubble_gradient_brightness_v1';
const PER_CHAT_SETTINGS_STORAGE_KEY = 'chatterlite_per_chat_settings_v1';

export interface AppPreferences {
  holdSpaceToRecord: boolean;
  askBeforeSpaceRecord: boolean;
  voiceVisualizerStyle: VoiceVisualizerStyle;
  voiceLineDensity: number;
  liveVoiceCaptions: boolean;
  showPfpWhenVideoOff: boolean;
  autoMinimizeOnSwitch: boolean;
  keepVoiceBarOnSwitch: boolean;
  callPushNotifications: boolean;
  quickMessagesMode: QuickMessagesViewMode;
  ringtoneId: RingtoneId;
  ringtoneVolume: number;
  ringbackEnabled: boolean;
  messageSoundId: MessageSoundId;
  messageSoundVolume: number;
  doodlesEnabled: boolean;
  doodleDensity: number;
  doodleMotion: boolean;
  doodleHue: number;
  doodleSaturation: number;
  guardMode: boolean;
  accentColorId: AccentColorId;
  accentCustomHue: number;
  bubbleGradientEnabled: boolean;
  bubbleGradientId: BubbleGradientId;
  bubbleGradientApplyTo: BubbleGradientApplyTo;
  bubbleGradientBrightness: number;
}

export interface ChatPreferencesOverride {
  compactMode?: boolean;
  holdSpaceToRecord?: boolean;
  askBeforeSpaceRecord?: boolean;
  voiceVisualizerStyle?: VoiceVisualizerStyle;
  voiceLineDensity?: number;
  liveVoiceCaptions?: boolean;
  showPfpWhenVideoOff?: boolean;
  autoMinimizeOnSwitch?: boolean;
  keepVoiceBarOnSwitch?: boolean;
  callPushNotifications?: boolean;
  quickMessagesMode?: QuickMessagesViewMode;
  ringtoneId?: RingtoneId;
  messageSoundId?: MessageSoundId;
  shoulderSurfingGuard?: boolean;
  bubbleGradientEnabled?: boolean;
  bubbleGradientId?: BubbleGradientId;
  bubbleGradientApplyTo?: BubbleGradientApplyTo;
  bubbleGradientBrightness?: number;
}

export interface ResolvedChatSettings extends AppPreferences {
  compactMode: boolean;
  shoulderSurfingGuard: boolean;
}

export function clampVoiceLineDensity(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_VOICE_LINE_DENSITY;
  return Math.max(MIN_VOICE_LINE_DENSITY, Math.min(MAX_VOICE_LINE_DENSITY, Math.round(value)));
}

export function clampDoodleDensity(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_DOODLE_DENSITY;
  return Math.max(MIN_DOODLE_DENSITY, Math.min(MAX_DOODLE_DENSITY, Math.round(value)));
}

export function clampDoodleHue(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_DOODLE_HUE;
  return Math.max(MIN_DOODLE_HUE, Math.min(MAX_DOODLE_HUE, Math.round(value)));
}

export function clampDoodleSaturation(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_DOODLE_SATURATION;
  return Math.max(MIN_DOODLE_SATURATION, Math.min(MAX_DOODLE_SATURATION, Math.round(value)));
}

export function readInitialAppPreferences(): AppPreferences {
  try {
    const holdSpaceRaw = localStorage.getItem(HOLD_SPACE_VOICE_STORAGE_KEY);
    const askBeforeRaw = localStorage.getItem(ASK_BEFORE_SPACE_VOICE_STORAGE_KEY);
    const styleRaw = localStorage.getItem(VOICE_VISUALIZER_STYLE_STORAGE_KEY);
    const densityRaw = localStorage.getItem(VOICE_LINE_DENSITY_STORAGE_KEY);
    const liveCaptionsRaw = localStorage.getItem(VOICE_LIVE_CAPTIONS_STORAGE_KEY);
    const showPfpRaw = localStorage.getItem(SHOW_PFP_WHEN_CAM_OFF_STORAGE_KEY);
    const autoMinRaw = localStorage.getItem(VIDEO_AUTO_MINIMIZE_STORAGE_KEY);
    const keepVoiceBarRaw = localStorage.getItem(VOICE_BAR_PERSIST_ON_SWITCH_STORAGE_KEY);
    const callPushRaw = localStorage.getItem(CALL_PUSH_NOTIFICATIONS_STORAGE_KEY);
    const quickModeRaw = localStorage.getItem(QUICK_MESSAGES_MODE_STORAGE_KEY);
    const ringtoneIdRaw = localStorage.getItem(RINGTONE_ID_STORAGE_KEY);
    const ringtoneVolumeRaw = localStorage.getItem(RINGTONE_VOLUME_STORAGE_KEY);
    const ringbackRaw = localStorage.getItem(RINGBACK_ENABLED_STORAGE_KEY);
    const messageSoundIdRaw = localStorage.getItem(MESSAGE_SOUND_ID_STORAGE_KEY);
    const messageSoundVolRaw = localStorage.getItem(MESSAGE_SOUND_VOLUME_STORAGE_KEY);
    const doodlesEnabledRaw = localStorage.getItem(DOODLES_ENABLED_STORAGE_KEY);
    const doodleDensityRaw = localStorage.getItem(DOODLE_DENSITY_STORAGE_KEY);
    const doodleMotionRaw = localStorage.getItem(DOODLE_MOTION_STORAGE_KEY);
    const doodleHueRaw = localStorage.getItem(DOODLE_HUE_STORAGE_KEY);
    const doodleSaturationRaw = localStorage.getItem(DOODLE_SATURATION_STORAGE_KEY);
    const guardModeRaw = localStorage.getItem(GUARD_MODE_STORAGE_KEY);
    const accentColorIdRaw = localStorage.getItem(ACCENT_COLOR_STORAGE_KEY);
    const accentCustomHueRaw = localStorage.getItem(ACCENT_CUSTOM_HUE_STORAGE_KEY);
    const bubbleGradientEnabledRaw = localStorage.getItem(BUBBLE_GRADIENT_ENABLED_STORAGE_KEY);
    const bubbleGradientIdRaw = localStorage.getItem(BUBBLE_GRADIENT_ID_STORAGE_KEY);
    const bubbleGradientApplyToRaw = localStorage.getItem(BUBBLE_GRADIENT_APPLY_TO_STORAGE_KEY);
    const bubbleGradientBrightnessRaw = localStorage.getItem(BUBBLE_GRADIENT_BRIGHTNESS_STORAGE_KEY);

    return {
      holdSpaceToRecord: holdSpaceRaw === null ? true : holdSpaceRaw === 'true',
      askBeforeSpaceRecord: askBeforeRaw === 'true',
      voiceVisualizerStyle: styleRaw === 'wave' ? 'wave' : 'lines',
      voiceLineDensity: densityRaw
        ? clampVoiceLineDensity(Number(densityRaw))
        : DEFAULT_VOICE_LINE_DENSITY,
      liveVoiceCaptions: liveCaptionsRaw === null ? true : liveCaptionsRaw === 'true',
      showPfpWhenVideoOff: showPfpRaw !== 'false',
      autoMinimizeOnSwitch: autoMinRaw === 'true',
      keepVoiceBarOnSwitch: keepVoiceBarRaw !== 'false',
      callPushNotifications: callPushRaw !== 'false',
      quickMessagesMode: quickModeRaw === 'buttons' ? 'buttons' : 'wheel',
      ringtoneId: ringtoneIdRaw ? sanitizeRingtoneId(ringtoneIdRaw) : DEFAULT_RINGTONE_ID,
      ringtoneVolume: ringtoneVolumeRaw
        ? clampRingtoneVolume(Number(ringtoneVolumeRaw))
        : DEFAULT_RINGTONE_VOLUME,
      ringbackEnabled: ringbackRaw === null ? true : ringbackRaw === 'true',
      messageSoundId: messageSoundIdRaw
        ? sanitizeMessageSoundId(messageSoundIdRaw)
        : DEFAULT_MESSAGE_SOUND_ID,
      messageSoundVolume: messageSoundVolRaw
        ? clampMessageSoundVolume(Number(messageSoundVolRaw))
        : DEFAULT_MESSAGE_SOUND_VOLUME,
      doodlesEnabled: doodlesEnabledRaw !== 'false',
      doodleDensity: doodleDensityRaw
        ? clampDoodleDensity(Number(doodleDensityRaw))
        : DEFAULT_DOODLE_DENSITY,
      doodleMotion: doodleMotionRaw !== 'false',
      doodleHue: doodleHueRaw !== null ? clampDoodleHue(Number(doodleHueRaw)) : DEFAULT_DOODLE_HUE,
      doodleSaturation:
        doodleSaturationRaw !== null
          ? clampDoodleSaturation(Number(doodleSaturationRaw))
          : DEFAULT_DOODLE_SATURATION,
      guardMode: guardModeRaw === 'true',
      accentColorId: sanitizeAccentColorId(accentColorIdRaw),
      accentCustomHue:
        accentCustomHueRaw !== null
          ? clampAccentHue(Number(accentCustomHueRaw))
          : DEFAULT_ACCENT_CUSTOM_HUE,
      bubbleGradientEnabled: bubbleGradientEnabledRaw === 'true',
      bubbleGradientId: sanitizeBubbleGradientId(bubbleGradientIdRaw),
      bubbleGradientApplyTo: sanitizeBubbleGradientApplyTo(bubbleGradientApplyToRaw),
      bubbleGradientBrightness:
        bubbleGradientBrightnessRaw !== null
          ? clampBubbleGradientBrightness(Number(bubbleGradientBrightnessRaw))
          : DEFAULT_BUBBLE_GRADIENT_BRIGHTNESS,
    };
  } catch {
    return {
      holdSpaceToRecord: true,
      askBeforeSpaceRecord: false,
      voiceVisualizerStyle: 'lines',
      voiceLineDensity: DEFAULT_VOICE_LINE_DENSITY,
      liveVoiceCaptions: true,
      showPfpWhenVideoOff: true,
      autoMinimizeOnSwitch: false,
      keepVoiceBarOnSwitch: true,
      callPushNotifications: true,
      quickMessagesMode: 'wheel',
      ringtoneId: DEFAULT_RINGTONE_ID,
      ringtoneVolume: DEFAULT_RINGTONE_VOLUME,
      ringbackEnabled: true,
      messageSoundId: DEFAULT_MESSAGE_SOUND_ID,
      messageSoundVolume: DEFAULT_MESSAGE_SOUND_VOLUME,
      doodlesEnabled: true,
      doodleDensity: DEFAULT_DOODLE_DENSITY,
      doodleMotion: true,
      doodleHue: DEFAULT_DOODLE_HUE,
      doodleSaturation: DEFAULT_DOODLE_SATURATION,
      guardMode: false,
      accentColorId: DEFAULT_ACCENT_COLOR_ID,
      accentCustomHue: DEFAULT_ACCENT_CUSTOM_HUE,
      bubbleGradientEnabled: false,
      bubbleGradientId: DEFAULT_BUBBLE_GRADIENT_ID,
      bubbleGradientApplyTo: DEFAULT_BUBBLE_GRADIENT_APPLY_TO,
      bubbleGradientBrightness: DEFAULT_BUBBLE_GRADIENT_BRIGHTNESS,
    };
  }
}

const DOODLE_PREF_KEYS = new Set<keyof AppPreferences>([
  'doodlesEnabled',
  'doodleDensity',
  'doodleMotion',
  'doodleHue',
  'doodleSaturation',
]);

const ACCENT_PREF_KEYS = new Set<keyof AppPreferences>([
  'accentColorId',
  'accentCustomHue',
]);

function writeAppPrefToStorage<K extends keyof AppPreferences>(
  key: K,
  value: AppPreferences[K]
): void {
  switch (key) {
    case 'holdSpaceToRecord':
      localStorage.setItem(HOLD_SPACE_VOICE_STORAGE_KEY, String(value));
      break;
    case 'askBeforeSpaceRecord':
      localStorage.setItem(ASK_BEFORE_SPACE_VOICE_STORAGE_KEY, String(value));
      break;
    case 'voiceVisualizerStyle':
      localStorage.setItem(VOICE_VISUALIZER_STYLE_STORAGE_KEY, String(value));
      break;
    case 'voiceLineDensity':
      localStorage.setItem(VOICE_LINE_DENSITY_STORAGE_KEY, String(value));
      break;
    case 'liveVoiceCaptions':
      localStorage.setItem(VOICE_LIVE_CAPTIONS_STORAGE_KEY, String(value));
      break;
    case 'showPfpWhenVideoOff':
      localStorage.setItem(SHOW_PFP_WHEN_CAM_OFF_STORAGE_KEY, String(value));
      break;
    case 'autoMinimizeOnSwitch':
      localStorage.setItem(VIDEO_AUTO_MINIMIZE_STORAGE_KEY, String(value));
      break;
    case 'keepVoiceBarOnSwitch':
      localStorage.setItem(VOICE_BAR_PERSIST_ON_SWITCH_STORAGE_KEY, String(value));
      break;
    case 'callPushNotifications':
      localStorage.setItem(CALL_PUSH_NOTIFICATIONS_STORAGE_KEY, String(value));
      break;
    case 'quickMessagesMode':
      localStorage.setItem(QUICK_MESSAGES_MODE_STORAGE_KEY, String(value));
      break;
    case 'ringtoneId':
      localStorage.setItem(RINGTONE_ID_STORAGE_KEY, String(value));
      break;
    case 'ringtoneVolume':
      localStorage.setItem(RINGTONE_VOLUME_STORAGE_KEY, String(value));
      break;
    case 'ringbackEnabled':
      localStorage.setItem(RINGBACK_ENABLED_STORAGE_KEY, String(value));
      break;
    case 'messageSoundId':
      localStorage.setItem(MESSAGE_SOUND_ID_STORAGE_KEY, String(value));
      break;
    case 'messageSoundVolume':
      localStorage.setItem(MESSAGE_SOUND_VOLUME_STORAGE_KEY, String(value));
      break;
    case 'doodlesEnabled':
      localStorage.setItem(DOODLES_ENABLED_STORAGE_KEY, String(value));
      break;
    case 'doodleDensity':
      localStorage.setItem(DOODLE_DENSITY_STORAGE_KEY, String(value));
      break;
    case 'doodleMotion':
      localStorage.setItem(DOODLE_MOTION_STORAGE_KEY, String(value));
      break;
    case 'doodleHue':
      localStorage.setItem(DOODLE_HUE_STORAGE_KEY, String(value));
      break;
    case 'doodleSaturation':
      localStorage.setItem(DOODLE_SATURATION_STORAGE_KEY, String(value));
      break;
    case 'guardMode':
      localStorage.setItem(GUARD_MODE_STORAGE_KEY, String(value));
      break;
    case 'accentColorId':
      localStorage.setItem(ACCENT_COLOR_STORAGE_KEY, sanitizeAccentColorId(value));
      break;
    case 'accentCustomHue':
      localStorage.setItem(ACCENT_CUSTOM_HUE_STORAGE_KEY, String(clampAccentHue(Number(value))));
      break;
    case 'bubbleGradientEnabled':
      localStorage.setItem(BUBBLE_GRADIENT_ENABLED_STORAGE_KEY, String(value));
      break;
    case 'bubbleGradientId':
      localStorage.setItem(BUBBLE_GRADIENT_ID_STORAGE_KEY, String(value));
      break;
    case 'bubbleGradientApplyTo':
      localStorage.setItem(BUBBLE_GRADIENT_APPLY_TO_STORAGE_KEY, String(value));
      break;
    case 'bubbleGradientBrightness':
      localStorage.setItem(
        BUBBLE_GRADIENT_BRIGHTNESS_STORAGE_KEY,
        String(clampBubbleGradientBrightness(Number(value)))
      );
      break;
  }
}

export function persistAppPreference<K extends keyof AppPreferences>(
  key: K,
  value: AppPreferences[K]
): void {
  try {
    writeAppPrefToStorage(key, value);
    if (DOODLE_PREF_KEYS.has(key)) {
      window.dispatchEvent(new Event(DOODLE_PREFS_EVENT));
    }
    if (ACCENT_PREF_KEYS.has(key)) {
      const { accentColorId, accentCustomHue } = readInitialAccentSettings();
      applyAccentThemeToDocument(accentColorId, accentCustomHue);
    }
  } catch {
    // Ignore storage errors
  }
}

export function persistAppPreferences(updates: Partial<AppPreferences>): void {
  try {
    let doodleChanged = false;
    let accentChanged = false;
    for (const [rawKey, value] of Object.entries(updates) as Array<
      [keyof AppPreferences, AppPreferences[keyof AppPreferences] | undefined]
    >) {
      if (value === undefined) continue;
      writeAppPrefToStorage(rawKey, value);
      if (DOODLE_PREF_KEYS.has(rawKey)) {
        doodleChanged = true;
      }
      if (ACCENT_PREF_KEYS.has(rawKey)) {
        accentChanged = true;
      }
    }
    if (doodleChanged) {
      window.dispatchEvent(new Event(DOODLE_PREFS_EVENT));
    }
    if (accentChanged) {
      const { accentColorId, accentCustomHue } = readInitialAccentSettings();
      applyAccentThemeToDocument(accentColorId, accentCustomHue);
    }
  } catch {
    // Ignore storage errors
  }
}

export function readPerChatOverrides(): Record<string, ChatPreferencesOverride> {
  try {
    const raw = localStorage.getItem(PER_CHAT_SETTINGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ChatPreferencesOverride>;
    if (!parsed || typeof parsed !== 'object') return {};

    const clean: Record<string, ChatPreferencesOverride> = {};
    for (const [code, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry !== 'object') continue;
      const item: ChatPreferencesOverride = {};
      if (typeof entry.compactMode === 'boolean') item.compactMode = entry.compactMode;
      if (typeof entry.holdSpaceToRecord === 'boolean') {
        item.holdSpaceToRecord = entry.holdSpaceToRecord;
      }
      if (typeof entry.askBeforeSpaceRecord === 'boolean') {
        item.askBeforeSpaceRecord = entry.askBeforeSpaceRecord;
      }
      if (entry.voiceVisualizerStyle === 'wave' || entry.voiceVisualizerStyle === 'lines') {
        item.voiceVisualizerStyle = entry.voiceVisualizerStyle;
      }
      if (typeof entry.voiceLineDensity === 'number') {
        item.voiceLineDensity = clampVoiceLineDensity(entry.voiceLineDensity);
      }
      if (typeof entry.liveVoiceCaptions === 'boolean') {
        item.liveVoiceCaptions = entry.liveVoiceCaptions;
      }
      if (typeof entry.showPfpWhenVideoOff === 'boolean') {
        item.showPfpWhenVideoOff = entry.showPfpWhenVideoOff;
      }
      if (typeof entry.autoMinimizeOnSwitch === 'boolean') {
        item.autoMinimizeOnSwitch = entry.autoMinimizeOnSwitch;
      }
      if (typeof entry.keepVoiceBarOnSwitch === 'boolean') {
        item.keepVoiceBarOnSwitch = entry.keepVoiceBarOnSwitch;
      }
      if (typeof entry.callPushNotifications === 'boolean') {
        item.callPushNotifications = entry.callPushNotifications;
      }
      if (entry.quickMessagesMode === 'wheel' || entry.quickMessagesMode === 'buttons') {
        item.quickMessagesMode = entry.quickMessagesMode;
      }
      if (typeof entry.ringtoneId === 'string') {
        item.ringtoneId = sanitizeRingtoneId(entry.ringtoneId);
      }
      if (typeof entry.messageSoundId === 'string') {
        item.messageSoundId = sanitizeMessageSoundId(entry.messageSoundId);
      }
      if (typeof entry.shoulderSurfingGuard === 'boolean') {
        item.shoulderSurfingGuard = entry.shoulderSurfingGuard;
      }
      if (typeof entry.bubbleGradientEnabled === 'boolean') {
        item.bubbleGradientEnabled = entry.bubbleGradientEnabled;
      }
      if (
        entry.bubbleGradientId === 'moss' ||
        entry.bubbleGradientId === 'night_sky' ||
        entry.bubbleGradientId === 'ember'
      ) {
        item.bubbleGradientId = entry.bubbleGradientId;
      }
      if (entry.bubbleGradientApplyTo === 'mine' || entry.bubbleGradientApplyTo === 'all') {
        item.bubbleGradientApplyTo = entry.bubbleGradientApplyTo;
      }
      if (entry.bubbleGradientBrightness !== undefined) {
        item.bubbleGradientBrightness = clampBubbleGradientBrightness(
          entry.bubbleGradientBrightness
        );
      }
      if (Object.keys(item).length > 0) {
        clean[code] = item;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

export function persistPerChatOverrides(map: Record<string, ChatPreferencesOverride>): void {
  try {
    localStorage.setItem(PER_CHAT_SETTINGS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function resolveEffectiveChatSettings(
  appCompactMode: boolean,
  appPrefs: AppPreferences,
  override?: ChatPreferencesOverride
): { resolved: ResolvedChatSettings; customCount: number } {
  const customCount = override ? Object.keys(override).length : 0;
  return {
    customCount,
    resolved: {
      compactMode: override?.compactMode ?? appCompactMode,
      holdSpaceToRecord: override?.holdSpaceToRecord ?? appPrefs.holdSpaceToRecord,
      askBeforeSpaceRecord: override?.askBeforeSpaceRecord ?? appPrefs.askBeforeSpaceRecord,
      voiceVisualizerStyle: override?.voiceVisualizerStyle ?? appPrefs.voiceVisualizerStyle,
      voiceLineDensity: override?.voiceLineDensity ?? appPrefs.voiceLineDensity,
      liveVoiceCaptions: override?.liveVoiceCaptions ?? appPrefs.liveVoiceCaptions,
      showPfpWhenVideoOff: override?.showPfpWhenVideoOff ?? appPrefs.showPfpWhenVideoOff,
      autoMinimizeOnSwitch: override?.autoMinimizeOnSwitch ?? appPrefs.autoMinimizeOnSwitch,
      keepVoiceBarOnSwitch: override?.keepVoiceBarOnSwitch ?? appPrefs.keepVoiceBarOnSwitch,
      callPushNotifications: override?.callPushNotifications ?? appPrefs.callPushNotifications,
      quickMessagesMode: override?.quickMessagesMode ?? appPrefs.quickMessagesMode,
      ringtoneId: override?.ringtoneId ?? appPrefs.ringtoneId,
      ringtoneVolume: appPrefs.ringtoneVolume,
      ringbackEnabled: appPrefs.ringbackEnabled,
      messageSoundId: override?.messageSoundId ?? appPrefs.messageSoundId,
      messageSoundVolume: appPrefs.messageSoundVolume,
      doodlesEnabled: appPrefs.doodlesEnabled,
      doodleDensity: appPrefs.doodleDensity,
      doodleMotion: appPrefs.doodleMotion,
      doodleHue: appPrefs.doodleHue,
      doodleSaturation: appPrefs.doodleSaturation,
      guardMode: appPrefs.guardMode,
      accentColorId: sanitizeAccentColorId(appPrefs.accentColorId),
      accentCustomHue: clampAccentHue(appPrefs.accentCustomHue),
      shoulderSurfingGuard: override?.shoulderSurfingGuard ?? appPrefs.guardMode,
      bubbleGradientEnabled:
        override?.bubbleGradientEnabled ?? appPrefs.bubbleGradientEnabled,
      bubbleGradientId: sanitizeBubbleGradientId(
        override?.bubbleGradientId ?? appPrefs.bubbleGradientId
      ),
      bubbleGradientApplyTo: sanitizeBubbleGradientApplyTo(
        override?.bubbleGradientApplyTo ?? appPrefs.bubbleGradientApplyTo
      ),
      bubbleGradientBrightness: clampBubbleGradientBrightness(
        override?.bubbleGradientBrightness ?? appPrefs.bubbleGradientBrightness
      ),
    },
  };
}

export function resolveMessageSoundForChat(chatCode: string): {
  soundId: MessageSoundId;
  volume: number;
} {
  const prefs = readInitialAppPreferences();
  const overrides = readPerChatOverrides();
  const chatSound = overrides[chatCode]?.messageSoundId;
  return {
    soundId: chatSound ?? prefs.messageSoundId,
    volume: prefs.messageSoundVolume,
  };
}

interface SwitchRowProps {
  label: string;
  description?: string;
  checked: boolean;
  onToggle: () => void;
  badgeText?: string;
  disabled?: boolean;
}

function SettingSwitchRow({
  label,
  description,
  checked,
  onToggle,
  badgeText,
  disabled = false,
}: SwitchRowProps) {
  return (
    <div
      className={`flex items-center justify-between gap-3 py-2 ${
        disabled ? 'opacity-50' : ''
      }`}
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
            {label}
          </span>
          {badgeText && (
            <span className="text-[10px] font-medium text-blue-600 dark:text-blue-400">
              {badgeText}
            </span>
          )}
        </div>
        {description && (
          <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
            {description}
          </p>
        )}
      </div>
      <button
        type="button"
        role="switch"
        disabled={disabled}
        aria-checked={checked}
        aria-label={label}
        onClick={(ev) => {
          if (ev.detail > 0) ev.currentTarget.blur();
          onToggle();
        }}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed ${
          checked ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}

interface AppSettingsModalProps {
  isOpen: boolean;
  profile: UserProfile;
  accountCode: string | null;
  authToken: string | null;
  autoMessageConfig: AutoMessageConfig;
  isDark: boolean;
  compactMode: boolean;
  isFullscreen: boolean;
  appPrefs: AppPreferences;
  blockedCodes: string[];
  threads?: Record<string, ChatThread>;
  onClose: () => void;
  onOpenProfileModal: () => void;
  onOpenAccountModal: () => void;
  onOpenAutoMessage: () => void;
  onOpenQuinnControls?: () => void;
  onToggleAwayMode: () => void;
  onToggleDark: () => void;
  onToggleCompactMode: () => void;
  onToggleFullscreen: () => void;
  onUpdateAppPref: <K extends keyof AppPreferences>(key: K, value: AppPreferences[K]) => void;
  onUpdateAppPrefs?: (updates: Partial<AppPreferences>) => void;
  onRequestToggleGuardMode?: (nextEnabled: boolean) => void;
  onRequestPanicMode?: () => void;
  onBlockNumber: (code: string) => void;
  onUnblockNumber: (code: string) => void;
  onLeaveSession: () => void;
}

export function AppSettingsModal({
  isOpen,
  profile,
  accountCode,
  authToken,
  autoMessageConfig,
  isDark,
  compactMode,
  isFullscreen,
  appPrefs,
  blockedCodes,
  threads,
  onClose,
  onOpenProfileModal,
  onOpenAccountModal,
  onOpenAutoMessage,
  onOpenQuinnControls,
  onToggleAwayMode,
  onToggleDark,
  onToggleCompactMode,
  onToggleFullscreen,
  onUpdateAppPref,
  onUpdateAppPrefs,
  onRequestToggleGuardMode,
  onRequestPanicMode,
  onBlockNumber,
  onUnblockNumber,
  onLeaveSession,
}: AppSettingsModalProps) {
  const [notifPermission, setNotifPermission] = useState<CallNotificationPermissionState>(
    getCallNotificationPermission
  );
  const [testAlertSent, setTestAlertSent] = useState(false);
  const [blockCodeInput, setBlockCodeInput] = useState('');
  const [blockInputError, setBlockInputError] = useState<string | null>(null);
  const doodlePadRef = useRef<HTMLDivElement | null>(null);
  const isDraggingPadRef = useRef(false);

  const applyAppPrefsBatch = (updates: Partial<AppPreferences>) => {
    if (onUpdateAppPrefs) {
      onUpdateAppPrefs(updates);
      return;
    }
    for (const [key, value] of Object.entries(updates) as Array<
      [keyof AppPreferences, AppPreferences[keyof AppPreferences] | undefined]
    >) {
      if (value !== undefined) {
        onUpdateAppPref(key, value);
      }
    }
  };

  const updateDoodlePaletteFromPoint = (clientX: number, clientY: number) => {
    const pad = doodlePadRef.current;
    if (!pad || !appPrefs.doodlesEnabled) return;
    const rect = pad.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const ratioX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ratioY = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const nextHue = clampDoodleHue(ratioX * 360);
    const nextSaturation = clampDoodleSaturation((1 - ratioY) * 100);
    applyAppPrefsBatch({
      doodleHue: nextHue,
      doodleSaturation: nextSaturation,
    });
  };

  useEffect(() => {
    if (!isOpen) {
      stopRingtonePreview();
      stopMessageSoundPreview();
      setTestAlertSent(false);
      setBlockCodeInput('');
      setBlockInputError(null);
      return;
    }
    setNotifPermission(getCallNotificationPermission());
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('keydown', handleKey);
      stopRingtonePreview();
      stopMessageSoundPreview();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="animate-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-xs sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="App Settings"
        className="animate-overlay-enter flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
              App Settings
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Global defaults across all chats and calls
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close App Settings"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Account & Away */}
          <section className="space-y-1.5">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Account &amp; Status
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              <button
                type="button"
                data-no-press-scale="true"
                onClick={() => {
                  onClose();
                  onOpenProfileModal();
                }}
                className="ui-press-subtle flex min-h-[44px] w-full items-center justify-between gap-3 py-2.5 text-left transition-colors hover:opacity-80"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <UserAvatar name={profile.name} avatar={profile.avatar} size="sm" />
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {profile.name}
                    </span>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                      Edit display name and profile picture
                    </span>
                  </span>
                </span>
                <Pencil className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              </button>

              <button
                type="button"
                data-no-press-scale="true"
                onClick={() => {
                  onClose();
                  onOpenAccountModal();
                }}
                className="ui-press-subtle flex min-h-[44px] w-full items-center justify-between gap-3 py-2.5 text-left transition-colors hover:opacity-80"
              >
                <span className="flex items-center gap-2.5">
                  {accountCode && authToken ? (
                    <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <KeyRound className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
                  )}
                  <span>
                    <span className="block text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {accountCode && authToken ? '15-Char Login Code' : 'Set Account Password'}
                    </span>
                    <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                      {accountCode && authToken
                        ? 'Account recovery code protected'
                        : 'Save chats and sign in anywhere'}
                    </span>
                  </span>
                </span>
                <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {accountCode && authToken ? 'Protected' : 'Set up'}
                </span>
              </button>

              <div className="flex items-center justify-between gap-3 py-2.5">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAutoMessage();
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left transition-colors hover:opacity-80"
                >
                  <Clock className="h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Away Auto Message
                    </span>
                    <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {autoMessageConfig.enabled ? autoMessageConfig.text : 'Edit automatic away reply'}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoMessageConfig.enabled}
                  aria-label="Toggle Away Auto Message"
                  onClick={onToggleAwayMode}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                    autoMessageConfig.enabled
                      ? 'bg-amber-500'
                      : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      autoMessageConfig.enabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Appearance */}
          <section className="space-y-1">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Appearance
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              <SettingSwitchRow
                label="Dark Mode"
                description={isDark ? 'Low-glare dark workspace' : 'Bright daylight workspace'}
                checked={isDark}
                onToggle={onToggleDark}
              />
              <SettingSwitchRow
                label="Compact Mode"
                description={
                  compactMode ? 'Tighter message spacing across chats' : 'Standard comfortable spacing'
                }
                checked={compactMode}
                onToggle={onToggleCompactMode}
              />
              <div className="flex items-center justify-between gap-3 py-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {isFullscreen ? (
                    <Shrink className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                  ) : (
                    <Expand className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                  )}
                  <span>Fullscreen Workspace</span>
                </div>
                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
                >
                  <span>{isFullscreen ? 'Exit' : 'Enter'}</span>
                  <kbd className="font-mono text-[10px] text-slate-400">F11</kbd>
                </button>
              </div>
              <ThemePaletteSection
                currentSnapshot={{
                  isDark,
                  accentColorId: appPrefs.accentColorId,
                  accentCustomHue: appPrefs.accentCustomHue,
                  bubbleGradientEnabled: appPrefs.bubbleGradientEnabled,
                  bubbleGradientId: appPrefs.bubbleGradientId,
                  bubbleGradientApplyTo: appPrefs.bubbleGradientApplyTo,
                  bubbleGradientBrightness: appPrefs.bubbleGradientBrightness,
                  doodleHue: appPrefs.doodleHue,
                  doodleSaturation: appPrefs.doodleSaturation,
                }}
                onApplySnapshot={(snapshot: ThemePaletteSnapshot) => {
                  if (snapshot.isDark !== isDark) {
                    onToggleDark();
                  }
                  applyAppPrefsBatch({
                    accentColorId: snapshot.accentColorId,
                    accentCustomHue: snapshot.accentCustomHue,
                    bubbleGradientEnabled: snapshot.bubbleGradientEnabled,
                    bubbleGradientId: snapshot.bubbleGradientId,
                    bubbleGradientApplyTo: snapshot.bubbleGradientApplyTo,
                    bubbleGradientBrightness: snapshot.bubbleGradientBrightness,
                    doodleHue: snapshot.doodleHue,
                    doodleSaturation: snapshot.doodleSaturation,
                  });
                }}
              />
              <div className="space-y-2.5 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                      Accent Color
                    </span>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Customize buttons, highlights, links, and active states
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 rounded-full bg-blue-600 ring-1 ring-black/10 dark:bg-blue-400 dark:ring-white/20"
                      />
                      <span>
                        {getAccentThemeLabel(appPrefs.accentColorId, appPrefs.accentCustomHue)}
                      </span>
                    </span>
                    {appPrefs.accentColorId !== DEFAULT_ACCENT_COLOR_ID && (
                      <button
                        type="button"
                        onClick={() =>
                          applyAppPrefsBatch({
                            accentColorId: DEFAULT_ACCENT_COLOR_ID,
                          })
                        }
                        className="inline-flex h-6 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-[10px] font-semibold text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        <RotateCcw className="h-2.5 w-2.5" />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>
                </div>

                <div
                  role="group"
                  aria-label="Primary accent color presets"
                  className="grid grid-cols-4 gap-2"
                >
                  {ACCENT_THEME_PRESETS.map((preset) => {
                    const isSelected = appPrefs.accentColorId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          applyAppPrefsBatch({ accentColorId: preset.id })
                        }
                        aria-pressed={isSelected}
                        className={`flex min-w-0 flex-col items-center gap-1.5 rounded-xl border p-2 text-center transition-all ${
                          isSelected
                            ? 'border-blue-500 bg-blue-50/50 ring-2 ring-blue-500/20 dark:border-blue-400 dark:bg-blue-950/35'
                            : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <span
                          className={`relative flex h-6 w-6 items-center justify-center rounded-full shadow-xs ring-1 ring-black/10 dark:ring-white/15 ${preset.previewClass}`}
                        >
                          {isSelected && (
                            <Check className="h-3.5 w-3.5 text-white drop-shadow-xs" />
                          )}
                        </span>
                        <span className="max-w-full truncate text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                          {preset.name}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="app-accent-hue-slider"
                      className="text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                    >
                      Custom Hue
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        applyAppPrefsBatch({
                          accentColorId: 'custom',
                          accentCustomHue: appPrefs.accentCustomHue,
                        })
                      }
                      aria-pressed={appPrefs.accentColorId === 'custom'}
                      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums transition-colors ${
                        appPrefs.accentColorId === 'custom'
                          ? 'bg-blue-600 text-white'
                          : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="h-2 w-2 rounded-full ring-1 ring-black/15"
                        style={{
                          backgroundColor: `oklch(54% 0.19 ${clampAccentHue(appPrefs.accentCustomHue)})`,
                        }}
                      />
                      <span>{clampAccentHue(appPrefs.accentCustomHue)}°</span>
                    </button>
                  </div>
                  <input
                    id="app-accent-hue-slider"
                    type="range"
                    min={MIN_ACCENT_HUE}
                    max={MAX_ACCENT_HUE}
                    step={1}
                    value={clampAccentHue(appPrefs.accentCustomHue)}
                    onChange={(e) =>
                      applyAppPrefsBatch({
                        accentColorId: 'custom',
                        accentCustomHue: clampAccentHue(Number(e.target.value)),
                      })
                    }
                    aria-label="Custom accent color hue"
                    className="accent-hue-slider w-full cursor-pointer"
                  />
                </div>
              </div>
              <SettingSwitchRow
                label="Bubble Gradient"
                description="Apply a soft frosted gradient tint across all chats (override any chat in Chat Settings)"
                checked={appPrefs.bubbleGradientEnabled}
                onToggle={() =>
                  onUpdateAppPref('bubbleGradientEnabled', !appPrefs.bubbleGradientEnabled)
                }
              />
              <div
                className={`space-y-2.5 py-2.5 ${
                  appPrefs.bubbleGradientEnabled ? '' : 'opacity-55'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    Apply To
                  </span>
                  <div
                    role="group"
                    aria-label="Which message bubbles get the gradient"
                    className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800 shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() => onUpdateAppPref('bubbleGradientApplyTo', 'all')}
                      aria-pressed={appPrefs.bubbleGradientApplyTo === 'all'}
                      className={`min-h-[28px] rounded-md px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        appPrefs.bubbleGradientApplyTo === 'all'
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                          : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      Every Bubble
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateAppPref('bubbleGradientApplyTo', 'mine')}
                      aria-pressed={appPrefs.bubbleGradientApplyTo === 'mine'}
                      className={`min-h-[28px] rounded-md px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        appPrefs.bubbleGradientApplyTo === 'mine'
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                          : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      Sent Only
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    Gradient Theme
                  </span>
                  <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    {getBubbleGradientTheme(appPrefs.bubbleGradientId).name}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {BUBBLE_GRADIENT_THEMES.map((theme) => {
                    const selected = appPrefs.bubbleGradientId === theme.id;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => {
                          applyAppPrefsBatch({
                            bubbleGradientEnabled: true,
                            bubbleGradientId: theme.id,
                          });
                        }}
                        aria-pressed={appPrefs.bubbleGradientEnabled && selected}
                        className={`flex flex-col items-start gap-1.5 rounded-xl border p-2.5 text-left transition-all ${
                          selected && appPrefs.bubbleGradientEnabled
                            ? 'border-blue-500 bg-blue-50/40 ring-2 ring-blue-500/20 dark:border-blue-400 dark:bg-blue-950/30'
                            : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800/70'
                        }`}
                      >
                        <div
                          className="h-7 w-full rounded-[14px] rounded-tr-md border"
                          style={(() => {
                            const v = getBubbleGradientVisualStyle(
                              theme.id,
                              appPrefs.bubbleGradientBrightness,
                              { isDark }
                            );
                            return {
                              backgroundColor: v.backgroundColor,
                              backgroundImage: v.backgroundImage,
                              borderColor: v.borderColor,
                              boxShadow: v.boxShadow,
                            };
                          })()}
                        />
                        <div className="min-w-0">
                          <span className="block truncate text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                            {theme.name}
                          </span>
                          <span className="block truncate text-[10px] text-slate-500 dark:text-slate-400">
                            {theme.description}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Gradient Brightness / Finish Slider */}
                <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/75 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/50">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="app-gradient-brightness-slider"
                      className="text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                    >
                      Gradient Brightness
                    </label>
                    <span className="font-mono text-[10px] font-semibold text-slate-600 tabular-nums dark:text-slate-300">
                      {getBubbleGradientBrightnessLabel(appPrefs.bubbleGradientBrightness)} ·{' '}
                      {clampBubbleGradientBrightness(appPrefs.bubbleGradientBrightness)}%
                    </span>
                  </div>
                  <input
                    id="app-gradient-brightness-slider"
                    type="range"
                    min={MIN_BUBBLE_GRADIENT_BRIGHTNESS}
                    max={MAX_BUBBLE_GRADIENT_BRIGHTNESS}
                    step={1}
                    value={clampBubbleGradientBrightness(appPrefs.bubbleGradientBrightness)}
                    onChange={(e) => {
                      applyAppPrefsBatch({
                        bubbleGradientEnabled: true,
                        bubbleGradientBrightness: clampBubbleGradientBrightness(e.target.value),
                      });
                    }}
                    aria-label="Gradient brightness from dark metallic sheen to vibrant blend"
                    style={{
                      background: getBubbleGradientSliderTrackCss(appPrefs.bubbleGradientId),
                    }}
                    className="gradient-brightness-slider w-full cursor-pointer border border-black/10 dark:border-white/15"
                  />
                  <div className="flex items-center justify-between gap-2 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    <span>Metallic sheen</span>
                    <span>Vibrant blend</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">Preview</span>
                    <div
                      className="max-w-[75%] truncate rounded-[16px] rounded-tr-md border px-3 py-1 text-[11px] font-medium backdrop-blur-md transition-[background,color,border-color,box-shadow] duration-150"
                      style={(() => {
                        const v = getBubbleGradientVisualStyle(
                          appPrefs.bubbleGradientId,
                          appPrefs.bubbleGradientBrightness,
                          { isDark }
                        );
                        return {
                          backgroundColor: v.backgroundColor,
                          backgroundImage: v.backgroundImage,
                          borderColor: v.borderColor,
                          boxShadow: v.boxShadow,
                          color: v.color,
                        };
                      })()}
                    >
                      Looks smooth right here
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Background Doodles */}
          <section className="space-y-1">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Background Doodles
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              <SettingSwitchRow
                label="Show Background Doodles"
                description="Subtle illustrated doodles behind chats and welcome screens"
                checked={appPrefs.doodlesEnabled}
                onToggle={() =>
                  onUpdateAppPref('doodlesEnabled', !appPrefs.doodlesEnabled)
                }
              />

              <div className={`space-y-1.5 py-2.5 ${appPrefs.doodlesEnabled ? '' : 'opacity-50'}`}>
                <div className="flex items-center justify-between gap-3">
                  <label
                    htmlFor="app-doodle-density-slider"
                    className="text-xs font-semibold text-slate-800 dark:text-slate-100"
                  >
                    Doodle Crowdedness
                  </label>
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    {DOODLE_DENSITY_LABELS[clampDoodleDensity(appPrefs.doodleDensity) - 1]}
                  </span>
                </div>
                <input
                  id="app-doodle-density-slider"
                  type="range"
                  min={MIN_DOODLE_DENSITY}
                  max={MAX_DOODLE_DENSITY}
                  step={1}
                  disabled={!appPrefs.doodlesEnabled}
                  value={appPrefs.doodleDensity}
                  onChange={(e) =>
                    onUpdateAppPref('doodleDensity', clampDoodleDensity(Number(e.target.value)))
                  }
                  aria-label="Background doodle crowdedness"
                  className="h-2 w-full cursor-pointer accent-blue-600 disabled:cursor-not-allowed"
                />
                <div className="flex justify-between text-[10px] text-slate-400 dark:text-slate-500">
                  <span>Sparse</span>
                  <span>Balanced</span>
                  <span>Crowded</span>
                </div>
              </div>

              <SettingSwitchRow
                label="Move Doodles Across Screen"
                description="Slowly float background doodles across the workspace"
                checked={appPrefs.doodleMotion}
                disabled={!appPrefs.doodlesEnabled}
                onToggle={() =>
                  onUpdateAppPref('doodleMotion', !appPrefs.doodleMotion)
                }
              />

              <div
                data-testid="doodle-color-palette"
                className={`space-y-3 py-3 ${appPrefs.doodlesEnabled ? '' : 'opacity-50 pointer-events-none'}`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      Doodle Color Palette
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Customize hue and saturation across chats and welcome screen
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span
                      data-testid="doodle-palette-readout"
                      className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200 tabular-nums"
                    >
                      {appPrefs.doodleHue}° · {appPrefs.doodleSaturation}%
                    </span>
                    {(appPrefs.doodleHue !== DEFAULT_DOODLE_HUE ||
                      appPrefs.doodleSaturation !== DEFAULT_DOODLE_SATURATION) && (
                      <button
                        type="button"
                        disabled={!appPrefs.doodlesEnabled}
                        onClick={() => {
                          applyAppPrefsBatch({
                            doodleHue: DEFAULT_DOODLE_HUE,
                            doodleSaturation: DEFAULT_DOODLE_SATURATION,
                          });
                        }}
                        className="inline-flex h-6 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-[10px] font-semibold text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                      >
                        <RotateCcw className="h-2.5 w-2.5" />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Live Mini Preview + Preset Swatches */}
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div
                    role="group"
                    aria-label="Doodle color presets"
                    className="flex flex-wrap items-center gap-1.5"
                  >
                    {DOODLE_COLOR_PRESETS.map((preset) => {
                      const isActive =
                        Math.abs(appPrefs.doodleHue - preset.hue) <= 4 &&
                        Math.abs(appPrefs.doodleSaturation - preset.saturation) <= 4;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          disabled={!appPrefs.doodlesEnabled}
                          aria-label={`${preset.label} doodle palette`}
                          aria-pressed={isActive}
                          title={`${preset.label} (${preset.hue}°, ${preset.saturation}%)`}
                          onClick={() => {
                            applyAppPrefsBatch({
                              doodleHue: preset.hue,
                              doodleSaturation: preset.saturation,
                            });
                          }}
                          style={{
                            backgroundColor: `hsl(${preset.hue}, ${preset.saturation}%, ${
                              isDark ? 64 : 46
                            }%)`,
                          }}
                          className={`relative h-6 w-6 rounded-full border transition-transform hover:scale-110 ${
                            isActive
                              ? 'border-slate-900 ring-2 ring-blue-500 ring-offset-1 dark:border-white dark:ring-offset-slate-900'
                              : 'border-black/15 dark:border-white/20'
                          }`}
                        >
                          {isActive && (
                            <Check className="mx-auto h-3 w-3 text-white drop-shadow" strokeWidth={2.8} />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Live Swatch Preview Chip */}
                  <div
                    aria-label="Doodle palette preview"
                    className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 dark:border-slate-700 dark:bg-slate-950"
                    style={{
                      color: `hsla(${appPrefs.doodleHue}, ${appPrefs.doodleSaturation}%, ${
                        isDark ? 76 : 34
                      }%, 0.72)`,
                    }}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                      Preview
                    </span>
                  </div>
                </div>

                {/* 2D Hue × Saturation Color Picker Pad */}
                <div
                  ref={doodlePadRef}
                  role="slider"
                  tabIndex={appPrefs.doodlesEnabled ? 0 : -1}
                  aria-label="Doodle hue and saturation pad"
                  aria-valuemin={0}
                  aria-valuemax={360}
                  aria-valuenow={appPrefs.doodleHue}
                  aria-valuetext={`Hue ${appPrefs.doodleHue} degrees, saturation ${appPrefs.doodleSaturation} percent`}
                  onPointerDown={(e) => {
                    if (!appPrefs.doodlesEnabled) return;
                    isDraggingPadRef.current = true;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    updateDoodlePaletteFromPoint(e.clientX, e.clientY);
                  }}
                  onPointerMove={(e) => {
                    if (!isDraggingPadRef.current || !appPrefs.doodlesEnabled) return;
                    updateDoodlePaletteFromPoint(e.clientX, e.clientY);
                  }}
                  onPointerUp={(e) => {
                    if (isDraggingPadRef.current) {
                      isDraggingPadRef.current = false;
                      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      }
                    }
                  }}
                  onPointerCancel={() => {
                    isDraggingPadRef.current = false;
                  }}
                  onKeyDown={(e) => {
                    if (!appPrefs.doodlesEnabled) return;
                    const step = e.shiftKey ? 15 : 5;
                    if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      onUpdateAppPref('doodleHue', clampDoodleHue(appPrefs.doodleHue + step));
                    } else if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      onUpdateAppPref('doodleHue', clampDoodleHue(appPrefs.doodleHue - step));
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      onUpdateAppPref(
                        'doodleSaturation',
                        clampDoodleSaturation(appPrefs.doodleSaturation + step)
                      );
                    } else if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      onUpdateAppPref(
                        'doodleSaturation',
                        clampDoodleSaturation(appPrefs.doodleSaturation - step)
                      );
                    }
                  }}
                  style={{
                    backgroundImage:
                      'linear-gradient(to bottom, rgba(148, 163, 184, 0) 0%, rgb(148, 163, 184) 100%), linear-gradient(to right, hsl(0, 100%, 50%), hsl(60, 100%, 50%), hsl(120, 100%, 50%), hsl(180, 100%, 50%), hsl(240, 100%, 50%), hsl(300, 100%, 50%), hsl(360, 100%, 50%))',
                  }}
                  className="relative h-24 w-full cursor-crosshair touch-none rounded-xl border border-slate-200 shadow-inner focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:border-slate-700"
                >
                  <span
                    aria-hidden="true"
                    style={{
                      left: `${(appPrefs.doodleHue / 360) * 100}%`,
                      top: `${100 - appPrefs.doodleSaturation}%`,
                      backgroundColor: `hsl(${appPrefs.doodleHue}, ${appPrefs.doodleSaturation}%, 52%)`,
                    }}
                    className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-md ring-1 ring-slate-900/40"
                  />
                </div>

                {/* Hue & Saturation Sliders */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <label
                        htmlFor="app-doodle-hue-slider"
                        className="font-medium text-slate-700 dark:text-slate-300"
                      >
                        Hue
                      </label>
                      <span className="font-mono font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                        {appPrefs.doodleHue}°
                      </span>
                    </div>
                    <input
                      id="app-doodle-hue-slider"
                      type="range"
                      min={MIN_DOODLE_HUE}
                      max={MAX_DOODLE_HUE}
                      step={1}
                      disabled={!appPrefs.doodlesEnabled}
                      value={appPrefs.doodleHue}
                      onChange={(e) =>
                        onUpdateAppPref('doodleHue', clampDoodleHue(Number(e.target.value)))
                      }
                      aria-label="Doodle hue"
                      style={{
                        background:
                          'linear-gradient(to right, hsl(0, 85%, 52%), hsl(60, 85%, 52%), hsl(120, 85%, 52%), hsl(180, 85%, 52%), hsl(240, 85%, 52%), hsl(300, 85%, 52%), hsl(360, 85%, 52%))',
                      }}
                      className="h-2.5 w-full cursor-pointer appearance-none rounded-full accent-slate-900 disabled:cursor-not-allowed dark:accent-white"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <label
                        htmlFor="app-doodle-saturation-slider"
                        className="font-medium text-slate-700 dark:text-slate-300"
                      >
                        Saturation
                      </label>
                      <span className="font-mono font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                        {appPrefs.doodleSaturation}%
                      </span>
                    </div>
                    <input
                      id="app-doodle-saturation-slider"
                      type="range"
                      min={MIN_DOODLE_SATURATION}
                      max={MAX_DOODLE_SATURATION}
                      step={1}
                      disabled={!appPrefs.doodlesEnabled}
                      value={appPrefs.doodleSaturation}
                      onChange={(e) =>
                        onUpdateAppPref(
                          'doodleSaturation',
                          clampDoodleSaturation(Number(e.target.value))
                        )
                      }
                      aria-label="Doodle saturation"
                      style={{
                        background: `linear-gradient(to right, hsl(${appPrefs.doodleHue}, 0%, 60%), hsl(${appPrefs.doodleHue}, 100%, 50%))`,
                      }}
                      className="h-2.5 w-full cursor-pointer appearance-none rounded-full accent-slate-900 disabled:cursor-not-allowed dark:accent-white"
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Voice Messages & Recording */}
          <section className="space-y-1">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Voice Messages &amp; Recording
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              <SettingSwitchRow
                label="Hold Spacebar to Talk"
                description="Hold Space when not typing to record a voice note"
                checked={appPrefs.holdSpaceToRecord}
                onToggle={() =>
                  onUpdateAppPref('holdSpaceToRecord', !appPrefs.holdSpaceToRecord)
                }
              />
              <SettingSwitchRow
                label="Ask Before Spacebar Voice"
                description="Show confirmation prompt before starting mic on Space"
                checked={appPrefs.askBeforeSpaceRecord}
                disabled={!appPrefs.holdSpaceToRecord}
                onToggle={() =>
                  onUpdateAppPref('askBeforeSpaceRecord', !appPrefs.askBeforeSpaceRecord)
                }
              />

              <div className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                    <AudioLines className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                    <span>Voice Wave Style</span>
                  </span>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Choose smooth curves or individual bars
                  </p>
                </div>
                <div
                  role="group"
                  aria-label="App default voice visualizer style"
                  className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800 shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => onUpdateAppPref('voiceVisualizerStyle', 'wave')}
                    aria-pressed={appPrefs.voiceVisualizerStyle === 'wave'}
                    className={`min-h-[32px] rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                      appPrefs.voiceVisualizerStyle === 'wave'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                        : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    Wave
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateAppPref('voiceVisualizerStyle', 'lines')}
                    aria-pressed={appPrefs.voiceVisualizerStyle === 'lines'}
                    className={`min-h-[32px] rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                      appPrefs.voiceVisualizerStyle === 'lines'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                        : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    Lines
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 py-2.5">
                <div className="flex items-center justify-between gap-3">
                  <label
                    htmlFor="app-voice-density-slider"
                    className="text-xs font-semibold text-slate-800 dark:text-slate-100"
                  >
                    Voice Line Density
                  </label>
                  <span className="font-mono text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                    {appPrefs.voiceLineDensity}
                  </span>
                </div>
                <input
                  id="app-voice-density-slider"
                  type="range"
                  min={MIN_VOICE_LINE_DENSITY}
                  max={MAX_VOICE_LINE_DENSITY}
                  step={2}
                  value={appPrefs.voiceLineDensity}
                  onChange={(e) =>
                    onUpdateAppPref('voiceLineDensity', clampVoiceLineDensity(Number(e.target.value)))
                  }
                  aria-label="Default voice message line density"
                  className="h-2 w-full cursor-pointer accent-blue-600"
                />
              </div>

              <SettingSwitchRow
                label="Voice Transcription"
                description="Automatically transcribe speech while playing voice messages"
                checked={appPrefs.liveVoiceCaptions}
                onToggle={() =>
                  onUpdateAppPref('liveVoiceCaptions', !appPrefs.liveVoiceCaptions)
                }
              />
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Video & Call Ringtones */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Calls &amp; Ringtone Library
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              <SettingSwitchRow
                label="Show PFP When Video Is Off"
                description="Display your profile picture in your tile when camera is off"
                checked={appPrefs.showPfpWhenVideoOff}
                onToggle={() =>
                  onUpdateAppPref('showPfpWhenVideoOff', !appPrefs.showPfpWhenVideoOff)
                }
              />
              <SettingSwitchRow
                label="Mini on Switch"
                description="Auto-minimize video call when switching to another app"
                checked={appPrefs.autoMinimizeOnSwitch}
                onToggle={() =>
                  onUpdateAppPref('autoMinimizeOnSwitch', !appPrefs.autoMinimizeOnSwitch)
                }
              />
              <SettingSwitchRow
                label="Keep Voice Bar on Switch"
                description="Keep the minimized voice call bar floating when switching browser tabs or apps"
                checked={appPrefs.keepVoiceBarOnSwitch}
                onToggle={() =>
                  onUpdateAppPref('keepVoiceBarOnSwitch', !appPrefs.keepVoiceBarOnSwitch)
                }
              />
              <div className="py-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      Call Push Notifications
                    </span>
                    <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                      {notifPermission === 'unsupported'
                        ? 'Browser notifications are not supported in this browser'
                        : notifPermission === 'denied'
                        ? 'Blocked in browser settings — allow notifications for this site'
                        : 'Show desktop or mobile push alerts for incoming calls'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={appPrefs.callPushNotifications && notifPermission !== 'denied'}
                    aria-label="Call Push Notifications"
                    disabled={notifPermission === 'unsupported'}
                    onClick={() => {
                      const next = !appPrefs.callPushNotifications;
                      onUpdateAppPref('callPushNotifications', next);
                      if (next && notifPermission === 'default') {
                        void requestCallNotificationPermission().then((res) => {
                          setNotifPermission(res);
                          if (res === 'granted') {
                            void ensureCallNotificationServiceWorker();
                          }
                        });
                      }
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                      notifPermission === 'unsupported'
                        ? 'cursor-not-allowed opacity-45 bg-slate-200 dark:bg-slate-800'
                        : appPrefs.callPushNotifications && notifPermission !== 'denied'
                        ? 'cursor-pointer bg-blue-600'
                        : 'cursor-pointer bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                        appPrefs.callPushNotifications && notifPermission !== 'denied'
                          ? 'translate-x-6'
                          : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {notifPermission !== 'unsupported' && appPrefs.callPushNotifications && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {notifPermission === 'default' && (
                      <button
                        type="button"
                        onClick={() => {
                          void requestCallNotificationPermission().then((res) => {
                            setNotifPermission(res);
                            if (res === 'granted') {
                              void ensureCallNotificationServiceWorker();
                            }
                          });
                        }}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 text-[11px] font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300 dark:hover:bg-blue-950 whitespace-nowrap"
                      >
                        <Bell className="h-3.5 w-3.5" />
                        <span>Enable Browser Alerts</span>
                      </button>
                    )}
                    {notifPermission === 'granted' && (
                      <button
                        type="button"
                        onClick={() => {
                          void sendTestCallPushNotification().then((sent) => {
                            if (sent) {
                              setTestAlertSent(true);
                              window.setTimeout(() => setTestAlertSent(false), 2000);
                            }
                          });
                        }}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
                      >
                        {testAlertSent ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>Alert Sent</span>
                          </>
                        ) : (
                          <>
                            <Bell className="h-3.5 w-3.5" />
                            <span>Send Test Call Alert</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="pt-1">
              <RingtoneLibraryPanel
                selectedRingtoneId={appPrefs.ringtoneId}
                volume={appPrefs.ringtoneVolume}
                ringbackEnabled={appPrefs.ringbackEnabled}
                onSelectRingtone={(id) => onUpdateAppPref('ringtoneId', id)}
                onChangeVolume={(vol) => onUpdateAppPref('ringtoneVolume', vol)}
                onToggleRingback={() =>
                  onUpdateAppPref('ringbackEnabled', !appPrefs.ringbackEnabled)
                }
              />
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Message Sounds */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Message Sounds
            </h3>
            <MessageSoundLibraryPanel
              selectedSoundId={appPrefs.messageSoundId}
              volume={appPrefs.messageSoundVolume}
              onSelectSound={(id) => onUpdateAppPref('messageSoundId', id)}
              onChangeVolume={(vol) => onUpdateAppPref('messageSoundVolume', vol)}
            />
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Quick Messages */}
          <section className="space-y-1">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Quick Messages
            </h3>
            <div className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                  Default Quick Reply View
                </span>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Radial wheel or quick-send buttons
                </p>
              </div>
              <div
                role="group"
                aria-label="App default quick messages view"
                className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800 shrink-0"
              >
                <button
                  type="button"
                  onClick={() => onUpdateAppPref('quickMessagesMode', 'wheel')}
                  aria-pressed={appPrefs.quickMessagesMode === 'wheel'}
                  className={`min-h-[32px] rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                    appPrefs.quickMessagesMode === 'wheel'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  Wheel
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateAppPref('quickMessagesMode', 'buttons')}
                  aria-pressed={appPrefs.quickMessagesMode === 'buttons'}
                  className={`min-h-[32px] rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                    appPrefs.quickMessagesMode === 'buttons'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  Buttons
                </button>
              </div>
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Privacy: Guard Mode & Panic Mode */}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Guard Mode &amp; Panic Mode
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              <SettingSwitchRow
                label="Guard Mode (All Chats)"
                description="Use webcam locally across all chats to alert if someone peeks at your screen. Prompts for permission when turning on."
                checked={appPrefs.guardMode}
                badgeText={appPrefs.guardMode ? 'All Chats' : undefined}
                onToggle={() => {
                  const nextEnabled = !appPrefs.guardMode;
                  if (onRequestToggleGuardMode) {
                    onRequestToggleGuardMode(nextEnabled);
                  } else {
                    onUpdateAppPref('guardMode', nextEnabled);
                  }
                }}
              />

              {onRequestPanicMode && (
                <div className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                      <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" />
                      <span>Panic Mode</span>
                    </span>
                    <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                      Wipe all chats after confirmation. Instant wipe (no confirmation): press{' '}
                      <kbd className="rounded border border-slate-300 bg-slate-100 px-1 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800">
                        Esc
                      </kbd>{' '}
                      →{' '}
                      <kbd className="rounded border border-slate-300 bg-slate-100 px-1 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800">
                        Esc
                      </kbd>{' '}
                      →{' '}
                      <kbd className="rounded border border-slate-300 bg-slate-100 px-1 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800">
                        Backspace
                      </kbd>{' '}
                      or tap{' '}
                      <kbd className="rounded border border-slate-300 bg-slate-100 px-1 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-800">
                        Shift
                      </kbd>{' '}
                      3×.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onRequestPanicMode();
                    }}
                    className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300 dark:hover:bg-red-950 whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" />
                    <span>Panic Mode</span>
                  </button>
                </div>
              )}
            </div>
          </section>

          <hr className="border-slate-200 dark:border-slate-800" />

          {/* Blocked Numbers */}
          <section className="space-y-3">
            <div>
              <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Blocked Numbers
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Blocked 6-digit Friend Codes cannot message, call, or send requests to you.
              </p>
            </div>

            <form
              onSubmit={(ev) => {
                ev.preventDefault();
                const normalized = normalizeFriendCode(blockCodeInput);
                if (!isValidFriendCode(normalized)) {
                  setBlockInputError('Enter a valid 6-digit Friend Code.');
                  return;
                }
                if (normalized === profile.code) {
                  setBlockInputError('You cannot block your own Friend Code.');
                  return;
                }
                if (blockedCodes.includes(normalized)) {
                  setBlockInputError('That Friend Code is already blocked.');
                  return;
                }
                onBlockNumber(normalized);
                setBlockCodeInput('');
                setBlockInputError(null);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                value={blockCodeInput}
                onChange={(e) => {
                  setBlockCodeInput(normalizeFriendCode(e.target.value));
                  if (blockInputError) setBlockInputError(null);
                }}
                placeholder="6-digit code to block"
                aria-label="6-digit Friend Code to block"
                className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs font-semibold tracking-wider text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 focus:border-red-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
              <button
                type="submit"
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl bg-red-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-red-700 whitespace-nowrap"
              >
                <Ban className="h-3.5 w-3.5" />
                <span>Block</span>
              </button>
            </form>

            {blockInputError && (
              <p role="alert" className="text-[11px] font-medium text-red-600 dark:text-red-400">
                {blockInputError}
              </p>
            )}

            {blockedCodes.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 px-3 py-2.5 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                No numbers blocked yet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/70 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/60">
                {blockedCodes.map((code) => {
                  const knownThread = threads?.[code];
                  return (
                    <li
                      key={code}
                      className="flex items-center justify-between gap-3 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <span className="block truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                          {knownThread?.name || 'Blocked Friend Code'}
                        </span>
                        <span className="block font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {code}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onUnblockNumber(code)}
                        className="inline-flex min-h-[30px] shrink-0 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
                      >
                        Unblock
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {onOpenQuinnControls && (
            <>
              <hr className="border-slate-200 dark:border-slate-800" />
              <section className="space-y-1.5">
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Automation &amp; Safety
                </h3>
                <button
                  type="button"
                  data-no-press-scale="true"
                  onClick={() => {
                    onClose();
                    onOpenQuinnControls();
                  }}
                  className="ui-press-subtle flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-left transition-colors hover:bg-blue-100/70 dark:border-blue-900/60 dark:bg-blue-950/35 dark:hover:bg-blue-950/60"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Sparkles className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-slate-900 dark:text-slate-100">
                        Quinn AI &amp; Auto Controls
                      </span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        Moderation, 4K compression, captions &amp; away automation
                      </span>
                    </span>
                  </span>
                  <span className="shrink-0 text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                    Manage
                  </span>
                </button>
              </section>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/75 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-950/50">
          <button
            type="button"
            onClick={() => {
              onClose();
              onLeaveSession();
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40 whitespace-nowrap"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Switch Account / Code</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[40px] items-center justify-center rounded-xl bg-blue-600 px-5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

interface ChatSettingsPopoverProps {
  isOpen: boolean;
  peerName: string;
  peerCode: string;
  messageCount: number;
  override: ChatPreferencesOverride | undefined;
  resolved: ResolvedChatSettings;
  customCount: number;
  isBlocked?: boolean;
  isPinned?: boolean;
  appGuardModeEnabled?: boolean;
  onToggleBlock?: () => void;
  onTogglePin?: () => void;
  onRequestToggleGuardMode?: (nextEnabled: boolean) => void;
  onClose: () => void;
  onUpdateChatSetting: <K extends keyof ChatPreferencesOverride>(
    key: K,
    value: NonNullable<ChatPreferencesOverride[K]>
  ) => void;
  onClearChatSetting?: <K extends keyof ChatPreferencesOverride>(key: K) => void;
  onResetChatSettings: () => void;
  onExportHistory: (format: ChatExportFormat) => void;
  categoryOptions?: Array<{ id: string; name: string }>;
  selectedCategoryId?: string | null;
  onChangeCategory?: (categoryId: string | null) => void;
  onOpenManageCategories?: () => void;
}

export function ChatSettingsPopover({
  isOpen,
  peerName,
  peerCode,
  messageCount,
  override,
  resolved,
  customCount,
  isBlocked = false,
  isPinned = false,
  appGuardModeEnabled = false,
  onToggleBlock,
  onTogglePin,
  onRequestToggleGuardMode,
  onClose,
  onUpdateChatSetting,
  onClearChatSetting,
  onResetChatSettings,
  onExportHistory,
  categoryOptions,
  selectedCategoryId,
  onChangeCategory,
  onOpenManageCategories,
}: ChatSettingsPopoverProps) {
  const [exportedFormat, setExportedFormat] = useState<ChatExportFormat | null>(null);

  useEffect(() => {
    if (!isOpen) {
      stopRingtonePreview();
      stopMessageSoundPreview();
      setExportedFormat(null);
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('keydown', handleKey);
      stopRingtonePreview();
      stopMessageSoundPreview();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;
  const activeRingtoneDef = getRingtoneById(resolved.ringtoneId);
  const activeMessageSoundDef = getMessageSoundById(resolved.messageSoundId);

  return (
    <div
      role="dialog"
      aria-label={`Chat settings for ${peerName}`}
      className="animate-popover-enter fixed inset-x-3 top-24 z-50 max-h-[calc(100dvh-7rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900 sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-80 sm:max-h-[75dvh]"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
            <h3 className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
              Chat Settings
            </h3>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
            {peerName} · <span className="font-mono tabular-nums">{peerCode}</span>
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {customCount > 0 && (
            <button
              type="button"
              onClick={onResetChatSettings}
              title="Reset this chat back to App Settings defaults"
              className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-blue-600 transition-colors hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/50 whitespace-nowrap"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Chat Settings"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Controls */}
      <div className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
        {onTogglePin && (
          <SettingSwitchRow
            label="Pin Chat to Top"
            description="Keep this conversation pinned at the top of your sidebar"
            checked={isPinned}
            badgeText={isPinned ? 'Pinned' : undefined}
            onToggle={onTogglePin}
          />
        )}
        {categoryOptions && onChangeCategory && (
          <div className="space-y-1.5 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="chat-settings-category-select"
                className="text-xs font-semibold text-slate-800 dark:text-slate-100"
              >
                Category
              </label>
              {onOpenManageCategories && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenManageCategories();
                  }}
                  className="text-[11px] font-semibold text-blue-600 hover:underline dark:text-blue-400"
                >
                  Manage
                </button>
              )}
            </div>
            <select
              id="chat-settings-category-select"
              value={selectedCategoryId ?? ''}
              onChange={(e) => onChangeCategory(e.target.value ? e.target.value : null)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="">Uncategorized</option>
              {categoryOptions.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <SettingSwitchRow
          label="Compact Mode"
          description="Tighter bubble spacing in this chat"
          checked={resolved.compactMode}
          badgeText={override?.compactMode !== undefined ? 'Custom' : undefined}
          onToggle={() => onUpdateChatSetting('compactMode', !resolved.compactMode)}
        />

        <div className="space-y-2.5 py-2.5">
          {(() => {
            const popoverIsDark =
              typeof document !== 'undefined' &&
              document.documentElement.classList.contains('dark');
            const hasGradientOverride =
              override?.bubbleGradientEnabled !== undefined ||
              override?.bubbleGradientId !== undefined ||
              override?.bubbleGradientApplyTo !== undefined ||
              override?.bubbleGradientBrightness !== undefined;
            const applyChatGradientOverride = (
              updates: Partial<
                Pick<
                  ChatPreferencesOverride,
                  | 'bubbleGradientEnabled'
                  | 'bubbleGradientId'
                  | 'bubbleGradientApplyTo'
                  | 'bubbleGradientBrightness'
                >
              >
            ) => {
              const nextEnabled =
                updates.bubbleGradientEnabled ?? resolved.bubbleGradientEnabled;
              const nextId = updates.bubbleGradientId ?? resolved.bubbleGradientId;
              const nextApplyTo =
                updates.bubbleGradientApplyTo ?? resolved.bubbleGradientApplyTo;
              const nextBrightness = clampBubbleGradientBrightness(
                updates.bubbleGradientBrightness ?? resolved.bubbleGradientBrightness
              );
              onUpdateChatSetting('bubbleGradientEnabled', nextEnabled);
              onUpdateChatSetting('bubbleGradientId', nextId);
              onUpdateChatSetting('bubbleGradientApplyTo', nextApplyTo);
              onUpdateChatSetting('bubbleGradientBrightness', nextBrightness);
            };
            return (
              <>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                        Bubble Gradient
                      </span>
                      {hasGradientOverride && (
                        <span className="text-[10px] font-medium text-blue-600 dark:text-blue-400">
                          This Chat
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {hasGradientOverride
                        ? 'Custom gradient just for this chat'
                        : 'Following whole-app default'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={resolved.bubbleGradientEnabled}
                    aria-label="Toggle bubble gradient for this chat"
                    onClick={() =>
                      applyChatGradientOverride({
                        bubbleGradientEnabled: !resolved.bubbleGradientEnabled,
                      })
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors ${
                      resolved.bubbleGradientEnabled
                        ? 'bg-blue-600'
                        : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                        resolved.bubbleGradientEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    Scope
                  </span>
                  <div
                    role="group"
                    aria-label="Bubble gradient scope"
                    className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800 shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onClearChatSetting?.('bubbleGradientEnabled');
                        onClearChatSetting?.('bubbleGradientId');
                        onClearChatSetting?.('bubbleGradientApplyTo');
                        onClearChatSetting?.('bubbleGradientBrightness');
                      }}
                      aria-pressed={!hasGradientOverride}
                      className={`min-h-[26px] rounded-md px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        !hasGradientOverride
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                          : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      Whole App
                    </button>
                    <button
                      type="button"
                      onClick={() => applyChatGradientOverride({})}
                      aria-pressed={hasGradientOverride}
                      className={`min-h-[26px] rounded-md px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        hasGradientOverride
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                          : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      This Chat
                    </button>
                  </div>
                </div>

                <div
                  className={`space-y-2 transition-opacity ${
                    resolved.bubbleGradientEnabled ? '' : 'opacity-55'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      Apply To
                    </span>
                    <div
                      role="group"
                      aria-label="Which bubbles in this chat get the gradient"
                      className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800 shrink-0"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          applyChatGradientOverride({ bubbleGradientApplyTo: 'all' })
                        }
                        aria-pressed={resolved.bubbleGradientApplyTo === 'all'}
                        className={`min-h-[26px] rounded-md px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                          resolved.bubbleGradientApplyTo === 'all'
                            ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                            : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                        }`}
                      >
                        Every Bubble
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          applyChatGradientOverride({ bubbleGradientApplyTo: 'mine' })
                        }
                        aria-pressed={resolved.bubbleGradientApplyTo === 'mine'}
                        className={`min-h-[26px] rounded-md px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                          resolved.bubbleGradientApplyTo === 'mine'
                            ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                            : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                        }`}
                      >
                        Sent Only
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    {BUBBLE_GRADIENT_THEMES.map((theme) => {
                      const isSelected =
                        resolved.bubbleGradientEnabled &&
                        resolved.bubbleGradientId === theme.id;
                      return (
                        <button
                          key={theme.id}
                          type="button"
                          onClick={() =>
                            applyChatGradientOverride({
                              bubbleGradientEnabled: true,
                              bubbleGradientId: theme.id,
                            })
                          }
                          aria-pressed={isSelected}
                          className={`flex min-w-0 flex-col items-center gap-1 rounded-xl border p-1.5 text-center transition-colors ${
                            isSelected
                              ? 'border-blue-500 bg-blue-50/45 ring-2 ring-blue-500/20 dark:border-blue-400 dark:bg-blue-950/35'
                              : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800/70'
                          }`}
                        >
                          <span
                            className="h-4 w-full rounded-lg border"
                            style={(() => {
                              const v = getBubbleGradientVisualStyle(
                                theme.id,
                                resolved.bubbleGradientBrightness,
                                { isDark: popoverIsDark }
                              );
                              return {
                                backgroundColor: v.backgroundColor,
                                backgroundImage: v.backgroundImage,
                                borderColor: v.borderColor,
                                boxShadow: v.boxShadow,
                              };
                            })()}
                          />
                          <span className="max-w-full truncate text-[10px] font-semibold text-slate-700 dark:text-slate-200">
                            {theme.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/75 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-950/50">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`chat-gradient-brightness-${peerCode}`}
                        className="text-[10px] font-semibold text-slate-700 dark:text-slate-200"
                      >
                        Brightness
                      </label>
                      <span className="font-mono text-[10px] font-semibold text-slate-500 tabular-nums dark:text-slate-400">
                        {getBubbleGradientBrightnessLabel(resolved.bubbleGradientBrightness)} ·{' '}
                        {clampBubbleGradientBrightness(resolved.bubbleGradientBrightness)}%
                      </span>
                    </div>
                    <input
                      id={`chat-gradient-brightness-${peerCode}`}
                      type="range"
                      min={MIN_BUBBLE_GRADIENT_BRIGHTNESS}
                      max={MAX_BUBBLE_GRADIENT_BRIGHTNESS}
                      step={1}
                      value={clampBubbleGradientBrightness(resolved.bubbleGradientBrightness)}
                      onChange={(e) =>
                        applyChatGradientOverride({
                          bubbleGradientEnabled: true,
                          bubbleGradientBrightness: clampBubbleGradientBrightness(e.target.value),
                        })
                      }
                      aria-label="Gradient brightness for this chat"
                      style={{
                        background: getBubbleGradientSliderTrackCss(resolved.bubbleGradientId),
                      }}
                      className="gradient-brightness-slider w-full cursor-pointer border border-black/10 dark:border-white/15"
                    />
                    <div className="flex items-center justify-between text-[9px] font-medium text-slate-400 dark:text-slate-500">
                      <span>Metallic</span>
                      <span>Vibrant</span>
                    </div>
                  </div>
                </div>
              </>
            );
          })()}
        </div>

        <SettingSwitchRow
          label="Hold Spacebar to Talk"
          description="Hold Space to record a voice note here"
          checked={resolved.holdSpaceToRecord}
          badgeText={override?.holdSpaceToRecord !== undefined ? 'Custom' : undefined}
          onToggle={() =>
            onUpdateChatSetting('holdSpaceToRecord', !resolved.holdSpaceToRecord)
          }
        />

        <SettingSwitchRow
          label="Ask Before Spacebar Voice"
          description="Confirm before recording starts on Space"
          checked={resolved.askBeforeSpaceRecord}
          disabled={!resolved.holdSpaceToRecord}
          badgeText={override?.askBeforeSpaceRecord !== undefined ? 'Custom' : undefined}
          onToggle={() =>
            onUpdateChatSetting('askBeforeSpaceRecord', !resolved.askBeforeSpaceRecord)
          }
        />

        <div className="flex items-center justify-between gap-3 py-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                Voice Lines
              </span>
              {override?.voiceVisualizerStyle !== undefined && (
                <span className="text-[10px] font-medium text-blue-600 dark:text-blue-400">
                  Custom
                </span>
              )}
            </div>
          </div>
          <div
            role="group"
            aria-label="Chat voice visualizer style"
            className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800 shrink-0"
          >
            <button
              type="button"
              onClick={() => onUpdateChatSetting('voiceVisualizerStyle', 'wave')}
              aria-pressed={resolved.voiceVisualizerStyle === 'wave'}
              className={`min-h-[30px] rounded-md px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                resolved.voiceVisualizerStyle === 'wave'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Wave
            </button>
            <button
              type="button"
              onClick={() => onUpdateChatSetting('voiceVisualizerStyle', 'lines')}
              aria-pressed={resolved.voiceVisualizerStyle === 'lines'}
              className={`min-h-[30px] rounded-md px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                resolved.voiceVisualizerStyle === 'lines'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Lines
            </button>
          </div>
        </div>

        <div className="space-y-1.5 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <label
                htmlFor="chat-voice-density-slider"
                className="text-xs font-semibold text-slate-800 dark:text-slate-100"
              >
                Line Density
              </label>
              {override?.voiceLineDensity !== undefined && (
                <span className="text-[10px] font-medium text-blue-600 dark:text-blue-400">
                  Custom
                </span>
              )}
            </div>
            <span className="font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
              {resolved.voiceLineDensity}
            </span>
          </div>
          <input
            id="chat-voice-density-slider"
            type="range"
            min={MIN_VOICE_LINE_DENSITY}
            max={MAX_VOICE_LINE_DENSITY}
            step={2}
            value={resolved.voiceLineDensity}
            onChange={(e) =>
              onUpdateChatSetting('voiceLineDensity', clampVoiceLineDensity(Number(e.target.value)))
            }
            aria-label="Chat voice message line density"
            className="h-2 w-full cursor-pointer accent-blue-600"
          />
        </div>

        <SettingSwitchRow
          label="Voice Transcription"
          description="Speech-to-text transcription while listening in this chat"
          checked={resolved.liveVoiceCaptions}
          badgeText={override?.liveVoiceCaptions !== undefined ? 'Custom' : undefined}
          onToggle={() =>
            onUpdateChatSetting('liveVoiceCaptions', !resolved.liveVoiceCaptions)
          }
        />

        <SettingSwitchRow
          label="Show PFP When Video Is Off"
          description="Display your profile picture in calls here"
          checked={resolved.showPfpWhenVideoOff}
          badgeText={override?.showPfpWhenVideoOff !== undefined ? 'Custom' : undefined}
          onToggle={() =>
            onUpdateChatSetting('showPfpWhenVideoOff', !resolved.showPfpWhenVideoOff)
          }
        />

        <SettingSwitchRow
          label="Mini on Switch"
          description="Auto-minimize video calls when switching apps"
          checked={resolved.autoMinimizeOnSwitch}
          badgeText={override?.autoMinimizeOnSwitch !== undefined ? 'Custom' : undefined}
          onToggle={() =>
            onUpdateChatSetting('autoMinimizeOnSwitch', !resolved.autoMinimizeOnSwitch)
          }
        />

        <SettingSwitchRow
          label="Keep Voice Bar on Switch"
          description="Float minimized voice bar across browser tabs and apps"
          checked={resolved.keepVoiceBarOnSwitch}
          badgeText={override?.keepVoiceBarOnSwitch !== undefined ? 'Custom' : undefined}
          onToggle={() =>
            onUpdateChatSetting('keepVoiceBarOnSwitch', !resolved.keepVoiceBarOnSwitch)
          }
        />

        <SettingSwitchRow
          label="Call Push Notifications"
          description="Send browser push alerts when calls arrive from this chat"
          checked={resolved.callPushNotifications}
          badgeText={override?.callPushNotifications !== undefined ? 'Custom' : undefined}
          onToggle={() => {
            const next = !resolved.callPushNotifications;
            onUpdateChatSetting('callPushNotifications', next);
            if (next && getCallNotificationPermission() === 'default') {
              void requestCallNotificationPermission().then((res) => {
                if (res === 'granted') {
                  void ensureCallNotificationServiceWorker();
                }
              });
            }
          }}
        />

        <SettingSwitchRow
          label="Guard Mode"
          description={
            override?.shoulderSurfingGuard === undefined && appGuardModeEnabled
              ? 'Enabled across all chats · switch off here to pause in this chat'
              : 'Use webcam locally to alert if someone peeks at your screen in this chat'
          }
          checked={resolved.shoulderSurfingGuard}
          badgeText={
            override?.shoulderSurfingGuard !== undefined
              ? 'Custom'
              : appGuardModeEnabled
              ? 'All Chats'
              : undefined
          }
          onToggle={() => {
            const nextEnabled = !resolved.shoulderSurfingGuard;
            if (nextEnabled && onRequestToggleGuardMode) {
              onRequestToggleGuardMode(true);
            } else if (!nextEnabled && onRequestToggleGuardMode) {
              onRequestToggleGuardMode(false);
            } else {
              onUpdateChatSetting('shoulderSurfingGuard', nextEnabled);
            }
          }}
        />

        <div className="flex items-center justify-between gap-3 py-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                Quick Replies
              </span>
              {override?.quickMessagesMode !== undefined && (
                <span className="text-[10px] font-medium text-blue-600 dark:text-blue-400">
                  Custom
                </span>
              )}
            </div>
          </div>
          <div
            role="group"
            aria-label="Chat quick messages view"
            className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800 shrink-0"
          >
            <button
              type="button"
              onClick={() => onUpdateChatSetting('quickMessagesMode', 'wheel')}
              aria-pressed={resolved.quickMessagesMode === 'wheel'}
              className={`min-h-[30px] rounded-md px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                resolved.quickMessagesMode === 'wheel'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Wheel
            </button>
            <button
              type="button"
              onClick={() => onUpdateChatSetting('quickMessagesMode', 'buttons')}
              aria-pressed={resolved.quickMessagesMode === 'buttons'}
              className={`min-h-[30px] rounded-md px-2.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                resolved.quickMessagesMode === 'buttons'
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-slate-100'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Buttons
            </button>
          </div>
        </div>
        <div className="py-2.5">
          <div className="mb-1 text-[11px] text-slate-500 dark:text-slate-400">
            Ringtone for this chat ({activeRingtoneDef.name})
          </div>
          <RingtoneLibraryPanel
            compact
            selectedRingtoneId={resolved.ringtoneId}
            volume={resolved.ringtoneVolume}
            isCustomized={override?.ringtoneId !== undefined}
            onSelectRingtone={(id) => onUpdateChatSetting('ringtoneId', id)}
            onResetOverride={
              override?.ringtoneId !== undefined && onClearChatSetting
                ? () => onClearChatSetting('ringtoneId')
                : undefined
            }
          />
        </div>
        <div className="py-2.5">
          <div className="mb-1 text-[11px] text-slate-500 dark:text-slate-400">
            Message sound for this chat ({activeMessageSoundDef.name})
          </div>
          <MessageSoundLibraryPanel
            compact
            selectedSoundId={resolved.messageSoundId}
            volume={resolved.messageSoundVolume}
            isCustomized={override?.messageSoundId !== undefined}
            onSelectSound={(id) => onUpdateChatSetting('messageSoundId', id)}
            onResetOverride={
              override?.messageSoundId !== undefined && onClearChatSetting
                ? () => onClearChatSetting('messageSoundId')
                : undefined
            }
          />
        </div>
        <div className="py-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                <Download className="h-3.5 w-3.5 shrink-0 text-slate-500 dark:text-slate-400" />
                <span>Export Conversation</span>
              </span>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {messageCount === 0
                  ? 'No messages to export yet'
                  : `${messageCount} ${messageCount === 1 ? 'message' : 'messages'} available`}
              </p>
            </div>
            {exportedFormat && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                <Check className="h-3 w-3" />
                <span>{exportedFormat.toUpperCase()} saved</span>
              </span>
            )}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={messageCount === 0}
              onClick={() => {
                onExportHistory('json');
                setExportedFormat('json');
                window.setTimeout(() => setExportedFormat(null), 2000);
              }}
              aria-label="Export conversation as JSON"
              className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              <FileJson className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
              <span>Export JSON</span>
            </button>
            <button
              type="button"
              disabled={messageCount === 0}
              onClick={() => {
                onExportHistory('txt');
                setExportedFormat('txt');
                window.setTimeout(() => setExportedFormat(null), 2000);
              }}
              aria-label="Export conversation as text file"
              className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>Export Text</span>
            </button>
          </div>
        </div>
        {onToggleBlock && (
          <div className="pt-2.5">
            <button
              type="button"
              onClick={() => {
                onToggleBlock();
                onClose();
              }}
              className={`inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                isBlocked
                  ? 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700'
                  : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70'
              }`}
            >
              <Ban className="h-3.5 w-3.5 shrink-0" />
              <span>{isBlocked ? `Unblock ${peerCode}` : `Block Number ${peerCode}`}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
