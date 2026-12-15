import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Category, Channel, Transaction, TxType } from './core/types';
import { monthKey } from './core/time';
import { formatMoney } from './core/money';
import { rankCategories } from './core/summary';
import { isEditable } from './core/edit';
import {
  addTransaction,
  allCategories,
  getSetting,
  monthTransactions,
  recentTransactions,
  restoreTransaction,
  setBudget,
  setDeleted,
  updateTransaction,
  type NewTx,
} from './db';
import { useLive, useNow } from './hooks';
import { LedgerPage } from './pages/LedgerPage';
import { StatsPage } from './pages/StatsPage';
import { MePage } from './pages/MePage';
import { getOrderModes } from './category-store';
import { ViewMonthProvider } from './view-month-context';
import { RecordSheet } from './components/RecordSheet';
import type { RowHandlers } from './components/LedgerRow';
import { MonthGrid } from './components/MonthGrid';
import { useViewMonthContext } from './view-month-context';
import { Toast, type ToastData } from './components/Toast';
import { UpdateBanner, useBannerOpen } from './components/UpdateBanner';
import { userFacingError } from './core/user-errors';
import { Icon, type IconName } from './components/Icon';

// 分类管理是「我的」下的子页，首屏用不到：懒加载（单独 chunk，PWA 预缓存，离线可用）
// 预算页和预算面板只在点「预算」页签 / 打开面板时才用：懒加载（单独 chunk，PWA 预缓存，离线可用）
const BudgetPage = lazy(() => import('./pages/BudgetPage').then((m) => ({ default: m.BudgetPage })));
const BudgetSheet = lazy(() => import('./components/BudgetSheet').then((m) => ({ default: m.BudgetSheet })));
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

/** App 根节点：查看月份只在 ViewMonthProvider 里存一份，明细 / 统计 / 预算共用 */
export function App() {
  const now = useNow();
  return (
    <ViewMonthProvider now={now}>
      <AppShell now={now} />
    </ViewMonthProvider>
  );
}

