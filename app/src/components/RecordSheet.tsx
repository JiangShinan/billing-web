import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Category, Channel, TxType } from '../core/types';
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
import { ExcludeChip } from './ExcludeToggle';

interface Props {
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

export function RecordSheet({ ranked, lastChannel, onSave, onClose, saveError, onDismissError }: Props) {
  const [type, setType] = useState<TxType>('expense');
  const [expr, setExpr] = useState('');
  const [catId, setCatId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [note, setNote] = useState('');
  const [channel, setChannel] = useState<Channel | null>(lastChannel);
  const [occurredAt, setOccurredAt] = useState<number | null>(null); // null = 保存时取“现在”
  const [excluded, setExcluded] = useState(false); // US-14 不计入统计，默认关（FR-1.5）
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

  const cats = ranked[type];
  const parsed = useMemo(() => parseAmountExpr(expr), [expr]);
  // 默认选中排第一的分类（最常用），点“完成”就记到它上面；界面上要看得见
  const selected = cats.find((c) => c.id === catId) ?? cats[0] ?? null;
  const overflow = cats.length > VISIBLE;
  const shown = expanded || !overflow ? cats : cats.slice(0, VISIBLE - 1);

  const close = useCallback(() => {
    phaseRef.current = 'closing';
    setClosing(true);
    setTimeout(onClose, 180);
  }, [onClose]);

  const save = useCallback(
    async (categoryId: string, keepOpen: boolean) => {
      if (!parsed.ok) return;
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
    [parsed, type, note, channel, occurredAt, excluded, onSave, close],
  );

  const press = (k: (typeof KEYS)[number]['k']) => {
    if (k === 'done' || k === 'again') {
      if (selected) void save(selected.id, k === 'again');
      return;
    }
    setExpr((e) => applyKey(e, k));
  };

  // 物理键盘（Mac 上用）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'Escape') {
        if (phaseRef.current !== 'busy') close();
        return;
      }
      if (phaseRef.current !== 'idle') return;
      if (/^[0-9.+-]$/.test(e.key)) setExpr((x) => applyKey(x, e.key as Key));
      else if (e.key === 'Backspace') setExpr((x) => applyKey(x, 'back'));
      else if (e.key === 'Enter') press('done');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const tapCategory = (c: Category) => {
    if (phaseRef.current !== 'idle') return;
    setCatId(c.id);
    if (parsed.ok) void save(c.id, false); // US-03：金额合法时，点分类即保存
  };
  const switchType = (t: TxType) => {
    setType(t);
    setCatId(null);
    setExpanded(false);
  };

  const when = occurredAt ?? Date.now();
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
  const size = amountText.length > 12 ? ' l' : amountText.length > 8 ? ' m' : '';
  const err = !parsed.ok && expr !== '' ? ERR[parsed.error] : '';

  return (
    <div
      className={`sheet${closing ? ' closing' : ''}${kbOpen ? ' kb-open' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="记一笔"
      data-testid="sheet"
      aria-busy={locked || undefined}
    >
      <div className="sheet-body">
        <div className="top">
          <button type="button" className="x" onClick={close} disabled={busy}>
            取消
          </button>
          <div className="seg" role="group" aria-label="类型">
            <button type="button" aria-pressed={type === 'expense'} onClick={() => switchType('expense')}>
              支出
            </button>
            <button type="button" aria-pressed={type === 'income'} onClick={() => switchType('income')}>
              收入
            </button>
          </div>
          <label className="when">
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
            {saveError.startsWith('保存失败') && selected && parsed.ok ? (
              <button type="button" onClick={() => void save(selected.id, lastKeepOpen.current)}>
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
            <span className="lbl">{selected ? <b>{selected.name}</b> : '选分类'}</span>
            <output
              className={`v num${expr === '' ? ' placeholder' : ''}${size}`}
              aria-live="polite"
              data-testid="amount"
            >
              <span className="yen">¥</span>
              {amountText}
              <span className="caret" aria-hidden />
            </output>
          </div>
          <div className={`expr${err ? ' err' : ''}`} data-testid="expr">
            {err || (hasOperator(expr) ? displayExpr(expr) : '')}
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
        <ExcludeChip value={excluded} onChange={setExcluded} disabled={locked} />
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
      </div>
      <div className="keys" role="group" aria-label="数字键盘">
        {KEYS.map(({ k, label, cls }) => (
          <button
            type="button"
            key={k}
            className={`k${cls ? ' ' + cls : ''}`}
            onClick={() => press(k)}
            disabled={locked || ((k === 'done' || k === 'again') && !parsed.ok)}
            aria-label={k === 'back' ? '退格' : label}
            data-key={k}
          >
            {k === 'back' ? <Icon name="delete" /> : k === 'done' && busy ? '保存中' : label}
          </button>
        ))}
      </div>
    </div>
  );
}
