/**
 * 金额：一律整数“分”，禁止浮点运算。
 * 算式只支持 + 和 −（FR-1.2），每个运算数最多 2 位小数。
 */
export const MAX_CENTS = 999_999_999; // ¥9,999,999.99
const MAX_INT_DIGITS = 7;

export type ParseError = 'empty' | 'format' | 'nonpositive' | 'too_large';
export type ParseResult = { ok: true; cents: number } | { ok: false; error: ParseError };

const OPERAND = /^(\d+)(?:\.(\d{0,2}))?$/;

/** "12.5" → 1250；不合法返回 null。纯字符串 → 整数运算。 */
export function operandToCents(s: string): number | null {
  const m = OPERAND.exec(s);
  if (!m) return null;
  const int = m[1]!;
  const frac = (m[2] ?? '').padEnd(2, '0');
  if (int.replace(/^0+(?=\d)/, '').length > MAX_INT_DIGITS) return null;
  return Number(int) * 100 + Number(frac);
}

/** 把用户输入的“− ” (U+2212) 统一成 ASCII “-” */
export const normalizeExpr = (s: string) => s.replace(/\u2212/g, '-').replace(/\s+/g, '');

/** 解析算式（允许末尾残留一个运算符，按未输完处理）。 */
export function parseAmountExpr(input: string): ParseResult {
  let s = normalizeExpr(input);
  if (/[+-]$/.test(s)) s = s.slice(0, -1);
  if (s === '') return { ok: false, error: 'empty' };
  if (!/^[\d.+-]+$/.test(s) || /^[+-]/.test(s)) return { ok: false, error: 'format' };
  const parts = s.split(/([+-])/);
  let total = 0;
  for (let i = 0; i < parts.length; i += 2) {
    const v = operandToCents(parts[i]!);
    if (v === null) return { ok: false, error: 'format' };
    const op = i === 0 ? '+' : parts[i - 1];
    total = op === '-' ? total - v : total + v;
  }
  if (total <= 0) return { ok: false, error: 'nonpositive' };
  if (total > MAX_CENTS) return { ok: false, error: 'too_large' };
  return { ok: true, cents: total };
}

export const hasOperator = (expr: string) => /[+-]/.test(normalizeExpr(expr).slice(1));

export type Key = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.' | '+' | '-' | 'back';
const MAX_EXPR_LEN = 32;

/** 自定义键盘的输入规则（纯函数）：返回新的算式字符串。 */
export function applyKey(expr: string, key: Key): string {
  if (key === 'back') return expr.slice(0, -1);
  const isOp = (c: string | undefined) => c === '+' || c === '-';
  if (key === '+' || key === '-') {
    if (expr === '') return expr;
    let base = expr;
    if (base.endsWith('.')) base = base.slice(0, -1);
    if (isOp(base.at(-1))) base = base.slice(0, -1);
    return (base + key).slice(0, MAX_EXPR_LEN);
  }
  if (expr.length >= MAX_EXPR_LEN) return expr;
  const operand = expr.split(/[+-]/).at(-1) ?? '';
  if (key === '.') {
    if (operand.includes('.')) return expr;
    return expr + (operand === '' ? '0.' : '.');
  }
  // 数字
  const [int, frac] = operand.split('.');
  if (frac !== undefined) return frac.length >= 2 ? expr : expr + key;
  if (int === '0') return expr.slice(0, -1) + key; // 去掉前导 0
  if ((int ?? '').length >= MAX_INT_DIGITS) return expr;
  return expr + key;
}

const group = (n: string) => n.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** 1234567 → "12,345.67"（不带符号） */
export function formatYuan(cents: number): string {
  const abs = Math.abs(Math.trunc(cents));
  const yuan = Math.floor(abs / 100);
  const fen = String(abs % 100).padStart(2, '0');
  return `${group(String(yuan))}.${fen}`;
}

/** 带 ¥ 和符号：负数用真减号 U+2212。sign='always' 时正数加 “+”。 */
export function formatMoney(
  cents: number,
  opts: { sign?: 'auto' | 'always' | 'never'; symbol?: boolean } = {},
): string {
  const { sign = 'auto', symbol = true } = opts;
  const s = cents < 0 ? (sign === 'never' ? '' : '\u2212') : sign === 'always' && cents > 0 ? '+' : '';
  return `${s}${symbol ? '¥' : ''}${formatYuan(cents)}`;
}

/** 键盘上显示的算式：ASCII “-” 显示为真减号，运算符两侧加细空格 */
export const displayExpr = (expr: string) => expr.replace(/([+-])/g, (m) => ` ${m === '-' ? '\u2212' : '+'} `);
