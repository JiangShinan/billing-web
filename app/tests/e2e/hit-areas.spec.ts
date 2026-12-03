// 点击区回归（feat/category-edit 修复）：用 elementFromPoint 在元素中心 ±22px 的方块里逐点采样，
// 每一点都必须命中元素本身（或子孙）——被 Dock / 标题 / 相邻行 / toast 盖住任何一点都算失败。
// 三种机型：SE 375×667、iPhone 14 390×844、15 Pro Max 430×932（不注入安全区；安全区 0 时 Dock 区最高）。
import { expect, test, type Locator, type Page } from '@playwright/test';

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

const errors: string[] = [];
async function boot(page: Page, size: { width: number; height: number }) {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: size.width, height: size.height });
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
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
      expect(await page.locator('main.scroll').evaluate((e) => e.scrollTop)).toBe(0);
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
        const s = document.querySelector('main.scroll')!;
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
  });
}
