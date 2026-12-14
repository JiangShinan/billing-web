import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Category, Channel, Transaction, TxType } from '../core/types';
import {
  applyKey,
  displayExpr,
  formatMoney,
  hasOperator,
  parseAmountExpr,
  type Key,
  type ParseError,
} from '../core/money';
import { clock, dayKey, fromLocalInput, relativeDay, toLocalInput, dayTitle } from '../core/time';
import { CHANNELS, CHANNEL_LABEL } from '../labels';
import type { NewTx } from '../db';
import { resolveSave, tryBeginSave, type SheetSavePhase } from '../core/sheet-save-gate';
import { KEYBOARD_INSET_THRESHOLD, subscribeVisualViewport } from '../core/visual-viewport';
import { Icon } from './Icon';
import { amountExprOf, describeChanges, editFieldsOf, isDirty, type EditFields } from '../core/edit';
import { ConfirmSheet } from './ConfirmSheet';
import { ExcludeChip } from './ExcludeToggle';

interface Props {
  /** 编辑模式（FR-1.4）：预填这一笔；cat 是它原来的分类（已删除 / 已隐藏时仍要显示名字） */
  edit?: { tx: Transaction; cat: Category | undefined; catName: (id: string) => string };
  ranked: Record<TxType, Category[]>;
  lastChannel: Channel | null;
  onSave: (t: NewTx, keepOpen: boolean) => Promise<boolean>;
  onClose: () => void;
  saveError?: string | null;
  onDismissError?: () => void;
}

const ERR: Record<ParseError, string> = {
  empty: '',
  format: '算式不完整',
  nonpositive: '金额要大于 0',
  too_large: '金额不能超过 ¥9,999,999.99',
};
const KEYS: { k: Key | 'again' | 'done'; label: string; cls?: string }[] = [
  { k: '1', label: '1' },
  { k: '2', label: '2' },
  { k: '3', label: '3' },
  { k: 'back', label: '删除', cls: 'fn' },
  { k: '4', label: '4' },
  { k: '5', label: '5' },
  { k: '6', label: '6' },
  { k: '+', label: '+', cls: 'op' },
  { k: '7', label: '7' },
  { k: '8', label: '8' },
  { k: '9', label: '9' },
  { k: '-', label: '\u2212', cls: 'op' },
  { k: 'again', label: '再记', cls: 'fn' },
  { k: '0', label: '0' },
  { k: '.', label: '.' },
  { k: 'done', label: '完成', cls: 'ok' },
];
const VISIBLE = 8;

