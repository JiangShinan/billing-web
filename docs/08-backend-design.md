# 08 后端设计：同步 API、D1、Access 校验、R2 备份与威胁建模

> 状态：提议（待 PM 复核）｜ 作者：后端 bot（兼安全负责人）｜ 日期：2026-11-30（UTC+8）
> 关联：PRD 7.7 / 7.8 / 7.9 / 8 / 9；团队规范 3.3；前端 `app/src`（Dexie v1）与 `docs/09-iter1-frontend-plan.md`（Dexie v2 计划）
> 代码：`api/`（Wrangler + Hono + zod + jose）｜ 接口契约：`api/openapi.yaml`（OpenAPI 3.1）｜ ADR：0013（同步，原规范 0002）/ 0014（Worker 验 JWT 与 PWA 登录，原 PRD/规范 ADR-0003）/ 0015（备份，原规范 0006）/ 0016（后端框架）
> 2026-11-30 12:20（UTC+8）更新：2.5 加补充裁定——所有分类创建后不能改 type（checkCategoryChange，拒绝码 CATEGORY_TYPE_IMMUTABLE，迭代 2 门槛）。
> 2026-11-30 12:15（UTC+8）更新：新增 2.5 系统分类保护与引用完整性（PM 裁定，ADR-0018）；SYSTEM_CATEGORY 拒绝码列为迭代 2 门槛。
> 2026-11-30 12:05（UTC+8）更新：4.8 节加 N4 冲突备份保留最近 5 份（PM 裁定）。
> 2026-11-30 11:45（UTC+8）更新：按 PM 裁定 N3 / N4 细化 4.8 节 CURSOR_RESET 流程（冲突备份、同步暂停）。
> 2026-11-30 11:36（UTC+8）更新：按 PM 裁定 B1（raw 不上云）、B2（CURSOR_RESET 先导出再丢弃）、F8（settings / budget_alerts 只存本机，budgets 同步）修订，见 2.4、4.4、4.8、11、12 节与迁移 0003。
> 约束：Cloudflare Workers + D1 + R2 免费层；不买服务器、不注册账号、不碰真实 Cloudflare 账号；本文所有验证均在本地 Miniflare（workerd）完成。

---

## 0. 顶尖后端工程师会怎么做（开工前检查清单与本次做法）

| # | 顶尖做法 | 本次如何做到 | 自评 |
|---|---|---|---|
| 1 | **契约先行**：先定数据模型和 API 契约，再写实现；契约可机读、可校验 | 先对齐前端 `core/types.ts` 字段，再写 `api/openapi.yaml`（Redocly lint 通过，0 错误）；实现用 zod 按同一契约逐条校验 | ✅ |
| 2 | **同步协议按"会断网、会重试、会乱序、会并发"设计** | 服务端单调游标（不依赖客户端时钟做增量）；记录级 LWW 天然幂等；请求级 `Idempotency-Key` 重放返回同一响应；单批原子提交；游标带 epoch 应对覆盖式恢复 | ✅ |
| 3 | **数据隔离写进主键，不靠"记得加 WHERE"** | 所有业务表主键 `(user_id, id)`；`user_id` 只取自已验签 JWT 的 `sub`，请求体里的任何用户字段一律忽略；测试覆盖"B 用同 id 覆盖 A"失败 | ✅ |
| 4 | **为免费额度设计**：每个查询走索引、批量写、控制每次调用的查询数 | 一张表一条 `json_each` 批量 upsert（避开 D1 每语句 100 参数限制）；push 约 8–12 条查询、pull 2 条（免费版上限 50）；附 `EXPLAIN QUERY PLAN`（第 3.4 节），全部命中索引 | ✅ |
| 5 | **纵深防御**：Access 之外 Worker 自己验 JWT；失败即关闭 | 校验 RS256 签名（JWKS 按 kid、缓存 10 分钟、未知 kid 刷新）、iss、aud、exp/nbf（60 秒容差）、sub 非空；配置缺失或仍是占位值 → 500 拒绝一切；写请求再校验 Origin + JSON Content-Type 防 CSRF；可选邮箱白名单 | ✅ |
| 6 | **Schema 演进可回放、只增不破** | `wrangler d1 migrations`；0001 初始、0002 只加表（演示加法式迁移）；测试启动时自动应用全部迁移；破坏性变更走 expand/contract + Time Travel 书签 | ✅ |
| 7 | **备份是功能**：定时、可校验、可恢复、演练过 | Cron 每日 03:00（UTC+8）导出 gzip JSON 到 R2（与前端备份格式兼容、带 sha256 与 schema 版本），写后 head 校验，30 天保留；恢复脚本 merge / replace 两种模式；本地演练"误删 + 写坏 → 回到备份时刻"通过 | ✅ |
| 8 | **日志可用但不泄密** | 结构化 JSON 日志，只记事件、计数、耗时、错误码；不记金额、备注、交易对方、原始行；错误响应不带堆栈 | ✅ |
| 9 | **威胁建模而不是"感觉安全"** | STRIDE 表逐项列威胁 → 缓解 → 验证方式（第 7 节），每条可测的都有自动化测试 | ✅ |
| 10 | **发现上游不一致就说出来，不默默迁就** | 第 2.4 节列出 10 项与前端/PRD 的不一致和建议，其中 2 项会导致同步后丢数据（默认分类时间戳、SW 吞掉登录跳转） | ✅ |
| 11 | **本地可完整运行、零账号** | `wrangler dev --local` 冒烟通过；`vitest` + `@cloudflare/vitest-plugin` 跑 37 个用例；JWKS 用本地生成的 RSA 密钥模拟 | ✅ |
| 12 | **不越权**：花钱、建云资源、对外发送都先报批 | 未登录任何账号；`wrangler.toml` 全为占位值；所需账号/密钥只列清单（第 10 节） | ✅ |

> ADR 编号说明：团队规范原预留 0002（同步）、0003（认证与 iOS PWA 登录）、0006（备份）。现 `docs/adr/` 中 0001–0003 属运维（正改号为 0010–0012）、0007–0009 属前端，按 PM 要求后端从 0013 起编：**ADR-0013 同步协议（原 0002）/ ADR-0014 Worker 端 JWT 校验与 PWA 登录体验（即 PRD 第 7.9、11 节所说的 ADR-0003 风险方案）/ ADR-0015 备份与恢复（原 0006）/ ADR-0016 后端框架与校验库**。运维的 Access 访问策略 ADR 结论（静态壳公开、只保护 `/api/*`、720h、精确邮箱、OTP）与本文一致。

---

## 1. 架构总览

```
iPhone / Mac 浏览器（PWA，IndexedDB 为唯一读写源）
   │  同源 https://jz.<域名>/
   ├── /            → Cloudflare Pages（静态 App Shell，公开，不含任何数据）
   └── /api/*       → Cloudflare Access（只保护这一段）→ Worker（再验 JWT）
                                                         ├── D1（主库，Time Travel 7 天）
                                                         └── R2（每日备份 30 天）  ← Cron 19:00 UTC = 03:00 UTC+8
```

- 同源部署：Pages 项目绑定自有域名，Worker 用路由 `jz.<域名>/api/*` 接管 API。没有 CORS、没有预检；Access 的 `CF_Authorization` Cookie 自然随同源请求发送；CSP `connect-src 'self'` 即可。
- `workers_dev = false`：关闭 `*.workers.dev`，避免绕过 Access 直连 Worker（即便直连，Worker 也会因缺 JWT 返回 401）。
- 接口版本前缀 `/api/v1`；不兼容变更时并行提供 `/api/v2`。

## 2. 数据模型与前端对齐

### 2.1 对齐原则

| 项 | 约定（与前端一致） |
|---|---|
| 字段名 | 与 `app/src/core/types.ts` 完全一致（snake_case），API 收发的记录 = 前端 Dexie 记录，不做映射 |
| ID | 客户端生成 ULID；默认分类为固定 id（`cat_exp_food` 等），服务端接受 `^[0-9A-Za-z_-]{1,64}$` |
| 时间 | UTC 毫秒整数：`created_at` / `updated_at` / `deleted_at` / `occurred_at` |
| 版本 | `updated_at`（客户端打戳，单调：`max(now, prev+1)`，见前端计划 4.2）+ `device_id`；服务端另存 `server_seq`（游标）与 `server_updated_at`（审计），这两列不下发 |
| 软删除 | `deleted_at` 非空 = 墓碑；永不物理删除；撤销 = 置 null 并重新打戳。墓碑与普通修改走同一条 LWW 规则同步 |
| 金额 | 整数分，非 0，`|x| ≤ 999,999,999`；负数只允许 `type=expense`（退款冲减，PRD 7.6.4 R3） |
| 同步范围（v1） | **同步**：transactions、categories、budgets（预算要同步）、category_rules、import_batches。**只存本机、不同步**：settings、budget_alerts（PM 裁定 F8），以及 transactions 的 `raw` 字段（PM 裁定 B1）。changes 里出现 settings / budget_alerts 会被 400 整批拒绝 |
| `raw`（原始账单行） | **不上云**：服务端无此列（迁移 0003 删除），zod 白名单不含 `raw`，推送里带了会被剥离、不存储，push_log 只存请求体哈希与响应、不存请求体；拉取 / 冲突 / 备份都不含 `raw`。理由：隐私最小化（PRD 第 8 节"账单原始文件不出浏览器"），导入去重只靠 `source + external_id`。**前端应用服务端记录时必须保留本地 `raw`，不能用 null 或缺省覆盖** |

