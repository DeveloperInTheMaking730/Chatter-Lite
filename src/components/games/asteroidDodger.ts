import {
  bandedGradient,
  blit,
  burst,
  clamp,
  drawFloatTexts,
  drawHearts,
  drawParticles,
  makeSprite,
  rand,
  rect,
  text,
  updateFloatTexts,
  updateParticles,
  type FloatText,
  type Particle,
} from '../../lib/pixelGfx';
import type { GameApi, GameFactory, GameInstance } from './gameTypes';

export const ASTEROID_DODGER_SIZE = { width: 320, height: 180 };

const W = ASTEROID_DODGER_SIZE.width;
const H = ASTEROID_DODGER_SIZE.height;
const SHIP_X = 24;
const SHIP_Y = H - 24;
const SHIP_RADIUS = 9;
const MAX_LIVES = 3;
const LASER_SPEED = 300;
const AUTO_FIRE_INTERVAL = 0.3;
const CLICK_FIRE_MIN_GAP = 0.09;

const SHIP_ROWS = [
  'GG..........',
  'DGGG........',
  'DDGWGG......',
  'DDGWWWGG....',
  'DDGWBBWWGG..',
  'DDGWBBWWGGGG',
  'DDGWWWGG....',
  'DDGWGG......',
  'DGGG........',
  'GG..........',
];
const SHIP_PALETTE = { G: '#8e9cba', W: '#e3ebfa', D: '#4a5575', B: '#4fd0ff' };

const SPACE_BANDS = [
  '#05030f', '#07041a', '#0a0624', '#0e0830', '#140b3a', '#1b0f45',
  '#241350', '#2d1759', '#381a60', '#451d64',
];

interface Asteroid {
  x: number;
  y: number;
  vx: number;
  vy: number;
  tier: 1 | 2 | 3;
  radius: number;
  angle: number;
  spin: number;
  sprite: HTMLCanvasElement;
}

interface Laser {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
}

const TIER_RADIUS: Record<1 | 2 | 3, number> = { 1: 5, 2: 9, 3: 14 };
const TIER_SCORE: Record<1 | 2 | 3, number> = { 1: 100, 2: 50, 3: 20 };

const spriteVariants = new Map<string, HTMLCanvasElement[]>();

/** Procedurally shaded, outlined rock with a light source at the upper left. */
function buildAsteroidSprite(radius: number, seed: number): HTMLCanvasElement {
  const size = radius * 2 + 5;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const lobes = Array.from({ length: 8 }, (_, i) => 0.78 + 0.22 * Math.abs(Math.sin(seed * 12.9898 + i * 78.233)));
  const center = size / 2;
  const inside = (px: number, py: number) => {
    const dx = px + 0.5 - center;
    const dy = py + 0.5 - center;
    const dist = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx) + Math.PI;
    const idx = (angle / (Math.PI * 2)) * lobes.length;
    const a = lobes[Math.floor(idx) % lobes.length];
    const b = lobes[(Math.floor(idx) + 1) % lobes.length];
    const t = idx - Math.floor(idx);
    return dist <= radius * (a * (1 - t) + b * t);
  };

  const craters = Array.from({ length: Math.max(1, Math.round(radius / 5)) }, (_, i) => ({
    x: center + Math.cos(seed * 5 + i * 2.1) * radius * 0.45,
    y: center + Math.sin(seed * 3 + i * 1.7) * radius * 0.45,
    r: Math.max(1, radius * 0.2),
  }));

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!inside(x, y)) continue;
      const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
      let color: string;
      if (edge) {
        color = '#2a2019';
      } else {
        const nx = (x + 0.5 - center) / radius;
        const ny = (y + 0.5 - center) / radius;
        const light = -(nx * 0.6 + ny * 0.7);
        color = light > 0.25 ? '#c9b49a' : light > -0.25 ? '#98826c' : '#6a5847';
        for (const c of craters) {
          if (Math.hypot(x - c.x, y - c.y) < c.r) color = light > 0 ? '#7d6a58' : '#54453a';
        }
      }
      ctx.fillStyle = color;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return canvas;
}

