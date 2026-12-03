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
  await expect(page.getByTestId('amount')).toHaveText('¥35');
  // 两次回车都在页面里派发、间隔 60ms（和 App 自己的 180ms 关闭定时器同在页面线程，先后顺序固定）。
  // 以前用 page.keyboard.press + waitForTimeout(60)：多 worker 抢 CPU 时第二次回车晚于面板关闭，
  // 此时焦点回到了「记一笔」按钮，回车会再开一个新面板，表现为面板「没关」（金额 ¥0）。
  await page.evaluate(() => {
    const fire = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    fire();
    setTimeout(fire, 60);
  });
  await expect(page.getByTestId('sheet')).toBeHidden();
  await expect(page.getByTestId('tx-row')).toHaveCount(1);
  expect(await countRows(page)).toBe(1);
});
