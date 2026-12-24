import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useMapleLog } from '../context/MapleLogContext';
import type { ToastKind } from '../types/maple';

const STYLES: Record<ToastKind, { ring: string; icon: ReactNode }> = {
  success: {
    ring: 'border-emerald-300 bg-emerald-50',
    icon: <CheckCircle2 className="size-5 text-emerald-600" aria-hidden />,
  },
  error: {
    ring: 'border-rose-300 bg-rose-50',
    icon: <AlertTriangle className="size-5 text-rose-700" aria-hidden />,
  },
  info: {
    ring: 'border-slate-300 bg-white',
    icon: <Info className="size-5 text-sky-600" aria-hidden />,
  },
};

export default function ToastContainer() {
  const { toasts, dismissToast } = useMapleLog();

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-[60] flex flex-col items-center gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))]"
      aria-live="polite"
      role="status"
    >
      {toasts.map((t) => {
        const style = STYLES[t.kind];
        return (
          <div
            key={t.id}
            className={`animate-toast-in pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-xl border px-4 py-3 shadow-xl shadow-slate-900/15 backdrop-blur ${style.ring}`}
          >
            <div className="mt-0.5 shrink-0">{style.icon}</div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900">{t.title}</p>
              {t.message && <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{t.message}</p>}
              {t.action && (
                <button
                  type="button"
                  className="mt-2 rounded-md bg-slate-900/5 px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-900/10"
                  onClick={() => {
                    t.action?.onClick();
                    dismissToast(t.id);
                  }}
                >
                  {t.action.label}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="-mr-1 shrink-0 rounded p-1 text-slate-500 hover:bg-slate-900/10 hover:text-slate-800"
              aria-label="알림 닫기"
            >
              <X className="size-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
