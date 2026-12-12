import { useCallback, useEffect, useRef, useState } from 'react';

export type ShoulderSurfStatus =
  | 'off'
  | 'paused'
  | 'initializing'
  | 'monitoring'
  | 'alert'
  | 'denied'
  | 'unsupported';

interface BrowserFaceDetection {
  boundingBox: DOMRectReadOnly;
}

interface BrowserFaceDetector {
  detect(image: HTMLVideoElement | HTMLCanvasElement): Promise<BrowserFaceDetection[]>;
}

interface BrowserWindowWithFaceDetector extends Window {
  FaceDetector?: new (options?: {
    fastMode?: boolean;
    maxDetectedFaces?: number;
  }) => BrowserFaceDetector;
}

interface UseShoulderSurfDetectorOptions {
  enabled: boolean;
  suspended?: boolean;
  chatCode: string | null;
}

export interface ShoulderSurfDetectorState {
  status: ShoulderSurfStatus;
  extraViewerCount: number;
  detectionMethod: 'face-api' | 'vision-fallback' | null;
  errorMessage: string | null;
  lastAlertAt: number | null;
  isAlertActive: boolean;
  dismissAlert: () => void;
}

const SAMPLE_WIDTH = 160;
const SAMPLE_HEIGHT = 120;
const SAMPLE_INTERVAL_MS = 500;
const ALERT_COOLDOWN_MS = 3500;

function isSkinPixel(r: number, g: number, b: number): boolean {
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  if (r <= 65 || g <= 35 || b <= 20) return false;
  if (maxC - minC <= 14) return false;
  if (r <= g || r <= b) return false;
  const rgDiff = r - g;
  if (rgDiff < 12) return false;
  // YCbCr check helps ignore warm walls/lamps and focus on face-like regions
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return cb >= 77 && cb <= 130 && cr >= 133 && cr <= 176;
}

interface ClusterBox {
  count: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  centerX: number;
  centerY: number;
}

function detectSecondaryHeadCluster(
  data: Uint8ClampedArray,
  width: number,
  height: number
): boolean {
  const gridW = 32;
  const gridH = 24;
  const cellW = width / gridW;
  const cellH = height / gridH;
  const skinGrid = new Uint8Array(gridW * gridH);

  for (let gy = 0; gy < gridH; gy++) {
    const yStart = Math.floor(gy * cellH);
    const yEnd = Math.floor((gy + 1) * cellH);
    for (let gx = 0; gx < gridW; gx++) {
      const xStart = Math.floor(gx * cellW);
      const xEnd = Math.floor((gx + 1) * cellW);
      let hits = 0;
      let total = 0;
      for (let y = yStart; y < yEnd; y++) {
        for (let x = xStart; x < xEnd; x++) {
          const idx = (y * width + x) * 4;
          total += 1;
          if (isSkinPixel(data[idx], data[idx + 1], data[idx + 2])) {
            hits += 1;
          }
        }
      }
      if (total > 0 && hits / total >= 0.35) {
        skinGrid[gy * gridW + gx] = 1;
      }
    }
  }

  const visited = new Uint8Array(gridW * gridH);
  const clusters: ClusterBox[] = [];
  const queue: number[] = [];

  for (let i = 0; i < gridW * gridH; i++) {
    if (skinGrid[i] === 0 || visited[i] === 1) continue;
    visited[i] = 1;
    queue.length = 0;
    queue.push(i);

    let count = 0;
    let sumX = 0;
    let sumY = 0;
    let minX = gridW;
    let maxX = 0;
    let minY = gridH;
    let maxY = 0;

    while (queue.length > 0) {
      const cur = queue.pop()!;
      const cx = cur % gridW;
      const cy = Math.floor(cur / gridW);
      count += 1;
      sumX += cx;
      sumY += cy;
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;

      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || nx >= gridW || ny < 0 || ny >= gridH) continue;
          const nIdx = ny * gridW + nx;
          if (skinGrid[nIdx] === 1 && visited[nIdx] === 0) {
            visited[nIdx] = 1;
            queue.push(nIdx);
          }
        }
      }
    }

    const boxW = maxX - minX + 1;
    const boxH = maxY - minY + 1;
    const aspect = boxH > 0 ? boxW / boxH : 1;
    // Ignore tiny noise (< 5 cells) or huge uniform wall/shirt expanses (> 45% of frame)
    if (count >= 5 && count <= gridW * gridH * 0.42 && aspect >= 0.4 && aspect <= 2.4) {
      clusters.push({
        count,
        minX,
        maxX,
        minY,
        maxY,
        centerX: sumX / count,
        centerY: sumY / count,
      });
    }
  }

  if (clusters.length < 2) return false;
  clusters.sort((a, b) => b.count - a.count);
  const primary = clusters[0];

  // Check if any secondary face-like cluster is clearly separated horizontally (someone beside/behind user)
  for (let i = 1; i < clusters.length; i++) {
    const sec = clusters[i];
    if (sec.count < 5) continue;
    // Ignore hands low in the frame unless they sit at shoulder/head height (upper 75%)
    if (sec.centerY > gridH * 0.78) continue;
    const horizDist = Math.abs(sec.centerX - primary.centerX);
    if (horizDist >= gridW * 0.2 && sec.count >= primary.count * 0.2) {
      return true;
    }
  }
  return false;
}

