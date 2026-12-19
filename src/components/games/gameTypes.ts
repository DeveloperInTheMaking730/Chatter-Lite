import type { ComponentType } from 'react';
import type { SfxName } from '../../lib/gameSfx';

export interface GameApi {
  width: number;
  height: number;
  /** Report the current score to the page chrome. */
  setScore: (score: number) => void;
  /** Short status text shown beside the score (e.g. "Level 3"). */
  setInfo: (info: string) => void;
  gameOver: () => void;
  sfx: (name: SfxName) => void;
}

export interface GameInstance {
  update: (dt: number) => void;
  render: (ctx: CanvasRenderingContext2D) => void;
  /** Pointer positions are in the game's internal pixel coordinates. */
  pointerMove?: (x: number, y: number) => void;
  pointerDown?: (x: number, y: number) => void;
  pointerUp?: (x: number, y: number) => void;
  keyDown?: (code: string) => void;
  keyUp?: (code: string) => void;
}

export type GameFactory = (api: GameApi) => GameInstance;

export interface GameDefinition {
  id: string;
  title: string;
  tagline: string;
  howToPlay: string[];
  controls: string;
  width: number;
  height: number;
  /** Tailwind gradient classes for the library card. */
  accent: string;
  Icon: ComponentType<{ className?: string }>;
  factory: GameFactory;
  /** Seconds of simulated play used to render the library thumbnail. */
  previewSeconds?: number;
  /** Preferred orientation when launched on portrait mobile screens. */
  preferredOrientation?: 'landscape' | 'any';
  /** Optional attribution footnote shown on the card and beneath the game. */
  footnote?: string;
}
