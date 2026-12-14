// 每个页面的截图基线（toHaveScreenshot），带 safe-area 注入。基线在 Linux WebKit 上生成，放在 tests/iphone/__screenshots__/。
// 界面有意改动后：pnpm e2e:iphone --update-snapshots，并在提交说明里写清楚哪些基线变了、为什么。
import type { Page } from '@playwright/test';
import { failWrites } from '../qa/idb-fault';
import { expect, keys, seed, tab, test } from './fixtures';

// 会随构建 / 端口变化的内容遮住：版本号、构建时间、当前网址（含端口号，换端口跑套件时不能进基线）
const mask = (page: Page) => [
  page.getByTestId('app-version'),
  page.locator('.kv', { hasText: '构建时间' }).locator('span').nth(1),
  page.locator('.kv', { hasText: '当前网址' }).locator('span').nth(1),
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

test('点行打开改一笔面板', async ({ app }) => {
  await seed(app);
  // 偶发失败（对比图：整页比基线多往上滚了约 100px）：reload 后各行还在 .rise 入场动画里（translateY + 渐显），
  // 这时点击，Playwright 要等元素稳定 / 滚到可点位置，滚动区被带着往上滚。先等动画清空、滚动位置回到 0 再点。
  // .rise 是 animation-fill-mode: both，播完的动画仍留在 getAnimations() 里（playState = finished），所以数「还没播完的」
  await expect
    .poll(() =>
      app.evaluate(
        () =>
          document
            .getAnimations()
            .filter((a) => a.playState !== 'finished' && a.effect?.getComputedTiming().iterations !== Infinity).length,
      ),
    )
    .toBe(0);
  await expect
    .poll(() =>
      app.evaluate(
        () =>
          (
            [...document.querySelectorAll<HTMLElement>('main.scroll')].find(
              (m) => m.getClientRects().length > 0 && getComputedStyle(m).visibility !== 'hidden',
            ) ?? null
          )?.scrollTop ?? 0,
      ),
    )
    .toBe(0);
  await app.getByTestId('tx-row').first().click();
  await expect(app.getByRole('dialog', { name: '修改记录' })).toBeVisible();
  await expect(app.getByTestId('row-actions')).toHaveCount(0);
  // 截图前再确认一次：底下的列表没被滚走，基线才可比
  expect(
    await app.evaluate(
      () =>
        (
          [...document.querySelectorAll<HTMLElement>('main.scroll')].find(
            (m) => m.getClientRects().length > 0 && getComputedStyle(m).visibility !== 'hidden',
          ) ?? null
        )?.scrollTop ?? 0,
    ),
    '截图前 main 的 scrollTop',
  ).toBe(0);
  await snap(app, 'edit-panel');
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
  const scroller = app.locator('main.scroll:visible');
  await scroller.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect
    .poll(async () => scroller.evaluate((el) => el.scrollTop + el.clientHeight >= el.scrollHeight - 1))
    .toBe(true);
  await snap(app, 'me-bottom');
});
