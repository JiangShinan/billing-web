import Dexie, { type EntityTable } from 'dexie';
import type {
  Budget,
  BudgetAlert,
  Category,
  CategoryRule,
  Channel,
  ImportBatch,
  Setting,
  Transaction,
  TxType,
} from './core/types';
import { normalizeSeed, seedCategories } from './core/categories';
import { ulid } from './core/ulid';
import { monthRange } from './core/time';

export class JizhangDB extends Dexie {
  transactions!: EntityTable<Transaction, 'id'>;
  categories!: EntityTable<Category, 'id'>;
  budgets!: EntityTable<Budget, 'id'>;
  settings!: EntityTable<Setting, 'key'>;
  category_rules!: EntityTable<CategoryRule, 'id'>;
  import_batches!: EntityTable<ImportBatch, 'id'>;
  budget_alerts!: Dexie.Table<BudgetAlert, [string, string, number]>;

  constructor(name = 'jizhang') {
    super(name);
    // 索引与 PRD 第 9 节一致：(occurred_at)、(category_id, occurred_at)、(updated_at)、唯一 (source, external_id)
    this.version(1).stores({
      transactions: 'id, occurred_at, [category_id+occurred_at], updated_at, &[source+external_id]',
      categories: 'id, type, sort_order, updated_at',
      budgets: 'id, category_id, effective_from, updated_at',
      settings: 'key',
    });
    // v2（迭代 1，docs/09-iter1-frontend-plan.md 4.1）：只新增表，不改已有表和索引，旧数据无需迁移。
    // category_rules / import_batches 与 api/migrations/0002 对齐，可同步；budget_alerts 仅本地。
    this.version(2).stores({
      category_rules: 'id, category_id, updated_at',
      import_batches: 'id, imported_at, updated_at',
      budget_alerts: '[month+budget_key+threshold]',
    });
    // v3（F1）：已安装设备上“从未改过的种子分类”改成时间戳 0、device 'seed'；改过的分类（updated_at ≠ created_at
    // 或内容不同）原样保留，按 LWW 仍然胜过种子。表结构不变。
    this.version(3)
      .stores({})
      .upgrade((tx) =>
        tx
          .table<Category, string>('categories')
          .toCollection()
          .modify((c, ref) => {
            ref.value = normalizeSeed(c);
          }),
      );
    this.on('populate', (tx) => {
      const now = Date.now();
      const deviceId = ulid(now);
      tx.table('settings').add({ key: 'device_id', value: deviceId, updated_at: now });
      tx.table('categories').bulkAdd(seedCategories());
    });
  }
}

export let db = new JizhangDB();
/** 测试用：换一个独立数据库 */
export function useDatabase(d: JizhangDB) {
  db = d;
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const s = await db.settings.get(key);
  return (s?.value as T | undefined) ?? fallback;
}
export const setSetting = (key: string, value: unknown) => db.settings.put({ key, value, updated_at: Date.now() });

let cachedDevice: string | null = null;
export async function deviceId(): Promise<string> {
  if (cachedDevice) return cachedDevice;
  let id = await getSetting<string | null>('device_id', null);
  if (!id) {
    id = ulid();
    await setSetting('device_id', id);
  }
  return (cachedDevice = id);
}

export interface NewTx {
  type: TxType;
  amount_cents: number;
  category_id: string;
  occurred_at: number;
  note?: string;
  channel?: Channel | null;
}

export async function addTransaction(input: NewTx): Promise<Transaction> {
  if (!Number.isInteger(input.amount_cents) || input.amount_cents <= 0) throw new Error('金额必须是正的整数分');
  const now = Date.now();
  const t: Transaction = {
    id: ulid(now),
    type: input.type,
    amount_cents: input.amount_cents,
    category_id: input.category_id,
    occurred_at: input.occurred_at,
    note: (input.note ?? '').trim().slice(0, 200),
    channel: input.channel ?? null,
    exclude_from_stats: 0,
    source: 'manual',
    external_id: null,
    counterparty: null,
    raw_channel: null,
    refund_of: null,
    import_batch_id: null,
    raw: null,
    created_at: now,
    updated_at: now,
    deleted_at: null,
    device_id: await deviceId(),
  };
  await db.transaction('rw', db.transactions, db.settings, async () => {
    await db.transactions.add(t);
    await setSetting('last_channel', t.channel);
  });
  return t;
}

export async function setDeleted(id: string, deleted: boolean): Promise<void> {
  const now = Date.now();
  const n = await db.transactions.update(id, { deleted_at: deleted ? now : null, updated_at: now });
  if (n !== 1) throw new Error('记录不存在');
}

export const monthTransactions = (month: string) => {
  const [s, e] = monthRange(month);
  return db.transactions.where('occurred_at').between(s, e, true, false).toArray();
};
export const recentTransactions = (since: number) => db.transactions.where('occurred_at').aboveOrEqual(since).toArray();
export const allCategories = () => db.categories.orderBy('sort_order').toArray();
