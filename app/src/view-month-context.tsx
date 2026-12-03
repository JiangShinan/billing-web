import { createContext, useContext, type ReactNode } from 'react';
import { useViewMonth } from './view-month';

/** 当前查看月份的值：和 useViewMonth 返回的形状完全一样（month / cur / setMonth / step） */
export type ViewMonth = ReturnType<typeof useViewMonth>;

const Ctx = createContext<ViewMonth | null>(null);

/**
 * 当前查看月份（ADR-0007、docs/09 Q9）：放在 App 根节点，明细 / 统计 / 预算三个 Tab 共用，
 * 页面从 useViewMonthContext() 取，不再各自持有月份或从 props 传。
 * 状态本身就是 useViewMonth（sessionStorage、跨月回本月、不能看未来），这里只把它放进 Context。
 */
export function ViewMonthProvider({ now, children }: { now: number; children: ReactNode }) {
  const v = useViewMonth(now);
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}

export function useViewMonthContext(): ViewMonth {
  const v = useContext(Ctx);
  if (!v) throw new Error('useViewMonthContext 必须在 ViewMonthProvider 里使用');
  return v;
}
