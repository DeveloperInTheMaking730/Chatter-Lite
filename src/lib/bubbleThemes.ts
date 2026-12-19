export type BubbleGradientId = 'moss' | 'night_sky' | 'ember';
export type BubbleGradientApplyTo = 'mine' | 'all';

export interface BubbleGradientTheme {
  id: BubbleGradientId;
  name: string;
  description: string;
  bubbleClass: string;
  peerBubbleClass: string;
  previewClass: string;
  accentDotClass: string;
}

export const DEFAULT_BUBBLE_GRADIENT_ID: BubbleGradientId = 'night_sky';
export const DEFAULT_BUBBLE_GRADIENT_APPLY_TO: BubbleGradientApplyTo = 'all';
export const DEFAULT_BUBBLE_GRADIENT_BRIGHTNESS = 50;
export const MIN_BUBBLE_GRADIENT_BRIGHTNESS = 0;
export const MAX_BUBBLE_GRADIENT_BRIGHTNESS = 100;

export const BUBBLE_GRADIENT_THEMES: readonly BubbleGradientTheme[] = [
  {
    id: 'moss',
    name: 'Moss',
    description: 'Yellow to green',
    bubbleClass: 'bubble-frosted-mine bubble-frosted-moss border backdrop-blur-md',
    peerBubbleClass: 'bubble-frosted-peer bubble-frosted-moss-peer border backdrop-blur-md',
    previewClass:
      'bg-gradient-to-br from-yellow-200/85 via-lime-200/80 to-emerald-300/80 dark:from-yellow-700/60 dark:via-emerald-800/65 dark:to-green-900/75',
    accentDotClass: 'bg-gradient-to-br from-yellow-300 to-emerald-500',
  },
  {
    id: 'night_sky',
    name: 'Night Sky',
    description: 'Blue, pink & purple',
    bubbleClass: 'bubble-frosted-mine bubble-frosted-night-sky border backdrop-blur-md',
    peerBubbleClass: 'bubble-frosted-peer bubble-frosted-night-sky-peer border backdrop-blur-md',
    previewClass:
      'bg-gradient-to-br from-sky-200/85 via-pink-200/80 to-purple-300/85 dark:from-blue-800/65 dark:via-pink-800/55 dark:to-purple-900/75',
    accentDotClass: 'bg-gradient-to-br from-sky-400 via-pink-400 to-purple-500',
  },
  {
    id: 'ember',
    name: 'Ember',
    description: 'Orange to red',
    bubbleClass: 'bubble-frosted-mine bubble-frosted-ember border backdrop-blur-md',
    peerBubbleClass: 'bubble-frosted-peer bubble-frosted-ember-peer border backdrop-blur-md',
    previewClass:
      'bg-gradient-to-br from-amber-200/85 via-orange-200/85 to-rose-300/80 dark:from-amber-800/60 dark:via-orange-800/65 dark:to-red-900/75',
    accentDotClass: 'bg-gradient-to-br from-amber-400 via-orange-500 to-red-500',
  },
] as const;

const BUBBLE_GRADIENT_ID_SET = new Set<string>(BUBBLE_GRADIENT_THEMES.map((t) => t.id));

export function sanitizeBubbleGradientId(value: unknown): BubbleGradientId {
  if (typeof value === 'string' && BUBBLE_GRADIENT_ID_SET.has(value)) {
    return value as BubbleGradientId;
  }
  return DEFAULT_BUBBLE_GRADIENT_ID;
}

export function sanitizeBubbleGradientApplyTo(value: unknown): BubbleGradientApplyTo {
  return value === 'mine' ? 'mine' : 'all';
}

export function clampBubbleGradientBrightness(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_BUBBLE_GRADIENT_BRIGHTNESS;
  return Math.max(
    MIN_BUBBLE_GRADIENT_BRIGHTNESS,
    Math.min(MAX_BUBBLE_GRADIENT_BRIGHTNESS, Math.round(num))
  );
}

export function getBubbleGradientBrightnessLabel(brightness: number): string {
  const b = clampBubbleGradientBrightness(brightness);
  if (b <= 20) return 'Metallic';
  if (b <= 38) return 'Brushed';
  if (b <= 62) return 'Balanced';
  if (b <= 82) return 'Bright';
  return 'Vibrant';
}

export function getBubbleGradientTheme(id?: BubbleGradientId | null): BubbleGradientTheme {
  const safeId = sanitizeBubbleGradientId(id);
  return BUBBLE_GRADIENT_THEMES.find((t) => t.id === safeId) ?? BUBBLE_GRADIENT_THEMES[1];
}

