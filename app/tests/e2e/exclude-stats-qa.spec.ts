// QA 补充（exclude-stats 回归）：列表点行打开改一笔、退款冲减提示、历史月灰行与行操作、下钻页现状（PM 决定保持原口径：不列不计入）、
// 行操作面板不再有 exclude-switch、新控件热区 ≥44×44 用 elementFromPoint 实测。合成数据一律「示例·」前缀。真实指针点击，不用 force / evaluate click。
import { expect, test, type Locator, type Page } from '@playwright/test';

const NOW = new Date('2026-11-18T12:30:00+08:00');
const errors: string[] = [];

interface Row {
  id: string;
  cat: string;
  cents: number;
  iso: string;
  note: string;
  type?: 'expense' | 'income';
  exclude?: 0 | 1;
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
        note: r.note,
        channel: 'wechat',
        exclude_from_stats: r.exclude ?? 0,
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
        device_id: 'QA',
      });
    }
    await new Promise((res) => (tx.oncomplete = res));
    db.close();
  }, rows);
  await page.reload();
}
const id = (n: number) => '01QAEXS' + String(n).padStart(19, '0');
const ROWS: Row[] = [
  { id: id(1), cat: 'cat_exp_food', cents: 3500, iso: '2026-11-18T12:00:00', note: '示例·正常午饭' },
  { id: id(2), cat: 'cat_exp_food', cents: 26800, iso: '2026-11-17T12:20:00', note: '示例·替同事垫付', exclude: 1 },
  { id: id(3), cat: 'cat_exp_food', cents: -2000, iso: '2026-11-16T10:00:00', note: '示例·退款冲减', exclude: 1 },
  {
    id: id(4),
    cat: 'cat_inc_other',
    cents: 52000,
    iso: '2026-11-15T18:00:00',
    note: '示例·差旅报销款',
    type: 'income',
    exclude: 1,
  },
  { id: id(5), cat: 'cat_exp_food', cents: 1800, iso: '2026-10-12T09:00:00', note: '示例·十月正常' },
  { id: id(6), cat: 'cat_exp_food', cents: 128000, iso: '2026-10-11T09:00:00', note: '示例·十月机票', exclude: 1 },
  { id: id(7), cat: 'cat_exp_transport', cents: 600, iso: '2026-10-10T08:00:00', note: '示例·十月地铁', exclude: 1 },
];

test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
  await seed(page, ROWS);
  await expect(page.getByTestId('tx-row')).toHaveCount(4);
});
test.afterEach(() => expect(errors, '页面无报错').toEqual([]));

const row = (page: Page, note: string) => page.getByTestId('tx-row').filter({ hasText: note }).first();
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name }).click();
const editSheet = (page: Page) => page.getByRole('dialog', { name: '修改记录' });
const list = (page: Page) => page.getByTestId('excluded-list');
const listRow = (page: Page, note: string) => list(page).getByTestId('excluded-row').filter({ hasText: note });
const swipeOf = (loc: Locator) => loc.locator('xpath=ancestor::*[@data-testid="swipe-row"][1]');

async function swipe(page: Page, target: Locator, dx: number, steps = 8) {
  const box = (await target.boundingBox())!;
  const x0 = box.x + Math.min(80, box.width * 0.4);
  const y0 = box.y + box.height / 2;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) await page.mouse.move(x0 + (dx * i) / steps, y0, { steps: 1 });
  await page.mouse.up();
  await page.waitForTimeout(250);
}
async function tapDel(page: Page, r: Locator) {
  const del = swipeOf(r).locator('[data-testid="swipe-del"]');
  await expect(del).toBeInViewport({ ratio: 1 });
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.playState !== 'finished' && a.effect?.getComputedTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  const db = (await del.boundingBox())!;
  const cx = db.x + db.width / 2,
    cy = db.y + db.height / 2;
  expect(
    await del.evaluate(
      (el, p) => {
        const [x, y] = p as [number, number];
        const t = document.elementFromPoint(x, y);
        return !!t && (t === el || el.contains(t));
      },
      [cx, cy],
    ),
    '「删除」中心点应命中按钮本身',
  ).toBe(true);
  await page.mouse.click(cx, cy);
}
async function openExcludedList(page: Page) {
  await tab(page, '统计');
  const link = page.getByTestId('excluded-open');
  await expect(link).toBeVisible();
  await link.click();
  await expect(list(page)).toBeVisible();
}
const GREY = 'rgb(92, 85, 71)';

