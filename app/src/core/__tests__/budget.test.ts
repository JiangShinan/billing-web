import { describe, expect, it } from 'vitest';
import {
  budgetFor,
  budgetStatus,
  categoryBudgetExcess,
  categoryBudgetsFor,
  crossings,
  dailyAllowance,
  levelOf,
  sortByUsage,
  spentCents,
  timePermille,
  usedPermille,
  type Threshold,
} from '../budget';
import { formatMoney } from '../money';
import { formatPermille } from '../stats';
import { at, budget, tx, yuan } from './fixtures';

describe('budgetFor：某月预算 = effective_from ≤ 该月的最新一条（FR-5.1）', () => {
  it('US-19：11 月起设 ¥5,000 → 11、12 月有预算，10 月“未设预算”', () => {
    const bs = [budget({ amount_cents: yuan(5000), effective_from: '2026-11' })];
    expect(budgetFor(bs, '2026-11', null)?.amount_cents).toBe(yuan(5000));
    expect(budgetFor(bs, '2027-01', null)?.amount_cents).toBe(yuan(5000));
    expect(budgetFor(bs, '2026-10', null)).toBeNull();
  });
  it('修改只影响当月及以后，历史月份保留当时的值', () => {
    const bs = [
      budget({ amount_cents: yuan(5000), effective_from: '2026-09' }),
      budget({ amount_cents: yuan(6000), effective_from: '2026-11' }),
    ];
    expect(budgetFor(bs, '2026-10', null)?.amount_cents).toBe(yuan(5000));
    expect(budgetFor(bs, '2026-11', null)?.amount_cents).toBe(yuan(6000));
  });
  it('同月多条取 updated_at 最新；软删除的不算', () => {
    const bs = [
      budget({ amount_cents: 1, updated_at: 1 }),
      budget({ amount_cents: 2, updated_at: 3 }),
      budget({ amount_cents: 9, updated_at: 5, deleted_at: 5 }),
    ];
    expect(budgetFor(bs, '2026-11', null)?.amount_cents).toBe(2);
  });
  it('amount_cents = 0 表示从该月起未设预算', () => {
    const bs = [budget({ effective_from: '2026-10' }), budget({ amount_cents: 0, effective_from: '2026-12' })];
    expect(budgetFor(bs, '2026-11', null)).not.toBeNull();
    expect(budgetFor(bs, '2026-12', null)).toBeNull();
  });
  it('总预算与分类预算互不影响；categoryBudgetsFor 只返回生效的分类预算', () => {
    const bs = [
      budget({ amount_cents: yuan(5000) }),
      budget({ category_id: 'cat_exp_food', amount_cents: yuan(1500) }),
      budget({ category_id: 'cat_exp_fun', amount_cents: yuan(250), effective_from: '2026-12' }),
    ];
    expect(budgetFor(bs, '2026-11', 'cat_exp_food')?.amount_cents).toBe(yuan(1500));
    expect(categoryBudgetsFor(bs, '2026-11').map((b) => b.category_id)).toEqual(['cat_exp_food']);
  });
});

