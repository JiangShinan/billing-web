// 左滑删除 + 读屏删除（US-10 / 设计 §3A.6）。合成数据，不走被占用的 4173。
import { expect, test, type Locator, type Page } from '@playwright/test';

const NOW = new Date('2026-11-30T12:30:00+08:00');
const errors: string[] = [];

interface Row {
  id: string;
  cat: string;
  cents: number;
  iso: string;
  note?: string;
  type?: 'expense' | 'income';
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
  }, rows);
  await page.reload();
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
  // 等列表真的渲染出来再数行（liveQuery 首次结果晚于标题，负载高时先数会得到 0）
  await expect(page.getByTestId('tx-row')).toHaveCount(rows.length);
}
const A: Row = {
  id: '01SWIPE000000000000000001',
  cat: 'cat_exp_food',
  cents: 3500,
  iso: '2026-11-30T12:31:00',
  note: '楼下兰州拉面',
};
const B: Row = {
  id: '01SWIPE000000000000000002',
  cat: 'cat_exp_transport',
  cents: 400,
  iso: '2026-11-30T08:00:00',
  note: '地铁',
};
const C: Row = {
  id: '01SWIPE000000000000000003',
  cat: 'cat_exp_shopping',
  cents: 8800,
  iso: '2026-11-29T19:00:00',
  note: '日用品',
};

test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
});
test.afterEach(() => expect(errors, '页面无报错').toEqual([]));

const row = (page: Page, note: string) => page.getByTestId('tx-row').filter({ hasText: note }).first();
const swipeOf = (loc: Locator) => loc.locator('xpath=ancestor::*[@data-testid="swipe-row"][1]');

/** 在行上模拟左滑。dx 为负。 */
/** pauseMs > 0：每步之间停顿，模拟慢拖（松手速度低于停驻阈值，不会被当成快速轻扫而停驻） */
async function swipe(page: Page, target: Locator, dx: number, steps = 8, pauseMs = 0) {
  const box = (await target.boundingBox())!;
  const x0 = box.x + Math.min(80, box.width * 0.4);
  const y0 = box.y + box.height / 2;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(x0 + (dx * i) / steps, y0, { steps: 1 });
    if (pauseMs) await page.waitForTimeout(pauseMs);
  }
  await page.mouse.up();
}