### 2.2 D1 表结构（迁移文件原文）

`api/migrations/0001_init.sql`：

```sql
-- 0001_init：记账 App 云端主库初始结构（D1 / SQLite）
-- 约定：字段名与前端 Dexie（app/src/core/types.ts）一致；时间为 UTC 毫秒；金额为整数分。
-- 所有业务表主键为 (user_id, id)，user_id 来自 Access JWT 的 sub，绝不取自请求体。
-- 不建外键：同步时记录到达顺序不确定（交易可能先于分类到达），引用完整性由客户端保证。

-- 每个用户的同步状态：seq 为服务端单调游标，epoch 在“覆盖式恢复”时 +1，迫使客户端全量重拉。
CREATE TABLE user_state (
  user_id    TEXT    NOT NULL PRIMARY KEY,
  seq        INTEGER NOT NULL DEFAULT 0,
  epoch      INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE transactions (
  user_id            TEXT    NOT NULL,
  id                 TEXT    NOT NULL,
  type               TEXT    NOT NULL CHECK (type IN ('expense', 'income')),
  amount_cents       INTEGER NOT NULL CHECK (amount_cents <> 0 AND abs(amount_cents) <= 999999999),
  category_id        TEXT    NOT NULL,
  occurred_at        INTEGER NOT NULL,
  note               TEXT    NOT NULL DEFAULT '',
  channel            TEXT    CHECK (channel IS NULL OR channel IN ('wechat', 'alipay', 'bank', 'cash', 'other')),
  exclude_from_stats INTEGER NOT NULL DEFAULT 0 CHECK (exclude_from_stats IN (0, 1)),
  source             TEXT    NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'wechat', 'alipay')),
  external_id        TEXT,
  counterparty       TEXT,
  raw_channel        TEXT,
  refund_of          TEXT,
  import_batch_id    TEXT,
  raw                TEXT,               -- ⚠️ 已由迁移 0003 删除（PM 裁定 B1：raw 只留本地）
  created_at         INTEGER NOT NULL,
  updated_at         INTEGER NOT NULL,
  deleted_at         INTEGER,
  device_id          TEXT    NOT NULL,
  server_seq         INTEGER NOT NULL,
  server_updated_at  INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
) STRICT, WITHOUT ROWID;
-- 增量拉取：WHERE user_id = ? AND server_seq > ? ORDER BY server_seq
CREATE INDEX idx_tx_user_seq ON transactions (user_id, server_seq);
-- 导入去重 DR-1：同一用户、同一来源、同一交易单号只允许一条“未删除”记录（整批撤销后可重新导入）
CREATE UNIQUE INDEX uq_tx_user_external ON transactions (user_id, source, external_id)
  WHERE external_id IS NOT NULL AND deleted_at IS NULL;

CREATE TABLE categories (
  user_id           TEXT    NOT NULL,
  id                TEXT    NOT NULL,
  type              TEXT    NOT NULL CHECK (type IN ('expense', 'income')),
  name              TEXT    NOT NULL,
  icon              TEXT    NOT NULL,
  color             TEXT,
  sort_order        INTEGER NOT NULL DEFAULT 0,
  hidden            INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
  is_system         INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  deleted_at        INTEGER,
  device_id         TEXT    NOT NULL,
  server_seq        INTEGER NOT NULL,
  server_updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
) STRICT, WITHOUT ROWID;
CREATE INDEX idx_cat_user_seq ON categories (user_id, server_seq);

CREATE TABLE budgets (
  user_id           TEXT    NOT NULL,
  id                TEXT    NOT NULL,
  category_id       TEXT,
  amount_cents      INTEGER NOT NULL CHECK (amount_cents >= 0 AND amount_cents <= 999999999),
  effective_from    TEXT    NOT NULL CHECK (effective_from GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]'),
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  deleted_at        INTEGER,
  device_id         TEXT    NOT NULL,
  server_seq        INTEGER NOT NULL,
  server_updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
) STRICT, WITHOUT ROWID;
CREATE INDEX idx_budget_user_seq ON budgets (user_id, server_seq);

-- push 幂等：同一 Idempotency-Key 重放时直接返回首次响应；保留 7 天，由每日 Cron 清理。
CREATE TABLE push_log (
  user_id      TEXT    NOT NULL,
  key          TEXT    NOT NULL,
  request_hash TEXT    NOT NULL,
  response     TEXT    NOT NULL,
  created_at   INTEGER NOT NULL,
  PRIMARY KEY (user_id, key)
) STRICT, WITHOUT ROWID;
CREATE INDEX idx_push_log_created ON push_log (created_at);
```

`api/migrations/0002_rules_and_batches.sql`（只加表，对齐前端 Dexie v2 计划里的 `category_rules`、`import_batches`）：

```sql
-- 0002：导入相关的两张可同步表（对齐前端 Dexie v2 计划：docs/09-iter1-frontend-plan.md 4.1，以及 PRD 第 9 节）
-- 只新增表与索引，不改已有表 → 向前兼容，旧版客户端不受影响。

CREATE TABLE category_rules (
  user_id           TEXT    NOT NULL,
  id                TEXT    NOT NULL,
  keyword           TEXT    NOT NULL,
  match_field       TEXT    NOT NULL DEFAULT 'any' CHECK (match_field IN ('counterparty', 'product', 'any')),
  category_id       TEXT    NOT NULL,
  priority          INTEGER NOT NULL DEFAULT 0,
  hit_count         INTEGER NOT NULL DEFAULT 0,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  deleted_at        INTEGER,
  device_id         TEXT    NOT NULL,
  server_seq        INTEGER NOT NULL,
  server_updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
) STRICT, WITHOUT ROWID;
CREATE INDEX idx_rule_user_seq ON category_rules (user_id, server_seq);

CREATE TABLE import_batches (
  user_id           TEXT    NOT NULL,
  id                TEXT    NOT NULL,
  source            TEXT    NOT NULL CHECK (source IN ('wechat', 'alipay')),
  file_name         TEXT    NOT NULL DEFAULT '',
  period_start      INTEGER,
  period_end        INTEGER,
  count_new         INTEGER NOT NULL DEFAULT 0,
  count_dup         INTEGER NOT NULL DEFAULT 0,
  count_skipped     INTEGER NOT NULL DEFAULT 0,
  count_pending     INTEGER NOT NULL DEFAULT 0,
  imported_at       INTEGER NOT NULL,
  reverted_at       INTEGER,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  deleted_at        INTEGER,
  device_id         TEXT    NOT NULL,
  server_seq        INTEGER NOT NULL,
  server_updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, id)
) STRICT, WITHOUT ROWID;
CREATE INDEX idx_batch_user_seq ON import_batches (user_id, server_seq);
```

`api/migrations/0003_drop_transactions_raw.sql`（PM 裁定 B1）：

```sql
-- 0003：PM 裁定 B1（2026-11-30）——原始账单行 raw 不上云，只留在设备本地（隐私最小化；导入去重只靠 external_id）。
-- 为什么新增迁移而不是改 0001：迁移文件一经应用即不可修改（本地开发库、CI、他人的 .wrangler 状态可能已应用 0001）；
-- 新增 0003 在“0001 已应用”与“全新库”两种情况下结果一致，是更稳妥的做法。
-- raw 列无索引、无约束引用，SQLite ≥ 3.35 的 DROP COLUMN 可直接执行（D1 支持）。
ALTER TABLE transactions DROP COLUMN raw;
```

> 为什么新增 0003 而不是直接改 0001：0001 虽未部署到任何远程库，但已被本地开发库、测试和他人工作区的 `.wrangler` 状态应用过；迁移文件一经应用就不可修改，否则不同环境的 schema 会悄悄分叉。新增 0003 在"0001 已应用"和"全新库"两种情况下结果一致，是更稳妥的做法。已用 `wrangler d1 migrations apply DB --local` 验证 0001→0003 依次成功、`transactions` 不再有 `raw` 列。

### 2.3 结构设计说明

- **主键 `(user_id, id)` + `WITHOUT ROWID`**：按用户聚簇存储，隔离写在主键里；`STRICT` 让类型错误在写入时就报错。
- **不建外键**：同步时记录到达顺序不确定（交易可能先于其分类到达；分类删除是墓碑而非物理删除），引用完整性由客户端在本地事务中保证（前端计划 4.2"分类删除迁移"）。
- **索引只建服务端真正用到的**：每表 `(user_id, server_seq)` 用于增量拉取与备份分页；`transactions` 上一个**部分唯一索引** `(user_id, source, external_id) WHERE external_id IS NOT NULL AND deleted_at IS NULL` 落实导入去重 DR-1。PRD 第 9 节的 `(occurred_at)`、`(category_id, occurred_at)` 是**前端本地**查询用的，服务端不做统计查询，不建（每多一个索引，D1 每次写入就多算一行"rows written"）。
- **CHECK 约束兜底**：枚举值、0/1 标志、金额范围、`effective_from` 格式在数据库层再挡一次，即使应用层校验有漏洞也写不进脏数据。
- **`user_state`**：每用户一行，`seq` 为服务端单调序号（游标），`epoch` 在覆盖式恢复时 +1。
- **`push_log`**：push 幂等记录，保留 7 天，Cron 清理。

