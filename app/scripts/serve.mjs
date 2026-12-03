// 试用期静态服务（零依赖）：SPA 回退 + 正确的缓存头。
// 用法：node scripts/serve.mjs [port]
//       node scripts/serve.mjs [--host <addr>] [port]
// 默认 --host 127.0.0.1；局域网访问请传 --host 0.0.0.0
import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';

function parseArgs(argv) {
  let host = '127.0.0.1';
  let port = 4321;
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--host') {
      const v = argv[++i];
      if (!v || v.startsWith('-')) {
        console.error('usage: node scripts/serve.mjs [--host <addr>] [port]');
        process.exit(2);
      }
      host = v;
      continue;
    }
    if (a.startsWith('-')) {
      console.error(`unknown flag: ${a}`);
      console.error('usage: node scripts/serve.mjs [--host <addr>] [port]');
      process.exit(2);
    }
    positional.push(a);
  }
  if (positional.length > 1) {
    console.error('usage: node scripts/serve.mjs [--host <addr>] [port]');
    process.exit(2);
  }
  if (positional[0] != null) {
    port = Number(positional[0]);
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error(`invalid port: ${positional[0] ?? port}`);
    process.exit(2);
  }
  return { host, port };
}

const root = resolve('dist');
const { host, port } = parseArgs(process.argv.slice(2));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};
createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  let file = normalize(join(root, p));
  if (!file.startsWith(root)) {
    res.writeHead(403).end();
    return;
  }
  let st;
  try {
    st = statSync(file);
    if (st.isDirectory()) {
      file = join(file, 'index.html');
      st = statSync(file);
    }
  } catch {
    file = join(root, 'index.html');
    st = statSync(file);
    p = '/index.html';
  }
  const ext = extname(file);
  const immutable = p.startsWith('/assets/');
  res.writeHead(200, {
    'Content-Type': TYPES[ext] ?? 'application/octet-stream',
    'Content-Length': st.size,
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(file).pipe(res);
}).listen(port, host, () => console.log(`serving ${root} on http://${host}:${port}`));
