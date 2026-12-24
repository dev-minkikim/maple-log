import { Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useAuth } from '../context/AuthContext';
import LoginScreen, { LoginSetupNotice } from './LoginScreen';

/** 로그인한 사용자에게만 앱을 보여준다. 이 기기에 남은 게스트 기록은 지우지 않으며 로그인 후 가져올 수 있다. */
export default function AuthGate({ children }: { children: ReactNode }) {
  const { configured, loading, user } = useAuth();

  if (!configured) return <LoginSetupNotice />;
  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center text-slate-500">
        <Loader2 className="size-6 animate-spin" aria-label="로그인 상태 확인 중" />
      </div>
    );
  }
  return user ? children : <LoginScreen />;
}
