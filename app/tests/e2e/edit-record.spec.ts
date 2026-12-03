// 编辑记录（FR-1.4）：明细行 → 操作单「编辑这笔」→「改一笔」面板（复用记一笔面板）。合成数据，WebKit iPhone 14。
import { expect, test, type Locator, type Page } from '@playwright/test';

const NOW = new Date('2026-11-30T12:30:00+08:00');
const errors: string[] = [];

interface Row {
  id: string;
  cat: string;
  cents: number;
  iso: string;
  note?: string;
  channel?: string | null;
  type?: 'expense' | 'income';
}
/** 直接写 IndexedDB 再 reload（Dexie 的 liveQuery 看不到页面内的原生写入） */
async function seed(
  page: Page,
  rows: Row[],
  cats: Record<string, unknown>[] = [],
  settings: { key: string; value: unknown }[] = [],
) {
  await page.evaluate(
    async ([list, catList, setList]) => {
      // 先等应用自己把库建好（负载高时 reload 后库可能还没建完；直接 open 会建出一个空库）
      for (
        let i = 0;
        i < 100 && !(await indexedDB.databases()).some((d) => d.name === 'jizhang' && (d.version ?? 0) >= 40);
        i++
      )
        await new Promise((r) => setTimeout(r, 100));
      const db = await new Promise<IDBDatabase>((res) => {
        const r = indexedDB.open('jizhang');
        r.onsuccess = () => res(r.result);
      });
      const tx = db.transaction(['transactions', 'categories', 'settings'], 'readwrite');
      for (const st of setList as { key: string; value: unknown }[])
        tx.objectStore('settings').put({ ...st, updated_at: Date.now() });
      for (const c of catList as Record<string, unknown>[]) tx.objectStore('categories').put(c);
      for (const r of list as Row[]) {
        const t = Date.parse(r.iso + '+08:00');
        tx.objectStore('transactions').put({
          id: r.id,
          type: r.type ?? 'expense',
          amount_cents: r.cents,
          category_id: r.cat,
          occurred_at: t,
          note: r.note ?? '',
          channel: r.channel === undefined ? 'wechat' : r.channel,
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
        });
      }
      await new Promise((res) => (tx.oncomplete = res));
      db.close();
    },
    [rows, cats, settings] as const,
  );
  await page.reload();
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
}
const cat = (id: string, name: string, icon: string, o: Record<string, unknown> = {}) => ({
  id,
  type: 'expense',
  name,
  icon,
  color: null,
  sort_order: 90,
  hidden: 0,
  is_system: 0,
  created_at: 5,
  updated_at: 5,
  deleted_at: null,
  device_id: 'E2E',
  ...o,
});
const LUNCH: Row = {
  id: '01E2EEDIT0000000000000001',
  cat: 'cat_exp_food',
  cents: 3500,
  iso: '2026-11-30T12:31:00',
  note: '楼下兰州拉面',
};

test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
});
test.afterEach(() => expect(errors, '页面无报错').toEqual([]));

/** 等所有 CSS 动画（面板上滑 / 淡入）结束；负载高时固定等待不可靠 */
const settle = (page: Page) =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity) // 光标闪烁是无限循环，不等它
        .map((a) => a.finished),
    ).then(() => 0),
  );
const keys = async (page: Page, s: string) => {
  for (const ch of s) await page.locator(`[data-key="${ch}"]`).click();
};
const sheet = (page: Page) => page.getByRole('dialog', { name: '修改记录' });
async function openEdit(page: Page, row = 0) {
  await page.getByTestId('tx-row').nth(row).click();
  await page.getByTestId('row-edit').click();
  await expect(sheet(page)).toBeVisible();
}

