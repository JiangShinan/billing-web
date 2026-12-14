// 预算页 v1：总预算 + 日均可花（design-system §8.1 / §8.7；US-19、US-21、US-23、FR-5.1、FR-5.3、FR-5.5）
import { describe, expect, it } from 'vitest';
import { barPermille, budgetRecordAt, pctText, todayOfMonth, totalBudgetView } from '../budget';
import { at, budget, tx, yuan } from './fixtures';

const NOW = at('2026-11-18T12:00:00'); // 11 月 30 天，今天是第 18 天，还剩 13 天（含今天）

describe('totalBudgetView：本月', () => {
  const bs = [budget({ amount_cents: yuan(5000), effective_from: '2026-11' })];
  it('剩余、已用、日均可花（剩余 ÷ 剩余天数含今天，向下取整到分）、时间进度', () => {
    const txs = [tx({ amount_cents: yuan(3286.4), occurred_at: at('2026-11-10T09:00:00') })];
    const v = totalBudgetView(bs, txs, '2026-11', NOW)!;
    expect(v.budget_cents).toBe(yuan(5000));
    expect(v.used_cents).toBe(yuan(3286.4));
    expect(v.remaining_cents).toBe(yuan(1713.6));
    expect(v.days_left).toBe(13);
    expect(v.daily).toBe(Math.floor(yuan(1713.6) / 13)); // 13181 分 = ¥131.81
    expect(v.today).toEqual({ day: 18, days: 30 });
    expect(v.time_permille).toBe(600);
    expect(v.readonly).toBe(false);
    expect(v.level).toBe('ok');
  });
  it('“不计入统计”、收入、软删除、别的月份都不占预算；退款（负数）冲减', () => {
    const txs = [
      tx({ amount_cents: yuan(100), occurred_at: at('2026-11-02T09:00:00') }),
      tx({ amount_cents: yuan(900), exclude_from_stats: 1, occurred_at: at('2026-11-03T09:00:00') }),
      tx({ type: 'income', amount_cents: yuan(8000), occurred_at: at('2026-11-04T09:00:00') }),
      tx({ amount_cents: yuan(700), deleted_at: 1, occurred_at: at('2026-11-05T09:00:00') }),
      tx({ amount_cents: yuan(600), occurred_at: at('2026-10-31T23:59:59') }),
      tx({ amount_cents: yuan(-40), occurred_at: at('2026-11-06T09:00:00') }),
    ];
    const v = totalBudgetView(bs, txs, '2026-11', NOW)!;
    expect(v.used_cents).toBe(yuan(60));
    expect(v.remaining_cents).toBe(yuan(4940));
  });
  it('超支：日均可花为 0，超支额为正，进度条画满格', () => {
    const txs = [tx({ amount_cents: yuan(5120), occurred_at: at('2026-11-10T09:00:00') })];
    const v = totalBudgetView(bs, txs, '2026-11', NOW)!;
    expect(v.level).toBe('over');
    expect(v.over_cents).toBe(yuan(120));
    expect(v.daily).toBe(0);
    expect(barPermille(v)).toBe(1000);
    expect(pctText(v.used_permille)).toBe('102%');
  });
  it('80% 进入“注意”；99.9% 不显示成 100%', () => {
    const v = totalBudgetView(
      bs,
      [tx({ amount_cents: yuan(4000), occurred_at: at('2026-11-10T09:00:00') })],
      '2026-11',
      NOW,
    )!;
    expect(v.level).toBe('warn');
    const w = totalBudgetView(
      bs,
      [tx({ amount_cents: yuan(4999.99), occurred_at: at('2026-11-10T09:00:00') })],
      '2026-11',
      NOW,
    )!;
    expect(w.level).toBe('warn');
    expect(pctText(w.used_permille)).toBe('99%');
  });
  it('月末最后一天：还剩 1 天，日均可花 = 全部剩余；时间进度 100%', () => {
    const last = at('2026-11-30T23:59:00');
    const v = totalBudgetView(bs, [], '2026-11', last)!;
    expect(v.days_left).toBe(1);
    expect(v.daily).toBe(yuan(5000));
    expect(v.today).toEqual({ day: 30, days: 30 });
    expect(v.time_permille).toBe(1000);
  });
  it('月初第一天：还剩整月天数', () => {
    const v = totalBudgetView(bs, [], '2026-11', at('2026-11-01T00:00:00'))!;
    expect(v.days_left).toBe(30);
    expect(v.daily).toBe(Math.floor(yuan(5000) / 30));
  });
  it('退款让已用为负：进度条按 0 画，百分比显示 0%', () => {
    const v = totalBudgetView(
      bs,
      [tx({ amount_cents: yuan(-50), occurred_at: at('2026-11-02T09:00:00') })],
      '2026-11',
      NOW,
    )!;
    expect(barPermille(v)).toBe(0);
    expect(pctText(v.used_permille)).toBe('0%');
    expect(v.remaining_cents).toBe(yuan(5050));
  });
  it('没设预算 → null', () => {
    expect(totalBudgetView([], [], '2026-11', NOW)).toBeNull();
  });
});

