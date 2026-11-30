// QA 回归（main 586e65e，含 a749e5c / 54bf70e / e9ce9f4 / 66a67ea）：BUG-M3-02 / SEC-02 的补充反例、5 MiB 边界、
// F1 跨设备改名不被种子覆盖、F4 撤销导入后再导入。合成数据。
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { JizhangDB, db, importTransactions, patchRecord, setDeleted, useDatabase, type ImportedTx } from '../db';
import { buildBackup, MAX_RESTORE_BYTES, readBackupFile, restoreBackup } from '../backup';
import type { Category, Transaction } from '../core/types';

let i = 0;
const fresh = async (name = `qa-iter1-${i++}`) => {
  const d = new JizhangDB(name);
  useDatabase(d);
  await db.open();
  return d;
};
beforeEach(async () => {
  await fresh();
});

const T0 = Date.parse('2026-11-30T09:00:00+08:00');
let n = 0;
const tx = (patch: Record<string, unknown> = {}) => ({
  id: `01QAIT1${String(++n).padStart(19, '0')}`,
  type: 'expense',
  amount_cents: 1000,
  category_id: 'cat_exp_food',
  occurred_at: T0,
  note: '合成',
  channel: null,
  exclude_from_stats: 0,
  source: 'manual',
  external_id: null,
  counterparty: null,
  raw_channel: null,
  refund_of: null,
  import_batch_id: null,
  raw: null,
  created_at: T0,
  updated_at: T0,
  deleted_at: null,
  device_id: 'QA-SYNTH',
  ...patch,
});
const backup = (extra: Record<string, unknown>) => ({ app: 'jizhang', schema: 2, exported_at: T0, device_id: 'QA', ...extra });
const cat = (patch: Partial<Category> & { id: string }): Category =>
  ({
    type: 'expense',
    name: '合成分类',
    icon: '合',
    color: null,
    sort_order: 60,
    hidden: 0,
    is_system: 0,
    created_at: T0,
    updated_at: T0,
    deleted_at: null,
    device_id: 'QA-SYNTH',
    ...patch,
  }) as Category;

describe('BUG-M3-02 / SEC-02 补充反例', () => {
  it('__proto__ / constructor 字段被剥离，不污染原型，也不写进记录', async () => {
    const t = tx();
    // 必须经过 JSON.parse 才会得到“自有属性 __proto__”（对象字面量里的 __proto__ 是改原型）
    const data = JSON.parse(
      JSON.stringify(backup({ transactions: [t] })).replace('"note":"合成"', '"note":"合成","__proto__":{"qaPolluted":1},"constructor":{"x":1},"evil":"y"'),
    );
    const r = await restoreBackup(data);
    expect(r.added).toBe(1);
    const s = (await db.transactions.get(t.id)) as unknown as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(s, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(s, 'evil')).toBe(false);
    expect(typeof s.constructor).toBe('function'); // 还是 Object，不是备份里的 {x:1}
    expect(({} as Record<string, unknown>).qaPolluted).toBeUndefined();
    expect(Object.getPrototypeOf(s)).toBe(Object.prototype);
  });

  it('超前时间戳：比现在快 6 分钟的记录跳过，快 4 分钟的接受（上限 5 分钟）', async () => {
    const now = Date.now();
    const ahead6 = tx({ updated_at: now + 6 * 60_000, created_at: now });
    const ahead4 = tx({ updated_at: now + 4 * 60_000, created_at: now });
    const created6 = tx({ created_at: now + 6 * 60_000, updated_at: now + 6 * 60_000 });
    const r = await restoreBackup(backup({ transactions: [ahead6, ahead4, created6] }));
    expect(r.added).toBe(1);
    expect(r.skipped).toBe(2);
    expect(await db.transactions.get(ahead4.id)).toBeDefined();
    expect(await db.transactions.get(ahead6.id)).toBeUndefined();
    expect(await db.transactions.get(created6.id)).toBeUndefined();
  });

  it('系统分类不能被备份改写：改名 / 改类型 / 取消系统标记 / 隐藏，全部跳过，本机保持原样', async () => {
    const before = (await db.categories.get('cat_exp_uncategorized'))!;
    const base = { ...before, updated_at: T0 + 10, device_id: 'QA-EVIL' };
    const r = await restoreBackup(
      backup({
        categories: [
          { ...base, name: '=HYPERLINK("x")' },
          { ...base, type: 'income' },
          { ...base, is_system: 0 },
          { ...base, hidden: 1 },
        ],
      }),
    );
    expect(r.skipped).toBe(4);
    expect(await db.categories.get('cat_exp_uncategorized')).toEqual(before);
  });

  it('系统分类不能被备份删除', async () => {
    const before = (await db.categories.get('cat_inc_other'))!;
    const r = await restoreBackup(backup({ categories: [{ ...before, deleted_at: T0, updated_at: T0 + 10 }] }));
    expect(r.skipped).toBe(1);
    expect((await db.categories.get('cat_inc_other'))?.deleted_at).toBeNull();
  });

  it('备份里不能新增系统分类（新 id + is_system=1 → 跳过）', async () => {
    const r = await restoreBackup(backup({ categories: [cat({ id: '01QAFAKESYSTEMCAT00000000A', is_system: 1, name: '假系统' })] }));
    expect(r.skipped).toBe(1);
    expect(await db.categories.get('01QAFAKESYSTEMCAT00000000A')).toBeUndefined();
    expect((await db.categories.toArray()).filter((c) => c.is_system === 1).map((c) => c.id).sort()).toEqual([
      'cat_exp_uncategorized',
      'cat_inc_other',
    ]);
  });

  it('普通自定义分类照常恢复（对照）', async () => {
    const r = await restoreBackup(backup({ categories: [cat({ id: '01QACUSTOMCAT0000000000000' })] }));
    expect(r.added).toBe(1);
  });
});