test('入口在操作单；面板预填、标题「改一笔」、「保存」、没有「再记」、金额整段选中', async ({ page }) => {
  await seed(page, [LUNCH]);
  await page.getByTestId('tx-row').first().click();
  const actions = page.getByTestId('row-actions');
  await expect(actions.getByRole('button', { name: '编辑这笔' })).toBeVisible();
  await expect(actions.getByRole('button', { name: '删除这笔' })).toBeVisible();
  await actions.getByTestId('row-edit').click();
  await expect(actions).toBeHidden();
  const s = sheet(page);
  await expect(s.getByRole('heading', { name: '改一笔' })).toBeVisible();
  await expect(page.getByTestId('amount')).toContainText('35.00');
  await expect(page.getByTestId('amount')).toHaveClass(/sel/);
  await expect(s.locator('.cat[aria-pressed="true"]')).toContainText('餐饮');
  await expect(s.getByLabel('备注')).toHaveValue('楼下兰州拉面');
  await expect(s.getByLabel('支付渠道')).toHaveValue('wechat');
  await expect(s.locator('.when')).toContainText('12:31');
  await expect(s.locator('.edit-row').getByRole('button', { name: '支出' })).toHaveAttribute('aria-pressed', 'true');
  await expect(s.locator('[data-key="done"]')).toHaveText('保存');
  await expect(s.locator('[data-key="again"]')).toHaveCount(0);
});

test('按数字键整段替换金额，保存 → toast「已修改 餐饮 ¥38.00」，行与合计更新，不新增记录', async ({ page }) => {
  await seed(page, [LUNCH]);
  await openEdit(page);
  await keys(page, '38');
  await expect(page.getByTestId('amount')).not.toHaveClass(/sel/);
  await expect(page.getByTestId('amount')).toContainText('38');
  await expect(page.getByTestId('expr')).toContainText('原 ¥35.00');
  await page.locator('[data-key="done"]').click();
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByTestId('toast')).toContainText('已修改 餐饮 ¥38.00');
  await expect(page.getByTestId('tx-row')).toHaveCount(1);
  await expect(page.getByTestId('tx-row').first()).toContainText('−38.00');
  await expect(page.getByTestId('sum-expense')).toHaveText('¥38.00');
});

test('退格先取消选中再逐位删：35.00 → 35.0 → 再输 5 → 35.05', async ({ page }) => {
  await seed(page, [LUNCH]);
  await openEdit(page);
  await page.locator('[data-key="back"]').click();
  await expect(page.getByTestId('amount')).not.toHaveClass(/sel/);
  await expect(page.getByTestId('amount')).toContainText('35.0');
  await keys(page, '5');
  await expect(page.getByTestId('amount')).toContainText('35.05');
});

test('点分类只选中，不会像记一笔那样当场保存；保存后分类、备注、渠道都改了；撤销整条恢复', async ({ page }) => {
  await seed(page, [LUNCH]);
  await openEdit(page);
  const s = sheet(page);
  await s.locator('.cat', { hasText: '交通' }).click();
  await expect(s).toBeVisible();
  await expect(s.locator('.cat[aria-pressed="true"]')).toContainText('交通');
  await s.getByLabel('备注').fill('改成打车');
  await s.getByLabel('支付渠道').selectOption('alipay');
  await keys(page, '38');
  await s.locator('[data-key="done"]').click();
  await expect(s).toBeHidden();
  const row = page.getByTestId('tx-row').first();
  await expect(row).toContainText('改成打车');
  await expect(row).toContainText('交通');
  await expect(row).toContainText('支付宝');
  await expect(row).toContainText('−38.00');
  // 撤销 = 整条恢复，不是软删除
  await page.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
  await expect(page.getByTestId('tx-row')).toHaveCount(1);
  const back = page.getByTestId('tx-row').first();
  await expect(back).toContainText('楼下兰州拉面');
  await expect(back).toContainText('餐饮');
  await expect(back).toContainText('微信');
  await expect(back).toContainText('−35.00');
  await expect(page.getByTestId('sum-expense')).toHaveText('¥35.00');
});

test('取消：没改动直接关；有改动先问「放弃这次修改？」，继续修改回到面板，放弃修改记录保持原样（Esc 同取消）', async ({
  page,
}) => {
  await seed(page, [LUNCH]);
  await openEdit(page);
  await sheet(page).getByRole('button', { name: '取消' }).click();
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByTestId('discard-sheet')).toHaveCount(0);

  await openEdit(page);
  await keys(page, '38');
  await sheet(page).getByRole('button', { name: '取消' }).click();
  const d = page.getByTestId('discard-sheet');
  await expect(d).toContainText('放弃这次修改？');
  await expect(d).toContainText('金额 ¥35.00 → ¥38.00');
  await expect(d.getByRole('button', { name: '继续修改' })).toBeFocused();
  await d.getByRole('button', { name: '继续修改' }).click();
  await expect(d).toBeHidden();
  await expect(sheet(page)).toBeVisible();
  await expect(page.getByTestId('amount')).toContainText('38');

  await page.keyboard.press('Escape');
  await expect(d).toBeVisible();
  await d.getByRole('button', { name: '放弃修改' }).click();
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByTestId('tx-row').first()).toContainText('−35.00');
  await expect(page.getByTestId('toast')).toHaveCount(0);
});

