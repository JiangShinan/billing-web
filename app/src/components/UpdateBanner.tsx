import { applyUpdate, dismissUpdate } from '../core/update-store';
import { useUpdateState } from '../core/use-update-state';

/** 「有新版本」提示条。状态来自 update-store（粘性），不依赖一次性事件；按钮热区 ≥44×44。 */
export function UpdateBanner({ suppressed = false }: { suppressed?: boolean }) {
  const u = useUpdateState();
  if (!u.ready || u.dismissed || suppressed) return null;
  return (
    <div className="upd" role="alert" data-testid="update-banner">
      <span className="upd-text">{u.applying ? '正在更新…' : '有新版本，数据不受影响'}</span>
      {!u.applying && (
        <button type="button" className="upd-later" onClick={dismissUpdate} data-testid="update-later">
          稍后
        </button>
      )}
      <button type="button" className="upd-go" onClick={applyUpdate} disabled={u.applying} data-testid="update-now">
        更新
      </button>
    </div>
  );
}
