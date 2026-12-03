// 每月导出备份提醒（v1.0 范围 ②）：只在「我的」一条轻提示，可关掉，本月导出过 JSON 就不再提。合成数据，WebKit iPhone 14。
import { expect, test, type Page } from '@playwright/test';

const NOW = new Date('2026-11-30T12:30:00+08:00');

async function seedAt(page: Page, occurred: string) {
  await page.evaluate(async (iso) => {
    const db = await new Promise<IDBDatabase>((res) => {
      const r = indexedDB.open('jizhang');
      r.onsuccess = () => res(r.result);
    });
    const tx = db.transaction('transactions', 'readwrite');
    const t = Date.parse(iso);
    tx.objectStore('transactions').put({
      id: `01E2EREM${String(t).padStart(18, '0')}`,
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
async function start(page: Page, occurred: string) {
  await page.clock.setFixedTime(NOW);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: undefined });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
  await seedAt(page, occurred);
}
const me = (page: Page) =>
  page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '我的' }).click();
const reminder = (page: Page) => page.getByTestId('backup-reminder');
async function exportAs(page: Page, ext: 'json' | 'csv') {
  await page.getByRole('button', { name: '全部导出' }).click();
  await page.getByTestId(`export-${ext}`).check();
  await page.getByTestId('export-generate').click();
  await expect(page.getByTestId('export-status')).toContainText('文件已生成');
  await Promise.all([page.waitForEvent('download'), page.getByTestId('export-share').click()]);
  await expect(page.getByTestId('toast')).toContainText(`已开始下载 ${ext.toUpperCase()}`);
  await page.getByRole('button', { name: '返回我的' }).click();
}

test('本月没导出过 → 「我的」有轻提示（明细页没有、不弹窗）；「本月不再提醒」后本月不再出现，下个月再出现', async ({
  page,
}) => {
  await start(page, '2026-11-01T09:00:00+08:00');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(reminder(page)).toHaveCount(0);
  await me(page);
  await expect(reminder(page)).toContainText('这个月还没备份');
  await reminder(page).getByRole('button', { name: '本月不再提醒' }).click();
  await expect(reminder(page)).toHaveCount(0);
  await page.reload();
  await me(page);
  await expect(page.getByTestId('me-count')).toHaveText('1');
  await expect(reminder(page)).toHaveCount(0);
  await page.clock.setFixedTime(new Date('2026-12-02T09:00:00+08:00'));
  await page.reload();
  await me(page);
  await expect(reminder(page)).toBeVisible();
});

test('导出 CSV 不算备份；导出 JSON 后本月不再提醒；「去备份」打开导出页并选中 JSON', async ({ page }) => {
  await start(page, '2026-11-01T09:00:00+08:00');
  await me(page);
  await expect(reminder(page)).toBeVisible();
  await exportAs(page, 'csv');
  await expect(reminder(page)).toBeVisible();
  await reminder(page).getByRole('button', { name: '去备份' }).click();
  await expect(page.getByTestId('export-json')).toBeChecked();
  await page.getByRole('button', { name: '返回我的' }).click();
  await exportAs(page, 'json');
  await expect(reminder(page)).toHaveCount(0);
});

test('「每月备份提醒」开关可以彻底关掉，再打开恢复', async ({ page }) => {
  await start(page, '2026-11-01T09:00:00+08:00');
  await me(page);
  const sw = page.getByRole('switch', { name: '每月备份提醒' });
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', 'false');
  await expect(reminder(page)).toHaveCount(0);
  await sw.click();
  await expect(reminder(page)).toBeVisible();
});

test('新用户：最早一笔在 7 天内，不提醒', async ({ page }) => {
  await start(page, '2026-11-28T09:00:00+08:00');
  await me(page);
  await expect(page.getByTestId('me-count')).toHaveText('1');
  await expect(reminder(page)).toHaveCount(0);
});
