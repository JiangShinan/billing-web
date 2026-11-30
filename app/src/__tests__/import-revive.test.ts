// F4：撤销导入（软删除）后重新导入同一文件 → 复活原记录，不新建、不报 ConstraintError。
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  JizhangDB,
  db,
  importMessage,
  importTransactions,
  patchRecord,
  setDeleted,
  useDatabase,
  type ImportedTx,
} from '../db';
import type { Transaction } from '../core/types';

let i = 0;
beforeEach(async () => {
  useDatabase(new JizhangDB(`imp${i++}`));
  await db.open();
});

const row = (external_id: string, p: Partial<ImportedTx> = {}): ImportedTx => ({
  type: 'expense',
  amount_cents: 2800,
  category_id: 'cat_exp_food',
  occurred_at: Date.parse('2026-11-20T12:00:00+08:00'),
  note: '示例·午饭',
  channel: 'wechat',
  exclude_from_stats: 0,
  source: 'wechat',
  external_id,
  counterparty: '示例餐厅',
  raw_channel: '零钱',
  refund_of: null,
  import_batch_id: null,
  raw: '{"交易单号":"' + external_id + '"}',
  ...p,
});

describe('importTransactions（F4）', () => {
  it('首次导入新增；再次导入同一文件全部判为重复', async () => {
    expect(await importTransactions([row('W1'), row('W2')], 'B1')).toMatchObject({
      added: 2,
      revived: 0,
      duplicates: 0,
    });
    expect(await importTransactions([row('W1'), row('W2')], 'B2')).toMatchObject({ added: 0, duplicates: 2 });
    expect(await db.transactions.count()).toBe(2);
  });

  it('整批撤销后再导入：复活原记录（同 id、deleted_at = null、新批次、重新打戳），不报 ConstraintError', async () => {
    const first = await importTransactions([row('W1'), row('W2')], 'B1');
    const before = await db.transactions.bulkGet(first.ids);
    for (const id of first.ids) await setDeleted(id, true);
    const again = await importTransactions([row('W1'), row('W2'), row('W3')], 'B2');
    expect(again).toMatchObject({ added: 1, revived: 2, duplicates: 0 });
    expect(again.ids.slice(0, 2)).toEqual(first.ids);
    for (const [k, id] of first.ids.entries()) {
      const t = (await db.transactions.get(id))!;
      expect(t.deleted_at).toBeNull();
      expect(t.import_batch_id).toBe('B2');
      expect(t.updated_at).toBeGreaterThan(before[k]!.updated_at);
      expect(t.created_at).toBe(before[k]!.created_at);
    }
    expect(await db.transactions.count()).toBe(3);
    expect(await db.outbox.count()).toBe(3);
  });

  it('复活时保留用户在原记录上改过的分类', async () => {
    const [id] = (await importTransactions([row('W1')], 'B1')).ids;
    await patchRecord<Transaction>('transactions', id!, { category_id: 'cat_exp_shopping' });
    await setDeleted(id!, true);
    await importTransactions([row('W1')], 'B2');
    expect((await db.transactions.get(id!))!.category_id).toBe('cat_exp_shopping');
  });

  it('同一批里交易单号重复只算一次；微信和支付宝同号互不影响', async () => {
    const r = await importTransactions([row('X'), row('X'), row('X', { source: 'alipay' })], 'B1');
    expect(r).toMatchObject({ added: 2, duplicates: 1 });
  });
});

describe('导入也走 shared/schema 逐行校验（BUG-M3-02 / SEC-02）', () => {
  it('坏行跳过，提示“导入 N 条，跳过 M 条”', async () => {
    const r = await importTransactions(
      [
        row('G1'),
        row('B1', { amount_cents: 12.5 }),
        row('B2', { amount_cents: '35' as never }),
        row('B3', { type: 'gift' as never }),
        row('B4', { note: 'x'.repeat(201) }),
        row('B5', { source: 'manual' as never }),
        row('B6', { external_id: '' }),
        null,
        { evil: 1 },
      ],
      'B1',
    );
    expect(r).toMatchObject({ added: 1, skipped: 8 });
    expect(await db.transactions.count()).toBe(1);
    expect(importMessage(r)).toBe('导入 1 条，跳过 8 条');
  });
  it('未知字段被剥离；重复的单独说明', async () => {
    await importTransactions([{ ...row('G2'), evil: 'x' }], 'B1');
    const t = (await db.transactions.toArray())[0] as unknown as Record<string, unknown>;
    expect(Object.keys(t)).not.toContain('evil');
    const r = await importTransactions([row('G2')], 'B2');
    expect(importMessage(r)).toBe('导入 0 条，跳过 0 条，1 条已导入过');
  });
});
