import { describe, expect, it } from 'vitest';
import {
  TOAST_GAP,
  TOAST_H,
  readToastAnchorBottom,
  rectsOverlap,
  toastBottomOffset,
  toastClearance,
  toastSlotTop,
} from '../toast-anchor';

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

  it('完全在视口下方的锚点忽略（版本行还没滚进来时，toast 不贴底）', () => {
    const below = { getBoundingClientRect: () => ({ top: 900, height: 44 }) };
    expect(readToastAnchorBottom([below], 844)).toBeNull();
    expect(readToastAnchorBottom([below], 667)).toBeNull();
  });

  it('视口里还有别的锚点时，只按仍在视口里的那一个算', () => {
    const panel = { getBoundingClientRect: () => ({ top: 585, height: 200 }) };
    const below = { getBoundingClientRect: () => ({ top: 900, height: 44 }) };
    expect(readToastAnchorBottom([below, panel], 844, 12)).toBe(844 - 585 + 12);
  });
});

describe('toastSlotTop（记一笔面板：toast 放在金额卡下面的空白里，不压分类区）', () => {
  it('空白够：贴在金额卡下面 8px', () => {
    expect(toastSlotTop({ top: 40, bottom: 130 }, 300)).toBe(138);
  });
  it('空白不够：往上压金额卡，toast 底边仍在分类区上方', () => {
    const top = toastSlotTop({ top: 40, bottom: 130 }, 160);
    expect(top + TOAST_H).toBeLessThanOrEqual(160);
    expect(top).toBeLessThan(138);
  });
  it('再挤也不会跑到金额卡上沿之上', () => {
    expect(toastSlotTop({ top: 40, bottom: 130 }, 50)).toBe(40);
  });
  it('没有禁区：贴在槽下面', () => {
    expect(toastSlotTop({ top: 0, bottom: 100 }, null)).toBe(108);
  });
});

describe('toast 占用的底部留白（--toast-clear）', () => {
  it('= toast 距视口底 + toast 高 + 间隙', () => {
    expect(toastClearance(112, 50)).toBe(112 + 50 + TOAST_GAP);
    expect(toastClearance(300, 50, 8)).toBe(358);
  });
  it('负值按 0 算', () => {
    expect(toastClearance(-5, -1)).toBe(TOAST_GAP);
  });
});
