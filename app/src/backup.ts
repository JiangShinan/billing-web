/**
 * 导出与恢复（FR-7.1、7.3；US-28、US-29）。
 *
 * 导出分两步，解决 iOS 上 navigator.share 必须在用户手势的短暂激活期内调用的问题
 * （WebKit “The User Activation API”、MDN Navigator.share；docs/09-iter1-frontend-plan.md 7.2）：
 *   1. 准备：异步读 IndexedDB，生成 JSON / CSV 文本（readSnapshot + makeExportFiles，界面进入“我的”时就做）。
 *   2. 交付：用户点按钮时，在点击回调里同步构造 File 并立刻调用 navigator.share（deliverFile），前面没有任何 await；
 *      不支持分享（或在 Mac 上）时回退为 Blob 下载。
 */
import { BACKUP_SCHEMA, MAX_BACKUP_FILE_BYTES, SYNC_TABLES } from '@jizhang/schema/limits';
import { db, deviceId, nowMs, table } from './db';
import type { Budget, Category, CategoryRule, ImportBatch, SyncFields, Transaction } from './core/types';
import { dayKey } from './core/time';
import { toCsv, toCsvAsync, type CsvProgress } from './core/csv';
import { normalizeSeed } from './core/categories';
import {
  checkCategoryChange,
  checkCategoryRef,
  type CategoryChangeCheck,
  type CategoryLike,
} from '@jizhang/schema/system-categories';
import type { SyncTable } from './core/sync';
import { wins } from './core/clock';

/** 2：在 schema 1（transactions / categories / budgets）之外新增 category_rules、import_batches。与后端共用常量（不含 zod） */
export { BACKUP_SCHEMA };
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
export const BACKUP_TABLES = SYNC_TABLES;
export type BackupTable = SyncTable;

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
  /** 本机没有、写入的条数 */
  added: number;
  /** 备份里更新、覆盖本机的条数 */
  updated: number;
  /** 跳过的坏行：没通过逐字段校验（BUG-M3-02 / SEC-02），或想改写系统分类 */
  skipped: number;
  /** 本机已是同一版本或更新，没动的条数 */
  unchanged: number;
  /** 被跳过的行（表、序号、原因），给 QA 和排查用，不直接给用户看 */
  rejected: { table: string; index: number; id?: string; reason: string }[];
}

/** 恢复结果 → 提示文案：「导入 N 条，跳过 M 条」 */
export function restoreMessage(r: RestoreResult): string {
  const tail = r.unchanged ? `；${r.unchanged} 条本机已是最新` : '';
  return `已恢复：导入 ${r.added + r.updated} 条（新增 ${r.added} 条，更新 ${r.updated} 条），跳过 ${r.skipped} 条${tail}`;
}

/**
 * 合并恢复：按 id 合并，LWW（updated_at 新者胜，相等时 device_id 字典序大者胜，与服务端一致）。
 *
 * 逐字段白名单校验用根目录 shared/schema 的 parseBackupFile（与后端同一套规则）：校验 schema 版本、
 * 逐条校验（坏行单独跳过）、剥离未知字段、拒收比现在快 5 分钟以上的记录。它带着 zod/mini（约 9 KB gzip），
 * 所以**动态 import**，只在用户选了文件以后加载，不进首包。
 * 分类规则：checkCategoryChange（所有分类 type 不可改；系统分类不能删 / 隐藏 / 降级；备份不能新增系统分类）。
 * 引用修正：checkCategoryRef（只修历史脏数据，见 fixCategoryRef）。
 */
