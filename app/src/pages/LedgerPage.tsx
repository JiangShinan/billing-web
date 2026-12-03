import { useEffect, useMemo, type CSSProperties } from 'react';
import type { Category, Transaction } from '../core/types';
import { groupByDay, monthTotals } from '../core/summary';
import { formatMoney, formatYuan } from '../core/money';
import { dayTitle, monthTitle, relativeDay, weekday } from '../core/time';
import { TxRow } from '../components/TxRow';
import { SwipeRow } from '../components/SwipeRow';
import ledgerArt from '../assets/art/empty-ledger-v1.webp';
import { EmptyState } from '../components/EmptyState';

interface Props {
  month: string;
  now: number;
  txs: Transaction[] | undefined;
  cats: Map<string, Category>;
  freshId: string | null;
  onRowTap: (t: Transaction) => void;
  onDelete: (t: Transaction) => void;
  /** 当前展开左滑的那一行；同一时间只开一行 */
  swipeId: string | null;
  onSwipeId: (id: string | null) => void;
}

const heroSize = (cents: number) => {
  const n = formatYuan(Math.abs(cents)).length;
  return n > 11 ? ' l' : n > 9 ? ' m' : '';
};

export function LedgerPage({ month, now, txs, cats, freshId, onRowTap, onDelete, swipeId, onSwipeId }: Props) {
  const totals = useMemo(() => monthTotals(txs ?? []), [txs]);
  const groups = useMemo(() => groupByDay(txs ?? []), [txs]);
  // 开始纵向滚动、或点到行外，就收起（同一时间只开一行）
  useEffect(() => {
    const sc = document.querySelector('main.scroll');
    if (!sc) return;
    const close = () => onSwipeId(null);
    const onDown = (e: Event) => {
      const t = e.target;
      if (t instanceof Element && t.closest('[data-testid="swipe-row"]')) return;
      close();
    };
    sc.addEventListener('scroll', close, { passive: true });
    document.addEventListener('pointerdown', onDown);
    return () => {
      sc.removeEventListener('scroll', close);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [onSwipeId]);
  return (
    <main className="scroll" aria-labelledby="ledger-title">
      <header className="hd rise">
        <h1 id="ledger-title">
          {monthTitle(month)}
          <small>{month.slice(0, 4)}</small>
        </h1>
      </header>
      <section className="sum rise" style={{ '--i': 1 } as CSSProperties} aria-label="本月合计" data-testid="summary">
        <div className="lb">本月支出</div>
        <div className={`big num${heroSize(totals.expense)}`} data-testid="sum-expense">
          <span className="yen">¥</span>
          {formatYuan(totals.expense)}
        </div>
        <div className="row">
          <span>
            <span className="kl">收入</span>
            <b className={`num${totals.income > 0 ? ' in' : ''}${heroSize(totals.income)}`} data-testid="sum-income">
              {formatMoney(totals.income)}
            </b>
          </span>
          <span>
            <span className="kl">结余</span>
            <b className={`num${heroSize(totals.balance)}`} data-testid="sum-balance">
              {formatMoney(totals.balance)}
            </b>
          </span>
        </div>
      </section>
      {txs && groups.length === 0 && (
        <EmptyState
          glyph="空"
          title="这个月还没有记录"
          desc="点下方「记」，记下第一笔"
          testId="empty"
          art={ledgerArt}
          hint={
            <svg
              className="arrow"
              viewBox="0 0 90 92"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M18 6c30 4 48 22 42 52-1 8-4 16-9 22" strokeDasharray="1 7" />
              <path d="M42 72l9 10 11-9" />
            </svg>
          }
        />
      )}
      {groups.map((g, i) => {
        const rel = relativeDay(g.day, now);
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
                {g.expense !== 0 && <span className="tp">{`支出 ${formatMoney(g.expense)}`}</span>}
                {g.expense !== 0 && g.income !== 0 && '　'}
                {g.income !== 0 && <span className="tp">{`收入 ${formatMoney(g.income)}`}</span>}
              </span>
            </h2>
            <div className="card">
              {g.items.map((t) => {
                const cat = cats.get(t.category_id);
                const name = cat?.name ?? '已删除分类';
                const yuan = formatYuan(Math.abs(t.amount_cents)).replace(/\.00$/, '');
                return (
                  <div key={t.id}>
                    <SwipeRow id={t.id} openId={swipeId} onOpenId={onSwipeId} onDelete={() => onDelete(t)}>
                      <TxRow tx={t} cat={cat} fresh={t.id === freshId} onTap={onRowTap} />
                    </SwipeRow>
                    <button
                      type="button"
                      className="sr-only"
                      data-testid="sr-delete"
                      aria-label={`删除，${name} ${yuan}元`}
                      onClick={() => onDelete(t)}
                    >
                      删除
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </main>
  );
}