test('点行直接打开改一笔（没有操作单、面板里没有删除）；读屏「删除」删除，toast「已删除 餐饮 ¥35.00」可撤销', async ({
  page,
}) => {
  await seed(page, [A, B]);
  await row(page, '楼下兰州拉面').click();
  const s = page.getByRole('dialog', { name: '修改记录' });
  await expect(s).toBeVisible();
  await expect(page.getByTestId('row-actions')).toHaveCount(0);
  await expect(s.getByRole('button', { name: /删除/ })).toHaveCount(0);
  await s.getByRole('button', { name: '取消' }).click();
  await expect(s).toBeHidden();
  await page.getByRole('button', { name: '删除，餐饮 35元' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('tx-row')).toHaveCount(1);
  await expect(page.getByTestId('toast')).toContainText('已删除 餐饮 ¥35.00');
  await expect(page.getByTestId('sum-expense')).toHaveText('¥4.00');
  await page.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
  await expect(page.getByTestId('tx-row')).toHaveCount(2);
  await expect(page.getByTestId('sum-expense')).toHaveText('¥39.00');
});

test('左滑停驻露出 72px「删除」，点它删除；5 秒内撤销，记录回原位，合计恢复', async ({ page }) => {
  await seed(page, [A, B]);
  const r = row(page, '楼下兰州拉面');
  await swipe(page, r, -80);
  const sw = swipeOf(r);
  await expect(sw.locator('[data-testid="swipe-del"]')).toHaveText('删除');
  const w = await sw.locator('[data-testid="swipe-del"]').evaluate((el) => el.getBoundingClientRect().width);
  expect(w).toBeGreaterThanOrEqual(70);
  // 不用 locator.click()：Playwright 点击前可能滚动页面，而列表一滚动就收起已展开的行（偶发失败）。
  // 用真实指针点「删除」中心（不滚动）：先等停驻动画结束，再确认中心点命中的确实是这个按钮（被盖住就失败），然后鼠标按下 / 抬起。
  // 不用 el.click()：它绕过命中测试，按钮被盖住也会通过。
  const del = sw.locator('[data-testid="swipe-del"]');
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
  const cx = db.x + db.width / 2;
  const cy = db.y + db.height / 2;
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
  await expect(page.getByTestId('tx-row')).toHaveCount(1);
  await expect(page.getByTestId('tx-row').first()).toContainText('地铁');
  await expect(page.getByTestId('toast')).toContainText('已删除 餐饮 ¥35.00');
  await expect(page.getByTestId('sum-expense')).toHaveText('¥4.00');
  await page.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
  await expect(page.getByTestId('tx-row')).toHaveCount(2);
  await expect(row(page, '楼下兰州拉面')).toBeVisible();
  await expect(page.getByTestId('sum-expense')).toHaveText('¥39.00');
});

test('滑过行宽 50% 松手即删；轻滑回弹，点行打开改一笔', async ({ page }) => {
  await seed(page, [A, B]);
  const r = row(page, '楼下兰州拉面');
  const box = (await r.boundingBox())!;
  await swipe(page, r, -Math.ceil(box.width * 0.55), 12);
  await expect(page.getByTestId('tx-row')).toHaveCount(1);
  await expect(page.getByTestId('toast')).toContainText('已删除 餐饮 ¥35.00');
  await page.getByTestId('toast').getByRole('button', { name: '撤销' }).click();
  await expect(page.getByTestId('tx-row')).toHaveCount(2);
  await swipe(page, r, -20, 8, 30);
  await expect(swipeOf(r).locator('[data-testid="swipe-del"]')).toHaveCSS('opacity', '0');
  await r.click();
  await expect(page.getByRole('dialog', { name: '修改记录' })).toBeVisible();
});

test('滑过一行（回弹）后，再用键盘 Enter 激活这一行，能打开改一笔；停驻展开的行按 Enter 不打开改一笔', async ({
  page,
}) => {
  await seed(page, [A, B]);
  const r = row(page, '楼下兰州拉面');
  const s = page.getByRole('dialog', { name: '修改记录' });
  // 慢拖 20px：方向锁定过、松手回弹；拖动结束后紧跟的 click 不应打开改一笔
  await swipe(page, r, -20, 8, 30);
  await expect(swipeOf(r).locator('[data-testid="swipe-del"]')).toHaveCSS('opacity', '0');
  await expect(s).toHaveCount(0);
  await r.focus();
  await page.keyboard.press('Enter');
  await expect(s).toBeVisible();
  await s.getByRole('button', { name: '取消' }).click();
  await expect(s).toBeHidden();
  // 停驻展开时露出「删除」，Enter 仍不打开改一笔（与原来一致）
  await swipe(page, r, -80);
  await expect(swipeOf(r).locator('[data-testid="swipe-del"]')).toHaveCSS('opacity', '1');
  await r.focus();
  await page.keyboard.press('Enter');
  await expect(s).toHaveCount(0);
  await expect(swipeOf(r).locator('[data-testid="swipe-del"]')).toHaveCSS('opacity', '1');
});

test('同一时间只开一行：滑开第一行再滑第二行，第一行收回', async ({ page }) => {
  await seed(page, [A, B, C]);
  const a = row(page, '楼下兰州拉面');
  const b = row(page, '地铁');
  await swipe(page, a, -80);
  await expect(swipeOf(a).locator('[data-testid="swipe-del"]')).toHaveText('删除');
  await swipe(page, b, -80);
  await expect(swipeOf(b).locator('[data-testid="swipe-del"]')).toHaveText('删除');
  await expect(swipeOf(a).locator('[data-testid="swipe-del"]')).toHaveCSS('opacity', '0');
});

test('左缘 20px 以内起滑不接管（交给系统返回），行不开删除键', async ({ page }) => {
  await seed(page, [A]);
  const r = row(page, '楼下兰州拉面');
  const box = (await r.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(10, y);
  await page.mouse.down();
  await page.mouse.move(10 - 80, y, { steps: 8 });
  await page.mouse.up();
  await expect(swipeOf(r).locator('[data-testid="swipe-del"]')).toHaveCSS('opacity', '0');
  await expect(page.getByTestId('tx-row')).toHaveCount(1);
});

test('每行一个读屏删除按钮，名字「删除，餐饮 35元」，视觉隐藏；焦点顺序紧跟该行', async ({ page }) => {
  await seed(page, [A, B]);
  const n = await page.getByTestId('tx-row').count();
  const del = page.getByRole('button', { name: /^删除，/ });
  await expect(del).toHaveCount(n);
  await expect(del.first()).toHaveAccessibleName(/^删除，餐饮 35元$/);
  const box = await del.first().boundingBox();
  expect(box === null || (box.width <= 1 && box.height <= 1), '应视觉隐藏').toBe(true);
  const ok = await page.evaluate(() => {
    const f = [...document.querySelectorAll<HTMLElement>('button, a[href], input, [tabindex]:not([tabindex="-1"])')];
    const rows = [...document.querySelectorAll<HTMLElement>('[data-testid="tx-row"]')];
    return (
      rows.length > 0 && rows.every((r) => (f[f.indexOf(r) + 1]?.getAttribute('aria-label') ?? '').startsWith('删除，'))
    );
  });
  expect(ok).toBe(true);
});

test('用读屏删除按钮删一笔 → 少一行，焦点落到 toast「撤销」，撤销后记录回来', async ({ page }) => {
  await seed(page, [A, B]);
  const n = await page.getByTestId('tx-row').count();
  const del = page.getByRole('button', { name: /^删除，餐饮/ });
  await del.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('tx-row')).toHaveCount(n - 1);
  await expect.poll(() => page.evaluate(() => document.activeElement?.textContent?.trim())).toBe('撤销');
  await expect(page.getByTestId('toast')).toContainText('已删除 餐饮 ¥35.00');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('tx-row')).toHaveCount(n);
});

