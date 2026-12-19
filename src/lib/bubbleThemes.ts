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

export const BUBBLE_GRADIENT_THEMES: readonly BubbleGradientTheme[] = [
  {
    id: 'moss',
    name: 'Moss',
    description: 'Yellow to green',
    bubbleClass:
      'bubble-frosted-mine bubble-frosted-moss border border-emerald-500/35 text-emerald-950 backdrop-blur-md dark:border-emerald-300/25 dark:text-emerald-50',
    peerBubbleClass:
      'bubble-frosted-peer bubble-frosted-moss-peer border border-emerald-500/22 text-slate-900 backdrop-blur-md dark:border-emerald-300/18 dark:text-emerald-50',
    previewClass:
      'bg-gradient-to-br from-yellow-200/85 via-lime-200/80 to-emerald-300/80 dark:from-yellow-700/60 dark:via-emerald-800/65 dark:to-green-900/75',
    accentDotClass: 'bg-gradient-to-br from-yellow-300 to-emerald-500',
  },
  {
    id: 'night_sky',
    name: 'Night Sky',
    description: 'Blue, pink & purple',
    bubbleClass:
      'bubble-frosted-mine bubble-frosted-night-sky border border-purple-400/35 text-slate-900 backdrop-blur-md dark:border-purple-300/25 dark:text-slate-50',
    peerBubbleClass:
      'bubble-frosted-peer bubble-frosted-night-sky-peer border border-purple-400/22 text-slate-900 backdrop-blur-md dark:border-purple-300/18 dark:text-slate-50',
    previewClass:
      'bg-gradient-to-br from-sky-200/85 via-pink-200/80 to-purple-300/85 dark:from-blue-800/65 dark:via-pink-800/55 dark:to-purple-900/75',
    accentDotClass: 'bg-gradient-to-br from-sky-400 via-pink-400 to-purple-500',
  },
  {
    id: 'ember',
    name: 'Ember',
    description: 'Orange to red',
    bubbleClass:
      'bubble-frosted-mine bubble-frosted-ember border border-orange-400/40 text-rose-950 backdrop-blur-md dark:border-orange-300/25 dark:text-orange-50',
    peerBubbleClass:
      'bubble-frosted-peer bubble-frosted-ember-peer border border-orange-400/24 text-slate-900 backdrop-blur-md dark:border-orange-300/18 dark:text-orange-50',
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

export function getBubbleGradientTheme(id?: BubbleGradientId | null): BubbleGradientTheme {
  const safeId = sanitizeBubbleGradientId(id);
  return BUBBLE_GRADIENT_THEMES.find((t) => t.id === safeId) ?? BUBBLE_GRADIENT_THEMES[1];
}
