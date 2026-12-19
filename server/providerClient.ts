import dns from 'node:dns/promises';
import net from 'node:net';
import type { CustomApiFormat, ServerApiProvider } from './apiVault.ts';

export const SUMOPOD_BASE_URL = 'https://ai.sumopod.com/v1';

export interface VisionModelOption {
  id: string;
  label: string;
  visionSupported: boolean;
}

export const SUMOPOD_DEFAULT_VISION_MODELS: VisionModelOption[] = [
  { id: 'gpt-4o-mini', label: 'GPT-4o Mini (Vision)', visionSupported: true },
  { id: 'gpt-4o', label: 'GPT-4o (Vision)', visionSupported: true },
  { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Vision)', visionSupported: true },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro (Vision)', visionSupported: true },
  { id: 'claude-3-5-sonnet', label: 'Claude 3.5 Sonnet (Vision)', visionSupported: true },
];

export interface ConnectionTestResult {
  ok: boolean;
  code:
    | 'SUCCESS'
    | 'EMPTY_KEY'
    | 'INVALID_KEY'
    | 'INVALID_ENDPOINT'
    | 'MODEL_NOT_FOUND'
    | 'NO_VISION_SUPPORT'
    | 'NEEDS_VISION_PROBE_CONSENT'
    | 'UNREACHABLE'
    | 'UNKNOWN_ERROR';
  message: string;
  availableVisionModels?: VisionModelOption[];
  detectedFormat?: CustomApiFormat;
}

const NON_VISION_PATTERNS = [
  /^text-embedding/i,
  /embedding/i,
  /^whisper/i,
  /^tts-/i,
  /-tts$/i,
  /preview-tts/i,
  /^dall-e/i,
  /^gpt-image/i,
  /^gpt-3\.5/i,
  /^babbage/i,
  /^davinci/i,
  /^omni-moderation/i,
  /^text-moderation/i,
  /^deepseek-(chat|reasoner|r1|v3)$/i,
  /^gemini-embedding/i,
  /^aqa$/i,
  /^imagen-/i,
];

const KNOWN_VISION_PATTERNS = [
  /gpt-4o/i,
  /gpt-4\.1/i,
  /gpt-4\.5/i,
  /gpt-4-turbo/i,
  /gpt-4-vision/i,
  /gpt-5/i,
  /^o1/i,
  /^o3/i,
  /^o4/i,
  /claude-3/i,
  /claude-4/i,
  /claude-sonnet-4/i,
  /claude-opus-4/i,
  /claude-haiku-4/i,
  /gemini-1\.5/i,
  /gemini-2/i,
  /gemini-3/i,
  /gemini-4/i,
  /vision/i,
  /qwen.*vl/i,
  /llama-3\.2.*vision/i,
  /llama-4/i,
  /pixtral/i,
  /glm-4v/i,
  /internvl/i,
  /minicpm-v/i,
  /gemma-3/i,
  /multimodal/i,
];

export function evaluateVisionCapability(
  modelId: string,
  rawMeta?: Record<string, unknown>
): 'supported' | 'unsupported' | 'unknown' {
  const id = modelId.trim();
  if (!id) return 'unknown';

  // Inspect structured metadata if provider exposes it (e.g. OpenRouter architecture/input_modalities)
  if (rawMeta) {
    const inputModalities = rawMeta.input_modalities;
    if (Array.isArray(inputModalities)) {
      return inputModalities.includes('image') ? 'supported' : 'unsupported';
    }
    const arch = rawMeta.architecture as Record<string, unknown> | undefined;
    if (arch && Array.isArray(arch.input_modalities)) {
      return arch.input_modalities.includes('image') ? 'supported' : 'unsupported';
    }
    if (typeof arch?.modality === 'string') {
      return arch.modality.includes('image') ? 'supported' : 'unsupported';
    }
    if (Array.isArray(rawMeta.supportedGenerationMethods)) {
      // Gemini embedding/non-content models won't support generateContent
      if (!rawMeta.supportedGenerationMethods.includes('generateContent')) {
        return 'unsupported';
      }
    }
  }

  for (const pattern of NON_VISION_PATTERNS) {
    if (pattern.test(id)) return 'unsupported';
  }
  for (const pattern of KNOWN_VISION_PATTERNS) {
    if (pattern.test(id)) return 'supported';
  }
  return 'unknown';
}

function isPrivateIpAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }

  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (normalized.startsWith('fe80')) return true;
    if (normalized.startsWith('::ffff:')) {
      return isPrivateIpAddress(normalized.slice(7));
    }
    return false;
  }

  return true;
}

