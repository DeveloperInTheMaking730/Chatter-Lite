export type AccentColorId =
  | 'blue'
  | 'indigo'
  | 'violet'
  | 'rose'
  | 'amber'
  | 'emerald'
  | 'teal'
  | 'slate'
  | 'custom';

export const ACCENT_SHADES = [
  '50',
  '100',
  '200',
  '300',
  '400',
  '500',
  '600',
  '700',
  '800',
  '900',
  '950',
] as const;

export type AccentShade = (typeof ACCENT_SHADES)[number];
export type AccentScale = Record<AccentShade, string>;

export interface AccentThemePreset {
  id: Exclude<AccentColorId, 'custom'>;
  name: string;
  swatchHex: string;
  previewClass: string;
  /** Empty for 'blue' so Tailwind's native --color-blue-* tokens remain active. */
  scale: AccentScale | null;
}

export const ACCENT_COLOR_STORAGE_KEY = 'chatterlite_accent_color_v1';
export const ACCENT_CUSTOM_HUE_STORAGE_KEY = 'chatterlite_accent_custom_hue_v1';
export const ACCENT_CHANGE_EVENT = 'chatterlite-accent-changed';

export const DEFAULT_ACCENT_COLOR_ID: AccentColorId = 'blue';
export const DEFAULT_ACCENT_CUSTOM_HUE = 262;
export const MIN_ACCENT_HUE = 0;
export const MAX_ACCENT_HUE = 360;

export const ACCENT_THEME_PRESETS: readonly AccentThemePreset[] = [
  {
    id: 'blue',
    name: 'Blue',
    swatchHex: '#2563eb',
    previewClass: 'bg-gradient-to-br from-sky-400 to-blue-600',
    scale: null,
  },
  {
    id: 'indigo',
    name: 'Indigo',
    swatchHex: '#4f46e5',
    previewClass: 'bg-gradient-to-br from-indigo-400 to-indigo-700',
    scale: {
      '50': 'oklch(96.2% 0.018 272.314)',
      '100': 'oklch(93% 0.034 272.788)',
      '200': 'oklch(87% 0.065 274.039)',
      '300': 'oklch(78.5% 0.115 274.713)',
      '400': 'oklch(67.3% 0.182 276.935)',
      '500': 'oklch(58.5% 0.233 277.117)',
      '600': 'oklch(51.1% 0.262 276.966)',
      '700': 'oklch(45.7% 0.24 277.023)',
      '800': 'oklch(39.8% 0.195 277.366)',
      '900': 'oklch(35.9% 0.144 278.697)',
      '950': 'oklch(25.7% 0.09 281.288)',
    },
  },
  {
    id: 'violet',
    name: 'Violet',
    swatchHex: '#7c3aed',
    previewClass: 'bg-gradient-to-br from-fuchsia-400 to-violet-700',
    scale: {
      '50': 'oklch(96.9% 0.016 293.756)',
      '100': 'oklch(94.3% 0.029 294.588)',
      '200': 'oklch(89.4% 0.057 293.283)',
      '300': 'oklch(81.1% 0.111 293.571)',
      '400': 'oklch(70.2% 0.183 293.541)',
      '500': 'oklch(60.6% 0.25 292.717)',
      '600': 'oklch(54.1% 0.281 293.009)',
      '700': 'oklch(49.1% 0.27 292.581)',
      '800': 'oklch(43.2% 0.232 292.759)',
      '900': 'oklch(38% 0.189 293.745)',
      '950': 'oklch(28.3% 0.141 291.089)',
    },
  },
  {
    id: 'rose',
    name: 'Rose',
    swatchHex: '#e11d48',
    previewClass: 'bg-gradient-to-br from-pink-400 to-rose-600',
    scale: {
      '50': 'oklch(96.9% 0.015 12.422)',
      '100': 'oklch(94.1% 0.03 12.58)',
      '200': 'oklch(89.2% 0.058 10.001)',
      '300': 'oklch(81% 0.117 11.638)',
      '400': 'oklch(71.2% 0.194 13.428)',
      '500': 'oklch(64.5% 0.246 16.439)',
      '600': 'oklch(55.5% 0.245 17.585)',
      '700': 'oklch(49% 0.22 17.2)',
      '800': 'oklch(42.5% 0.185 16.9)',
      '900': 'oklch(37.5% 0.145 17.1)',
      '950': 'oklch(25.5% 0.105 16.6)',
    },
  },
  {
    id: 'amber',
    name: 'Amber',
    swatchHex: '#c2410c',
    previewClass: 'bg-gradient-to-br from-amber-400 to-orange-700',
    scale: {
      '50': 'oklch(98% 0.018 70)',
      '100': 'oklch(95.2% 0.042 68)',
      '200': 'oklch(90% 0.078 64)',
      '300': 'oklch(82.5% 0.13 58)',
      '400': 'oklch(72% 0.178 48)',
      '500': 'oklch(62% 0.19 42)',
      '600': 'oklch(52% 0.178 38)',
      '700': 'oklch(45.5% 0.158 36)',
      '800': 'oklch(39.5% 0.13 36)',
      '900': 'oklch(34.5% 0.1 38)',
      '950': 'oklch(24.5% 0.072 36)',
    },
  },
  {
    id: 'emerald',
    name: 'Emerald',
    swatchHex: '#047857',
    previewClass: 'bg-gradient-to-br from-emerald-400 to-green-700',
    scale: {
      '50': 'oklch(97.9% 0.021 166.113)',
      '100': 'oklch(95% 0.052 163.051)',
      '200': 'oklch(90.5% 0.093 164.15)',
      '300': 'oklch(84.5% 0.143 164.978)',
      '400': 'oklch(74% 0.17 162.48)',
      '500': 'oklch(61% 0.165 162.48)',
      '600': 'oklch(50.5% 0.145 163.225)',
      '700': 'oklch(44% 0.122 164)',
      '800': 'oklch(38% 0.098 165)',
      '900': 'oklch(33% 0.076 166)',
      '950': 'oklch(23.5% 0.052 166)',
    },
  },
  {
    id: 'teal',
    name: 'Teal',
    swatchHex: '#0f766e',
    previewClass: 'bg-gradient-to-br from-cyan-400 to-teal-700',
    scale: {
      '50': 'oklch(98.4% 0.014 180.72)',
      '100': 'oklch(95.3% 0.051 180.801)',
      '200': 'oklch(91% 0.096 180.426)',
      '300': 'oklch(85.5% 0.138 181.071)',
      '400': 'oklch(74% 0.142 182.503)',
      '500': 'oklch(62% 0.132 184.704)',
      '600': 'oklch(51% 0.114 188.216)',
      '700': 'oklch(44.5% 0.098 190)',
      '800': 'oklch(38.5% 0.082 192)',
      '900': 'oklch(33.5% 0.064 194)',
      '950': 'oklch(24% 0.044 196)',
    },
  },
  {
    id: 'slate',
    name: 'Graphite',
    swatchHex: '#334155',
    previewClass: 'bg-gradient-to-br from-slate-400 to-slate-800',
    scale: {
      '50': 'oklch(97.5% 0.005 255)',
      '100': 'oklch(94.5% 0.009 255)',
      '200': 'oklch(89% 0.016 255)',
      '300': 'oklch(80% 0.022 255)',
      '400': 'oklch(70% 0.026 255)',
      '500': 'oklch(55% 0.028 255)',
      '600': 'oklch(44% 0.028 255)',
      '700': 'oklch(36% 0.026 255)',
      '800': 'oklch(29% 0.022 255)',
      '900': 'oklch(23% 0.018 255)',
      '950': 'oklch(17% 0.014 255)',
    },
  },
] as const;

