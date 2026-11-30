# ADR-0001：Terraform 状态存放与 Provider 选型

## 顶尖 SRE / 平台工程师会怎么做（检查清单）

1. **先决定 state 放哪，再允许任何人 apply。** 本次：backend 写成可切换注释，本地只用 `init -backend=false` 校验；未选定远程 backend 之前不对真实账号 apply。
2. **State 必须远程、加密、有锁、不入库。** 本次：推荐 R2（S3 兼容）+ `use_lockfile`（Terraform >= 1.10），备选 HCP Terraform 免费版；`.gitignore` 已排除 tfstate。
3. **State 桶与业务桶隔离，避免鸡生蛋。** 本次：`jizhang-tfstate` 用一次性引导创建，不放进 `envs/prod` 业务 stack。
4. **绿场直接跟当前稳定 provider，不背 v4 债。** 本次：选用 Cloudflare provider v5（`~> 5.29.0`，2026-11-30 最新稳定 5.29.0），并记录 v5 字段变化。
5. **锁版本，CI 与本地一致。** 本次：Terraform `>= 1.9.0, < 2.0.0`（box 与 CI 现为 1.9.8）；启用 R2 锁文件时再升到 1.10+。
6. **按环境拆 state。** 本次：`prod/terraform.tfstate` 与 `preview/terraform.tfstate` 分 key。
7. **密钥不进 state 以外的仓库文件。** 本次：token 走环境变量；tfvars 忽略；只提交 example。敏感变量标记 `sensitive`（仍会进 state，所以 token 尽量不经 `-var` 文件传入）。
8. **路径与仓库布局写进决策，避免文档打架。** 本次：骨架放在 `ops/terraform/`（本任务指定）；playbook 写的 `infra/` 留到后续搬迁。

- 状态：提议
- 日期：2026-11-30（UTC+8）
- 决策人：运维 bot，PM 复核；启用远程 backend 或升级 Terraform 1.10+ 时需 Jason 确认
- 关联：立项 D2/D9，PRD §4 架构，playbook §2 / §3.4，`api/wrangler.toml`，`docs/ops/launch-prereqs.md`

## 背景

记账 App 的云资源（Pages、D1、R2、Access）要用 Terraform 管理，月成本目标 ¥0。当前没有 Cloudflare / Terraform Cloud 账号登录，只能先在本地搭骨架。需要预先决定：provider 大版本、state 放哪里、如何加锁、如何与 Git 仓库隔离。

另外：playbook §2 把 Terraform 放在 `infra/`，本任务要求放在 `ops/terraform/`；playbook §4 曾把「Terraform 状态存放」列为 ADR-0005。本文件按本次任务编号为 ADR-0001。前端已占用 ADR-0007 / 0008。编号冲突请 PM 裁定，不在此擅自改名。

## 备选方案

| 方案 | 优点 | 缺点 | 成本 | 风险 |
|---|---|---|---|---|
| A. Cloudflare R2（S3 兼容 backend）+ Terraform `use_lockfile` | 数据留在 Jason 自己的账号；与现有云一致；免费层足够 | 本机 Terraform 1.9.8 不支持 `use_lockfile`，需升到 1.10+；R2 要单独引导建桶；S3 兼容字段要仔细配（skip_*） | ¥0（10 GB 免费） | 配置错误导致无锁或无法访问 state |
| B. HCP Terraform / Terraform Cloud 免费版 | 内置锁、审计、远程执行，几乎零引导 | 状态离开 Cloudflare 账号；需要 Jason 另开组织；免费限制需核对 | ¥0（免费版） | 多一个身份提供方 |
| C. Git 仓库存 tfstate | 零配置 | 无锁、易泄露、冲突几乎必然 | ¥0 | **不可接受** |
| D. 只用本地 state | 现在就能 apply | 无法协作、box 重建即丢、无锁 | ¥0 | 只允许骨架校验，不允许生产 |

Provider 选型：

| 方案 | 优点 | 缺点 |
|---|---|---|
| Cloudflare provider v5（`~> 5.29.0`） | 当前稳定线；新资源与文档都在 v5；绿场无迁移成本 | 相对 v4 资源改名、Access 策略必须内联、R2 `max_age` 单位为秒 |
| 继续 v4 | 资料多、字段较「老熟」 | 已不是主线；Access / Zero Trust 新 API 要对齐更费劲；迟迟早要迁 |

## 决策

1. Provider：**Cloudflare provider v5**，版本约束 `~> 5.29.0`。
2. State：**首选方案 A**（R2 + 原生锁文件）。若 Jason 更希望少维护一个桶，改用方案 B。在远程 backend 启用前，只允许 `terraform init -backend=false` 做校验，禁止生产 apply。
3. 代码位置：现阶段 `ops/terraform/`；迁到 `infra/` 时用 `moved` / 目录搬迁，不改资源身份。

## 理由

- 绿场没有 v4 state，没有理由先写一套马上要迁移的配置。v5 已核实的关键差异：
  - `cloudflare_access_application` → `cloudflare_zero_trust_access_application`
  - 应用级 policy 必须写在 `policies` 内联字段（独立 `cloudflare_access_policy` + `application_id` 在 apply 时会被摘掉并垃圾回收）
  - `cloudflare_r2_bucket_lifecycle.max_age` 单位是**秒**（30 天 = 2,592,000；见 provider issue #6350）
  - DNS 资源若后续补充，应使用 v5 的 `cloudflare_dns_record`，而不是文档里个别仍出现的 v4 名 `cloudflare_record`
- R2 与产品备份同属 Cloudflare 免费层，Jason 不必再开一个云账号；用独立桶 + 独立凭据即可。
- 本环境 Terraform 为 1.9.8，骨架必须能在该版本上 `validate`；因此 `required_version` 从 1.9 起，把 1.10 的 `use_lockfile` 写在注释里，启用 backend 时再升级。

## 后果

- 正面：校验可在无账号下进行；state 策略与权限模型已文档化；prod / preview 隔离。
- 负面 / 技术债：启用 backend 前多一次 Terraform 小版本升级；playbook 的 `infra/` 路径尚未统一；D1/R2 的 `prevent_destroy` 只能是字面量 `true`，销毁 preview 需要专门 PR。
- 需要的后续动作：Jason 提供账号与 Token 后，引导创建 `jizhang-tfstate` 桶和 R2 API 凭证，取消 backend 注释，升级 CI 中的 Terraform 版本，执行一次迁移到远程 state。

## 回滚 / 退出策略

若 R2 backend 不合适，用 `terraform init -migrate-state` 迁到 HCP Terraform（方案 B），或在空窗口迁到其他 S3 兼容实现。只要不把 state 提交进 Git，退出成本低。Provider 若必须回退 v4，需要重写 Access / lifecycle 资源，成本高，不建议。
