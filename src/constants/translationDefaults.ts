import type {
  GenreId,
  GlossaryProject,
  KoreanHonorificMapping,
  KoreanHonorificMode,
  LanguageNuanceId,
  ProjectTranslationConfig,
  PronounStyleId,
  TranslationStyleId,
  TranslationWorkspaceStore,
} from '../types/translation.ts';
import type { SourceLanguage } from '../types/miluna.ts';

export const GLOBAL_PROJECT_ID = 'khusus_semua';
export const DEFAULT_USER_PROJECT_ID = 'project_utama';
export const TRANSLATION_STORE_STORAGE_KEY = 'miluna_translation_projects_v2';
export const SETTINGS_BACKUP_STORAGE_KEY = 'miluna_ocr_settings_v1_backup';

export const SOURCE_LANGUAGE_OPTIONS: Array<{
  id: SourceLanguage;
  label: string;
  description: string;
}> = [
  {
    id: 'auto',
    label: 'Otomatis (Korea & Inggris)',
    description: 'Mendeteksi bahasa Korea maupun Inggris pada balon dialog secara otomatis.',
  },
  {
    id: 'ko',
    label: 'Korea',
    description: 'Memprioritaskan pembacaan dan nuansa kalimat berbahasa Korea (Hangul).',
  },
  {
    id: 'en',
    label: 'Inggris',
    description: 'Memprioritaskan dialog berbahasa Inggris untuk webtoon atau komik terjemahan.',
  },
];

export const TRANSLATION_STYLE_OPTIONS: Array<{
  id: TranslationStyleId;
  label: string;
  description: string;
}> = [
  {
    id: 'natural',
    label: 'Natural sesuai konteks cerita',
    description:
      'Mengalir wajar seperti percakapan manusia dalam Bahasa Indonesia, tidak kaku, dan tidak berlebihan memakai bahasa gaul.',
  },
  {
    id: 'lembut_romantis',
    label: 'Lembut & Romantis',
    description:
      'Pilihan kata lebih halus, hangat, emosional, dan peka terhadap momen kedekatan perasaan.',
  },
  {
    id: 'dewasa_serius',
    label: 'Dewasa & Serius',
    description:
      'Nada dialog tenang, matang, rapi, dan tegas untuk adegan konflik, politik, atau drama berat.',
  },
  {
    id: 'santai_akrab',
    label: 'Santai & Akrab',
    description:
      'Dialog ringan dan luwes seperti obrolan sehari-hari antarteman dekat tanpa terasa dibuat-buat.',
  },
  {
    id: 'intim_intens',
    label: 'Intim & Intens',
    description:
      'Ekspresif, personal, dan menjaga ketegangan emosional maupun keintiman adegan secara tepat.',
  },
  {
    id: 'custom',
    label: 'Custom',
    description:
      'Menyesuaikan gaya penerjemahan berdasarkan instruksi gaya khusus yang Anda tulis sendiri.',
  },
];

export const PRONOUN_STYLE_OPTIONS: Array<{
  id: PronounStyleId;
  label: string;
  description: string;
}> = [
  {
    id: 'aku_kamu',
    label: 'Aku–Kamu',
    description: 'Hangat dan serbaguna untuk hubungan akrab, romantis, maupun percakapan pribadi.',
  },
  {
    id: 'aku_kau',
    label: 'Aku–Kau',
    description: 'Tegas, dramatis, atau sedikit berjarak untuk ketegangan, fantasi, maupun sejarah.',
  },
  {
    id: 'saya_kamu',
    label: 'Saya–Kamu',
    description: 'Sopan namun tetap dekat, cocok untuk relasi kerja, senior-junior, atau baru kenal.',
  },
  {
    id: 'custom',
    label: 'Custom',
    description: 'Tentukan pasangan kata ganti khusus sesuai karakter dan dinamika cerita.',
  },
];

export const KOREAN_HONORIFIC_OPTIONS: Array<{
  id: KoreanHonorificMode;
  label: string;
  description: string;
}> = [
  {
    id: 'pertahankan',
    label: 'Pertahankan panggilan Korea',
    description:
      'Panggilan seperti Oppa, Hyung, Noona, Unnie, Sunbae dipertahankan asli tanpa diterjemahkan.',
  },
  {
    id: 'sesuaikan_konteks',
    label: 'Sesuaikan dengan konteks bahasa Indonesia',
    description:
      'Menyesuaikan panggilan secara cerdas berdasarkan usia, gender, hubungan, kedekatan, dan situasi.',
  },
  {
    id: 'custom',
    label: 'Custom',
    description:
      'Gunakan daftar padanan panggilan khusus di bawah dengan tetap mempertimbangkan konteks.',
  },
];

