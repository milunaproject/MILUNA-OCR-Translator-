const MAX_DIRECT_BYTES = 4.2 * 1024 * 1024; // ~4.2 MB raw stays untouched for maximum sharpness
const MAX_WIDTH_PX = 2400;
const MAX_HEIGHT_PX = 6000;

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx < 0) {
        reject(new Error('Gagal mengonversi gambar ke base64.'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(new Error('Gagal membaca data gambar.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Prepares an image for a single AI Vision OCR request while preserving clarity
 * for small dialogue text. Only resizes if file size or dimensions exceed safe API bounds.
 */
export async function prepareImageForVisionOcr(blob: Blob): Promise<{
  imageBase64: string;
  mimeType: string;
}> {
  const rawMime =
    blob.type === 'image/jpg' ? 'image/jpeg' : blob.type || 'image/jpeg';

  let bitmap: ImageBitmap | null = null;
  try {
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(blob);
      const needsResize =
        blob.size > MAX_DIRECT_BYTES ||
        bitmap.width > MAX_WIDTH_PX ||
        bitmap.height > MAX_HEIGHT_PX;

      if (!needsResize) {
        bitmap.close();
        bitmap = null;
        return {
          imageBase64: await blobToBase64(blob),
          mimeType: rawMime,
        };
      }

      const scale = Math.min(
        1,
        MAX_WIDTH_PX / bitmap.width,
        MAX_HEIGHT_PX / bitmap.height
      );
      const targetWidth = Math.max(1, Math.round(bitmap.width * scale));
      const targetHeight = Math.max(1, Math.round(bitmap.height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        bitmap.close();
        bitmap = null;
        return {
          imageBase64: await blobToBase64(blob),
          mimeType: rawMime,
        };
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
      bitmap.close();
      bitmap = null;

      // Preserve PNG for crisp text when original was PNG and still fits comfortably, else high-quality JPEG
      const outputMime = rawMime === 'image/png' ? 'image/png' : 'image/jpeg';
      const encodedBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (out) => {
            if (out) resolve(out);
            else reject(new Error('Gagal memproses resolusi gambar.'));
          },
          outputMime,
          0.93
        );
      });

      canvas.width = 0;
      canvas.height = 0;

      // If PNG stayed > 5MB, re-encode as high-quality JPEG 0.92 so API payload stays fast & crisp
      if (encodedBlob.size > 5 * 1024 * 1024 && outputMime === 'image/png') {
        const fallbackBitmap = await createImageBitmap(encodedBlob);
        const fbCanvas = document.createElement('canvas');
        fbCanvas.width = fallbackBitmap.width;
        fbCanvas.height = fallbackBitmap.height;
        const fbCtx = fbCanvas.getContext('2d');
        if (fbCtx) {
          fbCtx.drawImage(fallbackBitmap, 0, 0);
          fallbackBitmap.close();
          const jpegBlob = await new Promise<Blob | null>((res) =>
            fbCanvas.toBlob((b) => res(b), 'image/jpeg', 0.92)
          );
          fbCanvas.width = 0;
          fbCanvas.height = 0;
          if (jpegBlob) {
            return {
              imageBase64: await blobToBase64(jpegBlob),
              mimeType: 'image/jpeg',
            };
          }
        } else {
          fallbackBitmap.close();
        }
      }

      return {
        imageBase64: await blobToBase64(encodedBlob),
        mimeType: outputMime,
      };
    }

    return {
      imageBase64: await blobToBase64(blob),
      mimeType: rawMime,
    };
  } finally {
    if (bitmap) {
      bitmap.close();
    }
  }
}
