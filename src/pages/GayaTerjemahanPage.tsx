import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  BookMarked,
  Check,
  Download,
  FolderPlus,
  Loader2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  GENRE_CATEGORIES,
  GLOBAL_PROJECT_ID,
  KOREAN_HONORIFIC_OPTIONS,
  LANGUAGE_NUANCE_OPTIONS,
  PRONOUN_STYLE_OPTIONS,
  TRANSLATION_STYLE_OPTIONS,
} from '../constants/translationDefaults';
import { useApp } from '../context/AppContext';
import type { SourceLanguage } from '../types/miluna';
import type {
  GenreId,
  GlossaryScope,
  KoreanHonorificMapping,
  KoreanHonorificMode,
  LanguageNuanceId,
  PronounStyleId,
  ScopedGlossaryEntry,
  TranslationStyleId,
} from '../types/translation';
import {
  buildGlossaryJsonExport,
  parseAndValidateGlossaryImportJson,
  type ImportDuplicateStrategy,
  type ParsedGlossaryImport,
} from '../utils/glossaryEngine';

type SubSectionTab = 'gaya' | 'glosarium';
type GlossaryViewMode = GlossaryScope | 'effective';

const SCOPE_LABELS: Record<GlossaryScope, string> = {
  project_genre: 'Project & Genre Aktif (Prioritas 1)',
  project: 'Khusus Project Ini (Prioritas 2)',
  genre: 'Khusus Genre Ini (Prioritas 3)',
  global: 'Umum / KHUSUS SEMUA (Prioritas 4)',
};

const SCOPE_SHORT_LABELS: Record<GlossaryScope, string> = {
  project_genre: 'Project & Genre',
  project: 'Project',
  genre: 'Genre',
  global: 'KHUSUS SEMUA',
};

