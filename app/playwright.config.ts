import { defineConfig, devices } from '@playwright/test';

// 默认 4173；多个工作区同时跑时用 E2E_PORT 换端口，免得连到别人的 preview
const PORT = Number(process.env.E2E_PORT ?? 4173);
const ORIGIN = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: ORIGIN, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', trace: 'retain-on-failure' },
  webServer: {
    command: `npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: ORIGIN,
    reuseExistingServer: true,
  },
  projects: [
    // iPhone 14：390×844，WebKit 引擎，最接近 iOS Safari
    {
      name: 'iphone-webkit',
      use: { ...devices['iPhone 14'] },
      testIgnore: /offline|sw-update\.(spec|setup)\.ts|export-toast-banner\.spec\.ts/,
    },
    // 导出页 inert / Tab 陷阱：和 WebKit 同一条，再在 Chromium 上跑一遍
    {
      name: 'export-inert-chromium',
      use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, channel: 'chrome' },
      testMatch: /export-inert\.spec\.ts/,
    },
    // 更新流程用例：先在 sw-update-build 里各构建一次「已部署的旧版 / 新版」（e2e-v1 / e2e-v2），再在 WebKit 和 Chromium 两个引擎上跑
    { name: 'sw-update-build', testMatch: /sw-update\.setup\.ts/ },
    {
      name: 'sw-update-webkit',
      use: { ...devices['iPhone 14'] },
      testMatch: /sw-update\.spec\.ts|export-toast-banner\.spec\.ts/,
      dependencies: ['sw-update-build'],
    },
    {
      name: 'sw-update-chromium',
      use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, channel: 'chrome' },
      testMatch: /sw-update\.spec\.ts|export-toast-banner\.spec\.ts/,
      dependencies: ['sw-update-build'],
    },
    // Service Worker 离线测试只能在 Chromium 下做（Playwright 的 WebKit 不支持 setOffline + SW 组合）
    {
      name: 'chromium-sw',
      use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, channel: 'chrome' },
      testMatch: /offline/,
    },
  ],
});
