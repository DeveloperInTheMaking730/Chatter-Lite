import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { ArrowLeft, Pause, Play, RotateCcw, Trophy, Volume2, VolumeX } from 'lucide-react';
import { isGameSoundMuted, playSfx, setGameSoundMuted } from '../../lib/gameSfx';
import type { GameApi, GameDefinition, GameInstance } from './gameTypes';

type Status = 'ready' | 'playing' | 'paused' | 'over';

const BEST_KEY_PREFIX = 'chatterlite_game_best_v1_';
const GAME_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyP',
  'Enter',
  'Escape',
]);

export function readBestScore(gameId: string): number {
  try {
    const raw = localStorage.getItem(BEST_KEY_PREFIX + gameId);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeBestScore(gameId: string, score: number) {
  try {
    localStorage.setItem(BEST_KEY_PREFIX + gameId, String(score));
  } catch {
    // Scores just won't persist if storage is unavailable.
  }
}

function getViewportOrientationState(): { isPhone: boolean; isPortrait: boolean } {
  if (typeof window === 'undefined') {
    return { isPhone: false, isPortrait: false };
  }
  const width = window.innerWidth;
  const height = window.innerHeight;
  const isPortrait = height > width;
  const isCoarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const isPhone =
    (isCoarsePointer && Math.min(width, height) < 768) || (width <= 640 && isPortrait);
  return { isPhone, isPortrait };
}

interface GameShellProps {
  game: GameDefinition;
  onExit: () => void;
}

export function GameShell({ game, onExit }: GameShellProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<GameInstance | null>(null);
  const statusRef = useRef<Status>('ready');
  const scoreRef = useRef(0);
  const bestRef = useRef(readBestScore(game.id));

  const [status, setStatusState] = useState<Status>('ready');
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(bestRef.current);
  const [info, setInfo] = useState('');
  const [muted, setMuted] = useState(isGameSoundMuted());
  const [newBest, setNewBest] = useState(false);
  const [viewport, setViewport] = useState(getViewportOrientationState);

  const wantsLandscape = game.preferredOrientation === 'landscape';
  const isLandscapeRotated = Boolean(wantsLandscape && viewport.isPhone && viewport.isPortrait);

  const setStatus = useCallback((next: Status) => {
    statusRef.current = next;
    setStatusState(next);
  }, []);

  const createInstance = useCallback(() => {
    const api: GameApi = {
      width: game.width,
      height: game.height,
      setScore: (value) => {
        scoreRef.current = value;
        setScore(value);
      },
      setInfo,
      sfx: playSfx,
      gameOver: () => {
        if (statusRef.current === 'over') return;
        const finalScore = scoreRef.current;
        if (finalScore > bestRef.current) {
          bestRef.current = finalScore;
          writeBestScore(game.id, finalScore);
          setBest(finalScore);
          setNewBest(true);
        }
        setStatus('over');
      },
    };
    instanceRef.current = game.factory(api);
  }, [game, setStatus]);

  const start = useCallback(() => {
    scoreRef.current = 0;
    setScore(0);
    setInfo('');
    setNewBest(false);
    createInstance();
    setStatus('playing');
    wrapRef.current?.focus();
  }, [createInstance, setStatus]);

  const pause = useCallback(() => {
    if (statusRef.current === 'playing') setStatus('paused');
  }, [setStatus]);

  const resume = useCallback(() => {
    if (statusRef.current === 'paused') {
      setStatus('playing');
      wrapRef.current?.focus();
    }
  }, [setStatus]);

  // Idle scene shown behind the "ready" overlay
  useEffect(() => {
    createInstance();
    return () => {
      instanceRef.current = null;
    };
  }, [createInstance]);

  // Render / update loop
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.imageSmoothingEnabled = false;

    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      const instance = instanceRef.current;
      if (instance) {
        if (statusRef.current === 'playing') instance.update(dt);
        instance.render(ctx);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [game]);

  // Track phone / portrait orientation so landscape games rotate smoothly on phones
  useEffect(() => {
    const syncViewport = () => setViewport(getViewportOrientationState());
    syncViewport();
    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', syncViewport);
    return () => {
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncViewport);
    };
  }, []);

  // Request OS landscape lock on supported mobile browsers; CSS rotation handles fallback
  useEffect(() => {
    if (!wantsLandscape || !viewport.isPhone) return;
    const orientationApi = (
      screen as Screen & {
        orientation?: ScreenOrientation & {
          lock?: (orientation: string) => Promise<void>;
          unlock?: () => void;
        };
      }
    ).orientation;
    let locked = false;
    if (orientationApi && typeof orientationApi.lock === 'function') {
      orientationApi
        .lock('landscape')
        .then(() => {
          locked = true;
        })
        .catch(() => {});
    }
    return () => {
      if (locked && orientationApi && typeof orientationApi.unlock === 'function') {
        try {
          orientationApi.unlock();
        } catch {
          // Ignore unlock failure
        }
      }
    };
  }, [wantsLandscape, viewport.isPhone]);

  // Auto-pause when the tab or window loses focus so the game never runs unattended
  useEffect(() => {
    const onHidden = () => {
      if (document.hidden) pause();
    };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('blur', pause);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('blur', pause);
    };
  }, [pause]);

  // Keyboard: captured first so chat shortcuts (e.g. hold-Space-to-record) never see game keys
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (!GAME_KEYS.has(ev.code)) return;
      ev.preventDefault();
      ev.stopPropagation();

      const current = statusRef.current;
      if (ev.code === 'Escape') {
        if (current === 'playing') pause();
        else onExit();
        return;
      }
      if (ev.code === 'KeyP') {
        if (current === 'playing') pause();
        else if (current === 'paused') resume();
        return;
      }
      if ((ev.code === 'Space' || ev.code === 'Enter') && current !== 'playing') {
        if (ev.repeat) return;
        if (current === 'paused') resume();
        else start();
        return;
      }
      if (current === 'playing') instanceRef.current?.keyDown?.(ev.code);
    };
    const onKeyUp = (ev: KeyboardEvent) => {
      if (!GAME_KEYS.has(ev.code)) return;
      ev.stopPropagation();
      instanceRef.current?.keyUp?.(ev.code);
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, [onExit, pause, resume, start]);

  const toCanvasPoint = (ev: ReactPointerEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
    if (isLandscapeRotated) {
      return {
        x: clamp01((ev.clientY - rect.top) / Math.max(1, rect.height)) * game.width,
        y: clamp01((rect.right - ev.clientX) / Math.max(1, rect.width)) * game.height,
      };
    }
    return {
      x: clamp01((ev.clientX - rect.left) / Math.max(1, rect.width)) * game.width,
      y: clamp01((ev.clientY - rect.top) / Math.max(1, rect.height)) * game.height,
    };
  };

  const onPointerMove = (ev: ReactPointerEvent) => {
    if (statusRef.current !== 'playing') return;
    const { x, y } = toCanvasPoint(ev);
    instanceRef.current?.pointerMove?.(x, y);
  };
  const onPointerDown = (ev: ReactPointerEvent) => {
    if (statusRef.current !== 'playing') return;
    ev.currentTarget.setPointerCapture?.(ev.pointerId);
    const { x, y } = toCanvasPoint(ev);
    instanceRef.current?.pointerDown?.(x, y);
  };
  const onPointerUp = (ev: ReactPointerEvent) => {
    if (statusRef.current !== 'playing') return;
    const { x, y } = toCanvasPoint(ev);
    instanceRef.current?.pointerUp?.(x, y);
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    setGameSoundMuted(next);
    if (!next) playSfx('click');
  };

  const aspect = game.width / game.height;

  return (
    <div
      data-landscape-rotated={isLandscapeRotated ? 'true' : 'false'}
      style={
        isLandscapeRotated
          ? {
              position: 'fixed',
              top: '50%',
              left: '50%',
              width: '100dvh',
              height: '100dvw',
              transform: 'translate(-50%, -50%) rotate(90deg)',
              transformOrigin: 'center center',
              zIndex: 110,
            }
          : undefined
      }
      className="flex h-full min-h-0 flex-col bg-slate-950 text-white"
    >
      <div
        className={`flex items-center gap-2 border-b border-white/10 ${
          isLandscapeRotated ? 'flex-nowrap px-3 py-1.5' : 'flex-wrap px-3 py-2.5 sm:px-4'
        }`}
      >
        <button
          type="button"
          onClick={onExit}
          aria-label="Back to game library"
          className={`inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-white/20 ${
            isLandscapeRotated ? 'h-8' : 'h-9'
          }`}
        >
          <ArrowLeft className="h-4 w-4" />
          <span className={isLandscapeRotated ? 'inline' : 'hidden sm:inline'}>Library</span>
        </button>
        <h2 className="min-w-0 truncate text-sm font-bold text-white sm:text-base">{game.title}</h2>

        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          <div className="rounded-lg bg-black/40 px-2.5 py-1 text-right leading-tight">
            <p className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">Score</p>
            <p className="font-mono text-sm font-bold tabular-nums text-amber-300">{score}</p>
          </div>
          <div
            className={`${
              isLandscapeRotated ? 'block' : 'hidden sm:block'
            } rounded-lg bg-black/40 px-2.5 py-1 text-right leading-tight`}
          >
            <p className="flex items-center justify-end gap-1 text-[9px] font-semibold uppercase tracking-wider text-slate-400">
              <Trophy className="h-2.5 w-2.5" />
              Best
            </p>
            <p className="font-mono text-sm font-bold tabular-nums text-emerald-300">{best}</p>
          </div>
          {info && (
            <div
              className={`${
                isLandscapeRotated ? 'block' : 'hidden md:block'
              } rounded-lg bg-black/40 px-2.5 py-1 text-xs font-semibold text-sky-300`}
            >
              {info}
            </div>
          )}
          {(status === 'playing' || status === 'paused') && (
            <button
              type="button"
              onClick={status === 'playing' ? pause : resume}
              aria-label={status === 'playing' ? 'Pause game' : 'Resume game'}
              className={`inline-flex items-center justify-center rounded-lg bg-white/10 text-white transition-colors hover:bg-white/20 ${
                isLandscapeRotated ? 'h-8 w-8' : 'h-9 w-9'
              }`}
            >
              {status === 'playing' ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
            </button>
          )}
          <button
            type="button"
            onClick={start}
            aria-label="Restart game"
            title="Restart"
            className={`inline-flex items-center justify-center rounded-lg bg-white/10 text-white transition-colors hover:bg-white/20 ${
              isLandscapeRotated ? 'h-8 w-8' : 'h-9 w-9'
            }`}
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? 'Unmute game sounds' : 'Mute game sounds'}
            aria-pressed={muted}
            className={`inline-flex items-center justify-center rounded-lg bg-white/10 text-white transition-colors hover:bg-white/20 ${
              isLandscapeRotated ? 'h-8 w-8' : 'h-9 w-9'
            }`}
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
        </div>
      </div>

      <div
        className={`flex min-h-0 flex-1 flex-col items-center justify-center ${
          isLandscapeRotated ? 'gap-1.5 p-2' : 'gap-3 p-3 sm:p-5'
        }`}
      >
        <div
          ref={wrapRef}
          tabIndex={0}
          role="application"
          aria-label={`${game.title} game area`}
          style={{
            aspectRatio: `${game.width} / ${game.height}`,
            width: isLandscapeRotated
              ? `min(calc(100% - 1rem), calc((100dvw - 6.25rem) * ${aspect}))`
              : `min(100%, calc((100dvh - 17rem) * ${aspect}))`,
            minWidth: '240px',
          }}
          className="relative overflow-hidden rounded-xl border-4 border-slate-700 bg-black shadow-[0_0_0_2px_#0b1020,0_20px_50px_rgba(0,0,0,0.6)] outline-none focus-visible:border-blue-500"
        >
          <canvas
            ref={canvasRef}
            width={game.width}
            height={game.height}
            onPointerMove={onPointerMove}
            onPointerDown={onPointerDown}
            onPointerUp={onPointerUp}
            onContextMenu={(ev) => ev.preventDefault()}
            className="block h-full w-full touch-none select-none"
            style={{ imageRendering: 'pixelated', cursor: status === 'playing' ? 'crosshair' : 'default' }}
          />
          {/* Subtle CRT scanlines */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-[0.16]"
            style={{
              backgroundImage:
                'repeating-linear-gradient(to bottom, rgba(0,0,0,0.9) 0px, rgba(0,0,0,0.9) 1px, transparent 1px, transparent 3px)',
            }}
          />

          {status !== 'playing' && (
            <div
              className={`absolute inset-0 flex flex-col items-center justify-center bg-slate-950/75 text-center backdrop-blur-[2px] ${
                isLandscapeRotated ? 'gap-1.5 p-3' : 'gap-3 p-4'
              }`}
            >
              {status === 'ready' && (
                <>
                  <game.Icon className={isLandscapeRotated ? 'h-7 w-7 text-amber-300' : 'h-10 w-10 text-amber-300'} />
                  <p className={isLandscapeRotated ? 'text-base font-bold text-white' : 'text-lg font-bold text-white sm:text-2xl'}>
                    {game.title}
                  </p>
                  <p className={`max-w-xs text-slate-300 ${isLandscapeRotated ? 'line-clamp-2 text-[11px]' : 'text-xs sm:text-sm'}`}>
                    {game.tagline}
                  </p>
                  <button
                    type="button"
                    onClick={start}
                    className={`inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-6 text-sm font-bold text-slate-950 shadow-lg transition-colors hover:bg-emerald-400 ${
                      isLandscapeRotated ? 'h-10' : 'h-11'
                    }`}
                  >
                    <Play className="h-4 w-4" />
                    Start game
                  </button>
                  {!isLandscapeRotated && (
                    <p className="text-[11px] text-slate-400">or press Space / Enter</p>
                  )}
                </>
              )}
              {status === 'paused' && (
                <>
                  <Pause className={isLandscapeRotated ? 'h-7 w-7 text-sky-300' : 'h-9 w-9 text-sky-300'} />
                  <p className={isLandscapeRotated ? 'text-base font-bold text-white' : 'text-xl font-bold text-white'}>
                    Paused
                  </p>
                  <button
                    type="button"
                    onClick={resume}
                    className={`inline-flex items-center gap-2 rounded-xl bg-sky-500 px-6 text-sm font-bold text-slate-950 transition-colors hover:bg-sky-400 ${
                      isLandscapeRotated ? 'h-10' : 'h-11'
                    }`}
                  >
                    <Play className="h-4 w-4" />
                    Resume
                  </button>
                  <button
                    type="button"
                    onClick={start}
                    className="text-xs font-semibold text-slate-300 underline-offset-2 hover:underline"
                  >
                    Restart instead
                  </button>
                </>
              )}
              {status === 'over' && (
                <>
                  <p className={isLandscapeRotated ? 'text-lg font-extrabold tracking-wide text-rose-400' : 'text-2xl font-extrabold tracking-wide text-rose-400'}>
                    GAME OVER
                  </p>
                  <p className={`font-mono font-bold tabular-nums text-amber-300 ${isLandscapeRotated ? 'text-2xl' : 'text-3xl'}`}>
                    {score}
                  </p>
                  {newBest ? (
                    <p className="flex items-center gap-1.5 text-sm font-bold text-emerald-300">
                      <Trophy className="h-4 w-4" />
                      New best score!
                    </p>
                  ) : (
                    <p className="text-xs text-slate-300">Best: {best}</p>
                  )}
                  <button
                    type="button"
                    onClick={start}
                    className={`inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-6 text-sm font-bold text-slate-950 shadow-lg transition-colors hover:bg-emerald-400 ${
                      isLandscapeRotated ? 'h-10' : 'h-11'
                    }`}
                  >
                    <RotateCcw className="h-4 w-4" />
                    Play again
                  </button>
                  {!isLandscapeRotated && (
                    <p className="text-[11px] text-slate-400">or press Space / Enter</p>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        <p className="max-w-xl text-center text-[11px] leading-snug text-slate-400 sm:text-xs">
          {game.controls} · <span className="whitespace-nowrap">P pause</span> ·{' '}
          <span className="whitespace-nowrap">Esc back</span>
        </p>
        {game.footnote && (
          <p className="text-center text-[10px] font-medium tracking-wide text-slate-500">
            {game.footnote}
          </p>
        )}
      </div>
    </div>
  );
}
