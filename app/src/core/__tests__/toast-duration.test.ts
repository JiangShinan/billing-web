import { describe, expect, it } from 'vitest';
import { TOAST_MS_SHORT, TOAST_MS_UNDO, toastDuration } from '../toast-duration';

describe('toast 单条时长', () => {
  it('不带撤销的提示约 2 秒（已复制版本号）', () => {
    expect(toastDuration({})).toBe(TOAST_MS_SHORT);
    expect(toastDuration(null)).toBeNull();
    expect(TOAST_MS_SHORT).toBe(2000);
  });

  it('带撤销的提示仍是 5 秒', () => {
    expect(toastDuration({ action: { label: '撤销', run: () => {} } })).toBe(TOAST_MS_UNDO);
    expect(TOAST_MS_UNDO).toBe(5000);
  });

  it('sticky 不自动消失', () => {
    expect(toastDuration({ sticky: true, action: { label: '刷新' } })).toBeNull();
  });

  it('可单独指定 duration', () => {
    expect(toastDuration({ duration: 3000 })).toBe(3000);
  });
});