### 2.4 与前端 / PRD 的不一致及建议（需前端配合）

| # | 发现 | 影响 | 建议 | 优先级 |
|---|---|---|---|---|
| F1 | 默认分类在每台设备首次打开时以 `created_at = updated_at = Date.now()` 写入（`core/categories.ts` `defaultCategories(now, …)`） | **会丢数据**：Mac 上把"餐饮"改名后，iPhone 新装 App 再同步，iPhone 的种子 `updated_at` 更新 → LWW 胜出，把改名覆盖回"餐饮" | 种子固定 `created_at = updated_at = 0`、`device_id = 'seed'`，任何真实修改都会胜过种子；已安装设备在 Dexie 升级钩子里把"从未改过的种子"改成 0 | **P0，开同步前必须改** |
| F2 | Workbox `navigateFallback: '/index.html'` 没有排除 `/api/` | **登录失效**：会话过期后整页跳转 `/api/v1/auth/login` 会被 Service Worker 当成导航请求，直接返回缓存的 index.html，永远到不了 Access 登录页 | `workbox.navigateFallbackDenylist: [/^\/api\//]`，并确保 `/api/*` 不进任何 runtimeCaching | **P0** |
| F3 | 没有"待同步"标记 / 发件箱 | 无法知道哪些记录要推送；用 `updated_at > 上次推送时间` 判断会因时钟回拨漏推 | Dexie 新增 `outbox` 表：`'&[table+id]'`，值含 `updated_at`；每次本地写入同事务 upsert；push `accepted` 且 `updated_at` 相同才删除 | P0 |
| F4 | Dexie `&[source+external_id]` 唯一索引包含已软删除记录 | 整批撤销（软删除）后重新导入同一文件会在本地 ConstraintError；服务端是部分唯一索引（仅未删除记录） | 二选一：①重新导入时**复活原记录**（同 id，`deleted_at = null` 并重新打戳），保留现有唯一索引；②v3 改为非唯一索引，由导入逻辑在未删除记录中去重。推荐 ① | P1（迭代 2 导入前） |
| F5 | `setDeleted` 只改 `deleted_at/updated_at`，不改 `device_id`，也不保证 `updated_at` 单调 | 平局规则依赖 `device_id`；时钟回拨时删除可能输给旧版本 | 统一走前端计划里的 `stamp(row)`（已列入计划，确认落地） | P0 |
| F6 | `raw`（原始账单行 JSON）是否随记录同步上云 | PRD 第 8 节"账单原始文件不出浏览器；服务器只存结构化记录" | ✅ **PM 已裁定（B1）：不上云，只留本地**。服务端已删列（迁移 0003）、校验与 OpenAPI 去掉该字段，推送里带了会被忽略不存储。前端：推送时可不带 `raw`；**拉取 / 处理 conflicts 时必须保留本地 `raw`**（合并时用 `{...server, raw: local.raw}`），不能用 null 覆盖；另一台设备上导入记录的 `raw` 为空属正常 | 已决定 |
| F7 | 前端 `BACKUP_SCHEMA = 1`，遇到 >1 拒绝导入；前端计划 4.4 要升到 2 | 服务端 R2 备份按计划输出 schema 2（含 `category_rules`、`import_batches`），当前前端版本无法直接导入服务器备份 | 前端按计划升级到 schema 2 且兼容 1；服务端恢复脚本兼容 1 和 2 | P1 |
| F8 | `settings`（含 `device_id`、`last_channel`）没有同步字段 | — | ✅ **PM 已裁定：v1 里 settings 与 `budget_alerts` 只存本机、不同步；budgets（预算）要同步**。服务端只接受五张可同步表（schema 为 `.strict()`），出现 settings / budget_alerts 会 400；同步元数据（游标、上次同步时间、错误、`server_user_id`）存本机 settings | 已决定 |
| F9 | 客户端时钟可能不准 | LWW 依赖 `updated_at`；手机时间被调快会"永远胜出" | 服务端拒绝 `updated_at > 服务器时间 + 5 分钟` 的记录（`CLOCK_SKEW`）；每个同步响应带 `server_time`，前端算偏移 `offset = server_time − Date.now()`，打戳用 `max(Date.now() + offset, prev + 1)`，偏移 > 2 分钟时在"我的"页提示 | P1 |
| F10 | 同一设备同一毫秒对同一记录写两次不同内容 | 服务端视为重放（不改动）但会返回 accepted，两端内容分叉 | 由 F5 的单调打戳保证同一记录每次修改 `updated_at` 严格递增即可 | P0（随 F5） |

### 2.5 系统分类保护与引用完整性（PM 裁定 2026-11-30，ADR-0018）

**系统分类**（固定 id，与前端 F1 种子一致，代码见 `shared/schema/src/system-categories.ts`，子入口 `@jizhang/schema/system-categories`，不含 zod）：

| id | 名称（种子） | type | 用途 |
|---|---|---|---|
| `cat_exp_uncategorized` | 待分类 | expense | 支出兜底 |
| `cat_inc_other` | 其他收入 | income | 收入兜底（PM 裁定列入，设计规范 §11.5 同口径） |

规则：
- 系统分类的 `id`、`type`、`is_system` 不可改，不可删（`deleted_at` 非空即删除），不可隐藏（`hidden = 1`）；`name`、`sort_order`、`icon`、`color` 可改。
- 一律**按固定 id 判断**，不看本机或服务端现有记录（现有记录缺失时也照样检查）；非系统 id 不得 `is_system = 1`。
- 兜底：支出 → 待分类，收入 → 其他收入（`FALLBACK_CATEGORY_ID_BY_TYPE`）。
- 前后端共用 `checkSystemCategoryChange(before | undefined, after)`，结果为 ok，或 `code = 'SYSTEM_CATEGORY'` 加违反项（`ID_CHANGED`、`TYPE_CHANGED`、`NOT_SYSTEM`、`DELETED`、`HIDDEN`、`FAKE_SYSTEM`）。

**补充裁定（2026-11-30）：所有分类（含普通分类）创建后都不能改 `type`**，想换类型就新建分类，设计不提供类型切换。共享函数 `checkCategoryChange(before | undefined, after)` 包含这条和上面的系统分类规则，返回主码 `code`（有系统分类违规时为 `SYSTEM_CATEGORY`，否则 `CATEGORY_TYPE_IMMUTABLE`）、`codes` 和 `violations[{ rule, field, reason }]`。before 为 undefined（新建 / 缺失）时不比较 type；id 不同视为两条分类。

落地与排期：
- 共享模块、测试：已完成（迭代 1）。
- 前端恢复路径改用该函数（修 review P2-1）：迭代 1 收尾，前端负责。
- **迭代 2 打开同步的门槛**，两项都完成才能打开同步：
  1. 服务端 push 对 categories 逐条调用 `checkCategoryChange(现有记录 | undefined, 新记录)`，违反的**单条拒绝**，`rejected.code` 取结果的 `code`（`SYSTEM_CATEGORY` 或 `CATEGORY_TYPE_IMMUTABLE`，**普通分类改 type 也要拒**），其余记录照常；`api/openapi.yaml` 的 rejected `code` 枚举加 `SYSTEM_CATEGORY`、`CATEGORY_TYPE_IMMUTABLE`，并补测试。
  2. 前端 `core/sync.ts` 的 `mergePulled` / `mergeConflict` 写入前调用 `checkCategoryChange`。系统分类违规建议写入 `normalizeSystemCategory` 修复后的版本；type 违规保留本地版本。

**引用完整性由客户端保证，服务端不加硬外键**：交易 → 分类、规则 → 分类、预算 → 分类，以及交易类型与分类类型是否匹配，都由客户端检查。理由：
1. 离线优先，push 是分批（≤200 条）、可乱序、可重试的。新分类和引用它的交易可能落在不同批次，甚至另一台设备先推了交易；服务端做强外键会误拒正常数据，而被拒的记录只能留在 outbox 里反复失败。
2. 软删除分类后，历史交易仍要引用它（PRD FR-3.2"显示原分类名并标注已删除"），所以"引用已删除分类"本身是合法状态，外键约束表达不了。
3. LWW 下两端最终收敛到同一份数据，客户端在落库前统一修正（改挂兜底分类）就能收敛；服务端只保证单条记录合法、系统分类不被破坏。

客户端做法：新数据已由 `checkCategoryChange` 禁止改 type。`checkCategoryRef` 用于处理历史脏数据：恢复、导入、合并时用 `checkCategoryRef(分类 | undefined, 交易类型)` 检查，引用不存在、已删除（新建交易时）或类型不符时，改挂 `fallback`（同类型兜底），并提示条数。服务端只拒系统分类违规，不检查引用。

