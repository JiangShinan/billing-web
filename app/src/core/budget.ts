/**
 * 月预算（PRD 7.5、US-19~23）。纯函数，不依赖 DOM / IndexedDB，将来迁到 packages/core。
 *
 * 口径：
 * - 金额一律整数“分”；阈值比较用整数乘法（used*100 >= amount*80），不用浮点百分比。
 * - 已用 = 该范围内、该月的支出记录金额之和（退款冲减为负数，自然抵扣），排除软删除和“不计入统计”（FR-5.3）。
 * - 某月预算 = effective_from ≤ 该月、未删除的记录中 effective_from 最大的一条（同月多条取 updated_at 最新）。
 *   amount_cents = 0 表示“从该月起未设预算”（方案 Q5 前端建议，待 PM 确认）。
 * - 月份按 Asia/Shanghai 划分（time.monthRange）。
 */
import type { Budget, Transaction } from './types';
import { dayOfMonth, daysElapsedInMonth, daysInMonth, daysLeftInMonth, monthKey, monthRange } from './time';

export const THRESHOLDS = [80, 100] as const;
export type Threshold = (typeof THRESHOLDS)[number];
/** ok：< 80%；warn：80%–99.x%；over：≥ 100% */
export type BudgetLevel = 'ok' | 'warn' | 'over';

/** 总预算用 null，分类预算用分类 id */
export type BudgetScope = string | null;
/** budget_alerts 等处用的键：总预算为 'total' */
export const scopeKey = (scope: BudgetScope) => scope ?? 'total';

/** 某月生效的预算；未设返回 null */
export function budgetFor(budgets: readonly Budget[], month: string, scope: BudgetScope): Budget | null {
  let best: Budget | null = null;
  for (const b of budgets) {
    if (b.deleted_at !== null || b.category_id !== scope || b.effective_from > month) continue;
    if (
      !best ||
      b.effective_from > best.effective_from ||
      (b.effective_from === best.effective_from && b.updated_at > best.updated_at)
    )
      best = b;
  }
  return best && best.amount_cents > 0 ? best : null;
}

/** 某月所有生效的分类预算（不含总预算） */
export function categoryBudgetsFor(budgets: readonly Budget[], month: string): Budget[] {
  const ids = new Set<string>();
  for (const b of budgets) if (b.category_id !== null) ids.add(b.category_id);
  const out: Budget[] = [];
  for (const id of ids) {
    const b = budgetFor(budgets, month, id);
    if (b) out.push(b);
  }
  return out;
}

/** 已用（分）：scope 为 null 时统计全部支出分类 */
export function spentCents(txs: readonly Transaction[], month: string, scope: BudgetScope): number {
  const [s, e] = monthRange(month);
  let sum = 0;
  for (const t of txs) {
    if (t.deleted_at !== null || t.exclude_from_stats !== 0 || t.type !== 'expense') continue;
    if (t.occurred_at < s || t.occurred_at >= e) continue;
    if (scope !== null && t.category_id !== scope) continue;
    sum += t.amount_cents;
  }
  return sum;
}

export function levelOf(usedCents: number, budgetCents: number): BudgetLevel {
  if (budgetCents <= 0) return 'ok';
  if (usedCents * 100 >= budgetCents * 100) return 'over';
  if (usedCents * 100 >= budgetCents * 80) return 'warn';
  return 'ok';
}

/**
 * 已用比例，单位千分（842 = 84.2%）。默认向下取整：99.96% 显示 99.9%，不会在没超支时显示 100%。
 * 退款冲减可能让已用为负，此时返回负数，由界面决定如何显示。
 */
export function usedPermille(usedCents: number, budgetCents: number, rounding: 'floor' | 'round' = 'floor'): number {
  if (budgetCents <= 0) return 0;
  const x = (usedCents * 1000) / budgetCents;
  return rounding === 'floor' ? Math.floor(x) : Math.round(x);
}

export interface BudgetStatus {
  scope: BudgetScope;
  budget_cents: number;
  used_cents: number;
  /** 剩余，可为负 */
  remaining_cents: number;
  /** 超支金额，未超支为 0 */
  over_cents: number;
  used_permille: number;
  level: BudgetLevel;
}

export function budgetStatus(
  budgets: readonly Budget[],
  txs: readonly Transaction[],
  month: string,
  scope: BudgetScope,
): BudgetStatus | null {
  const b = budgetFor(budgets, month, scope);
  if (!b) return null;
  const used = spentCents(txs, month, scope);
  const remaining = b.amount_cents - used;
  return {
    scope,
    budget_cents: b.amount_cents,
    used_cents: used,
    remaining_cents: remaining,
    over_cents: Math.max(0, -remaining),
    used_permille: usedPermille(used, b.amount_cents),
    level: levelOf(used, b.amount_cents),
  };
}

