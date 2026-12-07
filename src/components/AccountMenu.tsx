import { Cloud, HardDrive, Loader2, LogIn, LogOut } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useMapleLog } from '../context/MapleLogContext';
import AuthModal from './AuthModal';

/** 헤더 우측: 저장 위치 표시 + 로그인 / 계정 메뉴 */
export default function AccountMenu() {
  const { configured, user, authError, clearAuthError, signOut } = useAuth();
  const { pushToast } = useMapleLog();
  const [loginOpen, setLoginOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // OAuth 리다이렉트 오류 안내
  useEffect(() => {
    if (!authError) return;
    pushToast({ kind: 'error', title: '로그인에 실패했어요', message: authError, durationMs: 10_000 });
    clearAuthError();
  }, [authError, clearAuthError, pushToast]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const onSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
    } catch (err) {
      pushToast({ kind: 'error', title: '로그아웃 실패', message: err instanceof Error ? err.message : String(err) });
      setSigningOut(false);
    }
  };

  const guestBadge = (
    <span
      className="hidden items-center gap-1 rounded-full border border-slate-700 px-2 py-0.5 text-[10px] text-slate-400 sm:inline-flex"
      title="기록이 이 브라우저(localStorage)에만 저장됩니다."
    >
      <HardDrive className="size-3" aria-hidden />
      게스트 모드 · 이 기기에 저장
    </span>
  );

  if (!configured) return guestBadge;

  if (!user) {
    return (
      <>
        {guestBadge}
        <button type="button" className="btn-ghost" onClick={() => setLoginOpen(true)}>
          <LogIn className="size-4" aria-hidden />
          <span className="hidden sm:inline">로그인</span>
          <span className="sr-only sm:hidden">로그인</span>
        </button>
        {loginOpen && <AuthModal onClose={() => setLoginOpen(false)} />}
      </>
    );
  }

  const label = user.email ?? (user.user_metadata?.name as string | undefined) ?? '내 계정';
  const avatar = user.user_metadata?.avatar_url as string | undefined;

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        className="btn-ghost max-w-56"
        onClick={() => setMenuOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title="클라우드 동기화 중"
      >
        {avatar ? (
          <img src={avatar} alt="" className="size-5 rounded-full" referrerPolicy="no-referrer" />
        ) : (
          <Cloud className="size-4 text-emerald-400" aria-hidden />
        )}
        <span className="hidden truncate sm:inline">{label}</span>
        <span className="sr-only sm:hidden">계정 메뉴</span>
      </button>
      {menuOpen && (
        <div
          role="menu"
          className="animate-toast-in absolute right-0 z-50 mt-2 w-64 rounded-xl border border-slate-700 bg-maple-card p-2 shadow-2xl"
        >
          <div className="px-2 py-1.5">
            <p className="truncate text-sm font-semibold text-slate-100">{label}</p>
            <p className="mt-0.5 flex items-center gap-1 text-[11px] text-emerald-300">
              <Cloud className="size-3" aria-hidden /> 클라우드에 동기화 중
            </p>
          </div>
          <div className="my-1 h-px bg-slate-700" />
          <button
            type="button"
            role="menuitem"
            onClick={onSignOut}
            disabled={signingOut}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm text-slate-200 hover:bg-slate-700/60 disabled:opacity-50"
          >
            {signingOut ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <LogOut className="size-4" aria-hidden />}
            로그아웃
          </button>
        </div>
      )}
    </div>
  );
}
