// 全屏导出页（design-system §3A.8 第 3 步，高保真 5f / 5g；feat/export-page）。合成数据，WebKit iPhone 14。
import { expect, test, type Page } from '@playwright/test';

const NOW = new Date('2026-11-30T12:30:00+08:00');
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await page.addInitScript(() => {
    const w = window as unknown as { __clip: string[]; __clipFail?: boolean };
    w.__clip = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (s: string) => {
          if (w.__clipFail) throw new DOMException('denied', 'NotAllowedError');
          w.__clip.push(s);
        },
      },
    });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
});

async function recordOne(page: Page, amount: string, cat: string) {
  await expect(page.getByTestId('fab')).toBeEnabled();
  await page.getByTestId('fab').click();
  await expect(page.getByTestId('sheet')).toBeVisible();
  for (const k of amount) await page.locator(`[data-key="${k}"]`).click();
  await page.locator('.cat', { hasText: cat }).click();
  await expect(page.getByTestId('sheet')).toBeHidden();
}
async function openPreview(page: Page, ext: 'json' | 'csv' = 'json') {
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '我的' }).click();
  await page.getByRole('button', { name: '全部导出' }).click();
  // 生成前没有入口（§3A.8：生成中或未生成时不显示）
  await expect(page.getByRole('button', { name: '下载没反应？查看并复制内容' })).toHaveCount(0);
  await page.getByTestId(`export-${ext}`).check();
  await page.getByTestId('export-generate').click();
  await expect(page.getByTestId('export-status')).toContainText('文件已生成');
  await page.getByRole('button', { name: '下载没反应？查看并复制内容' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '导出数据' })).toBeVisible();
}
const shown = (page: Page) => page.getByTestId('export-preview-text').evaluate((e) => e.textContent ?? '');

test('入口只在文件生成后出现；打开后盖住 Dock，CSV 内容逐字节一致（BOM + CRLF），复制全部', async ({ page }) => {
  await recordOne(page, '12', '餐饮');
  await openPreview(page);
  // 打开时的格式 = 导出页选中的格式
  expect(JSON.parse(await shown(page)).app).toBe('jizhang');
  await page.getByRole('button', { name: 'CSV', exact: true }).click();
  const csv = await shown(page);
  expect(csv.startsWith('\uFEFF')).toBe(true);
  expect(csv).toContain('\r\n');
  await expect(page.getByRole('textbox', { name: '导出内容，共 1 条' })).toBeVisible();
  // Dock 被全屏页盖住：Dock 位置点到的是导出页
  const covered = await page.evaluate(() => {
    const r = document.querySelector('.dock')!.getBoundingClientRect();
    return !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.xp');
  });
  expect(covered).toBe(true);
  await page.getByRole('button', { name: '复制全部' }).click();
  await expect(page.getByTestId('toast')).toContainText('已复制全部（1 条）');
  expect(await page.evaluate(() => (window as unknown as { __clip: string[] }).__clip)).toEqual([csv]);
  // Escape 先关全屏导出页，回到导出页；再按一次回到「我的」
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('export-preview')).toHaveCount(0);
  await expect(page.getByTestId('export-page')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('export-page')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: '我的' })).toBeVisible();
});

test('导出页选 CSV → 全屏导出页默认 CSV；剪贴板不可用 → 全选并提示长按拷贝', async ({ page }) => {
  await recordOne(page, '8', '交通');
  await openPreview(page, 'csv');
  await expect(page.getByRole('button', { name: 'CSV', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => ((window as unknown as { __clipFail: boolean }).__clipFail = true));
  await page.getByRole('button', { name: '复制全部' }).click();
  await expect(page.getByTestId('toast')).toContainText('已全选内容');
  const sel = await page.evaluate(() => window.getSelection()?.toString().length ?? 0);
  expect(sel).toBeGreaterThan(10);
});
