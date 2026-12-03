import { describe, expect, it } from 'vitest';
import { amountExprOf, cleanNote, describeChanges, editFieldsOf, isDirty, isEditable } from '../edit';
import { parseAmountExpr } from '../money';
import type { Transaction } from '../types';

const at = (s: string) => Date.parse(s + '+08:00');
const tx = (o: Partial<Transaction> = {}): Transaction => ({
  id: 'T1',
  type: 'expense',
  amount_cents: 3500,
  category_id: 'cat_exp_food',
  occurred_at: at('2026-11-30T12:31:00'),
  note: '楼下兰州拉面',
  channel: 'wechat',
  exclude_from_stats: 0,
  source: 'manual',
  external_id: null,
  counterparty: null,
  raw_channel: null,
  refund_of: null,
  import_batch_id: null,
  raw: null,
  created_at: 1,
  updated_at: 1,
  deleted_at: null,
  device_id: 'D',
  ...o,
});
const names: Record<string, string> = { cat_exp_food: '餐饮', cat_exp_transport: '交通' };
const name = (id: string) => names[id] ?? '已删除分类';

describe('amountExprOf（金额预填）', () => {
  it('整数分 → 两位小数文本，不带千分位，解析回来是同一个数', () => {
    for (const c of [1, 5, 99, 100, 3500, 3501, 123456789, 999_999_999]) {
      const e = amountExprOf(c);
      expect(e).toMatch(/^\d+\.\d{2}$/);
      expect(parseAmountExpr(e)).toEqual({ ok: true, cents: c });
    }
    expect(amountExprOf(3500)).toBe('35.00');
    expect(amountExprOf(5)).toBe('0.05');
  });
});

describe('isEditable', () => {
  it('正数可编辑；退款冲减（负数）和 0 不可', () => {
    expect(isEditable(tx())).toBe(true);
    expect(isEditable(tx({ amount_cents: -100 }))).toBe(false);
    expect(isEditable(tx({ amount_cents: 0 }))).toBe(false);
  });
});

describe('isDirty', () => {
  const o = editFieldsOf(tx());
  it('原样不脏', () => expect(isDirty(o, { ...o })).toBe(false));
  it('任一字段不同即脏，只改备注也算', () => {
    expect(isDirty(o, { ...o, amount_cents: 3800 })).toBe(true);
    expect(isDirty(o, { ...o, category_id: 'cat_exp_transport' })).toBe(true);
    expect(isDirty(o, { ...o, type: 'income' })).toBe(true);
    expect(isDirty(o, { ...o, occurred_at: o.occurred_at - 60_000 })).toBe(true);
    expect(isDirty(o, { ...o, channel: 'alipay' })).toBe(true);
    expect(isDirty(o, { ...o, channel: null })).toBe(true);
    expect(isDirty(o, { ...o, note: o.note + ' 加蛋' })).toBe(true);
  });
  it('备注只差首尾空白不算脏', () => {
    expect(isDirty(o, { ...o, note: `  ${o.note}  ` })).toBe(false);
    expect(cleanNote('  a  ')).toBe('a');
    expect(cleanNote('x'.repeat(300))).toHaveLength(200);
  });
});

describe('describeChanges（放弃修改确认的正文）', () => {
  const o = editFieldsOf(tx());
  it('复述改了什么，以“放弃后保持原样”收尾', () => {
    const n = { ...o, amount_cents: 3800, occurred_at: at('2026-11-29T19:05:00') };
    expect(describeChanges(o, n, name)).toBe('金额 ¥35.00 → ¥38.00，时间改到 11月29日 19:05。放弃后保持原样。');
  });
  it('分类、类型、渠道、备注', () => {
    const n = { ...o, category_id: 'cat_exp_transport', type: 'income' as const, channel: null, note: 'x' };
    const t = describeChanges(o, n, name);
    expect(t).toContain('类型改为收入');
    expect(t).toContain('分类 餐饮 → 交通');
    expect(t).toContain('备注有改动');
    expect(t).toContain('渠道改为不填');
  });
  it('金额还没输完（无效）也要说', () => {
    expect(describeChanges(o, { ...o, amount_cents: -1 }, name)).toContain('金额改动还没输完');
  });
});
