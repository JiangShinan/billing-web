import { describe, expect, it } from 'vitest';
import { excludeToast, excludedIn, excludedLine, excludedTitle, isExcluded } from '../exclude';
import { categoryTotals, compareMonths, dailySeries } from '../stats';
import { groupByDay, monthTotals } from '../summary';
import { spentCents } from '../budget';
import { toCsv } from '../csv';
import { defaultCategories } from '../categories';
import { monthRange } from '../time';
import { at, tx, yuan } from './fixtures';

const NOV = monthRange('2026-11');
const rows = [
  tx({ id: 'a', amount_cents: yuan(100), occurred_at: at('2026-11-10T10:00:00') }),
  tx({ id: 'b', amount_cents: yuan(268), occurred_at: at('2026-11-12T12:20:00'), exclude_from_stats: 1 }),
  tx({
    id: 'c',
    type: 'income',
    category_id: 'cat_inc_salary',
    amount_cents: yuan(520),
    occurred_at: at('2026-11-12T18:00:00'),
    exclude_from_stats: 1,
  }),
  tx({
    id: 'd',
    amount_cents: yuan(999),
    occurred_at: at('2026-11-13T09:00:00'),
    exclude_from_stats: 1,
    deleted_at: 5,
  }),
  tx({ id: 'e', amount_cents: yuan(1280), occurred_at: at('2026-10-12T09:00:00'), exclude_from_stats: 1 }),
  tx({ id: 'f', amount_cents: yuan(50), occurred_at: at('2026-11-12T12:20:00'), exclude_from_stats: 1 }),
];

describe('excludedIn：统计页「另有 N 笔不计入统计」的列表', () => {
  const l = excludedIn(rows, NOV);
  it('只含本月、未删除、标了不计入的记录（收支都列）', () => {
    expect(new Set(l.items.map((t) => t.id))).toEqual(new Set(['b', 'c', 'f']));
  });
  it('按发生时间倒序；同一时间按创建时间倒序，结果确定', () => {
    expect(l.items[0]!.id).toBe('c'); // 18:00
    const same = excludedIn(
      [
        tx({ id: 'x', occurred_at: at('2026-11-02T08:00:00'), created_at: 1, exclude_from_stats: 1 }),
        tx({ id: 'y', occurred_at: at('2026-11-02T08:00:00'), created_at: 2, exclude_from_stats: 1 }),
      ],
      NOV,
    );
    expect(same.items.map((t) => t.id)).toEqual(['y', 'x']);
  });
  it('收支分开合计；删除的、别的月的不进来', () => {
    expect(l.expense).toBe(yuan(268 + 50));
    expect(l.income).toBe(yuan(520));
    expect(l.items.some((t) => t.id === 'd' || t.id === 'e')).toBe(false);
  });
  it('[from, to) 半开：11-01 00:00 属于 11 月，12-01 00:00 不属于', () => {
    const edge = [
      tx({ id: 'p', occurred_at: NOV[0], exclude_from_stats: 1 }),
      tx({ id: 'q', occurred_at: NOV[1], exclude_from_stats: 1 }),
    ];
    expect(excludedIn(edge, NOV).items.map((t) => t.id)).toEqual(['p']);
  });
  it('没有不计入的：空列表、合计 0', () => {
    expect(excludedIn([rows[0]!], NOV)).toEqual({ items: [], expense: 0, income: 0 });
  });
  it('文案（无类型参数的兜底仍可用；统计页走带类型的文案）', () => {
    expect(excludeToast(true)).toBe('已设为不计入统计');
    expect(excludeToast(false)).toBe('已改回计入统计');
    expect(isExcluded(rows[1]!)).toBe(true);
    expect(isExcluded(rows[0]!)).toBe(false);
  });
});

