import { useCallback, useEffect, useState } from 'react';
import { monthKey } from './core/time';
import { VIEW_MONTH_KEY, resolveViewMonth, stepMonth } from './core/view-month';

function readStored(): string | null {
  try {
    return sessionStorage.getItem(VIEW_MONTH_KEY);
  } catch {
    return null;
  }
}

/**
 * 当前查看的月份（US-15，明细 / 统计共用；预算上线后同样接入）。
 * - 存 sessionStorage：主屏 PWA 冷启动是新会话，自然回到本月（Q9）。
 * - 自然月变了（跨月后回到前台、整点刷新）也回到本月：now 变化时比较一次。
 * - 不能看未来月。
 */
export function useViewMonth(now: number) {
  const cur = monthKey(now);
  const [month, setMonthState] = useState(() => resolveViewMonth(readStored(), cur));
  const [seenCur, setSeenCur] = useState(cur);
  if (seenCur !== cur) {
    setSeenCur(cur);
    setMonthState(cur);
  }
  useEffect(() => {
    try {
      sessionStorage.setItem(VIEW_MONTH_KEY, month);
    } catch {
      /* 隐私模式等写不进去：只是不记住，不影响使用 */
    }
  }, [month]);
  const setMonth = useCallback((m: string) => setMonthState(resolveViewMonth(m, cur)), [cur]);
  const step = useCallback((n: number) => setMonthState((m) => stepMonth(m, n, cur)), [cur]);
  return { month, cur, setMonth, step };
}
