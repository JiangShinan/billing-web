// 切换月份（US-15，设计 §7A.1 / 04-month）+ 日柱点击 / 拖动吸附（US-26，§9.1-4）。合成数据，不走被占用的 4173。
import { expect, test, type Locator, type Page } from '@playwright/test';

const NOW = new Date('2026-11-18T12:30:00+08:00');
const errors: string[] = [];

interface Row {
  id: string;
  cat: string;
  cents: number;
  iso: string;
  note?: string;
  type?: 'expense' | 'income';
  exclude?: boolean;
}
async function seed(page: Page, rows: Row[]) {
  await page.evaluate(async (list) => {
    for (
      let i = 0;
      i < 100 && !(await indexedDB.databases()).some((d) => d.name === 'jizhang' && (d.version ?? 0) >= 4);
      i++
    )
      await new Promise((r) => setTimeout(r, 100));
    const db = await new Promise<IDBDatabase>((res) => {
      const r = indexedDB.open('jizhang');
      r.onsuccess = () => res(r.result);
    });
    const tx = db.transaction('transactions', 'readwrite');
    for (const r of list) {
      const t = Date.parse(r.iso + '+08:00');
      tx.objectStore('transactions').put({
        id: r.id,
        type: r.type ?? 'expense',
        amount_cents: r.cents,
        category_id: r.cat,
        occurred_at: t,
        note: r.note ?? '',
        channel: 'wechat',
        exclude_from_stats: r.exclude ? 1 : 0,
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
      });
    }
    await new Promise((res) => (tx.oncomplete = res));
    db.close();
  }, rows);
  await page.reload();
}
const id = (n: number) => `01MONTH${String(n).padStart(19, '0')}`;
const ROWS: Row[] = [
  { id: id(1), cat: 'cat_exp_food', cents: 3500, iso: '2026-11-18T12:00:00', note: '本月拉面' },
  { id: id(2), cat: 'cat_exp_transport', cents: 400, iso: '2026-11-03T08:00:00', note: '本月地铁' },
  { id: id(3), cat: 'cat_exp_food', cents: 402680, iso: '2026-10-05T12:00:00', note: '十月大餐' },
  { id: id(4), cat: 'cat_exp_shopping', cents: 8800, iso: '2026-10-20T19:00:00', note: '十月日用' },
  { id: id(5), cat: 'cat_inc_salary', cents: 1200000, iso: '2026-10-10T09:00:00', note: '十月工资', type: 'income' },
  { id: id(6), cat: 'cat_exp_food', cents: 7700, iso: '2025-12-31T20:00:00', note: '去年年底' },
];

test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
  await seed(page, ROWS);
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
});
test.afterEach(() => expect(errors, '页面无报错').toEqual([]));

const title = (page: Page) => page.getByTestId('month-title').first();
const grid = (page: Page) => page.getByTestId('month-grid');
const cell = (page: Page, month: string) => grid(page).locator(`[data-month="${month}"]`);
const rows = (page: Page) => page.getByTestId('tx-row');
const tab = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).last().click();

test('明细：‹ › 逐月翻；历史月标签改成「十月支出」并出现「回到本月」；右箭头在本月禁用', async ({ page }) => {
  const prev = page.getByRole('button', { name: '上个月', exact: true });
  const next = page.getByRole('button', { name: '下个月', exact: true });
  await expect(next).toBeDisabled();
  await expect(page.getByTestId('month-back-cur')).toHaveCount(0);
  await expect(page.getByTestId('summary')).toContainText('本月支出');
  await expect(rows(page)).toHaveCount(2);

  await prev.click();
  await expect(page.getByRole('heading', { name: /十月/ })).toBeVisible();
  await expect(page.getByTestId('summary')).toContainText('十月支出');
  await expect(page.getByTestId('sum-expense')).toHaveText('¥4,114.80');
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).first()).toContainText('十月日用');
  await expect(next).toBeEnabled();
  await expect(page.getByTestId('month-back-cur')).toBeVisible();

  await page.getByTestId('month-back-cur').click();
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
  await expect(page.getByTestId('summary')).toContainText('本月支出');
  await expect(next).toBeDisabled();
});

