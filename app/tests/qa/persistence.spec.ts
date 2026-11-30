// QA：IndexedDB 持久化——刷新、关闭整个 WebKit 浏览器再启动（同一用户数据目录）后数据仍在。
import { devices, expect, test, webkit } from '@playwright/test';
import { EVID, keys } from './helpers';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('TC-PER-1 WebKit：记 3 笔 → 刷新 → 关闭浏览器 → 重新启动，记录与合计不变', async ({}, info) => {
  test.skip(info.project.name !== 'iphone13-webkit');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jz-qa-wk-'));
  const { defaultBrowserType: _d, ...iphone } = devices['iPhone 13'];
  const opts = { ...iphone, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' };
  let ctx = await webkit.launchPersistentContext(dir, opts);
  let page = ctx.pages()[0] ?? await ctx.newPage();
  await page.goto((process.env.QA_BASE_URL ?? 'http://127.0.0.1:4173') + '/');
  for (const [a, c] of [['12', '餐饮'], ['8.5', '交通'], ['0.01', '日用']] as const) {
    await page.getByTestId('fab').click();
    await keys(page, a);
    await page.locator('.cat', { hasText: c }).click();
    await expect(page.getByTestId('sheet')).toBeHidden();
  }
  await expect(page.getByTestId('sum-expense')).toHaveText('¥20.51');
  await page.reload();
  await expect(page.getByTestId('tx-row')).toHaveCount(3);
  await ctx.close();

  ctx = await webkit.launchPersistentContext(dir, opts);
  page = ctx.pages()[0] ?? await ctx.newPage();
  await page.goto((process.env.QA_BASE_URL ?? 'http://127.0.0.1:4173') + '/');
  await expect(page.getByTestId('tx-row')).toHaveCount(3);
  await expect(page.getByTestId('sum-expense')).toHaveText('¥20.51');
  await page.screenshot({ path: path.join(EVID, 'iphone13-webkit-after-browser-restart.png') });
  await ctx.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
