// 模拟 Cloudflare Pages 的静态托管：可以随时把「当前部署」切换成另一份构建（= 部署新版）。
// 缓存头与 app/public/_headers 一致：sw.js / index.html / version.json / manifest 为 no-cache，assets/* 为 immutable；
// 找不到的路径回退到 index.html（Pages 的 SPA 回退）。端口用 0（系统分配），多个项目并行不冲突。
import { createReadStream, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, normalize } from 'node:path';
import os from 'node:os';

export const BUILD_ROOT = process.env.JZ_SWU_DIR ?? join(os.tmpdir(), 'jizhang-sw-update-e2e');
export const buildDir = (v: 'e2e-v1' | 'e2e-v2') => join(BUILD_ROOT, v);

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

export interface DeployServer {
  url: string;
  deploy: (v: 'e2e-v1' | 'e2e-v2') => void;
  close: () => Promise<void>;
}

export async function startDeployServer(initial: 'e2e-v1' | 'e2e-v2'): Promise<DeployServer> {
  let dir = buildDir(initial);
  const srv: Server = createServer((req, res) => {
    const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    let file = normalize(join(dir, pathname));
    try {
      if (statSync(file).isDirectory()) file = join(file, 'index.html');
      statSync(file);
    } catch {
      file = join(dir, 'index.html');
    }
    const noCache = /(^|\/)(sw\.js|index\.html|version\.json|manifest\.webmanifest)$/.test(file);
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': noCache ? 'no-cache' : 'public, max-age=31536000, immutable',
    });
    createReadStream(file).pipe(res);
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const addr = srv.address();
  if (!addr || typeof addr === 'string') throw new Error('no port');
  return {
    url: `http://127.0.0.1:${addr.port}`,
    deploy: (v) => void (dir = buildDir(v)),
    close: () => new Promise((r) => srv.close(() => r())),
  };
}
