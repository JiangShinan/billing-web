import { describe, expect, it } from 'vitest';
import { dismissThisMonth, markExported, setReminderOff, shouldRemind } from '../export-reminder';
import { spanText, progressText } from '../export-preview';
import { toCsv, toCsvAsync } from '../csv';
import type { Category, Transaction } from '../types';

const at = (s: string) => Date.parse(s + '+08:00');
const NOW = at('2026-11-30T12:00:00');
const OLD = at('2026-11-01T09:00:00');

describe('每月导出备份提醒', () => {
  it('本月没导出过、最早一笔超过 7 天 → 提醒', () => {
    expect(shouldRemind({}, NOW, OLD)).toBe(true);
  });
  it('没有记录 / 最早一笔在 7 天内 → 不提醒（新用户不打扰）', () => {
    expect(shouldRemind({}, NOW, null)).toBe(false);
    expect(shouldRemind({}, NOW, at('2026-11-24T12:00:01'))).toBe(false);
    expect(shouldRemind({}, NOW, at('2026-11-23T12:00:00'))).toBe(true);
  });
  it('本月导出过 / 本月关掉过 → 不提醒；到下个月（上海时间）重新提醒', () => {
    const done = markExported({}, NOW);
    expect(shouldRemind(done, NOW, OLD)).toBe(false);
    expect(shouldRemind(done, at('2026-12-01T00:00:00'), OLD)).toBe(true);
    expect(shouldRemind(done, at('2026-11-30T23:59:59'), OLD)).toBe(false);
    const quiet = dismissThisMonth({}, NOW);
    expect(shouldRemind(quiet, NOW, OLD)).toBe(false);
    expect(shouldRemind(quiet, at('2026-12-02T09:00:00'), OLD)).toBe(true);
  });
  it('彻底关闭后任何月份都不提醒，再打开恢复', () => {
    const off = setReminderOff({}, true);
    expect(shouldRemind(off, at('2027-03-01T09:00:00'), OLD)).toBe(false);
    expect(shouldRemind(setReminderOff(off, false), NOW, OLD)).toBe(true);
  });
});

describe('导出页文案', () => {
  it('时间跨度：同年省略后一个年份，跨年都写，同一天只写一天', () => {
    expect(spanText(at('2026-06-01T08:00:00'), at('2026-11-30T20:00:00'))).toBe('2026年6月1日 – 11月30日');
    expect(spanText(at('2025-12-31T08:00:00'), at('2026-01-02T08:00:00'))).toBe('2025年12月31日 – 2026年1月2日');
    expect(spanText(at('2026-11-30T08:00:00'), at('2026-11-30T20:00:00'))).toBe('2026年11月30日');
  });
  it('进度：千分位', () => {
    expect(progressText(750, 1248)).toBe('已处理 750 / 1,248 条');
  });
});

describe('toCsvAsync', () => {
  const cat = { id: 'c', name: '餐饮' } as Category;
  const tx = (k: number, deleted = false) =>
    ({
      id: `id${k}`,
      type: 'expense',
      amount_cents: 100 * k + 5,
      category_id: 'c',
      occurred_at: at('2026-11-01T00:00:00') + (k % 7) * 3600_000,
      note: k % 3 ? `备注${k}` : '=1+1',
      channel: 'wechat',
      exclude_from_stats: 0,
      deleted_at: deleted ? 1 : null,
    }) as Transaction;
  it('与 toCsv 逐字节一致（含排序、BOM、CRLF、公式防护、跳过已删除）', async () => {
    const txs = Array.from({ length: 23 }, (_, k) => tx(k, k === 5));
    expect(await toCsvAsync(txs, [cat], { chunk: 4 })).toBe(toCsv(txs, [cat]));
    expect(await toCsvAsync([], [cat])).toBe(toCsv([], [cat]));
  });
});
