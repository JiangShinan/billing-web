# @jizhang/schema：前后端共享的记录校验规则

同步记录（5 张表）、push 请求、备份文件的校验规则只写一份，放在这里。后端 `api/` 已改为从这里引用；前端 `app/` 由前端自己接入（本目录不改 `app/`）。

- 纯 TypeScript + **zod/mini**（zod 4.6），不依赖 Workers / DOM / Node，不调用 `z.config` 等全局设置。
- `package.json` 声明 `"sideEffects": false`；zod 是 **peerDependency**，由使用方（api、app）自己安装，打包时只出一份 zod。
- 单测放在 `api/test/shared-schema.test.ts`，随 `api` 的 `pnpm test` 一起跑（CI 的 quality-api job 会覆盖）。
- **独立类型检查（CI 用法）**：`cd shared/schema && pnpm install --frozen-lockfile && pnpm typecheck`。本目录有自己的 `pnpm-lock.yaml`，devDependencies 锁定 `typescript@7.0.2`、`zod@4.6.7`（与 api / app 一致），只用于这一步。tsconfig 选项与 app / api 对齐、取更严的一方（另加 `exactOptionalPropertyTypes`、`verbatimModuleSyntax`），`lib` 只给 ES2022、`types` 置空，保证不依赖 DOM / Node / Workers。
- 本目录的 `node_modules` 只给独立类型检查用。api（tsconfig `paths`、vitest alias、wrangler `[alias]`）和 app（vite `dedupe`、tsconfig `paths`）都把 `zod` 固定解析到自己的依赖，打包结果里只有一份 zod。

## 导出内容

| 导入路径 | 内容 | 是否带 zod |
|---|---|---|
| `@jizhang/schema/limits` | `MAX_AMOUNT_CENTS`、`MAX_CLOCK_SKEW_MS`、`MAX_RAW_LENGTH`、`MAX_BACKUP_FILE_BYTES`、`BACKUP_SCHEMA`、`SYNC_TABLES`、`SyncTable` 等常量 | 否（全部常量约 0.3 KB gzip） |
| `@jizhang/schema` | 上面全部常量，加上：`transactionSchema`（服务端口径，无 raw）、`localTransactionSchema`（本机口径，有 raw）、`categorySchema`、`budgetSchema`、`categoryRuleSchema`、`importBatchSchema`、`RECORD_SCHEMAS`、`LOCAL_RECORD_SCHEMAS`、`pushEnvelopeSchema`、`backupEnvelopeSchema`、`parseBackupFile()`，以及各记录类型 | 是 |

zod/mini 的用法是函数式：`z.safeParse(schema, data)`、`z.parse(schema, data)`，不是 `schema.safeParse()`。最常用的是 `parseBackupFile`，不需要直接碰 zod。

## 体积实测（2026-11-30，zod 4.6.7，minify + gzip -9）

测法：在 `/tmp` 单独打包一个"只引入 shared/schema"的入口，esbuild 0.28（`--bundle --minify --format=esm --target=es2022`），并用 app 的 Vite 按"首包 + 懒加载块"再打一次核对。

| 入口 | minified | gzip |
|---|---:|---:|
| **zod/mini**：只引入 `parseBackupFile`（esbuild） | 28.1 KB | **9.1 KB** |
| **zod/mini**：只引入 `parseBackupFile`（Vite 懒加载块） | 26.9 KB | **8.8 KB** |
| zod/mini：引入全部导出 | 28.6 KB | 9.4 KB |
| zod/mini + 中文错误信息 `z.config(zhCN())` | 31.7 KB | 10.3 KB |
| 对照：同样的规则改用经典 `zod` | 94.9 KB | **27.5 KB**（超过 20 KB 上限） |
| 对照：经典 `zod` + 中文错误信息 | 98.1 KB | 28.3 KB |
| 只引入 `@jizhang/schema/limits` 的两个常量 | 0.14 KB | 0.15 KB |
| `@jizhang/schema/limits` 全部常量（esbuild 0.28.2，含 `MAX_BACKUP_FILE_BYTES`，2026-11-30 12:05 复测） | 0.40 KB | 0.29 KB |
| CI 体积门禁口径复测（`.github/scripts/check-schema-size.mjs`，esbuild 0.28.2，上限 12 KB） | 27.4 KB | 9.1 KB |

结论：
- 经典 zod 超过 PM 定的懒加载块 ≤ 20 KB（gzip），所以共享模块直接用 **zod/mini**，约 9 KB，即使加上中文错误信息也只有约 10.3 KB。
- Vite 实测里首包没有任何 zod 代码，全部在懒加载块里。
- 模块内的 schema 是在模块顶层创建的，**从 `@jizhang/schema` 引用任何一个名字都会带上整套规则（约 9 KB）**，所以按名字 tree-shake 省不了多少（全部导出也只多 0.2 KB）。首包要用常量时，一律从 `@jizhang/schema/limits` 引用。

## 前端接入说明（由前端自己改 app/）

### 1. 依赖
在 `app/package.json` 加 `"zod": "^4.6.7"`，和 api 同一个大版本。`shared/schema` 的 devDependencies 里的 zod 只用于独立类型检查，不参与打包。

### 2. vite.config.ts
```ts
import { fileURLToPath } from 'node:url';
const shared = (p: string) => fileURLToPath(new URL(`../shared/schema/src/${p}`, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@jizhang\/schema\/limits$/, replacement: shared('limits.ts') },
      { find: /^@jizhang\/schema$/, replacement: shared('index.ts') },
    ],
    // shared/ 在 app/ 之外（它自己的 node_modules 只用于独立类型检查）；让它的 `zod/mini` 从 app 的依赖解析，只打一份 zod
    dedupe: ['zod'],
  },
  server: { fs: { allow: ['..'] } }, // 开发服务器允许读 ../shared
  // ...其余不变
});
```
`app/vitest.config.ts` 也要加上同样的 `resolve`。

