import { useEffect, useLayoutEffect, useRef } from 'react';
import { TOAST_CLEAR_VAR, subscribeToastAnchor, toastClearance } from '../core/toast-anchor';
import { toastDuration } from '../core/toast-duration';

export interface ToastData {
  id: number;
  text: string;
  /** 第二行（设计稿 §8.5 / 编辑跨月「已移到 N 月」）。没有就不渲染，已有 toast 不受影响 */
  detail?: string;
  action?: { label: string; run: () => void };
  sticky?: boolean;
  duration?: number;
}

/** toast 显示期间把它占的底部空间写到 --toast-clear，.scroll 的底部留白据此加高；toast 消失 / 卸载时清掉。 */
function useToastClearance(ref: React.RefObject<HTMLElement | null>, active: boolean, id: number | undefined) {
  useLayoutEffect(() => {
    const root = document.documentElement.style;
    if (!active) return;
    const measure = () => {
      const el = ref.current;
      if (!el) return;
      const bottom = parseFloat(getComputedStyle(el).bottom) || 0;
      root.setProperty(TOAST_CLEAR_VAR, `${toastClearance(bottom, el.offsetHeight)}px`);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('resize', measure);
      root.removeProperty(TOAST_CLEAR_VAR);
    };
  }, [ref, active, id]);
}

export function Toast({ toast, onDone }: { toast: ToastData | null; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useToastClearance(ref, !!toast, toast?.id);
  useEffect(() => subscribeToastAnchor(), []);
  useEffect(() => {
    const ms = toastDuration(toast);
    if (ms == null) return;
    const t = setTimeout(onDone, ms);
    return () => clearTimeout(t);
  }, [toast, onDone]);
  if (!toast) return null;
  return (
    <div ref={ref} className="toast" role="status" aria-live="polite" key={toast.id} data-testid="toast">
      <span>
        {toast.text}
        {toast.detail ? <small data-testid="toast-detail">{toast.detail}</small> : null}
      </span>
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
