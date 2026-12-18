export interface CompressedChatImageResult {
  file: File;
  wasCompressed: boolean;
  originalSize: number;
  compressedSize: number;
  width?: number;
  height?: number;
}

const RASTER_IMAGE_MIME_SET = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/bmp',
]);

const IMAGE_EXTENSION_MIME_MAP: Array<[string, string]> = [
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.jfif', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp'],
  ['.gif', 'image/gif'],
  ['.avif', 'image/avif'],
  ['.bmp', 'image/bmp'],
  ['.svg', 'image/svg+xml'],
  ['.ico', 'image/x-icon'],
  ['.tif', 'image/tiff'],
  ['.tiff', 'image/tiff'],
];

export function inferImageMimeType(file: Pick<File, 'name' | 'type'>): string | null {
  const rawType = file.type.trim().toLowerCase();
  if (rawType.startsWith('image/')) {
    return rawType;
  }
  const lowerName = file.name.trim().toLowerCase();
  for (const [ext, mime] of IMAGE_EXTENSION_MIME_MAP) {
    if (lowerName.endsWith(ext)) {
      return mime;
    }
  }
  return null;
}

export function isImageAttachmentFile(file: Pick<File, 'name' | 'type'>): boolean {
  return inferImageMimeType(file) !== null;
}

function isCompressibleStaticImage(file: File): boolean {
  const mime = file.type.toLowerCase();
  if (mime === 'image/gif' || mime === 'image/svg+xml') {
    return false;
  }
  if (RASTER_IMAGE_MIME_SET.has(mime)) {
    return true;
  }
  const lowerName = file.name.toLowerCase();
  return (
    lowerName.endsWith('.jpg') ||
    lowerName.endsWith('.jpeg') ||
    lowerName.endsWith('.jfif') ||
    lowerName.endsWith('.png') ||
    lowerName.endsWith('.webp') ||
    lowerName.endsWith('.avif') ||
    lowerName.endsWith('.bmp')
  );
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
      reject(new Error('Could not decode image.'));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

function drawSteppedAspectDownscale(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  targetWidth: number,
  targetHeight: number
): HTMLCanvasElement {
  let currW = Math.min(srcWidth, Math.max(targetWidth * 2, 2400));
  let currH = Math.round((srcHeight * currW) / srcWidth);

  if (srcWidth <= targetWidth * 2) {
    currW = targetWidth;
    currH = targetHeight;
  }

  let currentCanvas = document.createElement('canvas');
  currentCanvas.width = currW;
  currentCanvas.height = currH;
  const initCtx = currentCanvas.getContext('2d');
  if (!initCtx) {
    throw new Error('Canvas unavailable.');
  }
  initCtx.imageSmoothingEnabled = true;
  initCtx.imageSmoothingQuality = 'high';
  initCtx.drawImage(source, 0, 0, srcWidth, srcHeight, 0, 0, currW, currH);

  while (currW > targetWidth * 2) {
    const nextW = Math.max(targetWidth, Math.floor(currW / 2));
    const nextH = Math.max(targetHeight, Math.floor(currH / 2));
    const nextCanvas = document.createElement('canvas');
    nextCanvas.width = nextW;
    nextCanvas.height = nextH;
    const nextCtx = nextCanvas.getContext('2d');
    if (!nextCtx) break;
    nextCtx.imageSmoothingEnabled = true;
    nextCtx.imageSmoothingQuality = 'high';
    nextCtx.drawImage(currentCanvas, 0, 0, currW, currH, 0, 0, nextW, nextH);
    currentCanvas.width = 0;
    currentCanvas.height = 0;
    currentCanvas = nextCanvas;
    currW = nextW;
    currH = nextH;
  }

  if (currW !== targetWidth || currH !== targetHeight) {
    const finalCanvas = document.createElement('canvas');
    finalCanvas.width = targetWidth;
    finalCanvas.height = targetHeight;
    const finalCtx = finalCanvas.getContext('2d');
    if (!finalCtx) {
      return currentCanvas;
    }
    finalCtx.imageSmoothingEnabled = true;
    finalCtx.imageSmoothingQuality = 'high';
    finalCtx.drawImage(currentCanvas, 0, 0, currW, currH, 0, 0, targetWidth, targetHeight);
    currentCanvas.width = 0;
    currentCanvas.height = 0;
    return finalCanvas;
  }

  return currentCanvas;
}

export function formatReadableBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Automatically compresses large or high-resolution (4K/8K) static images for fast chat uploads
 * while preserving crisp visual detail. Leaves animated GIFs, SVGs, and already-small photos untouched.
 */
export async function compressImageForChat(
  file: File,
  options?: {
    maxDimension?: number;
    maxTargetBytes?: number;
    minTriggerBytes?: number;
  }
): Promise<CompressedChatImageResult> {
  const originalSize = file.size;
  if (!isCompressibleStaticImage(file) || originalSize <= 0) {
    return {
      file,
      wasCompressed: false,
      originalSize,
      compressedSize: originalSize,
    };
  }

  const maxDimension = options?.maxDimension ?? 2048;
  const maxTargetBytes = options?.maxTargetBytes ?? 2_500_000;
  const minTriggerBytes = options?.minTriggerBytes ?? 450_000;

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
      return {
        file,
        wasCompressed: false,
        originalSize,
        compressedSize: originalSize,
      };
    }

    const largestSide = Math.max(srcWidth, srcHeight);
    if (originalSize <= minTriggerBytes && largestSide <= maxDimension) {
      return {
        file,
        wasCompressed: false,
        originalSize,
        compressedSize: originalSize,
        width: srcWidth,
        height: srcHeight,
      };
    }

    const scale = largestSide > maxDimension ? maxDimension / largestSide : 1;
    const targetWidth = Math.max(1, Math.round(srcWidth * scale));
    const targetHeight = Math.max(1, Math.round(srcHeight * scale));

    const canvas = drawSteppedAspectDownscale(source, srcWidth, srcHeight, targetWidth, targetHeight);
    try {
      const isPng = file.type === 'image/png' || file.name.toLowerCase().endsWith('.png');
      const outputMime = isPng && originalSize > 1_500_000 ? 'image/jpeg' : isPng ? 'image/png' : 'image/jpeg';

      let bestBlob: Blob | null = null;

      if (outputMime === 'image/png') {
        bestBlob = await canvasToBlob(canvas, 'image/png', 1);
        if (!bestBlob || bestBlob.size > maxTargetBytes || bestBlob.size >= originalSize) {
          for (const quality of [0.86, 0.78, 0.68, 0.56]) {
            const webpOrJpeg = await canvasToBlob(canvas, 'image/webp', quality);
            if (webpOrJpeg) {
              bestBlob = webpOrJpeg;
              if (webpOrJpeg.size <= maxTargetBytes) break;
            }
          }
        }
      } else {
        for (const quality of [0.88, 0.8, 0.72, 0.62, 0.5]) {
          const blob = await canvasToBlob(canvas, 'image/jpeg', quality);
          if (blob) {
            bestBlob = blob;
            if (blob.size <= maxTargetBytes) break;
          }
        }
      }

      if (!bestBlob) {
        return {
          file,
          wasCompressed: false,
          originalSize,
          compressedSize: originalSize,
          width: srcWidth,
          height: srcHeight,
        };
      }

      const shouldUseCompressed =
        bestBlob.size < originalSize * 0.94 ||
        largestSide > maxDimension ||
        originalSize > 10 * 1024 * 1024;

      if (!shouldUseCompressed) {
        return {
          file,
          wasCompressed: false,
          originalSize,
          compressedSize: originalSize,
          width: srcWidth,
          height: srcHeight,
        };
      }

      const ext =
        bestBlob.type === 'image/webp'
          ? '.webp'
          : bestBlob.type === 'image/png'
          ? '.png'
          : '.jpg';
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
      const compressedFile = new File([bestBlob], `${baseName}${ext}`, {
        type: bestBlob.type || 'image/jpeg',
        lastModified: file.lastModified,
      });

      return {
        file: compressedFile,
        wasCompressed: true,
        originalSize,
        compressedSize: compressedFile.size,
        width: targetWidth,
        height: targetHeight,
      };
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    if (bitmap) {
      bitmap.close();
    }
  }
}

