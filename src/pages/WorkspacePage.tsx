import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  BookPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Image as ImageIcon,
  Languages,
  Loader2,
  Play,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import { StatusText } from '../components/common/StatusText';
import { GLOBAL_PROJECT_ID } from '../constants/translationDefaults';
import { useApp } from '../context/AppContext';
import type { BubbleCategory, LegendMode, OcrBubbleBlock } from '../types/miluna';
import type { GlossaryScope } from '../types/translation';
import {
  buildChapterExportText,
  formatBlocksWithLegend,
  getVisibleBlocksForSettings,
  triggerTxtFileDownload,
} from '../utils/exportChapter';
import { loadFullImageBlob } from '../utils/imageQueueDb';
import { formatFileSize } from '../utils/imageValidation';

type WorkspacePanelTab = 'terjemahan' | 'ocr' | 'editor';

const CATEGORY_LABEL: Record<BubbleCategory, string> = {
  round: 'Bubble Bulat',
  box: 'Bubble Kotak',
  sfx: 'SFX',
  outside: 'Luar Bubble',
};

const LEGEND_CATEGORY_META: Array<{
  key: BubbleCategory;
  label: string;
  sample: string;
}> = [
  { key: 'round', label: 'Bubble Bulat', sample: 'JANGAN PERGI!' },
  { key: 'box', label: 'Bubble Kotak', sample: 'AKU SUDAH MENUNGGUMU.' },
  { key: 'sfx', label: 'SFX', sample: 'BAM!' },
  { key: 'outside', label: 'Luar Bubble', sample: 'DI MANA DIA?' },
];

