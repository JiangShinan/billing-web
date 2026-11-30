import { describe, expect, it } from 'vitest';
import {
  OTHER,
  categoryTotals,
  compareMonths,
  dailyAverage,
  dailySeries,
  delta,
  donutSlices,
  formatPermille,
  largestRemainder,
  type CategoryTotal,
} from '../stats';
import { addMonths, daysElapsedInMonth, daysLeftInMonth, monthKey, monthRange, prevMonth } from '../time';
import { at, tx, yuan } from './fixtures';

const ct = (category_id: string, cents: number): CategoryTotal => ({ category_id, cents, count: 1 });

describe('categoryTotals：按分类汇总', () => {
  it('排除已删除、不计入、另一类型；退款冲减计入原分类；金额降序', () => {
    const txs = [
      tx({ category_id: 'food', amount_cents: yuan(600) }),
      tx({ category_id: 'food', amount_cents: yuan(-20) }),
      tx({ category_id: 'go', amount_cents: yuan(300) }),
      tx({ category_id: 'go', amount_cents: yuan(99), deleted_at: 1 }),
      tx({ category_id: 'buy', amount_cents: yuan(100), exclude_from_stats: 1 }),
      tx({ category_id: 'sal', type: 'income', amount_cents: yuan(9000) }),
    ];
    expect(categoryTotals(txs)).toEqual([
      { category_id: 'food', cents: yuan(580), count: 2 },
      { category_id: 'go', cents: yuan(300), count: 1 },
    ]);
    expect(categoryTotals(txs, 'income')).toEqual([{ category_id: 'sal', cents: yuan(9000), count: 1 }]);
  });
  it('同额按 id 排序，结果稳定', () => {
    const txs = [tx({ category_id: 'b' }), tx({ category_id: 'a' })];
    expect(categoryTotals(txs).map((c) => c.category_id)).toEqual(['a', 'b']);
  });
});

describe('largestRemainder：凑满 100', () => {
  it('US-24：600 / 300 / 100 → 60 / 30 / 10', () => {
    expect(largestRemainder([60000, 30000, 10000])).toEqual([60, 30, 10]);
  });
  it('三等分 → 34 / 33 / 33（总和 100）', () => {
    expect(largestRemainder([1, 1, 1])).toEqual([34, 33, 33]);
  });
  it.each([
    [[1, 1, 1, 1, 1, 1, 1]],
    [[118250, 64200, 56000, 31900, 28600, 13100, 9000, 5440]],
    [[1, 999_999_999]],
    [[3, 3, 3, 1]],
  ])('任意输入总和都是 100：%j', (values) => {
    const r = largestRemainder(values);
    expect(r.reduce((s, v) => s + v, 0)).toBe(100);
    r.forEach((p, i) => expect(Math.abs(p - (values[i]! * 100) / values.reduce((s, v) => s + v, 0))).toBeLessThan(1));
  });
  it('scale = 1000 得到一位小数（千分），总和 1000', () => {
    const r = largestRemainder([1, 1, 1], 1000);
    expect(r).toEqual([334, 333, 333]);
  });
  it('全 0 → 全 0；负数抛错', () => {
    expect(largestRemainder([0, 0])).toEqual([0, 0]);
    expect(() => largestRemainder([1, -1])).toThrow(RangeError);
  });
});

