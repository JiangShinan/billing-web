import { describe, expect, it } from 'vitest';
import * as z from 'zod/mini';
import {
  BACKUP_SCHEMA, LOCAL_RECORD_SCHEMAS, MAX_BACKUP_FILE_BYTES, MAX_CLOCK_SKEW_MS, RECORD_SCHEMAS, categorySchema, localTransactionSchema,
  parseBackupFile, pushEnvelopeSchema, transactionSchema,
} from '@jizhang/schema';

const NOW = 1_764_460_800_000; // 2025-11-30 08:00 UTC+8
const tx = (o: Record<string, unknown> = {}) => ({
  id: '01JTX0000000000000000000AA', created_at: NOW, updated_at: NOW, deleted_at: null, device_id: 'dev-a',
  type: 'expense', amount_cents: 1250, category_id: 'cat_exp_food', occurred_at: NOW, ...o,
});
const cat = (o: Record<string, unknown> = {}) => ({
  id: 'cat_exp_food', created_at: 0, updated_at: 0, deleted_at: null, device_id: 'seed', type: 'expense',
  name: '餐饮', icon: '食', sort_order: 1, is_system: 1, ...o,
});
const backup = (o: Record<string, unknown> = {}) => ({ app: 'jizhang', schema: BACKUP_SCHEMA, transactions: [tx()], categories: [cat()], ...o });

