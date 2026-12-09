import type { UploadedAttachment } from '../types/chat';

const MAX_CLOUDINARY_UPLOAD_BYTES = 20 * 1024 * 1024;

function inferAttachmentKind(file: File): 'image' | 'video' | 'file' {
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  const name = (file.name || '').toLowerCase();
  if (/\.(png|jpe?g|gif|webp|avif)$/i.test(name)) return 'image';
  if (/\.(mp4|webm|mov|ogv)$/i.test(name)) return 'video';
  return 'file';
}

export function isCloudinaryConfigured(): boolean {
  const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME?.trim();
  const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET?.trim();
  return Boolean(cloudName && uploadPreset);
}

export async function uploadFileToCloudinary(file: File): Promise<UploadedAttachment> {
  const cloudName = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME?.trim();
  const uploadPreset = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET?.trim();

  if (!cloudName || !uploadPreset) {
    throw new Error(
      'Cloudinary is not configured. Add VITE_CLOUDINARY_CLOUD_NAME and VITE_CLOUDINARY_UPLOAD_PRESET in your environment secrets.'
    );
  }

  if (file.size <= 0) {
    throw new Error(`"${file.name}" is empty.`);
  }
  if (file.size > MAX_CLOUDINARY_UPLOAD_BYTES) {
    throw new Error(`"${file.name}" exceeds the 20 MB limit.`);
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', uploadPreset);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/auto/upload`,
    {
      method: 'POST',
      body: formData,
    }
  );

  const payload = (await response.json().catch(() => ({}))) as {
    secure_url?: string;
    url?: string;
    bytes?: number;
    resource_type?: string;
    format?: string;
    original_filename?: string;
    error?: { message?: string };
  };

  if (!response.ok) {
    throw new Error(payload?.error?.message || `Failed to upload "${file.name}" to Cloudinary.`);
  }

  const secureUrl =
    typeof payload.secure_url === 'string' && payload.secure_url.startsWith('https://')
      ? payload.secure_url
      : typeof payload.url === 'string' && payload.url.startsWith('http')
      ? payload.url
      : '';

  if (!secureUrl) {
    throw new Error('Cloudinary did not return a valid file URL.');
  }

  const kind =
    payload.resource_type === 'image'
      ? 'image'
      : payload.resource_type === 'video'
      ? 'video'
      : inferAttachmentKind(file);

  return {
    kind,
    url: secureUrl,
    fileName: file.name || payload.original_filename || 'attachment',
    fileSize: typeof payload.bytes === 'number' && payload.bytes > 0 ? payload.bytes : file.size,
    fileMime: file.type || (kind === 'image' ? 'image/jpeg' : 'application/octet-stream'),
  };
}
