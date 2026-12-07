import { CheckCircle2, CloudUpload, Loader2, LogIn, Mail } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { enabledOAuthProviders, OAUTH_PROVIDER_LABEL, type OAuthProviderId } from '../services/supabaseClient';
import Modal from './Modal';

const PROVIDER_STYLE: Partial<Record<OAuthProviderId, string>> = {
  google: 'bg-white text-slate-900 hover:bg-slate-100',
  kakao: 'bg-[#FEE500] text-[#191919] hover:bg-[#f5dc00]',
  discord: 'bg-[#5865F2] text-white hover:bg-[#4752c4]',
  github: 'bg-slate-950 text-white border border-slate-600 hover:bg-black',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function AuthModal({ onClose }: { onClose: () => void }) {
  const { signInWithProvider, signInWithEmail } = useAuth();
  const [email, setEmail] = useState('');
  const [pending, setPending] = useState<OAuthProviderId | 'email' | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
    <Modal open onClose={onClose} title="로그인" icon={<LogIn className="size-5 text-maple-orange" aria-hidden />} maxWidth="sm:max-w-md">
      <div className="space-y-5">
        <div className="flex gap-3 rounded-xl border border-maple-erda/30 bg-maple-erda/10 p-3 text-xs leading-relaxed text-purple-100">
          <CloudUpload className="mt-0.5 size-4 shrink-0 text-maple-erda" aria-hidden />
          <p>
            로그인하면 기록이 클라우드에 저장돼 PC·모바일 어디서나 이어서 볼 수 있어요. 이 기기의 게스트 기록은 로그인 후
            계정으로 가져올 수 있습니다.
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
          <span className="h-px flex-1 bg-slate-700" />
          {enabledOAuthProviders.length > 0 ? '또는 이메일로 로그인 링크 받기' : '이메일로 로그인 링크 받기'}
          <span className="h-px flex-1 bg-slate-700" />
        </div>

        {sentTo ? (
          <div className="flex gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-100">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-400" aria-hidden />
            <div>
              <p className="font-semibold">메일을 보냈어요</p>
              <p className="mt-0.5 text-xs text-emerald-200/80">
                <b>{sentTo}</b> 메일함에서 로그인 링크를 눌러주세요. 이 브라우저에서 열어야 로그인됩니다.
              </p>
              <button type="button" className="mt-2 text-xs text-emerald-300 underline" onClick={() => setSentTo(null)}>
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

        {error && <p className="text-xs text-rose-400">{error}</p>}
        <p className="text-center text-[11px] text-slate-500">로그인하지 않아도 게스트 모드로 계속 이용할 수 있어요.</p>
      </div>
    </Modal>
  );
}
