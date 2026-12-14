import { useEffect, useRef } from 'react';
import type { Category, Transaction, TxType } from '../core/types';
import { excludedTitle, TYPE_LABEL, type ExcludedList } from '../core/exclude';
import { formatMoney, formatYuan } from '../core/money';
import { clock, dayKey, dayTitle } from '../core/time';

interface Props {
  month: string;
  type: TxType;
  list: ExcludedList;
  cats: Map<string, Category>;
  onClose: () => void;
  /** 点一行：关掉列表并打开改一笔（退款冲减只提示）。不传则行不可点 */
  onPick?: (t: Transaction) => void;
}

/** 统计页「另有 N 笔支出/收入不计入统计」点开的列表（US-14）：只列当前类型，标题和合计跟着类型。
 * 列表本身只读（没有「改回计入」）；点一行直接打开改一笔，在那里用「不计入」胶囊改。
 * 行上不再重复小标，次行写分类和日期时间。底部面板，固定定位，不依赖外壳 */
export function ExcludedSheet({ month, type, list, cats, onClose, onPick }: Props) {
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
  const cents = type === 'expense' ? list.expense : list.income;
  const sum = list.items.length > 0 ? `${TYPE_LABEL[type]} ${formatMoney(cents)}` : '';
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
            <h2 id="xl-title">{excludedTitle(type)}</h2>
            <p className="xl-sum">
              {Number(month.slice(5))} 月 · {list.items.length} 笔{sum ? ` · ${sum}` : ''}
            </p>
          </div>
          <button type="button" className="xl-close" onClick={onClose}>
            关闭
          </button>
        </div>
        <ul className="xl-list" aria-label={excludedTitle(type)}>
          {list.items.map((t) => {
            const income = t.type === 'income';
            const cat = cats.get(t.category_id);
            const name = cat?.name ?? '已删除分类';
            return (
              <li key={t.id} data-testid="excluded-row">
                <button
                  type="button"
                  className="item excl"
                  onClick={onPick ? () => onPick(t) : undefined}
                  aria-label={`${income ? '收入' : '支出'} ${name} ${formatYuan(t.amount_cents)} 元 ${t.note}，不计入统计`}
                >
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
                </button>
              </li>
            );
          })}
        </ul>
        <p className="xl-hint">点一行打开「改一笔」，可以改回计入</p>
      </div>
    </>
  );
}
