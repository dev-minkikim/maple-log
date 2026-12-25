import { StrictMode, useMemo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import AuthGate from './components/AuthGate';
import { AuthProvider, useAuth } from './context/AuthContext';
import { GameIconsProvider } from './context/GameIconsContext';
import { MapleLogProvider } from './context/MapleLogContext';
import { supabase } from './services/supabaseClient';
import { SupabaseRepository } from './services/supabaseRepository';
import './index.css';

/**
 * 로그인한 사용자의 저장소(SupabaseRepository)를 연결한다. AuthGate 안에서만 쓴다.
 * key 로 사용자 전환 시 MapleLogProvider 를 리마운트해 이전 사용자의 상태가 섞이지 않게 한다.
 */
function DataProvider({ children }: { children: ReactNode }) {
  const userId = useAuth().user?.id;
  const repo = useMemo(() => (userId && supabase ? new SupabaseRepository(supabase, userId) : null), [userId]);

  if (!repo) return null;
  return (
    <MapleLogProvider key={userId} repo={repo}>
      {children}
    </MapleLogProvider>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('#root 요소를 찾을 수 없습니다.');

createRoot(root).render(
  <StrictMode>
    <AuthProvider>
      <AuthGate>
        <DataProvider>
          <GameIconsProvider>
            <App />
          </GameIconsProvider>
        </DataProvider>
      </AuthGate>
    </AuthProvider>
  </StrictMode>,
);
