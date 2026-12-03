import { describe, expect, it } from 'vitest';
import { categoryTotals } from '../stats';
import { drillSummary, drillTitle, drillTransactions } from '../drill';
import { groupByDay } from '../summary';
import type { Transaction } from '../types';

const at = (s: string) => Date.parse(s + '+08:00');
let n = 0;
const tx = (o: Partial<Transaction>): Transaction => ({
  id: `t${n++}`,
  type: 'expense',
  amount_cents: 1000,
  category_id: 'food',
  occurred_at: at('2026-11-10T12:00:00'),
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
  created_at: 1,
  updated_at: 1,
  deleted_at: null,
  device_id: 'd',
  ...o,
});
const T = { ids: ['food'], type: 'expense', month: '2026-11' } as const;

describe('分类下钻（US-25）', () => {
  const all = [
    tx({ amount_cents: 3000 }),
    tx({ amount_cents: 2500, occurred_at: at('2026-11-30T23:59:59') }),
    tx({ amount_cents: -500, occurred_at: at('2026-11-12T08:00:00') }), // 退款冲减
    tx({ category_id: 'bus' }), // 别的分类
    tx({ type: 'income' }), // 别的类型
    tx({ deleted_at: 5 }), // 已删除
    tx({ exclude_from_stats: 1, amount_cents: 9999 }), // 不计入统计
    tx({ occurred_at: at('2026-10-31T23:59:59') }), // 上月
    tx({ occurred_at: at('2026-12-01T00:00:00') }), // 下月
  ];
  it('只含该分类 + 该类型 + 该月 + 计入统计；退款冲减计入；月边界按上海时间', () => {
    const r = drillTransactions(all, T);
    expect(r.count).toBe(3);
    expect(r.cents).toBe(3000 + 2500 - 500);
    expect(r.excluded).toBe(1);
  });
  it('与统计页排行逐位对账（同一行的「N 笔」和金额）', () => {
    const row = categoryTotals(all, 'expense', [at('2026-11-01T00:00:00'), at('2026-12-01T00:00:00')]).find(
      (c) => c.category_id === 'food',
    )!;
    const r = drillTransactions(all, T);
    expect([r.count, r.cents]).toEqual([row.count, row.cents]);
  });
  it('多个分类（环形图「其他」扇区的 merged 列表）合并统计', () => {
    const r = drillTransactions(all, { ...T, ids: ['food', 'bus'] });
    expect(r.count).toBe(4);
  });
  it('按日分组沿用明细页的 groupByDay：日倒序，组内合计与日期对', () => {
    const g = groupByDay(drillTransactions(all, T).items);
    expect(g.map((x) => [x.day, x.expense])).toEqual([
      ['2026-11-30', 2500],
      ['2026-11-12', -500],
      ['2026-11-10', 3000],
    ]);
  });
  it('没有记录时为空；标题与概要文案', () => {
    expect(drillTransactions(all, { ...T, ids: ['none'] })).toEqual({ items: [], count: 0, cents: 0, excluded: 0 });
    expect(drillTitle('餐饮', '2026-11')).toBe('餐饮 · 11月');
    expect(drillSummary(12, '¥600.00')).toBe('12 笔 · 合计 ¥600.00');
  });
});
