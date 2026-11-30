import type { Env } from './env';
import { log } from './log';
import { SYNC_TABLES, selectCols, type SyncTable } from './tables';

/** 与前端 app/src/backup.ts 的 Backup 结构兼容（app/schema/transactions/categories/budgets），App 内“从 JSON 恢复”可直接导入。 */
export const BACKUP_SCHEMA = 1;
const PAGE = 2000;
const DAY = 86_400_000;
const TZ = 8 * 3600_000;

/** Asia/Shanghai 日期 "YYYY-MM-DD" */
export const shanghaiDate = (ms: number) => new Date(ms + TZ).toISOString().slice(0, 10);
export const backupKey = (userId: string, ms: number) => `u/${userId}/${shanghaiDate(ms)}.json.gz`;

async function sha256Hex(data: Uint8Array): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function gzip(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function gunzip(data: ArrayBuffer | Uint8Array): Promise<string> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

export async function exportUser(env: Env, userId: string, now: number) {
  const state = (await env.DB.prepare('SELECT seq, epoch FROM user_state WHERE user_id = ?').bind(userId).first<{ seq: number; epoch: number }>()) ?? { seq: 0, epoch: 1 };
  const data: Record<SyncTable, Record<string, unknown>[]> = { transactions: [], categories: [], budgets: [] };
  for (const t of SYNC_TABLES) {
    let after = 0;
    for (;;) {
      // 按 (user_id, server_seq) 索引分页，避免全表扫描；包含墓碑（deleted_at 非空），恢复时才能传播删除
      const { results } = await env.DB.prepare(`SELECT ${selectCols(t)}, server_seq FROM ${t} WHERE user_id = ? AND server_seq > ? ORDER BY server_seq LIMIT ?`)
        .bind(userId, after, PAGE).all<Record<string, unknown>>();
      for (const r of results) { after = r.server_seq as number; delete r.server_seq; data[t].push(r); }
      if (results.length < PAGE) break;
    }
  }
  return {
    app: 'jizhang' as const,
    schema: BACKUP_SCHEMA,
    exported_at: now,
    device_id: 'server-backup',
    origin: 'cron',
    server: { user_id: userId, seq: state.seq, epoch: state.epoch },
    ...data,
  };
}

export interface BackupRunResult { users: number; written: string[]; deleted: string[]; pushLogPurged: number }

/** 每日 Cron：每个用户导出一份 gzip JSON 到 R2，校验写入，清理过期备份与幂等日志。任一用户失败则抛错（Cron 记为失败，便于告警）。 */
export async function runDailyBackup(env: Env, now = Date.now()): Promise<BackupRunResult> {
  const retention = Number(env.BACKUP_RETENTION_DAYS ?? '30') || 30;
  const { results: users } = await env.DB.prepare('SELECT user_id FROM user_state ORDER BY user_id').all<{ user_id: string }>();
  const out: BackupRunResult = { users: users.length, written: [], deleted: [], pushLogPurged: 0 };
  const failures: string[] = [];

  for (const { user_id } of users) {
    try {
      const backup = await exportUser(env, user_id, now);
      const plain = new TextEncoder().encode(JSON.stringify(backup));
      const body = await gzip(plain);
      const key = backupKey(user_id, now);
      const sha256 = await sha256Hex(plain);
      await env.BACKUPS.put(key, body, {
        httpMetadata: { contentType: 'application/gzip' },
        customMetadata: {
          schema: String(BACKUP_SCHEMA), sha256, seq: String(backup.server.seq), epoch: String(backup.server.epoch),
          transactions: String(backup.transactions.length), categories: String(backup.categories.length), budgets: String(backup.budgets.length),
        },
      });
      const head = await env.BACKUPS.head(key);
      if (!head || head.size !== body.byteLength) throw new Error('备份写入后校验失败');
      out.written.push(key);

      // 保留策略（兜底；主策略为 R2 生命周期规则，由运维 Terraform 配置）
      const cutoff = shanghaiDate(now - retention * DAY);
      let cursor: string | undefined;
      do {
        const list = await env.BACKUPS.list({ prefix: `u/${user_id}/`, cursor });
        const old = list.objects.map((o) => o.key).filter((k) => (k.split('/').pop() ?? '').slice(0, 10) < cutoff);
        if (old.length) { await env.BACKUPS.delete(old); out.deleted.push(...old); }
        cursor = list.truncated ? list.cursor : undefined;
      } while (cursor);
      log('backup.ok', { user: user_id, bytes: body.byteLength, tx: backup.transactions.length });
    } catch (e) {
      failures.push(user_id);
      log('backup.fail', { user: user_id, error: String(e).slice(0, 200) });
    }
  }

  const purge = await env.DB.prepare('DELETE FROM push_log WHERE created_at < ?').bind(now - 7 * DAY).run();
  out.pushLogPurged = purge.meta.changes ?? 0;
  if (failures.length) throw new Error(`备份失败的用户数：${failures.length}`);
  return out;
}
