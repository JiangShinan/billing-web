#!/usr/bin/env node
// @jizhang/schema 体积门禁。
// 口径与 shared/schema/README.md 一致：在临时目录打一个只引入
// parseBackupFile 的入口，锁定 esbuild 0.28.2，--bundle --minify --format=esm
// --target=es2022，gzip -9，上限 12 KiB（1024）。不修改 shared/ 源码。
// zod 从本脚本安装的锁定副本解析，不依赖 shared/schema/node_modules。

import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  realpathSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const KB = 1024;
const DEFAULT_ESBUILD = '0.28.2';
const DEFAULT_ZOD = '4.6.7';
const DEFAULT_LIMIT_KB = 12;

const esbuildVersion = process.env.ESBUILD_VERSION || DEFAULT_ESBUILD;
const zodVersion = process.env.SCHEMA_ZOD_VERSION || DEFAULT_ZOD;
const limitKb = Number(process.env.SCHEMA_GZIP_LIMIT_KB || DEFAULT_LIMIT_KB);
if (!Number.isFinite(limitKb) || limitKb <= 0) {
  console.error(`SCHEMA_GZIP_LIMIT_KB 无效: ${process.env.SCHEMA_GZIP_LIMIT_KB}`);
  process.exit(2);
}
const limitBytes = Math.round(limitKb * KB);

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const schemaEntry = join(repoRoot, 'shared/schema/src/index.ts');
if (!existsSync(schemaEntry)) {
  console.error(`找不到入口: ${schemaEntry}`);
  process.exit(2);
}

const kb = (n) => (n / KB).toFixed(1);
const work = mkdtempSync(join(tmpdir(), 'jizhang-schema-size-'));

try {
  writeFileSync(
    join(work, 'package.json'),
    JSON.stringify(
      {
        private: true,
        dependencies: {
          esbuild: esbuildVersion,
          zod: zodVersion,
        },
      },
      null,
      2,
    ),
  );

  const npm = spawnSync(
    'npm',
    ['install', '--no-audit', '--no-fund', '--prefix', work],
    { stdio: 'inherit', env: process.env },
  );
  if (npm.status !== 0) {
    console.error('npm install esbuild/zod 失败');
    process.exit(npm.status ?? 2);
  }

  const require = createRequire(join(work, 'package.json'));
  let esbuild;
  try {
    esbuild = require('esbuild');
    esbuild.version;
  } catch (err) {
    const installJs = join(work, 'node_modules/esbuild/install.js');
    if (!existsSync(installJs)) throw err;
    const inst = spawnSync(process.execPath, [installJs], {
      stdio: 'inherit',
      cwd: work,
    });
    if (inst.status !== 0) {
      console.error('esbuild install.js 失败');
      process.exit(inst.status ?? 2);
    }
    esbuild = require('esbuild');
  }

  const installedEsbuild = require('esbuild/package.json').version;
  const installedZod = require('zod/package.json').version;
  if (installedEsbuild !== esbuildVersion) {
    console.error(`esbuild 版本不符: 得到 ${installedEsbuild}，期望 ${esbuildVersion}`);
    process.exit(2);
  }
  if (installedZod !== zodVersion) {
    console.error(`zod 版本不符: 得到 ${installedZod}，期望 ${zodVersion}`);
    process.exit(2);
  }

  const zodRoot = realpathSync(join(work, 'node_modules/zod'));
  const entry = join(work, 'entry.ts');
  const outfile = join(work, 'out.js');
  writeFileSync(entry, "export { parseBackupFile } from '@jizhang/schema';\n");

  await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    minify: true,
    format: 'esm',
    target: 'es2022',
    outfile,
    alias: {
      '@jizhang/schema': schemaEntry,
      'zod/mini': join(zodRoot, 'mini'),
      zod: zodRoot,
    },
    absWorkingDir: work,
    logLevel: 'warning',
  });

  const raw = readFileSync(outfile);
  const gz = gzipSync(raw, { level: 9 });
  const over = gz.length > limitBytes;

  console.log('@jizhang/schema 体积门禁');
  console.log(`  口径: 只引入 parseBackupFile；esbuild ${installedEsbuild} --bundle --minify --format=esm --target=es2022；zod ${installedZod}（zod/mini）；gzip -9`);
  console.log(`  minified  ${kb(raw.length).padStart(6)} KB  (${raw.length} B)`);
  console.log(
    `  gzip      ${kb(gz.length).padStart(6)} KB  (${gz.length} B)  / 上限 ${kb(limitBytes)} KB${over ? '  ✗' : ''}`,
  );
  if (over) {
    console.error(`@jizhang/schema gzip ${kb(gz.length)} KB > ${kb(limitBytes)} KB`);
    process.exit(1);
  }
  console.log('  结果: 通过');
} finally {
  rmSync(work, { recursive: true, force: true });
}
