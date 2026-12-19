import { useEffect, useRef, useState } from 'react';
import { Gamepad2, Play, Trophy, X } from 'lucide-react';
import { GAME_CATALOG } from './gameCatalog';
import { GameShell, readBestScore } from './GameShell';
import type { GameDefinition } from './gameTypes';

interface GameLibraryProps {
  onClose: () => void;
}

/** Renders a still frame of the game for the card, by fast-forwarding a throwaway instance. */
function GameThumbnail({ game }: { game: GameDefinition }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.imageSmoothingEnabled = false;
    try {
      const instance = game.factory({
        width: game.width,
        height: game.height,
        setScore: () => {},
        setInfo: () => {},
        gameOver: () => {},
        sfx: () => {},
      });
      // Aim somewhere sensible so aim-based games show their crosshair and lasers.
      instance.pointerMove?.(game.width * 0.7, game.height * 0.3);
      const steps = Math.round((game.previewSeconds ?? 0) * 30);
      for (let i = 0; i < steps; i++) instance.update(1 / 30);
      instance.render(ctx);
    } catch {
      // A failed preview just leaves the card's gradient background visible.
    }
  }, [game]);

  return (
    <canvas
      ref={canvasRef}
      width={game.width}
      height={game.height}
      aria-hidden="true"
      className="block h-full w-full"
      style={{ imageRendering: 'pixelated' }}
    />
  );
}

export function GameLibrary({ onClose }: GameLibraryProps) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const [bests, setBests] = useState<Record<string, number>>({});
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const activeGame = GAME_CATALOG.find((game) => game.id === activeId) ?? null;

  // Refresh best scores whenever we return to the menu
  useEffect(() => {
    if (activeId) return;
    setBests(Object.fromEntries(GAME_CATALOG.map((game) => [game.id, readBestScore(game.id)])));
  }, [activeId]);

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  // Escape closes the library from the menu (games handle Escape themselves)
  useEffect(() => {
    if (activeGame) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [activeGame, onClose]);

  return (
    <div className="fixed inset-0 z-[100] flex items-stretch justify-center bg-black/70 p-0 backdrop-blur-sm sm:p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Game library"
        tabIndex={-1}
        className="relative flex h-full w-full max-w-5xl flex-col overflow-hidden bg-slate-950 text-white shadow-2xl outline-none sm:rounded-2xl sm:border sm:border-white/10"
      >
        {activeGame ? (
          <GameShell key={activeGame.id} game={activeGame} onExit={() => setActiveId(null)} />
        ) : (
          <>
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-fuchsia-500 to-indigo-600">
                  <Gamepad2 className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <h2 className="truncate text-base font-bold sm:text-lg">Game Library</h2>
                  <p className="truncate text-xs text-slate-400">Quick retro games for a break between chats</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close game library"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/10 transition-colors hover:bg-white/20"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
              <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {GAME_CATALOG.map((game) => (
                  <li key={game.id}>
                    <button
                      type="button"
                      onClick={() => setActiveId(game.id)}
                      className="group flex h-full w-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-900 text-left transition-all hover:-translate-y-0.5 hover:border-white/30 hover:shadow-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
                    >
                      <div className={`relative bg-gradient-to-br ${game.accent} p-3`}>
                        <div
                          className="overflow-hidden rounded-lg border-2 border-black/50 bg-black shadow-inner"
                          style={{ aspectRatio: `${game.width} / ${game.height}` }}
                        >
                          <GameThumbnail game={game} />
                        </div>
                        <span className="absolute right-5 top-5 inline-flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500 text-slate-950 opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                          <Play className="h-4 w-4" />
                        </span>
                      </div>
                      <div className="flex flex-1 flex-col gap-2 p-4">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="flex items-center gap-2 text-base font-bold">
                            <game.Icon className="h-4 w-4 text-amber-300" />
                            {game.title}
                          </h3>
                          <span className="inline-flex items-center gap-1 rounded-md bg-black/40 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
                            <Trophy className="h-3 w-3" />
                            {bests[game.id] ?? 0}
                          </span>
                        </div>
                        <p className="text-xs text-slate-300">{game.tagline}</p>
                        <ul className="mt-1 space-y-1 text-[11px] leading-snug text-slate-400">
                          {game.howToPlay.map((line) => (
                            <li key={line} className="flex gap-1.5">
                              <span aria-hidden="true" className="text-slate-600">
                                ▸
                              </span>
                              <span>{line}</span>
                            </li>
                          ))}
                        </ul>
                        <p className="mt-auto pt-2 text-[11px] font-medium text-sky-300">{game.controls}</p>
                        {game.footnote && (
                          <p className="text-[10px] font-medium tracking-wide text-slate-500">
                            {game.footnote}
                          </p>
                        )}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