export async function validateExternalEndpointUrl(rawUrl: string): Promise<{
  valid: boolean;
  normalizedUrl?: string;
  error?: string;
}> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'URL endpoint API tidak boleh kosong.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      error: 'Format URL endpoint tidak valid. Gunakan format https://contoh.com/v1.',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, error: 'Endpoint harus menggunakan protokol https:// atau http://.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'Endpoint tidak boleh mengandung kredensial pada URL.' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    return {
      valid: false,
      error: 'Alamat lokal atau internal tidak diizinkan demi keamanan server.',
    };
  }

  if (net.isIP(hostname)) {
    if (isPrivateIpAddress(hostname)) {
      return {
        valid: false,
        error: 'Alamat IP privat atau loopback tidak diizinkan.',
      };
    }
  } else {
    try {
      const addresses = await dns.lookup(hostname, { all: true });
      if (addresses.length === 0) {
        return { valid: false, error: 'Domain endpoint tidak dapat ditemukan.' };
      }
      for (const addr of addresses) {
        if (isPrivateIpAddress(addr.address)) {
          return {
            valid: false,
            error: 'Domain endpoint mengarah ke alamat jaringan privat yang tidak diizinkan.',
          };
        }
      }
    } catch {
      return {
        valid: false,
        error: 'Domain endpoint tidak dapat dijangkau atau tidak ditemukan.',
      };
    }
  }

  // Strip trailing slashes and known completion suffixes so base URL stays clean
  let cleanPath = parsed.pathname.replace(/\/+$/, '');
  cleanPath = cleanPath.replace(/\/chat\/completions$/i, '');
  cleanPath = cleanPath.replace(/\/messages$/i, '');
  const normalizedUrl = `${parsed.origin}${cleanPath}`;

  return { valid: true, normalizedUrl };
}

export function redactSecretFromText(text: string, secret?: string): string {
  let clean = text;
  if (secret && secret.length > 4) {
    clean = clean.split(secret).join('[REDACTED]');
  }
  return clean.replace(/(sk-[A-Za-z0-9_-]{6,}|AIza[A-Za-z0-9_-]{10,})/g, '[REDACTED]');
}

export function normalizeModelName(rawModel: string, format: CustomApiFormat): string {
  let cleaned = rawModel.trim();
  if (!cleaned) return '';

  if (format === 'gemini') {
    cleaned = cleaned.replace(/:(?:stream)?generateContent$/i, '').trim();
    cleaned = cleaned.replace(/^(?:models\/)+/i, '').trim();
  }

  return cleaned;
}

export function validateModelForRequest(params: {
  model: string;
  format: CustomApiFormat;
  requireVision?: boolean;
}): { ok: true; model: string } | { ok: false; errorMessage: string } {
  const normalized = normalizeModelName(params.model, params.format);
  if (!normalized) {
    return {
      ok: false,
      errorMessage: 'Nama model belum dipilih atau diisi.',
    };
  }

  if (/\s/.test(normalized)) {
    return {
      ok: false,
      errorMessage: `Format nama model "${params.model.trim()}" tidak valid karena mengandung spasi.`,
    };
  }

  if (params.format === 'gemini') {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{1,127}$/.test(normalized)) {
      return {
        ok: false,
        errorMessage: `Format nama model Gemini tidak valid ("${params.model.trim()}"). Gunakan ID model seperti "gemini-2.5-flash" tanpa awalan "models/" ganda atau karakter "/".`,
      };
    }
  } else if (normalized.length > 160 || /[?#]/.test(normalized)) {
    return {
      ok: false,
      errorMessage: `Format nama model "${params.model.trim()}" tidak valid.`,
    };
  }

  if (params.requireVision) {
    const visionState = evaluateVisionCapability(normalized);
    if (visionState === 'unsupported') {
      return {
        ok: false,
        errorMessage: `Model "${normalized}" tidak mendukung kemampuan Vision (pembacaan gambar). Pilih model yang mendukung Vision.`,
      };
    }
  }

  return { ok: true, model: normalized };
}

export function normalizeGeminiApiRoot(baseUrl: string): string {
  let cleaned = baseUrl.trim().replace(/\/+$/, '');
  cleaned = cleaned.replace(/\/models(?:\/.*)?$/i, '');
  cleaned = cleaned.replace(/\/openai$/i, '');
  cleaned = cleaned.replace(/(\/v1beta|\/v1)+$/i, (match) =>
    match.toLowerCase().includes('/v1beta') ? '/v1beta' : '/v1'
  );
  if (!/\/(v1beta|v1)$/i.test(cleaned)) {
    cleaned = `${cleaned}/v1beta`;
  }
  return cleaned;
}

export function buildGeminiModelsUrl(baseUrl: string): string {
  return `${normalizeGeminiApiRoot(baseUrl)}/models`;
}

