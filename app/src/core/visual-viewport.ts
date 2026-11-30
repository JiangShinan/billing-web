/** 超过这个遮挡高度视为系统键盘已弹出。 */
export const KEYBOARD_INSET_THRESHOLD = 80;

export function softwareKeyboardInset(innerH: number, vvH: number, vvOffset = 0): number {
  return Math.max(0, innerH - vvH - vvOffset);
}

export function isSoftwareKeyboardOpen(
  innerH: number,
  vvH: number,
  vvOffset = 0,
  threshold = KEYBOARD_INSET_THRESHOLD,
): boolean {
  return softwareKeyboardInset(innerH, vvH, vvOffset) >= threshold;
}

export function subscribeVisualViewport(
  onChange: (inset: number, vv: { top: number; height: number; innerH: number }) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  const apply = () => {
    const vv = window.visualViewport;
    const innerH = window.innerHeight;
    const top = vv?.offsetTop ?? 0;
    const height = vv?.height ?? innerH;
    onChange(softwareKeyboardInset(innerH, height, top), { top, height, innerH });
  };
  apply();
  const vv = window.visualViewport;
  vv?.addEventListener('resize', apply);
  vv?.addEventListener('scroll', apply);
  window.addEventListener('resize', apply);
  return () => {
    vv?.removeEventListener('resize', apply);
    vv?.removeEventListener('scroll', apply);
    window.removeEventListener('resize', apply);
  };
}
