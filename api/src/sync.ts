import { ApiError } from './errors';
import type { AuthUser, Env } from './env';
import { decodeCursor, encodeCursor } from './cursor';
import { log } from './log';
import {
  DEFAULT_PULL_LIMIT, MAX_CLOCK_SKEW_MS, MAX_PULL_LIMIT, MAX_PUSH_RECORDS, RECORD_SCHEMAS, pushEnvelopeSchema,
} from './schema';
import { COLUMNS, SYNC_TABLES, selectCols, upsertSql, type SyncTable } from './tables';

type Row = Record<string, unknown> & { id: string; updated_at: number; device_id: string; deleted_at: number | null };
interface UserState { seq: number; epoch: number }

export type RejectCode = 'INVALID_RECORD' | 'CLOCK_SKEW' | 'DUPLICATE_IN_BATCH' | 'DUPLICATE_EXTERNAL_ID';
export interface PushResponse {
  server_time: number;
  /** 服务端已是该版本（新写入或幂等重放），客户端可清除本地“待同步”标记 */
  accepted: { table: SyncTable; id: string; updated_at: number }[];
  /** 服务端版本更新（LWW 落败），客户端应以 server_record 覆盖本地 */
  conflicts: { table: SyncTable; id: string; server_record: Row }[];
  /** 单条被拒绝（不影响其他条），客户端保留待同步并展示错误 */
  rejected: { table: SyncTable; id: string | null; code: RejectCode; message: string; existing_id?: string }[];
}

async function getUserState(env: Env, userId: string): Promise<UserState> {
  const r = await env.DB.prepare('SELECT seq, epoch FROM user_state WHERE user_id = ?').bind(userId).first<UserState>();
  return r ?? { seq: 0, epoch: 1 };
}

/** 把 D1 行转成与前端一致的记录形状（去掉 user_id/server_* 内部列） */
function toRecord(table: SyncTable, r: Record<string, unknown>): Row {
  const out: Record<string, unknown> = {};
  for (const c of COLUMNS[table]) out[c] = r[c] ?? null;
  return out as Row;
}

// ───────────────────────────── pull ─────────────────────────────

export async function pull(env: Env, user: AuthUser, url: URL): Promise<Response> {
  const limitRaw = url.searchParams.get('limit');
  const limit = limitRaw === null ? DEFAULT_PULL_LIMIT : Number(limitRaw);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PULL_LIMIT) {
    throw new ApiError(400, 'VALIDATION_FAILED', `limit 必须是 1–${MAX_PULL_LIMIT} 的整数`);
  }
  const rawCursor = url.searchParams.get('cursor');

  // 一个 batch = 一个只读事务快照：user_state 与各表结果互相一致
  const stmts = [
    env.DB.prepare('SELECT seq, epoch FROM user_state WHERE user_id = ?').bind(user.id),
    ...SYNC_TABLES.map((t) =>
      env.DB.prepare(`SELECT ${selectCols(t)}, server_seq FROM ${t} WHERE user_id = ? AND server_seq > ? ORDER BY server_seq LIMIT ?`),
    ),
  ];
  const state0 = await getUserState(env, user.id);
  const cursor = rawCursor ? decodeCursor(rawCursor) : { epoch: state0.epoch, seq: 0 };
  if (cursor.epoch !== state0.epoch) {
    throw new ApiError(409, 'CURSOR_RESET', '服务端数据已整体恢复，请清空本地游标后全量同步', { epoch: state0.epoch });
  }
  const results = await env.DB.batch([
    stmts[0]!,
    ...stmts.slice(1).map((s) => s.bind(user.id, cursor.seq, limit + 1)),
  ]);
  const state = (results[0]!.results[0] as UserState | undefined) ?? { seq: 0, epoch: 1 };
  if (state.epoch !== cursor.epoch) throw new ApiError(409, 'CURSOR_RESET', '服务端数据已整体恢复，请全量同步', { epoch: state.epoch });
  if (cursor.seq > state.seq) throw new ApiError(400, 'CURSOR_INVALID', '游标超出服务端范围');

  const merged: { table: SyncTable; seq: number; row: Record<string, unknown> }[] = [];
  SYNC_TABLES.forEach((t, i) => {
    for (const row of results[i + 1]!.results as Record<string, unknown>[]) merged.push({ table: t, seq: row.server_seq as number, row });
  });
  merged.sort((a, b) => a.seq - b.seq);
  const page = merged.slice(0, limit);
  const hasMore = merged.length > limit;
  const nextSeq = hasMore ? page[page.length - 1]!.seq : Math.max(state.seq, cursor.seq);

  const changes: Record<SyncTable, Row[]> = { transactions: [], categories: [], budgets: [] };
  for (const p of page) changes[p.table].push(toRecord(p.table, p.row));

  log('sync.pull', { user: user.id, count: page.length, has_more: hasMore });
  return Response.json({
    server_time: Date.now(),
    changes,
    next_cursor: encodeCursor({ epoch: state.epoch, seq: nextSeq }),
    has_more: hasMore,
  });
}

