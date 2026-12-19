import { SETTINGS_STORAGE_KEY } from '../constants/defaults.ts';
import {
  createDefaultProjectTranslationConfig,
  createDefaultTranslationWorkspaceStore,
  DEFAULT_USER_PROJECT_ID,
  GLOBAL_PROJECT_ID,
  SETTINGS_BACKUP_STORAGE_KEY,
  TRANSLATION_STORE_STORAGE_KEY,
} from '../constants/translationDefaults.ts';
import type { AppSettings, SourceLanguage } from '../types/miluna.ts';
import type {
  GlossaryProject,
  ScopedGlossaryEntry,
  TranslationWorkspaceStore,
} from '../types/translation.ts';

export interface MigrationLoadResult {
  store: TranslationWorkspaceStore;
  migratedLegacyCount: number;
  migrationError: string | null;
}

function normalizeLoadedProject(raw: GlossaryProject): GlossaryProject {
  return {
    ...raw,
    isGlobal: raw.id === GLOBAL_PROJECT_ID || raw.isGlobal === true,
    activeGenreId: raw.activeGenreId || 'romance_modern',
    translationConfig: createDefaultProjectTranslationConfig(raw.translationConfig),
  };
}

export function loadAndMigrateTranslationStore(
  storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage
): MigrationLoadResult {
  try {
    const existingRaw = storage.getItem(TRANSLATION_STORE_STORAGE_KEY);
    if (existingRaw) {
      const parsed = JSON.parse(existingRaw) as Partial<TranslationWorkspaceStore>;
      if (
        parsed &&
        typeof parsed === 'object' &&
        Array.isArray(parsed.projects) &&
        Array.isArray(parsed.entries)
      ) {
        const projects = parsed.projects.map(normalizeLoadedProject);
        const hasGlobal = projects.some((p) => p.id === GLOBAL_PROJECT_ID);
        if (!hasGlobal) {
          const fallbackDefault = createDefaultTranslationWorkspaceStore();
          projects.unshift(fallbackDefault.projects[0]);
        }
        const activeIdValid = projects.some((p) => p.id === parsed.activeProjectId);
        const store: TranslationWorkspaceStore = {
          schemaVersion: 2,
          activeProjectId: activeIdValid
            ? (parsed.activeProjectId as string)
            : projects.find((p) => p.id !== GLOBAL_PROJECT_ID)?.id ?? GLOBAL_PROJECT_ID,
          projects,
          entries: parsed.entries,
        };
        return { store, migratedLegacyCount: 0, migrationError: null };
      }
      // Corrupted v2 store: keep existing source untouched and return error
      return {
        store: createDefaultTranslationWorkspaceStore(),
        migratedLegacyCount: 0,
        migrationError:
          'Data Project & Glosarium tersimpan tidak valid. Data sumber lama tetap dipertahankan tanpa dihapus.',
      };
    }

    // First-time upgrade from legacy v1 settings (preserve backup non-destructively)
    const freshStore = createDefaultTranslationWorkspaceStore();
    let migratedLegacyCount = 0;

    const legacyRaw = storage.getItem(SETTINGS_STORAGE_KEY);
    if (legacyRaw) {
      if (!storage.getItem(SETTINGS_BACKUP_STORAGE_KEY)) {
        try {
          storage.setItem(SETTINGS_BACKUP_STORAGE_KEY, legacyRaw);
        } catch {
          // Non-fatal backup write failure
        }
      }

      const legacy = JSON.parse(legacyRaw) as Partial<AppSettings>;
      const validSourceLang: SourceLanguage =
        legacy.sourceLanguage === 'ko' || legacy.sourceLanguage === 'en'
          ? legacy.sourceLanguage
          : 'auto';
      const mappedStyle =
        legacy.translationNaturalness === 'formal_ringan' ? 'dewasa_serius' : 'natural';

      freshStore.projects = freshStore.projects.map((proj) => {
        if (proj.id !== DEFAULT_USER_PROJECT_ID) return proj;
        return {
          ...proj,
          translationConfig: createDefaultProjectTranslationConfig({
            sourceLanguage: validSourceLang,
            translationStyle: mappedStyle,
          }),
        };
      });

      if (Array.isArray(legacy.glossary)) {
        const now = new Date().toISOString();
        const seen = new Set<string>();
        const migratedEntries: ScopedGlossaryEntry[] = [];

        for (let i = 0; i < legacy.glossary.length; i++) {
          const item = legacy.glossary[i];
          if (
            !item ||
            typeof item.sourceTerm !== 'string' ||
            typeof item.targetTerm !== 'string'
          ) {
            continue;
          }
          const src = item.sourceTerm.trim();
          const tgt = item.targetTerm.trim();
          if (!src || !tgt) continue;
          const dedupKey = src.toLowerCase();
          if (seen.has(dedupKey)) continue;
          seen.add(dedupKey);

          migratedEntries.push({
            id: typeof item.id === 'string' && item.id ? item.id : `mig_${Date.now()}_${i}`,
            scope: 'global',
            projectId: GLOBAL_PROJECT_ID,
            genreId: null,
            sourceTerm: src,
            targetTerm: tgt,
            createdAt: now,
            updatedAt: now,
          });
        }

        freshStore.entries = migratedEntries;
        migratedLegacyCount = migratedEntries.length;
      }
    }

    storage.setItem(TRANSLATION_STORE_STORAGE_KEY, JSON.stringify(freshStore));
    return {
      store: freshStore,
      migratedLegacyCount,
      migrationError: null,
    };
  } catch (err) {
    return {
      store: createDefaultTranslationWorkspaceStore(),
      migratedLegacyCount: 0,
      migrationError:
        err instanceof Error
          ? `Gagal memigrasikan data lama (${err.message}). Data asli tidak dihapus.`
          : 'Gagal memigrasikan data lama. Data asli tetap aman.',
    };
  }
}

export function saveTranslationStore(
  store: TranslationWorkspaceStore,
  storage: Pick<Storage, 'setItem'> = localStorage
): void {
  try {
    storage.setItem(TRANSLATION_STORE_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore quota errors gracefully
  }
}
