import { Loader2, Plus, Settings } from 'lucide-react';
import AccountMenu from './components/AccountMenu';
import CharacterHeader from './components/CharacterHeader';
import DashboardStats from './components/DashboardStats';
import LogFormModal from './components/LogFormModal';
import LogHistoryTable from './components/LogHistoryTable';
import SettingsModal from './components/SettingsModal';
import SyncNotice from './components/SyncNotice';
import ToastContainer from './components/ToastContainer';
import { useMapleLog } from './context/MapleLogContext';

function Logo() {
  return (
    <div className="flex items-center gap-2">
      <img src="/favicon.svg" alt="" className="size-8" />
      <div className="leading-tight">
        <h1 className="text-lg font-extrabold tracking-tight text-slate-50">
          Maple<span className="text-maple-orange">Log</span>
        </h1>
        <p className="text-[10px] text-slate-500">재획 기록 · 수익 통계</p>
      </div>
    </div>
  );
}

export default function App() {
  const { ready, loadError, logForm, openLogForm, settingsOpen, setSettingsOpen } = useMapleLog();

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
            <button type="button" className="btn-hero" disabled={!ready || Boolean(loadError)} onClick={() => openLogForm()} aria-label="기록 추가">
              <Plus className="size-4" aria-hidden />
              <span className="hidden sm:inline">기록 추가</span>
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
          <DashboardStats />
          <LogHistoryTable />
          <footer className="pt-4 pb-8 text-center text-[11px] text-slate-500">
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
