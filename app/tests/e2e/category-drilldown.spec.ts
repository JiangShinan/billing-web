// 统计页分类排行 → 下钻到该分类本月明细（US-25，design-system §9.1）。合成数据，WebKit iPhone 14。
import { expect, test, type Locator, type Page } from '@playwright/test';
import { waitDbReady } from '../helpers/idb-ready';

const NOW = new Date('2026-11-30T12:30:00+08:00');
const at = (s: string) => Date.parse(s + '+08:00');

async function seed(page: Page) {
  const rows = [
    ['cat_exp_food', 3000, '2026-11-10T12:00:00', '午饭', 0, 'expense'],
    ['cat_exp_food', 1250, '2026-11-10T19:00:00', '晚饭', 0, 'expense'],
    ['cat_exp_food', 800, '2026-11-25T08:00:00', '早餐', 0, 'expense'],
    ['cat_exp_food', 5000, '2026-11-26T08:00:00', 'AA 不计入', 1, 'expense'],
    ['cat_exp_food', 999, '2026-10-30T08:00:00', '上月饭', 0, 'expense'],
    ['cat_exp_transport', 400, '2026-11-12T09:00:00', '地铁', 0, 'expense'],
    ['cat_inc_salary', 800000, '2026-11-15T10:00:00', '工资', 0, 'income'],
  ] as const;
  await page.evaluate(
    async ([list, base]) => {
      const db = await new Promise<IDBDatabase>((res) => {
        const r = indexedDB.open('jizhang');
        r.onsuccess = () => res(r.result);
      });
      const tx = db.transaction('transactions', 'readwrite');
      list.forEach(([cat, cents, iso, note, ex, type], i) => {
        const t = Date.parse(iso + '+08:00');
        tx.objectStore('transactions').put({
          id: `01E2EDRILL${String(i).padStart(16, '0')}`,
          type,
          amount_cents: cents,
          category_id: cat,
          occurred_at: t,
          note,
          channel: null,
          exclude_from_stats: ex,
          source: 'manual',
          external_id: null,
          counterparty: null,
          raw_channel: null,
          refund_of: null,
          import_batch_id: null,
          raw: null,
          created_at: base,
          updated_at: base,
          deleted_at: null,
          device_id: 'E2E',
        });
      });
      await new Promise((res) => (tx.oncomplete = res));
      db.close();
    },
    [rows.map((r) => [...r]), at('2026-11-01T00:00:00')] as const,
  );
}
const nav = (page: Page, name: string) =>
  page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name }).click();

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
  await waitDbReady(page); // 标题先于建库出现，裸开库前要等库建好（见 helpers/idb-ready.ts）
  await seed(page);
  await page.reload(); // 直接写 IndexedDB 不会通知 Dexie 的查询缓存
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
  await nav(page, '统计');
  await expect(page.getByTestId('rank-row')).toHaveCount(2);
});

test('点排行里的「餐饮」→ 下钻页：标题、概要与排行同一行对得上，只列本月计入统计的支出，按日倒序', async ({ page }) => {
  const row = page.getByTestId('rank-row').first();
  await expect(row).toContainText('餐饮');
  await expect(row).toContainText('3 笔');
  await row.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('餐饮 · 11月');
  await expect(page.getByTestId('drill-summary')).toHaveText('3 笔 · 合计 ¥50.50');
  await expect(page.getByText('另有 1 笔不计入统计，未列出')).toBeVisible();
  const notes = await page.getByTestId('tx-row').locator('.n').allTextContents();
  expect(notes).toEqual(['早餐', '晚饭', '午饭']);
  await expect(page.getByTestId('day-group')).toHaveCount(2);
  // 统计页的内容被隐藏，Dock 还在
  await expect(page.getByRole('heading', { level: 1, name: '统计' })).toBeHidden();
  await expect(page.getByRole('navigation', { name: '主导航' })).toBeVisible();
});

test('返回「统计」：停在原来的月份 / 类型 / 滚动位置，焦点回到点开的那一行', async ({ page }) => {
  await page.getByRole('button', { name: '收入' }).click();
  await page.getByRole('button', { name: '支出' }).click();
  await page.evaluate(() => document.querySelector('main.stats')!.scrollTo(0, 120));
  const before = await page.evaluate(() => document.querySelector('main.stats')!.scrollTop);
  // 用 DOM click：Playwright 的 click 会为了「不被 Dock 挡住」再滚一次，位置就不是 before 了
  await page
    .getByTestId('rank-row')
    .nth(1)
    .evaluate((e) => (e as HTMLElement).click());
  await expect(page.getByTestId('drill-summary')).toHaveText('1 笔 · 合计 ¥4.00');
  await page.getByTestId('drill-back').click();
  await expect(page.getByRole('heading', { level: 1, name: '统计' })).toBeVisible();
  expect(await page.evaluate(() => document.querySelector('main.stats')!.scrollTop)).toBe(before);
  await expect(page.getByTestId('rank-row').nth(1)).toBeFocused();
});

