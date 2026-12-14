// 预算写入（US-19、FR-5.1、8678a0f-Q5）：只用现有 budgets 表，同月改、跨月新建，撤销复原。
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { JizhangDB, addTransaction, allBudgets, db, setBudget, useDatabase } from '../db';
import { buildBackup } from '../backup';
import { budgetFor, totalBudgetView } from '../core/budget';

const at = (s: string) => Date.parse(s + '+08:00');
let i = 0;
beforeEach(async () => {
  useDatabase(new JizhangDB(`bud${i++}`));
  await db.open();
});
const live = async () => (await allBudgets()).filter((b) => b.deleted_at === null);

describe('setBudget', () => {
  it('新建：从本月起生效，打戳并进 outbox；撤销 = 软删除', async () => {
    const undo = await setBudget('2026-11', null, 500_000);
    const [b] = await live();
    expect(b).toMatchObject({ category_id: null, amount_cents: 500_000, effective_from: '2026-11', deleted_at: null });
    expect(b!.device_id).toMatch(/^[0-9A-Z]{26}$/);
    expect(await db.outbox.where({ table: 'budgets' }).count()).toBe(1);
    await undo();
    expect(await live()).toEqual([]);
    expect(budgetFor(await allBudgets(), '2026-11', null)).toBeNull();
  });
  it('同月再设：改同一条（不新增）；撤销改回原额', async () => {
    await setBudget('2026-11', null, 500_000);
    const undo = await setBudget('2026-11', null, 600_000);
    expect((await allBudgets()).length).toBe(1);
    expect(budgetFor(await allBudgets(), '2026-11', null)?.amount_cents).toBe(600_000);
    await undo();
    expect(budgetFor(await allBudgets(), '2026-11', null)?.amount_cents).toBe(500_000);
  });
  it('下个月改：新建一条，上个月的快照不变', async () => {
    await setBudget('2026-11', null, 500_000);
    await setBudget('2026-12', null, 400_000);
    const all = await allBudgets();
    expect(all.length).toBe(2);
    expect(budgetFor(all, '2026-11', null)?.amount_cents).toBe(500_000);
    expect(budgetFor(all, '2026-12', null)?.amount_cents).toBe(400_000);
  });
  it('不设预算（0）：从当月起没有预算，历史月照旧；撤销恢复', async () => {
    await setBudget('2026-11', null, 500_000);
    const undo = await setBudget('2026-12', null, 0);
    expect(budgetFor(await allBudgets(), '2026-12', null)).toBeNull();
    expect(budgetFor(await allBudgets(), '2026-11', null)?.amount_cents).toBe(500_000);
    await undo();
    expect(budgetFor(await allBudgets(), '2026-12', null)?.amount_cents).toBe(500_000);
  });
  it('拒绝负数和小数分', async () => {
    await expect(setBudget('2026-11', null, -1)).rejects.toThrow();
    await expect(setBudget('2026-11', null, 1.5)).rejects.toThrow();
  });
  it('“不计入统计”的记录不占预算（和 spentCents 同一口径，端到端走一遍 IndexedDB）', async () => {
    await setBudget('2026-11', null, 100_000);
    await addTransaction({
      type: 'expense',
      amount_cents: 20_000,
      category_id: 'cat_exp_food',
      occurred_at: at('2026-11-05T12:00:00'),
    });
    const t = await addTransaction({
      type: 'expense',
      amount_cents: 50_000,
      category_id: 'cat_exp_food',
      occurred_at: at('2026-11-06T12:00:00'),
    });
    await db.transactions.update(t.id, { exclude_from_stats: 1 });
    const v = totalBudgetView(
      await allBudgets(),
      await db.transactions.toArray(),
      '2026-11',
      at('2026-11-18T12:00:00'),
    )!;
    expect(v.used_cents).toBe(20_000);
    expect(v.remaining_cents).toBe(80_000);
  });
  it('预算随备份导出（现有 budgets 字段，格式不变）', async () => {
    await setBudget('2026-11', null, 500_000);
    const backup = await buildBackup();
    expect(backup.budgets).toHaveLength(1);
    expect(Object.keys(backup.budgets[0]!).sort()).toEqual(
      [
        'amount_cents',
        'category_id',
        'created_at',
        'deleted_at',
        'device_id',
        'effective_from',
        'id',
        'updated_at',
      ].sort(),
    );
  });
});
