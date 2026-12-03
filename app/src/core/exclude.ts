/**
 * 不计入统计（US-14 / FR-1.5）。纯函数，不依赖 DOM / IndexedDB。
 *
 * 字段 `exclude_from_stats`（0 | 1）从 M1 起就在记录、Dexie、JSON 备份（shared/schema 缺省 0）和 CSV「不计入统计」列里，
 * 汇总口径（summary / stats / budget）也早已排除它；这里只补「列出来给人看」的部分。
 */
import type { Transaction } from './types';

export const isExcluded = (t: Pick<Transaction, 'exclude_from_stats'>) => t.exclude_from_stats === 1;

export interface ExcludedList {
  items: Transaction[];
  expense: number;
  income: number;
}

/** [from, to) 时间窗里未删除、标了不计入的记录（收支都算），按发生时间倒序（同一时间按创建时间倒序） */
export function excludedIn(txs: readonly Transaction[], range: readonly [number, number]): ExcludedList {
  const items = txs
    .filter((t) => t.deleted_at === null && isExcluded(t) && t.occurred_at >= range[0] && t.occurred_at < range[1])
    .sort((a, b) => b.occurred_at - a.occurred_at || b.created_at - a.created_at);
  let expense = 0,
    income = 0;
  for (const t of items) {
    if (t.type === 'expense') expense += t.amount_cents;
    else income += t.amount_cents;
  }
  return { items, expense, income };
}

/** 统计页入口文案 */
export const excludedLine = (n: number) => `另有 ${n} 笔不计入统计`;

/** 切换后给 toast 的文案 */
export const excludeToast = (on: boolean) => (on ? '已设为不计入统计' : '已改回计入统计');
