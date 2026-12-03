/** 底部面板顶缘与 toast 之间的空隙（--s-3）。 */
export const TOAST_GAP = 12;
export const TOAST_ANCHOR_ATTR = 'data-toast-anchor';
/**
 * 面板里的「toast 槽」：有它时 toast 不再贴在面板上沿（会盖住分类区）。
 * 槽 = 记一笔面板的金额卡（data-toast-slot）；禁区 = 分类区（data-toast-clear）。
 * toast 放在金额卡下面的空白里；空白不够时往上压住金额卡（不可点），绝不压到禁区。
 * --toast-slot-top 写到 :root，单位 px。
 */
export const TOAST_SLOT_ATTR = 'data-toast-slot';
export const TOAST_CLEAR_ATTR = 'data-toast-clear';
export const TOAST_H = 44;
export const TOAST_SLOT_GAP = 8;

export function toastSlotTop(slot: { top: number; bottom: number }, clearTop: number | null): number {
  const below = slot.bottom + TOAST_SLOT_GAP;
  if (clearTop == null) return below;
  return Math.max(slot.top, Math.min(below, clearTop - TOAST_SLOT_GAP / 2 - TOAST_H));
}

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

/**
 * 页面滚动区底部要让出的高度（写到 :root 的 --toast-clear，单位 px）：toast 距视口底 + toast 高 + 间隙。
 * 滚动区 padding-bottom 取 max(--page-bottom, --toast-clear)，toast 显示期间列表最后一行 / 「新增」按钮能滚到 toast 上面。
 * 所有用 .scroll 的页面共用，不需要各页自己处理。
 */
export const TOAST_CLEAR_VAR = '--toast-clear';
export function toastClearance(bottomPx: number, heightPx: number, gap = TOAST_GAP): number {
  return Math.max(0, bottomPx) + Math.max(0, heightPx) + gap;
}

export function readToastAnchorBottom(
  anchors: Iterable<{ getBoundingClientRect: () => { top: number; height: number } }>,
  viewportH: number,
  gap = TOAST_GAP,
): number | null {
  let top = Infinity;
  for (const el of anchors) {
    const r = el.getBoundingClientRect();
    // 锚点完全在视口下方（例如「我的」页的版本行还没滚进来）时忽略：
    // 否则 toastBottomOffset 会得到 0，toast 贴底盖住 Dock 和中间的「记」。
    // 没有仍在视口里的锚点时返回 null，CSS 回退到 calc(var(--dock-top) + 34px)。
    if (r.height > 0 && r.top < viewportH) top = Math.min(top, r.top);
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
    const slot = document.querySelector(`[${TOAST_SLOT_ATTR}]`);
    const sr = slot?.getBoundingClientRect();
    if (sr && sr.height > 0) {
      const clear = document.querySelector(`[${TOAST_CLEAR_ATTR}]`)?.getBoundingClientRect();
      root.setProperty('--toast-slot-top', `${toastSlotTop(sr, clear && clear.height > 0 ? clear.top : null)}px`);
      document.documentElement.dataset.toastSlotOn = '1';
    } else {
      root.removeProperty('--toast-slot-top');
      delete document.documentElement.dataset.toastSlotOn;
    }
    onChange?.(px);
    return els.length > 0 || !!slot;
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
    attributeFilter: [TOAST_ANCHOR_ATTR, TOAST_SLOT_ATTR],
  });
  window.addEventListener('resize', apply);

  return () => {
    if (raf) cancelAnimationFrame(raf);
    mo.disconnect();
    window.removeEventListener('resize', apply);
    document.documentElement.style.removeProperty('--toast-bottom');
    document.documentElement.style.removeProperty('--toast-slot-top');
    delete document.documentElement.dataset.toastSlotOn;
  };
}