type Rgb = readonly [number, number, number];
type Rgba = readonly [number, number, number, number];

interface GradientPaletteStops {
  /** Deep anodized metallic sheen (brightness = 0) */
  metallic: readonly [Rgb, Rgb, Rgb];
  /** Mid frosted tint for light mode (brightness = 50) */
  midLight: readonly [Rgb, Rgb, Rgb];
  /** Mid frosted tint for dark mode (brightness = 50) */
  midDark: readonly [Rgb, Rgb, Rgb];
  /** Bright smooth vibrant blend (brightness = 100) */
  vibrant: readonly [Rgb, Rgb, Rgb];
  /** Subtle glow/border accent rgb */
  accentRgb: Rgb;
  /** Specular tint rgb for dark metallic highlight */
  sheenRgb: Rgb;
}

const GRADIENT_STOPS: Record<BubbleGradientId, GradientPaletteStops> = {
  moss: {
    metallic: [
      [62, 54, 18],
      [25, 58, 36],
      [14, 46, 38],
    ],
    midLight: [
      [246, 241, 168],
      [204, 240, 146],
      [144, 228, 192],
    ],
    midDark: [
      [118, 98, 22],
      [48, 98, 42],
      [20, 88, 66],
    ],
    vibrant: [
      [254, 240, 102],
      [163, 238, 68],
      [52, 218, 158],
    ],
    accentRgb: [16, 185, 129],
    sheenRgb: [236, 252, 203],
  },
  night_sky: {
    metallic: [
      [22, 34, 68],
      [54, 24, 58],
      [34, 20, 62],
    ],
    midLight: [
      [202, 232, 253],
      [248, 194, 226],
      [222, 196, 253],
    ],
    midDark: [
      [36, 62, 132],
      [112, 30, 74],
      [78, 32, 124],
    ],
    vibrant: [
      [125, 211, 252],
      [249, 136, 204],
      [196, 142, 254],
    ],
    accentRgb: [168, 85, 247],
    sheenRgb: [233, 213, 255],
  },
  ember: {
    metallic: [
      [64, 34, 14],
      [74, 26, 16],
      [56, 18, 26],
    ],
    midLight: [
      [253, 234, 164],
      [253, 200, 142],
      [252, 184, 184],
    ],
    midDark: [
      [130, 62, 14],
      [134, 48, 18],
      [108, 26, 28],
    ],
    vibrant: [
      [254, 226, 86],
      [252, 152, 68],
      [252, 118, 138],
    ],
    accentRgb: [249, 115, 22],
    sheenRgb: [254, 215, 170],
  },
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [
    Math.round(lerp(a[0], b[0], t)),
    Math.round(lerp(a[1], b[1], t)),
    Math.round(lerp(a[2], b[2], t)),
  ];
}

function rgba([r, g, b]: Rgb, alpha: number): string {
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
}

function rgbaTuple(tuple: Rgba): string {
  return `rgba(${tuple[0]}, ${tuple[1]}, ${tuple[2]}, ${tuple[3].toFixed(3)})`;
}

/**
 * Determines whether text inside a gradient bubble should use light or dark ink
 * so readability stays crisp from dark metallic sheen (0) to bright vibrant (100).
 */
export function getBubbleGradientTone(
  brightness: number,
  isDark: boolean,
  isPeer = false
): 'light' | 'dark' {
  const b = clampBubbleGradientBrightness(brightness);
  if (b < 42) return 'dark';
  if (isDark && b < (isPeer ? 68 : 72)) return 'dark';
  return 'light';
}

export interface BubbleGradientVisualStyle {
  tone: 'light' | 'dark';
  backgroundColor: string;
  backgroundImage: string;
  borderColor: string;
  boxShadow: string;
  color: string;
}

