import { memo } from 'react';
import type { Category, Transaction } from '../core/types';
import { formatYuan } from '../core/money';
import { clock } from '../core/time';
import { CHANNEL_LABEL } from '../labels';
import { isExcluded } from '../core/exclude';
import { ExcludeBadge } from './ExcludeToggle';

interface Props {
  tx: Transaction;
  cat: Category | undefined;
  fresh: boolean;
  onTap: (tx: Transaction) => void;
}

export const TxRow = memo(function TxRow({ tx, cat, fresh, onTap }: Props) {
  const income = tx.type === 'income';
  const name = cat?.name ?? '已删除分类';
  const sub = [name, tx.channel ? CHANNEL_LABEL[tx.channel] : '', clock(tx.occurred_at)].filter(Boolean).join('　');
  const amount = `${income ? '+' : '\u2212'}${formatYuan(tx.amount_cents)}`;
  const excl = isExcluded(tx);
  return (
    <button
      type="button"
      className={`item${fresh ? ' fresh' : ''}${excl ? ' excl' : ''}`}
      onClick={() => onTap(tx)}
      aria-label={`${income ? '收入' : '支出'} ${name} ${formatYuan(tx.amount_cents)} 元 ${tx.note}${excl ? '，不计入统计' : ''}`}
      data-testid="tx-row"
    >
      <span className={`seal${income ? ' in' : ''}`} aria-hidden>
        {cat?.icon ?? '？'}
      </span>
      <span className="m">
        <span className="n">{tx.note || name}</span>
        {excl ? (
          <span className="s">
            <ExcludeBadge />
            <span className="st">{sub}</span>
          </span>
        ) : (
          <span className="s">{sub}</span>
        )}
      </span>
      <span className={`a${income ? ' in' : ''}`} aria-hidden>
        {amount}
      </span>
    </button>
  );
});