export function buildGeminiGenerateContentUrl(baseUrl: string, cleanModel: string): string {
  const safeModel = normalizeModelName(cleanModel, 'gemini');
  return `${normalizeGeminiApiRoot(baseUrl)}/models/${encodeURIComponent(safeModel)}:generateContent`;
}

function buildModelsUrl(baseUrl: string, format: CustomApiFormat): string {
  if (format === 'gemini') {
    return buildGeminiModelsUrl(baseUrl);
  }

  if (format === 'anthropic') {
    if (/\/v1$/i.test(baseUrl)) {
      return `${baseUrl}/models`;
    }
    return `${baseUrl}/v1/models`;
  }

  // openai_compatible
  if (/\/models$/i.test(baseUrl)) {
    return baseUrl;
  }
  return `${baseUrl}/models`;
}

function buildVisionProbePayload(
  format: CustomApiFormat,
  baseUrl: string,
  model: string,
  apiKey: string
): { url: string; headers: Record<string, string>; body: unknown } {
  // 1x1 transparent PNG pixel for minimal explicit-consent Vision check
  const tinyPngBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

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
            parts: [
              { text: 'OK' },
              { inlineData: { mimeType: 'image/png', data: tinyPngBase64 } },
            ],
          },
        ],
        generationConfig: { maxOutputTokens: 4 },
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
        max_tokens: 4,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image',
                source: { type: 'base64', media_type: 'image/png', data: tinyPngBase64 },
              },
              { type: 'text', text: 'OK' },
            ],
          },
        ],
      },
    };
  }

  return {
    url: `${baseUrl}/chat/completions`,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: {
      model,
      max_tokens: 4,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'OK' },
            {
              type: 'image_url',
              image_url: { url: `data:image/png;base64,${tinyPngBase64}` },
            },
          ],
        },
      ],
    },
  };
}

