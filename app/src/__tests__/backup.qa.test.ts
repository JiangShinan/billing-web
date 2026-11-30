// QA（M3 独立验收）：导出 → 导入往返对账、重复导入、坏文件。合成数据，只测不改业务代码。
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { JizhangDB, addTransaction, db, setDeleted, useDatabase } from '../db';
import { buildBackup, buildCsv, restoreBackup } from '../backup';
import { monthTotals } from '../core/summary';

let i = 0;
const fresh = async () => { useDatabase(new JizhangDB(`qa${i++}`)); await db.open(); };
beforeEach(fresh);
const base = Date.parse('2026-11-01T00:00:00+08:00');

async function seed(n: number) {
  const cats = ['cat_exp_food', 'cat_exp_transport', 'cat_exp_shopping'];
  for (let k = 0; k < n; k++) {
    await addTransaction({
      type: k % 7 === 0 ? 'income' : 'expense', amount_cents: 1 + ((k * 7919) % 99999),
      category_id: k % 7 === 0 ? 'cat_inc_salary' : cats[k % 3]!, occurred_at: base + k * 3_600_000,
      note: k % 5 === 0 ? `合成备注 ${k}, "引号"\n换行` : '', channel: k % 2 ? 'wechat' : null,
    });
  }
}
const live = async () => (await db.transactions.toArray()).filter((t) => t.deleted_at === null);

describe('QA 导出导入往返', () => {
  it('200 条：导出 JSON → 新库导入，条数、金额合计、逐条字段一致', async () => {
    await seed(200);
    const first = (await db.transactions.toArray())[3]!;
    await setDeleted(first.id, true); // 含 1 条软删除
    const before = await db.transactions.toArray();
    const totalsBefore = monthTotals(before);
    const json = JSON.stringify(await buildBackup(), null, 1);

    await fresh();
    const r = await restoreBackup(JSON.parse(json));
    expect(r.added).toBeGreaterThanOrEqual(200); // 200 条记录（默认分类同 id，按 updated_at 跳过或更新）
    const after = await db.transactions.toArray();
    expect(after.length).toBe(200);
    expect(monthTotals(after)).toEqual(totalsBefore);
    expect((await live()).length).toBe(199);
    const byId = new Map(after.map((t) => [t.id, t]));
    for (const t of before) expect(byId.get(t.id)).toEqual(t);
  });

  it('重复导入同一文件：不新增、不改合计', async () => {
    await seed(30);
    const b = JSON.parse(JSON.stringify(await buildBackup()));
    const totals = monthTotals(await db.transactions.toArray());
    const r1 = await restoreBackup(b);
    const r2 = await restoreBackup(b);
    expect(r1.added + r1.updated).toBe(0);
    expect(r2.added + r2.updated).toBe(0);
    expect(await db.transactions.count()).toBe(30);
    expect(monthTotals(await db.transactions.toArray())).toEqual(totals);
  });

  it('CSV 行数 = 未删除记录数，金额合计一致', async () => {
    await seed(50);
    const csv = await buildCsv();
    const lines = csv.replace(/^\uFEFF/, '').trim().split('\r\n');
    // 备注里含换行的行会被引号包住；按 id 列（ULID 26 位）统计行数更稳
    const ids = csv.match(/,[0-9A-Z]{26}\r\n/g) ?? [];
    expect(ids.length).toBe(50);
    expect(lines[0]).toBe('日期,时间,类型,分类,金额,备注,渠道,不计入统计,id');
    const sum = [...csv.matchAll(/,(支出|收入),[^,]+,(\d+\.\d{2}),/g)].reduce(
      (s, m) => s + (m[1] === '支出' ? 1 : 0) * Math.round(Number(m[2]) * 100), 0);
    expect(sum).toBe(monthTotals(await db.transactions.toArray()).expense);
  });
});

describe('QA 坏文件处理', () => {
  it.each([
    ['null', null], ['数组', []], ['其他 App', { app: 'other', schema: 1 }], ['缺 schema', { app: 'jizhang' }],
    ['schema 字符串', { app: 'jizhang', schema: '1' }],
  ])('%s → 抛出可读错误、不写入', async (_n, data) => {
    await expect(restoreBackup(data)).rejects.toThrow('不是记账 App');
    expect(await db.transactions.count()).toBe(0);
  });
  it('未来版本 schema → 提示更新 App', async () => {
    await expect(restoreBackup({ app: 'jizhang', schema: 99 })).rejects.toThrow('版本比 App 新');
  });
  // BUG-M3-03：缺 id 的行曾让整批恢复抛英文 TypeError。a749e5c 已修（按行校验、坏行跳过），去掉 it.fails。
  it('缺 id / updated_at 的行被跳过', async () => {
    const r = await restoreBackup({ app: 'jizhang', schema: 1, transactions: [{ amount_cents: 1 }, { id: 'x' }] });
    expect(r.skipped).toBe(2);
    expect(await db.transactions.count()).toBe(0);
  });
  // BUG-M3-03（a749e5c 已修）：null 行按坏行跳过；若选择整批拒绝，错误必须是中文
  it('行为 null 时应给可读错误或跳过（不应抛英文 TypeError）', async () => {
    let msg = '';
    let r: Awaited<ReturnType<typeof restoreBackup>> | null = null;
    try { r = await restoreBackup({ app: 'jizhang', schema: 1, transactions: [null] }); } catch (e) { msg = (e as Error).message; }
    if (r) expect(r.skipped, '跳过 null 行').toBe(1);
    else expect(msg, `实际错误：${msg}`).toMatch(/[\u4e00-\u9fa5]/);
    expect(msg).not.toMatch(/Cannot read|null is not an object|undefined/);
    expect(await db.transactions.count()).toBe(0);
  });
  // BUG-M3-02：恢复时曾不校验字段，非法金额/类型/时间被原样写入。a749e5c 已修，去掉 it.fails。
  it('字段非法（小数分 / 负数支出 / 字符串金额 / 未知类型）的记录不应被导入', async () => {
    const bad = (id: string, patch: object) => ({
      id, type: 'expense', amount_cents: 100, category_id: 'cat_exp_food', occurred_at: base, note: '', channel: null,
      exclude_from_stats: 0, source: 'manual', external_id: null, counterparty: null, raw_channel: null, refund_of: null,
      import_batch_id: null, raw: null, created_at: base, updated_at: base, deleted_at: null, device_id: 'QA', ...patch,
    });
    await restoreBackup({ app: 'jizhang', schema: 1, transactions: [
      bad('01QABAD0000000000000000001', { amount_cents: 12.5 }),
      bad('01QABAD0000000000000000002', { amount_cents: '35' }),
      bad('01QABAD0000000000000000003', { type: 'gift' }),
      bad('01QABAD0000000000000000004', { amount_cents: 1e15 }),
      bad('01QABAD0000000000000000005', { occurred_at: 'yesterday' }),
    ] });
    const rows = await db.transactions.toArray();
    const invalid = rows.filter((t) => !Number.isInteger(t.amount_cents) || !['expense', 'income'].includes(t.type)
      || typeof t.occurred_at !== 'number' || Math.abs(t.amount_cents) > 999_999_999);
    expect(invalid.map((t) => t.id), '非法记录被写入了本地库').toEqual([]);
    expect(rows, '5 条全是坏行，一条都不应写入').toHaveLength(0);
  });
});
