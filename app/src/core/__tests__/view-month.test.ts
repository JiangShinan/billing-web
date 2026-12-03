import { describe, expect, it } from 'vitest';
import {
  canGoNext,
  isMonthKey,
  monthCells,
  resolveViewMonth,
  stepMonth,
  summarizeYear,
  yearBounds,
  yuanRounded,
} from '../view-month';
import { at, tx, yuan } from './fixtures';

describe('resolveViewMonth', () => {
  it('合法且不在未来 → 原样；空 / 乱码 / 未来月 → 本月', () => {
    expect(resolveViewMonth('2026-10', '2026-11')).toBe('2026-10');
    expect(resolveViewMonth('2026-11', '2026-11')).toBe('2026-11');
    expect(resolveViewMonth(null, '2026-11')).toBe('2026-11');
    expect(resolveViewMonth('abc', '2026-11')).toBe('2026-11');
    expect(resolveViewMonth('2026-13', '2026-11')).toBe('2026-11');
    expect(resolveViewMonth('2026-12', '2026-11')).toBe('2026-11');
    expect(isMonthKey('2026-00')).toBe(false);
  });
});

describe('stepMonth / canGoNext', () => {
  it('逐月翻，跨年；不能翻到未来', () => {
    expect(stepMonth('2026-01', -1, '2026-11')).toBe('2025-12');
    expect(stepMonth('2026-10', 1, '2026-11')).toBe('2026-11');
    expect(stepMonth('2026-11', 1, '2026-11')).toBe('2026-11');
    expect(canGoNext('2026-10', '2026-11')).toBe(true);
    expect(canGoNext('2026-11', '2026-11')).toBe(false);
  });
});

describe('yearBounds', () => {
  it('最早到有数据的最早年份，最晚到今年；没有数据只有今年', () => {
    expect(yearBounds('2024-03', '2026-11')).toEqual({ min: 2024, max: 2026 });
    expect(yearBounds(null, '2026-11')).toEqual({ min: 2026, max: 2026 });
    expect(yearBounds('2030-01', '2026-11')).toEqual({ min: 2026, max: 2026 });
  });
});

describe('summarizeYear / monthCells', () => {
  const txs = [
    tx({ occurred_at: at('2026-10-05T12:00:00'), amount_cents: yuan(4000) }),
    tx({ occurred_at: at('2026-10-20T12:00:00'), amount_cents: yuan(26.8) }),
    tx({ occurred_at: at('2026-10-21T12:00:00'), amount_cents: yuan(500), exclude_from_stats: 1 }),
    tx({ occurred_at: at('2026-10-22T12:00:00'), amount_cents: yuan(999), deleted_at: 1 }),
    tx({ occurred_at: at('2026-09-02T12:00:00'), type: 'income', amount_cents: yuan(8000) }),
    tx({ occurred_at: at('2026-11-02T12:00:00'), amount_cents: yuan(12) }),
    tx({ occurred_at: at('2025-12-31T12:00:00'), amount_cents: yuan(77) }), // 别的年，不进 2026
  ];
  const s = summarizeYear(txs, 2026);
  it('月支出排除软删除和不计入；只有收入的月有记录但支出为 0；别的年不混入', () => {
    expect(s).toHaveLength(12);
    expect(s[9]).toMatchObject({ month: '2026-10', has: true, expense: yuan(4026.8) });
    expect(s[8]).toMatchObject({ month: '2026-09', has: true, expense: 0 });
    expect(s[7]).toMatchObject({ has: false, expense: 0 });
    expect(s[10]).toMatchObject({ has: true, expense: yuan(12) });
  });
  it('只有已删除记录的月算无记录', () => {
    const only = summarizeYear([tx({ occurred_at: at('2026-03-03T12:00:00'), deleted_at: 5 })], 2026);
    expect(only[2]!.has).toBe(false);
  });
  it('四种格态：当前查看 / 有记录 / 无记录 / 未来；读屏名和小字', () => {
    const cells = monthCells(2026, s, '2026-10', '2026-11');
    expect(cells[9]).toMatchObject({ state: 'viewing', sub: '¥4,027', isCurrent: false });
    expect(cells[9]!.label).toBe('2026 年 10 月，支出 4027 元，当前查看');
    expect(cells[10]).toMatchObject({ state: 'has', isCurrent: true, sub: '¥12' });
    expect(cells[7]).toMatchObject({ state: 'empty', sub: '无记录' });
    expect(cells[7]!.label).toBe('2026 年 8 月，无记录');
    expect(cells[11]).toMatchObject({ state: 'future', sub: '' });
  });
  it('本月是当前查看时，同时是 viewing 和 isCurrent（角标可叠加）', () => {
    const cells = monthCells(2026, s, '2026-11', '2026-11');
    expect(cells[10]).toMatchObject({ state: 'viewing', isCurrent: true });
  });
});

describe('yuanRounded', () => {
  it('四舍五入到元，千分位', () => {
    expect(yuanRounded(402680)).toBe('¥4,027');
    expect(yuanRounded(49)).toBe('¥0');
    expect(yuanRounded(50)).toBe('¥1');
    expect(yuanRounded(999999999)).toBe('¥10,000,000');
  });
});
