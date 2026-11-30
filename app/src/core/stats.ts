/**
 * 月度统计（PRD 7.4、US-24~27）。纯函数，不依赖 DOM / IndexedDB，将来迁到 packages/core。
 *
 * 口径：排除软删除与“不计入统计”；退款冲减（负数金额）计入原分类（FR-4.3）；
 * 金额整数分；月份 / 日期按 Asia/Shanghai（time.ts 固定 UTC+8）。
 */
import type { Transaction, TxType } from './types';
import { addMonths, dayKey, daysElapsedInMonth, daysInMonth, monthRange } from './time';

const counts = (t: Transaction, type: TxType) => t.deleted_at === null && t.exclude_from_stats === 0 && t.type === type;

export interface CategoryTotal {
  category_id: string;
  cents: number;
  count: number;
}

/** 按分类汇总，金额降序（同额按分类 id 升序，保证稳定）。可选 [from, to) 时间窗 */
export function categoryTotals(
  txs: readonly Transaction[],
  type: TxType = 'expense',
  range?: readonly [number, number],
): CategoryTotal[] {
  const map = new Map<string, CategoryTotal>();
  for (const t of txs) {
    if (!counts(t, type)) continue;
    if (range && (t.occurred_at < range[0] || t.occurred_at >= range[1])) continue;
    let c = map.get(t.category_id);
    if (!c) map.set(t.category_id, (c = { category_id: t.category_id, cents: 0, count: 0 }));
    c.cents += t.amount_cents;
    c.count++;
  }
  return [...map.values()].sort((a, b) => b.cents - a.cents || (a.category_id < b.category_id ? -1 : 1));
}

/**
 * 最大余数法（Hamilton）：把非负数值按比例分成整数份，总和正好等于 scale。
 * scale = 100 → 整数百分比；scale = 1000 → 一位小数（千分）。
 * 余数相同时，原值大的优先，再按下标先后，结果确定。全为 0 时返回全 0。
 */
export function largestRemainder(values: readonly number[], scale = 100): number[] {
  if (values.some((v) => v < 0 || !Number.isFinite(v))) throw new RangeError('largestRemainder 只接受非负有限数');
  const total = values.reduce((s, v) => s + v, 0);
  if (total === 0) return values.map(() => 0);
  // 整数分 × scale 不会超出安全整数（9,999,999.99 元 × 1 万条 × 1000 仍 < 2^53），用整数除法求商和余数
  const parts = values.map((v, i) => {
    const num = v * scale;
    return { i, v, q: Math.floor(num / total), r: num % total };
  });
  let left = scale - parts.reduce((s, p) => s + p.q, 0);
  const order = [...parts].sort((a, b) => b.r - a.r || b.v - a.v || a.i - b.i);
  for (const p of order) {
    if (left <= 0) break;
    p.q++;
    left--;
  }
  return parts.map((p) => p.q);
}

export interface Slice {
  /** 分类 id；合并后的“其他”为 OTHER */
  key: string;
  cents: number;
  /** 占比，单位 1/scale（默认百分比整数），各段之和正好等于 scale */
  share: number;
  /** 被合并进“其他”的分类 id */
  merged?: string[];
}
export const OTHER = '__other__';

export interface DonutOptions {
  /** 最多单独显示几个分类，其余合并为“其他”（方案 Q10 前端建议：6，待设计确认） */
  maxSlices?: number;
  /** 占比低于该千分值的分类也并入“其他”（默认 0：不按占比合并） */
  minPermille?: number;
  /** 占比精度：100 = 整数百分比（默认），1000 = 一位小数 */
  scale?: number;
}

/**
 * 环形图分段（US-24）：只取净额 > 0 的分类（退款冲减后为 0 或负的分类不画，但仍在排行里）。
 * 如果只多出一个分类，就不合并（“其他”里只有一项没有意义）。
 */
export function donutSlices(totals: readonly CategoryTotal[], opts: DonutOptions = {}): Slice[] {
  const { maxSlices = 6, minPermille = 0, scale = 100 } = opts;
  const pos = totals.filter((t) => t.cents > 0).sort((a, b) => b.cents - a.cents);
  const sum = pos.reduce((s, t) => s + t.cents, 0);
  let keep = pos.filter((t, i) => i < maxSlices && t.cents * 1000 >= minPermille * sum);
  let rest = pos.filter((t) => !keep.includes(t));
  if (rest.length === 1 && minPermille === 0) {
    keep = pos;
    rest = [];
  }
  const slices: Omit<Slice, 'share'>[] = keep.map((t) => ({ key: t.category_id, cents: t.cents }));
  if (rest.length > 0)
    slices.push({
      key: OTHER,
      cents: rest.reduce((s, t) => s + t.cents, 0),
      merged: rest.map((t) => t.category_id),
    });
  const shares = largestRemainder(
    slices.map((s) => s.cents),
    scale,
  );
  return slices.map((s, i) => ({ ...s, share: shares[i]! }));
}

