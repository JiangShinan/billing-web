/**
 * 「有新版本」状态仓库（模块级，不依赖 React）。
 * 关键：状态是粘性的——哪怕 Service Worker 的 waiting 事件早于 React 组件挂载，组件稍后订阅仍能读到 ready。
 * （旧实现用一次性 window 事件，WebKit 上启动时已有 waiting worker 的话，事件先于监听器发出，提示永远丢失。）
 * 这里只管内存状态，不碰 IndexedDB / localStorage。
 */
export type CheckStatus = 'idle' | 'checking' | 'latest' | 'ready' | 'mismatch' | 'reload' | 'error';

export interface UpdateState {
  /** 已有下载好的新版 worker（waiting），点「更新」即可切换 */
  ready: boolean;
  /** 用户点了「稍后」；下一次检查再次发现新版会重新弹出 */
  dismissed: boolean;
  /** 已点「更新」，正在 skipWaiting + 刷新 */
  applying: boolean;
  /** 「关于」里手动检查的进度 / 结果 */
  status: CheckStatus;
  /** 线上 /version.json 的 version；未取到为 null */
  remote: string | null;
}

let state: UpdateState = { ready: false, dismissed: false, applying: false, status: 'idle', remote: null };
let applyFn: (() => void) | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<UpdateState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export const getUpdateState = (): UpdateState => state;
export function subscribeUpdate(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

/** 发现 waiting worker。重复调用安全；已被「稍后」收起时，再次发现会重新弹出。 */
export function markUpdateReady(apply: () => void) {
  applyFn = apply;
  set({ ready: true, dismissed: false });
}
export const dismissUpdate = () => set({ dismissed: true });
export function setCheck(status: CheckStatus, remote?: string | null) {
  set(remote === undefined ? { status } : { status, remote });
}

export const setRemote = (remote: string | null) => set({ remote });

/** 点「更新」：只调一次，之后进入「更新中」。skipWaiting 后由 apply 自己负责刷新。 */
export function applyUpdate() {
  if (!applyFn || state.applying) return;
  set({ applying: true });
  applyFn();
}

/** 仅测试用：还原初始状态 */
export function resetUpdateStoreForTest() {
  state = { ready: false, dismissed: false, applying: false, status: 'idle', remote: null };
  applyFn = null;
  listeners.clear();
}