// 点击区：停驻后的「删除」键 ≥44×44（实际是 72 × 行高）
const SIZES = [
  { name: 'SE', width: 375, height: 667 },
  { name: 'iPhone14', width: 390, height: 844 },
  { name: '15PM', width: 430, height: 932 },
];
async function clickable(loc: Locator, what: string) {
  const m = await loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2,
      cy = r.top + r.height / 2;
    let miss = 0,
      total = 0;
    for (let dx = -21; dx <= 21; dx += 2) {
      for (let dy = -21; dy <= 21; dy += 2) {
        total++;
        const t = document.elementFromPoint(cx + dx, cy + dy);
        if (!t || !(t === el || el.contains(t))) miss++;
      }
    }
    return { miss, total, w: r.width, h: r.height };
  });
  expect(m.w, `${what} 宽`).toBeGreaterThanOrEqual(44);
  expect(m.h, `${what} 高`).toBeGreaterThanOrEqual(44);
  expect(m.miss, `${what}：44×44 方块里有 ${m.miss}/${m.total} 个点没命中自己`).toBe(0);
}
for (const size of SIZES) {
  test(`点击区 ${size.name}：停驻后的「删除」键 ≥44×44，且没被 Dock 盖住`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await seed(page, [A, B]);
    const r = row(page, '楼下兰州拉面');
    await r.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    await swipe(page, r, -80);
    const btn = swipeOf(r).locator('[data-testid="swipe-del"]');
    await expect(btn).toHaveText('删除');
    await clickable(btn, `${size.name} 左滑「删除」`);
  });
}
