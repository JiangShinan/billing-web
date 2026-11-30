// F3：outbox；B1：raw 只留本地；F8：只同步 5 张表。
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, describe, expect, it } from 'vitest';
import { JizhangDB, addTransaction, db, patchRecord, setDeleted, setSetting, useDatabase } from '../db';
import { ackAccepted, applyConflicts, applyPulled, outboxCount, pendingChanges } from '../sync';
import { restoreBackup } from '../backup';
import { SYNC_TABLES, mergePulled, toPushRecord } from '../core/sync';
import { defaultCategories } from '../core/categories';
import type { Category, Transaction } from '../core/types';

let i = 0;
beforeEach(async () => {
  useDatabase(new JizhangDB(`ob${i++}`));
  await db.open();
});
const add = () =>
  addTransaction({ type: 'expense', amount_cents: 3500, category_id: 'cat_exp_food', occurred_at: 1, note: '午饭' });

describe('outbox 入队', () => {
  it('新装：18 个种子分类不进 outbox', async () => expect(await outboxCount()).toBe(0));
  it('新增、删除、改分类都在同一事务里入队；同一记录只占一项，updated_at 取最新', async () => {
    const t = await add();
    await setDeleted(t.id, true);
    await patchRecord<Category>('categories', 'cat_exp_food', { name: '吃饭' });
    const all = await db.outbox.toArray();
    expect(all).toHaveLength(2);
    const now = (await db.transactions.get(t.id))!;
    expect(all.find((e) => e.table === 'transactions')).toEqual({
      table: 'transactions',
      id: t.id,
      updated_at: now.updated_at,
    });
  });
  it('settings 写入不进 outbox（F8）', async () => {
    await setSetting('last_channel', 'cash');
    expect(await outboxCount()).toBe(0);
  });
  it('写入失败时整笔回滚，outbox 也不会多出孤儿项', async () => {
    await expect(patchRecord<Transaction>('transactions', 'missing', { note: 'x' })).rejects.toThrow();
    expect(await outboxCount()).toBe(0);
  });
  it('从备份恢复的记录也入队（保留原时间戳）', async () => {
    await restoreBackup({
      app: 'jizhang',
      schema: 2,
      budgets: [
        {
          id: 'B1',
          category_id: null,
          amount_cents: 1,
          effective_from: '2026-11',
          created_at: 1,
          updated_at: 7,
          deleted_at: null,
          device_id: 'X',
        },
      ],
    });
    expect(await db.outbox.get(['budgets', 'B1'])).toEqual({ table: 'budgets', id: 'B1', updated_at: 7 });
  });
});

describe('v3 → v4 升级回填 outbox', () => {
  it('已有记录全部入队，未改过的种子除外', async () => {
    const name = `obUp${i++}`;
    const v1 = new Dexie(name);
    v1.version(1).stores({
      transactions: 'id, occurred_at, [category_id+occurred_at], updated_at, &[source+external_id]',
      categories: 'id, type, sort_order, updated_at',
      budgets: 'id, category_id, effective_from, updated_at',
      settings: 'key',
    });
    const T = 1_764_000_000_000;
    const cats = defaultCategories(T, 'OLD');
    cats[1] = { ...cats[1]!, name: '出行', updated_at: T + 1 };
    await v1.table('categories').bulkPut(cats);
    await v1
      .table('transactions')
      .put({ id: 'T1', occurred_at: 1, category_id: 'c', updated_at: 5, source: 'manual', external_id: 'e1' });
    v1.close();
    const up = new JizhangDB(name);
    await up.open();
    const keys = (await up.outbox.toArray()).map((e) => `${e.table}/${e.id}`).sort();
    expect(keys).toEqual(['categories/cat_exp_transport', 'transactions/T1']);
    up.close();
  });
});

