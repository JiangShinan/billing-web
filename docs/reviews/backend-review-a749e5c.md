# 后端 review：a749e5c（恢复 / 导入接入 shared/schema）、07b93c7（恢复文件 5 MB）、系统分类保护

- 评审人：后端（记账App-后端）；2026-11-30 12:10（UTC+8）
- 范围：只读。行号按 HEAD（9e5fe87 之后的 main，含 a749e5c、07b93c7、e9ce9f4、3836227）的已提交版本；前端工作区里未提交的改动（`MePage.tsx`、`sec02-restore.qa.test.ts` 等）不在范围内。没有改 `app/` 和 `api/`。
- 验证方式：`git archive HEAD app shared` 解到 `/tmp/rev`，用 app 自己的依赖 `vite build`（不写 `app/dist`）、跑 `scripts/check-size.mjs`；在副本里加临时 vitest 用例（`/tmp/rev/app/src/__tests__/zz-review.test.ts`，fake-indexeddb）复现下面的反例。

## 结论：**有条件通过**

没有 P0。恢复路径本身做得对：先整体校验再写库、写库在一个事务里、raw 保留、5 MB 在读文件前判断、懒加载边界成立。
条件是 **P1-1（系统分类保护只在恢复路径，同步路径和服务端都没有）必须在迭代 2 打开同步之前修好**，前后端各一半。P2 可以排进迭代 2。

| 编号 | 级别 | 一句话 | 归属 |
|---|---|---|---|
| P1-1 | P1 | 系统分类保护可经同步绕过：服务端照收、`mergePulled` 照写 | 后端 + 前端 |
| P2-1 | P2 | 保护靠"本机这条是不是系统分类"判断，本机缺失时可被写回成普通分类 | 前端（规则放 shared/schema） |
| P2-2 | P2 | 引用完整性：交易 / 规则可引用不存在或类型不符的分类，种子分类可被改 type | 前端为主，后端跟进 |
| P2-3 | P2 | `$ZodType` 门禁现在可靠，但只有一个特征串、没有正向对照 | 前端 / 运维 |
| P2-4 | P2 | 5 MB 边界没测"正好等于"；CSV 账单导入还没有大小上限 | 前端 |
| P2-5 | P2 | 测试缺反例：同步路径、本机缺失系统分类、引用完整性、写库中途失败回滚 | 前端 |

## 1. 已核实没问题的项

1. **首包没有 zod**：HEAD 构建后首包 `index-*.js` 107.7 KB gzip，`$ZodType` 和 `major:4`（zod 版本对象）都是 0 次；`@jizhang/schema` + zod/mini 都在懒加载块 `src-*.js`（9.1 KB gzip，≤ 20 KB）。`backup.ts:10` 静态引用的只有 `@jizhang/schema/limits`（不含 zod）；`backup.ts:129`、`db.ts:230` 都是 `import()`。懒加载块在 `sw.js` 的预缓存清单里，离线也能恢复。
2. **`$ZodType` 门禁不是假的**（`app/scripts/check-size.mjs:30`）：minify 以后 zod 的类名字符串 `"$ZodType"` 仍然存在（它是 `$constructor("$ZodType", …)` 的字符串参数，压缩器不会改），懒加载块里正好 1 次。反向实验：在副本 `main.tsx` 里静态 `import { parseBackupFile } from '@jizhang/schema'`，门禁报"首包 … 里有 zod（$ZodType）"并失败；只静态引用 `zod/locales` 也会被抓到。改进建议见 P2-3。
3. **按本机口径用、raw 保留**：`backup.ts:130` 用 `parseBackupFile(data, { mode: 'local', now: nowMs() })`，`raw` 按 `localTransactionSchema` 保留（≤16384 字符）；备份里 raw 为 null 时 `withLocalRaw`（`backup.ts:174`、`:195-198`）沿用本机 raw，符合 B1 / F7。
4. **先整体校验、再写库**：`parseBackupFile` 在事务外一次跑完；外壳不合法直接抛中文错误、一条不写（`backup.ts:131-138`）。逐条失败的进 `rejected`，计入"跳过"。
5. **写库事务化**：5 张表和 `outbox` 在同一个 `db.transaction('rw', …)` 里（`backup.ts:142-190`），动态 import 在事务之外，避免 Dexie 事务提前提交。实测：让 `outbox.bulkPut` 抛错，`restoreBackup` 失败后 `transactions` 条数为 0，**不会留下半份数据**。
6. **5 MB 在读之前判断**：`readBackupFile`（`backup.ts:207-209`）先比较 `file.size > MAX_RESTORE_BYTES`，再 `file.text()`；测试用 `vi.fn()` 证明超限时没调用 `text()`（`export.test.ts:305-310`）。`MAX_RESTORE_BYTES = 5 * 1024 * 1024`（`backup.ts:201`），与共享常量 `MAX_BACKUP_FILE_BYTES`（d156590）同值。判断用 `>`，所以正好 5 MiB 允许。
7. **恢复路径的系统分类保护**（`backup.ts:156-169`），下面 4 种都拦住了，并且都有测试（`export.test.ts:396-433`）：
   - 改同 id 系统分类的字段（改名）；
   - 把 `is_system` 改成 0 再改 / 删；
   - 用 `deleted_at` 软删；
   - 新增 `is_system = 1` 的分类。

   同一份种子往返恢复算"已是最新"，不算坏行。
