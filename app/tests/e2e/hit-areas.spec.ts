// 点击区回归（feat/category-edit 修复）：用 elementFromPoint 在元素中心 ±22px 的方块里逐点采样，
// 每一点都必须命中元素本身（或子孙）——被 Dock / 标题 / 相邻行 / toast 盖住任何一点都算失败。
// 三种机型：SE 375×667、iPhone 14 390×844、15 Pro Max 430×932（不注入安全区；安全区 0 时 Dock 区最高）。
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';

const DEMO = readFileSync(new URL('../fixtures/demo.json', import.meta.url));
const NOW = new Date('2026-11-30T12:30:00+08:00');
const SIZES = [
  { name: 'SE', width: 375, height: 667 },
  { name: 'iPhone14', width: 390, height: 844 },
  { name: '15PM', width: 430, height: 932 },
];

/** 在 44×44 方块里（以元素中心为中心，步长 2px）采样，返回没命中元素的点数和总点数。 */
async function misses(loc: Locator): Promise<{ miss: number; total: number; w: number; h: number }> {
  return loc.evaluate((el) => {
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
}
const expectClickable = async (loc: Locator, what: string) => {
  const m = await misses(loc);
  expect(m.w, `${what} 宽`).toBeGreaterThanOrEqual(44);
  expect(m.h, `${what} 高`).toBeGreaterThanOrEqual(44);
  expect(m.miss, `${what}：44×44 方块里有 ${m.miss}/${m.total} 个点没命中自己`).toBe(0);
};

/** 圆形按钮（border-radius 到一半）：方块的四个角本来就点不到，改为沿过中心的横线和竖线各 ±21px 采样（与 QA 的中线探测一致）。 */
async function expectClickableCross(loc: Locator, what: string) {
  const m = await loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let miss = 0;
    let total = 0;
    for (let d = -21; d <= 21; d += 1) {
      for (const [x, y] of [
        [cx + d, cy],
        [cx, cy + d],
      ] as const) {
        total++;
        const t = document.elementFromPoint(x, y);
        if (!t || !(t === el || el.contains(t))) miss++;
      }
    }
    return { miss, total, w: r.width, h: r.height };
  });
  expect(m.w, `${what} 宽`).toBeGreaterThanOrEqual(44);
  expect(m.h, `${what} 高`).toBeGreaterThanOrEqual(44);
  expect(m.miss, `${what}：中线 ±21px 里有 ${m.miss}/${m.total} 个点没命中自己`).toBe(0);
}

const errors: string[] = [];
async function boot(page: Page, size: { width: number; height: number }) {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: size.width, height: size.height });
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
}
const toTab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name }).click();
/** 导入合成示例数据（备注带「示例·」）后回到明细；统计页要有数据才有图例 */
async function loadDemo(page: Page) {
  await toTab(page, '我的');
  await page
    .getByTestId('import-json')
    .setInputFiles({ name: 'demo.json', mimeType: 'application/json', buffer: DEMO });
  await expect(page.getByTestId('toast')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
}
const toMe = (page: Page) =>
  page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '我的' }).click();
async function openCategories(page: Page) {
  await toMe(page);
  await page.getByRole('button', { name: '分类管理' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '分类' })).toBeVisible();
  await page.waitForTimeout(700); // 入场动画结束
}

