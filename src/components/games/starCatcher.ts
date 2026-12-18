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

export const STAR_CATCHER_SIZE = { width: 320, height: 180 };

const W = STAR_CATCHER_SIZE.width;
const H = STAR_CATCHER_SIZE.height;
const GROUND_Y = 168;
const BOWL_TOP = 150;
const MAX_HEARTS = 3;
const MAX_HALVES = MAX_HEARTS * 2;
const BOWL_KEY_SPEED = 210;

const STAR_ROWS = [
  '.....Y.....',
  '.....Y.....',
  '....YWY....',
  'YYYYYWYYYYY',
  '.YYWWWWWYY.',
  '..YYWWWYY..',
  '..YYWWWYY..',
  '.YYYY.YYYY.',
  '.YY.....YY.',
];
const STAR_PALETTE = { Y: '#ffd93b', W: '#fff7b0' };

const FIREBALL_ROWS = [
  '....R....',
  '...ROR...',
  '..RROOR..',
  '..ROYOR..',
  '.RROYYOR.',
  '.ROYYYOR.',
  '.ROYWYOR.',
  '.ROYYYOR.',
  '..ROYOR..',
  '..RROOR..',
  '...RRR...',
];
const FIREBALL_PALETTE = { R: '#d7261e', O: '#ff7a1a', Y: '#ffd02b', W: '#fff6c8' };

const SKY_BANDS = [
  '#070b24', '#0a1030', '#0e1538', '#141a45', '#1b1f52', '#242761',
  '#2f2d70', '#3d357d', '#4e3a88', '#654092', '#7f4699', '#9b4c9c',
];

function bowlRows(width: number): string[] {
  const insets = [1, 0, 0, 1, 1, 2, 2, 3, 4, 6];
  return insets.map((rawInset, row) => {
    const inset = Math.min(rawInset, Math.floor((width - 4) / 2));
    const inner = width - inset * 2;
    const pad = '.'.repeat(inset);
    if (row === 0 || row === insets.length - 1) return pad + 'O'.repeat(inner) + pad;
    const fill = row === 1 ? 'L' : row <= 4 ? 'M' : 'D';
    return pad + 'O' + fill.repeat(inner - 2) + 'O' + pad;
  });
}
const BOWL_PALETTE = { O: '#3a2010', L: '#f0c987', M: '#c0813f', D: '#8a5426' };

interface FallingStar {
  x: number;
  y: number;
  vy: number;
  spin: number;
  phase: number;
}

interface Fireball {
  x: number;
  y: number;
  vy: number;
  baseX: number;
  sway: number;
  swayPhase: number;
  trail: number;
}

