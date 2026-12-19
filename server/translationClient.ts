import type { ComicType, SourceLanguage } from '../src/types/miluna.ts';
import type { ProjectTranslationConfig } from '../src/types/translation.ts';
import {
  buildChapterSummaryPrompt,
  buildIndonesianTranslationPrompt,
  parseAndValidateTranslationResponse,
  parseChapterSummaryResponse,
  type PreviousPageContextItem,
  type PromptGlossaryItem,
  type TranslationInputItem,
} from '../src/utils/translationContract.ts';
import type { CustomApiFormat, StoredApiConfig } from './apiVault.ts';
import {
  buildGeminiGenerateContentUrl,
  redactSecretFromText,
  SUMOPOD_BASE_URL,
  validateExternalEndpointUrl,
  validateModelForRequest,
} from './providerClient.ts';

export interface PageTranslationResult {
  ok: boolean;
  translations?: Record<string, string>;
  errorMessage?: string;
}

function extractJsonFromText(rawText: string): unknown | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  try {
    return JSON.parse(trimmed);
  } catch {
    // Continue
  }

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    try {
      return JSON.parse(fenceMatch[1].trim());
    } catch {
      // Continue
    }
  }

  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    } catch {
      return null;
    }
  }

  return null;
}

function extractTextFromResponse(
  format: CustomApiFormat,
  data: Record<string, unknown>
): string {
  if (format === 'gemini') {
    const candidates = Array.isArray(data.candidates)
      ? (data.candidates as Array<Record<string, unknown>>)
      : [];
    const content = (candidates[0]?.content ?? {}) as Record<string, unknown>;
    const parts = Array.isArray(content.parts)
      ? (content.parts as Array<Record<string, unknown>>)
      : [];
    return parts
      .map((p) => (typeof p.text === 'string' ? p.text : ''))
      .join('\n')
      .trim();
  }

  if (format === 'anthropic') {
    const content = Array.isArray(data.content)
      ? (data.content as Array<Record<string, unknown>>)
      : [];
    return content
      .map((block) => (typeof block.text === 'string' ? block.text : ''))
      .join('\n')
      .trim();
  }

  const choices = Array.isArray(data.choices)
    ? (data.choices as Array<Record<string, unknown>>)
    : [];
  const message = (choices[0]?.message ?? {}) as Record<string, unknown>;
  if (typeof message.content === 'string') return message.content.trim();
  if (Array.isArray(message.content)) {
    return (message.content as Array<Record<string, unknown>>)
      .map((part) => (typeof part.text === 'string' ? part.text : ''))
      .join('\n')
      .trim();
  }
  return '';
}

function buildTranslationHttpRequest(params: {
  format: CustomApiFormat;
  baseUrl: string;
  model: string;
  apiKey: string;
  prompt: string;
  includeJsonFormat: boolean;
}): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
  const { format, baseUrl, model, apiKey, prompt } = params;

  if (format === 'gemini') {
    return {
      url: buildGeminiGenerateContentUrl(baseUrl, model),
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.25,
          responseMimeType: 'application/json',
        },
      },
    };
  }

  if (format === 'anthropic') {
    const prefix = /\/v1$/i.test(baseUrl) ? baseUrl : `${baseUrl}/v1`;
    return {
      url: `${prefix}/messages`,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: {
        model,
        max_tokens: 4096,
        temperature: 0.25,
        messages: [{ role: 'user', content: prompt }],
      },
    };
  }

  const body: Record<string, unknown> = {
    model,
    temperature: 0.25,
    messages: [{ role: 'user', content: prompt }],
  };
  if (params.includeJsonFormat) {
    body.response_format = { type: 'json_object' };
  }

  return {
    url: `${baseUrl}/chat/completions`,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body,
  };
}