export async function restoreBackup(data: unknown): Promise<RestoreResult> {
  const { parseBackupFile } = await import('@jizhang/schema');
  const parsed = parseBackupFile(data, { mode: 'local', now: nowMs() });
  if (!parsed.ok) {
    if (parsed.reason === 'TOO_NEW') throw new Error(parsed.message);
    if (parsed.reason === 'NOT_JIZHANG' || !Number.isInteger((data as { schema?: unknown }).schema)) {
      throw new Error('不是记账 App 导出的 JSON 文件');
    }
    // 共享模块的 message 带字段路径（英文），用户看不懂；给中文概括（BUG-M3-03）
    throw new Error('备份文件结构不对，可能已损坏或被改过');
  }
  const { records, rejected } = parsed.value;
  const res: RestoreResult = { added: 0, updated: 0, skipped: rejected.length, unchanged: 0, rejected: [...rejected] };
  const tables = BACKUP_TABLES.map((t) => table(t));
  await db.transaction('rw', [...tables, db.outbox], async () => {
    // 分类先处理：后面交易 / 预算 / 规则的引用检查（checkCategoryRef）要看到“恢复后的”分类
    const cats = new Map((await db.categories.toArray()).map((c) => [c.id, c as Category]));
    for (const name of RESTORE_ORDER) {
      const t = table(name);
      const rows = records[name] as unknown as Record<string, unknown>[];
      if (!rows.length) continue;
      const existing = new Map(
        ((await t.bulkGet(rows.map((r) => r.id as string))) as (Record<string, unknown> | undefined)[]).map((r, i) => [
          rows[i]!.id as string,
          r,
        ]),
      );
      const put: Record<string, unknown>[] = [];
      rows.forEach((r, index) => {
        const cur = existing.get(r.id as string);
        if (name === 'categories') {
          // handoff §6.2 / ADR-0018：分类写入一律过 checkCategoryChange（所有分类 type 不可改 + 系统分类规则，
          // 本机缺失时也按固定 id 检查）。违规：本机版本较新或相同 → 本来就不会写，算“已是最新”；否则跳过并记 rejected，
          // **保留本地版本、不写入**。
          const chk = checkCategoryChange(cur as unknown as CategoryLike | undefined, r as unknown as CategoryLike);
          if (!chk.ok) {
            if (cur && !wins(r as unknown as SyncFields, cur as unknown as SyncFields)) res.unchanged++;
            else {
              res.skipped++;
              res.rejected.push({ table: name, index, id: r.id as string, reason: categoryRejectReason(chk) });
            }
            return;
          }
          // 本机已有的系统分类仍不让备份覆盖（a749e5c 起的保守做法，QA regress-iter1 用例依赖；改名请在分类管理里改）
          if (cur?.is_system === 1 && wins(r as unknown as SyncFields, cur as unknown as SyncFields)) {
            res.skipped++;
            res.rejected.push({
              table: name,
              index,
              id: r.id as string,
              reason: '系统分类不能被备份覆盖（保留本机版本）',
            });
            return;
          }
          // F1：旧版本导出的“从未改过的种子分类”带着安装时间戳，先还原成标准种子，免得它在 LWW 里压过别处的修改
          Object.assign(r, normalizeSeed(r as unknown as Category));
        } else if (name !== 'import_batches') fixCategoryRef(name, r, cats);
        // F7 / B1：服务器备份的交易没有 raw（校验后为 null），合并时保留本机 raw，不用 null 覆盖
        const row = name === 'transactions' ? withLocalRaw(r, cur) : r;
        if (!cur) {
          res.added++;
          put.push(row);
        } else if (wins(r as unknown as SyncFields, cur as unknown as SyncFields)) {
          res.updated++;
          put.push(row);
        } else res.unchanged++;
      });
      if (name === 'categories') for (const c of put) cats.set(c.id as string, c as unknown as Category);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (t as any).bulkPut(put);
      // F3：恢复进来的记录保留原时间戳，但要登记为待推送（服务端可能没有）
      await db.outbox.bulkPut(
        put.map((r) => ({ table: name as SyncTable, id: r.id as string, updated_at: r.updated_at as number })),
      );
    }
  });
  return res;
}

const RESTORE_ORDER: readonly BackupTable[] = ['categories', ...BACKUP_TABLES.filter((t) => t !== 'categories')];

const REASON_TEXT: Record<string, string> = {
  ID_CHANGED: '改 id',
  TYPE_CHANGED: '改类型',
  NOT_SYSTEM: '降级成普通分类',
  DELETED: '删除',
  HIDDEN: '隐藏',
  FAKE_SYSTEM: '冒充系统分类',
};
/** rejected.reason：人话 + 规则码（给 QA / 排查，不直接给用户看） */
function categoryRejectReason(chk: Extract<CategoryChangeCheck, { ok: false }>): string {
  const what = [...new Set(chk.violations.map((v) => REASON_TEXT[v.reason] ?? v.reason))].join('、');
  const head = chk.code === 'SYSTEM_CATEGORY' ? `系统分类不能${what}` : '分类创建后不能改类型';
  return `${head}（${chk.codes.join(', ')}：${chk.violations.map((v) => v.reason).join(', ')}）`;
}

