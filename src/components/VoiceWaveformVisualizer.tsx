import { memo, useMemo } from 'react';
import type { PerformanceMode } from '../types/chat';

export type VoiceVisualizerStyle = 'wave' | 'lines';

interface VoiceWaveformVisualizerProps {
  levels: number[];
  styleType: VoiceVisualizerStyle;
  perfMode: PerformanceMode;
  onToggleStyle?: () => void;
}

const SVG_WIDTH = 180;
const SVG_HEIGHT = 32;
const CENTER_Y = SVG_HEIGHT / 2;

function buildSmoothWavePath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return `M 0 ${CENTER_Y} L ${SVG_WIDTH} ${CENTER_Y}`;
  if (points.length === 1) return `M 0 ${points[0].y.toFixed(2)} L ${SVG_WIDTH} ${points[0].y.toFixed(2)}`;

  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const curr = points[i];
    const next = points[i + 1];
    const midX = (curr.x + next.x) / 2;
    const midY = (curr.y + next.y) / 2;
    d += ` Q ${curr.x.toFixed(2)} ${curr.y.toFixed(2)} ${midX.toFixed(2)} ${midY.toFixed(2)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x.toFixed(2)} ${last.y.toFixed(2)}`;
  return d;
}

export const VoiceWaveformVisualizer = memo(function VoiceWaveformVisualizer({
  levels,
  styleType,
  perfMode,
  onToggleStyle,
}: VoiceWaveformVisualizerProps) {
  const isFeather = perfMode === 'feather';

  const wavePaths = useMemo(() => {
    if (styleType !== 'wave') return null;
    const count = Math.max(2, levels.length);
    const stepX = SVG_WIDTH / (count - 1);

    const upperPoints: Array<{ x: number; y: number }> = [];
    const lowerPoints: Array<{ x: number; y: number }> = [];

    for (let i = 0; i < count; i++) {
      const rawLevel = Math.max(0.05, Math.min(1, levels[i] ?? 0.08));
      const x = i * stepX;
      // Alternate sign so the connected line forms a natural oscillating voice wave
      const direction = i % 2 === 0 ? -1 : 1;
      const amplitude = Math.max(1.5, rawLevel * (CENTER_Y - 3));
      upperPoints.push({ x, y: CENTER_Y + direction * amplitude });
      lowerPoints.push({ x, y: CENTER_Y - direction * amplitude * 0.65 });
    }

    return {
      primary: buildSmoothWavePath(upperPoints),
      secondary: isFeather ? null : buildSmoothWavePath(lowerPoints),
    };
  }, [levels, styleType, isFeather]);

  const barLines = useMemo(() => {
    if (styleType !== 'lines') return null;
    const count = Math.max(1, levels.length);
    const paddingX = 3;
    const usableWidth = SVG_WIDTH - paddingX * 2;
    const spacing = count > 1 ? usableWidth / (count - 1) : 0;

    return levels.map((lvl, idx) => {
      const clamped = Math.max(0.08, Math.min(1, lvl));
      const halfHeight = Math.max(2, clamped * (CENTER_Y - 2.5));
      const x = paddingX + idx * spacing;
      return {
        key: idx,
        x,
        y1: CENTER_Y - halfHeight,
        y2: CENTER_Y + halfHeight,
        opacity: 0.45 + clamped * 0.55,
      };
    });
  }, [levels, styleType]);

  const svgContent = (
    <svg
      viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
      preserveAspectRatio="none"
      className="h-8 w-full overflow-visible text-red-600 dark:text-red-400"
      aria-hidden="true"
    >
      {styleType === 'wave' && wavePaths ? (
        <>
          {wavePaths.secondary && (
            <path
              d={wavePaths.secondary}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={0.32}
            />
          )}
          <path
            d={wavePaths.primary}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.25"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      ) : (
        barLines?.map((bar) => (
          <line
            key={bar.key}
            x1={bar.x}
            y1={bar.y1}
            x2={bar.x}
            y2={bar.y2}
            stroke="currentColor"
            strokeWidth={isFeather ? '3.5' : '2.8'}
            strokeLinecap="round"
            opacity={bar.opacity}
          />
        ))
      )}
    </svg>
  );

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
