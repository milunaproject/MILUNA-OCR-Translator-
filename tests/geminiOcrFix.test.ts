import assert from 'node:assert/strict';
import type { StoredApiConfig } from '../server/apiVault.ts';
import { runSingleImageVisionOcr } from '../server/ocrClient.ts';
import {
  buildGeminiGenerateContentUrl,
  buildGeminiModelsUrl,
  normalizeGeminiApiRoot,
  normalizeModelName,
  validateModelForRequest,
} from '../server/providerClient.ts';
import { runSinglePageBatchTranslation } from '../server/translationClient.ts';

// ---------------------------------------------------------------------------
// 1. Gemini Endpoint & Model Normalization (No models/models/... or /v1beta/models/v1beta/...)
// ---------------------------------------------------------------------------
{
  const expectedGenerateUrl =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';
  const expectedModelsUrl = 'https://generativelanguage.googleapis.com/v1beta/models';

  const endpointVariants = [
    'https://generativelanguage.googleapis.com',
    'https://generativelanguage.googleapis.com/',
    'https://generativelanguage.googleapis.com/v1beta',
    'https://generativelanguage.googleapis.com/v1beta/',
    'https://generativelanguage.googleapis.com/v1beta/models',
    'https://generativelanguage.googleapis.com/v1beta/models/',
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash',
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
    'https://generativelanguage.googleapis.com/v1beta/openai',
  ];

  const modelVariants = [
    'gemini-2.5-flash',
    ' models/gemini-2.5-flash ',
    'models/models/gemini-2.5-flash',
    'gemini-2.5-flash:generateContent',
    'models/gemini-2.5-flash:streamGenerateContent',
  ];

  for (const endpoint of endpointVariants) {
    assert.equal(
      buildGeminiModelsUrl(endpoint),
      expectedModelsUrl,
      `Models URL mismatch for ${endpoint}`
    );
    for (const modelInput of modelVariants) {
      assert.equal(
        buildGeminiGenerateContentUrl(endpoint, modelInput),
        expectedGenerateUrl,
        `GenerateContent URL mismatch for endpoint="${endpoint}" model="${modelInput}"`
      );
    }
  }

  // Respect explicit /v1 endpoints too
  assert.equal(
    normalizeGeminiApiRoot('https://generativelanguage.googleapis.com/v1/models'),
    'https://generativelanguage.googleapis.com/v1'
  );
  assert.equal(
    buildGeminiGenerateContentUrl(
      'https://generativelanguage.googleapis.com/v1/models',
      'models/gemini-2.5-flash'
    ),
    'https://generativelanguage.googleapis.com/v1/models/gemini-2.5-flash:generateContent'
  );

  // SumoPod / OpenAI-compatible slash model names must NOT be stripped
  assert.equal(normalizeModelName('openai/gpt-4o-mini', 'openai_compatible'), 'openai/gpt-4o-mini');
}

// ---------------------------------------------------------------------------
// 2. Pre-request Model Validation (Format & Vision Support)
// ---------------------------------------------------------------------------
{
  const validGemini = validateModelForRequest({
    model: 'models/gemini-2.5-flash',
    format: 'gemini',
    requireVision: true,
  });
  assert.equal(validGemini.ok, true);
  if (validGemini.ok) {
    assert.equal(validGemini.model, 'gemini-2.5-flash');
  }

  const invalidSlashGemini = validateModelForRequest({
    model: 'google/gemini-2.5-flash',
    format: 'gemini',
    requireVision: true,
  });
  assert.equal(invalidSlashGemini.ok, false);

  const nonVisionGemini = validateModelForRequest({
    model: 'text-embedding-004',
    format: 'gemini',
    requireVision: true,
  });
  assert.equal(nonVisionGemini.ok, false);

  const nonVisionImagen = validateModelForRequest({
    model: 'models/imagen-3.0-generate-002',
    format: 'gemini',
    requireVision: true,
  });
  assert.equal(nonVisionImagen.ok, false);

  const emptyModel = validateModelForRequest({
    model: '   ',
    format: 'gemini',
    requireVision: true,
  });
  assert.equal(emptyModel.ok, false);
}

