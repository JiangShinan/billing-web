/**
 * 从备份 JSON 生成恢复 SQL（无外部依赖，可被 Node 脚本与 Worker 测试共用）。
 * - merge：按 LWW 合并（较新的 updated_at 胜），不改 epoch。适合“补回丢失的记录”。
 * - replace：清空该用户数据后整体写入，并把 epoch +1，所有设备的旧游标失效（409 CURSOR_RESET）→ 全量重拉。
 *   适合“数据被批量写坏、需要回到某天”的场景。
 * 生成的 SQL 用 `wrangler d1 execute DB --local|--remote --file restore.sql` 执行。
 */
export type RestoreMode = 'merge' | 'replace';

// 与 src/tables.ts 的 COLUMNS 保持一致（本文件需零依赖以便 Node 脚本直接运行；test/restore 用例会校验二者一致）
export const COLS: Record<string, string[]> = {
  transactions: ['id', 'created_at', 'updated_at', 'deleted_at', 'device_id', 'type', 'amount_cents', 'category_id', 'occurred_at', 'note', 'channel', 'exclude_from_stats', 'source', 'external_id', 'counterparty', 'raw_channel', 'refund_of', 'import_batch_id', 'raw'],
  categories: ['id', 'created_at', 'updated_at', 'deleted_at', 'device_id', 'type', 'name', 'icon', 'color', 'sort_order', 'hidden', 'is_system'],
  budgets: ['id', 'created_at', 'updated_at', 'deleted_at', 'device_id', 'category_id', 'amount_cents', 'effective_from'],
  category_rules: ['id', 'created_at', 'updated_at', 'deleted_at', 'device_id', 'keyword', 'match_field', 'category_id', 'priority', 'hit_count'],
  import_batches: ['id', 'created_at', 'updated_at', 'deleted_at', 'device_id', 'source', 'file_name', 'period_start', 'period_end', 'count_new', 'count_dup', 'count_skipped', 'count_pending', 'imported_at', 'reverted_at'],
};

/** 旧备份缺字段时使用与 D1 列默认值一致的值 */
const DEFAULTS: Record<string, unknown> = {
  note: '', exclude_from_stats: 0, source: 'manual', sort_order: 0, hidden: 0, is_system: 0,
  match_field: 'any', priority: 0, hit_count: 0, file_name: '', count_new: 0, count_dup: 0, count_skipped: 0, count_pending: 0,
};

function lit(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error('非法数字');
    return String(v);
  }
  if (typeof v === 'string') return `'${v.replace(/'/g, "''")}'`;
  throw new Error(`不支持的值类型：${typeof v}`);
}

export interface BackupLike { app?: string; schema?: number; [k: string]: unknown }

export function buildRestoreSql(backup: BackupLike, userId: string, mode: RestoreMode, now = Date.now()): string[] {
  if (backup.app !== 'jizhang' || typeof backup.schema !== 'number') throw new Error('不是记账 App 备份文件');
  if (backup.schema > 2) throw new Error('备份 schema 比本脚本新');
  if (!/^[0-9A-Za-z_-]{1,128}$/.test(userId)) throw new Error('user_id 非法');
  const u = lit(userId);
  const out: string[] = [
    `INSERT INTO user_state (user_id, seq, epoch, created_at, updated_at) VALUES (${u}, 0, 1, ${now}, ${now}) ON CONFLICT (user_id) DO NOTHING`,
  ];
  if (mode === 'replace') for (const t of Object.keys(COLS)) out.push(`DELETE FROM ${t} WHERE user_id = ${u}`);
  let n = 0;
  for (const [t, cols] of Object.entries(COLS)) {
    const rows = Array.isArray(backup[t]) ? (backup[t] as Record<string, unknown>[]) : [];
    for (const r of rows) {
      n++;
      const values = cols.map((c) => lit(r[c] ?? DEFAULTS[c] ?? null)).join(', ');
      const seq = `(SELECT seq FROM user_state WHERE user_id = ${u}) + ${n}`;
      let sql = `INSERT INTO ${t} (user_id, ${cols.join(', ')}, server_seq, server_updated_at) VALUES (${u}, ${values}, ${seq}, ${now})`;
      if (mode === 'merge') {
        const set = cols.filter((c) => c !== 'id' && c !== 'created_at').map((c) => `${c} = excluded.${c}`).join(', ');
        sql += ` ON CONFLICT (user_id, id) DO UPDATE SET ${set}, server_seq = excluded.server_seq, server_updated_at = excluded.server_updated_at WHERE excluded.updated_at > ${t}.updated_at`;
      }
      out.push(sql);
    }
  }
  out.push(`UPDATE user_state SET seq = seq + ${n}${mode === 'replace' ? ', epoch = epoch + 1' : ''}, updated_at = ${now} WHERE user_id = ${u}`);
  return out;
}
