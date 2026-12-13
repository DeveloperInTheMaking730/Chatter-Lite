/**
 * Crops a screen-capture video track to a sub-rectangle and exposes the result as a new video track.
 *
 * Frames are pumped by a Worker timer rather than requestAnimationFrame so cropping keeps running at full
 * speed while this tab is in the background (which is exactly where it is when you share another window).
 */

/** A rectangle expressed as fractions (0..1) of the captured source's width and height. */
export interface ScreenRegion {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CropPipeline {
  track: MediaStreamTrack;
  setRegion: (region: ScreenRegion) => void;
  setLimits: (maxWidth: number, maxHeight: number, fps: number) => void;
  destroy: () => void;
}

export const MIN_REGION_FRACTION = 0.05;

export function clampRegion(region: ScreenRegion): ScreenRegion {
  const w = Math.min(1, Math.max(MIN_REGION_FRACTION, region.w));
  const h = Math.min(1, Math.max(MIN_REGION_FRACTION, region.h));
  const x = Math.min(1 - w, Math.max(0, region.x));
  const y = Math.min(1 - h, Math.max(0, region.y));
  return { x, y, w, h };
}

const evenAtLeast2 = (n: number) => Math.max(2, Math.round(n / 2) * 2);

function createTicker(fps: number, onTick: () => void): { setFps: (next: number) => void; stop: () => void } {
  const interval = (value: number) => Math.max(8, Math.round(1000 / Math.max(1, value)));

  try {
    const source =
      'let t=null;onmessage=function(e){clearInterval(t);if(e.data>0){t=setInterval(function(){postMessage(0)},e.data)}};';
    const url = URL.createObjectURL(new Blob([source], { type: 'application/javascript' }));
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    worker.onmessage = onTick;
    worker.postMessage(interval(fps));
    return {
      setFps: (next) => worker.postMessage(interval(next)),
      stop: () => {
        worker.postMessage(0);
        worker.terminate();
      },
    };
  } catch {
    // Workers unavailable: fall back to a main-thread timer (may be throttled in background tabs).
    let id = window.setInterval(onTick, interval(fps));
    return {
      setFps: (next) => {
        window.clearInterval(id);
        id = window.setInterval(onTick, interval(next));
      },
      stop: () => window.clearInterval(id),
    };
  }
}

export async function createCropPipeline(
  source: MediaStreamTrack,
  initialRegion: ScreenRegion,
  maxWidth: number,
  maxHeight: number,
  fps: number
): Promise<CropPipeline> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;
  video.srcObject = new MediaStream([source]);
  await video.play().catch(() => {});
  await new Promise<void>((resolve) => {
    if (video.readyState >= 2 && video.videoWidth > 0) {
      resolve();
      return;
    }
    const timeout = window.setTimeout(resolve, 1500);
    video.addEventListener(
      'loadeddata',
      () => {
        window.clearTimeout(timeout);
        resolve();
      },
      { once: true }
    );
  });

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  let region = clampRegion(initialRegion);
  let limits = { maxWidth, maxHeight };
  let destroyed = false;

  const draw = () => {
    if (destroyed || !ctx || video.readyState < 2 || video.videoWidth === 0) return;

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const sx = Math.min(vw - 2, Math.max(0, Math.round(region.x * vw)));
    const sy = Math.min(vh - 2, Math.max(0, Math.round(region.y * vh)));
    const sw = Math.max(2, Math.min(vw - sx, Math.round(region.w * vw)));
    const sh = Math.max(2, Math.min(vh - sy, Math.round(region.h * vh)));

    // Never upscale; only shrink to the quality preset's ceiling.
    const scale = Math.min(1, limits.maxWidth / sw, limits.maxHeight / sh);
    const cw = evenAtLeast2(sw * scale);
    const ch = evenAtLeast2(sh * scale);
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    ctx.drawImage(video, sx, sy, sw, sh, 0, 0, cw, ch);
  };

  draw();
  const output = canvas.captureStream();
  const track = output.getVideoTracks()[0];
  const ticker = createTicker(fps, draw);

  return {
    track,
    setRegion: (next) => {
      region = clampRegion(next);
      draw();
    },
    setLimits: (nextWidth, nextHeight, nextFps) => {
      limits = { maxWidth: nextWidth, maxHeight: nextHeight };
      ticker.setFps(nextFps);
      draw();
    },
    destroy: () => {
      if (destroyed) return;
      destroyed = true;
      ticker.stop();
      track.stop();
      video.pause();
      video.srcObject = null;
    },
  };
}
