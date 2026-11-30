/**
 * @jizhang/schema：前后端共享的同步记录校验规则（单一事实来源）。
 *
 * - 纯 TypeScript + zod/mini：不依赖 Workers、DOM、Node；不调用 z.config 等全局设置。
 * - 只要常量请从 '@jizhang/schema/limits' 引用（不含 zod，约 150 B）；从本入口引用任何东西都会带上约 9 KB gzip 的 zod/mini 规则。
 * - 后端（api/）：push 入库前用 RECORD_SCHEMAS 校验；`raw` 不在白名单里，会被剥离，服务端不存（PM 裁定 B1）。
 * - 前端（app/）：只在导入 / 恢复的懒加载块里引用；恢复 JSON 用 LOCAL_RECORD_SCHEMAS / parseBackupFile，允许本机的 `raw`。
 * - zod 的 z.object 默认剥离未知键：自带的 `__proto__` / `constructor` 等字段不会进入结果（SEC-02）。
 */
import * as z from 'zod/mini';

export * from './limits';
export * from './system-categories';
import { BACKUP_SCHEMA, MAX_AMOUNT_CENTS, MAX_BACKUP_ROWS_PER_TABLE, MAX_CLOCK_SKEW_MS, MAX_RAW_LENGTH, SYNC_TABLES, type SyncTable } from './limits';

// ───────────── 基础类型 ─────────────
const int = (min: number, max: number) => z.number().check(z.int(), z.gte(min), z.lte(max));
const str = (min: number, max: number) => z.string().check(z.minLength(min), z.maxLength(max));
const ms = int(0, 8_640_000_000_000_000);
/** ULID 或固定种子 id（如 cat_exp_food） */
const id = z.string().check(z.minLength(1), z.maxLength(64), z.regex(/^[0-9A-Za-z_-]+$/));
const flag = z.union([z.literal(0), z.literal(1)]);
const txType = z.enum(['expense', 'income']);
const count = int(0, 1_000_000_000);
const nullDefault = <T extends z.core.SomeType>(s: T) => z._default(z.nullable(s), null);

const common = {
  id,
  created_at: ms,
  updated_at: ms,
  deleted_at: z.nullable(ms),
  device_id: str(1, 64),
};

// ───────────── 5 张同步表 ─────────────
const transactionShape = {
  ...common,
  type: txType,
  amount_cents: z.number().check(
    z.int(),
    z.refine((v: number) => v !== 0 && Math.abs(v) <= MAX_AMOUNT_CENTS, '金额必须为非 0 整数分且不超过上限'),
  ),
  category_id: id,
  occurred_at: ms,
  note: z._default(z.string().check(z.maxLength(200)), ''),
  channel: nullDefault(z.enum(['wechat', 'alipay', 'bank', 'cash', 'other'])),
  exclude_from_stats: z._default(flag, 0),
  source: z._default(z.enum(['manual', 'wechat', 'alipay']), 'manual'),
  external_id: nullDefault(str(1, 128)),
  counterparty: nullDefault(z.string().check(z.maxLength(200))),
  raw_channel: nullDefault(z.string().check(z.maxLength(64))),
  refund_of: nullDefault(id),
  import_batch_id: nullDefault(id),
};
/** 负数只用于退款冲减（支出类型） */
const refundRule = z.refine<{ amount_cents: number; type: string }>((t) => t.amount_cents > 0 || t.type === 'expense', {
  message: '负数金额只允许用于支出的退款冲减',
  path: ['amount_cents'],
});

/** 服务端口径：没有 raw（推送里带了也会被剥离，不入库） */
export const transactionSchema = z.object(transactionShape).check(refundRule);
/** 本机口径：多一个只存本机的 raw（原始账单行），用于本地恢复 / 冲突备份 */
export const localTransactionSchema = z
  .object({ ...transactionShape, raw: nullDefault(z.string().check(z.maxLength(MAX_RAW_LENGTH))) })
  .check(refundRule);

export const categorySchema = z.object({
  ...common,
  type: txType,
  name: str(1, 32),
  icon: str(1, 16),
  color: nullDefault(z.string().check(z.maxLength(32))),
  sort_order: int(-1_000_000, 1_000_000),
  hidden: z._default(flag, 0),
  is_system: z._default(flag, 0),
});

export const budgetSchema = z.object({
  ...common,
  category_id: z.nullable(id),
  amount_cents: int(0, MAX_AMOUNT_CENTS),
  effective_from: z.string().check(z.regex(/^\d{4}-(0[1-9]|1[0-2])$/)),
});

export const categoryRuleSchema = z.object({
  ...common,
  keyword: str(1, 64),
  match_field: z._default(z.enum(['counterparty', 'product', 'any']), 'any'),
  category_id: id,
  priority: z._default(int(-1_000_000, 1_000_000), 0),
  hit_count: z._default(count, 0),
});

export const importBatchSchema = z.object({
  ...common,
  source: z.enum(['wechat', 'alipay']),
  file_name: z._default(z.string().check(z.maxLength(255)), ''),
  period_start: nullDefault(ms),
  period_end: nullDefault(ms),
  count_new: z._default(count, 0),
  count_dup: z._default(count, 0),
  count_skipped: z._default(count, 0),
  count_pending: z._default(count, 0),
  imported_at: ms,
  reverted_at: nullDefault(ms),
});

export type TransactionRecord = z.output<typeof transactionSchema>;
export type LocalTransactionRecord = z.output<typeof localTransactionSchema>;
export type CategoryRecord = z.output<typeof categorySchema>;
export type BudgetRecord = z.output<typeof budgetSchema>;
export type CategoryRuleRecord = z.output<typeof categoryRuleSchema>;
export type ImportBatchRecord = z.output<typeof importBatchSchema>;

