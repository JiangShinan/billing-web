import { describe, expect, it } from 'vitest';
import { nextUpdatedAt, stamp, wins } from '../clock';
import { tx } from './fixtures';

describe('nextUpdatedAt / stamp（F5、F10）', () => {
  it('正常：取当前时间', () => expect(nextUpdatedAt(100, 5000)).toBe(5000));
  it('时钟回拨：仍比上一版大 1', () => expect(nextUpdatedAt(9000, 5000)).toBe(9001));
  it('同一毫秒写两次：第二次 +1（F10）', () => {
    const a = nextUpdatedAt(undefined, 5000);
    expect(nextUpdatedAt(a, 5000)).toBe(5001);
  });
  it('新记录（无上一版）：取当前时间，小数截断', () => expect(nextUpdatedAt(undefined, 12.9)).toBe(12));
  it('种子（updated_at 0）被修改后时间戳 > 0', () => expect(nextUpdatedAt(0, 0)).toBe(1));
  it('stamp：device_id 改为本机，created_at 沿用上一版', () => {
    const prev = tx({ created_at: 10, updated_at: 20, device_id: 'OTHER' });
    const next = stamp({ ...prev, note: '改', created_at: 999 }, prev, 30, 'ME');
    expect(next).toMatchObject({ note: '改', created_at: 10, updated_at: 30, device_id: 'ME' });
  });
});

describe('wins：LWW + device_id 字典序平局（与服务端一致）', () => {
  it.each([
    [{ updated_at: 2, device_id: 'A' }, { updated_at: 1, device_id: 'Z' }, true],
    [{ updated_at: 1, device_id: 'B' }, { updated_at: 1, device_id: 'A' }, true],
    [{ updated_at: 1, device_id: 'A' }, { updated_at: 1, device_id: 'B' }, false],
    [{ updated_at: 1, device_id: 'A' }, { updated_at: 1, device_id: 'A' }, false],
    [{ updated_at: 0, device_id: 'seed' }, { updated_at: 5, device_id: 'A' }, false],
  ])('%j vs %j → %s', (a, b, r) => expect(wins(a, b)).toBe(r));
});
