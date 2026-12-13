import { useEffect, useRef } from 'react';

export interface QuinnLoaderProps {
  /** Smoothly controls orbit speed (0 = slow/wide, 100 = fast/tight). */
  thinkingIntensity?: number;
  /** Diameter of the loader canvas in CSS pixels. */
  size?: number;
  /** Accessible label describing the current state. */
  label?: string;
  className?: string;
}

interface OrbiterConfig {
  phaseOffset: number;
  tiltX: number;
  tiltZ: number;
  speedMultiplier: number;
  baseRadiusFactor: number;
  hueShift: string;
  glowColor: string;
}

const ORBITERS: OrbiterConfig[] = [
  {
    phaseOffset: 0,
    tiltX: 0.48,
    tiltZ: 0.28,
    speedMultiplier: 1.0,
    baseRadiusFactor: 0.056,
    hueShift: '#93c5fd',
    glowColor: 'rgba(96, 165, 250, 0.75)',
  },
  {
    phaseOffset: Math.PI * 0.5,
    tiltX: -0.58,
    tiltZ: 1.05,
    speedMultiplier: 1.08,
    baseRadiusFactor: 0.048,
    hueShift: '#a5b4fc',
    glowColor: 'rgba(129, 140, 248, 0.75)',
  },
  {
    phaseOffset: Math.PI,
    tiltX: 0.66,
    tiltZ: -0.88,
    speedMultiplier: 0.94,
    baseRadiusFactor: 0.052,
    hueShift: '#67e8f9',
    glowColor: 'rgba(34, 211, 238, 0.75)',
  },
  {
    phaseOffset: Math.PI * 1.5,
    tiltX: -0.34,
    tiltZ: -0.42,
    speedMultiplier: 1.14,
    baseRadiusFactor: 0.044,
    hueShift: '#c4b5fd',
    glowColor: 'rgba(167, 139, 250, 0.75)',
  },
];