test('行操作面板已删：长按 / 点行都直接进改一笔，页面上没有 row-actions、exclude-switch', async ({ page }) => {
  await row(page, '示例·替同事垫付').click();
  await expect(editSheet(page).getByRole('heading', { name: '改一笔' })).toBeVisible();
  await expect(page.getByTestId('row-actions')).toHaveCount(0);
  await expect(page.getByTestId('exclude-switch')).toHaveCount(0);
  await expect(editSheet(page).getByTestId('exclude-toggle')).toHaveAttribute('aria-pressed', 'true');
});

test('明细：不计入的收入也是灰行 + 小标', async ({ page }) => {
  const r = row(page, '示例·差旅报销款');
  await expect(r).toHaveClass(/excl/);
  await expect(r.getByTestId('exclude-badge')).toHaveText('不计入');
  expect(await r.evaluate((el) => getComputedStyle(el.querySelector('.a')!).color)).toBe(GREY);
  expect(await r.evaluate((el) => getComputedStyle(el.querySelector('.n')!).color)).toBe(GREY);
});

test('「另有 N 笔」列表只读：没有「改回计入」按钮；点一行关闭列表并打开改一笔，胶囊预填为开，改回计入保存后生效', async ({
  page,
}) => {
  await openExcludedList(page);
  await expect(list(page).getByRole('button', { name: /改回计入/ })).toHaveCount(0);
  await expect(list(page)).toContainText('点一行打开「改一笔」，可以改回计入');
  await expect(list(page).getByTestId('excluded-row')).toHaveCount(2); // 垫付 + 退款冲减（都是支出）
  await listRow(page, '示例·替同事垫付').getByRole('button').click();
  await expect(list(page)).toHaveCount(0);
  await expect(editSheet(page).getByRole('heading', { name: '改一笔' })).toBeVisible();
  await expect(editSheet(page).getByTestId('amount')).toContainText('268');
  const chip = editSheet(page).getByTestId('exclude-toggle');
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await chip.click();
  await editSheet(page).locator('[data-key="done"]').click();
  await expect(editSheet(page)).toBeHidden();
  // 回到统计页：该笔已计入，入口消失（支出侧只剩退款冲减？退款也是 exclude=1，入口仍在，N=1）
  await expect(page.getByTestId('excluded-open')).toContainText('另有 1 笔支出不计入统计');
  await tab(page, '明细');
  await expect(row(page, '示例·替同事垫付').getByTestId('exclude-badge')).toHaveCount(0);
});

test('「另有 N 笔」列表：点退款冲减行只提示「退款冲减不能修改，可左滑删除」，不打开改一笔', async ({ page }) => {
  await openExcludedList(page);
  await listRow(page, '示例·退款冲减').getByRole('button').click();
  await expect(page.getByTestId('toast')).toContainText('退款冲减不能修改，可左滑删除');
  await expect(editSheet(page)).toHaveCount(0);
});

test('统计页入口和列表按当前查看的月份：翻到 10 月只算 10 月的不计入；回本月又是 11 月', async ({ page }) => {
  await tab(page, '统计');
  await expect(page.getByTestId('excluded-open')).toContainText('另有 2 笔支出不计入统计');
  await page.getByRole('button', { name: '上个月', exact: true }).click();
  await expect(page.getByTestId('excluded-open')).toContainText('另有 2 笔支出不计入统计');
  await page.getByTestId('excluded-open').click();
  await expect(list(page)).toContainText('10 月 · 2 笔');
  await expect(list(page)).toContainText('示例·十月机票');
  await expect(list(page)).toContainText('示例·十月地铁');
  await expect(list(page)).not.toContainText('示例·替同事垫付');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '下个月', exact: true }).click();
  await page.getByTestId('excluded-open').click();
  await expect(list(page)).toContainText('11 月 · 2 笔');
  await expect(list(page)).toContainText('示例·替同事垫付');
  await expect(list(page)).not.toContainText('十月');
});

