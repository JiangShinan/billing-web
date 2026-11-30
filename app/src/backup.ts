/**
 * 导出与恢复（FR-7.1、7.3；US-28、US-29）。
 *
 * 导出分两步，解决 iOS 上 navigator.share 必须在用户手势的短暂激活期内调用的问题
 * （WebKit “The User Activation API”、MDN Navigator.share；docs/09-iter1-frontend-plan.md 7.2）：
 *   1. 准备：异步读 IndexedDB，生成 JSON / CSV 文本（readSnapshot + makeExportFiles，界面进入“我的”时就做）。
 *   2. 交付：用户点按钮时，在点击回调里同步构造 File 并立刻调用 navigator.share（deliverFile），前面没有任何 await；
 *      不支持分享（或在 Mac 上）时回退为 Blob 下载。
 */
import { db, deviceId } from './db';
import type { Budget, Category, CategoryRule, ImportBatch, SyncFields, Transaction } from './core/types';
import { dayKey } from './core/time';
import { toCsv } from './core/csv';
import { normalizeSeed } from './core/categories';
import type { SyncTable } from './core/sync';
import { wins } from './core/clock';

/** 2：在 schema 1（transactions / categories / budgets）之外新增 category_rules、import_batches（与 api/src/backup.ts 一致） */
export const BACKUP_SCHEMA = 2;
export interface Backup {
  app: 'jizhang';
  schema: number;
  exported_at: number;
  device_id: string;
  origin: string;
  transactions: Transaction[];
  categories: Category[];
  budgets: Budget[];
  category_rules: CategoryRule[];
  import_batches: ImportBatch[];
}
/** 备份里的数据类别（US-29 的“全部 5 类”）；budget_alerts 只在本地，不导出 */
export const BACKUP_TABLES = ['transactions', 'categories', 'budgets', 'category_rules', 'import_batches'] as const;
export type BackupTable = (typeof BACKUP_TABLES)[number];

export type Snapshot = Pick<Backup, BackupTable> & { device_id: string };

/** 在一个只读事务里读出全部可导出数据（同一时刻的一致快照，含软删除记录） */
export async function readSnapshot(): Promise<Snapshot> {
  const device_id = await deviceId(); // 可能写 settings，必须在只读事务之外
  return db.transaction(
    'r',
    [db.transactions, db.categories, db.budgets, db.category_rules, db.import_batches],
    async () => {
      const [transactions, categories, budgets, category_rules, import_batches] = await Promise.all([
        db.transactions.toArray(),
        db.categories.toArray(),
        db.budgets.toArray(),
        db.category_rules.toArray(),
        db.import_batches.toArray(),
      ]);
      return { device_id, transactions, categories, budgets, category_rules, import_batches };
    },
  );
}

export function snapshotToBackup(s: Snapshot, now = Date.now()): Backup {
  return {
    app: 'jizhang',
    schema: BACKUP_SCHEMA,
    exported_at: now,
    device_id: s.device_id,
    origin: typeof location === 'undefined' ? '' : location.origin,
    transactions: s.transactions,
    categories: s.categories,
    budgets: s.budgets,
    category_rules: s.category_rules,
    import_batches: s.import_batches,
  };
}

/** 完整 JSON（含软删除记录，便于同步与恢复） */
export async function buildBackup(): Promise<Backup> {
  return snapshotToBackup(await readSnapshot());
}

/** CSV（UTF-8 with BOM，Excel 可直接打开；只含未删除记录） */
export async function buildCsv(): Promise<string> {
  const s = await readSnapshot();
  return toCsv(s.transactions, s.categories);
}

export interface ExportFiles {
  json: string;
  csv: string;
  /** 未删除的记录数 */
  count: number;
  prepared_at: number;
}
/** 从快照生成两个导出文件的内容（纯计算，同步） */
export function makeExportFiles(s: Snapshot, now = Date.now()): ExportFiles {
  return {
    json: JSON.stringify(snapshotToBackup(s, now), null, 1),
    csv: toCsv(s.transactions, s.categories),
    count: s.transactions.filter((t) => t.deleted_at === null).length,
    prepared_at: now,
  };
}

export interface RestoreResult {
  added: number;
  updated: number;
  skipped: number;
}

/**
 * 合并恢复：按 id 合并，updated_at 新者胜（last-write-wins，与迭代 2 同步口径一致）。
 * 接受 schema 1（缺 category_rules / import_batches）和 schema 2；服务器备份多出的字段（如 server）忽略。
 */
