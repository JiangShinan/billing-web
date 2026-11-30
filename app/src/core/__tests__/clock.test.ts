import { describe, expect, it } from 'vitest';
import { nextUpdatedAt, stamp, wins } from '../clock';
import { tx } from './fixtures';
import { SERVER_SKEW_LIMIT_MS, bestOffset, correctedNow, isSkewed, offsetFromSample } from '../clock';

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

describe('F9 时钟偏移', () => {
  it('本机慢 10 分钟、往返 200 ms：偏移约 +600000', () => {
    expect(offsetFromSample({ sent_at: 1_000_000, received_at: 1_000_200, server_time: 1_600_100 })).toBe(600_000);
  });
  it('本机快：偏移为负', () => {
    expect(offsetFromSample({ sent_at: 2_000, received_at: 2_100, server_time: 1_050 })).toBe(-1_000);
  });
  it('往返为负（请求期间改过时钟）或 server_time 非法 → null', () => {
    expect(offsetFromSample({ sent_at: 10, received_at: 5, server_time: 0 })).toBeNull();
    expect(offsetFromSample({ sent_at: 1, received_at: 2, server_time: NaN })).toBeNull();
  });
  it('多个样本取往返最短的', () => {
    expect(
      bestOffset([
        { sent_at: 0, received_at: 2_000, server_time: 5_000 }, // rtt 2000 → 4000
        { sent_at: 0, received_at: 100, server_time: 3_050 }, // rtt 100 → 3000
        { sent_at: 5, received_at: 1, server_time: 0 },
      ]),
    ).toBe(3_000);
    expect(bestOffset([])).toBeNull();
  });
  it('校正后的时间不会超过服务器 +5 分钟，不会触发 CLOCK_SKEW', () => {
    const server = 1_764_000_000_000;
    const fastDevice = server + 30 * 60_000; // 手机时间被调快 30 分钟
    const off = offsetFromSample({ sent_at: fastDevice, received_at: fastDevice + 100, server_time: server + 50 })!;
    expect(correctedNow(fastDevice + 1_000, off) - (server + 1_000)).toBeLessThan(SERVER_SKEW_LIMIT_MS);
    expect(isSkewed(off)).toBe(true);
    expect(isSkewed(60_000)).toBe(false);
  });
  it('与单调打戳组合：偏移把时间往回拨也不会让 updated_at 倒退', () => {
    const prev = 5_000;
    expect(nextUpdatedAt(prev, correctedNow(5_000, -60_000))).toBe(5_001);
  });
});
