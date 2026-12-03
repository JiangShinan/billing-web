import type { CSSProperties } from 'react';
import { useEffect, useMemo, useState } from 'react';
import {
  deliverFile,
  deliverMessage,
  exportFile,
  makeExportFiles,
  readBackupFile,
  readSnapshot,
  restoreBackup,
  restoreMessage,
  type DeliverResult,
} from '../backup';
import { db } from '../db';
import { useLive } from '../hooks';
import { VersionLine } from '../components/VersionLine';
import { Icon } from '../components/Icon';
import { AboutUpdate } from '../components/AboutUpdate';
import { ExportPreview } from '../components/ExportPreview';
import { ENTRY_TEXT, type ExportExt } from '../core/export-preview';

interface Props {
  notify: (text: string) => void;
  fail: (e: unknown, what: string) => void;
  onOpenCategories: () => void;
}

export function MePage({ notify, fail, onOpenCategories }: Props) {
  const count = useLive(() => db.transactions.filter((t) => t.deleted_at === null).count(), []);
  // 导出第 1 步“准备”：进入本页就异步读库生成文件内容；数据有变化（liveQuery）会自动重新生成。
  // 这样点按钮时不用再 await，navigator.share 能在用户手势的激活期内调用（iOS 要求）。
  const snapshot = useLive(readSnapshot, [], (e) => fail(e, '准备导出文件'));
  const files = useMemo(() => (snapshot ? makeExportFiles(snapshot) : null), [snapshot]);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  /** 分享失败后可重试的格式（BUG-M3-04） */
  const [retry, setRetry] = useState<'json' | 'csv' | null>(null);
  /** 全屏导出页（§3A.8 第 3 步）：打开时显示的格式 = 最近一次点的导出格式，没点过用 JSON */
  const [preview, setPreview] = useState(false);
  const [lastExt, setLastExt] = useState<ExportExt>('json');
  useEffect(() => {
    void navigator.storage?.persisted?.().then(setPersisted);
  }, []);

  const run = async (what: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      fail(e, what);
    } finally {
      setBusy(false);
    }
  };
  // 导出第 2 步“交付”：点击回调里同步构造 File 并调用 deliverFile（内部第一步就是 navigator.share）
  const exportAs = (ext: 'json' | 'csv') => {
    if (!files || busy) return;
    const label = ext === 'json' ? 'JSON' : 'CSV';
    setLastExt(ext);
    let pending: Promise<DeliverResult>;
    try {
      pending = deliverFile(exportFile(files, ext));
    } catch (e) {
      fail(e, `导出 ${label}`);
      return;
    }
    setBusy(true);
    setRetry(null);
    pending
      .then((r) => {
        const m = deliverMessage(r, label);
        if (!m) return;
        notify(m.text);
        if (m.retry) setRetry(ext);
      })
      .catch((e: unknown) => fail(e, `导出 ${label}`))
      .finally(() => setBusy(false));
  };
  const importJson = (file: File | undefined) =>
    file &&
    run('从 JSON 恢复', async () => {
      const r = await restoreBackup(await readBackupFile(file));
      notify(restoreMessage(r));
    });

  return (
    <main className="scroll" aria-labelledby="me-title">
      <header className="hd">
        <h1 id="me-title">我的</h1>
      </header>
      {/* 「记账」放最前：入口在任何机型、任何安全区下滚动位置 0 时都在 Dock 层上方，不用滚就能点 */}
      <h2 className="sec rise">记账</h2>
      <div className="card me-card rise" style={{ '--i': 1 } as CSSProperties}>
        <button type="button" className="kv kv-link" onClick={onOpenCategories}>
          <span>分类管理</span>
          <Icon name="right" />
        </button>
      </div>
      <h2 className="sec sec-tight rise">数据</h2>
      <div className="card me-card rise" style={{ '--i': 2 } as CSSProperties}>
        <div className="kv">
          <span>记录条数</span>
          <span className="num" data-testid="me-count">
            {count ?? '…'}
          </span>
        </div>
        <div className="kv">
          <span>存储位置</span>
          <span>本机浏览器（IndexedDB）</span>
        </div>
        <div className="kv">
          <span>当前网址</span>
          <span>{location.host}</span>
        </div>
        <div className="kv">
          <span>持久存储</span>
          <span>{persisted === null ? '未知' : persisted ? '已开启' : '未开启（建议加到主屏幕）'}</span>
        </div>
      </div>
      <div className="notice rise" style={{ '--i': 3 } as CSSProperties}>
        试用版的数据只存在这台手机上，并且按网址隔离。试用链接一变，新链接里就看不到旧数据。换链接前请先导出
        JSON，再到新链接里恢复。
      </div>
      <button
        type="button"
        className="btn primary"
        onClick={() => exportAs('json')}
        disabled={busy || !files}
        aria-busy={!files}
        data-testid="export-json"
      >
        导出 JSON（完整备份）
      </button>
      <button
        type="button"
        className="btn"
        onClick={() => exportAs('csv')}
        disabled={busy || !files}
        aria-busy={!files}
        data-testid="export-csv"
      >
        导出 CSV（Excel 可打开）
      </button>
      <p className="hint" aria-live="polite" data-testid="export-status">
        {files ? `导出文件已准备好（${files.count} 条记录）` : '正在准备导出文件…'}
      </p>
      {files && (
        // 常驻入口（§3A.8 v1.2.4）：文件生成完以后始终显示；视觉一行字，热区高 ≥ 44、宽占满
        <button type="button" className="xp-entry" onClick={() => setPreview(true)} data-testid="export-preview-entry">
          {ENTRY_TEXT}
        </button>
      )}
      {retry && (
        <button
          type="button"
          className="btn"
          onClick={() => exportAs(retry)}
          disabled={busy || !files}
          data-testid="export-retry"
        >
          重试分享 {retry === 'json' ? 'JSON' : 'CSV'}
        </button>
      )}
      <label className="btn file-btn">
        从 JSON 恢复（合并，不覆盖）
        <input
          type="file"
          accept="application/json,.json"
          aria-label="选择 JSON 备份文件"
          data-testid="import-json"
          onChange={(e) => {
            void importJson(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </label>
      <p className="hint">恢复时按记录 id 合并，同一条记录保留较新的版本。</p>
      <h2 className="sec">关于</h2>
      <AboutUpdate version={__APP_VERSION__} buildTime={__BUILD_TIME__} />
      <div className="ver-space" aria-hidden="true" />
      <VersionLine version={__APP_VERSION__} notify={notify} />
      {preview && files && (
        <ExportPreview files={files} initial={lastExt} notify={notify} onClose={() => setPreview(false)} />
      )}
    </main>
  );
}