export async function testProviderConnection(params: {
  provider: ServerApiProvider;
  apiKey: string;
  model: string;
  customEndpoint?: string;
  customFormat?: CustomApiFormat;
  allowPaidVisionProbe?: boolean;
}): Promise<ConnectionTestResult> {
  const apiKey = params.apiKey.trim();
  if (!apiKey) {
    return {
      ok: false,
      code: 'EMPTY_KEY',
      message: 'API Key belum diisi. Masukkan API Key pribadi Anda terlebih dahulu.',
    };
  }

  const format: CustomApiFormat =
    params.provider === 'sumopod'
      ? 'openai_compatible'
      : params.customFormat ?? 'openai_compatible';

  const modelCheck = validateModelForRequest({
    model: params.model,
    format,
    requireVision: true,
  });
  if (!modelCheck.ok) {
    const isVisionRejection = modelCheck.errorMessage.includes('tidak mendukung kemampuan Vision');
    return {
      ok: false,
      code: isVisionRejection ? 'NO_VISION_SUPPORT' : 'MODEL_NOT_FOUND',
      message: modelCheck.errorMessage,
    };
  }
  const model = modelCheck.model;

  let baseUrl = SUMOPOD_BASE_URL;
  if (params.provider === 'custom') {
    const endpointCheck = await validateExternalEndpointUrl(params.customEndpoint ?? '');
    if (!endpointCheck.valid || !endpointCheck.normalizedUrl) {
      return {
        ok: false,
        code: 'INVALID_ENDPOINT',
        message: endpointCheck.error ?? 'Endpoint API tidak valid.',
      };
    }
    baseUrl = endpointCheck.normalizedUrl;
  }

  const modelsUrl = buildModelsUrl(baseUrl, format);
  const headers: Record<string, string> =
    format === 'gemini'
      ? { 'x-goog-api-key': apiKey }
      : format === 'anthropic'
        ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
        : { Authorization: `Bearer ${apiKey}` };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const response = await fetch(modelsUrl, {
      method: 'GET',
      headers,
      signal: controller.signal,
    });

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        code: 'INVALID_KEY',
        message: 'API Key salah, kedaluwarsa, atau ditolak oleh provider.',
      };
    }

    if (response.ok) {
      const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      const rawItems = Array.isArray(payload?.data)
        ? (payload.data as Array<Record<string, unknown>>)
        : Array.isArray(payload?.models)
          ? (payload.models as Array<Record<string, unknown>>)
          : null;

      if (rawItems && rawItems.length > 0) {
        const parsedModels = rawItems
          .map((entry) => {
            const rawId =
              typeof entry.id === 'string'
                ? entry.id
                : typeof entry.name === 'string'
                  ? entry.name.replace(/^models\//, '')
                  : '';
            if (!rawId) return null;
            const visionState = evaluateVisionCapability(rawId, entry);
            return {
              id: rawId,
              label:
                typeof entry.displayName === 'string'
                  ? `${entry.displayName} (${rawId})`
                  : rawId,
              visionState,
              visionSupported: visionState === 'supported',
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null);

        const availableVisionModels: VisionModelOption[] = parsedModels
          .filter((item) => item.visionState !== 'unsupported')
          .map(({ id, label, visionSupported }) => ({ id, label, visionSupported }));

        const matchedModel = parsedModels.find(
          (item) => item.id.toLowerCase() === model.toLowerCase()
        );

        if (!matchedModel) {
          return {
            ok: false,
            code: 'MODEL_NOT_FOUND',
            message: `Model "${model}" tidak tersedia pada akun atau endpoint provider ini.`,
            availableVisionModels,
          };
        }

        if (matchedModel.visionState === 'unsupported') {
          return {
            ok: false,
            code: 'NO_VISION_SUPPORT',
            message: `Model "${model}" tidak mendukung Vision. Silakan pilih model Vision lain yang tersedia.`,
            availableVisionModels,
          };
        }

        if (matchedModel.visionState === 'unknown' && !params.allowPaidVisionProbe) {
          return {
            ok: false,
            code: 'NEEDS_VISION_PROBE_CONSENT',
            message: `Koneksi & API Key valid, tetapi kemampuan Vision untuk model "${model}" belum dapat dipastikan dari daftar model. Izinkan uji Vision ringan (1 gambar piksel kecil)?`,
            availableVisionModels,
          };
        }

        if (matchedModel.visionState === 'supported') {
          return {
            ok: true,
            code: 'SUCCESS',
            message: `Koneksi berhasil. API Key valid dan model Vision "${matchedModel.id}" tersedia.`,
            availableVisionModels,
            detectedFormat: format,
          };
        }
      } else if (!params.allowPaidVisionProbe) {
        return {
          ok: false,
          code: 'NEEDS_VISION_PROBE_CONSENT',
          message:
            'Koneksi API Key diterima, tetapi endpoint tidak mengembalikan daftar model. Izinkan uji Vision ringan untuk memastikan model mendukung gambar?',
        };
      }
    }

    // If GET /models is unsupported (404/405) on custom provider, ask consent before any paid Vision probe
    if (
      (response.status === 404 || response.status === 405) &&
      !params.allowPaidVisionProbe
    ) {
      return {
        ok: false,
        code: 'NEEDS_VISION_PROBE_CONSENT',
        message:
          'Endpoint ini tidak menyediakan rute daftar model gratis (/models). Untuk menguji koneksi dan dukungan Vision, diperlukan 1 permintaan uji Vision ringan. Lanjutkan?',
      };
    }

    if (params.allowPaidVisionProbe) {
      const probe = buildVisionProbePayload(format, baseUrl, model, apiKey);
      const probeRes = await fetch(probe.url, {
        method: 'POST',
        headers: probe.headers,
        body: JSON.stringify(probe.body),
        signal: controller.signal,
      });

      if (probeRes.status === 401 || probeRes.status === 403) {
        return {
          ok: false,
          code: 'INVALID_KEY',
          message: 'API Key salah atau tidak memiliki izin akses.',
        };
      }

      if (probeRes.status === 404) {
        return {
          ok: false,
          code: 'MODEL_NOT_FOUND',
          message: `Endpoint atau model "${model}" tidak ditemukan (HTTP 404).`,
        };
      }

      if (!probeRes.ok) {
        const errBody = await probeRes.text().catch(() => '');
        const sanitized = redactSecretFromText(errBody.slice(0, 180), apiKey);
        if (/vision|image|multimodal/i.test(sanitized)) {
          return {
            ok: false,
            code: 'NO_VISION_SUPPORT',
            message: `Model "${model}" menolak input gambar (tidak mendukung Vision).`,
          };
        }
        return {
          ok: false,
          code: 'UNKNOWN_ERROR',
          message: `Pengujian Vision gagal (HTTP ${probeRes.status}). Periksa endpoint, format API, atau nama model.`,
        };
      }

      return {
        ok: true,
        code: 'SUCCESS',
        message: `Koneksi berhasil. Endpoint dan model Vision "${model}" merespons dengan baik.`,
        detectedFormat: format,
      };
    }

    return {
      ok: false,
      code: 'INVALID_ENDPOINT',
      message: `Endpoint mengembalikan status HTTP ${response.status}. Periksa kembali URL endpoint dan format provider.`,
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        code: 'UNREACHABLE',
        message: 'Waktu koneksi habis. Endpoint tidak merespons dalam 12 detik.',
      };
    }
    return {
      ok: false,
      code: 'UNREACHABLE',
      message:
        'Tidak dapat terhubung ke endpoint provider. Periksa URL endpoint atau koneksi internet Anda.',
    };
  } finally {
    clearTimeout(timeout);
  }
}
