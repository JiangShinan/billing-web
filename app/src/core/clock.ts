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

/**
 * F9：用服务器时间校正本机时钟（docs/08-backend-design.md 4.7）。
 * 每个同步响应带 server_time；用请求往返的中点估计偏移：offset = server_time − (发出 + 收到) / 2。
 * 打戳用 max(Date.now() + offset, prev + 1)；服务端会拒绝比它快 5 分钟以上的 updated_at（CLOCK_SKEW）。
 */
export const SKEW_WARN_MS = 2 * 60_000; // 偏移超过 2 分钟时在“我的”页提示
export const SERVER_SKEW_LIMIT_MS = 5 * 60_000; // 服务端 CLOCK_SKEW 阈值

export interface ClockSample {
  server_time: number;
  sent_at: number;
  received_at: number;
}

/** 单次样本的偏移（毫秒，正数 = 本机慢）；往返时间为负（时钟在请求期间被改）时返回 null */
export function offsetFromSample(s: ClockSample): number | null {
  const rtt = s.received_at - s.sent_at;
  if (!Number.isFinite(rtt) || rtt < 0 || !Number.isFinite(s.server_time)) return null;
  return Math.round(s.server_time - (s.sent_at + s.received_at) / 2);
}

/** 多个样本取往返最短的那个（误差最小，误差上界 = rtt / 2） */
export function bestOffset(samples: readonly ClockSample[]): number | null {
  let best: { off: number; rtt: number } | null = null;
  for (const s of samples) {
    const off = offsetFromSample(s);
    if (off === null) continue;
    const rtt = s.received_at - s.sent_at;
    if (!best || rtt < best.rtt) best = { off, rtt };
  }
  return best?.off ?? null;
}

export const correctedNow = (deviceNowMs: number, offsetMs: number) => Math.trunc(deviceNowMs + offsetMs);
export const isSkewed = (offsetMs: number) => Math.abs(offsetMs) > SKEW_WARN_MS;
