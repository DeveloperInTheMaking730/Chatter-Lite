import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { GripVertical } from 'lucide-react';
import { QuinnLoader } from './QuinnLoader';

interface FloatingPosition {
  x: number;
  y: number;
}

interface QuinnFloatingButtonProps {
  onOpen: () => void;
}

const STORAGE_KEY = 'chatterlite_quinn_launcher_pos_v1';
const VIEWPORT_MARGIN = 10;
const DRAG_THRESHOLD_PX = 5;

function clampPosition(x: number, y: number, width: number, height: number): FloatingPosition {
  if (typeof window === 'undefined') return { x, y };
  const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN);
  const maxY = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN);
  return {
    x: Math.round(Math.min(maxX, Math.max(VIEWPORT_MARGIN, x))),
    y: Math.round(Math.min(maxY, Math.max(VIEWPORT_MARGIN, y))),
  };
}

function readSavedPosition(): FloatingPosition | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { x?: unknown; y?: unknown };
    if (
      typeof parsed?.x === 'number' &&
      Number.isFinite(parsed.x) &&
      typeof parsed?.y === 'number' &&
      Number.isFinite(parsed.y)
    ) {
      return { x: parsed.x, y: parsed.y };
    }
    return null;
  } catch {
    return null;
  }
}

function savePosition(pos: FloatingPosition): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(pos));
  } catch {
    // Ignore storage errors
  }
}

export function QuinnFloatingButton({ onOpen }: QuinnFloatingButtonProps) {
  const [position, setPosition] = useState<FloatingPosition | null>(readSavedPosition);
  const [isDragging, setIsDragging] = useState(false);

  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const suppressNextClickRef = useRef(false);
  const dragRafRef = useRef<number | null>(null);
  const dragSessionRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    width: number;
    height: number;
    latestDx: number;
    latestDy: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const reclampToViewport = () => {
      const el = buttonRef.current;
      if (!el) return;
      setPosition((prev) => {
        if (!prev) return prev;
        const clamped = clampPosition(prev.x, prev.y, el.offsetWidth, el.offsetHeight);
        if (clamped.x === prev.x && clamped.y === prev.y) return prev;
        savePosition(clamped);
        return clamped;
      });
    };

    reclampToViewport();
    window.addEventListener('resize', reclampToViewport);
    return () => {
      window.removeEventListener('resize', reclampToViewport);
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
      }
    };
  }, []);

  const handlePointerDown = (ev: PointerEvent<HTMLButtonElement>) => {
    if (ev.button !== 0 && ev.pointerType === 'mouse') return;
    const el = buttonRef.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    dragSessionRef.current = {
      pointerId: ev.pointerId,
      startClientX: ev.clientX,
      startClientY: ev.clientY,
      originX: rect.left,
      originY: rect.top,
      width: rect.width,
      height: rect.height,
      latestDx: 0,
      latestDy: 0,
      moved: false,
    };

    try {
      el.setPointerCapture(ev.pointerId);
    } catch {
      // Ignore pointer capture errors
    }
  };

  const handlePointerMove = (ev: PointerEvent<HTMLButtonElement>) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== ev.pointerId) return;

    const dx = ev.clientX - session.startClientX;
    const dy = ev.clientY - session.startClientY;

    if (!session.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) {
      return;
    }

    if (!session.moved) {
      session.moved = true;
      setIsDragging(true);
    }

    const clamped = clampPosition(
      session.originX + dx,
      session.originY + dy,
      session.width,
      session.height
    );
    session.latestDx = clamped.x - session.originX;
    session.latestDy = clamped.y - session.originY;

    if (dragRafRef.current === null) {
      dragRafRef.current = requestAnimationFrame(() => {
        dragRafRef.current = null;
        const cur = dragSessionRef.current;
        const el = buttonRef.current;
        if (!cur || !el) return;
        el.style.transform = `translate3d(${cur.latestDx}px, ${cur.latestDy}px, 0) scale(1.02)`;
      });
    }
  };

  const finishDrag = (ev: PointerEvent<HTMLButtonElement>) => {
    const session = dragSessionRef.current;
    if (!session || session.pointerId !== ev.pointerId) return;

    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }

    try {
      if (ev.currentTarget.hasPointerCapture(ev.pointerId)) {
        ev.currentTarget.releasePointerCapture(ev.pointerId);
      }
    } catch {
      // Ignore pointer capture errors
    }

    const el = buttonRef.current;
    if (el) {
      el.style.transform = '';
    }

    if (session.moved) {
      suppressNextClickRef.current = true;
      const dx = ev.clientX - session.startClientX;
      const dy = ev.clientY - session.startClientY;
      const finalPos = clampPosition(
        session.originX + dx,
        session.originY + dy,
        session.width,
        session.height
      );
      setPosition(finalPos);
      savePosition(finalPos);
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 120);
    }

    dragSessionRef.current = null;
    setIsDragging(false);
  };

  return (
    <button
      ref={buttonRef}
      type="button"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onClick={() => {
        if (suppressNextClickRef.current) {
          suppressNextClickRef.current = false;
          return;
        }
        onOpen();
      }}
      data-no-press-scale="true"
      style={position ? { left: position.x, top: position.y } : undefined}
      title="Click to open Quinn or drag anywhere on screen"
      aria-label="Open Quinn AI Assistant (drag to move)"
      className={`animate-chip-enter fixed z-[25] flex touch-none select-none items-center gap-2 rounded-full border border-slate-200/85 bg-white/95 py-1.5 pr-3.5 pl-2 text-sm font-semibold text-slate-800 shadow-lg backdrop-blur-md hover:border-blue-400 hover:shadow-xl dark:border-slate-700/85 dark:bg-slate-900/95 dark:text-slate-100 dark:hover:border-sky-500 will-change-transform ${
        position ? '' : 'right-5 bottom-20'
      } ${
        isDragging
          ? 'cursor-grabbing shadow-2xl ring-2 ring-blue-500/35 dark:ring-sky-400/35 transition-none'
          : 'cursor-grab hover-lift'
      }`}
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-950">
        <QuinnLoader thinkingIntensity={22} size={30} label="Quinn AI" />
      </span>
      <span>Ask Quinn</span>
      <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
    </button>
  );
}
