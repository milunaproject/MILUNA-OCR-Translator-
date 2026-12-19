import type { SourceLanguage } from './miluna.ts';

export type TranslationStyleId =
  | 'natural'
  | 'lembut_romantis'
  | 'dewasa_serius'
  | 'santai_akrab'
  | 'intim_intens'
  | 'custom';

export type PronounStyleId = 'aku_kamu' | 'aku_kau' | 'saya_kamu' | 'custom';

export type KoreanHonorificMode =
  | 'pertahankan'
  | 'sesuaikan_konteks'
  | 'custom';

export type LanguageNuanceId =
  | 'seimbang'
  | 'hangat_halus'
  | 'dramatis_tegas'
  | 'ringan_santai'
  | 'custom';

export type GenreId =
  | 'romance_modern'
  | 'adult_romance'
  | 'office_romance'
  | 'historical_romance'
  | 'fantasy_romance'
  | 'thriller_psychological'
  | 'custom';

export type GlossaryScope = 'project_genre' | 'project' | 'genre' | 'global';

export interface KoreanHonorificMapping {
  id: string;
  term: string;
  equivalent: string;
}

export interface ProjectTranslationConfig {
  sourceLanguage: SourceLanguage;
  translationStyle: TranslationStyleId;
  customTranslationStyleDesc: string;
  pronounStyle: PronounStyleId;
  customPronouns: string;
  koreanHonorificMode: KoreanHonorificMode;
  koreanHonorificMappings: KoreanHonorificMapping[];
  languageNuance: LanguageNuanceId;
  customLanguageNuance: string;
  additionalInstructions: string;
  chapterContextEnabled: boolean;
  chapterContextSummary: string;
}

export interface GlossaryProject {
  id: string;
  name: string;
  isGlobal?: boolean;
  activeGenreId: GenreId;
  translationConfig: ProjectTranslationConfig;
  createdAt: string;
  updatedAt: string;
}

export interface ScopedGlossaryEntry {
  id: string;
  scope: GlossaryScope;
  projectId: string | null;
  genreId: GenreId | null;
  sourceTerm: string;
  targetTerm: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ResolvedGlossaryTerm {
  sourceTerm: string;
  targetTerm: string;
  notes?: string;
  scope: GlossaryScope;
}

export interface TranslationWorkspaceStore {
  schemaVersion: number;
  activeProjectId: string;
  projects: GlossaryProject[];
  entries: ScopedGlossaryEntry[];
}