function asteroidSprite(tier: 1 | 2 | 3): HTMLCanvasElement {
  const key = String(tier);
  let variants = spriteVariants.get(key);
  if (!variants) {
    variants = [1.3, 2.7, 4.1].map((seed) => buildAsteroidSprite(TIER_RADIUS[tier], seed));
    spriteVariants.set(key, variants);
  }
  return variants[Math.floor(Math.random() * variants.length)];
}

export const createAsteroidDodger: GameFactory = (api: GameApi): GameInstance => {
  let lives = MAX_LIVES;
  let score = 0;
  let elapsed = 0;
  let spawnTimer = 1.2;
  let fireCooldown = 0.2;
  let invulnerable = 0;
  let flash = 0;
  let shake = 0;
  let bannerTime = 0;
  let bannerText = '';
  let lastWave = 0;
  let aimX = W * 0.7;
  let aimY = H * 0.35;
  let pointerSeen = false;

  const asteroids: Asteroid[] = [];
  const lasers: Laser[] = [];
  const particles: Particle[] = [];
  const floats: FloatText[] = [];

  const backgroundStars = Array.from({ length: 70 }, () => ({
    x: rand(0, W),
    y: rand(0, H),
    speed: rand(2, 10),
    size: Math.random() < 0.15 ? 2 : 1,
    tint: Math.random() < 0.3 ? '#ffd9a0' : Math.random() < 0.5 ? '#a9c4ff' : '#ffffff',
  }));

  const difficulty = () => elapsed / 28 + score / 450;
  const wave = () => Math.floor(difficulty()) + 1;
  const aimAngle = () => Math.atan2(aimY - SHIP_Y, aimX - SHIP_X);

  api.setInfo('Wave 1');

  const spawnAsteroid = (tier: 1 | 2 | 3, x: number, y: number, vx: number, vy: number) => {
    asteroids.push({
      x,
      y,
      vx,
      vy,
      tier,
      radius: TIER_RADIUS[tier],
      angle: rand(0, Math.PI * 2),
      spin: rand(-1.6, 1.6),
      sprite: asteroidSprite(tier),
    });
  };

  const spawnWaveAsteroid = () => {
    const d = difficulty();
    // Enter from the top or right edge, aimed at the corner where the ship sits.
    const fromTop = Math.random() < 0.6;
    const x = fromTop ? rand(60, W + 10) : W + 16;
    const y = fromTop ? -16 : rand(-10, H - 60);
    const tierRoll = Math.random();
    const tier: 1 | 2 | 3 = tierRoll < 0.15 + d * 0.04 ? 1 : tierRoll < 0.5 + d * 0.03 ? 2 : 3;
    const baseSpeed = (18 + d * 4.5) * (tier === 1 ? 1.7 : tier === 2 ? 1.25 : 1);
    const targetX = SHIP_X + rand(-26, 40);
    const targetY = SHIP_Y + rand(-40, 14);
    const angle = Math.atan2(targetY - y, targetX - x);
    const speed = Math.min(95, baseSpeed) * rand(0.85, 1.2);
    spawnAsteroid(tier, x, y, Math.cos(angle) * speed, Math.sin(angle) * speed);
  };

  const fireLaser = () => {
    const angle = aimAngle();
    lasers.push({
      x: SHIP_X + Math.cos(angle) * 12,
      y: SHIP_Y + Math.sin(angle) * 12,
      vx: Math.cos(angle) * LASER_SPEED,
      vy: Math.sin(angle) * LASER_SPEED,
      angle,
    });
    api.sfx('shoot');
  };

  const destroyAsteroid = (index: number) => {
    const a = asteroids[index];
    asteroids.splice(index, 1);
    score += TIER_SCORE[a.tier];
    api.setScore(score);
    api.sfx('boom');
    burst(particles, a.x, a.y, ['#c9b49a', '#98826c', '#ffd9a0', '#ffffff'], 6 + a.tier * 4, {
      speed: 45 + a.tier * 12,
      life: 0.6,
      size: 2,
    });
    floats.push({ x: a.x, y: a.y - 6, text: `+${TIER_SCORE[a.tier]}`, color: '#ffe6a8', life: 0.7 });

    if (a.tier > 1) {
      const childTier = (a.tier - 1) as 1 | 2;
      const base = Math.atan2(a.vy, a.vx);
      const speed = Math.hypot(a.vx, a.vy) * 1.15;
      for (const offset of [-0.55, 0.55]) {
        spawnAsteroid(
          childTier,
          a.x,
          a.y,
          Math.cos(base + offset) * speed,
          Math.sin(base + offset) * speed
        );
      }
    }
  };

  return {
    pointerMove(x, y) {
      aimX = x;
      aimY = y;
      pointerSeen = true;
    },
    pointerDown(x, y) {
      aimX = x;
      aimY = y;
      pointerSeen = true;
      // Clicking squeezes off an extra shot on top of the steady auto-fire.
      if (fireCooldown < AUTO_FIRE_INTERVAL - CLICK_FIRE_MIN_GAP) {
        fireLaser();
        fireCooldown = AUTO_FIRE_INTERVAL;
      }
    },

    update(dt) {
      elapsed += dt;
      invulnerable = Math.max(0, invulnerable - dt);
      flash = Math.max(0, flash - dt);
      shake = Math.max(0, shake - dt);
      bannerTime = Math.max(0, bannerTime - dt);

      const currentWave = wave();
      if (currentWave !== lastWave) {
        if (lastWave !== 0) {
          bannerText = `WAVE ${currentWave}`;
          bannerTime = 1.6;
          api.sfx('levelup');
          // Each new wave opens with a short burst of rocks.
          for (let i = 0; i < Math.min(4, 1 + Math.floor(currentWave / 2)); i++) spawnWaveAsteroid();
        }
        lastWave = currentWave;
        api.setInfo(`Wave ${currentWave}`);
      }

      for (const s of backgroundStars) {
        s.x -= s.speed * dt;
        if (s.x < -2) {
          s.x = W + 2;
          s.y = rand(0, H);
        }
      }

      // Steady auto-fire toward the cursor
      fireCooldown -= dt;
      if (pointerSeen && fireCooldown <= 0) {
        fireLaser();
        fireCooldown = AUTO_FIRE_INTERVAL;
      }

      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawnWaveAsteroid();
        spawnTimer = Math.max(0.33, 1.7 - difficulty() * 0.13) * rand(0.75, 1.25);
      }

      // Lasers
      for (let i = lasers.length - 1; i >= 0; i--) {
        const laser = lasers[i];
        laser.x += laser.vx * dt;
        laser.y += laser.vy * dt;
        if (laser.x < -10 || laser.x > W + 10 || laser.y < -10 || laser.y > H + 10) {
          lasers.splice(i, 1);
        }
      }

      // Asteroids
      for (let i = asteroids.length - 1; i >= 0; i--) {
        const a = asteroids[i];
        a.x += a.vx * dt;
        a.y += a.vy * dt;
        a.angle += a.spin * dt;

        if (a.x < -40 || a.y > H + 40 || a.x > W + 60 || a.y < -60) {
          asteroids.splice(i, 1);
          continue;
        }

        // Laser hits (laser tip vs rock circle)
        let destroyed = false;
        for (let j = lasers.length - 1; j >= 0; j--) {
          const l = lasers[j];
          if (Math.hypot(l.x - a.x, l.y - a.y) <= a.radius + 2) {
            lasers.splice(j, 1);
            destroyAsteroid(i);
            destroyed = true;
            break;
          }
        }
        if (destroyed) continue;

        // Ship collision
        if (invulnerable <= 0 && Math.hypot(a.x - SHIP_X, a.y - SHIP_Y) <= a.radius + SHIP_RADIUS - 2) {
          asteroids.splice(i, 1);
          burst(particles, SHIP_X, SHIP_Y, ['#ff7a1a', '#ffd02b', '#ffffff', '#8e9cba'], 22, {
            speed: 90,
            life: 0.7,
            size: 2,
          });
          lives--;
          invulnerable = 1.4;
          flash = 0.35;
          shake = 0.3;
          api.sfx('hit');
          floats.push({ x: SHIP_X + 18, y: SHIP_Y - 18, text: 'HULL HIT!', color: '#ff7b8f', life: 1 });
          if (lives <= 0) {
            api.sfx('gameover');
            api.gameOver();
          }
        }
      }

      updateParticles(particles, dt);
      updateFloatTexts(floats, dt);
    },

    render(ctx) {
      ctx.save();
      if (shake > 0) ctx.translate(Math.round(rand(-2, 2)), Math.round(rand(-2, 2)));

      bandedGradient(ctx, SPACE_BANDS, W, 0, H);

      for (const s of backgroundStars) {
        rect(ctx, s.tint, s.x, s.y, s.size, s.size);
      }

      // Distant ringed planet
      rect(ctx, '#3a2d6b', 266, 30, 30, 30);
      rect(ctx, '#3a2d6b', 262, 34, 38, 22);
      rect(ctx, '#3a2d6b', 270, 26, 22, 38);
      rect(ctx, '#5a46a0', 270, 32, 18, 8);
      rect(ctx, '#2a1f52', 262, 44, 38, 2);
      rect(ctx, '#7d68c8', 256, 43, 50, 1);

      // Aim guide
      if (pointerSeen) {
        const angle = aimAngle();
        ctx.globalAlpha = 0.28;
        for (let d = 22; d < 190; d += 9) {
          rect(ctx, '#8fe3ff', SHIP_X + Math.cos(angle) * d, SHIP_Y + Math.sin(angle) * d, 1, 1);
        }
        ctx.globalAlpha = 1;
      }

      for (const a of asteroids) {
        blit(ctx, a.sprite, a.x, a.y, { center: true, rotate: a.angle });
      }

      // Lasers
      for (const l of lasers) {
        ctx.save();
        ctx.translate(Math.round(l.x), Math.round(l.y));
        ctx.rotate(l.angle);
        ctx.fillStyle = '#1b8cff';
        ctx.fillRect(-6, -1, 9, 3);
        ctx.fillStyle = '#9ff4ff';
        ctx.fillRect(-4, 0, 8, 1);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(1, 0, 3, 1);
        ctx.restore();
      }

      // Ship (blinks while recovering), with a flickering thruster
      const blink = invulnerable > 0 && Math.floor(invulnerable * 14) % 2 === 0;
      if (!blink) {
        const angle = aimAngle();
        ctx.save();
        ctx.translate(SHIP_X, SHIP_Y);
        ctx.rotate(angle);
        const flame = Math.floor(elapsed * 20) % 2 === 0 ? 5 : 3;
        rect(ctx, '#ff7a1a', -8 - flame, -2, flame, 4);
        rect(ctx, '#ffd02b', -8 - flame + 2, -1, Math.max(1, flame - 2), 2);
        const sprite = makeSprite(SHIP_ROWS, SHIP_PALETTE);
        blit(ctx, sprite, 0, 0, { center: true });
        ctx.restore();
      }

      drawParticles(ctx, particles);
      drawFloatTexts(ctx, floats);

      // Crosshair
      if (pointerSeen) {
        const cx = Math.round(aimX);
        const cy = Math.round(aimY);
        rect(ctx, '#8fe3ff', cx - 5, cy, 3, 1);
        rect(ctx, '#8fe3ff', cx + 3, cy, 3, 1);
        rect(ctx, '#8fe3ff', cx, cy - 5, 1, 3);
        rect(ctx, '#8fe3ff', cx, cy + 3, 1, 3);
      }
      ctx.restore();

      drawHearts(ctx, lives * 2, MAX_LIVES, 6, 6, flash > 0);
      text(ctx, String(score).padStart(6, '0'), W / 2, 6, '#ffe6a8', { size: 10, align: 'center' });
      text(ctx, `WAVE ${wave()}`, W - 6, 6, '#9fd0ff', { size: 8, align: 'right' });

      if (!pointerSeen) {
        text(ctx, 'Move your cursor to aim', W / 2, H / 2 + 10, '#d6e7ff', { size: 9, align: 'center' });
      }

      if (bannerTime > 0) {
        ctx.globalAlpha = clamp(bannerTime * 1.5, 0, 1);
        text(ctx, bannerText, W / 2, 58, '#ffffff', { size: 18, align: 'center' });
        text(ctx, 'They’re getting faster!', W / 2, 80, '#ffb36b', { size: 8, align: 'center' });
        ctx.globalAlpha = 1;
      }

      if (flash > 0) {
        ctx.globalAlpha = Math.min(0.28, flash);
        rect(ctx, '#ff2040', 0, 0, W, H);
        ctx.globalAlpha = 1;
      }
    },
  };
};
