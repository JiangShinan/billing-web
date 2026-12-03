import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { applyKey, parseAmountExpr, type Key, type ParseError } from '../core/money';
import { Icon } from './Icon';

interface Props {
  /** 生效月份（只能是当月，§8.7） */
  month: string;
  /** 现在的预算（分）；没设为 null */
  current: number | null;
  onSave: (cents: number) => Promise<boolean>;
  onClear: () => Promise<boolean>;
  onClose: () => void;
  saveError?: string | null;
  onDismissError?: () => void;
}

const ERR: Record<ParseError, string> = {
  empty: '',
  format: '金额格式不对',
  nonpositive: '预算要大于 0',
  too_large: '预算不能超过 ¥9,999,999.99',
};
type K = Key | 'save';
/** 记一笔键盘去掉 + − 和“再记”，“完成”改“保存”（§8.2）；保存键占右侧三行 */
const KEYS: { k: K; label: string; cls?: string }[] = [
  { k: '1', label: '1' },
  { k: '2', label: '2' },
  { k: '3', label: '3' },
  { k: 'back', label: '删除', cls: 'fn' },
  { k: '4', label: '4' },
  { k: '5', label: '5' },
  { k: '6', label: '6' },
  { k: 'save', label: '保存', cls: 'ok' },
  { k: '7', label: '7' },
  { k: '8', label: '8' },
  { k: '9', label: '9' },
  { k: '0', label: '0', cls: 'zero' },
  { k: '.', label: '.' },
];

/** 500000 → “5000”，12340 → “123.4” */
export const centsToExpr = (c: number) => (c / 100).toFixed(2).replace(/\.?0+$/, '');

/**
 * 预算面板（design-system §8.2）：复用记一笔面板的外壳、金额卡和键盘样式。
 * 已有预算时预填当前额度；第一下数字键整段替换（不用先删）。
 */
export function BudgetSheet({ month, current, onSave, onClear, onClose, saveError, onDismissError }: Props) {
  const [expr, setExpr] = useState(current ? centsToExpr(current) : '');
  const [fresh, setFresh] = useState(current !== null);
  const [closing, setClosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const parsed = useMemo(() => parseAmountExpr(expr), [expr]);
  const locked = busy || closing;

  const close = useCallback(() => {
    setClosing(true);
    setTimeout(onClose, 180);
  }, [onClose]);

  const run = useCallback(
    async (job: () => Promise<boolean>) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      const ok = await job();
      busyRef.current = false;
      setBusy(false);
      if (ok) close();
    },
    [close],
  );

  const press = (k: K) => {
    if (locked) return;
    if (k === 'save') {
      if (parsed.ok) void run(() => onSave(parsed.cents));
      return;
    }
    setExpr((e) => applyKey(fresh && k !== 'back' ? '' : e, k));
    setFresh(false);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!busyRef.current) close();
        return;
      }
      if (/^[0-9.]$/.test(e.key)) press(e.key as Key);
      else if (e.key === 'Backspace') press('back');
      else if (e.key === 'Enter') press('save');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const err = !parsed.ok && expr !== '' ? ERR[parsed.error] : '';
  const amountText = expr === '' ? '0' : expr;
  const size = amountText.length > 12 ? ' l' : amountText.length > 8 ? ' m' : '';
  const mm = Number(month.slice(5));

  return (
    <div
      className={`sheet bsheet${closing ? ' closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="月预算"
      data-testid="budget-sheet"
      aria-busy={locked || undefined}
    >
      <div className="sheet-body">
        <div className="top">
          <button type="button" className="x" onClick={close} disabled={busy}>
            取消
          </button>
          <h2 className="bs-title">月预算</h2>
          <span className="x" aria-hidden />
        </div>
        {saveError ? (
          <div className="sheet-err" role="alert" data-testid="sheet-error">
            <span>{saveError}</span>
            <button type="button" onClick={() => onDismissError?.()}>
              知道了
            </button>
          </div>
        ) : null}
        <div className="amt-card">
          <div className="amt">
            <span className="lbl">
              <b>总预算</b>
            </span>
            <output
              className={`v num${expr === '' ? ' placeholder' : ''}${fresh ? ' fresh' : ''}${size}`}
              aria-live="polite"
              data-testid="budget-amount"
            >
              <span className="yen">¥</span>
              {amountText}
              <span className="caret" aria-hidden />
            </output>
          </div>
          <div className={`expr bs-hint${err ? ' err' : ''}`} data-testid="budget-hint">
            {err || `从 ${mm} 月起生效，之前月份保持原来的预算`}
          </div>
        </div>
        {current !== null && (
          <button
            type="button"
            className="bs-clear"
            onClick={() => void run(onClear)}
            disabled={locked}
            data-testid="budget-clear"
          >
            不设预算
          </button>
        )}
      </div>
      <div className="keys bkeys" role="group" aria-label="数字键盘">
        {KEYS.map(({ k, label, cls }) => (
          <button
            type="button"
            key={k}
            className={`k${cls ? ' ' + cls : ''}`}
            onClick={() => press(k)}
            disabled={locked || (k === 'save' && !parsed.ok)}
            aria-label={k === 'back' ? '退格' : label}
            data-key={k === 'save' ? 'budget-save' : k}
          >
            {k === 'back' ? <Icon name="delete" /> : k === 'save' && busy ? '保存中' : label}
          </button>
        ))}
      </div>
    </div>
  );
}
