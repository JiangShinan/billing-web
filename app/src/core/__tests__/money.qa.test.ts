// QA（M3 独立验收）：金额算式边界与“整数分”约束。只测，不改业务代码。
import { describe, expect, it } from 'vitest';
import { applyKey, formatMoney, formatYuan, MAX_CENTS, parseAmountExpr, type Key } from '../money';

const type = (keys: string) => [...keys].reduce((e, k) => applyKey(e, (k === '<' ? 'back' : k) as Key), '');
const cents = (s: string) => { const r = parseAmountExpr(s); return r.ok ? r.cents : r.error; };

describe('QA 金额解析边界', () => {
  it.each([
    ['', 'empty'], ['   ', 'empty'], ['-', 'empty'],
    ['0', 'nonpositive'], ['0.00', 'nonpositive'], ['0+0', 'nonpositive'], ['1-1', 'nonpositive'],
    ['-5', 'format'], ['−5', 'format'], ['--5', 'format'], ['5--3', 'format'],
    ['1.2.3', 'format'], ['.5', 'format'], ['1..2', 'format'], ['.', 'format'], ['1.234', 'format'], ['1.005', 'format'],
    ['5*2', 'format'], ['5/0', 'format'], ['5/2', 'format'], ['1e3', 'format'], ['¥5', 'format'], ['NaN', 'format'],
    ['12345678', 'format'], ['9999999.99+0.01', 'too_large'], ['9999999+9999999', 'too_large'],
  ])('%j → %s', (s, e) => expect(cents(s)).toBe(e));

  it.each([
    ['1+2.5', 350], ['0.1+0.2', 30], ['0.07+0.01', 8], ['19.99+0.01', 2000], ['1.1+2.2', 330],
    ['100-99.99', 1], ['0.01', 1], ['5.', 500], ['007.5', 750], ['9999999.99', MAX_CENTS],
    ['1+1+1+1+1+1+1+1+1+1', 1000], ['35−0.5', 3450], [' 12 + 8.5 ', 2050], ['28+8.5-', 3650],
  ])('%j = %i 分（整数）', (s, c) => {
    const v = cents(s);
    expect(v).toBe(c);
    expect(Number.isInteger(v)).toBe(true);
  });

  it('批量：所有 0.00~99.99 两两相加都等于整数分之和（无浮点误差）', () => {
    for (let a = 0; a < 10000; a += 37) for (let b = 1; b < 10000; b += 53) {
      const s = `${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}+${Math.floor(b / 100)}.${String(b % 100).padStart(2, '0')}`;
      expect(cents(s)).toBe(a + b);
    }
  });
});

describe('QA 自定义键盘输入规则（键盘层面已拦住非法输入）', () => {
  it('不能以运算符开头（负数无法输入）', () => expect(type('-5')).toBe('5'));
  it('多小数点被忽略', () => expect(type('1..2.3')).toBe('1.23'));
  it('第二个运算数也只能一个小数点', () => expect(type('1+2.3.4')).toBe('1+2.34'));
  it('超过 2 位小数被忽略', () => expect(type('0.999')).toBe('0.99'));
  it('整数位上限 7 位', () => expect(type('99999999')).toBe('9999999'));
  it('算式总长上限 32 字符', () => {
    const e = type('1234567+1234567+1234567+1234567+1234567');
    expect(e.length).toBeLessThanOrEqual(32);
    expect(parseAmountExpr(e).ok).toBe(true);
  });
  it('超长算式超上限给 too_large', () => expect(cents(type('9999999+9999999'))).toBe('too_large'));
  it('前导 0 被替换', () => expect(type('0005')).toBe('5'));
  it('0. 之后可继续输入', () => expect(type('0.05')).toBe('0.05'));
  it('退格到空', () => expect(type('12<<<')).toBe(''));
});

describe('QA 金额格式化', () => {
  it.each([[123450, '¥1,234.50'], [-113450, '\u2212¥1,134.50'], [0, '¥0.00'], [5, '¥0.05'], [MAX_CENTS, '¥9,999,999.99']])(
    '%i → %s', (c, s) => expect(formatMoney(c)).toBe(s));
  it('formatYuan 对非整数输入会截断（提醒：上游必须保证整数分）', () => expect(formatYuan(1250.7)).toBe('12.50'));
});