export interface TransportCompressionResult {
  bytes: Uint8Array;
  compression: 'gzip' | 'none';
  originalSize: number;
  compressedSize: number;
}

function bytesToOwnedArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/**
 * Losslessly compresses image bytes for transport (using Web CompressionStream gzip)
 * so the payload travels compressed over the wire and is decompressed cleanly back to
 * original bytes on the recipient/viewer side.
 */
export async function compressBytesForTransport(
  plainBytes: Uint8Array
): Promise<TransportCompressionResult> {
  const originalSize = plainBytes.byteLength;
  if (
    originalSize <= 0 ||
    typeof CompressionStream !== 'function' ||
    typeof DecompressionStream !== 'function'
  ) {
    return {
      bytes: plainBytes,
      compression: 'none',
      originalSize,
      compressedSize: originalSize,
    };
  }

  try {
    const stream = new Blob([bytesToOwnedArrayBuffer(plainBytes)])
      .stream()
      .pipeThrough(new CompressionStream('gzip'));
    const compressedBuf = await new Response(stream).arrayBuffer();
    const compressedBytes = new Uint8Array(compressedBuf);
    if (compressedBytes.byteLength > 0) {
      return {
        bytes: compressedBytes,
        compression: 'gzip',
        originalSize,
        compressedSize: compressedBytes.byteLength,
      };
    }
  } catch {
    // Fall back to uncompressed bytes if browser stream compression fails
  }

  return {
    bytes: plainBytes,
    compression: 'none',
    originalSize,
    compressedSize: originalSize,
  };
}

/**
 * Decompresses transport-compressed image bytes back to their exact original bytes.
 */
export async function decompressBytesFromTransport(
  bytes: Uint8Array,
  compression?: 'gzip' | 'none'
): Promise<Uint8Array> {
  if (compression !== 'gzip' || bytes.byteLength <= 0) {
    return bytes;
  }
  if (typeof DecompressionStream !== 'function') {
    throw new Error('This browser does not support gzip decompression for image attachments.');
  }
  const stream = new Blob([bytesToOwnedArrayBuffer(bytes)])
    .stream()
    .pipeThrough(new DecompressionStream('gzip'));
  const plainBuf = await new Response(stream).arrayBuffer();
  return new Uint8Array(plainBuf);
}

