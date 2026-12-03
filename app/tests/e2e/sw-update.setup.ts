// 构建「旧版 / 新版」两份产物（只版本号不同，其余是当前源码）：JIZHANG_VERSION=e2e-v1 / e2e-v2。
// 每份都补一个 version.json（和真实部署一样，由 ops/pages-deploy.sh 写入）。输出在系统临时目录，不进仓库。
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test as setup } from '@playwright/test';
import { buildDir } from './helpers/deploy-server';

setup('构建 e2e-v1 / e2e-v2', async () => {
  setup.setTimeout(180_000);
  for (const v of ['e2e-v1', 'e2e-v2'] as const) {
    execFileSync('npx', ['vite', 'build', '--outDir', buildDir(v), '--emptyOutDir', '--logLevel', 'error'], {
      stdio: 'inherit',
      env: { ...process.env, JIZHANG_VERSION: v },
    });
    writeFileSync(join(buildDir(v), 'version.json'), JSON.stringify({ version: v, git: v, dirty: false }));
  }
});
