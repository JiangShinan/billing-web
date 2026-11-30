import { describe, expect, it } from 'vitest';
import { userFacingError } from '../user-errors';

describe('保存失败文案（§3A.5 / 31d2787）', () => {
  it('QuotaExceededError → 保存失败：手机存储空间不足，清理后重试', () => {
    const e = Object.assign(new Error('QA 模拟：存储空间不足'), { name: 'QuotaExceededError' });
    const msg = userFacingError('保存', e);
    expect(msg).toBe('保存失败：手机存储空间不足，清理后重试');
    expect(msg).not.toMatch(/QuotaExceededError|QA 模拟/);
  });

  it('InvalidStateError / DatabaseClosedError → 数据库被系统关闭', () => {
    const a = userFacingError('保存', Object.assign(new Error('closed'), { name: 'InvalidStateError' }));
    const b = userFacingError('保存', { name: 'DatabaseClosedError', message: 'Database has been closed' });
    const wrapped = userFacingError('保存', {
      name: 'Error',
      message: 'failed',
      cause: { name: 'DatabaseClosedError' },
    });
    for (const msg of [a, b, wrapped]) {
      expect(msg).toBe('保存失败：数据库被系统关闭，请重新打开 App');
      expect(msg).not.toMatch(/InvalidStateError|DatabaseClosedError/);
    }
  });

  it('其他错误 → 出了点问题，请再试一次；不露出异常名', () => {
    const msg = userFacingError('保存', new Error('boom from Dexie'));
    expect(msg).toBe('保存失败：出了点问题，请再试一次');
    expect(msg).not.toMatch(/Error|boom|Dexie/);
  });
});