// ---------------------------------------------------------------------------
// 3. OCR + Translation Execution with Misconfigured Endpoint & Model Prefix
// ---------------------------------------------------------------------------
async function runMockedGeminiOcrAndTranslationTests() {
  const originalFetch = globalThis.fetch;
  const capturedUrls: string[] = [];
  const tinyPngBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

  // Simulate exact scenario where Tes Koneksi passed with /v1beta/models + models/gemini-2.5-flash
  const geminiSavedConfig: StoredApiConfig = {
    provider: 'custom',
    apiKey: 'AIzaSyTestFakeKey1234567890abcdef',
    model: 'models/gemini-2.5-flash',
    customEndpoint: 'https://generativelanguage.googleapis.com/v1beta/models',
    customFormat: 'gemini',
    maskedKey: '••••cdef',
    lastTestedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  try {
    globalThis.fetch = (async (url, init) => {
      const targetUrl = String(url);
      capturedUrls.push(targetUrl);

      // Assert exact canonical Gemini REST URL
      assert.equal(
        targetUrl,
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
      );

      const headers = (init?.headers ?? {}) as Record<string, string>;
      assert.equal(headers['x-goog-api-key'], geminiSavedConfig.apiKey);

      const parsedBody = JSON.parse(String(init?.body ?? '{}')) as {
        contents?: Array<{ parts?: Array<Record<string, unknown>> }>;
      };
      const parts = parsedBody.contents?.[0]?.parts ?? [];
      const hasInlineImage = parts.some((p) => Boolean(p.inlineData));

      if (hasInlineImage) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        panels: [
                          {
                            panelId: 'p1',
                            shape: 'regular',
                            bbox: { x: 0, y: 0, width: 1000, height: 1000 },
                          },
                        ],
                        regions: [
                          {
                            panelId: 'p1',
                            bubbleId: 'b1',
                            detectedType: 'round_bubble',
                            bbox: { x: 100, y: 100, width: 400, height: 120 },
                            textLines: ['오빠, 지금 어디야?'],
                            confidence: 0.96,
                          },
                          {
                            panelId: 'p1',
                            bubbleId: 'b2',
                            detectedType: 'sfx',
                            bbox: { x: 600, y: 200, width: 200, height: 100 },
                            textLines: ['두근'],
                            confidence: 0.91,
                          },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      translations: [{ bubbleId: 'b1', translatedText: 'Kak, kamu di mana sekarang?' }],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    // Run OCR with SFX OFF -> only b1 returned, zero duplicate calls
    const ocrRes = await runSingleImageVisionOcr({
      config: geminiSavedConfig,
      imageBase64: tinyPngBase64,
      mimeType: 'image/png',
      comicType: 'manhwa',
      sourceLanguage: 'ko',
      sfxEnabled: false,
    });

    assert.equal(ocrRes.ok, true, ocrRes.errorMessage);
    assert.equal(ocrRes.layout?.blocks.length, 1);
    assert.equal(ocrRes.layout?.blocks[0]?.ocrText, '오빠, 지금 어디야?');

    // Run Translation with same Gemini config
    const trRes = await runSinglePageBatchTranslation({
      config: geminiSavedConfig,
      comicType: 'manhwa',
      sourceLanguage: 'ko',
      sfxEnabled: false,
      items: [
        {
          bubbleId: 'b1',
          readingOrder: 1,
          category: 'round',
          panelId: 'p1',
          ocrText: '오빠, 지금 어디야?',
        },
      ],
    });

    assert.equal(trRes.ok, true, trRes.errorMessage);
    assert.equal(trRes.translations?.b1, 'Kak, kamu di mana sekarang?');
    assert.equal(capturedUrls.length, 2, 'Exactly 1 OCR + 1 Translation fetch expected');

    // Invalid model name MUST be rejected BEFORE fetch is ever called
    const badModelRes = await runSingleImageVisionOcr({
      config: { ...geminiSavedConfig, model: 'google/gemini-2.5-flash' },
      imageBase64: tinyPngBase64,
      mimeType: 'image/png',
      comicType: 'manhwa',
      sourceLanguage: 'ko',
      sfxEnabled: false,
    });
    assert.equal(badModelRes.ok, false);
    assert.equal(capturedUrls.length, 2, 'Invalid model must fail before calling fetch');
  } finally {
    globalThis.fetch = originalFetch;
  }
}

await runMockedGeminiOcrAndTranslationTests();

console.log('All Gemini OCR HTTP 400 fix & model validation checks passed!');