8. **导入路径**（`db.ts:226-252`）：逐行用 `localTransactionSchema` 校验，校验在事务外，坏行跳过；要求 `source` 是 wechat / alipay 且有 `external_id`。

## 2. 问题清单

### P1-1 系统分类保护可经同步绕过【P1，后端 + 前端，迭代 2 开同步前必须修】
- **位置**：
  - 前端 `app/src/core/sync.ts:61`（`mergePulled`）、`:73`（`mergeConflict`）：直接用服务端记录覆盖本地，不看 `is_system`。
  - 后端 `api/src/sync.ts:133` 只做字段校验（`shared/schema/src/index.ts:75` 的 `is_system` 只是 0/1），没有任何系统分类规则。
- **复现**：
  - 前端：`mergePulled('categories', 本机待分类, { ...待分类, is_system: 0, deleted_at: NOW, updated_at: NOW }, false)` 返回 `write = { is_system: 0, deleted_at: NOW }`，会写进本地。
  - 后端：同一账号下任何客户端（旧版本、改过的客户端、有 bug 的设备）push 一条 `cat_exp_uncategorized` 的 `is_system: 0` / `deleted_at` 非空记录，或新增 `is_system: 1` 的分类，服务端都会接收入库，再经 pull 分发到所有设备。恢复路径的保护因此可以被绕过。
- **影响**："待分类 / 其他收入"是导入和兜底分类，被删除或降级后，导入的无分类交易无处归属，统计口径也会变。
- **建议修法**：
  1. 在 `shared/schema/src/limits.ts` 加固定清单 `SYSTEM_CATEGORY_IDS = ['cat_exp_uncategorized', 'cat_inc_other']`，以及每个 id 对应的 type。再在 shared/schema 里加一个纯函数 `checkSystemCategory(row)`，规则：
     - 系统 id：必须 `is_system = 1`、`deleted_at = null`、type 不变；
     - 非系统 id：必须 `is_system = 0`。
  2. **后端**：push 时对 categories 调用这个函数，违反的单条拒绝。建议新增 rejected code `SYSTEM_CATEGORY`，同步更新 openapi。另外加测试。
  3. **前端**：`mergePulled` / `mergeConflict` 写入前调用同一个函数，违反的不写入、丢弃 outbox 项并记日志；恢复路径也改用它（见 P2-1）。
  4. **需要 PM 定**：系统分类的改名、排序、隐藏、改图标是否允许？目前恢复路径一律拦，但如果迭代 2 有"分类管理"可以排序或隐藏系统分类，前后端规则要一致，只锁 `is_system`、`deleted_at`、`type`，其余字段放行。
- **后端待办**：上面第 2 步由后端做。按这次的要求，这次没有改 api，先报。

