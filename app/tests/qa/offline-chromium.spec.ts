// QA：US-02 离线（Chromium 补充：Service Worker + setOffline）。含“重启浏览器”与离线浏览“我的”页。
import { chromium, expect, test } from '@playwright/test';
import { EVID, keys } from './helpers';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('TC-02-1/2 离线：刷新可用、记账、浏览各 Tab、关闭浏览器离线重开记录仍在', async ({}, info) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jz-qa-off-'));
  const opts = { channel: 'chrome', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' } as const;
  let ctx = await chromium.launchPersistentContext(dir, opts);
  let page = ctx.pages()[0] ?? await ctx.newPage();
  await page.goto((process.env.QA_BASE_URL ?? 'http://127.0.0.1:4173') + '/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.waitForTimeout(1500); // 试用指南：首次在线停留，让预缓存完成
  await ctx.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: /月/ })).toBeVisible();
  await page.getByTestId('fab').click();
  await keys(page, '35');
  await page.locator('.cat', { hasText: '餐饮' }).click();
  await expect(page.getByTestId('sheet')).toBeHidden();
  await page.getByTestId('fab').click();
  await page.getByRole('button', { name: '收入' }).click();
  await keys(page, '100');
  await page.locator('.cat', { hasText: '报销' }).click();
  await expect(page.getByTestId('tx-row')).toHaveCount(2);
  await page.screenshot({ path: path.join(EVID, 'chromium-offline-ledger.png') });
  for (const t of ['统计', '预算', '我的']) await page.getByRole('button', { name: t, exact: true }).click();
  await expect(page.getByTestId('me-count')).toHaveText('2');
  await page.getByRole('button', { name: '明细' }).click();
  await page.reload();
  await expect(page.getByTestId('tx-row')).toHaveCount(2);
  expect(await page.evaluate(() => document.fonts.check('700 20px "JZ Serif"'))).toBe(true);
  await ctx.close();

  // 模拟“杀掉后台再打开”：关闭整个浏览器后，仍离线，重新打开
  ctx = await chromium.launchPersistentContext(dir, { ...opts, offline: true });
  page = ctx.pages()[0] ?? await ctx.newPage();
  await page.goto((process.env.QA_BASE_URL ?? 'http://127.0.0.1:4173') + '/');
  await expect(page.getByTestId('tx-row')).toHaveCount(2);
  await expect(page.getByTestId('sum-expense')).toHaveText('¥35.00');
  await expect(page.getByTestId('sum-balance')).toHaveText('¥65.00');
  await page.screenshot({ path: path.join(EVID, 'chromium-offline-after-restart.png') });
  await ctx.close();
  fs.rmSync(dir, { recursive: true, force: true });
  info.annotations.push({ type: 'result', description: '离线刷新、记账、浏览、浏览器重启后数据均正常' });
});
