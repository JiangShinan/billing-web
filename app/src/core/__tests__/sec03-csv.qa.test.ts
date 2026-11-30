// QA 回归用例：SEC-03 CSV 的“渠道”和“id”列也要防公式注入（docs/security-review-iter1.md，012d803；字符集按 SEC-04 建议）。
// 71d8096 已修 ASCII 起始符（= + - @ 制表符）：这部分用 it，必须通过。
// 全角符号、前导空白/NBSP/零宽/BOM 属于 SEC-04 的字符集扩展（71d8096 提交说明写明留待 PM 排期），
// 对 id、备注、分类列仍按预期失败（it.fails，名称带 SEC-04，负责人：前端，待 PM 排期）；修复后会“意外通过”，届时改回 it。
// 渠道列查不到映射一律输出“其他”，所有变体都安全，全部用 it。合成数据。
import { describe, expect, it } from 'vitest';
import { toCsv } from '../csv';
import type { Category, Transaction } from '../types';

const T0 = Date.parse('2026-11-30T09:00:00+08:00');
const tx = (patch: Partial<Transaction>): Transaction =>
  ({
    id: '01SEC03000000000000000000A',
    type: 'expense',
    amount_cents: 100,
    category_id: 'cat_exp_food',
    occurred_at: T0,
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
    created_at: T0,
    updated_at: T0,
    deleted_at: null,
    device_id: 'QA-SYNTH',
    ...patch,
  }) as Transaction;
const cats = [{ id: 'cat_exp_food', name: '餐饮' }] as Category[];

/** RFC 4180 解析一行（足够测单元格内容） */
function parseLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let k = 0; k < line.length; k++) {
    const ch = line[k]!;
    if (q) {
      if (ch === '"' && line[k + 1] === '"') {
        cur += '"';
        k++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}
/** 取第 1 条数据行（备注等可能带换行，这里的用例都不带） */
const row = (t: Transaction) => {
  const csv = toCsv([t], cats).replace(/^\uFEFF/, '');
  const body = csv.slice(csv.indexOf('\r\n') + 2).replace(/\r\n$/, '');
  return parseLine(body);
};
const COL_CHANNEL = 6;
const COL_ID = 8;
/** 表格软件可能当公式执行：去掉前导空白/NBSP/零宽/BOM 后以 = + - @ 或全角 ＝ ＋ － ＠ 开头，或以制表/回车/换行开头 */
const DANGEROUS = /^[\s\u00a0\u200b\ufeff]*[=+\-@＝＋－＠]|^[\t\r\n]/;
const safe = (cell: string) => cell === '' || cell.startsWith("'") || !DANGEROUS.test(cell);

/** [名称, 载荷, 是否 ASCII 起始符（71d8096 已覆盖）] */
const PAYLOADS: [string, string, boolean][] = [
  ['= 开头', '=HYPERLINK("http://evil.example","x")', true],
  ['+ 开头', '+1+1', true],
  ['- 开头', '-1+1', true],
  ['@ 开头', '@SUM(1,1)', true],
  ['全角 ＝', '＝1+1', false],
  ['全角 ＋', '＋1+1', false],
  ['全角 －', '－1+1', false],
  ['全角 ＠', '＠SUM(1,1)', false],
  ['前导空格', ' =1+1', false],
  ['前导 NBSP', '\u00a0=1+1', false],
  ['零宽字符 U+200B', '\u200b=1+1', false],
  ['BOM U+FEFF', '\ufeff=1+1', false],
  ['制表符开头', '\t=1+1', true],
  ['回车开头', '\r=1+1', true],
];

describe('SEC-03 对照组（应始终通过）', () => {
  it('已知渠道映射成中文、正常 ULID 原样输出', () => {
    const r = row(tx({ channel: 'wechat' }));
    expect(r[COL_CHANNEL]).toBe('微信');
    expect(r[COL_ID]).toBe('01SEC03000000000000000000A');
  });
  it("备注列已有的防护仍在（= 开头加 '）", () => {
    expect(row(tx({ note: '=cmd' }))[5]).toBe("'=cmd");
  });
});

describe('SEC-03 渠道列防公式注入（71d8096 已修）', () => {
  for (const [name, v] of PAYLOADS) {
    it(`SEC-03 渠道列：${name}`, () => {
      const cell = row(tx({ channel: v as Transaction['channel'] }))[COL_CHANNEL]!;
      expect(safe(cell), JSON.stringify(cell)).toBe(true);
    });
  }
});

describe('SEC-03 id 列防公式注入', () => {
  for (const [name, v, ascii] of PAYLOADS) {
    const title = ascii ? `SEC-03 id 列：${name}` : `SEC-03/SEC-04 id 列：${name}（字符集扩展，待修）`;
    (ascii ? it : it.fails)(title, () => {
      const cell = row(tx({ id: v }))[COL_ID]!;
      expect(safe(cell), JSON.stringify(cell)).toBe(true);
    });
  }
});

describe('SEC-04 备注 / 分类列同样的字符集扩展', () => {
  for (const [name, v, ascii] of PAYLOADS) {
    if (ascii) continue;
    it.fails(`SEC-04 备注列：${name}（待修）`, () => {
      expect(safe(row(tx({ note: v }))[5]!)).toBe(true);
    });
    it.fails(`SEC-04 分类列（未知分类回显 id）：${name}（待修）`, () => {
      expect(safe(row(tx({ category_id: v }))[3]!)).toBe(true);
    });
  }
});
