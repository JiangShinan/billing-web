// 离线（context.setOffline）：首次联网加载、Service Worker 接管后断网，刷新能打开、能记账、刷新后还在。
import { expect, keys, tab, test } from './fixtures';

test('断网后刷新、记账、再刷新', async ({ app, context }) => {
  await app.evaluate(() => navigator.serviceWorker.ready);
  await app.reload();
  await expect.poll(() => app.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 10_000 }).toBe(true);
  await context.setOffline(true);
  await app.reload();
  await expect(app.getByRole('heading', { level: 1, name: /十一月/ })).toBeVisible();
  // 确认真断网：不在预缓存里的地址必须失败
  const probe = await app.evaluate(() =>
    fetch('/qa-offline-probe.json?' + Math.random()).then(
      (r) => `status ${r.status}`,
      () => 'rejected',
    ),
  );
  expect(probe).toBe('rejected');
  await app.getByTestId('fab').click();
  await keys(app, '35');
  await app.locator('.cat').first().click();
  await expect(app.getByTestId('tx-row').first()).toContainText('−35.00');
  await app.reload();
  await expect(app.getByTestId('tx-row').first()).toContainText('−35.00');
  await tab(app, '我的');
  await expect(app.getByTestId('me-count')).toHaveText('1');
  await context.setOffline(false);
});

test('断网时 /api/* 不被 SW 当成页面返回（SEC-01）', async ({ app, context }) => {
  await app.evaluate(() => navigator.serviceWorker.ready);
  await app.reload();
  await expect.poll(() => app.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 10_000 }).toBe(true);
  await context.setOffline(true);
  const r = await app.evaluate(() =>
    fetch('/api/v1/sync/pull', { headers: { accept: 'text/html' } }).then(
      async (x) => `${x.status} ${(await x.text()).includes('<html') ? 'html' : 'other'}`,
      () => 'rejected',
    ),
  );
  expect(r).not.toMatch(/html$/);
  await context.setOffline(false);
});
