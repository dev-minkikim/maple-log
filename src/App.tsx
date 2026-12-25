import { Loader2, NotebookPen, Plus, Settings, Swords } from 'lucide-react';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import AccountMenu from './components/AccountMenu';
import BossDashboard from './components/BossDashboard';
import CharacterHeader from './components/CharacterHeader';
import HuntingDashboard from './components/HuntingDashboard';
import LogFormModal from './components/LogFormModal';
import LogHistoryTable from './components/LogHistoryTable';
import SettingsModal from './components/SettingsModal';
import SyncNotice from './components/SyncNotice';
import ToastContainer from './components/ToastContainer';
import TotalDashboard from './components/TotalDashboard';
import { useDismiss } from './components/useDismiss';
import { useMapleLog } from './context/MapleLogContext';

function Logo() {
  return (
    <div className="flex items-center gap-2">
      <img src="/favicon.svg" alt="" className="size-8" />
      <div className="leading-tight">
        <h1 className="text-lg font-extrabold tracking-tight text-slate-900">
          Maple<span className="text-maple-orange">Log</span>
        </h1>
        <p className="text-[10px] text-slate-500">재획 · 보스 수익 기록</p>
      </div>
    </div>
  );
}

type View = 'total' | 'hunting' | 'boss';
const VIEWS: { value: View; label: string }[] = [
  { value: 'total', label: '전체' },
  { value: 'hunting', label: '사냥' },
  { value: 'boss', label: '보스' },
];

function ViewTabs({ view, onChange }: { view: View; onChange: (view: View) => void }) {
  return (
    <div role="tablist" aria-label="보기" className="grid grid-cols-3 gap-1 rounded-2xl border border-slate-200 bg-white p-1 shadow-sm shadow-slate-900/5">
      {VIEWS.map((v) => (
        <button
          key={v.value}
          type="button"
          role="tab"
          aria-selected={view === v.value}
          onClick={() => onChange(v.value)}
          className={`min-h-12 rounded-xl text-base font-bold transition ${
            view === v.value ? 'bg-orange-100 text-orange-900' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          {v.label}
        </button>
      ))}
    </div>
  );
}

function AddMenu({ disabled, onAddBoss }: { disabled: boolean; onAddBoss: () => void }) {
  const { openLogForm } = useMapleLog();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);

  const item = (label: string, icon: ReactNode, onClick: () => void) => (
    <button
      type="button"
      role="menuitem"
      className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm font-semibold text-slate-700 hover:bg-slate-100"
      onClick={() => {
        close();
        onClick();
      }}
    >
      {icon}
      {label}
    </button>
  );

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className="btn-hero"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-label="기록 추가"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Plus className="size-4" aria-hidden />
        <span className="hidden sm:inline">기록 추가</span>
      </button>
      {open && (
        <div role="menu" className="animate-toast-in absolute right-0 z-50 mt-2 w-40 rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
          {item('사냥 기록', <NotebookPen className="size-4 text-maple-orange" aria-hidden />, () => openLogForm())}
          {item('보스 기록', <Swords className="size-4 text-chart-boss" aria-hidden />, onAddBoss)}
        </div>
      )}
    </div>
  );
}

export default function App() {
  const { ready, loadError, logForm, settingsOpen, setSettingsOpen } = useMapleLog();
  const [view, setView] = useState<View>('total');
  const showBoss = () => setView('boss');

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-maple-bg/85 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Logo />
          <div className="flex items-center gap-2">
            <AccountMenu />
            <button type="button" className="btn-ghost" disabled={!ready || Boolean(loadError)} onClick={() => setSettingsOpen(true)} aria-label="설정">
              <Settings className="size-4" aria-hidden />
              <span className="hidden sm:inline">설정</span>
            </button>
            <AddMenu disabled={!ready || Boolean(loadError)} onAddBoss={showBoss} />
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
          <ViewTabs view={view} onChange={setView} />
          {view === 'total' && <TotalDashboard onAddBoss={showBoss} />}
          {view === 'hunting' && (
            <>
              <HuntingDashboard />
              <LogHistoryTable />
            </>
          )}
          {view === 'boss' && <BossDashboard />}
          <footer className="pt-4 pb-8 text-center text-[11px] text-slate-500">
            MapleLog은 넥슨과 무관한 팬메이드 도구입니다 · Data based on NEXON Open API · 게임 이미지 출처: 넥슨 메이플스토리
          </footer>
        </main>
      )}

      {logForm && <LogFormModal key={logForm.key} request={logForm} />}
      {settingsOpen && <SettingsModal />}
      <ToastContainer />
    </div>
  );
}
