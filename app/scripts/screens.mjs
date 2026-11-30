// 真实运行截图：WebKit，390×844 @2x，用示例数据（tests/fixtures/demo.json）
import { webkit } from '@playwright/test';
import { mkdirSync } from 'node:fs';
const out = process.argv[2] ?? '../design/m3-screens';
const base = process.argv[3] ?? 'http://127.0.0.1:4173';
mkdirSync(out, { recursive: true });
const browser = await webkit.launch();
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: 'zh-CN',
  timezoneId: 'Asia/Shanghai',
});
const page = await ctx.newPage();
await page.clock.setFixedTime(new Date('2026-11-30T12:40:00+08:00'));
await page.goto(base);
await page.getByTestId('empty').waitFor();
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: `${out}/0-empty.png` });
await page.getByRole('button', { name: '我的' }).click();
await page.getByTestId('import-json').setInputFiles('tests/fixtures/demo.json');
await page.getByTestId('toast').waitFor();
await page.waitForTimeout(5200);
await page.screenshot({ path: `${out}/3-me.png` });
await page.getByRole('button', { name: '明细' }).click();
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: `${out}/1-ledger.png` });
await page.getByTestId('fab').click();
for (const k of '28+8.5') await page.locator(`[data-key="${k}"]`).click();
await page.locator('.cat', { hasText: '餐饮' }).first().click({ trial: true });
await page.getByRole('textbox', { name: '备注' }).fill('示例·牛肉面加蛋');
await page.locator('.amt').click();
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/2-record.png` });
await page.locator('[data-key="done"]').click();
await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/4-saved-toast.png` });
await browser.close();
console.log('ok');