describe('spentCents：已用口径（FR-5.3）', () => {
  const txs = [
    tx({ amount_cents: yuan(1000) }),
    tx({ amount_cents: yuan(200), exclude_from_stats: 1 }), // US-14 不计入
    tx({ amount_cents: yuan(300), deleted_at: 1 }), // 已删除
    tx({ amount_cents: yuan(-50) }), // 退款冲减
    tx({ amount_cents: yuan(80), category_id: 'cat_exp_transport' }),
    tx({ type: 'income', amount_cents: yuan(9999), category_id: 'cat_inc_salary' }),
    tx({ amount_cents: yuan(7), occurred_at: at('2026-10-31T23:59:59') }), // 上个月
    tx({ amount_cents: yuan(7), occurred_at: at('2026-12-01T00:00:00') }), // 下个月
  ];
  it('总预算：本月支出 − 退款，排除不计入、已删除、收入、其他月份', () => {
    expect(spentCents(txs, '2026-11', null)).toBe(yuan(1000 - 50 + 80));
  });
  it('分类预算只算该分类', () => {
    expect(spentCents(txs, '2026-11', 'cat_exp_food')).toBe(yuan(950));
  });
  it('US-14：新记一笔“不计入”¥200 后，本月已用仍为 ¥1,000', () => {
    const base = [tx({ amount_cents: yuan(1000) })];
    expect(spentCents([...base, tx({ amount_cents: yuan(200), exclude_from_stats: 1 })], '2026-11', null)).toBe(
      yuan(1000),
    );
  });
  it('按上海时间划月：11-01 00:00（UTC 10-31 16:00）属于 11 月', () => {
    const t = tx({ occurred_at: Date.UTC(2026, 9, 31, 16, 0, 0) });
    expect(spentCents([t], '2026-11', null)).toBe(100);
    expect(spentCents([t], '2026-10', null)).toBe(0);
  });
});

describe('levelOf：三档（参数化，US-21）', () => {
  const B = yuan(5000);
  it.each([
    [0, 'ok'],
    [yuan(3999.99), 'ok'], // 79.9998%
    [yuan(4000), 'warn'], // 80%
    [yuan(4200), 'warn'], // 84%
    [yuan(4999.99), 'warn'], // 99.9998%
    [yuan(5000), 'over'], // 100%
    [yuan(5000.01), 'over'],
    [yuan(-50), 'ok'],
  ] as const)('已用 %i 分 → %s', (used, level) => {
    expect(levelOf(used, B)).toBe(level);
  });
  it('预算为 0 时不判档', () => expect(levelOf(100, 0)).toBe('ok'));
});

describe('budgetStatus：剩余 / 超支 / 比例', () => {
  it('US-21：总预算 ¥5,000，已用 ¥4,200（含 −¥50 退款）→ 84%，剩余 ¥800，警示色', () => {
    const s = budgetStatus(
      [budget({ amount_cents: yuan(5000) })],
      [tx({ amount_cents: yuan(4250) }), tx({ amount_cents: yuan(-50) })],
      '2026-11',
      null,
    )!;
    expect(s).toMatchObject({ used_cents: yuan(4200), remaining_cents: yuan(800), over_cents: 0, level: 'warn' });
    expect(s.used_permille).toBe(840);
    expect(formatPermille(s.used_permille, { rounding: 'floor' })).toBe('84%');
    expect(formatMoney(s.remaining_cents)).toBe('¥800.00');
  });
  it('超支：剩余为负，over_cents 为正', () => {
    const s = budgetStatus(
      [budget({ category_id: 'cat_exp_fun', amount_cents: yuan(250) })],
      [tx({ category_id: 'cat_exp_fun', amount_cents: yuan(286) })],
      '2026-11',
      'cat_exp_fun',
    )!;
    expect(s).toMatchObject({ remaining_cents: yuan(-36), over_cents: yuan(36), level: 'over' });
  });
  it('未设预算返回 null', () => expect(budgetStatus([], [], '2026-11', null)).toBeNull());
  it('usedPermille 默认向下取整：99.96% → 999（显示 99.9%，不显示 100%）', () => {
    expect(usedPermille(9996, 10000)).toBe(999);
    expect(formatPermille(999, { rounding: 'floor' })).toBe('99%');
    expect(formatPermille(657, { decimals: 1 })).toBe('65.7%');
    expect(usedPermille(9996, 10000, 'round')).toBe(1000);
  });
  it('sortByUsage：使用率降序，超支的排最前', () => {
    const mk = (scope: string, b: number, u: number) =>
      budgetStatus(
        [budget({ category_id: scope, amount_cents: b })],
        [tx({ category_id: scope, amount_cents: u })],
        '2026-11',
        scope,
      )!;
    const list = [mk('food', 150000, 118300), mk('fun', 25000, 28600), mk('home', 60000, 56000)];
    expect(sortByUsage(list).map((s) => s.scope)).toEqual(['fun', 'home', 'food']);
  });
});