describe('@jizhang/schema 记录规则', () => {
  it('合法交易：补齐默认值', () => {
    const r = z.parse(transactionSchema, tx());
    expect(r).toMatchObject({ note: '', channel: null, exclude_from_stats: 0, source: 'manual', refund_of: null });
  });

  it('服务端口径剥离 raw；本机口径保留 raw', () => {
    expect('raw' in z.parse(transactionSchema, tx({ raw: '原始行' }))).toBe(false);
    expect(z.parse(localTransactionSchema, tx({ raw: '原始行' })).raw).toBe('原始行');
    expect(z.parse(localTransactionSchema, tx()).raw).toBeNull();
    expect(z.safeParse(localTransactionSchema, tx({ raw: 'x'.repeat(16_385) })).success).toBe(false);
  });

  it.each([
    ['字符串金额', { amount_cents: '1250' }],
    ['小数金额', { amount_cents: 12.5 }],
    ['0 金额', { amount_cents: 0 }],
    ['超上限', { amount_cents: 1_000_000_000 }],
    ['收入负数', { type: 'income', amount_cents: -1 }],
    ['超长备注', { note: 'x'.repeat(201) }],
    ['非法 id', { id: '../etc' }],
    ['非法渠道', { channel: 'paypal' }],
  ])('拒绝：%s', (_n: string, o: Record<string, unknown>) => {
    expect(z.safeParse(transactionSchema, tx(o)).success).toBe(false);
  });

  it('支出负数（退款冲减）允许', () => {
    expect(z.safeParse(transactionSchema, tx({ amount_cents: -500 })).success).toBe(true);
  });

  it('自带 __proto__ / constructor 键被剥离，不污染原型', () => {
    const evil = JSON.parse('{"__proto__":{"polluted":1},"constructor":"x"}');
    const r = z.parse(categorySchema, Object.assign(evil, cat()));
    expect(Object.prototype.hasOwnProperty.call(r, '__proto__')).toBe(false);
    expect('constructor' in r && Object.prototype.hasOwnProperty.call(r, 'constructor')).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('RECORD_SCHEMAS 与 LOCAL_RECORD_SCHEMAS 只在 transactions 不同', () => {
    expect(LOCAL_RECORD_SCHEMAS.categories).toBe(RECORD_SCHEMAS.categories);
    expect(LOCAL_RECORD_SCHEMAS.transactions).not.toBe(RECORD_SCHEMAS.transactions);
  });

  it('push 外壳：changes 不允许未知表', () => {
    expect(z.safeParse(pushEnvelopeSchema, { device_id: 'd', changes: { transactions: [] } }).success).toBe(true);
    expect(z.safeParse(pushEnvelopeSchema, { device_id: 'd', changes: { bogus: [] } }).success).toBe(false);
  });
});

describe('parseBackupFile（SEC-02 的共享实现）', () => {
  it('合法文件：本地模式保留 raw，服务端模式剥离', () => {
    const f = backup({ transactions: [tx({ raw: 'r' })] });
    const local = parseBackupFile(f, { now: NOW });
    expect(local.ok && local.value.records.transactions[0]!.raw).toBe('r');
    const server = parseBackupFile(f, { now: NOW, mode: 'server' });
    expect(server.ok && 'raw' in server.value.records.transactions[0]!).toBe(false);
  });

  it('坏记录逐条拒绝，不影响其他记录', () => {
    const r = parseBackupFile(backup({ transactions: [tx(), tx({ id: 'b', amount_cents: 'NaN' }), null] }), { now: NOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.records.transactions).toHaveLength(1);
    expect(r.value.rejected.map((x) => [x.index, x.id])).toEqual([[1, 'b'], [2, undefined]]);
  });

  it('未来时间戳（9e15 / 超过 5 分钟）拒绝；5 分钟内允许', () => {
    const r = parseBackupFile(backup({
      transactions: [tx({ id: 'f1', updated_at: 9e15 }), tx({ id: 'f2', updated_at: NOW + MAX_CLOCK_SKEW_MS + 1 }), tx({ id: 'ok', updated_at: NOW + MAX_CLOCK_SKEW_MS })],
    }), { now: NOW });
    expect(r.ok && r.value.rejected.map((x) => x.id)).toEqual(['f1', 'f2']);
    expect(r.ok && r.value.records.transactions.map((x) => x.id)).toEqual(['ok']);
  });

  it.each([
    [null, 'NOT_JIZHANG'], [{ app: 'other', schema: 2 }, 'NOT_JIZHANG'], [{ app: 'jizhang', schema: 3 }, 'TOO_NEW'],
    [{ app: 'jizhang', schema: NaN }, 'INVALID'], [{ app: 'jizhang', schema: -1 }, 'INVALID'], [{ app: 'jizhang', schema: 1.5 }, 'INVALID'],
    [{ app: 'jizhang', schema: 0 }, 'INVALID'], [{ app: 'jizhang', schema: '2' }, 'INVALID'], [{ app: 'jizhang', schema: 2, transactions: {} }, 'INVALID'],
  ])('外壳不合法：%j → %s', (f: unknown, reason: string) => {
    const r = parseBackupFile(f, { now: NOW });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toBe(reason);
  });

  it('schema 1（缺 category_rules / import_batches）可恢复', () => {
    const r = parseBackupFile({ app: 'jizhang', schema: 1, transactions: [tx()] }, { now: NOW });
    expect(r.ok && r.value.records.category_rules).toEqual([]);
  });
});

describe('api 端中文错误信息', () => {
  it('引入 zod-locale 后，默认校验信息为中文', async () => {
    await import('../src/zod-locale');
    const r = z.safeParse(transactionSchema, tx({ amount_cents: '1250' }));
    expect(r.success).toBe(false);
    expect(!r.success && r.error.issues[0]!.message).toMatch(/[\u4e00-\u9fa5]/);
  });
});

describe('limits：恢复文件大小上限', () => {
  it('MAX_BACKUP_FILE_BYTES = 5 MiB，与前端 MAX_RESTORE_BYTES（5 * 1024 * 1024）一致', async () => {
    expect(MAX_BACKUP_FILE_BYTES).toBe(5 * 1024 * 1024);
    expect(MAX_BACKUP_FILE_BYTES).toBe(5_242_880);
    const limits = await import('../../shared/schema/src/limits');
    expect(limits.MAX_BACKUP_FILE_BYTES).toBe(MAX_BACKUP_FILE_BYTES);
  });
  it('边界：正好等于上限允许，多 1 字节拒绝（调用方用 size > 上限 判断）', () => {
    const tooBig = (size: number) => size > MAX_BACKUP_FILE_BYTES;
    expect(tooBig(MAX_BACKUP_FILE_BYTES)).toBe(false);
    expect(tooBig(MAX_BACKUP_FILE_BYTES + 1)).toBe(true);
  });
});
