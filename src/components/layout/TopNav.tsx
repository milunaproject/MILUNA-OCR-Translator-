import { Home, Layers, Settings, Sparkles } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { NavTab } from '../../types/miluna';

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  mobileLabel: string;
  icon: typeof Home;
}> = [
  { id: 'beranda', label: 'Beranda', mobileLabel: 'Beranda', icon: Home },
  { id: 'workspace', label: 'Workspace', mobileLabel: 'Workspace', icon: Layers },
  {
    id: 'gaya_terjemahan',
    label: 'Gaya Terjemahan',
    mobileLabel: 'Gaya',
    icon: Sparkles,
  },
  { id: 'pengaturan', label: 'Pengaturan', mobileLabel: 'Pengaturan', icon: Settings },
];

export function TopNav() {
  const { activeTab, setActiveTab } = useApp();

  const handlePrimaryAction = () => {
    if (activeTab === 'workspace') {
      setActiveTab('beranda');
    } else {
      setActiveTab('workspace');
    }
  };

  const primaryActionLabel =
    activeTab === 'workspace' ? 'Antrean Gambar' : 'Buka Workspace';

  return (
    <>
      <header
        className="w-full border-b bg-[var(--miluna-bg)]"
        style={{ borderColor: 'var(--miluna-border)' }}
      >
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 lg:gap-8 lg:px-8">
          <button
            type="button"
            onClick={() => setActiveTab('beranda')}
            className="font-display text-base font-semibold tracking-tight text-[var(--miluna-ink)] whitespace-nowrap shrink-0 transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)] sm:text-lg"
          >
            MILUNA OCR Translator
          </button>

          <nav
            aria-label="Navigasi utama"
            className="hidden items-center gap-6 md:flex lg:gap-7"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative py-4 text-sm font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)] ${
                    isActive
                      ? 'text-[var(--miluna-pink-text)]'
                      : 'text-[var(--miluna-ink-muted)] hover:text-[var(--miluna-ink)]'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[var(--miluna-pink-500)]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handlePrimaryAction}
              className="rounded-lg bg-[var(--miluna-pink-500)] px-3.5 py-2 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors duration-150 hover:bg-[var(--miluna-pink-600)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--miluna-pink-500)] sm:px-4 sm:text-sm"
            >
              {primaryActionLabel}
            </button>
          </div>
        </div>
      </header>

      <nav
        aria-label="Navigasi seluler"
        className="fixed inset-x-0 bottom-0 z-30 grid h-14 grid-cols-4 border-t bg-[var(--miluna-bg)]/95 backdrop-blur-sm md:hidden"
        style={{ borderColor: 'var(--miluna-border)' }}
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              title={item.label}
              className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 px-1 text-[11px] leading-tight font-medium whitespace-nowrap transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--miluna-pink-500)] ${
                isActive
                  ? 'text-[var(--miluna-pink-text)] bg-[var(--miluna-pink-50)]'
                  : 'text-[var(--miluna-ink-muted)] hover:text-[var(--miluna-ink)]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-full">{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
