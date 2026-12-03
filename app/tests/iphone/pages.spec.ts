// 每个页面的截图基线（toHaveScreenshot），带 safe-area 注入。基线在 Linux WebKit 上生成，放在 tests/iphone/__screenshots__/。
// 界面有意改动后：pnpm e2e:iphone --update-snapshots，并在提交说明里写清楚哪些基线变了、为什么。
import type { Page } from '@playwright/test';
import { failWrites } from '../qa/idb-fault';
import { expect, keys, seed, tab, test } from './fixtures';

// 会随构建变化的内容遮住：版本号、构建时间
const mask = (page: Page) => [
  page.getByTestId('app-version'),
  page.locator('.kv', { hasText: '构建时间' }).locator('span').nth(1),
];
const snap = (page: Page, name: string) =>
  expect(page).toHaveScreenshot(`${name}.png`, { mask: mask(page), caret: 'hide' });

test('明细（空）', async ({ app }) => {
  await snap(app, 'ledger-empty');
});

test('明细（有数据）', async ({ app }) => {
  await seed(app);
  await snap(app, 'ledger');
});

test('记一笔面板（已输入金额）', async ({ app }) => {
  await app.getByTestId('fab').click();
  await keys(app, '32.5');
  await expect(app.getByTestId('amount')).toContainText('32.5');
  await snap(app, 'record-sheet');
});

test('记一笔面板（保存失败：错误条，面板不关）', async ({ app }) => {
  await app.getByTestId('fab').click();
  await keys(app, '35');
  await failWrites(app, true);
  await app.locator('.cat').first().click();
  await expect(app.getByTestId('sheet-error')).toBeVisible();
  await snap(app, 'record-sheet-error');
});

test('行操作面板', async ({ app }) => {
  await seed(app);
  await app.getByTestId('tx-row').first().click();
  await expect(app.getByRole('dialog', { name: '这笔记录' })).toBeVisible();
  await snap(app, 'row-actions');
});

test('统计（即将上线）', async ({ app }) => {
  await tab(app, '统计');
  await expect(app.getByText('分类占比')).toBeVisible();
  await snap(app, 'stats');
});

test('预算（即将上线）', async ({ app }) => {
  await tab(app, '预算');
  await expect(app.getByText('总预算')).toBeVisible();
  await snap(app, 'budget');
});

test('我的（顶部）', async ({ app }) => {
  await seed(app);
  await tab(app, '我的');
  await expect(app.getByTestId('export-all')).toBeVisible(); // 新流程：「全部导出」入口出现 = 页面就绪（原来等 export-status「已准备好」）
  await snap(app, 'me');
});

test('我的（滚到底：版本号）', async ({ app }) => {
  await tab(app, '我的');
  // 不要用 scrollIntoViewIfNeeded：版本行虽已在视口矩形内（被悬浮 Dock 盖住）也不会滚，截到的仍是页面顶部。
  const scroller = app.locator('main.scroll');
  await scroller.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect
    .poll(async () => scroller.evaluate((el) => el.scrollTop + el.clientHeight >= el.scrollHeight - 1))
    .toBe(true);
  await snap(app, 'me-bottom');
});
