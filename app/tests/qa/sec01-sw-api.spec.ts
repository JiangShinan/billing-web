// QA 回归用例：SEC-01 Service Worker 不得把 /api/* 的整页导航替换成 index.html（docs/security-review-iter1.md，012d803）。
// c087b9a（F2）已修：navigateFallbackDenylist [/^\/api\//]。原按预期失败的标记已去掉，用例必须通过。
import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { QA_DIST, preflight } from './env';
import { API_PATHS, isAppShell, swReady } from './sec01-shared';

test.beforeAll(() => preflight({ distFile: 'sw.js' }));

test.describe('SEC-01 SW 不接管 /api/ 导航', () => {
  test('SEC-01 静态：构建出的 sw.js 的 NavigationRoute 带 /api/ denylist', async ({}, info) => {
    test.skip(info.project.name !== 'iphone14-webkit', '静态断言只跑一次');
    const sw = fs.readFileSync(path.join(QA_DIST, 'sw.js'), 'utf8');
    expect(sw).toMatch(
      /NavigationRoute\([^)]*createHandlerBoundToURL\([^)]*\)\s*,\s*\{[^}]*denylist\s*:\s*\[[^\]]*api/,
    );
  });

  for (const p of API_PATHS) {
    test(`SEC-01 WebKit：SW 激活后离线导航 ${p} 不应得到 App 的 index.html`, async ({ page, context }, info) => {
      test.skip(!['iphone13-webkit', 'iphone14-webkit'].includes(info.project.name));
      await swReady(page);
      // 断网：如果 SW 没接管这个导航，请求会走网络并失败；如果被 NavigationRoute 接管，会拿到缓存的 index.html
      await context.setOffline(true);
      // 注意：导航失败时 WebKit 会停在上一页（App 首页），所以不能只看“当前页是不是 App”，要看这次导航本身
      let fromSW = false;
      const err = await page
        .goto(p, { timeout: 10_000 })
        .then((r) => {
          fromSW = r?.fromServiceWorker() ?? false;
          return '';
        })
        .catch((e: Error) => e.message.split('\n')[0]!);
      const onApi = new URL(page.url()).pathname === new URL(p, 'http://x').pathname;
      const shell = onApi && (await isAppShell(page));
      info.annotations.push({
        type: 'result',
        description: `navError=${err || '无'}；fromSW=${fromSW}；url=${page.url()}；apiPageIsAppShell=${shell}`,
      });
      expect(fromSW, `${p} 的导航由 SW 应答`).toBe(false);
      expect(shell, `${p} 被 SW 替换成了 App 页面`).toBe(false);
    });
  }
});
