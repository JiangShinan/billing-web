import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeKey, mockJwks, pullReq, pushReq, token, tx, idem, type KeySet } from './helpers';
import { MAX_PUSH_RECORDS } from '../src/schema';

let key: KeySet;
let uid = 0;
let jwt: string;
beforeAll(async () => { key = await makeKey('k1'); });
beforeEach(async () => {
  vi.restoreAllMocks(); mockJwks([key]);
  jwt = await token(key, { sub: `user-${Date.now()}-${uid++}` }); // 每个用例独立用户，互不干扰
});

interface PullBody { changes: { transactions: Record<string, unknown>[]; categories: unknown[]; budgets: unknown[] }; next_cursor: string; has_more: boolean }
interface PushBody { accepted: { id: string }[]; conflicts: { id: string; server_record: Record<string, unknown> }[]; rejected: { id: string; code: string; existing_id?: string }[] }
const push = async (j: string, changes: Record<string, unknown[]>, extra: Record<string, unknown> = {}, k?: string) => pushReq(j, { device_id: 'DEV_A', changes, ...extra }, k);
const pullAll = async (j: string, cursor?: string | null) => (await pullReq(j, cursor)).json<PullBody>();

describe('/sync push & pull', () => {
  it('推送后首次全量拉取得到同样的记录（字段与前端一致，不含内部列）', async () => {
    const r = await push(jwt, { transactions: [tx('T1')], categories: [{ id: 'cat_exp_food', type: 'expense', name: '餐饮', icon: '餐', color: null, sort_order: 0, hidden: 0, is_system: 0, created_at: 0, updated_at: 0, deleted_at: null, device_id: 'DEV_A' }], budgets: [{ id: 'B1', category_id: null, amount_cents: 500000, effective_from: '2026-11', created_at: 1, updated_at: 1, deleted_at: null, device_id: 'DEV_A' }] });
    expect(r.status).toBe(200);
    const b = await r.json<PushBody>();
    expect(b.accepted.map((a) => a.id).sort()).toEqual(['B1', 'T1', 'cat_exp_food']);
    const p = await pullAll(jwt);
    expect(p.changes.transactions).toEqual([tx('T1')]);
    expect(p.changes.categories).toHaveLength(1);
    expect(p.changes.budgets).toHaveLength(1);
    expect(p.changes.transactions[0]).not.toHaveProperty('user_id');
    expect(p.changes.transactions[0]).not.toHaveProperty('server_seq');
  });

  it('raw（原始账单行）只留本地：推送带 raw 被忽略，不入库，也不在拉取 / 冲突结果里返回', async () => {
    const { env } = await import('cloudflare:test');
    const withRaw = { ...tx('RAW1', { source: 'wechat', external_id: 'W-RAW-1' }), raw: '{"交易单号":"W-RAW-1","商品":"敏感原文"}' };
    const r = await (await push(jwt, { transactions: [withRaw] })).json<PushBody>();
    expect(r.accepted.map((a) => a.id)).toEqual(['RAW1']);
    const cols = await env.DB.prepare("SELECT name FROM pragma_table_info('transactions')").all<{ name: string }>();
    expect(cols.results.map((c) => c.name)).not.toContain('raw');
    const p = await pullAll(jwt);
    expect(p.changes.transactions[0]).not.toHaveProperty('raw');
    expect(JSON.stringify(p)).not.toContain('敏感原文');
    const stale = await (await push(jwt, { transactions: [{ ...withRaw, updated_at: withRaw.updated_at - 1 }] })).json<PushBody>();
    expect(stale.conflicts[0]!.server_record).not.toHaveProperty('raw');
  });

  it('同步范围（F8）：budgets 同步；settings / budget_alerts 不是可同步表，推送会被整批拒绝', async () => {
    const b = { id: 'B9', category_id: 'cat_exp_food', amount_cents: 80000, effective_from: '2026-12', created_at: 1, updated_at: 1, deleted_at: null, device_id: 'DEV_A' };
    expect((await (await push(jwt, { budgets: [b] })).json<PushBody>()).accepted.map((a) => a.id)).toEqual(['B9']);
    expect((await pullAll(jwt)).changes.budgets).toEqual([b]);
    expect((await push(jwt, { settings: [{ key: 'last_channel', value: 'wechat', updated_at: 1 }] })).status).toBe(400);
    expect((await push(jwt, { budget_alerts: [{ month: '2026-12', budget_key: 'total', threshold: 80 }] })).status).toBe(400);
  });

  it('分类规则与导入批次（迁移 0002 新表）可同步', async () => {
    const t = 1_764_480_000_000;
    const rule = { id: 'R1', keyword: '瑞幸', match_field: 'counterparty', category_id: 'cat_exp_food', priority: 10, hit_count: 3, created_at: t, updated_at: t, deleted_at: null, device_id: 'DEV_A' };
    const batch = { id: 'IB1', source: 'alipay', file_name: 'alipay_2026-11.csv', period_start: t - 1, period_end: t, count_new: 10, count_dup: 2, count_skipped: 1, count_pending: 0, imported_at: t, reverted_at: null, created_at: t, updated_at: t, deleted_at: null, device_id: 'DEV_A' };
    const r = await (await push(jwt, { category_rules: [rule], import_batches: [batch] })).json<PushBody>();
    expect(r.accepted).toHaveLength(2);
    const p = await pullAll(jwt) as unknown as { changes: Record<string, unknown[]> };
    expect(p.changes.category_rules).toEqual([rule]);
    expect(p.changes.import_batches).toEqual([batch]);
  });

  it('用户隔离：A 的数据 B 拉不到，B 也无法覆盖 A 的同 id 记录', async () => {
    const jwtB = await token(key, { sub: `other-${uid++}` });
    await push(jwt, { transactions: [tx('SAME', { note: 'A的' })] });
    expect((await pullAll(jwtB)).changes.transactions).toEqual([]);
    await push(jwtB, { transactions: [tx('SAME', { note: 'B的', updated_at: 9e12 / 10 })] });
    const a = await pullAll(jwt);
    expect(a.changes.transactions[0]!.note).toBe('A的');
    const b = await pullAll(jwtB);
    expect(b.changes.transactions[0]!.note).toBe('B的');
  });

  it('增量游标：只返回游标之后的变更；分页 has_more；无变更时游标不倒退', async () => {
    await push(jwt, { transactions: [tx('T1'), tx('T2'), tx('T3')] });
    const p1 = await (await pullReq(jwt, null, 2)).json<PullBody>();
    expect(p1.changes.transactions.map((t) => t.id)).toEqual(['T1', 'T2']);
    expect(p1.has_more).toBe(true);
    const p2 = await (await pullReq(jwt, p1.next_cursor, 2)).json<PullBody>();
    expect(p2.changes.transactions.map((t) => t.id)).toEqual(['T3']);
    expect(p2.has_more).toBe(false);
    const p3 = await pullAll(jwt, p2.next_cursor);
    expect(p3.changes.transactions).toEqual([]);
    expect(p3.next_cursor).toBe(p2.next_cursor);
    // 修改 T1 后，只增量返回 T1
    await push(jwt, { transactions: [tx('T1', { note: '改', updated_at: tx('T1').updated_at + 1 })] });
    const p4 = await pullAll(jwt, p3.next_cursor);
    expect(p4.changes.transactions.map((t) => [t.id, t.note])).toEqual([['T1', '改']]);
  });

  it('非法游标 → 400 CURSOR_INVALID；limit 越界 → 400', async () => {
    expect((await pullReq(jwt, 'garbage!!')).status).toBe(400);
    expect((await pullReq(jwt, null, 5000)).status).toBe(400);
  });

  it('LWW：较新 updated_at 胜；旧版本推送返回 conflicts 并附服务端版本', async () => {
    const base = tx('T1');
    await push(jwt, { transactions: [{ ...base, note: '新', updated_at: base.updated_at + 1000, device_id: 'DEV_B' }] });
    const r = await (await push(jwt, { transactions: [{ ...base, note: '旧', updated_at: base.updated_at + 500 }] })).json<PushBody>();
    expect(r.accepted).toEqual([]);
    expect(r.conflicts[0]!.server_record).toMatchObject({ id: 'T1', note: '新', device_id: 'DEV_B' });
    expect((await pullAll(jwt)).changes.transactions[0]!.note).toBe('新');
  });

  it('LWW 平局规则：updated_at 相同，device_id 字典序大者胜（与到达顺序无关）', async () => {
    const t = tx('T1');
    await push(jwt, { transactions: [{ ...t, note: 'B', device_id: 'DEV_B' }] });
    const r = await (await push(jwt, { transactions: [{ ...t, note: 'A', device_id: 'DEV_A' }] })).json<PushBody>();
    expect(r.conflicts).toHaveLength(1);
    await push(jwt, { transactions: [{ ...t, note: 'C', device_id: 'DEV_C' }] });
    expect((await pullAll(jwt)).changes.transactions[0]).toMatchObject({ note: 'C', device_id: 'DEV_C' });
  });

  it('软删除传播：墓碑推送后其他设备增量拉到 deleted_at；撤销删除同样传播', async () => {
    const t = tx('T1');
    await push(jwt, { transactions: [t] });
    const c0 = (await pullAll(jwt)).next_cursor;
    await push(jwt, { transactions: [{ ...t, deleted_at: t.updated_at + 10, updated_at: t.updated_at + 10 }] });
    const p1 = await pullAll(jwt, c0);
    expect(p1.changes.transactions[0]).toMatchObject({ id: 'T1', deleted_at: t.updated_at + 10 });
    // 旧设备带着未删除的旧版本推送，不能“复活”
    const stale = await (await push(jwt, { transactions: [{ ...t, note: '旧设备' }] })).json<PushBody>();
    expect(stale.conflicts[0]!.server_record.deleted_at).toBe(t.updated_at + 10);
    // 撤销删除（更新的 updated_at）
    await push(jwt, { transactions: [{ ...t, deleted_at: null, updated_at: t.updated_at + 20 }] });
    const p2 = await pullAll(jwt, p1.next_cursor);
    expect(p2.changes.transactions[0]).toMatchObject({ id: 'T1', deleted_at: null });
  });

  it('幂等重放：同一 Idempotency-Key 重放返回相同响应且不重复推进游标；同键异体 → 422', async () => {
    const k = idem();
    const body = { transactions: [tx('T1')] };
    const r1 = await push(jwt, body, {}, k);
    const t1 = await r1.text();
    const c1 = (await pullAll(jwt)).next_cursor;
    const r2 = await push(jwt, body, {}, k);
    expect(r2.headers.get('idempotent-replayed')).toBe('true');
    expect(await r2.text()).toBe(t1);
    expect((await pullAll(jwt)).next_cursor).toBe(c1);
    const r3 = await push(jwt, { transactions: [tx('T2')] }, {}, k);
    expect(r3.status).toBe(422);
    // 换新键重放同一记录：记录级 LWW 本身也是幂等的（accepted，不产生冲突）
    const r4 = await (await push(jwt, body)).json<PushBody>();
    expect(r4.accepted.map((a) => a.id)).toEqual(['T1']);
    expect((await pullAll(jwt, c1)).changes.transactions).toEqual([]);
  });

  it('缺少 Idempotency-Key → 400', async () => {
    const { call } = await import('./helpers');
    const r = await call('/api/v1/sync/push', { method: 'POST', jwt, body: '{}', headers: { 'content-type': 'application/json' } });
    expect(r.status).toBe(400);
  });

  it('单条校验：非法记录与时钟超前记录单独拒绝，其他照常写入', async () => {
    const r = await (await push(jwt, { transactions: [
      tx('OK1'),
      tx('BAD1', { amount_cents: 1.5 }),
      tx('BAD2', { type: 'income', amount_cents: -100 }),
      tx('SKEW', { updated_at: Date.now() + 60 * 60_000 }),
    ] })).json<PushBody>();
    expect(r.accepted.map((a) => a.id)).toEqual(['OK1']);
    expect(Object.fromEntries(r.rejected.map((x) => [x.id, x.code]))).toEqual({ BAD1: 'INVALID_RECORD', BAD2: 'INVALID_RECORD', SKEW: 'CLOCK_SKEW' });
  });

  it('退款冲减负数金额允许（支出类型）', async () => {
    const r = await (await push(jwt, { transactions: [tx('R1', { amount_cents: -1200, source: 'wechat', external_id: 'W123#refund' })] })).json<PushBody>();
    expect(r.accepted).toHaveLength(1);
  });

  it(`批量上限：超过 ${MAX_PUSH_RECORDS} 条 → 413`, async () => {
    const many = Array.from({ length: MAX_PUSH_RECORDS + 1 }, (_, i) => tx(`M${i}`));
    expect((await push(jwt, { transactions: many })).status).toBe(413);
    const ok = await (await push(jwt, { transactions: many.slice(0, MAX_PUSH_RECORDS) })).json<PushBody>();
    expect(ok.accepted).toHaveLength(MAX_PUSH_RECORDS);
  });

  it('导入去重：同来源同交易单号的第二条记录被拒并告知已存在 id；整批撤销（软删除）后可重新导入', async () => {
    await push(jwt, { transactions: [tx('I1', { source: 'wechat', external_id: 'W001' })] });
    const r = await (await push(jwt, { transactions: [tx('I2', { source: 'wechat', external_id: 'W001', device_id: 'DEV_B' })] })).json<PushBody>();
    expect(r.rejected[0]).toMatchObject({ id: 'I2', code: 'DUPLICATE_EXTERNAL_ID', existing_id: 'I1' });
    await push(jwt, { transactions: [tx('I1', { source: 'wechat', external_id: 'W001', deleted_at: 2e12 - 1, updated_at: Date.now() })] });
    const r2 = await (await push(jwt, { transactions: [tx('I3', { source: 'wechat', external_id: 'W001' })] })).json<PushBody>();
    expect(r2.accepted.map((a) => a.id)).toEqual(['I3']);
  });

  it('epoch 变化（覆盖式恢复后）：旧游标拉取/推送 → 409 CURSOR_RESET', async () => {
    const { env } = await import('cloudflare:test');
    await push(jwt, { transactions: [tx('T1')] });
    const c = (await pullAll(jwt)).next_cursor;
    const me = await (await (await import('./helpers')).call('/api/v1/me', { jwt })).json<{ user_id: string }>();
    await env.DB.prepare('UPDATE user_state SET epoch = epoch + 1 WHERE user_id = ?').bind(me.user_id).run();
    const p = await pullReq(jwt, c);
    expect(p.status).toBe(409);
    expect((await p.json<{ error: { code: string } }>()).error.code).toBe('CURSOR_RESET');
    expect((await push(jwt, { transactions: [tx('T2')] }, { cursor: c })).status).toBe(409);
    expect((await pullReq(jwt, null)).status).toBe(200);
  });
});
