import { liveQuery } from 'dexie';
import { useEffect, useState } from 'react';

/** 订阅 IndexedDB 查询；数据变化自动刷新（Dexie liveQuery）。undefined = 加载中。 */
export function useLive<T>(
  query: () => Promise<T>,
  deps: readonly unknown[],
  onError?: (e: unknown) => void,
): T | undefined {
  const [value, setValue] = useState<T>();
  useEffect(() => {
    const sub = liveQuery(query).subscribe({ next: setValue, error: (e) => onError?.(e) });
    return () => sub.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return value;
}

/** 当前时间，每分钟刷新一次（跨日/跨月时列表自动切换） */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    const vis = () => document.visibilityState === 'visible' && setNow(Date.now());
    document.addEventListener('visibilitychange', vis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', vis);
    };
  }, [intervalMs]);
  return now;
}
