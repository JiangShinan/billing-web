import type { Category, Transaction } from '../core/types';
import { formatYuan } from '../core/money';
import { clock, dayKey, dayTitle } from '../core/time';
import { CHANNEL_LABEL } from '../labels';
import { isExcluded } from '../core/exclude';
import { ExcludeBadge, ExcludeSwitch } from './ExcludeToggle';

interface Props {
  tx: Transaction;
  cat: Category | undefined;
  onDelete: () => void;
  onClose: () => void;
  /** 改「不计入统计」（US-14）。迭代 1 的「改一笔」面板合入后，这个开关随 ExcludeChip 搬过去 */
  onExclude?: (next: boolean) => void;
}

export function RowActions({ tx, cat, onDelete, onClose, onExclude }: Props) {
  const income = tx.type === 'income';
  return (
    <>
      <div className="scrim" onClick={onClose} aria-hidden />
      <div
        className="action"
        role="dialog"
        aria-modal="true"
        aria-label="这笔记录"
        data-toast-anchor
        data-testid="row-actions"
      >
        <div className="what">
          <span className={`seal${income ? ' in' : ''}`} aria-hidden>
            {cat?.icon ?? '？'}
          </span>
          <div className="m">
            <div>{tx.note || cat?.name}</div>
            <div className="s">
              {isExcluded(tx) && <ExcludeBadge />}
              {[
                cat?.name,
                tx.channel && CHANNEL_LABEL[tx.channel],
                `${dayTitle(dayKey(tx.occurred_at))} ${clock(tx.occurred_at)}`,
              ]
                .filter(Boolean)
                .join('　')}
            </div>
          </div>
          <span className={`a num${income ? ' in' : ''}`}>
            {income ? '+' : '\u2212'}
            {formatYuan(tx.amount_cents)}
          </span>
        </div>
        {onExclude && <ExcludeSwitch value={isExcluded(tx)} onChange={onExclude} />}
        <button type="button" className="btn danger" onClick={onDelete}>
          删除这笔
        </button>
        <button type="button" className="btn" onClick={onClose}>
          取消
        </button>
        <p className="hint">修改金额、分类等完整编辑在迭代 1 提供；现在可以删除后重记。</p>
      </div>
    </>
  );
}
