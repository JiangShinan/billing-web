/** 不带撤销的提示约 2 秒；带撤销的仍是 5 秒。sticky 不自动消失。 */
export const TOAST_MS_SHORT = 2000;
export const TOAST_MS_UNDO = 5000;

export function toastDuration(
  toast:
    | {
        sticky?: boolean;
        action?: unknown;
        duration?: number;
      }
    | null
    | undefined,
): number | null {
  if (!toast || toast.sticky) return null;
  return toast.duration ?? (toast.action ? TOAST_MS_UNDO : TOAST_MS_SHORT);
}
