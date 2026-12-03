#!/usr/bin/env node
// pnpm e2e:layout 的入口：布局几何检查（WebKit，iPhone SE / 14 / 15 Pro Max）。
// - dist/ 不存在时先 pnpm build（QA_SKIP_BUILD=1 则报错退出）；想测别的构建，设 LAYOUT_BASE_URL
// - 端口 LAYOUT_PORT（默认 4350）被别人占着时直接报错退出，不会误测别人的服务
// - 参数原样传给 playwright，例如：pnpm e2e:layout --project=iphone14-webkit、pnpm e2e:layout -g 统计
// 产物：test-results/layout-evidence/（失败 / 已知问题的报告 .txt、标注截图 .png、.json；coverage/ 下每个状态的覆盖统计）、test-results/layout-report/（HTML）
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const APP = path.resolve(import.meta.dirname, '../..');
const PORT = Number(process.env.LAYOUT_PORT ?? 4350);
const sh = (cmd, args, opts = {}) => spawnSync(cmd, args, { stdio: 'inherit', cwd: APP, ...opts }).status ?? 1;

if (!process.env.LAYOUT_BASE_URL) {
  if (!fs.existsSync(path.join(APP, 'dist/index.html'))) {
    if (process.env.QA_SKIP_BUILD) throw new Error('dist/ 不存在，且设置了 QA_SKIP_BUILD');
    if (sh('pnpm', ['build'])) process.exit(1);
  }
  const busy = await new Promise((res) => {
    const s = net.createServer();
    s.once('error', () => res(true));
    s.once('listening', () => s.close(() => res(false)));
    s.listen(PORT, '127.0.0.1');
  });
  if (busy) {
    console.error(`端口 ${PORT} 已被占用（可能是别的构建在跑）。换一个：LAYOUT_PORT=4351 pnpm e2e:layout`);
    process.exit(2);
  }
}
fs.rmSync(path.join(APP, 'test-results/layout-evidence'), { recursive: true, force: true });
const pw = path.join(APP, 'node_modules/.bin/playwright');
process.exit(sh(pw, ['test', '-c', 'playwright.layout.config.ts', ...process.argv.slice(2)]));