export function GayaTerjemahanPage() {
  const {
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
    queue,
    isSummarizingContext,
    summarizeQueueToChapterContext,
  } = useApp();

  const [subTab, setSubTab] = useState<SubSectionTab>('gaya');
  const [instructionSavedToast, setInstructionSavedToast] = useState(false);
  const [summaryNotice, setSummaryNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Korean custom honorific add state
  const [newHonorificTerm, setNewHonorificTerm] = useState('');
  const [newHonorificEq, setNewHonorificEq] = useState('');

  // Project management UI state
  const [showNewProjectForm, setShowNewProjectForm] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [isRenamingProject, setIsRenamingProject] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteProject, setConfirmDeleteProject] = useState(false);
  const [projectNotice, setProjectNotice] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);

  // Glossary scope & filter state
  const isGlobalSelected = activeProject.id === GLOBAL_PROJECT_ID;
  const [addScope, setAddScope] = useState<GlossaryScope>(
    isGlobalSelected ? 'global' : 'project_genre'
  );
  const [viewFilter, setViewFilter] = useState<GlossaryViewMode>('effective');
  const [searchQuery, setSearchQuery] = useState('');

  // Add / Edit glossary entry state
  const [newSourceTerm, setNewSourceTerm] = useState('');
  const [newTargetTerm, setNewTargetTerm] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [entryNotice, setEntryNotice] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);

  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editSourceDraft, setEditSourceDraft] = useState('');
  const [editTargetDraft, setEditTargetDraft] = useState('');
  const [editNotesDraft, setEditNotesDraft] = useState('');

  // JSON Import / Export state
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingImport, setPendingImport] = useState<{
    fileName: string;
    parsed: ParsedGlossaryImport;
  } | null>(null);
  const [duplicateStrategy, setDuplicateStrategy] =
    useState<ImportDuplicateStrategy>('skip');
  const [importNotice, setImportNotice] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);

  const config = activeProject.translationConfig;
  const activeGenreLabel =
    GENRE_CATEGORIES.find((g) => g.id === activeGenreId)?.label ?? 'Romance Modern';

  const handleProjectSwitch = (projectId: string) => {
    setActiveProject(projectId);
    setConfirmDeleteProject(false);
    setIsRenamingProject(false);
    setProjectNotice(null);
    if (projectId === GLOBAL_PROJECT_ID && (addScope === 'project' || addScope === 'project_genre')) {
      setAddScope('global');
    } else if (projectId !== GLOBAL_PROJECT_ID && addScope === 'global') {
      setAddScope('project_genre');
    }
  };

  const handleCreateProject = (e: FormEvent) => {
    e.preventDefault();
    const res = createProject(newProjectName, activeGenreId);
    if (!res.ok) {
      setProjectNotice({ type: 'error', text: res.errorMessage ?? 'Gagal membuat project.' });
      return;
    }
    setNewProjectName('');
    setShowNewProjectForm(false);
    setAddScope('project_genre');
    setProjectNotice({
      type: 'success',
      text: `Project "${res.project?.name}" dibuat dan aktif.`,
    });
  };

  const handleRenameProject = (e: FormEvent) => {
    e.preventDefault();
    const res = renameProject(activeProject.id, renameDraft);
    if (!res.ok) {
      setProjectNotice({ type: 'error', text: res.errorMessage ?? 'Gagal mengubah nama.' });
      return;
    }
    setIsRenamingProject(false);
    setProjectNotice({ type: 'success', text: 'Nama project berhasil diperbarui.' });
  };

  const handleDeleteProject = () => {
    const targetName = activeProject.name;
    const res = deleteProject(activeProject.id);
    if (!res.ok) {
      setProjectNotice({ type: 'error', text: res.errorMessage ?? 'Gagal menghapus project.' });
      return;
    }
    setConfirmDeleteProject(false);
    setProjectNotice({ type: 'success', text: `Project "${targetName}" dihapus.` });
  };

  const handleAddHonorificMapping = () => {
    const term = newHonorificTerm.trim();
    const equivalent = newHonorificEq.trim();
    if (!term || !equivalent) return;

    const exists = config.koreanHonorificMappings.some(
      (m) => m.term.trim().toLowerCase() === term.toLowerCase()
    );
    const nextMappings: KoreanHonorificMapping[] = exists
      ? config.koreanHonorificMappings.map((m) =>
          m.term.trim().toLowerCase() === term.toLowerCase() ? { ...m, equivalent } : m
        )
      : [
          ...config.koreanHonorificMappings,
          { id: `kh_${Date.now()}`, term, equivalent },
        ];
    updateActiveProjectTranslationConfig({ koreanHonorificMappings: nextMappings });
    setNewHonorificTerm('');
    setNewHonorificEq('');
  };

  const handleUpdateHonorificEquivalent = (id: string, equivalent: string) => {
    updateActiveProjectTranslationConfig({
      koreanHonorificMappings: config.koreanHonorificMappings.map((m) =>
        m.id === id ? { ...m, equivalent } : m
      ),
    });
  };

  const handleDeleteHonorificMapping = (id: string) => {
    updateActiveProjectTranslationConfig({
      koreanHonorificMappings: config.koreanHonorificMappings.filter((m) => m.id !== id),
    });
  };

  const handleSaveInstructionsClick = () => {
    updateActiveProjectTranslationConfig({
      additionalInstructions: config.additionalInstructions,
    });
    setInstructionSavedToast(true);
    setTimeout(() => setInstructionSavedToast(false), 1800);
  };

  const handleAddEntry = (e: FormEvent) => {
    e.preventDefault();
    setEntryNotice(null);
    const res = addGlossaryEntry({
      scope: isGlobalSelected && addScope !== 'genre' ? 'global' : addScope,
      genreId: activeGenreId,
      sourceTerm: newSourceTerm,
      targetTerm: newTargetTerm,
      notes: newNotes,
    });
    if (!res.ok) {
      setEntryNotice({ type: 'error', text: res.errorMessage ?? 'Gagal menambahkan istilah.' });
      return;
    }
    setNewSourceTerm('');
    setNewTargetTerm('');
    setNewNotes('');
    setEntryNotice({ type: 'success', text: 'Istilah tersimpan ke glosarium.' });
  };

  const startEditEntry = (entry: ScopedGlossaryEntry) => {
    setEditingEntryId(entry.id);
    setEditSourceDraft(entry.sourceTerm);
    setEditTargetDraft(entry.targetTerm);
    setEditNotesDraft(entry.notes ?? '');
  };

  const handleSaveEditEntry = (id: string) => {
    const res = updateGlossaryEntry(id, {
      sourceTerm: editSourceDraft,
      targetTerm: editTargetDraft,
      notes: editNotesDraft,
    });
    if (!res.ok) {
      setEntryNotice({ type: 'error', text: res.errorMessage ?? 'Gagal menyimpan perubahan.' });
      return;
    }
    setEditingEntryId(null);
    setEntryNotice({ type: 'success', text: 'Istilah berhasil diperbarui.' });
  };

  const handleExportJson = (onlyCurrentProject: boolean) => {
    const payload = buildGlossaryJsonExport(
      translationStore,
      onlyCurrentProject ? activeProject.id : undefined
    );
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = onlyCurrentProject
      ? `miluna-glosarium-${activeProject.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`
      : 'miluna-glosarium-semua-project.json';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    setImportNotice(null);
    setPendingImport(null);
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const validation = parseAndValidateGlossaryImportJson(text, translationStore);
      if (!validation.ok) {
        setImportNotice({ type: 'error', text: validation.errorMessage });
        return;
      }
      setPendingImport({
        fileName: file.name,
        parsed: validation.data,
      });
    } catch {
      setImportNotice({
        type: 'error',
        text: 'File JSON gagal dibaca. Pastikan file tidak rusak dan berformat JSON valid.',
      });
    }
  };

  const handleConfirmImport = () => {
    if (!pendingImport) return;
    const result = importGlossaryStore(pendingImport.parsed, duplicateStrategy);
    setPendingImport(null);
    setImportNotice({
      type: 'success',
      text: `Impor selesai: ${result.addedEntries} istilah baru ditambahkan, ${result.updatedEntries} diperbarui, ${result.skippedEntries} duplikat dilewati, ${result.addedProjects} project baru ditambahkan.`,
    });
  };

  const scopedEntriesForList = useMemo(() => {
    if (viewFilter === 'effective') return [];
    const q = searchQuery.trim().toLowerCase();
    return translationStore.entries.filter((entry) => {
      if (viewFilter === 'project_genre') {
        if (
          entry.scope !== 'project_genre' ||
          entry.projectId !== activeProject.id ||
          entry.genreId !== activeGenreId
        ) {
          return false;
        }
      } else if (viewFilter === 'project') {
        if (entry.scope !== 'project' || entry.projectId !== activeProject.id) {
          return false;
        }
      } else if (viewFilter === 'genre') {
        if (entry.scope !== 'genre' || entry.genreId !== activeGenreId) {
          return false;
        }
      } else if (viewFilter === 'global') {
        if (entry.scope !== 'global') {
          return false;
        }
      }

      if (!q) return true;
      return (
        entry.sourceTerm.toLowerCase().includes(q) ||
        entry.targetTerm.toLowerCase().includes(q) ||
        (entry.notes?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [
    activeGenreId,
    activeProject.id,
    searchQuery,
    translationStore.entries,
    viewFilter,
  ]);

  const filteredEffectiveGlossary = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return effectiveGlossary;
    return effectiveGlossary.filter(
      (item) =>
        item.sourceTerm.toLowerCase().includes(q) ||
        item.targetTerm.toLowerCase().includes(q) ||
        (item.notes?.toLowerCase().includes(q) ?? false)
    );
  }, [effectiveGlossary, searchQuery]);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <section
        className="flex flex-col gap-3 border-b pb-5 sm:flex-row sm:items-end sm:justify-between"
        style={{ borderColor: 'var(--miluna-border)' }}
      >
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--miluna-ink)] sm:text-3xl">
            Gaya Terjemahan &amp; Glosarium
          </h1>
          <p className="mt-1 text-sm text-[var(--miluna-ink-muted)]">
            Atur gaya bahasa Indonesia, panggilan Korea, konteks antarchapter, dan glosarium per Project serta Genre tanpa mengubah fungsi OCR.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Bagian Gaya Terjemahan dan Glosarium"
          className="grid grid-cols-2 gap-1 self-start rounded-xl border bg-[var(--miluna-surface)] p-1 sm:self-auto"
          style={{ borderColor: 'var(--miluna-border)' }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'gaya'}
            onClick={() => setSubTab('gaya')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium whitespace-nowrap transition-colors sm:text-sm ${
              subTab === 'gaya'
                ? 'bg-[var(--miluna-bg)] text-[var(--miluna-pink-text)] shadow-xs'
                : 'text-[var(--miluna-ink-muted)] hover:text-[var(--miluna-ink)]'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Gaya Terjemahan</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'glosarium'}
            onClick={() => setSubTab('glosarium')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium whitespace-nowrap transition-colors sm:text-sm ${
              subTab === 'glosarium'
                ? 'bg-[var(--miluna-bg)] text-[var(--miluna-pink-text)] shadow-xs'
                : 'text-[var(--miluna-ink-muted)] hover:text-[var(--miluna-ink)]'
            }`}
          >
            <BookMarked className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Glosarium ({effectiveGlossary.length})</span>
          </button>
        </div>
      </section>

      {migrationError && (
        <div
          role="alert"
          className="rounded-xl border bg-[var(--miluna-error-bg)] px-4 py-3 text-xs text-[var(--miluna-error-text)] sm:text-sm"
          style={{ borderColor: '#f3c6cf' }}
        >
          {migrationError}
        </div>
      )}

      {migratedLegacyCount > 0 && !migrationError && (
        <div
          role="status"
          className="rounded-xl border bg-[var(--miluna-blue-50)] px-4 py-2.5 text-xs text-[var(--miluna-blue-text)] sm:text-sm"
          style={{ borderColor: 'var(--miluna-blue-200)' }}
        >
          {migratedLegacyCount} istilah glosarium lama berhasil dimigrasikan ke kategori umum KHUSUS SEMUA tanpa menghapus data lama.
        </div>
      )}

      {/* Bar Konteks Project & Genre Aktif */}
      <section
        aria-label="Konteks Project Aktif"
        className="flex flex-col gap-3 rounded-2xl border bg-[var(--miluna-pink-50)]/60 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
        style={{ borderColor: 'var(--miluna-pink-200)' }}
      >
        <div className="space-y-0.5">
          <p className="text-xs font-medium text-[var(--miluna-pink-text)]">
            Konteks Aktif Saat Ini
          </p>
          <p className="text-sm font-semibold text-[var(--miluna-ink)]">
            {activeProject.name} · {activeGenreLabel}
          </p>
          <p className="text-xs text-[var(--miluna-ink-muted)]">
            Pengaturan gaya terjemahan &amp; konteks antarchapter terisolasi per Project agar tidak tercampur.
          </p>
        </div>

        <div className="flex flex-col gap-1.5 sm:min-w-[230px]">
          <label
            htmlFor="active-project-quick-select"
            className="text-xs font-medium text-[var(--miluna-ink-muted)]"
          >
            Ganti Project Aktif
          </label>
          <select
            id="active-project-quick-select"
            value={activeProject.id}
            onChange={(e) => handleProjectSwitch(e.target.value)}
            className="min-h-[38px] rounded-xl border bg-[var(--miluna-bg)] px-3 text-xs font-medium text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none sm:text-sm"
            style={{ borderColor: 'var(--miluna-border-strong)' }}
          >
            {translationStore.projects.map((proj) => (
              <option key={proj.id} value={proj.id}>
                {proj.name}
              </option>
            ))}
          </select>
        </div>
      </section>

      {subTab === 'gaya' ? (
        <div
          className="divide-y rounded-2xl border bg-[var(--miluna-bg)]"
          style={{ borderColor: 'var(--miluna-border)' }}
        >
          {/* 1. Bahasa Sumber */}
          <section className="p-5 sm:p-6" style={{ borderColor: 'var(--miluna-border)' }}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <label
                  htmlFor="source-language-select"
                  className="font-display block text-base font-semibold text-[var(--miluna-ink)]"
                >
                  Bahasa Sumber
                </label>
                <p className="mt-0.5 text-xs text-[var(--miluna-ink-muted)] sm:text-sm">
                  Digunakan saat membaca teks komik (OCR) dan menerjemahkan ke Bahasa Indonesia.
                </p>
              </div>

              <select
                id="source-language-select"
                value={config.sourceLanguage}
                onChange={(e) =>
                  updateActiveProjectTranslationConfig({
                    sourceLanguage: e.target.value as SourceLanguage,
                  })
                }
                className="min-h-[42px] w-full rounded-xl border bg-[var(--miluna-canvas)] px-3.5 text-sm text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none sm:w-64 sm:shrink-0"
                style={{ borderColor: 'var(--miluna-border-strong)' }}
              >
                <option value="auto">Otomatis (Korea &amp; Inggris)</option>
                <option value="ko">Korea</option>
                <option value="en">Inggris</option>
              </select>
            </div>
          </section>

          {/* 2. Gaya Terjemahan Indonesia */}
          <section className="space-y-3 p-5 sm:p-6" style={{ borderColor: 'var(--miluna-border)' }}>
            <div>
              <h2 className="font-display text-base font-semibold text-[var(--miluna-ink)]">
                Gaya Terjemahan Indonesia
              </h2>
              <p className="mt-0.5 text-xs text-[var(--miluna-ink-muted)] sm:text-sm">
                Pilih gaya kalimat yang paling sesuai dengan nuansa cerita pada Project &ldquo;{activeProject.name}&rdquo;.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {TRANSLATION_STYLE_OPTIONS.map((opt) => {
                const active = config.translationStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      updateActiveProjectTranslationConfig({
                        translationStyle: opt.id as TranslationStyleId,
                      })
                    }
                    className={`rounded-xl border p-3.5 text-left transition-colors ${
                      active
                        ? 'border-[var(--miluna-pink-500)] bg-[var(--miluna-pink-50)]'
                        : 'bg-[var(--miluna-canvas)] hover:bg-[var(--miluna-surface)]'
                    }`}
                    style={active ? undefined : { borderColor: 'var(--miluna-border)' }}
                  >
                    <p
                      className={`text-xs font-semibold sm:text-sm ${
                        active ? 'text-[var(--miluna-pink-text)]' : 'text-[var(--miluna-ink)]'
                      }`}
                    >
                      {opt.label}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--miluna-ink-muted)]">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>

            {config.translationStyle === 'custom' && (
              <div className="space-y-1.5 pt-1">
                <label
                  htmlFor="custom-style-desc"
                  className="block text-xs font-medium text-[var(--miluna-ink)]"
                >
                  Deskripsi Gaya Terjemahan Custom
                </label>
                <input
                  id="custom-style-desc"
                  type="text"
                  maxLength={240}
                  value={config.customTranslationStyleDesc}
                  onChange={(e) =>
                    updateActiveProjectTranslationConfig({
                      customTranslationStyleDesc: e.target.value,
                    })
                  }
                  placeholder="Contoh: Puitis ringan dengan dialog romantis yang tidak klise"
                  className="min-h-[42px] w-full rounded-xl border bg-[var(--miluna-canvas)] px-3.5 text-xs text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none sm:text-sm"
                  style={{ borderColor: 'var(--miluna-border-strong)' }}
                />
              </div>
            )}
          </section>

          {/* 3. Gaya Kata Ganti */}
          <section className="space-y-3 p-5 sm:p-6" style={{ borderColor: 'var(--miluna-border)' }}>
            <div>
              <h2 className="font-display text-base font-semibold text-[var(--miluna-ink)]">
                Gaya Kata Ganti
              </h2>
              <p className="mt-0.5 text-xs text-[var(--miluna-ink-muted)] sm:text-sm">
                Menjaga konsistensi sapaan orang pertama dan kedua di sepanjang percakapan.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {PRONOUN_STYLE_OPTIONS.map((opt) => {
                const active = config.pronounStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      updateActiveProjectTranslationConfig({
                        pronounStyle: opt.id as PronounStyleId,
                      })
                    }
                    className={`rounded-xl border p-3.5 text-left transition-colors ${
                      active
                        ? 'border-[var(--miluna-pink-500)] bg-[var(--miluna-pink-50)]'
                        : 'bg-[var(--miluna-canvas)] hover:bg-[var(--miluna-surface)]'
                    }`}
                    style={active ? undefined : { borderColor: 'var(--miluna-border)' }}
                  >
                    <p
                      className={`text-xs font-semibold sm:text-sm ${
                        active ? 'text-[var(--miluna-pink-text)]' : 'text-[var(--miluna-ink)]'
                      }`}
                    >
                      {opt.label}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--miluna-ink-muted)]">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>

            {config.pronounStyle === 'custom' && (
              <div className="space-y-1.5 pt-1">
                <label
                  htmlFor="custom-pronoun-input"
                  className="block text-xs font-medium text-[var(--miluna-ink)]"
                >
                  Pasangan Kata Ganti Custom
                </label>
                <input
                  id="custom-pronoun-input"
                  type="text"
                  maxLength={120}
                  value={config.customPronouns}
                  onChange={(e) =>
                    updateActiveProjectTranslationConfig({ customPronouns: e.target.value })
                  }
                  placeholder="Contoh: Gue–Lo untuk sahabat, Saya–Anda untuk atasan"
                  className="min-h-[42px] w-full rounded-xl border bg-[var(--miluna-canvas)] px-3.5 text-xs text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none sm:text-sm"
                  style={{ borderColor: 'var(--miluna-border-strong)' }}
                />
              </div>
            )}
          </section>

          {/* 4. Panggilan Korea */}
          <section className="space-y-3 p-5 sm:p-6" style={{ borderColor: 'var(--miluna-border)' }}>
            <div>
              <h2 className="font-display text-base font-semibold text-[var(--miluna-ink)]">
                Panggilan Korea
              </h2>
              <p className="mt-0.5 text-xs text-[var(--miluna-ink-muted)] sm:text-sm">
                Tentukan apakah sapaan Korea dipertahankan atau diadaptasi ke Bahasa Indonesia dengan mempertimbangkan usia, gender, hubungan, kedekatan, dan situasi adegan.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {KOREAN_HONORIFIC_OPTIONS.map((opt) => {
                const active = config.koreanHonorificMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      updateActiveProjectTranslationConfig({
                        koreanHonorificMode: opt.id as KoreanHonorificMode,
                      })
                    }
                    className={`rounded-xl border p-3.5 text-left transition-colors ${
                      active
                        ? 'border-[var(--miluna-pink-500)] bg-[var(--miluna-pink-50)]'
                        : 'bg-[var(--miluna-canvas)] hover:bg-[var(--miluna-surface)]'
                    }`}
                    style={active ? undefined : { borderColor: 'var(--miluna-border)' }}
                  >
                    <p
                      className={`text-xs font-semibold sm:text-sm ${
                        active ? 'text-[var(--miluna-pink-text)]' : 'text-[var(--miluna-ink)]'
                      }`}
                    >
                      {opt.label}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--miluna-ink-muted)]">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>

            {config.koreanHonorificMode === 'custom' && (
              <div
                className="space-y-3 rounded-xl border bg-[var(--miluna-canvas)] p-4"
                style={{ borderColor: 'var(--miluna-border)' }}
              >
                <p className="text-xs font-medium text-[var(--miluna-ink)]">
                  Padanan Panggilan Khusus (berlaku untuk Project ini)
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {config.koreanHonorificMappings.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center gap-2 rounded-lg border bg-[var(--miluna-bg)] px-3 py-1.5"
                      style={{ borderColor: 'var(--miluna-border)' }}
                    >
                      <span className="min-w-[72px] text-xs font-semibold text-[var(--miluna-ink)]">
                        {m.term}
                      </span>
                      <span className="text-xs text-[var(--miluna-ink-subtle)]" aria-hidden="true">
                        →
                      </span>
                      <input
                        type="text"
                        aria-label={`Padanan untuk ${m.term}`}
                        value={m.equivalent}
                        maxLength={40}
                        onChange={(e) =>
                          handleUpdateHonorificEquivalent(m.id, e.target.value)
                        }
                        className="min-w-0 flex-1 bg-transparent text-xs font-medium text-[var(--miluna-pink-text)] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleDeleteHonorificMapping(m.id)}
                        aria-label={`Hapus panggilan ${m.term}`}
                        className="rounded p-1 text-[var(--miluna-ink-subtle)] hover:text-[var(--miluna-error-text)]"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={newHonorificTerm}
                    onChange={(e) => setNewHonorificTerm(e.target.value)}
                    placeholder="Panggilan (mis. Unnie)"
                    maxLength={40}
                    className="min-h-[36px] flex-1 rounded-lg border bg-[var(--miluna-bg)] px-3 text-xs text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none"
                    style={{ borderColor: 'var(--miluna-border-strong)' }}
                  />
                  <input
                    type="text"
                    value={newHonorificEq}
                    onChange={(e) => setNewHonorificEq(e.target.value)}
                    placeholder="Padanan (mis. Kak)"
                    maxLength={40}
                    className="min-h-[36px] flex-1 rounded-lg border bg-[var(--miluna-bg)] px-3 text-xs text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none"
                    style={{ borderColor: 'var(--miluna-border-strong)' }}
                  />
                  <button
                    type="button"
                    onClick={handleAddHonorificMapping}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border bg-[var(--miluna-bg)] px-3 text-xs font-medium text-[var(--miluna-ink)] hover:bg-[var(--miluna-pink-50)]"
                    style={{ borderColor: 'var(--miluna-border-strong)' }}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tambah</span>
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* 5. Nuansa Bahasa */}
          <section className="space-y-3 p-5 sm:p-6" style={{ borderColor: 'var(--miluna-border)' }}>
            <div>
              <h2 className="font-display text-base font-semibold text-[var(--miluna-ink)]">
                Nuansa Bahasa
              </h2>
              <p className="mt-0.5 text-xs text-[var(--miluna-ink-muted)] sm:text-sm">
                Menentukan ritme dan kehalusan diksi dalam dialog terjemahan.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {LANGUAGE_NUANCE_OPTIONS.map((opt) => {
                const active = config.languageNuance === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      updateActiveProjectTranslationConfig({
                        languageNuance: opt.id as LanguageNuanceId,
                      })
                    }
                    className={`rounded-xl border p-3.5 text-left transition-colors ${
                      active
                        ? 'border-[var(--miluna-pink-500)] bg-[var(--miluna-pink-50)]'
                        : 'bg-[var(--miluna-canvas)] hover:bg-[var(--miluna-surface)]'
                    }`}
                    style={active ? undefined : { borderColor: 'var(--miluna-border)' }}
                  >
                    <p
                      className={`text-xs font-semibold sm:text-sm ${
                        active ? 'text-[var(--miluna-pink-text)]' : 'text-[var(--miluna-ink)]'
                      }`}
                    >
                      {opt.label}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--miluna-ink-muted)]">
                      {opt.description}
                    </p>
                  </button>
                );
              })}
            </div>

            {config.languageNuance === 'custom' && (
              <div className="space-y-1.5 pt-1">
                <label
                  htmlFor="custom-nuance-input"
                  className="block text-xs font-medium text-[var(--miluna-ink)]"
                >
                  Deskripsi Nuansa Bahasa Custom
                </label>
                <input
                  id="custom-nuance-input"
                  type="text"
                  maxLength={240}
                  value={config.customLanguageNuance}
                  onChange={(e) =>
                    updateActiveProjectTranslationConfig({
                      customLanguageNuance: e.target.value,
                    })
                  }
                  placeholder="Contoh: Dialog aristokrat sopan namun menyiratkan sindiran halus"
                  className="min-h-[42px] w-full rounded-xl border bg-[var(--miluna-canvas)] px-3.5 text-xs text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none sm:text-sm"
                  style={{ borderColor: 'var(--miluna-border-strong)' }}
                />
              </div>
            )}
          </section>

          {/* 6. Instruksi Tambahan */}
          <section className="space-y-3 p-5 sm:p-6" style={{ borderColor: 'var(--miluna-border)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-[var(--miluna-ink)]">
                  Instruksi Tambahan
                </h2>
                <p className="mt-0.5 text-xs text-[var(--miluna-ink-muted)] sm:text-sm">
                  Arahan khusus tambahan untuk penerjemahan pada Project &ldquo;{activeProject.name}&rdquo;.
                </p>
              </div>
              <span className="tabular-nums text-xs text-[var(--miluna-ink-muted)]">
                {config.additionalInstructions.length} / 1200 karakter
              </span>
            </div>

            <textarea
              aria-label="Instruksi tambahan penerjemahan"
              rows={3}
              maxLength={1200}
              value={config.additionalInstructions}
              onChange={(e) =>
                updateActiveProjectTranslationConfig({
                  additionalInstructions: e.target.value,
                })
              }
              placeholder="Contoh: Pertahankan panggilan kehormatan bangsawan seperti 'Yang Mulia', hindari bahasa gaul Jakarta berlebihan."
              className="w-full resize-y rounded-xl border bg-[var(--miluna-canvas)] p-3.5 text-xs leading-relaxed text-[var(--miluna-ink)] placeholder:text-[var(--miluna-ink-subtle)] focus:border-[var(--miluna-pink-500)] focus:outline-none sm:text-sm"
              style={{ borderColor: 'var(--miluna-border-strong)' }}
            />

            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-[var(--miluna-ink-subtle)]">
                Perubahan otomatis tersimpan ke Project aktif.
              </span>
              <button
                type="button"
                onClick={handleSaveInstructionsClick}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[var(--miluna-pink-500)] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--miluna-pink-600)]"
              >
                {instructionSavedToast && <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>{instructionSavedToast ? 'Tersimpan' : 'Simpan Instruksi'}</span>
              </button>
            </div>
          </section>

          {/* 7. Konteks Antarchapter */}
          <section className="space-y-3 p-5 sm:p-6" style={{ borderColor: 'var(--miluna-border)' }}>
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <h2 className="font-display text-base font-semibold text-[var(--miluna-ink)]">
                  Konteks Antarchapter
                </h2>
                <p className="text-xs leading-relaxed text-[var(--miluna-ink-muted)] sm:text-sm">
                  Menjaga konsistensi hubungan karakter, pilihan panggilan, istilah penting, kejadian utama, dan perubahan suasana antarhalaman pada Project &ldquo;{activeProject.name}&rdquo; tanpa tercampur ke Project lain.
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={config.chapterContextEnabled}
                aria-label="Aktifkan konteks antarchapter"
                onClick={() =>
                  updateActiveProjectTranslationConfig({
                    chapterContextEnabled: !config.chapterContextEnabled,
                  })
                }
                className={`inline-flex min-h-[38px] min-w-[76px] items-center justify-center rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  config.chapterContextEnabled
                    ? 'border-[var(--miluna-pink-500)] bg-[var(--miluna-pink-500)] text-white'
                    : 'border-[var(--miluna-border-strong)] bg-[var(--miluna-surface)] text-[var(--miluna-ink-muted)]'
                }`}
              >
                {config.chapterContextEnabled ? 'ON' : 'OFF'}
              </button>
            </div>

            {config.chapterContextEnabled && (
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="chapter-context-summary"
                    className="block text-xs font-medium text-[var(--miluna-ink)]"
                  >
                    Ringkasan Konteks Cerita Project Ini
                  </label>
                  <button
                    type="button"
                    disabled={
                      isSummarizingContext ||
                      !queue.some((q) => q.status === 'done' && q.blocks.length > 0)
                    }
                    onClick={async () => {
                      setSummaryNotice(null);
                      const res = await summarizeQueueToChapterContext();
                      if (res.ok) {
                        setSummaryNotice({
                          type: 'success',
                          text: 'Ringkasan konteks antarchapter berhasil diperbarui dari dialog antrean.',
                        });
                      } else {
                        setSummaryNotice({
                          type: 'error',
                          text: res.errorMessage ?? 'Gagal meringkas konteks dari antrean.',
                        });
                      }
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border bg-[var(--miluna-lavender-50)] px-3 py-1 text-xs font-medium text-[var(--miluna-lavender-text)] whitespace-nowrap transition-colors hover:bg-[var(--miluna-lavender-100)] disabled:cursor-not-allowed disabled:opacity-45"
                    style={{ borderColor: 'var(--miluna-lavender-200)' }}
                  >
                    {isSummarizingContext && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    )}
                    <span>
                      {isSummarizingContext ? 'Meringkas...' : 'Ringkas dari Antrean'}
                    </span>
                  </button>
                </div>
                <textarea
                  id="chapter-context-summary"
                  rows={4}
                  maxLength={2000}
                  value={config.chapterContextSummary}
                  onChange={(e) =>
                    updateActiveProjectTranslationConfig({
                      chapterContextSummary: e.target.value,
                    })
                  }
                  placeholder="Catat hubungan karakter (mis. Hana memanggil Taejoon 'Pak Direktur' di kantor tapi 'Taejoon' saat berdua), peristiwa penting chapter sebelumnya, atau pergeseran suasana hubungan."
                  className="w-full resize-y rounded-xl border bg-[var(--miluna-canvas)] p-3.5 text-xs leading-relaxed text-[var(--miluna-ink)] placeholder:text-[var(--miluna-ink-subtle)] focus:border-[var(--miluna-pink-500)] focus:outline-none sm:text-sm"
                  style={{ borderColor: 'var(--miluna-border-strong)' }}
                />
                {summaryNotice && (
                  <p
                    role={summaryNotice.type === 'error' ? 'alert' : 'status'}
                    className={`text-xs ${
                      summaryNotice.type === 'error'
                        ? 'text-[var(--miluna-error-text)]'
                        : 'text-[var(--miluna-success-text)]'
                    }`}
                  >
                    {summaryNotice.text}
                  </p>
                )}
                <p className="text-xs text-[var(--miluna-ink-subtle)]">
                  {config.chapterContextSummary.length} / 2000 karakter · Hanya dikirim saat Konteks Antarchapter berstatus ON.
                </p>
              </div>
            )}
          </section>

          {/* 8. Standar Kualitas Terjemahan MILUNA */}
          <section
            className="space-y-2.5 bg-[var(--miluna-lavender-50)]/60 p-5 sm:p-6"
            style={{ borderColor: 'var(--miluna-border)' }}
          >
            <h2 className="font-display text-base font-semibold text-[var(--miluna-lavender-text)]">
              Standar Kualitas Terjemahan MILUNA
            </h2>
            <ul className="list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-[var(--miluna-ink-muted)] sm:text-sm">
              <li>Bahasa Indonesia terasa natural dan wajar diucapkan karakter manusia, tidak kaku seperti terjemahan mesin.</li>
              <li>Peka terhadap hubungan antartokoh, tingkat keakraban, dan perubahan emosi di setiap panel.</li>
              <li>Menghormati keutuhan satu balon percakapan sebagai satu blok makna utuh tanpa mencampur balon berbeda.</li>
              <li>Mengikuti prioritas glosarium aktif serta tidak menambahkan atau mengarang teks di luar dialog sumber.</li>
            </ul>
          </section>
        </div>
      ) : (
        <div className="space-y-6">
          {/* B1. Kelola Project & Ekspor / Impor JSON */}
          <section
            aria-label="Kelola Project Glosarium"
            className="space-y-4 rounded-2xl border bg-[var(--miluna-bg)] p-5 sm:p-6"
            style={{ borderColor: 'var(--miluna-border)' }}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-base font-semibold text-[var(--miluna-ink)]">
                  Daftar Project Glosarium
                </h2>
                <p className="mt-0.5 text-xs text-[var(--miluna-ink-muted)] sm:text-sm">
                  Pisahkan istilah tiap judul komik. Istilah di &ldquo;KHUSUS SEMUA&rdquo; berlaku sebagai cadangan umum di semua Project.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowNewProjectForm((v) => !v);
                    setProjectNotice(null);
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[var(--miluna-pink-500)] px-3.5 py-1.5 text-xs font-medium text-white whitespace-nowrap hover:bg-[var(--miluna-pink-600)]"
                >
                  <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Project Baru</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleExportJson(true)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border bg-[var(--miluna-bg)] px-3 py-1.5 text-xs font-medium text-[var(--miluna-ink)] whitespace-nowrap hover:bg-[var(--miluna-surface)]"
                  style={{ borderColor: 'var(--miluna-border-strong)' }}
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Ekspor Project</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleExportJson(false)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border bg-[var(--miluna-bg)] px-3 py-1.5 text-xs font-medium text-[var(--miluna-ink)] whitespace-nowrap hover:bg-[var(--miluna-surface)]"
                  style={{ borderColor: 'var(--miluna-border-strong)' }}
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Ekspor Semua</span>
                </button>

                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportFileSelected}
                  className="sr-only"
                  aria-label="Pilih file JSON glosarium"
                />
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border bg-[var(--miluna-lavender-50)] px-3 py-1.5 text-xs font-medium text-[var(--miluna-lavender-text)] whitespace-nowrap hover:bg-[var(--miluna-lavender-100)]"
                  style={{ borderColor: 'var(--miluna-lavender-200)' }}
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Impor JSON</span>
                </button>
              </div>
            </div>

            {/* Daftar Tombol Project */}
            <div className="flex flex-wrap gap-2">
              {translationStore.projects.map((proj) => {
                const isSelected = proj.id === activeProject.id;
                return (
                  <button
                    key={proj.id}
                    type="button"
                    onClick={() => handleProjectSwitch(proj.id)}
                    className={`rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors sm:text-sm ${
                      isSelected
                        ? 'border-[var(--miluna-pink-500)] bg-[var(--miluna-pink-50)] text-[var(--miluna-pink-text)]'
                        : 'bg-[var(--miluna-canvas)] text-[var(--miluna-ink)] hover:bg-[var(--miluna-surface)]'
                    }`}
                    style={isSelected ? undefined : { borderColor: 'var(--miluna-border)' }}
                  >
                    {proj.name}
                  </button>
                );
              })}
            </div>

            {!isGlobalSelected && (
              <div className="flex flex-wrap items-center gap-2 border-t pt-3" style={{ borderColor: 'var(--miluna-border)' }}>
                {isRenamingProject ? (
                  <form onSubmit={handleRenameProject} className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      placeholder="Nama project baru"
                      maxLength={80}
                      className="min-h-[36px] rounded-lg border bg-[var(--miluna-canvas)] px-3 text-xs text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none"
                      style={{ borderColor: 'var(--miluna-border-strong)' }}
                    />
                    <button
                      type="submit"
                      className="min-h-[36px] rounded-lg bg-[var(--miluna-pink-500)] px-3 text-xs font-medium text-white"
                    >
                      Simpan
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsRenamingProject(false)}
                      className="min-h-[36px] rounded-lg border px-3 text-xs text-[var(--miluna-ink-muted)]"
                      style={{ borderColor: 'var(--miluna-border-strong)' }}
                    >
                      Batal
                    </button>
                  </form>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setRenameDraft(activeProject.name);
                        setIsRenamingProject(true);
                        setConfirmDeleteProject(false);
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--miluna-ink-muted)] hover:text-[var(--miluna-ink)]"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Ubah Nama Project</span>
                    </button>

                    {!confirmDeleteProject ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteProject(true)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--miluna-ink-muted)] hover:text-[var(--miluna-error-text)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Hapus Project</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-[var(--miluna-error-text)]">
                          Hapus &ldquo;{activeProject.name}&rdquo; beserta istilah khususnya?
                        </span>
                        <button
                          type="button"
                          onClick={handleDeleteProject}
                          className="rounded-lg bg-[var(--miluna-error-text)] px-2.5 py-1 font-medium text-white"
                        >
                          Ya, Hapus
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteProject(false)}
                          className="rounded-lg border px-2.5 py-1 text-[var(--miluna-ink-muted)]"
                          style={{ borderColor: 'var(--miluna-border-strong)' }}
                        >
                          Batal
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {showNewProjectForm && (
              <form
                onSubmit={handleCreateProject}
                className="flex flex-wrap items-center gap-2 rounded-xl border bg-[var(--miluna-canvas)] p-3"
                style={{ borderColor: 'var(--miluna-border)' }}
              >
                <input
                  type="text"
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  placeholder="Nama project komik baru..."
                  maxLength={80}
                  aria-label="Nama project baru"
                  className="min-h-[38px] flex-1 rounded-lg border bg-[var(--miluna-bg)] px-3 text-xs text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none sm:text-sm"
                  style={{ borderColor: 'var(--miluna-border-strong)' }}
                />
                <button
                  type="submit"
                  className="min-h-[38px] rounded-lg bg-[var(--miluna-pink-500)] px-4 text-xs font-medium text-white hover:bg-[var(--miluna-pink-600)]"
                >
                  Buat Project
                </button>
                <button
                  type="button"
                  onClick={() => setShowNewProjectForm(false)}
                  className="min-h-[38px] rounded-lg border px-3 text-xs text-[var(--miluna-ink-muted)]"
                  style={{ borderColor: 'var(--miluna-border-strong)' }}
                >
                  Batal
                </button>
              </form>
            )}

            {projectNotice && (
              <p
                role={projectNotice.type === 'error' ? 'alert' : 'status'}
                className={`text-xs ${
                  projectNotice.type === 'error'
                    ? 'text-[var(--miluna-error-text)]'
                    : 'text-[var(--miluna-success-text)]'
                }`}
              >
                {projectNotice.text}
              </p>
            )}

            {importNotice && (
              <div
                role={importNotice.type === 'error' ? 'alert' : 'status'}
                className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                  importNotice.type === 'error'
                    ? 'bg-[var(--miluna-error-bg)] text-[var(--miluna-error-text)]'
                    : 'bg-[var(--miluna-success-bg)] text-[var(--miluna-success-text)]'
                }`}
                style={{
                  borderColor: importNotice.type === 'error' ? '#f3c6cf' : '#bfe6cd',
                }}
              >
                {importNotice.text}
              </div>
            )}

            {pendingImport && (
              <div
                className="space-y-3 rounded-xl border bg-[var(--miluna-blue-50)] p-4 text-xs text-[var(--miluna-blue-text)]"
                style={{ borderColor: 'var(--miluna-blue-200)' }}
              >
                <p className="font-semibold">
                  Pratinjau Impor: {pendingImport.fileName}
                </p>
                <p>
                  Ditemukan {pendingImport.parsed.entries.length} istilah ({pendingImport.parsed.newEntryCount} baru, {pendingImport.parsed.duplicateEntryCount} duplikat) dan {pendingImport.parsed.projects.length} konfigurasi project.
                </p>

                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="radio"
                      name="import-dup-strategy"
                      checked={duplicateStrategy === 'skip'}
                      onChange={() => setDuplicateStrategy('skip')}
                      className="accent-[var(--miluna-pink-500)]"
                    />
                    <span>Lewati istilah duplikat</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <input
                      type="radio"
                      name="import-dup-strategy"
                      checked={duplicateStrategy === 'overwrite'}
                      onChange={() => setDuplicateStrategy('overwrite')}
                      className="accent-[var(--miluna-pink-500)]"
                    />
                    <span>Timpa istilah duplikat</span>
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleConfirmImport}
                    className="rounded-lg bg-[var(--miluna-pink-500)] px-3.5 py-1.5 font-medium text-white hover:bg-[var(--miluna-pink-600)]"
                  >
                    Konfirmasi Impor
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingImport(null)}
                    className="rounded-lg border bg-[var(--miluna-bg)] px-3.5 py-1.5 text-[var(--miluna-ink-muted)]"
                    style={{ borderColor: 'var(--miluna-border-strong)' }}
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* B2. Kategori Genre (7 Kategori) */}
          <section
            aria-label="Kategori Genre"
            className="space-y-3 rounded-2xl border bg-[var(--miluna-bg)] p-5 sm:p-6"
            style={{ borderColor: 'var(--miluna-border)' }}
          >
            <div>
              <h2 className="font-display text-base font-semibold text-[var(--miluna-ink)]">
                Kategori Genre
              </h2>
              <p className="mt-0.5 text-xs text-[var(--miluna-ink-muted)] sm:text-sm">
                Pilih genre aktif untuk Project &ldquo;{activeProject.name}&rdquo;. Angka menunjukkan jumlah istilah pada tiap genre.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {GENRE_CATEGORIES.map((genre) => {
                const active = activeGenreId === genre.id;
                const count = genreTermCounts[genre.id as GenreId] ?? 0;
                return (
                  <button
                    key={genre.id}
                    type="button"
                    onClick={() => setActiveGenre(genre.id)}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs font-medium transition-colors ${
                      active
                        ? 'border-[var(--miluna-pink-500)] bg-[var(--miluna-pink-50)] text-[var(--miluna-pink-text)]'
                        : 'bg-[var(--miluna-canvas)] text-[var(--miluna-ink)] hover:bg-[var(--miluna-surface)]'
                    }`}
                    style={active ? undefined : { borderColor: 'var(--miluna-border)' }}
                  >
                    <span className="truncate">{genre.label}</span>
                    <span className="tabular-nums shrink-0 text-[var(--miluna-ink-muted)]">
                      ({count})
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* B3. Tambah & Kelola Istilah Glosarium */}
          <section
            aria-label="Daftar Istilah Glosarium"
            className="space-y-4 rounded-2xl border bg-[var(--miluna-bg)] p-5 sm:p-6"
            style={{ borderColor: 'var(--miluna-border)' }}
          >
            <div className="space-y-1">
              <h2 className="font-display text-base font-semibold text-[var(--miluna-ink)]">
                Istilah &amp; Nama Karakter
              </h2>
              <p className="text-xs text-[var(--miluna-ink-muted)] sm:text-sm">
                Urutan prioritas otomatis: 1) Project &amp; Genre aktif, 2) Project aktif, 3) Genre aktif, 4) KHUSUS SEMUA.
              </p>
            </div>

            {/* Form Tambah Istilah */}
            <form
              onSubmit={handleAddEntry}
              className="space-y-2.5 rounded-xl border bg-[var(--miluna-canvas)] p-4"
              style={{ borderColor: 'var(--miluna-border)' }}
            >
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                <div className="sm:col-span-4">
                  <label
                    htmlFor="glossary-scope-select"
                    className="mb-1 block text-xs font-medium text-[var(--miluna-ink-muted)]"
                  >
                    Simpan ke cakupan
                  </label>
                  <select
                    id="glossary-scope-select"
                    value={addScope}
                    onChange={(e) => setAddScope(e.target.value as GlossaryScope)}
                    className="min-h-[40px] w-full rounded-xl border bg-[var(--miluna-bg)] px-3 text-xs text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none"
                    style={{ borderColor: 'var(--miluna-border-strong)' }}
                  >
                    {!isGlobalSelected && (
                      <>
                        <option value="project_genre">{SCOPE_LABELS.project_genre}</option>
                        <option value="project">{SCOPE_LABELS.project}</option>
                      </>
                    )}
                    <option value="genre">{SCOPE_LABELS.genre}</option>
                    <option value="global">{SCOPE_LABELS.global}</option>
                  </select>
                </div>

                <div className="sm:col-span-4">
                  <label
                    htmlFor="glossary-source-input"
                    className="mb-1 block text-xs font-medium text-[var(--miluna-ink-muted)]"
                  >
                    Istilah Asli
                  </label>
                  <input
                    id="glossary-source-input"
                    type="text"
                    maxLength={120}
                    value={newSourceTerm}
                    onChange={(e) => {
                      setNewSourceTerm(e.target.value);
                      setEntryNotice(null);
                    }}
                    placeholder="Mis. 서진 / Archduke"
                    className="min-h-[40px] w-full rounded-xl border bg-[var(--miluna-bg)] px-3 text-xs text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none sm:text-sm"
                    style={{ borderColor: 'var(--miluna-border-strong)' }}
                  />
                </div>

                <div className="sm:col-span-4">
                  <label
                    htmlFor="glossary-target-input"
                    className="mb-1 block text-xs font-medium text-[var(--miluna-ink-muted)]"
                  >
                    Terjemahan Konsisten
                  </label>
                  <input
                    id="glossary-target-input"
                    type="text"
                    maxLength={120}
                    value={newTargetTerm}
                    onChange={(e) => {
                      setNewTargetTerm(e.target.value);
                      setEntryNotice(null);
                    }}
                    placeholder="Mis. Seojin / Adipati Agung"
                    className="min-h-[40px] w-full rounded-xl border bg-[var(--miluna-bg)] px-3 text-xs text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none sm:text-sm"
                    style={{ borderColor: 'var(--miluna-border-strong)' }}
                  />
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  maxLength={300}
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Catatan konteks (opsional, mis. Dipakai hanya saat formal)"
                  aria-label="Catatan konteks istilah"
                  className="min-h-[40px] flex-1 rounded-xl border bg-[var(--miluna-bg)] px-3 text-xs text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none"
                  style={{ borderColor: 'var(--miluna-border-strong)' }}
                />
                <button
                  type="submit"
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[var(--miluna-pink-500)] px-4 text-xs font-medium text-white whitespace-nowrap hover:bg-[var(--miluna-pink-600)]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tambah Istilah</span>
                </button>
              </div>

              {entryNotice && (
                <p
                  role={entryNotice.type === 'error' ? 'alert' : 'status'}
                  className={`text-xs ${
                    entryNotice.type === 'error'
                      ? 'text-[var(--miluna-error-text)]'
                      : 'text-[var(--miluna-success-text)]'
                  }`}
                >
                  {entryNotice.text}
                </p>
              )}
            </form>

            {/* Filter Tampilan & Pencarian */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'effective', label: `Prioritas Efektif (${effectiveGlossary.length})` },
                    ...(!isGlobalSelected
                      ? [
                          { id: 'project_genre', label: 'Project & Genre' },
                          { id: 'project', label: 'Project' },
                        ]
                      : []),
                    { id: 'genre', label: 'Genre' },
                    { id: 'global', label: 'KHUSUS SEMUA' },
                  ] as Array<{ id: GlossaryViewMode; label: string }>
                ).map((tab) => {
                  const active = viewFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setViewFilter(tab.id)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        active
                          ? 'border-[var(--miluna-pink-500)] bg-[var(--miluna-pink-50)] text-[var(--miluna-pink-text)]'
                          : 'bg-[var(--miluna-canvas)] text-[var(--miluna-ink-muted)] hover:text-[var(--miluna-ink)]'
                      }`}
                      style={active ? undefined : { borderColor: 'var(--miluna-border)' }}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="relative sm:w-64">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--miluna-ink-subtle)]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari istilah..."
                  aria-label="Cari istilah di glosarium"
                  className="min-h-[38px] w-full rounded-xl border bg-[var(--miluna-canvas)] pr-3 pl-8 text-xs text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none"
                  style={{ borderColor: 'var(--miluna-border-strong)' }}
                />
              </div>
            </div>

            {/* Daftar Istilah */}
            {viewFilter === 'effective' ? (
              filteredEffectiveGlossary.length === 0 ? (
                <div
                  className="rounded-xl border bg-[var(--miluna-canvas)] px-4 py-6 text-center text-xs text-[var(--miluna-ink-muted)]"
                  style={{ borderColor: 'var(--miluna-border)' }}
                >
                  Belum ada istilah efektif untuk Project &ldquo;{activeProject.name}&rdquo; dengan genre {activeGenreLabel}.
                </div>
              ) : (
                <ul
                  aria-label="Daftar glosarium prioritas efektif"
                  className="divide-y rounded-xl border bg-[var(--miluna-canvas)]"
                  style={{ borderColor: 'var(--miluna-border)' }}
                >
                  {filteredEffectiveGlossary.map((item) => (
                    <li
                      key={`${item.scope}_${item.sourceTerm}`}
                      className="flex flex-col gap-1 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                      style={{ borderColor: 'var(--miluna-border)' }}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                          <span className="font-semibold text-[var(--miluna-ink)]">
                            {item.sourceTerm}
                          </span>
                          <span className="text-[var(--miluna-ink-subtle)]" aria-hidden="true">
                            →
                          </span>
                          <span className="font-semibold text-[var(--miluna-pink-text)]">
                            {item.targetTerm}
                          </span>
                        </div>
                        {item.notes && (
                          <p className="text-xs text-[var(--miluna-ink-muted)]">
                            Catatan: {item.notes}
                          </p>
                        )}
                      </div>
                      <span className="text-xs font-medium text-[var(--miluna-lavender-text)] whitespace-nowrap">
                        Sumber: {SCOPE_SHORT_LABELS[item.scope]}
                      </span>
                    </li>
                  ))}
                </ul>
              )
            ) : scopedEntriesForList.length === 0 ? (
              <div
                className="rounded-xl border bg-[var(--miluna-canvas)] px-4 py-6 text-center text-xs text-[var(--miluna-ink-muted)]"
                style={{ borderColor: 'var(--miluna-border)' }}
              >
                Belum ada istilah pada cakupan ini. Tambahkan melalui formulir di atas.
              </div>
            ) : (
              <ul
                aria-label="Daftar entri glosarium per cakupan"
                className="divide-y rounded-xl border bg-[var(--miluna-canvas)]"
                style={{ borderColor: 'var(--miluna-border)' }}
              >
                {scopedEntriesForList.map((entry) => {
                  const isEditing = editingEntryId === entry.id;
                  return (
                    <li
                      key={entry.id}
                      className="px-4 py-2.5"
                      style={{ borderColor: 'var(--miluna-border)' }}
                    >
                      {isEditing ? (
                        <div className="space-y-2">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <input
                              type="text"
                              value={editSourceDraft}
                              onChange={(e) => setEditSourceDraft(e.target.value)}
                              maxLength={120}
                              aria-label="Ubah istilah asli"
                              className="min-h-[36px] rounded-lg border bg-[var(--miluna-bg)] px-3 text-xs text-[var(--miluna-ink)]"
                              style={{ borderColor: 'var(--miluna-border-strong)' }}
                            />
                            <input
                              type="text"
                              value={editTargetDraft}
                              onChange={(e) => setEditTargetDraft(e.target.value)}
                              maxLength={120}
                              aria-label="Ubah terjemahan konsisten"
                              className="min-h-[36px] rounded-lg border bg-[var(--miluna-bg)] px-3 text-xs text-[var(--miluna-ink)]"
                              style={{ borderColor: 'var(--miluna-border-strong)' }}
                            />
                          </div>
                          <input
                            type="text"
                            value={editNotesDraft}
                            onChange={(e) => setEditNotesDraft(e.target.value)}
                            maxLength={300}
                            placeholder="Catatan konteks (opsional)"
                            aria-label="Ubah catatan konteks"
                            className="min-h-[36px] w-full rounded-lg border bg-[var(--miluna-bg)] px-3 text-xs text-[var(--miluna-ink)]"
                            style={{ borderColor: 'var(--miluna-border-strong)' }}
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleSaveEditEntry(entry.id)}
                              className="rounded-lg bg-[var(--miluna-pink-500)] px-3 py-1.5 text-xs font-medium text-white"
                            >
                              Simpan
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingEntryId(null)}
                              className="rounded-lg border px-3 py-1.5 text-xs text-[var(--miluna-ink-muted)]"
                              style={{ borderColor: 'var(--miluna-border-strong)' }}
                            >
                              Batal
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                              <span className="font-semibold text-[var(--miluna-ink)]">
                                {entry.sourceTerm}
                              </span>
                              <span className="text-[var(--miluna-ink-subtle)]" aria-hidden="true">
                                →
                              </span>
                              <span className="font-semibold text-[var(--miluna-pink-text)]">
                                {entry.targetTerm}
                              </span>
                            </div>
                            {entry.notes && (
                              <p className="text-xs text-[var(--miluna-ink-muted)]">
                                Catatan: {entry.notes}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => startEditEntry(entry)}
                              aria-label={`Ubah istilah ${entry.sourceTerm}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--miluna-ink-muted)] hover:bg-[var(--miluna-pink-50)] hover:text-[var(--miluna-pink-text)]"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteGlossaryEntry(entry.id)}
                              aria-label={`Hapus istilah ${entry.sourceTerm}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--miluna-ink-muted)] hover:bg-[var(--miluna-error-bg)] hover:text-[var(--miluna-error-text)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
