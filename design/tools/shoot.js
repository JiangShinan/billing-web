const { chromium } = require('playwright-core');
const path = require('path');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'zh-CN' });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.error('PAGEERR', e.message));
  const styles = process.argv.slice(2).length ? process.argv.slice(2) : ['A', 'B', 'C'];
  const dir = path.resolve(__dirname, '../mockups');
  for (const s of styles) for (const sc of ['home', 'add', 'stats', 'budget']) {
    await page.goto(`file://${dir}/style-${s}.html?s=${sc}`);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${dir}/screens/${s}-${sc}.png` });
  }
  await browser.close();
})();
