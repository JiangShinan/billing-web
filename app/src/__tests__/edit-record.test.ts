import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  JizhangDB,
  addTransaction,
  db,
  monthTransactions,
  restoreTransaction,
  setDeleted,
  updateTransaction,
  useDatabase,
} from '../db';
import { monthTotals } from '../core/summary';

const at = (s: string) => Date.parse(s + '+08:00');
let i = 0;
beforeEach(async () => {
  useDatabase(new JizhangDB(`edit${i++}`));
  await db.open();
});
const base = () =>
  addTransaction({
    type: 'expense',
    amount_cents: 3500,
    category_id: 'cat_exp_food',
    occurred_at: at('2026-11-30T12:31:00'),
    note: '楼下兰州拉面',
    channel: 'wechat',
  });

describe('updateTransaction（编辑记录）', () => {
  it('只改指定字段，打戳 + 入发件箱，其余字段原样', async () => {
    const t = await base();
    await db.outbox.clear();
    const { before, after } = await updateTransaction(t.id, {
      type: 'expense',
      amount_cents: 3800,
      category_id: 'cat_exp_transport',
      occurred_at: at('2026-11-29T19:05:00'),
      note: '  打车  ',
      channel: 'alipay',
    });
    expect(before).toEqual(t);
    expect(after).toMatchObject({
      id: t.id,
      amount_cents: 3800,
      category_id: 'cat_exp_transport',
      occurred_at: at('2026-11-29T19:05:00'),
      note: '打车',
      channel: 'alipay',
      created_at: t.created_at,
      source: 'manual',
      exclude_from_stats: 0,
      deleted_at: null,
    });
    expect(after.updated_at).toBeGreaterThan(t.updated_at);
    expect(await db.outbox.toArray()).toEqual([{ table: 'transactions', id: t.id, updated_at: after.updated_at }]);
    expect(await db.transactions.count()).toBe(1);
  });

  it('编辑不改写 last_channel', async () => {
    const t = await base();
    await updateTransaction(t.id, { ...t, channel: 'cash' });
    expect((await db.settings.get('last_channel'))?.value).toBe('wechat');
  });

  it('合计跟着变：金额改了、改到别的月，两个月的合计都重算', async () => {
    const t = await base();
    await updateTransaction(t.id, { ...t, amount_cents: 3800 });
    const nov = monthTotals(await monthTransactions('2026-11'));
    expect(nov.expense).toBe(3800);
    await updateTransaction(t.id, { ...t, amount_cents: 3800, occurred_at: at('2026-10-31T23:00:00') });
    expect(monthTotals(await monthTransactions('2026-11')).expense).toBe(0);
    expect(monthTotals(await monthTransactions('2026-10')).expense).toBe(3800);
  });

  it('类型可改（支出 → 收入，换成收入分类）', async () => {
    const t = await base();
    const { after } = await updateTransaction(t.id, { ...t, type: 'income', category_id: 'cat_inc_salary' });
    expect(after.type).toBe('income');
    expect(after.category_id).toBe('cat_inc_salary');
  });

  it('拒绝非法金额；记录不存在或已删除时报错，不会把删掉的记录复活', async () => {
    const t = await base();
    await expect(updateTransaction(t.id, { ...t, amount_cents: 0 })).rejects.toThrow();
    await expect(updateTransaction(t.id, { ...t, amount_cents: 1.5 })).rejects.toThrow();
    await expect(updateTransaction('nope', { ...t })).rejects.toThrow('记录不存在');
    await setDeleted(t.id, true);
    await expect(updateTransaction(t.id, { ...t, amount_cents: 100 })).rejects.toThrow('记录不存在');
    const row = await db.transactions.get(t.id);
    expect(row?.deleted_at).not.toBeNull();
    expect(row?.amount_cents).toBe(3500);
  });
});

describe('restoreTransaction（撤销 = 恢复整条快照，不是软删除）', () => {
  it('撤销后可编辑字段全部回到编辑前，记录仍是未删除，updated_at 继续增大', async () => {
    const t = await base();
    const { before, after } = await updateTransaction(t.id, {
      type: 'income',
      amount_cents: 999,
      category_id: 'cat_inc_bonus',
      occurred_at: at('2026-10-01T08:00:00'),
      note: '换了',
      channel: null,
    });
    const back = await restoreTransaction(before);
    expect(back).toMatchObject({
      type: t.type,
      amount_cents: t.amount_cents,
      category_id: t.category_id,
      occurred_at: t.occurred_at,
      note: t.note,
      channel: t.channel,
      deleted_at: null,
    });
    expect(back.updated_at).toBeGreaterThan(after.updated_at);
    expect(monthTotals(await monthTransactions('2026-11')).expense).toBe(3500);
  });

  it('编辑后又被删除再撤销编辑：内容恢复，删除状态不受影响', async () => {
    const t = await base();
    const { before } = await updateTransaction(t.id, { ...t, amount_cents: 100 });
    await setDeleted(t.id, true);
    await restoreTransaction(before);
    const row = await db.transactions.get(t.id);
    expect(row?.amount_cents).toBe(3500);
    expect(row?.deleted_at).not.toBeNull();
  });
});
