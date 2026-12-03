import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';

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
test.afterEach(() => expect(errors, '页面无报错（含 CSP 违规）').toEqual([]));

const keys = async (page: Page, s: string) => {
  for (const ch of s) await page.locator(`[data-key="${ch}"]`).click();
};

test('US-01 manifest 与 iOS 主屏配置', async ({ page, request }) => {
  const m = await (await request.get('/manifest.webmanifest')).json();
  expect(m).toMatchObject({ name: '记账', display: 'standalone', start_url: '/', theme_color: '#F6F1E4' });
  expect(m.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/apple-touch-icon.png');
  await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute('content', 'yes');
  expect(await page.locator('link[rel="apple-touch-startup-image"]').count()).toBeGreaterThan(5);
  expect((await request.get('/apple-touch-icon.png')).ok()).toBe(true);
  expect((await request.get('/fonts/jz-serif.woff2')).ok()).toBe(true);
});

test('空状态', async ({ page }) => {
  await expect(page.getByTestId('empty')).toContainText('这个月还没有记录');
  await expect(page.getByTestId('sum-expense')).toHaveText('¥0.00');
});

test('US-03 三步记一笔支出：点“记”→ 35 → 点餐饮即保存', async ({ page }) => {
  await page.getByTestId('fab').click(); // 点击 1
  await expect(page.getByRole('button', { name: '支出' })).toHaveAttribute('aria-pressed', 'true');
  await keys(page, '35');
  await expect(page.getByTestId('amount')).toContainText('35');
  await page.locator('.cat', { hasText: '餐饮' }).click(); // 点击 2：保存并关闭
  await expect(page.getByTestId('sheet')).toBeHidden();
  const row = page.getByTestId('tx-row').first();
  await expect(row).toContainText('餐饮');
  await expect(row).toContainText('−35.00');
  await expect(page.getByTestId('sum-expense')).toHaveText('¥35.00');
  await expect(page.getByTestId('toast')).toContainText('已记 餐饮 ¥35.00');
});

test('US-03 非法金额时“完成”不可用', async ({ page }) => {
  await page.getByTestId('fab').click();
  await expect(page.locator('[data-key="done"]')).toBeDisabled();
  await keys(page, '5-5');
  await expect(page.getByTestId('expr')).toHaveText('金额要大于 0');
  await expect(page.locator('[data-key="done"]')).toBeDisabled();
});

test('US-04 记一笔收入：报销 100', async ({ page }) => {
  await page.getByTestId('fab').click();
  await page.getByRole('button', { name: '收入' }).click();
  await keys(page, '100');
  await page.locator('.cat', { hasText: '报销' }).click();
  const row = page.getByTestId('tx-row').first();
  await expect(row).toContainText('+100.00');
  await expect(row.locator('.a')).toHaveClass(/in/);
  await expect(page.getByTestId('sum-income')).toHaveText('¥100.00');
  await expect(page.getByTestId('sum-balance')).toHaveText('¥100.00');
});

test('FR-1.2 算式 28+8.5 → 36.50，完成用排第一的分类', async ({ page }) => {
  await page.getByTestId('fab').click();
  await keys(page, '28+8.5');
  await expect(page.getByTestId('amount')).toContainText('36.50');
  await expect(page.getByTestId('expr')).toHaveText('28 + 8.5');
  await page.locator('[data-key="done"]').click();
  await expect(page.getByTestId('tx-row').first()).toContainText('−36.50');
});

test('FR-1.6 再记：面板不关，金额清空', async ({ page }) => {
  await page.getByTestId('fab').click();
  await keys(page, '4');
  await page.locator('[data-key="again"]').click();
  await expect(page.getByTestId('sheet')).toBeVisible();
  await expect(page.getByTestId('amount')).toContainText('0');
  await keys(page, '6');
  await page.locator('[data-key="done"]').click();
  await expect(page.getByTestId('tx-row')).toHaveCount(2);
});

test('US-05 常用分类置顶：记两笔交通后，交通排第一', async ({ page }) => {
  for (let i = 0; i < 2; i++) {
    await page.getByTestId('fab').click();
    await keys(page, '4');
    await page.locator('.cat', { hasText: '交通' }).click();
    await expect(page.getByTestId('sheet')).toBeHidden();
  }
  await page.getByTestId('fab').click();
  await expect(page.locator('.cat').first()).toContainText('交通');
});

test('US-06 / US-07 按日分组与本月合计（导入 JSON 夹具）', async ({ page }) => {
  await page.getByRole('button', { name: '我的' }).click();
  await page.getByTestId('import-json').setInputFiles(path.join(import.meta.dirname, '../fixtures/us06-us07.json'));
  await expect(page.getByTestId('toast')).toContainText('新增 5 条');
  await page.getByRole('button', { name: '明细' }).click();
  const groups = page.getByTestId('day-group');
  await expect(groups.nth(0).locator('.day-h')).toHaveText(/11月30日周一\s*今天支出 ¥35\.00/);
  await expect(groups.nth(1).locator('.day-h')).toHaveText(/11月29日周日\s*昨天支出 ¥35\.00/);
  await expect(groups.nth(1).getByTestId('tx-row').nth(0)).toContainText('晚饭'); // 组内时间倒序
  await expect(page.getByTestId('sum-expense')).toHaveText('¥1,234.50');
  await expect(page.getByTestId('sum-income')).toHaveText('¥100.00');
  await expect(page.getByTestId('sum-balance')).toHaveText('\u2212¥1,134.50');
});

test('删除与撤销', async ({ page }) => {
  // 等「记」按钮真的可点（可见、未禁用、中心点没被别的元素盖住）再点，用 Playwright 自带的轮询等待，不用固定 sleep
  const fab = page.getByTestId('fab');
  await expect(fab).toBeVisible();
  await expect(fab).toBeEnabled();
  await expect
    .poll(() =>
      fab.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      }),
    )
    .toBe(true);
  await fab.click();
  await keys(page, '9');
  await page.locator('.cat', { hasText: '购物' }).click();
  await page.getByTestId('tx-row').first().click();
  await page.getByRole('button', { name: '删除这笔' }).click();
  await expect(page.getByTestId('tx-row')).toHaveCount(0);
  await page.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
  await expect(page.getByTestId('tx-row')).toHaveCount(1);
});

test('数据重新打开后仍在（IndexedDB 持久）', async ({ page }) => {
  await page.getByTestId('fab').click();
  await keys(page, '12');
  await page.locator('.cat', { hasText: '餐饮' }).click();
  await page.reload();
  await expect(page.getByTestId('tx-row').first()).toContainText('−12.00');
});
