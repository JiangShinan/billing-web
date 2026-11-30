// QA（M3 独立验收）：探索式发现固化为用例。风险：重复保存（钱算多）、物理键盘、长文本。
import { expect, test } from '@playwright/test';
import { keys, open, shot } from './helpers';

const countRows = (page: import('@playwright/test').Page) => page.evaluate(() => new Promise<number>((res) => {
  const r = indexedDB.open('jizhang');
  r.onsuccess = () => { const q = r.result.transaction('transactions').objectStore('transactions').count(); q.onsuccess = () => res(q.result); };
}));

// BUG-M3-01：保存后面板有 180ms 关闭动画，期间分类/完成/回车仍然有效，且金额未清空 → 第二次触发再存一笔。
// 以下用例在缺陷修复前预期失败（test.fail），修复后会变成“意外通过”提醒移除 test.fail。
const tapTwice = (page: import('@playwright/test').Page, sel: string, text: string, gap: number) =>
  page.evaluate(([s, t, g]) => {
    const el = [...document.querySelectorAll<HTMLElement>(s as string)].find((e) => e.textContent!.includes(t as string))!;
    el.click(); setTimeout(() => el.isConnected && el.click(), g as number);
  }, [sel, text, gap] as const);

for (const gap of [60, 120]) {
  test(`TC-03-3a 金额合法时 ${gap}ms 内连点两次分类只应保存 1 笔`, async ({ page }, info) => {
    test.fail(true, 'BUG-M3-01');
    await open(page, false);
    await page.getByTestId('fab').click();
    await keys(page, '35');
    await tapTwice(page, '.cat', '餐饮', gap);
    await page.waitForTimeout(600);
    if (gap === 60) await shot(page, 'bug01-double-tap', info.project.name);
    expect(await countRows(page), '连点分类后本地库记录数').toBe(1);
  });
}

test('TC-03-3b 60ms 内连点两次“完成”只应保存 1 笔', async ({ page }) => {
  test.fail(true, 'BUG-M3-01');
  await open(page, false);
  await page.getByTestId('fab').click();
  await keys(page, '35');
  await tapTwice(page, '[data-key="done"]', '完成', 60);
  await page.waitForTimeout(600);
  expect(await countRows(page), '连点完成后本地库记录数').toBe(1);
});

test('TC-03-3d Mac 物理键盘连按两次回车只应保存 1 笔', async ({ page }) => {
  test.fail(true, 'BUG-M3-01');
  await open(page, false);
  await page.getByTestId('fab').click();
  await page.keyboard.type('35');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(60);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  expect(await countRows(page), '连按回车后本地库记录数').toBe(1);
});

test('TC-03-3c Mac 物理键盘：输入 12.5 + 回车保存 1 笔', async ({ page, browserName }) => {
  test.skip(browserName !== 'webkit');
  await open(page, false);
  await page.getByTestId('fab').click();
  await page.keyboard.type('12.5');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('sheet')).toBeHidden();
  await page.waitForTimeout(300);
  expect(await countRows(page)).toBe(1);
  await expect(page.getByTestId('tx-row').first()).toContainText('−12.50');
});

test('TC-UI 长备注（200 字）不撑破布局', async ({ page }, info) => {
  await open(page, false);
  await page.getByTestId('fab').click();
  await keys(page, '1234567');
  await page.getByLabel('备注').fill('合成长备注'.repeat(50));
  await page.locator('[data-key="done"]').click();
  await expect(page.getByTestId('tx-row')).toHaveCount(1);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBe(0);
  await expect(page.getByTestId('sum-expense')).toHaveText('¥1,234,567.00');
  await shot(page, 'long-note-big-amount', info.project.name);
});

test('TC-UI 超长算式显示不溢出', async ({ page }, info) => {
  await open(page, false);
  await page.getByTestId('fab').click();
  await keys(page, '1234567.89+1234567.89+1234567.8');
  const box = await page.getByTestId('amount').boundingBox();
  const vw = page.viewportSize()!.width;
  await shot(page, 'long-expr', info.project.name);
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(vw);
  await expect(page.getByTestId('amount')).toContainText('3,703,703.58');
});
