import { useCallback, useMemo, useState, type CSSProperties } from 'react';
import { fallbackCategoryId, isSystemCategoryId } from '@jizhang/schema/system-categories';
import type { Category, Transaction, TxType } from '../core/types';
import { categoriesOfType } from '../core/categories';
import { formatMoney } from '../core/money';
import {
  categoryImpact,
  createCategory,
  deleteCategory,
  getOrderMode,
  moveCategory,
  setOrderMode,
  undoDeleteCategory,
  updateCategory,
  type DeleteImpact,
} from '../category-store';
import { useLive } from '../hooks';
import { userFacingError } from '../core/user-errors';
import { CategorySheet, type CategoryDraft, type CategorySheetMode } from '../components/CategorySheet';
import { ConfirmSheet } from '../components/ConfirmSheet';
import { Icon } from '../components/Icon';
import type { ToastData } from '../components/Toast';

/** 分类管理（design-system §11，US-16～18）。入口：我的 →「分类管理」。拖动排序暂未做，用编辑面板里的上移 / 下移 */
interface Props {
  cats: Category[] | undefined;
  /** 本月账目（算“本月 n 笔”） */
  monthTxs: Transaction[] | undefined;
  notify: (text: string, action?: ToastData['action']) => void;
  onBack: () => void;
}
const TYPE_LABEL: Record<TxType, string> = { expense: '支出', income: '收入' };

