// F5 / F10：所有写操作统一打戳。
import 'fake-indexeddb/auto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JizhangDB, addTransaction, db, deviceId, patchRecord, saveRecord, setDeleted, useDatabase } from '../db';
import type { Category, Transaction } from '../core/types';
import { getClockOffset, setClockOffset } from '../db';

let i = 0;
beforeEach(async () => {
  useDatabase(new JizhangDB(`stamp${i++}`));
  await db.open();
});
afterEach(() => vi.restoreAllMocks());

const add = () => addTransaction({ type: 'expense', amount_cents: 3500, category_id: 'cat_exp_food', occurred_at: 1 });

describe('写入打戳', () => {
  it('setDeleted：改 device_id 为本机，updated_at 严格递增（即使时钟回拨）', async () => {
    const t0 = 1_764_000_000_000;
    vi.spyOn(Date, 'now').mockReturnValue(t0);
    const t = await add();
    await db.transactions.update(t.id, { device_id: 'OTHER' }); // 模拟这条记录最后被另一台设备改过
    vi.spyOn(Date, 'now').mockReturnValue(t0 - 3_600_000); // 时钟回拨 1 小时
    await setDeleted(t.id, true);
    const d = (await db.transactions.get(t.id))!;
    expect(d.deleted_at).not.toBeNull();
    expect(d.updated_at).toBe(t0 + 1);
    expect(d.device_id).toBe(await deviceId());
    await setDeleted(t.id, false);
    const u = (await db.transactions.get(t.id))!;
    expect(u.deleted_at).toBeNull();
    expect(u.updated_at).toBe(t0 + 2);
    expect(u.created_at).toBe(t0);
  });

  it('同一毫秒连续修改同一记录：每次 updated_at 都不同（F10）', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(5_000);
    const t = await add();
    const a = await patchRecord<Transaction>('transactions', t.id, { note: 'a' });
    const b = await patchRecord<Transaction>('transactions', t.id, { note: 'b' });
    expect([t.updated_at, a.updated_at, b.updated_at]).toEqual([5_000, 5_001, 5_002]);
  });

  it('修改种子分类：updated_at 从 0 变成当前时间，device_id 变成本机', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(7_000);
    const c = await patchRecord<Category>('categories', 'cat_exp_food', { name: '吃饭' });
    expect(c).toMatchObject({ name: '吃饭', created_at: 0, updated_at: 7_000, device_id: await deviceId() });
  });

  it('saveRecord 新记录：created_at 保留调用方给的值；patchRecord 不存在的 id 报错', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(9_000);
    const r = await saveRecord('budgets', {
      id: 'B1',
      category_id: null,
      amount_cents: 500_000,
      effective_from: '2026-11',
      created_at: 8_000,
      updated_at: 0,
      deleted_at: null,
      device_id: 'x',
    });
    expect(r).toMatchObject({ created_at: 8_000, updated_at: 9_000, device_id: await deviceId() });
    await expect(patchRecord('budgets', 'nope', {})).rejects.toThrow('记录不存在');
  });
});

describe('守门：业务代码不得绕过 saveRecord / patchRecord 直接写可同步表', () => {
  it('src 下除 db.ts、backup.ts（恢复保留原戳）和测试外，没有直接写入', () => {
    const root = path.resolve(__dirname, '..');
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of readdirSync(d)) {
        const p = path.join(d, f);
        if (statSync(p).isDirectory()) {
          if (f !== '__tests__') walk(p);
        } else if (/\.(ts|tsx)$/.test(f)) files.push(p);
      }
    };
    walk(root);
    const allowed = new Set(['db.ts', 'backup.ts', 'restore.ts', 'sync.ts'].map((f) => path.join(root, f)));
    const bad =
      /\bdb\.(transactions|categories|budgets|category_rules|import_batches)\.(add|put|update|bulkAdd|bulkPut|bulkUpdate|delete|bulkDelete|clear|modify)\(/;
    const offenders = files.filter((f) => !allowed.has(f) && bad.test(readFileSync(f, 'utf8')));
    expect(offenders.map((f) => path.relative(root, f))).toEqual([]);
  });
});

describe('F9：打戳使用校正后的时间', () => {
  afterEach(() => setClockOffset(0));
  it('setClockOffset 后新记录的 updated_at = 本机时间 + 偏移', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    setClockOffset(600_000);
    expect(getClockOffset()).toBe(600_000);
    const t = await add();
    expect(t.updated_at).toBe(1_600_000);
    expect(t.created_at).toBe(1_600_000);
  });
  it('非法偏移按 0 处理', () => {
    setClockOffset(NaN);
    expect(getClockOffset()).toBe(0);
  });
});
