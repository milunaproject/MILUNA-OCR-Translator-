import type { AppSettings, LegendSymbols, LegendVisibility } from '../types/miluna';

export const DEFAULT_LEGEND_SYMBOLS: LegendSymbols = {
  round: '()',
  box: '[]',
  sfx: '//',
  outside: '"',
};

export const DEFAULT_LEGEND_VISIBILITY: LegendVisibility = {
  round: true,
  box: true,
  sfx: true,
  outside: true,
};

export const DEFAULT_SETTINGS: AppSettings = {
  comicType: 'manhwa',
  sourceLanguage: 'auto',
  ocrEngine: 'ai_vision',
  translationNaturalness: 'natural',
  legendMode: 'bawaan',
  legendSymbols: { ...DEFAULT_LEGEND_SYMBOLS },
  legendVisibility: { ...DEFAULT_LEGEND_VISIBILITY },
  sfxEnabled: true,
  glossary: [],
  apiProvider: 'sumopod',
  customEndpoint: '',
  customModel: '',
  exportIncludePageHeaders: true,
  exportIncludeLegend: true,
};

export const SETTINGS_STORAGE_KEY = 'miluna_ocr_settings_v1';