export const LANGUAGE_NUANCE_OPTIONS: Array<{
  id: LanguageNuanceId;
  label: string;
  description: string;
}> = [
  {
    id: 'seimbang',
    label: 'Seimbang & Ekspresif',
    description: 'Mengikuti naik-turun emosi tiap adegan secara proporsional.',
  },
  {
    id: 'hangat_halus',
    label: 'Hangat & Halus',
    description: 'Mengutamakan kelembutan penyampaian dan diksi yang menyentuh.',
  },
  {
    id: 'dramatis_tegas',
    label: 'Dramatis & Tegas',
    description: 'Kalimat padat, berenergi, dan kuat saat menghadapi ketegangan atau konfrontasi.',
  },
  {
    id: 'ringan_santai',
    label: 'Ringan & Mengalir',
    description: 'Ritme dialog cepat, santai, dan mudah dicerna pada momen komedi atau kasual.',
  },
  {
    id: 'custom',
    label: 'Nuansa Custom',
    description: 'Jelaskan nuansa dialog khusus sesuai karakter komik Anda.',
  },
];

export const GENRE_CATEGORIES: Array<{
  id: GenreId;
  label: string;
}> = [
  { id: 'romance_modern', label: 'Romance Modern' },
  { id: 'adult_romance', label: 'Adult Romance (18+)' },
  { id: 'office_romance', label: 'Office Romance' },
  { id: 'historical_romance', label: 'Historical Romance' },
  { id: 'fantasy_romance', label: 'Fantasy Romance' },
  { id: 'thriller_psychological', label: 'Thriller / Psychological' },
  { id: 'custom', label: 'Custom' },
];

export const DEFAULT_KOREAN_HONORIFIC_MAPPINGS: KoreanHonorificMapping[] = [
  { id: 'kh_oppa', term: 'Oppa', equivalent: 'Kak' },
  { id: 'kh_hyung', term: 'Hyung', equivalent: 'Kak' },
  { id: 'kh_sunbae', term: 'Sunbae', equivalent: 'Senior' },
  { id: 'kh_noona', term: 'Noona', equivalent: 'Kak' },
];

export function createDefaultProjectTranslationConfig(
  overrides?: Partial<ProjectTranslationConfig>
): ProjectTranslationConfig {
  return {
    sourceLanguage: overrides?.sourceLanguage ?? 'auto',
    translationStyle: overrides?.translationStyle ?? 'natural',
    customTranslationStyleDesc: overrides?.customTranslationStyleDesc ?? '',
    pronounStyle: overrides?.pronounStyle ?? 'aku_kamu',
    customPronouns: overrides?.customPronouns ?? '',
    koreanHonorificMode: overrides?.koreanHonorificMode ?? 'sesuaikan_konteks',
    koreanHonorificMappings:
      overrides?.koreanHonorificMappings ??
      DEFAULT_KOREAN_HONORIFIC_MAPPINGS.map((m) => ({ ...m })),
    languageNuance: overrides?.languageNuance ?? 'seimbang',
    customLanguageNuance: overrides?.customLanguageNuance ?? '',
    additionalInstructions: overrides?.additionalInstructions ?? '',
    chapterContextEnabled: overrides?.chapterContextEnabled ?? false,
    chapterContextSummary: overrides?.chapterContextSummary ?? '',
  };
}

export function createDefaultTranslationWorkspaceStore(): TranslationWorkspaceStore {
  const now = new Date().toISOString();
  const globalProject: GlossaryProject = {
    id: GLOBAL_PROJECT_ID,
    name: 'KHUSUS SEMUA',
    isGlobal: true,
    activeGenreId: 'romance_modern',
    translationConfig: createDefaultProjectTranslationConfig(),
    createdAt: now,
    updatedAt: now,
  };
  const primaryProject: GlossaryProject = {
    id: DEFAULT_USER_PROJECT_ID,
    name: 'Project Utama',
    isGlobal: false,
    activeGenreId: 'romance_modern',
    translationConfig: createDefaultProjectTranslationConfig(),
    createdAt: now,
    updatedAt: now,
  };
  return {
    schemaVersion: 2,
    activeProjectId: DEFAULT_USER_PROJECT_ID,
    projects: [globalProject, primaryProject],
    entries: [],
  };
}
