import { z } from 'zod';
import type { SyncTable } from './tables';

/** 业务上限（与 PRD FR-1.1 一致：最多 ¥9,999,999.99） */
export const MAX_AMOUNT_CENTS = 999_999_999;
export const MAX_PUSH_RECORDS = 200;
export const MAX_BODY_BYTES = 1_048_576;
export const DEFAULT_PULL_LIMIT = 500;
export const MAX_PULL_LIMIT = 1000;
/** 允许客户端时钟比服务端快的最大值；超过则单条拒绝（CLOCK_SKEW） */
export const MAX_CLOCK_SKEW_MS = 5 * 60_000;

const ms = z.number().int().min(0).max(8_640_000_000_000_000);
/** ULID 或固定种子 id（如 cat_exp_food） */
const id = z.string().min(1).max(64).regex(/^[0-9A-Za-z_-]+$/);
const flag = z.union([z.literal(0), z.literal(1)]);
const txType = z.enum(['expense', 'income']);

const common = {
  id,
  created_at: ms,
  updated_at: ms,
  deleted_at: ms.nullable(),
  device_id: z.string().min(1).max(64),
};

export const transactionSchema = z
  .object({
    ...common,
    type: txType,
    amount_cents: z.number().int().refine((v) => v !== 0 && Math.abs(v) <= MAX_AMOUNT_CENTS, '金额必须为非 0 整数分且不超过上限'),
    category_id: id,
    occurred_at: ms,
    note: z.string().max(200).default(''),
    channel: z.enum(['wechat', 'alipay', 'bank', 'cash', 'other']).nullable().default(null),
    exclude_from_stats: flag.default(0),
    source: z.enum(['manual', 'wechat', 'alipay']).default('manual'),
    external_id: z.string().min(1).max(128).nullable().default(null),
    counterparty: z.string().max(200).nullable().default(null),
    raw_channel: z.string().max(64).nullable().default(null),
    refund_of: id.nullable().default(null),
    import_batch_id: id.nullable().default(null),
    // raw（原始账单行）不在白名单内：zod 默认剥离未知字段 → 推送里带了也会被忽略、不入库（PM 裁定 B1）
  })
  // 负数只用于退款冲减（支出类型）
  .refine((t) => t.amount_cents > 0 || t.type === 'expense', { message: '负数金额只允许用于支出的退款冲减', path: ['amount_cents'] });

export const categorySchema = z.object({
  ...common,
  type: txType,
  name: z.string().min(1).max(32),
  icon: z.string().min(1).max(16),
  color: z.string().max(32).nullable().default(null),
  sort_order: z.number().int().min(-1_000_000).max(1_000_000),
  hidden: flag.default(0),
  is_system: flag.default(0),
});

export const budgetSchema = z.object({
  ...common,
  category_id: id.nullable(),
  amount_cents: z.number().int().min(0).max(MAX_AMOUNT_CENTS),
  effective_from: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
});

const count = z.number().int().min(0).max(1_000_000_000);
export const categoryRuleSchema = z.object({
  ...common,
  keyword: z.string().min(1).max(64),
  match_field: z.enum(['counterparty', 'product', 'any']).default('any'),
  category_id: id,
  priority: z.number().int().min(-1_000_000).max(1_000_000).default(0),
  hit_count: count.default(0),
});

export const importBatchSchema = z.object({
  ...common,
  source: z.enum(['wechat', 'alipay']),
  file_name: z.string().max(255).default(''),
  period_start: ms.nullable().default(null),
  period_end: ms.nullable().default(null),
  count_new: count.default(0),
  count_dup: count.default(0),
  count_skipped: count.default(0),
  count_pending: count.default(0),
  imported_at: ms,
  reverted_at: ms.nullable().default(null),
});

export const RECORD_SCHEMAS: Record<SyncTable, z.ZodType<Record<string, unknown> & { id: string; updated_at: number; device_id: string; deleted_at: number | null }>> = {
  transactions: transactionSchema as never,
  categories: categorySchema as never,
  budgets: budgetSchema as never,
  category_rules: categoryRuleSchema as never,
  import_batches: importBatchSchema as never,
};

export const pushEnvelopeSchema = z.object({
  device_id: z.string().min(1).max(64),
  /** 客户端当前持有的拉取游标；用于检测服务端覆盖式恢复（epoch 变化）。首次同步传 null。 */
  cursor: z.string().max(128).nullable().optional(),
  changes: z
    .object({
      transactions: z.array(z.unknown()).optional(),
      categories: z.array(z.unknown()).optional(),
      budgets: z.array(z.unknown()).optional(),
      category_rules: z.array(z.unknown()).optional(),
      import_batches: z.array(z.unknown()).optional(),
    })
    .strict(),
});
export type PushEnvelope = z.infer<typeof pushEnvelopeSchema>;