## 3. 迁移方案（wrangler d1 migrations）

### 3.1 流程

```bash
# 新建迁移（只写新文件，已应用的迁移文件永不修改）
npx wrangler d1 migrations create DB add_xxx
# 本地验证：应用迁移 + 跑测试（vitest 启动时会自动 applyD1Migrations 全部迁移）
npx wrangler d1 migrations apply DB --local && pnpm test
# 生产（M6 由运维 CI 执行，需 Jason 授权的 API Token）：
#   1) 记录 Time Travel 书签：wrangler d1 time-travel info DB
#   2) wrangler d1 migrations apply DB --remote
#   3) 部署 Worker 新版本（新代码需兼容新旧 schema）
```

### 3.2 规则
1. **只增不破**：加表、加可空列或带默认值的列、加索引可以直接做；改名、删列、改类型走 **expand → migrate → contract** 三步，跨至少一个发布周期，旧客户端始终可用。
2. 迁移先于代码部署；新代码必须能在"迁移已应用、旧客户端仍在推旧字段"的情况下工作（zod 默认值 + 未知字段忽略）。
3. 新增可同步表的固定步骤：迁移建表（含 `(user_id, server_seq)` 索引）→ `src/tables.ts` 加列定义 → `shared/schema/src/index.ts` 加校验（前后端共享，见 `shared/schema/README.md`）→ `src/restore.ts` 加列 → 测试（已有"恢复列清单与 Worker 列定义一致"用例防遗漏）。0002 就是按这个步骤加的。
4. **回滚**：D1 不支持 down 迁移。生产回滚用 `wrangler d1 time-travel restore DB --bookmark=<迁移前书签>`（7 天内，任意分钟级时间点），再回滚 Worker 版本（`wrangler rollback`）。

### 3.3 已验证
`wrangler d1 migrations apply DB --local`：0001、0002 均 ✅（分别 11、5 条命令，wrangler 统计含迁移记录写入）。

### 3.4 查询计划（EXPLAIN QUERY PLAN，本地 D1 实测）

| 查询 | 计划 |
|---|---|
| 增量拉取 `WHERE user_id=? AND server_seq>? ORDER BY server_seq LIMIT ?`（每表） | `SEARCH transactions USING COVERING INDEX idx_tx_user_seq (user_id=? AND server_seq>?)`，categories / budgets 同理 |
| 导入去重 `json_each CROSS JOIN transactions …` | `SCAN j VIRTUAL TABLE` + `SEARCH t USING INDEX uq_tx_user_external (user_id=? AND source=? AND external_id=?)` |
| push 后读回 `WHERE user_id=? AND id IN (json_each)` | `SEARCH transactions USING PRIMARY KEY (user_id=? AND id=?)` |
| 幂等日志清理 `DELETE FROM push_log WHERE created_at < ?` | `SEARCH push_log USING INDEX idx_push_log_created (created_at<?)` |

> 实测发现：去重查询最初写成 `transactions JOIN json_each`，SQLite 选择按 `user_id` 扫该用户全部交易；改成 `CROSS JOIN` 固定 `json_each` 为外层后命中部分唯一索引。

### 3.5 免费额度估算（单用户）
D1 免费版：每日 500 万行读、10 万行写、5 GB。按每天 20 笔、每次同步推 ≤ 20 条、每天 30 次同步、每周导入 300 条估算：写入 < 2,000 行/天（< 2%），读取 < 5 万行/天（< 1%），每日备份读一次全库（1 万条 ≈ 1 万行读）。每次 Worker 调用查询数：pull 2 条、push ≤ 12 条（上限 50）。

## 4. 同步协议

### 4.1 一次同步周期（客户端）

```
触发（App 打开 / 回前台 / 写入后 5 秒防抖 / 下拉刷新，PRD FR-8.3）
 1. push：从 outbox 取 ≤ 200 条（按表分组）→ POST /api/v1/sync/push（新 Idempotency-Key；网络失败用同一个键+同一请求体重试）
      accepted   → 若本地该记录 updated_at 仍等于 accepted.updated_at，删除 outbox 项
      conflicts  → 用 server_record 覆盖本地，删除 outbox 项（服务端版本更新）
      rejected   → 保留 outbox，记录错误码展示在"我的 → 同步状态"；CLOCK_SKEW 提示校准时间
    重复直到 outbox 为空（或本轮只剩被拒记录）
 2. pull：GET /api/v1/sync/pull?cursor=<本地游标>&limit=500
      在一个 Dexie 事务内：逐条应用（规则见 4.4）+ 保存 next_cursor
    has_more=true 则继续
 3. 记录 last_sync_at、server_time 偏移
```

先推后拉：本地修改先到服务端完成 LWW 裁决，拉取时拿到的就是裁决后的结果，减少来回覆盖。

### 4.2 服务端单调游标

- 每次成功写入（插入或 LWW 胜出的更新）给该行分配 `server_seq = user_state.seq + 序号`，批次结束 `seq += 本批条数`。`ensure user_state → 各表 upsert → seq 推进` 在**一个 `db.batch()` 事务**里完成。
- D1 对单库写入是串行的，事务提交前其他读者看不到其中的 seq，所以**不会出现"小 seq 晚于大 seq 可见"导致的漏拉**（这正是用 `updated_at` 当游标会出的问题：客户端时钟不一致 + 并发提交）。
- 序号允许有空洞（LWW 落败的行也占了序号），只保证单调、不保证连续。
- 游标对客户端不透明：`base64url("v1.<epoch>.<seq>")`。无变更时 `next_cursor` 不倒退；`has_more=false` 时直接跳到 `user_state.seq`。
- pull 时把 `user_state` 与各表查询放在同一个 batch（同一事务快照），多表合并后按 `server_seq` 排序取前 `limit` 条，`next_cursor` 为最后一条的 seq，保证分页不漏不重。

### 4.3 冲突策略：LWW + 确定性平局规则

```
新版本胜出 ⇔ new.updated_at > old.updated_at
           或 (new.updated_at = old.updated_at 且 new.device_id > old.device_id)   -- 字典序
二者都相等 ⇒ 视为重放，不改动（幂等）
```

- 整行替换（不做字段级合并）：单用户多设备，同一记录被两端同时改的概率很低（PRD FR-8.2），整行 LWW 简单、可预测、与前端 `restoreBackup` 的合并口径一致。
- 删除与修改同权：墓碑也是一次带 `updated_at` 的写入。"删除后旧设备推送未删除的旧版本"不会复活（测试覆盖）；"撤销删除"是更新的写入，会传播。
- 判定在 SQL 里完成（`ON CONFLICT … DO UPDATE … WHERE`），不是"先读后写"，并发请求也不会出现竞态覆盖。
- `created_at` 冲突时不覆盖（不可变）。

### 4.4 客户端应用拉取结果的规则
对每条服务端记录 `s`：
- 本地无此记录 → 写入；
- 本地有，且 outbox 中**没有**该记录 → 用 `s` 覆盖；
- 本地有，且 outbox 中有（本地有未推送修改）→ 用 4.3 同一规则比较，本地胜则保留本地（下次 push 会上送），服务端胜则覆盖并删除 outbox 项。
- **只存本机的字段不参与覆盖**：用服务端记录覆盖本地交易时必须保留本地 `raw`（`{...server, raw: local?.raw ?? null}`），处理 push 的 `conflicts[].server_record` 时同理（PM 裁定 B1）。

### 4.5 幂等与重放（两层）
1. **记录级**：同一记录同一 `(updated_at, device_id)` 重复推送 = 无变化，`accepted`，不推进游标。任何重试天然安全。
2. **请求级**：`Idempotency-Key`（必填，建议 ULID）。服务端在 `push_log` 存 `(user_id, key) → sha256(请求体), 响应`，7 天内同键同体重放直接返回首次响应（响应头 `Idempotent-Replayed: true`）；同键异体 → `422 IDEMPOTENCY_KEY_REUSED`。用途：手机在"服务器已处理、响应丢失"后重试时得到一致结果。

### 4.6 批量上限与单条拒绝
- 单次 push ≤ **200** 条（所有表合计），请求体 ≤ **1 MB**；超出 → 413。pull `limit` 1–1000，默认 500。
- 单条校验失败不影响整批：`rejected[]` 带 `code`：`INVALID_RECORD`、`CLOCK_SKEW`、`DUPLICATE_IN_BATCH`（同批同 id 保留较新）、`DUPLICATE_EXTERNAL_ID`（附 `existing_id`，前端应把本地重复记录合并/软删除）。**迭代 2 门槛（待办）**：新增 `SYSTEM_CATEGORY`（违反系统分类规则）、`CATEGORY_TYPE_IMMUTABLE`（任何分类改 type），见 2.5。
- 信封不合法（非 JSON、未知表名、字段类型错）→ 400 整批拒绝。

