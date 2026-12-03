import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { JizhangDB, addTransaction, db, monthTransactions, setExcluded, useDatabase } from '../db';
import { buildBackup, buildCsv, makeExportFiles, readSnapshot, restoreBackup } from '../backup';
import { monthTotals } from '../core/summary';
import { excludedIn } from '../core/exclude';
import { monthRange } from '../core/time';

const at = (s: string) => Date.parse(s + '+08:00');
let n = 0;
beforeEach(async () => {
  useDatabase(new JizhangDB(`excl${n++}`));
  await db.open();
});
const base = { type: 'expense', category_id: 'cat_exp_food', occurred_at: at('2026-11-12T12:00:00') } as const;

describe('不计入统计：写入（US-14）', () => {
  it('新记一笔：默认计入（0）；带 1 就存 1；只认 1 为开', async () => {
    const a = await addTransaction({ ...base, amount_cents: 100 });
    const b = await addTransaction({ ...base, amount_cents: 200, exclude_from_stats: 1 });
    const c = await addTransaction({ ...base, amount_cents: 300, exclude_from_stats: 0 });
    expect([a.exclude_from_stats, b.exclude_from_stats, c.exclude_from_stats]).toEqual([0, 1, 0]);
  });
  it('setExcluded：只改这一个字段，打戳（updated_at 递增）并入同步队列；可撤销回去', async () => {
    const t = await addTransaction({ ...base, amount_cents: 100, note: '午饭' });
    await db.outbox.clear();
    const on = await setExcluded(t.id, true);
    expect(on).toMatchObject({
      id: t.id,
      exclude_from_stats: 1,
      amount_cents: 100,
      note: '午饭',
      category_id: t.category_id,
    });
    expect(on.updated_at).toBeGreaterThanOrEqual(t.updated_at);
    expect((await db.transactions.get(t.id))?.exclude_from_stats).toBe(1);
    expect(await db.outbox.get(['transactions', t.id])).toBeTruthy();
    const off = await setExcluded(t.id, false);
    expect(off.exclude_from_stats).toBe(0);
    expect(off.updated_at).toBeGreaterThan(on.updated_at);
  });
  it('统计排除：标了的行不进本月合计，列表里能找到', async () => {
    await addTransaction({ ...base, amount_cents: 1000 });
    const x = await addTransaction({ ...base, amount_cents: 20000, exclude_from_stats: 1 });
    const nov = await monthTransactions('2026-11');
    expect(monthTotals(nov).expense).toBe(1000);
    expect(excludedIn(nov, monthRange('2026-11')).items.map((t) => t.id)).toEqual([x.id]);
    await setExcluded(x.id, false);
    expect(monthTotals(await monthTransactions('2026-11')).expense).toBe(21000);
  });
});

describe('不计入统计：导出（US-28 / US-29）', () => {
  it('JSON 每条记录都带 exclude_from_stats（0 / 1）', async () => {
    await addTransaction({ ...base, amount_cents: 100 });
    await addTransaction({ ...base, amount_cents: 200, exclude_from_stats: 1 });
    const b = await buildBackup();
    expect(b.transactions.map((t) => t.exclude_from_stats).sort()).toEqual([0, 1]);
    expect(b.schema).toBe(2); // 格式版本不变
  });
  it('CSV：第 8 列「不计入统计」，标了写「是」', async () => {
    await addTransaction({ ...base, amount_cents: 100, note: '正常' });
    await addTransaction({ ...base, amount_cents: 200, note: '代付', exclude_from_stats: 1 });
    const lines = (await buildCsv()).trim().split('\r\n');
    expect(lines[0]).toContain(',不计入统计,id');
    const cell = (note: string) => lines.find((l) => l.includes(`,${note},`))!.split(',')[7];
    expect([cell('正常'), cell('代付')]).toEqual(['', '是']);
  });
});

describe('不计入统计：恢复', () => {
  const rec = (over: Record<string, unknown>) => ({
    id: 'T1',
    type: 'expense',
    amount_cents: 500,
    category_id: 'cat_exp_food',
    occurred_at: at('2026-11-12T12:00:00'),
    note: '',
    channel: null,
    source: 'manual',
    external_id: null,
    created_at: 1,
    updated_at: 5,
    deleted_at: null,
    device_id: 'OLD',
    ...over,
  });
  it('往返：导出 → 新库恢复，标记保持', async () => {
    await addTransaction({ ...base, amount_cents: 100 });
    const x = await addTransaction({ ...base, amount_cents: 200, exclude_from_stats: 1 });
    const json = makeExportFiles(await readSnapshot()).json;
    useDatabase(new JizhangDB(`excl${n++}`));
    await db.open();
    await restoreBackup(JSON.parse(json));
    expect((await db.transactions.get(x.id))?.exclude_from_stats).toBe(1);
    expect(monthTotals(await monthTransactions('2026-11')).expense).toBe(100);
  });
  it('旧备份（记录里没有 exclude_from_stats）：按「计入」处理，写成 0', async () => {
    const r = await restoreBackup({ app: 'jizhang', schema: 1, transactions: [rec({})], categories: [], budgets: [] });
    expect(r).toMatchObject({ added: 1, skipped: 0 });
    const t = (await db.transactions.get('T1'))!;
    expect(t.exclude_from_stats).toBe(0);
    expect(monthTotals([t]).expense).toBe(500);
  });
  it('备份里是 1：恢复后是 1，不进合计', async () => {
    await restoreBackup({ app: 'jizhang', schema: 2, transactions: [rec({ exclude_from_stats: 1 })] });
    const t = (await db.transactions.get('T1'))!;
    expect(t.exclude_from_stats).toBe(1);
    expect(monthTotals([t]).expense).toBe(0);
  });
  it('不合法的值（2 / "1" / null）：这一行被拒，其余照常恢复，不会悄悄变成计入或不计入', async () => {
    const r = await restoreBackup({
      app: 'jizhang',
      schema: 2,
      transactions: [
        rec({ id: 'B2', exclude_from_stats: 2 }),
        rec({ id: 'B3', exclude_from_stats: '1' }),
        rec({ id: 'B4', exclude_from_stats: null }),
        rec({ id: 'OK', exclude_from_stats: 1 }),
      ],
    });
    expect(r.added).toBe(1);
    expect(r.skipped).toBe(3);
    expect(await db.transactions.get('B2')).toBeUndefined();
    expect((await db.transactions.get('OK'))?.exclude_from_stats).toBe(1);
  });
  it('合并规则不变：本机更新的标记不被旧备份盖掉；备份更新的会覆盖', async () => {
    const t = await addTransaction({ ...base, amount_cents: 100 });
    await setExcluded(t.id, true); // 本机更新
    const older = { ...(await db.transactions.get(t.id))!, exclude_from_stats: 0 as const, updated_at: 1 };
    const r1 = await restoreBackup({ app: 'jizhang', schema: 2, transactions: [older] });
    expect(r1.unchanged).toBe(1);
    expect((await db.transactions.get(t.id))?.exclude_from_stats).toBe(1);
    const newer = { ...older, updated_at: Date.now() + 10_000 };
    const r2 = await restoreBackup({ app: 'jizhang', schema: 2, transactions: [newer] });
    expect(r2.updated).toBe(1);
    expect((await db.transactions.get(t.id))?.exclude_from_stats).toBe(0);
  });
});
