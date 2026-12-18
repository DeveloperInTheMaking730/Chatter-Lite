export interface PresetAvatarDefinition {
  id: string;
  label: string;
  bgFrom: string;
  bgTo: string;
  accent: string;
  highlight: string;
  variant:
    | 'rings'
    | 'horizon'
    | 'waves'
    | 'botanical'
    | 'prism'
    | 'orbit'
    | 'arch'
    | 'grid'
    | 'aurora'
    | 'crest'
    | 'facets'
    | 'spark';
}

export const PRESET_AVATARS: readonly PresetAvatarDefinition[] = [
  {
    id: 'aurora',
    label: 'Aurora',
    bgFrom: '#1d4ed8',
    bgTo: '#06b6d4',
    accent: '#bae6fd',
    highlight: '#eff6ff',
    variant: 'aurora',
  },
  {
    id: 'sunset',
    label: 'Sunset',
    bgFrom: '#db2777',
    bgTo: '#f97316',
    accent: '#fde68a',
    highlight: '#fff7ed',
    variant: 'horizon',
  },
  {
    id: 'ocean',
    label: 'Ocean',
    bgFrom: '#0369a1',
    bgTo: '#14b8a6',
    accent: '#99f6e4',
    highlight: '#f0fdfa',
    variant: 'waves',
  },
  {
    id: 'forest',
    label: 'Botanical',
    bgFrom: '#15803d',
    bgTo: '#65a30d',
    accent: '#d9f99d',
    highlight: '#f7fee7',
    variant: 'botanical',
  },
  {
    id: 'ember',
    label: 'Ember',
    bgFrom: '#dc2626',
    bgTo: '#f59e0b',
    accent: '#fef08a',
    highlight: '#fffbeb',
    variant: 'spark',
  },
  {
    id: 'indigo',
    label: 'Cosmos',
    bgFrom: '#312e81',
    bgTo: '#7c3aed',
    accent: '#ddd6fe',
    highlight: '#f5f3ff',
    variant: 'orbit',
  },
  {
    id: 'coral',
    label: 'Coral',
    bgFrom: '#e11d48',
    bgTo: '#fb7185',
    accent: '#ffe4e6',
    highlight: '#fff1f2',
    variant: 'rings',
  },
  {
    id: 'teal',
    label: 'Arch',
    bgFrom: '#0f766e',
    bgTo: '#0284c7',
    accent: '#a5f3fc',
    highlight: '#ecfeff',
    variant: 'arch',
  },
  {
    id: 'plum',
    label: 'Prism',
    bgFrom: '#6d28d9',
    bgTo: '#ec4899',
    accent: '#fbcfe8',
    highlight: '#fdf2f8',
    variant: 'prism',
  },
  {
    id: 'amber',
    label: 'Dune',
    bgFrom: '#b45309',
    bgTo: '#eab308',
    accent: '#fef3c7',
    highlight: '#fefce8',
    variant: 'crest',
  },
  {
    id: 'slate',
    label: 'Graphite',
    bgFrom: '#1e293b',
    bgTo: '#475569',
    accent: '#94a3b8',
    highlight: '#f1f5f9',
    variant: 'grid',
  },
  {
    id: 'cobalt',
    label: 'Facet',
    bgFrom: '#2563eb',
    bgTo: '#4f46e5',
    accent: '#c7d2fe',
    highlight: '#eef2ff',
    variant: 'facets',
  },
];

const PRESET_MAP = new Map<string, PresetAvatarDefinition>(
  PRESET_AVATARS.map((item) => [`preset:${item.id}`, item])
);

const CUSTOM_AVATAR_DATA_URL_REGEX =
  /^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/=]+$/;

export const MAX_AVATAR_DIMENSION = 192;
export const MAX_AVATAR_DATA_URL_CHARS = 52_000;
export const MAX_AVATAR_INPUT_BYTES = 80 * 1024 * 1024;

export function makePresetAvatarValue(id: string): string {
  return `preset:${id}`;
}

export function getPresetAvatar(avatar?: string | null): PresetAvatarDefinition | null {
  if (!avatar) return null;
  return PRESET_MAP.get(avatar) ?? null;
}

export function isCustomAvatarDataUrl(avatar?: string | null): avatar is string {
  if (typeof avatar !== 'string') return false;
  if (avatar.length > MAX_AVATAR_DATA_URL_CHARS) return false;
  return CUSTOM_AVATAR_DATA_URL_REGEX.test(avatar);
}

export function sanitizeAvatarValue(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (PRESET_MAP.has(trimmed)) return trimmed;
  if (isCustomAvatarDataUrl(trimmed)) return trimmed;
  return undefined;
}

function loadHtmlImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode image file.'));
    };
    img.src = objectUrl;
  });
}

