import {
  ACCENT_THEME_PRESETS,
  clampAccentHue,
  DEFAULT_ACCENT_COLOR_ID,
  DEFAULT_ACCENT_CUSTOM_HUE,
  getAccentThemeLabel,
  sanitizeAccentColorId,
  type AccentColorId,
} from './accentThemes';
import {
  clampBubbleGradientBrightness,
  DEFAULT_BUBBLE_GRADIENT_APPLY_TO,
  DEFAULT_BUBBLE_GRADIENT_BRIGHTNESS,
  DEFAULT_BUBBLE_GRADIENT_ID,
  getBubbleGradientBrightnessLabel,
  getBubbleGradientTheme,
  getBubbleGradientVisualStyle,
  sanitizeBubbleGradientApplyTo,
  sanitizeBubbleGradientId,
  type BubbleGradientApplyTo,
  type BubbleGradientId,
} from './bubbleThemes';

export interface ThemePaletteSnapshot {
  isDark: boolean;
  accentColorId: AccentColorId;
  accentCustomHue: number;
  bubbleGradientEnabled: boolean;
  bubbleGradientId: BubbleGradientId;
  bubbleGradientApplyTo: BubbleGradientApplyTo;
  bubbleGradientBrightness: number;
  doodleHue: number;
  doodleSaturation: number;
}

export interface BuiltinThemePalette {
  id: string;
  name: string;
  description: string;
  snapshot: ThemePaletteSnapshot;
}

export interface CustomThemePalette {
  id: string;
  name: string;
  snapshot: ThemePaletteSnapshot;
  createdAt: number;
  updatedAt: number;
}

export const CUSTOM_THEMES_STORAGE_KEY = 'chatterlite_custom_themes_v1';
export const MAX_CUSTOM_THEMES = 12;
export const MAX_THEME_NAME_LENGTH = 28;

export const DEFAULT_THEME_SNAPSHOT: ThemePaletteSnapshot = {
  isDark: false,
  accentColorId: DEFAULT_ACCENT_COLOR_ID,
  accentCustomHue: DEFAULT_ACCENT_CUSTOM_HUE,
  bubbleGradientEnabled: false,
  bubbleGradientId: DEFAULT_BUBBLE_GRADIENT_ID,
  bubbleGradientApplyTo: DEFAULT_BUBBLE_GRADIENT_APPLY_TO,
  bubbleGradientBrightness: DEFAULT_BUBBLE_GRADIENT_BRIGHTNESS,
  doodleHue: 215,
  doodleSaturation: 45,
};

export const BUILTIN_THEME_PALETTES: readonly BuiltinThemePalette[] = [
  {
    id: 'ocean-daylight',
    name: 'Ocean Daylight',
    description: 'Clean blue light',
    snapshot: {
      isDark: false,
      accentColorId: 'blue',
      accentCustomHue: 218,
      bubbleGradientEnabled: false,
      bubbleGradientId: 'night_sky',
      bubbleGradientApplyTo: 'mine',
      bubbleGradientBrightness: DEFAULT_BUBBLE_GRADIENT_BRIGHTNESS,
      doodleHue: 215,
      doodleSaturation: 45,
    },
  },
  {
    id: 'midnight-indigo',
    name: 'Midnight Indigo',
    description: 'Deep slate dark',
    snapshot: {
      isDark: true,
      accentColorId: 'indigo',
      accentCustomHue: 245,
      bubbleGradientEnabled: false,
      bubbleGradientId: 'night_sky',
      bubbleGradientApplyTo: 'mine',
      bubbleGradientBrightness: DEFAULT_BUBBLE_GRADIENT_BRIGHTNESS,
      doodleHue: 238,
      doodleSaturation: 44,
    },
  },
  {
    id: 'botanical-moss',
    name: 'Botanical Moss',
    description: 'Emerald + moss tint',
    snapshot: {
      isDark: false,
      accentColorId: 'emerald',
      accentCustomHue: 152,
      bubbleGradientEnabled: true,
      bubbleGradientId: 'moss',
      bubbleGradientApplyTo: 'mine',
      bubbleGradientBrightness: 56,
      doodleHue: 145,
      doodleSaturation: 48,
    },
  },
  {
    id: 'twilight-glow',
    name: 'Twilight Glow',
    description: 'Violet + vibrant sky',
    snapshot: {
      isDark: true,
      accentColorId: 'violet',
      accentCustomHue: 274,
      bubbleGradientEnabled: true,
      bubbleGradientId: 'night_sky',
      bubbleGradientApplyTo: 'all',
      bubbleGradientBrightness: 46,
      doodleHue: 278,
      doodleSaturation: 58,
    },
  },
  {
    id: 'sunset-ember',
    name: 'Sunset Ember',
    description: 'Metallic ember sheen',
    snapshot: {
      isDark: true,
      accentColorId: 'amber',
      accentCustomHue: 28,
      bubbleGradientEnabled: true,
      bubbleGradientId: 'ember',
      bubbleGradientApplyTo: 'mine',
      bubbleGradientBrightness: 16,
      doodleHue: 24,
      doodleSaturation: 66,
    },
  },
  {
    id: 'sakura-mist',
    name: 'Sakura Mist',
    description: 'Rose + bright pastel',
    snapshot: {
      isDark: false,
      accentColorId: 'rose',
      accentCustomHue: 344,
      bubbleGradientEnabled: true,
      bubbleGradientId: 'night_sky',
      bubbleGradientApplyTo: 'mine',
      bubbleGradientBrightness: 76,
      doodleHue: 340,
      doodleSaturation: 54,
    },
  },
  {
    id: 'nordic-teal',
    name: 'Nordic Teal',
    description: 'Calm teal dark',
    snapshot: {
      isDark: true,
      accentColorId: 'teal',
      accentCustomHue: 180,
      bubbleGradientEnabled: false,
      bubbleGradientId: 'moss',
      bubbleGradientApplyTo: 'mine',
      bubbleGradientBrightness: DEFAULT_BUBBLE_GRADIENT_BRIGHTNESS,
      doodleHue: 178,
      doodleSaturation: 44,
    },
  },
  {
    id: 'paper-graphite',
    name: 'Paper Graphite',
    description: 'Minimal monochrome',
    snapshot: {
      isDark: false,
      accentColorId: 'slate',
      accentCustomHue: 220,
      bubbleGradientEnabled: false,
      bubbleGradientId: 'night_sky',
      bubbleGradientApplyTo: 'mine',
      bubbleGradientBrightness: DEFAULT_BUBBLE_GRADIENT_BRIGHTNESS,
      doodleHue: 220,
      doodleSaturation: 16,
    },
  },
] as const;

