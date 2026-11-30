import { describe, expect, it } from 'vitest';
import { applyKey, displayExpr, formatMoney, formatYuan, operandToCents, parseAmountExpr, type Key } from '../money';

const type = (keys: string) => [...keys].reduce((e, k) => applyKey(e, (k === '<' ? 'back' : k) as Key), '');

describe('operandToCents', () => {
  it.each([
    ['35', 3500],
    ['35.', 3500],
    ['35.5', 3550],
    ['35.50', 3550],
    ['0.01', 1],
    ['0.1', 10],
    ['007', 700],
  ])('%s → %i', (s, c) => expect(operandToCents(s)).toBe(c));
  it.each(['', '.', '1.234', 'a', '1..2', '12345678'])('rejects %j', (s) => expect(operandToCents(s)).toBeNull());
  it('avoids float error: 0.1+0.2 is exactly 30 cents', () => {
    expect(parseAmountExpr('0.1+0.2')).toEqual({ ok: true, cents: 30 });
  });
});

describe('parseAmountExpr', () => {
  it.each([
    ['35', 3500],
    ['12+8.5', 2050],
    ['100-0.01', 9999],
    ['28+8.5-1', 3550],
    ['35+', 3500],
    ['12\u22122', 1000],
    ['9999999.99', 999_999_999],
    ['1+2+3+4', 1000],
  ])('%s = %i 分', (s, c) => expect(parseAmountExpr(s)).toEqual({ ok: true, cents: c }));
  it.each([
    ['', 'empty'],
    ['+', 'empty'],
    ['-5', 'format'],
    ['1.234', 'format'],
    ['1++2', 'format'],
    ['abc', 'format'],
    ['0', 'nonpositive'],
    ['5-5', 'nonpositive'],
    ['5-10', 'nonpositive'],
    ['9999999.99+0.01', 'too_large'],
  ])('%j → %s', (s, e) => expect(parseAmountExpr(s)).toEqual({ ok: false, error: e }));
});

describe('applyKey (keypad)', () => {
  it('types digits', () => expect(type('35')).toBe('35'));
  it('drops leading zero', () => expect(type('05')).toBe('5'));
  it('adds 0 before a bare dot', () => expect(type('.5')).toBe('0.5'));
  it('allows only one dot per operand', () => expect(type('1.2.3')).toBe('1.23'));
  it('limits to 2 decimals', () => expect(type('1.234')).toBe('1.23'));
  it('ignores operator at start', () => expect(type('+5')).toBe('5'));
  it('replaces consecutive operators', () => expect(type('5+-3')).toBe('5-3'));
  it('strips dangling dot before operator', () => expect(type('5.+3')).toBe('5+3'));
  it('dot after operator becomes 0.', () => expect(type('5+.5')).toBe('5+0.5'));
  it('caps integer part at 7 digits', () => expect(type('123456789')).toBe('1234567'));
  it('backspace', () => expect(type('12.5<<')).toBe('12'));
  it('expression evaluates', () => expect(parseAmountExpr(type('28+8.5'))).toEqual({ ok: true, cents: 3650 }));
});

describe('format', () => {
  it.each([
    [0, '0.00'],
    [1, '0.01'],
    [123450, '1,234.50'],
    [999_999_999, '9,999,999.99'],
  ])('%i → %s', (c, s) => expect(formatYuan(c)).toBe(s));
  it('negative uses U+2212', () => expect(formatMoney(-113450)).toBe('\u2212¥1,134.50'));
  it('always sign', () => expect(formatMoney(10000, { sign: 'always' })).toBe('+¥100.00'));
  it('displayExpr', () => expect(displayExpr('28+8.5-1')).toBe('28 + 8.5 \u2212 1'));
});
