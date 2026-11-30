// F2：Service Worker 接管后，/api/ 的整页导航必须走网络，不能被 SW 回退成缓存的 index.html。
// 文件名含 offline，归 chromium-sw 项目跑（Playwright WebKit 不支持 SW 场景）。
import { expect, test } from '@playwright/test';

test('F2 SW 接管后：/api/ 导航不由 Service Worker 返回，其余路由仍由 SW 回退', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload(); // 让 SW 控制页面
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  const app = await page.goto('/stats');
  expect(app?.fromServiceWorker()).toBe(true);

  const api = await page.goto('/api/v1/auth/login?return=%2F');
  expect(api?.fromServiceWorker()).toBe(false);
});