test('收入分类也能下钻；下钻页里删除一笔 → 概要和列表跟着变，撤销后恢复', async ({ page }) => {
  await page.getByRole('button', { name: '收入' }).click();
  await page.getByTestId('rank-row').first().click();
  await expect(page.getByTestId('drill-summary')).toHaveText('1 笔 · 合计 ¥8,000.00');
  await page.getByTestId('drill-back').click();
  await page.getByRole('button', { name: '支出' }).click();
  await page.getByTestId('rank-row').first().click();
  await page.getByTestId('tx-row').filter({ hasText: '晚饭' }).click();
  await page.getByRole('button', { name: '删除这笔' }).click();
  await expect(page.getByTestId('drill-summary')).toHaveText('2 笔 · 合计 ¥38.00');
  await expect(page.getByTestId('tx-row')).toHaveCount(2);
  await page.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
  await expect(page.getByTestId('drill-summary')).toHaveText('3 笔 · 合计 ¥50.50');
});

test('删光之后显示空状态「这个月没有「交通」记录」，返回后排行里该行也没了', async ({ page }) => {
  await page.getByTestId('rank-row').nth(1).click();
  await page.getByTestId('tx-row').first().click();
  await page.getByRole('button', { name: '删除这笔' }).click();
  await expect(page.getByTestId('drill-empty')).toContainText('这个月没有「交通」记录');
  await page.getByTestId('drill-back').click();
  await expect(page.getByTestId('rank-row')).toHaveCount(1);
});

/** 以元素中心为中心的 44×44 方块里每 2px 采一个点：任何一点没命中元素本身（或子孙）就算被遮挡。 */
const misses = (loc: Locator) =>
  loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let miss = 0;
    let total = 0;
    for (let dx = -21; dx <= 21; dx += 2) {
      for (let dy = -21; dy <= 21; dy += 2) {
        total++;
        const x = cx + dx;
        const y = cy + dy;
        const t = x < 0 || y < 0 || x >= innerWidth || y >= innerHeight ? null : document.elementFromPoint(x, y);
        if (!t || !(t === el || el.contains(t))) miss++;
      }
    }
    return { miss, total, w: r.width, h: r.height };
  });
const centerIn = (loc: Locator, scroller: string) =>
  loc.evaluate((e, sel) => {
    const sc = document.querySelector(sel)!;
    const r = e.getBoundingClientRect();
    sc.scrollTop += r.top + r.height / 2 - innerHeight / 2;
  }, scroller);
async function expectClickable(loc: Locator, what: string) {
  const m = await misses(loc);
  expect(m.w, `${what} 宽`).toBeGreaterThanOrEqual(44);
  expect(m.h, `${what} 高`).toBeGreaterThanOrEqual(44);
  expect(m.miss, `${what}：44×44 方块里 ${m.miss}/${m.total} 个点没命中自己`).toBe(0);
}

for (const size of [
  { name: 'SE', width: 375, height: 667 },
  { name: 'iPhone14', width: 390, height: 844 },
  { name: '15PM', width: 430, height: 932 },
]) {
  test(`点击区（${size.name} ${size.width}×${size.height}）：排行每一行、「‹ 统计」、下钻页每一行都是 ≥44×44 且没被 Dock 盖住`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await nav(page, '统计');
    const rows = page.getByTestId('rank-row');
    const n = await rows.count();
    expect(n).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < n; i++) {
      await centerIn(rows.nth(i), 'main.stats');
      await expectClickable(rows.nth(i), `排行第 ${i + 1} 行`);
    }
    await rows.first().click();
    await expect(page.getByTestId('drill-page')).toBeVisible();
    await page.waitForTimeout(500); // 入场动画
    await expectClickable(page.getByTestId('drill-back'), '‹ 统计');
    const items = page.locator('.drill .item');
    const m = await items.count();
    expect(m).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < m; i++) {
      await centerIn(items.nth(i), 'main.drill');
      await expectClickable(items.nth(i), `下钻第 ${i + 1} 行`);
    }
  });
}
