import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JizhangDB, addTransaction, db, useDatabase } from '../db';
import {
  MAX_RESTORE_BYTES,
  readBackupFile,
  restoreMessage,
  deliverMessage,
  BACKUP_SCHEMA,
  BACKUP_TABLES,
  buildBackup,
  deliverFile,
  exportFile,
  exportFileName,
  makeExportFiles,
  readSnapshot,
  restoreBackup,
} from '../backup';
import type { CategoryRule, ImportBatch } from '../core/types';

const at = (s: string) => Date.parse(s + '+08:00');
let i = 0;
beforeEach(async () => {
  useDatabase(new JizhangDB(`exp${i++}`));
  await db.open();
});

const rule = (id: string, updated_at = 1): CategoryRule => ({
  id,
  keyword: '星巴克',
  match_field: 'counterparty',
  category_id: 'cat_exp_food',
  priority: 0,
  hit_count: 3,
  created_at: 1,
  updated_at,
  deleted_at: null,
  device_id: 'dev',
});
const batch = (id: string): ImportBatch => ({
  id,
  source: 'wechat',
  file_name: '微信支付账单.xlsx',
  period_start: null,
  period_end: null,
  count_new: 10,
  count_dup: 1,
  count_skipped: 2,
  count_pending: 0,
  imported_at: 1,
  reverted_at: null,
  created_at: 1,
  updated_at: 1,
  deleted_at: null,
  device_id: 'dev',
});

describe('Dexie v2 升级（只加表）', () => {
  it('v1 库里的数据升级到 v2 后完整保留，新表存在且为空', async () => {
    const name = `upgrade${i++}`;
    const v1 = new Dexie(name);
    v1.version(1).stores({
      transactions: 'id, occurred_at, [category_id+occurred_at], updated_at, &[source+external_id]',
      categories: 'id, type, sort_order, updated_at',
      budgets: 'id, category_id, effective_from, updated_at',
      settings: 'key',
    });
    await v1
      .table('transactions')
      .put({ id: 'T1', occurred_at: 1, category_id: 'c', updated_at: 1, source: 'manual', external_id: 'x' });
    await v1.table('settings').put({ key: 'device_id', value: 'OLD', updated_at: 1 });
    v1.close();

    const v2 = new JizhangDB(name);
    await v2.open();
    expect(v2.verno).toBeGreaterThanOrEqual(2);
    expect((await v2.transactions.get('T1'))?.id).toBe('T1');
    expect((await v2.settings.get('device_id'))?.value).toBe('OLD');
    expect(await v2.category_rules.count()).toBe(0);
    expect(await v2.import_batches.count()).toBe(0);
    await v2.budget_alerts.put({ month: '2026-11', budget_key: 'total', threshold: 80, shown_at: 1 });
    expect(await v2.budget_alerts.get(['2026-11', 'total', 80])).toBeTruthy();
    v2.close();
  });
});

