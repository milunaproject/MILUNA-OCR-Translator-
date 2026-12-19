import type {
  DetectedPanel,
  DetectedTextCategory,
  NormalizedBoundingBox,
  NormalizedPoint,
  PageDetectionLayout,
  PanelShapeType,
  RawDetectedTextRegion,
} from '../types/detection.ts';
import type { ComicType, SourceLanguage } from '../types/miluna.ts';
import { buildOrderedPageLayout } from './readingOrderEngine.ts';

export interface VisionDetectionPromptConfig {
  comicType: ComicType;
  sourceLanguage: SourceLanguage;
  sfxEnabled: boolean;
}

const VALID_TEXT_CATEGORIES = new Set<DetectedTextCategory>([
  'round_bubble',
  'box_bubble',
  'thought_bubble',
  'borderless_dialogue',
  'narration_outside',
  'sfx',
]);

const VALID_PANEL_SHAPES = new Set<PanelShapeType>([
  'regular',
  'irregular',
  'overlapping',
  'borderless',
]);

/**
 * Builds the single-request AI Vision detection & OCR instruction prompt
 * for Stage 4 integration (zero API calls executed in Stage 3B).
 */
export function buildVisionDetectionPrompt(config: VisionDetectionPromptConfig): string {
  const languageDesc =
    config.sourceLanguage === 'ko'
      ? 'Korea (Hangul)'
      : config.sourceLanguage === 'en'
        ? 'Inggris'
        : 'Korea (Hangul) dan/atau Inggris';

  const readingRule =
    config.comicType === 'manga'
      ? [
          'Mode komik: MANGA JEPANG.',
          '- Deteksi seluruh panel termasuk panel reguler, miring/tidak beraturan, maupun bertumpuk.',
          '- Urutan baca antarpanel: KANAN ke KIRI, lalu ATAS ke BAWAH sesuai struktur tata letak panel.',
          '- Jika ada panel vertikal tinggi di kanan dan beberapa panel bertumpuk di kiri, baca panel kanan terlebih dahulu.',
          '- Di dalam setiap panel, urutkan balon percakapan dari KANAN ke KIRI dan ATAS ke BAWAH.',
        ].join('\n')
      : [
          'Mode komik: MANHWA / WEBTOON.',
          '- Deteksi seluruh panel termasuk panel vertikal panjang maupun panel bertumpuk.',
          '- Urutan baca antarpanel dan antarteks: ATAS ke BAWAH mengikuti alur visual vertikal.',
          '- Teks narasi di luar balon di antara panel tetap ditempatkan sesuai posisi vertikalnya.',
        ].join('\n');

  const sfxRule = config.sfxEnabled
    ? 'Pengaturan SFX: ON. Deteksi efek suara (SFX) dengan detectedType="sfx" sebagai blok terpisah.'
    : 'Pengaturan SFX: OFF. ABAIKAN seluruh efek suara (SFX). Jangan membaca, mengekstrak, atau memasukkan SFX ke output JSON.';

  return [
    'Analisis gambar halaman komik ini dalam SATU permintaan (jangan memecah gambar).',
    `Bahasa teks sumber: ${languageDesc}.`,
    readingRule,
    sfxRule,
    '',
    'ATURAN KEUTUHAN BALON PERCAKAPAN (WAJIB):',
    '1. Satu balon percakapan = SATU objek blok teks (bubbleId unik).',
    '2. Jangan memecah satu balon menjadi beberapa blok hanya karena teksnya terdiri dari beberapa baris atau beberapa kalimat.',
    '3. Jangan menggabungkan dua balon berbeda menjadi satu blok.',
    '4. Klasifikasikan detectedType secara akurat: "round_bubble", "box_bubble", "thought_bubble", "borderless_dialogue", "narration_outside"' +
      (config.sfxEnabled ? ', atau "sfx".' : '.'),
    '5. Gunakan koordinat ternormalisasi 0..1000 untuk bbox { x, y, width, height } dan opsional polygon [{ x, y }] untuk panel tidak beraturan.',
    '6. Sertakan field "confidence" HANYA jika tersedia secara nyata; jangan mengarang angka confidence.',
    '',
    'Keluarkan HANYA JSON valid dengan struktur:',
    '{',
    '  "panels": [{ "panelId": "p1", "shape": "regular|irregular|overlapping|borderless", "bbox": {"x":0,"y":0,"width":0,"height":0}, "polygon": [{"x":0,"y":0}], "parentPanelId": null, "zIndex": 0 }],',
    '  "regions": [{ "bubbleId": "b1", "panelId": "p1", "detectedType": "round_bubble", "bbox": {"x":0,"y":0,"width":0,"height":0}, "textLines": ["baris 1", "baris 2"] }]',
    '}',
  ].join('\n');
}

