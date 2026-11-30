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
| `@jizhang/schema/system-categories` | 系统分类固定清单与纯函数：`SYSTEM_CATEGORIES`、`SYSTEM_CATEGORY_IDS`、`FALLBACK_CATEGORY_ID_BY_TYPE`、`isSystemCategoryId()`、`fallbackCategoryId()`、`checkCategoryChange()`、`checkSystemCategoryChange()`、`normalizeSystemCategory()`、`checkCategoryRef()` | 否（全部约 0.8 KB gzip） |
| `@jizhang/schema` | 上面两个子入口的全部内容，加上：`transactionSchema`（服务端口径，无 raw）、`localTransactionSchema`（本机口径，有 raw）、`categorySchema`、`budgetSchema`、`categoryRuleSchema`、`importBatchSchema`、`RECORD_SCHEMAS`、`LOCAL_RECORD_SCHEMAS`、`pushEnvelopeSchema`、`backupEnvelopeSchema`、`parseBackupFile()`，以及各记录类型 | 是 |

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
| `@jizhang/schema/system-categories` 全部导出（esbuild 0.28.2，2026-11-30 12:15，含 `checkCategoryChange`） | 1.9 KB | 0.80 KB |
| `/system-categories` 只引 `checkCategoryChange` | 1.2 KB | 0.56 KB |
| `/system-categories` 只引 `SYSTEM_CATEGORY_IDS` + `isSystemCategoryId` | 0.33 KB | 0.24 KB |
| `/limits` + `/system-categories` 全部 | 2.2 KB | 1.03 KB |

`/limits`、`/system-categories` 的产物里 `$ZodType`、`_zod`、`zod` 都是 0 次（不含 zod）。主入口加了系统分类转出以后，门禁口径（只引 `parseBackupFile`）仍是 9354 B，没有被拖大。

结论：
- 经典 zod 超过 PM 定的懒加载块 ≤ 20 KB（gzip），所以共享模块直接用 **zod/mini**，约 9 KB，即使加上中文错误信息也只有约 10.3 KB。
- Vite 实测里首包没有任何 zod 代码，全部在懒加载块里。
- 模块内的 schema 是在模块顶层创建的，**从 `@jizhang/schema` 引用任何一个名字都会带上整套规则（约 9 KB）**，所以按名字 tree-shake 省不了多少（全部导出也只多 0.2 KB）。**首包只能从 `@jizhang/schema/limits` 和 `@jizhang/schema/system-categories` 引用**，这两个子入口不含 zod。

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
      { find: /^@jizhang\/schema\/system-categories$/, replacement: shared('system-categories.ts') },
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
      "@jizhang/schema/system-categories": ["../shared/schema/src/system-categories.ts"],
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
- 首包只能从 `@jizhang/schema/limits`（常量）和 `@jizhang/schema/system-categories`（系统分类清单与纯函数）引用，两个都不含 zod。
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

## 系统分类保护与引用检查（`@jizhang/schema/system-categories`）

PM 裁定（2026-11-30，review a749e5c (a)(b)，ADR-0018）：
- **系统分类**：`cat_exp_uncategorized`（待分类，expense）和 `cat_inc_other`（其他收入，income），与前端 F1 种子（`app/src/core/categories.ts`，两条都是 `is_system = 1`）一致。
- 系统分类的 `id`、`type`、`is_system` 不可改，不可删（`deleted_at` 非空也算），不可隐藏（字段名 `hidden`）。`name`、`sort_order`、`icon`、`color` 可改。
- 一律**按固定 id 判断**，不看本机现状；非系统 id 不得声称 `is_system = 1`。
- 兜底分类：支出 → 待分类，收入 → 其他收入（`FALLBACK_CATEGORY_ID_BY_TYPE`）。
- **补充裁定（2026-11-30）：所有分类（含普通分类）创建后都不能改 `type`**，想换类型就新建分类。规则在 `checkCategoryChange` 里，它已经包含系统分类规则。

### 签名
```ts
const SYSTEM_CATEGORIES: Readonly<{ cat_exp_uncategorized: 'expense'; cat_inc_other: 'income' }>;
type SystemCategoryId = 'cat_exp_uncategorized' | 'cat_inc_other';
const SYSTEM_CATEGORY_IDS: readonly SystemCategoryId[];
const FALLBACK_CATEGORY_ID_BY_TYPE: Readonly<Record<'expense' | 'income', SystemCategoryId>>;

function isSystemCategoryId(id: unknown): id is SystemCategoryId;
function fallbackCategoryId(type: 'expense' | 'income'): SystemCategoryId;

interface CategoryLike { id: string; type: string; is_system: number; hidden: number; deleted_at: number | null }
type SystemCategoryCheck =
  | { ok: true }
  | { ok: false; code: 'SYSTEM_CATEGORY';
      violations: { field: 'id' | 'type' | 'is_system' | 'deleted_at' | 'hidden';
                    reason: 'ID_CHANGED' | 'TYPE_CHANGED' | 'NOT_SYSTEM' | 'DELETED' | 'HIDDEN' | 'FAKE_SYSTEM' }[] };
function checkSystemCategoryChange(before: CategoryLike | undefined, after: CategoryLike): SystemCategoryCheck;

/** 通用检查（推荐调用这个）：所有分类 type 不可改 + 系统分类规则 */
type CategoryRuleCode = 'CATEGORY_TYPE_IMMUTABLE' | 'SYSTEM_CATEGORY';
type CategoryChangeCheck =
  | { ok: true }
  | { ok: false;
      code: CategoryRuleCode;      // 主码：有系统分类违规时为 SYSTEM_CATEGORY，否则 CATEGORY_TYPE_IMMUTABLE
      codes: CategoryRuleCode[];   // 涉及的全部规则码
      violations: { rule: CategoryRuleCode; field: ...; reason: ... }[] };  // field / reason 同上
function checkCategoryChange(before: CategoryLike | undefined, after: CategoryLike): CategoryChangeCheck;

/** 客户端修复用：系统 id 修回 is_system=1 / 正确 type / 未删除 / 未隐藏；非系统 id 去掉 is_system。不改时间戳 */
function normalizeSystemCategory<T extends CategoryLike>(c: T): T;

/** 引用完整性（客户端用）：不 ok 时给出同类型兜底 */
function checkCategoryRef(category: { type: string; deleted_at: number | null } | undefined, type?: 'expense' | 'income'):
  { ok: true } | { ok: false; problem: 'MISSING' | 'DELETED' | 'TYPE_MISMATCH'; fallback: SystemCategoryId };
```

