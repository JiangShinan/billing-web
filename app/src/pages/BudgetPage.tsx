import { useMemo, type CSSProperties } from 'react';
import { pctText, totalBudgetView } from '../core/budget';
import { formatMoney } from '../core/money';
import { monthTitle } from '../core/time';
import { allBudgets, monthTransactions } from '../db';
import { useLive } from '../hooks';
import { useViewMonthContext } from '../view-month-context';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import { ProgressBar } from '../components/BudgetBar';
import budgetArt from '../assets/art/empty-budget-v1.webp';

interface Props {
  now: number;
  /** 打开预算面板（只有当月能设，§8.7）；current = 现在的总预算（分），没设为 null */
  onEdit: (current: number | null) => void;
  /** 点胶囊中间的月份标题：打开 App 里的月份面板（§7A.1，明细 / 统计 / 预算共用） */
  onOpenGrid: () => void;
  onError?: (e: unknown) => void;
}

/** “共 ¥5,000”：整元不写 .00 */
const short = (cents: number) => formatMoney(cents).replace(/\.00$/, '');

/**
 * 预算页第一版（design-system §8.1 / §8.2 / §8.3 / §8.7；US-19、US-21、US-23）：总预算 + 日均可花。
 * 分类预算、跨阈值提示后续再做。月份取自 ViewMonthProvider（与统计页共用）。
 */
export function BudgetPage({ now, onEdit, onOpenGrid, onError }: Props) {
  const { month, cur, step } = useViewMonthContext();
  const budgets = useLive(allBudgets, [], onError);
  const txs = useLive(() => monthTransactions(month), [month], onError);
  const v = useMemo(
    () => (budgets && txs ? totalBudgetView(budgets, txs, month, now) : undefined),
    [budgets, txs, month, now],
  );
  const isCur = month === cur;
  const mm = Number(month.slice(5));
  const loading = v === undefined;

  return (
    <main className="scroll budget" aria-labelledby="budget-title" aria-busy={loading || undefined}>
      <header className="hd rise">
        <h1 id="budget-title">预算</h1>
        <div className="bd-hr">
          {!isCur && (
            <span className="bd-ro" data-testid="budget-readonly">
              只读
            </span>
          )}
          <div className="msw" role="group" aria-label="切换月份">
            <button type="button" aria-label="上个月" onClick={() => step(-1)}>
              <Icon name="left" />
            </button>
            {/* 和统计页一样：胶囊中间是可点的月份标题，打开年月网格面板。可读名用 aria-label 补「选择月份」 */}
            <button
              type="button"
              className="mt"
              data-testid="budget-month"
              aria-haspopup="dialog"
              aria-live="polite"
              aria-label={`${month.slice(0, 4)} 年 ${mm} 月，选择月份`}
              onClick={onOpenGrid}
            >
              {month.slice(0, 4) !== cur.slice(0, 4) && <small>{month.slice(0, 4)}年</small>}
              {monthTitle(month)}
            </button>
            <button type="button" aria-label="下个月" onClick={() => step(1)} disabled={month >= cur}>
              <Icon name="right" />
            </button>
          </div>
          {isCur && v && (
            <button type="button" className="bd-edit" onClick={() => onEdit(v.budget_cents)} data-testid="budget-edit">
              编辑
            </button>
          )}
        </div>
      </header>
      {v === null &&
        (isCur ? (
          <EmptyState
            glyph="预"
            title="还没有设预算"
            desc="给每月花销定个总预算，快超出时会提醒你"
            testId="empty"
            art={budgetArt}
          >
            <button type="button" className="btn primary bd-set" onClick={() => onEdit(null)} data-testid="budget-set">
              设置月预算
            </button>
          </EmptyState>
        ) : (
          <EmptyState glyph="预" title={`${mm} 月未设预算`} desc="预算只能从当月起设" testId="empty" art={budgetArt} />
        ))}
      {v && (
        <section
          className={`bd-card rise ${v.level}`}
          style={{ '--i': 1 } as CSSProperties}
          aria-label="总预算"
          data-testid="budget-total"
        >
          {(() => {
            const head = (
              <>
                <span className="bd-top">
                  <span className="bd-lb">{v.readonly ? `${mm} 月预算` : '本月还能花'}</span>
                  <span className="bd-of" data-testid="budget-total-amount">
                    共 {short(v.budget_cents)}
                  </span>
                </span>
                <span className={`bd-big num${v.level === 'over' ? ' over' : ''}`} data-testid="budget-remaining">
                  {v.readonly ? (
                    <small>{v.level === 'over' ? '超支' : '结余'}</small>
                  ) : (
                    v.level === 'over' && <small>已超支</small>
                  )}
                  <span className="yen">¥</span>
                  {formatMoney(v.level === 'over' ? v.over_cents : v.remaining_cents, { symbol: false, sign: 'never' })}
                </span>
              </>
            );
            return v.readonly ? (
              <div className="bd-hero">{head}</div>
            ) : (
              <button
                type="button"
                className="bd-hero"
                onClick={() => onEdit(v.budget_cents)}
                aria-label={`${v.level === 'over' ? `已超支 ${formatMoney(v.over_cents)}` : `本月还能花 ${formatMoney(v.remaining_cents)}`}，共 ${short(v.budget_cents)}，点按编辑`}
              >
                {head}
              </button>
            );
          })()}
          <div className="bd-track">
            <ProgressBar s={v} tick={v.time_permille} testId="budget-bar" />
            {v.today && (
              <span
                className="bd-today"
                style={{ '--x': `${(v.time_permille ?? 0) / 10}%` } as CSSProperties}
                data-testid="budget-today"
              >
                今天 {v.today.day}/{v.today.days}
              </span>
            )}
          </div>
          <div className="bd-cols">
            {v.readonly ? (
              <>
                <span>
                  <span className="kl">预算</span>
                  <b className="num">{formatMoney(v.budget_cents)}</b>
                </span>
                <span data-testid="budget-used">
                  <span className="kl">已用</span>
                  <b className={`num${v.level === 'over' ? ' over' : ''}`}>{formatMoney(v.used_cents)}</b>
                  <small>（{pctText(v.used_permille)}）</small>
                </span>
              </>
            ) : (
              <>
                <span data-testid="budget-used">
                  <span className="kl">已用</span>
                  <b className="num">{formatMoney(v.used_cents)}</b>
                  <small>（{pctText(v.used_permille)}）</small>
                </span>
                {v.level === 'over' ? (
                  <span data-testid="budget-daily">
                    <span className="kl">本月还剩</span>
                    <b className="num">{v.days_left} 天</b>
                  </span>
                ) : (
                  <span data-testid="budget-daily">
                    <span className="kl">日均可花</span>
                    <b className="num">{formatMoney(v.daily ?? 0)}</b>
                    <small>还剩 {v.days_left} 天</small>
                  </span>
                )}
              </>
            )}
          </div>
          {v.level === 'warn' && (
            <p className="bd-note" data-testid="budget-note">
              注意：本月预算已用 {pctText(v.used_permille)}
            </p>
          )}
        </section>
      )}
    </main>
  );
}
