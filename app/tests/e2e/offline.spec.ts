import { expect, test } from '@playwright/test';

test('US-02 离线可用：断网后打开 App、记一笔、重启后仍在', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload(); // 让 SW 接管页面
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: /月/ })).toBeVisible();
  await page.getByTestId('fab').click();
  for (const k of '35') await page.locator(`[data-key="${k}"]`).click();
  await page.locator('.cat').first().click();
  await expect(page.getByTestId('tx-row').first()).toContainText('−35.00');
  await page.reload();
  await expect(page.getByTestId('tx-row').first()).toContainText('−35.00');
  // 子集字体也来自缓存
  expect(await page.evaluate(() => document.fonts.check('700 20px "JZ Serif"'))).toBe(true);
});
