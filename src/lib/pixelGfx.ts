/** Small helpers for chunky, low-resolution "32-bit era" rendering on a canvas. */

const spriteCache = new Map<string, HTMLCanvasElement>();

export const rand = (min: number, max: number) => min + Math.random() * (max - min);
export const randInt = (min: number, max: number) => Math.floor(rand(min, max + 1));
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Builds (and caches) an offscreen canvas from rows of palette characters. '.' is transparent. */
export function makeSprite(rows: string[], palette: Record<string, string>): HTMLCanvasElement {
  const key = `${rows.join('/')}|${JSON.stringify(palette)}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const height = rows.length;
  const width = Math.max(...rows.map((row) => row.length));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const color = palette[row[x]];
        if (color) {
          ctx.fillStyle = color;
          ctx.fillRect(x, y, 1, 1);
        }
      }
    });
  }
  spriteCache.set(key, canvas);
  return canvas;
}

interface BlitOptions {
  flipX?: boolean;
  alpha?: number;
  rotate?: number;
  /** Anchor the sprite by its center instead of its top-left corner. */
  center?: boolean;
}

export function blit(
  ctx: CanvasRenderingContext2D,
  sprite: HTMLCanvasElement,
  x: number,
  y: number,
  options: BlitOptions = {}
) {
  const { flipX = false, alpha = 1, rotate = 0, center = false } = options;
  const w = sprite.width;
  const h = sprite.height;
  const needsTransform = flipX || rotate !== 0 || alpha !== 1;

  if (!needsTransform) {
    ctx.drawImage(sprite, Math.round(center ? x - w / 2 : x), Math.round(center ? y - h / 2 : y));
    return;
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(Math.round(x), Math.round(y));
  if (rotate) ctx.rotate(rotate);
  if (flipX) ctx.scale(-1, 1);
  ctx.drawImage(sprite, center ? -w / 2 : 0, center ? -h / 2 : 0);
  ctx.restore();
}

export function rect(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

/** Pixel text: canvas text on a tiny canvas looks suitably chunky once scaled up. */
export function text(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  color = '#ffffff',
  options: { size?: number; align?: CanvasTextAlign; shadow?: string } = {}
) {
  const { size = 8, align = 'left', shadow = '#000000' } = options;
  ctx.font = `bold ${size}px ui-monospace, "Courier New", monospace`;
  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  if (shadow) {
    ctx.fillStyle = shadow;
    ctx.fillText(value, Math.round(x) + 1, Math.round(y) + 1);
  }
  ctx.fillStyle = color;
  ctx.fillText(value, Math.round(x), Math.round(y));
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
  gravity: number;
}

export function burst(
  particles: Particle[],
  x: number,
  y: number,
  colors: string[],
  count: number,
  options: { speed?: number; life?: number; size?: number; gravity?: number } = {}
) {
  const { speed = 60, life = 0.6, size = 2, gravity = 0 } = options;
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const velocity = rand(speed * 0.3, speed);
    const maxLife = rand(life * 0.6, life);
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * velocity,
      vy: Math.sin(angle) * velocity,
      life: maxLife,
      maxLife,
      color: colors[Math.floor(Math.random() * colors.length)],
      size,
      gravity,
    });
  }
}

export function updateParticles(particles: Particle[], dt: number) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      particles.splice(i, 1);
      continue;
    }
    p.vy += p.gravity * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }
}

export function drawParticles(ctx: CanvasRenderingContext2D, particles: Particle[]) {
  for (const p of particles) {
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.maxLife));
    ctx.fillStyle = p.color;
    ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

/** Floating "+10" style popups. */
export interface FloatText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

export function updateFloatTexts(items: FloatText[], dt: number) {
  for (let i = items.length - 1; i >= 0; i--) {
    items[i].life -= dt;
    items[i].y -= 18 * dt;
    if (items[i].life <= 0) items.splice(i, 1);
  }
}

export function drawFloatTexts(ctx: CanvasRenderingContext2D, items: FloatText[]) {
  for (const item of items) {
    ctx.globalAlpha = Math.min(1, item.life * 2);
    text(ctx, item.text, item.x, item.y, item.color, { size: 8, align: 'center' });
  }
  ctx.globalAlpha = 1;
}

/** Vertical banded gradient (hard bands instead of smooth blending, for that 16/32-bit sky look). */
export function bandedGradient(
  ctx: CanvasRenderingContext2D,
  colors: string[],
  width: number,
  top: number,
  bottom: number
) {
  const bandHeight = (bottom - top) / colors.length;
  colors.forEach((color, i) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, Math.floor(top + i * bandHeight), width, Math.ceil(bandHeight) + 1);
  });
}

// ---- Hearts (supports half hearts) ----------------------------------------------------------

const HEART_ROWS = [
  '.OOO.OOO.',
  'OHHRORRRO',
  'OHRRRRRRO',
  'ORRRRRRRO',
  '.ORRRRRO.',
  '..ORRRO..',
  '...ORO...',
  '....O....',
];
const HEART_PALETTE = { O: '#3a0d1c', H: '#ffb3c1', R: '#ff3355', E: '#4a2a3c' };

function heartRows(kind: 'full' | 'half' | 'empty') {
  return HEART_ROWS.map((row) =>
    row
      .split('')
      .map((ch, i) => {
        if (kind === 'full') return ch;
        if (kind === 'empty') return ch === 'R' || ch === 'H' ? 'E' : ch;
        // half: right side empty
        return i >= 5 && (ch === 'R' || ch === 'H') ? 'E' : i === 4 && ch === 'R' ? 'R' : ch;
      })
      .join('')
  );
}

/** `halves` is the number of half-hearts remaining (2 per full heart). */
export function drawHearts(
  ctx: CanvasRenderingContext2D,
  halves: number,
  maxHearts: number,
  x: number,
  y: number,
  flash = false
) {
  for (let i = 0; i < maxHearts; i++) {
    const remaining = halves - i * 2;
    const kind: 'full' | 'half' | 'empty' = remaining >= 2 ? 'full' : remaining === 1 ? 'half' : 'empty';
    const sprite = makeSprite(heartRows(kind), HEART_PALETTE);
    blit(ctx, sprite, x + i * 11, y, { alpha: flash && kind !== 'empty' ? 0.55 : 1 });
  }
}
