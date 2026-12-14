import type { Channel, Transaction, TxType } from './types';
import { formatYuan } from './money';
import { clock, dayKey, dayTitle } from './time';
import { CHANNEL_LABEL } from '../labels';

/** 编辑记录能改的字段（也是撤销用的快照）：不含 exclude_from_stats、source 等其他字段 */
export interface EditFields {
  type: TxType;
  amount_cents: number;
  category_id: string;
  occurred_at: number;
  note: string;
  channel: Channel | null;
}

export const editFieldsOf = (t: Transaction): EditFields => ({
  type: t.type,
  amount_cents: t.amount_cents,
  category_id: t.category_id,
  occurred_at: t.occurred_at,
  note: t.note,
  channel: t.channel,
});

/** 备注与保存时一致：去首尾空白、最多 200 字 */
export const cleanNote = (s: string) => s.trim().slice(0, 200);

/** 金额预填成输入框里的文本：整数分 → “35.00”（不带千分位，键盘算式能继续编辑） */
export function amountExprOf(cents: number): string {
  const c = Math.abs(Math.trunc(cents));
  return `${Math.trunc(c / 100)}.${String(c % 100).padStart(2, '0')}`;
}

/** 编辑入口只对正数金额开放；负数是退款冲减，键盘无法表示 */
export const isEditable = (t: Pick<Transaction, 'amount_cents'>) => t.amount_cents > 0;

/** 任一字段与原值不同即为“脏”；只改备注也算（备注比较时忽略首尾空白） */
export function isDirty(orig: EditFields, next: EditFields): boolean {
  return (
    orig.type !== next.type ||
    orig.amount_cents !== next.amount_cents ||
    orig.category_id !== next.category_id ||
    orig.occurred_at !== next.occurred_at ||
    cleanNote(orig.note) !== cleanNote(next.note) ||
    orig.channel !== next.channel
  );
}

const when = (ms: number) => `${dayTitle(dayKey(ms))} ${clock(ms)}`;

/** “放弃这次修改？”正文：复述改了什么。catName 用来把分类 id 翻成名字 */
export function describeChanges(
  orig: EditFields,
  next: EditFields,
  catName: (id: string) => string,
  /** 「不计入统计」的改动（US-14）：改一笔里也能改，放弃确认里一并复述 */
  excl?: { orig: boolean; next: boolean },
): string {
  const parts: string[] = [];
  if (orig.type !== next.type) parts.push(`类型改为${next.type === 'income' ? '收入' : '支出'}`);
  if (next.amount_cents <= 0) parts.push('金额改动还没输完');
  else if (orig.amount_cents !== next.amount_cents)
    parts.push(`金额 ¥${formatYuan(orig.amount_cents)} → ¥${formatYuan(next.amount_cents)}`);
  if (orig.category_id !== next.category_id)
    parts.push(`分类 ${catName(orig.category_id)} → ${catName(next.category_id)}`);
  if (orig.occurred_at !== next.occurred_at) parts.push(`时间改到 ${when(next.occurred_at)}`);
  if (cleanNote(orig.note) !== cleanNote(next.note)) parts.push('备注有改动');
  if (orig.channel !== next.channel) parts.push(`渠道改为${next.channel ? CHANNEL_LABEL[next.channel] : '不填'}`);
  if (excl && excl.orig !== excl.next) parts.push(excl.next ? '改为不计入统计' : '改回计入统计');
  return `${parts.join('，')}。放弃后保持原样。`;
}
