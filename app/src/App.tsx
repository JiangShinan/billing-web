import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import type { Category, Channel, Transaction, TxType } from './core/types';
import { monthKey } from './core/time';
import { formatMoney } from './core/money';
import { rankCategories } from './core/summary';
import {
  addTransaction,
  allCategories,
  getSetting,
  monthTransactions,
  recentTransactions,
  setDeleted,
  type NewTx,
} from './db';
import { useLive, useNow } from './hooks';
import { LedgerPage } from './pages/LedgerPage';
import { StatsPage } from './pages/StatsPage';
import { MePage } from './pages/MePage';
import { getOrderModes } from './category-store';
import { ComingSoon } from './pages/ComingSoon';
import budgetArt from './assets/art/empty-budget-v1.webp';
import { RecordSheet } from './components/RecordSheet';
import { RowActions } from './components/RowActions';
import { MonthGrid } from './components/MonthGrid';
import { useViewMonth } from './view-month';
import { Toast, type ToastData } from './components/Toast';
import { userFacingError } from './core/user-errors';
import { Icon, type IconName } from './components/Icon';

// 分类管理是「我的」下的子页，首屏用不到：懒加载（单独 chunk，PWA 预缓存，离线可用）
const CategoriesPage = lazy(() => import('./pages/CategoriesPage').then((m) => ({ default: m.CategoriesPage })));

type Tab = 'ledger' | 'stats' | 'budget' | 'me';
const TABS: { id: Tab | 'rec'; label: string; icon?: IconName }[] = [
  { id: 'ledger', label: '明细', icon: 'book' },
  { id: 'stats', label: '统计', icon: 'pie' },
  { id: 'rec', label: '记' },
  { id: 'budget', label: '预算', icon: 'wallet' },
  { id: 'me', label: '我的', icon: 'user' },
];
let toastSeq = 0;

