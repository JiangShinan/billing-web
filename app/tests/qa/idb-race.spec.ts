// QA：并行跑全套时偶发 IndexedDB「object store not found」的根因和修复验证（见 docs/07g-idb-race.md）。
// 1) 机制证明：App 还没建库时，测试里不带版本号的 indexedDB.open('jizhang') 会抢先建出一个版本 1 的空库，
//    随后 transaction('transactions') 必然抛 NotFoundError。这条用例确定性地复现该现象（同源页面不加载 App，库不存在）。
// 2) 修复验证：waitDbReady 在库被 App 建好后才返回，之后再直接开库、造数据不会撞上。
import { expect, test } from '@playwright/test';
import { waitDbReady } from '../helpers/idb-ready';
import { open } from './helpers';

test('机制：库不存在时裸 indexedDB.open 会建出空库，transaction 抛 NotFoundError', async ({ page }) => {
  // 同源、但不加载 App 的空白页（vite preview 对未知路径会回退到 index.html，所以用 route 拦下来），库不存在
  await page.route('**/__blank.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>blank</title>' }));
  await page.goto('/__blank.html');
  const r = await page.evaluate(
    () =>
      new Promise<{ version: number; stores: string[]; err: string }>((res) => {
        const q = indexedDB.open('jizhang');
        q.onsuccess = () => {
          const db = q.result;
          let err = '';
          try {
            db.transaction('transactions');
          } catch (e) {
            err = (e as Error).name;
          }
          const out = { version: db.version, stores: [...db.objectStoreNames], err };
          db.close();
          res(out);
        };
      }),
  );
  expect(r).toEqual({ version: 1, stores: [], err: 'NotFoundError' });
});

test('修复：open(page) 返回时库已建好（版本 >1，两个 store 都在），立刻造数据不会撞', async ({ page }) => {
  await open(page);
  const r = await page.evaluate(
    () =>
      new Promise<{ version: number; stores: string[]; cats: number }>((res) => {
        const q = indexedDB.open('jizhang');
        q.onsuccess = () => {
          const db = q.result;
          const c = db.transaction('categories').objectStore('categories').count();
          c.onsuccess = () => {
            const out = { version: db.version, stores: [...db.objectStoreNames], cats: c.result };
            db.close();
            res(out);
          };
        };
      }),
  );
  expect(r.version).toBeGreaterThan(1);
  expect(r.stores).toEqual(expect.arrayContaining(['transactions', 'categories']));
  expect(r.cats).toBeGreaterThan(0);
});

test('waitDbReady：库不存在时一直等，App 建好后返回', async ({ page }) => {
  await page.goto('/'); // 不等标题，直接等库
  await waitDbReady(page);
});

test('机制②：库被裸开抢先建成空 v1 后，App 照常升级但不再灌入默认分类（categories 为 0）', async ({ page }) => {
  await page.route('**/__blank.html', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>blank</title>' }));
  await page.goto('/__blank.html');
  await page.evaluate(
    () =>
      new Promise<void>((res) => {
        const q = indexedDB.open('jizhang'); // 抢先建空 v1
        q.onsuccess = () => {
          q.result.close();
          res();
        };
      }),
  );
  await open(page); // App 随后打开：从 v1 升级到最新，populate 只在全新库时执行
  const cats = await page.evaluate(
    () =>
      new Promise<number>((res) => {
        const q = indexedDB.open('jizhang');
        q.onsuccess = () => {
          const c = q.result.transaction('categories').objectStore('categories').count();
          c.onsuccess = () => {
            q.result.close();
            res(c.result);
          };
        };
      }),
  );
  expect(cats).toBe(0); // 这就是「先轮询裸开库再写数据」的写法（如 stats-donut 的 seed）会偶发拿到空分类的原因
});
