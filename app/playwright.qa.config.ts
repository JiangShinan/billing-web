// QA（M3 独立验收）专用 Playwright 配置：不改动开发的 playwright.config.ts。
// 运行：npx playwright test -c playwright.qa.config.ts
import { defineConfig, devices } from '@playwright/test';

const base = { locale: 'zh-CN', timezoneId: 'Asia/Shanghai', baseURL: process.env.QA_BASE_URL ?? 'http://127.0.0.1:4173', trace: 'retain-on-failure' as const };
export default defineConfig({
  testDir: 'tests/qa',
  outputDir: 'test-results/qa',
  fullyParallel: true,
  reporter: [['list'], ['json', { outputFile: 'test-results/qa/results.json' }]],
  use: base,
  // 设置 QA_BASE_URL 时使用外部已启动的被测构建（例如从某个提交单独构建的 dist），不再自启 preview
  webServer: process.env.QA_BASE_URL ? undefined : { command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort', url: 'http://127.0.0.1:4173', reuseExistingServer: true },
  projects: [
    // iPhone 13：Safari 网页内视口 390×664（未安装、带地址栏，最挤的情况）
    { name: 'iphone13-webkit', use: { ...devices['iPhone 13'] }, testIgnore: /offline-chromium/ },
    // iPhone 15 Pro Max：主屏全屏（standalone）视口 430×932
    { name: 'iphone15pm-webkit', use: { ...devices['iPhone 15 Pro Max'], viewport: { width: 430, height: 932 } }, testMatch: /(screens|layout|a11y|us-gherkin)\.spec/ },
    // iPhone SE（第 3 代）：375×667，最小的在售机型
    { name: 'iphonese-webkit', use: { ...devices['iPhone SE (3rd gen)'] }, testMatch: /(screens|layout|a11y|us-gherkin)\.spec/ },
    // Service Worker 离线补充：WebKit 下 setOffline + SW 不可用时用 Chromium 复核
    { name: 'chromium-sw', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, channel: 'chrome' }, testMatch: /offline-chromium/ },
  ],
});