### 3. tsconfig.json
```jsonc
{
  "compilerOptions": {
    "paths": {
      "@jizhang/schema": ["../shared/schema/src/index.ts"],
      "@jizhang/schema/limits": ["../shared/schema/src/limits.ts"],
      // shared/ 里的 `import 'zod/mini'` 要能找到 app 的 zod
      "zod": ["./node_modules/zod"],
      "zod/*": ["./node_modules/zod/*"]
    }
  },
  "include": ["src", "tests", "...原有项", "../shared/schema/src"]
}
```
这些已经用 app 当前的 `tsconfig.json`（strict、`noUnusedLocals`、`isolatedModules` 等）在 `/tmp` 编译验证过，0 错误。ESLint / Prettier 不需要覆盖 `../shared`。

### 4. 只在懒加载块里用（PM 硬约束：不进首包，懒加载块 ≤ 20 KB gzip）
```ts
// MePage / 恢复入口：用户选了文件以后才加载
const { parseBackupFile } = await import('@jizhang/schema');
```
- 首包里的任何模块都**不要**静态 `import … from '@jizhang/schema'`（`import type` 可以，编译后会删掉）。
- 首包要用常量时，从 `@jizhang/schema/limits` 引用。
- 建议在 `scripts/check-size.mjs` 里加一条检查：首包产物里不能出现 zod 的特征字符串（如 `$ZodType`）。

### 5. 恢复文件对 raw 的处理（PM 裁定 B1、N4）
- **本地恢复允许 raw**：`parseBackupFile(data)` 默认是 `mode: 'local'`，用 `LOCAL_RECORD_SCHEMAS`，`transactions[].raw` 会保留，最长 16384 字符（`MAX_RAW_LENGTH`），超长的那条记录会被拒绝。冲突备份（N4）含本地 raw，回读时同样用 local 模式。
- **服务端不存 raw**：`RECORD_SCHEMAS.transactions` 没有 raw 字段，后端推送入库时会把它剥离。前端推送时最好也别带 raw，省流量；带了也不会入库。`parseBackupFile(data, { mode: 'server' })` 可以预览"服务端会收到什么"。
- 从服务器备份（schema 2，不含 raw）恢复时，raw 为 `null`，不会覆盖成别的值。至于本机已有的 raw 要不要保留，由前端合并逻辑决定，建议保留。

### 6. parseBackupFile 已经做了什么、还剩什么给前端
已经做了（对应 SEC-02 / SEC-05 的一部分）：
- 外壳校验：`app === 'jizhang'`；`schema` 必须是 1..2 的整数（NaN、-1、1.5、0、`"2"` 都拒绝）；比 App 新的版本返回 `TOO_NEW`；各表必须是数组，每表最多 20 万条。
- 逐条校验字段的类型、范围和长度（如金额必须是非 0 整数分、备注 ≤ 200 字）。坏的那条进 `rejected`（带 table / index / id / 原因），不影响其他条。
- 剥离未知字段：自带的 `__proto__`、`constructor` 等键不会进入结果。
- 拒绝"未来时间"：`updated_at` 或 `created_at` 比当前时间快 5 分钟以上（比如 9e15）就拒绝，避免它在 LWW 里永远胜出、同步时又被服务端以 CLOCK_SKEW 拒绝。

还需要前端自己做：
- `JSON.parse` 之前先限制文件大小（SEC-05）：前端已按 PM 定的 5 MB 上限实现（07b93c7，`MAX_RESTORE_BYTES = 5 * 1024 * 1024`）。共享常量 `MAX_BACKUP_FILE_BYTES`（同值 5,242,880 字节）放在 `@jizhang/schema/limits`，可以直接静态引用、不会把 zod 带进首包。判断写成 `file.size > MAX_BACKUP_FILE_BYTES`，在 `file.text()` 之前；正好等于上限是允许的。CSV 账单导入也用同一个上限。
- 业务规则：不允许备份覆盖或删除系统分类（`is_system = 1`，如"待分类"）。还有 `normalizeSeed`、按 `updated_at` 合并、登记 outbox 等现有逻辑。
- 把 `rejected` 的条数告诉用户。
- 错误信息语言：共享模块不设置 zod 全局语言。前端可以在懒加载块里 `import { zhCN } from 'zod/locales'; z.config(zhCN())`（约多 1.1 KB gzip），也可以只用 `parseBackupFile` 返回的中文 `message` / `reason`。后端在 `api/src/zod-locale.ts` 里设成了中文。

## 后端怎么引用（已完成）
- `api/src/schema.ts` 只有一行 `export * from '@jizhang/schema'`，其他文件照旧 `from './schema'`。
- 解析配置：`api/tsconfig.json` 的 `paths`、`api/vitest.config.ts` 的 `resolve.alias`、`api/wrangler.toml` 的 `[alias]`（`@jizhang/schema`、`zod/mini`）。
- `wrangler deploy --dry-run` 本地打包验证：Worker 里只有一份 zod（mini + core）。

## 修改规则时
改这里等于同时改前后端。改完要跑 `cd api && pnpm test`，并同步 `api/openapi.yaml` 里对应的字段约束和 `docs/08-backend-design.md`。如果改了备份格式，`BACKUP_SCHEMA` 要加 1。
