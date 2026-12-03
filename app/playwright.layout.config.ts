// 布局几何检查（pnpm e2e:layout）：WebKit + iPhone SE / 14 / 15 Pro Max，所有页面和主要状态，量重叠 / 越界 / 对齐 / 点击区。
// - 被测：LAYOUT_BASE_URL（外部已起的构建），或本工作区 dist，在 127.0.0.1:LAYOUT_PORT（默认 4350）起 node scripts/serve.mjs；端口被占用会直接报错，不会误用别人的服务
// - 想测前端 feature 分支：进那个分支的工作区，pnpm build && pnpm e2e:layout（详见 docs/07f-layout-geometry.md）
// - 只用合成数据（备注带「示例·」前缀），不读 secrets，不依赖 Xcode / 模拟器
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.LAYOUT_PORT ?? 4350);
const BASE = process.env.LAYOUT_BASE_URL ?? `http://127.0.0.1:${PORT}`;
const ios = (d: string, w: number, h: number, safe: { top: number; bottom: number }) => ({
  use: { ...devices[d], viewport: { width: w, height: h } },
  metadata: { safe },
});

export default defineConfig({
  testDir: 'tests/layout',
  outputDir: 'test-results/layout',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 5_000 },
  reporter: [['list'], ['html', { outputFolder: 'test-results/layout-report', open: 'never' }]],
  use: { baseURL: BASE, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', trace: 'retain-on-failure' },
  webServer: process.env.LAYOUT_BASE_URL
    ? undefined
    : { command: `node scripts/serve.mjs ${PORT}`, url: BASE, reuseExistingServer: false, timeout: 20_000 },
  projects: [
    // 最小在售机型：375×667，无刘海（状态栏 20pt），无 Home 指示条
    { name: 'iphonese-webkit', ...ios('iPhone SE (3rd gen)', 375, 667, { top: 20, bottom: 0 }) },
    // 主屏全屏 390×844：刘海 47pt、Home 指示条 34pt
    { name: 'iphone14-webkit', ...ios('iPhone 14', 390, 844, { top: 47, bottom: 34 }) },
    // 430×932：灵动岛 59pt、Home 指示条 34pt
    { name: 'iphone15pm-webkit', ...ios('iPhone 15 Pro Max', 430, 932, { top: 59, bottom: 34 }) },
  ],
});
