import { AlertTriangle, CheckCircle2, FlaskConical, Info, PartyPopper, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useMapleLog } from '../context/MapleLogContext';
import type { ToastKind } from '../types/maple';

const STYLES: Record<ToastKind, { ring: string; icon: ReactNode }> = {
  doping: {
    ring: 'border-maple-erda/60 bg-purple-950/90',
    icon: <FlaskConical className="size-5 text-maple-erda" aria-hidden />,
  },
  complete: {
    ring: 'border-maple-orange/60 bg-orange-950/90',
    icon: <PartyPopper className="size-5 text-maple-orange" aria-hidden />,
  },
  success: {
    ring: 'border-emerald-500/50 bg-emerald-950/90',
    icon: <CheckCircle2 className="size-5 text-emerald-400" aria-hidden />,
  },
  error: {
    ring: 'border-rose-500/50 bg-rose-950/90',
    icon: <AlertTriangle className="size-5 text-rose-400" aria-hidden />,
  },
  info: {
    ring: 'border-slate-500/50 bg-slate-900/95',
    icon: <Info className="size-5 text-sky-400" aria-hidden />,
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
            className={`animate-toast-in pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-xl border px-4 py-3 shadow-2xl shadow-black/40 backdrop-blur ${style.ring}`}
          >
            <div className="mt-0.5 shrink-0">{style.icon}</div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-50">{t.title}</p>
              {t.message && <p className="mt-0.5 text-xs leading-relaxed text-slate-300">{t.message}</p>}
              {t.action && (
                <button
                  type="button"
                  className="mt-2 rounded-md bg-white/10 px-2.5 py-1 text-xs font-semibold text-white hover:bg-white/20"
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
              className="-mr-1 shrink-0 rounded p-1 text-slate-400 hover:bg-white/10 hover:text-slate-100"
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
