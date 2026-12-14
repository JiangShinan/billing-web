// 布局检查的共享 fixture：固定时间、按机型注入 safe-area、分享 mock、剪贴板记录、合成数据（备注一律「示例·」开头）。
import { test as base, expect, type Page } from '@playwright/test';
import { installShareMock } from '../qa/share-mock';
import { waitDbReady } from '../helpers/idb-ready';
import { NOW, backupFile, tab, tx } from '../iphone/fixtures';
import type { LayoutOptions } from '../helpers/layout-geometry';

export { expect, tab, NOW };
export { failWrites, QUOTA } from '../qa/idb-fault';

type Safe = { top: number; bottom: number };

export const test = base.extend<{ safe: Safe; layoutOpts: LayoutOptions; app: Page }>({
  safe: async ({}, use, info) => use((info.project.metadata as { safe: Safe }).safe),
  layoutOpts: async ({ safe }, use) => use({ safe }),
  page: async ({ page, safe }, use) => {
    await page.clock.setFixedTime(NOW);
    // Linux WebKit 的 env(safe-area-inset-*) 恒为 0；样式统一走 --safe-t / --safe-b，按机型在 <html> 上覆盖
    await page.addInitScript(
      ([t, b]) => {
        const apply = () => {
          const r = document.documentElement;
          if (!r) return false;
          r.style.setProperty('--safe-t', `${t}px`);
          r.style.setProperty('--safe-b', `${b}px`);
          return true;
        };
        if (!apply()) new MutationObserver((_, o) => apply() && o.disconnect()).observe(document, { childList: true });
      },
      [safe.top, safe.bottom] as const,
    );
    // 更新提示条没有外部入口（状态在 update-store 模块里）。用「registration.waiting 有值」这条真实路径触发：
    // 页面把 window.__fakeWaiting 置 true 后，启动轮询 / 切回前台的检查读到 waiting，就会 markUpdateReady。
    // 点「更新」会给假 worker postMessage 并刷新页面，所以布局用例只看、不点「更新」。
    await page.addInitScript(() => {
      const w = window as unknown as { __fakeWaiting?: boolean };
      if (typeof ServiceWorkerRegistration === 'undefined') return;
      const proto = ServiceWorkerRegistration.prototype;
      const orig = Object.getOwnPropertyDescriptor(proto, 'waiting');
      Object.defineProperty(proto, 'waiting', {
        configurable: true,
        get() {
          return w.__fakeWaiting
            ? ({ state: 'installed', postMessage() {} } as unknown as ServiceWorker)
            : orig?.get?.call(this);
        },
      });
    });
    await installShareMock(page, 'resolve');
    await page.addInitScript(() => {
      const w = window as unknown as { __qaClip: string[] };
      w.__qaClip = [];
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (s: string) => void w.__qaClip.push(s) },
      });
    });
    await use(page);
  },
  /** 打开首页（空账本） */
  app: async ({ page }, use) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: /十一月/ })).toBeVisible();
    await waitDbReady(page);
    await use(page);
  },
});

// ---- 合成数据：「示例·」前缀，覆盖支出 / 收入 / 多天 / 长备注 / 大金额 / 上月 ----
const LONG_NOTE = '示例·这是一条很长很长的备注，用来检查单行省略和换行会不会把金额挤出屏幕外面去';
export const RICH = () => [
  tx(1, 'expense', 3200, 'cat_exp_food', '2026-11-30T12:05:00', '示例·午餐'),
  tx(2, 'expense', 1800, 'cat_exp_transport', '2026-11-30T08:40:00', '示例·地铁'),
  tx(3, 'income', 50000, 'cat_inc_reimburse', '2026-11-29T18:00:00', '示例·报销'),
  tx(4, 'expense', 12900, 'cat_exp_shopping', '2026-11-29T20:15:00', '示例·日用品'),
  tx(5, 'expense', 1234567, 'cat_exp_housing', '2026-11-28T09:00:00', '示例·房租'),
  tx(6, 'expense', 4500, 'cat_exp_food', '2026-11-27T19:30:00', LONG_NOTE),
  tx(7, 'income', 800000, 'cat_inc_salary', '2026-11-25T10:00:00', '示例·工资'),
  tx(8, 'expense', 2600, 'cat_exp_fun', '2026-11-22T21:00:00', '示例·电影'),
  tx(9, 'expense', 8800, 'cat_exp_medical', '2026-11-18T15:00:00', '示例·药店'),
  tx(10, 'expense', 3900, 'cat_exp_daily', '2026-11-15T11:00:00', '示例·超市'),
  tx(11, 'expense', 1500, 'cat_exp_transport', '2026-11-12T08:30:00', ''),
  tx(12, 'expense', 6600, 'cat_exp_gift', '2026-11-08T20:00:00', '示例·聚餐份子'),
  tx(13, 'expense', 2300, 'cat_exp_food', '2026-11-03T12:10:00', '示例·外卖'),
  tx(14, 'expense', 40000, 'cat_exp_learning', '2026-11-02T10:00:00', '示例·网课'),
  tx(15, 'expense', 9900, 'cat_exp_food', '2026-10-30T19:00:00', '示例·上月聚餐'),
  tx(16, 'expense', 15000, 'cat_exp_shopping', '2026-10-12T14:00:00', '示例·上月购物'),
];
/** 极端大金额：PRD 上限 ¥9,999,999.99（FR-1.1），支出 + 收入各一条，检查合计卡 / 行 / 图表会不会撑坏 */
export const EXTREME = () => [
  tx(1, 'expense', 999999999, 'cat_exp_housing', '2026-11-30T12:05:00', '示例·极端大金额支出'),
  tx(2, 'income', 999999999, 'cat_inc_salary', '2026-11-29T18:00:00', '示例·极端大金额收入'),
  tx(3, 'expense', 5, 'cat_exp_food', '2026-11-28T08:40:00', '示例·五分钱'),
];
/** 数据不足 7 天：只有本月最近 3 天 */
export const THIN = () => RICH().slice(0, 4);