describe('5 MiB 上限在读文件之前判断（SEC-05，54bf70e）', () => {
  const blob = (size: number) => {
    const text = vi.fn(async () => '{"app":"jizhang"}');
    return { b: { size, text } as unknown as Blob, text };
  };
  it('上限常量是 5,242,880 字节', () => {
    expect(MAX_RESTORE_BYTES).toBe(5_242_880);
  });
  it('正好 5,242,880 字节：通过大小检查，会去读内容', async () => {
    const { b, text } = blob(5_242_880);
    await expect(readBackupFile(b)).resolves.toEqual({ app: 'jizhang' });
    expect(text).toHaveBeenCalledTimes(1);
  });
  it('5,242,881 字节：直接拒绝，中文提示，不读内容', async () => {
    const { b, text } = blob(5_242_881);
    await expect(readBackupFile(b)).rejects.toThrow('文件超过 5 MB');
    expect(text).not.toHaveBeenCalled();
  });
});

describe('F1：老设备改了分类名，新设备初始化后不会被种子覆盖', () => {
  it('老设备把“餐饮”改成“吃饭”→ 备份 → 新设备（全新初始化）恢复：名字是“吃饭”；新设备的备份再回到老设备也不把名字改回去', async () => {
    const A = await fresh('qa-f1-old');
    await patchRecord<Category>('categories', 'cat_exp_food', { name: '吃饭' });
    const fromA = await buildBackup();

    const B = await fresh('qa-f1-new');
    expect((await db.categories.get('cat_exp_food'))?.name).toBe('餐饮'); // 新设备刚初始化：种子
    const fromBBefore = await buildBackup(); // 新设备“没改过”的种子备份
    await restoreBackup(JSON.parse(JSON.stringify(fromA)));
    expect((await db.categories.get('cat_exp_food'))?.name).toBe('吃饭');
    // 新设备重新打开（再走一次初始化 / 升级），名字不变
    B.close();
    await fresh('qa-f1-new');
    expect((await db.categories.get('cat_exp_food'))?.name).toBe('吃饭');
    const cats = await db.categories.toArray();
    expect(new Set(cats.map((c) => c.id)).size).toBe(cats.length);

    // 反方向：新设备初始化时的种子备份恢复到老设备，不能把“吃饭”盖回“餐饮”
    A.close();
    await fresh('qa-f1-old');
    await restoreBackup(JSON.parse(JSON.stringify(fromBBefore)));
    expect((await db.categories.get('cat_exp_food'))?.name).toBe('吃饭');
  });
});

describe('F4：撤销导入后再导入（importTransactions 复活路径）', () => {
  const row = (external_id: string, p: Partial<ImportedTx> = {}): ImportedTx => ({
    type: 'expense',
    amount_cents: 3200,
    category_id: 'cat_exp_food',
    occurred_at: Date.parse('2026-11-21T12:00:00+08:00'),
    note: '合成·午餐',
    channel: 'alipay',
    exclude_from_stats: 0,
    source: 'alipay',
    external_id,
    counterparty: '合成商户',
    raw_channel: '余额',
    refund_of: null,
    import_batch_id: null,
    raw: `{"交易号":"${external_id}"}`,
    ...p,
  });

  it('整批撤销后重新导入同一文件：原记录复活（同 id），不新增、不重复；用户改过的备注保留；第三次导入算重复', async () => {
    const rows = [row('ALI-QA-1'), row('ALI-QA-2', { amount_cents: 1800 }), row('ALI-QA-3', { amount_cents: 999 })];
    const r1 = await importTransactions(rows, 'QA-B1');
    expect(r1).toMatchObject({ added: 3, revived: 0, duplicates: 0, skipped: 0 });
    const ids = [...r1.ids].sort();
    await patchRecord<Transaction>('transactions', r1.ids[0]!, { note: '用户改过的备注' });
    for (const id of r1.ids) await setDeleted(id, true); // 撤销整批
    expect((await db.transactions.toArray()).filter((t) => t.deleted_at === null)).toHaveLength(0);

    const r2 = await importTransactions(rows, 'QA-B2');
    expect(r2).toMatchObject({ added: 0, revived: 3, duplicates: 0, skipped: 0 });
    expect([...r2.ids].sort()).toEqual(ids);
    const all = await db.transactions.toArray();
    expect(all).toHaveLength(3);
    expect(all.every((t) => t.deleted_at === null && t.import_batch_id === 'QA-B2')).toBe(true);
    expect(all.find((t) => t.id === r1.ids[0])?.note).toBe('用户改过的备注');
    expect(all.reduce((a, t) => a + t.amount_cents, 0)).toBe(3200 + 1800 + 999);
    // 复活要登记待推送
    for (const id of ids) expect(await db.outbox.get(['transactions', id])).toBeDefined();

    const r3 = await importTransactions(rows, 'QA-B3');
    expect(r3).toMatchObject({ added: 0, revived: 0, duplicates: 3 });
    expect(await db.transactions.count()).toBe(3);
  });

  it('只撤销了一部分：已撤销的复活，未撤销的算重复', async () => {
    const rows = [row('ALI-QA-11'), row('ALI-QA-12')];
    const r1 = await importTransactions(rows, 'QA-B1');
    await setDeleted(r1.ids[1]!, true);
    const r2 = await importTransactions(rows, 'QA-B2');
    expect(r2).toMatchObject({ added: 0, revived: 1, duplicates: 1 });
    expect(await db.transactions.count()).toBe(2);
  });
});
