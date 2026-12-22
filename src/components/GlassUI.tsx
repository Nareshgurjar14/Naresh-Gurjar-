import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from 'lucide-react';
import { getInitials } from '../lib/format';
import type { ToastMessage } from '../types/mess';

export const MESS_LOGO_SRC = '/assets/aistudio/IMG_20261221_232636_d0f02ee6.png';

/** Official Mess Manager brand logo matching the provided reference image */
export function MessLogo({
  className = 'w-14 h-14',
  rounded = 'rounded-[24%]',
}: {
  className?: string;
  rounded?: string;
}) {
  return (
    <div
      className={`${className} ${rounded} overflow-hidden shrink-0 shadow-md ring-2 ring-white/85 dark:ring-sky-300/30 bg-[#f4f9ff]`}
    >
      <img
        src={MESS_LOGO_SRC}
        alt="Mess Manager logo"
        className="w-full h-full object-cover object-center select-none"
        draggable={false}
      />
    </div>
  );
}

/** Kept as an alias so existing imports automatically render the official Mess Manager logo */
export function MessClocheIcon({ className = 'w-12 h-12' }: { className?: string }) {
  return <MessLogo className={className} />;
}

export function AccountAvatar({
  name,
  src,
  size = 'md',
  tone = 'blue',
}: {
  name: string;
  src?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  tone?: 'blue' | 'emerald' | 'amber' | 'slate';
}) {
  const sizeClass =
    size === 'sm'
      ? 'w-9 h-9 text-xs'
      : size === 'lg'
        ? 'w-14 h-14 text-base'
        : size === 'xl'
          ? 'w-20 h-20 text-xl'
          : 'w-11 h-11 text-sm';

  const toneClass =
    tone === 'emerald'
      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
      : tone === 'amber'
        ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/25'
        : tone === 'slate'
          ? 'bg-slate-500/15 text-slate-700 dark:text-slate-200 border-slate-500/25'
          : 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25';

  if (src) {
    return (
      <img
        src={src}
        alt={name}
        referrerPolicy="no-referrer"
        className={`${sizeClass} rounded-full object-cover shrink-0 border-2 border-white/80 dark:border-sky-300/25 shadow-sm bg-white/40`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} ${toneClass} rounded-full border flex items-center justify-center font-display font-bold shrink-0 shadow-sm`}
      aria-label={name}
    >
      {getInitials(name)}
    </div>
  );
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/45 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`glass-panel-strong w-full ${maxWidth} rounded-t-3xl sm:rounded-3xl max-h-[92dvh] flex flex-col overflow-hidden animate-in fade-in duration-150`}
      >
        <div className="sm:hidden w-10 h-1.5 rounded-full bg-slate-400/40 mx-auto mt-2.5" />
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-[var(--glass-hairline)]">
          <div className="min-w-0">
            <h3 className="font-display text-lg font-bold tracking-tight truncate">{title}</h3>
            {subtitle && (
              <p className="text-xs text-[var(--text-muted)] mt-0.5 truncate">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:bg-sky-500/10 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="px-5 py-4 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal open={open} title={title} onClose={onCancel} maxWidth="max-w-md">
      <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{message}</p>
      <div className="mt-6 flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="px-4 py-2.5 rounded-xl text-sm font-medium glass-input hover:bg-white/60 dark:hover:bg-slate-800/60 cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className={`px-5 py-2.5 rounded-xl text-sm font-semibold text-white flex items-center gap-2 cursor-pointer transition-all disabled:opacity-60 ${
            destructive
              ? 'bg-rose-600 hover:bg-rose-700 shadow-md shadow-rose-600/25'
              : 'btn-azure'
          }`}
        >
          {busy && <Loader2 className="w-4 h-4 animate-spin" />}
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

export function ToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed top-4 right-4 left-4 sm:left-auto z-[70] flex flex-col gap-2 max-w-md ml-auto pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="glass-panel-strong pointer-events-auto rounded-2xl px-4 py-3 flex items-start gap-3 shadow-lg"
          role="status"
        >
          {t.type === 'success' && <CheckCircle2 className="w-5 h-5 text-receive shrink-0 mt-0.5" />}
          {t.type === 'error' && <AlertTriangle className="w-5 h-5 text-pay shrink-0 mt-0.5" />}
          {t.type === 'info' && <Info className="w-5 h-5 text-sky-500 shrink-0 mt-0.5" />}
          <p className="text-sm font-medium text-[var(--text-primary)] flex-1 leading-snug break-words">
            {t.message}
          </p>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            aria-label="Dismiss message"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function FullPageLoader({ message = 'Synchronizing cloud ledger...' }: { message?: string }) {
  return (
    <div className="mess-canvas flex items-center justify-center p-6">
      <div className="glass-panel-strong rounded-[32px] px-8 py-8 flex flex-col items-center gap-4 text-center max-w-xs w-full relative z-10">
        <MessLogo className="w-24 h-24 shadow-lg" rounded="rounded-3xl" />
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Mess Manager
          </h1>
          <p className="text-xs font-medium text-[var(--text-secondary)] mt-1">{message}</p>
        </div>
        <Loader2 className="w-6 h-6 text-sky-500 animate-spin" />
      </div>
    </div>
  );
}

interface EBState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, EBState> {
  state: EBState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): EBState {
    return { hasError: true, message: error.message || 'Unexpected error occurred.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mess-canvas flex items-center justify-center p-6">
          <div className="glass-panel-strong rounded-3xl p-7 max-w-md w-full text-center relative z-10">
            <AlertTriangle className="w-10 h-10 text-pay mx-auto mb-3" />
            <h2 className="font-display text-xl font-bold mb-2">Something went wrong</h2>
            <p className="text-sm text-[var(--text-secondary)] mb-5 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-azure px-6 py-2.5 rounded-xl text-sm font-semibold cursor-pointer"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
