// 读屏删除入口（设计 §3A.6 ②，v1.2.2）：每条流水行后面紧跟一个视觉隐藏、只对读屏可见的「删除」按钮，
// aria-label「删除，{分类} {金额}元」；焦点顺序紧跟该行；删完焦点到 toast 的「撤销」。
// 当前未实现，标预期失败，负责人：前端。
import { expect, seed, test } from './fixtures';

const NOT_YET = '读屏删除按钮未实现（前端，§3A.6 ②）';
const T = { timeout: 2000 };

test('每行一个读屏删除按钮，名字「删除，餐饮 32元」，视觉隐藏但不对读屏隐藏', async ({ app }) => {
  test.fail(true, NOT_YET);
  await seed(app);
  const rows = await app.getByTestId('tx-row').count();
  const del = app.getByRole('button', { name: /^删除，/ });
  await expect(del).toHaveCount(rows, T);
  await expect(del.first()).toHaveAccessibleName(/^删除，(餐饮|午餐) ?32(\.00)? ?元$/);
  const box = await del.first().boundingBox();
  expect(box === null || (box.width <= 1 && box.height <= 1), '应视觉隐藏（clip / 1px），不能 display:none').toBe(true);
});

test('焦点顺序：每行后面紧跟的可聚焦元素就是它的删除按钮', async ({ app }) => {
  test.fail(true, NOT_YET);
  await seed(app);
  const ok = await app.evaluate(() => {
    const f = [...document.querySelectorAll<HTMLElement>('button, a[href], input, [tabindex]:not([tabindex="-1"])')];
    const rows = [...document.querySelectorAll<HTMLElement>('[data-testid="tx-row"]')];
    return (
      rows.length > 0 && rows.every((r) => (f[f.indexOf(r) + 1]?.getAttribute('aria-label') ?? '').startsWith('删除，'))
    );
  });
  expect(ok).toBe(true);
});

test('用读屏删除按钮删一笔 → 少一行，焦点落到 toast「撤销」', async ({ app }) => {
  test.fail(true, NOT_YET);
  await seed(app);
  const n = await app.getByTestId('tx-row').count();
  const del = app.getByRole('button', { name: /^删除，/ }).first();
  await del.focus(T);
  await app.keyboard.press('Enter');
  await expect(app.getByTestId('tx-row')).toHaveCount(n - 1);
  await expect.poll(() => app.evaluate(() => document.activeElement?.textContent?.trim())).toBe('撤销');
});