export function App() {
  const now = useNow();
  const { month, cur, setMonth, step } = useViewMonth(now);
  const [grid, setGrid] = useState(false);
  const [tab, setTab] = useState<Tab>('ledger');
  /** 「我的」下的子页（分类管理）；切换底栏页签时回到「我的」首页 */
  const [meSub, setMeSub] = useState<'categories' | null>(null);
  const [sheet, setSheet] = useState(false);
  const [rowTx, setRowTx] = useState<Transaction | null>(null);
  const [toast, setToast] = useState<ToastData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [freshId, setFreshId] = useState<string | null>(null);

  const fail = useCallback((e: unknown, what: string) => {
    console.error(what, e);
    setError(userFacingError(what, e));
  }, []);
  const notify = useCallback(
    (text: string, action?: ToastData['action'], sticky = false, detail?: string) =>
      setToast({ id: ++toastSeq, text, action, sticky, detail }),
    [],
  );

  const txs = useLive(
    () => monthTransactions(month),
    [month],
    (e) => fail(e, '读取流水'),
  );
  const catList = useLive(allCategories, [], (e) => fail(e, '读取分类'));
  const recent = useLive(
    () => recentTransactions(now - 30 * 86_400_000),
    [sheet],
    (e) => fail(e, '读取常用分类'),
  );
  const lastChannel = useLive(() => getSetting<Channel | null>('last_channel', 'wechat'), [sheet]);
  const orderModes = useLive(getOrderModes, []);
  const cats = useMemo(() => new Map((catList ?? []).map((c) => [c.id, c])), [catList]);
  const ranked = useMemo<Record<TxType, Category[]>>(
    () => ({
      expense: rankCategories(catList ?? [], recent ?? [], 'expense', now, orderModes?.expense),
      income: rankCategories(catList ?? [], recent ?? [], 'income', now, orderModes?.income),
    }),
    [catList, recent, now, orderModes],
  );

  // 新版本就绪 → 提示刷新（main.tsx 派发）
  useEffect(() => {
    const on = (e: Event) => notify('有新版本', { label: '刷新', run: (e as CustomEvent<() => void>).detail }, true);
    window.addEventListener('jz:need-refresh', on);
    return () => window.removeEventListener('jz:need-refresh', on);
  }, [notify]);

  const onSave = useCallback(
    async (input: NewTx, keepOpen: boolean) => {
      try {
        const t = await addTransaction(input);
        setFreshId(t.id);
        // 记到了别的月（补记上月）→ 跳过去，免得「记了却没看到」；toast 第二行写明，和编辑的「已移到 N 月」同一写法
        const mk = monthKey(t.occurred_at);
        const jumped = mk !== month ? `已记到 ${Number(mk.slice(5))} 月` : undefined;
        if (jumped) setMonth(mk);
        const catName = cats.get(t.category_id)?.name ?? '';
        notify(
          `已记 ${catName} ${formatMoney(t.amount_cents)}`,
          {
            label: '撤销',
            run: () => setDeleted(t.id, true).catch((e) => fail(e, '撤销')),
          },
          false,
          jumped,
        );
        if (!keepOpen) setTab('ledger');
        void navigator.storage?.persist?.(); // 尽量申请持久存储，降低被系统清理的风险
        return true;
      } catch (e) {
        fail(e, '保存');
        return false;
      }
    },
    [cats, notify, fail, setMonth, month],
  );

  const onDelete = useCallback(async () => {
    const t = rowTx;
    setRowTx(null);
    if (!t) return;
    try {
      await setDeleted(t.id, true);
      notify('已删除', { label: '撤销', run: () => setDeleted(t.id, false).catch((e) => fail(e, '撤销')) });
    } catch (e) {
      fail(e, '删除');
    }
  }, [rowTx, notify, fail]);

  const ready = catList !== undefined && lastChannel !== undefined;
  return (
    <div className="app">
      {error && !sheet && (
        <div className="errbar" role="alert" data-testid="errbar">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}>
            知道了
          </button>
        </div>
      )}
      {tab === 'ledger' && (
        <LedgerPage
          month={month}
          cur={cur}
          now={now}
          txs={txs}
          cats={cats}
          freshId={freshId}
          onRowTap={setRowTx}
          onStep={step}
          onBackToCur={() => setMonth(cur)}
          onOpenGrid={() => setGrid(true)}
        />
      )}
      {tab === 'stats' && (
        <StatsPage
          month={month}
          now={now}
          cats={cats}
          onStep={step}
          onBackToCur={() => setMonth(cur)}
          onOpenGrid={() => setGrid(true)}
          onError={(e) => fail(e, '读取统计')}
        />
      )}
      {tab === 'budget' && <ComingSoon title="预算" glyph="预" desc="总预算、分类预算、超支提醒" art={budgetArt} />}
      {tab === 'me' && meSub === null && (
        <MePage notify={notify} fail={fail} onOpenCategories={() => setMeSub('categories')} />
      )}
      {tab === 'me' && meSub === 'categories' && (
        <Suspense fallback={<main className="scroll" aria-busy="true" />}>
          <CategoriesPage cats={catList} monthTxs={txs} notify={notify} onBack={() => setMeSub(null)} />
        </Suspense>
      )}
      <div className="fade" aria-hidden />
      <nav className="tab" aria-label="主导航">
        <div className="dock">
          {TABS.map((t) =>
            t.id === 'rec' ? (
              <button
                type="button"
                key="rec"
                className="rec"
                aria-label="记一笔"
                onClick={() => ready && setSheet(true)}
                data-testid="fab"
              >
                记
              </button>
            ) : (
              <button
                type="button"
                key={t.id}
                aria-current={tab === t.id ? 'page' : undefined}
                onClick={() => {
                  setTab(t.id as Tab);
                  setMeSub(null);
                }}
              >
                {t.icon && <Icon name={t.icon} />}
                {t.label}
              </button>
            ),
          )}
        </div>
      </nav>
      {sheet && ready && (
        <RecordSheet
          ranked={ranked}
          lastChannel={lastChannel}
          onSave={onSave}
          onClose={() => setSheet(false)}
          saveError={error}
          onDismissError={() => setError(null)}
        />
      )}
      {rowTx && (
        <RowActions tx={rowTx} cat={cats.get(rowTx.category_id)} onDelete={onDelete} onClose={() => setRowTx(null)} />
      )}
      {grid && <MonthGrid viewing={month} cur={cur} onPick={setMonth} onClose={() => setGrid(false)} />}
      <Toast toast={toast} onDone={() => setToast(null)} />
    </div>
  );
}
