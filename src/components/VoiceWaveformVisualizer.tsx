import {
  memo,
  useId,
  useMemo,
  useRef,
  type PointerEvent as ReactPointerEvent,
} from 'react';

export type VoiceVisualizerStyle = 'wave' | 'lines';
export type VoiceVisualizerTone = 'recording' | 'mine' | 'theirs';

interface VoiceWaveformVisualizerProps {
  levels: number[];
  styleType: VoiceVisualizerStyle;
  density?: number;
  tone?: VoiceVisualizerTone;
  progress?: number;
  onToggleStyle?: () => void;
  onSeek?: (ratio: number) => void;
}

const SVG_WIDTH = 220;
const SVG_HEIGHT = 32;
const CENTER_Y = SVG_HEIGHT / 2;

function smoothLevels(input: number[]): number[] {
  if (input.length <= 2) return input;
  const out = new Array<number>(input.length);
  for (let i = 0; i < input.length; i++) {
    const prev = input[Math.max(0, i - 1)];
    const curr = input[i];
    const next = input[Math.min(input.length - 1, i + 1)];
    out[i] = prev * 0.22 + curr * 0.56 + next * 0.22;
  }
  return out;
}

function sampleEnvelopeAt(smoothed: number[], t: number): number {
  if (smoothed.length === 0) return 0.1;
  if (smoothed.length === 1) return smoothed[0];
  const scaled = Math.max(0, Math.min(1, t)) * (smoothed.length - 1);
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  const a = smoothed[idx];
  const b = smoothed[Math.min(smoothed.length - 1, idx + 1)];
  // Cosine ease for silky envelope transitions
  const mu = (1 - Math.cos(frac * Math.PI)) * 0.5;
  return a * (1 - mu) + b * mu;
}

/**
 * Converts a polyline into a C1-continuous Catmull-Rom cubic Bezier SVG path.
 */
function buildCatmullRomPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return `M 0 ${CENTER_Y} L ${SVG_WIDTH} ${CENTER_Y}`;
  if (points.length === 1) {
    return `M 0 ${points[0].y.toFixed(2)} L ${SVG_WIDTH} ${points[0].y.toFixed(2)}`;
  }

  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  const tension = 0.5;

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const cp1x = p1.x + ((p2.x - p0.x) * tension) / 3;
    const cp1y = p1.y + ((p2.y - p0.y) * tension) / 3;
    const cp2x = p2.x - ((p3.x - p1.x) * tension) / 3;
    const cp2y = p2.y - ((p3.y - p1.y) * tension) / 3;

    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }

  return d;
}

