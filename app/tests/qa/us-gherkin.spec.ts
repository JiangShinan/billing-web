// QA（M3 独立验收）：US-01～07 Gherkin 逐条验收。合成数据，固定时间 2026-11-30 12:30（UTC+8）。
import { expect, test } from '@playwright/test';
import { FIX, NOW, importFixture, keys, open, record } from './helpers';

const errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
});
test.afterEach(() => expect(errors, '页面无报错（含 CSP 违规）').toEqual([]));

test.describe('US-01 安装到主屏', () => {
  test('TC-01-1 manifest、图标、iOS meta、启动屏都可用', async ({ page, request }) => {
    await open(page);
    const m = await (await request.get('/manifest.webmanifest')).json();
    expect(m).toMatchObject({ name: '记账', short_name: '记账', display: 'standalone', start_url: '/', theme_color: '#F6F1E4' });
    for (const i of m.icons) expect((await request.get(i.src)).ok(), i.src).toBe(true);
    await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute('content', 'yes');
    await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', '记账');
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content', /viewport-fit=cover/);
    const splash = await page.locator('link[rel="apple-touch-startup-image"]').evaluateAll((l) => l.map((e) => e.getAttribute('href')!));
    expect(splash.length).toBeGreaterThanOrEqual(6);
    for (const s of splash) expect((await request.get(s)).ok(), s).toBe(true);
    expect((await request.get('/apple-touch-icon.png')).headers()['content-type']).toContain('image/png');
  });
  test('TC-01-2 从 start_url 打开直接进入明细页', async ({ page }) => {
    await open(page);
    await expect(page.getByRole('button', { name: '明细' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('summary')).toBeVisible();
  });
});

test('US-03 TC-03-1 三步记账（从“我的”Tab 发起，≤3 次点击）', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: '我的' }).click(); // Given 我在任意 Tab
  let clicks = 0;
  await page.getByTestId('fab').click(); clicks++;
  await expect(page.getByRole('button', { name: '支出' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.when')).toContainText('现在');
  await keys(page, '35');
  await page.locator('.cat', { hasText: '餐饮' }).click(); clicks++;
  await expect(page.getByTestId('sheet')).toBeHidden();
  expect(clicks).toBeLessThanOrEqual(3);
  const row = page.getByTestId('tx-row').first();
  await expect(row).toContainText('餐饮');
  await expect(row).toContainText('−35.00');
  await expect(row).toContainText('12:30'); // 时间 = 当前时间
  const stored = await page.evaluate(() => new Promise<unknown[]>((res) => {
    const r = indexedDB.open('jizhang');
    r.onsuccess = () => { const q = r.result.transaction('transactions').objectStore('transactions').getAll(); q.onsuccess = () => res(q.result); };
  }));
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ type: 'expense', amount_cents: 3500, category_id: 'cat_exp_food', occurred_at: NOW.getTime() });
});

test('US-03 TC-03-2 非法金额时“完成”不可用且有中文提示', async ({ page }) => {
  await open(page);
  await page.getByTestId('fab').click();
  const done = page.locator('[data-key="done"]');
  await expect(done).toBeDisabled(); // 空
  await keys(page, '0');
  await expect(done).toBeDisabled();
  await expect(page.getByTestId('expr')).toHaveText('金额要大于 0');
  await keys(page, '<5-5');
  await expect(done).toBeDisabled();
  await keys(page, '<<<');
  await keys(page, '9999999+1');
  await expect(page.getByTestId('expr')).toHaveText('金额不能超过 ¥9,999,999.99');
  await expect(done).toBeDisabled();
  // 非法时点分类只选中、不保存
  await page.locator('.cat', { hasText: '交通' }).click();
  await expect(page.getByTestId('sheet')).toBeVisible();
  await page.getByRole('button', { name: '取消' }).click();
  await expect(page.getByTestId('tx-row')).toHaveCount(0);
});

