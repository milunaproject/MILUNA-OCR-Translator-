import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Save,
  Trash2,
  Wifi,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type {
  ApiConnectionStatus,
  ApiProvider,
  CustomApiFormat,
  VisionModelOption,
} from '../../types/miluna';
import {
  deleteApiConfig,
  saveApiConfig,
  testApiConnection,
} from '../../utils/apiConfigClient';

const STATUS_DISPLAY: Record<
  ApiConnectionStatus,
  { label: string; colorClass: string; Icon: typeof Clock }
> = {
  unconfigured: {
    label: 'Belum dikonfigurasi',
    colorClass: 'text-[var(--miluna-ink-muted)]',
    Icon: Clock,
  },
  testing: {
    label: 'Sedang menguji koneksi',
    colorClass: 'text-[var(--miluna-blue-text)]',
    Icon: Loader2,
  },
  connected: {
    label: 'Koneksi berhasil',
    colorClass: 'text-[var(--miluna-success-text)]',
    Icon: CheckCircle2,
  },
  failed: {
    label: 'Koneksi gagal',
    colorClass: 'text-[var(--miluna-error-text)]',
    Icon: AlertCircle,
  },
  saved: {
    label: 'Konfigurasi tersimpan',
    colorClass: 'text-[var(--miluna-success-text)]',
    Icon: CheckCircle2,
  },
};

function detectSuggestedFormat(endpoint: string): CustomApiFormat | null {
  const lower = endpoint.toLowerCase();
  if (lower.includes('generativelanguage.googleapis.com')) return 'gemini';
  if (lower.includes('api.anthropic.com')) return 'anthropic';
  return null;
}

