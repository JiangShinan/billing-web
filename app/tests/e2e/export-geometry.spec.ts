// 导出页几何（feat/export-page）：5a / 5c 正文左右边距与页头、底部按钮对齐；5a 提示里的文件名整体占一行。
// 三种机型：SE 375×667、iPhone 14 390×844、15 Pro Max 430×932。
import { expect, test, type Page } from '@playwright/test';

const NOW = new Date('2026-11-30T12:30:00+08:00');
const SIZES = [
  { name: 'SE', width: 375, height: 667 },
  { name: 'iPhone14', width: 390, height: 844 },
  { name: '15PM', width: 430, height: 932 },
];

const errors: string[] = [];
async function boot(page: Page, size: { width: number; height: number }) {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: size.width, height: size.height });
  await page.clock.setFixedTime(NOW);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
}

async function recordOne(page: Page) {
  await expect(page.getByTestId('fab')).toBeEnabled();
  await page.getByTestId('fab').click();
  await expect(page.getByTestId('sheet')).toBeVisible();
  for (const k of '12') await page.locator(`[data-key="${k}"]`).click();
  await page.locator('.cat', { hasText: '餐饮' }).click();
  await expect(page.getByTestId('sheet')).toBeHidden();
}

async function openExport(page: Page) {
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '我的' }).click();
  await page.getByRole('button', { name: '全部导出' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '导出' })).toBeVisible();
  await page.waitForTimeout(300);
}

/** 页头、正文块（.xpg-body 直接子元素的并集）、底部主按钮的左右边缘。 */
function edges(page: Page) {
  return page.evaluate(() => {
    const box = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { left: Math.round(r.left * 10) / 10, right: Math.round(r.right * 10) / 10 };
    };
    const hd = document.querySelector('.xp-hd')!;
    const btn = document.querySelector('.xpg-foot .btn.primary') ?? document.querySelector('.xpg-foot .btn')!;
    const kids = [...document.querySelectorAll('.xpg-body > *')].filter((e) => e.getBoundingClientRect().height > 0);
    return {
      hd: box(hd),
      btn: box(btn),
      body: {
        left: Math.round(Math.min(...kids.map((e) => e.getBoundingClientRect().left)) * 10) / 10,
        right: Math.round(Math.max(...kids.map((e) => e.getBoundingClientRect().right)) * 10) / 10,
      },
    };
  });
}

for (const size of SIZES) {
  test.describe(`${size.name} ${size.width}×${size.height}`, () => {
    test.afterEach(() => expect(errors, '页面无报错').toEqual([]));

    test('5a：正文左右边距与页头、底部按钮相等；文件名整体一行', async ({ page }) => {
      await boot(page, size);
      await recordOne(page);
      await openExport(page);
      const e = await edges(page);
      expect(e.body.left, '5a 正文左边缘 = 页头').toBe(e.hd.left);
      expect(e.body.right, '5a 正文右边缘 = 页头').toBe(e.hd.right);
      expect(e.body.left, '5a 正文左边缘 = 底部按钮').toBe(e.btn.left);
      expect(e.body.right, '5a 正文右边缘 = 底部按钮').toBe(e.btn.right);
      const fn = page.getByTestId('export-filename');
      await expect(fn).toBeVisible();
      const lines = await fn.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const rects = [...range.getClientRects()].filter((r) => r.width > 0);
        return new Set(rects.map((r) => Math.round(r.top))).size;
      });
      expect(lines, '5a 文件名只占一行').toBe(1);
    });

    test('5c：正文左右边距与页头、底部按钮相等', async ({ page }) => {
      await boot(page, size);
      await recordOne(page);
      await openExport(page);
      await page.getByTestId('export-generate').click();
      await expect(page.getByTestId('export-status')).toContainText('文件已生成');
      const e = await edges(page);
      expect(e.body.left, '5c 正文左边缘 = 页头').toBe(e.hd.left);
      expect(e.body.right, '5c 正文右边缘 = 页头').toBe(e.hd.right);
      expect(e.body.left, '5c 正文左边缘 = 底部按钮').toBe(e.btn.left);
      expect(e.body.right, '5c 正文右边缘 = 底部按钮').toBe(e.btn.right);
    });
  });
}
