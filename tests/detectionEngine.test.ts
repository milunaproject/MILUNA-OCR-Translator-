import assert from 'node:assert/strict';
import type { DetectedPanel, RawDetectedTextRegion } from '../src/types/detection.ts';
import {
  applySfxFilterToBlocks,
  buildOrderedPageLayout,
} from '../src/utils/readingOrderEngine.ts';
import {
  buildVisionDetectionPrompt,
  parseVisionDetectionPayload,
} from '../src/utils/visionDetectionContract.ts';

// ---------------------------------------------------------------------------
// Skenario 1: Manhwa dengan panel vertikal + balon atas ke bawah
// ---------------------------------------------------------------------------
{
  const panels: DetectedPanel[] = [
    {
      panelId: 'p2',
      readingOrder: 0,
      shape: 'regular',
      bbox: { x: 50, y: 520, width: 900, height: 420 },
    },
    {
      panelId: 'p1',
      readingOrder: 0,
      shape: 'regular',
      bbox: { x: 50, y: 30, width: 900, height: 420 },
    },
  ];

  const regions: RawDetectedTextRegion[] = [
    {
      bubbleId: 'b2',
      detectedType: 'round_bubble',
      bbox: { x: 150, y: 600, width: 250, height: 120 },
      textLines: ['Aku di sini.'],
    },
    {
      bubbleId: 'b1',
      detectedType: 'round_bubble',
      bbox: { x: 550, y: 100, width: 250, height: 120 },
      textLines: ['Di mana kamu?'],
    },
  ];

  const layout = buildOrderedPageLayout({
    comicType: 'manhwa',
    sfxEnabled: true,
    panels,
    regions,
  });

  assert.deepEqual(
    layout.panels.map((p) => p.panelId),
    ['p1', 'p2']
  );
  assert.deepEqual(
    layout.blocks.map((b) => b.bubbleId),
    ['b1', 'b2']
  );
  assert.equal(layout.blocks[0].confidence, undefined, 'Tidak boleh ada confidence palsu');
}

// ---------------------------------------------------------------------------
// Skenario 2: Manga dengan panel reguler (2 baris, kanan ke kiri & atas ke bawah)
// ---------------------------------------------------------------------------
{
  const panels: DetectedPanel[] = [
    { panelId: 'TL', readingOrder: 0, shape: 'regular', bbox: { x: 40, y: 40, width: 440, height: 420 } },
    { panelId: 'TR', readingOrder: 0, shape: 'regular', bbox: { x: 520, y: 40, width: 440, height: 420 } },
    { panelId: 'BL', readingOrder: 0, shape: 'regular', bbox: { x: 40, y: 500, width: 440, height: 440 } },
    { panelId: 'BR', readingOrder: 0, shape: 'regular', bbox: { x: 520, y: 500, width: 440, height: 440 } },
  ];

  const regions: RawDetectedTextRegion[] = [
    { bubbleId: 'b_bl', panelId: 'BL', detectedType: 'round_bubble', bbox: { x: 120, y: 600, width: 150, height: 100 }, ocrText: 'Empat' },
    { bubbleId: 'b_tl', panelId: 'TL', detectedType: 'round_bubble', bbox: { x: 120, y: 120, width: 150, height: 100 }, ocrText: 'Dua' },
    { bubbleId: 'b_br', panelId: 'BR', detectedType: 'round_bubble', bbox: { x: 640, y: 600, width: 150, height: 100 }, ocrText: 'Tiga' },
    { bubbleId: 'b_tr', panelId: 'TR', detectedType: 'round_bubble', bbox: { x: 640, y: 120, width: 150, height: 100 }, ocrText: 'Satu' },
  ];

  const layout = buildOrderedPageLayout({
    comicType: 'manga',
    sfxEnabled: true,
    panels,
    regions,
  });

  assert.deepEqual(
    layout.panels.map((p) => p.panelId),
    ['TR', 'TL', 'BR', 'BL']
  );
  assert.deepEqual(
    layout.blocks.map((b) => b.ocrText),
    ['Satu', 'Dua', 'Tiga', 'Empat']
  );
}

