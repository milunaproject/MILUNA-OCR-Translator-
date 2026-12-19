import {
  createDefaultProjectTranslationConfig,
  GENRE_CATEGORIES,
  GLOBAL_PROJECT_ID,
} from '../constants/translationDefaults.ts';
import type {
  GenreId,
  GlossaryProject,
  GlossaryScope,
  ResolvedGlossaryTerm,
  ScopedGlossaryEntry,
  TranslationWorkspaceStore,
} from '../types/translation.ts';

const VALID_GENRE_IDS = new Set<string>(GENRE_CATEGORIES.map((g) => g.id));
const VALID_SCOPES = new Set<string>(['project_genre', 'project', 'genre', 'global']);

const SCOPE_PRIORITY_RANK: Record<GlossaryScope, number> = {
  project_genre: 1,
  project: 2,
  genre: 3,
  global: 4,
};

export function resolveEffectiveGlossary(params: {
  entries: ScopedGlossaryEntry[];
  activeProjectId: string;
  activeGenreId: GenreId;
}): ResolvedGlossaryTerm[] {
  const { entries, activeProjectId, activeGenreId } = params;

  const candidates: Array<{ entry: ScopedGlossaryEntry; rank: number }> = [];

  for (const entry of entries) {
    const source = entry.sourceTerm.trim();
    const target = entry.targetTerm.trim();
    if (!source || !target) continue;

    if (
      entry.scope === 'project_genre' &&
      entry.projectId === activeProjectId &&
      entry.genreId === activeGenreId
    ) {
      candidates.push({ entry, rank: SCOPE_PRIORITY_RANK.project_genre });
    } else if (
      entry.scope === 'project' &&
      entry.projectId === activeProjectId &&
      activeProjectId !== GLOBAL_PROJECT_ID
    ) {
      candidates.push({ entry, rank: SCOPE_PRIORITY_RANK.project });
    } else if (entry.scope === 'genre' && entry.genreId === activeGenreId) {
      candidates.push({ entry, rank: SCOPE_PRIORITY_RANK.genre });
    } else if (entry.scope === 'global') {
      candidates.push({ entry, rank: SCOPE_PRIORITY_RANK.global });
    }
  }

  // Sort by highest priority first (lowest rank number)
  candidates.sort((a, b) => a.rank - b.rank);

  const deduped = new Map<string, ResolvedGlossaryTerm>();
  for (const { entry } of candidates) {
    const key = entry.sourceTerm.trim().toLowerCase();
    if (!deduped.has(key)) {
      deduped.set(key, {
        sourceTerm: entry.sourceTerm.trim(),
        targetTerm: entry.targetTerm.trim(),
        ...(entry.notes?.trim() ? { notes: entry.notes.trim() } : {}),
        scope: entry.scope,
      });
    }
  }

  return Array.from(deduped.values());
}

export function countGlossaryTermsByGenre(params: {
  entries: ScopedGlossaryEntry[];
  activeProjectId: string;
}): Record<GenreId, number> {
  const counts: Record<GenreId, number> = {
    romance_modern: 0,
    adult_romance: 0,
    office_romance: 0,
    historical_romance: 0,
    fantasy_romance: 0,
    thriller_psychological: 0,
    custom: 0,
  };

  for (const entry of params.entries) {
    if (!entry.genreId || !(entry.genreId in counts)) continue;
    if (
      (entry.scope === 'project_genre' && entry.projectId === params.activeProjectId) ||
      entry.scope === 'genre'
    ) {
      counts[entry.genreId] += 1;
    }
  }

  return counts;
}

export interface GlossaryJsonExportPayload {
  format: 'miluna-glossary-v2';
  exportedAt: string;
  activeProjectId: string;
  projects: GlossaryProject[];
  entries: ScopedGlossaryEntry[];
}

export function buildGlossaryJsonExport(
  store: TranslationWorkspaceStore,
  onlyProjectId?: string
): GlossaryJsonExportPayload {
  if (onlyProjectId) {
    const selectedProjects = store.projects.filter(
      (p) => p.id === onlyProjectId || p.id === GLOBAL_PROJECT_ID
    );
    const selectedEntries = store.entries.filter(
      (e) =>
        e.projectId === onlyProjectId ||
        e.scope === 'genre' ||
        e.scope === 'global'
    );
    return {
      format: 'miluna-glossary-v2',
      exportedAt: new Date().toISOString(),
      activeProjectId: onlyProjectId,
      projects: selectedProjects,
      entries: selectedEntries,
    };
  }

  return {
    format: 'miluna-glossary-v2',
    exportedAt: new Date().toISOString(),
    activeProjectId: store.activeProjectId,
    projects: store.projects,
    entries: store.entries,
  };
}

