import { afterEach, describe, expect, it, vi } from 'vitest';
import { COPY_TOAST, PRESS_COPY_MS, copyText, createPressCopy, versionAriaLabel, versionLine } from '../app-version';

const VERSION = '20261130115600-a457eda';

describe('版本文案', () => {
  it('单独一行是「版本 {号}」', () => {
    expect(versionLine(VERSION)).toBe('版本 20261130115600-a457eda');
  });

  it('读屏 aria-label 为「版本 {号}，长按复制」', () => {
    expect(versionAriaLabel(VERSION)).toBe('版本 20261130115600-a457eda，长按复制');
  });

  it('成功提示文案固定', () => {
    expect(COPY_TOAST).toBe('已复制版本号');
  });
});

describe('复制', () => {
  it('clipboard 成功时 writeText 被调用，并通知已复制', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const onCopied = vi.fn();
    await expect(copyText(VERSION, { writeText, onCopied })).resolves.toBe('copied');
    expect(writeText).toHaveBeenCalledWith(VERSION);
    expect(VERSION.includes('版本')).toBe(false);
    expect(onCopied).toHaveBeenCalledTimes(1);
  });

  it('clipboard 不可用时不报错，退回可选中', async () => {
    const onCopied = vi.fn();
    await expect(copyText(VERSION, { writeText: undefined, onCopied })).resolves.toBe('select');
    expect(onCopied).not.toHaveBeenCalled();
  });

  it('clipboard 拒绝时不抛错，退回可选中', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('NotAllowedError'));
    const onCopied = vi.fn();
    await expect(copyText(VERSION, { writeText, onCopied })).resolves.toBe('select');
    expect(onCopied).not.toHaveBeenCalled();
  });
});

describe('长按复制', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it(`按住 ${PRESS_COPY_MS}ms 才复制，松手过早不复制`, () => {
    vi.useFakeTimers();
    const onCopy = vi.fn();
    const h = createPressCopy({ onCopy });
    h.onPointerDown();
    vi.advanceTimersByTime(PRESS_COPY_MS - 1);
    expect(onCopy).not.toHaveBeenCalled();
    h.onPointerUp();
    vi.advanceTimersByTime(PRESS_COPY_MS);
    expect(onCopy).not.toHaveBeenCalled();
  });

  it('长按到达阈值后复制一次，随后的 click 不再重复', () => {
    vi.useFakeTimers();
    const onCopy = vi.fn();
    const h = createPressCopy({ onCopy });
    h.onPointerDown();
    vi.advanceTimersByTime(PRESS_COPY_MS);
    expect(onCopy).toHaveBeenCalledTimes(1);
    h.onPointerUp();
    h.onClick();
    expect(onCopy).toHaveBeenCalledTimes(1);
  });

  it('手指短按（click.detail >= 1）不复制', () => {
    const onCopy = vi.fn();
    const h = createPressCopy({ onCopy });
    h.onPointerDown();
    h.onPointerUp();
    h.onClick({ detail: 1 });
    expect(onCopy).not.toHaveBeenCalled();
  });

  it('读屏/键盘激活（click.detail === 0）可复制', () => {
    const onCopy = vi.fn();
    const h = createPressCopy({ onCopy });
    h.onClick({ detail: 0 });
    expect(onCopy).toHaveBeenCalledTimes(1);
  });

  it('回车或空格可复制', () => {
    const onCopy = vi.fn();
    const h = createPressCopy({ onCopy });
    const ev = { key: 'Enter', preventDefault: vi.fn() };
    h.onKeyDown(ev);
    expect(ev.preventDefault).toHaveBeenCalled();
    expect(onCopy).toHaveBeenCalledTimes(1);
    h.onKeyDown({ key: ' ', preventDefault: vi.fn() });
    expect(onCopy).toHaveBeenCalledTimes(2);
  });
});
