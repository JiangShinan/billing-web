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

describe('从 JSON 恢复失败文案（§3A.5 / 58e01c2 回归）', () => {
  it('解析失败（非 JSON 或英文解析错误）→ 文件不是有效的备份，请重新选择文件', () => {
    const a = userFacingError('从 JSON 恢复', new Error('文件不是有效的 JSON'));
    const b = userFacingError('从 JSON 恢复', new Error('Unexpected token < in JSON at position 0'));
    for (const msg of [a, b]) {
      expect(msg).toBe('从 JSON 恢复失败：文件不是有效的备份，请重新选择文件');
      expect(msg).not.toMatch(/Unexpected token|JSON\.parse|有效的 JSON/);
    }
  });

  it('别的 App 导出的 JSON → 不是记账 App 导出的备份，请重新选择文件', () => {
    const msg = userFacingError('从 JSON 恢复', new Error('不是记账 App 导出的 JSON 文件'));
    expect(msg).toBe('从 JSON 恢复失败：不是记账 App 导出的备份，请重新选择文件');
    expect(msg).not.toContain('JSON 文件');
  });

  it('超过 5 MB → 文件超过 5 MB，请重新选择文件', () => {
    const msg = userFacingError('从 JSON 恢复', new Error('文件超过 5 MB，不像是本 App 的备份'));
    expect(msg).toBe('从 JSON 恢复失败：文件超过 5 MB，请重新选择文件');
    expect(msg).not.toContain('不像是');
  });

  it('未知错误仍走兜底，不把原始消息露到界面上', () => {
    const msg = userFacingError('从 JSON 恢复', new Error('backup.parse exploded'));
    expect(msg).toBe('从 JSON 恢复失败：出了点问题，请再试一次');
    expect(msg).not.toMatch(/backup\.parse|exploded/);
  });
});
