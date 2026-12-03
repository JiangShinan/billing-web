import { applyUpdate, dismissUpdate } from '../core/update-store';
import { useUpdateState } from '../core/use-update-state';

/** 提示条是否展开（App 用它给外壳加 upd-on，让滚动区顶部留白让位给提示条的安全区）。 */
export function useBannerOpen(suppressed: boolean): boolean {
  const u = useUpdateState();
  return u.ready && !u.dismissed && !suppressed;
}

/**
 * 「有新版本」提示条：应用外壳（.app 竖向 flex）的第一行，占位置、不盖内容。
 * 收起时高度平滑过渡到 0（grid 0fr↔1fr），内容区随之上移，不跳。关闭态 inert + visibility:hidden，读屏和焦点都跳过。
 * 状态来自 update-store（粘性）；按钮热区 ≥44×44。
 */
export function UpdateBanner({ open }: { open: boolean }) {
  const u = useUpdateState();
  if (!u.ready) return null;
  return (
    <div className={`upd-wrap${open ? ' open' : ''}`} aria-hidden={!open} inert={!open}>
      <div className="upd-clip">
        <div className="upd-pad">
          <div className="upd" role="alert" data-testid="update-banner">
            <span className="upd-text">{u.applying ? '正在更新…' : '有新版本，数据不受影响'}</span>
            {!u.applying && (
              <button type="button" className="upd-later" onClick={dismissUpdate} data-testid="update-later">
                稍后
              </button>
            )}
            <button
              type="button"
              className="upd-go"
              onClick={applyUpdate}
              disabled={u.applying}
              data-testid="update-now"
            >
              更新
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
