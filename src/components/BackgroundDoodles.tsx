import React, { useMemo } from 'react';

export interface BackgroundDoodlesProps {
  enabled: boolean;
  density: number; // 1..5
  motion: boolean;
  hue?: number; // 0..360
  saturation?: number; // 0..100
  className?: string;
}

type DoodleKind =
  | 'chat'
  | 'sparkle'
  | 'star'
  | 'plane'
  | 'moon'
  | 'note'
  | 'heart'
  | 'cup'
  | 'cloud'
  | 'wave'
  | 'bolt'
  | 'compass'
  | 'headphones';

type DriftVariant = 'a' | 'b' | 'c' | 'd';

interface DoodleItem {
  id: number;
  kind: DoodleKind;
  x: number;
  y: number;
  scale: number;
  rotate: number;
  opacity: number;
  variant: DriftVariant;
  durationSec: number;
  delaySec: number;
}

const DOODLE_KINDS: DoodleKind[] = [
  'chat',
  'sparkle',
  'plane',
  'star',
  'wave',
  'note',
  'cloud',
  'heart',
  'moon',
  'compass',
  'cup',
  'bolt',
  'headphones',
];

const DRIFT_VARIANTS: DriftVariant[] = ['a', 'b', 'c', 'd'];

// Deterministic pseudo-random helper so layout is stable across renders
function seededValue(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

const ALL_DOODLES: DoodleItem[] = Array.from({ length: 75 }, (_, idx) => {
  const cols = 9;
  const rows = 9;
  const cellX = idx % cols;
  const cellY = Math.floor(idx / cols) % rows;
  const jx = (seededValue(idx * 3 + 1) - 0.5) * 8.5;
  const jy = (seededValue(idx * 3 + 2) - 0.5) * 8.5;
  const x = Math.max(3, Math.min(96, ((cellX + 0.5) / cols) * 100 + jx));
  const y = Math.max(4, Math.min(95, ((cellY + 0.5) / rows) * 100 + jy));

  return {
    id: idx,
    kind: DOODLE_KINDS[idx % DOODLE_KINDS.length],
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    scale: Number((0.78 + seededValue(idx * 5 + 3) * 0.52).toFixed(2)),
    rotate: Math.round((seededValue(idx * 7 + 4) - 0.5) * 44),
    opacity: Number((0.58 + seededValue(idx * 11 + 5) * 0.42).toFixed(2)),
    variant: DRIFT_VARIANTS[idx % DRIFT_VARIANTS.length],
    durationSec: Number((28 + seededValue(idx * 13 + 6) * 24).toFixed(1)),
    delaySec: Number((-seededValue(idx * 17 + 7) * 32).toFixed(1)),
  };
});

const DENSITY_COUNTS = [12, 24, 38, 56, 75] as const;

function renderDoodleSvg(kind: DoodleKind) {
  switch (kind) {
    case 'chat':
      return (
        <svg viewBox="0 0 32 32" fill="none" className="h-7 w-7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 9.5C6 7.57 7.57 6 9.5 6h13C24.43 6 26 7.57 26 9.5v9c0 1.93-1.57 3.5-3.5 3.5H14l-5 4v-4h-.5C7.12 22 6 20.88 6 19.5v-10Z" />
          <path d="M11 13h10M11 16.5h6" />
        </svg>
      );
    case 'sparkle':
      return (
        <svg viewBox="0 0 32 32" fill="none" className="h-6 w-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M16 4l2.4 7.6L26 14l-7.6 2.4L16 24l-2.4-7.6L6 14l7.6-2.4L16 4Z" />
          <path d="M25 5v3M23.5 6.5h3" />
        </svg>
      );
    case 'star':
      return (
        <svg viewBox="0 0 32 32" fill="none" className="h-6 w-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M16 5l3.1 6.3 7 1-5 4.9 1.2 6.9L16 20.8l-6.3 3.3 1.2-6.9-5-4.9 7-1L16 5Z" />
        </svg>
      );
    case 'plane':
      return (
        <svg viewBox="0 0 32 32" fill="none" className="h-7 w-7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M27 6L5 15l7.5 3.2L24 9l-8.5 10.7L18 26l9-20Z" />
        </svg>
      );
    case 'moon':
      return (
        <svg viewBox="0 0 32 32" fill="none" className="h-6 w-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M22.5 19.8A8.5 8.5 0 0 1 12.2 9.5a8.5 8.5 0 1 0 10.3 10.3Z" />
        </svg>
      );
    case 'note':
      return (
        <svg viewBox="0 0 32 32" fill="none" className="h-6 w-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M13 22V9l11-2v12" />
          <circle cx="10" cy="22" r="3" />
          <circle cx="21" cy="19" r="3" />
        </svg>
      );
    case 'heart':
      return (
        <svg viewBox="0 0 32 32" fill="none" className="h-6 w-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M16 25s-8.5-5.3-8.5-11.4A4.8 4.8 0 0 1 16 10.8a4.8 4.8 0 0 1 8.5 2.8C24.5 19.7 16 25 16 25Z" />
        </svg>
      );
    case 'cup':
      return (
        <svg viewBox="0 0 32 32" fill="none" className="h-6 w-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7 13h13v6.5a5.5 5.5 0 0 1-5.5 5.5h-2A5.5 5.5 0 0 1 7 19.5V13Z" />
          <path d="M20 14.5h2.5a2.5 2.5 0 0 1 0 5H20" />
          <path d="M11 8.5c0-1 .8-1.5.8-2.5M15.5 8.5c0-1 .8-1.5.8-2.5" />
        </svg>
      );
    case 'cloud':
      return (
        <svg viewBox="0 0 32 32" fill="none" className="h-7 w-7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9.5 23h13a4.5 4.5 0 0 0 .8-8.9A6 6 0 0 0 11.7 12a4.8 4.8 0 0 0-2.2 11Z" />
        </svg>
      );
    case 'wave':
      return (
        <svg viewBox="0 0 32 32" fill="none" className="h-7 w-7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 17c2.5-3.5 5-3.5 7.5 0s5 3.5 7.5 0 5-3.5 7.5 0" />
          <path d="M6 11c2-2.5 4-2.5 6 0s4 2.5 6 0 4-2.5 6 0" />
        </svg>
      );
    case 'bolt':
      return (
        <svg viewBox="0 0 32 32" fill="none" className="h-6 w-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M17.5 5L8 17h7l-1.5 10L24 15h-7l.5-10Z" />
        </svg>
      );
    case 'compass':
      return (
        <svg viewBox="0 0 32 32" fill="none" className="h-6 w-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="16" cy="16" r="9.5" />
          <path d="m19.5 12.5-2.1 5.1-5.1 2.1 2.1-5.1 5.1-2.1Z" />
        </svg>
      );
    case 'headphones':
      return (
        <svg viewBox="0 0 32 32" fill="none" className="h-6 w-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7 18v-2a9 9 0 0 1 18 0v2" />
          <rect x="6" y="17" width="4" height="7" rx="1.5" />
          <rect x="22" y="17" width="4" height="7" rx="1.5" />
        </svg>
      );
  }
}

export const BackgroundDoodles: React.FC<BackgroundDoodlesProps> = React.memo(({
  enabled,
  density,
  motion,
  hue = 234,
  saturation = 65,
  className = '',
}) => {
  const safeHue = Number.isFinite(hue) ? Math.max(0, Math.min(360, Math.round(hue))) : 234;
  const safeSaturation = Number.isFinite(saturation)
    ? Math.max(0, Math.min(100, Math.round(saturation)))
    : 65;

  const clampedIdx = Math.max(0, Math.min(DENSITY_COUNTS.length - 1, Math.round(density) - 1));
  const count = DENSITY_COUNTS[clampedIdx];

  const { visibleCount, groupedDoodles } = useMemo(() => {
    const visible = ALL_DOODLES.slice(0, count);
    const groups: Record<DriftVariant, DoodleItem[]> = {
      a: [],
      b: [],
      c: [],
      d: [],
    };
    for (const item of visible) {
      groups[item.variant].push(item);
    }
    return { visibleCount: visible.length, groupedDoodles: groups };
  }, [count]);

  if (!enabled) return null;

  const colorVars = {
    '--doodle-color-light': `hsla(${safeHue}, ${safeSaturation}%, 34%, 0.15)`,
    '--doodle-color-dark': `hsla(${safeHue}, ${safeSaturation}%, 76%, 0.13)`,
  } as React.CSSProperties;

  return (
    <div
      aria-hidden="true"
      data-testid="background-doodles"
      data-doodle-count={visibleCount}
      data-doodle-motion={motion ? 'moving' : 'static'}
      data-doodle-hue={safeHue}
      data-doodle-saturation={safeSaturation}
      style={colorVars}
      className={`bg-doodles-surface pointer-events-none absolute inset-0 z-0 overflow-hidden select-none ${className}`}
    >
      {DRIFT_VARIANTS.map((variant) => {
        const items = groupedDoodles[variant];
        if (items.length === 0) return null;
        return (
          <div
            key={variant}
            className={`pointer-events-none absolute inset-0 ${
              motion ? `animate-doodle-drift-${variant}` : ''
            }`}
          >
            {items.map((item) => (
              <div
                key={item.id}
                className="absolute"
                style={{
                  left: `${item.x}%`,
                  top: `${item.y}%`,
                  opacity: item.opacity,
                  transform: `translate(-50%, -50%) rotate(${item.rotate}deg) scale(${item.scale})`,
                }}
              >
                {renderDoodleSvg(item.kind)}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
});

BackgroundDoodles.displayName = 'BackgroundDoodles';
