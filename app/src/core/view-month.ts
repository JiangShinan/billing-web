import type { Transaction } from './types';
import { addMonths, monthKey } from './time';

/** 当前查看的月份（US-15）。存 sessionStorage：主屏 PWA 冷启动是新会话，自然回到本月（Q9） */
export const VIEW_MONTH_KEY = 'jz_view_month';

export const isMonthKey = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

/** 读出来的值不合法或在未来 → 本月（不能看未来） */
export function resolveViewMonth(stored: string | null | undefined, cur: string): string {
  return isMonthKey(stored) && stored <= cur ? stored : cur;
}

/** ‹ › 逐月翻；夹在 ≤ 本月（右箭头在本月时禁用） */
export function stepMonth(month: string, n: number, cur: string): string {
  const next = addMonths(month, n);
  return next > cur ? cur : next;
}
export const canGoNext = (month: string, cur: string) => month < cur;

/** 月份面板的年份范围：最早到有数据的最早年份，最晚到今年 */
export function yearBounds(earliestMonth: string | null | undefined, cur: string): { min: number; max: number } {
  const max = Number(cur.slice(0, 4));
  const min = isMonthKey(earliestMonth) ? Math.min(Number(earliestMonth.slice(0, 4)), max) : max;
  return { min, max };
}

export interface MonthSummary {
  month: string;
  /** 有没有记录（未删除；含“不计入统计”的） */
  has: boolean;
  /** 月支出（分）：排除软删除和“不计入统计”，退款冲减，和明细合计同一口径 */
  expense: number;
}

/** 一年 12 个月的“有无记录 + 月支出”，一次扫描 */
export function summarizeYear(txs: readonly Transaction[], year: number): MonthSummary[] {
  const out: MonthSummary[] = Array.from({ length: 12 }, (_, i) => ({
    month: `${year}-${String(i + 1).padStart(2, '0')}`,
    has: false,
    expense: 0,
  }));
  for (const t of txs) {
    if (t.deleted_at !== null) continue;
    const k = monthKey(t.occurred_at);
    const s = out.find((m) => m.month === k);
    if (!s) continue;
    s.has = true;
    if (t.exclude_from_stats === 0 && t.type === 'expense') s.expense += t.amount_cents;
  }
  return out;
}

export type CellState = 'viewing' | 'has' | 'empty' | 'future';
export interface MonthCell {
  month: string;
  /** 1–12 */
  n: number;
  state: CellState;
  isCurrent: boolean;
  /** 格子下方的小字：有记录写“¥4,027”（四舍五入到元），无记录写“无记录”，未来月不写 */
  sub: string;
  /** 读屏名：“2026 年 10 月，支出 4027 元，当前查看” / “9 月，无记录” */
  label: string;
}

/** 四舍五入到元并加千分位：402680 → “¥4,027” */
export function yuanRounded(cents: number): string {
  const y = Math.round(cents / 100);
  return `¥${y.toLocaleString('en-US')}`;
}

export function monthCells(
  year: number,
  summaries: readonly MonthSummary[],
  viewing: string,
  cur: string,
): MonthCell[] {
  return summaries.map((s, i) => {
    const n = i + 1;
    const future = s.month > cur;
    const isViewing = s.month === viewing;
    const state: CellState = future ? 'future' : isViewing ? 'viewing' : s.has ? 'has' : 'empty';
    const sub = future ? '' : s.has ? yuanRounded(s.expense) : '无记录';
    const who = isViewing ? '，当前查看' : '';
    const label = future
      ? `${year} 年 ${n} 月，还没到`
      : s.has
        ? `${year} 年 ${n} 月，支出 ${Math.round(s.expense / 100)} 元${who}`
        : `${year} 年 ${n} 月，无记录${who}`;
    return { month: s.month, n, state, isCurrent: s.month === cur, sub, label };
  });
}
