/**
 * 同步的本地数据层（F3；docs/08-backend-design.md 4.1、4.4）。网络层（fetch、Idempotency-Key、重试）以后再接，
 * 这里只负责：从 outbox 组推送载荷、处理 accepted / conflicts、应用 pull 结果。
 */
import type { Table } from 'dexie';
import { db } from './db';
import type { SyncFields } from './core/types';
import { SYNC_TABLES, mergeConflict, mergePulled, toPushRecord, type SyncTable } from './core/sync';

const t = (name: SyncTable) => db.table(name) as Table<SyncFields, string>;

export type Changes = Partial<Record<SyncTable, SyncFields[]>>;
export const MAX_PUSH = 200; // api/openapi.yaml：所有表合计 ≤ 200 条

/** 从 outbox 取 ≤ limit 条，按表分组成 PushRequest.changes（去掉 raw，只含 5 张可同步表） */
export async function pendingChanges(limit = MAX_PUSH): Promise<{ changes: Changes; count: number }> {
  return db.transaction('r', [db.outbox, ...SYNC_TABLES.map(t)], async () => {
    const entries = await db.outbox.limit(limit).toArray();
    const changes: Changes = {};
    let count = 0;
    for (const name of SYNC_TABLES) {
      const ids = entries.filter((e) => e.table === name).map((e) => e.id);
      if (!ids.length) continue;
      const rows = (await t(name).bulkGet(ids)).filter((r): r is SyncFields => !!r);
      if (!rows.length) continue;
      changes[name] = rows.map((r) => toPushRecord(name, r));
      count += rows.length;
    }
    return { changes, count };
  });
}

export const outboxCount = () => db.outbox.count();

/** push 的 accepted[]：只有本地记录仍是被接受的那个版本时才删除 outbox 项（推送期间又改过就留着下次再推） */
export async function ackAccepted(accepted: readonly { table: SyncTable; id: string; updated_at: number }[]) {
  await db.transaction('rw', [db.outbox, ...SYNC_TABLES.map(t)], async () => {
    for (const a of accepted) {
      const local = await t(a.table).get(a.id);
      if (local && local.updated_at === a.updated_at) await db.outbox.delete([a.table, a.id]);
    }
  });
}

/** push 的 conflicts[]：服务端版本更新，覆盖本地（保留本地 raw）并删除 outbox 项 */
export async function applyConflicts(
  conflicts: readonly { table: SyncTable; id: string; server_record: SyncFields }[],
) {
  await db.transaction('rw', [db.outbox, ...SYNC_TABLES.map(t)], async () => {
    for (const c of conflicts) {
      const d = mergeConflict(c.table, await t(c.table).get(c.id), c.server_record);
      if (d.write) await t(c.table).put(d.write);
      if (d.dropOutbox) await db.outbox.delete([c.table, c.id]);
    }
  });
}

/** 应用 pull 的 changes（4.4），不打戳、不入队；返回写入条数 */
export async function applyPulled(changes: Changes): Promise<number> {
  let n = 0;
  await db.transaction('rw', [db.outbox, ...SYNC_TABLES.map(t)], async () => {
    for (const name of SYNC_TABLES) {
      for (const s of changes[name] ?? []) {
        const local = await t(name).get(s.id);
        const inOutbox = !!(await db.outbox.get([name, s.id]));
        const d = mergePulled(name, local, s, inOutbox);
        if (d.write) {
          await t(name).put(d.write);
          n++;
        }
        if (d.dropOutbox) await db.outbox.delete([name, s.id]);
      }
    }
  });
  return n;
}
