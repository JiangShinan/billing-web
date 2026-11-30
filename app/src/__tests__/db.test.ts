import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { JizhangDB, addTransaction, db, monthTransactions, setDeleted, useDatabase } from '../db';
import { buildBackup, buildCsv, restoreBackup } from '../backup';
import { monthTotals } from '../core/summary';

const at = (s: string) => Date.parse(s + '+08:00');
let i = 0;
beforeEach(async () => {
  useDatabase(new JizhangDB(`t${i++}`));
  await db.open();
});

describe('db', () => {
  it('首次打开写入 18 个默认分类与 device_id', async () => {
    expect(await db.categories.count()).toBe(18);
    expect((await db.settings.get('device_id'))?.value).toMatch(/^[0-9A-Z]{26}$/);
  });
  it('保存后可按月查询，金额为整数分，记住上次渠道', async () => {
    const t = await addTransaction({
      type: 'expense',
      amount_cents: 3500,
      category_id: 'cat_exp_food',
      occurred_at: at('2026-11-30T12:00:00'),
      channel: 'wechat',
    });
    expect(t.id).toHaveLength(26);
    expect((await monthTransactions('2026-11')).map((x) => x.id)).toEqual([t.id]);
    expect(await monthTransactions('2026-12')).toEqual([]);
    expect((await db.settings.get('last_channel'))?.value).toBe('wechat');
  });
  it('拒绝非法金额', async () => {
    await expect(
      addTransaction({ type: 'expense', amount_cents: 0, category_id: 'x', occurred_at: 0 }),
    ).rejects.toThrow();
    await expect(
      addTransaction({ type: 'expense', amount_cents: 1.5, category_id: 'x', occurred_at: 0 }),
    ).rejects.toThrow();
  });
  it('软删除与撤销', async () => {
    const t = await addTransaction({
      type: 'expense',
      amount_cents: 100,
      category_id: 'cat_exp_food',
      occurred_at: at('2026-11-30T12:00:00'),
    });
    await setDeleted(t.id, true);
    expect(monthTotals(await monthTransactions('2026-11')).expense).toBe(0);
    await setDeleted(t.id, false);
    expect(monthTotals(await monthTransactions('2026-11')).expense).toBe(100);
  });
});

describe('backup', () => {
  it('导出 → 导入到另一个库：完整恢复；再导入一次全部跳过', async () => {
    await addTransaction({
      type: 'expense',
      amount_cents: 3500,
      category_id: 'cat_exp_food',
      occurred_at: at('2026-11-30T12:00:00'),
      note: '牛肉面, "加蛋"',
    });
    await addTransaction({
      type: 'income',
      amount_cents: 10000,
      category_id: 'cat_inc_reimburse',
      occurred_at: at('2026-11-30T13:00:00'),
    });
    const backup = JSON.parse(JSON.stringify(await buildBackup()));
    const csv = await buildCsv();
    expect(csv.startsWith('\uFEFF日期,时间,类型')).toBe(true);
    expect(csv).toContain('"牛肉面, ""加蛋"""');
    useDatabase(new JizhangDB(`restore${i++}`));
    await db.open();
    const r = await restoreBackup(backup);
    expect(r.added).toBe(2);
    expect(await db.transactions.count()).toBe(2);
    expect((await restoreBackup(backup)).added).toBe(0);
  });
  it('较新的 updated_at 覆盖较旧的', async () => {
    const t = await addTransaction({ type: 'expense', amount_cents: 100, category_id: 'cat_exp_food', occurred_at: 1 });
    const b = await buildBackup();
    b.transactions[0] = { ...t, note: '新', updated_at: t.updated_at + 1000 };
    expect((await restoreBackup(b)).updated).toBe(1);
    expect((await db.transactions.get(t.id))?.note).toBe('新');
  });
  it('拒绝非本 App 文件', async () => {
    await expect(restoreBackup({ foo: 1 })).rejects.toThrow('不是记账 App');
  });
});
