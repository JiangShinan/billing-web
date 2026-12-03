import { useEffect } from 'react';
import { checkForUpdateNow } from '../core/sw-boot';
import { fetchRemoteVersion } from '../core/sw-update';
import { applyUpdate, setRemote } from '../core/update-store';
import { useUpdateState } from '../core/use-update-state';

const STATUS_TEXT: Record<string, string> = {
  checking: '正在检查…',
  latest: '已是最新版本。',
  ready: '发现新版本，已下载好。点「更新」即可，本机数据不受影响。',
  mismatch: '线上是新版本，但新文件还没下载好，请稍后再点一次。',
  reload: '线上已有新版本，点「刷新页面」获取。',
  timeout: '检查超时，请稍后点「检查更新」重试。',
  error: '检查失败：网络不可用，请稍后再试。',
};

/** 「我的 → 关于」：当前版本 / 线上版本 / 构建时间 + 「检查更新」。只读 /version.json，不动本机数据。 */
export function AboutUpdate({ version, buildTime }: { version: string; buildTime: string }) {
  const u = useUpdateState();
  // 进入页面就取一次线上版本（no-store）；离线 / 没有 version.json 时显示「—」
  useEffect(() => {
    let alive = true;
    void fetchRemoteVersion().then((v) => alive && v !== null && setRemote(v));
    return () => {
      alive = false;
    };
  }, []);
  const busy = u.status === 'checking';
  const text = STATUS_TEXT[u.status];
  return (
    <>
      <div className="card me-card">
        <div className="kv">
          <span>当前版本</span>
          <span data-testid="about-current">{version}</span>
        </div>
        <div className="kv">
          <span>线上版本</span>
          <span data-testid="about-remote">{u.remote ?? (busy ? '检查中…' : '—')}</span>
        </div>
        <div className="kv">
          <span>构建时间</span>
          <span>{buildTime}</span>
        </div>
      </div>
      <button
        type="button"
        className="btn"
        disabled={busy}
        onClick={() => void checkForUpdateNow(version)}
        data-testid="check-update"
      >
        检查更新
      </button>
      {text && (
        <p className="hint" role="status" aria-live="polite" data-testid="update-status">
          {text}
        </p>
      )}
      {u.status === 'ready' && (
        <button
          type="button"
          className="btn primary"
          onClick={applyUpdate}
          disabled={u.applying}
          data-testid="update-apply"
        >
          {u.applying ? '正在更新…' : '更新'}
        </button>
      )}
      {u.status === 'reload' && (
        <button
          type="button"
          className="btn primary"
          onClick={() => window.location.reload()}
          data-testid="update-reload"
        >
          刷新页面
        </button>
      )}
    </>
  );
}
