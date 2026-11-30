import { useEffect } from 'react';
import { subscribeToastAnchor } from '../core/toast-anchor';
import { toastDuration } from '../core/toast-duration';

export interface ToastData {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
  sticky?: boolean;
  duration?: number;
}

export function Toast({ toast, onDone }: { toast: ToastData | null; onDone: () => void }) {
  useEffect(() => subscribeToastAnchor(), []);
  useEffect(() => {
    const ms = toastDuration(toast);
    if (ms == null) return;
    const t = setTimeout(onDone, ms);
    return () => clearTimeout(t);
  }, [toast, onDone]);
  if (!toast) return null;
  return (
    <div className="toast" role="status" aria-live="polite" key={toast.id} data-testid="toast">
      <span>{toast.text}</span>
      {toast.action && (
        <button
          type="button"
          onClick={() => {
            toast.action!.run();
            onDone();
          }}
        >
          {toast.action.label}
        </button>
      )}
    </div>
  );
}
