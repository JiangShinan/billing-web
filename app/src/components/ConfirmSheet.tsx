import { useEffect, useId } from 'react';

/** 确认单（design-system §7A.4 / §3A.6 L2）：标题 + 正文整段朗读；破坏性按钮朱红框，取消墨框靠近拇指 */
interface Props {
  title: string;
  lines: string[];
  confirmLabel: string;
  confirmAria?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}
export function ConfirmSheet({ title, lines, confirmLabel, confirmAria, busy, onConfirm, onCancel }: Props) {
  const tid = useId();
  const did = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);
  return (
    <>
      <div className="scrim over" onClick={onCancel} aria-hidden />
      <div
        className="action confirm"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={tid}
        aria-describedby={did}
        data-toast-anchor
      >
        <h2 id={tid}>{title}</h2>
        <div id={did} className="confirm-b">
          {lines.map((l) => (
            <p key={l}>{l}</p>
          ))}
        </div>
        <button type="button" className="btn danger" onClick={onConfirm} disabled={busy} aria-label={confirmAria}>
          {confirmLabel}
        </button>
        <button type="button" className="btn ink" onClick={onCancel} disabled={busy}>
          取消
        </button>
      </div>
    </>
  );
}