test('点标题打开月份面板：本月角标、有记录有月支出、无记录虚线、未来月不可点；点 10 月切月并写 sessionStorage', async ({
  page,
}) => {
  await title(page).click();
  await expect(grid(page)).toBeVisible();
  await expect(page.getByTestId('month-grid-year')).toHaveText('2026');
  await expect(cell(page, '2026-10')).toContainText('¥4,115');
  await expect(cell(page, '2026-10')).toHaveAccessibleName('2026 年 10 月，支出 4115 元');
  await expect(cell(page, '2026-11')).toContainText('本月');
  await expect(cell(page, '2026-11')).toHaveAccessibleName('2026 年 11 月，支出 39 元，当前查看');
  await expect(cell(page, '2026-09')).toContainText('无记录');
  await expect(cell(page, '2026-09')).toHaveClass(/empty/);
  await expect(cell(page, '2026-12')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('month-grid-cur')).toHaveCount(0); // 已在本月，隐藏

  await cell(page, '2026-12').click({ force: true });
  await expect(grid(page)).toBeVisible(); // 未来月点了没反应
  await cell(page, '2026-10').click();
  await expect(grid(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /十月/ })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('jz_view_month'))).toBe('2026-10');
  await page.reload();
  await expect(page.getByRole('heading', { name: /十月/ })).toBeVisible(); // 同一会话内刷新还在
});

test('面板：年份切换最早到有数据的年份（2025），最晚到今年；「回到本月」在面板里也能用；Esc 关闭', async ({ page }) => {
  await title(page).click();
  const up = page.getByRole('button', { name: '下一年', exact: true });
  const down = page.getByRole('button', { name: '上一年', exact: true });
  await expect(up).toBeDisabled();
  await expect(down).toBeEnabled();
  await down.click();
  await expect(page.getByTestId('month-grid-year')).toHaveText('2025');
  await expect(down).toBeDisabled();
  await expect(cell(page, '2025-12')).toContainText('¥77');
  await expect(cell(page, '2025-06')).toContainText('无记录');
  await expect(cell(page, '2025-12')).not.toHaveAttribute('aria-disabled', 'true'); // 去年的 12 月不是未来
  await cell(page, '2025-12').click();
  await expect(page.getByRole('heading', { name: /十二月/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /2025/ })).toBeVisible();

  await title(page).click();
  await expect(page.getByTestId('month-grid-year')).toHaveText('2025'); // 面板从当前查看的年份打开
  await expect(cell(page, '2025-12')).toHaveClass(/viewing/);
  await page.getByTestId('month-grid-cur').click();
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
  await title(page).click();
  await page.keyboard.press('Escape');
  await expect(grid(page)).toHaveCount(0);
});

test('面板收起：播 180ms 下滑动画后才卸载；选月份时页面先切月、面板再收起', async ({ page }) => {
  await title(page).click();
  await expect(grid(page)).toBeVisible();
  await page.waitForTimeout(400);
  await grid(page).locator('.mg-close').click();
  const st = await grid(page).evaluate((el) => ({
    cls: el.className,
    scrim: document.querySelector('.scrim')?.className,
    anim: el.getAnimations().map((a) => ({
      name: (a as CSSAnimation).animationName,
      ms: (a.effect?.getTiming().duration as number) ?? 0,
    })),
  }));
  expect(st.cls).toContain('closing');
  expect(st.scrim).toContain('closing');
  expect(st.anim).toContainEqual({ name: 'down', ms: 180 });
  await expect(grid(page)).toHaveCount(0);
  // 选月：头部立刻变成十月，面板仍在收起中
  await title(page).click();
  await page.waitForTimeout(400);
  await cell(page, '2026-10').click();
  await expect(page.getByRole('heading', { name: /十月/ })).toBeVisible();
  await expect(grid(page)).toHaveCount(0);
  await expect(title(page)).toBeFocused();
});

test('减少动态效果：面板关闭不播动画，立即卸载', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await title(page).click();
  await expect(grid(page)).toBeVisible();
  await page.keyboard.press('Escape');
  expect(await page.getByTestId('month-grid').count()).toBe(0);
  await expect(page.locator('.scrim')).toHaveCount(0);
});

test('无记录的月：可进入，显示「9 月没有记录」，出口在头部', async ({ page }) => {
  await title(page).click();
  await cell(page, '2026-09').click();
  await expect(page.getByRole('heading', { name: /九月/ })).toBeVisible();
  await expect(page.getByTestId('empty')).toContainText('9 月没有记录');
  await expect(rows(page)).toHaveCount(0);
  await expect(page.getByTestId('sum-expense')).toHaveText('¥0.00');
  await page.getByTestId('month-back-cur').click();
  await expect(rows(page)).toHaveCount(2);
});