function drawSteppedSquareCrop(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  targetSize: number
): HTMLCanvasElement {
  const cropSize = Math.min(srcWidth, srcHeight);
  const sx = Math.floor((srcWidth - cropSize) / 2);
  const sy = Math.floor((srcHeight - cropSize) / 2);

  // For 4K/8K images, progressively halve onto an offscreen canvas to avoid single-pass aliasing
  let currentCanvas = document.createElement('canvas');
  let currentSize = Math.min(cropSize, Math.max(targetSize * 4, 1024));
  if (cropSize <= targetSize * 2) {
    currentSize = targetSize;
  }

  currentCanvas.width = currentSize;
  currentCanvas.height = currentSize;
  const initCtx = currentCanvas.getContext('2d');
  if (!initCtx) {
    throw new Error('Canvas image processing is unavailable in this browser.');
  }
  initCtx.imageSmoothingEnabled = true;
  initCtx.imageSmoothingQuality = 'high';
  initCtx.drawImage(source, sx, sy, cropSize, cropSize, 0, 0, currentSize, currentSize);

  while (currentSize > targetSize * 2) {
    const nextSize = Math.max(targetSize, Math.floor(currentSize / 2));
    const stepCanvas = document.createElement('canvas');
    stepCanvas.width = nextSize;
    stepCanvas.height = nextSize;
    const stepCtx = stepCanvas.getContext('2d');
    if (!stepCtx) break;
    stepCtx.imageSmoothingEnabled = true;
    stepCtx.imageSmoothingQuality = 'high';
    stepCtx.drawImage(currentCanvas, 0, 0, currentSize, currentSize, 0, 0, nextSize, nextSize);
    currentCanvas.width = 0;
    currentCanvas.height = 0;
    currentCanvas = stepCanvas;
    currentSize = nextSize;
  }

  if (currentSize !== targetSize) {
    const finalCanvas = document.createElement('canvas');
    finalCanvas.width = targetSize;
    finalCanvas.height = targetSize;
    const finalCtx = finalCanvas.getContext('2d');
    if (!finalCtx) {
      return currentCanvas;
    }
    finalCtx.imageSmoothingEnabled = true;
    finalCtx.imageSmoothingQuality = 'high';
    finalCtx.drawImage(currentCanvas, 0, 0, currentSize, currentSize, 0, 0, targetSize, targetSize);
    currentCanvas.width = 0;
    currentCanvas.height = 0;
    return finalCanvas;
  }

  return currentCanvas;
}

/**
 * Validates a user-selected JPG, PNG, or WebP file (including 4K/8K photos),
 * center-crops it to a square with stepped downsampling, and returns a compact JPEG/PNG Data URL.
 */
export async function processProfileImageFile(file: File): Promise<string> {
  const lowerName = file.name.toLowerCase();
  const isAllowedMime =
    file.type === 'image/jpeg' ||
    file.type === 'image/png' ||
    file.type === 'image/webp' ||
    (!file.type &&
      (lowerName.endsWith('.jpg') ||
        lowerName.endsWith('.jpeg') ||
        lowerName.endsWith('.png') ||
        lowerName.endsWith('.webp')));

  if (!isAllowedMime) {
    throw new Error('Please choose a .jpg, .png, or .webp image file.');
  }

  if (file.size <= 0) {
    throw new Error('Selected image file is empty.');
  }

  if (file.size > MAX_AVATAR_INPUT_BYTES) {
    throw new Error('Image file must be 80 MB or smaller.');
  }

  let bitmap: ImageBitmap | null = null;
  let htmlImg: HTMLImageElement | null = null;
  let srcWidth = 0;
  let srcHeight = 0;

  try {
    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(file);
        srcWidth = bitmap.width;
        srcHeight = bitmap.height;
      } catch {
        bitmap = null;
      }
    }

    if (!bitmap) {
      htmlImg = await loadHtmlImageFromBlob(file);
      srcWidth = htmlImg.naturalWidth || htmlImg.width;
      srcHeight = htmlImg.naturalHeight || htmlImg.height;
    }

    const source: CanvasImageSource | null = bitmap ?? htmlImg;
    if (!source || !srcWidth || !srcHeight) {
      throw new Error('Invalid image dimensions.');
    }

    const cropSize = Math.min(srcWidth, srcHeight);
    const primarySize = Math.min(cropSize, MAX_AVATAR_DIMENSION);
    const sizes = Array.from(
      new Set([primarySize, 160, 128, 96].filter((dim) => dim <= primarySize))
    );
    const isPng = file.type === 'image/png' || lowerName.endsWith('.png');

    for (const targetSize of sizes) {
      const canvas = drawSteppedSquareCrop(source, srcWidth, srcHeight, targetSize);
      try {
        if (isPng) {
          const pngUrl = canvas.toDataURL('image/png');
          if (pngUrl.length <= MAX_AVATAR_DATA_URL_CHARS && isCustomAvatarDataUrl(pngUrl)) {
            return pngUrl;
          }
        }

        for (const quality of [0.88, 0.78, 0.68, 0.56, 0.44]) {
          const jpegUrl = canvas.toDataURL('image/jpeg', quality);
          if (jpegUrl.length <= MAX_AVATAR_DATA_URL_CHARS && isCustomAvatarDataUrl(jpegUrl)) {
            return jpegUrl;
          }
        }
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    }

    throw new Error('Image is too detailed to fit avatar size limits. Please try a simpler image.');
  } finally {
    if (bitmap) {
      bitmap.close();
    }
  }
}

/**
 * Ensures any legacy or pasted custom avatar data URL is shrunk to <= 192x192 px.
 */
export async function shrinkAvatarDataUrlTo192(avatar?: string): Promise<string | undefined> {
  if (!avatar || avatar.startsWith('preset:')) return avatar;
  if (!isCustomAvatarDataUrl(avatar)) return undefined;

  try {
    const res = await fetch(avatar);
    const blob = await res.blob();
    const img = await loadHtmlImageFromBlob(blob);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return undefined;
    if (w <= MAX_AVATAR_DIMENSION && h <= MAX_AVATAR_DIMENSION && w === h) {
      return avatar;
    }
    const mime = blob.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const ext = mime === 'image/png' ? '.png' : '.jpg';
    const file = new File([blob], `avatar${ext}`, { type: mime });
    return await processProfileImageFile(file);
  } catch {
    return avatar;
  }
}
