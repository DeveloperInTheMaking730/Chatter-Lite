import { Orbit, Sparkles, Worm } from 'lucide-react';
import { ASTEROID_DODGER_SIZE, createAsteroidDodger } from './asteroidDodger';
import type { GameDefinition } from './gameTypes';
import { SNAKE_GRID, SNAKE_SIZE, createSnake } from './snakeGame';
import { STAR_CATCHER_SIZE, createStarCatcher } from './starCatcher';

export const GAME_CATALOG: GameDefinition[] = [
  {
    id: 'starcatcher',
    title: 'Starcatcher',
    tagline: 'Catch falling stars in your bowl and dodge the fireballs.',
    howToPlay: [
      'Catch every falling star in your bowl.',
      'A fireball hit costs a whole heart. A missed star costs half a heart.',
      'You have 3 hearts, and the longer you play and the more you catch, the faster and trickier it gets.',
    ],
    controls: 'Move the mouse, drag a finger, or use ← → / A D',
    ...STAR_CATCHER_SIZE,
    accent: 'from-indigo-600 via-purple-700 to-fuchsia-700',
    Icon: Sparkles,
    factory: createStarCatcher,
    previewSeconds: 2.6,
    preferredOrientation: 'landscape',
    footnote: 'By LordKrithi',
  },
  {
    id: 'asteroid-dodger',
    title: 'Asteroid Dodger',
    tagline: 'Defend your corner of space by blasting incoming asteroids.',
    howToPlay: [
      'Your ship is locked in the corner. Move the cursor to aim and it fires automatically.',
      'Click for extra shots. Big rocks split into smaller, faster ones.',
      'Each asteroid that reaches your ship costs a heart, and you have 3.',
    ],
    controls: 'Move the mouse to aim · click for extra shots',
    ...ASTEROID_DODGER_SIZE,
    accent: 'from-slate-700 via-blue-800 to-violet-800',
    Icon: Orbit,
    factory: createAsteroidDodger,
    previewSeconds: 3,
    preferredOrientation: 'landscape',
  },
  {
    id: 'snake',
    title: 'Snake',
    tagline: `Eat apples on a ${SNAKE_GRID}×${SNAKE_GRID} board (${SNAKE_GRID * SNAKE_GRID} squares) and avoid the blocks.`,
    howToPlay: [
      'Eat apples to grow. You can’t cross your own body, but the edges wrap around.',
      'Every few apples, and the longer you survive, a new stone block appears. Flashing squares warn you first.',
      'The snake speeds up as you grow.',
    ],
    controls: 'Arrow keys / WASD, or swipe',
    ...SNAKE_SIZE,
    accent: 'from-emerald-600 via-green-700 to-lime-800',
    Icon: Worm,
    factory: createSnake,
    previewSeconds: 0,
  },
];
