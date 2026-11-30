import { describe, expect, it } from 'vitest';
import { isSoftwareKeyboardOpen, softwareKeyboardInset } from '../visual-viewport';

describe('visualViewport 键盘遮挡', () => {
  it('没有缩小视口时 inset 为 0', () => {
    expect(softwareKeyboardInset(667, 667, 0)).toBe(0);
    expect(isSoftwareKeyboardOpen(667, 667, 0)).toBe(false);
  });

  it('SE 上约 300px 的系统键盘算弹出', () => {
    expect(softwareKeyboardInset(667, 360, 0)).toBe(307);
    expect(isSoftwareKeyboardOpen(667, 360, 0)).toBe(true);
  });

  it('小幅变化（地址栏）不算键盘', () => {
    expect(isSoftwareKeyboardOpen(667, 620, 0)).toBe(false);
  });
});
