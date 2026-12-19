import type { PageDetectionLayout } from '../src/types/detection.ts';
import type { ComicType, SourceLanguage } from '../src/types/miluna.ts';
import {
  buildVisionDetectionPrompt,
  parseVisionDetectionPayload,
} from '../src/utils/visionDetectionContract.ts';
import type { CustomApiFormat, StoredApiConfig } from './apiVault.ts';
import {
  buildGeminiGenerateContentUrl,
  redactSecretFromText,
  SUMOPOD_BASE_URL,
  validateExternalEndpointUrl,
  validateModelForRequest,
} from './providerClient.ts';

export interface OcrExecutionResult {
  ok: boolean;
  layout?: PageDetectionLayout;
  errorMessage?: string;
}

const ALLOWED_OCR_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function extractJsonFromModelText(rawText: string): unknown | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  // 1. Direct JSON parse
  try {
    return JSON.parse(trimmed);
  } catch {
    // Continue to fence extraction
  }

  // 2. Markdown code fence ```json ... ``` or ``` ... ```
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    try {
      return JSON.parse(fenceMatch[1].trim());
    } catch {
      // Continue to brace extraction
    }
  }

  // 3. First outermost { ... } block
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

function extractTextFromProviderResponse(
  format: CustomApiFormat,
  data: Record<string, unknown>
): string {
  if (format === 'gemini') {
    const candidates = Array.isArray(data.candidates)
      ? (data.candidates as Array<Record<string, unknown>>)
      : [];
    const first = candidates[0];
    const content = (first?.content ?? {}) as Record<string, unknown>;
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

  // OpenAI-compatible (including SumoPod AI)
  const choices = Array.isArray(data.choices)
    ? (data.choices as Array<Record<string, unknown>>)
    : [];
  const message = (choices[0]?.message ?? {}) as Record<string, unknown>;
  if (typeof message.content === 'string') {
    return message.content.trim();
  }
  if (Array.isArray(message.content)) {
    return (message.content as Array<Record<string, unknown>>)
      .map((part) => (typeof part.text === 'string' ? part.text : ''))
      .join('\n')
      .trim();
  }
  return '';
}

function buildProviderOcrRequest(params: {
  format: CustomApiFormat;
  baseUrl: string;
  model: string;
  apiKey: string;
  prompt: string;
  mimeType: string;
  imageBase64: string;
  includeJsonResponseFormat: boolean;
}): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
  const { format, baseUrl, model, apiKey, prompt, mimeType, imageBase64 } = params;

  if (format === 'gemini') {
    return {
      url: buildGeminiGenerateContentUrl(baseUrl, model),
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: {
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              { inlineData: { mimeType, data: imageBase64 } },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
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
        temperature: 0.1,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: mimeType,
                  data: imageBase64,
                },
              },
              { type: 'text', text: prompt },
            ],
          },
        ],
      },
    };
  }

  const body: Record<string, unknown> = {
    model,
    temperature: 0.1,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          {
            type: 'image_url',
            image_url: {
              url: `data:${mimeType};base64,${imageBase64}`,
              detail: 'high',
            },
          },
        ],
      },
    ],
  };

  if (params.includeJsonResponseFormat) {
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

export async function runSingleImageVisionOcr(params: {
  config: StoredApiConfig;
  imageBase64: string;
  mimeType: string;
  comicType: ComicType;
  sourceLanguage: SourceLanguage;
  sfxEnabled: boolean;
}): Promise<OcrExecutionResult> {
  const { config, imageBase64, mimeType, comicType, sourceLanguage, sfxEnabled } = params;

  const normalizedMime = mimeType === 'image/jpg' ? 'image/jpeg' : mimeType.toLowerCase();
  if (!ALLOWED_OCR_MIMES.has(normalizedMime)) {
    return {
      ok: false,
      errorMessage: 'Format gambar tidak didukung untuk OCR (gunakan JPG, PNG, atau WEBP).',
    };
  }

  if (!imageBase64 || imageBase64.length > 14_000_000) {
    return {
      ok: false,
      errorMessage: 'Ukuran data gambar kosong atau melebihi batas maksimum permintaan OCR.',
    };
  }

  const format: CustomApiFormat =
    config.provider === 'sumopod' ? 'openai_compatible' : config.customFormat;

  const modelCheck = validateModelForRequest({
    model: config.model,
    format,
    requireVision: true,
  });
  if (!modelCheck.ok) {
    return {
      ok: false,
      errorMessage: modelCheck.errorMessage,
    };
  }
  const validatedModel = modelCheck.model;

  let baseUrl = SUMOPOD_BASE_URL;
  if (config.provider === 'custom') {
    const endpointCheck = await validateExternalEndpointUrl(config.customEndpoint);
    if (!endpointCheck.valid || !endpointCheck.normalizedUrl) {
      return {
        ok: false,
        errorMessage: endpointCheck.error ?? 'Endpoint API custom tidak valid.',
      };
    }
    baseUrl = endpointCheck.normalizedUrl;
  }

  const prompt = buildVisionDetectionPrompt({
    comicType,
    sourceLanguage,
    sfxEnabled,
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000);

  try {
    let requestSpec = buildProviderOcrRequest({
      format,
      baseUrl,
      model: validatedModel,
      apiKey: config.apiKey,
      prompt,
      mimeType: normalizedMime,
      imageBase64,
      includeJsonResponseFormat: format === 'openai_compatible',
    });

    let response = await fetch(requestSpec.url, {
      method: 'POST',
      headers: requestSpec.headers,
      body: JSON.stringify(requestSpec.body),
      signal: controller.signal,
    });

    // Fallback once without response_format if an OpenAI-compatible gateway rejects json_object
    if (response.status === 400 && format === 'openai_compatible') {
      const firstErrText = await response.text().catch(() => '');
      if (/response_format|json_object/i.test(firstErrText)) {
        requestSpec = buildProviderOcrRequest({
          format,
          baseUrl,
          model: validatedModel,
          apiKey: config.apiKey,
          prompt,
          mimeType: normalizedMime,
          imageBase64,
          includeJsonResponseFormat: false,
        });
        response = await fetch(requestSpec.url, {
          method: 'POST',
          headers: requestSpec.headers,
          body: JSON.stringify(requestSpec.body),
          signal: controller.signal,
        });
      } else {
        const sanitized = redactSecretFromText(firstErrText.slice(0, 220), config.apiKey);
        return {
          ok: false,
          errorMessage: `Permintaan OCR ditolak provider (HTTP 400): ${sanitized || 'Periksa model Vision atau ukuran gambar.'}`,
        };
      }
    }

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        errorMessage: 'API Key ditolak oleh provider. Periksa kembali API Key di menu Pengaturan.',
      };
    }

    if (response.status === 429) {
      return {
        ok: false,
        errorMessage: 'Batas kuota atau laju permintaan API tercapai (HTTP 429). Tunggu beberapa saat lalu coba lagi.',
      };
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      const sanitized = redactSecretFromText(errText.slice(0, 200), config.apiKey);
      return {
        ok: false,
        errorMessage: `Proses OCR gagal (HTTP ${response.status})${sanitized ? `: ${sanitized}` : '.'}`,
      };
    }

    const jsonResponse = (await response.json().catch(() => null)) as Record<
      string,
      unknown
    > | null;
    if (!jsonResponse) {
      return {
        ok: false,
        errorMessage: 'Respons dari provider API kosong atau tidak valid.',
      };
    }

    const modelText = extractTextFromProviderResponse(format, jsonResponse);
    const parsedPayload = extractJsonFromModelText(modelText);

    if (!parsedPayload) {
      return {
        ok: false,
        errorMessage:
          'Model Vision tidak mengembalikan struktur deteksi JSON yang valid. Coba gunakan model Vision yang mendukung output terstruktur.',
      };
    }

    const layout = parseVisionDetectionPayload(parsedPayload, {
      comicType,
      sourceLanguage,
      sfxEnabled,
    });

    return {
      ok: true,
      layout,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        errorMessage: 'Waktu proses OCR habis (lebih dari 60 detik). Coba lagi atau gunakan gambar beresolusi lebih ringan.',
      };
    }
    return {
      ok: false,
      errorMessage: 'Gagal terhubung ke server provider saat menjalankan OCR.',
    };
  } finally {
    clearTimeout(timeout);
  }
}
