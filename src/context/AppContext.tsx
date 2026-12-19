import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_LEGEND_SYMBOLS,
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
} from '../constants/defaults';
import {
  createDefaultProjectTranslationConfig,
  GLOBAL_PROJECT_ID,
} from '../constants/translationDefaults';
import type {
  AppSettings,
  GlossaryEntry,
  NavTab,
  ProcessPhase,
  PublicApiConfigSummary,
  QueueImageItem,
  UploadBatchSummary,
  VisionModelOption,
} from '../types/miluna';
import type {
  GenreId,
  GlossaryProject,
  GlossaryScope,
  ProjectTranslationConfig,
  ResolvedGlossaryTerm,
  ScopedGlossaryEntry,
  TranslationWorkspaceStore,
} from '../types/translation';
import { fetchApiConfig } from '../utils/apiConfigClient';
import {
  applyGlossaryImport,
  countGlossaryTermsByGenre,
  resolveEffectiveGlossary,
  type ImportDuplicateStrategy,
  type ParsedGlossaryImport,
} from '../utils/glossaryEngine';
import {
  clearAllQueueRecords,
  deleteQueueRecord,
  loadFullImageBlob,
  loadQueueSession,
  saveActiveImageId,
  saveQueueRecords,
  updateQueueOrders,
  updateQueueRecordOcrState,
  type StoredQueueRecord,
} from '../utils/imageQueueDb';
import { prepareImageForVisionOcr } from '../utils/imagePreparation';
import {
  buildFileFingerprint,
  createValidatedThumbnail,
  isSupportedImageFormat,
} from '../utils/imageValidation';
import { requestSingleImageOcr } from '../utils/ocrClient';
import {
  requestChapterSummary,
  requestPageTranslation,
} from '../utils/translationClient';
import {
  selectTranslatableBlocks,
  type PreviousPageContextItem,
} from '../utils/translationContract';
import {
  loadAndMigrateTranslationStore,
  saveTranslationStore,
} from '../utils/translationStoreStorage';

interface AppContextValue {
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  settings: AppSettings;
  updateSettings: (partial: Partial<AppSettings>) => void;
  resetLegendSymbols: () => void;
  translationStore: TranslationWorkspaceStore;
  activeProject: GlossaryProject;
  activeGenreId: GenreId;
  effectiveGlossary: ResolvedGlossaryTerm[];
  genreTermCounts: Record<GenreId, number>;
  migrationError: string | null;
  migratedLegacyCount: number;
  setActiveProject: (projectId: string) => void;
  setActiveGenre: (genreId: GenreId) => void;
  createProject: (
    name: string,
    genreId?: GenreId
  ) => { ok: boolean; project?: GlossaryProject; errorMessage?: string };
  renameProject: (
    projectId: string,
    newName: string
  ) => { ok: boolean; errorMessage?: string };
  deleteProject: (projectId: string) => { ok: boolean; errorMessage?: string };
  updateActiveProjectTranslationConfig: (
    partial: Partial<ProjectTranslationConfig>
  ) => void;
  addGlossaryEntry: (input: {
    scope: GlossaryScope;
    genreId?: GenreId | null;
    sourceTerm: string;
    targetTerm: string;
    notes?: string;
  }) => { ok: boolean; entry?: ScopedGlossaryEntry; errorMessage?: string };
  updateGlossaryEntry: (
    id: string,
    patch: {
      sourceTerm?: string;
      targetTerm?: string;
      notes?: string;
      scope?: GlossaryScope;
      genreId?: GenreId | null;
    }
  ) => { ok: boolean; errorMessage?: string };
  deleteGlossaryEntry: (id: string) => void;
  importGlossaryStore: (
    imported: ParsedGlossaryImport,
    duplicateStrategy: ImportDuplicateStrategy
  ) => {
    addedEntries: number;
    updatedEntries: number;
    skippedEntries: number;
    addedProjects: number;
  };
  apiConfigSummary: PublicApiConfigSummary;
  setApiConfigSummary: (summary: PublicApiConfigSummary) => void;
  sumopodModels: VisionModelOption[];
  isLoadingApiConfig: boolean;
  refreshApiConfig: () => Promise<void>;
  queue: QueueImageItem[];
  isHydratingQueue: boolean;
  isUploadingImages: boolean;
  queueError: string | null;
  activeImageIndex: number;
  activeImage: QueueImageItem | null;
  setActiveImageIndex: (index: number) => void;
  selectImageById: (id: string) => void;
  goToPrevImage: () => void;
  goToNextImage: () => void;
  addImagesToQueue: (files: FileList | File[]) => Promise<UploadBatchSummary>;
  removeImageFromQueue: (id: string) => Promise<void>;
  moveQueueItem: (id: string, direction: 'up' | 'down') => Promise<void>;
  sortQueueByNaturalName: () => Promise<void>;
  clearQueue: () => Promise<void>;
  isProcessingOcr: boolean;
  isTranslating: boolean;
  isStoppingBatch: boolean;
  isSummarizingContext: boolean;
  ocrProgressText: string | null;
  stopBatchProcess: () => void;
  startQueueOcr: (options?: {
    reprocessAll?: boolean;
    targetImageId?: string;
    autoTranslate?: boolean;
    paceDelayMs?: number;
  }) => Promise<{
    processed: number;
    succeeded: number;
    failed: number;
    translationFailed?: number;
    missingApiConfig?: boolean;
    stopped?: boolean;
  }>;
  translateImageById: (
    imageId: string
  ) => Promise<{ ok: boolean; errorMessage?: string; missingApiConfig?: boolean }>;
  translateQueuePages: (options?: {
    retranslateAll?: boolean;
    paceDelayMs?: number;
  }) => Promise<{
    processed: number;
    succeeded: number;
    failed: number;
    missingApiConfig?: boolean;
    stopped?: boolean;
  }>;
  updateImageBlockText: (
    imageId: string,
    blockId: string,
    patch: { ocrText?: string; translatedText?: string }
  ) => Promise<void>;
  updateImageEditorDraft: (imageId: string, editorDraft: string) => Promise<void>;
  summarizeQueueToChapterContext: () => Promise<{
    ok: boolean;
    summary?: string;
    errorMessage?: string;
  }>;
  processPhase: ProcessPhase;
  statusNote: string;
}