/**
 * 历史脏数据的引用修正（checkCategoryRef，handoff §6.2）：只修“指不到 / 类型不符”，改挂同类型兜底分类
 * （支出 → 待分类，收入 → 其他收入）。指向**已删除**分类的交易和预算是正常的（§11.5：历史账目不动、预算停用），不改；
 * 导入规则指向已删除分类时改挂兜底（§11.5 第 4 条）。总预算（category_id = null）不检查。时间戳不变。
 */
function fixCategoryRef(name: BackupTable, r: Record<string, unknown>, cats: Map<string, Category>) {
  const id = r.category_id;
  if (typeof id !== 'string') return;
  const type = name === 'transactions' && (r.type === 'expense' || r.type === 'income') ? r.type : undefined;
  const ref = checkCategoryRef(cats.get(id), type);
  if (ref.ok) return;
  if (ref.problem === 'DELETED' && name !== 'category_rules') return;
  r.category_id = ref.fallback;
}

/** 备份里的交易没带 raw（或为 null）时，沿用本机已有的 raw */
function withLocalRaw<T extends Record<string, unknown>>(incoming: T, local: Record<string, unknown> | undefined): T {
  if (incoming.raw != null || local?.raw == null) return incoming;
  return { ...incoming, raw: local.raw };
}

/**
 * 数据版本：5 张可导出表的条数 + 最大 updated_at。所有同步表写入都走 stamp()（更新 updated_at），
 * 软删除也是一次写入，所以版本变了 = 导出文件过期（高保真 5c「已过期」）。只本机的 settings 不算。
 */
export async function dataVersion(): Promise<string> {
  return db.transaction(
    'r',
    BACKUP_TABLES.map((t) => db.table(t)),
    async () => {
      const parts = await Promise.all(
        BACKUP_TABLES.map(async (t) => {
          const rows = db.table<{ updated_at: number }>(t);
          const n = await rows.count();
          // transactions 有 updated_at 索引；其余表很小，直接扫
          const max =
            t === 'transactions'
              ? ((await rows.orderBy('updated_at').last())?.updated_at ?? 0)
              : (await rows.toArray()).reduce((m, r) => Math.max(m, r.updated_at ?? 0), 0);
          return `${n}:${max}`;
        }),
      );
      return parts.join('|');
    },
  );
}

export interface GeneratedExport extends ExportFiles {
  /** 生成时的数据版本，与 dataVersion() 不同即「已过期」 */
  version: string;
}
/**
 * 导出第 1 步「生成」（§3A.8、高保真 5b）：读一致快照，分批生成 CSV（报告进度、可取消），再生成 JSON。
 * 两种格式一起生成：5c 交付选中的格式，全屏导出页（5f）可以切换查看另一种。内容与 makeExportFiles 逐字节一致。
 */
export async function generateExportFiles(opts: CsvProgress = {}, now = () => Date.now()): Promise<GeneratedExport> {
  const version = await dataVersion();
  const s = await readSnapshot();
  opts.signal?.throwIfAborted();
  const csv = await toCsvAsync(s.transactions, s.categories, opts);
  const at = now();
  return {
    json: JSON.stringify(snapshotToBackup(s, at), null, 1),
    csv,
    count: s.transactions.filter((t) => t.deleted_at === null).length,
    prepared_at: at,
    version,
  };
}

/**
 * 导入 / 恢复文件的大小上限：5 MiB（5,242,880 字节，PM 定 5 MB；SEC-05）。与后端共用 @jizhang/schema/limits 的
 * MAX_BACKUP_FILE_BYTES（d156590），size > 上限才拒绝，正好等于上限允许。/limits 入口不含 zod，可以进首包。
 */
export const MAX_RESTORE_BYTES = MAX_BACKUP_FILE_BYTES;

/**
 * 读取用户选的备份文件：**先看 file.size 再读**，不把几百 MB 的文件整个读进内存（iPhone 会卡死）。
 * 错误都是可读的中文。
 */
export async function readBackupFile(file: Blob): Promise<unknown> {
  if (file.size > MAX_BACKUP_FILE_BYTES) throw new Error('文件超过 5 MB，不像是本 App 的备份');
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