test('历史月明细：灰行 + 小标正常；点行改一笔（胶囊预填）、左滑删除可撤销、读屏删除可撤销', async ({ page }) => {
  await page.getByRole('button', { name: '上个月', exact: true }).click();
  await expect(page.getByRole('heading', { name: /十月/ })).toBeVisible();
  await expect(page.getByTestId('tx-row')).toHaveCount(3);
  const g = row(page, '示例·十月机票');
  await expect(g).toHaveClass(/excl/);
  await expect(g.getByTestId('exclude-badge')).toHaveText('不计入');
  expect(await g.evaluate((el) => getComputedStyle(el.querySelector('.n')!).color)).toBe(GREY);
  await expect(row(page, '示例·十月正常').getByTestId('exclude-badge')).toHaveCount(0);
  // 点行改一笔
  await g.click();
  await expect(editSheet(page).getByRole('heading', { name: '改一笔' })).toBeVisible();
  await expect(editSheet(page).getByTestId('amount')).toContainText('1280');
  await expect(editSheet(page).getByTestId('exclude-toggle')).toHaveAttribute('aria-pressed', 'true');
  await editSheet(page).getByRole('button', { name: '取消' }).click();
  await expect(editSheet(page)).toBeHidden();
  // 左滑删除（先滚到中间，避免停驻「删除」被 Dock 盖住）
  const d = row(page, '示例·十月地铁');
  await d.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await swipe(page, d, -80);
  await tapDel(page, d);
  await expect(row(page, '示例·十月地铁')).toHaveCount(0);
  await page.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
  await expect(row(page, '示例·十月地铁')).toHaveCount(1);
  // 读屏删除
  const sr = page.getByRole('button', { name: /^删除，餐饮 1,?280元$/ });
  await expect(sr).toHaveCount(1);
  await sr.focus();
  await page.keyboard.press('Enter');
  await expect(row(page, '示例·十月机票')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(row(page, '示例·十月机票')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: /十月/ })).toBeVisible();
});

test('分类下钻页现状（PM 决定保持原口径）：不列不计入记录，只显示「另有 N 笔不计入统计，未列出」，没有灰行和小标；列出的行点行改一笔、左滑删除照常', async ({
  page,
}) => {
  await tab(page, '统计');
  await page.waitForTimeout(600);
  await page.locator('.rank, [data-testid="rank-row"], .st-rank').getByText('餐饮', { exact: true }).first().click();
  const drill = page.getByTestId('drill-page');
  await expect(drill).toBeVisible();
  await expect(drill.getByText('另有 2 笔不计入统计，未列出')).toBeVisible();
  await expect(drill.getByTestId('tx-row')).toHaveCount(1);
  await expect(drill.getByTestId('tx-row').first()).toContainText('示例·正常午饭');
  await expect(drill.getByTestId('exclude-badge')).toHaveCount(0);
  await expect(drill.locator('.item.excl')).toHaveCount(0);
  await drill.getByTestId('tx-row').first().click();
  await expect(editSheet(page)).toBeVisible();
  await editSheet(page).getByRole('button', { name: '取消' }).click();
  await expect(editSheet(page)).toBeHidden();
  await swipe(page, drill.getByTestId('tx-row').first(), -80);
  await tapDel(page, drill.getByTestId('tx-row').first());
  await expect(page.getByTestId('toast')).toContainText('已删除');
  await page.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
  await expect(drill.getByTestId('tx-row')).toHaveCount(1);
});

test('历史月下钻页现状：同样不列不计入，显示「另有 1 笔不计入统计，未列出」', async ({ page }) => {
  await tab(page, '统计');
  await page.getByRole('button', { name: '上个月', exact: true }).click();
  await page.waitForTimeout(600);
  await page.locator('.rank, [data-testid="rank-row"], .st-rank').getByText('餐饮', { exact: true }).first().click();
  const drill = page.getByTestId('drill-page');
  await expect(drill).toBeVisible();
  await expect(drill.getByRole('heading', { level: 1 })).toHaveAccessibleName('餐饮 · 10月');
  // 十月餐饮只有机票 1 笔不计入；地铁是交通
  await expect(drill.getByText('另有 1 笔不计入统计，未列出')).toBeVisible();
  await expect(drill.getByTestId('tx-row')).toHaveCount(1);
  await expect(drill.getByTestId('exclude-badge')).toHaveCount(0);
});

