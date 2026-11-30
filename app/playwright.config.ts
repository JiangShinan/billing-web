import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:4173', locale: 'zh-CN', timezoneId: 'Asia/Shanghai', trace: 'retain-on-failure' },
  webServer: {
    command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: true,
  },
  projects: [
    // iPhone 14：390×844，WebKit 引擎，最接近 iOS Safari
    { name: 'iphone-webkit', use: { ...devices['iPhone 14'] }, testIgnore: /offline/ },
    // Service Worker 离线测试只能在 Chromium 下做（Playwright 的 WebKit 不支持 setOffline + SW 组合）
    {
      name: 'chromium-sw',
      use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 }, channel: 'chrome' },
      testMatch: /offline/,
    },
  ],
});
