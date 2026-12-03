// 分类管理（design-system §11，US-16～18；feat/category-edit）。合成数据，WebKit iPhone 14。
import { expect, test, type Page } from '@playwright/test';

const NOW = new Date('2026-11-30T12:30:00+08:00');
const errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
});
test.afterEach(() => expect(errors, '页面无报错').toEqual([]));

async function openCategories(page: Page) {
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '我的' }).click();
  await page.getByRole('button', { name: '分类管理' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '分类' })).toBeVisible();
}
const openSheet = async (page: Page) => {
  await expect(page.getByTestId('fab')).toBeEnabled();
  await page.getByTestId('fab').click();
  await expect(page.getByTestId('sheet')).toBeVisible();
};

test('新增支出分类 → 出现在列表末尾和记一笔面板里；返回「我的」', async ({ page }) => {
  await openCategories(page);
  await page.getByRole('button', { name: '新增分类' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByRole('heading', { name: '新增支出分类' })).toBeVisible();
  await dlg.getByRole('textbox').fill('合成咖啡馆超长名字');
  await expect(dlg.getByRole('textbox')).toHaveValue('合成咖啡馆超');
  await dlg.getByRole('button', { name: '保存' }).click();
  await expect(page.getByTestId('toast')).toContainText('已新增 合成咖啡馆超');
  await expect(page.locator('.c-item').nth(-2)).toContainText('合成咖啡馆超');
  await page.locator('.back').click();
  await expect(page.getByRole('heading', { level: 1, name: '我的' })).toBeVisible();
  await openSheet(page);
  await page
    .getByRole('button', { name: '更多' })
    .click()
    .catch(() => {});
  await expect(page.locator('.cat', { hasText: '合成咖啡馆超' })).toHaveCount(1);
});

test('隐藏「娱乐」→ 记一笔里看不到，「已隐藏（1）」里能找回', async ({ page }) => {
  await openCategories(page);
  await page.getByRole('button', { name: /^娱乐/ }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByRole('switch', { name: '在记一笔里显示' }).click();
  await expect(dlg.getByRole('switch', { name: '在记一笔里显示' })).toHaveAttribute('aria-checked', 'false');
  await dlg.getByRole('button', { name: '保存' }).click();
  await expect(page.getByTestId('toast')).toContainText('已保存');
  await page.getByRole('button', { name: /已隐藏（1）/ }).click();
  await expect(page.getByRole('button', { name: /^娱乐，已隐藏/ })).toBeVisible();
  await openSheet(page);
  await page
    .getByRole('button', { name: '更多' })
    .click()
    .catch(() => {});
  await expect(page.locator('.cat', { hasText: '娱乐' })).toHaveCount(0);
});

test('删除有账目的分类 → 确认单；撤销后恢复', async ({ page }) => {
  await openSheet(page);
  for (const k of '12') await page.locator(`[data-key="${k}"]`).click();
  await page.locator('.cat', { hasText: '购物' }).click();
  await expect(page.getByTestId('sheet')).toBeHidden();
  await openCategories(page);
  await page.getByRole('button', { name: /^购物/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: '删除分类「购物」' }).click();
  const cf = page.getByRole('alertdialog');
  await expect(cf).toContainText('1 笔账会保留，显示为「购物（已删除）」。');
  await cf.getByRole('button', { name: '删除分类「购物」' }).click();
  await expect(page.getByTestId('toast')).toContainText('已删除 购物');
  await expect(page.getByRole('button', { name: /^购物/ })).toHaveCount(0);
  await page.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
  await expect(page.getByTestId('toast')).toContainText('已恢复 购物');
  await expect(page.getByRole('button', { name: /^购物/ })).toBeVisible();
});

test('系统分类「其他收入」：可改名，没有删除和隐藏', async ({ page }) => {
  await openCategories(page);
  await page.getByRole('button', { name: '收入', exact: true }).click();
  await page.getByRole('button', { name: /^其他收入/ }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByText('收入分类', { exact: true })).toBeVisible();
  await expect(dlg.getByText('系统分类，用来兜底，不能删除或隐藏')).toBeVisible();
  await expect(dlg.getByRole('switch')).toHaveCount(0);
  await expect(dlg.getByRole('button', { name: /删除/ })).toHaveCount(0);
  await dlg.getByRole('textbox').fill('杂项收入');
  await dlg.getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('button', { name: /^杂项收入，系统分类/ })).toBeVisible();
});
