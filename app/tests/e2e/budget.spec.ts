// 预算页 v1：总预算 + 日均可花（design-system §8.1 / §8.2 / §8.6 / §8.7）。月份走 ViewMonthProvider（明细 / 统计 / 预算共用）。
import { expect, test, type Page } from '@playwright/test';

const NOW = new Date('2026-11-18T12:00:00+08:00'); // 11 月第 18 天，还剩 13 天（含今天）
const at = (s: string) => Date.parse(s + '+08:00');

type Row = Record<string, unknown>;
const tx = (id: string, cents: number, when: string, extra: Row = {}): Row => {
  const t = at(when);
  return {
    id: `01BUDGETE2E${id.padStart(15, '0')}`,
    type: 'expense',
    amount_cents: cents,
    category_id: 'cat_exp_food',
    occurred_at: t,
    note: '',
    channel: null,
    exclude_from_stats: 0,
    source: 'manual',
    external_id: null,
    counterparty: null,
    raw_channel: null,
    refund_of: null,
    import_batch_id: null,
    raw: null,
    created_at: t,
    updated_at: t,
    deleted_at: null,
    device_id: 'E2E',
    ...extra,
  };
};
const budget = (id: string, cents: number, from: string): Row => ({
  id: `01BUDGETREC${id.padStart(15, '0')}`,
  category_id: null,
  amount_cents: cents,
  effective_from: from,
  created_at: 1,
  updated_at: 1,
  deleted_at: null,
  device_id: 'E2E',
});

/** 直接写 IndexedDB（Dexie liveQuery 收不到同页的原生写入，所以写完 reload） */
async function seed(page: Page, data: { transactions?: Row[]; budgets?: Row[] }) {
  await page.evaluate(async (data) => {
    let db: IDBDatabase;
    for (;;) {
      db = await new Promise<IDBDatabase>((res) => {
        const r = indexedDB.open('jizhang');
        r.onsuccess = () => res(r.result);
      });
      if (db.objectStoreNames.contains('budgets')) break;
      db.close();
      await new Promise((r) => setTimeout(r, 100));
    }
    const t = db.transaction(['transactions', 'budgets'], 'readwrite');
    for (const r of data.transactions ?? []) t.objectStore('transactions').put(r);
    for (const r of data.budgets ?? []) t.objectStore('budgets').put(r);
    await new Promise((res) => (t.oncomplete = res));
    db.close();
  }, data);
  await page.reload();
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
}

const nav = (page: Page, name: string) =>
  page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name, exact: true }).click();
const sheet = (page: Page) => page.getByTestId('budget-sheet');
async function typeAmount(page: Page, s: string) {
  for (const ch of s) await sheet(page).locator(`[data-key="${ch}"]`).click();
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
});

test('空状态 → 设置月预算 → 总预算块、日均可花、今天 18/30；撤销回到空状态', async ({ page }) => {
  await nav(page, '预算');
  await expect(page.getByTestId('empty')).toContainText('还没有设预算');
  await expect(page.getByTestId('budget-edit')).toHaveCount(0);
  await page.getByTestId('budget-set').click();
  await expect(sheet(page)).toBeVisible();
  await expect(page.getByTestId('budget-hint')).toHaveText('从 11 月起生效，之前月份保持原来的预算');
  await expect(page.getByTestId('budget-clear')).toHaveCount(0); // 还没设，不显示“不设预算”
  const save = sheet(page).locator('[data-key="budget-save"]');
  await expect(save).toBeDisabled();
  await typeAmount(page, '5000');
  await save.click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByTestId('toast')).toContainText('已设 月预算 ¥5,000.00');
  await expect(page.getByTestId('budget-remaining')).toHaveText('¥5,000.00');
  await expect(page.getByTestId('budget-total-amount')).toHaveText('共 ¥5,000');
  await expect(page.getByTestId('budget-daily')).toContainText('¥384.61'); // 5000 ÷ 13 向下取整到分
  await expect(page.getByTestId('budget-daily')).toContainText('还剩 13 天');
  await expect(page.getByTestId('budget-today')).toHaveText('今天 18/30');
  await expect(page.getByTestId('budget-bar')).toHaveAttribute('aria-valuetext', '已用 0%，剩余 5000 元');
  await expect(page.getByTestId('budget-edit')).toBeVisible();
  await page.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
  await expect(page.getByTestId('empty')).toContainText('还没有设预算');
});

