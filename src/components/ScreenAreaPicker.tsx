import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Crop, Monitor, X } from 'lucide-react';
import { MIN_REGION_FRACTION, clampRegion, type ScreenRegion } from '../lib/screenCrop';

interface ScreenAreaPickerProps {
  /** The full, uncropped screen capture. */
  stream: MediaStream;
  /** Region already being shared, if any. */
  initialRegion: ScreenRegion | null;
  /** True when nothing has been sent yet, so cancelling abandons the share. */
  isInitialSelection: boolean;
  onApply: (region: ScreenRegion | null) => void;
  onCancel: () => void;
}

type Edges = { l?: boolean; r?: boolean; t?: boolean; b?: boolean };

type DragState =
  | { kind: 'create'; ax: number; ay: number }
  | { kind: 'move'; dx: number; dy: number }
  | { kind: 'resize'; edges: Edges; start: ScreenRegion };

const DEFAULT_REGION: ScreenRegion = { x: 0.15, y: 0.15, w: 0.7, h: 0.7 };

const HANDLES: { id: string; edges: Edges; className: string; cursor: string }[] = [
  { id: 'nw', edges: { l: true, t: true }, className: '-left-1.5 -top-1.5', cursor: 'nwse-resize' },
  { id: 'n', edges: { t: true }, className: 'left-1/2 -top-1.5 -translate-x-1/2', cursor: 'ns-resize' },
  { id: 'ne', edges: { r: true, t: true }, className: '-right-1.5 -top-1.5', cursor: 'nesw-resize' },
  { id: 'e', edges: { r: true }, className: '-right-1.5 top-1/2 -translate-y-1/2', cursor: 'ew-resize' },
  { id: 'se', edges: { r: true, b: true }, className: '-bottom-1.5 -right-1.5', cursor: 'nwse-resize' },
  { id: 's', edges: { b: true }, className: '-bottom-1.5 left-1/2 -translate-x-1/2', cursor: 'ns-resize' },
  { id: 'sw', edges: { l: true, b: true }, className: '-bottom-1.5 -left-1.5', cursor: 'nesw-resize' },
  { id: 'w', edges: { l: true }, className: '-left-1.5 top-1/2 -translate-y-1/2', cursor: 'ew-resize' },
];

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function ScreenAreaPicker({
  stream,
  initialRegion,
  isInitialSelection,
  onApply,
  onCancel,
}: ScreenAreaPickerProps) {
  const [region, setRegion] = useState<ScreenRegion>(initialRegion ?? DEFAULT_REGION);
  const [sourceSize, setSourceSize] = useState({ w: 16, h: 9 });
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);

  const areaRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const regionRef = useRef(region);
  regionRef.current = region;

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.srcObject = stream;
    el.play().catch(() => {});
    const syncSize = () => {
      if (el.videoWidth > 0 && el.videoHeight > 0) {
        setSourceSize({ w: el.videoWidth, h: el.videoHeight });
      }
    };
    syncSize();
    el.addEventListener('loadedmetadata', syncSize);
    el.addEventListener('resize', syncSize);
    return () => {
      el.removeEventListener('loadedmetadata', syncSize);
      el.removeEventListener('resize', syncSize);
      el.srcObject = null;
    };
  }, [stream]);

  // Fit the capture's aspect ratio inside the available space so pointer maths maps 1:1 to the video.
  useLayoutEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    const fit = () => {
      const rect = area.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const ratio = sourceSize.w / sourceSize.h;
      let w = rect.width;
      let h = w / ratio;
      if (h > rect.height) {
        h = rect.height;
        w = h * ratio;
      }
      setBox({ w: Math.floor(w), h: Math.floor(h) });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(area);
    return () => observer.disconnect();
  }, [sourceSize.w, sourceSize.h]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        onCancel();
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        onApply(clampRegion(regionRef.current));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onApply, onCancel]);

  const pointFromEvent = (ev: ReactPointerEvent) => {
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: clamp01((ev.clientX - rect.left) / rect.width),
      y: clamp01((ev.clientY - rect.top) / rect.height),
    };
  };

  const beginDrag = (ev: ReactPointerEvent, drag: DragState) => {
    ev.preventDefault();
    ev.stopPropagation();
    boxRef.current?.setPointerCapture(ev.pointerId);
    dragRef.current = drag;
  };

  const onBackgroundDown = (ev: ReactPointerEvent) => {
    const p = pointFromEvent(ev);
    beginDrag(ev, { kind: 'create', ax: p.x, ay: p.y });
    setRegion({ x: p.x, y: p.y, w: 0, h: 0 });
  };

  const onPointerMove = (ev: ReactPointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const p = pointFromEvent(ev);

    if (drag.kind === 'create') {
      setRegion({
        x: Math.min(drag.ax, p.x),
        y: Math.min(drag.ay, p.y),
        w: Math.abs(p.x - drag.ax),
        h: Math.abs(p.y - drag.ay),
      });
    } else if (drag.kind === 'move') {
      setRegion((prev) => ({
        ...prev,
        x: Math.min(1 - prev.w, Math.max(0, p.x - drag.dx)),
        y: Math.min(1 - prev.h, Math.max(0, p.y - drag.dy)),
      }));
    } else {
      const { start, edges } = drag;
      let left = start.x;
      let right = start.x + start.w;
      let top = start.y;
      let bottom = start.y + start.h;
      if (edges.l) left = Math.min(p.x, right - MIN_REGION_FRACTION);
      if (edges.r) right = Math.max(p.x, left + MIN_REGION_FRACTION);
      if (edges.t) top = Math.min(p.y, bottom - MIN_REGION_FRACTION);
      if (edges.b) bottom = Math.max(p.y, top + MIN_REGION_FRACTION);
      setRegion({ x: left, y: top, w: right - left, h: bottom - top });
    }
  };

  const endDrag = (ev: ReactPointerEvent) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try {
      boxRef.current?.releasePointerCapture(ev.pointerId);
    } catch {
      // Pointer capture may already be released
    }
    setRegion((prev) => clampRegion(prev.w < MIN_REGION_FRACTION || prev.h < MIN_REGION_FRACTION ? DEFAULT_REGION : prev));
  };

  const pxW = Math.round(region.w * sourceSize.w);
  const pxH = Math.round(region.h * sourceSize.h);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Select the area of your screen to share"
      className="absolute inset-0 z-40 flex flex-col gap-3 bg-slate-950/95 p-3 backdrop-blur-sm sm:p-5"
    >
      <div className="flex shrink-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold text-white">
            <Crop className="h-4 w-4 text-blue-400" />
            Choose the area to share
          </p>
          <p className="mt-0.5 text-xs text-slate-400">
            Drag to draw a box, drag inside it to move, or pull a handle to resize. Only the boxed area is sent.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cancel area selection"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-white transition-colors hover:bg-white/20"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div ref={areaRef} className="flex min-h-0 flex-1 items-center justify-center">
        <div
          ref={boxRef}
          onPointerDown={onBackgroundDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          style={box ? { width: box.w, height: box.h } : { width: '100%', aspectRatio: `${sourceSize.w} / ${sourceSize.h}` }}
          className="relative max-h-full max-w-full cursor-crosshair touch-none select-none overflow-hidden rounded-lg border border-white/15 bg-black"
        >
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className="pointer-events-none absolute inset-0 h-full w-full"
          />
          {region.w > 0 && region.h > 0 && (
            <div
              onPointerDown={(ev) => {
                const p = pointFromEvent(ev);
                beginDrag(ev, { kind: 'move', dx: p.x - region.x, dy: p.y - region.y });
              }}
              style={{
                left: `${region.x * 100}%`,
                top: `${region.y * 100}%`,
                width: `${region.w * 100}%`,
                height: `${region.h * 100}%`,
                boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.62)',
              }}
              className="absolute cursor-move border-2 border-blue-400"
            >
              {HANDLES.map((handle) => (
                <span
                  key={handle.id}
                  onPointerDown={(ev) => beginDrag(ev, { kind: 'resize', edges: handle.edges, start: region })}
                  style={{ cursor: handle.cursor }}
                  className={`absolute h-3 w-3 rounded-sm border border-blue-500 bg-white ${handle.className}`}
                />
              ))}
              <span className="pointer-events-none absolute left-1 top-1 rounded bg-slate-950/80 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white">
                {pxW} × {pxH}
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => onApply(null)}
          className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/10 bg-white/10 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-white/20"
        >
          <Monitor className="h-4 w-4" />
          Share whole screen instead
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex h-10 items-center rounded-xl border border-white/10 bg-white/10 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-white/20"
        >
          {isInitialSelection ? 'Cancel sharing' : 'Cancel'}
        </button>
        <button
          type="button"
          onClick={() => onApply(clampRegion(region))}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-500"
        >
          <Crop className="h-4 w-4" />
          Share this area
        </button>
      </div>
    </div>
  );
}
