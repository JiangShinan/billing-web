// 不计入统计（US-14 / FR-1.5）：记一笔 / 改一笔里的「不计入」胶囊、明细灰行 + 小标、统计页入口和列表、导出 / 恢复。合成数据。
import { expect, test, type Page } from '@playwright/test';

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
        device_id: 'E2E',
      });
    }
    await new Promise((res) => (tx.oncomplete = res));
    db.close();
  }, rows);
  await page.reload();
}
const id = (n: number) => `01EXCL${String(n).padStart(20, '0')}`;
const ROWS: Row[] = [
  { id: id(1), cat: 'cat_exp_food', cents: 3500, iso: '2026-11-18T12:00:00', note: '正常午饭' },
  { id: id(2), cat: 'cat_exp_food', cents: 26800, iso: '2026-11-17T12:20:00', note: '替同事垫付', exclude: 1 },
  {
    id: id(3),
    cat: 'cat_inc_other',
    cents: 52000,
    iso: '2026-11-16T18:00:00',
    note: '差旅报销款',
    type: 'income',
    exclude: 1,
  },
  { id: id(4), cat: 'cat_exp_transport', cents: 128000, iso: '2026-10-12T09:00:00', note: '十月机票', exclude: 1 },
];

test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
  await seed(page, ROWS);
  await expect(page.getByTestId('tx-row')).toHaveCount(3);
});
test.afterEach(() => expect(errors, '页面无报错').toEqual([]));

const row = (page: Page, note: string) => page.getByTestId('tx-row').filter({ hasText: note });
const nav = (page: Page, name: string) =>
  page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name }).click();

test('明细：不计入的行灰色 + 小标，读屏标签带「不计入统计」；合计不含它们', async ({ page }) => {
  const r = row(page, '替同事垫付');
  await expect(r).toHaveClass(/excl/);
  await expect(r.getByTestId('exclude-badge')).toHaveText('不计入');
  await expect(r).toHaveAttribute('aria-label', /不计入统计/);
  await expect(row(page, '正常午饭').getByTestId('exclude-badge')).toHaveCount(0);
  await expect(page.getByTestId('sum-expense')).toHaveText('¥35.00');
  await expect(page.getByTestId('sum-income')).toHaveText('¥0.00');
  await expect(page.getByTestId('sum-balance')).toHaveText('−¥35.00');
  // 灰：金额和主文字都是 ink-2（#5c5547）
  const c = await r.evaluate((el) => getComputedStyle(el.querySelector('.a')!).color);
  expect(c).toBe('rgb(92, 85, 71)');
  // 日组合计也不含它
  await expect(page.getByTestId('day-group').filter({ hasText: '11月17日' })).not.toContainText('支出 ¥268.00');
});

test('记一笔：「不计入」胶囊默认关；打开后保存，行带小标、合计不变；「再记」后胶囊回到关', async ({ page }) => {
  await page.getByTestId('fab').click();
  const chip = page.getByTestId('exclude-toggle');
  await expect(chip).toHaveAttribute('aria-pressed', 'false');
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-key="6"]').click();
  await page.locator('[data-key="again"]').click();
  await expect(chip).toHaveAttribute('aria-pressed', 'false');
  await page.locator('[data-key="2"]').click();
  await page.locator('[data-key="done"]').click();
  await expect(page.getByTestId('sheet')).toBeHidden();
  await expect(page.getByTestId('tx-row')).toHaveCount(5);
  await expect(page.getByTestId('tx-row').getByTestId('exclude-badge')).toHaveCount(3); // 原来 2 + 新的 1
  await expect(page.getByTestId('sum-expense')).toHaveText('¥37.00'); // 35 + 2（那笔 ¥6 不计入）
});

const edit = (page: Page) => page.getByTestId('sheet');
async function openEdit(page: Page, note: string) {
  await row(page, note).click();
  await expect(edit(page).getByRole('heading', { name: '改一笔' })).toBeVisible();
}
async function saveEdit(page: Page) {
  await edit(page).locator('[data-key="done"]').click();
  await expect(edit(page)).toBeHidden();
}

test('改一笔：「不计入」胶囊按这一笔当前的值预填；打开后保存，行带小标、合计立刻变；toast「撤销」改回；改动在刷新后还在', async ({
  page,
}) => {
  await expect(page.getByTestId('row-actions')).toHaveCount(0);
  await openEdit(page, '正常午饭');
  const chip = edit(page).getByTestId('exclude-toggle');
  await expect(chip).toHaveAttribute('aria-pressed', 'false');
  await chip.click();
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await saveEdit(page);
  await expect(page.getByTestId('toast')).toContainText('已修改');
  await expect(row(page, '正常午饭').getByTestId('exclude-badge')).toBeVisible();
  await expect(page.getByTestId('sum-expense')).toHaveText('¥0.00');
  await page.reload();
  await expect(row(page, '正常午饭').getByTestId('exclude-badge')).toBeVisible();
  await expect(page.getByTestId('sum-expense')).toHaveText('¥0.00');
  // 重新打开：胶囊预填为开；改回计入后保存，再点 toast 的撤销 → 回到「不计入」
  await openEdit(page, '正常午饭');
  const chip2 = edit(page).getByTestId('exclude-toggle');
  await expect(chip2).toHaveAttribute('aria-pressed', 'true');
  await chip2.click();
  await saveEdit(page);
  await expect(row(page, '正常午饭').getByTestId('exclude-badge')).toHaveCount(0);
  await page.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
  await expect(row(page, '正常午饭').getByTestId('exclude-badge')).toBeVisible();
  await expect(page.getByTestId('sum-expense')).toHaveText('¥0.00');
  // 已不计入的收入打开时也预填为开
  await openEdit(page, '差旅报销款');
  await expect(edit(page).getByTestId('exclude-toggle')).toHaveAttribute('aria-pressed', 'true');
});