### P2-1 保护依赖"本机这条是不是系统分类"【P2，前端；规则放 shared/schema】
- **位置**：`app/src/backup.ts:158`（`if (cur?.is_system === 1)`）、`:165`。
- **复现**：本机的"待分类"不存在时（只能由 P1-1 的同步路径或旧数据造成），恢复一份 `cat_exp_uncategorized` 的 `is_system: 0, name: '改名'` 记录，会被当作普通分类新增。实测写入后 `is_system: 0`、`name: '改名'`，系统分类就此消失。
- **建议修法**：按固定 id 清单判断（P1-1 的 `checkSystemCategory`），不依赖本机现状。本机缺失系统分类时，用种子补回（`seedCategories()`）。

### P2-2 引用完整性【P2，前端为主；后端跟进】
- **位置**：`app/src/backup.ts:154-182`（恢复不检查引用）；`app/src/db.ts:226-252`（导入不检查 `category_id`）；后端 `api/src/sync.ts` 同样不检查。
- **复现（都被接受）**：
  - 交易 `category_id: 'cat_nope'`（不存在）：`added 1`。
  - 交易引用类型不符的分类（支出交易挂到 `cat_inc_salary`）：`added 1`。
  - 规则 `category_rules.category_id: 'cat_nope'`：`added 1`。
  - 把非系统种子 `cat_exp_food` 的 `type` 改成 `income`：`updated 1`，已有的支出交易随之挂在一个收入分类上。
- **影响**：
  - 账本行的分类名显示为空（`App.tsx:85` 用 `?? ''`）；
  - CSV 的分类列输出裸 id（`core/csv.ts:45`）；
  - 统计按 id 分组会多出无名分类；
  - 规则命中后会把导入的交易归到不存在的分类。
- **建议修法（前端）**：恢复和导入时在事务内检查引用。引用不存在、已删除或类型不符时，改挂到同类型的系统分类（待分类 / 其他收入），并在 `rejected` / 提示里写"N 条改为待分类"；不要整条拒绝，免得丢账。分类的 `type` 不允许修改，可以放进 shared/schema 的业务函数。
- **后端**：push 时各表记录可能分批、乱序到达，服务端做强外键会误拒，建议不做硬约束。跟进项是在 08 文档写明"引用完整性由客户端保证、服务端宽松"，并对"分类 type 被修改"按 P1-1 同样的方式拒绝。

### P2-3 `$ZodType` 门禁只有一个特征串、没有正向对照【P2，前端 / 运维】
- **位置**：`app/scripts/check-size.mjs:30`。
- **现状**：当前 zod 4.6.7 下可靠（见 1.2 的正反实验）。但它依赖 zod 内部类名这一个字符串，zod 升级改名后门禁会**静默失效**，而且没有任何东西会报错。
- **建议修法**：
  - 加正向对照：至少一个懒加载块里必须能找到 `$ZodType`，找不到就让门禁失败并提示"zod 特征串变了，请更新门禁"。
  - 特征串改成"任一命中即判为有 zod"的列表：`$ZodType`、`_zod`、`ZodMini`。
  - 首包的定义（`index.html` 直接引用的入口 + modulepreload）没问题，保持。

### P2-4 5 MB 边界与 CSV 上限【P2，前端】
- **位置**：`app/src/__tests__/export.test.ts:311`；`app/src/db.ts:226`。
- **问题**：
  - 测试名叫"正好 5 MB 以内照常解析"，实际只用了几十字节的 Blob，没测 `size === MAX` 允许、`MAX + 1` 拒绝这一对边界（只测了 `MAX + 1`）。
  - 账单 CSV 导入的读文件代码迭代 2 才有，目前 `importTransactions` 收的是已解析好的行，**没有文件大小上限**。
- **建议修法**：
  - 补一条 `{ size: MAX_RESTORE_BYTES, text: () => '{"app":"jizhang","schema":2}' }` 能解析的用例。
  - `MAX_RESTORE_BYTES` 改为从 `@jizhang/schema/limits` 引用 `MAX_BACKUP_FILE_BYTES`（d156590，同值，不带 zod），前后端只留一份常量。
  - 迭代 2 的 CSV 读取也必须先 `file.size > MAX_BACKUP_FILE_BYTES` 再读，并加同样的测试。

