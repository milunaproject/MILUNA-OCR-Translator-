import assert from 'node:assert/strict';
import type { OcrBubbleBlock, QueueImageItem } from '../src/types/miluna.ts';
import { buildChapterExportText } from '../src/utils/exportChapter.ts';
import {
  buildIndonesianTranslationPrompt,
  parseAndValidateTranslationResponse,
  selectTranslatableBlocks,
} from '../src/utils/translationContract.ts';
import { runSinglePageBatchTranslation } from '../server/translationClient.ts';
import type { StoredApiConfig } from '../server/apiVault.ts';

function makeBlock(overrides: Partial<OcrBubbleBlock>): OcrBubbleBlock {
  return {
    id: overrides.id ?? 'blk-1',
    panelId: overrides.panelId ?? 'p1',
    bubbleId: overrides.bubbleId ?? 'b1',
    category: overrides.category ?? 'round',
    detectedType: overrides.detectedType ?? 'round_bubble',
    order: overrides.order ?? 1,
    readingOrder: overrides.readingOrder ?? 1,
    ocrText: overrides.ocrText ?? 'Wait!',
    translatedText: overrides.translatedText ?? '',
  };
}

// ---------------------------------------------------------------------------
// 1. SFX OFF completely excludes SFX blocks from translatable items & prompt
// ---------------------------------------------------------------------------
{
  const blocks: OcrBubbleBlock[] = [
    makeBlock({ id: '1', bubbleId: 'b1', category: 'round', readingOrder: 1, ocrText: 'Wait for me!' }),
    makeBlock({ id: '2', bubbleId: 'b2', category: 'sfx', readingOrder: 2, ocrText: 'BAM!' }),
    makeBlock({ id: '3', bubbleId: 'b3', category: 'box', readingOrder: 3, ocrText: 'Two hours later.' }),
  ];

  const offItems = selectTranslatableBlocks(blocks, false);
  assert.deepEqual(
    offItems.map((i) => i.bubbleId),
    ['b1', 'b3'],
    'SFX must be excluded when sfxEnabled is false'
  );

  const onItems = selectTranslatableBlocks(blocks, true);
  assert.deepEqual(
    onItems.map((i) => i.bubbleId),
    ['b1', 'b2', 'b3'],
    'SFX must be included when sfxEnabled is true'
  );

  const prompt = buildIndonesianTranslationPrompt({
    comicType: 'manhwa',
    sourceLanguage: 'en',
    naturalness: 'natural',
    sfxEnabled: false,
    items: offItems,
  });
  assert.equal(prompt.includes('BAM!'), false, 'Excluded SFX text must never enter prompt');
  assert.ok(prompt.includes('Wait for me!'));
  assert.ok(prompt.includes('Two hours later.'));
}

// ---------------------------------------------------------------------------
// 2. Strict 1-to-1 bubbleId validation & rejection of missing/merged bubbles
// ---------------------------------------------------------------------------
{
  const expected = [
    { bubbleId: 'b1', readingOrder: 1, category: 'round' as const, panelId: 'p1', ocrText: '잠깐만!' },
    { bubbleId: 'b2', readingOrder: 2, category: 'round' as const, panelId: 'p1', ocrText: '어디 가?' },
  ];

  const okParsed = parseAndValidateTranslationResponse(
    {
      translations: [
        { bubbleId: 'b2', translatedText: 'Mau ke mana?' },
        { bubbleId: 'b1', translatedText: 'Tunggu sebentar!' },
      ],
    },
    expected
  );
  assert.equal(okParsed.ok, true);
  if (okParsed.ok) {
    assert.equal(okParsed.translations.get('b1'), 'Tunggu sebentar!');
    assert.equal(okParsed.translations.get('b2'), 'Mau ke mana?');
  }

  const mergedParsed = parseAndValidateTranslationResponse(
    {
      translations: [{ bubbleId: 'b1', translatedText: 'Tunggu sebentar! Mau ke mana?' }],
    },
    expected
  );
  assert.equal(mergedParsed.ok, false, 'Merged 2->1 output must be rejected');
}