### 4.7 时钟偏差
- 服务端**不改写** `updated_at`（改写会让客户端无法判断自己的写入是否被接受）。
- 拒绝 `updated_at > server_now + 5 分钟`（`CLOCK_SKEW`），防止时钟被调快的设备"永远胜出"；时钟偏慢的设备只会在冲突时吃亏，可接受。
- 每个同步响应带 `server_time`，前端据此修正打戳（见 F9）。

### 4.8 覆盖式恢复与 epoch
`replace` 模式恢复后 `epoch + 1`：旧游标 pull / 带旧游标的 push 一律 `409 CURSOR_RESET`。客户端处理（**PM 裁定 B2，按 N3 / N4 细化**，必须按顺序）：
1. **先做冲突备份**：把完整本地数据（与"导出 JSON"同格式，含未推送修改、软删除记录，**含只存本机的 `raw`**）保存到 App 内的「冲突备份」（本地 IndexedDB，带时间与原因"服务端已整体恢复"）。不再要求自动弹出文件位置。
2. **备份成功后**再丢弃未推送的修改（清空 outbox）和本地游标，清空本地同步表（settings、budget_alerts、冲突备份等只存本机的数据保留），然后全量重拉。
3. **N3：备份失败时不丢弃、不重拉**：中止重置，保持本地数据和 outbox 原样，同步状态置为「同步暂停」，提示用户（例如"云端数据已整体恢复，但本机备份失败，同步已暂停。请先在『我的 → 冲突备份』或『导出 JSON』手动备份后重试"）；在用户手动重试成功前不再发起 push / pull。
4. **N4：用户自己决定是否存成文件**：提示"云端数据已恢复到备份时刻，恢复前的本机数据已保存在『我的 → 冲突备份』"，用户在那里点「存到文件」导出（iPhone 走分享面板，Mac 下载）。PM 裁定这样即满足 B2"告诉用户导出在哪"。
5. **冲突备份保留最近 5 份（PM 裁定）**：按创建时间只留最新 5 份。第 6 份**写入成功后**才删除最旧的一份（先写后删，同一个 IndexedDB 事务里完成），写入失败（包括存储空间不足）按 N3 处理，旧备份一份不动。用户在「冲突备份」里能看到每份的时间和条数，可单独「存到文件」或删除。
6. 全量重拉后，被清空的交易记录上的 `raw` 会消失（服务器不存 `raw`），只能从冲突备份里找回，需要时可"从 JSON 恢复"合并回来。这是 B1 的已知代价，提示文案里要写明。

## 5. Workers API 规格（摘要，完整见 `api/openapi.yaml`）

| 方法 路径 | 认证 | 说明 |
|---|---|---|
| `GET /api/v1/health` | 否 | `{status, version, server_time}`，不返回任何数据或配置 |
| `GET /api/v1/me` | 是 | `{user_id, email, server_time}`；前端用来探测会话是否有效、绑定本地库归属 |
| `GET /api/v1/auth/login?return=/` | 是（Access） | 整页跳转用；Access 登录完成后 302 回 `return`（只允许站内相对路径） |
| `GET /api/v1/sync/pull?cursor&limit` | 是 | `{server_time, changes:{transactions,categories,budgets,category_rules,import_batches}, next_cursor, has_more}` |
| `POST /api/v1/sync/push` | 是 | 头 `Idempotency-Key`、`Content-Type: application/json`；体 `{device_id, cursor, changes:{…}}`；回 `{server_time, accepted[], conflicts[], rejected[]}` |

**错误格式**：`{"error":{"code":"…","message":"中文说明","details":…}}`。所有响应（含 302 登录重定向、401/403/404/4xx 与兜底 500）都在 Worker 出口统一加安全头（`src/security-headers.ts`，SEC-08，`test/headers.test.ts` 逐状态码验证）：