export async function restoreBackup(data: unknown): Promise<RestoreResult> {
  const b = data as Partial<Backup>;
  if (!b || b.app !== 'jizhang' || typeof b.schema !== 'number') throw new Error('不是记账 App 导出的 JSON 文件');
  if (b.schema > BACKUP_SCHEMA) throw new Error('备份文件版本比 App 新，请先更新 App');
  const res: RestoreResult = { added: 0, updated: 0, skipped: 0 };
  const tables = [db.transactions, db.categories, db.budgets, db.category_rules, db.import_batches];
  await db.transaction('rw', [...tables, db.outbox], async () => {
    for (const [table, rows] of [
      [db.transactions, b.transactions],
      [db.categories, b.categories],
      [db.budgets, b.budgets],
      [db.category_rules, b.category_rules],
      [db.import_batches, b.import_batches],
    ] as const) {
      if (!Array.isArray(rows)) continue;
      const existing = new Map(
        (await table.bulkGet(rows.map((r: { id: string }) => r.id))).map((r, i) => [rows[i]!.id, r]),
      );
      const put = [];
      for (const r of rows as { id: unknown; updated_at: unknown }[]) {
        if (typeof r?.id !== 'string' || typeof r.updated_at !== 'number') {
          res.skipped++;
          continue;
        }
        // F1：旧版本导出的“从未改过的种子分类”带着安装时间戳，先还原成标准种子，免得它在 LWW 里压过别处的修改
        if (table === db.categories) Object.assign(r, normalizeSeed(r as unknown as Category));
        const cur = existing.get(r.id);
        // F7：服务器备份（api/src/backup.ts）的交易没有 raw（B1），合并时保留本机 raw，不用 null / 缺省覆盖
        const row =
          table === db.transactions
            ? withLocalRaw(r as unknown as Record<string, unknown>, cur as unknown as Record<string, unknown>)
            : r;
        if (!cur) {
          res.added++;
          put.push(row);
        } else if (wins(r as unknown as SyncFields, cur as unknown as SyncFields)) {
          // 与服务端同一 LWW 规则：updated_at 新者胜，相等时 device_id 字典序大者胜
          res.updated++;
          put.push(row);
        } else res.skipped++;
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (table as any).bulkPut(put);
      // F3：恢复进来的记录保留原时间戳，但要登记为待推送（服务端可能没有）
      await db.outbox.bulkPut(
        (put as { id: string; updated_at: number }[]).map((r) => ({
          table: table.name as SyncTable,
          id: r.id,
          updated_at: r.updated_at,
        })),
      );
    }
  });
  return res;
}

/** 备份里的交易没带 raw（或为 null）时，沿用本机已有的 raw */
function withLocalRaw<T extends Record<string, unknown>>(incoming: T, local: Record<string, unknown> | undefined): T {
  if (incoming.raw != null || local?.raw == null) return incoming;
  return { ...incoming, raw: local.raw };
}

/** 导入 / 恢复文件的大小上限（PM 定 5 MB；SEC-05 建议的 20 MB 以 PM 为准）。1 万条完整备份约 3 MB */
export const MAX_RESTORE_BYTES = 5 * 1024 * 1024;

/**
 * 读取用户选的备份文件：**先看 file.size 再读**，不把几百 MB 的文件整个读进内存（iPhone 会卡死）。
 * 错误都是可读的中文。
 */
export async function readBackupFile(file: Blob): Promise<unknown> {
  if (file.size > MAX_RESTORE_BYTES) throw new Error('文件超过 5 MB，不像是本 App 的备份');
  const text = await file.text();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error('文件不是有效的 JSON');
  }
}

export const exportFileName = (ext: 'json' | 'csv', now = Date.now()) =>
  `jizhang-export-${dayKey(now).replace(/-/g, '')}.${ext}`;

/**
 * shared：分享面板完成；cancelled：用户取消；downloaded：本来就走下载（Mac / 不支持分享文件）；
 * share-failed：调了分享但失败（NotAllowedError 等），已改为下载——BUG-M3-04：这时不能说“已下载”，
 * iOS 上 <a download> 不一定真有文件落地，要给重试入口。
 */
export type DeliverResult = 'shared' | 'downloaded' | 'cancelled' | 'share-failed';
export type DeliverMode = 'share' | 'download';

/** iPhone / iPad（触屏）优先系统分享面板（存到“文件”、隔空投送、邮件）；Mac（精确指针）优先直接下载 */
export function preferredDelivery(): DeliverMode {
  if (typeof window === 'undefined') return 'download';
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  return coarse || navigator.maxTouchPoints > 0 ? 'share' : 'download';
}

export function downloadFile(file: File): void {
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * 交付文件。**必须在点击回调里直接调用**：本函数在第一个 await 之前就同步调用 navigator.share，
 * 不会消耗掉用户手势的短暂激活。用户取消分享 → 'cancelled'；分享失败（不支持该文件、被拒绝）→ 回退下载。
 */
export function deliverFile(file: File, mode: DeliverMode = preferredDelivery()): Promise<DeliverResult> {
  if (mode === 'share' && typeof navigator.share === 'function' && navigator.canShare?.({ files: [file] })) {
    return navigator.share({ files: [file], title: file.name }).then(
      () => 'shared' as const,
      (e: unknown) => {
        if ((e as DOMException)?.name === 'AbortError') return 'cancelled' as const;
        downloadFile(file);
        return 'share-failed' as const;
      },
    );
  }
  downloadFile(file);
  return Promise.resolve('downloaded');
}

/** 交付结果 → 提示文案（按真实结果，BUG-M3-04）；retry 表示要显示“重试分享”入口 */
export function deliverMessage(r: DeliverResult, label: string): { text: string; retry: boolean } | null {
  switch (r) {
    case 'shared':
      return { text: `已导出 ${label}`, retry: false };
    case 'downloaded':
      return { text: `已开始下载 ${label}`, retry: false };
    case 'share-failed':
      return { text: `分享未完成，已改为下载 ${label}。没看到文件的话，可以点“重试分享”`, retry: true };
    case 'cancelled':
      return null;
  }
}

/** 用准备好的文本同步构造 File（文件名按点击当天的上海日期） */
export const exportFile = (files: ExportFiles, ext: 'json' | 'csv', now = Date.now()) =>
  new File([ext === 'json' ? files.json : files.csv], exportFileName(ext, now), {
    type: ext === 'json' ? 'application/json' : 'text/csv',
  });
