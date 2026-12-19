import type { ComicType, SourceLanguage } from '../types/miluna.ts';
import type { ProjectTranslationConfig } from '../types/translation.ts';
import type {
  PreviousPageContextItem,
  PromptGlossaryItem,
  TranslationInputItem,
} from './translationContract.ts';

export interface TranslatePageResponse {
  ok: boolean;
  translations?: Record<string, string>;
  errorMessage?: string;
}

export async function requestPageTranslation(payload: {
  comicType: ComicType;
  sourceLanguage: SourceLanguage;
  naturalness?: 'natural' | 'formal_ringan';
  styleConfig?: Partial<ProjectTranslationConfig>;
  sfxEnabled: boolean;
  glossary?: PromptGlossaryItem[];
  previousPageContext?: PreviousPageContextItem[];
  items: TranslationInputItem[];
}): Promise<TranslatePageResponse> {
  if (payload.items.length === 0) {
    return { ok: true, translations: {} };
  }

  const response = await fetch('/api/translate/page', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'MILUNA-Client',
    },
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => null)) as TranslatePageResponse | null;
  if (!data) {
    return {
      ok: false,
      errorMessage: `Gagal menerjemahkan halaman (HTTP ${response.status}).`,
    };
  }

  return data;
}

export async function requestChapterSummary(payload: {
  projectName: string;
  existingSummary?: string;
  dialogues: string[];
}): Promise<{ ok: boolean; summary?: string; errorMessage?: string }> {
  if (payload.dialogues.length === 0) {
    return { ok: false, errorMessage: 'Belum ada hasil terjemahan untuk diringkas.' };
  }

  const response = await fetch('/api/translate/summarize-context', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'MILUNA-Client',
    },
    body: JSON.stringify(payload),
  });

  const data = (await response.json().catch(() => null)) as {
    ok: boolean;
    summary?: string;
    errorMessage?: string;
  } | null;

  if (!data) {
    return {
      ok: false,
      errorMessage: `Gagal meringkas konteks chapter (HTTP ${response.status}).`,
    };
  }

  return data;
}