### P2-5 测试覆盖缺的反例【P2，前端】
现有测试覆盖了：坏字段、未来时间、`__proto__`、schema 外壳、raw 保留，以及恢复路径的 4 种系统分类改写。还缺下面几条，建议补到 `export.test.ts` / `sync` 测试里：
1. `mergePulled` / `mergeConflict` 收到改写系统分类的服务端记录（P1-1），应不写入。
2. 本机缺失系统分类时恢复 `is_system: 0` 版本（P2-1）。
3. 引用不存在 / 已删除 / 类型不符的分类，以及种子被改 `type`（P2-2）。
4. 写库中途失败整体回滚。行为已经正确（实测 OK），但缺一条回归测试，防止以后有人把 `bulkPut` 挪出事务。
5. 5 MB 正好等于上限（P2-4）。

## 3. 小建议（不计入问题）
- `db.ts:230` 为了调用 `z.safeParse` 直接 `import('zod/mini')`，让 app 代码依赖 zod 的 API 形态。可以在 shared/schema 里提供 `parseImportRow(row)` 之类的函数，app 只依赖共享模块。体积不变，因为同一个 zod 已被 `dedupe`。
- `backup.ts:133`：schema 是 `NaN` / 小数 / 字符串时提示"不是记账 App 导出的 JSON 文件"，其他外壳错误提示"结构不对"，两种口径都可以接受，PM 文案统一时顺便看一眼即可。

## 4. PM 裁定、归属与排期（2026-11-30 12:15 UTC+8 更新）

### 4.1 裁定（(a)(b)，ADR-0018）
- (a) 系统分类：`cat_exp_uncategorized`（待分类，expense）、`cat_inc_other`（其他收入，income；PM 补充裁定列入，与前端种子一致，两条都已是 `is_system = 1`）。
  - `id`、`type`、`is_system` 不可改，不可删（含 `deleted_at` 软删），不可隐藏（`hidden`）；`name`、`sort_order`、`icon`、`color` 可改。
  - 一律按固定 id 判断。
  - 兜底：支出 → 待分类，收入 → 其他收入。
- (b) 引用完整性由客户端保证，服务端不加硬外键（理由见 08 文档 2.5）。
- (c) 补充裁定（2026-11-30）：**所有分类创建后都不能改 type**，普通分类也一样；想换类型就新建分类，设计不放类型切换。共享函数 `checkCategoryChange`（已包含系统分类规则）拒绝码为 `CATEGORY_TYPE_IMMUTABLE`。`checkCategoryRef` 只用于处理历史脏数据。

### 4.2 归属与排期
| 项 | 内容 | 归属 | 时间 | 状态 |
|---|---|---|---|---|
| 共享模块 | `@jizhang/schema/system-categories`（不含 zod，全部 0.8 KB gzip）：清单、`isSystemCategoryId`、`checkCategoryChange`（补充裁定）、`checkSystemCategoryChange`、`normalizeSystemCategory`、`checkCategoryRef`、`FALLBACK_CATEGORY_ID_BY_TYPE`；测试 `api/test/system-categories.test.ts` | 后端 | 现在 | ✅ 4a755ef |
| P1-1 服务端 | push 对 categories 逐条调用 `checkCategoryChange`，违反的单条拒绝 `SYSTEM_CATEGORY` / `CATEGORY_TYPE_IMMUTABLE`（普通分类改 type 也拒）；`api/openapi.yaml` 拒绝码枚举加这两个码；集成测试 | 后端 | **迭代 2 打开同步前（门槛）** | 待办 |
| P1-1 前端 | `core/sync.ts` 的 `mergePulled` / `mergeConflict` 写入前调用 `checkCategoryChange`（系统分类违规建议写入 `normalizeSystemCategory` 修复后的版本，type 违规保留本地） | 前端 | **迭代 2 打开同步前（门槛）** | 待办 |
| P2-1 | 恢复路径改用 `checkCategoryChange(cur, r)`；本机缺失时用种子补回 | 前端 | 迭代 1 收尾 | 待办 |
| P2-2 | 恢复、导入、合并时用 `checkCategoryRef` 改挂兜底分类并提示条数 | 前端（共享函数已由后端提供） | 迭代 1 收尾 | 待办 |
| P2-3 | `check-size` 加正向对照和多个特征串 | 前端 / 运维 | 迭代 1 收尾 | 待办 |
| P2-4 | 正好 5 MB 的边界测试；改用共享常量 | 前端 | 迭代 1 收尾 | ✅ 54bf70e（前端已提交） |
| P2-5 | 下面 4.3 的反例用例 | QA | 迭代 1 收尾 | 待办 |
| 分类管理页 | `isSystemCategoryId` 为真时隐藏"删除""隐藏"按钮、锁定类型 | 前端 | 有分类管理页时 | 待办 |

