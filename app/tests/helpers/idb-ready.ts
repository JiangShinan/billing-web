// 测试里直接 indexedDB.open('jizhang')（不带版本号）之前，必须先等 App 自己把库建好。
//
// 为什么：App 用 Dexie，库是「第一次查询时才打开」的，建库 + 升级（v1→v4）+ 灌默认分类在 upgradeneeded 里完成。
// 页面标题（「十一月」）在这之前就已经渲染出来了，所以 `await expect(h1).toBeVisible()` 之后库可能还不存在。
// 此时测试里不带版本号的 indexedDB.open('jizhang') 会抢先「新建」一个版本 1、没有任何 object store 的空库：
//   - 紧接着 db.transaction('transactions') 抛 NotFoundError: One of the specified object stores was not found
//   - App 之后的升级还会被这个没关闭的空库连接拖住
// 并行跑时 CPU 被占满，App 建库变慢，这个窗口就被撑大（单独重跑就过）。
// 排队规则：库已经存在时，后到的 open 会排在升级事务后面，所以只要「库已被 App 建出来」再 open 就安全。
import type { Page } from '@playwright/test';

/** 等到 App 把库建好：库存在、版本 >1（空库是版本 1）、有 transactions / categories 两个 store */
export async function waitDbReady(page: Page, name = 'jizhang', timeout = 15_000) {
  if (process.env.QA_SKIP_DBWAIT) return; // 只用来复现修复前的竞态（docs/07g-idb-race.md），平时不要设
  await page.waitForFunction(
    async (n) => {
      const dbs = await indexedDB.databases();
      if (!dbs.some((d) => d.name === n && (d.version ?? 0) > 1)) return false;
      return new Promise<boolean>((res) => {
        const r = indexedDB.open(n); // 库已存在，排在 App 的升级事务后面，不会新建空库
        r.onsuccess = () => {
          const names = [...r.result.objectStoreNames];
          r.result.close();
          res(names.includes('transactions') && names.includes('categories'));
        };
        r.onerror = () => res(false);
      });
    },
    name,
    { timeout, polling: 50 },
  );
}
