import { Loader2 } from 'lucide-react';
import { StrictMode, useMemo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { AuthProvider, useAuth } from './context/AuthContext';
import { MapleLogProvider } from './context/MapleLogContext';
import { localRepository } from './services/storage';
import { supabase } from './services/supabaseClient';
import { SupabaseRepository } from './services/supabaseRepository';
import './index.css';

/**
 * 세션 상태에 따라 저장소를 선택한다.
 *   로그인 → SupabaseRepository(user.id) / 비로그인·미설정 → localRepository (게스트)
 * key 로 사용자 전환 시 MapleLogProvider 를 리마운트해 이전 사용자의 상태가 섞이지 않게 한다.
 */
function DataProvider({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const userId = user?.id ?? null;
  const repo = useMemo(
    () => (userId && supabase ? new SupabaseRepository(supabase, userId) : localRepository),
    [userId],
  );

  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center text-slate-500">
        <Loader2 className="size-6 animate-spin" aria-label="로그인 상태 확인 중" />
      </div>
    );
  }
  return (
    <MapleLogProvider key={userId ?? 'guest'} repo={repo}>
      {children}
    </MapleLogProvider>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root 요소를 찾을 수 없습니다.');

createRoot(root).render(
  <StrictMode>
    <AuthProvider>
      <DataProvider>
        <App />
      </DataProvider>
    </AuthProvider>
  </StrictMode>,
);