export function ApiSettingsSection() {
  const {
    settings,
    updateSettings,
    apiConfigSummary,
    setApiConfigSummary,
    sumopodModels,
    isLoadingApiConfig,
  } = useApp();

  const [provider, setProvider] = useState<ApiProvider>(
    apiConfigSummary.configured ? apiConfigSummary.provider : settings.apiProvider
  );
  const [apiKeyInput, setApiKeyInput] = useState<string>('');
  const [showApiKey, setShowApiKey] = useState<boolean>(false);
  const [sumopodModel, setSumopodModel] = useState<string>(
    apiConfigSummary.configured && apiConfigSummary.provider === 'sumopod'
      ? apiConfigSummary.model
      : 'gpt-4o-mini'
  );
  const [customModelMode, setCustomModelMode] = useState<boolean>(false);
  const [customEndpoint, setCustomEndpoint] = useState<string>(
    apiConfigSummary.configured && apiConfigSummary.provider === 'custom'
      ? apiConfigSummary.customEndpoint
      : ''
  );
  const [customFormat, setCustomFormat] = useState<CustomApiFormat>(
    apiConfigSummary.configured && apiConfigSummary.provider === 'custom'
      ? apiConfigSummary.customFormat
      : 'openai_compatible'
  );
  const [customModel, setCustomModel] = useState<string>(
    apiConfigSummary.configured && apiConfigSummary.provider === 'custom'
      ? apiConfigSummary.model
      : ''
  );

  const [discoveredModels, setDiscoveredModels] = useState<VisionModelOption[]>([]);
  const [connectionStatus, setConnectionStatus] = useState<ApiConnectionStatus>(
    apiConfigSummary.configured ? 'saved' : 'unconfigured'
  );
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [needsConsentProbe, setNeedsConsentProbe] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Sync initial summary once loaded from server on mount/refresh
  useEffect(() => {
    if (isLoadingApiConfig) return;

    if (apiConfigSummary.configured) {
      setProvider(apiConfigSummary.provider);
      if (apiConfigSummary.provider === 'sumopod') {
        setSumopodModel(apiConfigSummary.model);
      } else {
        setCustomEndpoint(apiConfigSummary.customEndpoint);
        setCustomFormat(apiConfigSummary.customFormat);
        setCustomModel(apiConfigSummary.model);
      }
      setConnectionStatus('saved');
      setStatusMessage('');
    } else {
      setConnectionStatus('unconfigured');
    }
  }, [apiConfigSummary, isLoadingApiConfig]);

  const activeModel = provider === 'sumopod' ? sumopodModel : customModel;
  const isSavedForCurrentProvider =
    apiConfigSummary.configured && apiConfigSummary.provider === provider;

  const markDirty = () => {
    setNeedsConsentProbe(false);
    setStatusMessage('');
    setConnectionStatus(apiConfigSummary.configured ? 'saved' : 'unconfigured');
  };

  const handleProviderChange = (nextProvider: ApiProvider) => {
    setProvider(nextProvider);
    updateSettings({ apiProvider: nextProvider });
    setApiKeyInput('');
    setShowApiKey(false);
    setNeedsConsentProbe(false);
    setStatusMessage('');
    setDiscoveredModels([]);
    if (apiConfigSummary.configured && apiConfigSummary.provider === nextProvider) {
      setConnectionStatus('saved');
    } else {
      setConnectionStatus('unconfigured');
    }
  };

  const handleEndpointChange = (value: string) => {
    setCustomEndpoint(value);
    const suggested = detectSuggestedFormat(value);
    if (suggested) {
      setCustomFormat(suggested);
    }
    markDirty();
  };

  const handleTestConnection = async (allowPaidVisionProbe = false) => {
    setConnectionStatus('testing');
    setStatusMessage('');
    setNeedsConsentProbe(false);

    const result = await testApiConnection({
      provider,
      apiKey: apiKeyInput.trim(),
      model: activeModel.trim(),
      customEndpoint: provider === 'custom' ? customEndpoint.trim() : '',
      customFormat: provider === 'custom' ? customFormat : 'openai_compatible',
      allowPaidVisionProbe,
    });

    if (result.availableVisionModels && result.availableVisionModels.length > 0) {
      setDiscoveredModels(result.availableVisionModels);
    }

    if (result.ok) {
      setConnectionStatus('connected');
      setStatusMessage(result.message);
      setNeedsConsentProbe(false);
      return;
    }

    setConnectionStatus('failed');
    setStatusMessage(result.message);
    if (result.code === 'NEEDS_VISION_PROBE_CONSENT') {
      setNeedsConsentProbe(true);
    }
  };

  const handleSave = async () => {
    if (connectionStatus !== 'connected') return;
    setIsSaving(true);
    try {
      const savedSummary = await saveApiConfig({
        provider,
        apiKey: apiKeyInput.trim(),
        model: activeModel.trim(),
        customEndpoint: provider === 'custom' ? customEndpoint.trim() : '',
        customFormat: provider === 'custom' ? customFormat : 'openai_compatible',
      });

      setApiConfigSummary(savedSummary);
      updateSettings({ apiProvider: savedSummary.provider });
      // Clear plaintext key from client memory immediately after saving
      setApiKeyInput('');
      setShowApiKey(false);
      setConnectionStatus('saved');
      setStatusMessage(
        `Konfigurasi ${savedSummary.provider === 'sumopod' ? 'SumoPod AI' : 'Custom API'} tersimpan aman di server.`
      );
    } catch (err) {
      setConnectionStatus('failed');
      setStatusMessage(
        err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi API.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    setIsDeleting(true);
    try {
      const cleared = await deleteApiConfig();
      setApiConfigSummary(cleared);
      setApiKeyInput('');
      setShowApiKey(false);
      setDiscoveredModels([]);
      setNeedsConsentProbe(false);
      if (provider === 'custom') {
        setCustomEndpoint('');
        setCustomModel('');
      }
      setConnectionStatus('unconfigured');
      setStatusMessage('Konfigurasi API pribadi telah dihapus dari sesi ini.');
    } catch (err) {
      setConnectionStatus('failed');
      setStatusMessage(
        err instanceof Error ? err.message : 'Gagal menghapus konfigurasi API.'
      );
    } finally {
      setIsDeleting(false);
    }
  };

  // Merge default Vision models and discovered Vision models for SumoPod dropdown
  const mergedSumopodModels: VisionModelOption[] = (() => {
    const map = new Map<string, VisionModelOption>();
    for (const m of sumopodModels) {
      map.set(m.id, m);
    }
    for (const m of discoveredModels) {
      if (!map.has(m.id)) {
        map.set(m.id, m);
      }
    }
    if (sumopodModel && !map.has(sumopodModel)) {
      map.set(sumopodModel, {
        id: sumopodModel,
        label: sumopodModel,
        visionSupported: true,
      });
    }
    return Array.from(map.values());
  })();

  const statusMeta = STATUS_DISPLAY[connectionStatus];
  const StatusIcon = statusMeta.Icon;

  return (
    <section className="space-y-5 p-5 sm:p-6" style={{ borderColor: 'var(--miluna-border)' }}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="font-display text-base font-semibold text-[var(--miluna-ink)]">
            Pengaturan API Pribadi (BYOK)
          </h2>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--miluna-ink-muted)] sm:text-sm">
            Gunakan API Key pribadi Anda sendiri. Kunci disimpan terenkripsi per sesi di server dan tidak pernah disimpan dalam plaintext di browser.
          </p>
        </div>

        <div className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${statusMeta.colorClass}`}>
          <StatusIcon
            className={`h-4 w-4 shrink-0 ${connectionStatus === 'testing' ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{isLoadingApiConfig ? 'Memeriksa status...' : statusMeta.label}</span>
        </div>
      </div>

      {/* Pilihan Provider */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        {(
          [
            {
              id: 'sumopod',
              title: 'SumoPod AI',
              desc: 'Gateway resmi SumoPod AI dengan model Vision siap pakai.',
            },
            {
              id: 'custom',
              title: 'Custom API Provider',
              desc: 'Endpoint API sendiri (OpenAI-compatible, Gemini, atau Anthropic).',
            },
          ] as Array<{ id: ApiProvider; title: string; desc: string }>
        ).map((item) => {
          const active = provider === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleProviderChange(item.id)}
              className={`rounded-xl border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)] ${
                active
                  ? 'border-[var(--miluna-pink-300)] bg-[var(--miluna-pink-50)]'
                  : 'border-[var(--miluna-border)] bg-[var(--miluna-canvas)] hover:bg-[var(--miluna-surface)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[var(--miluna-ink)]">
                  {item.title}
                </span>
                {apiConfigSummary.configured && apiConfigSummary.provider === item.id && (
                  <span className="text-xs font-medium text-[var(--miluna-pink-text)]">
                    Aktif
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--miluna-ink-muted)]">
                {item.desc}
              </p>
            </button>
          );
        })}
      </div>

      {/* Info Kunci Tersimpan (Masked Only) */}
      {isSavedForCurrentProvider && (
        <div
          className="flex flex-col gap-1 rounded-xl border bg-[var(--miluna-surface)] px-4 py-3 text-xs text-[var(--miluna-ink)] sm:flex-row sm:items-center sm:justify-between"
          style={{ borderColor: 'var(--miluna-border)' }}
        >
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 shrink-0 text-[var(--miluna-pink-500)]" aria-hidden="true" />
            <span>
              API Key tersimpan:{' '}
              <span className="font-mono-code font-medium">{apiConfigSummary.maskedKey}</span>
            </span>
          </div>
          <span className="text-[var(--miluna-ink-muted)]">
            Model: <strong className="font-medium">{apiConfigSummary.model}</strong>
          </span>
        </div>
      )}

      {/* Form Konfigurasi Sesuai Provider */}
      <div className="space-y-4">
        {provider === 'custom' && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
            <div className="space-y-1.5 sm:col-span-7">
              <label
                htmlFor="custom-api-endpoint"
                className="block text-xs font-medium text-[var(--miluna-ink)] sm:text-sm"
              >
                API Endpoint
              </label>
              <input
                id="custom-api-endpoint"
                type="url"
                value={customEndpoint}
                onChange={(e) => handleEndpointChange(e.target.value)}
                placeholder="https://api.openai.com/v1"
                className="min-h-[42px] w-full rounded-xl border bg-[var(--miluna-canvas)] px-3.5 text-sm text-[var(--miluna-ink)] placeholder:text-[var(--miluna-ink-subtle)] focus:border-[var(--miluna-pink-500)] focus:outline-none"
                style={{ borderColor: 'var(--miluna-border-strong)' }}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-5">
              <label
                htmlFor="custom-api-format"
                className="block text-xs font-medium text-[var(--miluna-ink)] sm:text-sm"
              >
                Format &amp; Autentikasi
              </label>
              <select
                id="custom-api-format"
                value={customFormat}
                onChange={(e) => {
                  setCustomFormat(e.target.value as CustomApiFormat);
                  markDirty();
                }}
                className="min-h-[42px] w-full rounded-xl border bg-[var(--miluna-canvas)] px-3 text-sm text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none"
                style={{ borderColor: 'var(--miluna-border-strong)' }}
              >
                <option value="openai_compatible">OpenAI-Compatible (Bearer)</option>
                <option value="gemini">Google Gemini (x-goog-api-key)</option>
                <option value="anthropic">Anthropic (x-api-key)</option>
              </select>
            </div>
          </div>
        )}

        {/* Input API Key dengan Tombol Tampil/Sembunyikan */}
        <div className="space-y-1.5">
          <label
            htmlFor="byok-api-key-input"
            className="block text-xs font-medium text-[var(--miluna-ink)] sm:text-sm"
          >
            {isSavedForCurrentProvider ? 'Ganti API Key (opsional jika sudah tersimpan)' : 'API Key Pribadi'}
          </label>
          <div className="relative flex items-center">
            <input
              id="byok-api-key-input"
              type={showApiKey ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              value={apiKeyInput}
              onChange={(e) => {
                setApiKeyInput(e.target.value);
                markDirty();
              }}
              placeholder={
                isSavedForCurrentProvider
                  ? 'Masukkan API Key baru untuk mengganti...'
                  : provider === 'sumopod'
                    ? 'Masukkan API Key SumoPod Anda...'
                    : 'Masukkan API Key provider Anda...'
              }
              className="min-h-[42px] w-full rounded-xl border bg-[var(--miluna-canvas)] py-2 pl-3.5 pr-12 font-mono-code text-xs text-[var(--miluna-ink)] placeholder:font-sans placeholder:text-[var(--miluna-ink-subtle)] focus:border-[var(--miluna-pink-500)] focus:outline-none sm:text-sm"
              style={{ borderColor: 'var(--miluna-border-strong)' }}
            />
            <button
              type="button"
              onClick={() => setShowApiKey((prev) => !prev)}
              aria-label={showApiKey ? 'Sembunyikan API Key' : 'Tampilkan API Key'}
              title={showApiKey ? 'Sembunyikan API Key' : 'Tampilkan API Key'}
              className="absolute right-1.5 inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--miluna-ink-muted)] transition-colors hover:bg-[var(--miluna-surface)] hover:text-[var(--miluna-ink)]"
            >
              {showApiKey ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Pilihan / Input Model Vision */}
        {provider === 'sumopod' ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="sumopod-model-select"
                className="block text-xs font-medium text-[var(--miluna-ink)] sm:text-sm"
              >
                Model Vision SumoPod AI
              </label>
              <button
                type="button"
                onClick={() => {
                  setCustomModelMode((prev) => !prev);
                  markDirty();
                }}
                className="text-xs font-medium text-[var(--miluna-pink-text)] hover:underline"
              >
                {customModelMode ? 'Pilih dari daftar' : 'Isi nama model manual'}
              </button>
            </div>

            {customModelMode ? (
              <input
                id="sumopod-model-select"
                type="text"
                value={sumopodModel}
                onChange={(e) => {
                  setSumopodModel(e.target.value);
                  markDirty();
                }}
                placeholder="Contoh: gpt-4o-mini atau gemini-2.5-flash"
                className="min-h-[42px] w-full rounded-xl border bg-[var(--miluna-canvas)] px-3.5 text-sm text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none"
                style={{ borderColor: 'var(--miluna-border-strong)' }}
              />
            ) : (
              <select
                id="sumopod-model-select"
                value={sumopodModel}
                onChange={(e) => {
                  setSumopodModel(e.target.value);
                  markDirty();
                }}
                className="min-h-[42px] w-full rounded-xl border bg-[var(--miluna-canvas)] px-3.5 text-sm text-[var(--miluna-ink)] focus:border-[var(--miluna-pink-500)] focus:outline-none"
                style={{ borderColor: 'var(--miluna-border-strong)' }}
              >
                {mergedSumopodModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            )}
          </div>
        ) : (
          <div className="space-y-1.5">
            <label
              htmlFor="custom-model-input"
              className="block text-xs font-medium text-[var(--miluna-ink)] sm:text-sm"
            >
              Nama Model (mendukung Vision)
            </label>
            <input
              id="custom-model-input"
              type="text"
              list="custom-discovered-models"
              value={customModel}
              onChange={(e) => {
                setCustomModel(e.target.value);
                markDirty();
              }}
              placeholder="Contoh: gpt-4o-mini, gemini-2.5-flash, claude-3-5-sonnet-latest"
              className="min-h-[42px] w-full rounded-xl border bg-[var(--miluna-canvas)] px-3.5 text-sm text-[var(--miluna-ink)] placeholder:text-[var(--miluna-ink-subtle)] focus:border-[var(--miluna-pink-500)] focus:outline-none"
              style={{ borderColor: 'var(--miluna-border-strong)' }}
            />
            {discoveredModels.length > 0 && (
              <datalist id="custom-discovered-models">
                {discoveredModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </datalist>
            )}
          </div>
        )}
      </div>

      {/* Pesan Status Koneksi / Error */}
      {statusMessage && (
        <div
          role={connectionStatus === 'failed' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-xs leading-relaxed sm:text-sm ${
            connectionStatus === 'failed'
              ? 'bg-[var(--miluna-error-bg)] text-[var(--miluna-error-text)]'
              : connectionStatus === 'connected' || connectionStatus === 'saved'
                ? 'bg-[var(--miluna-success-bg)] text-[var(--miluna-success-text)]'
                : 'bg-[var(--miluna-blue-50)] text-[var(--miluna-blue-text)]'
          }`}
          style={{
            borderColor:
              connectionStatus === 'failed'
                ? '#f3c6cf'
                : connectionStatus === 'connected' || connectionStatus === 'saved'
                  ? '#bfe6cd'
                  : 'var(--miluna-blue-200)',
          }}
        >
          <p>{statusMessage}</p>

          {needsConsentProbe && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleTestConnection(true)}
                className="rounded-lg bg-[var(--miluna-pink-500)] px-3.5 py-1.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-[var(--miluna-pink-600)]"
              >
                Izinkan Uji Vision Ringan
              </button>
              <button
                type="button"
                onClick={() => {
                  setNeedsConsentProbe(false);
                  setStatusMessage('');
                  setConnectionStatus(apiConfigSummary.configured ? 'saved' : 'unconfigured');
                }}
                className="rounded-lg border bg-[var(--miluna-bg)] px-3 py-1.5 text-xs font-medium text-[var(--miluna-ink)] whitespace-nowrap"
                style={{ borderColor: 'var(--miluna-border-strong)' }}
              >
                Batal
              </button>
            </div>
          )}
        </div>
      )}

      {/* Tombol Aksi */}
      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        <button
          type="button"
          onClick={() => void handleTestConnection(false)}
          disabled={connectionStatus === 'testing' || isSaving || isDeleting}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border bg-[var(--miluna-bg)] px-4 py-2 text-xs font-medium text-[var(--miluna-ink)] whitespace-nowrap transition-colors hover:bg-[var(--miluna-blue-50)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)] sm:text-sm"
          style={{ borderColor: 'var(--miluna-border-strong)' }}
        >
          {connectionStatus === 'testing' ? (
            <Loader2 className="h-4 w-4 animate-spin text-[var(--miluna-blue-500)]" aria-hidden="true" />
          ) : (
            <Wifi className="h-4 w-4 text-[var(--miluna-blue-500)]" aria-hidden="true" />
          )}
          <span>Tes Koneksi</span>
        </button>

        <button
          type="button"
          onClick={() => void handleSave()}
          disabled={connectionStatus !== 'connected' || isSaving || isDeleting}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[var(--miluna-pink-500)] px-5 py-2 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-[var(--miluna-pink-600)] disabled:cursor-not-allowed disabled:bg-[var(--miluna-pink-200)] disabled:text-[var(--miluna-pink-text)]/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)] sm:text-sm"
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          <span>{isSaving ? 'Menyimpan...' : 'Simpan'}</span>
        </button>

        {apiConfigSummary.configured && (
          <button
            type="button"
            onClick={() => void handleDelete()}
            disabled={connectionStatus === 'testing' || isSaving || isDeleting}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border bg-[var(--miluna-bg)] px-4 py-2 text-xs font-medium text-[var(--miluna-error-text)] whitespace-nowrap transition-colors hover:bg-[var(--miluna-error-bg)] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)] sm:ml-auto sm:text-sm"
            style={{ borderColor: '#f3c6cf' }}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            <span>{provider === 'sumopod' ? 'Hapus API Key' : 'Hapus Konfigurasi'}</span>
          </button>
        )}
      </div>

      <p className="text-xs leading-relaxed text-[var(--miluna-ink-subtle)]">
        {apiConfigSummary.storageNotice}
      </p>
    </section>
  );
}
