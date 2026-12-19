import { ApiSettingsSection } from '../components/settings/ApiSettingsSection';

export function PengaturanPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <section className="border-b pb-5" style={{ borderColor: 'var(--miluna-border)' }}>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--miluna-ink)] sm:text-3xl">
          Pengaturan API
        </h1>
        <p className="mt-1 text-sm text-[var(--miluna-ink-muted)]">
          Halaman ini khusus untuk konfigurasi penyedia API dan API Key pribadi Anda (SumoPod AI atau Custom API Provider).
        </p>
      </section>

      <div
        className="rounded-2xl border bg-[var(--miluna-bg)]"
        style={{ borderColor: 'var(--miluna-border)' }}
      >
        <ApiSettingsSection />
      </div>
    </div>
  );
}