describe('JSON schema 2（US-29）', () => {
  it('包含 schema 版本与全部 5 类数据', async () => {
    await addTransaction({
      type: 'expense',
      amount_cents: 100,
      category_id: 'cat_exp_food',
      occurred_at: at('2026-11-30T12:00:00'),
    });
    await db.budgets.put({
      id: 'B1',
      category_id: null,
      amount_cents: 500000,
      effective_from: '2026-11',
      created_at: 1,
      updated_at: 1,
      deleted_at: null,
      device_id: 'dev',
    });
    await db.category_rules.put(rule('R1'));
    await db.import_batches.put(batch('I1'));
    const b = await buildBackup();
    expect(b.schema).toBe(2);
    expect(BACKUP_SCHEMA).toBe(2);
    for (const t of BACKUP_TABLES) expect(Array.isArray(b[t]), t).toBe(true);
    expect([
      b.transactions.length,
      b.categories.length,
      b.budgets.length,
      b.category_rules.length,
      b.import_batches.length,
    ]).toEqual([1, 18, 1, 1, 1]);
    expect(b).not.toHaveProperty('budget_alerts');
  });
  it('往返：导出 → 新库恢复，5 类数据一致', async () => {
    await addTransaction({ type: 'expense', amount_cents: 100, category_id: 'cat_exp_food', occurred_at: 1 });
    await db.category_rules.put(rule('R1'));
    await db.import_batches.put(batch('I1'));
    const json = makeExportFiles(await readSnapshot()).json;
    useDatabase(new JizhangDB(`exp${i++}`));
    await db.open();
    await restoreBackup(JSON.parse(json));
    expect(await db.transactions.count()).toBe(1);
    expect(await db.category_rules.get('R1')).toEqual(rule('R1'));
    expect(await db.import_batches.get('I1')).toEqual(batch('I1'));
  });
  it('兼容 schema 1：没有 category_rules / import_batches 也能恢复', async () => {
    const r = await restoreBackup({
      app: 'jizhang',
      schema: 1,
      transactions: [
        // M3 导出的 schema 1 记录：没有 counterparty / raw_channel / refund_of / import_batch_id，按默认值补齐
        {
          id: 'T9',
          type: 'expense',
          amount_cents: 100,
          category_id: 'cat_exp_food',
          occurred_at: 1,
          note: '',
          channel: null,
          exclude_from_stats: 0,
          source: 'manual',
          external_id: null,
          created_at: 1,
          updated_at: 5,
          deleted_at: null,
          device_id: 'OLD',
        },
      ],
      categories: [],
      budgets: [],
    });
    expect(r.added).toBe(1);
    expect(await db.category_rules.count()).toBe(0);
  });
  it('规则也按 updated_at 做 LWW 合并', async () => {
    await db.category_rules.put(rule('R1', 10));
    const r = await restoreBackup({ app: 'jizhang', schema: 2, category_rules: [rule('R1', 5), rule('R2', 1)] });
    expect(r).toMatchObject({ added: 1, updated: 0, skipped: 0, unchanged: 1 });
    expect((await db.category_rules.get('R1'))?.updated_at).toBe(10);
  });
  it('服务器备份（带 server 字段）可以恢复；schema 3 拒绝', async () => {
    await expect(
      restoreBackup({ app: 'jizhang', schema: 2, server: { seq: 1 }, transactions: [] }),
    ).resolves.toBeTruthy();
    await expect(restoreBackup({ app: 'jizhang', schema: 3 })).rejects.toThrow('版本比 App 新');
  });
});

describe('先生成、再分享（iOS 用户手势）', () => {
  afterEach(() => vi.unstubAllGlobals());
  const files = { json: '{}', csv: '\uFEFFa\r\n', count: 0, prepared_at: 0 };

  it('makeExportFiles 是同步计算；文件名按上海日期', async () => {
    const f = makeExportFiles(await readSnapshot(), at('2026-11-30T23:59:00'));
    expect(JSON.parse(f.json).schema).toBe(2);
    expect(f.csv.startsWith('\uFEFF日期')).toBe(true);
    expect(exportFileName('csv', at('2026-12-01T00:10:00'))).toBe('jizhang-export-20261201.csv');
    expect(exportFile(f, 'json', at('2026-11-30T23:59:00')).name).toBe('jizhang-export-20261130.json');
  });

  it('deliverFile 在返回前就同步调用了 navigator.share（中间没有 await）', () => {
    const share = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { share, canShare: () => true, maxTouchPoints: 5 });
    const p = deliverFile(exportFile(files, 'csv'), 'share');
    expect(share).toHaveBeenCalledTimes(1); // 同步断言：还没 await p
    const arg = (share.mock.calls[0] as unknown as [ShareData])[0];
    expect(arg.files?.[0]?.name).toMatch(/^jizhang-export-\d{8}\.csv$/);
    return expect(p).resolves.toBe('shared');
  });

  it('用户取消分享 → cancelled，不下载', async () => {
    const click = vi.fn();
    stubDom(click);
    vi.stubGlobal('navigator', {
      share: () => Promise.reject(new DOMException('cancel', 'AbortError')),
      canShare: () => true,
    });
    await expect(deliverFile(exportFile(files, 'json'), 'share')).resolves.toBe('cancelled');
    expect(click).not.toHaveBeenCalled();
  });

  it('分享被拒（NotAllowedError）→ share-failed 并回退下载；不支持分享文件 → downloaded（BUG-M3-04）', async () => {
    const click = vi.fn();
    stubDom(click);
    vi.stubGlobal('navigator', {
      share: () => Promise.reject(new DOMException('no', 'NotAllowedError')),
      canShare: () => true,
    });
    await expect(deliverFile(exportFile(files, 'json'), 'share')).resolves.toBe('share-failed');
    vi.stubGlobal('navigator', { canShare: () => false });
    await expect(deliverFile(exportFile(files, 'json'), 'share')).resolves.toBe('downloaded');
    expect(click).toHaveBeenCalledTimes(2);
  });

  it("mode = 'download'（Mac）不调用 share", async () => {
    const click = vi.fn();
    stubDom(click);
    const share = vi.fn();
    vi.stubGlobal('navigator', { share, canShare: () => true });
    await expect(deliverFile(exportFile(files, 'csv'), 'download')).resolves.toBe('downloaded');
    expect(share).not.toHaveBeenCalled();
    expect(click).toHaveBeenCalledTimes(1);
  });
});

