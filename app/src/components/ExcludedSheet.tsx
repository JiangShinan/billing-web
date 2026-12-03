import { useEffect, useRef } from 'react';
import type { Category } from '../core/types';
import type { ExcludedList } from '../core/exclude';
import { formatMoney, formatYuan } from '../core/money';
import { clock, dayKey, dayTitle } from '../core/time';

interface Props {
  month: string;
  list: ExcludedList;
  cats: Map<string, Category>;
  onClose: () => void;
}

/** 统计页「另有 N 笔不计入统计」点开的列表（US-14）：只读，收支都列，按时间倒序。整张列表都是不计入的，行上不再重复小标，
 * 次行写分类和日期时间（跨日）。底部面板，固定定位，不依赖外壳 */
export function ExcludedSheet({ month, list, cats, onClose }: Props) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    root.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
  }, [onClose]);
  const sum = [
    list.expense > 0 && `支出 ${formatMoney(list.expense)}`,
    list.income > 0 && `收入 ${formatMoney(list.income)}`,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden />
      <div
        ref={root}
        className="action xl-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="xl-title"
        data-testid="excluded-list"
        tabIndex={-1}
      >
        <div className="xl-top">
          <div>
            <h2 id="xl-title">不计入统计</h2>
            <p className="xl-sum">
              {Number(month.slice(5))} 月 · {list.items.length} 笔{sum ? ` · ${sum}` : ''}
            </p>
          </div>
          <button type="button" className="xl-close" onClick={onClose}>
            关闭
          </button>
        </div>
        <ul className="xl-list" aria-label="不计入统计的记录">
          {list.items.map((t) => {
            const income = t.type === 'income';
            const cat = cats.get(t.category_id);
            const name = cat?.name ?? '已删除分类';
            return (
              <li key={t.id} className="item excl" data-testid="excluded-row">
                <span className={`seal${income ? ' in' : ''}`} aria-hidden>
                  {cat?.icon ?? '？'}
                </span>
                <span className="m">
                  <span className="n">{t.note || name}</span>
                  <span className="s">
                    <span className="st">{`${name}　${dayTitle(dayKey(t.occurred_at))} ${clock(t.occurred_at)}`}</span>
                  </span>
                </span>
                <span className={`a${income ? ' in' : ''}`}>
                  <span className="sr-only">{income ? '收入' : '支出'}</span>
                  {income ? '+' : '\u2212'}
                  {formatYuan(t.amount_cents)}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="xl-hint">改回计入：在明细里点这笔，打开「不计入统计」开关</p>
      </div>
    </>
  );
}