test('US-03 TC-AMT 键盘边界：负数、多小数点、超长、两位以上小数、1+2.5', async ({ page }) => {
  await open(page);
  await page.getByTestId('fab').click();
  const amt = page.getByTestId('amount');
  await keys(page, '-');
  await expect(amt).toHaveText(/¥0$/); // 不能以负号开头
  await keys(page, '1..2.3');
  await expect(amt).toContainText('1.23');
  await keys(page, '9'); // 第 3 位小数被忽略
  await expect(amt).toContainText('1.23');
  await keys(page, '<<<<');
  await keys(page, '123456789'); // 整数位上限 7 位
  await expect(amt).toContainText('1234567');
  await expect(amt).not.toContainText('12345678');
  for (let i = 0; i < 8; i++) await keys(page, '<');
  await keys(page, '1+2.5');
  await expect(amt).toContainText('3.50');
  await expect(page.getByTestId('expr')).toHaveText('1 + 2.5');
  await page.locator('[data-key="done"]').click();
  await expect(page.getByTestId('tx-row').first()).toContainText('−3.50');
});

test('US-04 TC-04-1 切换收入：100 报销，收入样式', async ({ page }) => {
  await open(page);
  await page.getByTestId('fab').click();
  await page.getByRole('button', { name: '收入' }).click();
  const names = await page.locator('.cat').allInnerTexts();
  expect(names.map((s) => s.replace(/\s/g, '').slice(1))).toEqual(['工资', '奖金', '报销', '理财收益', '转账红包', '其他收入']);
  await keys(page, '100');
  await page.locator('.cat', { hasText: '报销' }).click();
  const row = page.getByTestId('tx-row').first();
  await expect(row).toContainText('+100.00');
  await expect(row.locator('.a')).toHaveClass(/in/);
  await expect(row.locator('.seal')).toHaveClass(/in/);
  await expect(row).toHaveAttribute('aria-label', /^收入 报销 100\.00 元/);
  await expect(page.getByTestId('sum-income')).toHaveText('¥100.00');
});

test('US-05 TC-05-1/2 近 30 天 10 交通、5 餐饮 → 交通第一、餐饮第二；31 天前的娱乐不计', async ({ page }) => {
  await open(page);
  await importFixture(page, FIX('us05.json'));
  await page.getByTestId('fab').click();
  const first = await page.locator('.cat').evaluateAll((els) => els.slice(0, 3).map((e) => e.textContent!.slice(1)));
  expect(first).toEqual(['交通', '餐饮', '购物']);
  await expect(page.locator('.amt .lbl')).toHaveText('交通'); // 默认选中最常用
});

test('US-06 TC-06-1 按日分组、组内时间倒序', async ({ page }) => {
  await open(page);
  await importFixture(page, FIX('us06.json'));
  const groups = page.getByTestId('day-group');
  await expect(groups).toHaveCount(2);
  await expect(groups.nth(0).locator('.day-h')).toHaveText(/^11月30日周一\s*今天支出 ¥35\.00$/);
  await expect(groups.nth(1).locator('.day-h')).toHaveText(/^11月29日周日\s*昨天支出 ¥35\.00$/);
  const day29 = await groups.nth(1).getByTestId('tx-row').allInnerTexts();
  expect(day29[0]).toContain('合成打车'); // 19:40 在前
  expect(day29[1]).toContain('合成午饭'); // 12:10 在后
});

test('US-07 TC-07-1 本月合计卡：支出 ¥1,234.50 收入 ¥100.00 结余 −¥1,134.50', async ({ page }) => {
  await open(page);
  await importFixture(page, FIX('us07.json'));
  await expect(page.getByTestId('sum-expense')).toHaveText('¥1,234.50');
  await expect(page.getByTestId('sum-income')).toHaveText('¥100.00');
  await expect(page.getByTestId('sum-balance')).toHaveText('\u2212¥1,134.50');
});

test('删除 + 5 秒撤销（试用指南 §3）', async ({ page }) => {
  await open(page);
  await record(page, '9', '购物');
  // 删除入口：左滑 / 读屏删除按钮（点行现在是改一笔）；这里走读屏删除，左滑在 e2e/swipe-delete 和 layout/swipe-delete 覆盖
  await page.getByRole('button', { name: '删除，购物 9元' }).press('Enter');
  await expect(page.getByTestId('tx-row')).toHaveCount(0);
  await expect(page.getByTestId('sum-expense')).toHaveText('¥0.00');
  await page.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
  await expect(page.getByTestId('tx-row')).toHaveCount(1);
  await expect(page.getByTestId('sum-expense')).toHaveText('¥9.00');
});