const DEFAULT_PUBLIC_API_SUMMARY: PublicApiConfigSummary = {
  configured: false,
  provider: 'sumopod',
  model: 'gpt-4o-mini',
  customEndpoint: '',
  customFormat: 'openai_compatible',
  maskedKey: '',
  lastTestedAt: null,
  updatedAt: null,
  storageNotice: 'API Key terenkripsi di memori server per sesi.',
};

const AppContext = createContext<AppContextValue | null>(null);

function loadSavedSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const rawGlossary = Array.isArray(parsed.glossary) ? parsed.glossary : [];
    const safeGlossary: GlossaryEntry[] = rawGlossary
      .filter(
        (g): g is GlossaryEntry =>
          Boolean(g) &&
          typeof g.id === 'string' &&
          typeof g.sourceTerm === 'string' &&
          typeof g.targetTerm === 'string' &&
          g.sourceTerm.trim().length > 0 &&
          g.targetTerm.trim().length > 0
      )
      .slice(0, 100);

    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      glossary: safeGlossary,
      // Never hydrate API endpoint/model secrets from localStorage
      customEndpoint: '',
      customModel: '',
      legendSymbols: {
        ...DEFAULT_LEGEND_SYMBOLS,
        ...(parsed.legendSymbols ?? {}),
      },
      legendVisibility: {
        ...DEFAULT_SETTINGS.legendVisibility,
        ...(parsed.legendVisibility ?? {}),
      },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function createUniqueId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `img_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [activeTab, setActiveTab] = useState<NavTab>('beranda');
  const [settings, setSettings] = useState<AppSettings>(loadSavedSettings);
  const [initialMigration] = useState(() => loadAndMigrateTranslationStore());
  const [translationStore, setTranslationStore] = useState<TranslationWorkspaceStore>(
    initialMigration.store
  );
  const [migrationError] = useState<string | null>(initialMigration.migrationError);
  const [migratedLegacyCount] = useState<number>(initialMigration.migratedLegacyCount);
  const [apiConfigSummary, setApiConfigSummary] = useState<PublicApiConfigSummary>(
    DEFAULT_PUBLIC_API_SUMMARY
  );
  const [sumopodModels, setSumopodModels] = useState<VisionModelOption[]>([]);
  const [isLoadingApiConfig, setIsLoadingApiConfig] = useState<boolean>(true);
  const [queue, setQueue] = useState<QueueImageItem[]>([]);
  const [isHydratingQueue, setIsHydratingQueue] = useState<boolean>(true);
  const [isUploadingImages, setIsUploadingImages] = useState<boolean>(false);
  const [isProcessingOcr, setIsProcessingOcr] = useState<boolean>(false);
  const [isTranslating, setIsTranslating] = useState<boolean>(false);
  const [isStoppingBatch, setIsStoppingBatch] = useState<boolean>(false);
  const [isSummarizingContext, setIsSummarizingContext] = useState<boolean>(false);
  const [ocrProgressText, setOcrProgressText] = useState<string | null>(null);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [activeImageIndex, setActiveImageIndexState] = useState<number>(0);

  const queueRef = useRef<QueueImageItem[]>([]);
  queueRef.current = queue;
  const cancelRequestedRef = useRef<boolean>(false);

  const thumbnailUrlsRef = useRef<Set<string>>(new Set());

  const trackThumbUrl = (url: string) => {
    thumbnailUrlsRef.current.add(url);
  };

  const revokeThumbUrl = (url: string) => {
    if (thumbnailUrlsRef.current.has(url)) {
      URL.revokeObjectURL(url);
      thumbnailUrlsRef.current.delete(url);
    }
  };

  // Persist lightweight app settings (no image payloads) in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }, [settings]);

  // Persist Project, Gaya Terjemahan, & Glosarium store in localStorage
  useEffect(() => {
    saveTranslationStore(translationStore);
  }, [translationStore]);

  // Restore saved image queue from IndexedDB on mount
  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      try {
        const { items, activeImageId } = await loadQueueSession();
        if (cancelled) {
          for (const item of items) {
            URL.revokeObjectURL(item.thumbnailUrl);
          }
          return;
        }

        for (const item of items) {
          trackThumbUrl(item.thumbnailUrl);
        }
        setQueue(items);

        if (items.length > 0 && activeImageId) {
          const foundIdx = items.findIndex((item) => item.id === activeImageId);
          setActiveImageIndexState(foundIdx >= 0 ? foundIdx : 0);
        } else {
          setActiveImageIndexState(0);
        }
        setQueueError(null);
      } catch (err) {
        if (!cancelled) {
          setQueueError(
            err instanceof Error ? err.message : 'Gagal memuat sesi antrean sebelumnya.'
          );
        }
      } finally {
        if (!cancelled) {
          setIsHydratingQueue(false);
        }
      }
    }

    hydrate();

    return () => {
      cancelled = true;
      for (const url of thumbnailUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      thumbnailUrlsRef.current.clear();
    };
  }, []);

  const updateSettings = (partial: Partial<AppSettings>) => {
    setSettings((prev) => ({
      ...prev,
      ...partial,
    }));
  };

  const resetLegendSymbols = () => {
    setSettings((prev) => ({
      ...prev,
      legendMode: 'bawaan',
      legendSymbols: { ...DEFAULT_LEGEND_SYMBOLS },
    }));
  };

  const activeProject = useMemo(() => {
    return (
      translationStore.projects.find((p) => p.id === translationStore.activeProjectId) ??
      translationStore.projects[0]
    );
  }, [translationStore.projects, translationStore.activeProjectId]);

  const activeGenreId: GenreId = activeProject.activeGenreId;

  const effectiveGlossary = useMemo(
    () =>
      resolveEffectiveGlossary({
        entries: translationStore.entries,
        activeProjectId: activeProject.id,
        activeGenreId,
      }),
    [translationStore.entries, activeProject.id, activeGenreId]
  );

  const genreTermCounts = useMemo(
    () =>
      countGlossaryTermsByGenre({
        entries: translationStore.entries,
        activeProjectId: activeProject.id,
      }),
    [translationStore.entries, activeProject.id]
  );

  const setActiveProject = useCallback((projectId: string) => {
    setTranslationStore((prev) => {
      if (!prev.projects.some((p) => p.id === projectId)) return prev;
      return {
        ...prev,
        activeProjectId: projectId,
      };
    });
  }, []);

  const setActiveGenre = useCallback((genreId: GenreId) => {
    const now = new Date().toISOString();
    setTranslationStore((prev) => ({
      ...prev,
      projects: prev.projects.map((p) =>
        p.id === prev.activeProjectId ? { ...p, activeGenreId: genreId, updatedAt: now } : p
      ),
    }));
  }, []);

  const createProject = useCallback(
    (
      name: string,
      genreId: GenreId = 'romance_modern'
    ): { ok: boolean; project?: GlossaryProject; errorMessage?: string } => {
      const cleanName = name.trim().slice(0, 80);
      if (!cleanName) {
        return { ok: false, errorMessage: 'Nama project wajib diisi.' };
      }
      if (cleanName.toUpperCase() === 'KHUSUS SEMUA') {
        return {
          ok: false,
          errorMessage: 'Nama "KHUSUS SEMUA" sudah dipakai untuk kategori global.',
        };
      }
      const duplicate = translationStore.projects.some(
        (p) => p.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      if (duplicate) {
        return {
          ok: false,
          errorMessage: `Project "${cleanName}" sudah ada.`,
        };
      }

      const now = new Date().toISOString();
      const newProject: GlossaryProject = {
        id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        isGlobal: false,
        activeGenreId: genreId,
        translationConfig: createDefaultProjectTranslationConfig(),
        createdAt: now,
        updatedAt: now,
      };

      setTranslationStore((prev) => ({
        ...prev,
        activeProjectId: newProject.id,
        projects: [...prev.projects, newProject],
      }));
      return { ok: true, project: newProject };
    },
    [translationStore.projects]
  );

  const renameProject = useCallback(
    (projectId: string, newName: string): { ok: boolean; errorMessage?: string } => {
      if (projectId === GLOBAL_PROJECT_ID) {
        return { ok: false, errorMessage: 'Project KHUSUS SEMUA tidak dapat diubah namanya.' };
      }
      const cleanName = newName.trim().slice(0, 80);
      if (!cleanName) {
        return { ok: false, errorMessage: 'Nama project tidak boleh kosong.' };
      }
      if (cleanName.toUpperCase() === 'KHUSUS SEMUA') {
        return { ok: false, errorMessage: 'Nama tersebut dikhususkan untuk glosarium global.' };
      }
      const duplicate = translationStore.projects.some(
        (p) => p.id !== projectId && p.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      if (duplicate) {
        return { ok: false, errorMessage: `Project "${cleanName}" sudah ada.` };
      }

      const now = new Date().toISOString();
      setTranslationStore((prev) => ({
        ...prev,
        projects: prev.projects.map((p) =>
          p.id === projectId ? { ...p, name: cleanName, updatedAt: now } : p
        ),
      }));
      return { ok: true };
    },
    [translationStore.projects]
  );

  const deleteProject = useCallback(
    (projectId: string): { ok: boolean; errorMessage?: string } => {
      if (projectId === GLOBAL_PROJECT_ID) {
        return { ok: false, errorMessage: 'Project KHUSUS SEMUA tidak dapat dihapus.' };
      }
      setTranslationStore((prev) => {
        const remainingProjects = prev.projects.filter((p) => p.id !== projectId);
        const remainingEntries = prev.entries.filter(
          (e) =>
            !(
              (e.scope === 'project' || e.scope === 'project_genre') &&
              e.projectId === projectId
            )
        );
        const nextActiveId =
          prev.activeProjectId === projectId
            ? remainingProjects.find((p) => p.id !== GLOBAL_PROJECT_ID)?.id ?? GLOBAL_PROJECT_ID
            : prev.activeProjectId;

        return {
          ...prev,
          activeProjectId: nextActiveId,
          projects: remainingProjects,
          entries: remainingEntries,
        };
      });
      return { ok: true };
    },
    []
  );

  const updateActiveProjectTranslationConfig = useCallback(
    (partial: Partial<ProjectTranslationConfig>) => {
      const now = new Date().toISOString();
      setTranslationStore((prev) => ({
        ...prev,
        projects: prev.projects.map((proj) =>
          proj.id === prev.activeProjectId
            ? {
                ...proj,
                translationConfig: {
                  ...proj.translationConfig,
                  ...partial,
                },
                updatedAt: now,
              }
            : proj
        ),
      }));
      if (partial.sourceLanguage) {
        setSettings((prev) => ({
          ...prev,
          sourceLanguage: partial.sourceLanguage!,
        }));
      }
    },
    []
  );

  const addGlossaryEntry = useCallback(
    (input: {
      scope: GlossaryScope;
      genreId?: GenreId | null;
      sourceTerm: string;
      targetTerm: string;
      notes?: string;
    }): { ok: boolean; entry?: ScopedGlossaryEntry; errorMessage?: string } => {
      const sourceTerm = input.sourceTerm.trim().slice(0, 120);
      const targetTerm = input.targetTerm.trim().slice(0, 120);
      const notes = input.notes?.trim().slice(0, 300);
      if (!sourceTerm || !targetTerm) {
        return {
          ok: false,
          errorMessage: 'Istilah asli dan padanan Bahasa Indonesia wajib diisi.',
        };
      }

      const resolvedScope: GlossaryScope =
        activeProject.id === GLOBAL_PROJECT_ID && input.scope === 'project'
          ? 'global'
          : input.scope;

      const resolvedProjectId: string | null =
        resolvedScope === 'global'
          ? GLOBAL_PROJECT_ID
          : resolvedScope === 'genre'
            ? null
            : activeProject.id;

      const resolvedGenreId: GenreId | null =
        resolvedScope === 'project_genre' || resolvedScope === 'genre'
          ? input.genreId ?? activeProject.activeGenreId
          : null;

      const duplicate = translationStore.entries.some(
        (e) =>
          e.scope === resolvedScope &&
          (e.projectId ?? null) === resolvedProjectId &&
          (e.genreId ?? null) === resolvedGenreId &&
          e.sourceTerm.trim().toLowerCase() === sourceTerm.toLowerCase()
      );
      if (duplicate) {
        return {
          ok: false,
          errorMessage: `Istilah "${sourceTerm}" sudah terdaftar pada cakupan ini.`,
        };
      }

      const now = new Date().toISOString();
      const entry: ScopedGlossaryEntry = {
        id: `gl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        scope: resolvedScope,
        projectId: resolvedProjectId,
        genreId: resolvedGenreId,
        sourceTerm,
        targetTerm,
        ...(notes ? { notes } : {}),
        createdAt: now,
        updatedAt: now,
      };

      setTranslationStore((prev) => ({
        ...prev,
        entries: [entry, ...prev.entries],
      }));
      return { ok: true, entry };
    },
    [activeProject.activeGenreId, activeProject.id, translationStore.entries]
  );

  const updateGlossaryEntry = useCallback(
    (
      id: string,
      patch: {
        sourceTerm?: string;
        targetTerm?: string;
        notes?: string;
        scope?: GlossaryScope;
        genreId?: GenreId | null;
      }
    ): { ok: boolean; errorMessage?: string } => {
      const target = translationStore.entries.find((e) => e.id === id);
      if (!target) {
        return { ok: false, errorMessage: 'Istilah tidak ditemukan.' };
      }
      const nextSource =
        patch.sourceTerm !== undefined ? patch.sourceTerm.trim().slice(0, 120) : target.sourceTerm;
      const nextTarget =
        patch.targetTerm !== undefined ? patch.targetTerm.trim().slice(0, 120) : target.targetTerm;
      if (!nextSource || !nextTarget) {
        return {
          ok: false,
          errorMessage: 'Istilah asli dan padanan Bahasa Indonesia tidak boleh kosong.',
        };
      }
      const nextNotes =
        patch.notes !== undefined ? patch.notes.trim().slice(0, 300) : target.notes;
      const now = new Date().toISOString();

      setTranslationStore((prev) => ({
        ...prev,
        entries: prev.entries.map((e) =>
          e.id === id
            ? {
                ...e,
                sourceTerm: nextSource,
                targetTerm: nextTarget,
                ...(nextNotes ? { notes: nextNotes } : { notes: undefined }),
                updatedAt: now,
              }
            : e
        ),
      }));
      return { ok: true };
    },
    [translationStore.entries]
  );

  const deleteGlossaryEntry = useCallback((id: string) => {
    setTranslationStore((prev) => ({
      ...prev,
      entries: prev.entries.filter((e) => e.id !== id),
    }));
  }, []);

  const importGlossaryStore = useCallback(
    (imported: ParsedGlossaryImport, duplicateStrategy: ImportDuplicateStrategy) => {
      const result = applyGlossaryImport({
        existingStore: translationStore,
        imported,
        duplicateStrategy,
      });
      setTranslationStore(result.nextStore);
      return {
        addedEntries: result.addedEntries,
        updatedEntries: result.updatedEntries,
        skippedEntries: result.skippedEntries,
        addedProjects: result.addedProjects,
      };
    },
    [translationStore]
  );

  const setActiveImageIndex = useCallback((index: number) => {
    const list = queueRef.current;
    if (list.length === 0) {
      setActiveImageIndexState(0);
      void saveActiveImageId(null).catch(() => {});
      return;
    }
    const clamped = Math.max(0, Math.min(index, list.length - 1));
    setActiveImageIndexState(clamped);
    const target = list[clamped];
    if (target) {
      void saveActiveImageId(target.id).catch(() => {});
    }
  }, []);

  const selectImageById = useCallback(
    (id: string) => {
      const idx = queueRef.current.findIndex((item) => item.id === id);
      if (idx >= 0) {
        setActiveImageIndex(idx);
      }
    },
    [setActiveImageIndex]
  );

  const goToPrevImage = useCallback(() => {
    setActiveImageIndex(activeImageIndex - 1);
  }, [activeImageIndex, setActiveImageIndex]);

  const goToNextImage = useCallback(() => {
    setActiveImageIndex(activeImageIndex + 1);
  }, [activeImageIndex, setActiveImageIndex]);

  const addImagesToQueue = useCallback(
    async (fileInput: FileList | File[]): Promise<UploadBatchSummary> => {
      const files = Array.from(fileInput);
      const summary: UploadBatchSummary = {
        addedCount: 0,
        duplicateFiles: [],
        invalidFiles: [],
      };

      if (files.length === 0) {
        return summary;
      }

      setIsUploadingImages(true);
      setQueueError(null);

      const newQueueItems: QueueImageItem[] = [];

      try {
        const existingFingerprints = new Set(
          queueRef.current.map((item) => item.fingerprint)
        );
        const batchFingerprints = new Set<string>();
        const maxExistingOrder = queueRef.current.reduce(
          (max, item) => Math.max(max, item.order),
          0
        );

        const recordsToSave: StoredQueueRecord[] = [];
        let nextOrder = maxExistingOrder + 1;

        for (const file of files) {
          if (!isSupportedImageFormat(file)) {
            summary.invalidFiles.push({
              name: file.name,
              reason: 'Format tidak didukung (gunakan JPG, JPEG, PNG, atau WEBP).',
            });
            continue;
          }

          const fingerprint = buildFileFingerprint(file);
          if (existingFingerprints.has(fingerprint) || batchFingerprints.has(fingerprint)) {
            summary.duplicateFiles.push(file.name);
            continue;
          }

          try {
            const decoded = await createValidatedThumbnail(file);
            batchFingerprints.add(fingerprint);

            const id = createUniqueId();
            const record: StoredQueueRecord = {
              id,
              fileName: file.name,
              fileSize: file.size,
              mimeType: file.type || 'image/jpeg',
              lastModified: file.lastModified,
              fingerprint,
              order: nextOrder++,
              width: decoded.width,
              height: decoded.height,
              comicType: settings.comicType,
              status: 'queued',
              blocks: [],
              blob: file,
              thumbnailBlob: decoded.thumbnailBlob,
            };

            recordsToSave.push(record);
            const thumbUrl = URL.createObjectURL(decoded.thumbnailBlob);
            trackThumbUrl(thumbUrl);

            newQueueItems.push({
              id: record.id,
              fileName: record.fileName,
              fileSize: record.fileSize,
              mimeType: record.mimeType,
              lastModified: record.lastModified,
              fingerprint: record.fingerprint,
              order: record.order,
              width: record.width,
              height: record.height,
              thumbnailUrl: thumbUrl,
              comicType: record.comicType,
              status: record.status,
              blocks: [],
            });
          } catch (err) {
            summary.invalidFiles.push({
              name: file.name,
              reason:
                err instanceof Error
                  ? err.message
                  : 'File gambar rusak atau tidak valid.',
            });
          }
        }

        if (recordsToSave.length > 0) {
          await saveQueueRecords(recordsToSave);
          const wasEmpty = queueRef.current.length === 0;
          const updatedQueue = [...queueRef.current, ...newQueueItems];
          setQueue(updatedQueue);
          summary.addedCount = newQueueItems.length;

          if (wasEmpty && newQueueItems[0]) {
            setActiveImageIndexState(0);
            await saveActiveImageId(newQueueItems[0].id).catch(() => {});
          }
        }

        return summary;
      } catch (err) {
        for (const item of newQueueItems) {
          revokeThumbUrl(item.thumbnailUrl);
        }
        const message =
          err instanceof Error ? err.message : 'Gagal menyimpan gambar ke antrean.';
        setQueueError(message);
        return summary;
      } finally {
        setIsUploadingImages(false);
      }
    },
    [settings.comicType]
  );

  const removeImageFromQueue = useCallback(
    async (id: string) => {
      const currentList = queueRef.current;
      const removeIdx = currentList.findIndex((item) => item.id === id);
      if (removeIdx < 0) return;

      const targetItem = currentList[removeIdx];
      await deleteQueueRecord(id);
      revokeThumbUrl(targetItem.thumbnailUrl);

      const nextList = currentList.filter((item) => item.id !== id);
      setQueue(nextList);

      if (nextList.length === 0) {
        setActiveImageIndexState(0);
        await saveActiveImageId(null).catch(() => {});
      } else {
        let nextIndex = activeImageIndex;
        if (removeIdx < activeImageIndex) {
          nextIndex = activeImageIndex - 1;
        } else if (removeIdx === activeImageIndex) {
          nextIndex = Math.min(removeIdx, nextList.length - 1);
        }
        nextIndex = Math.max(0, Math.min(nextIndex, nextList.length - 1));
        setActiveImageIndexState(nextIndex);
        await saveActiveImageId(nextList[nextIndex].id).catch(() => {});
      }
    },
    [activeImageIndex]
  );

  const clearQueue = useCallback(async () => {
    const currentList = queueRef.current;
    await clearAllQueueRecords();
    for (const item of currentList) {
      revokeThumbUrl(item.thumbnailUrl);
    }
    setQueue([]);
    setActiveImageIndexState(0);
    setQueueError(null);
  }, []);

  const applyQueueOrder = useCallback(
    async (reordered: QueueImageItem[]) => {
      const currentActiveId = queueRef.current[activeImageIndex]?.id ?? null;
      const withOrders = reordered.map((item, idx) => ({
        ...item,
        order: idx + 1,
      }));
      setQueue(withOrders);
      if (currentActiveId) {
        const nextIdx = withOrders.findIndex((item) => item.id === currentActiveId);
        if (nextIdx >= 0) {
          setActiveImageIndexState(nextIdx);
        }
      }
      await updateQueueOrders(withOrders.map((item) => item.id)).catch(() => {});
    },
    [activeImageIndex]
  );

  const moveQueueItem = useCallback(
    async (id: string, direction: 'up' | 'down') => {
      if (isProcessingOcr || isTranslating) return;
      const list = [...queueRef.current];
      const idx = list.findIndex((item) => item.id === id);
      if (idx < 0) return;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= list.length) return;
      const [moved] = list.splice(idx, 1);
      list.splice(targetIdx, 0, moved);
      await applyQueueOrder(list);
    },
    [applyQueueOrder, isProcessingOcr, isTranslating]
  );

  const sortQueueByNaturalName = useCallback(async () => {
    if (isProcessingOcr || isTranslating || queueRef.current.length < 2) return;
    const sorted = [...queueRef.current].sort((a, b) =>
      a.fileName.localeCompare(b.fileName, undefined, {
        numeric: true,
        sensitivity: 'base',
      })
    );
    await applyQueueOrder(sorted);
  }, [applyQueueOrder, isProcessingOcr, isTranslating]);

  const stopBatchProcess = useCallback(() => {
    cancelRequestedRef.current = true;
    setIsStoppingBatch(true);
  }, []);

  const refreshApiConfig = useCallback(async () => {
    setIsLoadingApiConfig(true);
    try {
      const data = await fetchApiConfig();
      setApiConfigSummary(data.config);
      setSumopodModels(data.sumopodModels);
      if (data.config.configured) {
        setSettings((prev) => ({
          ...prev,
          apiProvider: data.config.provider,
        }));
      }
    } catch {
      // Keep default unconfigured summary if backend is temporarily unreachable
    } finally {
      setIsLoadingApiConfig(false);
    }
  }, []);

  useEffect(() => {
    void refreshApiConfig();
  }, [refreshApiConfig]);

  const buildPreviousPageContextForImage = useCallback(
    (
      imageId: string,
      overrideBlocksByImageId?: Map<string, QueueImageItem['blocks']>
    ): PreviousPageContextItem[] => {
      const list = queueRef.current;
      const targetIdx = list.findIndex((q) => q.id === imageId);
      if (targetIdx <= 0) return [];

      const collected: PreviousPageContextItem[] = [];
      for (let idx = targetIdx - 1; idx >= 0 && collected.length < 12; idx--) {
        const prevItem = list[idx];
        const blocks = overrideBlocksByImageId?.get(prevItem.id) ?? prevItem.blocks;
        const translatedNonSfx = blocks.filter(
          (blk) =>
            blk.category !== 'sfx' &&
            blk.ocrText.trim().length > 0 &&
            blk.translatedText.trim().length > 0
        );
        if (translatedNonSfx.length === 0) continue;

        const needed = 12 - collected.length;
        const sliceFromEnd = translatedNonSfx.slice(-needed);
        // Prepend so overall chronological order across pages is preserved
        collected.unshift(
          ...sliceFromEnd.map((blk) => ({
            category: blk.category,
            ocrText: blk.ocrText.trim(),
            translatedText: blk.translatedText.trim(),
          }))
        );
      }

      return collected;
    },
    []
  );

  const translateSingleBlocks = useCallback(
    async (
      imageId: string,
      blocks: QueueImageItem['blocks'],
      comicType: QueueImageItem['comicType'],
      overrideBlocksByImageId?: Map<string, QueueImageItem['blocks']>
    ): Promise<{ ok: boolean; blocks: QueueImageItem['blocks']; errorMessage?: string }> => {
      const itemsToTranslate = selectTranslatableBlocks(blocks, settings.sfxEnabled);
      if (itemsToTranslate.length === 0) {
        return { ok: true, blocks };
      }

      const previousPageContext = buildPreviousPageContextForImage(
        imageId,
        overrideBlocksByImageId
      );

      const activeConfig = activeProject.translationConfig;
      const trRes = await requestPageTranslation({
        comicType,
        sourceLanguage: activeConfig.sourceLanguage,
        naturalness:
          activeConfig.translationStyle === 'dewasa_serius' ? 'formal_ringan' : 'natural',
        styleConfig: activeConfig,
        sfxEnabled: settings.sfxEnabled,
        glossary: effectiveGlossary.map((g) => ({
          sourceTerm: g.sourceTerm,
          targetTerm: g.targetTerm,
          ...(g.notes ? { notes: g.notes } : {}),
          scope: g.scope,
        })),
        previousPageContext,
        items: itemsToTranslate,
      });

      if (!trRes.ok || !trRes.translations) {
        return {
          ok: false,
          blocks,
          errorMessage: trRes.errorMessage ?? 'Gagal menerjemahkan teks ke Bahasa Indonesia.',
        };
      }

      const map = trRes.translations;
      const mergedBlocks = blocks.map((blk) => {
        if (!settings.sfxEnabled && blk.category === 'sfx') {
          return { ...blk, translatedText: '' };
        }
        const key = blk.bubbleId || blk.id;
        const translated = map[key];
        return translated !== undefined ? { ...blk, translatedText: translated } : blk;
      });

      return { ok: true, blocks: mergedBlocks };
    },
    [
      activeProject.translationConfig,
      buildPreviousPageContextForImage,
      effectiveGlossary,
      settings.sfxEnabled,
    ]
  );

  const waitWithCancel = useCallback(async (delayMs: number) => {
    if (delayMs <= 0) return;
    const step = 150;
    let elapsed = 0;
    while (elapsed < delayMs && !cancelRequestedRef.current) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(step, delayMs - elapsed)));
      elapsed += step;
    }
  }, []);

  const startQueueOcr = useCallback(
    async (options?: {
      reprocessAll?: boolean;
      targetImageId?: string;
      autoTranslate?: boolean;
      paceDelayMs?: number;
    }) => {
      if (!apiConfigSummary.configured) {
        return {
          processed: 0,
          succeeded: 0,
          failed: 0,
          missingApiConfig: true,
        };
      }

      if (isProcessingOcr || isTranslating) {
        return { processed: 0, succeeded: 0, failed: 0 };
      }

      const currentList = queueRef.current;
      const targets = options?.targetImageId
        ? currentList.filter((item) => item.id === options.targetImageId)
        : options?.reprocessAll
          ? currentList
          : currentList.filter(
              (item) => item.status === 'queued' || item.status === 'error'
            );

      if (targets.length === 0) {
        return { processed: 0, succeeded: 0, failed: 0 };
      }

      cancelRequestedRef.current = false;
      setIsStoppingBatch(false);
      setIsProcessingOcr(true);
      setQueueError(null);
      let processedCount = 0;
      let succeeded = 0;
      let failed = 0;
      let translationFailed = 0;
      let stopped = false;
      const shouldAutoTranslate = options?.autoTranslate !== false;
      const paceDelayMs = options?.paceDelayMs ?? 0;
      const latestBlocksByImageId = new Map<string, QueueImageItem['blocks']>();

      try {
        for (let i = 0; i < targets.length; i++) {
          if (cancelRequestedRef.current) {
            stopped = true;
            break;
          }

          if (i > 0 && paceDelayMs > 0) {
            setOcrProgressText(`Menunggu jeda aman API sebelum halaman ${i + 1}...`);
            await waitWithCancel(paceDelayMs);
            if (cancelRequestedRef.current) {
              stopped = true;
              break;
            }
          }

          const item = targets[i];
          processedCount += 1;
          setOcrProgressText(
            `Memproses OCR (${i + 1} / ${targets.length}): ${item.fileName}`
          );

          setQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? { ...q, status: 'processing', errorMessage: undefined }
                : q
            )
          );
          await updateQueueRecordOcrState(item.id, {
            status: 'processing',
            errorMessage: undefined,
          }).catch(() => {});

          try {
            const blob = await loadFullImageBlob(item.id);
            if (!blob) {
              throw new Error('File gambar tidak ditemukan di penyimpanan lokal.');
            }

            const prepared = await prepareImageForVisionOcr(blob);
            const result = await requestSingleImageOcr({
              imageBase64: prepared.imageBase64,
              mimeType: prepared.mimeType,
              comicType: settings.comicType,
              sourceLanguage: activeProject.translationConfig.sourceLanguage,
              sfxEnabled: settings.sfxEnabled,
            });

            if (!result.ok || !result.layout) {
              throw new Error(
                result.errorMessage ?? 'Gagal menjalankan OCR pada halaman ini.'
              );
            }

            let ocrBlocks: QueueImageItem['blocks'] = result.layout.blocks.map((blk) => ({
              id: blk.id,
              panelId: blk.panelId,
              bubbleId: blk.bubbleId,
              category: blk.category,
              detectedType: blk.detectedType,
              order: blk.order,
              readingOrder: blk.readingOrder,
              bbox: blk.bbox,
              polygon: blk.polygon,
              ocrText: blk.ocrText,
              translatedText: blk.translatedText,
              ...(blk.confidence !== undefined ? { confidence: blk.confidence } : {}),
            }));

            let nonFatalTranslationError: string | undefined;

            if (shouldAutoTranslate && ocrBlocks.length > 0 && !cancelRequestedRef.current) {
              setOcrProgressText(
                `Menerjemahkan (${i + 1} / ${targets.length}): ${item.fileName}`
              );
              const tr = await translateSingleBlocks(
                item.id,
                ocrBlocks,
                settings.comicType,
                latestBlocksByImageId
              );
              if (tr.ok) {
                ocrBlocks = tr.blocks;
              } else {
                translationFailed += 1;
                nonFatalTranslationError = tr.errorMessage;
              }
            }

            latestBlocksByImageId.set(item.id, ocrBlocks);

            setQueue((prev) =>
              prev.map((q) =>
                q.id === item.id
                  ? {
                      ...q,
                      status: 'done',
                      comicType: settings.comicType,
                      errorMessage: nonFatalTranslationError,
                      blocks: ocrBlocks,
                    }
                  : q
              )
            );
            await updateQueueRecordOcrState(item.id, {
              status: 'done',
              comicType: settings.comicType,
              errorMessage: nonFatalTranslationError,
              blocks: ocrBlocks,
            });
            succeeded += 1;
          } catch (err) {
            const errMsg =
              err instanceof Error ? err.message : 'Gagal menjalankan OCR.';
            setQueue((prev) =>
              prev.map((q) =>
                q.id === item.id
                  ? { ...q, status: 'error', errorMessage: errMsg }
                  : q
              )
            );
            await updateQueueRecordOcrState(item.id, {
              status: 'error',
              errorMessage: errMsg,
            }).catch(() => {});
            failed += 1;
          }
        }
      } finally {
        cancelRequestedRef.current = false;
        setIsStoppingBatch(false);
        setIsProcessingOcr(false);
        setOcrProgressText(null);
      }

      return {
        processed: processedCount,
        succeeded,
        failed,
        translationFailed,
        stopped,
      };
    },
    [
      activeProject.translationConfig.sourceLanguage,
      apiConfigSummary.configured,
      isProcessingOcr,
      isTranslating,
      settings.comicType,
      settings.sfxEnabled,
      translateSingleBlocks,
      waitWithCancel,
    ]
  );

  const translateImageById = useCallback(
    async (imageId: string) => {
      if (!apiConfigSummary.configured) {
        return {
          ok: false,
          missingApiConfig: true,
          errorMessage: 'API Key belum dikonfigurasi.',
        };
      }
      const target = queueRef.current.find((q) => q.id === imageId);
      if (!target || target.blocks.length === 0) {
        return { ok: false, errorMessage: 'Belum ada hasil OCR untuk diterjemahkan.' };
      }

      setIsTranslating(true);
      setOcrProgressText(`Menerjemahkan: ${target.fileName}`);
      try {
        const tr = await translateSingleBlocks(
          target.id,
          target.blocks,
          settings.comicType
        );
        if (!tr.ok) {
          return { ok: false, errorMessage: tr.errorMessage };
        }

        setQueue((prev) =>
          prev.map((q) =>
            q.id === target.id
              ? { ...q, errorMessage: undefined, blocks: tr.blocks }
              : q
          )
        );
        await updateQueueRecordOcrState(target.id, {
          status: target.status,
          errorMessage: undefined,
          blocks: tr.blocks,
        });
        return { ok: true };
      } finally {
        setIsTranslating(false);
        setOcrProgressText(null);
      }
    },
    [apiConfigSummary.configured, settings.comicType, translateSingleBlocks]
  );

  const translateQueuePages = useCallback(
    async (options?: { retranslateAll?: boolean; paceDelayMs?: number }) => {
      if (!apiConfigSummary.configured) {
        return {
          processed: 0,
          succeeded: 0,
          failed: 0,
          missingApiConfig: true,
        };
      }
      if (isProcessingOcr || isTranslating) {
        return { processed: 0, succeeded: 0, failed: 0 };
      }

      const targets = queueRef.current.filter((item) => {
        if (item.status !== 'done' || item.blocks.length === 0) return false;
        if (options?.retranslateAll) return true;
        return selectTranslatableBlocks(item.blocks, settings.sfxEnabled).some((inp) => {
          const matched = item.blocks.find(
            (b) => (b.bubbleId || b.id) === inp.bubbleId
          );
          return !matched?.translatedText.trim();
        });
      });

      if (targets.length === 0) {
        return { processed: 0, succeeded: 0, failed: 0 };
      }

      cancelRequestedRef.current = false;
      setIsStoppingBatch(false);
      setIsTranslating(true);
      let processedCount = 0;
      let succeeded = 0;
      let failed = 0;
      let stopped = false;
      const paceDelayMs = options?.paceDelayMs ?? 0;
      const latestBlocksByImageId = new Map<string, QueueImageItem['blocks']>();

      try {
        for (let i = 0; i < targets.length; i++) {
          if (cancelRequestedRef.current) {
            stopped = true;
            break;
          }
          if (i > 0 && paceDelayMs > 0) {
            setOcrProgressText(`Menunggu jeda aman API sebelum menerjemahkan halaman ${i + 1}...`);
            await waitWithCancel(paceDelayMs);
            if (cancelRequestedRef.current) {
              stopped = true;
              break;
            }
          }

          const item = targets[i];
          processedCount += 1;
          setOcrProgressText(
            `Menerjemahkan (${i + 1} / ${targets.length}): ${item.fileName}`
          );
          const tr = await translateSingleBlocks(
            item.id,
            item.blocks,
            settings.comicType,
            latestBlocksByImageId
          );
          if (tr.ok) {
            latestBlocksByImageId.set(item.id, tr.blocks);
            setQueue((prev) =>
              prev.map((q) =>
                q.id === item.id
                  ? { ...q, errorMessage: undefined, blocks: tr.blocks }
                  : q
              )
            );
            await updateQueueRecordOcrState(item.id, {
              status: item.status,
              errorMessage: undefined,
              blocks: tr.blocks,
            });
            succeeded += 1;
          } else {
            const errMsg =
              tr.errorMessage ?? 'Gagal menerjemahkan dialog ke Bahasa Indonesia.';
            setQueue((prev) =>
              prev.map((q) =>
                q.id === item.id ? { ...q, errorMessage: errMsg } : q
              )
            );
            await updateQueueRecordOcrState(item.id, {
              status: item.status,
              errorMessage: errMsg,
            }).catch(() => {});
            failed += 1;
          }
        }
      } finally {
        cancelRequestedRef.current = false;
        setIsStoppingBatch(false);
        setIsTranslating(false);
        setOcrProgressText(null);
      }

      return { processed: processedCount, succeeded, failed, stopped };
    },
    [
      apiConfigSummary.configured,
      isProcessingOcr,
      isTranslating,
      settings.comicType,
      settings.sfxEnabled,
      translateSingleBlocks,
      waitWithCancel,
    ]
  );

  const updateImageBlockText = useCallback(
    async (
      imageId: string,
      blockId: string,
      patch: { ocrText?: string; translatedText?: string }
    ) => {
      const target = queueRef.current.find((q) => q.id === imageId);
      if (!target) return;

      const updatedBlocksForDb = target.blocks.map((blk) =>
        blk.id === blockId ? { ...blk, ...patch } : blk
      );

      setQueue((prev) =>
        prev.map((q) =>
          q.id === imageId ? { ...q, blocks: updatedBlocksForDb } : q
        )
      );

      await updateQueueRecordOcrState(imageId, {
        status: target.status,
        blocks: updatedBlocksForDb,
      }).catch(() => {});
    },
    []
  );

  const updateImageEditorDraft = useCallback(
    async (imageId: string, editorDraft: string) => {
      const target = queueRef.current.find((q) => q.id === imageId);
      if (!target) return;

      setQueue((prev) =>
        prev.map((q) => (q.id === imageId ? { ...q, editorDraft } : q))
      );

      await updateQueueRecordOcrState(imageId, {
        status: target.status,
        editorDraft,
      }).catch(() => {});
    },
    []
  );

  const summarizeQueueToChapterContext = useCallback(async () => {
    if (!apiConfigSummary.configured) {
      return {
        ok: false,
        errorMessage: 'API Key pribadi belum dikonfigurasi di Pengaturan.',
      };
    }
    const dialogues: string[] = [];
    for (const item of queueRef.current) {
      if (item.status !== 'done') continue;
      for (const blk of item.blocks) {
        if (blk.category === 'sfx') continue;
        const text = blk.translatedText.trim() || blk.ocrText.trim();
        if (text) dialogues.push(text);
      }
    }
    if (dialogues.length === 0) {
      return {
        ok: false,
        errorMessage: 'Belum ada dialog hasil OCR/terjemahan di antrean untuk diringkas.',
      };
    }

    setIsSummarizingContext(true);
    try {
      const res = await requestChapterSummary({
        projectName: activeProject.name,
        existingSummary: activeProject.translationConfig.chapterContextSummary,
        dialogues,
      });
      if (res.ok && res.summary) {
        updateActiveProjectTranslationConfig({
          chapterContextEnabled: true,
          chapterContextSummary: res.summary,
        });
      }
      return res;
    } finally {
      setIsSummarizingContext(false);
    }
  }, [
    activeProject.name,
    activeProject.translationConfig.chapterContextSummary,
    apiConfigSummary.configured,
    updateActiveProjectTranslationConfig,
  ]);

  const activeImage =
    queue.length > 0 && activeImageIndex >= 0 && activeImageIndex < queue.length
      ? queue[activeImageIndex]
      : null;

  const processPhase: ProcessPhase =
    queue.length === 0
      ? 'idle'
      : isProcessingOcr || isTranslating || queue.some((q) => q.status === 'processing')
        ? 'processing'
        : queue.every((q) => q.status === 'done')
          ? 'completed'
          : queue.some((q) => q.status === 'error')
            ? 'error'
            : 'ready';

  const statusNote = isHydratingQueue
    ? 'Memuat sesi antrean...'
    : (isProcessingOcr || isTranslating) && ocrProgressText
      ? ocrProgressText
      : queue.length === 0
        ? 'Siap menerima gambar manhwa atau manga.'
        : queue.every((q) => q.status === 'done')
          ? `OCR & pemrosesan selesai untuk ${queue.length} gambar.`
          : `${queue.length} gambar dalam antrean.`;

  return (
    <AppContext.Provider
      value={{
        activeTab,
        setActiveTab,
        settings,
        updateSettings,
        resetLegendSymbols,
        translationStore,
        activeProject,
        activeGenreId,
        effectiveGlossary,
        genreTermCounts,
        migrationError,
        migratedLegacyCount,
        setActiveProject,
        setActiveGenre,
        createProject,
        renameProject,
        deleteProject,
        updateActiveProjectTranslationConfig,
        addGlossaryEntry,
        updateGlossaryEntry,
        deleteGlossaryEntry,
        importGlossaryStore,
        apiConfigSummary,
        setApiConfigSummary,
        sumopodModels,
        isLoadingApiConfig,
        refreshApiConfig,
        queue,
        isHydratingQueue,
        isUploadingImages,
        queueError,
        activeImageIndex,
        activeImage,
        setActiveImageIndex,
        selectImageById,
        goToPrevImage,
        goToNextImage,
        addImagesToQueue,
        removeImageFromQueue,
        moveQueueItem,
        sortQueueByNaturalName,
        clearQueue,
        isProcessingOcr,
        isTranslating,
        isStoppingBatch,
        isSummarizingContext,
        ocrProgressText,
        stopBatchProcess,
        startQueueOcr,
        translateImageById,
        translateQueuePages,
        updateImageBlockText,
        updateImageEditorDraft,
        summarizeQueueToChapterContext,
        processPhase,
        statusNote,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp harus digunakan di dalam AppProvider.');
  }
  return context;
}