test('只改备注也算改动；改回原值就不算', async ({ page }) => {
  await seed(page, [LUNCH]);
  await openEdit(page);
  const note = sheet(page).getByLabel('备注');
  await note.fill('楼下兰州拉面 加蛋');
  await sheet(page).getByRole('button', { name: '取消' }).click();
  await expect(page.getByTestId('discard-sheet')).toContainText('备注有改动');
  await page.getByRole('button', { name: '继续修改' }).click();
  await note.fill('楼下兰州拉面');
  await sheet(page).getByRole('button', { name: '取消' }).click();
  await expect(sheet(page)).toBeHidden();
});

test('没改动就点保存：直接关，不写库、不出 toast', async ({ page }) => {
  await seed(page, [LUNCH]);
  await openEdit(page);
  await page.locator('[data-key="done"]').click();
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByTestId('toast')).toHaveCount(0);
});

test('金额无效：保存禁用，提示带原金额；合法前缀只禁用不提示', async ({ page }) => {
  await seed(page, [LUNCH]);
  await openEdit(page);
  await keys(page, '5-5');
  await expect(page.getByTestId('expr')).toHaveText(/金额要大于 0（原 ¥35.00）/);
  await expect(page.locator('[data-key="done"]')).toBeDisabled();
  await page.locator('[data-key="back"]').click();
  await page.locator('[data-key="back"]').click();
  await page.locator('[data-key="back"]').click();
  await expect(page.getByTestId('amount')).toContainText('0');
  await expect(page.locator('[data-key="done"]')).toBeDisabled();
});

test('原分类已删除：金额行显示「人情 已删除」，网格无选中，不改分类照常保存且分类不变；已删分类选不回来', async ({
  page,
}) => {
  await seed(
    page,
    [{ id: '01E2EEDIT0000000000000002', cat: 'cat_x_gone', cents: 8800, iso: '2026-11-29T19:05:00', note: '请客' }],
    [cat('cat_x_gone', '人情往来', '情', { deleted_at: 9 })],
  );
  await openEdit(page);
  const s = sheet(page);
  await expect(s.locator('.amt .lbl')).toContainText('人情往来');
  await expect(s.locator('.amt .lbl em')).toHaveText('已删除');
  await expect(s.locator('.cat[aria-pressed="true"]')).toHaveCount(0);
  await expect(s.locator('.cat', { hasText: '人情往来' })).toHaveCount(0);
  await keys(page, '99');
  await s.locator('[data-key="done"]').click();
  await expect(s).toBeHidden();
  const row = page.getByTestId('tx-row').first();
  await expect(row).toContainText('人情往来');
  await expect(row).toContainText('−99.00');
  await expect(page.getByTestId('toast')).toContainText('已修改 人情往来 ¥99.00');
  // 点了别的分类之后，原来的标记就没了
  await openEdit(page);
  await s.locator('.cat', { hasText: '餐饮' }).click();
  await expect(s.locator('.amt .lbl em')).toHaveCount(0);
  await expect(s.locator('.amt .lbl')).toContainText('餐饮');
});

test('原分类被隐藏：显示「已隐藏」，不改分类照常保存', async ({ page }) => {
  await seed(
    page,
    [{ id: '01E2EEDIT0000000000000003', cat: 'cat_x_hid', cents: 1200, iso: '2026-11-29T10:00:00', note: '' }],
    [cat('cat_x_hid', '宠物', '宠', { hidden: 1 })],
  );
  await openEdit(page);
  await expect(sheet(page).locator('.amt .lbl em')).toHaveText('已隐藏');
  await keys(page, '13');
  await sheet(page).locator('[data-key="done"]').click();
  await expect(page.getByTestId('tx-row').first()).toContainText('宠物');
  await expect(page.getByTestId('tx-row').first()).toContainText('−13.00');
});

