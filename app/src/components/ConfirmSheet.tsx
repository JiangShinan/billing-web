import { useEffect, useId, useRef } from 'react';

/** 确认单（design-system §7A.4 / §3A.6 L2）：标题 + 正文整段朗读；破坏性按钮朱红框，取消墨框靠近拇指 */
interface Props {
  title: string;
  lines: string[];
  confirmLabel: string;
  confirmAria?: string;
  /** 默认「取消」。编辑放弃确认用「继续修改」（设计稿 1d） */
  cancelLabel?: string;
  testId?: string;
  /** 打开时把焦点放到取消 / 继续修改（设计稿 1d 的默认焦点） */
  focusCancel?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}
export function ConfirmSheet({
  title,
  lines,
  confirmLabel,
  confirmAria,
  cancelLabel = '取消',
  testId,
  focusCancel,
  busy,
  onConfirm,
  onCancel,
}: Props) {
  const tid = useId();
  const did = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);
  useEffect(() => {
    if (focusCancel) cancelRef.current?.focus();
  }, [focusCancel]);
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
        data-testid={testId}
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
        <button type="button" className="btn ink" ref={cancelRef} onClick={onCancel} disabled={busy}>
          {cancelLabel}
        </button>
      </div>
    </>
  );
}