// ---------------------------------------------------------------------------
// Skenario 3: Manga dengan panel tidak beraturan (kolom kanan tinggi + 2 panel kiri bertumpuk + panel miring/bertumpuk)
// ---------------------------------------------------------------------------
{
  const panels: DetectedPanel[] = [
    // Panel kiri atas mulai sedikit lebih tinggi dari kanan, tetapi berada di kolom kiri
    { panelId: 'L_top', readingOrder: 0, shape: 'irregular', bbox: { x: 30, y: 30, width: 450, height: 280 } },
    { panelId: 'L_bot', readingOrder: 0, shape: 'irregular', bbox: { x: 30, y: 330, width: 450, height: 290 } },
    // Panel kanan vertikal tinggi membentang sejajar L_top dan L_bot
    {
      panelId: 'R_tall',
      readingOrder: 0,
      shape: 'irregular',
      bbox: { x: 520, y: 40, width: 450, height: 580 },
      polygon: [
        { x: 540, y: 40 },
        { x: 970, y: 40 },
        { x: 970, y: 620 },
        { x: 520, y: 620 },
      ],
    },
    // Panel bawah penuh + panel sisipan bertumpuk di dalamnya
    { panelId: 'B_wide', readingOrder: 0, shape: 'regular', bbox: { x: 30, y: 650, width: 940, height: 310 }, zIndex: 0 },
    { panelId: 'B_inset', readingOrder: 0, shape: 'overlapping', bbox: { x: 80, y: 720, width: 220, height: 180 }, parentPanelId: 'B_wide', zIndex: 2 },
  ];

  const regions: RawDetectedTextRegion[] = [
    { bubbleId: 'b_lt', detectedType: 'round_bubble', bbox: { x: 150, y: 120, width: 140, height: 90 }, ocrText: '2' },
    { bubbleId: 'b_lb', detectedType: 'round_bubble', bbox: { x: 150, y: 420, width: 140, height: 90 }, ocrText: '3' },
    { bubbleId: 'b_rt', detectedType: 'round_bubble', bbox: { x: 680, y: 200, width: 150, height: 110 }, ocrText: '1' },
    { bubbleId: 'b_bw', detectedType: 'box_bubble', bbox: { x: 700, y: 700, width: 200, height: 90 }, ocrText: '4' },
    { bubbleId: 'b_bi', detectedType: 'thought_bubble', bbox: { x: 120, y: 760, width: 130, height: 90 }, ocrText: '5' },
  ];

  const layout = buildOrderedPageLayout({
    comicType: 'manga',
    sfxEnabled: true,
    panels,
    regions,
  });

  // Panel kanan tinggi HARUS dibaca sebelum kolom kiri (bukan dibalik global berdasar X!)
  assert.deepEqual(
    layout.panels.map((p) => p.panelId),
    ['R_tall', 'L_top', 'L_bot', 'B_wide', 'B_inset']
  );
  assert.deepEqual(
    layout.blocks.map((b) => b.ocrText),
    ['1', '2', '3', '4', '5']
  );
  assert.equal(layout.blocks[3].category, 'box');
  assert.equal(layout.blocks[4].category, 'round');
}

// ---------------------------------------------------------------------------
// Skenario 4: Satu balon berisi banyak baris & beberapa kalimat tetap 1 blok; 2 balon berbeda tetap terpisah
// ---------------------------------------------------------------------------
{
  const panels: DetectedPanel[] = [
    { panelId: 'p1', readingOrder: 0, shape: 'regular', bbox: { x: 0, y: 0, width: 1000, height: 1000 } },
  ];

  const regions: RawDetectedTextRegion[] = [
    {
      bubbleId: 'bubble_A',
      panelId: 'p1',
      detectedType: 'round_bubble',
      bbox: { x: 600, y: 80, width: 240, height: 180 },
      textLines: ['Baris pertama dialog.', 'Baris kedua masih', 'dalam balon yang sama!'],
    },
    {
      bubbleId: 'bubble_B',
      panelId: 'p1',
      detectedType: 'round_bubble',
      bbox: { x: 180, y: 120, width: 220, height: 140 },
      textLines: ['Balon berbeda.', 'Harus tetap terpisah.'],
    },
  ];

  const layout = buildOrderedPageLayout({
    comicType: 'manga',
    sfxEnabled: true,
    panels,
    regions,
  });

  assert.equal(layout.blocks.length, 2);
  assert.equal(
    layout.blocks[0].ocrText,
    'Baris pertama dialog. Baris kedua masih dalam balon yang sama!'
  );
  assert.equal(layout.blocks[1].ocrText, 'Balon berbeda. Harus tetap terpisah.');
}

