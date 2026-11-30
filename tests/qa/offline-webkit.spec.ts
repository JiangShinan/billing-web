// QA：US-02 离线（先在 WebKit 上试，记录引擎限制）
import { expect, test } from '@playwright/test';
import { EVID, keys } from './helpers';
import path from 'node:path';

test('TC-02-1 WebKit：首次联网加载 → setOffline(true) → 刷新/记账/浏览', async ({ page, context }, info) => {
  await page.goto('/');
  const sw = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return 'no-sw-api';
    const r = await Promise.race([navigator.serviceWorker.ready.then(() => 'ready'), new Promise((res) => setTimeout(() => res('timeout'), 8000))]);
    return r as string;
  });
  info.annotations.push({ type: 'sw', description: sw });
  test.skip(sw !== 'ready', `WebKit 下 Service Worker 不可用：${sw}`);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 8000 }).toBe(true);
  await context.setOffline(true);
  let reloadErr = '';
  try { await page.reload({ timeout: 10000 }); } catch (e) { reloadErr = String(e).split('\n')[0]!; }
  info.annotations.push({ type: 'offline-reload', description: reloadErr || 'ok' });
  await page.screenshot({ path: path.join(EVID, `${info.project.name}-offline-webkit.png`) });
  test.skip(!!reloadErr, `WebKit setOffline 后刷新失败：${reloadErr}`);
  await expect(page.getByRole('heading', { level: 1, name: /月/ })).toBeVisible();
  // 确认真的断网了：请求一个不在预缓存里的地址必须失败
  const probe = await page.evaluate(() => fetch('/qa-offline-probe.json?' + Date.now()).then((r) => `status ${r.status}`, (e) => `rejected ${e}`));
  info.annotations.push({ type: 'offline-probe', description: probe });
  expect(probe).toMatch(/^rejected/);
  await page.getByTestId('fab').click();
  await keys(page, '35');
  await page.locator('.cat').first().click();
  await expect(page.getByTestId('tx-row').first()).toContainText('−35.00');
  await page.reload();
  await expect(page.getByTestId('tx-row').first()).toContainText('−35.00');
  await page.getByRole('button', { name: '我的' }).click();
  await expect(page.getByTestId('me-count')).toHaveText('1');
  await page.screenshot({ path: path.join(EVID, `${info.project.name}-offline-me.png`) });
});