// ---------------------------------------------------------------------------
// 3. Batch translation sends 1 API call per page, honors SFX OFF, redacts secret
// ---------------------------------------------------------------------------
async function runMockedClientTests() {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;

  const baseConfig: StoredApiConfig = {
    provider: 'sumopod',
    apiKey: 'sk-secret-test-key-9999',
    model: 'gpt-4o-mini',
    customEndpoint: '',
    customFormat: 'openai_compatible',
    maskedKey: 'sk-s...9999',
    lastTestedAt: '',
    updatedAt: new Date().toISOString(),
  };

  try {
    globalThis.fetch = (async (_url, init) => {
      fetchCalls += 1;
      const parsedBody = JSON.parse(String(init?.body ?? '{}')) as {
        messages?: Array<{ content?: string }>;
      };
      const userPrompt = parsedBody.messages?.[0]?.content ?? '';
      assert.equal(userPrompt.includes('WHOOSH'), false, 'SFX OFF must not reach fetch');

      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  translations: [
                    { bubbleId: 'b1', translatedText: 'Jangan pergi!' },
                    { bubbleId: 'b3', translatedText: 'Aku tidak bisa membiarkanmu sendirian.' },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const result = await runSinglePageBatchTranslation({
      config: baseConfig,
      comicType: 'manhwa',
      sourceLanguage: 'en',
      naturalness: 'natural',
      sfxEnabled: false,
      items: [
        { bubbleId: 'b1', readingOrder: 1, category: 'round', panelId: 'p1', ocrText: "Don't go!" },
        { bubbleId: 'b2', readingOrder: 2, category: 'sfx', panelId: 'p1', ocrText: 'WHOOSH' },
        { bubbleId: 'b3', readingOrder: 3, category: 'round', panelId: 'p1', ocrText: "I can't leave you alone." },
      ],
    });

    assert.equal(fetchCalls, 1, 'Entire page must translate in ONE batch API request');
    assert.equal(result.ok, true);
    assert.equal(result.translations?.b1, 'Jangan pergi!');
    assert.equal(result.translations?.b3, 'Aku tidak bisa membiarkanmu sendirian.');
    assert.equal(result.translations?.b2, undefined);

    // 401 & secret redaction check
    globalThis.fetch = (async () =>
      new Response(
        'Unauthorized for key sk-secret-test-key-9999',
        { status: 500 }
      )) as typeof fetch;

    const errResult = await runSinglePageBatchTranslation({
      config: baseConfig,
      comicType: 'manga',
      sourceLanguage: 'ko',
      naturalness: 'formal_ringan',
      sfxEnabled: true,
      items: [
        { bubbleId: 'b1', readingOrder: 1, category: 'round', panelId: 'p1', ocrText: '무슨 일이야?' },
      ],
    });

    assert.equal(errResult.ok, false);
    assert.equal(
      errResult.errorMessage?.includes('sk-secret-test-key-9999'),
      false,
      'API key must never appear in error messages'
    );

    // Rate limit 429 check
    globalThis.fetch = (async () => new Response('Rate limited', { status: 429 })) as typeof fetch;
    const rateRes = await runSinglePageBatchTranslation({
      config: baseConfig,
      comicType: 'manhwa',
      sourceLanguage: 'auto',
      naturalness: 'natural',
      sfxEnabled: true,
      items: [
        { bubbleId: 'b1', readingOrder: 1, category: 'round', panelId: 'p1', ocrText: 'Hello' },
      ],
    });
    assert.equal(rateRes.ok, false);
    assert.ok(rateRes.errorMessage?.includes('429'));
  } finally {
    globalThis.fetch = originalFetch;
  }
}

await runMockedClientTests();

// ---------------------------------------------------------------------------
// 4. Glossary prompt injection & Chapter export formatting
// ---------------------------------------------------------------------------
{
  const promptWithGlossary = buildIndonesianTranslationPrompt({
    comicType: 'manhwa',
    sourceLanguage: 'ko',
    naturalness: 'natural',
    sfxEnabled: true,
    glossary: [
      { id: 'g1', sourceTerm: '형', targetTerm: 'Kak' },
      { id: 'g2', sourceTerm: '   ', targetTerm: 'Kosong' },
    ],
    items: [
      { bubbleId: 'b1', readingOrder: 1, category: 'round', panelId: 'p1', ocrText: '형, 잠깐만!' },
    ],
  });
  assert.ok(promptWithGlossary.includes('"형" -> "Kak"'));
  assert.equal(promptWithGlossary.includes('Kosong'), false);

  const queue: QueueImageItem[] = [
    {
      id: 'img1',
      fileName: 'ch01_p01.png',
      fileSize: 1000,
      mimeType: 'image/png',
      lastModified: 1,
      fingerprint: 'fp1',
      order: 1,
      thumbnailUrl: '',
      comicType: 'manhwa',
      status: 'done',
      blocks: [
        makeBlock({ id: 'b1', bubbleId: 'b1', category: 'round', ocrText: 'Hello', translatedText: 'Halo' }),
        makeBlock({ id: 'b2', bubbleId: 'b2', category: 'sfx', ocrText: 'BAM', translatedText: 'DUAR' }),
      ],
    },
    {
      id: 'img2',
      fileName: 'ch01_p02.png',
      fileSize: 1000,
      mimeType: 'image/png',
      lastModified: 2,
      fingerprint: 'fp2',
      order: 2,
      thumbnailUrl: '',
      comicType: 'manhwa',
      status: 'done',
      blocks: [
        makeBlock({ id: 'b3', bubbleId: 'b3', category: 'box', ocrText: 'Later', translatedText: 'Kemudian' }),
      ],
    },
  ];

  const exportSfxOff = buildChapterExportText({
    queue,
    mode: 'translation',
    settings: {
      sfxEnabled: false,
      legendVisibility: { round: true, box: true, sfx: true, outside: true },
      legendSymbols: { round: '()', box: '[]', sfx: '//', outside: '"' },
    },
  });

  assert.equal(exportSfxOff.pageCount, 2);
  assert.equal(exportSfxOff.blockCount, 2);
  assert.ok(exportSfxOff.text.includes('=== Halaman 01 · ch01_p01.png ==='));
  assert.ok(exportSfxOff.text.includes('() : Halo'));
  assert.ok(exportSfxOff.text.includes('[] : Kemudian'));
  assert.equal(exportSfxOff.text.includes('DUAR'), false, 'SFX OFF must exclude SFX from chapter export');
}

console.log('Stage 4 + Workspace & Glossary checks passed!');