### 4.3 QA 可直接用的规则与反例清单
记法：`before → after`；"拒"表示 `checkCategoryChange` 不通过，括号里是违反项（未写规则的都是 `SYSTEM_CATEGORY`）。前 12 条在恢复、同步合并、服务端 push（迭代 2）三条路径上都应得到同样结果。

| # | 场景 | 期望 |
|---|---|---|
| 1 | 待分类改名 / 改排序 / 改图标 / 改颜色 | 通过 |
| 2 | 其他收入改名 / 改排序 / 改图标 | 通过 |
| 3 | 系统分类 `type` 改成另一类 | 拒（type:TYPE_CHANGED） |
| 4 | 系统分类 `is_system: 0` | 拒（is_system:NOT_SYSTEM） |
| 5 | 系统分类 `deleted_at` 非空（软删） | 拒（deleted_at:DELETED） |
| 6 | 系统分类 `hidden: 1` | 拒（hidden:HIDDEN） |
| 7 | 降级 + 删除 + 隐藏一起 | 拒，3 个违反项全部列出 |
| 8 | 系统分类换 id（before 是系统 id，after 是别的 id） | 拒（id:ID_CHANGED） |
| 9 | 本机**缺失**待分类，备份 / 服务端给一条 `is_system: 0` 的待分类 | 拒（is_system:NOT_SYSTEM）；客户端用种子或 `normalizeSystemCategory` 补回 |
| 10 | 本机缺失其他收入，收到 `type: expense` 或已删除 / 隐藏的版本 | 拒（对应违反项） |
| 11 | 新增非系统 id 且 `is_system: 1`（如 `cat_fake_sys`） | 拒（is_system:FAKE_SYSTEM） |
| 12 | 已有普通分类改成 `is_system: 1` | 拒（is_system:FAKE_SYSTEM） |
| 13 | 普通分类删除 / 隐藏 / 改名 / 改排序 / 改图标 | 通过 |
| 13a | **普通分类改 type**（如餐饮 expense → income） | 拒（`CATEGORY_TYPE_IMMUTABLE` / type:TYPE_CHANGED）；编辑界面不提供切换，恢复 / 合并 / 服务端 push 都要拒 |
| 13b | 系统分类改 type | 拒，两条都报（`SYSTEM_CATEGORY` / TYPE_CHANGED + `CATEGORY_TYPE_IMMUTABLE` / TYPE_CHANGED），主码 `SYSTEM_CATEGORY` |
| 13c | 新建分类（本机没有这个 id），任意 type | 通过（不比较 type） |
| 14 | 交易引用不存在的分类 | 客户端改挂同类型兜底（`MISSING`），提示条数；服务端照收 |
| 15 | 交易引用类型不符的分类（支出挂收入分类，**历史脏数据**） | 客户端改挂（`TYPE_MISMATCH`）；服务端照收 |
| 16 | 新建交易引用已删除分类 | 客户端改挂（`DELETED`）；历史交易保留原引用（PRD FR-3.2） |
| 17 | 规则 / 预算引用不存在的分类 | 客户端改挂（`MISSING`）；服务端照收 |
| 18 | `__proto__` / `constructor` 作为分类 id | 不算系统分类 |
| 19 | 恢复写库中途失败 | 整体回滚，0 条写入 |
| 20 | 恢复文件正好 5 MiB / 多 1 字节 | 允许 / 读之前拒绝 |

后端单测已覆盖 1–13c、18（`api/test/system-categories.test.ts`，以及 `shared-schema.test.ts` 里的 5 MiB 常量）。14–17、19–20 需要在前端路径上做集成测试。