describe('推送载荷（B1、F8）', () => {
  it('只含 5 张可同步表，交易不带 raw', async () => {
    const t = await add();
    await db.transactions.update(t.id, { raw: '{"商户":"示例"}' }); // 模拟导入记录带原始行
    await patchRecord('budgets', 'B0', {}).catch(() => {});
    const { changes, count } = await pendingChanges();
    expect(count).toBe(1);
    expect(Object.keys(changes).every((k) => (SYNC_TABLES as readonly string[]).includes(k))).toBe(true);
    expect(changes.transactions![0]).not.toHaveProperty('raw');
    expect(changes.transactions![0]).toMatchObject({ id: t.id, note: '午饭' });
  });
  it('limit 生效（≤ 200）', async () => {
    for (let k = 0; k < 5; k++) await add();
    expect((await pendingChanges(3)).count).toBe(3);
  });
});

describe('accepted / conflicts / pull 合并', () => {
  it('accepted 且本地版本相同 → 删除 outbox；推送期间又改过 → 保留', async () => {
    const a = await add();
    const b = await add();
    await patchRecord<Transaction>('transactions', b.id, { note: '推送后又改' });
    await ackAccepted([
      { table: 'transactions', id: a.id, updated_at: a.updated_at },
      { table: 'transactions', id: b.id, updated_at: b.updated_at },
    ]);
    expect((await db.outbox.toArray()).map((e) => e.id)).toEqual([b.id]);
  });
  it('conflicts：服务端覆盖本地、删除 outbox，保留本地 raw', async () => {
    const t = await add();
    await db.transactions.update(t.id, { raw: 'R' });
    const server = {
      ...toPushRecord('transactions', (await db.transactions.get(t.id))!),
      note: '服务端版',
      updated_at: t.updated_at + 10,
      device_id: 'S',
    };
    await applyConflicts([{ table: 'transactions', id: t.id, server_record: server as Transaction }]);
    expect(await db.transactions.get(t.id)).toMatchObject({ note: '服务端版', raw: 'R' });
    expect(await outboxCount()).toBe(0);
  });
  it('pull：本地有未推送修改且更新 → 保留本地；服务端更新 → 覆盖并删 outbox；不在 outbox → 直接覆盖；raw 都保留', async () => {
    const t = await add();
    await db.transactions.update(t.id, { raw: 'R' });
    const local = (await db.transactions.get(t.id))!;
    const older = {
      ...toPushRecord('transactions', local),
      note: '旧',
      updated_at: local.updated_at - 1,
    } as Transaction;
    expect(await applyPulled({ transactions: [older] })).toBe(0);
    expect((await db.transactions.get(t.id))!.note).toBe('午饭');
    const newer = { ...older, note: '新', updated_at: local.updated_at + 1 } as Transaction;
    await applyPulled({ transactions: [newer] });
    expect(await db.transactions.get(t.id)).toMatchObject({ note: '新', raw: 'R' });
    expect(await outboxCount()).toBe(0);
    const earlier: Transaction = { ...newer, note: '更早但本地无待推', updated_at: 1 };
    await applyPulled({ transactions: [earlier] });
    expect(await db.transactions.get(t.id)).toMatchObject({ note: '更早但本地无待推', raw: 'R' });
  });
  it('pull：本地没有的记录写入，raw 为 null；pull 不入队', async () => {
    const s = {
      id: 'NEW',
      type: 'expense',
      amount_cents: 1,
      category_id: 'c',
      occurred_at: 1,
      note: '',
      channel: null,
      exclude_from_stats: 0,
      source: 'wechat',
      external_id: 'x',
      counterparty: null,
      raw_channel: null,
      refund_of: null,
      import_batch_id: null,
      created_at: 1,
      updated_at: 2,
      deleted_at: null,
      device_id: 'S',
    } as unknown as Transaction;
    await applyPulled({ transactions: [s] });
    expect((await db.transactions.get('NEW'))!.raw).toBeNull();
    expect(await outboxCount()).toBe(0);
  });
  it('mergePulled 平局：updated_at 相同时 device_id 大的胜（与服务端一致）', () => {
    const base = { id: 'x', created_at: 0, deleted_at: null, updated_at: 5 };
    expect(mergePulled('budgets', { ...base, device_id: 'B' }, { ...base, device_id: 'A' }, true).write).toBeNull();
    expect(mergePulled('budgets', { ...base, device_id: 'A' }, { ...base, device_id: 'B' }, true).write).not.toBeNull();
  });
});