export function CategoriesPage({ cats, monthTxs, notify, onBack }: Props) {
  const [type, setType] = useState<TxType>('expense');
  const [sheet, setSheet] = useState<CategorySheetMode | null>(null);
  const [sheetErr, setSheetErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ cat: Category; impact: DeleteImpact } | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const mode = useLive(() => getOrderMode(type), [type]);

  const all = useMemo(() => cats ?? [], [cats]);
  const list = useMemo(() => categoriesOfType(all, type), [all, type]);
  const shown = list.filter((c) => c.hidden === 0);
  const hiddenList = list.filter((c) => c.hidden === 1);
  const monthCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of monthTxs ?? []) if (t.deleted_at === null) m.set(t.category_id, (m.get(t.category_id) ?? 0) + 1);
    return m;
  }, [monthTxs]);
  // 编辑中的分类以库里最新的为准（上移 / 下移后 sort_order 变了）
  const live = sheet?.kind === 'edit' ? (all.find((c) => c.id === sheet.cat.id) ?? sheet.cat) : null;

  const closeSheet = useCallback(() => {
    setSheet(null);
    setSheetErr(null);
  }, []);
  const guard = async (what: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setSheetErr(null);
    try {
      await fn();
    } catch (e) {
      console.error(what, e);
      // 名称重复等规则错误本身就是人话；其余按 §3A.5 ② 给人话原因
      const msg =
        (e as Error)?.name === 'CategoryRuleError' ? `${what}失败：${(e as Error).message}` : userFacingError(what, e);
      setSheetErr(msg);
    } finally {
      setBusy(false);
    }
  };

  const save = (d: CategoryDraft) =>
    guard('保存', async () => {
      if (!sheet) return;
      if (sheet.kind === 'new') {
        const c = await createCategory({ type: sheet.type, name: d.name, icon: d.icon });
        closeSheet();
        notify(`已新增 ${c.name}`);
      } else {
        await updateCategory(sheet.cat.id, d);
        closeSheet();
        notify('已保存');
      }
    });

  const move = (dir: -1 | 1) =>
    guard('调整顺序', async () => {
      if (!live) return;
      const moved = await moveCategory(live.id, dir);
      if (moved && mode !== 'manual') {
        await setOrderMode(live.type, 'manual');
        notify('已改用你的顺序');
      }
    });

  const doDelete = async (c: Category) => {
    const d = await deleteCategory(c.id);
    closeSheet();
    setConfirm(null);
    notify(`已删除 ${c.name}`, {
      label: '撤销',
      run: () =>
        void undoDeleteCategory(d)
          .then(() => notify(`已恢复 ${c.name}`))
          .catch((e: unknown) => notify(userFacingError('撤销', e))),
    });
  };
  const askDelete = () =>
    guard('删除', async () => {
      if (!live || isSystemCategoryId(live.id)) return;
      const impact = await categoryImpact(live.id);
      if (!impact.txCount && !impact.budget && !impact.ruleCount) await doDelete(live);
      else setConfirm({ cat: live, impact });
    });

  const restoreAuto = async () => {
    await setOrderMode(type, 'auto');
    notify('已恢复按使用次数排序', { label: '撤销', run: () => void setOrderMode(type, 'manual') });
  };

  const row = (c: Category, i: number) => {
    const sys = isSystemCategoryId(c.id);
    const n = monthCount.get(c.id) ?? 0;
    return (
      <li key={c.id}>
        <button
          type="button"
          className="c-item"
          onClick={() => setSheet({ kind: 'edit', cat: c })}
          aria-label={`${c.name}${sys ? '，系统分类' : ''}${c.hidden ? '，已隐藏' : ''}，本月 ${n} 笔`}
          style={{ '--i': Math.min(i, 8) } as CSSProperties}
        >
          <span className={`seal${type === 'income' ? ' in' : ''}`} aria-hidden>
            {c.icon}
          </span>
          <span className="m" aria-hidden>
            <span className="n">
              <span className="t">{c.name}</span>
              {sys && <em className="tag">系统</em>}
              {c.hidden === 1 && <em className="tag">已隐藏</em>}
            </span>
            <span className="s">{`本月 ${n} 笔`}</span>
          </span>
          <Icon name="right" />
        </button>
      </li>
    );
  };

  const confirmLines = (c: Category, im: DeleteImpact) => {
    const fb = all.find((x) => x.id === fallbackCategoryId(c.type))?.name ?? '待分类';
    return [
      im.txCount ? `${im.txCount} 笔账会保留，显示为「${c.name}（已删除）」。` : '',
      im.budget ? `每月 ${formatMoney(im.budget.amount_cents)} 的分类预算会停用。` : '',
      im.ruleCount ? `${im.ruleCount} 条导入规则会改为归到「${fb}」。` : '',
      '删除后 5 秒内可以撤销。',
    ].filter(Boolean);
  };

  return (
    <main className="scroll cats-page" aria-labelledby="cats-title">
      <button type="button" className="back" onClick={onBack}>
        <Icon name="left" />
        我的
      </button>
      <header className="hd">
        <h1 id="cats-title">分类</h1>
      </header>
      <div className="st-seg">
        <div className="seg" role="group" aria-label="分类类型">
          {(['expense', 'income'] as const).map((t) => (
            <button key={t} type="button" aria-pressed={type === t} onClick={() => setType(t)}>
              {TYPE_LABEL[t]}
            </button>
          ))}
        </div>
      </div>
      <div className="c-mode">
        {mode === 'manual' ? (
          <>
            <span>记一笔里按你的顺序排列</span>
            <button type="button" onClick={() => void restoreAuto()}>
              恢复自动排序
            </button>
          </>
        ) : (
          <span>记一笔里按最近 30 天的使用次数排序。调整顺序后改用你的顺序。</span>
        )}
      </div>
      {cats === undefined ? (
        <div className="card c-list" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="c-skel" />
          ))}
        </div>
      ) : (
        <ul className="card c-list" aria-label={`${TYPE_LABEL[type]}分类`}>
          {shown.map(row)}
          <li>
            <button type="button" className="c-item c-new" onClick={() => setSheet({ kind: 'new', type })}>
              <span className="seal" aria-hidden>
                <Icon name="plus" />
              </span>
              <span className="m">新增分类</span>
            </button>
          </li>
        </ul>
      )}
      {hiddenList.length > 0 && (
        <section className="c-hidden">
          <button
            type="button"
            className="c-hidden-h"
            aria-expanded={showHidden}
            onClick={() => setShowHidden((s) => !s)}
          >
            {`已隐藏（${hiddenList.length}）`}
            <Icon name={showHidden ? 'up' : 'down'} />
          </button>
          {showHidden && <ul className="card c-list">{hiddenList.map(row)}</ul>}
        </section>
      )}
      {sheet && (
        <CategorySheet
          key={sheet.kind === 'edit' ? sheet.cat.id : 'new'}
          mode={live ? { kind: 'edit', cat: live } : sheet}
          all={all}
          error={sheetErr}
          busy={busy}
          onSave={(d) => void save(d)}
          onMove={(dir) => void move(dir)}
          onDelete={() => void askDelete()}
          onClose={closeSheet}
        />
      )}
      {confirm && (
        <ConfirmSheet
          title={`删除「${confirm.cat.name}」？`}
          lines={confirmLines(confirm.cat, confirm.impact)}
          confirmLabel="删除分类"
          confirmAria={`删除分类「${confirm.cat.name}」`}
          busy={busy}
          onConfirm={() => void guard('删除', () => doDelete(confirm.cat))}
          onCancel={() => setConfirm(null)}
        />
      )}
    </main>
  );
}
