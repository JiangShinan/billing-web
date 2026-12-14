// 核心流程冒烟：记一笔、删除 + 撤销、刷新后还在（IndexedDB 持久化）。
import { expect, record, seed, tab, test } from './fixtures';

test('记一笔 → 明细第一行、合计更新、刷新后还在', async ({ app }) => {
  await record(app, '32', '餐饮');
  await expect(app.getByTestId('tx-row').first()).toContainText('−32.00');
  await expect(app.getByTestId('sum-expense')).toContainText('32.00');
  await app.reload();
  await expect(app.getByTestId('tx-row')).toHaveCount(1);
  await tab(app, '我的');
  await expect(app.getByTestId('me-count')).toHaveText('1');
});

test('删除一笔 → 提示「已删除 · 撤销」→ 撤销后回来', async ({ app }) => {
  await seed(app);
  const n = await app.getByTestId('tx-row').count();
  // 删除入口：读屏删除按钮（紧跟行）；左滑删除在 e2e/swipe-delete.spec 和 layout/swipe-delete.spec 里覆盖
  await app
    .getByRole('button', { name: /^删除，/ })
    .first()
    .press('Enter');
  await expect(app.getByTestId('tx-row')).toHaveCount(n - 1);
  await app.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
  await expect(app.getByTestId('tx-row')).toHaveCount(n);
});
