import { defineConfig } from 'vitest/config';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { resolve } from 'node:path';

const r = (p: string) => resolve(import.meta.dirname, p);

// 全部在本地 Miniflare（workerd）中运行：D1/R2 为本地模拟，不连接任何 Cloudflare 账号。
export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      wrangler: { configPath: './wrangler.toml' },
      miniflare: {
        // 测试专用配置，覆盖 wrangler.toml 中的占位值
        bindings: {
          ACCESS_TEAM_DOMAIN: 'https://jizhang-test.cloudflareaccess.com',
          ACCESS_AUD: 'test-aud-0123456789abcdef', // gitleaks:allow 测试占位，非真实 AUD
          ALLOWED_EMAILS: '',
          BACKUP_RETENTION_DAYS: '30',
          TEST_MIGRATIONS: await readD1Migrations('./migrations'),
        },
      },
    })),
  ],
  // 共享模块 shared/schema 在 api/ 之外：用别名指过去，并把 zod 固定解析到 api 自己的依赖（只打一份 zod）
  resolve: {
    alias: [
      { find: '@jizhang/schema', replacement: r('../shared/schema/src/index.ts') },
      { find: /^zod(\/.*)?$/, replacement: r('./node_modules/zod') + '$1' },
    ],
  },
  server: { fs: { allow: [r('..')] } },
  test: { setupFiles: ['./test/setup.ts'] },
});