/** Node 环境里没有 DOM：给 downloadFile 用的最小桩 */
function stubDom(click: () => void) {
  const a = { click, remove: () => {}, href: '', download: '' };
  vi.stubGlobal('document', { createElement: () => a, body: { appendChild: () => {} } });
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
}

describe('F7：恢复服务器备份（schema 2，无 raw）', () => {
  const srv = (p: object) => ({
    id: 'T1',
    type: 'expense',
    amount_cents: 100,
    category_id: 'cat_exp_food',
    occurred_at: 1,
    note: '服务器版',
    channel: null,
    exclude_from_stats: 0,
    source: 'wechat',
    external_id: 'W1',
    counterparty: null,
    raw_channel: null,
    refund_of: null,
    import_batch_id: null,
    created_at: 1,
    updated_at: 10,
    deleted_at: null,
    device_id: 'server-backup',
    ...p,
  });
  it('服务器版本更新时覆盖字段，但保留本机 raw（B1）', async () => {
    await db.transactions.put({ ...srv({ note: '本机', updated_at: 5, device_id: 'ME' }), raw: '原始行' } as never);
    const r = await restoreBackup({
      app: 'jizhang',
      schema: 2,
      origin: 'cron',
      server: { seq: 9 },
      transactions: [srv({})],
    });
    expect(r.updated).toBe(1);
    expect(await db.transactions.get('T1')).toMatchObject({ note: '服务器版', raw: '原始行' });
  });
  it('本机没有这条：写入，raw 为空', async () => {
    await restoreBackup({ app: 'jizhang', schema: 2, transactions: [srv({})] });
    expect((await db.transactions.get('T1'))?.raw ?? null).toBeNull();
  });
  it('LWW 平局：updated_at 相同按 device_id 字典序（与服务端一致）', async () => {
    await db.transactions.put({ ...srv({ note: '本机', device_id: 'AAA' }), raw: null } as never);
    expect(
      (await restoreBackup({ app: 'jizhang', schema: 2, transactions: [srv({ device_id: 'ZZZ' })] })).updated,
    ).toBe(1);
    expect(
      (await restoreBackup({ app: 'jizhang', schema: 2, transactions: [srv({ device_id: 'BBB', note: 'x' })] }))
        .unchanged,
    ).toBe(1);
  });
});