export function RecordSheet({ edit, ranked, lastChannel, onSave, onClose, saveError, onDismissError }: Props) {
  const orig = useMemo<EditFields | null>(() => (edit ? editFieldsOf(edit.tx) : null), [edit]);
  const [type, setType] = useState<TxType>(orig?.type ?? 'expense');
  const [expr, setExpr] = useState(orig ? amountExprOf(orig.amount_cents) : '');
  const [amtSel, setAmtSel] = useState(!!orig); // 编辑：金额整段选中，按数字键整段替换
  const [discard, setDiscard] = useState(false);
  const [catId, setCatId] = useState<string | null>(orig?.category_id ?? null);
  const [expanded, setExpanded] = useState(false);
  const [note, setNote] = useState(orig?.note ?? '');
  const [channel, setChannel] = useState<Channel | null>(orig ? orig.channel : lastChannel);
  const [occurredAt, setOccurredAt] = useState<number | null>(orig?.occurred_at ?? null); // null = 保存时取“现在”
  // US-14 不计入统计：记一笔默认关（FR-1.5）；改一笔用这一笔当前的值预填
  const origExcl = !!edit && edit.tx.exclude_from_stats === 1;
  const [excluded, setExcluded] = useState(origExcl);
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const phaseRef = useRef<SheetSavePhase>('idle');
  const lastKeepOpen = useRef(false);
  const locked = busy || closing;
  const [kbOpen, setKbOpen] = useState(false);

  useEffect(
    () =>
      subscribeVisualViewport((inset, vv) => {
        document.documentElement.style.setProperty('--vv-top', `${vv.top}px`);
        document.documentElement.style.setProperty('--vv-height', `${vv.height}px`);
        setKbOpen(inset >= KEYBOARD_INSET_THRESHOLD);
      }),
    [],
  );

  const cats = useMemo(() => {
    const list = ranked[type];
    if (!orig || type !== orig.type) return list;
    // 编辑：原分类若排在“更多”里，临时放到第 1 格，打开就能看到选中态
    const i = list.findIndex((c) => c.id === orig.category_id);
    return i >= VISIBLE - 1 && list.length > VISIBLE ? [list[i]!, ...list.slice(0, i), ...list.slice(i + 1)] : list;
  }, [ranked, type, orig]);
  const parsed = useMemo(() => parseAmountExpr(expr), [expr]);
  // 记一笔：默认选中排第一的分类（最常用），点“完成”就记到它上面；界面上要看得见。
  // 编辑：不默认选，只认原分类或用户点的；原分类已删除 / 已隐藏时网格无选中，但不改分类照常能保存
  const selected = cats.find((c) => c.id === catId) ?? (edit ? null : (cats[0] ?? null));
  const keptOrig = !!orig && !selected && catId === orig.category_id;
  const catOk = selected?.id ?? (keptOrig ? orig.category_id : null);
  const overflow = cats.length > VISIBLE;
  const shown = expanded || !overflow ? cats : cats.slice(0, VISIBLE - 1);
  const nowFields: EditFields | null = orig && {
    type,
    amount_cents: parsed.ok ? parsed.cents : -1,
    category_id: catOk ?? '',
    occurred_at: occurredAt ?? orig.occurred_at,
    note,
    channel,
  };
  const dirty = !!orig && !!nowFields && (isDirty(orig, nowFields) || excluded !== origExcl);

  const close = useCallback(() => {
    phaseRef.current = 'closing';
    setClosing(true);
    setTimeout(onClose, 180);
  }, [onClose]);

  const save = useCallback(
    async (categoryId: string, keepOpen: boolean) => {
      if (!parsed.ok) return;
      if (orig && !dirty) return close(); // 没改动：不写库，不动 updated_at
      const begun = tryBeginSave(phaseRef.current);
      if (!begun) return;
      phaseRef.current = begun;
      setBusy(true);
      lastKeepOpen.current = keepOpen;
      const ok = await onSave(
        {
          type,
          amount_cents: parsed.cents,
          category_id: categoryId,
          note,
          channel,
          occurred_at: occurredAt ?? Date.now(),
          exclude_from_stats: excluded ? 1 : 0,
        },
        keepOpen,
      );
      const next = resolveSave(!ok ? 'fail' : keepOpen ? 'again' : 'close');
      phaseRef.current = next;
      if (next === 'idle') setBusy(false);
      if (!ok) return;
      if (keepOpen) {
        setExpr('');
        setNote('');
        setExcluded(false); // 再记：回到默认「计入」，免得下一笔被误标
      } else close();
    },
    [parsed, type, note, channel, occurredAt, excluded, onSave, close, orig, dirty],
  );

  // 编辑：金额选中时，数字 / 小数点整段替换；运算符接在原金额后；退格先取消选中再逐位删
  const keyInput = (k: Key) => {
    if (amtSel) {
      setAmtSel(false);
      if (k !== '+' && k !== '-' && k !== 'back') return setExpr(applyKey('', k));
    }
    setExpr((e) => applyKey(e, k));
  };
  const press = (k: (typeof KEYS)[number]['k']) => {
    if (k === 'done' || k === 'again') {
      if (catOk) void save(catOk, k === 'again');
      return;
    }
    keyInput(k);
  };
  /** 编辑：有改动时取消 / Esc 先问；没改动直接关 */
  const requestClose = () => (dirty ? setDiscard(true) : close());

  // 物理键盘（Mac 上用）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'Escape') {
        if (discard) setDiscard(false);
        else if (phaseRef.current !== 'busy') requestClose();
        return;
      }
      if (phaseRef.current !== 'idle' || discard) return;
      if (/^[0-9.+-]$/.test(e.key)) keyInput(e.key as Key);
      else if (e.key === 'Backspace') keyInput('back');
      else if (e.key === 'Enter') press('done');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const tapCategory = (c: Category) => {
    if (phaseRef.current !== 'idle') return;
    setCatId(c.id);
    if (!edit && parsed.ok) void save(c.id, false); // US-03：金额合法时，点分类即保存（编辑不这样：预填金额总是合法）
  };
  const switchType = (t: TxType) => {
    setType(t);
    setCatId(orig && t === orig.type ? orig.category_id : null); // 编辑：切回原类型就回到原分类

    setExpanded(false);
  };

  const when = occurredAt ?? Date.now();
  const whenChanged = !!orig && occurredAt !== orig.occurred_at;
  const whenLabel =
    occurredAt === null ? '现在' : `${relativeDay(dayKey(when), Date.now()) || dayTitle(dayKey(when))} ${clock(when)}`;
  const amountText =
    expr === ''
      ? '0'
      : parsed.ok && !hasOperator(expr)
        ? expr
        : parsed.ok
          ? formatMoney(parsed.cents, { symbol: false })
          : expr;
  const size = amountText.length > 10 ? ' l' : amountText.length > 8 ? ' m' : ''; // 12 字走 .l：iPhone 14 上 .m（2.5rem）会溢出约 21px
  const origYuan = orig ? `原 ¥${formatMoney(orig.amount_cents, { symbol: false })}` : '';
  const amtChanged = !!orig && (!parsed.ok || parsed.cents !== orig.amount_cents);
  const err = !parsed.ok && expr !== '' ? ERR[parsed.error] + (orig ? `（${origYuan}）` : '') : '';
  const hint = err || (hasOperator(expr) ? displayExpr(expr) : '');
  const goneTag = keptOrig ? (!edit?.cat || edit.cat.deleted_at !== null ? '已删除' : '已隐藏') : '';

  return (
    <div
      className={`sheet${closing ? ' closing' : ''}${kbOpen ? ' kb-open' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={edit ? '修改记录' : '记一笔'}
      data-mode={edit ? 'edit' : undefined}
      data-testid="sheet"
      aria-busy={locked || undefined}
    >
      <div className="sheet-body">
        <div className="top">
          <button type="button" className="x" onClick={requestClose} disabled={busy}>
            取消
          </button>
          {edit ? (
            <h2 className="edit-title">改一笔</h2>
          ) : (
            <div className="seg" role="group" aria-label="类型">
              <button type="button" aria-pressed={type === 'expense'} onClick={() => switchType('expense')}>
                支出
              </button>
              <button type="button" aria-pressed={type === 'income'} onClick={() => switchType('income')}>
                收入
              </button>
            </div>
          )}
          <label className={`when${whenChanged ? ' changed' : ''}`}>
            <Icon name="clock" />
            {whenLabel}
            <input
              type="datetime-local"
              aria-label="发生时间"
              value={toLocalInput(when)}
              onChange={(e) => setOccurredAt(fromLocalInput(e.target.value))}
            />
          </label>
        </div>
        {saveError ? (
          <div className="sheet-err" role="alert" data-testid="sheet-error">
            <span>{saveError}</span>
            {saveError.startsWith('保存失败') && catOk && parsed.ok ? (
              <button type="button" onClick={() => void save(catOk, lastKeepOpen.current)}>
                重试
              </button>
            ) : null}
            <button type="button" onClick={() => onDismissError?.()}>
              知道了
            </button>
          </div>
        ) : null}
        <div className="amt-card" data-toast-slot>
          <div className="amt">
            <span className={`lbl${edit ? ' edit-lbl' : ''}`}>
              {selected ? (
                <b>{selected.name}</b>
              ) : keptOrig ? (
                <>
                  <b>{edit!.catName(orig.category_id)}</b>
                  <em>{goneTag}</em>
                </>
              ) : (
                '选分类'
              )}
            </span>
            <output
              className={`v num${expr === '' ? ' placeholder' : ''}${size}${amtSel ? ' sel' : ''}`}
              aria-live="polite"
              data-testid="amount"
            >
              <span className="yen">¥</span>
              {amountText}
              <span className="caret" aria-hidden />
            </output>
          </div>
          <div className={`expr${err ? ' err' : ''}`} data-testid="expr">
            {hint}
            {!err && amtChanged ? (
              <span className="was">
                {hint ? '　' : ''}
                {origYuan}
              </span>
            ) : null}
          </div>
        </div>
        <div className="cats" data-toast-clear role="group" aria-label="分类（金额已输入时，点分类直接保存）">
          {shown.map((c) => (
            <button
              type="button"
              key={c.id}
              className="cat"
              aria-pressed={c.id === selected?.id}
              onClick={() => tapCategory(c)}
              disabled={locked}
            >
              <span className="seal" aria-hidden>
                {c.icon}
              </span>
              {c.name}
            </button>
          ))}
          {overflow && (
            <button
              type="button"
              className="cat more"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              disabled={locked}
            >
              <span className="seal" aria-hidden>
                {expanded ? '−' : '⋯'}
              </span>
              {expanded ? '收起' : '更多'}
            </button>
          )}
        </div>
      </div>
      <div className="meta" data-toast-anchor>
        <label className="chip">
          {channel ? CHANNEL_LABEL[channel] : '渠道'}
          <select
            aria-label="支付渠道"
            value={channel ?? ''}
            onChange={(e) => setChannel((e.target.value || null) as Channel | null)}
          >
            <option value="">不填</option>
            {CHANNELS.map((c) => (
              <option key={c} value={c}>
                {CHANNEL_LABEL[c]}
              </option>
            ))}
          </select>
        </label>
        <input
          className="note"
          type="text"
          placeholder="备注（可不填）"
          maxLength={200}
          value={note}
          enterKeyHint="done"
          aria-label="备注"
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        <ExcludeChip value={excluded} onChange={setExcluded} disabled={locked} />
      </div>
      {edit ? (
        <div className="edit-row">
          <div className="seg" role="group" aria-label="类型">
            <button
              type="button"
              aria-pressed={type === 'expense'}
              onClick={() => switchType('expense')}
              disabled={locked}
            >
              支出
            </button>
            <button
              type="button"
              aria-pressed={type === 'income'}
              onClick={() => switchType('income')}
              disabled={locked}
            >
              收入
            </button>
          </div>
        </div>
      ) : null}
      <div className="keys" role="group" aria-label="数字键盘">
        {KEYS.map(({ k, label, cls }) =>
          edit && k === 'again' ? (
            <span key={k} className="k blank" aria-hidden />
          ) : (
            <button
              type="button"
              key={k}
              className={`k${cls ? ' ' + cls : ''}`}
              onClick={() => press(k)}
              disabled={locked || ((k === 'done' || k === 'again') && (!parsed.ok || (!!edit && !catOk)))}
              aria-label={k === 'back' ? '退格' : label}
              data-key={k}
            >
              {k === 'back' ? <Icon name="delete" /> : k === 'done' ? busy ? '保存中' : edit ? '保存' : label : label}
            </button>
          ),
        )}
      </div>
      {discard && orig && nowFields ? (
        <ConfirmSheet
          title="放弃这次修改？"
          lines={[describeChanges(orig, nowFields, edit!.catName, { orig: origExcl, next: excluded })]}
          confirmLabel="放弃修改"
          cancelLabel="继续修改"
          testId="discard-sheet"
          focusCancel
          onConfirm={() => {
            setDiscard(false);
            close();
          }}
          onCancel={() => setDiscard(false)}
        />
      ) : null}
    </div>
  );
}
