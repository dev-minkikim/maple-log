import type { Session, User } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { isSupabaseConfigured, supabase, type OAuthProviderId } from '../services/supabaseClient';

interface AuthContextValue {
  /** Supabase 환경변수가 설정되어 로그인 기능을 쓸 수 있는지 */
  configured: boolean;
  /** 초기 세션 확인 중 */
  loading: boolean;
  session: Session | null;
  user: User | null;
  /** OAuth 리다이렉트 등에서 돌아온 오류 메시지 (1회성) */
  authError: string | null;
  clearAuthError: () => void;
  signInWithProvider: (provider: OAuthProviderId) => Promise<void>;
  /** 이메일 매직 링크 전송 */
  signInWithEmail: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** 로그인 후 돌아올 주소 (현재 경로 유지, 쿼리·해시 제거) */
function redirectUrl(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

const SIGNUP_BLOCKED = '가입할 수 없는 앱이에요. 등록된 계정으로 로그인해주세요.';
/** 새 가입을 막아둔 상태에서 등록되지 않은 계정으로 로그인할 때의 오류 코드 */
const isSignupBlocked = (code: string | null | undefined) => code === 'signup_disabled' || code === 'otp_disabled';

/** OAuth 실패 시 Supabase가 붙여 보내는 ?error_description=… 을 읽고 URL 정리 */
function consumeUrlAuthError(): string | null {
  const params = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const desc = params.get('error_description') ?? hash.get('error_description');
  if (!desc) return null;
  window.history.replaceState(null, '', redirectUrl());
  if (isSignupBlocked(params.get('error_code') ?? hash.get('error_code'))) return SIGNUP_BLOCKED;
  return desc.replace(/\+/g, ' ');
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [authError, setAuthError] = useState<string | null>(() =>
    isSupabaseConfigured ? consumeUrlAuthError() : null,
  );

  useEffect(() => {
    if (!supabase) return;
    let active = true;

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setAuthError(error.message);
        setSession(data.session);
      })
      .finally(() => active && setLoading(false));

    // 콜백 안에서 다른 supabase 호출을 await 하지 않는다 (supabase-js 교착 방지 권장사항)
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      if (active) setSession(next);
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const signInWithProvider = useCallback(async (provider: OAuthProviderId) => {
    if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.');
    const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo: redirectUrl() } });
    if (error) throw new Error(error.message);
  }, []);

  const signInWithEmail = useCallback(async (email: string) => {
    if (!supabase) throw new Error('Supabase가 설정되지 않았습니다.');
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: redirectUrl(), shouldCreateUser: false },
    });
    if (error) {
      if (isSignupBlocked(error.code)) throw new Error(SIGNUP_BLOCKED);
      if (error.status === 429) throw new Error('메일 전송 한도를 초과했어요. 잠시 후 다시 시도해주세요.');
      throw new Error(error.message);
    }
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) throw new Error(error.message);
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const value = useMemo<AuthContextValue>(
    () => ({
      configured: isSupabaseConfigured,
      loading,
      session,
      user: session?.user ?? null,
      authError,
      clearAuthError,
      signInWithProvider,
      signInWithEmail,
      signOut,
    }),
    [loading, session, authError, clearAuthError, signInWithProvider, signInWithEmail, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth는 AuthProvider 안에서 사용해야 합니다.');
  return ctx;
}