test('已用不含“不计入统计”和收入；明细概览卡出现预算行', async ({ page }) => {
  await seed(page, {
    budgets: [budget('1', 500_000, '2026-11')],
    transactions: [
      tx('1', 328_640, '2026-11-10T09:00:00'),
      tx('2', 90_000, '2026-11-11T09:00:00', { exclude_from_stats: 1 }),
      tx('3', 800_000, '2026-11-12T09:00:00', { type: 'income', category_id: 'cat_inc_salary' }),
    ],
  });
  await expect(page.getByTestId('sum-budget')).toHaveText('预算剩余 ¥1,713.60 · 已用 65%');
  await nav(page, '预算');
  await expect(page.getByTestId('budget-remaining')).toHaveText('¥1,713.60');
  await expect(page.getByTestId('budget-used')).toContainText('¥3,286.40');
  await expect(page.getByTestId('budget-used')).toContainText('（65%）');
  await expect(page.getByTestId('budget-daily')).toContainText('¥131.81');
  await expect(page.locator('.pbar.ok')).toBeVisible();
});

test('≥ 80% 注意、≥ 100% 超支：文字 + 颜色两路都变；日均可花换成“本月还剩 N 天”', async ({ page }) => {
  await seed(page, {
    budgets: [budget('1', 500_000, '2026-11')],
    transactions: [tx('1', 420_000, '2026-11-10T09:00:00')],
  });
  await expect(page.getByTestId('sum-budget')).toHaveText('注意：预算剩余 ¥800.00 · 已用 84%');
  await nav(page, '预算');
  await expect(page.getByTestId('budget-note')).toHaveText('注意：本月预算已用 84%');
  await expect(page.locator('.pbar.warn')).toBeVisible();
  await seed(page, { transactions: [tx('2', 92_000, '2026-11-12T09:00:00')] });
  await expect(page.getByTestId('sum-budget')).toHaveText('已超支 ¥120.00');
  await nav(page, '预算');
  await expect(page.getByTestId('budget-remaining')).toHaveText('已超支¥120.00');
  await expect(page.getByTestId('budget-daily')).toHaveText(/本月还剩\s*13 天/);
  await expect(page.locator('.pbar.over')).toBeVisible();
  await expect(page.getByTestId('budget-bar')).toHaveAttribute('aria-valuetext', '已超支 120 元');
  const color = await page.getByTestId('budget-remaining').evaluate((e) => getComputedStyle(e).color);
  expect(color).toBe('rgb(179, 38, 30)');
});

test('编辑：预填当前额度、第一下数字整段替换；0 提示“预算要大于 0”；不设预算 + 撤销', async ({ page }) => {
  await seed(page, { budgets: [budget('1', 500_000, '2026-10')] }); // 10 月起设的，11 月沿用
  await nav(page, '预算');
  await expect(page.getByTestId('budget-remaining')).toHaveText('¥5,000.00');
  await page.getByTestId('budget-edit').click();
  await expect(page.getByTestId('budget-amount')).toHaveText(/¥\s*5000/);
  await typeAmount(page, '0');
  await expect(page.getByTestId('budget-hint')).toHaveText('预算要大于 0');
  await expect(sheet(page).locator('[data-key="budget-save"]')).toBeDisabled();
  await typeAmount(page, '.');
  await sheet(page).locator('[data-key="back"]').click();
  await sheet(page).locator('[data-key="back"]').click();
  await typeAmount(page, '6000');
  await sheet(page).locator('[data-key="budget-save"]').click();
  await expect(page.getByTestId('budget-remaining')).toHaveText('¥6,000.00');
  // 11 月起改成 6000，10 月保持 5000
  await page.getByRole('button', { name: '上个月' }).click();
  await expect(page.getByTestId('budget-total-amount')).toHaveText('共 ¥5,000');
  await page.getByRole('button', { name: '下个月' }).click();
  await page.getByTestId('budget-edit').click();
  await page.getByTestId('budget-clear').click();
  await expect(page.getByTestId('toast')).toContainText('已不设 11 月起的预算');
  await expect(page.getByTestId('empty')).toContainText('还没有设预算');
  await page.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
  await expect(page.getByTestId('budget-remaining')).toHaveText('¥6,000.00');
});