export function useShoulderSurfDetector({
  enabled,
  suspended = false,
  chatCode,
}: UseShoulderSurfDetectorOptions): ShoulderSurfDetectorState {
  const [status, setStatus] = useState<ShoulderSurfStatus>('off');
  const [extraViewerCount, setExtraViewerCount] = useState(0);
  const [detectionMethod, setDetectionMethod] = useState<'face-api' | 'vision-fallback' | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastAlertAt, setLastAlertAt] = useState<number | null>(null);
  const [dismissedUntil, setDismissedUntil] = useState<number>(0);

  const positiveStreakRef = useRef(0);
  const clearStreakRef = useRef(0);
  const prevLumaRef = useRef<Float32Array | null>(null);
  const peripheralMotionStreakRef = useRef(0);
  const isTabVisibleRef = useRef(
    typeof document === 'undefined' ? true : document.visibilityState === 'visible'
  );
  const [isTabVisible, setIsTabVisible] = useState(isTabVisibleRef.current);

  useEffect(() => {
    const handleVisibility = () => {
      const visible = document.visibilityState === 'visible';
      isTabVisibleRef.current = visible;
      setIsTabVisible(visible);
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  useEffect(() => {
    setDismissedUntil(0);
    setExtraViewerCount(0);
    setLastAlertAt(null);
    positiveStreakRef.current = 0;
    clearStreakRef.current = 0;
    peripheralMotionStreakRef.current = 0;
    prevLumaRef.current = null;
  }, [chatCode]);

  const dismissAlert = useCallback(() => {
    setDismissedUntil(Date.now() + 10_000);
    positiveStreakRef.current = 0;
    peripheralMotionStreakRef.current = 0;
    setExtraViewerCount(0);
    setStatus((prev) => (prev === 'alert' ? 'monitoring' : prev));
  }, []);

  useEffect(() => {
    if (!enabled || !chatCode) {
      setStatus('off');
      setExtraViewerCount(0);
      setDetectionMethod(null);
      setErrorMessage(null);
      positiveStreakRef.current = 0;
      clearStreakRef.current = 0;
      peripheralMotionStreakRef.current = 0;
      prevLumaRef.current = null;
      return;
    }

    if (suspended || !isTabVisible) {
      setStatus('paused');
      setExtraViewerCount(0);
      positiveStreakRef.current = 0;
      clearStreakRef.current = 0;
      peripheralMotionStreakRef.current = 0;
      prevLumaRef.current = null;
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setStatus('unsupported');
      setErrorMessage('Camera access is unavailable in this browser context.');
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    let videoEl: HTMLVideoElement | null = null;
    let timerId: number | null = null;
    let inFlight = false;

    const canvas = document.createElement('canvas');
    canvas.width = SAMPLE_WIDTH;
    canvas.height = SAMPLE_HEIGHT;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const FaceDetectorCtor = (window as BrowserWindowWithFaceDetector).FaceDetector;
    let faceDetector: BrowserFaceDetector | null = null;
    if (FaceDetectorCtor) {
      try {
        faceDetector = new FaceDetectorCtor({
          fastMode: true,
          maxDetectedFaces: 5,
        });
      } catch {
        faceDetector = null;
      }
    }

    setStatus('initializing');
    setErrorMessage(null);

    const stopResources = () => {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
      if (videoEl) {
        try {
          videoEl.pause();
          videoEl.srcObject = null;
        } catch {
          // Ignore cleanup errors
        }
        videoEl = null;
      }
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        stream = null;
      }
    };

    const runDetectionTick = async () => {
      if (cancelled || inFlight || !videoEl || !ctx) return;
      if (videoEl.readyState < 2 || videoEl.videoWidth === 0 || videoEl.videoHeight === 0) {
        return;
      }
      inFlight = true;
      try {
        let detectedExtraViewers = 0;
        let usedFaceApi = false;

        if (faceDetector) {
          try {
            const faces = await faceDetector.detect(videoEl);
            usedFaceApi = true;
            setDetectionMethod('face-api');
            if (faces.length >= 2) {
              // Ignore tiny false-positive bounding boxes (< 18px)
              const validFaces = faces.filter(
                (f) => f.boundingBox.width >= 18 && f.boundingBox.height >= 18
              );
              if (validFaces.length >= 2) {
                detectedExtraViewers = validFaces.length - 1;
              }
            }
          } catch {
            // Fall back to canvas vision analysis if browser FaceDetector throws at runtime
            faceDetector = null;
            usedFaceApi = false;
          }
        }

        if (!usedFaceApi) {
          setDetectionMethod('vision-fallback');
          ctx.drawImage(videoEl, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
          const frame = ctx.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
          const { data } = frame;

          const multiFaceCluster = detectSecondaryHeadCluster(data, SAMPLE_WIDTH, SAMPLE_HEIGHT);

          // Peripheral upper-zone persistent motion check (captures someone stepping behind shoulder)
          const currLuma = new Float32Array(SAMPLE_WIDTH * SAMPLE_HEIGHT);
          let leftEdgeChanged = 0;
          let rightEdgeChanged = 0;
          let edgeSampleCount = 0;
          const prevLuma = prevLumaRef.current;

          for (let y = 0; y < SAMPLE_HEIGHT; y++) {
            const inUpperBand = y < SAMPLE_HEIGHT * 0.72;
            for (let x = 0; x < SAMPLE_WIDTH; x++) {
              const p = y * SAMPLE_WIDTH + x;
              const idx = p * 4;
              const luma = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
              currLuma[p] = luma;

              if (prevLuma && inUpperBand) {
                const isLeftEdge = x < SAMPLE_WIDTH * 0.24;
                const isRightEdge = x > SAMPLE_WIDTH * 0.76;
                if (isLeftEdge || isRightEdge) {
                  edgeSampleCount += 1;
                  if (Math.abs(luma - prevLuma[p]) > 24) {
                    if (isLeftEdge) leftEdgeChanged += 1;
                    else rightEdgeChanged += 1;
                  }
                }
              }
            }
          }
          prevLumaRef.current = currLuma;

          const halfEdge = Math.max(1, edgeSampleCount / 2);
          const peripheralMovement =
            leftEdgeChanged / halfEdge > 0.16 || rightEdgeChanged / halfEdge > 0.16;

          if (peripheralMovement) {
            peripheralMotionStreakRef.current = Math.min(4, peripheralMotionStreakRef.current + 1);
          } else {
            peripheralMotionStreakRef.current = Math.max(0, peripheralMotionStreakRef.current - 1);
          }

          if (multiFaceCluster || peripheralMotionStreakRef.current >= 3) {
            detectedExtraViewers = 1;
          }
        }

        if (cancelled) return;

        if (detectedExtraViewers > 0) {
          positiveStreakRef.current += 1;
          clearStreakRef.current = 0;
          // Require 2 consecutive detections (~1s) before alerting to prevent transient flicker
          if (positiveStreakRef.current >= 2) {
            setExtraViewerCount(detectedExtraViewers);
            setLastAlertAt(Date.now());
            setStatus('alert');
          }
        } else {
          positiveStreakRef.current = 0;
          clearStreakRef.current += 1;
          // Keep alert visible for at least cooldown window, then clear back to monitoring
          if (clearStreakRef.current >= Math.ceil(ALERT_COOLDOWN_MS / SAMPLE_INTERVAL_MS)) {
            setExtraViewerCount(0);
            setStatus('monitoring');
          }
        }
      } finally {
        inFlight = false;
      }
    };

    void navigator.mediaDevices
      .getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 320 },
          height: { ideal: 240 },
          frameRate: { ideal: 10, max: 15 },
        },
        audio: false,
      })
      .then(async (mediaStream) => {
        if (cancelled) {
          mediaStream.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = mediaStream;
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.autoplay = true;
        video.srcObject = mediaStream;
        videoEl = video;

        try {
          await video.play();
        } catch {
          // Ignore autoplay promise rejection if metadata is already ready
        }

        if (cancelled) {
          stopResources();
          return;
        }

        setStatus('monitoring');
        setDetectionMethod(faceDetector ? 'face-api' : 'vision-fallback');
        timerId = window.setInterval(() => {
          void runDetectionTick();
        }, SAMPLE_INTERVAL_MS);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setStatus('denied');
          setErrorMessage('Camera permission denied. Allow webcam access to enable shoulder-surfing alerts.');
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setStatus('unsupported');
          setErrorMessage('No webcam was found on this device.');
        } else {
          setStatus('denied');
          setErrorMessage('Could not access the webcam for shoulder-surfing detection.');
        }
      });

    return () => {
      cancelled = true;
      stopResources();
    };
  }, [enabled, suspended, chatCode, isTabVisible]);

  const isAlertActive = status === 'alert' && Date.now() >= dismissedUntil;

  return {
    status: status === 'alert' && Date.now() < dismissedUntil ? 'monitoring' : status,
    extraViewerCount,
    detectionMethod,
    errorMessage,
    lastAlertAt,
    isAlertActive,
    dismissAlert,
  };
}
