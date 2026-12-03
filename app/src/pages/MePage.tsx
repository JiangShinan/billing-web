import type { CSSProperties } from 'react';
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { readBackupFile, restoreBackup, restoreMessage } from '../backup';
import { db } from '../db';
import { useLive, useNow } from '../hooks';
import { VersionLine } from '../components/VersionLine';
import { Icon } from '../components/Icon';
import { AboutUpdate } from '../components/AboutUpdate';
import { EXPORT_ALL, type ExportExt } from '../core/export-preview';
import { REMINDER_TEXT, dismissThisMonth, setReminderOff, shouldRemind } from '../core/export-reminder';
import { oldestOccurredAt, readReminder, writeReminder } from '../export-reminder-store';

// 导出页（5a–5c，含 5f/5g 全屏导出页）按需加载，不进首包
const ExportPage = lazy(() => import('../components/ExportPage'));

interface Props {
  notify: (text: string) => void;
  fail: (e: unknown, what: string) => void;
  onOpenCategories: () => void;
  /** 导出页打开 / 关闭时通知外壳加 / 去掉 inert（导出页本身用 portal 挂在外壳外） */
  onShellInert: (inert: boolean) => void;
}

export function MePage({ notify, fail, onOpenCategories, onShellInert }: Props) {
  const now = useNow();
  const count = useLive(() => db.transactions.filter((t) => t.deleted_at === null).count(), []);
  const reminder = useLive(readReminder, [], (e) => console.error('读取备份提醒', e));
  const oldest = useLive(oldestOccurredAt, []);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  /** 导出页：null = 关闭；否则是打开时选中的格式（「全部导出」默认 CSV，备份提醒「去备份」默认 JSON） */
  const [exportOpen, setExportOpen] = useState<ExportExt | null>(null);
  useEffect(() => {
    void navigator.storage?.persisted?.().then(setPersisted);
  }, []);
  const exportAllRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const openExport = (ext: ExportExt) => {
    const a = document.activeElement;
    openerRef.current = a instanceof HTMLElement ? a : null;
    setExportOpen(ext);
  };
  const closeExport = useCallback(() => {
    // 同步卸掉导出页、去掉外壳 inert，再把焦点还给打开它的那个控件。
    // 分两拍的话，focus() 会落在仍 inert 的子树里，被浏览器丢掉。不滚动，避免「我的」页位置跳一下。
    flushSync(() => setExportOpen(null));
    flushSync(() => onShellInert(false));
    const el = openerRef.current;
    openerRef.current = null;
    const target = el && el.isConnected ? el : exportAllRef.current;
    target?.focus({ preventScroll: true });
  }, [onShellInert]);
  useLayoutEffect(() => {
    onShellInert(!!exportOpen);
    return () => onShellInert(false);
  }, [exportOpen, onShellInert]);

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
  const importJson = (file: File | undefined) =>
    file &&
    run('从 JSON 恢复', async () => {
      const r = await restoreBackup(await readBackupFile(file));
      notify(restoreMessage(r));
    });
  const saveReminder = (fn: (s: NonNullable<typeof reminder>) => NonNullable<typeof reminder>) =>
    void writeReminder(fn(reminder ?? {})).catch((e: unknown) => fail(e, '保存提醒设置'));
  const remind = reminder !== undefined && oldest !== undefined && shouldRemind(reminder, now, oldest);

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
      {remind && (
        // 每月备份提醒：只在「我的」里一条轻提示，不弹窗、不出 toast、不打断记账
        <div className="remind rise" role="note" aria-label="备份提醒" data-testid="backup-reminder">
          <p>{REMINDER_TEXT}</p>
          <div>
            <button type="button" onClick={() => openExport('json')}>
              去备份
            </button>
            <button type="button" onClick={() => saveReminder((s) => dismissThisMonth(s, Date.now()))}>
              本月不再提醒
            </button>
          </div>
        </div>
      )}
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
        <div className="kv">
          <span id="remind-label">每月备份提醒</span>
          <button
            type="button"
            role="switch"
            className="sw"
            aria-checked={!reminder?.off}
            aria-labelledby="remind-label"
            disabled={reminder === undefined}
            onClick={() => saveReminder((s) => setReminderOff(s, !s.off))}
            data-testid="backup-reminder-switch"
          >
            <i />
          </button>
        </div>
      </div>
      <div className="notice rise" style={{ '--i': 3 } as CSSProperties}>
        试用版的数据只存在这台手机上，并且按网址隔离。试用链接一变，新链接里就看不到旧数据。换链接前请先导出
        JSON，再到新链接里恢复。
      </div>
      <button
        type="button"
        ref={exportAllRef}
        className="btn primary"
        onClick={() => openExport('csv')}
        data-testid="export-all"
      >
        {EXPORT_ALL}
      </button>
      <p className="hint">CSV 用 Excel / Numbers 打开；JSON 是完整备份，可以用下面的「从 JSON 恢复」合并回来。</p>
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
      <p className="hint" data-testid="restore-hint">
        只合并、不覆盖：按记录 id
        合并，同一条记录保留较新的版本；备份里没有的记录保持不动，本机系统分类的改名也不会被覆盖。
      </p>
      <h2 className="sec">关于</h2>
      <AboutUpdate version={__APP_VERSION__} buildTime={__BUILD_TIME__} />
      <div className="ver-space" aria-hidden="true" />
      <VersionLine version={__APP_VERSION__} notify={notify} />
      {exportOpen &&
        createPortal(
          <Suspense fallback={null}>
            <ExportPage initial={exportOpen} notify={notify} onClose={closeExport} />
          </Suspense>,
          document.body,
        )}
    </main>
  );
}
