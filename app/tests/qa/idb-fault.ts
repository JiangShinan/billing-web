// 共享工具：在页面里制造 IndexedDB 写入故障 / 写入变慢（给 iPhone 回归套件复用）。
import type { Page } from '@playwright/test';
import { waitDbReady } from '../helpers/idb-ready';

/** 让写入失败：拦截 IDBObjectStore 的 put 和 add（Dexie 的 put/add/bulkPut 最终都走这两个），打开后抛 error（默认 QuotaExceededError） */
export async function failWrites(page: Page, on: boolean, error: { name: string; message: string } = QUOTA) {
  await page.evaluate(
    ([v, e]) => {
      const w = window as unknown as {
        __qaFail?: boolean;
        __qaPatched?: boolean;
        __qaErr?: { name: string; message: string };
      };
      w.__qaFail = v as boolean;
      w.__qaErr = e as { name: string; message: string };
      if (w.__qaPatched) return;
      w.__qaPatched = true;
      for (const m of ['put', 'add'] as const) {
        const orig = IDBObjectStore.prototype[m];
        IDBObjectStore.prototype[m] = function (this: IDBObjectStore, ...args: Parameters<typeof orig>) {
          if (w.__qaFail) throw new DOMException(w.__qaErr!.message, w.__qaErr!.name);
          return orig.apply(this, args);
        } as typeof orig;
      }
    },
    [on, error] as const,
  );
}

/** 常见写入故障（Safari 实际抛出的名字） */
export const QUOTA = { name: 'QuotaExceededError', message: 'QA 模拟：存储空间不足' };
export const DB_CLOSED = { name: 'InvalidStateError', message: 'The database connection is closing.' };
export const OTHER = { name: 'UnknownError', message: 'QA 模拟：未知错误' };

/** 让写入变慢：另开一个连接，对 store 持有读写事务 ms 毫秒（同 store 的读写事务串行，App 的写入要排队） */
export async function holdStore(page: Page, ms: number, store = 'transactions', db = 'jizhang') {
  await waitDbReady(page, db);
  await page.evaluate(
    ([s, d, t]) =>
      new Promise<void>((started) => {
        const r = indexedDB.open(d as string);
        r.onsuccess = () => {
          const tx = r.result.transaction(s as string, 'readwrite');
          const os = tx.objectStore(s as string);
          const end = performance.now() + (t as number); // 不用 Date.now：用例常用 page.clock 固定时间
          const spin = () => {
            const q = os.count();
            q.onsuccess = () => (performance.now() < end ? spin() : undefined);
          };
          spin();
          tx.oncomplete = () => r.result.close();
          started();
        };
      }),
    [store, db, ms] as const,
  );
}

export const countRows = async (page: Page, store = 'transactions') => {
  await waitDbReady(page);
  return page.evaluate(
    (s) =>
      new Promise<number>((res) => {
        const r = indexedDB.open('jizhang');
        r.onsuccess = () => {
          const q = r.result.transaction(s).objectStore(s).count();
          q.onsuccess = () => {
            res(q.result);
            r.result.close();
          };
        };
      }),
    store,
  );
};
