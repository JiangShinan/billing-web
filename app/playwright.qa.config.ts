// QA（M3 独立验收）专用 Playwright 配置：不改动开发的 playwright.config.ts。
// 运行：npx playwright test -c playwright.qa.config.ts
import { defineConfig, devices } from '@playwright/test';
import { BASE, QA_PORT } from './tests/qa/env';

const base = { locale: 'zh-CN', timezoneId: 'Asia/Shanghai', baseURL: BASE, trace: 'retain-on-failure' as const };
export default defineConfig({
  testDir: 'tests/qa',
  outputDir: 'test-results/qa',
  fullyParallel: true,
  reporter: [['list'], ['json', { outputFile: 'test-results/qa/results.json' }]],
  use: base,
  // 设置 QA_BASE_URL 时使用外部已启动的被测构建，不再自启 preview；否则在 QA_PORT（默认 4300）起 vite preview，已在跑就复用
  webServer: process.env.QA_BASE_URL
    ? undefined
    : {
        command: `npx vite preview --host 127.0.0.1 --port ${QA_PORT} --strictPort`,
        url: BASE,
        reuseExistingServer: true,
      },
  projects: [
    // iPhone 13：Safari 网页内视口 390×664（未安装、带地址栏，最挤的情况）
    {
      name: 'iphone13-webkit',
      use: { ...devices['iPhone 13'] },
      testIgnore: /(offline-chromium|sec01-sw-api-chromium|upgrade\.spec)/,
    },
    // iPhone 14：主屏全屏（standalone）视口 390×844（以后 pnpm e2e:iphone 的主力机型）
    {
      name: 'iphone14-webkit',
      use: { ...devices['iPhone 14'], viewport: { width: 390, height: 844 } },
      testMatch:
        /(explore|bug-m3-01|bug-m3-04|bundle|backup|review-a749e5c|sec01-sw-api|sec02-restore-ui|p1-regression|empty-state|pkg-version|upgrade)\.spec/,
    },
    // iPhone 15 Pro Max：主屏全屏（standalone）视口 430×932
    {
      name: 'iphone15pm-webkit',
      use: { ...devices['iPhone 15 Pro Max'], viewport: { width: 430, height: 932 } },
      testMatch: /(screens|layout|a11y|us-gherkin|p1-regression|empty-state)\.spec/,
    },
    // iPhone SE（第 3 代）：375×667，最小的在售机型
    {
      name: 'iphonese-webkit',
      use: { ...devices['iPhone SE (3rd gen)'] },
      testMatch: /(screens|layout|a11y|us-gherkin|p1-regression|empty-state)\.spec/,
    },
    // Service Worker 离线补充：WebKit 下 setOffline + SW 不可用时用 Chromium 复核
    {
      name: 'chromium-sw',
      use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, channel: 'chrome' },
      testMatch: /(offline-chromium|sec01-sw-api-chromium|upgrade\.spec)/,
    },
  ],
});
