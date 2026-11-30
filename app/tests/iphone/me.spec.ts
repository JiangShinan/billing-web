// 「我的」页底部版本号（3b24569）：长按 500ms 复制，提示显示 2 秒。
import type { Page } from '@playwright/test';
import { clipboard, expect, tab, test } from './fixtures';

async function press(page: Page, ms: number) {
  const v = page.getByTestId('app-version');
  await v.scrollIntoViewIfNeeded();
  await v.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true });
  await page.waitForTimeout(ms);
  await v.dispatchEvent('pointerup', { pointerType: 'touch', isPrimary: true });
}

test('版本号：显示「版本 x」，读屏名带「长按复制」', async ({ app }) => {
  await tab(app, '我的');
  const v = app.getByTestId('app-version');
  await expect(v).toHaveText(/^版本 \S+/);
  await expect(v).toHaveAttribute('aria-label', /^版本 \S+，长按复制$/);
});

test('版本号：长按 ≥ 500ms 复制，提示「已复制版本号」', async ({ app }) => {
  await tab(app, '我的');
  await press(app, 650);
  await expect(app.getByTestId('toast')).toContainText('已复制版本号');
  const ver = (await app.getByTestId('app-version').textContent())!.replace(/^版本 /, '');
  expect(await clipboard(app)).toEqual([ver]);
});

test('版本号：短按（200ms）不复制', async ({ app }) => {
  await tab(app, '我的');
  await press(app, 200);
  await app.waitForTimeout(500);
  expect(await clipboard(app)).toEqual([]);
  await expect(app.getByTestId('toast')).toHaveCount(0);
});

test('版本号：复制提示显示 2 秒后消失', async ({ app }) => {
  // 当前所有提示统一 5 秒（Toast.tsx）；负责人：前端
  test.fail(true, '复制提示 2 秒未实现（统一 5 秒）（前端）');
  await tab(app, '我的');
  await press(app, 650);
  const t = app.getByTestId('toast');
  await expect(t).toContainText('已复制版本号');
  await app.waitForTimeout(1500);
  await expect(t).toBeVisible();
  await expect(t).toHaveCount(0, { timeout: 1200 }); // 2s ± 0.7s
});
