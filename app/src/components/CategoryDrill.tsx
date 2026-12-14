import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import type { Category } from '../core/types';
import { drillSummary, drillTitle, drillTransactions, type DrillTarget } from '../core/drill';
import { groupByDay } from '../core/summary';
import { formatMoney } from '../core/money';
import { dayTitle, relativeDay, weekday } from '../core/time';
import { monthTransactions } from '../db';
import { useLive } from '../hooks';
import { EmptyState } from './EmptyState';
import { Icon } from './Icon';
import { LedgerRow, useSwipeDismiss, type RowHandlers } from './LedgerRow';

/**
 * 分类下钻页（US-25）：顶栏「‹ 统计」+ 标题「餐饮 · 11月」+ 概要「12 笔 · 合计 ¥600.00」+ 按日分组的流水（和明细页同一套 TxRow）。
 * 纯展示：数据来自统计页已有的 liveQuery（记录被删除 / 撤销后这里自动更新），不读库。
 * 流水行和明细页同一套 LedgerRow：点一行 → 改一笔；左滑 / 读屏按钮 → 删除（带撤销）。
 */
interface Props {
  target: DrillTarget;
  cats: Map<string, Category>;
  now: number;
  onBack: () => void;
  rows: RowHandlers;
}

export function CategoryDrill({ target, cats, now, onBack, rows }: Props) {
  // 只读本月流水；liveQuery：删除 / 撤销后自动更新
  const txs = useLive(() => monthTransactions(target.month), [target.month]);
  const r = useMemo(() => drillTransactions(txs ?? [], target), [txs, target]);
  const groups = useMemo(() => groupByDay(r.items), [r.items]);
  const first = cats.get(target.ids[0] ?? '');
  const name = target.ids.length > 1 ? '其他' : (first?.name ?? '未分类');
  const title = drillTitle(name, target.month);
  const h1 = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    h1.current?.focus({ preventScroll: true });
  }, []);
  const scroller = useRef<HTMLElement>(null);
  useSwipeDismiss(scroller, rows.onSwipeId);

  return (
    <main className="scroll drill" aria-labelledby="drill-title" data-testid="drill-page" ref={scroller}>
      <header className="dr-hd rise">
        <button type="button" className="dr-back" onClick={onBack} data-testid="drill-back">
          <Icon name="left" />
          <span>统计</span>
        </button>
      </header>
      <div className="dr-top rise" style={{ '--i': 1 } as CSSProperties}>
        <h1 id="drill-title" className="dr-t" tabIndex={-1} ref={h1} aria-label={title}>
          <span className="dr-n">{name}</span>
          {first?.deleted_at ? <em>已删除</em> : null}
          <span className="dr-m"> · {Number(target.month.slice(5))}月</span>
        </h1>
        {r.count > 0 && (
          <p className="dr-sum num" data-testid="drill-summary">
            {drillSummary(r.count, formatMoney(r.cents))}
          </p>
        )}
        {r.excluded > 0 && <p className="dr-ex">另有 {r.excluded} 笔不计入统计，未列出</p>}
      </div>
      {txs && r.count === 0 && (
        <EmptyState
          glyph="空"
          title={`这个月没有「${name}」记录`}
          desc="记录被删除或改了分类时，这里会变空"
          testId="drill-empty"
        />
      )}
      {groups.map((g, i) => {
        const rel = relativeDay(g.day, now);
        const total = target.type === 'expense' ? g.expense : g.income;
        return (
          <section
            className="day rise"
            style={{ '--i': Math.min(i + 2, 5) } as CSSProperties}
            key={g.day}
            aria-label={dayTitle(g.day)}
            data-testid="day-group"
          >
            <h2 className="day-h">
              <span className="d">
                {dayTitle(g.day)}
                <span>
                  {weekday(g.day)}
                  {rel && `　${rel}`}
                </span>
              </span>
              <span className="t num">
                <span className="tp">{`${target.type === 'expense' ? '支出' : '收入'} ${formatMoney(total)}`}</span>
              </span>
            </h2>
            <div className="card">
              {g.items.map((t) => (
                <LedgerRow key={t.id} tx={t} cat={cats.get(t.category_id)} fresh={false} rows={rows} />
              ))}
            </div>
          </section>
        );
      })}
    </main>
  );
}
