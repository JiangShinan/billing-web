#!/usr/bin/env node
// pnpm e2e:iphone 的入口：一条命令跑完 iPhone 回归套件（第一层），最后合并成一份 HTML 报告。
//   阶段 1（main）：tests/iphone/*，被测 = 本工作区 dist，在 127.0.0.1:4300 上（自动起 node scripts/serve.mjs 4300；端口已被占用时报错，QA_REUSE_SERVER=1 才复用）
//   阶段 2（upgrade）：旧包 → 新包原地升级（tests/qa/upgrade.spec.ts）。需要 4300 空闲（阶段 1 自己起的服务会在阶段 1 结束时停掉）
// 参数原样传给 playwright，例如：pnpm e2e:iphone --update-snapshots、pnpm e2e:iphone -g 版本号
// 环境变量：
//   QA_UPGRADE_OLD   旧包目录（含 serve.mjs 和 dist/）；不设时用 QA_UPGRADE_OLD_REF 从 git 构建
//   QA_UPGRADE_OLD_REF 旧包的 git 提交，默认 680cda2（M3 m3-mac 试用包对应的源码）
//   QA_SKIP_UPGRADE=1 跳过阶段 2；QA_SKIP_BUILD=1 不自动构建 dist
// 不读任何 secrets，不访问外网以外的服务（git 构建旧包只用本仓库历史）。
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const APP = path.resolve(import.meta.dirname, '../..');
const OUT = path.join(APP, 'test-results/iphone');
const PORT = Number(process.env.QA_PORT ?? 4300);
const args = process.argv.slice(2);
const pw = path.join(APP, 'node_modules/.bin/playwright');
const sh = (cmd, a, opts = {}) => spawnSync(cmd, a, { stdio: 'inherit', cwd: APP, ...opts }).status ?? 1;

fs.rmSync(path.join(OUT, 'blob'), { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

if (!fs.existsSync(path.join(APP, 'dist/index.html'))) {
  if (process.env.QA_SKIP_BUILD) throw new Error('dist/ 不存在，且设置了 QA_SKIP_BUILD');
  if (sh('pnpm', ['build'])) process.exit(1);
}

// ---------- 阶段 1 ----------
console.log(`\n== 阶段 1：iPhone 14（WebKit）回归，被测 http://127.0.0.1:${PORT} ==`);
const main = sh(pw, ['test', '-c', 'playwright.iphone.config.ts', ...args], {
  env: { ...process.env, QA_PHASE: 'main' },
});

// ---------- 阶段 2 ----------
const portFree = () =>
  new Promise((res) => {
    const s = net.createServer().once('error', () => res(false));
    s.listen(PORT, '127.0.0.1', () => s.close(() => res(true)));
  });
function pkgFromDist(dir, dist) {
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(APP, 'scripts/serve.mjs'), path.join(dir, 'serve.mjs'));
  fs.cpSync(dist, path.join(dir, 'dist'), { recursive: true });
  return dir;
}
function buildOld(ref) {
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: APP }).toString().trim();
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-oldsrc-'));
  console.log(`构建旧包：git ${ref} → ${src}`);
  execFileSync('sh', ['-c', `git -C "${root}" archive "${ref}" | tar -x -C "${src}"`], { stdio: 'inherit' });
  // 早期提交 App 在仓库根，后来在 app/
  const appDir = fs.existsSync(path.join(src, 'app/package.json')) ? path.join(src, 'app') : src;
  execFileSync('pnpm', ['install', '--frozen-lockfile'], { cwd: appDir, stdio: 'inherit' });
  execFileSync('pnpm', ['exec', 'vite', 'build'], { cwd: appDir, stdio: 'inherit' });
  return pkgFromDist(path.join(src, 'pkg'), path.join(appDir, 'dist'));
}

let upgrade = 0;
let upgradeNote = '';
if (process.env.QA_SKIP_UPGRADE) upgradeNote = '已跳过（QA_SKIP_UPGRADE）';
else if (args.some((a) => a === '--update-snapshots' || a === '-u' || a === '-g' || a === '--grep'))
  upgradeNote = '已跳过（只跑部分用例 / 更新基线时不跑升级）';
else if (!(await portFree()))
  upgradeNote = `已跳过：端口 ${PORT} 被外部服务占用（升级用例要自己在这个端口起旧包、新包）。停掉该服务后重跑，或单独跑 QA_PHASE=upgrade`;
else {
  console.log('\n== 阶段 2：升级用例（旧包 → 新包，同一 origin 原地升级） ==');
  const OLD = process.env.QA_UPGRADE_OLD ?? buildOld(process.env.QA_UPGRADE_OLD_REF ?? '680cda2');
  const NEW = pkgFromDist(fs.mkdtempSync(path.join(os.tmpdir(), 'qa-newpkg-')), path.join(APP, 'dist'));
  upgrade = sh(pw, ['test', '-c', 'playwright.iphone.config.ts', '--workers=1'], {
    env: {
      ...process.env,
      QA_PHASE: 'upgrade',
      QA_UPGRADE_OLD: OLD,
      QA_UPGRADE_NEW: NEW,
      QA_EVID: path.join(OUT, 'upgrade-evidence'),
    },
  });
}
if (upgradeNote) console.log(`\n阶段 2 升级用例：${upgradeNote}`);

// ---------- 合并报告 ----------
sh(pw, ['merge-reports', '--reporter', 'html', path.join(OUT, 'blob')], {
  env: { ...process.env, PLAYWRIGHT_HTML_OUTPUT_DIR: path.join(OUT, 'report'), PLAYWRIGHT_HTML_OPEN: 'never' },
});
console.log(
  `\nHTML 报告：${path.join(OUT, 'report/index.html')}（npx playwright show-report ${path.relative(APP, path.join(OUT, 'report'))}）`,
);
process.exit(main || upgrade);