test('明细和统计共用月份：在统计页翻到 10 月，回明细也是 10 月；统计页标题里的月份可点开面板', async ({ page }) => {
  await tab(page, '统计');
  await expect(page.getByTestId('month-title')).toContainText('十一月');
  await page.getByRole('button', { name: '上个月', exact: true }).click();
  await expect(page.getByTestId('month-title')).toContainText('十月');
  await expect(page.locator('.st-ov .lb')).toContainText('2026年10月');
  await expect(page.locator('.st-ov')).toHaveAttribute('aria-label', '10 月支出');
  await tab(page, '明细');
  await expect(page.getByRole('heading', { name: /十月/ })).toBeVisible();
  await tab(page, '统计');
  await page.getByTestId('month-title').click();
  await cell(page, '2026-11').click();
  await expect(page.getByTestId('month-title')).toContainText('十一月');
  await expect(page.locator('.st-ov')).toHaveAttribute('aria-label', '本月支出');
});

test('自然月变了（跨月后回到前台）回到本月', async ({ page }) => {
  await page.getByRole('button', { name: '上个月', exact: true }).click();
  await expect(page.getByRole('heading', { name: /十月/ })).toBeVisible();
  await page.clock.setFixedTime(new Date('2026-12-01T00:10:00+08:00'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('heading', { name: /十二月/ })).toBeVisible();
  await expect(page.getByTestId('month-back-cur')).toHaveCount(0);
});

test('记在哪个月就看哪个月：在 10 月里记一笔，默认记在现在 → 跳回本月，toast 第二行「已记到 11 月」', async ({
  page,
}) => {
  await page.getByRole('button', { name: '上个月', exact: true }).click();
  await expect(page.getByRole('heading', { name: /十月/ })).toBeVisible();
  await page.getByTestId('fab').click();
  await page.locator('[data-key="8"]').click();
  await page.locator('[data-key="done"]').click();
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
  await expect(rows(page)).toHaveCount(3);
  const toast = page.getByTestId('toast');
  await expect(toast).toContainText('已记 餐饮 ¥8.00');
  await expect(toast.getByTestId('toast-detail')).toHaveText('已记到 11 月');
});

test('记在正在看的月：不跳、toast 没有第二行', async ({ page }) => {
  await page.getByTestId('fab').click();
  await page.locator('[data-key="8"]').click();
  await page.locator('[data-key="done"]').click();
  await expect(page.getByTestId('toast')).toContainText('已记 餐饮 ¥8.00');
  await expect(page.getByTestId('toast-detail')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
  await expect(page.getByTestId('month-back-cur')).toHaveCount(0);
});

test('在本月补记到 10 月：跳到 10 月看到它，toast 第二行「已记到 10 月」，撤销后行消失', async ({ page }) => {
  await page.getByTestId('fab').click();
  await page.getByLabel('发生时间').fill('2026-10-08T09:30');
  await page.locator('[data-key="8"]').click();
  await page.locator('[data-key="done"]').click();
  await expect(page.getByRole('heading', { name: /十月/ })).toBeVisible();
  await expect(page.getByTestId('month-back-cur')).toBeVisible();
  await expect(rows(page)).toHaveCount(4);
  const toast = page.getByTestId('toast');
  await expect(toast.getByTestId('toast-detail')).toHaveText('已记到 10 月');
  await expect(toast).not.toContainText('（已记到');
  await toast.getByRole('button', { name: '撤销' }).click();
  await expect(rows(page)).toHaveCount(3);
});

test('切月后列表回到顶部', async ({ page }) => {
  await page.getByRole('button', { name: '上个月', exact: true }).click();
  const top = await page.evaluate(() => document.querySelector('main.scroll')!.scrollTop);
  expect(top).toBe(0);
});

// ---------- 日柱吸附 ----------
const bars = (page: Page) => page.locator('.bars');
const info = (page: Page) => page.locator('.st-info .dt');
async function barsBox(page: Page) {
  const b = (await bars(page).boundingBox())!;
  const col = (b.width - 29 * 2) / 30; // 11 月 30 天，柱间缝 2px
  const pitch = col + 2;
  return {
    b,
    x: (day: number) => b.x + pitch * (day - 1) + col / 2, // 第 day 根柱的中心
    edge: (day: number) => b.x + pitch * (day - 1) + col + 1, // day 和 day+1 之间缝的正中
  };
}
async function toStats(page: Page) {
  await tab(page, '统计');
  await bars(page).scrollIntoViewIfNeeded();
  await page.waitForTimeout(700); // 入场动画
}

test('日柱：点柱子本身 → 选中那天（说明行跟着变）', async ({ page }) => {
  await toStats(page);
  const g = await barsBox(page);
  await expect(info(page)).toContainText('11月18日');
  await page.mouse.click(g.x(3), g.b.y + g.b.height - 6);
  await expect(info(page)).toContainText('11月3日');
  await expect(page.locator('.bars .col').nth(2)).toHaveAttribute('aria-pressed', 'true');
});

test('日柱：点柱间缝、柱子上方空白，选中最近的一根', async ({ page }) => {
  await toStats(page);
  const g = await barsBox(page);
  // 5 号和 6 号之间的 2px 缝：落在缝里选相邻的两根之一（不落空、不选别的日子）；缝两侧各偏 3px 就是各自那根
  const gapX = Math.round(g.edge(5));
  await page.mouse.click(gapX, g.b.y + 60);
  await expect(info(page)).toContainText(/11月[56]日/);
  await page.mouse.click(gapX - 3, g.b.y + 60);
  await expect(info(page)).toContainText('11月5日');
  await page.mouse.click(gapX + 3, g.b.y + 60);
  await expect(info(page)).toContainText('11月6日');
  // 柱子上方（图的最上沿）
  await page.mouse.click(g.x(10), g.b.y + 2);
  await expect(info(page)).toContainText('11月10日');
});

test('日柱：点未来的日子（19–30 日）吸附到今天；点图两侧外沿吸附到 1 日 / 今天', async ({ page }) => {
  await toStats(page);
  const g = await barsBox(page);
  await page.mouse.click(g.x(25), g.b.y + 60);
  await expect(info(page)).toContainText('11月18日');
  await expect(info(page)).toContainText('今天');
  await page.mouse.click(g.x(2), g.b.y + 60);
  await expect(info(page)).toContainText('11月2日');
  await page.mouse.click(g.b.x + 1, g.b.y + 60);
  await expect(info(page)).toContainText('11月1日');
  await page.mouse.click(g.b.x + g.b.width - 1, g.b.y + 60);
  await expect(info(page)).toContainText('11月18日');
});

test('日柱：按住横向拖动逐日扫读，松手停在最近一根；纵向滚动不选', async ({ page }) => {
  await toStats(page);
  const g = await barsBox(page);
  const y = g.b.y + 50;
  await page.mouse.move(g.x(3), y);
  await page.mouse.down();
  await page.mouse.move(g.x(8), y, { steps: 6 });
  await expect(info(page)).toContainText('11月8日');
  await page.mouse.move(g.x(14) + 2, y, { steps: 6 });
  await page.mouse.up();
  await expect(info(page)).toContainText('11月14日');
  // 键盘仍然可用：聚焦某一根按下回车
  const col = page.locator('.bars .col').nth(6);
  await col.focus();
  await page.keyboard.press('Enter');
  await expect(info(page)).toContainText('11月7日');
});

// ---------- 点击区 ≥44×44（三机型） ----------
const SIZES = [
  { name: 'SE', width: 375, height: 667 },
  { name: 'iPhone14', width: 390, height: 844 },
  { name: '15PM', width: 430, height: 932 },
];
for (const size of SIZES) {
  test(`点击区 ${size.name}：标题、‹ ›、回到本月、面板里的按钮都 ≥44×44，面板不被 Dock 盖住`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.getByRole('button', { name: '上个月', exact: true }).click();
    const big = async (l: Locator, what: string) => {
      const b = (await l.boundingBox())!;
      expect(b.width, `${what} 宽`).toBeGreaterThanOrEqual(43.5);
      expect(b.height, `${what} 高`).toBeGreaterThanOrEqual(43.5);
    };
    await big(title(page), '标题');
    await big(page.getByRole('button', { name: '上个月', exact: true }), '上个月');
    await big(page.getByRole('button', { name: '下个月', exact: true }), '下个月');
    await big(page.getByTestId('month-back-cur'), '回到本月');
    await title(page).click();
    await page.waitForTimeout(400); // 面板上滑动画
    await big(page.getByRole('button', { name: '关闭', exact: true }), '关闭');
    await big(page.getByRole('button', { name: '上一年', exact: true }), '上一年');
    for (const m of ['2026-01', '2026-10', '2026-11']) await big(cell(page, m), `格子 ${m}`);
    await big(page.getByTestId('month-grid-cur'), '面板回到本月');
    const g = (await grid(page).boundingBox())!;
    expect(g.y, '面板顶部在屏内').toBeGreaterThanOrEqual(0);
    expect(g.y + g.height, '面板底贴屏底').toBeLessThanOrEqual(size.height + 0.5);
    const scr = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(scr, '无横向溢出').toBeLessThanOrEqual(0);
  });
}
