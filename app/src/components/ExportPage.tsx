import { useEffect, useId, useRef, useState } from 'react';
import {
  dataVersion,
  deliverFile,
  deliverMessage,
  exportFile,
  exportFileName,
  generateExportFiles,
  preferredDelivery,
  type DeliverResult,
  type GeneratedExport,
} from '../backup';
import { useLive } from '../hooks';
import { clock } from '../core/time';
import {
  ENTRY_TEXT,
  GENERATE_FAILED,
  PROGRESS_DELAY_MS,
  extLabel,
  formatBytes,
  generatingText,
  groupInt,
  progressText,
  spanText,
  utf8Bytes,
  type ExportExt,
} from '../core/export-preview';
import { exportSummary, recordJsonExported } from '../export-reminder-store';
import { ExportPreview } from './ExportPreview';
import { Icon } from './Icon';

/**
 * 导出页（design-system §3A.8；高保真 5a 选择 → 5b 生成中 → 5c 已生成）。迭代 1 只保留「全部导出」，不做按月 / 按范围。
 * 两步：先「生成」（可以 await，分批报告进度、可取消），再「分享…」——分享必须在点按回调里同步调用（iOS 用户激活）。
 * 兜底顺序不变（deliverFile）：navigator.share → <a download> → 全屏导出页（5f/5g，ExportPreview）。
 * 导出格式契约不变（handoff §7.2）：文件名、JSON schema 2、CSV BOM + CRLF 都来自 backup.ts。
 */
interface Props {
  initial: ExportExt;
  notify: (text: string) => void;
  onClose: () => void;
}
type Phase =
  { k: 'choose' } | { k: 'gen'; done: number; total: number; show: boolean } | { k: 'ready'; files: GeneratedExport };

const FORMATS: { ext: ExportExt; title: string; desc: string }[] = [
  { ext: 'csv', title: 'CSV 表格', desc: '用 Excel / Numbers 打开，自己分析或留档' },
  { ext: 'json', title: 'JSON 完整备份', desc: '含记录、分类、预算、规则、导入批次，可在本 App 恢复' },
];

function tabbable(root: HTMLElement): HTMLElement[] {
  const sel =
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return [...root.querySelectorAll<HTMLElement>(sel)].filter((el) => {
    if (el instanceof HTMLInputElement && el.type === 'radio' && !el.checked) return false;
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
  });
}

