/** 底部面板顶缘与 toast 之间的空隙（--s-3）。 */
export const TOAST_GAP = 12;
export const TOAST_ANCHOR_ATTR = 'data-toast-anchor';

export interface Rect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/** toast 距视口底部的距离，使其底缘落在面板顶缘上方 gap 像素。 */
export function toastBottomOffset(panelTop: number, viewportH: number, gap = TOAST_GAP): number {
  return Math.max(0, viewportH - panelTop + gap);
}

export function readToastAnchorBottom(
  anchors: Iterable<{ getBoundingClientRect: () => { top: number; height: number } }>,
  viewportH: number,
  gap = TOAST_GAP,
): number | null {
  let top = Infinity;
  for (const el of anchors) {
    const r = el.getBoundingClientRect();
    if (r.height > 0) top = Math.min(top, r.top);
  }
  if (!Number.isFinite(top)) return null;
  return toastBottomOffset(top, viewportH, gap);
}

/** 观察 [data-toast-anchor]，把 --toast-bottom 写到 :root；面板进出或尺寸变化时持续量几次以跟上动画。 */
export function subscribeToastAnchor(onChange?: (bottomPx: number | null) => void): () => void {
  if (typeof document === 'undefined') return () => {};

  let raf = 0;

  const apply = () => {
    const els = document.querySelectorAll(`[${TOAST_ANCHOR_ATTR}]`);
    const px = readToastAnchorBottom(els, window.innerHeight);
    const root = document.documentElement.style;
    if (px == null) root.removeProperty('--toast-bottom');
    else root.setProperty('--toast-bottom', `${px}px`);
    onChange?.(px);
    return els.length > 0;
  };

  // 有锚点时每帧跟一次（面板滑入用 transform，ResizeObserver 不会触发）
  const loop = () => {
    const has = apply();
    raf = has ? requestAnimationFrame(loop) : 0;
  };

  const start = () => {
    if (!raf) raf = requestAnimationFrame(loop);
  };

  apply();
  start();

  const mo = new MutationObserver(() => start());
  mo.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [TOAST_ANCHOR_ATTR],
  });
  window.addEventListener('resize', apply);

  return () => {
    if (raf) cancelAnimationFrame(raf);
    mo.disconnect();
    window.removeEventListener('resize', apply);
    document.documentElement.style.removeProperty('--toast-bottom');
  };
}