`checkCategoryChange` 的判定：
- before 存在、id 相同、`type` 不同：任何分类都拒，违反项为 `{ rule: 'CATEGORY_TYPE_IMMUTABLE', field: 'type', reason: 'TYPE_CHANGED' }`。
- before 为 undefined（新建，或本机 / 服务端缺失）：不比较 type，但系统分类规则仍按固定清单检查。
- before 与 after 的 id 不同：视为两条不同的分类，不比较 type；涉及系统 id 时只报 `SYSTEM_CATEGORY / ID_CHANGED`。
- 系统分类改 type：两条都报，即 `SYSTEM_CATEGORY / TYPE_CHANGED` 和 `CATEGORY_TYPE_IMMUTABLE / TYPE_CHANGED`，主码 `SYSTEM_CATEGORY`。
- `checkSystemCategoryChange` 签名和语义不变：它只管系统分类，普通分类改 type 它不拦。

### 前端怎么调用（由前端改 app/）
**编辑分类、恢复、同步合并都改调 `checkCategoryChange`**（系统分类规则已包含在内），不要只调 `checkSystemCategoryChange`。分类编辑界面不提供类型切换（设计已确认）。
- **分类管理页（首包）**：`isSystemCategoryId(c.id)` 为真时隐藏"删除""隐藏"按钮，类型不可选；名字、排序、图标照常可改。
- **恢复**（`backup.ts` 的 categories 分支）：把现在的 `cur?.is_system === 1` 判断换成 `checkCategoryChange(cur, r)`，不 ok 就跳过并写进 `rejected`，原因用 `violations` 的 reason。本机缺失系统分类时，规则照样生效（修 review P2-1）。
- **同步合并**（`core/sync.ts` 的 `mergePulled` / `mergeConflict`，**迭代 2 打开同步前必须接上**）：对 categories 写入前调用 `checkCategoryChange(local, server)`。不 ok 时有两种做法：
  1. 不写入，丢弃 outbox 项，记日志；
  2. 写入 `normalizeSystemCategory(server)` 修复后的版本（保留对方改的名字、排序）。只对 `SYSTEM_CATEGORY` 适用；`CATEGORY_TYPE_IMMUTABLE` 就保留本地版本、不写入。

  系统分类违规建议用第 2 种，本机缺失系统分类时也能补回来。
- **引用完整性（只用于历史脏数据）**：新数据已经不可能改 type。`checkCategoryRef` 保留下来，处理旧备份、旧设备上已有的失配引用：恢复、导入、合并交易 / 规则 / 预算时，用 `checkCategoryRef(cats.get(row.category_id), row.type)` 检查，不 ok 就把 `category_id` 改成 `fallback`，并计数提示"N 条改为待分类 / 其他收入"。
- **种子修复**：本机缺失系统分类（旧数据或被写坏）时，用种子补回，再过一遍 `normalizeSystemCategory`。

### 服务端怎么用（迭代 2，打开同步的门槛）
`api/src/sync.ts` push 时，对 categories 的每条记录在字段校验之后、写库之前调用 `checkCategoryChange(现有记录 | undefined, 新记录)`。不 ok 的单条拒绝：`rejected[] = { table: 'categories', id, code: 结果的 code（SYSTEM_CATEGORY 或 CATEGORY_TYPE_IMMUTABLE）, message: violations 列表 }`，其他记录照常处理。同时在 `api/openapi.yaml` 的拒绝码枚举里加 `SYSTEM_CATEGORY` 和 `CATEGORY_TYPE_IMMUTABLE`。服务端**不做**交易 / 规则对分类的外键检查（理由见 08 文档 2.5）。

## 后端怎么引用（已完成）
- `api/src/schema.ts` 只有一行 `export * from '@jizhang/schema'`，其他文件照旧 `from './schema'`。
- 解析配置：`api/tsconfig.json` 的 `paths`、`api/vitest.config.ts` 的 `resolve.alias`、`api/wrangler.toml` 的 `[alias]`（`@jizhang/schema`、`zod/mini`）。
- `wrangler deploy --dry-run` 本地打包验证：Worker 里只有一份 zod（mini + core）。

## 修改规则时
改这里等于同时改前后端。新增系统分类时：在 `src/system-categories.ts` 的 `SYSTEM_CATEGORIES` 加一行 `id: type`，同步前端种子（`is_system = 1`），再补测试。改完要跑 `cd api && pnpm test`，并同步 `api/openapi.yaml` 里对应的字段约束和 `docs/08-backend-design.md`。如果改了备份格式，`BACKUP_SCHEMA` 要加 1。
