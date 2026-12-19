import type { ReactNode } from 'react';
import { TopNav } from './TopNav';

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--miluna-canvas)] text-[var(--miluna-ink)]">
      <TopNav />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-20 pt-6 sm:px-6 sm:pt-8 md:pb-12 lg:px-8">
        {children}
      </main>
    </div>
  );
}