function clampIntensity(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

export function QuinnLoader({
  thinkingIntensity = 25,
  size = 112,
  label = 'Quinn is thinking',
  className = '',
}: QuinnLoaderProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const targetIntensityRef = useRef<number>(clampIntensity(thinkingIntensity));
  const currentIntensityRef = useRef<number>(clampIntensity(thinkingIntensity));
  const orbitPhaseRef = useRef<number>(0);
  const spinPhaseRef = useRef<number>(0);

  useEffect(() => {
    targetIntensityRef.current = clampIntensity(thinkingIntensity);
  }, [thinkingIntensity]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let lastTime = performance.now();
    let lastDrawTime = 0;
    const minFrameMs = size <= 44 ? 42 : 0;
    let isVisibleInViewport = true;
    let isPageVisible =
      typeof document === 'undefined' ? true : document.visibilityState === 'visible';
    const reducedMotionQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let prefersReducedMotion = Boolean(reducedMotionQuery?.matches);
    const useShadowFilter = size > 44;

    const drawScene = (now: number, advanceMotion: boolean) => {
      if (size <= 0) return;
      const dt = advanceMotion
        ? Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000))
        : 0;
      lastTime = now;
      lastDrawTime = now;

      if (advanceMotion) {
        // Exponential smoothing prevents abrupt speed/radius jumps when prop changes.
        const smoothFactor = 1 - Math.exp(-dt * 5.5);
        currentIntensityRef.current +=
          (targetIntensityRef.current - currentIntensityRef.current) * smoothFactor;
      } else {
        currentIntensityRef.current = targetIntensityRef.current;
      }

      const t = currentIntensityRef.current / 100;

      if (advanceMotion) {
        // Continuous phase integration guarantees zero frame jumps at any intensity.
        const orbitSpeed = 0.85 + t * 5.4; // rad/s: calm at 0, energetic at 100
        const spinSpeed = 0.35 + t * 1.45;
        orbitPhaseRef.current = (orbitPhaseRef.current + orbitSpeed * dt) % (Math.PI * 2000);
        spinPhaseRef.current = (spinPhaseRef.current + spinSpeed * dt) % (Math.PI * 2000);
      }

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetPx = Math.round(size * dpr);
      if (canvas.width !== targetPx || canvas.height !== targetPx) {
        canvas.width = targetPx;
        canvas.height = targetPx;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const centerRadius = size * (0.175 + t * 0.015);
      // Wide orbit for short/low-intensity prompts, tight orbit for deep/high-intensity prompts.
      const orbitRadius = size * (0.39 - t * 0.12);
      const focalLength = size * 2.25;

      // Build 3D renderables (4 orbiters + 1 central sphere at z = 0) and depth-sort back-to-front.
      type DrawItem =
        | { kind: 'center'; z: number }
        | {
            kind: 'orbiter';
            z: number;
            sx: number;
            sy: number;
            r: number;
            alpha: number;
            config: OrbiterConfig;
          };

      const items: DrawItem[] = [{ kind: 'center', z: 0 }];

      for (const cfg of ORBITERS) {
        const angle = orbitPhaseRef.current * cfg.speedMultiplier + cfg.phaseOffset;
        const x0 = orbitRadius * Math.cos(angle);
        const z0 = orbitRadius * Math.sin(angle);

        // Rotate orbital plane around X then Z for true 3D motion.
        const cosX = Math.cos(cfg.tiltX);
        const sinX = Math.sin(cfg.tiltX);
        const y1 = -z0 * sinX;
        const z1 = z0 * cosX;

        const cosZ = Math.cos(cfg.tiltZ);
        const sinZ = Math.sin(cfg.tiltZ);
        const x2 = x0 * cosZ - y1 * sinZ;
        const y2 = x0 * sinZ + y1 * cosZ;
        const z2 = z1;

        const perspective = focalLength / Math.max(focalLength * 0.4, focalLength - z2);
        const sx = cx + x2 * perspective;
        const sy = cy + y2 * perspective;
        const r = size * cfg.baseRadiusFactor * perspective;
        const depthNorm = (z2 + orbitRadius) / (2 * orbitRadius); // 0 (back) -> 1 (front)
        const alpha = 0.42 + depthNorm * 0.58;

        items.push({
          kind: 'orbiter',
          z: z2,
          sx,
          sy,
          r,
          alpha,
          config: cfg,
        });
      }

      // Sort back-to-front (smaller z is further away)
      items.sort((a, b) => a.z - b.z);

      for (const item of items) {
        if (item.kind === 'center') {
          // Outer ambient glow
          const glowRadius = centerRadius * (2.0 + t * 0.45);
          const aura = ctx.createRadialGradient(cx, cy, centerRadius * 0.25, cx, cy, glowRadius);
          aura.addColorStop(0, `rgba(56, 189, 248, ${0.38 + t * 0.24})`);
          aura.addColorStop(0.5, `rgba(59, 130, 246, ${0.16 + t * 0.14})`);
          aura.addColorStop(1, 'rgba(59, 130, 246, 0)');
          ctx.fillStyle = aura;
          ctx.beginPath();
          ctx.arc(cx, cy, glowRadius, 0, Math.PI * 2);
          ctx.fill();

          // Central sphere body with gently spinning specular highlight
          const highlightX = cx + Math.cos(spinPhaseRef.current) * centerRadius * 0.34;
          const highlightY = cy + Math.sin(spinPhaseRef.current * 0.7) * centerRadius * 0.22 - centerRadius * 0.22;
          const sphereGrad = ctx.createRadialGradient(
            highlightX,
            highlightY,
            centerRadius * 0.1,
            cx,
            cy,
            centerRadius
          );
          sphereGrad.addColorStop(0, '#e0f2fe');
          sphereGrad.addColorStop(0.32, '#38bdf8');
          sphereGrad.addColorStop(0.75, '#2563eb');
          sphereGrad.addColorStop(1, '#1e3a8a');

          ctx.save();
          if (useShadowFilter) {
            ctx.shadowColor = `rgba(56, 189, 248, ${0.55 + t * 0.3})`;
            ctx.shadowBlur = size * (0.1 + t * 0.08);
          }
          ctx.fillStyle = sphereGrad;
          ctx.beginPath();
          ctx.arc(cx, cy, centerRadius, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          // Subtle rotating latitude/meridian sheen inside the sphere
          ctx.save();
          ctx.beginPath();
          ctx.arc(cx, cy, centerRadius * 0.96, 0, Math.PI * 2);
          ctx.clip();
          const bandOffset = Math.sin(spinPhaseRef.current) * centerRadius * 0.6;
          ctx.strokeStyle = 'rgba(224, 242, 254, 0.28)';
          ctx.lineWidth = Math.max(1, size * 0.014);
          ctx.beginPath();
          ctx.ellipse(cx + bandOffset * 0.35, cy, centerRadius * 0.42, centerRadius * 0.94, 0.25, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        } else {
          ctx.save();
          ctx.globalAlpha = item.alpha;
          if (useShadowFilter) {
            ctx.shadowColor = item.config.glowColor;
            ctx.shadowBlur = item.r * (1.8 + t * 0.8);
          }

          const orbGrad = ctx.createRadialGradient(
            item.sx - item.r * 0.3,
            item.sy - item.r * 0.3,
            item.r * 0.1,
            item.sx,
            item.sy,
            item.r
          );
          orbGrad.addColorStop(0, '#ffffff');
          orbGrad.addColorStop(0.45, item.config.hueShift);
          orbGrad.addColorStop(1, '#1d4ed8');

          ctx.fillStyle = orbGrad;
          ctx.beginPath();
          ctx.arc(item.sx, item.sy, item.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    };

    const stopLoop = () => {
      if (rafId !== 0) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const tick = (now: number) => {
      rafId = 0;
      if (!isVisibleInViewport || !isPageVisible || prefersReducedMotion) {
        return;
      }
      if (minFrameMs === 0 || now - lastDrawTime >= minFrameMs) {
        drawScene(now, true);
      }
      rafId = requestAnimationFrame(tick);
    };

    const syncLoopState = () => {
      if (prefersReducedMotion) {
        stopLoop();
        drawScene(performance.now(), false);
        return;
      }
      if (isVisibleInViewport && isPageVisible) {
        if (rafId === 0) {
          lastTime = performance.now();
          rafId = requestAnimationFrame(tick);
        }
      } else {
        stopLoop();
      }
    };

    const handleVisibilityChange = () => {
      isPageVisible = document.visibilityState === 'visible';
      syncLoopState();
    };
    const handleReducedMotionChange = () => {
      prefersReducedMotion = Boolean(reducedMotionQuery?.matches);
      syncLoopState();
    };

    let intersectionObserver: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      intersectionObserver = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          isVisibleInViewport = entry ? entry.isIntersecting : true;
          syncLoopState();
        },
        { threshold: 0.01 }
      );
      intersectionObserver.observe(canvas);
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    reducedMotionQuery?.addEventListener?.('change', handleReducedMotionChange);
    syncLoopState();

    return () => {
      stopLoop();
      intersectionObserver?.disconnect();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      reducedMotionQuery?.removeEventListener?.('change', handleReducedMotionChange);
    };
  }, [size]);

  return (
    <div
      className={`inline-flex items-center justify-center select-none ${className}`}
      style={{ width: size, height: size }}
      role="status"
      aria-label={label}
      data-thinking-intensity={Math.round(clampIntensity(thinkingIntensity))}
    >
      <canvas
        ref={canvasRef}
        style={{ width: size, height: size }}
        className="block"
      />
    </div>
  );
}
