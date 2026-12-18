import {
  burst,
  drawFloatTexts,
  drawParticles,
  rect,
  text,
  updateFloatTexts,
  updateParticles,
  type FloatText,
  type Particle,
} from '../../lib/pixelGfx';
import type { GameApi, GameFactory, GameInstance } from './gameTypes';

/** The board is GRID × GRID squares. 8 × 8 = 64 squares. */
export const SNAKE_GRID = 8;
const CELL = 20;
const HUD_H = 16;
export const SNAKE_SIZE = { width: SNAKE_GRID * CELL, height: SNAKE_GRID * CELL + HUD_H };

const W = SNAKE_SIZE.width;
const H = SNAKE_SIZE.height;

const START_STEP = 0.31;
const MIN_STEP = 0.085;
const APPLE_STEP_DECREASE = 0.0075;
const TIME_STEP_DECREASE = 0.0014;
const APPLES_ON_BOARD = 2;
const MAX_BLOCKS = 9;
const BLOCK_WARNING_SECONDS = 1.6;
const BLOCK_EVERY_APPLES = 3;
const BLOCK_EVERY_SECONDS = 22;
const SWIPE_THRESHOLD = 8;

interface Cell {
  x: number;
  y: number;
}

interface PendingBlock extends Cell {
  timer: number;
}

const DIRS: Record<string, Cell> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

const KEY_TO_DIR: Record<string, keyof typeof DIRS> = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
};

const wrap = (n: number) => (n + SNAKE_GRID) % SNAKE_GRID;
const same = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;