function clampDoodleHue(value: unknown, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(360, Math.round(num)));
}

function clampDoodleSaturation(value: unknown, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

export function sanitizeThemeName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_THEME_NAME_LENGTH);
}

export function sanitizeThemeSnapshot(
  raw: unknown,
  fallback: ThemePaletteSnapshot = DEFAULT_THEME_SNAPSHOT
): ThemePaletteSnapshot {
  if (!raw || typeof raw !== 'object') {
    return { ...fallback };
  }
  const obj = raw as Record<string, unknown>;
  const accentColorId =
    obj.accentColorId !== undefined
      ? sanitizeAccentColorId(obj.accentColorId)
      : fallback.accentColorId;
  const accentCustomHue =
    obj.accentCustomHue !== undefined
      ? clampAccentHue(Number(obj.accentCustomHue))
      : fallback.accentCustomHue;
  return {
    isDark: typeof obj.isDark === 'boolean' ? obj.isDark : fallback.isDark,
    accentColorId,
    accentCustomHue,
    bubbleGradientEnabled:
      typeof obj.bubbleGradientEnabled === 'boolean'
        ? obj.bubbleGradientEnabled
        : fallback.bubbleGradientEnabled,
    bubbleGradientId:
      obj.bubbleGradientId !== undefined
        ? sanitizeBubbleGradientId(obj.bubbleGradientId)
        : fallback.bubbleGradientId,
    bubbleGradientApplyTo:
      obj.bubbleGradientApplyTo !== undefined
        ? sanitizeBubbleGradientApplyTo(obj.bubbleGradientApplyTo)
        : fallback.bubbleGradientApplyTo,
    bubbleGradientBrightness:
      obj.bubbleGradientBrightness !== undefined
        ? clampBubbleGradientBrightness(obj.bubbleGradientBrightness)
        : fallback.bubbleGradientBrightness,
    doodleHue:
      obj.doodleHue !== undefined
        ? clampDoodleHue(obj.doodleHue, fallback.doodleHue)
        : fallback.doodleHue,
    doodleSaturation:
      obj.doodleSaturation !== undefined
        ? clampDoodleSaturation(obj.doodleSaturation, fallback.doodleSaturation)
        : fallback.doodleSaturation,
  };
}

export function sanitizeCustomTheme(raw: unknown): CustomThemePalette | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || !obj.id.trim()) return null;
  if (typeof obj.name !== 'string') return null;
  const name = sanitizeThemeName(obj.name);
  if (!name) return null;
  const now = Date.now();
  return {
    id: obj.id.trim(),
    name,
    snapshot: sanitizeThemeSnapshot(obj.snapshot),
    createdAt: Number.isFinite(Number(obj.createdAt)) ? Number(obj.createdAt) : now,
    updatedAt: Number.isFinite(Number(obj.updatedAt)) ? Number(obj.updatedAt) : now,
  };
}

