// 包体积门禁：首屏加载的 JS（index.html 直接引用的入口 + 其静态依赖）gzip 合计 ≤ 200 KB
import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
const LIMIT = 200 * 1024;
const html = readFileSync('dist/index.html', 'utf8');
const entry = [...html.matchAll(/<script[^>]+src="\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]);
const preload = [...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]);
const files = [...new Set([...entry, ...preload])];
let total = 0;
for (const f of files) {
  const gz = gzipSync(readFileSync(`dist/${f}`), { level: 9 }).length;
  total += gz;
  console.log(`${(gz / 1024).toFixed(1).padStart(7)} KB  ${f}`);
}
const lazy = readdirSync('dist/assets').filter((f) => f.endsWith('.js') && !files.includes(`assets/${f}`));
for (const f of lazy) console.log(`${(gzipSync(readFileSync(`dist/assets/${f}`)).length / 1024).toFixed(1).padStart(7)} KB  assets/${f}（懒加载）`);
console.log(`首包 JS gzip 合计 ${(total / 1024).toFixed(1)} KB / 上限 ${LIMIT / 1024} KB`);
if (total > LIMIT) { console.error('超出包体积预算'); process.exit(1); }
