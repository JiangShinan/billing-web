import { describe, expect, it } from 'vitest';
import { rawCell, textCell, toCsv } from '../csv';
import { defaultCategories } from '../categories';
import { at, tx } from './fixtures';

const cats = defaultCategories(0, 'dev');

describe('CSV 公式注入防护（OWASP CSV Injection）', () => {
  it.each([
    ['=HYPERLINK("http://x","点我")', `"'=HYPERLINK(""http://x"",""点我"")"`],
    ['+1+2', "'+1+2"],
    ['-2+3', "'-2+3"],
    ['@SUM(A1)', "'@SUM(A1)"],
    ['\t=1', "'\t=1"],
    ['\r=1', `"'\r=1"`],
  ])('文本 %j → %j', (input, out) => expect(textCell(input)).toBe(out));
  it('正常文本、中间出现 = 的文本不加前缀', () => {
    expect(textCell('午饭')).toBe('午饭');
    expect(textCell('a=b')).toBe('a=b');
    expect(textCell('牛肉面, "加蛋"')).toBe('"牛肉面, ""加蛋"""');
  });
  it('数字列不加前缀（负数金额保持可计算）', () => expect(rawCell('-50.00')).toBe('-50.00'));
});

describe('toCsv（US-28）', () => {
  it('BOM + 表头 + CRLF；只含未删除记录；按发生时间升序；备注防注入', () => {
    const csv = toCsv(
      [
        tx({ id: 'B', occurred_at: at('2026-11-30T12:31:00'), amount_cents: 3500, note: '=1+1', channel: 'wechat' }),
        tx({ id: 'A', occurred_at: at('2026-11-29T08:00:00'), amount_cents: -5000, exclude_from_stats: 1 }),
        tx({ id: 'C', deleted_at: 1 }),
      ],
      cats,
    );
    expect(csv).toBe(
      '\uFEFF日期,时间,类型,分类,金额,备注,渠道,不计入统计,id\r\n' +
        '2026-11-29,08:00,支出,餐饮,-50.00,,,是,A\r\n' +
        "2026-11-30,12:31,支出,餐饮,35.00,'=1+1,微信,,B\r\n",
    );
  });
  it('100 条未删除记录 → 100 行数据', () => {
    const txs = Array.from({ length: 100 }, (_, i) => tx({ id: `T${String(i).padStart(3, '0')}` }));
    expect(toCsv(txs, cats).trim().split('\r\n')).toHaveLength(101);
  });
  it('分类名以 = 开头也防注入；未知分类显示 id', () => {
    const evil = { ...cats[0]!, id: 'x', name: '=cmd' };
    expect(toCsv([tx({ category_id: 'x' })], [evil])).toContain(",'=cmd,");
    expect(toCsv([tx({ category_id: 'gone' })], cats)).toContain(',gone,');
  });
});

describe('SEC-03：渠道和 id 列也防公式注入', () => {
  const last = (csv: string) => csv.trim().split('\r\n').at(-1)!;
  it('未知渠道输出“其他”，不回显原值', () => {
    const row = last(toCsv([tx({ id: 'A', channel: '=HYPERLINK("http://x")' as never })], cats));
    expect(row).not.toContain('HYPERLINK');
    expect(row.split(',')[6]).toBe('其他');
  });
  it("id 以 = + - @ 开头时加 ' 前缀", () => {
    expect(last(toCsv([tx({ id: '=HYPERLINK("http://x")' })], cats))).toMatch(/,"'=HYPERLINK\(""http:\/\/x""\)"$/);
    expect(last(toCsv([tx({ id: '@SUM(A1)' })], cats))).toMatch(/,'@SUM\(A1\)$/);
  });
  it('已知渠道和普通 ULID 不变', () => {
    expect(last(toCsv([tx({ id: '01JDQ0000000000000000000AB', channel: 'alipay' })], cats))).toMatch(
      /,支付宝,,01JDQ0000000000000000000AB$/,
    );
  });
});