export type ImportDuplicateStrategy = 'skip' | 'overwrite';

export interface ParsedGlossaryImport {
  projects: GlossaryProject[];
  entries: ScopedGlossaryEntry[];
  duplicateEntryCount: number;
  newEntryCount: number;
}

function buildEntryIdentityKey(entry: Pick<ScopedGlossaryEntry, 'scope' | 'projectId' | 'genreId' | 'sourceTerm'>): string {
  return `${entry.scope}::${entry.projectId ?? ''}::${entry.genreId ?? ''}::${entry.sourceTerm
    .trim()
    .toLowerCase()}`;
}

export function parseAndValidateGlossaryImportJson(
  rawText: string,
  existingStore: TranslationWorkspaceStore
): { ok: true; data: ParsedGlossaryImport } | { ok: false; errorMessage: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      errorMessage: 'File JSON tidak dapat dibaca (sintaks JSON tidak valid).',
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      errorMessage:
        'Struktur file JSON tidak sesuai. Diperlukan objek ekspor MILUNA yang memiliki daftar "entries".',
    };
  }

  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.entries)) {
    return {
      ok: false,
      errorMessage:
        'Struktur JSON ditolak: field "entries" (daftar istilah glosarium) tidak ditemukan.',
    };
  }

  const now = new Date().toISOString();
  const parsedProjects: GlossaryProject[] = [];

  if (obj.projects !== undefined) {
    if (!Array.isArray(obj.projects)) {
      return {
        ok: false,
        errorMessage: 'Struktur JSON tidak valid: field "projects" harus berupa array.',
      };
    }

    for (const rawProj of obj.projects) {
      if (!rawProj || typeof rawProj !== 'object') {
        return {
          ok: false,
          errorMessage: 'Salah satu data Project di dalam file JSON tidak valid.',
        };
      }
      const p = rawProj as Record<string, unknown>;
      const id = typeof p.id === 'string' && p.id.trim() ? p.id.trim().slice(0, 80) : '';
      const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 80) : '';
      if (!id || !name) {
        return {
          ok: false,
          errorMessage: 'Setiap Project di file JSON wajib memiliki "id" dan "name".',
        };
      }

      const activeGenreId: GenreId =
        typeof p.activeGenreId === 'string' && VALID_GENRE_IDS.has(p.activeGenreId)
          ? (p.activeGenreId as GenreId)
          : 'romance_modern';

      const rawConfig =
        p.translationConfig && typeof p.translationConfig === 'object'
          ? (p.translationConfig as Record<string, unknown>)
          : {};

      parsedProjects.push({
        id,
        name,
        isGlobal: id === GLOBAL_PROJECT_ID || p.isGlobal === true,
        activeGenreId,
        translationConfig: createDefaultProjectTranslationConfig({
          ...(rawConfig as Partial<GlossaryProject['translationConfig']>),
        }),
        createdAt: typeof p.createdAt === 'string' ? p.createdAt : now,
        updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : now,
      });
    }
  }

  const parsedEntries: ScopedGlossaryEntry[] = [];
  for (let i = 0; i < obj.entries.length; i++) {
    const rawEntry = obj.entries[i];
    if (!rawEntry || typeof rawEntry !== 'object') {
      return {
        ok: false,
        errorMessage: `Entri glosarium ke-${i + 1} tidak berupa objek valid.`,
      };
    }
    const e = rawEntry as Record<string, unknown>;
    const sourceTerm = typeof e.sourceTerm === 'string' ? e.sourceTerm.trim().slice(0, 120) : '';
    const targetTerm = typeof e.targetTerm === 'string' ? e.targetTerm.trim().slice(0, 120) : '';
    if (!sourceTerm || !targetTerm) {
      return {
        ok: false,
        errorMessage: `Entri glosarium ke-${i + 1} wajib memiliki "sourceTerm" dan "targetTerm".`,
      };
    }

    const scope: GlossaryScope =
      typeof e.scope === 'string' && VALID_SCOPES.has(e.scope)
        ? (e.scope as GlossaryScope)
        : 'global';

    const genreId: GenreId | null =
      typeof e.genreId === 'string' && VALID_GENRE_IDS.has(e.genreId)
        ? (e.genreId as GenreId)
        : scope === 'project_genre' || scope === 'genre'
          ? 'romance_modern'
          : null;

    const projectId: string | null =
      scope === 'global'
        ? GLOBAL_PROJECT_ID
        : scope === 'genre'
          ? null
          : typeof e.projectId === 'string' && e.projectId.trim()
            ? e.projectId.trim().slice(0, 80)
            : existingStore.activeProjectId;

    parsedEntries.push({
      id:
        typeof e.id === 'string' && e.id.trim()
          ? e.id.trim().slice(0, 80)
          : `imp_${Date.now()}_${i}`,
      scope,
      projectId,
      genreId,
      sourceTerm,
      targetTerm,
      ...(typeof e.notes === 'string' && e.notes.trim()
        ? { notes: e.notes.trim().slice(0, 300) }
        : {}),
      createdAt: typeof e.createdAt === 'string' ? e.createdAt : now,
      updatedAt: now,
    });
  }

  const existingKeys = new Set(existingStore.entries.map(buildEntryIdentityKey));
  let duplicateEntryCount = 0;
  let newEntryCount = 0;

  for (const item of parsedEntries) {
    if (existingKeys.has(buildEntryIdentityKey(item))) {
      duplicateEntryCount += 1;
    } else {
      newEntryCount += 1;
    }
  }

  return {
    ok: true,
    data: {
      projects: parsedProjects,
      entries: parsedEntries,
      duplicateEntryCount,
      newEntryCount,
    },
  };
}

