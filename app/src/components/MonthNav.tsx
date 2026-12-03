import { monthTitle } from '../core/time';
import { canGoNext } from '../core/view-month';
import { Icon } from './Icon';

interface Props {
  month: string;
  cur: string;
  onStep: (n: number) => void;
  onBackToCur: () => void;
  /** 有 onOpenGrid 时，胶囊中间是可点的月份标题（统计页）；明细页的标题在 h1 里，胶囊只有 ‹ › */
  onOpenGrid?: () => void;
}

/** 头部月份切换（§7A.1）：‹ › 各 44×44，查看历史月时多一个「回到本月」。左右滑页面不切月（会和行左滑冲突）。 */
export function MonthNav({ month, cur, onStep, onBackToCur, onOpenGrid }: Props) {
  const mo = Number(month.slice(5));
  return (
    <div className="hd-r">
      {month !== cur && (
        <button type="button" className="msw-back" data-testid="month-back-cur" onClick={onBackToCur}>
          <span>回到本月</span>
        </button>
      )}
      <div className="msw" role="group" aria-label="切换月份">
        <button type="button" aria-label="上个月" onClick={() => onStep(-1)}>
          <Icon name="left" />
        </button>
        {onOpenGrid && (
          <button
            type="button"
            className="mt"
            data-testid="month-title"
            aria-haspopup="dialog"
            aria-label={`${month.slice(0, 4)} 年 ${mo} 月，选择月份`}
            onClick={onOpenGrid}
          >
            {month.slice(0, 4) !== cur.slice(0, 4) && <small>{month.slice(0, 4)}年</small>}
            {monthTitle(month)}
          </button>
        )}
        <button type="button" aria-label="下个月" onClick={() => onStep(1)} disabled={!canGoNext(month, cur)}>
          <Icon name="right" />
        </button>
      </div>
    </div>
  );
}