/** 每条同步记录都有的字段 */
export type SyncRecord = Record<string, unknown> & { id: string; created_at: number; updated_at: number; device_id: string; deleted_at: number | null };
type RecordSchema = z.ZodMiniType<SyncRecord>;

/** 服务端（push 入库）用：transactions 不含 raw */
export const RECORD_SCHEMAS: Readonly<Record<SyncTable, RecordSchema>> = {
  transactions: transactionSchema as unknown as RecordSchema,
  categories: categorySchema as unknown as RecordSchema,
  budgets: budgetSchema as unknown as RecordSchema,
  category_rules: categoryRuleSchema as unknown as RecordSchema,
  import_batches: importBatchSchema as unknown as RecordSchema,
};
/** 本机（恢复 JSON / 冲突备份）用：transactions 允许 raw */
export const LOCAL_RECORD_SCHEMAS: Readonly<Record<SyncTable, RecordSchema>> = {
  ...RECORD_SCHEMAS,
  transactions: localTransactionSchema as unknown as RecordSchema,
};

// ───────────── 同步请求 ─────────────
const changesArray = z.optional(z.array(z.unknown()));
export const pushEnvelopeSchema = z.object({
  device_id: str(1, 64),
  /** 客户端当前持有的拉取游标；用于检测服务端覆盖式恢复（epoch 变化）。首次同步传 null。 */
  cursor: z.optional(z.nullable(z.string().check(z.maxLength(128)))),
  changes: z.strictObject({
    transactions: changesArray,
    categories: changesArray,
    budgets: changesArray,
    category_rules: changesArray,
    import_batches: changesArray,
  }),
});
export type PushEnvelope = z.output<typeof pushEnvelopeSchema>;

// ───────────── 备份文件（导出 JSON / 服务器备份） ─────────────
const rows = z.optional(z.array(z.unknown()).check(z.maxLength(MAX_BACKUP_ROWS_PER_TABLE)));
/** 外壳校验：只看 app / schema / 各表是数组；逐条记录由 parseBackupFile 单独校验，坏一条不影响其他条 */
export const backupEnvelopeSchema = z.object({
  app: z.literal('jizhang'),
  schema: int(1, BACKUP_SCHEMA),
  exported_at: z.optional(ms),
  device_id: z.optional(z.string().check(z.maxLength(64))),
  transactions: rows,
  categories: rows,
  budgets: rows,
  category_rules: rows,
  import_batches: rows,
});

export interface RejectedRow {
  table: SyncTable;
  index: number;
  /** 能读出来就带上，便于提示 */
  id?: string | undefined;
  reason: string;
}
export interface ParsedBackup {
  schema: number;
  /** 校验通过（已剥离未知字段、补齐默认值）的记录 */
  records: { [T in SyncTable]: SyncRecord[] };
  rejected: RejectedRow[];
}
export type ParseBackupResult = { ok: true; value: ParsedBackup } | { ok: false; reason: 'NOT_JIZHANG' | 'TOO_NEW' | 'INVALID'; message: string };

const issueText = (issues: readonly z.core.$ZodIssue[]) =>
  issues
    .slice(0, 3)
    .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
    .join('; ');

/**
 * 校验一个已经 JSON.parse 过的备份文件。
 * - mode 'local'（默认）：前端本地恢复用，允许 transactions.raw；
 * - mode 'server'：与服务端入库口径一致，raw 被剥离。
 * - updated_at / created_at 比 now 快超过 MAX_CLOCK_SKEW_MS 的记录拒绝（防止"未来时间"在 LWW 里永远胜出，SEC-02）。
 * 业务规则（如不允许覆盖或删除系统分类）不在这里，由调用方决定。
 */
export function parseBackupFile(data: unknown, opts: { mode?: 'local' | 'server'; now?: number } = {}): ParseBackupResult {
  if (typeof data !== 'object' || data === null || (data as { app?: unknown }).app !== 'jizhang') {
    return { ok: false, reason: 'NOT_JIZHANG', message: '不是记账 App 导出的 JSON 文件' };
  }
  const s = (data as { schema?: unknown }).schema;
  if (typeof s === 'number' && Number.isInteger(s) && s > BACKUP_SCHEMA) {
    return { ok: false, reason: 'TOO_NEW', message: '备份文件版本比 App 新，请先更新 App' };
  }
  const env = z.safeParse(backupEnvelopeSchema, data);
  if (!env.success) return { ok: false, reason: 'INVALID', message: `备份文件结构不合法：${issueText(env.error.issues)}` };

  const schemas = opts.mode === 'server' ? RECORD_SCHEMAS : LOCAL_RECORD_SCHEMAS;
  const limit = (opts.now ?? Date.now()) + MAX_CLOCK_SKEW_MS;
  const records = { transactions: [], categories: [], budgets: [], category_rules: [], import_batches: [] } as ParsedBackup['records'];
  const rejected: RejectedRow[] = [];
  for (const table of SYNC_TABLES) {
    const list = env.data[table] ?? [];
    list.forEach((row, index) => {
      const rid = typeof (row as { id?: unknown })?.id === 'string' ? ((row as { id: string }).id.slice(0, 64)) : undefined;
      const p = z.safeParse(schemas[table], row);
      if (!p.success) return void rejected.push({ table, index, id: rid, reason: issueText(p.error.issues) });
      if (p.data.updated_at > limit || p.data.created_at > limit) {
        return void rejected.push({ table, index, id: rid, reason: '时间戳在未来（超过当前时间 5 分钟）' });
      }
      records[table].push(p.data);
    });
  }
  return { ok: true, value: { schema: env.data.schema, records, rejected } };
}