export const createStarCatcher: GameFactory = (api: GameApi): GameInstance => {
  let halves = MAX_HALVES;
  let score = 0;
  let caught = 0;
  let combo = 0;
  let elapsed = 0;
  let starTimer = 0.4;
  let fireTimer = 3.2;
  let invulnerable = 0;
  let flash = 0;
  let shake = 0;
  let bannerTime = 0;
  let bannerText = '';
  let lastLevel = 0;

  let bowlX = W / 2;
  let targetX = W / 2;
  let bowlVx = 0;
  let pointerControl = false;
  let leftHeld = false;
  let rightHeld = false;

  const stars: FallingStar[] = [];
  const fireballs: Fireball[] = [];
  const particles: Particle[] = [];
  const floats: FloatText[] = [];

  const backgroundStars = Array.from({ length: 48 }, () => ({
    x: Math.floor(rand(0, W)),
    y: Math.floor(rand(0, 120)),
    phase: rand(0, Math.PI * 2),
    bright: Math.random() < 0.25,
  }));

  /** Rises with every catch and with time survived, so the game keeps tightening the screws. */
  const difficulty = () => caught * 0.1 + elapsed / 35;
  const level = () => Math.floor(difficulty()) + 1;
  const bowlWidth = () => Math.max(20, 30 - Math.floor(difficulty()));
  /** Small forward inertia appears on harder levels (Lv 3+) and ramps up slowly. */
  const inertiaStrength = () => {
    const d = difficulty();
    return d >= 2 ? clamp(0.14 + (d - 2) * 0.085, 0, 1) : 0;
  };

  api.setInfo('Level 1');

  const loseHalves = (amount: number) => {
    halves = Math.max(0, halves - amount);
    combo = 0;
    if (halves <= 0) {
      api.sfx('gameover');
      api.gameOver();
    }
  };

  const spawnStar = () => {
    stars.push({
      x: rand(14, W - 14),
      y: -8,
      vy: Math.min(135, 40 + difficulty() * 9) * rand(0.9, 1.15),
      spin: rand(-1, 1),
      phase: rand(0, Math.PI * 2),
    });
  };

  const spawnFireball = () => {
    const d = difficulty();
    const x = rand(14, W - 14);
    fireballs.push({
      x,
      y: -10,
      vy: Math.min(175, 62 + d * 11) * rand(0.95, 1.1),
      baseX: x,
      // Later fireballs weave side to side, making them harder to read.
      sway: d > 3 ? Math.min(26, (d - 3) * 4.5) : 0,
      swayPhase: rand(0, Math.PI * 2),
      trail: 0,
    });
  };

  return {
    pointerMove(x) {
      pointerControl = true;
      targetX = x;
    },
    pointerDown(x) {
      pointerControl = true;
      targetX = x;
    },
    keyDown(code) {
      if (code === 'ArrowLeft' || code === 'KeyA') {
        pointerControl = false;
        leftHeld = true;
      }
      if (code === 'ArrowRight' || code === 'KeyD') {
        pointerControl = false;
        rightHeld = true;
      }
    },
    keyUp(code) {
      if (code === 'ArrowLeft' || code === 'KeyA') leftHeld = false;
      if (code === 'ArrowRight' || code === 'KeyD') rightHeld = false;
    },

    update(dt) {
      elapsed += dt;
      invulnerable = Math.max(0, invulnerable - dt);
      flash = Math.max(0, flash - dt);
      shake = Math.max(0, shake - dt);
      bannerTime = Math.max(0, bannerTime - dt);

      const d = difficulty();
      const currentLevel = level();
      const inertia = inertiaStrength();
      if (currentLevel !== lastLevel) {
        if (lastLevel !== 0) {
          bannerText = `LEVEL ${currentLevel}`;
          bannerTime = 1.6;
          api.sfx('levelup');
        }
        lastLevel = currentLevel;
        api.setInfo(inertia > 0 ? `Level ${currentLevel} · Drift` : `Level ${currentLevel}`);
      }

      // Bowl movement: crisp on early levels; subtle forward inertia drift appears and grows slowly on harder levels.
      const halfBowl = bowlWidth() / 2;
      const keyDir = (rightHeld ? 1 : 0) - (leftHeld ? 1 : 0);

      if (inertia <= 0) {
        const prevX = bowlX;
        if (keyDir !== 0) targetX += keyDir * BOWL_KEY_SPEED * dt;
        targetX = clamp(targetX, halfBowl, W - halfBowl);
        const follow = 1 - Math.pow(0.0005, dt);
        bowlX += (targetX - bowlX) * follow;
        bowlVx = dt > 0 ? (bowlX - prevX) / dt : 0;
      } else if (!pointerControl) {
        if (keyDir !== 0) {
          const desiredVx = keyDir * BOWL_KEY_SPEED;
          const accelBlend = 1 - Math.exp(-16 * dt);
          bowlVx += (desiredVx - bowlVx) * accelBlend;
        } else {
          // Lower friction as inertia increases so releasing a key carries slightly farther forward
          const friction = 34 - inertia * 25.5;
          bowlVx *= Math.exp(-friction * dt);
          if (Math.abs(bowlVx) < 2) bowlVx = 0;
        }
        bowlX += bowlVx * dt;
        if (bowlX <= halfBowl) {
          bowlX = halfBowl;
          if (bowlVx < 0) bowlVx = 0;
        } else if (bowlX >= W - halfBowl) {
          bowlX = W - halfBowl;
          if (bowlVx > 0) bowlVx = 0;
        }
        targetX = bowlX;
      } else {
        targetX = clamp(targetX, halfBowl, W - halfBowl);
        // Underdamped spring on harder levels creates subtle forward momentum past quick pointer stops
        const stiffness = 195 - inertia * 85;
        const damping = 2 * Math.sqrt(stiffness) * (1 - inertia * 0.42);
        const accel = (targetX - bowlX) * stiffness - bowlVx * damping;
        bowlVx += accel * dt;
        bowlX += bowlVx * dt;
        if (bowlX <= halfBowl) {
          bowlX = halfBowl;
          if (bowlVx < 0) bowlVx = 0;
        } else if (bowlX >= W - halfBowl) {
          bowlX = W - halfBowl;
          if (bowlVx > 0) bowlVx = 0;
        }
      }

      // Spawning
      starTimer -= dt;
      if (starTimer <= 0) {
        spawnStar();
        starTimer = Math.max(0.42, 1.25 - d * 0.055) * rand(0.8, 1.2);
      }
      fireTimer -= dt;
      if (fireTimer <= 0) {
        spawnFireball();
        fireTimer = Math.max(0.5, 2.5 - d * 0.13) * rand(0.8, 1.25);
      }

      // Stars
      for (let i = stars.length - 1; i >= 0; i--) {
        const star = stars[i];
        star.y += star.vy * dt;
        star.phase += star.spin * dt * 3;

        const inMouth =
          star.y >= BOWL_TOP - 2 &&
          star.y <= BOWL_TOP + 7 &&
          Math.abs(star.x - bowlX) <= bowlWidth() / 2 - 1;
        if (inMouth) {
          caught++;
          combo++;
          const points = 10 + 2 * Math.min(combo, 10);
          score += points;
          api.setScore(score);
          api.sfx('catch');
          burst(particles, star.x, BOWL_TOP, ['#ffd93b', '#fff7b0', '#ffffff'], 8, {
            speed: 55,
            life: 0.45,
            gravity: 90,
          });
          floats.push({ x: star.x, y: BOWL_TOP - 12, text: `+${points}`, color: '#fff7b0', life: 0.8 });
          stars.splice(i, 1);
          continue;
        }

        if (star.y > H + 6) {
          stars.splice(i, 1);
          // A missed star costs half a heart.
          api.sfx('miss');
          flash = 0.25;
          floats.push({ x: star.x, y: H - 22, text: '-½', color: '#ff8aa0', life: 0.9 });
          burst(particles, star.x, GROUND_Y, ['#ffd93b', '#8a6d10'], 5, { speed: 30, life: 0.4, gravity: 120 });
          loseHalves(1);
        }
      }

      // Fireballs
      for (let i = fireballs.length - 1; i >= 0; i--) {
        const fb = fireballs[i];
        fb.y += fb.vy * dt;
        fb.swayPhase += dt * 3.2;
        fb.x = fb.baseX + Math.sin(fb.swayPhase) * fb.sway;
        fb.trail += dt;

        if (Math.random() < 0.6) {
          particles.push({
            x: fb.x + rand(-2, 2),
            y: fb.y - 6,
            vx: rand(-6, 6),
            vy: -rand(5, 20),
            life: 0.3,
            maxLife: 0.3,
            color: Math.random() < 0.5 ? '#ff7a1a' : '#ffd02b',
            size: 1,
            gravity: 0,
          });
        }

        const overlapsBowl =
          fb.y + 5 >= BOWL_TOP &&
          fb.y - 5 <= BOWL_TOP + 10 &&
          Math.abs(fb.x - bowlX) <= bowlWidth() / 2 + 3;
        if (overlapsBowl) {
          burst(particles, fb.x, BOWL_TOP, ['#d7261e', '#ff7a1a', '#ffd02b', '#fff6c8'], 18, {
            speed: 90,
            life: 0.6,
            size: 2,
            gravity: 60,
          });
          fireballs.splice(i, 1);
          api.sfx('hit');
          shake = 0.3;
          flash = 0.35;
          invulnerable = 0.6;
          floats.push({ x: bowlX, y: BOWL_TOP - 14, text: '-1♥', color: '#ff5470', life: 1 });
          loseHalves(2);
          continue;
        }

        if (fb.y > GROUND_Y) {
          burst(particles, fb.x, GROUND_Y, ['#ff7a1a', '#ffd02b'], 8, { speed: 50, life: 0.4, gravity: 40 });
          fireballs.splice(i, 1);
        }
      }

      updateParticles(particles, dt);
      updateFloatTexts(floats, dt);
    },

    render(ctx) {
      ctx.save();
      if (shake > 0) {
        ctx.translate(Math.round(rand(-2, 2)), Math.round(rand(-2, 2)));
      }

      bandedGradient(ctx, SKY_BANDS, W, 0, 150);

      // Twinkling background stars
      for (const s of backgroundStars) {
        const twinkle = 0.5 + 0.5 * Math.sin(elapsed * 2 + s.phase);
        ctx.globalAlpha = 0.35 + twinkle * 0.65;
        rect(ctx, s.bright ? '#ffffff' : '#9fb4ff', s.x, s.y, s.bright ? 2 : 1, s.bright ? 2 : 1);
      }
      ctx.globalAlpha = 1;

      // Moon
      rect(ctx, '#f4eecf', 262, 18, 16, 16);
      rect(ctx, '#f4eecf', 260, 20, 20, 12);
      rect(ctx, '#f4eecf', 264, 16, 12, 20);
      rect(ctx, '#d6cfa6', 268, 22, 3, 3);
      rect(ctx, '#d6cfa6', 272, 28, 2, 2);

      // Layered hills
      for (let x = 0; x < W; x += 2) {
        const far = 132 + Math.sin(x * 0.03) * 8 + Math.sin(x * 0.011 + 1) * 6;
        rect(ctx, '#2a2160', x, far, 2, GROUND_Y - far);
        const near = 148 + Math.sin(x * 0.045 + 2) * 6 + Math.sin(x * 0.02) * 4;
        rect(ctx, '#1b1747', x, near, 2, GROUND_Y - near);
      }

      // Ground
      rect(ctx, '#1f5a34', 0, GROUND_Y, W, H - GROUND_Y);
      rect(ctx, '#2f8a4c', 0, GROUND_Y, W, 2);
      for (let x = 0; x < W; x += 6) {
        rect(ctx, '#2f8a4c', x, GROUND_Y + 4 + ((x / 6) % 2) * 3, 2, 1);
      }

      // Stars
      const starSprite = makeSprite(STAR_ROWS, STAR_PALETTE);
      for (const star of stars) {
        const pulse = Math.sin(star.phase) > 0.6;
        blit(ctx, starSprite, star.x, star.y, { center: true, alpha: pulse ? 0.75 : 1 });
      }

      // Fireballs (two flicker frames)
      const fireSprite = makeSprite(FIREBALL_ROWS, FIREBALL_PALETTE);
      for (const fb of fireballs) {
        blit(ctx, fireSprite, fb.x, fb.y, { center: true, flipX: Math.floor(fb.trail * 10) % 2 === 0 });
      }

      // Bowl (blinks while invulnerable)
      const blink = invulnerable > 0 && Math.floor(invulnerable * 16) % 2 === 0;
      if (!blink) {
        const sprite = makeSprite(bowlRows(bowlWidth()), BOWL_PALETTE);
        blit(ctx, sprite, bowlX - bowlWidth() / 2, BOWL_TOP);
      }

      drawParticles(ctx, particles);
      drawFloatTexts(ctx, floats);
      ctx.restore();

      // HUD (not affected by screen shake)
      drawHearts(ctx, halves, MAX_HEARTS, 6, 6, flash > 0);
      text(ctx, String(score).padStart(6, '0'), W / 2, 6, '#fff7b0', { size: 10, align: 'center' });
      text(ctx, `LV ${level()}`, W - 6, 6, '#9fd0ff', { size: 8, align: 'right' });

      if (bannerTime > 0) {
        ctx.globalAlpha = Math.min(1, bannerTime * 1.5);
        text(ctx, bannerText, W / 2, 62, '#ffffff', { size: 18, align: 'center' });
        text(ctx, 'Things are heating up!', W / 2, 84, '#ffb36b', { size: 8, align: 'center' });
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