export function loadCustomThemes(): CustomThemePalette[] {
  try {
    const raw = localStorage.getItem(CUSTOM_THEMES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: CustomThemePalette[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      const clean = sanitizeCustomTheme(item);
      if (clean && !seen.has(clean.id)) {
        seen.add(clean.id);
        out.push(clean);
      }
      if (out.length >= MAX_CUSTOM_THEMES) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function saveCustomThemes(themes: readonly CustomThemePalette[]): void {
  try {
    localStorage.setItem(
      CUSTOM_THEMES_STORAGE_KEY,
      JSON.stringify(themes.slice(0, MAX_CUSTOM_THEMES))
    );
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function generateCustomThemeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `theme_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `theme_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createCustomTheme(
  rawName: string,
  snapshot: ThemePaletteSnapshot
): CustomThemePalette | null {
  const name = sanitizeThemeName(rawName);
  if (!name) return null;
  const now = Date.now();
  return {
    id: generateCustomThemeId(),
    name,
    snapshot: sanitizeThemeSnapshot(snapshot),
    createdAt: now,
    updatedAt: now,
  };
}

export function addCustomTheme(
  themes: readonly CustomThemePalette[],
  theme: CustomThemePalette
): CustomThemePalette[] {
  const next = [theme, ...themes.filter((t) => t.id !== theme.id)].slice(0, MAX_CUSTOM_THEMES);
  saveCustomThemes(next);
  return next;
}

export function renameCustomTheme(
  themes: readonly CustomThemePalette[],
  id: string,
  rawName: string
): CustomThemePalette[] | null {
  const name = sanitizeThemeName(rawName);
  if (!name) return null;
  const now = Date.now();
  const next = themes.map((t) => (t.id === id ? { ...t, name, updatedAt: now } : t));
  saveCustomThemes(next);
  return next;
}

export function updateCustomThemeSnapshot(
  themes: readonly CustomThemePalette[],
  id: string,
  snapshot: ThemePaletteSnapshot
): CustomThemePalette[] {
  const cleanSnapshot = sanitizeThemeSnapshot(snapshot);
  const now = Date.now();
  const next = themes.map((t) =>
    t.id === id ? { ...t, snapshot: cleanSnapshot, updatedAt: now } : t
  );
  saveCustomThemes(next);
  return next;
}

export function deleteCustomTheme(
  themes: readonly CustomThemePalette[],
  id: string
): CustomThemePalette[] {
  const next = themes.filter((t) => t.id !== id);
  saveCustomThemes(next);
  return next;
}

export function matchesThemeSnapshot(
  current: ThemePaletteSnapshot,
  target: ThemePaletteSnapshot
): boolean {
  if (current.isDark !== target.isDark) return false;
  if (current.accentColorId !== target.accentColorId) return false;
  if (
    current.accentColorId === 'custom' &&
    clampAccentHue(current.accentCustomHue) !== clampAccentHue(target.accentCustomHue)
  ) {
    return false;
  }
  if (current.bubbleGradientEnabled !== target.bubbleGradientEnabled) return false;
  if (current.bubbleGradientEnabled) {
    if (current.bubbleGradientId !== target.bubbleGradientId) return false;
    if (current.bubbleGradientApplyTo !== target.bubbleGradientApplyTo) return false;
    if (
      clampBubbleGradientBrightness(current.bubbleGradientBrightness) !==
      clampBubbleGradientBrightness(target.bubbleGradientBrightness)
    ) {
      return false;
    }
  }
  return true;
}

export function getAccentPreviewCss(snapshot: ThemePaletteSnapshot): string {
  if (snapshot.accentColorId === 'custom') {
    const h = clampAccentHue(snapshot.accentCustomHue);
    return `oklch(54% 0.19 ${h})`;
  }
  return (
    ACCENT_THEME_PRESETS.find((p) => p.id === snapshot.accentColorId)?.swatchHex ?? '#2563eb'
  );
}

export function getGradientPreviewCss(
  gradientId: BubbleGradientId,
  isDark: boolean,
  brightness = DEFAULT_BUBBLE_GRADIENT_BRIGHTNESS
): string {
  return getBubbleGradientVisualStyle(gradientId, brightness, { isDark }).backgroundImage;
}

export function describeThemeSnapshot(snapshot: ThemePaletteSnapshot): string {
  const mode = snapshot.isDark ? 'Dark' : 'Light';
  const accent = getAccentThemeLabel(snapshot.accentColorId, snapshot.accentCustomHue);
  if (!snapshot.bubbleGradientEnabled) {
    return `${mode} · ${accent}`;
  }
  const grad = getBubbleGradientTheme(snapshot.bubbleGradientId).name;
  const finish = getBubbleGradientBrightnessLabel(snapshot.bubbleGradientBrightness);
  return `${mode} · ${accent} · ${grad} (${finish})`;
}
