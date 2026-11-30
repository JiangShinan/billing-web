/**
 * 打戳（F5 / F10，docs/08-backend-design.md 2.4、4.3）。纯函数。
 *
 * - updated_at = max(当前时间, 上一版 updated_at + 1)：同一记录每次修改严格递增，
 *   手机时钟回拨也不会让新的修改（包括删除）输给旧版本；同一毫秒写两次也不会撞戳（F10）。
 * - device_id 每次写入都改成本机：LWW 平局按 device_id 字典序裁决（服务端同一规则）。
 * - created_at 不可变：有上一版就沿用上一版的。
 */
import type { SyncFields } from './types';

export function nextUpdatedAt(prevUpdatedAt: number | null | undefined, nowMs: number): number {
  return Math.max(Math.trunc(nowMs), (prevUpdatedAt ?? -1) + 1);
}

export function stamp<T extends SyncFields>(next: T, prev: SyncFields | undefined, nowMs: number, deviceId: string): T {
  return {
    ...next,
    created_at: prev ? prev.created_at : next.created_at,
    updated_at: nextUpdatedAt(prev?.updated_at, nowMs),
    device_id: deviceId,
  };
}

/** LWW 比较（与服务端 4.3 一致）：a 是否胜过 b。都相等视为重放，返回 false */
export function wins(a: Pick<SyncFields, 'updated_at' | 'device_id'>, b: Pick<SyncFields, 'updated_at' | 'device_id'>) {
  return a.updated_at > b.updated_at || (a.updated_at === b.updated_at && a.device_id > b.device_id);
}
