import { expect, test, type Page } from '@playwright/test';

const NOW = new Date('2026-11-30T12:30:00+08:00');

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
});

const keys = async (page: Page, s: string) => {
  for (const ch of s) await page.locator(`[data-key="${ch}"]`).click();
};

const tapTwice = (page: Page, sel: string, text: string, gap: number) =>
  page.evaluate(
    ([s, t, g]) => {
      const el = [...document.querySelectorAll<HTMLElement>(s)].find((e) => e.textContent!.includes(t))!;
      el.click();
      setTimeout(() => el.isConnected && el.click(), g);
    },
    [sel, text, gap] as const,
  );

const countRows = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((res) => {
        const r = indexedDB.open('jizhang');
        r.onsuccess = () => {
          const q = r.result.transaction('transactions').objectStore('transactions').count();
          q.onsuccess = () => res(q.result);
        };
      }),
  );

test('BUG-M3-01 60ms 内连点两次分类只保存 1 笔', async ({ page }) => {
  await page.getByTestId('fab').click();
  await keys(page, '35');
  await tapTwice(page, '.cat', '餐饮', 60);
  await expect(page.getByTestId('sheet')).toBeHidden();
  await expect(page.getByTestId('tx-row')).toHaveCount(1);
  await expect(page.getByTestId('sum-expense')).toHaveText('¥35.00');
  expect(await countRows(page)).toBe(1);
});

test('BUG-M3-01 120ms 内连点两次分类只保存 1 笔', async ({ page }) => {
  await page.getByTestId('fab').click();
  await keys(page, '35');
  await tapTwice(page, '.cat', '餐饮', 120);
  await expect(page.getByTestId('sheet')).toBeHidden();
  await expect(page.getByTestId('tx-row')).toHaveCount(1);
  expect(await countRows(page)).toBe(1);
});

test('BUG-M3-01 60ms 内连点两次“完成”只保存 1 笔', async ({ page }) => {
  await page.getByTestId('fab').click();
  await keys(page, '35');
  await tapTwice(page, '[data-key="done"]', '完成', 60);
  await expect(page.getByTestId('sheet')).toBeHidden();
  await expect(page.getByTestId('tx-row')).toHaveCount(1);
  expect(await countRows(page)).toBe(1);
});

test('BUG-M3-01 连按两次回车只保存 1 笔', async ({ page }) => {
  await page.getByTestId('fab').click();
  await page.keyboard.type('35');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(60);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('sheet')).toBeHidden();
  await expect(page.getByTestId('tx-row')).toHaveCount(1);
  expect(await countRows(page)).toBe(1);
});