// ---------------------------------------------------------------------------
// Skenario 5: Satu panel dengan beberapa balon (Manga vs Manhwa)
// ---------------------------------------------------------------------------
{
  const singlePanel: DetectedPanel[] = [
    { panelId: 'p1', readingOrder: 0, shape: 'regular', bbox: { x: 20, y: 20, width: 960, height: 960 } },
  ];

  const panelBubbles: RawDetectedTextRegion[] = [
    { bubbleId: 'top_left', panelId: 'p1', detectedType: 'round_bubble', bbox: { x: 100, y: 80, width: 240, height: 140 }, ocrText: 'Kiri Atas' },
    { bubbleId: 'top_right', panelId: 'p1', detectedType: 'round_bubble', bbox: { x: 640, y: 90, width: 240, height: 140 }, ocrText: 'Kanan Atas' },
    { bubbleId: 'bottom_center', panelId: 'p1', detectedType: 'box_bubble', bbox: { x: 350, y: 520, width: 300, height: 140 }, ocrText: 'Bawah' },
  ];

  const mangaOrder = buildOrderedPageLayout({
    comicType: 'manga',
    sfxEnabled: true,
    panels: singlePanel,
    regions: panelBubbles,
  });
  assert.deepEqual(
    mangaOrder.blocks.map((b) => b.bubbleId),
    ['top_right', 'top_left', 'bottom_center']
  );

  const manhwaOrder = buildOrderedPageLayout({
    comicType: 'manhwa',
    sfxEnabled: true,
    panels: singlePanel,
    regions: panelBubbles,
  });
  assert.deepEqual(
    manhwaOrder.blocks.map((b) => b.bubbleId),
    ['top_left', 'top_right', 'bottom_center']
  );
}

// ---------------------------------------------------------------------------
// Skenario 6: Teks narasi di luar balon (antarpanel & dialog tanpa balon)
// ---------------------------------------------------------------------------
{
  const panels: DetectedPanel[] = [
    { panelId: 'p1', readingOrder: 0, shape: 'regular', bbox: { x: 50, y: 40, width: 900, height: 320 } },
    { panelId: 'p2', readingOrder: 0, shape: 'regular', bbox: { x: 50, y: 520, width: 900, height: 360 } },
  ];

  const regions: RawDetectedTextRegion[] = [
    { bubbleId: 'b1', panelId: 'p1', detectedType: 'round_bubble', bbox: { x: 200, y: 120, width: 200, height: 100 }, ocrText: 'Dialog Panel 1' },
    { bubbleId: 'narasi_antar', panelId: null, detectedType: 'narration_outside', bbox: { x: 180, y: 400, width: 640, height: 80 }, ocrText: 'Keesokan harinya...' },
    { bubbleId: 'tanpa_balon', panelId: 'p2', detectedType: 'borderless_dialogue', bbox: { x: 220, y: 640, width: 260, height: 90 }, ocrText: 'Bisikan tanpa balon' },
  ];

  const layout = buildOrderedPageLayout({
    comicType: 'manhwa',
    sfxEnabled: true,
    panels,
    regions,
  });

  assert.deepEqual(
    layout.blocks.map((b) => b.bubbleId),
    ['b1', 'narasi_antar', 'tanpa_balon']
  );
  assert.equal(layout.blocks[1].category, 'outside');
  assert.equal(layout.blocks[2].category, 'outside');
}

// ---------------------------------------------------------------------------
// Skenario 7: SFX ON dan SFX OFF + Vision Prompt Contract
// ---------------------------------------------------------------------------
{
  const sampleJson = {
    panels: [
      { panelId: 'p1', shape: 'regular', bbox: { x: 50, y: 50, width: 900, height: 800 } },
    ],
    regions: [
      { bubbleId: 'dlg1', panelId: 'p1', detectedType: 'round_bubble', bbox: { x: 550, y: 120, width: 220, height: 120 }, textLines: ['Awas!'] },
      { bubbleId: 'sfx1', panelId: 'p1', detectedType: 'sfx', bbox: { x: 150, y: 200, width: 200, height: 120 }, ocrText: 'BAM!' },
    ],
  };

  const withSfx = parseVisionDetectionPayload(sampleJson, {
    comicType: 'manga',
    sourceLanguage: 'auto',
    sfxEnabled: true,
  });
  assert.equal(withSfx.blocks.length, 2);
  assert.equal(withSfx.blocks[1].detectedType, 'sfx');
  assert.equal(withSfx.blocks[1].category, 'sfx');

  const withoutSfx = parseVisionDetectionPayload(sampleJson, {
    comicType: 'manga',
    sourceLanguage: 'auto',
    sfxEnabled: false,
  });
  assert.equal(withoutSfx.blocks.length, 1);
  assert.equal(withoutSfx.blocks[0].bubbleId, 'dlg1');

  // Verify post-filter helper preserves readingOrder 1..N
  const filtered = applySfxFilterToBlocks(withSfx.blocks, false);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].readingOrder, 1);

  const promptOff = buildVisionDetectionPrompt({
    comicType: 'manga',
    sourceLanguage: 'ko',
    sfxEnabled: false,
  });
  assert.ok(promptOff.includes('Pengaturan SFX: OFF'));
  assert.ok(promptOff.includes('SATU permintaan'));

  const promptOn = buildVisionDetectionPrompt({
    comicType: 'manhwa',
    sourceLanguage: 'en',
    sfxEnabled: true,
  });
  assert.ok(promptOn.includes('Pengaturan SFX: ON'));
}

console.log('ALL_7_DETECTION_AND_READING_ORDER_SCENARIOS_PASSED');