// ───────────────────────────── push ─────────────────────────────

const enc = new TextEncoder();
async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const wins = (a: Row, b: Row) => a.updated_at > b.updated_at || (a.updated_at === b.updated_at && a.device_id > b.device_id);

export async function push(env: Env, user: AuthUser, bodyText: string, idemKey: string): Promise<Response> {
  const started = Date.now();
  const requestHash = await sha256Hex(bodyText);

  // 1) 幂等重放：同键同体 → 返回首次响应；同键异体 → 422
  const prior = await env.DB.prepare('SELECT request_hash, response FROM push_log WHERE user_id = ? AND key = ?')
    .bind(user.id, idemKey).first<{ request_hash: string; response: string }>();
  if (prior) {
    if (prior.request_hash !== requestHash) throw new ApiError(422, 'IDEMPOTENCY_KEY_REUSED', '同一 Idempotency-Key 不能用于不同的请求体');
    log('sync.push.replay', { user: user.id });
    return new Response(prior.response, { headers: { 'content-type': 'application/json', 'idempotent-replayed': 'true' } });
  }

  // 2) 信封校验
  let json: unknown;
  try { json = JSON.parse(bodyText); } catch { throw new ApiError(400, 'VALIDATION_FAILED', '请求体不是合法 JSON'); }
  const env0 = pushEnvelopeSchema.safeParse(json);
  if (!env0.success) throw new ApiError(400, 'VALIDATION_FAILED', '请求结构不合法', env0.error.issues.slice(0, 10));
  const envelope = env0.data;
  const total = SYNC_TABLES.reduce((n, t) => n + (envelope.changes[t]?.length ?? 0), 0);
  if (total > MAX_PUSH_RECORDS) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', `单次最多推送 ${MAX_PUSH_RECORDS} 条`, { max: MAX_PUSH_RECORDS });

  // 3) 覆盖式恢复检测：客户端游标的 epoch 落后 → 拒绝推送，避免旧数据覆盖恢复结果
  const state = await getUserState(env, user.id);
  if (envelope.cursor) {
    const c = decodeCursor(envelope.cursor);
    if (c.epoch !== state.epoch) throw new ApiError(409, 'CURSOR_RESET', '服务端数据已整体恢复，请先全量拉取', { epoch: state.epoch });
  }

  // 4) 单条校验、批内去重、时钟偏差
  const now = Date.now();
  const res: PushResponse = { server_time: now, accepted: [], conflicts: [], rejected: [] };
  const valid: Record<SyncTable, Row[]> = { transactions: [], categories: [], budgets: [] };
  for (const t of SYNC_TABLES) {
    const byId = new Map<string, Row>();
    for (const raw of envelope.changes[t] ?? []) {
      const p = RECORD_SCHEMAS[t].safeParse(raw);
      const rawId = typeof (raw as { id?: unknown })?.id === 'string' ? ((raw as { id: string }).id).slice(0, 64) : null;
      if (!p.success) {
        res.rejected.push({ table: t, id: rawId, code: 'INVALID_RECORD', message: p.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).slice(0, 3).join('; ') });
        continue;
      }
      const r = p.data as Row;
      if (r.updated_at > now + MAX_CLOCK_SKEW_MS) {
        res.rejected.push({ table: t, id: r.id, code: 'CLOCK_SKEW', message: '记录时间比服务器快超过 5 分钟，请校准设备时间' });
        continue;
      }
      const dup = byId.get(r.id);
      if (dup) {
        const [keep, drop] = wins(r, dup) ? [r, dup] : [dup, r];
        byId.set(r.id, keep);
        res.rejected.push({ table: t, id: drop.id, code: 'DUPLICATE_IN_BATCH', message: '同一批次内重复的 id，已保留较新的一条' });
        continue;
      }
      byId.set(r.id, r);
    }
    valid[t] = [...byId.values()];
  }

  // 5) 导入去重 DR-1：同来源同交易单号只允许一条未删除记录
  const liveImports = valid.transactions.filter((r) => r.external_id !== null && r.deleted_at === null);
  if (liveImports.length > 0) {
    const keyOf = (r: Record<string, unknown>) => `${r.source}\u0000${r.external_id}`;
    const seen = new Map<string, string>();
    const existing = await env.DB.prepare(
      // CROSS JOIN 固定 json_each 为外层循环，命中部分唯一索引 uq_tx_user_external（见设计文档 EXPLAIN）
      `SELECT t.id, t.source, t.external_id FROM json_each(?2) AS j CROSS JOIN transactions AS t
       WHERE t.user_id = ?1 AND t.source = json_extract(j.value, '$.s') AND t.external_id = json_extract(j.value, '$.e')
         AND t.external_id IS NOT NULL AND t.deleted_at IS NULL`,
    ).bind(user.id, JSON.stringify(liveImports.map((r) => ({ s: r.source, e: r.external_id })))).all<{ id: string; source: string; external_id: string }>();
    for (const e of existing.results) seen.set(keyOf(e), e.id);
    const drop = new Set<string>();
    for (const r of liveImports) {
      const k = keyOf(r);
      const owner = seen.get(k);
      if (owner && owner !== r.id) {
        drop.add(r.id);
        res.rejected.push({ table: 'transactions', id: r.id, code: 'DUPLICATE_EXTERNAL_ID', message: '该交易单号已存在于另一条记录', existing_id: owner });
      } else seen.set(k, r.id);
    }
    if (drop.size) valid.transactions = valid.transactions.filter((r) => !drop.has(r.id));
  }

  // 6) 原子写入：确保 user_state → 各表批量 LWW upsert → 推进 seq（D1 batch 为单事务，串行执行，seq 不会交错）
  const count = SYNC_TABLES.reduce((n, t) => n + valid[t].length, 0);
  if (count > 0) {
    const stmts: D1PreparedStatement[] = [
      env.DB.prepare('INSERT INTO user_state (user_id, seq, epoch, created_at, updated_at) VALUES (?1, 0, 1, ?2, ?2) ON CONFLICT (user_id) DO NOTHING').bind(user.id, now),
    ];
    let offset = 0;
    for (const t of SYNC_TABLES) {
      if (!valid[t].length) continue;
      stmts.push(env.DB.prepare(upsertSql(t)).bind(user.id, JSON.stringify(valid[t]), now, offset));
      offset += valid[t].length;
    }
    stmts.push(env.DB.prepare('UPDATE user_state SET seq = seq + ?2, updated_at = ?3 WHERE user_id = ?1').bind(user.id, offset, now));
    try {
      await env.DB.batch(stmts);
    } catch (e) {
      if (/UNIQUE constraint failed/i.test(String(e))) {
        throw new ApiError(409, 'SYNC_CONFLICT_RETRY', '并发写入冲突，请稍后用同一请求重试');
      }
      throw e;
    }

    // 7) 读回服务端当前版本，判定每条是“已接受”还是“LWW 落败”
    const reads = await env.DB.batch(
      SYNC_TABLES.filter((t) => valid[t].length).map((t) =>
        env.DB.prepare(`SELECT ${selectCols(t)} FROM ${t} WHERE user_id = ?1 AND id IN (SELECT value FROM json_each(?2))`)
          .bind(user.id, JSON.stringify(valid[t].map((r) => r.id))),
      ),
    );
    let i = 0;
    for (const t of SYNC_TABLES) {
      if (!valid[t].length) continue;
      const server = new Map((reads[i++]!.results as Record<string, unknown>[]).map((r) => [r.id as string, r]));
      for (const r of valid[t]) {
        const s = server.get(r.id);
        if (s && s.updated_at === r.updated_at && s.device_id === r.device_id) res.accepted.push({ table: t, id: r.id, updated_at: r.updated_at });
        else if (s) res.conflicts.push({ table: t, id: r.id, server_record: toRecord(t, s) });
      }
    }
  }

  const body = JSON.stringify(res);
  await env.DB.prepare('INSERT INTO push_log (user_id, key, request_hash, response, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
    .bind(user.id, idemKey, requestHash, body, now).run();
  log('sync.push', { user: user.id, accepted: res.accepted.length, conflicts: res.conflicts.length, rejected: res.rejected.length, ms: Date.now() - started });
  return new Response(body, { headers: { 'content-type': 'application/json' } });
}
