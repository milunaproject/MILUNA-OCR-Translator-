import assert from 'node:assert/strict';
import {
  buildChapterSummaryPrompt,
  buildIndonesianTranslationPrompt,
  parseChapterSummaryResponse,
} from '../src/utils/translationContract.ts';
import {
  buildChapterExportText,
  formatBlocksWithLegend,
} from '../src/utils/exportChapter.ts';
import { runChapterContextSummary } from '../server/translationClient.ts';
import type { QueueImageItem } from '../src/types/miluna.ts';

function runTests() {
  // 1. Previous-page context inclusion in translation prompt
  const promptWithPrev = buildIndonesianTranslationPrompt({
    comicType: 'manhwa',
    sourceLanguage: 'ko',
    sfxEnabled: true,
    previousPageContext: [
      {
        category: 'round',
        ocrText: '선배, 잠깐만요!',
        translatedText: 'Kak, tunggu sebentar!',
      },
      {
        category: 'box',
        ocrText: '그날 밤의 기억.',
        translatedText: 'Ingatan malam itu.',
      },
    ],
    items: [
      {
        bubbleId: 'b_1',
        readingOrder: 1,
        category: 'round',
        panelId: 'p1',
        ocrText: '왜 그렇게 급해요?',
        },
    ],
  });

  assert.ok(
    promptWithPrev.includes('KONTEKS HALAMAN SEBELUMNYA'),
    'Prompt must include previous page context heading'
  );
  assert.ok(
    promptWithPrev.includes('Kak, tunggu sebentar!'),
    'Prompt must carry previous page translated dialogue'
  );
  assert.ok(
    promptWithPrev.includes('JANGAN terjemahkan ulang'),
    'Prompt must instruct model not to re-translate previous context'
  );

  // 2. Chapter summary prompt & parser
  const sumPrompt = buildChapterSummaryPrompt({
    projectName: 'Office Romance',
    existingSummary: 'Hana baru pindah divisi.',
    dialogues: ['Selamat pagi, Pak Direktur.', 'Jangan panggil aku begitu saat makan siang.'],
  });
  assert.ok(sumPrompt.includes('Office Romance'));
  assert.ok(sumPrompt.includes('Hana baru pindah divisi.'));

  assert.equal(
    parseChapterSummaryResponse({ summary: '  Hana mulai akrab dengan Taejoon.  ' }),
    'Hana mulai akrab dengan Taejoon.'
  );
  assert.equal(parseChapterSummaryResponse({ wrong: 123 }), null);

  // 3. Clean copy/export formatting toggles (with & without headers/legends)
  const sampleQueue: QueueImageItem[] = [
    {
      id: 'img_1',
      fileName: '01.jpg',
      fileSize: 1000,
      mimeType: 'image/jpeg',
      lastModified: 1,
      fingerprint: 'f1',
      order: 1,
      thumbnailUrl: '',
      comicType: 'manhwa',
      status: 'done',
      blocks: [
        {
          id: 'blk_1',
          panelId: 'p1',
          bubbleId: 'b1',
          category: 'round',
          detectedType: 'round_bubble',
          order: 1,
          readingOrder: 1,
          ocrText: '안녕',
          translatedText: 'Halo!',
        },
        {
          id: 'blk_2',
          panelId: 'p1',
          bubbleId: 'b2',
          category: 'box',
          detectedType: 'box_bubble',
          order: 2,
          readingOrder: 2,
          ocrText: '그날 밤',
          translatedText: 'Malam itu.',
        },
      ],
    },
  ];

  const baseSettings = {
    sfxEnabled: true,
    legendVisibility: { round: true, box: true, sfx: true, outside: true },
    legendSymbols: { round: '()', box: '[]', sfx: '//', outside: '"' },
  };

  assert.equal(
    formatBlocksWithLegend(sampleQueue[0].blocks, baseSettings, 'translation', {
      includeLegendSymbols: false,
    }),
    'Halo!\nMalam itu.'
  );

  const cleanExport = buildChapterExportText({
    queue: sampleQueue,
    settings: baseSettings,
    mode: 'translation',
    includePageHeaders: false,
    includeLegendSymbols: false,
  });
  assert.equal(cleanExport.text, 'Halo!\nMalam itu.');
  assert.equal(cleanExport.pageCount, 1);

  const defaultExport = buildChapterExportText({
    queue: sampleQueue,
    settings: baseSettings,
    mode: 'translation',
  });
  assert.ok(defaultExport.text.includes('=== Halaman 01 · 01.jpg ==='));
  assert.ok(defaultExport.text.includes('() : Halo!'));

  console.log('Sync tests passed.');
}

async function runAsyncTests() {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    summary: 'Hana menyapa Direktur Taejoon dengan formal di kantor.',
                  }),
                },
              ],
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  try {
    const res = await runChapterContextSummary({
      config: {
        provider: 'custom',
        apiKey: 'AIzaTestFakeKey12345',
        model: 'gemini-3.5-flash-lite',
        customEndpoint: 'https://generativelanguage.googleapis.com',
        customFormat: 'gemini',
        maskedKey: 'AIza...2345',
        lastTestedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      projectName: 'Office Romance',
      dialogues: ['Selamat pagi, Pak Direktur.'],
    });
    assert.equal(res.ok, true);
    assert.equal(res.summary, 'Hana menyapa Direktur Taejoon dengan formal di kantor.');
    console.log('Async summary test passed.');
  } finally {
    globalThis.fetch = originalFetch;
  }
}

runTests();
await runAsyncTests();
