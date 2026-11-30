/**
 * 时间：存 UTC 毫秒，展示按 Asia/Shanghai。
 * 中国大陆自 1991 年起不使用夏令时，固定 UTC+8，所以用固定偏移即可，避免 Intl 在旧 iOS 上的开销与差异。
 */
export const TZ_OFFSET_MS = 8 * 3600_000;
const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;
const pad = (n: number) => String(n).padStart(2, '0');

const sh = (ms: number) => new Date(ms + TZ_OFFSET_MS);

/** "2026-11-30" */
export function dayKey(ms: number): string {
  const d = sh(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
/** "2026-11" */
export const monthKey = (ms: number) => dayKey(ms).slice(0, 7);

/** 某月 [开始, 结束) 的 UTC 毫秒 */
export function monthRange(month: string): [number, number] {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const start = Date.UTC(y, m - 1, 1) - TZ_OFFSET_MS;
  const end = Date.UTC(y, m, 1) - TZ_OFFSET_MS;
  return [start, end];
}

/** 当月剩余天数（含今天）与总天数 */
export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** "11月30日" */
export function dayTitle(key: string): string {
  const [, m, d] = key.split('-').map(Number);
  return `${m}月${d}日`;
}
/** "周一" */
export function weekday(key: string): string {
  const [y, m, d] = key.split('-').map(Number) as [number, number, number];
  return WEEK[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!;
}
/** "今天" / "昨天" / "" */
export function relativeDay(key: string, nowMs: number): string {
  if (key === dayKey(nowMs)) return '今天';
  if (key === dayKey(nowMs - 86_400_000)) return '昨天';
  return '';
}
/** "12:31" */
export function clock(ms: number): string {
  const d = sh(ms);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
const CN_MONTH = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
/** "2026-11" → "十一月" */
export const monthTitle = (month: string) => `${CN_MONTH[Number(month.slice(5, 7)) - 1]}月`;

/** <input type="datetime-local"> 的值（上海时间）与 UTC 毫秒互转 */
export function toLocalInput(ms: number): string {
  const d = sh(ms);
  return `${dayKey(ms)}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
export function fromLocalInput(v: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(v);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number) as [number, number, number, number, number, number];
  return Date.UTC(y, mo - 1, d, h, mi) - TZ_OFFSET_MS;
}

/** "2026-11" ± n 个月 → "2026-10" */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${pad((i % 12) + 1)}`;
}
export const prevMonth = (month: string) => addMonths(month, -1);

/** 上海时间的“几号”（1–31） */
export const dayOfMonth = (ms: number) => sh(ms).getUTCDate();

/** 本月还剩几天（含今天）；month 不是 now 所在月份时：过去的月份 0，未来的月份为整月天数 */
export function daysLeftInMonth(month: string, nowMs: number): number {
  const cur = monthKey(nowMs);
  if (month < cur) return 0;
  if (month > cur) return daysInMonth(month);
  return daysInMonth(month) - dayOfMonth(nowMs) + 1;
}

/** 本月已过天数（含今天）；过去的月份为整月，未来的月份为 0 */
export function daysElapsedInMonth(month: string, nowMs: number): number {
  const cur = monthKey(nowMs);
  if (month < cur) return daysInMonth(month);
  if (month > cur) return 0;
  return dayOfMonth(nowMs);
}