const ACCENT_ID_SET = new Set<string>([
  ...ACCENT_THEME_PRESETS.map((p) => p.id),
  'custom',
]);

export function clampAccentHue(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_ACCENT_CUSTOM_HUE;
  return Math.max(MIN_ACCENT_HUE, Math.min(MAX_ACCENT_HUE, Math.round(value)));
}

export function sanitizeAccentColorId(value: unknown): AccentColorId {
  if (typeof value === 'string' && ACCENT_ID_SET.has(value)) {
    return value as AccentColorId;
  }
  return DEFAULT_ACCENT_COLOR_ID;
}

/**
 * Generates a perceptually uniform OKLCH scale for any user-selected hue.
 * Shades 600/700 stay at L=0.50/0.43 so white button text stays legible on every hue.
 */
export function buildCustomAccentScale(hue: number): AccentScale {
  const h = clampAccentHue(hue);
  return {
    '50': `oklch(97.2% 0.018 ${h})`,
    '100': `oklch(93.8% 0.036 ${h})`,
    '200': `oklch(88.2% 0.068 ${h})`,
    '300': `oklch(80% 0.118 ${h})`,
    '400': `oklch(71.5% 0.165 ${h})`,
    '500': `oklch(60.5% 0.185 ${h})`,
    '600': `oklch(50% 0.175 ${h})`,
    '700': `oklch(43% 0.155 ${h})`,
    '800': `oklch(37% 0.128 ${h})`,
    '900': `oklch(32% 0.098 ${h})`,
    '950': `oklch(23.5% 0.068 ${h})`,
  };
}

export function getAccentThemeLabel(id: AccentColorId, customHue: number): string {
  if (id === 'custom') {
    return `Custom (${clampAccentHue(customHue)}°)`;
  }
  return ACCENT_THEME_PRESETS.find((p) => p.id === id)?.name ?? 'Blue';
}

export function resolveAccentScale(id: AccentColorId, customHue: number): AccentScale | null {
  if (id === 'custom') {
    return buildCustomAccentScale(customHue);
  }
  return ACCENT_THEME_PRESETS.find((p) => p.id === id)?.scale ?? null;
}

export function applyAccentThemeToDocument(id: AccentColorId, customHue: number): void {
  if (typeof document === 'undefined') return;
  const safeId = sanitizeAccentColorId(id);
  const safeHue = clampAccentHue(customHue);
  const root = document.documentElement;
  root.dataset.accent = safeId;

  const scale = resolveAccentScale(safeId, safeHue);
  if (!scale) {
    for (const shade of ACCENT_SHADES) {
      root.style.removeProperty(`--color-blue-${shade}`);
    }
    return;
  }

  for (const shade of ACCENT_SHADES) {
    root.style.setProperty(`--color-blue-${shade}`, scale[shade]);
  }
}

export function readInitialAccentSettings(): {
  accentColorId: AccentColorId;
  accentCustomHue: number;
} {
  try {
    const idRaw = localStorage.getItem(ACCENT_COLOR_STORAGE_KEY);
    const hueRaw = localStorage.getItem(ACCENT_CUSTOM_HUE_STORAGE_KEY);
    return {
      accentColorId: sanitizeAccentColorId(idRaw),
      accentCustomHue: hueRaw !== null ? clampAccentHue(Number(hueRaw)) : DEFAULT_ACCENT_CUSTOM_HUE,
    };
  } catch {
    return {
      accentColorId: DEFAULT_ACCENT_COLOR_ID,
      accentCustomHue: DEFAULT_ACCENT_CUSTOM_HUE,
    };
  }
}

export function initAccentTheme(): void {
  const { accentColorId, accentCustomHue } = readInitialAccentSettings();
  applyAccentThemeToDocument(accentColorId, accentCustomHue);
}
