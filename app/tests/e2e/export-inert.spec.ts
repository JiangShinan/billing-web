// 导出页打开时外壳（提示条、页面、Dock）inert，Tab 不能逃到页外；关闭后 inert 去掉，焦点回到「全部导出」。
import { expect, test, type Page } from '@playwright/test';

async function openExport(page: Page) {
  await page.clock.setFixedTime(new Date('2026-11-30T12:30:00+08:00'));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '我的' }).click();
  await page.getByTestId('export-all').click();
  await expect(page.getByTestId('export-page')).toBeVisible();
}

/** 导出页里此时可 Tab 到的控件（单选组只计入当前选中的那一个） */
const tabbablesInPage = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector('[data-testid="export-page"]');
    if (!root) return [];
    const sel =
      'button:not([disabled]), [href], input:not([disabled]):not([tabindex="-1"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return [...root.querySelectorAll<HTMLElement>(sel)]
      .filter((el) => {
        if (el instanceof HTMLInputElement && el.type === 'radio' && !el.checked) return false;
        const r = el.getBoundingClientRect();
        const st = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && st.visibility !== 'hidden' && st.display !== 'none';
      })
      .map(
        (el) =>
          el.getAttribute('aria-label') ||
          el.getAttribute('data-testid') ||
          el.textContent?.trim().slice(0, 24) ||
          el.tagName,
      );
  });

const focusInfo = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    const dialog = document.querySelector('[data-testid="export-page"]');
    return {
      inside: !!el && !!dialog && dialog.contains(el),
      name:
        el?.getAttribute('aria-label') ||
        el?.getAttribute('data-testid') ||
        el?.textContent?.trim().slice(0, 24) ||
        el?.tagName,
    };
  });

test('导出页打开时 Tab 一整圈都在页内，外壳和提示条 inert；关闭后焦点回「全部导出」', async ({ page }) => {
  await openExport(page);

  const shell = await page.evaluate(() => {
    const app = document.querySelector('.app') as HTMLElement | null;
    const banner = document.querySelector('[data-testid="update-banner"]');
    const dock = document.querySelector('.dock');
    const pageEl = document.querySelector('[data-testid="export-page"]');
    return {
      appInert: !!app?.inert,
      pageOutsideApp: !!pageEl && !app?.contains(pageEl),
      dockInert: !!dock && !!dock.closest('[inert]'),
      // 提示条是外壳的子节点；没部署新版本时不渲染，只要在的话必须落在 inert 子树里
      bannerInert: !banner || !!banner.closest('[inert]'),
    };
  });
  expect(shell.appInert, '外壳 .app 带 inert').toBe(true);
  expect(shell.pageOutsideApp, '导出页不在外壳里（不受 inert 影响）').toBe(true);
  expect(shell.dockInert, 'Dock 在 inert 子树里').toBe(true);
  expect(shell.bannerInert, '提示条若在则落在 inert 子树里').toBe(true);

  const names = await tabbablesInPage(page);
  expect(names.length, '导出页里至少有返回键和主按钮').toBeGreaterThanOrEqual(2);

  // 打开后焦点在「返回我的」
  await expect(page.getByRole('button', { name: '返回我的' })).toBeFocused();

  // 连按 Tab 一整圈：每一跳都在导出页内，第 N 次回到起点
  const first = await focusInfo(page);
  for (let i = 0; i < names.length; i++) {
    await page.keyboard.press('Tab');
    const now = await focusInfo(page);
    expect(now.inside, `第 ${i + 1} 次 Tab 后焦点仍在导出页内（落到「${now.name}」）`).toBe(true);
  }
  const back = await focusInfo(page);
  expect(back.name, '一整圈后焦点回到起点').toBe(first.name);
  expect(back.inside).toBe(true);

  await page.getByRole('button', { name: '返回我的' }).click();
  await expect(page.getByTestId('export-page')).toHaveCount(0);
  await expect.poll(() => page.locator('.app').evaluate((el) => (el as HTMLElement).inert)).toBe(false);
  await expect(page.getByTestId('export-all')).toBeFocused();
});
