// 包体积门禁（团队规范 2 节“质量门禁”、3.2 前端 DoD；ADR-0008）
//   1. 首包 JS（index.html 直接引用的入口 + modulepreload）gzip 合计 ≤ 200 KB
//   2. 首包相对基线（size-baseline.json，M3 收尾时 105.7 KB）增量 ≤ 25 KB；确需超出时在 PR 里说明并经 PM 同意后更新基线
//   3. 每个懒加载 JS chunk gzip ≤ 20 KB
//   4. 首包里不能有 zod（shared/schema 只能在导入 / 恢复的懒加载块里用，BUG-M3-02 / SEC-02）
// gzip 一律用 level 9，与基线测量口径一致。
import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const KB = 1024;
const LIMIT_TOTAL = 200 * KB;
const LIMIT_GROWTH = 25 * KB;
const LIMIT_LAZY = 20 * KB;
const baseline = JSON.parse(readFileSync(new URL('../size-baseline.json', import.meta.url), 'utf8'));
const BASE = Math.round(baseline.entry_gzip_kb * KB);

const gz = (f) => gzipSync(readFileSync(`dist/${f}`), { level: 9 }).length;
const kb = (n) => (n / KB).toFixed(1);
const html = readFileSync('dist/index.html', 'utf8');
const entry = [...html.matchAll(/<script[^>]+src="\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]);
const preload = [...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]);
const files = [...new Set([...entry, ...preload])];

const errors = [];
let total = 0;
for (const f of files) {
  const n = gz(f);
  total += n;
  console.log(`${kb(n).padStart(7)} KB  ${f}`);
  if (readFileSync(`dist/${f}`, 'utf8').includes('$ZodType')) errors.push(`首包 ${f} 里有 zod（$ZodType）`);
}
for (const f of readdirSync('dist/assets').filter((f) => f.endsWith('.js') && !files.includes(`assets/${f}`))) {
  const n = gz(`assets/${f}`);
  const over = n > LIMIT_LAZY;
  console.log(`${kb(n).padStart(7)} KB  assets/${f}（懒加载）${over ? '  ✗ 超过 20 KB' : ''}`);
  if (over) errors.push(`懒加载 chunk ${f} ${kb(n)} KB > 20 KB`);
}
const growth = total - BASE;
console.log(
  `首包 JS gzip 合计 ${kb(total)} KB / 上限 ${LIMIT_TOTAL / KB} KB；相对基线 ${baseline.entry_gzip_kb} KB 增量 ${growth >= 0 ? '+' : ''}${kb(growth)} KB / 上限 +${LIMIT_GROWTH / KB} KB`,
);
if (total > LIMIT_TOTAL) errors.push(`首包 ${kb(total)} KB > 200 KB`);
if (growth > LIMIT_GROWTH) errors.push(`首包增量 +${kb(growth)} KB > 25 KB`);
if (errors.length) {
  for (const e of errors) console.error('超出包体积预算：' + e);
  process.exit(1);
}