describe('donutSlices：环形图分段与合并“其他”（Q10 参数化）', () => {
  const eight = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((k, i) => ct(k, (8 - i) * 1000));
  it('默认最多 6 段 + 其他；占比总和 100', () => {
    const s = donutSlices(eight);
    expect(s.map((x) => x.key)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', OTHER]);
    expect(s.at(-1)).toMatchObject({ cents: 3000, merged: ['g', 'h'] });
    expect(s.reduce((t, x) => t + x.share, 0)).toBe(100);
  });
  it('只多出一个分类时不合并（“其他”里只有一项没意义）', () => {
    expect(donutSlices(eight.slice(0, 7)).map((x) => x.key)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
  });
  it('maxSlices 可配置', () => {
    expect(donutSlices(eight, { maxSlices: 3 }).map((x) => x.key)).toEqual(['a', 'b', 'c', OTHER]);
  });
  it('minPermille：占比低于 5% 的并入其他', () => {
    const s = donutSlices([ct('a', 9000), ct('b', 600), ct('c', 400)], { minPermille: 50 });
    expect(s.map((x) => [x.key, x.share])).toEqual([
      ['a', 90],
      ['b', 6],
      [OTHER, 4],
    ]);
  });
  it('净额 ≤ 0 的分类不画', () => {
    expect(donutSlices([ct('a', 100), ct('refund', -50), ct('zero', 0)]).map((x) => x.key)).toEqual(['a']);
  });
  it('scale = 1000 → 一位小数', () => {
    expect(donutSlices([ct('a', 1), ct('b', 2)], { scale: 1000 }).map((x) => x.share)).toEqual([667, 333]);
  });
  it('没有支出 → 空数组', () => expect(donutSlices([])).toEqual([]));
});

describe('dailySeries / dailyAverage（US-26）', () => {
  it('按上海日期落到对应下标，长度 = 当月天数', () => {
    const s = dailySeries(
      [
        tx({ occurred_at: at('2026-11-15T23:59:00'), amount_cents: yuan(500) }),
        tx({ occurred_at: at('2026-11-01T00:00:00'), amount_cents: 1 }),
        tx({ occurred_at: at('2026-12-01T00:00:00'), amount_cents: 999 }),
        tx({ occurred_at: at('2026-11-15T08:00:00'), type: 'income', amount_cents: 999 }),
      ],
      '2026-11',
    );
    expect(s).toHaveLength(30);
    expect(s[14]).toBe(yuan(500));
    expect(s[0]).toBe(1);
    expect(s.reduce((a, b) => a + b, 0)).toBe(yuan(500) + 1);
  });
  it('当月日均按已过天数（含今天），历史月份按整月', () => {
    const series = new Array(30).fill(0);
    series[0] = 1800;
    series[17] = 1800;
    expect(dailyAverage(series, '2026-11', at('2026-11-18T10:00:00'))).toBe(200);
    expect(dailyAverage(series, '2026-11', at('2026-12-05T10:00:00'))).toBe(120);
    expect(dailyAverage(series, '2026-12', at('2026-11-18T10:00:00'))).toBe(0);
  });
});

describe('compareMonths：比上月（Q3 口径参数化）', () => {
  const NOW = at('2026-11-18T12:00:00');
  const txs = [
    tx({ category_id: 'food', occurred_at: at('2026-10-10T12:00:00'), amount_cents: yuan(3000) }),
    tx({ category_id: 'go', occurred_at: at('2026-10-25T12:00:00'), amount_cents: yuan(1000) }), // 上月同期之后
    tx({ category_id: 'food', occurred_at: at('2026-11-05T12:00:00'), amount_cents: yuan(4000) }),
    tx({ category_id: 'go', occurred_at: at('2026-11-17T12:00:00'), amount_cents: yuan(1000) }),
  ];
  it("US-27 'full'：上月 ¥4,000、本月 ¥5,000 → +¥1,000（+25%），各分类增减", () => {
    const c = compareMonths(txs, '2026-11', NOW, 'full');
    expect(c).toMatchObject({ basis: 'full', cur: yuan(5000), prev: yuan(4000), diff: yuan(1000), permille: 250 });
    expect(formatPermille(c.permille!, { sign: true })).toBe('+25%');
    expect(c.categories).toEqual([
      { category_id: 'food', cur: yuan(4000), prev: yuan(3000), diff: yuan(1000), permille: 333 },
      { category_id: 'go', cur: yuan(1000), prev: yuan(1000), diff: 0, permille: 0 },
    ]);
  });
  it("'same-period'：上月只算到 10-18 12:00，10-25 那笔不算", () => {
    const c = compareMonths(txs, '2026-11', NOW, 'same-period');
    expect(c).toMatchObject({ basis: 'same-period', prev: yuan(3000), cur: yuan(5000), diff: yuan(2000) });
    expect(c.prevRange).toEqual([monthRange('2026-10')[0], at('2026-10-18T12:00:00')]);
  });
  it("'auto'：当月用同期，历史月份用整月", () => {
    expect(compareMonths(txs, '2026-11', NOW).basis).toBe('same-period');
    expect(compareMonths(txs, '2026-10', NOW).basis).toBe('full');
  });
  it('同期截到上月末：3 月 31 日对比 2 月（28 天）', () => {
    const c = compareMonths([], '2027-03', at('2027-03-31T20:00:00'), 'same-period');
    expect(c.prevRange[1]).toBe(monthRange('2027-02')[1]);
  });
  it('上月为 0 → 变化率 null；下降为负，四舍五入远离 0', () => {
    expect(delta(100, 0).permille).toBeNull();
    expect(delta(0, 300).permille).toBe(-1000);
    expect(delta(2, 3).permille).toBe(-333);
    expect(delta(1, 8).permille).toBe(-875);
    expect(formatPermille(-82, { decimals: 1 })).toBe('\u22128.2%');
  });
});

describe('time：按 Asia/Shanghai 划月，与设备时区无关', () => {
  it('addMonths / prevMonth 跨年', () => {
    expect(prevMonth('2026-01')).toBe('2025-12');
    expect(addMonths('2026-11', 2)).toBe('2027-01');
    expect(addMonths('2026-11', -23)).toBe('2024-12');
  });
  it('daysLeft / daysElapsed（含今天）', () => {
    const now = at('2026-11-21T00:00:00');
    expect(daysLeftInMonth('2026-11', now)).toBe(10);
    expect(daysElapsedInMonth('2026-11', now)).toBe(21);
    expect(daysLeftInMonth('2026-10', now)).toBe(0);
    expect(daysElapsedInMonth('2026-12', now)).toBe(0);
  });
  it('设备时区设为洛杉矶时结果不变', () => {
    const old = process.env.TZ;
    process.env.TZ = 'America/Los_Angeles';
    try {
      expect(new Date(at('2026-11-01T00:30:00')).getDate()).toBe(31); // 设备本地时间还在 10 月 31 日
      expect(monthKey(at('2026-11-01T00:30:00'))).toBe('2026-11');
      expect(dailySeries([tx({ occurred_at: at('2026-11-01T00:30:00') })], '2026-11')[0]).toBe(100);
      expect(daysLeftInMonth('2026-11', at('2026-11-30T23:30:00'))).toBe(1);
    } finally {
      process.env.TZ = old;
    }
  });
});

describe('性能（PRD 8：1 万条记录月统计 ≤ 300 ms）', () => {
  it('1 万条 → 分类汇总 + 环形 + 按日 + 对比上月 < 300 ms', () => {
    const start = monthRange('2026-10')[0];
    const span = monthRange('2026-11')[1] - start;
    const big = Array.from({ length: 10_000 }, (_, i) =>
      tx({ category_id: `c${i % 15}`, amount_cents: 100 + (i % 977), occurred_at: start + ((i * 7919) % span) }),
    );
    const t0 = performance.now();
    const range = monthRange('2026-11');
    donutSlices(categoryTotals(big, 'expense', range));
    dailySeries(big, '2026-11');
    compareMonths(big, '2026-11', at('2026-11-18T12:00:00'));
    expect(performance.now() - t0).toBeLessThan(300);
  });
});
