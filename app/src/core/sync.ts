/**
 * 同步的本地合并规则（docs/08-backend-design.md 4.1、4.3、4.4；api/openapi.yaml）。纯函数，不含网络。
 *
 * - 只同步 5 张表；settings、budget_alerts 只存本机（PM 裁定 F8），推送里出现会被服务端 400 拒绝。
 * - transactions.raw 只留在本地（PM 裁定 B1）：推送载荷里去掉 raw；用服务端记录覆盖本地时保留本地 raw，
 *   不能用 null / 缺省覆盖。
 */
import type { SyncFields } from './types';
import { wins } from './clock';

export const SYNC_TABLES = ['transactions', 'categories', 'budgets', 'category_rules', 'import_batches'] as const;
export type SyncTable = (typeof SYNC_TABLES)[number];
export const isSyncTable = (t: string): t is SyncTable => (SYNC_TABLES as readonly string[]).includes(t);

/** 只存本机、不上云的字段 */
export const LOCAL_ONLY_FIELDS: Partial<Record<SyncTable, readonly string[]>> = { transactions: ['raw'] };

export interface OutboxEntry {
  table: SyncTable;
  id: string;
  /** 入队时记录的 updated_at；push 被 accepted 且本地仍是这个版本时才删除 */
  updated_at: number;
}

/** 推送载荷里的一条记录：去掉只存本机的字段 */
export function toPushRecord<T extends SyncFields>(table: SyncTable, row: T): Omit<T, 'raw'> {
  const drop = LOCAL_ONLY_FIELDS[table];
  if (!drop) return { ...row };
  const out = { ...row } as unknown as Record<string, unknown>;
  for (const f of drop) delete out[f];
  return out as unknown as Omit<T, 'raw'>;
}

/** 用服务端记录覆盖本地时，把本地只存本机的字段补回去（B1：保留本地 raw） */
export function withLocalOnly<T extends SyncFields>(
  table: SyncTable,
  server: T,
  local: Record<string, unknown> | undefined,
): T {
  const keep = LOCAL_ONLY_FIELDS[table];
  if (!keep) return server;
  const out = { ...server } as unknown as Record<string, unknown>;
  for (const f of keep) out[f] = local?.[f] ?? null;
  return out as unknown as T;
}

export interface MergeDecision<T> {
  /** 要写入本地的记录；null = 保留本地不动 */
  write: T | null;
  /** 是否删除该记录的 outbox 项 */
  dropOutbox: boolean;
}

/**
 * 应用一条拉取到的服务端记录（4.4）：
 * - 本地没有 → 写入；
 * - 本地有、outbox 没有 → 用服务端覆盖；
 * - 本地有、outbox 有 → LWW：本地胜则保留（下次 push 上送），服务端胜则覆盖并删除 outbox 项。
 * 覆盖时都保留本地 raw。
 */
export function mergePulled<T extends SyncFields>(
  table: SyncTable,
  local: T | undefined,
  server: T,
  inOutbox: boolean,
): MergeDecision<T> {
  if (!local) return { write: withLocalOnly(table, server, undefined), dropOutbox: inOutbox };
  if (inOutbox && !wins(server, local)) return { write: null, dropOutbox: false };
  return { write: withLocalOnly(table, server, local as unknown as Record<string, unknown>), dropOutbox: inOutbox };
}

/** push 返回 conflicts[].server_record（服务端版本更新）：覆盖本地、删除 outbox 项，保留本地 raw */
export function mergeConflict<T extends SyncFields>(
  table: SyncTable,
  local: T | undefined,
  server: T,
): MergeDecision<T> {
  return {
    write: withLocalOnly(table, server, local as unknown as Record<string, unknown> | undefined),
    dropOutbox: true,
  };
}

/** 种子分类（F1）不进 outbox：每台设备都一样，服务端没有也不影响 */
export const isPristineSeed = (r: SyncFields) => r.updated_at === 0 && r.device_id === 'seed';