test('统计页：「另有 N 笔支出不计入统计」可点；环图不含它们；列表只列支出；Esc 关闭；切到收入文案和 N 跟着变', async ({
  page,
}) => {
  await nav(page, '统计');
  const link = page.getByTestId('excluded-open');
  await expect(link).toContainText('另有 1 笔支出不计入统计');
  await expect(page.locator('.donut-c')).toContainText('35.00'); // 环图总额只有正常那笔
  await link.click();
  const list = page.getByTestId('excluded-list');
  await expect(list).toBeVisible();
  await expect(list.getByRole('heading', { name: '不计入的支出' })).toBeVisible();
  await expect(list.getByTestId('excluded-row')).toHaveCount(1);
  await expect(list.getByTestId('excluded-row')).toContainText('替同事垫付');
  await expect(list).toContainText('11 月 · 1 笔 · 支出 ¥268.00');
  await expect(list).not.toContainText('差旅报销款');
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(link).toBeFocused();
  // 切到「收入」：入口改成 1 笔收入，环图为空（¥520 不计入），列表只列报销
  await page.getByRole('button', { name: '收入', exact: true }).click();
  await expect(page.getByTestId('stats-empty')).toBeVisible();
  await expect(link).toContainText('另有 1 笔收入不计入统计');
  await link.click();
  await expect(list.getByRole('heading', { name: '不计入的收入' })).toBeVisible();
  await expect(list.getByTestId('excluded-row')).toHaveCount(1);
  await expect(list).toContainText('差旅报销款');
  await expect(list).toContainText('11 月 · 1 笔 · 收入 ¥520.00');
  await expect(list).not.toContainText('替同事垫付');
});

test('统计页：只有不计入记录的月份 —— 空状态下入口仍在（当前类型）；切到没有不计入的类型时入口消失', async ({
  page,
}) => {
  await nav(page, '统计');
  await page.getByRole('button', { name: '上个月', exact: true }).click();
  await expect(page.getByTestId('stats-empty')).toBeVisible();
  const link = page.getByTestId('excluded-open');
  await expect(link).toContainText('另有 1 笔支出不计入统计');
  await link.click();
  await expect(page.getByTestId('excluded-list')).toContainText('十月机票');
  await expect(page.getByTestId('excluded-list').getByRole('heading', { name: '不计入的支出' })).toBeVisible();
  await page.getByTestId('excluded-list').getByRole('button', { name: '关闭' }).click();
  await expect(page.getByTestId('excluded-list')).toHaveCount(0);
  await page.getByRole('button', { name: '收入', exact: true }).click();
  await expect(page.getByTestId('stats-empty')).toBeVisible();
  await expect(page.getByTestId('excluded-open')).toHaveCount(0);
});

test('统计页：当前类型没有不计入记录时不显示入口（另一种类型仍有也不出现）', async ({ page }) => {
  // 11 月支出侧只剩「替同事垫付」不计入；关掉它之后，支出页入口消失，收入页仍有入口
  await openEdit(page, '替同事垫付');
  await edit(page).getByTestId('exclude-toggle').click();
  await saveEdit(page);
  await nav(page, '统计');
  await expect(page.getByTestId('excluded-open')).toHaveCount(0);
  await page.getByRole('button', { name: '收入', exact: true }).click();
  await expect(page.getByTestId('excluded-open')).toContainText('另有 1 笔收入不计入统计');
  // 收入也改回计入后，两种类型都没有入口
  await nav(page, '明细');
  await openEdit(page, '差旅报销款');
  await edit(page).getByTestId('exclude-toggle').click();
  await saveEdit(page);
  await nav(page, '统计');
  await expect(page.getByTestId('excluded-open')).toHaveCount(0);
  await page.getByRole('button', { name: '支出', exact: true }).click();
  await expect(page.locator('.donut-c')).toContainText('303.00'); // 35 + 268
  await expect(page.getByTestId('excluded-open')).toHaveCount(0);
});

test('恢复：旧备份（记录里没有这个字段）按「计入」；带 1 的保持不计入', async ({ page }) => {
  const rec = (rid: string, note: string, extra: object) => ({
    id: rid,
    type: 'expense',
    amount_cents: 1000,
    category_id: 'cat_exp_food',
    occurred_at: Date.parse('2026-11-05T12:00:00+08:00'),
    note,
    channel: null,
    source: 'manual',
    external_id: null,
    created_at: 1,
    updated_at: 5,
    deleted_at: null,
    device_id: 'OLD',
    ...extra,
  });
  const backup = {
    app: 'jizhang',
    schema: 2,
    transactions: [
      rec('01OLD00000000000000000001A', '旧备份无字段', {}),
      rec('01OLD00000000000000000002B', '备份里不计入', { exclude_from_stats: 1 }),
    ],
    categories: [],
    budgets: [],
  };
  await nav(page, '我的');
  await page.getByTestId('import-json').setInputFiles({
    name: 'old.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  });
  await expect(page.getByTestId('toast')).toBeVisible();
  await nav(page, '明细');
  await expect(row(page, '旧备份无字段').getByTestId('exclude-badge')).toHaveCount(0);
  await expect(row(page, '备份里不计入').getByTestId('exclude-badge')).toBeVisible();
  await expect(page.getByTestId('sum-expense')).toHaveText('¥45.00'); // 35 + 10（旧备份那笔计入）
});
