import type { Category, Transaction, TxType } from './types';
import { dayKey } from './time';

const counts = (t: Transaction) => t.deleted_at === null && t.exclude_from_stats === 0;

export interface MonthTotals {
  expense: number;
  income: number;
  balance: number;
  count: number;
}

/** 本月合计（US-07）：排除软删除与“不计入统计”；退款冲减（负数）自然抵扣。 */
export function monthTotals(txs: readonly Transaction[]): MonthTotals {
  let expense = 0,
    income = 0,
    count = 0;
  for (const t of txs) {
    if (!counts(t)) continue;
    count++;
    if (t.type === 'expense') expense += t.amount_cents;
    else income += t.amount_cents;
  }
  return { expense, income, balance: income - expense, count };
}

export interface DayGroup {
  day: string;
  items: Transaction[];
  expense: number;
  income: number;
}

/** 按日分组（US-06）：组倒序，组内按发生时间倒序（同一时间按创建时间倒序）。 */
export function groupByDay(txs: readonly Transaction[]): DayGroup[] {
  const map = new Map<string, DayGroup>();
  for (const t of txs) {
    if (t.deleted_at !== null) continue;
    const k = dayKey(t.occurred_at);
    let g = map.get(k);
    if (!g) map.set(k, (g = { day: k, items: [], expense: 0, income: 0 }));
    g.items.push(t);
    if (t.exclude_from_stats === 0) {
      if (t.type === 'expense') g.expense += t.amount_cents;
      else g.income += t.amount_cents;
    }
  }
  const groups = [...map.values()].sort((a, b) => (a.day < b.day ? 1 : -1));
  for (const g of groups) g.items.sort((a, b) => b.occurred_at - a.occurred_at || b.created_at - a.created_at);
  return groups;
}

/**
 * 常用分类置顶（US-05 / FR-1.3）：最近 30 天使用次数降序，次数相同按默认顺序。
 * mode = 'manual'（分类管理里调过顺序，PM 裁定 Q8）时严格按分类列表顺序（sort_order）。
 */
export function rankCategories(
  cats: readonly Category[],
  txs: readonly Transaction[],
  type: TxType,
  now: number,
  mode: 'auto' | 'manual' = 'auto',
): Category[] {
  if (mode === 'manual') {
    return cats
      .filter((c) => c.type === type && c.hidden === 0 && c.deleted_at === null)
      .sort((a, b) => a.sort_order - b.sort_order || (a.id < b.id ? -1 : 1));
  }
  const since = now - 30 * 86_400_000;
  const freq = new Map<string, number>();
  for (const t of txs) {
    if (t.deleted_at !== null || t.type !== type || t.occurred_at < since) continue;
    freq.set(t.category_id, (freq.get(t.category_id) ?? 0) + 1);
  }
  return cats
    .filter((c) => c.type === type && c.hidden === 0 && c.deleted_at === null)
    .sort((a, b) => (freq.get(b.id) ?? 0) - (freq.get(a.id) ?? 0) || a.sort_order - b.sort_order);
}