describe('deliverMessage（BUG-M3-04：按真实结果提示）', () => {
  it('分享失败不说“已下载”，并给重试入口', () => {
    const m = deliverMessage('share-failed', 'CSV')!;
    expect(m.text).toContain('分享未完成，已改为下载 CSV');
    expect(m.text).not.toMatch(/^已下载/);
    expect(m.retry).toBe(true);
  });
  it('分享成功 / 直接下载 / 取消', () => {
    expect(deliverMessage('shared', 'JSON')).toEqual({ text: '已导出 JSON', retry: false });
    expect(deliverMessage('downloaded', 'JSON')).toEqual({ text: '已开始下载 JSON', retry: false });
    expect(deliverMessage('cancelled', 'JSON')).toBeNull();
  });
});

describe('恢复文件大小上限 5 MB（SEC-05 / PM）', () => {
  it('超过 5 MB：读取前就拒绝，不调用 text()', async () => {
    const text = vi.fn();
    const big = { size: MAX_RESTORE_BYTES + 1, text } as unknown as Blob;
    await expect(readBackupFile(big)).rejects.toThrow('文件超过 5 MB');
    expect(text).not.toHaveBeenCalled();
  });
  it('上限与共享常量一致：5,242,880 字节（@jizhang/schema/limits）', async () => {
    const { MAX_BACKUP_FILE_BYTES } = await import('@jizhang/schema/limits');
    expect(MAX_RESTORE_BYTES).toBe(MAX_BACKUP_FILE_BYTES);
    expect(MAX_RESTORE_BYTES).toBe(5_242_880);
  });
  it('边界：正好 5,242,880 字节的文件通过，多 1 字节就拒绝且不读取', async () => {
    const json = '{"app":"jizhang","schema":2}';
    // 真实大小的 Blob：合法 JSON 后面用空白补到正好上限（JSON.parse 允许尾部空白）
    const exact = new Blob([json, ' '.repeat(MAX_RESTORE_BYTES - json.length)]);
    expect(exact.size).toBe(5_242_880);
    await expect(readBackupFile(exact)).resolves.toEqual({ app: 'jizhang', schema: 2 });
    const over = new Blob([json, ' '.repeat(MAX_RESTORE_BYTES - json.length + 1)]);
    expect(over.size).toBe(5_242_881);
    const text = vi.spyOn(over, 'text');
    await expect(readBackupFile(over)).rejects.toThrow('文件超过 5 MB');
    expect(text).not.toHaveBeenCalled();
  });
  it('小文件照常解析；不是 JSON 给中文错误', async () => {
    await expect(readBackupFile(new Blob(['{"app":"jizhang","schema":2}']))).resolves.toEqual({
      app: 'jizhang',
      schema: 2,
    });
    await expect(readBackupFile(new Blob(['not json']))).rejects.toThrow('文件不是有效的 JSON');
  });
});

