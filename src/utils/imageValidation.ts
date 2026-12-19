const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const ALLOWED_EXTENSIONS = /\.(jpe?g|png|webp)$/i;

export const ACCEPTED_IMAGE_ACCEPT = '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp';

export function buildFileFingerprint(file: File): string {
  return `${file.name.toLowerCase()}::${file.size}::${file.lastModified}`;
}

export function isSupportedImageFormat(file: File): boolean {
  const hasValidMime = file.type ? ALLOWED_MIME_TYPES.has(file.type.toLowerCase()) : false;
  const hasValidExt = ALLOWED_EXTENSIONS.test(file.name);
  if (file.type) {
    return hasValidMime && hasValidExt;
  }
  return hasValidExt;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export interface DecodedThumbnailResult {
  thumbnailBlob: Blob;
  width: number;
  height: number;
}

/**
 * Validates that a file decodes as a real image and generates a lightweight
 * thumbnail Blob so the queue list does not hold full-resolution bitmaps in RAM.
 */
export async function createValidatedThumbnail(file: File): Promise<DecodedThumbnailResult> {
  if (file.size === 0) {
    throw new Error('File gambar kosong.');
  }

  let bitmap: ImageBitmap | null = null;
  let objectUrl: string | null = null;

  try {
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file);
    }

    let sourceWidth = bitmap?.width ?? 0;
    let sourceHeight = bitmap?.height ?? 0;

    let imgEl: HTMLImageElement | null = null;
    if (!bitmap) {
      objectUrl = URL.createObjectURL(file);
      imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('File bukan gambar valid.'));
        img.src = objectUrl!;
      });
      sourceWidth = imgEl.naturalWidth;
      sourceHeight = imgEl.naturalHeight;
    }

    if (sourceWidth <= 0 || sourceHeight <= 0) {
      throw new Error('Dimensi gambar tidak valid.');
    }

    const maxThumbWidth = 160;
    const maxThumbHeight = 220;
    const scale = Math.min(1, maxThumbWidth / sourceWidth, maxThumbHeight / sourceHeight);
    const targetWidth = Math.max(1, Math.round(sourceWidth * scale));
    const targetHeight = Math.max(1, Math.round(sourceHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        thumbnailBlob: file,
        width: sourceWidth,
        height: sourceHeight,
      };
    }

    if (bitmap) {
      ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
    } else if (imgEl) {
      ctx.drawImage(imgEl, 0, 0, targetWidth, targetHeight);
    }

    const thumbnailBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) {
            resolve(blob);
          } else {
            reject(new Error('Gagal membuat pratinjau gambar.'));
          }
        },
        'image/webp',
        0.78
      );
    });

    canvas.width = 0;
    canvas.height = 0;

    return {
      thumbnailBlob,
      width: sourceWidth,
      height: sourceHeight,
    };
  } catch {
    throw new Error('File rusak atau tidak dapat dibaca sebagai gambar.');
  } finally {
    if (bitmap) {
      bitmap.close();
    }
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
    }
  }
}