/** 按日序列（US-26）：长度 = 当月天数，下标 0 = 1 日；只算 type 类型 */
export function dailySeries(txs: readonly Transaction[], month: string, type: TxType = 'expense'): number[] {
  const out = new Array<number>(daysInMonth(month)).fill(0);
  const [s, e] = monthRange(month);
  for (const t of txs) {
    if (!counts(t, type) || t.occurred_at < s || t.occurred_at >= e) continue;
    const d = Number(dayKey(t.occurred_at).slice(8, 10));
    out[d - 1]! += t.amount_cents;
  }
  return out;
}

/** 日均（样稿“虚线为日均”）：当月按已过天数（含今天），过去的月份按整月；向下取整到分。未来月份返回 0 */
export function dailyAverage(series: readonly number[], month: string, nowMs: number): number {
  const days = daysElapsedInMonth(month, nowMs);
  if (days <= 0) return 0;
  const sum = series.slice(0, days).reduce((s, v) => s + v, 0);
  return Math.floor(sum / days);
}

/**
 * 对比口径（方案 Q3，待 PM 确认）：
 * - 'full'：本月整月 vs 上月整月（US-27 原文）
 * - 'same-period'：截至“现在”的本月 vs 上月同一时间点之前（样稿“比上月同期”）。上月较短时截到上月末。
 * - 'auto'（默认，前端建议）：比较的月份就是 now 所在月份时用 same-period，历史月份用 full。
 */
export type CompareBasis = 'full' | 'same-period' | 'auto';

export interface Delta {
  cur: number;
  prev: number;
  diff: number;
  /** 变化率，单位千分（250 = +25.0%），四舍五入（远离 0）；上月为 0 时为 null（无法计算） */
  permille: number | null;
}
export interface MonthComparison extends Delta {
  basis: 'full' | 'same-period';
  /** 上月参与比较的时间窗 [from, to) */
  prevRange: [number, number];
  categories: (Delta & { category_id: string })[];
}

const roundAway = (x: number) => Math.sign(x) * Math.round(Math.abs(x));
export function delta(cur: number, prev: number): Delta {
  const diff = cur - prev;
  return { cur, prev, diff, permille: prev === 0 ? null : roundAway((diff * 1000) / Math.abs(prev)) };
}

export function compareMonths(
  txs: readonly Transaction[],
  month: string,
  nowMs: number,
  basis: CompareBasis = 'auto',
  type: TxType = 'expense',
): MonthComparison {
  const prev = addMonths(month, -1);
  const [cs, ce] = monthRange(month);
  const [ps, pe] = monthRange(prev);
  const resolved: 'full' | 'same-period' =
    basis === 'auto' ? (nowMs >= cs && nowMs < ce ? 'same-period' : 'full') : basis;
  let curRange: [number, number] = [cs, ce];
  let prevRange: [number, number] = [ps, pe];
  if (resolved === 'same-period') {
    const elapsed = Math.min(Math.max(nowMs - cs, 0), ce - cs);
    curRange = [cs, cs + elapsed];
    prevRange = [ps, Math.min(ps + elapsed, pe)];
  }
  const cur = categoryTotals(txs, type, curRange);
  const old = categoryTotals(txs, type, prevRange);
  const sum = (l: CategoryTotal[]) => l.reduce((s, c) => s + c.cents, 0);
  const ids = [...new Set([...cur.map((c) => c.category_id), ...old.map((c) => c.category_id)])];
  const get = (l: CategoryTotal[], id: string) => l.find((c) => c.category_id === id)?.cents ?? 0;
  const categories = ids
    .map((id) => ({ category_id: id, ...delta(get(cur, id), get(old, id)) }))
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || (a.category_id < b.category_id ? -1 : 1));
  return { basis: resolved, prevRange, ...delta(sum(cur), sum(old)), categories };
}

/**
 * 千分值 → "84%"、"65.7%"、"+25%"。decimals：0 或 1；sign：正数是否带 + 号；负号用真减号 U+2212。
 * decimals = 0 时 rounding 决定取整方式：预算已用用 'floor'（99.5% 不显示成 100%），对比上月用 'round'。
 */
export function formatPermille(
  permille: number,
  {
    decimals = 0,
    sign = false,
    rounding = 'round',
  }: { decimals?: 0 | 1; sign?: boolean; rounding?: 'round' | 'floor' } = {},
): string {
  const abs = Math.abs(permille);
  const body =
    decimals === 1
      ? (abs / 10).toFixed(1).replace(/\.0$/, '')
      : String(rounding === 'floor' ? Math.floor(abs / 10) : Math.round(abs / 10));
  const s = permille < 0 ? '\u2212' : sign && permille > 0 ? '+' : '';
  return `${s}${body}%`;
}
