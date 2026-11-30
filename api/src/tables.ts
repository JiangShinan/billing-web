/**
 * 可同步实体的列定义（顺序即 SQL 列顺序）。字段名与前端 app/src/core/types.ts 一致。
 * v1 同步范围：transactions、categories、budgets（预算要同步）、category_rules、import_batches。
 * 不同步：settings、budget_alerts（只存本机，PM 裁定 F8）；transactions.raw（只存本机，PM 裁定 B1）。
 */
export const SYNC_TABLES = ['transactions', 'categories', 'budgets', 'category_rules', 'import_batches'] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];

const COMMON = ['id', 'created_at', 'updated_at', 'deleted_at', 'device_id'] as const;

export const COLUMNS: Record<SyncTable, readonly string[]> = {
  transactions: [
    ...COMMON,
    'type', 'amount_cents', 'category_id', 'occurred_at', 'note', 'channel', 'exclude_from_stats',
    'source', 'external_id', 'counterparty', 'raw_channel', 'refund_of', 'import_batch_id',
    // 注意：没有 raw。原始账单行只留在设备本地（PM 裁定 B1，迁移 0003），推送里带了也会被忽略、不存储。
  ],
  categories: [...COMMON, 'type', 'name', 'icon', 'color', 'sort_order', 'hidden', 'is_system'],
  budgets: [...COMMON, 'category_id', 'amount_cents', 'effective_from'],
  category_rules: [...COMMON, 'keyword', 'match_field', 'category_id', 'priority', 'hit_count'],
  import_batches: [
    ...COMMON,
    'source', 'file_name', 'period_start', 'period_end', 'count_new', 'count_dup', 'count_skipped', 'count_pending', 'imported_at', 'reverted_at',
  ],
};

export const emptyByTable = <T>(): Record<SyncTable, T[]> => ({ transactions: [], categories: [], budgets: [], category_rules: [], import_batches: [] });

/** 冲突时不覆盖的列（创建时间不可变） */
const IMMUTABLE = new Set(['id', 'created_at']);

/**
 * 生成“批量 LWW upsert”语句：整批记录作为一个 JSON 参数传入，用 json_each 展开。
 * 好处：一张表一条语句，避开 D1 每条语句 100 个绑定参数、免费版每次调用 50 条查询的限制。
 * ?1 = user_id，?2 = JSON 数组，?3 = 服务端时间，?4 = 本表 seq 偏移
 * LWW：updated_at 大者胜；相等时 device_id 字典序大者胜；完全相等视为重放，不改动。
 */
export function upsertSql(table: SyncTable): string {
  const cols = COLUMNS[table];
  const select = cols.map((c) => `json_extract(j.value, '$.${c}')`).join(', ');
  const set = cols.filter((c) => !IMMUTABLE.has(c)).map((c) => `${c} = excluded.${c}`).join(', ');
  return `INSERT INTO ${table} (user_id, ${cols.join(', ')}, server_seq, server_updated_at)
SELECT ?1, ${select},
  (SELECT seq FROM user_state WHERE user_id = ?1) + ?4 + j.key + 1, ?3
FROM json_each(?2) AS j WHERE 1
ON CONFLICT (user_id, id) DO UPDATE SET ${set}, server_seq = excluded.server_seq, server_updated_at = excluded.server_updated_at
WHERE excluded.updated_at > ${table}.updated_at
   OR (excluded.updated_at = ${table}.updated_at AND excluded.device_id > ${table}.device_id)`;
}

export const selectCols = (table: SyncTable) => COLUMNS[table].join(', ');
