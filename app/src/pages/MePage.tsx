import { useEffect, useState } from 'react';
import { buildBackup, buildCsv, exportFileName, restoreBackup, saveFile } from '../backup';
import { db } from '../db';
import { useLive } from '../hooks';

interface Props {
  notify: (text: string) => void;
  fail: (e: unknown, what: string) => void;
}

export function MePage({ notify, fail }: Props) {
  const count = useLive(() => db.transactions.filter((t) => t.deleted_at === null).count(), []);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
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
  const exportJson = () =>
    run('导出 JSON', async () => {
      const r = await saveFile(
        exportFileName('json'),
        JSON.stringify(await buildBackup(), null, 1),
        'application/json',
      );
      if (r !== 'cancelled') notify(r === 'shared' ? '已导出 JSON' : '已下载 JSON');
    });
  const exportCsv = () =>
    run('导出 CSV', async () => {
      const r = await saveFile(exportFileName('csv'), await buildCsv(), 'text/csv');
      if (r !== 'cancelled') notify(r === 'shared' ? '已导出 CSV' : '已下载 CSV');
    });
  const importJson = (file: File | undefined) =>
    file &&
    run('从 JSON 恢复', async () => {
      const r = await restoreBackup(JSON.parse(await file.text()));
      notify(`已恢复：新增 ${r.added} 条，更新 ${r.updated} 条，跳过 ${r.skipped} 条`);
    });

  return (
    <main className="scroll" aria-labelledby="me-title">
      <header className="hd">
        <h1 id="me-title">我的</h1>
      </header>
      <h2 className="sec">数据</h2>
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
      <div className="notice">
        试用版的数据只存在这台手机上，并且按网址隔离。试用链接一变，新链接里就看不到旧数据。换链接前请先导出
        JSON，再到新链接里恢复。
      </div>
      <button type="button" className="btn primary" onClick={exportJson} disabled={busy} data-testid="export-json">
        导出 JSON（完整备份）
      </button>
      <button type="button" className="btn" onClick={exportCsv} disabled={busy}>
        导出 CSV（Excel 可打开）
      </button>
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
      <div className="kv">
        <span>版本</span>
        <span>M3 试用版 {__APP_VERSION__}</span>
      </div>
      <div className="kv">
        <span>构建时间</span>
        <span>{__BUILD_TIME__}</span>
      </div>
    </main>
  );
}
