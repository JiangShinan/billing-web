import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  INSTALL_WAIT_MS,
  UPDATE_INTERVAL_MS,
  attachUpdateTriggers,
  fetchRemoteVersion,
  pollForWaiting,
  runUpdateCheck,
  syncWaiting,
  WAITING_POLL_MS,
  WAITING_POLL_MAX_MS,
  UPDATE_TIMEOUT_MS,
} from '../sw-update';
import { applyUpdate, getUpdateState, markUpdateReady, resetUpdateStoreForTest, dismissUpdate } from '../update-store';

class Target {
  private l = new Map<string, Set<(e: Event) => void>>();
  visibilityState: DocumentVisibilityState = 'visible';
  addEventListener(t: string, f: (e: Event) => void) {
    (this.l.get(t) ?? this.l.set(t, new Set()).get(t)!).add(f);
  }
  removeEventListener(t: string, f: (e: Event) => void) {
    this.l.get(t)?.delete(f);
  }
  fire(t: string, extra: object = {}) {
    for (const f of this.l.get(t) ?? []) f(Object.assign(new Event(t), extra));
  }
  count(t: string) {
    return this.l.get(t)?.size ?? 0;
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  resetUpdateStoreForTest();
});
afterEach(() => vi.useRealTimers());

describe('attachUpdateTriggers：启动 / 切回前台 / 每 30 分钟', () => {
  const setup = () => {
    const doc = new Target();
    const win = new Target();
    const update = vi.fn(() => Promise.resolve());
    const off = attachUpdateTriggers({
      update,
      doc: doc as never,
      win: win as never,
    });
    return { doc, win, update, off };
  };

  const flush = () => vi.advanceTimersByTimeAsync(0);

  it('启动时立刻查一次', () => {
    expect(setup().update).toHaveBeenCalledTimes(1);
  });

  it('切回前台（visibilitychange → visible）再查；切到后台不查', async () => {
    const { doc, update } = setup();
    await flush();
    doc.visibilityState = 'hidden';
    doc.fire('visibilitychange');
    expect(update).toHaveBeenCalledTimes(1);
    doc.visibilityState = 'visible';
    doc.fire('visibilitychange');
    expect(update).toHaveBeenCalledTimes(2);
  });

  it('每 30 分钟查一次', async () => {
    const { update } = setup();
    expect(UPDATE_INTERVAL_MS).toBe(30 * 60_000);
    await vi.advanceTimersByTimeAsync(UPDATE_INTERVAL_MS);
    expect(update).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(UPDATE_INTERVAL_MS);
    expect(update).toHaveBeenCalledTimes(3);
  });

  it('上一次还没返回时，多个触发源合并成一次；返回后再触发会再查；bfcache 恢复和联网也会查', async () => {
    const { doc, win, update } = setup();
    doc.fire('visibilitychange'); // 启动那次还在途中
    win.fire('online');
    expect(update).toHaveBeenCalledTimes(1);
    await flush();
    win.fire('pageshow', { persisted: true });
    expect(update).toHaveBeenCalledTimes(2);
    await flush();
    win.fire('pageshow', { persisted: false }); // 普通加载的 pageshow 不算
    expect(update).toHaveBeenCalledTimes(2);
    win.fire('online');
    expect(update).toHaveBeenCalledTimes(3);
  });

  it('update 失败（离线）不抛错，下次照查；取消后不再触发', async () => {
    const doc = new Target();
    const win = new Target();
    const update = vi.fn(() => Promise.reject(new Error('offline')));
    const off = attachUpdateTriggers({ update, doc: doc as never, win: win as never });
    await flush();
    doc.fire('visibilitychange');
    expect(update).toHaveBeenCalledTimes(2);
    await flush();
    off();
    expect(doc.count('visibilitychange')).toBe(0);
    await vi.advanceTimersByTimeAsync(UPDATE_INTERVAL_MS * 2);
    doc.fire('visibilitychange');
    expect(update).toHaveBeenCalledTimes(2);
  });
});

