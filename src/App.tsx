import { AppShell } from './components/layout/AppShell';
import { AppProvider, useApp } from './context/AppContext';
import { BerandaPage } from './pages/BerandaPage';
import { GayaTerjemahanPage } from './pages/GayaTerjemahanPage';
import { PengaturanPage } from './pages/PengaturanPage';
import { WorkspacePage } from './pages/WorkspacePage';

function MainView() {
  const { activeTab } = useApp();

  if (activeTab === 'workspace') {
    return <WorkspacePage />;
  }
  if (activeTab === 'gaya_terjemahan') {
    return <GayaTerjemahanPage />;
  }
  if (activeTab === 'pengaturan') {
    return <PengaturanPage />;
  }
  return <BerandaPage />;
}

export default function App() {
  return (
    <AppProvider>
      <AppShell>
        <MainView />
      </AppShell>
    </AppProvider>
  );
}
