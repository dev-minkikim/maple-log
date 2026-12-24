import { CheckCircle2, CloudUpload, Loader2, Mail, Settings } from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useAuth } from '../context/AuthContext';
import { enabledOAuthProviders, OAUTH_PROVIDER_LABEL, type OAuthProviderId } from '../services/supabaseClient';

const PROVIDER_STYLE: Partial<Record<OAuthProviderId, string>> = {
  google: 'border border-slate-300 bg-white text-slate-900 hover:bg-slate-100',
  kakao: 'bg-[#FEE500] text-[#191919] hover:bg-[#f5dc00]',
  discord: 'bg-[#5865F2] text-white hover:bg-[#4752c4]',
  github: 'bg-slate-950 text-white border border-slate-600 hover:bg-black',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function LoginLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <img src="/favicon.svg" alt="" className="size-16" />
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
              Maple<span className="text-maple-orange">Log</span>
            </h1>
            <p className="mt-1 text-sm text-slate-500">재획 · 보스 수익 기록</p>
          </div>
        </div>
        <section className="card p-5 sm:p-6" aria-label="로그인">
          {children}
        </section>
        <p className="mt-6 text-center text-[11px] text-slate-500">MapleLog은 넥슨과 무관한 팬메이드 도구입니다</p>
      </div>
    </main>
  );
}

/** Supabase 환경변수가 없어 로그인할 수 없을 때의 안내 */
export function LoginSetupNotice() {
  return (
    <LoginLayout>
      <div role="alert" className="flex gap-3 text-sm text-slate-700">
        <Settings className="mt-0.5 size-5 shrink-0 text-maple-orange" aria-hidden />
        <div>
          <p className="font-semibold">로그인 설정이 필요해요</p>
          <p className="mt-1 text-xs leading-relaxed break-words text-slate-500">
            환경변수 VITE_SUPABASE_URL과 VITE_SUPABASE_ANON_KEY를 넣고 앱을 다시 실행하거나 배포해주세요.
          </p>
        </div>
      </div>
    </LoginLayout>
  );
}

export default function LoginScreen() {
  const { authError, clearAuthError, signInWithProvider, signInWithEmail } = useAuth();
  const [email, setEmail] = useState('');
  const [pending, setPending] = useState<OAuthProviderId | 'email' | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // OAuth·메일 링크에서 돌아온 오류를 이 화면에 표시
  useEffect(() => {
    if (!authError) return;
    setError(authError);
    clearAuthError();
  }, [authError, clearAuthError]);

  const onProvider = async (provider: OAuthProviderId) => {
    setError(null);
    setPending(provider);
    try {
      await signInWithProvider(provider); // 성공 시 제공자 로그인 페이지로 이동
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPending(null);
    }
  };

  const onEmail = async (e: FormEvent) => {
    e.preventDefault();
    if (!EMAIL_RE.test(email.trim())) {
      setError('올바른 이메일 주소를 입력해주세요.');
      return;
    }
    setError(null);
    setPending('email');
    try {
      await signInWithEmail(email);
      setSentTo(email.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(null);
    }
  };

  return (
    <LoginLayout>
      <div className="space-y-5">
        <div className="flex gap-3 rounded-xl border border-maple-erda/30 bg-maple-erda/10 p-3 text-xs leading-relaxed text-purple-900">
          <CloudUpload className="mt-0.5 size-4 shrink-0 text-maple-erda" aria-hidden />
          <p>
            로그인하면 기록이 계정에 저장돼 PC와 모바일 어디서나 이어서 볼 수 있어요.
          </p>
        </div>

        {enabledOAuthProviders.length > 0 && (
          <div className="space-y-2">
            {enabledOAuthProviders.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onProvider(p)}
                disabled={pending !== null}
                className={`btn w-full py-2.5 ${PROVIDER_STYLE[p] ?? 'btn-ghost'}`}
              >
                {pending === p && <Loader2 className="size-4 animate-spin" aria-hidden />}
                {OAUTH_PROVIDER_LABEL[p]}로 계속하기
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-3 text-[11px] text-slate-500">
          <span className="h-px flex-1 bg-slate-200" />
          {enabledOAuthProviders.length > 0 ? '또는 이메일로 로그인 링크 받기' : '이메일로 로그인 링크 받기'}
          <span className="h-px flex-1 bg-slate-200" />
        </div>

        {sentTo ? (
          <div className="flex gap-3 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" aria-hidden />
            <div>
              <p className="font-semibold">메일을 보냈어요</p>
              <p className="mt-0.5 text-xs text-emerald-800">
                <b>{sentTo}</b> 메일함에서 로그인 링크를 눌러주세요. 이 브라우저에서 열어야 로그인됩니다.
              </p>
              <button type="button" className="mt-2 text-xs text-emerald-700 underline" onClick={() => setSentTo(null)}>
                다른 이메일로 보내기
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={onEmail} className="flex gap-2" noValidate>
            <label htmlFor="auth-email" className="sr-only">
              이메일
            </label>
            <input
              id="auth-email"
              type="email"
              inputMode="email"
              autoComplete="email"
              className="input"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <button type="submit" className="btn-primary shrink-0" disabled={pending !== null || !email.trim()}>
              {pending === 'email' ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Mail className="size-4" aria-hidden />}
              링크 받기
            </button>
          </form>
        )}

        {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
      </div>
    </LoginLayout>
  );
}