test('取消 / Esc 关闭面板，不写入', async ({ page }) => {
  await nav(page, '预算');
  await page.getByTestId('budget-set').click();
  await typeAmount(page, '300');
  await sheet(page).getByRole('button', { name: '取消' }).click();
  await expect(sheet(page)).toHaveCount(0);
  await page.getByTestId('budget-set').click();
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByTestId('empty')).toBeVisible();
});

test('历史月只读：当时的预算快照、结余 / 超支、没有编辑入口和时间刻度；没设过的月给空状态但不给按钮', async ({
  page,
}) => {
  await seed(page, {
    budgets: [budget('1', 300_000, '2026-10'), budget('2', 500_000, '2026-11')],
    transactions: [tx('1', 312_000, '2026-10-31T23:59:59'), tx('2', 1_000, '2026-11-01T00:00:00')],
  });
  await nav(page, '预算');
  await page.getByRole('button', { name: '上个月' }).click();
  await expect(page.getByTestId('budget-month')).toHaveText('十月');
  await expect(page.getByTestId('budget-readonly')).toHaveText('只读');
  await expect(page.getByTestId('budget-edit')).toHaveCount(0);
  await expect(page.getByTestId('budget-total')).toContainText('10 月预算');
  await expect(page.getByTestId('budget-remaining')).toHaveText('超支¥120.00');
  await expect(page.getByTestId('budget-used')).toContainText('¥3,120.00');
  await expect(page.getByTestId('budget-today')).toHaveCount(0);
  await expect(page.locator('.pbar .tick')).toHaveCount(0);
  await page.getByTestId('budget-total').click();
  await expect(sheet(page)).toHaveCount(0);
  await page.getByRole('button', { name: '上个月' }).click();
  await expect(page.getByTestId('empty')).toContainText('9 月未设预算');
  await expect(page.getByTestId('budget-set')).toHaveCount(0);
  // 回到本月：11 月 1 日 00:00 那笔算 11 月
  await page.getByRole('button', { name: '下个月' }).click();
  await page.getByRole('button', { name: '下个月' }).click();
  await expect(page.getByTestId('budget-used')).toContainText('¥10.00');
  await expect(page.getByRole('button', { name: '下个月' })).toBeDisabled();
});

test('ViewMonthProvider：明细、统计、预算共用查看月份，切 Tab 不回到本月', async ({ page }) => {
  await nav(page, '统计');
  await page.getByRole('button', { name: '上个月' }).click();
  await nav(page, '预算');
  await expect(page.getByTestId('budget-month')).toHaveText('十月');
  // month-switch 上线后明细页也能切月，跟着同一个查看月份走（rebase 前这里断言明细停在本月）
  await nav(page, '明细');
  await expect(page.getByRole('heading', { name: /十月/ })).toBeVisible();
  await page.getByRole('button', { name: '上个月' }).click();
  await nav(page, '预算');
  await expect(page.getByTestId('budget-month')).toHaveText('九月');
  await nav(page, '统计');
  await expect(page.getByTestId('month-title')).toHaveText('九月');
  await page.getByRole('button', { name: '下个月' }).click();
  await page.getByRole('button', { name: '下个月' }).click();
  await nav(page, '明细');
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
  await nav(page, '预算');
  await expect(page.getByTestId('budget-month')).toHaveText('十一月');
});
