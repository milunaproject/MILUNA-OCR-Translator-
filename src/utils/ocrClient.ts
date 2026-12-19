import type { PageDetectionLayout } from '../types/detection.ts';
import type { ComicType, SourceLanguage } from '../types/miluna.ts';

export interface ProcessOcrResponse {
  ok: boolean;
  layout?: PageDetectionLayout;
  errorMessage?: string;
}

export async function requestSingleImageOcr(payload: {
  imageBase64: string;
  mimeType: string;
  comicType: ComicType;
  sourceLanguage: SourceLanguage;
  sfxEnabled: boolean;
}): Promise<ProcessOcrResponse> {
  const response = await fetch('/api/ocr/process', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'MILUNA-Client',
    },
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => null)) as ProcessOcrResponse | null;
  if (!data) {
    return {
      ok: false,
      errorMessage: `Gagal memproses OCR (HTTP ${response.status}).`,
    };
  }

  return data;
}
