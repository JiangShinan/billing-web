import { db, getSetting, setSetting } from './db';
import { REMINDER_KEY, markExported, type ReminderState } from './core/export-reminder';

export const readReminder = () => getSetting<ReminderState>(REMINDER_KEY, {});
export const writeReminder = (s: ReminderState) => setSetting(REMINDER_KEY, s);
/** 成功导出 JSON 后调用；失败只打日志（提醒是辅助功能，不能让导出报错） */
export function recordJsonExported(now = Date.now()): void {
  void readReminder()
    .then((s) => writeReminder(markExported(s, now)))
    .catch((e: unknown) => console.error('记录导出时间', e));
}
/** 未删除记录里最早的发生时间（走 occurred_at 索引，通常只看第一条） */
export async function oldestOccurredAt(): Promise<number | null> {
  const t = await db.transactions
    .orderBy('occurred_at')
    .filter((x) => x.deleted_at === null)
    .first();
  return t?.occurred_at ?? null;
}
/** 导出页摘要：未删除条数和时间跨度 */
export async function exportSummary(): Promise<{ count: number; first: number | null; last: number | null }> {
  const live = (x: { deleted_at: number | null }) => x.deleted_at === null;
  const [count, first, last] = await Promise.all([
    db.transactions.filter(live).count(),
    db.transactions.orderBy('occurred_at').filter(live).first(),
    db.transactions.orderBy('occurred_at').reverse().filter(live).first(),
  ]);
  return { count, first: first?.occurred_at ?? null, last: last?.occurred_at ?? null };
}
