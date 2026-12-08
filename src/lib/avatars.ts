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

export const MAX_AVATAR_DATA_URL_CHARS = 52_000;
export const MAX_AVATAR_INPUT_BYTES = 10 * 1024 * 1024;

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

/**
 * Validates a user-selected JPG or PNG file, center-crops it to a square,
 * resizes it cleanly on a canvas, and returns a compact JPEG/PNG Data URL.
 */
export async function processProfileImageFile(file: File): Promise<string> {
  const lowerName = file.name.toLowerCase();
  const isAllowedMime =
    file.type === 'image/jpeg' ||
    file.type === 'image/png' ||
    (!file.type && (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg') || lowerName.endsWith('.png')));

  if (!isAllowedMime) {
    throw new Error('Please choose a .jpg or .png image file.');
  }

  if (file.size <= 0) {
    throw new Error('Selected image file is empty.');
  }

  if (file.size > MAX_AVATAR_INPUT_BYTES) {
    throw new Error('Image file must be 10 MB or smaller.');
  }

  const img = await loadHtmlImageFromBlob(file);
  const srcWidth = img.naturalWidth || img.width;
  const srcHeight = img.naturalHeight || img.height;
  if (!srcWidth || !srcHeight) {
    throw new Error('Invalid image dimensions.');
  }

  const cropSize = Math.min(srcWidth, srcHeight);
  const sx = Math.floor((srcWidth - cropSize) / 2);
  const sy = Math.floor((srcHeight - cropSize) / 2);

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas image processing is unavailable in this browser.');
  }

  const sizes = [160, 128, 96];
  const isPng = file.type === 'image/png' || lowerName.endsWith('.png');

  for (const targetSize of sizes) {
    canvas.width = targetSize;
    canvas.height = targetSize;
    ctx.clearRect(0, 0, targetSize, targetSize);
    ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, targetSize, targetSize);

    if (isPng) {
      const pngUrl = canvas.toDataURL('image/png');
      if (pngUrl.length <= MAX_AVATAR_DATA_URL_CHARS && isCustomAvatarDataUrl(pngUrl)) {
        return pngUrl;
      }
    }

    for (const quality of [0.85, 0.72, 0.58]) {
      const jpegUrl = canvas.toDataURL('image/jpeg', quality);
      if (jpegUrl.length <= MAX_AVATAR_DATA_URL_CHARS && isCustomAvatarDataUrl(jpegUrl)) {
        return jpegUrl;
      }
    }
  }

  throw new Error('Image is too detailed to fit avatar size limits. Please try a simpler JPG or PNG.');
}