// ---------- 热区 ≥44×44，elementFromPoint 实测 ----------
const SIZES = [
  { name: 'SE', width: 375, height: 667 },
  { name: 'iPhone14', width: 390, height: 844 },
  { name: '15PM', width: 430, height: 932 },
];
async function big(l: Locator, what: string) {
  await l.scrollIntoViewIfNeeded();
  // 视觉可以小于 44（.chip 视觉 36，靠 ::before 扩到 44）；用 elementFromPoint 量真实可点宽高，并确认 44×44 方块内都命中
  const m = await l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2,
      cy = r.top + r.height / 2;
    const hits = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
      const t = document.elementFromPoint(x, y);
      return !!t && (t === el || el.contains(t));
    };
    const span = (dx: number, dy: number) => {
      let d = 0;
      while (d < 200 && hits(cx + dx * (d + 0.5), cy + dy * (d + 0.5))) d += 0.5;
      return d;
    };
    let miss = 0,
      total = 0;
    for (let dx = -21.5; dx <= 21.5; dx += 1)
      for (let dy = -21.5; dy <= 21.5; dy += 1) {
        total++;
        if (!hits(cx + dx, cy + dy)) miss++;
      }
    return {
      miss,
      total,
      visualW: r.width,
      visualH: r.height,
      hitW: span(-1, 0) + span(1, 0),
      hitH: span(0, -1) + span(0, 1),
    };
  });
  console.log(
    'HIT ' +
      what +
      ' visual ' +
      m.visualW.toFixed(1) +
      'x' +
      m.visualH.toFixed(1) +
      ' hit ' +
      m.hitW.toFixed(1) +
      'x' +
      m.hitH.toFixed(1) +
      ' miss ' +
      m.miss +
      '/' +
      m.total,
  );
  expect(m.hitW, what + ' 可点宽').toBeGreaterThanOrEqual(44);
  expect(m.hitH, what + ' 可点高').toBeGreaterThanOrEqual(44);
  expect(m.miss, what + '：44×44 方块里有 ' + m.miss + '/' + m.total + ' 个点没命中自己').toBe(0);
}
for (const size of SIZES) {
  test('热区 ' + size.name + '：记一笔 / 改一笔「不计入」胶囊、统计页入口、列表行、关闭', async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.reload();
    await expect(page.getByTestId('tx-row')).toHaveCount(4);
    await page.getByTestId('fab').click();
    await page.waitForTimeout(500);
    await big(page.getByTestId('exclude-toggle'), size.name + ' 记一笔不计入胶囊');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await row(page, '示例·正常午饭').click();
    await expect(editSheet(page)).toBeVisible();
    await page.waitForTimeout(500);
    await big(editSheet(page).getByTestId('exclude-toggle'), size.name + ' 改一笔不计入胶囊');
    await editSheet(page).getByRole('button', { name: '取消' }).click();
    await expect(editSheet(page)).toBeHidden();
    await tab(page, '统计');
    await page.waitForTimeout(600);
    await big(page.getByTestId('excluded-open'), size.name + ' 统计页入口');
    await page.getByTestId('excluded-open').click();
    await expect(list(page)).toBeVisible();
    await page.waitForTimeout(500);
    await big(list(page).getByRole('button', { name: '关闭' }), size.name + ' 列表关闭');
    const n = await list(page).getByTestId('excluded-row').count();
    for (let i = 0; i < n; i++)
      await big(
        list(page).getByTestId('excluded-row').nth(i).getByRole('button'),
        size.name + ' 列表第 ' + (i + 1) + ' 行',
      );
    const scr = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(scr, '无横向溢出').toBeLessThanOrEqual(0);
  });
}
