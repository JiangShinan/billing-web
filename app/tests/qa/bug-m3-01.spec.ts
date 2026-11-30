// QA 回归：BUG-M3-01（ff65d89 保存门闩）——重复触发只写 1 条；保存中按钮禁用、显示「保存中」、面板 aria-busy；
// 写入失败后解锁，可以重试或取消。连点分类 / 完成 / 回车的计数用例在 explore.spec.ts（TC-03-3a/3b/3d）。合成数据。
import { expect, test } from '@playwright/test';
import { preflight } from './env';
import { keys, open } from './helpers';
import { countRows, failWrites, holdStore } from './idb-fault';

test.beforeAll(() => preflight());

test('BUG-M3-01 保存中：完成键禁用并显示「保存中」，面板 aria-busy，期间再点分类 / 完成 / 回车都不写第二条', async ({
  page,
}) => {
  await open(page);
  await page.getByTestId('fab').click();
  await keys(page, '35');
  await expect.poll(() => countRows(page)).toBe(0);
  await holdStore(page, 1500); // 让这次写入排队约 1.5 秒，好观察“保存中”
  await page.locator('[data-key="done"]').click();
  const sheet = page.getByTestId('sheet');
  const done = page.locator('[data-key="done"]');
  await expect(sheet).toHaveAttribute('aria-busy', 'true');
  await expect(done).toBeDisabled();
  await expect(done).toHaveText('保存中');
  await expect(page.locator('.cat').first()).toBeDisabled();
  // 保存中再触发三种入口（force：绕过 Playwright 的“禁用不可点”等待，模拟真实连点）
  await page.locator('.cat').first().click({ force: true });
  await done.click({ force: true });
  await page.keyboard.press('Enter');
  await expect(sheet).toBeHidden({ timeout: 5000 });
  await page.waitForTimeout(400);
  expect(await countRows(page)).toBe(1);
  await expect(page.getByTestId('tx-row')).toHaveCount(1);
});

test('BUG-M3-01 写入失败后解锁：可以「重试」写入 1 条', async ({ page }) => {
  await open(page);
  await page.getByTestId('fab').click();
  await keys(page, '35');
  await failWrites(page, true);
  await page.locator('.cat').first().click();
  await expect(page.getByTestId('sheet-error')).toBeVisible();
  const sheet = page.getByTestId('sheet');
  await expect(sheet).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.locator('[data-key="done"]')).toBeEnabled();
  await expect(page.locator('[data-key="done"]')).toHaveText('完成');
  await expect(page.locator('.cat').first()).toBeEnabled();
  expect(await countRows(page)).toBe(0);
  await failWrites(page, false);
  await page.getByTestId('sheet-error').getByRole('button', { name: '重试' }).click();
  await expect(sheet).toBeHidden();
  await page.waitForTimeout(300);
  expect(await countRows(page)).toBe(1);
});

test('BUG-M3-01 写入失败后解锁：可以「取消」关闭，之后能正常再记 1 条', async ({ page }) => {
  await open(page);
  await page.getByTestId('fab').click();
  await keys(page, '35');
  await failWrites(page, true);
  await page.locator('[data-key="done"]').click();
  await expect(page.getByTestId('sheet-error')).toBeVisible();
  await page.getByRole('button', { name: '取消', exact: true }).click();
  await expect(page.getByTestId('sheet')).toBeHidden();
  expect(await countRows(page)).toBe(0);
  await failWrites(page, false);
  await page.getByTestId('fab').click();
  await keys(page, '12');
  await page.locator('.cat').first().click();
  await expect(page.getByTestId('sheet')).toBeHidden();
  await page.waitForTimeout(300);
  expect(await countRows(page)).toBe(1);
});
