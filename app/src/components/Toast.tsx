import { useEffect } from 'react';
export interface ToastData {
  id: number;
  text: string;
  action?: { label: string; run: () => void };
  sticky?: boolean;
}

export function Toast({ toast, onDone, raised }: { toast: ToastData | null; onDone: () => void; raised: boolean }) {
  useEffect(() => {
    if (!toast || toast.sticky) return;
    const t = setTimeout(onDone, 5000);
    return () => clearTimeout(t);
  }, [toast, onDone]);
  if (!toast) return null;
  return (
    <div
      className={`toast${raised ? ' over-sheet' : ''}`}
      role="status"
      aria-live="polite"
      key={toast.id}
      data-testid="toast"
    >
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
