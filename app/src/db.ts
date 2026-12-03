import Dexie, { type EntityTable, type Table } from 'dexie';
import type {
  Budget,
  BudgetAlert,
  Category,
  CategoryRule,
  Channel,
  ImportBatch,
  Setting,
  SyncFields,
  Transaction,
  TxType,
} from './core/types';
import { normalizeSeed, seedCategories } from './core/categories';
import { ulid } from './core/ulid';
import { correctedNow, stamp } from './core/clock';
import { SYNC_TABLES, isPristineSeed, type OutboxEntry, type SyncTable } from './core/sync';
import { monthKey, monthRange } from './core/time';
import { budgetRecordAt } from './core/budget';

export class JizhangDB extends Dexie {
  transactions!: EntityTable<Transaction, 'id'>;
  categories!: EntityTable<Category, 'id'>;
  budgets!: EntityTable<Budget, 'id'>;
  settings!: EntityTable<Setting, 'key'>;
  category_rules!: EntityTable<CategoryRule, 'id'>;
  import_batches!: EntityTable<ImportBatch, 'id'>;
  budget_alerts!: Dexie.Table<BudgetAlert, [string, string, number]>;
  outbox!: Dexie.Table<OutboxEntry, [string, string]>;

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
    // v4（F3）：发件箱。每次本地写入在同一事务里 upsert（table, id, updated_at）；push 被 accepted 且本地仍是
    // 该版本时才删除。升级时把已有记录（未改过的种子除外）全部入队，否则 M3 期间的数据永远不会被推送。
    this.version(4)
      .stores({ outbox: '[table+id]' })
      .upgrade(async (tx) => {
        for (const t of SYNC_TABLES) {
          const rows = await tx.table<SyncFields, string>(t).toArray();
          await tx
            .table('outbox')
            .bulkPut(
              rows.filter((r) => !isPristineSeed(r)).map((r) => ({ table: t, id: r.id, updated_at: r.updated_at })),
            );
        }
      });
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

/** 可同步的 5 张表（与 api/openapi.yaml TableName 一致）；settings、budget_alerts 只存本机（PM 裁定 F8） */
export { SYNC_TABLES, type SyncTable };
/** 按表名取同步表（恢复等批量路径用；单条写入请走 saveRecord / patchRecord） */
export const table = (name: SyncTable) => db.table(name) as Table<SyncFields, string>;

/** F3：在当前事务里登记“待推送”（同一记录只保留一项，updated_at 取最新） */
export const enqueue = (name: SyncTable, row: SyncFields) =>
  db.outbox.put({ table: name, id: row.id, updated_at: row.updated_at });

/** 与服务器的时钟偏移（F9，毫秒）。同步层拿到 server_time 后调用 setClockOffset；存本机，不同步 */
let clockOffsetMs = 0;
export function setClockOffset(ms: number) {
  clockOffsetMs = Number.isFinite(ms) ? Math.round(ms) : 0;
}
export const getClockOffset = () => clockOffsetMs;
/** 打戳用的“现在” = 本机时间 + 偏移 */
export const nowMs = () => correctedNow(Date.now(), clockOffsetMs);

/**
 * 所有对可同步表的业务写入都必须走这里（F5 / F10）：读上一版 → stamp() → put。
 * 在调用方的事务里执行时复用该事务，否则自己开一个 rw 事务。返回写入后的记录。
 */
export async function saveRecord<T extends SyncFields>(name: SyncTable, next: T): Promise<T> {
  const dev = await deviceId();
  return db.transaction('rw', [table(name), db.outbox], async () => {
    const prev = await table(name).get(next.id);
    const row = stamp(next, prev, nowMs(), dev);
    await table(name).put(row);
    await enqueue(name, row);
    return row;
  });
}

/** 按 id 修改部分字段（同样打戳）；记录不存在时报错 */
export async function patchRecord<T extends SyncFields>(name: SyncTable, id: string, patch: Partial<T>): Promise<T> {
  const dev = await deviceId();
  return db.transaction('rw', [table(name), db.outbox], async () => {
    const prev = (await table(name).get(id)) as T | undefined;
    if (!prev) throw new Error('记录不存在');
    const row = stamp({ ...prev, ...patch, id }, prev, nowMs(), dev);
    await table(name).put(row);
    await enqueue(name, row);
    return row;
  });
}

export interface NewTx {
  type: TxType;
  amount_cents: number;
  category_id: string;
  occurred_at: number;
  note?: string;
  channel?: Channel | null;
  /** 不计入统计（US-14）；不传 = 计入 */
  exclude_from_stats?: 0 | 1;
}

export async function addTransaction(input: NewTx): Promise<Transaction> {
  if (!Number.isInteger(input.amount_cents) || input.amount_cents <= 0) throw new Error('金额必须是正的整数分');
  const now = nowMs();
  const t: Transaction = {
    id: ulid(now),
    type: input.type,
    amount_cents: input.amount_cents,
    category_id: input.category_id,
    occurred_at: input.occurred_at,
    note: (input.note ?? '').trim().slice(0, 200),
    channel: input.channel ?? null,
    exclude_from_stats: input.exclude_from_stats === 1 ? 1 : 0,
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
  return db.transaction('rw', [db.transactions, db.settings, db.outbox], async () => {
    if (await db.transactions.get(t.id)) throw new Error('记录 id 冲突，请重试');
    const saved = await saveRecord('transactions', t);
    await setSetting('last_channel', t.channel);
    return saved;
  });
}

/**
 * 编辑一笔（FR-1.4）：只改 type / 金额 / 分类 / 时间 / 备注 / 渠道 / 不计入（US-14，不传则不改），其余字段（来源、导入信息）原样保留。
 * 走 patchRecord：updated_at 单调递增、device_id 改为本机、入发件箱；不改 last_channel。
 * 返回写入前的整条记录（撤销用的快照）和写入后的记录。记录不存在或已被删除时报错，不会把删掉的记录复活。
 */
export async function updateTransaction(
  id: string,
  input: NewTx,
): Promise<{ before: Transaction; after: Transaction }> {
  if (!Number.isInteger(input.amount_cents) || input.amount_cents <= 0) throw new Error('金额必须是正的整数分');
  return db.transaction('rw', [db.transactions, db.settings, db.outbox], async () => {
    const before = await db.transactions.get(id);
    if (!before || before.deleted_at !== null) throw new Error('记录不存在');
    const after = await patchRecord<Transaction>('transactions', id, {
      type: input.type,
      amount_cents: input.amount_cents,
      category_id: input.category_id,
      occurred_at: input.occurred_at,
      note: (input.note ?? '').trim().slice(0, 200),
      channel: input.channel ?? null,
      ...(input.exclude_from_stats === undefined
        ? {}
        : { exclude_from_stats: input.exclude_from_stats === 1 ? (1 as const) : (0 as const) }),
    });
    return { before, after };
  });
}

/** 撤销编辑：把可编辑字段（含不计入）整体恢复成编辑前的快照（不是软删除），同样打戳，LWW 照常 */
export async function restoreTransaction(before: Transaction): Promise<Transaction> {
  return patchRecord<Transaction>('transactions', before.id, {
    type: before.type,
    amount_cents: before.amount_cents,
    category_id: before.category_id,
    occurred_at: before.occurred_at,
    note: before.note,
    channel: before.channel,
    exclude_from_stats: before.exclude_from_stats,
  });
}

/** 软删除 / 撤销删除：deleted_at 置为现在或 null，并统一打戳（F5：updated_at 单调递增、device_id 改为本机） */
export async function setDeleted(id: string, deleted: boolean): Promise<void> {
  await patchRecord<Transaction>('transactions', id, { deleted_at: deleted ? nowMs() : null });
}

/** 改「不计入统计」（US-14）：只改这一个字段，统一打戳并入 outbox */
export async function setExcluded(id: string, excluded: boolean): Promise<Transaction> {
  return patchRecord<Transaction>('transactions', id, { exclude_from_stats: excluded ? 1 : 0 });
}

export const allBudgets = () => db.budgets.toArray();

/**
 * 设预算（US-19、FR-5.1）：从 month 起生效，之前的月份保持原来的预算（每月一条快照，不改历史记录）。
 * cents = 0 表示“从 month 起不设预算”（8678a0f-Q5，core/budget.budgetFor 已按此口径）。
 * 同月已有记录就改这条，否则新建一条；返回撤销函数：改的改回原额，新建的软删除。
 * 只用现有 budgets 表（v1 起就有、随备份导出），不升 Dexie 版本、不改导出格式。
 */
export async function setBudget(month: string, scope: string | null, cents: number): Promise<() => Promise<void>> {
  if (!Number.isInteger(cents) || cents < 0) throw new Error('预算必须是非负的整数分');
  const prev = budgetRecordAt(await db.budgets.toArray(), month, scope);
  if (prev) {
    const old = prev.amount_cents;
    await patchRecord<Budget>('budgets', prev.id, { amount_cents: cents });
    return async () => {
      await patchRecord<Budget>('budgets', prev.id, { amount_cents: old });
    };
  }
  const now = nowMs();
  const b: Budget = {
    id: ulid(now),
    category_id: scope,
    amount_cents: cents,
    effective_from: month,
    created_at: now,
    updated_at: now,
    deleted_at: null,
    device_id: await deviceId(),
  };
  await saveRecord('budgets', b);
  return async () => {
    await patchRecord<Budget>('budgets', b.id, { deleted_at: nowMs() });
  };
}

export const monthTransactions = (month: string) => {
  const [s, e] = monthRange(month);
  return db.transactions.where('occurred_at').between(s, e, true, false).toArray();
};
/** 整年的流水（月份面板的月支出汇总用；只读，不改 schema） */
export const yearTransactions = (year: number) => {
  const s = monthRange(`${year}-01`)[0];
  const e = monthRange(`${year}-12`)[1];
  return db.transactions.where('occurred_at').between(s, e, true, false).toArray();
};
/** 最早一笔未删除记录所在的月份（面板里年份切换的下限）；没有记录返回 null */
export async function earliestMonth(): Promise<string | null> {
  const t = await db.transactions
    .orderBy('occurred_at')
    .filter((x) => x.deleted_at === null)
    .first();
  return t ? monthKey(t.occurred_at) : null;
}
export const recentTransactions = (since: number) => db.transactions.where('occurred_at').aboveOrEqual(since).toArray();
export const allCategories = () => db.categories.orderBy('sort_order').toArray();

/** 导入的一条记录（迭代 2 的账单解析器产出；source 必须是 wechat / alipay，external_id 必填） */
export type ImportedTx = Omit<
  Transaction,
  'id' | 'created_at' | 'updated_at' | 'deleted_at' | 'device_id' | 'source' | 'external_id'
> & { source: 'wechat' | 'alipay'; external_id: string };

export interface ImportResult {
  added: number;
  /** 没通过逐字段校验（shared/schema，与恢复同一套）而跳过的坏行 */
  skipped: number;
  /** 撤销导入（软删除）后又导入同一笔：复活原记录 */
  revived: number;
  /** 已存在且未删除：跳过 */
  duplicates: number;
  ids: string[];
}

/**
 * 写入一批导入记录（F4）。本地唯一索引 &[source+external_id] 也覆盖已软删除的记录，
 * 所以“整批撤销后再导入同一文件”不能新建记录（会 ConstraintError），而是**复活原记录**：
 * 同 id、deleted_at 置回 null、换成新批次并重新打戳；原记录上用户改过的分类、备注等保留。
 * 同一批里重复的交易单号只算一次。
 */
export async function importTransactions(rows: readonly unknown[], batchId: string): Promise<ImportResult> {
  const res: ImportResult = { added: 0, skipped: 0, revived: 0, duplicates: 0, ids: [] };
  // BUG-M3-02 / SEC-02：与恢复共用 shared/schema 的逐字段校验；动态 import，不进首包。
  // 必须在 Dexie 事务之外 await（事务里等别的 Promise 会让事务提前提交）。
  const [{ localTransactionSchema }, z] = await Promise.all([import('@jizhang/schema'), import('zod/mini')]);
  const now0 = nowMs();
  const valid: ImportedTx[] = [];
  for (const r of rows) {
    const probe = {
      ...(r as object),
      id: ulid(now0),
      import_batch_id: batchId,
      created_at: now0,
      updated_at: now0,
      deleted_at: null,
      device_id: 'import',
    };
    const p = z.safeParse(localTransactionSchema, probe);
    const t = p.success ? p.data : null;
    if (!t || (t.source !== 'wechat' && t.source !== 'alipay') || !t.external_id) {
      res.skipped++;
      continue;
    }
    const { id: _i, created_at: _c, updated_at: _u, deleted_at: _d, device_id: _v, ...clean } = t;
    valid.push(clean as ImportedTx);
  }
  await db.transaction('rw', [db.transactions, db.outbox, db.settings], async () => {
    const seen = new Set<string>();
    for (const r of valid) {
      const key = `${r.source}\u0000${r.external_id}`;
      if (seen.has(key)) {
        res.duplicates++;
        continue;
      }
      seen.add(key);
      const old = await db.transactions.where('[source+external_id]').equals([r.source, r.external_id]).first();
      if (old && old.deleted_at === null) {
        res.duplicates++;
        continue;
      }
      if (old) {
        await patchRecord<Transaction>('transactions', old.id, {
          deleted_at: null,
          import_batch_id: batchId,
          raw: r.raw ?? old.raw,
        });
        res.revived++;
        res.ids.push(old.id);
        continue;
      }
      const now = nowMs();
      const t = await saveRecord<Transaction>('transactions', {
        ...r,
        id: ulid(now),
        import_batch_id: batchId,
        created_at: now,
        updated_at: now,
        deleted_at: null,
        device_id: '',
      });
      res.added++;
      res.ids.push(t.id);
    }
  });
  return res;
}

/** 导入结果 → 提示：「导入 N 条，跳过 M 条」（重复的不算导入，单独说） */
export function importMessage(r: ImportResult): string {
  const dup = r.duplicates ? `，${r.duplicates} 条已导入过` : '';
  return `导入 ${r.added + r.revived} 条，跳过 ${r.skipped} 条${dup}`;
}