export const VoiceWaveformVisualizer = memo(function VoiceWaveformVisualizer({
  levels,
  styleType,
  density,
  tone = 'recording',
  progress,
  onToggleStyle,
  onSeek,
}: VoiceWaveformVisualizerProps) {
  const gradId = useId();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const effectiveDensity = Math.max(
    12,
    Math.min(64, density ?? (levels.length || 28))
  );

  const wavePaths = useMemo(() => {
    if (styleType !== 'wave') return null;

    const smoothed = smoothLevels(
      levels.length > 0 ? levels : Array.from({ length: effectiveDensity }, () => 0.1)
    );
    const sampleCount = Math.max(64, Math.min(144, effectiveDensity * 3));
    const cycles = Math.max(2.5, Math.min(12, effectiveDensity * 0.18));
    const maxAmplitude = CENTER_Y - 3.5;

    const primaryPoints: Array<{ x: number; y: number }> = [];
    const secondaryPoints: Array<{ x: number; y: number }> = [];

    for (let i = 0; i <= sampleCount; i++) {
      const t = i / sampleCount;
      const x = t * SVG_WIDTH;
      const env = Math.max(0.06, Math.min(1, sampleEnvelopeAt(smoothed, t)));
      // Taper softly at edges so lines enter/exit smoothly along center axis
      const edgeTaper = 0.25 + 0.75 * Math.sin(t * Math.PI);
      const amp = env * maxAmplitude * edgeTaper;

      const phasePrimary = t * Math.PI * 2 * cycles;
      const phaseSecondary = t * Math.PI * 2 * cycles + Math.PI * 0.55;

      primaryPoints.push({
        x,
        y: CENTER_Y + Math.sin(phasePrimary) * amp,
      });
      secondaryPoints.push({
        x,
        y: CENTER_Y + Math.sin(phaseSecondary) * amp * 0.62,
      });
    }

    return {
      primary: buildCatmullRomPath(primaryPoints),
      secondary: buildCatmullRomPath(secondaryPoints),
    };
  }, [effectiveDensity, levels, styleType]);

  const barLines = useMemo(() => {
    if (styleType !== 'lines') return null;
    const source =
      levels.length > 0 ? levels : Array.from({ length: effectiveDensity }, () => 0.1);
    const count = Math.max(1, source.length);
    const paddingX = 3;
    const usableWidth = SVG_WIDTH - paddingX * 2;
    const spacing = count > 1 ? usableWidth / (count - 1) : 0;
    const strokePx = Math.max(1.3, Math.min(3.4, 96 / count));

    return {
      strokePx,
      items: source.map((lvl, idx) => {
        const clamped = Math.max(0.08, Math.min(1, lvl));
        const halfHeight = Math.max(2, clamped * (CENTER_Y - 2.5));
        const x = paddingX + idx * spacing;
        return {
          key: idx,
          x,
          y1: CENTER_Y - halfHeight,
          y2: CENTER_Y + halfHeight,
          opacity: progress !== undefined ? 1 : 0.45 + clamped * 0.55,
        };
      }),
    };
  }, [effectiveDensity, levels, progress, styleType]);

  const hasProgress = typeof progress === 'number' && Number.isFinite(progress);
  const clampedProgress = hasProgress ? Math.max(0, Math.min(1, progress)) : 1;
  const progressPercent = `${(clampedProgress * 100).toFixed(2)}%`;

  const colorClasses =
    tone === 'mine'
      ? 'text-white'
      : tone === 'theirs'
      ? 'text-blue-600 dark:text-blue-400'
      : 'text-red-600 dark:text-red-400';

  const primaryStroke = hasProgress ? `url(#${gradId})` : 'currentColor';

  const svgContent = (
    <svg
      viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
      preserveAspectRatio="none"
      shapeRendering="geometricPrecision"
      className={`h-8 w-full overflow-visible ${colorClasses}`}
      aria-hidden="true"
    >
      {hasProgress && (
        <defs>
          <linearGradient
            id={gradId}
            x1="0"
            y1="0"
            x2={SVG_WIDTH}
            y2="0"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="currentColor" stopOpacity="1" />
            <stop offset={progressPercent} stopColor="currentColor" stopOpacity="1" />
            <stop offset={progressPercent} stopColor="currentColor" stopOpacity="0.32" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0.32" />
          </linearGradient>
        </defs>
      )}

      {styleType === 'wave' && wavePaths ? (
        <>
          <path
            d={wavePaths.secondary}
            fill="none"
            stroke={primaryStroke}
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            opacity={0.34}
          />
          <path
            d={wavePaths.primary}
            fill="none"
            stroke={primaryStroke}
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </>
      ) : (
        barLines?.items.map((bar) => (
          <line
            key={bar.key}
            x1={bar.x}
            y1={bar.y1}
            x2={bar.x}
            y2={bar.y2}
            stroke={primaryStroke}
            strokeWidth={barLines.strokePx}
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            opacity={bar.opacity}
          />
        ))
      )}
    </svg>
  );

  if (onSeek) {
    const computeRatio = (clientX: number): number => {
      const el = trackRef.current;
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    };

    const handlePointerDown = (ev: ReactPointerEvent<HTMLDivElement>) => {
      draggingRef.current = true;
      ev.currentTarget.setPointerCapture(ev.pointerId);
      onSeek(computeRatio(ev.clientX));
    };

    const handlePointerMove = (ev: ReactPointerEvent<HTMLDivElement>) => {
      if (!draggingRef.current) return;
      onSeek(computeRatio(ev.clientX));
    };

    const handlePointerUp = () => {
      draggingRef.current = false;
    };

    return (
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Seek voice message playback"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clampedProgress * 100)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onKeyDown={(ev) => {
          if (ev.key === 'ArrowRight') {
            ev.preventDefault();
            onSeek(Math.min(1, clampedProgress + 0.05));
          } else if (ev.key === 'ArrowLeft') {
            ev.preventDefault();
            onSeek(Math.max(0, clampedProgress - 0.05));
          }
        }}
        className="flex min-w-0 flex-1 cursor-pointer touch-none items-center rounded-lg py-0.5 focus-visible:outline-2 focus-visible:outline-current"
      >
        {svgContent}
      </div>
    );
  }

  if (onToggleStyle) {
    return (
      <button
        type="button"
        onClick={onToggleStyle}
        title={
          styleType === 'wave'
            ? 'Wavy voice lines · Click to switch to individual lines'
            : 'Individual voice lines · Click to switch to wavy connected line'
        }
        aria-label={
          styleType === 'wave'
            ? 'Voice loudness visualizer (wavy line). Click to switch to individual lines.'
            : 'Voice loudness visualizer (individual lines). Click to switch to wavy line.'
        }
        className="flex min-w-0 flex-1 items-center rounded-lg px-1.5 py-0.5 transition-colors hover:bg-red-100/70 focus-visible:outline-2 focus-visible:outline-red-600 dark:hover:bg-red-950/60"
      >
        {svgContent}
      </button>
    );
  }

  return (
    <div className="flex min-w-0 flex-1 items-center px-1.5 py-0.5" aria-hidden="true">
      {svgContent}
    </div>
  );
});
