import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env, createExecutionContext, createScheduledController } from 'cloudflare:test';
import worker from '../src/index';
import { backupKey, gunzip, runDailyBackup } from '../src/backup';
import { COLS, buildRestoreSql } from '../src/restore';
import { COLUMNS } from '../src/tables';
import { makeKey, mockJwks, pullReq, pushReq, token, tx, type KeySet } from './helpers';

let key: KeySet;
let SUB = '';
let jwt: string;
let n = 0;
beforeAll(async () => { key = await makeKey('k1'); });
beforeEach(async () => { vi.restoreAllMocks(); mockJwks([key]); SUB = `user-backup-${Date.now()}-${n++}`; jwt = await token(key, { sub: SUB }); });

describe('R2 每日备份与恢复', () => {
  it('Cron 触发后写入 R2：gzip JSON，与前端 Backup 格式兼容，含墓碑与元数据', async () => {
    await pushReq(jwt, { device_id: 'DEV_A', changes: { transactions: [tx('T1'), tx('T2', { deleted_at: 1, updated_at: tx('T2').updated_at + 5 })] } });
    const now = Date.now();
    await worker.scheduled(createScheduledController({ scheduledTime: now, cron: '0 19 * * *' }), env, createExecutionContext());
    const obj = await env.BACKUPS.get(backupKey(SUB, now));
    expect(obj).not.toBeNull();
    expect(obj!.customMetadata).toMatchObject({ schema: '2', transactions: '2', category_rules: '0', import_batches: '0' });
    const backup = JSON.parse(await gunzip(await obj!.arrayBuffer()));
    expect(backup).toMatchObject({ app: 'jizhang', schema: 2, server: { user_id: SUB }, category_rules: [], import_batches: [] });
    expect(backup.transactions.map((t: { id: string }) => t.id).sort()).toEqual(['T1', 'T2']);
    expect(backup.transactions.find((t: { id: string }) => t.id === 'T2').deleted_at).toBe(1);
    expect(backup.transactions[0]).not.toHaveProperty('user_id');
    expect(backup.transactions[0]).not.toHaveProperty('raw');
  });

  it('保留策略：删除 30 天前的备份，保留近期的；清理 7 天前的幂等日志', async () => {
    await pushReq(jwt, { device_id: 'DEV_A', changes: { transactions: [tx('T1')] } });
    const now = Date.now();
    const old = backupKey(SUB, now - 31 * 86_400_000);
    const recent = backupKey(SUB, now - 29 * 86_400_000);
    await env.BACKUPS.put(old, 'x');
    await env.BACKUPS.put(recent, 'y');
    await env.DB.prepare("INSERT INTO push_log VALUES (?, 'oldkey', 'h', '{}', ?)").bind(SUB, now - 8 * 86_400_000).run();
    const r = await runDailyBackup(env, now);
    expect(r.deleted).toContain(old);
    expect(await env.BACKUPS.head(old)).toBeNull();
    expect(await env.BACKUPS.head(recent)).not.toBeNull();
    expect(r.pushLogPurged).toBeGreaterThanOrEqual(1);
  });

  it('恢复演练（replace）：从 R2 备份生成 SQL 执行 → 数据回到备份时刻，epoch+1，旧游标 409，全量拉取一致', async () => {
    await pushReq(jwt, { device_id: 'DEV_A', changes: { transactions: [tx('T1'), tx('T2')] } });
    const now = Date.now();
    await runDailyBackup(env, now);
    const cursor = (await (await pullReq(jwt)).json<{ next_cursor: string }>()).next_cursor;
    // 事故：T1 被误删、T2 被写坏、多出垃圾记录
    await pushReq(jwt, { device_id: 'BAD', changes: { transactions: [
      tx('T1', { deleted_at: now, updated_at: now }), tx('T2', { note: '坏数据', updated_at: now }), tx('JUNK'),
    ] } });
    const backup = JSON.parse(await gunzip(await (await env.BACKUPS.get(backupKey(SUB, now)))!.arrayBuffer()));
    const stmts = buildRestoreSql(backup, SUB, 'replace');
    await env.DB.batch(stmts.map((s) => env.DB.prepare(s)));
    expect((await pullReq(jwt, cursor)).status).toBe(409);
    const full = await (await pullReq(jwt)).json<{ changes: { transactions: Record<string, unknown>[] } }>();
    expect(full.changes.transactions.map((t) => [t.id, t.note, t.deleted_at]).sort()).toEqual([['T1', '午饭', null], ['T2', '午饭', null]]);
  });

  it('恢复（merge）：只补回缺失/更旧的记录，不覆盖更新的数据，不改 epoch', async () => {
    const now = Date.now();
    await pushReq(jwt, { device_id: 'DEV_A', changes: { transactions: [tx('T1', { note: '较新', updated_at: now })] } });
    const cursor = (await (await pullReq(jwt)).json<{ next_cursor: string }>()).next_cursor;
    const backup = { app: 'jizhang', schema: 1, transactions: [tx('T1', { note: '旧' }), tx('LOST')], categories: [], budgets: [] };
    await env.DB.batch(buildRestoreSql(backup, SUB, 'merge').map((s) => env.DB.prepare(s)));
    const inc = await (await pullReq(jwt, cursor)).json<{ changes: { transactions: Record<string, unknown>[] } }>();
    expect(inc.changes.transactions.map((t) => t.id)).toEqual(['LOST']);
  });

  it('恢复脚本的列清单与 Worker 列定义一致', () => {
    expect(COLS).toEqual(Object.fromEntries(Object.entries(COLUMNS).map(([k, v]) => [k, [...v]])));
  });

  it('恢复 SQL 对恶意字符串安全转义', () => {
    const sql = buildRestoreSql({ app: 'jizhang', schema: 1, transactions: [tx("X'); DROP TABLE transactions;--", { note: "a'b" })] }, SUB, 'merge');
    expect(sql.some((s) => s.includes("'X''); DROP TABLE transactions;--'"))).toBe(true);
    expect(() => buildRestoreSql({ app: 'x', schema: 1 }, SUB, 'merge')).toThrow();
  });
});