export function getBubbleGradientVisualStyle(
  id: BubbleGradientId,
  brightness: number,
  options: { isDark: boolean; isPeer?: boolean }
): BubbleGradientVisualStyle {
  const safeId = sanitizeBubbleGradientId(id);
  const b = clampBubbleGradientBrightness(brightness);
  const isDark = options.isDark;
  const isPeer = Boolean(options.isPeer);
  const palette = GRADIENT_STOPS[safeId];
  const midStops = isDark ? palette.midDark : palette.midLight;
  const tone = getBubbleGradientTone(b, isDark, isPeer);

  let c0: Rgb;
  let c1: Rgb;
  let c2: Rgb;

  if (b <= 50) {
    const t = b / 50;
    c0 = lerpRgb(palette.metallic[0], midStops[0], t);
    c1 = lerpRgb(palette.metallic[1], midStops[1], t);
    c2 = lerpRgb(palette.metallic[2], midStops[2], t);
  } else {
    const t = (b - 50) / 50;
    c0 = lerpRgb(midStops[0], palette.vibrant[0], t);
    c1 = lerpRgb(midStops[1], palette.vibrant[1], t);
    c2 = lerpRgb(midStops[2], palette.vibrant[2], t);
  }

  // Keep metallic end crisp & rich, peer slightly softer at mid/high brightness
  const metallicStrength = Math.max(0, Math.min(1, (48 - b) / 48));
  const vibrantStrength = Math.max(0, Math.min(1, (b - 55) / 45));

  const fillAlpha = isPeer
    ? lerp(0.86, 0.72, (b / 100) * 0.6) + vibrantStrength * 0.14
    : lerp(0.95, 0.82, Math.sin((b / 100) * Math.PI) * 0.45) + vibrantStrength * 0.14;
  const clampedFillAlpha = Math.max(0.68, Math.min(0.98, fillAlpha));

  // Brushed diagonal metallic specular sheen fades away above balanced midpoint
  const sheenAlpha = metallicStrength * (isPeer ? 0.18 : 0.28);
  const baseGradient = `linear-gradient(135deg, ${rgba(c0, clampedFillAlpha)} 0%, ${rgba(
    c1,
    clampedFillAlpha * 0.96
  )} 50%, ${rgba(c2, clampedFillAlpha)} 100%)`;

  const backgroundImage =
    sheenAlpha > 0.01
      ? `linear-gradient(115deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0) 24%, ${rgba(
          palette.sheenRgb,
          sheenAlpha * 0.7
        )} 42%, rgba(255,255,255,${sheenAlpha.toFixed(3)}) 48%, rgba(255,255,255,${(
          sheenAlpha * 0.25
        ).toFixed(3)}) 55%, rgba(0,0,0,${(metallicStrength * 0.18).toFixed(3)}) 76%, rgba(255,255,255,0) 100%), ${baseGradient}`
      : vibrantStrength > 0.02
      ? `linear-gradient(180deg, rgba(255,255,255,${(vibrantStrength * 0.28).toFixed(
          3
        )}) 0%, rgba(255,255,255,0) 52%), ${baseGradient}`
      : baseGradient;

  const baseBg: Rgba =
    tone === 'dark'
      ? isDark
        ? [15, 23, 42, 0.9]
        : [15, 23, 42, 0.88]
      : [255, 255, 255, 0.88];

  const borderColor =
    metallicStrength > 0.15
      ? rgba(palette.sheenRgb, 0.22 + metallicStrength * 0.22)
      : tone === 'dark'
      ? rgba(palette.sheenRgb, 0.22)
      : rgba(palette.accentRgb, isPeer ? 0.24 : 0.34);

  const shadowAlpha = isPeer ? 0.14 : 0.24;
  const boxShadow =
    metallicStrength > 0.15
      ? `inset 0 1px 0 ${rgba(palette.sheenRgb, 0.32 * metallicStrength + 0.08)}, inset 0 -1px 0 rgba(0,0,0,${(
          0.42 * metallicStrength
        ).toFixed(3)}), 0 4px 14px -4px rgba(0,0,0,${(0.45 * metallicStrength + 0.12).toFixed(3)})`
      : vibrantStrength > 0.05
      ? `inset 0 1px 0 rgba(255,255,255,${(0.48 + vibrantStrength * 0.28).toFixed(
          3
        )}), 0 4px 16px -4px ${rgba(palette.accentRgb, shadowAlpha + vibrantStrength * 0.14)}`
      : `inset 0 1px 0 rgba(255,255,255,${tone === 'dark' ? '0.18' : '0.62'}), 0 2px 10px -4px ${rgba(
          palette.accentRgb,
          shadowAlpha
        )}`;

  const color = tone === 'dark' ? '#f8fafc' : '#0f172a';

  return {
    tone,
    backgroundColor: rgbaTuple(baseBg),
    backgroundImage,
    borderColor,
    boxShadow,
    color,
  };
}

export function getBubbleGradientSliderTrackCss(id: BubbleGradientId): string {
  const safeId = sanitizeBubbleGradientId(id);
  const p = GRADIENT_STOPS[safeId];
  return `linear-gradient(to right, ${rgba(p.metallic[0], 1)} 0%, ${rgba(
    p.metallic[2],
    1
  )} 22%, ${rgba(p.midDark[1], 1)} 48%, ${rgba(p.vibrant[1], 1)} 78%, ${rgba(
    p.vibrant[0],
    1
  )} 100%)`;
}
