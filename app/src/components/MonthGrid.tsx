import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { earliestMonth, yearTransactions } from '../db';
import { useLive } from '../hooks';
import { monthCells, summarizeYear, yearBounds } from '../core/view-month';
import { Icon } from './Icon';

/** 收起动画时长，和 .sheet.closing 一致 */
const CLOSE_MS = 180;

interface Props {
  viewing: string;
  cur: string;
  /** 选了某个月：立刻切月（面板后面的页面先换），面板随后自己收起再调 onClose */
  onPick: (month: string) => void;
  /** 收起动画（180ms）播完后调用；开启「减少动态效果」时立即调用 */
  onClose: () => void;
}

/** 月份面板（§7A.1 / 04-month）：年份切换 + 4×3 网格，带月支出；未来月不可点，无记录的月可点。 */
export function MonthGrid({ viewing, cur, onPick, onClose }: Props) {
  const [year, setYear] = useState(() => Number(viewing.slice(0, 4)));
  const txs = useLive(() => yearTransactions(year), [year]);
  const earliest = useLive(earliestMonth, []);
  const { min, max } = yearBounds(earliest, cur);
  const cells = useMemo(() => {
    const cs = monthCells(year, summarizeYear(txs ?? [], year), viewing, cur);
    // 数据还没读出来时不写「无记录」，免得闪一下
    return txs
      ? cs
      : cs.map((c) => ({ ...c, sub: '', label: c.state === 'future' ? c.label : `${year} 年 ${c.n} 月` }));
  }, [txs, year, viewing, cur]);

  const root = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const dismiss = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return onClose();
    setClosing(true);
    setTimeout(onClose, CLOSE_MS);
  }, [onClose]);
  const pick = (m: string) => {
    if (closingRef.current) return;
    onPick(m);
    dismiss();
  };
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const first = root.current?.querySelector<HTMLElement>('[data-sel="1"]') ?? root.current;
    first?.focus();
    return () => opener?.focus?.();
  }, []);
  // Esc 挂在 document 上：年份按钮到头后变成 disabled，焦点会掉回 body，挂在对话框上的 onKeyDown 就收不到了
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && dismiss();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [dismiss]);
  // 焦点落在刚变成 disabled 的年份按钮上时，把焦点拉回面板，键盘 / 读屏用户不丢位置
  useEffect(() => {
    if (
      !root.current?.contains(document.activeElement) ||
      (document.activeElement as HTMLButtonElement | null)?.disabled
    )
      root.current?.focus();
  }, [year]);

  return (
    <>
      <div className={`scrim${closing ? ' closing' : ''}`} onClick={dismiss} aria-hidden />
      <div
        ref={root}
        className={`action mgrid${closing ? ' closing' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="选择月份"
        data-testid="month-grid"
        tabIndex={-1}
      >
        <div className="mg-top">
          <h2>选择月份</h2>
          <button type="button" className="mg-close" onClick={dismiss}>
            关闭
          </button>
        </div>
        <div className="mg-year">
          <button type="button" aria-label="上一年" disabled={year <= min} onClick={() => setYear(year - 1)}>
            <Icon name="left" />
          </button>
          <b className="num" data-testid="month-grid-year" aria-live="polite">
            {year}
          </b>
          <button type="button" aria-label="下一年" disabled={year >= max} onClick={() => setYear(year + 1)}>
            <Icon name="right" />
          </button>
        </div>
        <div className="mg-grid" role="grid" aria-label={`${year} 年`}>
          {[0, 1, 2].map((r) => (
            <div className="mg-row" role="row" key={r}>
              {cells.slice(r * 4, r * 4 + 4).map((c) => (
                <div role="gridcell" key={c.month} aria-selected={c.state === 'viewing'}>
                  <button
                    type="button"
                    className={`mg-cell ${c.state}${c.isCurrent ? ' is-cur' : ''}`}
                    aria-label={c.label}
                    aria-disabled={c.state === 'future' || undefined}
                    data-month={c.month}
                    data-sel={c.state === 'viewing' ? '1' : undefined}
                    onClick={() => c.state !== 'future' && pick(c.month)}
                  >
                    {c.isCurrent && <i className="mg-tag">本月</i>}
                    <span className="mn">{c.n}月</span>
                    <span className="ms">{c.sub}</span>
                  </button>
                </div>
              ))}
            </div>
          ))}
        </div>
        {viewing !== cur && (
          <button type="button" className="btn primary mg-cur" data-testid="month-grid-cur" onClick={() => pick(cur)}>
            回到本月
          </button>
        )}
      </div>
    </>
  );
}