describe('提示状态是粘性的（旧版一次性事件在 WebKit 上会丢）', () => {
  it('先标记 ready，后订阅的组件仍然读得到', () => {
    const apply = vi.fn();
    markUpdateReady(apply);
    expect(getUpdateState().ready).toBe(true);
    applyUpdate();
    applyUpdate(); // 重复点击只执行一次
    expect(apply).toHaveBeenCalledTimes(1);
    expect(getUpdateState().applying).toBe(true);
  });

  it('「稍后」收起后，再次发现新版会重新弹出', () => {
    markUpdateReady(() => {});
    dismissUpdate();
    expect(getUpdateState().dismissed).toBe(true);
    markUpdateReady(() => {});
    expect(getUpdateState().dismissed).toBe(false);
  });
});

describe('syncWaiting', () => {
  const worker = () => {
    const t = new Target() as Target & { state: string };
    t.state = 'installing';
    return t;
  };

  it('已有 waiting worker：立刻 ready', async () => {
    const apply = vi.fn();
    expect(await syncWaiting({ waiting: {} as ServiceWorker, installing: null } as never, apply)).toBe(true);
    expect(getUpdateState().ready).toBe(true);
  });

  it('什么都没有：不 ready', async () => {
    expect(await syncWaiting({ waiting: null, installing: null } as never, () => {})).toBe(false);
    expect(getUpdateState().ready).toBe(false);
  });

  it('installing → installed 时 ready', async () => {
    const w = worker();
    const reg = { waiting: null, installing: w, active: {} } as never;
    const p = syncWaiting(reg, () => {});
    expect(getUpdateState().ready).toBe(false);
    w.state = 'installed';
    w.fire('statechange');
    expect(await p).toBe(true);
    expect(getUpdateState().ready).toBe(true);
  });

  it('首次安装（还没有 active worker）不算新版本，不提示', async () => {
    const w = worker();
    const p = syncWaiting({ waiting: null, installing: w, active: null } as never, () => {});
    w.state = 'installed';
    w.fire('statechange');
    expect(await p).toBe(false);
    expect(getUpdateState().ready).toBe(false);
  });

  it('安装失败（redundant）或超时：不 ready', async () => {
    const w = worker();
    const p = syncWaiting({ waiting: null, installing: w, active: {} } as never, () => {});
    w.state = 'redundant';
    w.fire('statechange');
    expect(await p).toBe(false);
    const w2 = worker();
    const p2 = syncWaiting({ waiting: null, installing: w2, active: {} } as never, () => {});
    vi.advanceTimersByTime(INSTALL_WAIT_MS + 1);
    expect(await p2).toBe(false);
    expect(getUpdateState().ready).toBe(false);
  });
});

describe('pollForWaiting：不依赖 workbox 回调', () => {
  it('第一次还没有 waiting，稍后出现则 ready，并停止轮询', async () => {
    const apply = vi.fn();
    let waiting: object | null = null;
    const getReg = vi.fn(async () => ({ waiting, installing: null, active: {} }) as never);
    const off = pollForWaiting({ getReg, apply, intervalMs: WAITING_POLL_MS, maxMs: WAITING_POLL_MAX_MS });
    await Promise.resolve();
    expect(getUpdateState().ready).toBe(false);
    waiting = {};
    await vi.advanceTimersByTimeAsync(WAITING_POLL_MS);
    expect(getUpdateState().ready).toBe(true);
    const calls = getReg.mock.calls.length;
    await vi.advanceTimersByTimeAsync(WAITING_POLL_MS * 3);
    expect(getReg.mock.calls.length).toBe(calls); // 已 ready，不再轮询
    off();
  });

  it('一直没有 waiting：到期后停止，不 ready', async () => {
    const getReg = vi.fn(async () => ({ waiting: null, installing: null, active: {} }) as never);
    pollForWaiting({ getReg, apply: () => {}, intervalMs: WAITING_POLL_MS, maxMs: WAITING_POLL_MAX_MS });
    await vi.advanceTimersByTimeAsync(WAITING_POLL_MAX_MS + WAITING_POLL_MS);
    const calls = getReg.mock.calls.length;
    await vi.advanceTimersByTimeAsync(WAITING_POLL_MS * 5);
    expect(getReg.mock.calls.length).toBe(calls);
    expect(getUpdateState().ready).toBe(false);
  });
});

