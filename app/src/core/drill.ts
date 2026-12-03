/**
 * 分类下钻（US-25，design-system §9.1 第 5 点）：统计页点分类 → 该分类本月的流水。
 * 口径与统计页一致：排除软删除和「不计入统计」，同一类型（支出 / 收入），退款冲减（负数）计入原分类，月份按 Asia/Shanghai。
 * 所以下钻页的「N 笔 · 合计」和排行里那一行逐位相同（单测与 categoryTotals 对账）。
 */
import type { Transaction, TxType } from './types';
import { monthRange } from './time';

/** 下钻目标。ids 通常只有一个分类；环形图的「其他」扇区（合并了多个分类）将来可以直接传 merged 列表 */
export interface DrillTarget {
  ids: readonly string[];
  type: TxType;
  month: string;
}

export interface DrillResult {
  /** 计入统计的记录（未分组，顺序同输入） */
  items: Transaction[];
  count: number;
  cents: number;
  /** 同分类、同月、同类型但「不计入统计」的笔数（不在列表里，页面上单独说明） */
  excluded: number;
}

export function drillTransactions(txs: readonly Transaction[], target: DrillTarget): DrillResult {
  const [s, e] = monthRange(target.month);
  const ids = new Set(target.ids);
  const items: Transaction[] = [];
  let cents = 0;
  let excluded = 0;
  for (const t of txs) {
    if (t.deleted_at !== null || t.type !== target.type) continue;
    if (!ids.has(t.category_id) || t.occurred_at < s || t.occurred_at >= e) continue;
    if (t.exclude_from_stats !== 0) {
      excluded++;
      continue;
    }
    items.push(t);
    cents += t.amount_cents;
  }
  return { items, count: items.length, cents, excluded };
}

/** 标题：「餐饮 · 11月」 */
export const drillTitle = (name: string, month: string) => `${name} · ${Number(month.slice(5))}月`;
/** 概要：「12 笔 · 合计 ¥600.00」 */
export const drillSummary = (count: number, money: string) => `${count} 笔 · 合计 ${money}`;
