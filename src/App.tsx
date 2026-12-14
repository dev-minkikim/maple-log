import { Loader2, Settings } from 'lucide-react';
import { lazy, Suspense } from 'react';
import AccountMenu from './components/AccountMenu';
import CharacterHeader from './components/CharacterHeader';
import LogFormModal from './components/LogFormModal';
import LogHistoryTable from './components/LogHistoryTable';
import SettingsModal from './components/SettingsModal';
import SyncNotice from './components/SyncNotice';
import TimerPanel from './components/TimerPanel';
import ToastContainer from './components/ToastContainer';
import { useMapleLog } from './context/MapleLogContext';

// Recharts가 포함된 대시보드는 별도 청크로 분리 (타이머·기록 UI가 먼저 뜨도록)
const DashboardStats = lazy(() => import('./components/DashboardStats'));

function DashboardFallback() {
  return (
    <div className="card flex h-72 items-center justify-center text-slate-500">
      <Loader2 className="size-5 animate-spin" aria-label="통계 불러오는 중" />
    </div>
  );
}

function Logo() {
  return (
    <div className="flex items-center gap-2">
      <img src="/favicon.svg" alt="" className="size-8" />
      <div className="leading-tight">
        <h1 className="text-lg font-extrabold tracking-tight text-slate-50">
          Maple<span className="text-maple-orange">Log</span>
        </h1>
        <p className="text-[10px] text-slate-500">재획 타이머 · 실질 수익 기록</p>
      </div>
    </div>
  );
}

export default function App() {
  const { ready, loadError, logForm, settingsOpen, setSettingsOpen } = useMapleLog();

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-maple-bg/85 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Logo />
          <div className="flex items-center gap-2">
            <AccountMenu />
            <button type="button" className="btn-ghost" disabled={!ready || Boolean(loadError)} onClick={() => setSettingsOpen(true)} aria-label="설정">
              <Settings className="size-4" aria-hidden />
              <span className="hidden sm:inline">설정</span>
            </button>
          </div>
        </div>
      </header>

      {!ready ? (
        <div className="flex h-[60dvh] items-center justify-center text-slate-500">
          <Loader2 className="size-6 animate-spin" aria-label="불러오는 중" />
        </div>
      ) : (
        <main className="mx-auto max-w-7xl space-y-4 px-4 py-4 sm:px-6 sm:py-6">
          <SyncNotice />
          <CharacterHeader />
          <div className="grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)]">
            <aside className="lg:sticky lg:top-20 lg:self-start">
              <TimerPanel />
            </aside>
            <div className="min-w-0 space-y-4">
              <Suspense fallback={<DashboardFallback />}>
                <DashboardStats />
              </Suspense>
              <LogHistoryTable />
            </div>
          </div>
          <footer className="pt-4 pb-8 text-center text-[11px] text-slate-600">
            MapleLog은 넥슨과 무관한 팬메이드 도구입니다 · Data based on NEXON Open API
          </footer>
        </main>
      )}

      {logForm && <LogFormModal key={logForm.key} request={logForm} />}
      {settingsOpen && <SettingsModal />}
      <ToastContainer />
    </div>
  );
}
