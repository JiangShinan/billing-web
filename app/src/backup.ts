import { db, deviceId } from './db';
import type { Budget, Category, Transaction } from './core/types';
import { clock, dayKey } from './core/time';
import { formatYuan } from './core/money';

export const BACKUP_SCHEMA = 1;
export interface Backup {
  app: 'jizhang';
  schema: number;
  exported_at: number;
  device_id: string;
  origin: string;
  transactions: Transaction[];
  categories: Category[];
  budgets: Budget[];
}

/** 完整 JSON（含软删除记录，便于同步与恢复） */
export async function buildBackup(): Promise<Backup> {
  const [transactions, categories, budgets] = await Promise.all([
    db.transactions.toArray(),
    db.categories.toArray(),
    db.budgets.toArray(),
  ]);
  return {
    app: 'jizhang',
    schema: BACKUP_SCHEMA,
    exported_at: Date.now(),
    device_id: await deviceId(),
    origin: typeof location === 'undefined' ? '' : location.origin,
    transactions,
    categories,
    budgets,
  };
}

export interface RestoreResult {
  added: number;
  updated: number;
  skipped: number;
}

/** 合并恢复：按 id 合并，updated_at 新者胜（last-write-wins，与迭代 2 同步口径一致）。 */
export async function restoreBackup(data: unknown): Promise<RestoreResult> {
  const b = data as Partial<Backup>;
  if (!b || b.app !== 'jizhang' || typeof b.schema !== 'number') throw new Error('不是记账 App 导出的 JSON 文件');
  if (b.schema > BACKUP_SCHEMA) throw new Error('备份文件版本比 App 新，请先更新 App');
  const res: RestoreResult = { added: 0, updated: 0, skipped: 0 };
  await db.transaction('rw', db.transactions, db.categories, db.budgets, async () => {
    for (const [table, rows] of [
      [db.transactions, b.transactions],
      [db.categories, b.categories],
      [db.budgets, b.budgets],
    ] as const) {
      if (!Array.isArray(rows)) continue;
      const existing = new Map((await table.bulkGet(rows.map((r) => r.id))).map((r, i) => [rows[i]!.id, r]));
      const put = [];
      for (const r of rows) {
        if (typeof r?.id !== 'string' || typeof r.updated_at !== 'number') {
          res.skipped++;
          continue;
        }
        const cur = existing.get(r.id);
        if (!cur) {
          res.added++;
          put.push(r);
        } else if (r.updated_at > cur.updated_at) {
          res.updated++;
          put.push(r);
        } else res.skipped++;
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (table as any).bulkPut(put);
    }
  });
  return res;
}

const CHANNEL: Record<string, string> = {
  wechat: '微信',
  alipay: '支付宝',
  bank: '银行卡',
  cash: '现金',
  other: '其他',
};
const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** CSV（UTF-8 with BOM，Excel 可直接打开；FR-7.1） */
export async function buildCsv(): Promise<string> {
  const [txs, cats] = await Promise.all([db.transactions.orderBy('occurred_at').toArray(), db.categories.toArray()]);
  const name = new Map(cats.map((c) => [c.id, c.name]));
  const rows = [['日期', '时间', '类型', '分类', '金额', '备注', '渠道', '不计入统计', 'id']];
  for (const t of txs) {
    if (t.deleted_at !== null) continue;
    rows.push([
      dayKey(t.occurred_at),
      clock(t.occurred_at),
      t.type === 'expense' ? '支出' : '收入',
      name.get(t.category_id) ?? t.category_id,
      (t.amount_cents < 0 ? '-' : '') + formatYuan(t.amount_cents).replace(/,/g, ''),
      t.note,
      t.channel ? (CHANNEL[t.channel] ?? t.channel) : '',
      t.exclude_from_stats ? '是' : '',
      t.id,
    ]);
  }
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export const exportFileName = (ext: 'json' | 'csv', now = Date.now()) =>
  `jizhang-export-${dayKey(now).replace(/-/g, '')}.${ext}`;

/** iOS 主屏 PWA 里 <a download> 体验差：优先走系统分享面板（可存到“文件”、隔空投送、发邮件），不支持再回退下载。 */
export async function saveFile(
  name: string,
  content: string,
  mime: string,
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([content], name, { type: mime });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return 'shared';
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return 'cancelled';
    }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}