| 响应头 | 值 | 作用 |
|---|---|---|
| `Content-Security-Policy` | `default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'` | API 只返回 JSON，就算被当成文档打开也不能加载或执行任何东西 |
| `X-Frame-Options` | `DENY` | 老浏览器的防嵌入 |
| `X-Content-Type-Options` | `nosniff` | 禁止 MIME 嗅探 |
| `Referrer-Policy` | `no-referrer` | 不外泄 URL |
| `Cache-Control` | `no-store` | SW / CDN / 共享设备都不缓存账本数据 |
| `Cross-Origin-Resource-Policy` | `same-origin` | 别的站不能用 `<img>`/`<script>` 等跨站读取 |
| `Cross-Origin-Opener-Policy` | `same-origin` | 隔离窗口 |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()` | 关掉用不到的能力 |
| `X-Permitted-Cross-Domain-Policies` | `none` | 旧插件跨域策略 |

HSTS 不由 Worker 加，在 Cloudflare 域名级统一开（上线清单项）。

| HTTP | code | 前端处理 |
|---|---|---|
| 400 | `VALIDATION_FAILED` / `CURSOR_INVALID` / `IDEMPOTENCY_KEY_REQUIRED` | 程序错误，记录并上报；`CURSOR_INVALID` → 清游标全量拉 |
| 401 | `UNAUTHENTICATED` | 进入"需要重新登录"状态（见 6.3），**不清本地数据** |
| 403 | `FORBIDDEN` | 账号无权限 / 跨站请求，提示联系管理员（即 Jason 本人检查 Access 策略） |
| 409 | `CURSOR_RESET` | 先存「冲突备份」（含本地 `raw`）→ 成功后丢弃未推送修改并全量重拉，提示可在「冲突备份」里「存到文件」；备份失败则不丢弃、不重拉，进入「同步暂停」并提示（4.8，PM 裁定 B2 / N3 / N4） |
| 409 | `SYNC_CONFLICT_RETRY` | 退避后用**同一** Idempotency-Key 原样重试 |
| 413 | `PAYLOAD_TOO_LARGE` | 减小批次（≤ 200 条） |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | 程序错误 |
| 422 | `IDEMPOTENCY_KEY_REUSED` | 程序错误：换新键 |
| 500 | `CONFIG_ERROR` / `INTERNAL` | 指数退避重试，显示"同步失败"，本地照常可用 |
| 503 / 网络错误 | — | 同上（D1 免费额度用尽时会报错而不是扣费） |

## 6. 认证：Access JWT 校验与 PWA 登录体验（ADR-0014，即原 ADR-0003 方案）

### 6.1 Worker 校验流程

```
请求 /api/v1/*（health 除外）
 ├─ 配置检查：ACCESS_TEAM_DOMAIN 必须形如 https://<team>.cloudflareaccess.com，ACCESS_AUD 非空且不是占位值；否则 500 CONFIG_ERROR（失败即关闭）
 ├─ 取 Cf-Access-Jwt-Assertion 头（不读 Cookie：Cookie 会被跨站请求自动携带，头不会）；缺失 → 401
 ├─ jose.jwtVerify：
 │    · 公钥：GET <team>/cdn-cgi/access/certs（JWKS），按 header.kid 选钥；内存缓存 10 分钟；遇到未知 kid（Access 轮换密钥）冷却 30 秒后重新拉取；拉取超时 5 秒
 │    · algorithms = ['RS256']（拒绝 none / HS256 混淆攻击）
 │    · iss === ACCESS_TEAM_DOMAIN；aud 包含 ACCESS_AUD；exp / nbf 校验，容差 60 秒；必须有 exp、iat、sub
 │    任一失败 → 401（details.reason：expired / signature / claim:aud / unknown_kid / malformed …，不回显令牌内容）
 ├─ sub 为空（Access 服务令牌）→ 401：数据接口只给人用
 ├─ 可选 ALLOWED_EMAILS：email 不在名单 → 403（Access 策略被误改时的第二道闸）
 └─ 写请求：有 Origin 且 ≠ 本站 → 403；Content-Type 必须是 application/json → 否则 415
→ user_id = sub，进入业务逻辑
```

`user_id` 选 `sub` 而不是 email：sub 是 Access 内该身份的稳定 ID，不含个人信息、不随邮箱大小写变化。🔶 如果 Jason 将来换登录方式（例如从邮箱验证码换到 GitHub），sub 可能变化，届时用一条 SQL 迁移 user_id（runbook 记录）。

### 6.2 原 ADR-0003 风险（PRD 7.9 / 第 11 节）：iOS 主屏 PWA + Access 登录

**风险拆解**
1. Access 保护整站时，PWA 冷启动/Service Worker 更新请求可能被 302 到 `<team>.cloudflareaccess.com`，离线优先被破坏，iOS standalone 窗口里跨域跳转体验差。
2. Access 会话（`CF_Authorization`）过期后，`fetch('/api/...')` 收到的是跳转到登录页的 302，而不是可识别的 401；跨域跳转在 fetch 里表现为 CORS 失败或 opaque redirect。
3. iOS 主屏 PWA 与 Safari **不共享 Cookie**，"去 Safari 登录"对 PWA 无效。
4. 一次性验证码要切到邮件 App 取码，回来时 PWA 可能被系统重载。

**方案（推荐，已在 API 侧实现）**
| 要点 | 做法 |
|---|---|
| 同源 + 只保护 API | Pages 静态壳公开（不含数据），Access 应用路径只配 `jz.<域名>/api/*`（与运维 Access 访问策略 ADR 方案 A 一致；推荐同源路径而非独立 `api.` 子域，避免 CORS 和跨站 Cookie）；PWA 安装、启动、离线完全不经过 Access |
| 离线优先 | 所有读写走 IndexedDB，登录过期只影响同步，不影响记账；状态栏显示"同步暂停：需要重新登录" |
| 识别过期 | 前端所有 API 调用 `fetch(url, { credentials: 'same-origin', redirect: 'manual' })`；`res.type === 'opaqueredirect'` 或 `status === 401` → 视为 AUTH_REQUIRED（Worker 校验失败时返回带 `WWW-Authenticate` 的 401 JSON）；`TypeError`（断网）→ 视为离线，不提示登录 |
| 重新登录 | 用户点"重新登录" → `location.assign('/api/v1/auth/login?return=' + encodeURIComponent(当前路径))`：**顶层导航**，在 PWA 自己的窗口里走完 Access 登录，Cookie 落在 PWA 自己的 Cookie 罐里，最后 302 回 App。前提是 F2（SW 排除 `/api/`） |
| 降低频率 | Access 应用会话时长 30 天（PRD FR-9.1）；登录方式可加 GitHub/Google 等 IdP 以免去取验证码（Access 免费版支持，由运维配置） |
| 本地库归属 | 登录后 `GET /api/v1/me`，把 `user_id` 存入 settings；之后若不一致，暂停同步并提示（防止换账号把 A 的本地数据推给 B） |

**M4 实机验证清单**（iPhone 主屏 PWA，需真实 Access 环境）：①首次登录能回到 App；②手动删 Cookie / 等会话过期后 push 得到 opaqueredirect/401 并显示提示；③点"重新登录"后同步恢复；④取验证码切出 App 再回来流程不断；⑤飞行模式下记账、恢复网络后自动同步。

**备选（仅当上面第③④步在实机失败时，需 Jason 批准）**：Access 登录成功后由 Worker 签发自有会话 Cookie（HttpOnly、Secure、SameSite=Strict、Path=/api、90 天，HMAC 密钥放 Wrangler secret），`/api/*` 在 Access 侧改为仅 `/api/v1/auth/login` 受保护。代价：认证从"Access 每请求把关"降为"Worker 自管会话"，需补会话吊销与轮换；因此只作退路。

## 7. STRIDE 威胁建模

资产：账本数据（金额、备注、交易对方、原始行）、Access 会话、R2 备份、Cloudflare/GitHub 凭据。信任边界：浏览器 ↔ Cloudflare 边缘（Access）↔ Worker ↔ D1/R2；运维机/CI ↔ Cloudflare API。

| 类别 | 威胁 | 缓解 | 验证 |
|---|---|---|---|
| **S** 仿冒 | 伪造/篡改 JWT（换 kid、alg=none、HS256 混淆、别的 Access 应用的令牌） | RS256 白名单；JWKS 验签；iss + aud 精确匹配；exp/nbf | 测试：签名无效、alg=none、乱码、aud 错、iss 错、过期均 401 |
| S | 绕过 Access 直连 Worker | `workers_dev=false`、只走自有域名路由；Worker 自己验 JWT；配置缺失失败即关闭 | 测试：缺令牌 401、占位配置 500 |
| S | Access 服务令牌（无 sub）访问数据接口 | sub 必须非空 | 测试：缺 sub 401 |
| S | 会话 Cookie 被盗 | Access Cookie HttpOnly + Secure；会话 30 天可在 Access 后台吊销；可选邮箱白名单 | 运维 runbook（吊销步骤） |
| **T** 篡改 | 推送覆盖他人数据 | user_id 只取自 JWT；主键含 user_id | 测试：用户隔离 |
| T | SQL 注入 | 全部参数化；批量数据作为单个 JSON 参数经 `json_each` 展开；恢复脚本对字符串做 SQL 转义并校验 user_id 格式 | 测试：恶意 id 转义 |
| T | 脏数据 / 越界金额 | zod 逐条校验 + D1 CHECK 约束双保险 | 测试：非法金额、收入负数被拒 |
| T | 设备时钟调快"永远胜出" | `CLOCK_SKEW` 5 分钟上限 | 测试 |
| T | 备份被篡改 | R2 私有桶、无公开访问；对象元数据存未压缩内容 sha256；恢复前校验 | 恢复 runbook |
| **R** 抵赖 | 无法追溯是哪台设备改的 | 每条记录存 `device_id`、`server_updated_at`；结构化日志记录 push 计数与用户 | 日志样例 |
| **I** 信息泄露 | 日志泄露金额/备注 | 日志只记事件、计数、耗时、错误码 | 代码审查（`src/log.ts`） |
| I | 原始账单行（商品明细、对方信息）在云端泄露 | `raw` 不上云（B1）：服务端无此列、校验时剥离、push_log 不存请求体、备份不含 | 测试：推送带 raw 后表结构、拉取、冲突结果均无 raw |
| I | 响应被缓存（SW / CDN / 共享设备） | 全部 `Cache-Control: no-store`；SW 不缓存 `/api/`（F2） | 测试：响应头 |
| T/I | API 响应被嵌入或当文档渲染（点击劫持、MIME 嗅探） | 出口统一加 CSP `default-src 'none'; frame-ancestors 'none'`、XFO DENY、nosniff、CORP/COOP（SEC-08，含 302） | `test/headers.test.ts` |
| I | 错误信息泄露内部细节 | 统一错误体，不带堆栈；JWT 失败只给原因类别；health 不返回配置 | 测试：health 不含 AUD |
| I | 跨站读取 | 不返回任何 CORS 头；同源部署 | — |
| I | 备份泄露 | R2 私有；对象 key 用 user_id（不含邮箱）；Token 最小权限 | 运维 Terraform |
| **D** 拒绝服务 | 未认证洪泛 | Access 在边缘拦截未登录请求，不消耗 Worker/D1 额度 | — |
| D | 超大请求耗尽额度 | 1 MB / 200 条上限；pull limit ≤ 1000；每次调用 ≤ 12 条查询 | 测试：413 |
| D | 免费额度耗尽 | 超额报错不扣费；前端退避重试；运维每周看用量 | 运维告警 |
| **E** 提权 | CSRF（跨站表单带 Cookie 调 push） | 只认头里的 JWT（Access 注入）；写请求校验 Origin；强制 `application/json`（跨站需预检，且服务端不响应 CORS） | 测试：跨站 Origin 403、text/plain 415 |
| E | 开放重定向（登录回跳） | `return` 只允许 `/` 开头的站内路径，拒绝 `//`、`/\`、绝对 URL | 测试 |
| E | 恢复/管理功能被滥用 | 不提供任何管理 HTTP 接口；恢复只能由持有 D1 权限的运维通过 wrangler 执行，生产恢复须经 PM/Jason 批准 | — |
| E | 供应链（依赖被投毒） | 依赖仅 hono / zod / jose 三个运行时库；lockfile；Dependabot 每周（运维） | — |

## 8. R2 每日备份与恢复（ADR-0015，原规范 ADR-0006）

### 8.1 备份
- **触发**：Cron `0 19 * * *`（UTC）= 每日 03:00（UTC+8），PRD FR-7.2。`scheduled()` 直接 `await`，失败会让本次 Cron 记为失败，便于在 Workers Logs / 告警看到。
- **内容**：每用户一份，格式兼容前端备份（`app: 'jizhang'`、`schema: 2`、`exported_at`、`transactions/categories/budgets/category_rules/import_batches`，**含墓碑**、不含 `raw`），附 `server: {user_id, seq, epoch}`。按 `(user_id, server_seq)` 索引每页 2,000 行分页导出。
- **存储**：`u/<user_id>/<YYYY-MM-DD>.json.gz`（日期按 UTC+8），gzip；`customMetadata` 含 `schema`、未压缩内容 `sha256`、各表条数、`seq`、`epoch`。写入后 `head` 校验大小。
- **保留**：30 天。主策略为 R2 生命周期规则（运维 Terraform 配置 30 天过期）；Worker 每次备份后再按日期兜底清理超过 30 天的对象。同时清理 7 天前的 `push_log`。
- **3-2-1**：设备 IndexedDB + D1（Time Travel 7 天）+ R2 30 天；每月手动导出一份到 Mac（PRD 第 8 节）。

### 8.2 恢复（三种场景）
| 场景 | 手段 | 说明 |
|---|---|---|
| 7 天内任意时间点，整库回退 | `wrangler d1 time-travel restore DB --timestamp=<UTC 时间>` | 最快；之后对该用户执行 `UPDATE user_state SET epoch = epoch + 1` 让设备全量重拉 |
| 补回丢失的记录（不覆盖更新的数据） | `node scripts/backup-to-sql.ts <备份.json.gz> --user <sub> --mode merge` → `wrangler d1 execute DB --file restore.sql` | LWW 合并，不改 epoch；设备增量拉到补回的记录 |
| 数据被批量写坏，回到某天 | 同上 `--mode replace` | 删除该用户数据后整体写入，`epoch + 1`，所有设备收到 `409 CURSOR_RESET` 后全量重拉 |
| 只想在某台设备看旧数据 | 下载备份解压，App"从 JSON 恢复"导入 | 前端支持 schema 2 后可用（F7） |

`wrangler d1 execute --file` 整个文件在一个事务里执行，失败整体回滚（本地实测：缺字段时报错且数据未改动）。生产恢复前先记 Time Travel 书签，便于"恢复错了再恢复回来"。

### 8.3 恢复演练（本地，2026-11-30 已完成）
1. 自动化（`test/backup.test.ts`）：写入 T1、T2 → 跑备份 → 模拟事故（T1 误删、T2 写坏、多出垃圾记录）→ 从 R2 取备份生成 replace SQL 执行 → 旧游标得到 409 → 全量拉取结果与备份时刻一致 ✅；merge 模式只补回缺失记录、不覆盖较新数据 ✅。
2. 命令行：`node scripts/backup-to-sql.ts /tmp/b.json.gz --user user-x --mode replace` → `wrangler d1 execute DB --local --file restore.sql`：6 条语句成功，`user_state` 为 `seq=1, epoch=2`，转义后的 `a'b` 备注正确 ✅。
3. 季度演练（上线后，运维 runbook）：从 R2 下载最近一份备份 → 本地 `--local` 库恢复 → 对比条数与 `customMetadata` 一致 → 记录耗时。

## 9. 实现与测试结果

### 9.1 代码结构（`/workspace/jizhang/api`）
```
wrangler.toml            占位 ID / 占位 Access 配置；workers_dev=false；Cron 0 19 * * *
migrations/0001_init.sql, 0002_rules_and_batches.sql, 0003_drop_transactions_raw.sql
openapi.yaml             OpenAPI 3.1（Redocly lint：valid，0 error）
src/index.ts             Hono 路由、错误处理、出口加安全头、scheduled()
src/security-headers.ts  安全响应头常量与 withSecurityHeaders()（SEC-08）
src/auth.ts              Access JWT 校验（jose + 远程 JWKS 缓存）
src/sync.ts              pull / push（LWW、游标、幂等、去重）
src/tables.ts            列定义 + json_each 批量 upsert SQL 生成
src/schema.ts            转出共享模块 @jizhang/schema（../shared/schema，zod/mini 记录校验与上限常量）
src/zod-locale.ts        zod 错误信息设为中文（共享模块本身不设全局配置）
src/cursor.ts            不透明游标编解码
src/backup.ts            每日备份、保留清理
src/restore.ts           备份 → 恢复 SQL（零依赖，Node 脚本与测试共用）
scripts/backup-to-sql.ts 恢复命令行
test/*.test.ts           37 个用例（本地自生成 RSA 密钥模拟 Access JWKS，拦截出网）
```
运行时依赖：`hono` 4.13、`zod` 4.6、`jose` 6.2；开发依赖：`wrangler` 4.169.1、`@cloudflare/vitest-plugin` 1.10（原 `vitest-pool-workers` 已更名弃用）、`vitest` 4.1、TypeScript 7。

### 9.2 测试结果
命令：`cd /workspace/jizhang/api && pnpm install && pnpm test`（= `vitest run`），另 `pnpm typecheck`（`tsc --noEmit`）通过。
2026-11-30 11:36（UTC+8）结果：**3 个文件、37 个用例全部通过**（约 2.2 秒）；`pnpm typecheck` 通过。

```
 ✓ test/auth.test.ts > Access JWT 校验 > 健康检查无需令牌，且不泄露配置
 ✓ test/backup.test.ts > R2 每日备份与恢复 > Cron 触发后写入 R2：gzip JSON，与前端 Backup 格式兼容，含墓碑与元数据
 ✓ test/auth.test.ts > Access JWT 校验 > 有效令牌 → 200，返回 sub 作为 user_id
 ✓ test/auth.test.ts > Access JWT 校验 > 缺少令牌 → 401 UNAUTHENTICATED 且带 WWW-Authenticate
 ✓ test/auth.test.ts > Access JWT 校验 > 签名无效（同 kid 不同私钥）→ 401
 ✓ test/auth.test.ts > Access JWT 校验 > 过期（超出 60 秒容差）→ 401 expired
 ✓ test/auth.test.ts > Access JWT 校验 > aud 错误 → 401
 ✓ test/auth.test.ts > Access JWT 校验 > iss 错误 → 401
 ✓ test/auth.test.ts > Access JWT 校验 > alg=none / 乱码令牌 → 401
 ✓ test/auth.test.ts > Access JWT 校验 > 缺少 sub（如服务令牌）→ 401
 ✓ test/auth.test.ts > Access JWT 校验 > 未知 kid（密钥轮换）会刷新 JWKS 后通过
 ✓ test/auth.test.ts > Access JWT 校验 > 邮箱白名单（纵深防御）：不在名单 → 403
 ✓ test/auth.test.ts > Access JWT 校验 > 配置仍为占位值时失败即关闭 → 500 CONFIG_ERROR
 ✓ test/auth.test.ts > Access JWT 校验 > 写请求的跨站 Origin → 403；非 JSON Content-Type → 415
 ✓ test/auth.test.ts > Access JWT 校验 > 重新登录入口只允许站内相对路径（防开放重定向）
 ✓ test/backup.test.ts > R2 每日备份与恢复 > 保留策略：删除 30 天前的备份，保留近期的；清理 7 天前的幂等日志
 ✓ test/backup.test.ts > R2 每日备份与恢复 > 恢复演练（replace）：从 R2 备份生成 SQL 执行 → 数据回到备份时刻，epoch+1，旧游标 409，全量拉取一致
 ✓ test/backup.test.ts > R2 每日备份与恢复 > 恢复（merge）：只补回缺失/更旧的记录，不覆盖更新的数据，不改 epoch
 ✓ test/backup.test.ts > R2 每日备份与恢复 > 恢复脚本的列清单与 Worker 列定义一致
 ✓ test/backup.test.ts > R2 每日备份与恢复 > 恢复 SQL 对恶意字符串安全转义
 ✓ test/sync.test.ts > /sync push & pull > 推送后首次全量拉取得到同样的记录（字段与前端一致，不含内部列）
 ✓ test/sync.test.ts > /sync push & pull > raw（原始账单行）只留本地：推送带 raw 被忽略，不入库，也不在拉取 / 冲突结果里返回
 ✓ test/sync.test.ts > /sync push & pull > 同步范围（F8）：budgets 同步；settings / budget_alerts 不是可同步表，推送会被整批拒绝
 ✓ test/sync.test.ts > /sync push & pull > 分类规则与导入批次（迁移 0002 新表）可同步
 ✓ test/sync.test.ts > /sync push & pull > 用户隔离：A 的数据 B 拉不到，B 也无法覆盖 A 的同 id 记录
 ✓ test/sync.test.ts > /sync push & pull > 增量游标：只返回游标之后的变更；分页 has_more；无变更时游标不倒退
 ✓ test/sync.test.ts > /sync push & pull > 非法游标 → 400 CURSOR_INVALID；limit 越界 → 400
 ✓ test/sync.test.ts > /sync push & pull > LWW：较新 updated_at 胜；旧版本推送返回 conflicts 并附服务端版本
 ✓ test/sync.test.ts > /sync push & pull > LWW 平局规则：updated_at 相同，device_id 字典序大者胜（与到达顺序无关）
 ✓ test/sync.test.ts > /sync push & pull > 软删除传播：墓碑推送后其他设备增量拉到 deleted_at；撤销删除同样传播
 ✓ test/sync.test.ts > /sync push & pull > 幂等重放：同一 Idempotency-Key 重放返回相同响应且不重复推进游标；同键异体 → 422
 ✓ test/sync.test.ts > /sync push & pull > 缺少 Idempotency-Key → 400
 ✓ test/sync.test.ts > /sync push & pull > 单条校验：非法记录与时钟超前记录单独拒绝，其他照常写入
 ✓ test/sync.test.ts > /sync push & pull > 退款冲减负数金额允许（支出类型）
 ✓ test/sync.test.ts > /sync push & pull > 批量上限：超过 200 条 → 413
 ✓ test/sync.test.ts > /sync push & pull > 导入去重：同来源同交易单号的第二条记录被拒并告知已存在 id；整批撤销（软删除）后可重新导入
 ✓ test/sync.test.ts > /sync push & pull > epoch 变化（覆盖式恢复后）：旧游标拉取/推送 → 409 CURSOR_RESET
 Test Files  3 passed (3)
      Tests  37 passed (37)
```

覆盖任务要求的场景：JWT 无效/过期/aud 错拒绝 ✅、用户隔离 ✅、增量游标 ✅、LWW 冲突与平局 ✅、软删除传播 ✅、幂等重放 ✅、备份写入 R2 ✅；另含恢复演练、保留策略、CSRF/开放重定向、批量上限、时钟偏差、导入去重，以及 B1「raw 不入库、不返回」和 F8「budgets 同步、settings / budget_alerts 不可同步」。

本地冒烟：`wrangler dev --local` 启动成功；`GET /api/v1/health` 200 且 `Cache-Control: no-store`；占位配置下 `GET /api/v1/me` 返回 500 `CONFIG_ERROR`（失败即关闭符合预期）；`curl /cdn-cgi/local/scheduled` 触发 Cron 正常。

### 9.3 已知限制
- push 读回阶段与写入不在同一事务：并发 push 同一记录时，响应里 accepted/conflicts 判定可能滞后一拍，但**数据正确性由 SQL 条件 upsert 保证**，下次 pull 即收敛。
- 备份按表分页，期间有并发写入时各表不是同一时刻快照（单用户凌晨 3 点基本无写入；恢复按 LWW 合并不受影响）。
- 墓碑永久保留（单用户数据量小）；若将来要清理，需先定"设备最长离线期"，否则会复活。
- `hit_count` 这类高频累加字段在 LWW 下多设备并发时会丢计数（只影响规则排序，可接受）。

## 10. 需要的账号或密钥（只列出，未申请）

| 项 | 用途 | 何时需要 | 谁提供 |
|---|---|---|---|
| 自有域名接入 Cloudflare（PRD Q1） | 同源部署 `jz.<域名>`，Worker 路由 `/api/*` | M6 部署前 | Jason |
| Cloudflare Zero Trust 团队域名 `<team>.cloudflareaccess.com` | `ACCESS_TEAM_DOMAIN`、JWKS 地址 | M6 | Jason 开通（免费版），运维配置 |
| Access 应用（路径 `/api/*`）的 AUD Tag | `ACCESS_AUD` | M6 | 运维 Terraform 创建后得到（不是密钥，但属环境配置） |
| Jason 的登录邮箱 | Access 策略；可选 `ALLOWED_EMAILS` | M6 | Jason |
| D1 数据库 ID、R2 桶 `jizhang-backups`（含 30 天生命周期规则） | `wrangler.toml` | M6 | 运维 Terraform |
| Cloudflare API Token（Workers Scripts:Edit、D1:Edit、R2:Edit、Workers Routes:Edit，限定账号/Zone） | CI 部署 Worker、执行 D1 迁移 | M6 | Jason 创建，存 GitHub Actions Secrets |
| （仅备选方案）会话 HMAC 密钥 | Worker 自有会话 Cookie | 仅当 6.2 实机验证失败 | Wrangler secret |

本迭代**不需要任何 Worker secret**：Access 公钥来自公开 JWKS。

### 10.1 附录：Cloudflare API Token 最小权限（仅文档备查；当前决定先本地完善、不上 Cloudflare，不申请、不使用任何令牌；未在真实账号验证）

按"谁用、做什么"拆成两枚，都限定 **Specific account = Jason 的账号**、Zone 限定为该自有域名，不设 IP 白名单（CI 出口不固定），存 GitHub Actions Secrets，同时设 `CLOUDFLARE_ACCOUNT_ID`（这样 wrangler 不需要 Memberships/User Details 权限）。

| Token | 权限（类型 · 资源 · 级别） | 用途 |
|---|---|---|
| **CI：Worker 部署 + D1 迁移** | Account · Workers Scripts · Edit | `wrangler deploy`（含 Cron Trigger、绑定、`workers_dev=false`）、`wrangler rollback` |
| | Account · D1 · Edit | `wrangler d1 migrations apply --remote`、`time-travel info/restore`、恢复时 `d1 execute --remote` |
| | Zone · Workers Routes · Edit（仅该域名） | 发布路由 `jz.<域名>/api/*` |
| | （可选）Account · Workers Tail · Read | `wrangler tail` 排障 |
| **Terraform：建资源** | Account · D1 · Edit；Account · Workers R2 Storage · Edit | 建 D1 库、R2 桶 `jizhang-backups` 及 30 天生命周期规则 |
| | Account · Access: Apps and Policies · Edit | Access 应用（`/api/*`）与精确邮箱策略，产出 AUD |
| | Zone · DNS · Edit（仅该域名） | Pages 自定义域 CNAME |
| | Account · Cloudflare Pages · Edit | 如由 Terraform 管 Pages 项目与自定义域（否则沿用 `docs/ops/pages-deploy.md` 的独立 Token） |

说明：Worker 运行时访问 D1/R2 走绑定，**不需要任何 Token**；CI 部署 Token 不需要 R2 与 Access 权限（桶与 Access 应用由 Terraform 预先建好）；Access 权限只给 Terraform Token，避免 CI 被入侵后改门禁。

## 11. 需要前端配合的接口契约（汇总）

1. **请求方式**：同源 `fetch('/api/v1/...', { credentials: 'same-origin', redirect: 'manual' })`；不自己携带令牌。
2. **push**：`POST /api/v1/sync/push`，头 `Content-Type: application/json`、`Idempotency-Key: <ULID>`（重试复用同键同体）；体 `{ device_id, cursor: 当前游标或 null, changes: { transactions?, categories?, budgets?, category_rules?, import_batches? } }`，合计 ≤ 200 条、≤ 1 MB；记录字段即 Dexie 记录字段（未知字段被忽略；`raw` 不上云，带了也会被忽略）；settings、budget_alerts 不推送（F8）。
3. **push 响应**：`accepted[{table,id,updated_at}]` → 清 outbox（updated_at 相同时）；`conflicts[{table,id,server_record}]` → 覆盖本地；`rejected[{table,id,code,message,existing_id?}]` → 保留并显示。
4. **pull**：`GET /api/v1/sync/pull?cursor=<不透明字符串>&limit=500`；响应 `{server_time, changes:{五张表}, next_cursor, has_more}`；游标原样存 settings（`sync_cursor`），与本页数据同一事务落库；`has_more` 为真继续拉。应用记录时**保留本地 `raw`**（4.4）。
5. **LWW 与打戳**：`updated_at = max(Date.now() + 时钟偏移, prev.updated_at + 1)`，`device_id = 本机`；删除/撤销/编辑都重新打戳；平局 `device_id` 字典序大者胜（前端合并时用同一规则）。
6. **错误码**：见第 5 节表格；401 → AUTH_REQUIRED（不清数据、显示"重新登录"）；`opaqueredirect` 同 401；409 `CURSOR_RESET` → 先把本地数据（含 `raw`）存进 App 内「冲突备份」，成功后丢弃 outbox 与游标、清空同步表全量重拉，并提示可在「冲突备份」点「存到文件」；备份失败则不丢弃、不重拉，状态为「同步暂停」并提示（4.8，N3/N4）；409 `SYNC_CONFLICT_RETRY` → 同键重试；5xx/断网 → 指数退避（如 5s、30s、2min、10min）。
7. **401 处理**：用户点击后 `location.assign('/api/v1/auth/login?return=' + encodeURIComponent(location.pathname + location.search))`；SW `navigateFallbackDenylist: [/^\/api\//]`（F2）。
8. **登录归属**：首次同步前 `GET /api/v1/me`，把 `user_id` 存 settings（`server_user_id`），不一致则暂停同步。
9. **前端需改**：系统分类保护与引用修正（2.5：恢复路径迭代 1 收尾；`mergePulled` / `mergeConflict` 是迭代 2 开同步的门槛）；F1 种子时间戳为 0、F2 SW 排除 /api、F3 outbox、F4 重新导入复活原记录、F5 统一 stamp、F7 备份 schema 2、F9 时钟偏移；F6（B1）合并时保留本地 `raw`；B2 / N3 / N4 的「冲突备份」、同步暂停状态与提示文案。

## 12. 待决问题（请 PM 决定或转 Jason）
- ✅ B1（F6）**已裁定**：`raw` 不上云，只留本地（隐私最小化，去重只靠 `external_id`）。已落地：迁移 0003、zod、OpenAPI、恢复脚本、测试。
- ✅ B2 **已裁定**：`CURSOR_RESET` 时先自动导出本地数据，再丢弃未推送修改并全量重拉，界面告诉用户导出文件位置（4.8、OpenAPI 409 说明；已由下条 N3 / N4 细化）。
- ✅ N3 / N4 **已裁定**（细化 B2）：备份存在 App 内「冲突备份」（含本地 `raw`，保留最近 5 份，先写后删），由用户点「存到文件」导出，不再自动弹出文件位置；备份失败时不丢弃、不重拉，状态为「同步暂停」并提示。
- ✅ F8 **已裁定**：v1 中 settings、budget_alerts 只存本机不同步；budgets 同步。
- ✅ 系统分类 **已裁定**（review a749e5c (a)(b)）：待分类、其他收入的 id / type / is_system 不可改，不可删、不可隐藏，名字 / 排序 / 图标可改；引用完整性归客户端；补充裁定：所有分类创建后不能改 type；服务端 `SYSTEM_CATEGORY` / `CATEGORY_TYPE_IMMUTABLE` 单条拒绝 + 前端合并调用 `checkCategoryChange` 是迭代 2 开同步的门槛（2.5、ADR-0018）。
- 🔵 B3：Access 登录方式除邮箱验证码外是否加 GitHub / Google IdP（降低 iPhone 上取码的麻烦）。
- 🔶 B4：仓库结构规范写的是 `apps/api`，当前项目实际为 `app/`、`api/` 平级；本次按任务单放在 `/workspace/jizhang/api`，待建 GitHub 仓库时统一。
