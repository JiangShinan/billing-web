/**
 * Service Worker 更新检查：什么时候查、查完怎么判断。纯逻辑 + 依赖注入，便于单测。
 * 背景：浏览器只在「导航」时查 sw.js；iOS 主屏 PWA 从后台切回前台不是导航，一直开着就永远不查。
 * 所以要自己在 启动 / 切回前台 / 每 30 分钟 调 registration.update()。
 * 全程不碰 IndexedDB，也不 unregister。
 */
import { markUpdateReady, setCheck } from './update-store';

export const UPDATE_INTERVAL_MS = 30 * 60_000;
export const INSTALL_WAIT_MS = 10_000;

export interface TriggerDeps {
  update: () => Promise<unknown>;
  doc?: Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState'>;
  win?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  setIntervalFn?: typeof setInterval;
  clearIntervalFn?: typeof clearInterval;
  intervalMs?: number;
}

/** 启动时、切回前台时、每 intervalMs 各检查一次。返回取消函数。update 失败（离线）静默忽略，下次再查。 */
export function attachUpdateTriggers(deps: TriggerDeps): () => void {
  const doc = deps.doc ?? document;
  const win = deps.win ?? window;
  const setI = deps.setIntervalFn ?? setInterval;
  const clearI = deps.clearIntervalFn ?? clearInterval;
  // 多个触发源（visibilitychange + pageshow + online）挤在一起时，上一次还没返回就合并成一次；不依赖时钟，系统改时间 / 假时钟都不影响
  let inFlight = false;
  const run = () => {
    if (inFlight) return;
    inFlight = true;
    void deps
      .update()
      .catch(() => undefined)
      .finally(() => (inFlight = false));
  };
  const onVis = () => {
    if (doc.visibilityState === 'visible') run();
  };
  const onShow = (e: Event) => {
    if ((e as PageTransitionEvent).persisted) run(); // 从 bfcache 恢复
  };
  doc.addEventListener('visibilitychange', onVis);
  win.addEventListener('pageshow', onShow);
  win.addEventListener('online', run);
  const timer = setI(run, deps.intervalMs ?? UPDATE_INTERVAL_MS);
  run();
  return () => {
    doc.removeEventListener('visibilitychange', onVis);
    win.removeEventListener('pageshow', onShow);
    win.removeEventListener('online', run);
    clearI(timer);
  };
}

type Reg = Pick<ServiceWorkerRegistration, 'waiting' | 'installing' | 'active' | 'update'>;

/** 把 registration 上已有的 / 正在安装的新 worker 同步进状态仓库：已有 waiting 立刻 ready；installing 等装完。 */
export function syncWaiting(reg: Reg, apply: () => void, waitMs = INSTALL_WAIT_MS): Promise<boolean> {
  if (reg.waiting) {
    markUpdateReady(apply);
    return Promise.resolve(true);
  }
  const installing = reg.installing;
  // 没有 active worker = 这是首次安装（离线缓存准备中），不是「新版本」，不提示
  if (!installing || !reg.active) return Promise.resolve(false);
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      installing.removeEventListener('statechange', onChange);
      if (ok) markUpdateReady(apply);
      resolve(ok);
    };
    const onChange = () => {
      if (installing.state === 'installed' || reg.waiting) finish(true);
      else if (installing.state === 'redundant') finish(false);
    };
    const timer = setTimeout(() => finish(!!reg.waiting), waitMs);
    installing.addEventListener('statechange', onChange);
    onChange();
  });
}

/** 取线上 /version.json 的 version。no-store；不是合法 JSON（例如 SPA 回退成了 index.html）或没有 version 返回 null。 */
export async function fetchRemoteVersion(fetchFn: typeof fetch = fetch): Promise<string | null> {
  try {
    const r = await fetchFn('/version.json', { cache: 'no-store' });
    if (!r.ok) return null;
    const j: unknown = await r.json();
    const v = (j as { version?: unknown } | null)?.version;
    return typeof v === 'string' && v.trim() ? v.trim() : null;
  } catch {
    return null;
  }
}

export interface CheckDeps {
  current: string;
  getReg: () => Reg | undefined;
  apply: () => void;
  fetchRemote?: () => Promise<string | null>;
  waitMs?: number;
}

/**
 * 「检查更新」按钮：取线上版本 → registration.update() → 有 waiting 就弹提示。
 * 结果写入状态仓库的 status：ready / latest / reload（没有 SW，刷新页面即可）/ mismatch（线上不同但新文件还没到）/ error。
 */
export async function runUpdateCheck(deps: CheckDeps): Promise<void> {
  setCheck('checking');
  const remote = await (deps.fetchRemote ?? fetchRemoteVersion)();
  const differs = remote !== null && remote !== deps.current;
  const reg = deps.getReg();
  if (!reg) {
    setCheck(remote === null ? 'error' : differs ? 'reload' : 'latest', remote);
    return;
  }
  let updateFailed = false;
  try {
    await reg.update();
  } catch {
    updateFailed = true;
  }
  if (await syncWaiting(reg, deps.apply, deps.waitMs)) {
    setCheck('ready', remote);
    return;
  }
  if (remote === null && updateFailed) setCheck('error', remote);
  else setCheck(differs ? 'mismatch' : 'latest', remote);
}
