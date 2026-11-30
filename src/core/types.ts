/** 数据模型，字段名与 PRD 第 9 节保持一致（snake_case），便于迭代 2 直接同步到 D1。 */
export type TxType = 'expense' | 'income';
export type Channel = 'wechat' | 'alipay' | 'bank' | 'cash' | 'other';
export type Source = 'manual' | 'wechat' | 'alipay';

/** 所有可同步实体的公共字段 */
export interface SyncFields {
  id: string; // ULID，客户端生成
  created_at: number; // UTC 毫秒
  updated_at: number; // UTC 毫秒（增量同步与 LWW 冲突解决依据）
  deleted_at: number | null; // 软删除
  device_id: string;
}

export interface Transaction extends SyncFields {
  type: TxType;
  /** 整数“分”；正数为正常记录，负数仅用于退款冲减 */
  amount_cents: number;
  category_id: string;
  occurred_at: number; // UTC 毫秒
  note: string;
  channel: Channel | null;
  exclude_from_stats: 0 | 1;
  source: Source;
  external_id: string | null;
  counterparty: string | null;
  raw_channel: string | null;
  refund_of: string | null;
  import_batch_id: string | null;
  raw: string | null;
}

export interface Category extends SyncFields {
  type: TxType;
  name: string;
  /** 印章字（A 风格不用 emoji） */
  icon: string;
  color: string | null;
  sort_order: number;
  hidden: 0 | 1;
  is_system: 0 | 1;
}

export interface Budget extends SyncFields {
  category_id: string | null; // null = 总预算
  amount_cents: number;
  effective_from: string; // YYYY-MM
}

export interface Setting {
  key: string;
  value: unknown;
  updated_at: number;
}
