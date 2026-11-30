import { describe, expect, it } from 'vitest';
import { TOAST_GAP, readToastAnchorBottom, rectsOverlap, toastBottomOffset } from '../toast-anchor';

const box = (top: number, height: number, left = 0, width = 390) => ({
  top,
  bottom: top + height,
  left,
  right: left + width,
});

describe('toast 锚在面板顶缘上方', () => {
  it('bottom 偏移让 toast 底缘在面板顶上方 gap 像素', () => {
    expect(toastBottomOffset(585, 844, 12)).toBe(844 - 585 + 12);
  });

  it('getBoundingClientRect 下 toast 与面板不相交（三台机型的实测高度）', () => {
    const toastH = 48;
    const cases = [
      { name: 'iPhone SE', vh: 667, panelTop: 407.92, panelH: 259.08 },
      { name: 'iPhone 14', vh: 844, panelTop: 585.09, panelH: 258.91 },
      { name: 'iPhone 15 Pro Max', vh: 932, panelTop: 691.09, panelH: 240.91 },
    ];
    for (const c of cases) {
      const bottom = toastBottomOffset(c.panelTop, c.vh, TOAST_GAP);
      const toastTop = c.vh - bottom - toastH;
      const toast = box(toastTop, toastH);
      const panel = box(c.panelTop, c.panelH);
      expect(rectsOverlap(toast, panel), c.name).toBe(false);
      expect(toast.bottom, c.name).toBeLessThanOrEqual(panel.top);
    }
  });

  it('没有锚点时不抬高', () => {
    expect(readToastAnchorBottom([], 844)).toBeNull();
  });

  it('多个锚点取最靠上的顶缘', () => {
    const a = { getBoundingClientRect: () => ({ top: 700, height: 200 }) };
    const b = { getBoundingClientRect: () => ({ top: 500, height: 80 }) };
    expect(readToastAnchorBottom([a, b], 844, 12)).toBe(844 - 500 + 12);
  });

  it('高度为 0 的锚点忽略', () => {
    const hidden = { getBoundingClientRect: () => ({ top: 0, height: 0 }) };
    expect(readToastAnchorBottom([hidden], 844)).toBeNull();
  });
});
