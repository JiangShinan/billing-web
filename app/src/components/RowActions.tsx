import type { Category, Transaction } from '../core/types';
import { formatYuan } from '../core/money';
import { clock, dayKey, dayTitle } from '../core/time';
import { CHANNEL_LABEL } from '../labels';

interface Props {
  tx: Transaction;
  cat: Category | undefined;
  /** 缺省 = 不显示“编辑这笔”（退款冲减等金额键盘表示不了的记录） */
  onEdit?: () => void;
  onDelete: () => void;
  onClose: () => void;
}

export function RowActions({ tx, cat, onEdit, onDelete, onClose }: Props) {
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
        {onEdit ? (
          <button type="button" className="btn primary" onClick={onEdit} data-testid="row-edit">
            编辑这笔
          </button>
        ) : null}
        <button type="button" className="btn danger" onClick={onDelete}>
          删除这笔
        </button>
        <button type="button" className="btn" onClick={onClose}>
          取消
        </button>
      </div>
    </>
  );
}
