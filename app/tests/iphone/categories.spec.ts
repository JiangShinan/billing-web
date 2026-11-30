// 分类：系统分类不能删 / 不能隐藏（设计 db713c7 v1.2.7，ADR-0018），所有分类创建后不能改 type（设计 6920a7e v1.2.8 §11.3，ADR-0018 (c)）。
// 分类管理界面（US-16～18，入口：我的 →「分类管理」）还没做，界面用例全部标预期失败，负责人：前端。做好后去掉 test.fail。
import type { Page } from '@playwright/test';
import { backupFile, expect, tab, test, tx } from './fixtures';

const T = { timeout: 2000 };
async function openCategories(page: Page, seg: '支出' | '收入' = '支出') {
  await tab(page, '我的');
  await page.getByRole('button', { name: '分类管理' }).click(T);
  await expect(page.getByRole('heading', { level: 1, name: '分类' })).toBeVisible(T);
  await page.getByRole('button', { name: seg, exact: true }).click(T);
}
async function editPanel(page: Page, seg: '支出' | '收入', name: string) {
  await openCategories(page, seg);
  await page
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .first()
    .click(T);
  const panel = page.getByRole('dialog');
  await expect(panel).toBeVisible(T);
  return panel;
}
const NOT_YET = '分类管理界面未实现（前端，US-16～18）';

for (const [seg, name] of [
  ['支出', '待分类'],
  ['收入', '其他收入'],
] as const) {
  test(`系统分类「${name}」的编辑面板：没有「删除分类」，没有「在记一笔里显示」开关（db713c7）`, async ({ app }) => {
    test.fail(true, NOT_YET);
    const panel = await editPanel(app, seg, name);
    await expect(panel.getByRole('button', { name: /删除/ })).toHaveCount(0);
    await expect(panel.getByRole('switch', { name: /显示/ })).toHaveCount(0);
    await expect(panel.getByRole('checkbox', { name: /显示/ })).toHaveCount(0);
  });
}

for (const [seg, name, label] of [
  ['支出', '餐饮', '支出分类'],
  ['收入', '报销', '收入分类'],
] as const) {
  test(`编辑「${name}」：没有类型切换，顶栏只读显示「${label}」（6920a7e §11.3）`, async ({ app }) => {
    test.fail(true, NOT_YET);
    const panel = await editPanel(app, seg, name);
    await expect(panel.getByText(label, { exact: true })).toBeVisible(T);
    for (const role of ['button', 'radio', 'tab', 'switch', 'option'] as const)
      await expect(panel.getByRole(role, { name: /^(支出|收入)(分类)?$/ })).toHaveCount(0);
  });
}

test('新增分类的类型跟入口：在「收入」页签点新增 → 「新增收入分类」，没有类型切换，存到收入下', async ({ app }) => {
  test.fail(true, NOT_YET);
  await openCategories(app, '收入');
  await app.getByRole('button', { name: /新增分类/ }).click(T);
  const panel = app.getByRole('dialog');
  await expect(panel).toContainText('新增收入分类', T);
  await expect(panel.getByRole('radio', { name: /^(支出|收入)$/ })).toHaveCount(0);
  await panel.getByRole('textbox').fill('合成奖金');
  await panel.getByRole('button', { name: '保存' }).click();
  await expect(app.getByRole('button', { name: /^合成奖金/ })).toBeVisible(T);
  await app.getByRole('button', { name: '支出', exact: true }).click();
  await expect(app.getByRole('button', { name: /^合成奖金/ })).toHaveCount(0);
});

test('备份恢复把普通分类「餐饮」改成收入 → 拒绝，记一笔（支出）里仍有餐饮（13a，前端恢复路径）', async ({ app }) => {
  // 前端未接入 checkCategoryChange（1663de4），当前会照写；负责人：前端
  test.fail(true, '恢复路径未拒绝 type 变更（前端，13a）');
  const t = Date.parse('2026-11-30T12:00:00+08:00');
  const file = backupFile([tx(90, 'expense', 100, 'cat_exp_food', '2026-11-30T11:00:00', '合成')]);
  const body = JSON.parse(file.buffer.toString());
  body.categories = [
    {
      id: 'cat_exp_food',
      type: 'income',
      name: '餐饮',
      icon: '餐',
      color: null,
      sort_order: 1,
      hidden: 0,
      is_system: 0,
      created_at: 0,
      updated_at: t,
      deleted_at: null,
      device_id: 'QA-EVIL',
    },
  ];
  await tab(app, '我的');
  await app.getByTestId('import-json').setInputFiles({ ...file, buffer: Buffer.from(JSON.stringify(body)) });
  await expect(app.getByTestId('toast')).toContainText('跳过 1 条');
  await tab(app, '明细');
  await app.getByTestId('fab').click();
  await expect(app.locator('.cat', { hasText: '餐饮' })).toHaveCount(1, T);
});
