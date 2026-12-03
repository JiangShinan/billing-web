import { useEffect, useId, useRef, useState } from 'react';
import { trapTab } from '../core/tabbable';
import type { ExportFiles } from '../backup';
import {
  copiedText,
  formatBytes,
  formatLabel,
  groupInt,
  previewAria,
  SAFARI_HINT,
  SELECT_FALLBACK_TEXT,
  utf8Bytes,
  type ExportExt,
} from '../core/export-preview';
import { copyText } from '../core/app-version';

/**
 * 全屏导出页（design-system §3A.8 第 3 步；高保真 5f「导出数据」/ 5g「复制全部」）。
 * 下载没反应（主屏 standalone 下 <a download> 可能没有文件落地）时，在这里查看并复制完整内容。
 * 内容和导出文件逐字节一致（CSV 含 BOM、CRLF）：用只读的 role="textbox" 容器包 <pre>，不用 textarea（textarea 会把 CRLF 规范成 LF）。
 */
interface Props {
  files: ExportFiles;
  initial: ExportExt;
  notify: (text: string) => void;
  /** 复制成功（每月备份提醒：复制 JSON 也算本月备份过） */
  onCopied?: (ext: ExportExt) => void;
  onClose: () => void;
}
export function ExportPreview({ files, initial, notify, onCopied, onClose }: Props) {
  const [ext, setExt] = useState<ExportExt>(initial);
  const titleId = useId();
  const preRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const text = ext === 'json' ? files.json : files.csv;

  // 打开时焦点给「关闭」；关闭后由导出页把焦点还给触发按钮（先去掉导出页 inert 再 focus）。Tab 在页内循环。
  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      trapTab(e, pageRef.current);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  useEffect(() => {
    if (preRef.current) preRef.current.scrollTop = 0;
  }, [ext]);

  const selectAll = () => {
    const el = preRef.current;
    const sel = window.getSelection();
    if (!el || !sel) return;
    const r = document.createRange();
    r.selectNodeContents(el);
    sel.removeAllRanges();
    sel.addRange(r);
  };
  const copy = () => {
    void copyText(text, {
      onCopied: () => {
        notify(copiedText(files.count));
        onCopied?.(ext);
      },
    }).then((r) => {
      if (r === 'select') {
        selectAll();
        notify(SELECT_FALLBACK_TEXT);
      }
    });
  };

  const [sizeNum, sizeUnit] = formatBytes(utf8Bytes(text)).split(' ');
  return (
    <div
      ref={pageRef}
      className="xp"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="export-preview"
    >
      <header className="xp-hd">
        <h1 id={titleId}>导出数据</h1>
        <button type="button" ref={closeRef} className="xp-x" onClick={onClose}>
          关闭
        </button>
      </header>
      <p className="xp-note">{SAFARI_HINT}</p>
      <div className="xp-bar">
        <div className="seg" role="group" aria-label="导出格式">
          {(['json', 'csv'] as const).map((x) => (
            <button key={x} type="button" aria-pressed={ext === x} onClick={() => setExt(x)}>
              {x.toUpperCase()}
            </button>
          ))}
        </div>
        <span className="xp-meta">
          <span>{formatLabel(ext)}</span>
          {/* 数字用衬线（字体子集只含数字和少量拉丁字母），「条」和单位用无衬线 */}
          <b>
            <span className="num">{groupInt(files.count)}</span> 条 · <span className="num">{sizeNum}</span> {sizeUnit}
          </b>
        </span>
      </div>
      <div
        ref={preRef}
        className="xp-body"
        role="textbox"
        aria-readonly="true"
        aria-multiline="true"
        aria-label={previewAria(files.count)}
        tabIndex={0}
        data-testid="export-preview-text"
      >
        <pre>{text}</pre>
      </div>
      <p className="xp-tip">预览区可上下左右滚动，也可以长按选择</p>
      <div className="xp-foot" data-toast-anchor>
        <button type="button" className="btn primary" onClick={copy} data-testid="export-copy-all">
          复制全部
        </button>
      </div>
    </div>
  );
}