export async function runSinglePageBatchTranslation(params: {
  config: StoredApiConfig;
  comicType: ComicType;
  sourceLanguage: SourceLanguage;
  naturalness?: 'natural' | 'formal_ringan';
  styleConfig?: Partial<ProjectTranslationConfig>;
  sfxEnabled: boolean;
  glossary?: PromptGlossaryItem[];
  previousPageContext?: PreviousPageContextItem[];
  items: TranslationInputItem[];
}): Promise<PageTranslationResult> {
  const filteredItems = params.sfxEnabled
    ? params.items
    : params.items.filter((item) => item.category !== 'sfx');

  if (filteredItems.length === 0) {
    return { ok: true, translations: {} };
  }

  const format: CustomApiFormat =
    params.config.provider === 'sumopod'
      ? 'openai_compatible'
      : params.config.customFormat;

  const modelCheck = validateModelForRequest({
    model: params.config.model,
    format,
    requireVision: false,
  });
  if (!modelCheck.ok) {
    return {
      ok: false,
      errorMessage: modelCheck.errorMessage,
    };
  }
  const validatedModel = modelCheck.model;

  let baseUrl = SUMOPOD_BASE_URL;
  if (params.config.provider === 'custom') {
    const check = await validateExternalEndpointUrl(params.config.customEndpoint);
    if (!check.valid || !check.normalizedUrl) {
      return {
        ok: false,
        errorMessage: check.error ?? 'Endpoint API custom tidak valid.',
      };
    }
    baseUrl = check.normalizedUrl;
  }

  const prompt = buildIndonesianTranslationPrompt({
    comicType: params.comicType,
    sourceLanguage: params.sourceLanguage,
    naturalness: params.naturalness,
    styleConfig: params.styleConfig,
    sfxEnabled: params.sfxEnabled,
    glossary: params.glossary,
    previousPageContext: params.previousPageContext,
    items: filteredItems,
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);

  try {
    let spec = buildTranslationHttpRequest({
      format,
      baseUrl,
      model: validatedModel,
      apiKey: params.config.apiKey,
      prompt,
      includeJsonFormat: format === 'openai_compatible',
    });

    let response = await fetch(spec.url, {
      method: 'POST',
      headers: spec.headers,
      body: JSON.stringify(spec.body),
      signal: controller.signal,
    });

    if (response.status === 400 && format === 'openai_compatible') {
      const errText = await response.text().catch(() => '');
      if (/response_format|json_object/i.test(errText)) {
        spec = buildTranslationHttpRequest({
          format,
          baseUrl,
          model: validatedModel,
          apiKey: params.config.apiKey,
          prompt,
          includeJsonFormat: false,
        });
        response = await fetch(spec.url, {
          method: 'POST',
          headers: spec.headers,
          body: JSON.stringify(spec.body),
          signal: controller.signal,
        });
      } else {
        const sanitized = redactSecretFromText(errText.slice(0, 200), params.config.apiKey);
        return {
          ok: false,
          errorMessage: `Permintaan terjemahan ditolak provider (HTTP 400): ${sanitized || 'Periksa model API.'}`,
        };
      }
    }

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        errorMessage: 'API Key ditolak oleh provider saat menerjemahkan. Periksa API Key di Pengaturan.',
      };
    }

    if (response.status === 429) {
      return {
        ok: false,
        errorMessage: 'Batas kuota atau laju permintaan API tercapai (HTTP 429). Coba lagi beberapa saat.',
      };
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      const sanitized = redactSecretFromText(errText.slice(0, 200), params.config.apiKey);
      return {
        ok: false,
        errorMessage: `Penerjemahan gagal (HTTP ${response.status})${sanitized ? `: ${sanitized}` : '.'}`,
      };
    }

    const jsonData = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!jsonData) {
      return { ok: false, errorMessage: 'Respons terjemahan dari provider kosong.' };
    }

    const rawText = extractTextFromResponse(format, jsonData);
    const parsedJson = extractJsonFromText(rawText);
    if (!parsedJson) {
      return {
        ok: false,
        errorMessage: 'Format hasil terjemahan dari model tidak valid (bukan JSON).',
      };
    }

    const validated = parseAndValidateTranslationResponse(parsedJson, filteredItems);
    if (!validated.ok) {
      return { ok: false, errorMessage: validated.errorMessage };
    }

    const record: Record<string, string> = {};
    for (const [key, val] of validated.translations.entries()) {
      record[key] = val;
    }

    return { ok: true, translations: record };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        errorMessage: 'Waktu penerjemahan habis (lebih dari 45 detik). Silakan coba lagi.',
      };
    }
    return {
      ok: false,
      errorMessage: 'Gagal terhubung ke server provider saat menerjemahkan.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function runChapterContextSummary(params: {
  config: StoredApiConfig;
  projectName: string;
  existingSummary?: string;
  dialogues: string[];
}): Promise<{ ok: boolean; summary?: string; errorMessage?: string }> {
  if (params.dialogues.length === 0) {
    return {
      ok: false,
      errorMessage: 'Belum ada dialog terjemahan di antrean untuk diringkas.',
    };
  }

  const format: CustomApiFormat =
    params.config.provider === 'sumopod'
      ? 'openai_compatible'
      : params.config.customFormat;

  const modelCheck = validateModelForRequest({
    model: params.config.model,
    format,
    requireVision: false,
  });
  if (!modelCheck.ok) {
    return { ok: false, errorMessage: modelCheck.errorMessage };
  }

  let baseUrl = SUMOPOD_BASE_URL;
  if (params.config.provider === 'custom') {
    const check = await validateExternalEndpointUrl(params.config.customEndpoint);
    if (!check.valid || !check.normalizedUrl) {
      return {
        ok: false,
        errorMessage: check.error ?? 'Endpoint API custom tidak valid.',
      };
    }
    baseUrl = check.normalizedUrl;
  }

  const prompt = buildChapterSummaryPrompt({
    projectName: params.projectName,
    existingSummary: params.existingSummary,
    dialogues: params.dialogues,
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 35_000);

  try {
    let spec = buildTranslationHttpRequest({
      format,
      baseUrl,
      model: modelCheck.model,
      apiKey: params.config.apiKey,
      prompt,
      includeJsonFormat: format === 'openai_compatible',
    });

    let response = await fetch(spec.url, {
      method: 'POST',
      headers: spec.headers,
      body: JSON.stringify(spec.body),
      signal: controller.signal,
    });

    if (response.status === 400 && format === 'openai_compatible') {
      const errText = await response.text().catch(() => '');
      if (/response_format|json_object/i.test(errText)) {
        spec = buildTranslationHttpRequest({
          format,
          baseUrl,
          model: modelCheck.model,
          apiKey: params.config.apiKey,
          prompt,
          includeJsonFormat: false,
        });
        response = await fetch(spec.url, {
          method: 'POST',
          headers: spec.headers,
          body: JSON.stringify(spec.body),
          signal: controller.signal,
        });
      }
    }

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        errorMessage: 'API Key ditolak oleh provider saat meringkas konteks.',
      };
    }

    if (response.status === 429) {
      return {
        ok: false,
        errorMessage: 'Batas kuota atau laju permintaan API tercapai (HTTP 429).',
      };
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      const sanitized = redactSecretFromText(errText.slice(0, 200), params.config.apiKey);
      return {
        ok: false,
        errorMessage: `Gagal meringkas konteks (HTTP ${response.status})${sanitized ? `: ${sanitized}` : '.'}`,
      };
    }

    const jsonData = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!jsonData) {
      return { ok: false, errorMessage: 'Respons ringkasan dari provider kosong.' };
    }

    const rawText = extractTextFromResponse(format, jsonData);
    const parsedJson = extractJsonFromText(rawText);
    const summary = parseChapterSummaryResponse(parsedJson);
    if (!summary) {
      return {
        ok: false,
        errorMessage: 'Format ringkasan konteks dari model tidak valid.',
      };
    }

    return { ok: true, summary };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { ok: false, errorMessage: 'Waktu pembuatan ringkasan habis.' };
    }
    return {
      ok: false,
      errorMessage: 'Gagal terhubung ke server provider saat meringkas konteks.',
    };
  } finally {
    clearTimeout(timeout);
  }
}
