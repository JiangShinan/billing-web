import { describe, expect, it } from 'vitest';
import { groupByDay, monthTotals, rankCategories } from '../summary';
import { defaultCategories } from '../categories';
import {
  clock,
  dayKey,
  dayTitle,
  fromLocalInput,
  monthRange,
  monthTitle,
  relativeDay,
  toLocalInput,
  weekday,
} from '../time';
import type { Transaction } from '../types';

/** 上海时间 → UTC 毫秒 */
const at = (s: string) => Date.parse(s + '+08:00');
let n = 0;
const tx = (p: Partial<Transaction>): Transaction => ({
  id: `t${n++}`,
  type: 'expense',
  amount_cents: 100,
  category_id: 'cat_exp_food',
  occurred_at: at('2026-11-30T12:00:00'),
  note: '',
  channel: null,
  exclude_from_stats: 0,
  source: 'manual',
  external_id: null,
  counterparty: null,
  raw_channel: null,
  refund_of: null,
  import_batch_id: null,
  raw: null,
  created_at: 0,
  updated_at: 0,
  deleted_at: null,
  device_id: 'd',
  ...p,
});

describe('time (Asia/Shanghai)', () => {
  it('00:30 上海时间属于当天，不是前一天（UTC 仍是前一天）', () =>
    expect(dayKey(at('2026-12-01T00:30:00'))).toBe('2026-12-01'));
  it('23:59 上海时间仍属当天', () => expect(dayKey(at('2026-11-30T23:59:59'))).toBe('2026-11-30'));
  it('monthRange 边界', () => {
    const [s, e] = monthRange('2026-11');
    expect(s).toBe(at('2026-11-01T00:00:00'));
    expect(e).toBe(at('2026-12-01T00:00:00'));
  });
  it('跨年', () => expect(monthRange('2026-12')[1]).toBe(at('2027-01-01T00:00:00')));
  it('labels', () => {
    expect(dayTitle('2026-11-30')).toBe('11月30日');
    expect(weekday('2026-11-30')).toBe('周一');
    expect(weekday('2026-11-29')).toBe('周日');
    expect(monthTitle('2026-11')).toBe('十一月');
    expect(clock(at('2026-11-30T08:05:00'))).toBe('08:05');
    expect(relativeDay('2026-11-29', at('2026-11-30T01:00:00'))).toBe('昨天');
  });
  it('datetime-local 往返', () => {
    const ms = at('2026-11-30T21:07:00');
    expect(toLocalInput(ms)).toBe('2026-11-30T21:07');
    expect(fromLocalInput('2026-11-30T21:07')).toBe(ms);
  });
});

describe('monthTotals (US-07)', () => {
  it('支出 1,234.50、收入 100.00 → 结余 −1,134.50', () => {
    const t = monthTotals([
      tx({ amount_cents: 100000 }),
      tx({ amount_cents: 23450 }),
      tx({ type: 'income', amount_cents: 10000, category_id: 'cat_inc_reimburse' }),
    ]);
    expect(t).toEqual({ expense: 123450, income: 10000, balance: -113450, count: 3 });
  });
  it('排除软删除与不计入统计；退款负数冲减', () => {
    const t = monthTotals([
      tx({ amount_cents: 5000 }),
      tx({ amount_cents: 9999, deleted_at: 1 }),
      tx({ amount_cents: 8888, exclude_from_stats: 1 }),
      tx({ amount_cents: -1000 }),
    ]);
    expect(t.expense).toBe(4000);
  });
  it('空', () => expect(monthTotals([])).toEqual({ expense: 0, income: 0, balance: 0, count: 0 }));
});

describe('groupByDay (US-06)', () => {
  it('11-30 一笔 35、11-29 两笔 20+15：两组，组内时间倒序', () => {
    const a = tx({ amount_cents: 2000, occurred_at: at('2026-11-29T09:00:00') });
    const b = tx({ amount_cents: 1500, occurred_at: at('2026-11-29T19:00:00') });
    const c = tx({ amount_cents: 3500, occurred_at: at('2026-11-30T12:00:00') });
    const g = groupByDay([a, b, c]);
    expect(g.map((x) => [x.day, x.expense])).toEqual([
      ['2026-11-30', 3500],
      ['2026-11-29', 3500],
    ]);
    expect(g[1]!.items.map((x) => x.id)).toEqual([b.id, a.id]);
  });
  it('收入单独计、软删除不显示', () => {
    const g = groupByDay([tx({ type: 'income', amount_cents: 500 }), tx({ deleted_at: 5 })]);
    expect(g).toHaveLength(1);
    expect(g[0]!.income).toBe(500);
    expect(g[0]!.expense).toBe(0);
  });
});

describe('rankCategories (US-05)', () => {
  const cats = defaultCategories(0, 'd');
  const now = at('2026-11-30T12:00:00');
  it('10 笔交通、5 笔餐饮 → 交通第一、餐饮第二', () => {
    const txs = [
      ...Array.from({ length: 10 }, () => tx({ category_id: 'cat_exp_transport' })),
      ...Array.from({ length: 5 }, () => tx({ category_id: 'cat_exp_food' })),
      tx({ category_id: 'cat_exp_shopping' }),
    ];
    const r = rankCategories(cats, txs, 'expense', now).map((c) => c.name);
    expect(r.slice(0, 3)).toEqual(['交通', '餐饮', '购物']);
  });
  it('30 天前的记录不计；无记录时按默认顺序', () => {
    const old = Array.from({ length: 9 }, () =>
      tx({ category_id: 'cat_exp_learning', occurred_at: now - 31 * 86_400_000 }),
    );
    expect(rankCategories(cats, old, 'expense', now)[0]!.name).toBe('餐饮');
  });
  it('只返回对应类型', () => {
    expect(rankCategories(cats, [], 'income', now).every((c) => c.type === 'income')).toBe(true);
  });
});
