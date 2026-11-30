import { describe, expect, it } from 'vitest';
import { resolveSave, tryBeginSave, type SheetSavePhase } from '../sheet-save-gate';

describe('sheet-save-gate（BUG-M3-01）', () => {
  it('开始保存时立刻上锁，第二次请求被拒绝', () => {
    const first = tryBeginSave('idle');
    expect(first).toBe('busy');
    expect(tryBeginSave(first!)).toBeNull();
    expect(tryBeginSave('busy')).toBeNull();
  });

  it('关闭动画期间不能再保存', () => {
    expect(tryBeginSave('closing')).toBeNull();
    expect(resolveSave('close')).toBe('closing');
  });

  it('写入失败后解锁，可以重试', () => {
    expect(resolveSave('fail')).toBe('idle');
    expect(tryBeginSave(resolveSave('fail'))).toBe('busy');
  });

  it('再记成功后解锁，可以保存下一笔', () => {
    expect(resolveSave('again')).toBe('idle');
    expect(tryBeginSave(resolveSave('again'))).toBe('busy');
  });

  it('模拟连点：一次打开只成功开始一次关闭保存', () => {
    let phase: SheetSavePhase = 'idle';
    const attempts = ['close', 'close', 'close'] as const;
    let started = 0;
    for (const result of attempts) {
      const next = tryBeginSave(phase);
      if (!next) continue;
      started += 1;
      phase = resolveSave(result);
    }
    expect(started).toBe(1);
    expect(phase).toBe('closing');
    expect(tryBeginSave(phase)).toBeNull();
  });
});