test('类型可改：支出 → 收入后原分类不在网格里，要求重选；切回原类型回到原分类', async ({ page }) => {
  await seed(page, [LUNCH]);
  await openEdit(page);
  const s = sheet(page);
  const done = s.locator('[data-key="done"]');
  await s.locator('.edit-row').getByRole('button', { name: '收入' }).click();
  await expect(s.locator('.amt .lbl')).toHaveText('选分类');
  await expect(done).toBeDisabled();
  await s.locator('.cat', { hasText: '报销' }).click();
  await expect(done).toBeEnabled();
  await s.locator('.edit-row').getByRole('button', { name: '支出' }).click();
  await expect(s.locator('.cat[aria-pressed="true"]')).toContainText('餐饮');
  await s.locator('.edit-row').getByRole('button', { name: '收入' }).click();
  await s.locator('.cat', { hasText: '报销' }).click();
  await done.click();
  await expect(sheet(page)).toBeHidden();
  const row = page.getByTestId('tx-row').first();
  await expect(row).toContainText('+35.00');
  await expect(page.getByTestId('sum-income')).toContainText('35.00');
  await expect(page.getByTestId('sum-expense')).toHaveText('¥0.00');
});

test('原分类排在「更多」里（手动排序下第 10 位）：临时放到第 1 格，打开就看到选中', async ({ page }) => {
  await seed(
    page,
    [{ id: '01E2EEDIT0000000000000004', cat: 'cat_exp_gift', cents: 5000, iso: '2026-11-29T10:00:00' }],
    [],
    [{ key: 'category_order_mode:expense', value: 'manual' }],
  );
  await openEdit(page);
  const first = sheet(page).locator('.cats .cat').first();
  await expect(first).toContainText('人情');
  await expect(first).toHaveAttribute('aria-pressed', 'true');
});

test('改时间到别的月：不自动跳月，toast 写「已移到 10 月」，撤销后回来', async ({ page }) => {
  await seed(page, [LUNCH]);
  await openEdit(page);
  const s = sheet(page);
  await s.getByLabel('发生时间').fill('2026-10-31T23:05');
  await expect(s.locator('.when')).toContainText('10月31日 23:05');
  await expect(s.locator('.when')).toHaveClass(/changed/);
  await s.locator('[data-key="done"]').click();
  await expect(s).toBeHidden();
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
  const toast = page.getByTestId('toast');
  await expect(toast).toContainText('已修改 餐饮 ¥35.00');
  await expect(toast).not.toContainText('（已移到');
  await expect(toast.getByTestId('toast-detail')).toHaveText('已移到 10 月');
  await expect(page.getByTestId('tx-row')).toHaveCount(0);
  await expect(page.getByTestId('sum-expense')).toHaveText('¥0.00');
  await page.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
  await expect(page.getByTestId('tx-row')).toHaveCount(1);
  await expect(page.getByTestId('sum-expense')).toHaveText('¥35.00');
});

test('同月改日期：行按新日期落到对应日期组，合计不变', async ({ page }) => {
  await seed(page, [LUNCH]);
  await openEdit(page);
  await sheet(page).getByLabel('发生时间').fill('2026-11-02T08:15');
  await sheet(page).locator('[data-key="done"]').click();
  await expect(sheet(page)).toBeHidden();
  await expect(page.getByTestId('day-group').first()).toContainText('11月2日');
  await expect(page.getByTestId('toast-detail')).toHaveCount(0);
  await expect(page.getByTestId('toast')).not.toContainText('已移到');
  await expect(page.getByTestId('sum-expense')).toHaveText('¥35.00');
});

test('记录在编辑时被别处删掉：保存失败，面板内联报错、不关、输入保留，不会把删掉的记录复活', async ({ page }) => {
  await seed(page, [LUNCH]);
  await openEdit(page);
  await keys(page, '38');
  await page.evaluate(async (id) => {
    const db = await new Promise<IDBDatabase>((res) => {
      const r = indexedDB.open('jizhang');
      r.onsuccess = () => res(r.result);
    });
    const tx = db.transaction('transactions', 'readwrite');
    const os = tx.objectStore('transactions');
    const g = os.get(id);
    g.onsuccess = () => os.put({ ...g.result, deleted_at: Date.now(), updated_at: Date.now() + 1 });
    await new Promise((res) => (tx.oncomplete = res));
    db.close();
  }, LUNCH.id);
  await sheet(page).locator('[data-key="done"]').click();
  await expect(page.getByTestId('sheet-error')).toContainText('保存失败');
  await expect(sheet(page)).toBeVisible();
  await expect(page.getByTestId('amount')).toContainText('38');
});