function AppShell({ now }: { now: number }) {
  const { month, cur, setMonth } = useViewMonthContext();
  const [grid, setGrid] = useState(false);
  const [tab, setTab] = useState<Tab>('ledger');
  /** 「我的」下的子页（分类管理）；切换底栏页签时回到「我的」首页 */
  const [meSub, setMeSub] = useState<'categories' | null>(null);
  const [sheet, setSheet] = useState(false);
  const [editTx, setEditTx] = useState<Transaction | null>(null);
  const [swipeId, setSwipeId] = useState<string | null>(null);
  const focusUndo = useRef(false);
  /** 预算面板：打开时记下当前总预算（分，没设为 null） */
  const [budgetSheet, setBudgetSheet] = useState<{ current: number | null } | null>(null);
  const [toast, setToast] = useState<ToastData | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** 导出页打开时外壳（提示条、页面、Dock）inert，导出页和 toast 在外壳外不受影响 */
  const [shellInert, setShellInert] = useState(false);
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
    [sheet || !!editTx],
    (e) => fail(e, '读取常用分类'),
  );
  const lastChannel = useLive(() => getSetting<Channel | null>('last_channel', 'wechat'), [sheet || !!editTx]);
  const orderModes = useLive(getOrderModes, []);
  const cats = useMemo(() => new Map((catList ?? []).map((c) => [c.id, c])), [catList]);
  const ranked = useMemo<Record<TxType, Category[]>>(
    () => ({
      expense: rankCategories(catList ?? [], recent ?? [], 'expense', now, orderModes?.expense),
      income: rankCategories(catList ?? [], recent ?? [], 'income', now, orderModes?.income),
    }),
    [catList, recent, now, orderModes],
  );

  useEffect(() => {
    if (!focusUndo.current || !toast?.action) return;
    focusUndo.current = false;
    document.querySelector<HTMLButtonElement>('[data-testid="toast"] button')?.focus();
  }, [toast]);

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

  /** 编辑保存（FR-1.4）：只改这一笔；toast“已修改 … 撤销”，撤销 = 整条恢复到编辑前的快照（不是软删除） */
  const onEditSave = useCallback(
    async (input: NewTx) => {
      const t = editTx;
      if (!t) return false;
      try {
        const { before, after } = await updateTransaction(t.id, input);
        setFreshId(after.id);
        const name = cats.get(after.category_id)?.name ?? '已删除分类';
        const mk = monthKey(after.occurred_at);
        const moved =
          mk !== monthKey(before.occurred_at) && mk !== month ? `已移到 ${Number(mk.slice(5))} 月` : undefined;
        notify(
          `已修改 ${name} ${formatMoney(after.amount_cents)}`,
          {
            label: '撤销',
            run: () =>
              restoreTransaction(before)
                .then(() => setFreshId(before.id))
                .catch((e) => fail(e, '撤销')),
          },
          false,
          moved,
        );
        return true;
      } catch (e) {
        fail(e, '保存');
        return false;
      }
    },
    [editTx, cats, month, notify, fail],
  );

  const onDelete = useCallback(
    async (t: Transaction) => {
      setSwipeId(null);
      try {
        await setDeleted(t.id, true);
        const name = cats.get(t.category_id)?.name ?? '已删除分类';
        notify(`已删除 ${name} ${formatMoney(t.amount_cents)}`, {
          label: '撤销',
          run: () =>
            setDeleted(t.id, false)
              .then(() => setFreshId(t.id))
              .catch((e) => fail(e, '撤销')),
        });
        // toast 要等下一轮渲染才进 DOM，用 effect 把焦点移到「撤销」（a11y-delete / §3A.6）
        focusUndo.current = true;
      } catch (e) {
        fail(e, '删除');
      }
    },
    [cats, notify, fail],
  );

  /** 点行 = 直接打开改一笔（明细页、下钻页一致）；退款冲减（负数金额）键盘表示不了，只提示、可左滑删除 */
  const onRowTap = useCallback(
    (t: Transaction) => {
      setSwipeId(null);
      if (isEditable(t)) setEditTx(t);
      else notify('退款冲减不能修改，可左滑删除');
    },
    [notify],
  );
  const rows = useMemo<RowHandlers>(
    () => ({ onTap: onRowTap, onDelete: (t) => void onDelete(t), swipeId, onSwipeId: setSwipeId }),
    [onRowTap, onDelete, swipeId],
  );

  // 预算只能从当月起设（§8.7）：面板总是写当月
  const onSaveBudget = useCallback(
    async (cents: number) => {
      try {
        const undo = await setBudget(month, null, cents);
        notify(`已设 月预算 ${formatMoney(cents)}`, {
          label: '撤销',
          run: () => undo().catch((e) => fail(e, '撤销')),
        });
        return true;
      } catch (e) {
        fail(e, '保存预算');
        return false;
      }
    },
    [month, notify, fail],
  );
  const onClearBudget = useCallback(async () => {
    try {
      const undo = await setBudget(month, null, 0);
      notify(`已不设 ${Number(month.slice(5))} 月起的预算`, {
        label: '撤销',
        run: () => undo().catch((e) => fail(e, '撤销')),
      });
      return true;
    } catch (e) {
      fail(e, '保存预算');
      return false;
    }
  }, [month, notify, fail]);

  const catName = useCallback((id: string) => cats.get(id)?.name ?? '已删除分类', [cats]);
  const ready = catList !== undefined && lastChannel !== undefined;
  // 记一笔 / 改一笔 / 预算面板打开时提示条先收起（免得刷新丢掉没存的输入）
  const bannerOpen = useBannerOpen(sheet || !!editTx || !!budgetSheet);
  return (
    <>
      <div className={`app${bannerOpen ? ' upd-on' : ''}`} inert={shellInert}>
        {/* 新版本提示条：外壳第一行，占位置不盖内容；内容区在它下面（见 .upd-wrap / .app.upd-on） */}
        <UpdateBanner open={bannerOpen} />
        {error && !sheet && !editTx && !budgetSheet && (
          <div className="errbar" role="alert" data-testid="errbar">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)}>
              知道了
            </button>
          </div>
        )}
        {tab === 'ledger' && (
          <LedgerPage now={now} txs={txs} cats={cats} freshId={freshId} rows={rows} onOpenGrid={() => setGrid(true)} />
        )}
        {tab === 'stats' && (
          <StatsPage
            now={now}
            cats={cats}
            onOpenGrid={() => setGrid(true)}
            onError={(e) => fail(e, '读取统计')}
            rows={rows}
          />
        )}
        {tab === 'budget' && (
          <Suspense fallback={<main className="scroll" aria-busy="true" />}>
            <BudgetPage
              now={now}
              onEdit={(current) => setBudgetSheet({ current })}
              onOpenGrid={() => setGrid(true)}
              onError={(e) => fail(e, '读取预算')}
            />
          </Suspense>
        )}
        {tab === 'me' && meSub === null && (
          <MePage
            notify={notify}
            fail={fail}
            onOpenCategories={() => setMeSub('categories')}
            onShellInert={setShellInert}
          />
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
        {(sheet || editTx) && ready && (
          <RecordSheet
            key={editTx?.id ?? 'new'}
            edit={editTx ? { tx: editTx, cat: cats.get(editTx.category_id), catName } : undefined}
            ranked={ranked}
            lastChannel={lastChannel}
            onSave={editTx ? onEditSave : onSave}
            onClose={() => (editTx ? setEditTx(null) : setSheet(false))}
            saveError={error}
            onDismissError={() => setError(null)}
          />
        )}
        {budgetSheet && (
          <Suspense fallback={null}>
            <BudgetSheet
              month={month}
              current={budgetSheet.current}
              onSave={onSaveBudget}
              onClear={onClearBudget}
              onClose={() => setBudgetSheet(null)}
              saveError={error}
              onDismissError={() => setError(null)}
            />
          </Suspense>
        )}
      </div>
      {/* toast 在外壳外：导出页打开、外壳 inert 时，5g「已复制全部」仍能看见、能点、能被读屏读到 */}
      {grid && <MonthGrid viewing={month} cur={cur} onPick={setMonth} onClose={() => setGrid(false)} />}
      <Toast toast={toast} onDone={() => setToast(null)} />
    </>
  );
}
