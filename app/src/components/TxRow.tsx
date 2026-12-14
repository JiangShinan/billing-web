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
  // 副标题 = 分类名 + 渠道 + 时间。名字可省略（…），渠道和时间不能丢也不折行；textContent 仍是原来的整串
  const rest = [tx.channel ? CHANNEL_LABEL[tx.channel] : '', clock(tx.occurred_at)]
    .filter(Boolean)
    .map((x) => '　' + x)
    .join('');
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
        {excl ? (
          <span className="n-x">
            <ExcludeBadge />
            <span className="n">{tx.note || name}</span>
          </span>
        ) : (
          <span className="n">{tx.note || name}</span>
        )}
        <span className="s">
          <span className="s-n">{name}</span>
          <span className="s-r">{rest}</span>
        </span>
      </span>
      <span className={`a${income ? ' in' : ''}`} aria-hidden>
        {amount}
      </span>
    </button>
  );
});
