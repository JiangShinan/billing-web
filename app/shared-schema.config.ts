// 接入根目录 shared/schema（@jizhang/schema，zod/mini）。做法照 shared/schema/README.md「前端接入说明」。
// vite.config.ts 和 vitest.config.ts 共用这一份，免得两处漂移。
import { fileURLToPath } from 'node:url';

const shared = (p: string) => fileURLToPath(new URL(`../shared/schema/src/${p}`, import.meta.url));

export const sharedSchemaResolve = {
  alias: [
    { find: /^@jizhang\/schema\/limits$/, replacement: shared('limits.ts') },
    // 不含 zod 的系统分类规则（checkCategoryChange 等），可以进首包（handoff §6.2）
    { find: /^@jizhang\/schema\/system-categories$/, replacement: shared('system-categories.ts') },
    { find: /^@jizhang\/schema$/, replacement: shared('index.ts') },
  ],
  // shared/ 没有自己的 node_modules：让它的 `zod/mini` 从 app 的依赖解析，只打一份 zod
  dedupe: ['zod'],
};

/** 开发服务器允许读 ../shared */
export const sharedSchemaFsAllow = ['..'];