for (const size of SIZES) {
  test.describe(`${size.name} ${size.width}×${size.height}`, () => {
    test.afterEach(() => expect(errors, '页面无报错').toEqual([]));

    test('「我的」：「分类管理」滚动位置 0 就整行可点', async ({ page }) => {
      await boot(page, size);
      await toMe(page);
      await page.waitForTimeout(700);
      const row = page.getByRole('button', { name: '分类管理' });
      // 三种机型：「记账」放最前，滚动位置 0 时整行就在 Dock 层上沿之上，直接可点
      expect(await page.locator('main.scroll:visible').evaluate((e) => e.scrollTop)).toBe(0);
      const box = (await row.boundingBox())!;
      const dockTop = await page.locator('.tab').evaluate((e) => e.getBoundingClientRect().top);
      expect(box.y + box.height, '行整体在 Dock 层上沿之上').toBeLessThanOrEqual(dockTop);
      await expectClickable(row, '我的·分类管理（滚动位置 0）');
    });

    test('分类页「‹ 我的」≥44×44，下沿不被标题截走', async ({ page }) => {
      await boot(page, size);
      await openCategories(page);
      await expectClickable(page.locator('.back'), '‹ 我的');
    });

    test('手动排序：「恢复自动排序」≥44×44，不被第一行盖住', async ({ page }) => {
      await boot(page, size);
      await openCategories(page);
      await page.getByRole('button', { name: /^餐饮/ }).click();
      const dlg = page.getByRole('dialog');
      await dlg.getByRole('button', { name: '下移' }).click();
      await dlg.getByRole('button', { name: '取消' }).click();
      await expect(dlg).toBeHidden();
      const btn = page.getByRole('button', { name: '恢复自动排序' });
      await expect(btn).toBeVisible();
      await expectClickable(btn, '恢复自动排序');
    });

    test('toast 显示时：滚到底，「新增分类」和最后一行都在 toast 上面且可点', async ({ page }) => {
      await boot(page, size);
      await openCategories(page);
      await page.getByRole('button', { name: '新增分类' }).evaluate((e) => e.scrollIntoView({ block: 'center' }));
      await page.getByRole('button', { name: '新增分类' }).click();
      await page.getByRole('dialog').getByRole('textbox').fill('合成咖啡馆');
      await page.getByRole('dialog').getByRole('button', { name: '保存' }).click();
      await expect(page.getByTestId('toast')).toContainText('已新增');
      await page.evaluate(() => {
        const s = ([...document.querySelectorAll<HTMLElement>('main.scroll')].find(
          (m) => m.getClientRects().length > 0 && getComputedStyle(m).visibility !== 'hidden',
        ) ?? null)!;
        s.scrollTop = s.scrollHeight;
      });
      const toast = (await page.getByTestId('toast').boundingBox())!;
      const add = page.getByRole('button', { name: '新增分类' });
      const addBox = (await add.boundingBox())!;
      expect(addBox.y + addBox.height, '「新增分类」整行在 toast 上沿之上').toBeLessThanOrEqual(toast.y);
      const lastCat = page.locator('.c-list .c-item').nth(-2);
      await expectClickable(add, '新增分类（toast 显示时）');
      await expectClickable(lastCat, '最后一个分类行（toast 显示时）');
      // toast 消失后，留白回到默认值
      await expect(page.getByTestId('toast')).toBeHidden({ timeout: 4000 });
      expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--toast-clear'))).toBe('');
    });

    test('统计页：收支切换、月份切换、分类图例每一行都 ≥44×44 且不被盖住', async ({ page }) => {
      await boot(page, size);
      await loadDemo(page);
      await toTab(page, '统计');
      const legend = page.locator('.legend button');
      await expect(legend.first()).toBeVisible();
      await page.waitForTimeout(700); // 入场动画结束
      const scrollTo = (l: Locator) => l.evaluate((e) => e.scrollIntoView({ block: 'center' }));
      for (const name of ['上个月', '下个月', '支出', '收入']) {
        const b = page.getByRole('button', { name, exact: true }).first();
        await scrollTo(b);
        await (name.endsWith('个月') ? expectClickableCross : expectClickable)(b, `统计·${name}`);
      }
      const n = await legend.count();
      expect(n, '示例数据里应有多个分类图例').toBeGreaterThanOrEqual(3);
      for (let i = 0; i < n; i++) {
        await scrollTo(legend.nth(i));
        await expectClickable(legend.nth(i), `统计·分类图例第 ${i + 1} 行`);
      }
      // 点图例行真的能选中（命中的是它自己，不是相邻行）
      await legend.nth(1).click();
      await expect(legend.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect(legend.nth(0)).toHaveAttribute('aria-pressed', 'false');
    });
  });
}