export default function ExportPage({ initial, notify, onClose }: Props) {
  const titleId = useId();
  const [ext, setExt] = useState<ExportExt>(initial);
  const [phase, setPhase] = useState<Phase>({ k: 'choose' });
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [preview, setPreview] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const summary = useLive(exportSummary, []);
  const version = useLive(dataVersion, []);
  const mode = preferredDelivery();
  const files = phase.k === 'ready' ? phase.files : null;
  const expired = !!files && version !== undefined && version !== files.version;

  // 打开时焦点给「我的」返回键；关闭后由 MePage 把焦点还给「全部导出」。
  // Escape 返回（全屏导出页打开时由它自己处理）。Tab 在页内循环，避免落到浏览器外壳（inert 只挡住下面的 .app）。
  const previewOpen = useRef(false);
  previewOpen.current = preview;
  useEffect(() => {
    backRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !previewOpen.current) onClose();
      if (e.key !== 'Tab' || previewOpen.current) return;
      const root = pageRef.current;
      if (!root) return;
      const list = tabbable(root);
      if (!list.length) return;
      const first = list[0]!;
      const last = list[list.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && (active === first || !root.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !root.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      abort.current?.abort();
    };
  }, [onClose]);

  const generate = async () => {
    if (phase.k === 'gen') return;
    const ac = new AbortController();
    abort.current = ac;
    setFailed(false);
    setRetry(false);
    setPhase({ k: 'gen', done: 0, total: summary?.count ?? 0, show: false });
    const timer = setTimeout(
      () => setPhase((p) => (p.k === 'gen' && abort.current === ac ? { ...p, show: true } : p)),
      PROGRESS_DELAY_MS,
    );
    try {
      const out = await generateExportFiles({
        signal: ac.signal,
        onProgress: (done, total) => setPhase((p) => (p.k === 'gen' ? { ...p, done, total } : p)),
      });
      if (abort.current === ac) setPhase({ k: 'ready', files: out });
    } catch (e) {
      if (abort.current !== ac) return;
      setPhase({ k: 'choose' });
      if ((e as DOMException)?.name !== 'AbortError') {
        console.error('生成导出文件', e);
        setFailed(true);
      }
    } finally {
      clearTimeout(timer);
    }
  };
  const cancel = () => {
    abort.current?.abort();
    abort.current = null;
    setPhase({ k: 'choose' });
  };

  // 交付：点击回调里同步构造 File 并调用 deliverFile（内部第一步就是 navigator.share，中间没有 await）
  const deliver = () => {
    if (!files || busy) return;
    const label = extLabel(ext);
    let pending: Promise<DeliverResult>;
    try {
      pending = deliverFile(exportFile(files, ext), mode);
    } catch (e) {
      console.error(`导出 ${label}`, e);
      setFailed(true);
      return;
    }
    setBusy(true);
    setRetry(false);
    pending
      .then((r) => {
        if (ext === 'json' && (r === 'shared' || r === 'downloaded')) recordJsonExported();
        const m = deliverMessage(r, label);
        if (!m) return;
        notify(m.text);
        if (m.retry) setRetry(true);
      })
      .catch((e: unknown) => {
        console.error(`导出 ${label}`, e);
        setFailed(true);
      })
      .finally(() => setBusy(false));
  };

  const gen = phase.k === 'gen' ? phase : null;
  const n = summary?.count ?? 0;
  const empty = summary !== undefined && n === 0;
  const fileName = exportFileName(ext);
  const size = files ? formatBytes(utf8Bytes(ext === 'json' ? files.json : files.csv)) : '';

  return (
    <div
      ref={pageRef}
      className="xp xpg"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      data-testid="export-page"
    >
      <button type="button" ref={backRef} className="xpg-back" onClick={onClose} aria-label="返回我的">
        <Icon name="left" />
        我的
      </button>
      <header className="xp-hd">
        <h1 id={titleId}>导出</h1>
      </header>
      {failed && (
        <div className="xpg-err" role="alert">
          <span>{GENERATE_FAILED}</span>
          <button type="button" onClick={() => void generate()}>
            重试
          </button>
        </div>
      )}
      <div className="xpg-body">
        {phase.k !== 'ready' ? (
          <>
            <h2 className="xpg-sec">格式</h2>
            <div className="xpg-radios" role="radiogroup" aria-label="导出格式">
              {FORMATS.map((f) => (
                // eslint-disable-next-line jsx-a11y/label-has-associated-control -- 文字在 <b>{f.title}</b> 里（变量，规则看不出来）；读屏名为「CSV 表格」
                <label
                  key={f.ext}
                  className="xpg-radio"
                  htmlFor={`${titleId}-${f.ext}`}
                  aria-disabled={!!gen || undefined}
                >
                  <input
                    type="radio"
                    id={`${titleId}-${f.ext}`}
                    name="export-format"
                    aria-describedby={`${titleId}-${f.ext}-d`}
                    checked={ext === f.ext}
                    disabled={!!gen}
                    onChange={() => setExt(f.ext)}
                    data-testid={`export-${f.ext}`}
                  />
                  <span>
                    <b>{f.title}</b>
                    <small id={`${titleId}-${f.ext}-d`}>{f.desc}</small>
                  </span>
                </label>
              ))}
            </div>
            <div className="kv xpg-kv">
              <span>将导出</span>
              <b>{summary === undefined ? '…' : empty ? '没有可导出的记录' : `全部记录 · ${groupInt(n)} 条`}</b>
            </div>
            {!gen && summary?.first != null && summary.last != null && (
              <div className="kv xpg-kv">
                <span>时间跨度</span>
                <b>{spanText(summary.first, summary.last)}</b>
              </div>
            )}
            {!gen && (
              <p className="xpg-hint">
                {ext === 'csv' ? (
                  <>
                    已删除的记录不导出。文件名{' '}
                    <span className="xpg-fn" data-testid="export-filename">
                      {fileName}
                    </span>
                    ，UTF-8，Excel 打开中文不乱码。
                  </>
                ) : (
                  <>
                    含已删除记录的标记，换手机或换网址后可用「从 JSON 恢复」合并回来。文件名{' '}
                    <span className="xpg-fn" data-testid="export-filename">
                      {fileName}
                    </span>
                    。
                  </>
                )}
              </p>
            )}
          </>
        ) : (
          <>
            <p className={`xpg-status${expired ? ' stale' : ''}`} aria-live="polite" data-testid="export-status">
              {expired ? (
                '数据有新改动，文件已过期，需要重新生成'
              ) : (
                <>
                  <Icon name="check" />
                  <span>文件已生成，可以{mode === 'share' ? '分享或保存' : '下载保存'}</span>
                </>
              )}
            </p>
            <div className={`xpg-file${expired ? ' stale' : ''}`}>
              <Icon name="file" />
              <span>
                <b>{fileName}</b>
                <small>
                  {size} · {groupInt(files!.count)} 条 · {clock(files!.prepared_at)} 生成
                </small>
              </span>
              {expired && <em className="xpg-tag">已过期</em>}
            </div>
            <ol className="xpg-steps">
              {mode === 'share' ? (
                <>
                  <li>点“分享…”，打开系统分享面板</li>
                  <li>选“存储到‘文件’”存到 iPhone，或用隔空投送发到 Mac</li>
                </>
              ) : (
                <>
                  <li>点“下载文件”，存到“下载”文件夹</li>
                  <li>建议再拷一份到别的地方（网盘、U 盘）</li>
                </>
              )}
            </ol>
            <p className="xpg-hint">数据有新改动时，文件会标“已过期”，需要重新生成。</p>
            {retry && !expired && (
              <div className="xpg-retry">
                <p>分享面板没有打开，已改为下载。没看到文件的话，可以再试一次分享。</p>
                <button type="button" className="btn" onClick={deliver} disabled={busy} data-testid="export-retry">
                  重试分享 {extLabel(ext)}
                </button>
              </div>
            )}
          </>
        )}
      </div>
      <div className="xp-foot xpg-foot" data-toast-anchor>
        {gen ? (
          gen.show ? (
            <div className="xpg-prog" role="status" aria-live="polite">
              <p>
                <b>{generatingText(ext)}</b>
                <span> · {progressText(gen.done, gen.total)}</span>
              </p>
              <button type="button" onClick={cancel}>
                取消
              </button>
              <i style={{ width: `${gen.total ? Math.round((gen.done / gen.total) * 100) : 0}%` }} />
            </div>
          ) : (
            <button type="button" className="btn primary" disabled aria-busy="true">
              {generatingText(ext)}
            </button>
          )
        ) : !files ? (
          <button
            type="button"
            className="btn primary"
            onClick={() => void generate()}
            disabled={summary === undefined || (empty && ext === 'csv')}
            data-testid="export-generate"
          >
            生成 {extLabel(ext)} 文件
          </button>
        ) : (
          <>
            {expired ? (
              <button type="button" className="btn primary" onClick={() => void generate()} data-testid="export-share">
                重新生成
              </button>
            ) : (
              <button
                type="button"
                className="btn primary"
                onClick={deliver}
                disabled={busy}
                data-testid="export-share"
              >
                {mode === 'share' ? (
                  <>
                    <Icon name="share" />
                    <span>分享…</span>
                  </>
                ) : (
                  '下载文件'
                )}
              </button>
            )}
            {!expired && (
              // 常驻入口（§3A.8 v1.2.4）：生成完以后始终显示；视觉一行字，热区高 ≥ 44、宽占满
              <button
                type="button"
                className="xp-entry"
                onClick={() => setPreview(true)}
                data-testid="export-preview-entry"
              >
                {ENTRY_TEXT}
              </button>
            )}
            <button
              type="button"
              className="btn"
              onClick={() => {
                setRetry(false);
                setPhase({ k: 'choose' });
              }}
              data-testid="export-reselect"
            >
              重新选择
            </button>
          </>
        )}
      </div>
      {preview && files && (
        <ExportPreview
          files={files}
          initial={ext}
          notify={notify}
          onCopied={(x) => x === 'json' && recordJsonExported()}
          onClose={() => setPreview(false)}
        />
      )}
    </div>
  );
}