export function WorkspacePage() {
  const {
    settings,
    updateSettings,
    resetLegendSymbols,
    activeProject,
    activeGenreId,
    addGlossaryEntry,
    queue,
    activeImageIndex,
    activeImage,
    goToPrevImage,
    goToNextImage,
    setActiveTab,
    isProcessingOcr,
    isTranslating,
    startQueueOcr,
    translateImageById,
    updateImageBlockText,
    updateImageEditorDraft,
  } = useApp();

  const [panelTab, setPanelTab] = useState<WorkspacePanelTab>('terjemahan');
  const [showOutputSettings, setShowOutputSettings] = useState<boolean>(false);
  const [showQuickGlossary, setShowQuickGlossary] = useState<boolean>(false);
  const [quickSourceTerm, setQuickSourceTerm] = useState<string>('');
  const [quickTargetTerm, setQuickTargetTerm] = useState<string>('');
  const [quickScope, setQuickScope] = useState<GlossaryScope>(
    activeProject.id === GLOBAL_PROJECT_ID ? 'global' : 'project_genre'
  );
  const [quickGlossaryNotice, setQuickGlossaryNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [manualDraft, setManualDraft] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const [copiedAll, setCopiedAll] = useState<boolean>(false);
  const draftSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [workspaceNotice, setWorkspaceNotice] = useState<{
    text: string;
    needsApiSetup?: boolean;
  } | null>(null);

  const [fullImageUrl, setFullImageUrl] = useState<string | null>(null);
  const [isLoadingImage, setIsLoadingImage] = useState<boolean>(false);
  const [imageLoadError, setImageLoadError] = useState<string | null>(null);

  const hasImages = queue.length > 0;
  const activeImageId = activeImage?.id ?? null;
  const includePageHeaders = settings.exportIncludePageHeaders !== false;
  const includeLegendSymbols = settings.exportIncludeLegend !== false;

  const visibleBlocks = useMemo(() => {
    if (!activeImage) return [];
    return getVisibleBlocksForSettings(activeImage.blocks, settings);
  }, [activeImage, settings]);

  const formattedOcrOutput = useMemo(
    () =>
      formatBlocksWithLegend(visibleBlocks, settings, 'ocr', {
        includeLegendSymbols,
      }),
    [includeLegendSymbols, settings, visibleBlocks]
  );

  const hasAnyTranslation = useMemo(
    () => visibleBlocks.some((blk) => blk.translatedText.trim().length > 0),
    [visibleBlocks]
  );

  const formattedTranslationOutput = useMemo(() => {
    if (!hasAnyTranslation || visibleBlocks.length === 0) return '';
    return formatBlocksWithLegend(visibleBlocks, settings, 'translation', {
      includeLegendSymbols,
    });
  }, [hasAnyTranslation, includeLegendSymbols, settings, visibleBlocks]);

  const chapterExportMode = panelTab === 'ocr' ? 'ocr' : 'translation';
  const chapterExport = useMemo(
    () =>
      buildChapterExportText({
        queue,
        settings,
        mode: chapterExportMode,
        includePageHeaders,
        includeLegendSymbols,
      }),
    [queue, settings, chapterExportMode, includePageHeaders, includeLegendSymbols]
  );

  // Keep quick glossary scope synced when user switches active project
  useEffect(() => {
    if (activeProject.id === GLOBAL_PROJECT_ID) {
      setQuickScope('global');
    } else if (quickScope === 'global') {
      setQuickScope('project_genre');
    }
  }, [activeProject.id, quickScope]);

  // Load saved editor draft (or fallback to formatted output) when switching active image
  useEffect(() => {
    setWorkspaceNotice(null);
    if (draftSaveTimerRef.current) {
      clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = null;
    }
    if (!activeImage) {
      setManualDraft('');
      return;
    }
    const savedDraft = activeImage.editorDraft;
    setManualDraft(
      typeof savedDraft === 'string'
        ? savedDraft
        : formattedTranslationOutput || formattedOcrOutput
    );
  }, [
    activeImageId,
    activeImage?.editorDraft,
    formattedTranslationOutput,
    formattedOcrOutput,
    activeImage,
  ]);

  // Load only the currently active full-resolution image Blob from IndexedDB to keep RAM low
  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;

    if (!activeImageId) {
      setFullImageUrl(null);
      setImageLoadError(null);
      setIsLoadingImage(false);
      return;
    }

    setIsLoadingImage(true);
    setImageLoadError(null);

    loadFullImageBlob(activeImageId)
      .then((blob) => {
        if (cancelled) return;
        if (!blob) {
          setFullImageUrl(null);
          setImageLoadError('Data gambar tidak ditemukan di penyimpanan lokal.');
          return;
        }
        createdUrl = URL.createObjectURL(blob);
        setFullImageUrl(createdUrl);
      })
      .catch((err) => {
        if (cancelled) return;
        setFullImageUrl(null);
        setImageLoadError(
          err instanceof Error ? err.message : 'Gagal memuat gambar asli.'
        );
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingImage(false);
        }
      });

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [activeImageId]);

  const textToCopy =
    panelTab === 'editor'
      ? manualDraft.trim()
      : panelTab === 'terjemahan'
        ? formattedTranslationOutput.trim()
        : formattedOcrOutput.trim();

  const handleCopy = async () => {
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleCopyAllChapter = async () => {
    if (!chapterExport.text) return;
    try {
      await navigator.clipboard.writeText(chapterExport.text);
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 1800);
    } catch {
      setCopiedAll(false);
    }
  };

  const handleDownloadChapterTxt = () => {
    if (!chapterExport.text) return;
    const fileName =
      chapterExportMode === 'ocr'
        ? 'miluna-ocr-chapter.txt'
        : 'miluna-terjemahan-chapter.txt';
    triggerTxtFileDownload(fileName, chapterExport.text);
  };

  const handleRunSinglePageOcr = async () => {
    if (!activeImage || isProcessingOcr || isTranslating) return;
    setWorkspaceNotice(null);
    const res = await startQueueOcr({ targetImageId: activeImage.id, autoTranslate: true });
    if (res.missingApiConfig) {
      setWorkspaceNotice({
        text: 'API Key belum dikonfigurasi. Silakan simpan API Key pribadi di menu Pengaturan.',
        needsApiSetup: true,
      });
      return;
    }
    if ((res.translationFailed ?? 0) > 0) {
      setWorkspaceNotice({
        text: 'OCR berhasil disimpan, namun penerjemahan mengalami kendala. Anda dapat mencoba Terjemahkan Halaman Ini.',
      });
      setPanelTab('ocr');
      return;
    }
    setPanelTab('terjemahan');
  };

  const handleTranslateCurrentPage = async () => {
    if (!activeImage || isProcessingOcr || isTranslating) return;
    setWorkspaceNotice(null);
    const res = await translateImageById(activeImage.id);
    if (res.missingApiConfig) {
      setWorkspaceNotice({
        text: 'API Key belum dikonfigurasi. Silakan simpan API Key pribadi di menu Pengaturan.',
        needsApiSetup: true,
      });
      return;
    }
    if (!res.ok) {
      setWorkspaceNotice({
        text: res.errorMessage ?? 'Gagal menerjemahkan dialog ke Bahasa Indonesia.',
      });
      return;
    }
    setPanelTab('terjemahan');
  };

  const updateSymbol = (key: BubbleCategory, value: string) => {
    updateSettings({
      legendMode: 'custom',
      legendSymbols: {
        ...settings.legendSymbols,
        [key]: value,
      },
    });
  };

  const toggleCategoryVisibility = (key: BubbleCategory) => {
    updateSettings({
      legendVisibility: {
        ...settings.legendVisibility,
        [key]: !settings.legendVisibility[key],
      },
    });
  };

  const handleManualDraftChange = (nextValue: string) => {
    setManualDraft(nextValue);
    if (!activeImage) return;
    const targetId = activeImage.id;
    if (draftSaveTimerRef.current) {
      clearTimeout(draftSaveTimerRef.current);
    }
    draftSaveTimerRef.current = setTimeout(() => {
      void updateImageEditorDraft(targetId, nextValue);
    }, 350);
  };

  const handleLoadIntoEditor = (nextValue: string) => {
    setManualDraft(nextValue);
    if (!activeImage) return;
    if (draftSaveTimerRef.current) {
      clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = null;
    }
    void updateImageEditorDraft(activeImage.id, nextValue);
  };

  const handleQuickAddGlossary = (e: FormEvent) => {
    e.preventDefault();
    setQuickGlossaryNotice(null);
    const res = addGlossaryEntry({
      scope: activeProject.id === GLOBAL_PROJECT_ID ? 'global' : quickScope,
      genreId: activeGenreId,
      sourceTerm: quickSourceTerm,
      targetTerm: quickTargetTerm,
    });
    if (!res.ok) {
      setQuickGlossaryNotice({
        type: 'error',
        text: res.errorMessage ?? 'Gagal menambahkan istilah ke glosarium.',
      });
      return;
    }
    setQuickSourceTerm('');
    setQuickTargetTerm('');
    setQuickGlossaryNotice({
      type: 'success',
      text: 'Istilah ditambahkan ke glosarium aktif. Klik Terjemahkan Ulang untuk menerapkannya ke halaman ini.',
    });
  };

  const renderBlockMetadata = (blk: OcrBubbleBlock, idx: number) => (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--miluna-ink-muted)]">
      <span className="tabular-nums font-semibold text-[var(--miluna-pink-text)]">
        {String(blk.readingOrder ?? idx + 1).padStart(2, '0')}
      </span>
      <span aria-hidden="true">·</span>
      <span className="font-mono-code font-medium text-[var(--miluna-ink)]">
        {settings.legendSymbols[blk.category]}
      </span>
      <span>{CATEGORY_LABEL[blk.category]}</span>
      {blk.panelId && (
        <>
          <span aria-hidden="true">·</span>
          <span>Panel {blk.panelId}</span>
        </>
      )}
      {typeof blk.confidence === 'number' && (
        <>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            Keyakinan {Math.round(blk.confidence <= 1 ? blk.confidence * 100 : blk.confidence)}%
          </span>
        </>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Toolbar Workspace */}
      <section
        className="flex flex-col gap-3 rounded-2xl border bg-[var(--miluna-bg)] px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between sm:px-5"
        style={{ borderColor: 'var(--miluna-border)' }}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-[var(--miluna-ink-muted)] sm:text-sm">
          <span className="font-display font-semibold text-[var(--miluna-ink)] whitespace-nowrap">
            Workspace Hasil
          </span>
          <span aria-hidden="true">·</span>
          <span className="whitespace-nowrap">
            Mode {settings.comicType === 'manhwa' ? 'Manhwa' : 'Manga'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="whitespace-nowrap">SFX {settings.sfxEnabled ? 'ON' : 'OFF'}</span>
          {activeImage && (
            <>
              <span aria-hidden="true">·</span>
              <span
                title={activeImage.fileName}
                className="max-w-[180px] truncate font-medium text-[var(--miluna-ink)] sm:max-w-[240px]"
              >
                {activeImage.fileName}
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={goToPrevImage}
              disabled={!hasImages || activeImageIndex <= 0}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border bg-[var(--miluna-bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--miluna-ink)] whitespace-nowrap shrink-0 transition-colors hover:bg-[var(--miluna-surface)] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)]"
              style={{ borderColor: 'var(--miluna-border-strong)' }}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Sebelumnya</span>
            </button>

            <span className="tabular-nums px-1.5 text-xs font-medium text-[var(--miluna-ink-muted)] whitespace-nowrap">
              {hasImages ? `${activeImageIndex + 1} / ${queue.length}` : '0 / 0'}
            </span>

            <button
              type="button"
              onClick={goToNextImage}
              disabled={!hasImages || activeImageIndex >= queue.length - 1}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border bg-[var(--miluna-bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--miluna-ink)] whitespace-nowrap shrink-0 transition-colors hover:bg-[var(--miluna-surface)] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)]"
              style={{ borderColor: 'var(--miluna-border-strong)' }}
            >
              <span className="hidden sm:inline">Berikutnya</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setShowQuickGlossary((v) => !v);
                setQuickGlossaryNotice(null);
              }}
              aria-expanded={showQuickGlossary}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)] ${
                showQuickGlossary
                  ? 'border-[var(--miluna-pink-500)] bg-[var(--miluna-pink-50)] text-[var(--miluna-pink-text)]'
                  : 'bg-[var(--miluna-bg)] text-[var(--miluna-ink)] hover:bg-[var(--miluna-surface)]'
              }`}
              style={showQuickGlossary ? undefined : { borderColor: 'var(--miluna-border-strong)' }}
            >
              <BookPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Glosarium Cepat</span>
            </button>

            <button
              type="button"
              onClick={() => setShowOutputSettings((v) => !v)}
              aria-expanded={showOutputSettings}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)] ${
                showOutputSettings
                  ? 'border-[var(--miluna-pink-500)] bg-[var(--miluna-pink-50)] text-[var(--miluna-pink-text)]'
                  : 'bg-[var(--miluna-bg)] text-[var(--miluna-ink)] hover:bg-[var(--miluna-surface)]'
              }`}
              style={showOutputSettings ? undefined : { borderColor: 'var(--miluna-border-strong)' }}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>SFX &amp; Legenda</span>
            </button>

            <button
              type="button"
              onClick={handleCopy}
              disabled={!textToCopy}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[var(--miluna-pink-500)] px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-[var(--miluna-pink-600)] disabled:cursor-not-allowed disabled:bg-[var(--miluna-pink-200)] disabled:text-[var(--miluna-pink-text)]/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)]"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{copied ? 'Tersalin' : 'Salin'}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyAllChapter}
              disabled={!chapterExport.text}
              title={`Salin seluruh ${chapterExport.pageCount} halaman (${chapterExportMode === 'ocr' ? 'OCR Asli' : 'Terjemahan'})`}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border bg-[var(--miluna-lavender-50)] px-3 py-1.5 text-xs font-medium text-[var(--miluna-lavender-text)] whitespace-nowrap shrink-0 transition-colors hover:bg-[var(--miluna-lavender-100)] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-lavender-500)]"
              style={{ borderColor: 'var(--miluna-lavender-200)' }}
            >
              {copiedAll ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{copiedAll ? 'Semua Tersalin' : 'Salin Semua'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadChapterTxt}
              disabled={!chapterExport.text}
              title="Unduh seluruh hasil chapter dalam format file .TXT"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border bg-[var(--miluna-bg)] px-3 py-1.5 text-xs font-medium text-[var(--miluna-ink)] whitespace-nowrap shrink-0 transition-colors hover:bg-[var(--miluna-surface)] disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)]"
              style={{ borderColor: 'var(--miluna-border-strong)' }}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Unduh TXT</span>
            </button>
          </div>
        </div>
      </section>

      <p className="px-1 text-xs text-[var(--miluna-ink-muted)]">
        Satu halaman diproses dalam satu permintaan AI Vision agar konteks dan balon percakapan tetap utuh.
      </p>

      {showQuickGlossary && (
        <section
          aria-label="Tambah Glosarium Cepat"
          className="space-y-3 rounded-2xl border bg-[var(--miluna-bg)] p-4 sm:p-5"
          style={{ borderColor: 'var(--miluna-border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-[var(--miluna-ink)] sm:text-base">
                Tambah Istilah Glosarium Cepat
              </h2>
              <p className="text-xs text-[var(--miluna-ink-muted)]">
                Simpan nama tokoh atau istilah konsisten untuk Project &ldquo;{activeProject.name}&rdquo; tanpa meninggalkan Workspace.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('gaya_terjemahan')}
              className="text-xs font-medium text-[var(--miluna-pink-text)] hover:underline whitespace-nowrap"
            >
              Buka Semua Glosarium
            </button>
          </div>

          <form
            onSubmit={handleQuickAddGlossary}
            className="grid grid-cols-1 gap-2 sm:grid-cols-12"
          >
            <input
              type="text"
              value={quickSourceTerm}
              onChange={(e) => setQuickSourceTerm(e.target.value)}
              placeholder="Istilah asli (mis. 태준 / Director)"
              maxLength={120}
              className="min-h-[38px] rounded-xl border bg-[var(--miluna-canvas)] px-3 text-xs text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none sm:col-span-4"
              style={{ borderColor: 'var(--miluna-border-strong)' }}
            />
            <input
              type="text"
              value={quickTargetTerm}
              onChange={(e) => setQuickTargetTerm(e.target.value)}
              placeholder="Padanan Indonesia (mis. Taejoon)"
              maxLength={120}
              className="min-h-[38px] rounded-xl border bg-[var(--miluna-canvas)] px-3 text-xs text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none sm:col-span-4"
              style={{ borderColor: 'var(--miluna-border-strong)' }}
            />
            {activeProject.id !== GLOBAL_PROJECT_ID && (
              <select
                aria-label="Cakupan istilah cepat"
                value={quickScope}
                onChange={(e) => setQuickScope(e.target.value as GlossaryScope)}
                className="min-h-[38px] rounded-xl border bg-[var(--miluna-canvas)] px-2.5 text-xs text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none sm:col-span-2"
                style={{ borderColor: 'var(--miluna-border-strong)' }}
              >
                <option value="project_genre">Project &amp; Genre</option>
                <option value="project">Khusus Project</option>
                <option value="global">KHUSUS SEMUA</option>
              </select>
            )}
            <button
              type="submit"
              className={`min-h-[38px] rounded-xl bg-[var(--miluna-pink-500)] px-3.5 text-xs font-medium text-white whitespace-nowrap hover:bg-[var(--miluna-pink-600)] ${
                activeProject.id !== GLOBAL_PROJECT_ID ? 'sm:col-span-2' : 'sm:col-span-4'
              }`}
            >
              Simpan Istilah
            </button>
          </form>

          {quickGlossaryNotice && (
            <p
              role={quickGlossaryNotice.type === 'error' ? 'alert' : 'status'}
              className={`text-xs ${
                quickGlossaryNotice.type === 'error'
                  ? 'text-[var(--miluna-error-text)]'
                  : 'text-[var(--miluna-success-text)]'
              }`}
            >
              {quickGlossaryNotice.text}
            </p>
          )}
        </section>
      )}

      {showOutputSettings && (
        <section
          aria-label="Pengaturan SFX dan Legenda Output"
          className="space-y-5 rounded-2xl border bg-[var(--miluna-bg)] p-5 sm:p-6"
          style={{ borderColor: 'var(--miluna-border)' }}
        >
          {/* SFX ON / OFF */}
          <div className="flex items-start justify-between gap-4 border-b pb-5" style={{ borderColor: 'var(--miluna-border)' }}>
            <div className="space-y-1">
              <h2 className="font-display text-base font-semibold text-[var(--miluna-ink)]">
                Pengaturan SFX
              </h2>
              <p className="text-xs leading-relaxed text-[var(--miluna-ink-muted)] sm:text-sm">
                Jika dimatikan (OFF), efek suara (SFX) tidak akan dibaca, tidak diterjemahkan, dan tidak dimasukkan ke hasil akhir.
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={settings.sfxEnabled}
              aria-label="Aktifkan pemrosesan SFX"
              onClick={() => updateSettings({ sfxEnabled: !settings.sfxEnabled })}
              className={`inline-flex min-h-[38px] min-w-[76px] items-center justify-center rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)] ${
                settings.sfxEnabled
                  ? 'border-[var(--miluna-pink-500)] bg-[var(--miluna-pink-500)] text-white'
                  : 'border-[var(--miluna-border-strong)] bg-[var(--miluna-surface)] text-[var(--miluna-ink-muted)]'
              }`}
            >
              {settings.sfxEnabled ? 'SFX ON' : 'SFX OFF'}
            </button>
          </div>

          {/* Legenda Output Bawaan & Custom */}
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-base font-semibold text-[var(--miluna-ink)]">
                  Legenda Output
                </h2>
                <p className="mt-0.5 text-xs text-[var(--miluna-ink-muted)] sm:text-sm">
                  Simbol selalu berada di depan teks dengan pemisah titik dua.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <div
                  role="radiogroup"
                  aria-label="Mode legenda output"
                  className="grid grid-cols-2 gap-1 rounded-xl border bg-[var(--miluna-surface)] p-1"
                  style={{ borderColor: 'var(--miluna-border)' }}
                >
                  {(['bawaan', 'custom'] as LegendMode[]).map((mode) => {
                    const active = settings.legendMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() =>
                          mode === 'bawaan'
                            ? resetLegendSymbols()
                            : updateSettings({ legendMode: 'custom' })
                        }
                        className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize whitespace-nowrap transition-colors ${
                          active
                            ? 'bg-[var(--miluna-bg)] text-[var(--miluna-pink-text)] shadow-xs'
                            : 'text-[var(--miluna-ink-muted)] hover:text-[var(--miluna-ink)]'
                        }`}
                      >
                        {mode}
                      </button>
                    );
                  })}
                </div>

                {settings.legendMode === 'custom' && (
                  <button
                    type="button"
                    onClick={resetLegendSymbols}
                    title="Kembalikan simbol bawaan"
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border bg-[var(--miluna-bg)] px-2.5 py-1 text-xs font-medium text-[var(--miluna-ink-muted)] whitespace-nowrap hover:text-[var(--miluna-ink)]"
                    style={{ borderColor: 'var(--miluna-border-strong)' }}
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {LEGEND_CATEGORY_META.map((item) => {
                const visible = settings.legendVisibility[item.key];
                const isSfxBlocked = item.key === 'sfx' && !settings.sfxEnabled;
                return (
                  <div
                    key={item.key}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${
                      isSfxBlocked
                        ? 'bg-[var(--miluna-surface)] opacity-60'
                        : 'bg-[var(--miluna-canvas)]'
                    }`}
                    style={{ borderColor: 'var(--miluna-border)' }}
                  >
                    <label className="flex items-center gap-2.5 text-xs font-medium text-[var(--miluna-ink)] sm:text-sm">
                      <input
                        type="checkbox"
                        checked={visible}
                        onChange={() => toggleCategoryVisibility(item.key)}
                        className="h-4 w-4 rounded accent-[var(--miluna-pink-500)]"
                      />
                      <span>{item.label}</span>
                    </label>

                    <input
                      type="text"
                      aria-label={`Simbol ${item.label}`}
                      value={settings.legendSymbols[item.key]}
                      onChange={(e) => updateSymbol(item.key, e.target.value)}
                      disabled={!visible}
                      maxLength={6}
                      className="w-16 rounded-lg border bg-[var(--miluna-bg)] px-2 py-1 text-center font-mono-code text-xs text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none disabled:opacity-50"
                      style={{ borderColor: 'var(--miluna-border-strong)' }}
                    />
                  </div>
                );
              })}
            </div>

            <div
              className="rounded-xl border bg-[var(--miluna-lavender-50)]/70 p-4"
              style={{ borderColor: 'var(--miluna-lavender-200)' }}
            >
              <p className="text-xs font-medium text-[var(--miluna-lavender-text)]">
                Pratinjau Format Output
              </p>
              <pre className="mt-2 whitespace-pre-wrap font-mono-code text-xs leading-relaxed text-[var(--miluna-ink)]">
                {LEGEND_CATEGORY_META.filter(
                  (item) =>
                    settings.legendVisibility[item.key] &&
                    !(item.key === 'sfx' && !settings.sfxEnabled)
                )
                  .map((item) =>
                    includeLegendSymbols
                      ? `${settings.legendSymbols[item.key]} : ${item.sample}`
                      : item.sample
                  )
                  .join('\n') || 'Semua kategori output sedang dinonaktifkan.'}
              </pre>
            </div>

            <div className="space-y-2 border-t pt-4" style={{ borderColor: 'var(--miluna-border)' }}>
              <p className="text-xs font-semibold text-[var(--miluna-ink)]">
                Opsi Format Salin &amp; Unduh TXT
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label
                  className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border bg-[var(--miluna-canvas)] px-3.5 py-2.5 text-xs text-[var(--miluna-ink)]"
                  style={{ borderColor: 'var(--miluna-border)' }}
                >
                  <span>Sertakan simbol legenda pada hasil salin/unduh</span>
                  <input
                    type="checkbox"
                    checked={includeLegendSymbols}
                    onChange={(e) =>
                      updateSettings({ exportIncludeLegend: e.target.checked })
                    }
                    className="h-4 w-4 accent-[var(--miluna-pink-500)]"
                  />
                </label>
                <label
                  className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border bg-[var(--miluna-canvas)] px-3.5 py-2.5 text-xs text-[var(--miluna-ink)]"
                  style={{ borderColor: 'var(--miluna-border)' }}
                >
                  <span>Sertakan header halaman (=== Halaman 01 ===)</span>
                  <input
                    type="checkbox"
                    checked={includePageHeaders}
                    onChange={(e) =>
                      updateSettings({ exportIncludePageHeaders: e.target.checked })
                    }
                    className="h-4 w-4 accent-[var(--miluna-pink-500)]"
                  />
                </label>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Area Dua Kolom: Gambar Asli & Panel Teks */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-stretch">
        {/* Panel Gambar Asli */}
        <section
          aria-label="Gambar Asli"
          className="flex flex-col rounded-2xl border bg-[var(--miluna-bg)] p-5 sm:p-6 lg:col-span-6"
          style={{ borderColor: 'var(--miluna-border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
            <h2 className="font-display text-base font-semibold text-[var(--miluna-ink)]">
              Gambar Asli
            </h2>
            {activeImage ? (
              <div className="flex items-center gap-2 text-xs text-[var(--miluna-ink-muted)]">
                <span className="tabular-nums">{formatFileSize(activeImage.fileSize)}</span>
                {activeImage.width && activeImage.height && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {activeImage.width}×{activeImage.height}
                    </span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <StatusText status={activeImage.status} />
              </div>
            ) : (
              <span className="text-xs text-[var(--miluna-ink-subtle)]">
                Pratinjau halaman
              </span>
            )}
          </div>

          {!activeImage ? (
            <div
              className="flex min-h-[320px] flex-1 flex-col items-center justify-center rounded-xl border bg-[var(--miluna-blue-50)]/60 p-6 text-center sm:min-h-[420px]"
              style={{ borderColor: 'var(--miluna-blue-200)' }}
            >
              <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--miluna-blue-100)] text-[var(--miluna-blue-text)]">
                <ImageIcon className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="text-sm font-medium text-[var(--miluna-ink)]">
                Belum ada gambar yang dipilih
              </p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-[var(--miluna-ink-muted)]">
                Unggah gambar manhwa atau manga melalui halaman Beranda untuk menampilkannya di sini.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('beranda')}
                className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-lg border bg-[var(--miluna-bg)] px-4 py-2 text-xs font-medium text-[var(--miluna-blue-text)] whitespace-nowrap transition-colors hover:bg-[var(--miluna-blue-100)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-blue-500)]"
                style={{ borderColor: 'var(--miluna-blue-200)' }}
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ke Halaman Beranda</span>
              </button>
            </div>
          ) : isLoadingImage ? (
            <div
              className="flex min-h-[320px] flex-1 items-center justify-center rounded-xl border bg-[var(--miluna-canvas)] p-6 text-center sm:min-h-[420px]"
              style={{ borderColor: 'var(--miluna-border)' }}
            >
              <p className="text-sm text-[var(--miluna-ink-muted)]">
                Memuat gambar asli...
              </p>
            </div>
          ) : imageLoadError || !fullImageUrl ? (
            <div
              className="flex min-h-[320px] flex-1 flex-col items-center justify-center rounded-xl border bg-[var(--miluna-error-bg)] p-6 text-center sm:min-h-[420px]"
              style={{ borderColor: '#f3c6cf' }}
            >
              <p className="text-sm font-medium text-[var(--miluna-error-text)]">
                {imageLoadError ?? 'Gambar tidak dapat ditampilkan.'}
              </p>
            </div>
          ) : (
            <div
              className="flex max-h-[70vh] min-h-[320px] flex-1 items-start justify-center overflow-auto rounded-xl border bg-[var(--miluna-canvas)] p-3 sm:min-h-[420px]"
              style={{ borderColor: 'var(--miluna-border)' }}
            >
              <img
                src={fullImageUrl}
                alt={activeImage.fileName}
                referrerPolicy="no-referrer"
                className="h-auto max-w-full rounded-lg object-contain"
              />
            </div>
          )}
        </section>

        {/* Panel Hasil OCR, Terjemahan, & Editor Manual */}
        <section
          aria-label="Hasil OCR dan Terjemahan"
          className="flex flex-col rounded-2xl border bg-[var(--miluna-bg)] p-5 sm:p-6 lg:col-span-6"
          style={{ borderColor: 'var(--miluna-border)' }}
        >
          <div className="flex flex-col gap-3 pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="font-display text-base font-semibold text-[var(--miluna-ink)]">
                Hasil Teks
              </h2>
              {activeImage && activeImage.status === 'done' && (
                <>
                  <button
                    type="button"
                    disabled={isProcessingOcr || isTranslating}
                    onClick={() => void handleRunSinglePageOcr()}
                    title="Jalankan ulang OCR dan terjemahan untuk halaman ini"
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--miluna-ink-muted)] hover:text-[var(--miluna-pink-text)] disabled:opacity-50"
                  >
                    <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Ulang OCR</span>
                  </button>
                  {visibleBlocks.length > 0 && (
                    <button
                      type="button"
                      disabled={isProcessingOcr || isTranslating}
                      onClick={() => void handleTranslateCurrentPage()}
                      title="Terjemahkan atau terjemahkan ulang blok OCR halaman ini ke Bahasa Indonesia"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--miluna-lavender-text)] hover:underline disabled:opacity-50"
                    >
                      <Languages className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {isTranslating
                          ? 'Menerjemahkan...'
                          : hasAnyTranslation
                            ? 'Terjemahkan Ulang'
                            : 'Terjemahkan'}
                      </span>
                    </button>
                  )}
                </>
              )}
            </div>

            <div
              role="tablist"
              aria-label="Tampilan hasil teks"
              className="grid grid-cols-3 gap-1 rounded-xl border bg-[var(--miluna-surface)] p-1"
              style={{ borderColor: 'var(--miluna-border)' }}
            >
              {(
                [
                  { id: 'terjemahan', label: 'Terjemahan' },
                  { id: 'ocr', label: 'OCR Asli' },
                  { id: 'editor', label: 'Editor' },
                ] as Array<{ id: WorkspacePanelTab; label: string }>
              ).map((tab) => {
                const active = panelTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setPanelTab(tab.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--miluna-pink-500)] ${
                      active
                        ? 'bg-[var(--miluna-bg)] text-[var(--miluna-pink-text)] shadow-xs'
                        : 'text-[var(--miluna-ink-muted)] hover:text-[var(--miluna-ink)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {workspaceNotice && (
            <div
              role="alert"
              className="mb-4 flex items-center justify-between gap-3 rounded-xl border bg-[var(--miluna-error-bg)] px-4 py-2.5 text-xs text-[var(--miluna-error-text)]"
              style={{ borderColor: '#f3c6cf' }}
            >
              <span>{workspaceNotice.text}</span>
              {workspaceNotice.needsApiSetup && (
                <button
                  type="button"
                  onClick={() => setActiveTab('pengaturan')}
                  className="font-semibold underline whitespace-nowrap shrink-0"
                >
                  Pengaturan
                </button>
              )}
            </div>
          )}

          {activeImage && activeImage.status === 'done' && activeImage.errorMessage && !workspaceNotice && (
            <div
              role="alert"
              className="mb-4 flex items-center justify-between gap-3 rounded-xl border bg-[var(--miluna-error-bg)] px-4 py-2.5 text-xs text-[var(--miluna-error-text)]"
              style={{ borderColor: '#f3c6cf' }}
            >
              <span>{activeImage.errorMessage}</span>
              <button
                type="button"
                disabled={isTranslating || isProcessingOcr}
                onClick={() => void handleTranslateCurrentPage()}
                className="font-semibold underline whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                Coba Terjemahkan
              </button>
            </div>
          )}

          {panelTab === 'editor' ? (
            <div className="flex flex-1 flex-col space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="workspace-manual-editor"
                  className="text-xs font-medium text-[var(--miluna-ink-muted)]"
                >
                  Editor teks manual (tersimpan otomatis per halaman)
                </label>
                {activeImage && visibleBlocks.length > 0 && (
                  <div className="flex items-center gap-2 text-xs">
                    {formattedTranslationOutput && (
                      <button
                        type="button"
                        onClick={() => handleLoadIntoEditor(formattedTranslationOutput)}
                        className="font-medium text-[var(--miluna-pink-text)] hover:underline"
                      >
                        Muat Terjemahan
                      </button>
                    )}
                    {formattedOcrOutput && (
                      <button
                        type="button"
                        onClick={() => handleLoadIntoEditor(formattedOcrOutput)}
                        className="font-medium text-[var(--miluna-ink-muted)] hover:text-[var(--miluna-ink)] hover:underline"
                      >
                        Muat OCR Asli
                      </button>
                    )}
                  </div>
                )}
              </div>
              <textarea
                id="workspace-manual-editor"
                value={manualDraft}
                onChange={(e) => handleManualDraftChange(e.target.value)}
                placeholder={`Contoh format legenda aktif:\n${settings.legendSymbols.round} : JANGAN PERGI!\n${settings.legendSymbols.box} : AKU SUDAH MENUNGGUMU.`}
                className="min-h-[280px] w-full flex-1 resize-y rounded-xl border bg-[var(--miluna-canvas)] p-4 font-mono-code text-xs leading-relaxed text-[var(--miluna-ink)] placeholder:text-[var(--miluna-ink-subtle)] focus:border-[var(--miluna-pink-500)] focus:outline-none sm:min-h-[380px] sm:text-sm"
                style={{ borderColor: 'var(--miluna-border-strong)' }}
              />
            </div>
          ) : !activeImage ? (
            <div
              className="flex min-h-[320px] flex-1 flex-col items-center justify-center rounded-xl border bg-[var(--miluna-canvas)] p-6 text-center sm:min-h-[420px]"
              style={{ borderColor: 'var(--miluna-border)' }}
            >
              <p className="text-sm font-medium text-[var(--miluna-ink)]">
                {panelTab === 'terjemahan'
                  ? 'Hasil terjemahan Bahasa Indonesia akan tampil di sini'
                  : 'Teks OCR asli (Korea / Inggris) akan tersimpan terpisah di sini'}
              </p>
              <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[var(--miluna-ink-muted)]">
                Setiap balon percakapan dipertahankan utuh sesuai urutan membaca{' '}
                {settings.comicType === 'manhwa' ? 'manhwa' : 'manga'} tanpa dipecah atau tertimpa.
              </p>
            </div>
          ) : activeImage.status === 'processing' ? (
            <div
              className="flex min-h-[320px] flex-1 flex-col items-center justify-center gap-2 rounded-xl border bg-[var(--miluna-canvas)] p-6 text-center sm:min-h-[420px]"
              style={{ borderColor: 'var(--miluna-border)' }}
            >
              <Loader2
                className="h-6 w-6 animate-spin text-[var(--miluna-pink-500)]"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-[var(--miluna-ink)]">
                Sedang membaca teks pada &ldquo;{activeImage.fileName}&rdquo;...
              </p>
              <p className="text-xs text-[var(--miluna-ink-muted)]">
                Memproses 1 permintaan AI Vision sesuai urutan baca {settings.comicType}.
              </p>
            </div>
          ) : activeImage.status === 'error' ? (
            <div
              className="flex min-h-[320px] flex-1 flex-col items-center justify-center rounded-xl border bg-[var(--miluna-error-bg)] p-6 text-center sm:min-h-[420px]"
              style={{ borderColor: '#f3c6cf' }}
            >
              <p className="text-sm font-medium text-[var(--miluna-error-text)]">
                OCR gagal pada halaman ini
              </p>
              <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[var(--miluna-error-text)]">
                {activeImage.errorMessage ?? 'Terjadi kendala saat memproses gambar.'}
              </p>
              <button
                type="button"
                disabled={isProcessingOcr}
                onClick={() => void handleRunSinglePageOcr()}
                className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[var(--miluna-pink-500)] px-4 py-2 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-[var(--miluna-pink-600)] disabled:opacity-50"
              >
                <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Coba OCR Ulang</span>
              </button>
            </div>
          ) : activeImage.status === 'queued' ? (
            <div
              className="flex min-h-[320px] flex-1 flex-col items-center justify-center rounded-xl border bg-[var(--miluna-canvas)] p-6 text-center sm:min-h-[420px]"
              style={{ borderColor: 'var(--miluna-border)' }}
            >
              <p className="text-sm font-medium text-[var(--miluna-ink)]">
                Halaman &ldquo;{activeImage.fileName}&rdquo; belum diproses OCR
              </p>
              <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[var(--miluna-ink-muted)]">
                Jalankan OCR untuk mengekstrak teks{' '}
                {activeProject.translationConfig.sourceLanguage === 'ko'
                  ? 'Korea'
                  : activeProject.translationConfig.sourceLanguage === 'en'
                    ? 'Inggris'
                    : 'Korea & Inggris'}{' '}
                sesuai urutan baca {settings.comicType === 'manhwa' ? 'manhwa' : 'manga'}.
              </p>
              <button
                type="button"
                disabled={isProcessingOcr}
                onClick={() => void handleRunSinglePageOcr()}
                className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[var(--miluna-pink-500)] px-4 py-2 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-[var(--miluna-pink-600)] disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Jalankan OCR Halaman Ini</span>
              </button>
            </div>
          ) : panelTab === 'terjemahan' && isTranslating ? (
            <div
              className="flex min-h-[320px] flex-1 flex-col items-center justify-center gap-2 rounded-xl border bg-[var(--miluna-canvas)] p-6 text-center sm:min-h-[420px]"
              style={{ borderColor: 'var(--miluna-border)' }}
            >
              <Loader2
                className="h-6 w-6 animate-spin text-[var(--miluna-pink-500)]"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-[var(--miluna-ink)]">
                Sedang menerjemahkan dialog ke Bahasa Indonesia...
              </p>
              <p className="text-xs text-[var(--miluna-ink-muted)]">
                Menjaga keutuhan setiap balon percakapan sesuai urutan baca {settings.comicType}.
              </p>
            </div>
          ) : visibleBlocks.length === 0 ? (
            <div
              className="flex min-h-[320px] flex-1 flex-col items-center justify-center rounded-xl border bg-[var(--miluna-canvas)] p-6 text-center sm:min-h-[420px]"
              style={{ borderColor: 'var(--miluna-border)' }}
            >
              <p className="text-sm font-medium text-[var(--miluna-ink)]">
                Tidak ada teks yang terdeteksi pada halaman ini
              </p>
              <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[var(--miluna-ink-muted)]">
                Jika halaman hanya berisi gambar atau seluruh kategori output sedang dinonaktifkan, daftar akan tampil kosong.
              </p>
            </div>
          ) : panelTab === 'terjemahan' && !hasAnyTranslation ? (
            <div
              className="flex min-h-[320px] flex-1 flex-col items-center justify-center rounded-xl border bg-[var(--miluna-canvas)] p-6 text-center sm:min-h-[420px]"
              style={{ borderColor: 'var(--miluna-border)' }}
            >
              <p className="text-sm font-medium text-[var(--miluna-ink)]">
                OCR selesai ({visibleBlocks.length} blok dialog), belum diterjemahkan
              </p>
              <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-[var(--miluna-ink-muted)]">
                Terjemahkan seluruh dialog halaman ini dalam satu permintaan agar alur percakapan tetap nyambung dan hemat token.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  disabled={isProcessingOcr || isTranslating}
                  onClick={() => void handleTranslateCurrentPage()}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[var(--miluna-pink-500)] px-4 py-2 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-[var(--miluna-pink-600)] disabled:opacity-50"
                >
                  <Languages className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Terjemahkan Halaman Ini</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPanelTab('ocr')}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border bg-[var(--miluna-bg)] px-4 py-2 text-xs font-medium text-[var(--miluna-ink)] whitespace-nowrap transition-colors hover:bg-[var(--miluna-surface)]"
                  style={{ borderColor: 'var(--miluna-border-strong)' }}
                >
                  <span>Lihat OCR Asli</span>
                </button>
              </div>
            </div>
          ) : panelTab === 'terjemahan' ? (
            <div
              className="max-h-[70vh] flex-1 divide-y overflow-auto rounded-xl border bg-[var(--miluna-canvas)]"
              style={{ borderColor: 'var(--miluna-border)' }}
            >
              {visibleBlocks.map((blk, idx) => (
                <div
                  key={blk.id}
                  className="space-y-2 p-3.5 sm:p-4"
                  style={{ borderColor: 'var(--miluna-border)' }}
                >
                  {renderBlockMetadata(blk, idx)}
                  {blk.ocrText.trim() && (
                    <p className="text-xs leading-relaxed text-[var(--miluna-ink-subtle)]">
                      Asli: {blk.ocrText}
                    </p>
                  )}
                  <textarea
                    aria-label={`Terjemahan Indonesia blok ${idx + 1}`}
                    rows={Math.max(
                      1,
                      Math.min(5, Math.ceil((blk.translatedText || blk.ocrText).length / 42))
                    )}
                    value={blk.translatedText}
                    placeholder="Belum diterjemahkan..."
                    onChange={(e) =>
                      void updateImageBlockText(activeImage.id, blk.id, {
                        translatedText: e.target.value,
                      })
                    }
                    className="w-full resize-y rounded-lg border bg-[var(--miluna-bg)] px-3 py-2 text-xs leading-relaxed text-[var(--miluna-ink)] placeholder:text-[var(--miluna-ink-subtle)] focus:border-[var(--miluna-pink-500)] focus:outline-none sm:text-sm"
                    style={{ borderColor: 'var(--miluna-border)' }}
                  />
                </div>
              ))}
            </div>
          ) : (
            <div
              className="max-h-[70vh] flex-1 divide-y overflow-auto rounded-xl border bg-[var(--miluna-canvas)]"
              style={{ borderColor: 'var(--miluna-border)' }}
            >
              {visibleBlocks.map((blk, idx) => (
                <div
                  key={blk.id}
                  className="space-y-2 p-3.5 sm:p-4"
                  style={{ borderColor: 'var(--miluna-border)' }}
                >
                  {renderBlockMetadata(blk, idx)}
                  <textarea
                    aria-label={`Teks OCR blok ${idx + 1}`}
                    rows={Math.max(1, Math.min(5, Math.ceil(blk.ocrText.length / 42)))}
                    value={blk.ocrText}
                    onChange={(e) =>
                      void updateImageBlockText(activeImage.id, blk.id, {
                        ocrText: e.target.value,
                      })
                    }
                    className="w-full resize-y rounded-lg border bg-[var(--miluna-bg)] px-3 py-2 text-xs leading-relaxed text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none sm:text-sm"
                    style={{ borderColor: 'var(--miluna-border)' }}
                  />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
