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

/** 指定对话框里此时可 Tab 到的控件（单选组只计入当前选中的那一个） */
const tabbablesIn = (page: Page, testId: string) =>
  page.evaluate((id) => {
    const root = document.querySelector(`[data-testid="${id}"]`);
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
  }, testId);

const focusInfo = (page: Page, testId = 'export-page') =>
  page.evaluate((id) => {
    const el = document.activeElement as HTMLElement | null;
    const dialog = document.querySelector(`[data-testid="${id}"]`);
    return {
      inside: !!el && !!dialog && dialog.contains(el),
      name:
        el?.getAttribute('aria-label') ||
        el?.getAttribute('data-testid') ||
        el?.textContent?.trim().slice(0, 24) ||
        el?.tagName,
    };
  }, testId);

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

  const names = await tabbablesIn(page, 'export-page');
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

async function seedTx(page: Page, occurred: string) {
  await page.evaluate(async (iso) => {
    const open = () =>
      new Promise<IDBDatabase>((res) => {
        const r = indexedDB.open('jizhang');
        r.onsuccess = () => res(r.result);
      });
    let db = await open();
    for (let i = 0; i < 100 && !db.objectStoreNames.contains('transactions'); i++) {
      db.close();
      await new Promise((r) => setTimeout(r, 50));
      db = await open();
    }
    const tx = db.transaction('transactions', 'readwrite');
    const t = Date.parse(iso);
    tx.objectStore('transactions').put({
      id: `01E2EINERT${String(t).padStart(16, '0')}`,
      type: 'expense',
      amount_cents: 1200,
      category_id: 'cat_exp_food',
      occurred_at: t,
      note: '合成',
      channel: null,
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
    await new Promise((res) => (tx.oncomplete = res));
    db.close();
  }, occurred);
}

test('从「去备份」打开再关闭，焦点回到「去备份」', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-30T12:30:00+08:00'));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
  await seedTx(page, '2026-11-01T09:00:00+08:00');
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '我的' }).click();
  const goBackup = page.getByTestId('backup-reminder').getByRole('button', { name: '去备份' });
  await expect(goBackup).toBeVisible();
  await goBackup.click();
  await expect(page.getByTestId('export-page')).toBeVisible();
  await page.getByRole('button', { name: '返回我的' }).click();
  await expect(page.getByTestId('export-page')).toHaveCount(0);
  await expect(goBackup).toBeFocused();
});

test('5f 打开时 Tab 圈在页内、导出页 inert；关闭后焦点回到触发按钮，toast 不受 inert 影响', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __clip: string[] };
    w.__clip = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (s: string) => void w.__clip.push(s) },
    });
  });
  await page.clock.setFixedTime(new Date('2026-11-30T12:30:00+08:00'));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
  await seedTx(page, '2026-11-20T09:00:00+08:00');
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '我的' }).click();
  await page.getByTestId('export-all').click();
  await expect(page.getByTestId('export-page')).toBeVisible();
  await page.getByTestId('export-generate').click();
  await expect(page.getByTestId('export-status')).toContainText('文件已生成', { timeout: 15_000 });
  const entry = page.getByTestId('export-preview-entry');
  await entry.click();
  const preview = page.getByTestId('export-preview');
  await expect(preview).toBeVisible();

  const inert = await page.evaluate(() => {
    const pageEl = document.querySelector('[data-testid="export-page"]') as HTMLElement | null;
    const previewEl = document.querySelector('[data-testid="export-preview"]');
    return {
      pageInert: !!pageEl?.inert,
      previewOutside: !!previewEl && !pageEl?.contains(previewEl),
    };
  });
  expect(inert.pageInert, '5f 打开时导出页带 inert').toBe(true);
  expect(inert.previewOutside, '5f 不在导出页里（不受 inert 影响）').toBe(true);

  await expect(page.getByRole('button', { name: '关闭' })).toBeFocused();
  const names = await tabbablesIn(page, 'export-preview');
  expect(names.length, '5f 里至少有关闭和复制全部').toBeGreaterThanOrEqual(2);
  const first = await focusInfo(page, 'export-preview');
  for (let i = 0; i < names.length; i++) {
    await page.keyboard.press('Tab');
    const now = await focusInfo(page, 'export-preview');
    expect(now.inside, `第 ${i + 1} 次 Tab 后焦点仍在 5f 内（落到「${now.name}」）`).toBe(true);
  }
  const back = await focusInfo(page, 'export-preview');
  expect(back.name, '一整圈后焦点回到起点').toBe(first.name);

  await page.getByRole('button', { name: '复制全部' }).click();
  const toast = page.getByTestId('toast');
  await expect(toast).toBeVisible();
  expect(await toast.evaluate((el) => !el.closest('[inert]')), 'toast 不在 inert 子树里，能看见也能点').toBe(true);

  await page.getByRole('button', { name: '关闭' }).click();
  await expect(preview).toHaveCount(0);
  await expect
    .poll(() => page.locator('[data-testid=export-page]').evaluate((el) => (el as HTMLElement).inert))
    .toBe(false);
  await expect(entry).toBeFocused();
});
