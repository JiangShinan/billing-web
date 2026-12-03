// 旧版（当前 main 构建）截图：WebKit iPhone 14，390x844@2x，固定时钟 2026-12-03 11:30（UTC+8）
import { webkit, devices } from '/workspace/jizhang/app/node_modules/@playwright/test/index.mjs';
const out = new URL('../assets/old/', import.meta.url).pathname;
import { mkdirSync } from 'node:fs'; mkdirSync(out, { recursive: true });
const b = await webkit.launch();
const mk = async () => {
  const ctx = await b.newContext({ ...devices['iPhone 14'], viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', serviceWorkers: 'block' });
  const p = await ctx.newPage(); await p.clock.setFixedTime(new Date('2026-12-03T11:30:00+08:00'));
  await p.goto('http://127.0.0.1:4590/'); await p.getByRole('heading', { level: 1 }).waitFor(); return p;
};
let p = await mk();
await p.screenshot({ path: out + 'ledger-empty.png' });
await p.getByRole('button', { name: '我的' }).click();
await p.getByTestId('import-json').setInputFiles('/tmp/jz-redesign-demo.json');
await p.getByTestId('toast').waitFor();
await p.getByRole('button', { name: '明细' }).click(); await p.waitForTimeout(2800);
await p.screenshot({ path: out + 'ledger.png' });
await p.getByTestId('fab').click(); await p.waitForTimeout(600);
for (const k of ['3','8','.','5']) await p.locator(`[data-key="${k}"]`).click();
await p.waitForTimeout(400); await p.screenshot({ path: out + 'record.png' });
await p.keyboard.press('Escape'); await p.reload(); await p.getByRole('heading', { level: 1 }).waitFor();
await p.getByRole('button', { name: '统计' }).click(); await p.waitForTimeout(500);
await p.screenshot({ path: out + 'stats-coming-soon.png' });
await b.close();