describe('跨月：预算从设的那个月起一直生效；历史月只读，保留当时的值', () => {
  const bs = [
    budget({ amount_cents: yuan(3000), effective_from: '2026-10' }),
    budget({ amount_cents: yuan(5000), effective_from: '2026-11' }),
  ];
  it('12 月沿用 11 月起的 ¥5,000（跨月后不用重设）', () => {
    const dec = at('2026-12-03T10:00:00');
    const v = totalBudgetView(bs, [], '2026-12', dec)!;
    expect(v.budget_cents).toBe(yuan(5000));
    expect(v.days_left).toBe(29);
    expect(v.today).toEqual({ day: 3, days: 31 });
  });
  it('历史月：readonly，没有日均可花和时间刻度，用那个月当时的预算', () => {
    const txs = [tx({ amount_cents: yuan(3120), occurred_at: at('2026-10-31T23:59:59') })];
    const v = totalBudgetView(bs, txs, '2026-10', NOW)!;
    expect(v.readonly).toBe(true);
    expect(v.budget_cents).toBe(yuan(3000));
    expect(v.daily).toBeNull();
    expect(v.time_permille).toBeNull();
    expect(v.today).toBeNull();
    expect(v.days_left).toBe(0);
    expect(v.over_cents).toBe(yuan(120));
  });
  it('11 月 1 日 00:00 的记录算 11 月，10 月 31 日 23:59:59 的算 10 月（Asia/Shanghai 边界）', () => {
    const txs = [
      tx({ amount_cents: yuan(10), occurred_at: at('2026-10-31T23:59:59') }),
      tx({ amount_cents: yuan(20), occurred_at: at('2026-11-01T00:00:00') }),
    ];
    expect(totalBudgetView(bs, txs, '2026-10', NOW)!.used_cents).toBe(yuan(10));
    expect(totalBudgetView(bs, txs, '2026-11', NOW)!.used_cents).toBe(yuan(20));
  });
  it('从 12 月起“不设预算”（amount 0）：12 月为空，11 月照旧', () => {
    const cleared = [...bs, budget({ amount_cents: 0, effective_from: '2026-12' })];
    const dec = at('2026-12-03T10:00:00');
    expect(totalBudgetView(cleared, [], '2026-12', dec)).toBeNull();
    expect(totalBudgetView(cleared, [], '2026-11', dec)!.budget_cents).toBe(yuan(5000));
  });
  it('2 月（28 天）月末', () => {
    const b = [budget({ amount_cents: yuan(2800), effective_from: '2027-02' })];
    const v = totalBudgetView(b, [], '2027-02', at('2027-02-28T08:00:00'))!;
    expect(v.today).toEqual({ day: 28, days: 28 });
    expect(v.daily).toBe(yuan(2800));
  });
});

describe('budgetRecordAt / todayOfMonth', () => {
  it('只找 effective_from 正好等于该月、未删除、同范围的；多条取 updated_at 最新', () => {
    const a = budget({ effective_from: '2026-11', updated_at: 1 });
    const b = budget({ effective_from: '2026-11', updated_at: 5 });
    const del = budget({ effective_from: '2026-11', updated_at: 9, deleted_at: 9 });
    const cat = budget({ effective_from: '2026-11', category_id: 'cat_exp_food', updated_at: 9 });
    const old = budget({ effective_from: '2026-10', updated_at: 9 });
    expect(budgetRecordAt([a, b, del, cat, old], '2026-11', null)).toBe(b);
    expect(budgetRecordAt([old], '2026-11', null)).toBeNull();
    expect(budgetRecordAt([a, cat], '2026-11', 'cat_exp_food')).toBe(cat);
  });
  it('todayOfMonth 只对当月返回', () => {
    expect(todayOfMonth('2026-11', NOW)).toEqual({ day: 18, days: 30 });
    expect(todayOfMonth('2026-10', NOW)).toBeNull();
  });
});