/** 「我的」页就绪：新流程「全部导出」入口出现（不再等 export-status「已准备好」） */
export const meReady = (page: Page) => expect(page.getByTestId('export-all')).toBeVisible();

/** 全部导出 → 选格式 → 生成，停在 5c（文件已生成） */
export async function generateExport(page: Page, ext: 'json' | 'csv') {
  await page.getByTestId('export-all').click();
  await expect(page.getByRole('heading', { level: 1, name: '导出' })).toBeVisible();
  await page.getByTestId(`export-${ext}`).check();
  await page.getByTestId('export-generate').click();
  await expect(page.getByTestId('export-status')).toContainText('文件已生成', { timeout: 15_000 });
}

/** 通过「我的 → 从 JSON 恢复」导入合成账本，刷新后停在明细 */
export async function seedRows(page: Page, rows: object[]) {
  await tab(page, '我的');
  await page.getByTestId('import-json').setInputFiles(backupFile(rows));
  await expect(page.getByTestId('toast')).toContainText('已恢复');
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: /十一月/ })).toBeVisible();
  await expect(page.getByTestId('tx-row').first()).toBeVisible();
}

export async function keys(page: Page, s: string) {
  for (const ch of s) await page.locator(`[data-key="${ch === '<' ? 'back' : ch}"]`).click();
}
/** 等 toast 出现；返回的 toast 已经停止入场动画 */
export async function showsToast(page: Page, text: string | RegExp) {
  await expect(page.getByTestId('toast')).toContainText(text);
}

/** 等所有有限时长的动画 / 过渡结束（无限循环的装饰动画，如空状态插画的 float，不等） */
export const settleAnimations = (page: Page) =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );

/** 让「有新版本」提示条出现（update-banner 可见、展开动画结束）。不点「更新」。 */
export async function showUpdateBanner(page: Page) {
  await page.evaluate(() => ((window as unknown as { __fakeWaiting: boolean }).__fakeWaiting = true));
  const banner = page.getByTestId('update-banner');
  await expect(async () => {
    // 启动轮询只有 15 秒；之后靠切回前台的检查再读一次 waiting
    await page.evaluate(() => {
      const set = (v: string) => Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });
      set('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      set('visible');
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(banner).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 20_000 });
  // 展开是 grid 0fr→1fr 的高度过渡（--upd-dur 320ms）；等动画跑完再量
  await settleAnimations(page);
  await expect(page.getByTestId('update-now')).toBeVisible();
}

/** 记一笔面板打开时弹出一个 toast：输入 35，点「再记一笔」，面板保持打开，toast「已记」 */
export async function toastOverSheet(page: Page) {
  await page.getByTestId('fab').click();
  await expect(page.getByTestId('sheet')).toBeVisible();
  await keys(page, '35');
  await page.locator('[data-key="again"]').click();
  await expect(page.getByTestId('toast')).toBeVisible();
}

/** 直接改默认分类的名字（造「长分类名」）：等库建好再裸开，改完要 reload 才会进 Dexie 的查询缓存 */
export async function renameCats(page: Page, rename: Record<string, string>) {
  await waitDbReady(page);
  await page.evaluate(async (map) => {
    const db = await new Promise<IDBDatabase>((res) => {
      const r = indexedDB.open('jizhang');
      r.onsuccess = () => res(r.result);
    });
    const tx = db.transaction('categories', 'readwrite');
    const st = tx.objectStore('categories');
    for (const [id, name] of Object.entries(map)) {
      const cur = await new Promise<Record<string, unknown> | undefined>((res) => {
        const q = st.get(id);
        q.onsuccess = () => res(q.result as Record<string, unknown> | undefined);
      });
      if (cur) st.put({ ...cur, name });
    }
    await new Promise((res) => (tx.oncomplete = res));
    db.close();
  }, rename);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: /十一月/ })).toBeVisible();
  await waitDbReady(page);
}
