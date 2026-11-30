// QA 回归用例：SEC-01（Chromium 补充，在线场景）。用 context.route 给 /api/ 返回标记响应：
// SW 没接管时导航会走到网络，被 route 截住并返回标记；被 NavigationRoute 接管时拿到的是缓存的 index.html。
import { preflight } from './env';
import { expect, test } from '@playwright/test';
import { API_PATHS, isAppShell, swReady } from './sec01-shared';

test.beforeAll(() => preflight());

const MARK = 'QA-SEC01-NETWORK-RESPONSE';

for (const p of API_PATHS) {
  test(`SEC-01 Chromium：SW 激活后在线导航 ${p} 应走网络（拿到网络响应）`, async ({ page, context }, info) => {
    await context.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'text/plain', body: MARK }));
    await swReady(page);
    const res = await page.goto(p);
    const body = (await page.textContent('body').catch(() => '')) ?? '';
    const shell = await isAppShell(page);
    info.annotations.push({
      type: 'result',
      description: `fromServiceWorker=${res?.fromServiceWorker()}；appShell=${shell}；body=${body.slice(0, 40)}`,
    });
    expect(shell, `${p} 被 SW 替换成了 App 页面`).toBe(false);
    expect(body).toContain(MARK);
  });
}
