import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  BookOpen,
  Eye,
  ImagePlus,
  Languages,
  Loader2,
  Play,
  RotateCw,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { StatusText } from '../components/common/StatusText';
import { TRANSLATION_STYLE_OPTIONS } from '../constants/translationDefaults';
import { useApp } from '../context/AppContext';
import type { ComicType, UploadBatchSummary } from '../types/miluna';
import { ACCEPTED_IMAGE_ACCEPT, formatFileSize } from '../utils/imageValidation';
import { selectTranslatableBlocks } from '../utils/translationContract';

const COMIC_MODE_INFO: Record<
  ComicType,
  { title: string; subtitle: string; readingRule: string }
> = {
  manhwa: {
    title: 'Manhwa',
    subtitle: 'Webtoon vertikal · Atas ke bawah',
    readingRule:
      'Membaca panel vertikal dan balon percakapan secara berurutan dari atas ke bawah sesuai alur visual.',
  },
  manga: {
    title: 'Manga',
    subtitle: 'Halaman Jepang · Kanan ke kiri',
    readingRule:
      'Mendeteksi batas panel lalu membaca panel kanan terlebih dahulu dan balon dari kanan ke kiri.',
  },
};

export function BerandaPage() {
  const {
    settings,
    updateSettings,
    translationStore,
    setActiveProject,
    activeProject,
    effectiveGlossary,
    apiConfigSummary,
    queue,
    isHydratingQueue,
    isUploadingImages,
    isProcessingOcr,
    isTranslating,
    isStoppingBatch,
    queueError,
    activeImageIndex,
    setActiveImageIndex,
    addImagesToQueue,
    removeImageFromQueue,
    moveQueueItem,
    sortQueueByNaturalName,
    clearQueue,
    stopBatchProcess,
    startQueueOcr,
    translateQueuePages,
    statusNote,
    setActiveTab,
  } = useApp();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef<number>(0);

  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [autoTranslateAfterOcr, setAutoTranslateAfterOcr] = useState<boolean>(true);
  const [safeApiPacing, setSafeApiPacing] = useState<boolean>(true);
  const [batchSummary, setBatchSummary] = useState<UploadBatchSummary | null>(null);
  const [ocrNotice, setOcrNotice] = useState<{
    type: 'info' | 'success' | 'error';
    text: string;
    needsApiSetup?: boolean;
  } | null>(null);

  const selectedMode = COMIC_MODE_INFO[settings.comicType];

  const handleFilesSelected = async (files: FileList | File[]) => {
    setOcrNotice(null);
    const result = await addImagesToQueue(files);
    setBatchSummary(result);
  };

  const handleFileInputChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (files && files.length > 0) {
      await handleFilesSelected(files);
    }
    event.target.value = '';
  };

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current += 1;
    if (event.dataTransfer.types.includes('Files')) {
      setIsDragging(true);
    }
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);

    const files = event.dataTransfer.files;
    if (files && files.length > 0) {
      await handleFilesSelected(files);
    }
  };

  const handleOpenFilePicker = () => {
    fileInputRef.current?.click();
  };

  const handleStartOcrClick = async (reprocessAll = false) => {
    if (queue.length === 0 || isProcessingOcr || isTranslating) return;
    setOcrNotice(null);

    const summary = await startQueueOcr({
      reprocessAll,
      autoTranslate: autoTranslateAfterOcr,
      paceDelayMs: safeApiPacing && queue.length > 1 ? 1400 : 0,
    });
    if (summary.missingApiConfig) {
      setOcrNotice({
        type: 'error',
        text: 'API Key pribadi belum dikonfigurasi. Simpan API Key SumoPod AI atau Custom Provider di Pengaturan terlebih dahulu.',
        needsApiSetup: true,
      });
      return;
    }

    if (summary.processed === 0 && !summary.stopped) {
      setOcrNotice({
        type: 'info',
        text: 'Semua gambar di antrean sudah selesai diproses. Gunakan tombol Ulang jika ingin menjalankan OCR kembali.',
      });
      return;
    }

    const trFailed = summary.translationFailed ?? 0;

    if (summary.stopped) {
      setOcrNotice({
        type: 'info',
        text: `Proses batch dihentikan: ${summary.succeeded} halaman selesai disimpan${summary.failed > 0 ? `, ${summary.failed} gagal` : ''}.`,
      });
      return;
    }

    if (summary.failed === 0 && trFailed === 0) {
      setOcrNotice({
        type: 'success',
        text: autoTranslateAfterOcr
          ? `OCR dan terjemahan Bahasa Indonesia selesai untuk ${summary.succeeded} halaman. Buka Workspace untuk meninjau hasilnya.`
          : `OCR selesai untuk ${summary.succeeded} halaman. Klik Terjemahkan Hasil OCR atau buka Workspace untuk menerjemahkan.`,
      });
    } else if (summary.failed === 0 && trFailed > 0) {
      setOcrNotice({
        type: 'error',
        text: `OCR berhasil untuk ${summary.succeeded} halaman, tetapi terjemahan gagal pada ${trFailed} halaman. Anda dapat langsung menekan Terjemahkan Hasil OCR tanpa mengulang OCR.`,
      });
    } else {
      setOcrNotice({
        type: 'error',
        text: `Proses selesai: ${summary.succeeded} berhasil, ${summary.failed} gagal OCR${trFailed > 0 ? `, ${trFailed} gagal terjemahan` : ''}. Periksa pesan pada antrean.`,
      });
    }
  };

  const handleTranslatePendingClick = async () => {
    if (queue.length === 0 || isProcessingOcr || isTranslating) return;
    setOcrNotice(null);

    const summary = await translateQueuePages({
      paceDelayMs: safeApiPacing && queue.length > 1 ? 1400 : 0,
    });
    if (summary.missingApiConfig) {
      setOcrNotice({
        type: 'error',
        text: 'API Key pribadi belum dikonfigurasi. Simpan API Key di Pengaturan terlebih dahulu.',
        needsApiSetup: true,
      });
      return;
    }

    if (summary.processed === 0 && !summary.stopped) {
      setOcrNotice({
        type: 'info',
        text: 'Semua hasil OCR di antrean sudah memiliki terjemahan Bahasa Indonesia.',
      });
      return;
    }

    if (summary.stopped) {
      setOcrNotice({
        type: 'info',
        text: `Penerjemahan dihentikan: ${summary.succeeded} halaman berhasil diterjemahkan.`,
      });
      return;
    }

    if (summary.failed === 0) {
      setOcrNotice({
        type: 'success',
        text: `Terjemahan Bahasa Indonesia berhasil untuk ${summary.succeeded} halaman.`,
      });
    } else {
      setOcrNotice({
        type: 'error',
        text: `Terjemahan selesai: ${summary.succeeded} berhasil, ${summary.failed} gagal. Periksa pesan kesalahan pada antrean.`,
      });
    }
  };

  const pagesNeedingTranslationCount = queue.filter((item) => {
    if (item.status !== 'done' || item.blocks.length === 0) return false;
    return selectTranslatableBlocks(item.blocks, settings.sfxEnabled).some((inp) => {
      const matched = item.blocks.find((b) => (b.bubbleId || b.id) === inp.bubbleId);
      return !matched?.translatedText.trim();
    });
  }).length;

  const hasUploadFeedback =
    batchSummary !== null &&
    (batchSummary.addedCount > 0 ||
      batchSummary.duplicateFiles.length > 0 ||
      batchSummary.invalidFiles.length > 0);

  return (
    <div className="space-y-8">
      <section
        className="flex flex-col gap-3 border-b pb-6 sm:flex-row sm:items-end sm:justify-between"
        style={{ borderColor: 'var(--miluna-border)' }}
      >
        <div className="space-y-1.5">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--miluna-ink)] text-balance sm:text-3xl">
            Penerjemah OCR Manhwa &amp; Manga
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-[var(--miluna-ink-muted)] sm:text-base">
            Baca teks Korea dan Inggris sesuai urutan panel komik, lalu terjemahkan ke Bahasa Indonesia yang natural dan rapi.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab('pengaturan')}
          className="inline-flex items-center gap-2 self-start rounded-lg border bg-[var(--miluna-bg)] px-4 py-2 text-xs font-medium text-[var(--miluna-ink)] whitespace-nowrap shrink-0 transition-colors hover:bg-[var(--miluna-pink-50)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)] sm:self-auto sm:text-sm"
          style={{ borderColor: 'var(--miluna-border-strong)' }}
        >
          <SlidersHorizontal className="h-4 w-4 text-[var(--miluna-pink-500)]" aria-hidden="true" />
          <span>Pengaturan</span>
        </button>
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Kolom Kiri: Upload & Antrean Gambar */}
        <section
          aria-label="Upload dan Antrean Gambar"
          className="rounded-2xl border bg-[var(--miluna-bg)] p-5 sm:p-6 lg:col-span-7"
          style={{ borderColor: 'var(--miluna-border)' }}
        >
          <div className="flex items-center justify-between gap-4 pb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-[var(--miluna-ink)] sm:text-lg">
                Upload Gambar
              </h2>
              <p className="text-xs text-[var(--miluna-ink-muted)] sm:text-sm">
                Siapkan satu atau banyak halaman komik untuk diproses berurutan.
              </p>
            </div>
            <span className="tabular-nums text-xs font-medium text-[var(--miluna-ink-muted)] whitespace-nowrap">
              {queue.length} gambar
            </span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={ACCEPTED_IMAGE_ACCEPT}
            onChange={handleFileInputChange}
            className="sr-only"
            aria-label="Pilih file gambar komik"
          />

          <div
            onDragEnter={handleDragEnter}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`rounded-xl border border-dashed transition-colors duration-150 ${
              isDragging
                ? 'border-[var(--miluna-pink-500)] bg-[var(--miluna-pink-100)]/70'
                : 'border-[var(--miluna-pink-300)] bg-[var(--miluna-surface)] hover:bg-[var(--miluna-pink-50)]'
            }`}
          >
            <button
              type="button"
              onClick={handleOpenFilePicker}
              disabled={isUploadingImages}
              className="group flex w-full flex-col items-center justify-center px-6 py-9 text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)] disabled:opacity-60 sm:py-10"
            >
              <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--miluna-pink-100)] text-[var(--miluna-pink-text)] transition-transform duration-150 group-hover:scale-105">
                <ImagePlus className="h-5 w-5" aria-hidden="true" />
              </div>
              <span className="text-sm font-medium text-[var(--miluna-ink)]">
                {isUploadingImages
                  ? 'Memproses gambar ke antrean...'
                  : isDragging
                    ? 'Lepaskan gambar di sini'
                    : 'Pilih atau letakkan gambar komik di sini'}
              </span>
              <span className="mt-1 text-xs text-[var(--miluna-ink-muted)]">
                Mendukung JPG, JPEG, PNG, dan WEBP · Satu atau banyak file sekaligus
              </span>
            </button>
          </div>

          {queueError && (
            <div
              role="alert"
              className="mt-4 rounded-xl border bg-[var(--miluna-error-bg)] px-4 py-3 text-xs leading-relaxed text-[var(--miluna-error-text)] sm:text-sm"
              style={{ borderColor: '#f3c6cf' }}
            >
              {queueError}
            </div>
          )}

          {hasUploadFeedback && batchSummary && (
            <div
              role="status"
              className="mt-4 space-y-1.5 rounded-xl border bg-[var(--miluna-blue-50)] px-4 py-3 text-xs leading-relaxed text-[var(--miluna-blue-text)] sm:text-sm"
              style={{ borderColor: 'var(--miluna-blue-200)' }}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  {batchSummary.addedCount > 0 && (
                    <p className="font-medium">
                      {batchSummary.addedCount} gambar berhasil ditambahkan ke antrean.
                    </p>
                  )}
                  {batchSummary.duplicateFiles.length > 0 && (
                    <p>
                      {batchSummary.duplicateFiles.length} file dilewati karena sudah ada di antrean:{' '}
                      {batchSummary.duplicateFiles.join(', ')}.
                    </p>
                  )}
                  {batchSummary.invalidFiles.length > 0 && (
                    <div className="text-[var(--miluna-error-text)]">
                      {batchSummary.invalidFiles.map((item) => (
                        <p key={item.name}>
                          {item.name}: {item.reason}
                        </p>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setBatchSummary(null)}
                  aria-label="Tutup pesan upload"
                  className="rounded-lg p-1 text-[var(--miluna-blue-text)]/70 transition-colors hover:bg-[var(--miluna-blue-100)] hover:text-[var(--miluna-blue-text)]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {/* Antrean Gambar */}
          <div className="mt-6 border-t pt-5" style={{ borderColor: 'var(--miluna-border)' }}>
            <div className="flex items-center justify-between gap-3 pb-3">
              <div className="flex items-center gap-2">
                <h3 className="font-display text-sm font-semibold text-[var(--miluna-ink)]">
                  Antrean Gambar
                </h3>
                <span className="text-xs text-[var(--miluna-ink-subtle)]">
                  · Urutan sesuai daftar
                </span>
              </div>

              {queue.length > 0 && (
                <div className="flex items-center gap-3">
                  {queue.length > 1 && (
                    <button
                      type="button"
                      disabled={isProcessingOcr || isTranslating}
                      onClick={() => void sortQueueByNaturalName()}
                      title="Urutkan halaman sesuai nomor pada nama file"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--miluna-ink-muted)] whitespace-nowrap transition-colors hover:text-[var(--miluna-pink-text)] disabled:opacity-45"
                    >
                      <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Urutkan Nama</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isProcessingOcr || isTranslating}
                    onClick={() => void clearQueue()}
                    className="text-xs font-medium text-[var(--miluna-ink-muted)] whitespace-nowrap transition-colors hover:text-[var(--miluna-error-text)] disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)]"
                  >
                    Hapus semua
                  </button>
                </div>
              )}
            </div>

            {isHydratingQueue ? (
              <div
                className="rounded-xl border bg-[var(--miluna-canvas)] px-4 py-8 text-center"
                style={{ borderColor: 'var(--miluna-border)' }}
              >
                <p className="text-sm text-[var(--miluna-ink-muted)]">
                  Memuat antrean gambar tersimpan...
                </p>
              </div>
            ) : queue.length === 0 ? (
              <div
                className="rounded-xl border bg-[var(--miluna-canvas)] px-4 py-8 text-center"
                style={{ borderColor: 'var(--miluna-border)' }}
              >
                <p className="text-sm font-medium text-[var(--miluna-ink-muted)]">
                  Belum ada gambar dalam antrean
                </p>
                <p className="mt-1 text-xs text-[var(--miluna-ink-subtle)]">
                  Halaman yang diunggah akan tampil di sini beserta status prosesnya.
                </p>
              </div>
            ) : (
              <ul
                aria-label="Daftar gambar dalam antrean"
                className="divide-y rounded-xl border bg-[var(--miluna-canvas)] overflow-hidden"
                style={{ borderColor: 'var(--miluna-border)' }}
              >
                {queue.map((item, idx) => {
                  const isActive = idx === activeImageIndex;
                  return (
                    <li
                      key={item.id}
                      style={{ borderColor: 'var(--miluna-border)' }}
                      className={`transition-colors duration-150 ${
                        isActive ? 'bg-[var(--miluna-pink-50)]' : 'hover:bg-[var(--miluna-surface)]'
                      }`}
                    >
                      <div className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
                        <button
                          type="button"
                          onClick={() => setActiveImageIndex(idx)}
                          aria-pressed={isActive}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)]"
                        >
                          <span
                            className={`tabular-nums w-6 shrink-0 text-xs font-semibold ${
                              isActive
                                ? 'text-[var(--miluna-pink-text)]'
                                : 'text-[var(--miluna-ink-subtle)]'
                            }`}
                          >
                            {String(idx + 1).padStart(2, '0')}
                          </span>

                          <img
                            src={item.thumbnailUrl}
                            alt={item.fileName}
                            referrerPolicy="no-referrer"
                            className="h-14 w-11 shrink-0 rounded-lg border bg-[var(--miluna-bg)] object-cover"
                            style={{
                              borderColor: isActive
                                ? 'var(--miluna-pink-300)'
                                : 'var(--miluna-border)',
                            }}
                          />

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <p
                                title={item.fileName}
                                className="truncate text-sm font-medium text-[var(--miluna-ink)]"
                              >
                                {item.fileName}
                              </p>
                              {isActive && (
                                <span className="shrink-0 text-xs font-semibold text-[var(--miluna-pink-text)]">
                                  · Aktif
                                </span>
                              )}
                            </div>

                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--miluna-ink-muted)]">
                              <span className="tabular-nums">{formatFileSize(item.fileSize)}</span>
                              {item.width && item.height && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums">
                                    {item.width}×{item.height}
                                  </span>
                                </>
                              )}
                              <span aria-hidden="true">·</span>
                              <StatusText status={item.status} />
                              {item.blocks.length > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums">
                                    {item.blocks.length} blok
                                  </span>
                                  {item.blocks.some((b) => b.translatedText.trim().length > 0) && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="text-[var(--miluna-success-text)]">
                                        Terjemahan siap
                                      </span>
                                    </>
                                  )}
                                </>
                              )}
                            </div>

                            {item.errorMessage && (
                              <p className="mt-1 text-xs text-[var(--miluna-error-text)]">
                                {item.errorMessage}
                              </p>
                            )}
                          </div>
                        </button>

                        <div className="flex items-center gap-0.5 shrink-0">
                          {queue.length > 1 && (
                            <>
                              <button
                                type="button"
                                disabled={idx === 0 || isProcessingOcr || isTranslating}
                                onClick={() => void moveQueueItem(item.id, 'up')}
                                title="Naikkan urutan halaman"
                                aria-label={`Naikkan urutan ${item.fileName}`}
                                className="inline-flex min-h-[36px] min-w-[32px] items-center justify-center rounded-lg text-[var(--miluna-ink-muted)] transition-colors hover:bg-[var(--miluna-surface)] hover:text-[var(--miluna-ink)] disabled:cursor-not-allowed disabled:opacity-30"
                              >
                                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === queue.length - 1 || isProcessingOcr || isTranslating}
                                onClick={() => void moveQueueItem(item.id, 'down')}
                                title="Turunkan urutan halaman"
                                aria-label={`Turunkan urutan ${item.fileName}`}
                                className="inline-flex min-h-[36px] min-w-[32px] items-center justify-center rounded-lg text-[var(--miluna-ink-muted)] transition-colors hover:bg-[var(--miluna-surface)] hover:text-[var(--miluna-ink)] disabled:cursor-not-allowed disabled:opacity-30"
                              >
                                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setActiveImageIndex(idx);
                              setActiveTab('workspace');
                            }}
                            title="Buka di Workspace"
                            aria-label={`Buka ${item.fileName} di Workspace`}
                            className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-[var(--miluna-ink-muted)] transition-colors hover:bg-[var(--miluna-pink-100)] hover:text-[var(--miluna-pink-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)]"
                          >
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          </button>

                          <button
                            type="button"
                            disabled={isProcessingOcr || isTranslating}
                            onClick={() => void removeImageFromQueue(item.id)}
                            title="Hapus gambar"
                            aria-label={`Hapus ${item.fileName}`}
                            className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-[var(--miluna-ink-muted)] transition-colors hover:bg-[var(--miluna-error-bg)] hover:text-[var(--miluna-error-text)] disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)]"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>

        {/* Kolom Kanan: Jenis Komik, Mulai OCR, & Status Proses */}
        <aside
          aria-label="Pengaturan Proses OCR"
          className="rounded-2xl border bg-[var(--miluna-bg)] p-5 sm:p-6 lg:col-span-5"
          style={{ borderColor: 'var(--miluna-border)' }}
        >
          <div className="space-y-6">
            <div>
              <div className="flex items-center gap-2 pb-3">
                <BookOpen className="h-4 w-4 text-[var(--miluna-lavender-500)]" aria-hidden="true" />
                <h2 className="font-display text-base font-semibold text-[var(--miluna-ink)] sm:text-lg">
                  Jenis Komik
                </h2>
              </div>

              <div
                role="radiogroup"
                aria-label="Pilih jenis komik"
                className="grid grid-cols-2 gap-2 rounded-xl border bg-[var(--miluna-surface)] p-1.5"
                style={{ borderColor: 'var(--miluna-border)' }}
              >
                {(['manhwa', 'manga'] as ComicType[]).map((mode) => {
                  const active = settings.comicType === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => updateSettings({ comicType: mode })}
                      className={`min-h-[42px] rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--miluna-pink-500)] ${
                        active
                          ? 'border border-[var(--miluna-pink-200)] bg-[var(--miluna-bg)] text-[var(--miluna-pink-text)] shadow-xs'
                          : 'text-[var(--miluna-ink-muted)] hover:text-[var(--miluna-ink)]'
                      }`}
                    >
                      {COMIC_MODE_INFO[mode].title}
                    </button>
                  );
                })}
              </div>

              <div
                className="mt-3 rounded-xl border bg-[var(--miluna-lavender-50)] px-4 py-3"
                style={{ borderColor: 'var(--miluna-lavender-200)' }}
              >
                <p className="text-xs font-medium text-[var(--miluna-lavender-text)]">
                  {selectedMode.subtitle}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[var(--miluna-ink-muted)]">
                  {selectedMode.readingRule}
                </p>
              </div>
            </div>

            <div className="border-t pt-5" style={{ borderColor: 'var(--miluna-border)' }}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-[var(--miluna-ink)]">
                  Ringkasan Aktif
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveTab('gaya_terjemahan')}
                  className="text-xs font-medium text-[var(--miluna-pink-text)] hover:underline"
                >
                  Atur Gaya &amp; Glosarium
                </button>
              </div>
              <dl className="mt-3 space-y-2 text-xs sm:text-sm">
                <div className="flex items-center justify-between gap-3">
                  <dt className="shrink-0 text-[var(--miluna-ink-muted)]">
                    <label htmlFor="beranda-active-project">Project Aktif</label>
                  </dt>
                  <dd className="min-w-0 max-w-[60%]">
                    <select
                      id="beranda-active-project"
                      value={activeProject.id}
                      disabled={isProcessingOcr || isTranslating}
                      onChange={(e) => setActiveProject(e.target.value)}
                      className="max-w-full truncate rounded-lg border bg-[var(--miluna-canvas)] px-2.5 py-1 text-xs font-medium text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none disabled:opacity-60"
                      style={{ borderColor: 'var(--miluna-border-strong)' }}
                    >
                      {translationStore.projects.map((proj) => (
                        <option key={proj.id} value={proj.id}>
                          {proj.name}
                        </option>
                      ))}
                    </select>
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-[var(--miluna-ink-muted)]">Bahasa Sumber</dt>
                  <dd className="font-medium text-[var(--miluna-ink)]">
                    {activeProject.translationConfig.sourceLanguage === 'auto'
                      ? 'Otomatis (Korea / Inggris)'
                      : activeProject.translationConfig.sourceLanguage === 'ko'
                        ? 'Korea'
                        : 'Inggris'}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-[var(--miluna-ink-muted)]">Gaya Terjemahan</dt>
                  <dd className="truncate font-medium text-[var(--miluna-ink)]">
                    {TRANSLATION_STYLE_OPTIONS.find(
                      (s) => s.id === activeProject.translationConfig.translationStyle
                    )?.label ?? 'Natural sesuai konteks cerita'}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-[var(--miluna-ink-muted)]">Glosarium Efektif</dt>
                  <dd className="tabular-nums font-medium text-[var(--miluna-ink)]">
                    {effectiveGlossary.length} istilah
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-[var(--miluna-ink-muted)]">Deteksi SFX</dt>
                  <dd className="font-medium text-[var(--miluna-ink)]">
                    {settings.sfxEnabled ? 'Aktif (ON)' : 'Nonaktif (OFF)'}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-[var(--miluna-ink-muted)]">Status API</dt>
                  <dd className="font-medium text-[var(--miluna-ink)]">
                    {apiConfigSummary.configured
                      ? `${apiConfigSummary.provider === 'sumopod' ? 'SumoPod AI' : 'Custom'} (${apiConfigSummary.maskedKey})`
                      : 'Belum dikonfigurasi'}
                  </dd>
                </div>
              </dl>
            </div>

            <div className="space-y-3 border-t pt-5" style={{ borderColor: 'var(--miluna-border)' }}>
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border bg-[var(--miluna-canvas)] px-3.5 py-2.5 text-xs text-[var(--miluna-ink)]" style={{ borderColor: 'var(--miluna-border)' }}>
                <span>Langsung terjemahkan ke Bahasa Indonesia</span>
                <input
                  type="checkbox"
                  checked={autoTranslateAfterOcr}
                  onChange={(e) => setAutoTranslateAfterOcr(e.target.checked)}
                  className="h-4 w-4 accent-[var(--miluna-pink-500)]"
                />
              </label>

              {queue.length > 1 && (
                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border bg-[var(--miluna-canvas)] px-3.5 py-2.5 text-xs text-[var(--miluna-ink-muted)]" style={{ borderColor: 'var(--miluna-border)' }}>
                  <span>Jeda aman antarhalaman (1,4 dtk)</span>
                  <input
                    type="checkbox"
                    checked={safeApiPacing}
                    onChange={(e) => setSafeApiPacing(e.target.checked)}
                    className="h-4 w-4 accent-[var(--miluna-pink-500)]"
                  />
                </label>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={queue.length === 0 || isProcessingOcr || isTranslating}
                  onClick={() => void handleStartOcrClick(false)}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--miluna-pink-500)] px-5 py-2.5 text-sm font-medium text-white whitespace-nowrap transition-colors duration-150 hover:bg-[var(--miluna-pink-600)] disabled:cursor-not-allowed disabled:bg-[var(--miluna-pink-200)] disabled:text-[var(--miluna-pink-text)]/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)]"
                >
                  {isProcessingOcr || isTranslating ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Play className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>
                    {isProcessingOcr
                      ? 'Memproses OCR...'
                      : isTranslating
                        ? 'Menerjemahkan...'
                        : 'Mulai OCR'}
                  </span>
                </button>

                {(isProcessingOcr || isTranslating) && (
                  <button
                    type="button"
                    disabled={isStoppingBatch}
                    onClick={stopBatchProcess}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border bg-[var(--miluna-error-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--miluna-error-text)] whitespace-nowrap transition-colors hover:bg-[#fae2e7] disabled:opacity-60"
                    style={{ borderColor: '#f3c6cf' }}
                  >
                    <Square className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isStoppingBatch ? 'Menghentikan...' : 'Hentikan'}</span>
                  </button>
                )}

                {queue.length > 0 &&
                  queue.every((q) => q.status === 'done') &&
                  !isProcessingOcr &&
                  !isTranslating && (
                    <button
                      type="button"
                      onClick={() => void handleStartOcrClick(true)}
                      title="Proses ulang seluruh antrean"
                      aria-label="Proses ulang seluruh antrean OCR"
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border bg-[var(--miluna-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--miluna-ink)] whitespace-nowrap transition-colors hover:bg-[var(--miluna-surface)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)]"
                      style={{ borderColor: 'var(--miluna-border-strong)' }}
                    >
                      <RotateCw className="h-4 w-4" aria-hidden="true" />
                      <span>Ulang</span>
                    </button>
                  )}
              </div>

              {pagesNeedingTranslationCount > 0 && !isProcessingOcr && (
                <button
                  type="button"
                  disabled={isTranslating}
                  onClick={() => void handleTranslatePendingClick()}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border bg-[var(--miluna-lavender-50)] px-4 py-2 text-xs font-medium text-[var(--miluna-lavender-text)] whitespace-nowrap transition-colors hover:bg-[var(--miluna-lavender-100)] disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-lavender-500)]"
                  style={{ borderColor: 'var(--miluna-lavender-200)' }}
                >
                  {isTranslating ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Languages className="h-4 w-4" aria-hidden="true" />
                  )}
                  <span>
                    {isTranslating
                      ? 'Menerjemahkan...'
                      : `Terjemahkan Hasil OCR (${pagesNeedingTranslationCount} halaman)`}
                  </span>
                </button>
              )}

              {ocrNotice && (
                <div
                  role={ocrNotice.type === 'error' ? 'alert' : 'status'}
                  className={`space-y-2 rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                    ocrNotice.type === 'error'
                      ? 'bg-[var(--miluna-error-bg)] text-[var(--miluna-error-text)]'
                      : ocrNotice.type === 'success'
                        ? 'bg-[var(--miluna-success-bg)] text-[var(--miluna-success-text)]'
                        : 'bg-[var(--miluna-blue-50)] text-[var(--miluna-blue-text)]'
                  }`}
                  style={{
                    borderColor:
                      ocrNotice.type === 'error'
                        ? '#f3c6cf'
                        : ocrNotice.type === 'success'
                          ? '#bfe6cd'
                          : 'var(--miluna-blue-200)',
                  }}
                >
                  <p>{ocrNotice.text}</p>
                  {ocrNotice.needsApiSetup && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('pengaturan')}
                      className="inline-flex items-center gap-1 font-semibold underline"
                    >
                      <span>Buka Pengaturan API</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between gap-3 text-xs text-[var(--miluna-ink-muted)]">
                <span>Status: {statusNote}</span>
                <button
                  type="button"
                  onClick={() => setActiveTab('workspace')}
                  className="inline-flex items-center gap-1 font-medium text-[var(--miluna-pink-text)] whitespace-nowrap shrink-0 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)]"
                >
                  <span>Workspace</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
