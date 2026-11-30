// QA 套件共享环境变量（配置文件和用例都从这里取，以后并入 iPhone 回归套件时直接复用）。
// QA_BASE_URL：被测构建地址，默认 127.0.0.1:4300（QA 独立工作区 /workspace/jizhang-qa 的固定端口）。
export const QA_PORT = Number(process.env.QA_PORT ?? 4300);
export const BASE = (process.env.QA_BASE_URL ?? `http://127.0.0.1:${QA_PORT}`).replace(/\/$/, '');
/** 被测构建的 dist 目录（静态断言用，例如 sw.js 内容） */
export const QA_DIST = process.env.QA_DIST ?? new URL('../../dist', import.meta.url).pathname;

/**
 * 预检：被测服务可达（以及需要时 dist 里有某个文件）。在 test.beforeAll 里调用。
 * 原因：预期失败用例（test.fail / it.fails）会把“连不上服务”也算成“按预期失败”，必须先排除环境问题。
 * beforeAll 失败时用例体不会执行、test.fail 不生效，会如实报成失败。
 */
export async function preflight(opts: { distFile?: string } = {}) {
  const res = await fetch(BASE + '/').catch((e: Error) => {
    throw new Error(`被测服务不可达：${BASE}（${e.message}）。先在 QA 工作区启动 vite preview，或设置 QA_BASE_URL`);
  });
  if (!res.ok) throw new Error(`被测服务返回 ${res.status}：${BASE}`);
  if (opts.distFile) {
    const fs = await import('node:fs');
    const p = `${QA_DIST}/${opts.distFile}`;
    if (!fs.existsSync(p)) throw new Error(`找不到 ${p}：先在 QA 工作区 pnpm build，或设置 QA_DIST`);
  }
}