function parseBoundingBox(raw: unknown): NormalizedBoundingBox | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const x = Number(obj.x);
  const y = Number(obj.y);
  const width = Number(obj.width);
  const height = Number(obj.height);
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  ) {
    return undefined;
  }
  return { x, y, width, height };
}

function parsePolygon(raw: unknown): NormalizedPoint[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const pts: NormalizedPoint[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const x = Number(p.x);
    const y = Number(p.y);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      pts.push({ x, y });
    }
  }
  return pts.length >= 3 ? pts : undefined;
}

/**
 * Parses raw AI Vision JSON output into a verified, reading-order-sorted PageDetectionLayout.
 */
export function parseVisionDetectionPayload(
  rawJson: unknown,
  config: VisionDetectionPromptConfig
): PageDetectionLayout {
  const obj = (rawJson && typeof rawJson === 'object' ? rawJson : {}) as Record<
    string,
    unknown
  >;

  const rawPanels = Array.isArray(obj.panels) ? obj.panels : [];
  const rawRegions = Array.isArray(obj.regions) ? obj.regions : [];

  const panels: DetectedPanel[] = rawPanels
    .map((entry, idx): DetectedPanel | null => {
      if (!entry || typeof entry !== 'object') return null;
      const p = entry as Record<string, unknown>;
      const bbox = parseBoundingBox(p.bbox);
      const polygon = parsePolygon(p.polygon);
      if (!bbox && !polygon) return null;

      const panelId =
        typeof p.panelId === 'string' && p.panelId.trim()
          ? p.panelId.trim()
          : `panel_${idx + 1}`;
      const shape: PanelShapeType =
        typeof p.shape === 'string' && VALID_PANEL_SHAPES.has(p.shape as PanelShapeType)
          ? (p.shape as PanelShapeType)
          : polygon
            ? 'irregular'
            : 'regular';

      const derivedBbox =
        bbox ??
        (() => {
          const xs = polygon!.map((pt) => pt.x);
          const ys = polygon!.map((pt) => pt.y);
          const minX = Math.min(...xs);
          const minY = Math.min(...ys);
          return {
            x: minX,
            y: minY,
            width: Math.max(1, Math.max(...xs) - minX),
            height: Math.max(1, Math.max(...ys) - minY),
          };
        })();

      return {
        panelId,
        readingOrder: idx + 1,
        shape,
        bbox: derivedBbox,
        polygon,
        parentPanelId: typeof p.parentPanelId === 'string' ? p.parentPanelId : null,
        zIndex: typeof p.zIndex === 'number' && Number.isFinite(p.zIndex) ? p.zIndex : 0,
      };
    })
    .filter((p): p is DetectedPanel => p !== null);

  const regions: RawDetectedTextRegion[] = rawRegions
    .map((entry, idx): RawDetectedTextRegion | null => {
      if (!entry || typeof entry !== 'object') return null;
      const r = entry as Record<string, unknown>;
      const bubbleId =
        typeof r.bubbleId === 'string' && r.bubbleId.trim()
          ? r.bubbleId.trim()
          : `bubble_${idx + 1}`;
      const detectedType: DetectedTextCategory =
        typeof r.detectedType === 'string' &&
        VALID_TEXT_CATEGORIES.has(r.detectedType as DetectedTextCategory)
          ? (r.detectedType as DetectedTextCategory)
          : 'round_bubble';

      const textLines = Array.isArray(r.textLines)
        ? r.textLines.filter((line): line is string => typeof line === 'string')
        : undefined;
      const ocrText = typeof r.ocrText === 'string' ? r.ocrText : undefined;

      const confidence =
        typeof r.confidence === 'number' && Number.isFinite(r.confidence)
          ? r.confidence
          : undefined;

      return {
        bubbleId,
        panelId: typeof r.panelId === 'string' ? r.panelId : null,
        detectedType,
        bbox: parseBoundingBox(r.bbox),
        polygon: parsePolygon(r.polygon),
        textLines,
        ocrText,
        ...(confidence !== undefined ? { confidence } : {}),
      };
    })
    .filter((r): r is RawDetectedTextRegion => r !== null);

  return buildOrderedPageLayout({
    comicType: config.comicType,
    sfxEnabled: config.sfxEnabled,
    panels,
    regions,
  });
}
