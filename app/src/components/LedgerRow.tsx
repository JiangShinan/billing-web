import { useEffect, type RefObject } from 'react';
import type { Category, Transaction } from '../core/types';
import { formatYuan } from '../core/money';
import { SwipeRow } from './SwipeRow';
import { TxRow } from './TxRow';

/** 流水行的交互（明细页和分类下钻页共用，行为一致）：点行 = 改一笔；左滑 / 读屏按钮 = 删除（带撤销） */
export interface RowHandlers {
  onTap: (t: Transaction) => void;
  onDelete: (t: Transaction) => void;
  /** 当前展开左滑的那一行；同一时间只开一行 */
  swipeId: string | null;
  onSwipeId: (id: string | null) => void;
}

interface Props {
  tx: Transaction;
  cat: Category | undefined;
  fresh: boolean;
  rows: RowHandlers;
}

/** 一条流水：左滑容器 + 行本身 + 紧跟其后的读屏删除按钮（§3A.6 ②，视觉隐藏，焦点顺序紧跟该行） */
export function LedgerRow({ tx, cat, fresh, rows }: Props) {
  const name = cat?.name ?? '已删除分类';
  const yuan = formatYuan(Math.abs(tx.amount_cents)).replace(/\.00$/, '');
  return (
    <div>
      <SwipeRow id={tx.id} openId={rows.swipeId} onOpenId={rows.onSwipeId} onDelete={() => rows.onDelete(tx)}>
        <TxRow tx={tx} cat={cat} fresh={fresh} onTap={rows.onTap} />
      </SwipeRow>
      <button
        type="button"
        className="sr-only"
        data-testid="sr-delete"
        aria-label={`删除，${name} ${yuan}元`}
        onClick={() => rows.onDelete(tx)}
      >
        删除
      </button>
    </div>
  );
}

/** 列表开始纵向滚动、或点到行外，就收起已展开的左滑行 */
export function useSwipeDismiss(scroller: RefObject<HTMLElement | null>, onSwipeId: (id: string | null) => void) {
  useEffect(() => {
    const sc = scroller.current;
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
  }, [scroller, onSwipeId]);
}