export function applyGlossaryImport(params: {
  existingStore: TranslationWorkspaceStore;
  imported: ParsedGlossaryImport;
  duplicateStrategy: ImportDuplicateStrategy;
}): {
  nextStore: TranslationWorkspaceStore;
  addedEntries: number;
  updatedEntries: number;
  skippedEntries: number;
  addedProjects: number;
} {
  const { existingStore, imported, duplicateStrategy } = params;
  const projectMap = new Map(existingStore.projects.map((p) => [p.id, p]));
  let addedProjects = 0;

  for (const impProj of imported.projects) {
    if (impProj.id === GLOBAL_PROJECT_ID) continue;
    if (!projectMap.has(impProj.id)) {
      projectMap.set(impProj.id, impProj);
      addedProjects += 1;
    } else if (duplicateStrategy === 'overwrite') {
      projectMap.set(impProj.id, {
        ...projectMap.get(impProj.id)!,
        name: impProj.name,
        activeGenreId: impProj.activeGenreId,
        translationConfig: impProj.translationConfig,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  const nextEntries = [...existingStore.entries];
  const indexByKey = new Map<string, number>();
  nextEntries.forEach((item, idx) => {
    indexByKey.set(buildEntryIdentityKey(item), idx);
  });

  let addedEntries = 0;
  let updatedEntries = 0;
  let skippedEntries = 0;

  for (const impEntry of imported.entries) {
    const key = buildEntryIdentityKey(impEntry);
    const existingIdx = indexByKey.get(key);
    if (existingIdx !== undefined) {
      if (duplicateStrategy === 'overwrite') {
        nextEntries[existingIdx] = {
          ...nextEntries[existingIdx],
          targetTerm: impEntry.targetTerm,
          notes: impEntry.notes,
          updatedAt: new Date().toISOString(),
        };
        updatedEntries += 1;
      } else {
        skippedEntries += 1;
      }
    } else {
      const safeId = nextEntries.some((e) => e.id === impEntry.id)
        ? `${impEntry.id}_${Math.random().toString(36).slice(2, 6)}`
        : impEntry.id;
      const inserted = { ...impEntry, id: safeId };
      indexByKey.set(key, nextEntries.length);
      nextEntries.push(inserted);
      addedEntries += 1;
    }
  }

  return {
    nextStore: {
      ...existingStore,
      projects: Array.from(projectMap.values()),
      entries: nextEntries,
    },
    addedEntries,
    updatedEntries,
    skippedEntries,
    addedProjects,
  };
}