export const createSnake: GameFactory = (api: GameApi): GameInstance => {
  const mid = Math.floor(SNAKE_GRID / 2);
  let snake: Cell[] = [
    { x: mid - 0, y: mid },
    { x: mid - 1, y: mid },
    { x: mid - 2, y: mid },
  ];
  let prevSnake: Cell[] = snake.map((s) => ({ ...s }));
  let dir: Cell = DIRS.right;
  const queue: Cell[] = [];
  let growth = 0;
  let stepTime = START_STEP;
  let stepTimer = START_STEP * 0.99;
  let applesEaten = 0;
  let score = 0;
  let elapsed = 0;
  let blockClock = 0;
  let deathTimer = 0;
  let dead = false;
  let bannerTime = 0;
  let bannerText = '';
  let lastInfoSec = -1;
  let swallowingApple: Cell | null = null;
  let swipeStart: Cell | null = null;

  const apples: Cell[] = [];
  const blocks: Cell[] = [];
  const pendingBlocks: PendingBlock[] = [];
  const particles: Particle[] = [];
  const floats: FloatText[] = [];

  const level = () => 1 + Math.floor(applesEaten / BLOCK_EVERY_APPLES);

  const isSnake = (c: Cell) => snake.some((s) => same(s, c));
  const isBlock = (c: Cell) => blocks.some((b) => same(b, c)) || pendingBlocks.some((b) => same(b, c));
  const isApple = (c: Cell) => apples.some((a) => same(a, c));
  const isFree = (c: Cell) => !isSnake(c) && !isBlock(c) && !isApple(c);

  const freeCells = () => {
    const cells: Cell[] = [];
    for (let y = 0; y < SNAKE_GRID; y++) {
      for (let x = 0; x < SNAKE_GRID; x++) {
        if (isFree({ x, y })) cells.push({ x, y });
      }
    }
    return cells;
  };

  /** True if every non-block square is still reachable from the head (wrapping edges), i.e. no pockets get sealed off. */
  const staysConnected = (extra: Cell) => {
    const blocked = (c: Cell) => isBlock(c) || same(c, extra);
    const start = snake[0];
    const seen = new Set<string>([`${start.x},${start.y}`]);
    const stack: Cell[] = [start];
    while (stack.length) {
      const cur = stack.pop() as Cell;
      for (const d of Object.values(DIRS)) {
        const next = { x: wrap(cur.x + d.x), y: wrap(cur.y + d.y) };
        const key = `${next.x},${next.y}`;
        if (seen.has(key) || blocked(next)) continue;
        seen.add(key);
        stack.push(next);
      }
    }
    let open = 0;
    for (let y = 0; y < SNAKE_GRID; y++) {
      for (let x = 0; x < SNAKE_GRID; x++) {
        if (!blocked({ x, y })) open++;
      }
    }
    return seen.size === open;
  };

  const spawnApple = () => {
    const cells = freeCells();
    if (!cells.length) return false;
    apples.push(cells[Math.floor(Math.random() * cells.length)]);
    return true;
  };

  const queueBlock = () => {
    if (blocks.length + pendingBlocks.length >= MAX_BLOCKS) return;
    const head = snake[0];
    const candidates = freeCells().filter((c) => {
      // Keep a clear runway ahead of the head so a new block never ambushes the player.
      for (let step = 1; step <= 3; step++) {
        if (c.x === wrap(head.x + dir.x * step) && c.y === wrap(head.y + dir.y * step)) return false;
      }
      const dx = Math.min(Math.abs(c.x - head.x), SNAKE_GRID - Math.abs(c.x - head.x));
      const dy = Math.min(Math.abs(c.y - head.y), SNAKE_GRID - Math.abs(c.y - head.y));
      return dx + dy > 2 && staysConnected(c);
    });
    if (!candidates.length) return;
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    pendingBlocks.push({ ...pick, timer: BLOCK_WARNING_SECONDS });
  };

  const tryTurn = (name: keyof typeof DIRS) => {
    const next = DIRS[name];
    const last = queue.length ? queue[queue.length - 1] : dir;
    // No reversing into yourself, and ignore repeats.
    if (next.x === -last.x && next.y === -last.y) return;
    if (next.x === last.x && next.y === last.y) return;
    if (queue.length < 2) queue.push(next);
  };

  const currentStepTime = () =>
    Math.max(MIN_STEP, START_STEP - applesEaten * APPLE_STEP_DECREASE - elapsed * TIME_STEP_DECREASE);

  const speedMultiplier = () => START_STEP / stepTime;

  const syncInfo = () => {
    const blocksCount = blocks.length + pendingBlocks.length;
    const speedLabel = `${speedMultiplier().toFixed(1)}x`;
    api.setInfo(
      blocksCount > 0
        ? `Level ${level()} · ${speedLabel} · ${blocksCount} blocks`
        : `Level ${level()} · ${speedLabel}`
    );
  };

  const die = () => {
    dead = true;
    deathTimer = 0.9;
    prevSnake = snake.map((s) => ({ ...s }));
    swallowingApple = null;
    api.sfx('hit');
    for (const seg of snake) {
      burst(particles, seg.x * CELL + CELL / 2, HUD_H + seg.y * CELL + CELL / 2, ['#5ad469', '#2d9b43', '#c6ffd0'], 4, {
        speed: 60,
        life: 0.8,
        size: 2,
        gravity: 80,
      });
    }
  };

  const step = () => {
    swallowingApple = null;
    if (queue.length) dir = queue.shift() as Cell;
    const head = snake[0];
    const next = { x: wrap(head.x + dir.x), y: wrap(head.y + dir.y) };

    // The tail square is vacated this step (unless we're growing), so moving into it is safe.
    const body = growth > 0 ? snake : snake.slice(0, -1);
    if (body.some((s) => same(s, next)) || blocks.some((b) => same(b, next))) {
      die();
      return;
    }

    prevSnake = snake.map((s) => ({ ...s }));
    snake.unshift(next);
    if (growth > 0) growth--;
    else snake.pop();

    const appleIndex = apples.findIndex((a) => same(a, next));
    if (appleIndex >= 0) {
      swallowingApple = { ...apples[appleIndex] };
      apples.splice(appleIndex, 1);
      applesEaten++;
      growth++;
      const points = 10 + Math.floor(snake.length / 4) * 2;
      score += points;
      api.setScore(score);
      api.sfx('eat');
      stepTime = currentStepTime();
      burst(particles, next.x * CELL + CELL / 2, HUD_H + next.y * CELL + CELL / 2, ['#ff4d4d', '#ffd1d1', '#7bd45a'], 8, {
        speed: 55,
        life: 0.5,
        gravity: 60,
      });
      floats.push({
        x: next.x * CELL + CELL / 2,
        y: HUD_H + next.y * CELL,
        text: `+${points}`,
        color: '#fff2a8',
        life: 0.7,
      });

      if (applesEaten % BLOCK_EVERY_APPLES === 0) {
        queueBlock();
        bannerText = `LEVEL ${level()}`;
        bannerTime = 1.3;
        api.sfx('levelup');
      }
      syncInfo();

      while (apples.length < APPLES_ON_BOARD) {
        if (!spawnApple()) break;
      }
      if (!apples.length) {
        // Board completely full: perfect game.
        score += 500;
        api.setScore(score);
        api.setInfo('Board cleared!');
        api.sfx('levelup');
        api.gameOver();
      }
    }
  };

  syncInfo();
  for (let i = 0; i < APPLES_ON_BOARD; i++) spawnApple();

  return {
    keyDown(code) {
      const name = KEY_TO_DIR[code];
      if (name) tryTurn(name);
    },
    pointerDown(x, y) {
      swipeStart = { x, y };
    },
    pointerUp(x, y) {
      if (!swipeStart) return;
      const dx = x - swipeStart.x;
      const dy = y - swipeStart.y;
      swipeStart = null;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_THRESHOLD) return;
      if (Math.abs(dx) > Math.abs(dy)) tryTurn(dx > 0 ? 'right' : 'left');
      else tryTurn(dy > 0 ? 'down' : 'up');
    },

    update(dt) {
      bannerTime = Math.max(0, bannerTime - dt);
      updateParticles(particles, dt);
      updateFloatTexts(floats, dt);

      if (dead) {
        deathTimer -= dt;
        if (deathTimer <= 0) {
          api.sfx('gameover');
          api.gameOver();
          dead = false;
          deathTimer = 99;
        }
        return;
      }

      elapsed += dt;
      stepTime = currentStepTime();
      const infoSec = Math.floor(elapsed);
      if (infoSec !== lastInfoSec) {
        lastInfoSec = infoSec;
        syncInfo();
      }

      blockClock += dt;
      if (blockClock >= BLOCK_EVERY_SECONDS) {
        blockClock = 0;
        queueBlock();
        syncInfo();
      }

      for (let i = pendingBlocks.length - 1; i >= 0; i--) {
        pendingBlocks[i].timer -= dt;
        if (pendingBlocks[i].timer <= 0) {
          const { x, y } = pendingBlocks[i];
          pendingBlocks.splice(i, 1);
          // If the snake happens to be sitting on the square, try again a moment later.
          if (isSnake({ x, y })) {
            pendingBlocks.push({ x, y, timer: 0.4 });
          } else {
            blocks.push({ x, y });
            burst(particles, x * CELL + CELL / 2, HUD_H + y * CELL + CELL / 2, ['#9aa3b5', '#5c6577'], 6, {
              speed: 35,
              life: 0.4,
              gravity: 50,
            });
          }
        }
      }

      stepTimer += dt;
      while (stepTimer >= stepTime && !dead) {
        stepTimer -= stepTime;
        step();
      }
    },

    render(ctx) {
      // HUD bar
      rect(ctx, '#141a14', 0, 0, W, HUD_H);
      rect(ctx, '#2b3a2b', 0, HUD_H - 1, W, 1);
      // Apple icon
      rect(ctx, '#e63946', 5, 4, 7, 7);
      rect(ctx, '#ff8a92', 6, 5, 2, 2);
      rect(ctx, '#4caf50', 8, 2, 3, 2);
      text(ctx, String(applesEaten), 16, 4, '#ffe08a', { size: 8 });
      text(ctx, `LEN ${snake.length}`, W / 2, 4, '#bff0c8', { size: 8, align: 'center' });
      text(ctx, `LV ${level()}`, W - 5, 4, '#9fd0ff', { size: 8, align: 'right' });

      // Board tiles
      for (let y = 0; y < SNAKE_GRID; y++) {
        for (let x = 0; x < SNAKE_GRID; x++) {
          const dark = (x + y) % 2 === 0;
          rect(ctx, dark ? '#2e7d32' : '#388e3c', x * CELL, HUD_H + y * CELL, CELL, CELL);
          rect(ctx, dark ? '#348a39' : '#3e9a44', x * CELL + 2, HUD_H + y * CELL + 2, 3, 1);
        }
      }

      // Pending blocks: hazard warning
      for (const pb of pendingBlocks) {
        const px = pb.x * CELL;
        const py = HUD_H + pb.y * CELL;
        const on = Math.floor(pb.timer * 6) % 2 === 0;
        rect(ctx, on ? '#ffcc00' : '#7a5f00', px + 1, py + 1, CELL - 2, CELL - 2);
        for (let i = -CELL; i < CELL; i += 6) {
          for (let k = 0; k < CELL - 2; k++) {
            const bx = px + 1 + i + k;
            if (bx > px && bx < px + CELL - 1) rect(ctx, '#201800', bx, py + 1 + k, 2, 1);
          }
        }
        text(ctx, '!', px + CELL / 2, py + 5, '#ffffff', { size: 10, align: 'center' });
      }

      // Solid blocks (stone bricks)
      for (const b of blocks) {
        const px = b.x * CELL;
        const py = HUD_H + b.y * CELL;
        rect(ctx, '#3a4150', px, py, CELL, CELL);
        rect(ctx, '#8d96a8', px + 1, py + 1, CELL - 2, CELL - 2);
        rect(ctx, '#aab3c4', px + 1, py + 1, CELL - 2, 2);
        rect(ctx, '#6b7487', px + 1, py + CELL - 3, CELL - 2, 2);
        rect(ctx, '#5a6275', px + 1, py + CELL / 2, CELL - 2, 1);
        rect(ctx, '#5a6275', px + CELL / 2 - 4, py + 2, 1, CELL / 2 - 2);
        rect(ctx, '#5a6275', px + CELL / 2 + 3, py + CELL / 2, 1, CELL / 2 - 2);
      }

      // Apples (including the apple currently being swallowed by the gliding head)
      const moveProgress = dead ? 1 : Math.min(1, Math.max(0, stepTimer / Math.max(0.001, stepTime)));
      const drawAppleAt = (a: Cell) => {
        const px = a.x * CELL;
        const py = HUD_H + a.y * CELL;
        rect(ctx, '#7a1010', px + 4, py + 5, 12, 12);
        rect(ctx, '#7a1010', px + 3, py + 7, 14, 8);
        rect(ctx, '#e63946', px + 4, py + 6, 12, 10);
        rect(ctx, '#e63946', px + 3, py + 8, 14, 6);
        rect(ctx, '#ff8a92', px + 5, py + 7, 3, 3);
        rect(ctx, '#5b3a1a', px + 9, py + 2, 2, 4);
        rect(ctx, '#4caf50', px + 11, py + 2, 4, 2);
        rect(ctx, '#2e7d32', px + 12, py + 3, 3, 1);
      };
      for (const a of apples) drawAppleAt(a);
      if (swallowingApple && moveProgress < 0.72) {
        drawAppleAt(swallowingApple);
      }

      // Snake (60fps sub-cell interpolation with seamless corner elbows and edge wrapping)
      const blink = dead && Math.floor(deathTimer * 10) % 2 === 0;
      if (!blink) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, HUD_H, W, H - HUD_H);
        ctx.clip();

        const wrapAxisDelta = (from: number, to: number) => {
          let delta = to - from;
          if (delta > 1) delta -= SNAKE_GRID;
          if (delta < -1) delta += SNAKE_GRID;
          return delta;
        };

        const wrapFloat = (v: number) => ((v % SNAKE_GRID) + SNAKE_GRID) % SNAKE_GRID;

        const drawSegmentAt = (gx: number, gy: number, idx: number) => {
          const t = snake.length > 1 ? idx / (snake.length - 1) : 0;
          const inset = idx === 0 ? 1 : 2 + Math.floor(t * 2);
          const outline = '#0f3d1b';
          const base = idx % 2 === 0 ? '#5ad469' : '#4ac45a';
          const xOffsets = gx > SNAKE_GRID - 1 ? [0, -SNAKE_GRID] : gx < 0 ? [0, SNAKE_GRID] : [0];
          const yOffsets = gy > SNAKE_GRID - 1 ? [0, -SNAKE_GRID] : gy < 0 ? [0, SNAKE_GRID] : [0];

          for (const ox of xOffsets) {
            for (const oy of yOffsets) {
              const px = (gx + ox) * CELL;
              const py = HUD_H + (gy + oy) * CELL;
              rect(ctx, outline, px + inset - 1, py + inset - 1, CELL - inset * 2 + 2, CELL - inset * 2 + 2);
              rect(ctx, base, px + inset, py + inset, CELL - inset * 2, CELL - inset * 2);
              rect(ctx, '#9af5a6', px + inset, py + inset, CELL - inset * 2, 2);
              rect(ctx, '#2d9b43', px + inset, py + CELL - inset - 2, CELL - inset * 2, 2);
            }
          }
        };

        for (let i = snake.length - 1; i >= 0; i--) {
          const curr = snake[i];
          const prev = prevSnake[Math.min(i, prevSnake.length - 1)] ?? curr;

          // Fill corner pivot tile cleanly during 90-degree turns so body stays continuous
          if (i >= 1) {
            const ahead = snake[i - 1];
            const dxTurn = Math.abs(wrapAxisDelta(prev.x, ahead.x));
            const dyTurn = Math.abs(wrapAxisDelta(prev.y, ahead.y));
            if (dxTurn > 0 && dyTurn > 0) {
              drawSegmentAt(curr.x, curr.y, i);
            }
          }

          let gx = wrapFloat(prev.x + wrapAxisDelta(prev.x, curr.x) * moveProgress);
          let gy = wrapFloat(prev.y + wrapAxisDelta(prev.y, curr.y) * moveProgress);
          if (dead && i === 0) {
            gx = wrapFloat(gx + dir.x * 0.22);
            gy = wrapFloat(gy + dir.y * 0.22);
          }
          drawSegmentAt(gx, gy, i);
        }

        // Head details (interpolated in lockstep with head segment)
        const currHead = snake[0];
        const prevHead = prevSnake[0] ?? currHead;
        let headGx = wrapFloat(prevHead.x + wrapAxisDelta(prevHead.x, currHead.x) * moveProgress);
        let headGy = wrapFloat(prevHead.y + wrapAxisDelta(prevHead.y, currHead.y) * moveProgress);
        if (dead) {
          headGx = wrapFloat(headGx + dir.x * 0.22);
          headGy = wrapFloat(headGy + dir.y * 0.22);
        }
        const headXOffsets = headGx > SNAKE_GRID - 1 ? [0, -SNAKE_GRID] : [0];
        const headYOffsets = headGy > SNAKE_GRID - 1 ? [0, -SNAKE_GRID] : [0];
        const fx = dir.x;
        const fy = dir.y;
        const eyeOffsets =
          fx !== 0
            ? [
                [fx > 0 ? 12 : 4, 5],
                [fx > 0 ? 12 : 4, 12],
              ]
            : [
                [5, fy > 0 ? 12 : 4],
                [12, fy > 0 ? 12 : 4],
              ];

        for (const ox of headXOffsets) {
          for (const oy of headYOffsets) {
            const hx = (headGx + ox) * CELL;
            const hy = HUD_H + (headGy + oy) * CELL;
            for (const [ex, ey] of eyeOffsets) {
              rect(ctx, '#ffffff', hx + ex, hy + ey, 3, 3);
              rect(ctx, '#101010', hx + ex + (fx > 0 ? 1 : 0), hy + ey + (fy > 0 ? 1 : 0), 2, 2);
            }
            // Tongue flicker
            if (Math.floor(elapsed * 4) % 2 === 0 && !dead) {
              const tx = hx + CELL / 2 + fx * (CELL / 2);
              const ty = hy + CELL / 2 + fy * (CELL / 2);
              if (fx !== 0) rect(ctx, '#ff3355', tx + (fx > 0 ? 0 : -3), ty - 1, 3, 2);
              else rect(ctx, '#ff3355', tx - 1, ty + (fy > 0 ? 0 : -3), 2, 3);
            }
          }
        }

        ctx.restore();
      }

      drawParticles(ctx, particles);
      drawFloatTexts(ctx, floats);

      if (bannerTime > 0) {
        ctx.globalAlpha = Math.min(1, bannerTime * 2);
        text(ctx, bannerText, W / 2, HUD_H + 56, '#ffffff', { size: 14, align: 'center' });
        if (blocks.length + pendingBlocks.length > 0) {
          text(ctx, 'Watch for blocks!', W / 2, HUD_H + 76, '#ffcc66', { size: 8, align: 'center' });
        }
        ctx.globalAlpha = 1;
      }
    },
  };
};
