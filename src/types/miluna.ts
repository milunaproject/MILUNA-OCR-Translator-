import type {
  DetectedTextCategory,
  NormalizedBoundingBox,
  NormalizedPoint,
} from './detection.ts';

export type NavTab = 'beranda' | 'workspace' | 'gaya_terjemahan' | 'pengaturan';

export type ComicType = 'manhwa' | 'manga';

export type SourceLanguage = 'auto' | 'ko' | 'en';

export type BubbleCategory = 'round' | 'box' | 'sfx' | 'outside';

export type LegendMode = 'bawaan' | 'custom';

export interface LegendSymbols {
  round: string;
  box: string;
  sfx: string;
  outside: string;
}

export interface LegendVisibility {
  round: boolean;
  box: boolean;
  sfx: boolean;
  outside: boolean;
}

export type ApiProvider = 'sumopod' | 'custom';

export type CustomApiFormat = 'openai_compatible' | 'gemini' | 'anthropic';

export type ApiConnectionStatus =
  | 'unconfigured'
  | 'testing'
  | 'connected'
  | 'failed'
  | 'saved';

export interface VisionModelOption {
  id: string;
  label: string;
  visionSupported: boolean;
}

export interface PublicApiConfigSummary {
  configured: boolean;
  provider: ApiProvider;
  model: string;
  customEndpoint: string;
  customFormat: CustomApiFormat;
  maskedKey: string;
  lastTestedAt: string | null;
  updatedAt: string | null;
  storageNotice: string;
}

export interface ProviderTestResult {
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

export type OcrEngineMode = 'ai_vision' | 'offline_tesseract';

export type QueueItemStatus = 'queued' | 'processing' | 'done' | 'error';

export type ProcessPhase = 'idle' | 'ready' | 'processing' | 'completed' | 'error';

export interface OcrBubbleBlock {
  id: string;
  panelId: string | null;
  bubbleId: string;
  category: BubbleCategory;
  detectedType: DetectedTextCategory;
  order: number;
  readingOrder: number;
  bbox?: NormalizedBoundingBox;
  polygon?: NormalizedPoint[];
  ocrText: string;
  translatedText: string;
  /** Strictly optional: only populated when the OCR engine genuinely provides confidence. */
  confidence?: number;
}

export interface QueueImageItem {
  id: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  lastModified: number;
  fingerprint: string;
  order: number;
  width?: number;
  height?: number;
  thumbnailUrl: string;
  comicType: ComicType;
  status: QueueItemStatus;
  errorMessage?: string;
  blocks: OcrBubbleBlock[];
  editorDraft?: string;
}

export interface UploadBatchSummary {
  addedCount: number;
  duplicateFiles: string[];
  invalidFiles: Array<{ name: string; reason: string }>;
}

export interface GlossaryEntry {
  id: string;
  sourceTerm: string;
  targetTerm: string;
}

export interface AppSettings {
  comicType: ComicType;
  sourceLanguage: SourceLanguage;
  ocrEngine: OcrEngineMode;
  translationNaturalness: 'natural' | 'formal_ringan';
  legendMode: LegendMode;
  legendSymbols: LegendSymbols;
  legendVisibility: LegendVisibility;
  sfxEnabled: boolean;
  glossary: GlossaryEntry[];
  apiProvider: ApiProvider;
  customEndpoint: string;
  customModel: string;
  exportIncludePageHeaders?: boolean;
  exportIncludeLegend?: boolean;
}
