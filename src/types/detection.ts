import type { BubbleCategory, ComicType } from './miluna.ts';

/**
 * Normalized coordinate space (0..1000 relative to image width/height)
 * so panel and bubble geometry stays resolution-independent.
 */
export interface NormalizedBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NormalizedPoint {
  x: number;
  y: number;
}

export type PanelShapeType = 'regular' | 'irregular' | 'overlapping' | 'borderless';

export interface DetectedPanel {
  panelId: string;
  readingOrder: number;
  shape: PanelShapeType;
  bbox: NormalizedBoundingBox;
  /** Optional polygon vertices for slanted or irregular panel boundaries. */
  polygon?: NormalizedPoint[];
  /** Optional parent panel ID when an inset panel overlaps a background panel. */
  parentPanelId?: string | null;
  zIndex?: number;
}

export type DetectedTextCategory =
  | 'round_bubble'
  | 'box_bubble'
  | 'thought_bubble'
  | 'borderless_dialogue'
  | 'narration_outside'
  | 'sfx';

export interface RawDetectedTextRegion {
  bubbleId: string;
  panelId?: string | null;
  detectedType: DetectedTextCategory;
  bbox?: NormalizedBoundingBox;
  polygon?: NormalizedPoint[];
  /**
   * Raw text lines inside the same speech bubble.
   * Multiple lines/sentences inside one bubble MUST remain a single text block.
   */
  textLines?: string[];
  ocrText?: string;
  /** Only populated when the OCR engine genuinely provides a confidence value. */
  confidence?: number;
  /** Optional model-suggested order before deterministic layout sorting. */
  rawOrder?: number;
}

export interface NormalizedOcrBlock {
  id: string;
  panelId: string | null;
  bubbleId: string;
  order: number;
  readingOrder: number;
  detectedType: DetectedTextCategory;
  category: BubbleCategory;
  bbox?: NormalizedBoundingBox;
  polygon?: NormalizedPoint[];
  ocrText: string;
  translatedText: string;
  /** Present ONLY when genuinely supplied by the OCR engine (never fabricated). */
  confidence?: number;
}

export interface PageDetectionLayout {
  comicType: ComicType;
  sfxEnabled: boolean;
  panels: DetectedPanel[];
  blocks: NormalizedOcrBlock[];
}

export function mapDetectedTypeToLegendCategory(
  detectedType: DetectedTextCategory
): BubbleCategory {
  switch (detectedType) {
    case 'round_bubble':
    case 'thought_bubble':
      return 'round';
    case 'box_bubble':
      return 'box';
    case 'sfx':
      return 'sfx';
    case 'borderless_dialogue':
    case 'narration_outside':
      return 'outside';
  }
}
