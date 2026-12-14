import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface ModalProps {
  open: boolean;
  title: string;
  icon?: ReactNode;
  locked?: boolean;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  maxWidth?: string;
}

/** 공용 모달 셸: 모바일에선 하단 시트, 데스크톱에선 중앙 다이얼로그 */
export default function Modal({ open, title, icon, onClose, locked = false, children, footer, maxWidth = 'sm:max-w-lg' }: ModalProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = locked ? () => undefined : onClose;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const prevFocus = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  // body 로 포털: 조상에 backdrop-filter/transform 이 있으면 fixed 가 그 조상 기준으로 잘리기 때문
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={locked ? undefined : onClose} aria-hidden />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`animate-modal-in relative flex max-h-[92dvh] w-full flex-col rounded-t-2xl border border-slate-700/70 bg-maple-card shadow-2xl outline-none sm:rounded-2xl ${maxWidth}`}
      >
        <header className="flex items-center gap-2 border-b border-slate-700/60 px-5 py-4">
          {icon}
          <h2 id={titleId} className="flex-1 text-base font-bold text-slate-50">
            {title}
          </h2>
          <button
            type="button"
            disabled={locked}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-700/60 hover:text-slate-100"
            aria-label="닫기"
          >
            <X className="size-5" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <footer className="flex items-center justify-end gap-2 border-t border-slate-700/60 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  );
}
