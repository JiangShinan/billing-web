/**
 * CSV 生成（FR-7.1、US-28）：UTF-8 带 BOM、CRLF，Excel / Numbers 直接打开不乱码。纯函数。
 *
 * 公式注入防护（OWASP “CSV Injection”）：文本单元格如果以 = + - @ 制表符 回车 开头，
 * 表格软件可能把它当公式执行（例如备注写成 =HYPERLINK(...)）。这类单元格前面加一个 ' ，
 * 让它按文本显示。金额等数字列不经过这个处理（负数金额要保持可计算）；
 * 其余来自记录的字符串列（分类、备注、渠道、id）全部防护（SEC-03，纵深防御，不依赖恢复校验）。
 */
import type { Category, Transaction } from './types';
import { clock, dayKey } from './time';
import { formatYuan } from './money';

const NEEDS_GUARD = /^[=+\-@\t\r]/;
const NEEDS_QUOTE = /[",\n\r]/;

const quote = (v: string) => (NEEDS_QUOTE.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
/** 文本单元格：先防公式，再按 RFC 4180 加引号 */
export const textCell = (v: string) => quote(NEEDS_GUARD.test(v) ? `'${v}` : v);
/** 由数字生成的单元格（日期、时间、金额）和固定文案：只做 RFC 4180 转义。来自记录的字符串一律用 textCell（SEC-03） */
export const rawCell = (v: string) => quote(v);

export const CSV_HEADER = ['日期', '时间', '类型', '分类', '金额', '备注', '渠道', '不计入统计', 'id'] as const;

const CHANNEL: Record<string, string> = {
  wechat: '微信',
  alipay: '支付宝',
  bank: '银行卡',
  cash: '现金',
  other: '其他',
};

/** 未删除的记录按发生时间升序导出 */
export function toCsv(txs: readonly Transaction[], cats: readonly Category[]): string {
  const name = new Map(cats.map((c) => [c.id, c.name]));
  const lines = [CSV_HEADER.map(rawCell).join(',')];
  const rows = txs
    .filter((t) => t.deleted_at === null)
    .sort((a, b) => a.occurred_at - b.occurred_at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const t of rows) {
    lines.push(
      [
        rawCell(dayKey(t.occurred_at)),
        rawCell(clock(t.occurred_at)),
        rawCell(t.type === 'expense' ? '支出' : '收入'),
        textCell(name.get(t.category_id) ?? t.category_id),
        rawCell((t.amount_cents < 0 ? '-' : '') + formatYuan(t.amount_cents).replace(/,/g, '')),
        textCell(t.note),
        // SEC-03：渠道查不到映射时输出“其他”，不回显原值（可能来自恶意备份）
        textCell(t.channel ? (CHANNEL[t.channel] ?? '其他') : ''),
        rawCell(t.exclude_from_stats ? '是' : ''),
        textCell(t.id), // SEC-03：id 也可能经恢复变成任意字符串
      ].join(','),
    );
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}