describe('registration.update() 超时后不再占着 inFlight', () => {
  it('update 一直不结束，超时后下一次切回前台还能再查', async () => {
    const doc = new Target();
    const win = new Target();
    const update = vi.fn(() => new Promise(() => {})); // 永不结束
    attachUpdateTriggers({ update, doc: doc as never, win: win as never });
    expect(update).toHaveBeenCalledTimes(1);
    doc.fire('visibilitychange'); // 仍在途中，合并掉
    expect(update).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(UPDATE_TIMEOUT_MS);
    doc.fire('visibilitychange');
    expect(update).toHaveBeenCalledTimes(2);
  });
});

describe('fetchRemoteVersion', () => {
  const json = (body: unknown, ok = true) => vi.fn(async () => ({ ok, json: async () => body }) as Response);

  it('请求 /version.json 且 cache: no-store', async () => {
    const f = json({ version: ' 2026-ed1c706 ' });
    expect(await fetchRemoteVersion(f as never)).toBe('2026-ed1c706');
    expect(f).toHaveBeenCalledWith('/version.json', { cache: 'no-store' });
  });

  it('404 / 不是 JSON（SPA 回退成 index.html）/ 没有 version / 离线都返回 null', async () => {
    expect(await fetchRemoteVersion(json({}, false) as never)).toBeNull();
    expect(await fetchRemoteVersion(json({ foo: 1 }) as never)).toBeNull();
    expect(await fetchRemoteVersion(json({ version: 3 }) as never)).toBeNull();
    const bad = vi.fn(async () => ({ ok: true, json: async () => Promise.reject(new SyntaxError('x')) }) as never);
    expect(await fetchRemoteVersion(bad)).toBeNull();
    expect(await fetchRemoteVersion(vi.fn(() => Promise.reject(new TypeError('offline'))) as never)).toBeNull();
  });
});

describe('runUpdateCheck（「检查更新」按钮）', () => {
  const run = (reg: unknown, remote: string | null, current = 'v1') =>
    runUpdateCheck({
      current,
      getReg: () => reg as never,
      apply: () => {},
      fetchRemote: async () => remote,
      waitMs: 50,
    });

  it('没有 SW（局域网 HTTP / 开发）：线上不同 → reload；相同 → latest；取不到 → error', async () => {
    await run(undefined, 'v2');
    expect(getUpdateState().status).toBe('reload');
    expect(getUpdateState().remote).toBe('v2');
    await run(undefined, 'v1');
    expect(getUpdateState().status).toBe('latest');
    await run(undefined, null);
    expect(getUpdateState().status).toBe('error');
  });

  it('update() 之后有 waiting → ready，并弹提示', async () => {
    const reg = { waiting: null as unknown, installing: null, update: vi.fn(async () => void (reg.waiting = {})) };
    await run(reg, 'v2');
    expect(reg.update).toHaveBeenCalledTimes(1);
    expect(getUpdateState()).toMatchObject({ status: 'ready', ready: true, remote: 'v2' });
  });

  it('已是最新：latest；线上不同但没拿到新 worker：mismatch；离线：error', async () => {
    const same = { waiting: null, installing: null, update: vi.fn(async () => {}) };
    await run(same, 'v1');
    expect(getUpdateState().status).toBe('latest');
    await run(same, 'v2');
    expect(getUpdateState().status).toBe('mismatch');
    const off = { waiting: null, installing: null, update: vi.fn(() => Promise.reject(new TypeError('offline'))) };
    await run(off, null);
    expect(getUpdateState().status).toBe('error');
  });
});