/** 预算页分类列表排序（样稿）：按使用率降序，超支的排最前；同率按预算额降序 */
export function sortByUsage(list: readonly BudgetStatus[]): BudgetStatus[] {
  return [...list].sort(
    (a, b) => b.used_cents * a.budget_cents - a.used_cents * b.budget_cents || b.budget_cents - a.budget_cents,
  );
}

/** 分类预算合计超出总预算多少（分）；没超出或没设总预算返回 0（US-20、FR-5.2） */
export function categoryBudgetExcess(totalCents: number | null, categoryCents: readonly number[]): number {
  if (!totalCents) return 0;
  const sum = categoryCents.reduce((s, c) => s + c, 0);
  return Math.max(0, sum - totalCents);
}

export interface Crossing {
  /** 本次要提示的阈值（同时跨过 80 和 100 时只提示 100）；不提示为 null */
  show: Threshold | null;
  /** 需要写入 budget_alerts 的阈值（包括被 100 覆盖的 80，避免之后再提示 80） */
  record: Threshold[];
}

/**
 * 跨阈值判断（US-22、FR-5.4）：保存前已用 before、保存后已用 after。
 * “首次跨过”= before < 阈值 ≤ after，且本月该阈值尚未提示过（alerted）。
 */
export function crossings(
  beforeCents: number,
  afterCents: number,
  budgetCents: number,
  alerted: ReadonlySet<Threshold> = new Set(),
): Crossing {
  const record: Threshold[] = [];
  if (budgetCents > 0) {
    for (const t of THRESHOLDS) {
      const crossed = beforeCents * 100 < budgetCents * t && afterCents * 100 >= budgetCents * t;
      if (crossed && !alerted.has(t)) record.push(t);
    }
  }
  return { show: record.at(-1) ?? null, record };
}

/**
 * 日均可花（US-23、FR-5.5）：剩余 ÷ 本月剩余天数（含今天），向下取整到分（往少里算）。
 * 剩余 ≤ 0 返回 0；过去的月份返回 null（没有意义）。
 */
export function dailyAllowance(remainingCents: number, month: string, nowMs: number): number | null {
  const days = daysLeftInMonth(month, nowMs);
  if (days <= 0) return null;
  if (remainingCents <= 0) return 0;
  return Math.floor(remainingCents / days);
}

/** 时间进度，单位千分（样稿“时间过了 60%”：18 日 / 30 天 = 600） */
export function timePermille(month: string, nowMs: number): number {
  return Math.floor((daysElapsedInMonth(month, nowMs) * 1000) / daysInMonth(month));
}

/** 同一范围、effective_from 正好是 month 的未删除记录（同月多条取 updated_at 最新）。写预算时用它决定“改这条”还是“新建一条” */
export function budgetRecordAt(budgets: readonly Budget[], month: string, scope: BudgetScope): Budget | null {
  let best: Budget | null = null;
  for (const b of budgets) {
    if (b.deleted_at !== null || b.category_id !== scope || b.effective_from !== month) continue;
    if (!best || b.updated_at > best.updated_at) best = b;
  }
  return best;
}

/** “今天 18/30”：当月的今天是第几天、本月几天；不是当月返回 null（历史月不画时间刻度，§8.7） */
export function todayOfMonth(month: string, nowMs: number): { day: number; days: number } | null {
  if (month !== monthKey(nowMs)) return null;
  return { day: dayOfMonth(nowMs), days: daysInMonth(month) };
}

/** 预算页总预算块（design-system §8.1 / §8.7）需要的全部数字；那个月没有预算返回 null */
export interface TotalBudgetView extends BudgetStatus {
  /** 历史月只读 */
  readonly: boolean;
  /** 日均可花（分）；历史月为 null，超支为 0 */
  daily: number | null;
  /** 本月还剩几天（含今天）；历史月为 0 */
  days_left: number;
  /** 时间进度（千分）；历史月为 null（不画刻度） */
  time_permille: number | null;
  today: { day: number; days: number } | null;
}

export function totalBudgetView(
  budgets: readonly Budget[],
  txs: readonly Transaction[],
  month: string,
  nowMs: number,
): TotalBudgetView | null {
  const s = budgetStatus(budgets, txs, month, null);
  if (!s) return null;
  const today = todayOfMonth(month, nowMs);
  const readonly = today === null;
  return {
    ...s,
    readonly,
    daily: readonly ? null : dailyAllowance(s.remaining_cents, month, nowMs),
    days_left: daysLeftInMonth(month, nowMs),
    time_permille: readonly ? null : timePermille(month, nowMs),
    today,
  };
}

/** 进度条填充（千分，夹在 0–1000）：退款冲减让已用为负时按 0 画，超支画满格 */
export const barPermille = (s: Pick<BudgetStatus, 'used_permille'>) => Math.max(0, Math.min(1000, s.used_permille));

/** 百分比文字：842 → “84%”（向下取整，没超支不会显示 100%）；负数按 0% */
export const pctText = (permille: number) => `${Math.max(0, Math.floor(permille / 10))}%`;