test('退款冲减（负数金额）的记录：操作单里没有「编辑这笔」，仍可删除', async ({ page }) => {
  await seed(page, [
    { id: '01E2EEDIT0000000000000005', cat: 'cat_exp_food', cents: -2000, iso: '2026-11-29T10:00:00', note: '退款' },
  ]);
  await page.getByTestId('tx-row').first().click();
  await expect(page.getByTestId('row-actions').getByRole('button', { name: '删除这笔' })).toBeVisible();
  await expect(page.getByTestId('row-edit')).toHaveCount(0);
});

test('新建记一笔不受影响：点分类即保存、有「再记」、标题仍是记一笔', async ({ page }) => {
  await page.getByTestId('fab').click();
  await expect(page.getByRole('dialog', { name: '记一笔' })).toBeVisible();
  await expect(page.locator('[data-key="again"]')).toBeVisible();
  await expect(page.locator('.edit-row')).toHaveCount(0);
  await keys(page, '35');
  await page.locator('.cat', { hasText: '餐饮' }).click();
  await expect(page.getByTestId('sheet')).toBeHidden();
  await expect(page.getByTestId('toast')).toContainText('已记 餐饮 ¥35.00');
});

// ---------- 点击区：三机型，elementFromPoint 采样 ----------
const SIZES = [
  { name: 'SE', width: 375, height: 667 },
  { name: 'iPhone14', width: 390, height: 844 },
  { name: '15PM', width: 430, height: 932 },
];
/** 在 44×44 方块里（以元素中心为中心，步长 2px）采样；每一点都必须命中元素本身（或子孙） */
async function clickable(loc: Locator, what: string, minW = 44) {
  const m = await loc.evaluate((el) => {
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
  expect(m.w, `${what} 宽`).toBeGreaterThanOrEqual(minW);
  expect(m.h, `${what} 高`).toBeGreaterThanOrEqual(44);
  expect(m.miss, `${what}：44×44 方块里有 ${m.miss}/${m.total} 个点没命中自己`).toBe(0);
}
for (const size of SIZES) {
  test(`点击区 ${size.name} ${size.width}×${size.height}：操作单三个按钮、改一笔的取消 / 类型 / 保存 / 键盘、放弃修改两个按钮都 ≥44×44`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await seed(page, [LUNCH]);
    await page.getByTestId('tx-row').first().click();
    await settle(page);
    const a = page.getByTestId('row-actions');
    for (const n of ['编辑这笔', '删除这笔', '取消'])
      await clickable(a.getByRole('button', { name: n }), `操作单·${n}`);
    await page.getByTestId('row-edit').click();
    const s = sheet(page);
    await expect(s).toBeVisible();
    await settle(page);
    await clickable(s.getByRole('button', { name: '取消' }), '改一笔·取消', 44);
    for (const n of ['支出', '收入'])
      await clickable(s.locator('.edit-row').getByRole('button', { name: n }), `改一笔·${n}`);
    await clickable(s.locator('[data-key="done"]'), '改一笔·保存');
    for (const k of ['0', '1', '9', '.', '+', '-', 'back'])
      await clickable(s.locator(`[data-key="${k}"]`), `改一笔·键 ${k}`);
    await clickable(s.locator('.when'), '改一笔·时间');
    await clickable(s.getByLabel('支付渠道'), '改一笔·渠道（透明 select，44 高）');
    await clickable(s.getByLabel('备注'), '改一笔·备注', 44);
    await keys(page, '38');
    await s.getByRole('button', { name: '取消' }).click();
    const d = page.getByTestId('discard-sheet');
    await expect(d).toBeVisible();
    await settle(page);
    for (const n of ['放弃修改', '继续修改']) await clickable(d.getByRole('button', { name: n }), `放弃确认·${n}`);
  });
}
