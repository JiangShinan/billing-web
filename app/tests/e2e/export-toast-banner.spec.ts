// fix/export-toast-clear：带更新提示条时，导出页分享被拒后「重试分享 JSON」在三机型上不被 toast 挡住。
// 提示条要真的出现：先装 e2e-v1（SW 接管），再部署 e2e-v2，切回前台弹提示条（同 sw-update.spec）。
// 构建由 sw-update.setup.ts 完成，所以本文件只在 sw-update-webkit / sw-update-chromium 两个项目里跑。
import { expect, test, type Page } from '@playwright/test';
import { startDeployServer, type DeployServer } from './helpers/deploy-server';

let server: DeployServer;
test.beforeEach(async () => {
  server = await startDeployServer('e2e-v1');
});
test.afterEach(async () => {
  await server.close();
});

async function seed(page: Page, n: number) {
  await page.evaluate(async (count) => {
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
    const st = tx.objectStore('transactions');
    const base = Date.parse('2026-11-01T00:00:00+08:00');
    for (let i = 0; i < count; i++)
      st.put({
        id: `01E2EEXP${String(i).padStart(18, '0')}`,
        type: 'expense',
        amount_cents: 100 + i,
        category_id: 'cat_exp_food',
        occurred_at: base + i * 60_000,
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
        created_at: base,
        updated_at: base,
        deleted_at: null,
        device_id: 'E2E',
      });
    await new Promise((res) => (tx.oncomplete = res));
    db.close();
  }, n);
}

/** 与 export.spec.ts 的 retryClearance 相同：44×44 中心方块 elementFromPoint 命中比例 + 与 toast 的重叠面积。 */
async function retryClearance(page: Page) {
  return page.getByTestId('export-retry').evaluate((el) => {
    const r = el.getBoundingClientRect();
    const toast = document.querySelector('[data-testid="toast"]')?.getBoundingClientRect();
    const hit = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
      const t = document.elementFromPoint(x, y);
      return !!t && (t === el || el.contains(t));
    };
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let ok = 0;
    let total = 0;
    for (let dx = -21; dx <= 21; dx += 2) {
      for (let dy = -21; dy <= 21; dy += 2) {
        total++;
        if (hit(cx + dx, cy + dy)) ok++;
      }
    }
    const overlap = toast
      ? Math.max(0, Math.min(r.right, toast.right) - Math.max(r.left, toast.left)) *
        Math.max(0, Math.min(r.bottom, toast.bottom) - Math.max(r.top, toast.top))
      : 0;
    const banner = document.querySelector('[data-testid="update-banner"]')?.getBoundingClientRect();
    return {
      w: r.width,
      h: r.height,
      hit: ok,
      total,
      overlap,
      covered: !hit(cx, cy),
      bannerH: banner ? banner.height : 0,
    };
  });
}

for (const size of [
  { name: 'SE', width: 375, height: 667 },
  { name: 'iPhone14', width: 390, height: 844 },
  { name: '15PM', width: 430, height: 932 },
]) {
  test(`带更新提示条：分享被拒后「重试分享 JSON」在 ${size.name} 上不被 toast 挡住，44×44 热区点得到`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.clock.setFixedTime(new Date('2026-11-30T12:30:00+08:00'));
    await page.addInitScript(() => {
      const w = window as unknown as { __n: number };
      w.__n = 0;
      Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 });
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async () => {
          if (w.__n++ === 0) throw new DOMException('模拟', 'NotAllowedError');
        },
      });
    });
    await page.goto(server.url + '/');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await expect(page.getByRole('heading', { name: /十一月/ })).toBeVisible();
    await seed(page, 3);
    await page.waitForTimeout(1000);
    server.deploy('e2e-v2');
    await page.evaluate(() => {
      const set = (v: string) => Object.defineProperty(document, 'visibilityState', { value: v, configurable: true });
      set('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      set('visible');
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(page.getByTestId('update-banner')).toBeVisible({ timeout: 8000 });

    await page.getByRole('button', { name: '我的' }).click();
    await page.getByRole('button', { name: '全部导出' }).click();
    await expect(page.getByRole('heading', { level: 1, name: '导出' })).toBeVisible();
    await page.getByTestId('export-json').check();
    await page.getByTestId('export-generate').click();
    await expect(page.getByTestId('export-status')).toContainText('文件已生成', { timeout: 15_000 });
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-share').click()]);
    expect(dl.suggestedFilename()).toBe('jizhang-export-20261130.json');
    await expect(page.getByTestId('toast')).toContainText('分享未完成，已改为下载 JSON');
    await expect(page.getByTestId('export-retry')).toBeVisible();
    // toast 入场动画（220ms）结束、滚动补位完成后再量；高负载下动画可能晚开始，所以等到「不再与 toast 重叠」或超时再取最终值
    await expect
      .poll(async () => (await retryClearance(page)).overlap, { timeout: 3000 })
      .toBe(0)
      .catch(() => {});
    const g = await retryClearance(page);
    expect(g.bannerH, `${size.name} 提示条仍在（导出页盖在上面）`).toBeGreaterThan(1);
    expect(g.w, `${size.name} 宽`).toBeGreaterThanOrEqual(44);
    expect(g.h, `${size.name} 高`).toBeGreaterThanOrEqual(44);
    expect(g.covered, `${size.name} 中心被挡`).toBe(false);
    expect(g.overlap, `${size.name} 与 toast 重叠面积`).toBe(0);
    expect(g.hit, `${size.name}：44×44 里 ${g.total - g.hit}/${g.total} 个点没命中`).toBe(g.total);
    // 真点一次：重试分享成功
    await page.getByTestId('export-retry').click();
    await expect(page.getByTestId('toast')).toHaveText(/已导出 JSON/);
    await expect(page.getByTestId('export-retry')).toHaveCount(0);
  });
}
