// iPhone 自动化回归套件（第一层）。一条命令：pnpm e2e:iphone（= node tests/iphone/run.mjs，会依次跑本配置的两个阶段并合并报告）。
// - 机型：Playwright 自带 WebKit + iPhone 14 设备参数（UA、DPR 3、触屏），视口 390×844 = 主屏全屏（standalone）时的可用区域
// - 被测：127.0.0.1:4300 上的 dist（node scripts/serve.mjs 4300）。默认不复用已有进程：端口上有别人的服务就直接报错，
//   免得连到别的工作区的构建；确实想复用时设 QA_REUSE_SERVER=1
// - 不依赖 Xcode、iOS 模拟器或真机；不读任何 secrets；只用合成数据
// - 阶段 QA_PHASE=main：tests/iphone/*；QA_PHASE=upgrade：tests/qa/upgrade.spec.ts（旧包 → 新包原地升级，自己占用 4300，所以单独一个阶段）
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.QA_PORT ?? 4300);
const BASE = `http://127.0.0.1:${PORT}`;
const REUSE = process.env.QA_REUSE_SERVER === '1';
const PHASE = process.env.QA_PHASE ?? 'main';
const OUT = 'test-results/iphone';
const iphone14 = { ...devices['iPhone 14'], viewport: { width: 390, height: 844 } };

export default defineConfig({
  testDir: 'tests',
  outputDir: `${OUT}/artifacts-${PHASE}`,
  snapshotPathTemplate: 'tests/iphone/__screenshots__/{arg}{ext}',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 30_000,
  expect: {
    timeout: 5_000,
    toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: 'disabled', scale: 'css' },
  },
  // 两个阶段各出一份 blob，run.mjs 最后合并成一份 HTML 报告：test-results/iphone/report/index.html
  reporter: [['list'], ['blob', { outputDir: `${OUT}/blob`, fileName: `${PHASE}.zip` }]],
  use: {
    baseURL: BASE,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    screenshot: 'on', // 每条用例结束时的截图都进报告
    trace: 'retain-on-failure',
  },
  webServer:
    PHASE === 'main'
      ? { command: `node scripts/serve.mjs ${PORT}`, url: BASE, reuseExistingServer: REUSE, timeout: 20_000 }
      : undefined,
  projects:
    PHASE === 'main'
      ? [{ name: 'iphone14', testDir: 'tests/iphone', use: iphone14 }]
      : [{ name: 'iphone14-upgrade', testDir: 'tests/qa', testMatch: /upgrade\.spec\.ts$/, use: iphone14 }],
});
