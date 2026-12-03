/**
 * 每月导出备份提醒（v1.0 范围 ②，Jason 拍板「每月提醒一次导出备份」）。纯本地：状态存在 settings（只本机，不进备份、不同步）。
 *
 * 规则（都按上海时间的自然月）：
 * - 本月还没有成功导出过 JSON（完整备份）→ 在「我的」顶部显示一条轻提示；不弹窗、不出 toast、不打断记账。
 * - 本月用过就不再提：分享完成 / 开始下载 / 在全屏导出页复制了 JSON，记为本月已备份。CSV 不能恢复，不算备份。
 * - 可以关掉：「本月不再提醒」只关这个月；「我的」里的「每月备份提醒」开关可以彻底关掉。
 * - 新用户不打扰：最早一笔账在 7 天以内时不提醒，也没有记录时不提醒。
 */
import { monthKey } from './time';

export interface ReminderState {
  /** 最近一次成功导出 JSON 的月份 YYYY-MM */
  exported_month?: string;
  /** 点了「本月不再提醒」的月份 */
  dismissed_month?: string;
  /** 彻底关闭 */
  off?: boolean;
}
export const REMINDER_KEY = 'export_reminder';
export const REMINDER_GRACE_MS = 7 * 86_400_000;
export const REMINDER_TEXT = '这个月还没备份。数据只存在这台手机上，建议每月导出一份 JSON 存到「文件」。';

export function shouldRemind(
  state: ReminderState,
  now: number,
  /** 未删除记录里最早的发生时间；没有记录为 null */
  oldest: number | null,
): boolean {
  if (state.off || oldest === null) return false;
  if (now - oldest < REMINDER_GRACE_MS) return false;
  const m = monthKey(now);
  return state.exported_month !== m && state.dismissed_month !== m;
}
export const markExported = (s: ReminderState, now: number): ReminderState => ({ ...s, exported_month: monthKey(now) });
export const dismissThisMonth = (s: ReminderState, now: number): ReminderState => ({
  ...s,
  dismissed_month: monthKey(now),
});
export const setReminderOff = (s: ReminderState, off: boolean): ReminderState => ({ ...s, off });
