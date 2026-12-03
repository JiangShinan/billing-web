/**
 * Service Worker 更新检查：什么时候查、查完怎么判断。纯逻辑 + 依赖注入，便于单测。
 * 背景：浏览器只在「导航」时查 sw.js；iOS 主屏 PWA 从后台切回前台不是导航，一直开着就永远不查。
 * 所以要自己在 启动 / 切回前台 / 每 30 分钟 调 registration.update()。
 * 全程不碰 IndexedDB，也不 unregister。
 */
import { markUpdateReady, setCheck } from './update-store';

export const UPDATE_INTERVAL_MS = 30 * 60_000;
export const INSTALL_WAIT_MS = 10_000;
/** 启动后轮询已有 waiting worker 的间隔 / 最长时长（WebKit 刷新后 register() 可能迟迟不回，waiting 也晚一点才挂上） */
export const WAITING_POLL_MS = 400;
export const WAITING_POLL_MAX_MS = 15_000;
/** registration.update() 超时：有的 WebKit 在已有 waiting 时这个 Promise 不结束，不能一直占着 inFlight */
export const UPDATE_TIMEOUT_MS = 8_000;

export const TIMED_OUT = Symbol('timeout');
/** promise 在 ms 内没结束就返回 TIMED_OUT（不取消原 promise；原 promise 之后的失败被吞掉，免得 unhandled rejection） */
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => resolve(TIMED_OUT), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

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
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      inFlight = false;
    };
    const timer = setTimeout(done, UPDATE_TIMEOUT_MS);
    void deps
      .update()
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timer);
        done();
      });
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

export interface PollDeps {
  getReg: () => Promise<Reg | undefined | null>;
  apply: () => void;
  isReady?: () => boolean;
  intervalMs?: number;
  maxMs?: number;
  setIntervalFn?: typeof setInterval;
  clearIntervalFn?: typeof clearInterval;
  setTimeoutFn?: typeof setTimeout;
  clearTimeoutFn?: typeof clearTimeout;
}

/**
 * 不依赖 workbox 的 register() / waiting 事件：启动后反复看 registration.waiting。
 * WebKit 在「刷新时已有 waiting worker」时，register() 可能不回调，waiting 也可能晚一点才出现。
 * 发现 ready 或超过 maxMs 就停。返回取消函数。
 */
export function pollForWaiting(deps: PollDeps): () => void {
  const setI = deps.setIntervalFn ?? setInterval;
  const clearI = deps.clearIntervalFn ?? clearInterval;
  const setT = deps.setTimeoutFn ?? setTimeout;
  const clearT = deps.clearTimeoutFn ?? clearTimeout;
  let stopped = false;
  const tick = () => {
    if (stopped) return;
    if (deps.isReady?.()) {
      stop();
      return;
    }
    void deps.getReg().then((reg) => {
      if (stopped || !reg) return;
      void syncWaiting(reg, deps.apply).then((ok) => {
        if (ok) stop();
      });
    });
  };
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearI(interval);
    clearT(limit);
  };
  const interval = setI(tick, deps.intervalMs ?? WAITING_POLL_MS);
  const limit = setT(stop, deps.maxMs ?? WAITING_POLL_MAX_MS);
  tick();
  return stop;
}

/** 取线上 /version.json 的 version。no-store；不是合法 JSON（例如 SPA 回退成了 index.html）或没有 version 返回 null。 */
export async function fetchRemoteVersion(
  fetchFn: typeof fetch = fetch,
  timeoutMs = UPDATE_TIMEOUT_MS,
): Promise<string | null> {
  try {
    const ctl = typeof AbortController === 'undefined' ? undefined : new AbortController();
    const get = async () => {
      const r = await fetchFn('/version.json', { cache: 'no-store', signal: ctl?.signal });
      if (!r.ok) return null;
      const j: unknown = await r.json();
      const v = (j as { version?: unknown } | null)?.version;
      return typeof v === 'string' && v.trim() ? v.trim() : null;
    };
    const res = await withTimeout(get(), timeoutMs);
    if (res === TIMED_OUT) {
      ctl?.abort();
      return null;
    }
    return res;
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
  updateTimeoutMs?: number;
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
  let timedOut = false;
  try {
    // update() 在个别 WebKit 上可能一直不返回：8 秒超时，之后 UI 回到可重试状态，不一直停在「正在检查…」
    timedOut = (await withTimeout(reg.update(), deps.updateTimeoutMs ?? UPDATE_TIMEOUT_MS)) === TIMED_OUT;
  } catch {
    updateFailed = true;
  }
  if (await syncWaiting(reg, deps.apply, deps.waitMs)) {
    setCheck('ready', remote);
    return;
  }
  if (timedOut) setCheck('timeout', remote);
  else if (remote === null && updateFailed) setCheck('error', remote);
  else setCheck(differs ? 'mismatch' : 'latest', remote);
}
