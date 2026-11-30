import type { Budget, Transaction } from '../types';

/** 上海时间 → UTC 毫秒 */
export const at = (s: string) => Date.parse(s + '+08:00');
let n = 0;
export const tx = (p: Partial<Transaction>): Transaction => ({
  id: `t${n++}`,
  type: 'expense',
  amount_cents: 100,
  category_id: 'cat_exp_food',
  occurred_at: at('2026-11-15T12:00:00'),
  note: '',
  channel: null,
  exclude_from_stats: 0,
  source: 'manual',
  external_id: null,
  counterparty: null,
  raw_channel: null,
  refund_of: null,
  import_batch_id: null,
  raw: null,
  created_at: 0,
  updated_at: 0,
  deleted_at: null,
  device_id: 'dev',
  ...p,
});
export const budget = (p: Partial<Budget>): Budget => ({
  id: `b${n++}`,
  category_id: null,
  amount_cents: 500_000,
  effective_from: '2026-11',
  created_at: 0,
  updated_at: 0,
  deleted_at: null,
  device_id: 'dev',
  ...p,
});
/** 元 → 分（测试里写起来直观） */
export const yuan = (y: number) => Math.round(y * 100);
