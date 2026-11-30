import { defineConfig } from 'vitest/config';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';

// 全部在本地 Miniflare（workerd）中运行：D1/R2 为本地模拟，不连接任何 Cloudflare 账号。
export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      wrangler: { configPath: './wrangler.toml' },
      miniflare: {
        // 测试专用配置，覆盖 wrangler.toml 中的占位值
        bindings: {
          ACCESS_TEAM_DOMAIN: 'https://jizhang-test.cloudflareaccess.com',
          ACCESS_AUD: 'test-aud-0123456789abcdef',
          ALLOWED_EMAILS: '',
          BACKUP_RETENTION_DAYS: '30',
          TEST_MIGRATIONS: await readD1Migrations('./migrations'),
        },
      },
    })),
  ],
  test: { setupFiles: ['./test/setup.ts'] },
});