describe('按类型计数 / 筛选列表（统计页跟着「支出 / 收入」切换）', () => {
  it('传入 type 只算当前类型：支出 2 笔（含同一天的两笔）、收入 1 笔', () => {
    const exp = excludedIn(rows, NOV, 'expense');
    const inc = excludedIn(rows, NOV, 'income');
    expect(exp.items.map((t) => t.id)).toEqual(['b', 'f']); // 12 日 12:20，created_at 默认都是 0，保持输入相对顺序？排序是 occurred then created
    expect(exp.expense).toBe(yuan(268 + 50));
    expect(exp.income).toBe(0);
    expect(inc.items.map((t) => t.id)).toEqual(['c']);
    expect(inc.income).toBe(yuan(520));
    expect(inc.expense).toBe(0);
  });
  it('传入 type 后：已删除的、别的月的、另一种类型的都不进来', () => {
    const exp = excludedIn(rows, NOV, 'expense');
    expect(exp.items.some((t) => t.id === 'c' || t.id === 'd' || t.id === 'e' || t.id === 'a')).toBe(false);
  });
  it('N 为 0：当前类型没有不计入记录时，列表为空（调用方据此隐藏入口）', () => {
    const onlyInc = [rows[2]!]; // c，收入
    expect(excludedIn(onlyInc, NOV, 'expense')).toEqual({ items: [], expense: 0, income: 0 });
    expect(excludedIn(onlyInc, NOV, 'income').items).toHaveLength(1);
    expect(excludedIn([rows[0]!], NOV, 'expense').items).toHaveLength(0);
    expect(excludedIn([rows[0]!], NOV, 'income').items).toHaveLength(0);
  });
  it('入口文案和列表标题跟着类型走', () => {
    expect(excludedLine(2, 'expense')).toBe('另有 2 笔支出不计入统计');
    expect(excludedLine(1, 'income')).toBe('另有 1 笔收入不计入统计');
    expect(excludedTitle('expense')).toBe('不计入的支出');
    expect(excludedTitle('income')).toBe('不计入的收入');
  });
  it('不传 type 时仍收支都算（给合计口径用）', () => {
    expect(new Set(excludedIn(rows, NOV).items.map((t) => t.id))).toEqual(new Set(['b', 'c', 'f']));
  });
});

describe('统计口径：不计入的记录哪里都不算（US-14）', () => {
  const nov = rows.filter((t) => t.occurred_at >= NOV[0] && t.occurred_at < NOV[1]);
  it('本月支出 / 收入 / 结余 / 笔数', () => {
    expect(monthTotals(nov)).toEqual({ expense: yuan(100), income: 0, balance: -yuan(100), count: 1 });
  });
  it('明细按日分组：行仍在，组合计不含它', () => {
    const g = groupByDay(nov).find((x) => x.day === '2026-11-12')!;
    expect(g.items.map((t) => t.id).sort()).toEqual(['b', 'c', 'f']);
    expect(g.expense).toBe(0);
    expect(g.income).toBe(0);
  });
  it('分类汇总 / 环图', () => {
    expect(categoryTotals(nov, 'expense')).toEqual([{ category_id: 'cat_exp_food', cents: yuan(100), count: 1 }]);
    expect(categoryTotals(nov, 'income')).toEqual([]);
  });
  it('日柱', () => {
    const s = dailySeries(nov, '2026-11', 'expense');
    expect(s[9]).toBe(yuan(100));
    expect(s[11]).toBe(0);
    expect(s.reduce((a, b) => a + b, 0)).toBe(yuan(100));
  });
  it('对比上月：上月的不计入也不算', () => {
    const c = compareMonths(rows, '2026-11', at('2026-11-30T12:00:00'), 'full', 'expense');
    expect(c.prev).toBe(0);
    expect(c.cur).toBe(yuan(100));
  });
  it('预算已用（将来的预算页）', () => {
    expect(spentCents(rows, '2026-11', null)).toBe(yuan(100));
    expect(spentCents(rows, '2026-10', null)).toBe(0);
  });
  it('把标记切回 0 就重新计入', () => {
    const back = nov.map((t) => (t.id === 'b' ? { ...t, exclude_from_stats: 0 as const } : t));
    expect(monthTotals(back).expense).toBe(yuan(368));
    expect(excludedIn(back, NOV).items.map((t) => t.id)).not.toContain('b');
  });
});

describe('CSV：不计入统计列', () => {
  it('列早就在（第 8 列，导出表头不变）：标了写「是」，没标留空；已删除的不导出', () => {
    const lines = toCsv(rows, defaultCategories(0, 'dev')).trim().split('\r\n');
    expect(lines[0]).toBe('日期,时间,类型,分类,金额,备注,渠道,不计入统计,id');
    const col = (id: string) => lines.find((l) => l.endsWith(',' + id))!.split(',')[7];
    expect([col('a'), col('b'), col('c'), col('e')]).toEqual(['', '是', '是', '是']);
    expect(lines.some((l) => l.endsWith(',d'))).toBe(false);
  });
});