describe('BUG-M3-02 / SEC-02：恢复用 shared/schema 逐条校验', () => {
  const NOW = Date.parse('2026-11-30T12:00:00+08:00');
  const good = (id: string, p: object = {}) => ({
    id,
    type: 'expense',
    amount_cents: 1000,
    category_id: 'cat_exp_food',
    occurred_at: NOW - 60_000,
    note: '',
    channel: null,
    exclude_from_stats: 0,
    source: 'manual',
    external_id: null,
    counterparty: null,
    raw_channel: null,
    refund_of: null,
    import_batch_id: null,
    created_at: NOW - 60_000,
    updated_at: NOW - 60_000,
    deleted_at: null,
    device_id: 'OTHER',
    ...p,
  });
  beforeEach(() => vi.spyOn(Date, 'now').mockReturnValue(NOW));
  afterEach(() => vi.restoreAllMocks());

  it('坏行跳过、好行照常导入，提示“导入 N 条，跳过 M 条”', async () => {
    const r = await restoreBackup({
      app: 'jizhang',
      schema: 2,
      transactions: [
        good('01GOOD00000000000000000001'),
        good('01BAD000000000000000000001', { amount_cents: 12.5 }),
        good('01BAD000000000000000000002', { amount_cents: '35' }),
        good('01BAD000000000000000000003', { type: 'gift' }),
        good('01BAD000000000000000000004', { note: 'x'.repeat(201) }),
        good('01BAD000000000000000000005', { updated_at: 9e15 }),
        good('01BAD000000000000000000006', { updated_at: NOW + 6 * 60_000 }),
        null,
        { amount_cents: 1 },
      ],
    });
    expect(r).toMatchObject({ added: 1, updated: 0, skipped: 8 });
    expect(await db.transactions.count()).toBe(1);
    expect(restoreMessage(r)).toBe('已恢复：导入 1 条（新增 1 条，更新 0 条），跳过 8 条');
  });

  it('剥离未知字段（含自带的 __proto__ / constructor）', async () => {
    const row = JSON.parse(
      JSON.stringify(good('01GOOD00000000000000000002')).replace('{', '{"__proto__":{"polluted":1},"evil":"x",'),
    );
    await restoreBackup({ app: 'jizhang', schema: 2, transactions: [row] });
    const t = (await db.transactions.get('01GOOD00000000000000000002')) as unknown as Record<string, unknown>;
    expect(Object.keys(t)).not.toContain('evil');
    expect(Object.prototype.hasOwnProperty.call(t, '__proto__')).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it.each([
    ['schema 为 NaN', { app: 'jizhang', schema: NaN }, '不是记账 App'],
    ['schema 为小数', { app: 'jizhang', schema: 1.5 }, '不是记账 App'],
    ['schema 为 "2"', { app: 'jizhang', schema: '2' }, '不是记账 App'],
    ['表不是数组', { app: 'jizhang', schema: 2, transactions: {} }, '备份文件结构不对'],
    ['未来版本', { app: 'jizhang', schema: 3 }, '版本比 App 新'],
  ])('%s → 中文错误，不写入', async (_n, data, msg) => {
    await expect(restoreBackup(data)).rejects.toThrow(msg);
    expect(await db.transactions.count()).toBe(0);
  });

  it('本机 raw 不被备份里的 null 覆盖', async () => {
    await db.transactions.put({ ...good('01GOOD00000000000000000003', { updated_at: 1 }), raw: '原始行' } as never);
    const r = await restoreBackup({ app: 'jizhang', schema: 2, transactions: [good('01GOOD00000000000000000003')] });
    expect(r.updated).toBe(1);
    expect((await db.transactions.get('01GOOD00000000000000000003'))?.raw).toBe('原始行');
  });

  describe('系统分类不能被覆盖或删除', () => {
    const sys = async () => (await db.categories.filter((c) => c.is_system === 1).first())!;
    it('备份想删除 / 改名系统分类：跳过并计入“跳过”', async () => {
      const c = await sys();
      const r = await restoreBackup({
        app: 'jizhang',
        schema: 2,
        categories: [{ ...c, name: '被改了', deleted_at: NOW - 1000, updated_at: NOW - 1000, device_id: 'EVIL' }],
      });
      expect(r).toMatchObject({ updated: 0, skipped: 1 });
      expect(r.rejected[0]?.reason).toContain('系统分类');
      expect(await db.categories.get(c.id)).toEqual(c);
    });
    it('把系统分类改成 is_system = 0 再删也不行', async () => {
      const c = await sys();
      await restoreBackup({
        app: 'jizhang',
        schema: 2,
        categories: [{ ...c, is_system: 0, deleted_at: NOW - 1, updated_at: NOW - 1, device_id: 'EVIL' }],
      });
      expect(await db.categories.get(c.id)).toEqual(c);
    });
    it('同一份种子（往返恢复）不算坏行', async () => {
      const c = await sys();
      const r = await restoreBackup({ app: 'jizhang', schema: 2, categories: [c] });
      expect(r).toMatchObject({ skipped: 0, unchanged: 1 });
    });
    it('备份不能新增系统分类', async () => {
      const c = await sys();
      const r = await restoreBackup({
        app: 'jizhang',
        schema: 2,
        categories: [{ ...c, id: 'cat_fake_sys', name: '假系统', updated_at: NOW - 1, created_at: NOW - 1 }],
      });
      expect(r.skipped).toBe(1);
      expect(await db.categories.get('cat_fake_sys')).toBeUndefined();
    });
  });
});