describe('categoryBudgetExcess（US-20、FR-5.2）', () => {
  it('总预算 ¥5,000，居住 ¥4,000 + 餐饮 ¥1,500 → 超出 ¥500', () => {
    expect(categoryBudgetExcess(yuan(5000), [yuan(4000), yuan(1500)])).toBe(yuan(500));
  });
  it('未超出或未设总预算为 0', () => {
    expect(categoryBudgetExcess(yuan(5000), [yuan(5000)])).toBe(0);
    expect(categoryBudgetExcess(null, [yuan(1)])).toBe(0);
  });
});

describe('crossings：首次跨过 80% / 100%（US-22、FR-5.4）', () => {
  const B = yuan(1500);
  it('US-22：已用 ¥1,480 + ¥30 → 首次跨 100%，超支 ¥10', () => {
    const c = crossings(yuan(1480), yuan(1510), B);
    expect(c).toEqual({ show: 100, record: [100] });
    expect(formatMoney(yuan(1510) - B)).toBe('¥10.00');
  });
  it('本月已提示过 100%，再记不重复提示', () => {
    expect(crossings(yuan(1510), yuan(1540), B, new Set<Threshold>([100]))).toEqual({ show: null, record: [] });
    expect(crossings(yuan(1480), yuan(1520), B, new Set<Threshold>([80, 100]))).toEqual({ show: null, record: [] });
  });
  it('一笔同时跨 80 和 100：只提示 100，但两个都记下', () => {
    expect(crossings(yuan(1000), yuan(1600), B)).toEqual({ show: 100, record: [80, 100] });
  });
  it('跨 80%（恰好 80% 也算跨过）', () => {
    expect(crossings(yuan(1199.99), yuan(1200), B)).toEqual({ show: 80, record: [80] });
  });
  it('已在 80% 以上但没到 100%：不提示', () => {
    expect(crossings(yuan(1300), yuan(1400), B)).toEqual({ show: null, record: [] });
  });
  it('金额减少（删除 / 改小）不会触发', () => {
    expect(crossings(yuan(1600), yuan(1000), B)).toEqual({ show: null, record: [] });
  });
  it('没设预算不触发', () => expect(crossings(0, 999999, 0).show).toBeNull());
});

describe('dailyAllowance 与时间进度（US-23、FR-5.5）', () => {
  it('US-23：11 月 21 日，剩余 ¥1,000，含今天还剩 10 天 → ¥100.00', () => {
    expect(dailyAllowance(yuan(1000), '2026-11', at('2026-11-21T09:00:00'))).toBe(yuan(100));
  });
  it('向下取整到分：¥1,000 / 3 天 = ¥333.33', () => {
    expect(dailyAllowance(yuan(1000), '2026-11', at('2026-11-28T09:00:00'))).toBe(33333);
  });
  it('月末最后一天：剩余全部可花', () => {
    expect(dailyAllowance(yuan(12.34), '2026-11', at('2026-11-30T23:59:00'))).toBe(1234);
  });
  it('已超支 → 0；过去的月份 → null；未来月份按整月', () => {
    expect(dailyAllowance(yuan(-5), '2026-11', at('2026-11-21T09:00:00'))).toBe(0);
    expect(dailyAllowance(yuan(1000), '2026-10', at('2026-11-21T09:00:00'))).toBeNull();
    expect(dailyAllowance(yuan(3100), '2026-12', at('2026-11-21T09:00:00'))).toBe(yuan(100));
  });
  it('样稿：18 日 / 30 天 → 时间过了 60%', () => {
    expect(timePermille('2026-11', at('2026-11-18T08:00:00'))).toBe(600);
    expect(timePermille('2026-10', at('2026-11-18T08:00:00'))).toBe(1000);
  });
});
