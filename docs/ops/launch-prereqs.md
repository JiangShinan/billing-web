# 上线前需要 Jason 提供的清单

> 日期：2026-11-30（UTC+8）｜ 谁收集：PM 向 Jason 申请；谁使用：运维 bot 写入 GitHub Secrets / Terraform 变量。  
> 约束：不要把真实 Token、账单或密码写进仓库、聊天记录或运行日志。试用 Pages Token 的点击级步骤已写在 `docs/ops/pages-deploy.md`，本清单覆盖正式上线（Terraform + CI + API），不重复截图式教程。

## 顶尖 SRE / 平台工程师会怎么做（检查清单）

1. **只向出资人要「只有他能给」的东西。** 本次：账号、Token、域名、放行邮箱、仓库与通知邮箱；不代注册、不代付费。
2. **Token 按职责拆分，权限写到 Dashboard 上能看到的名称。** 本次：三枚 Token（Terraform / Pages CI / 后端部署），每条权限说明用途。
3. **最终以后端设计为准，并写清合并取舍。** 本次：后端 Token 清单可随 `docs/08-backend-design.md` 调整；与 Terraform Token 是否合并有明确建议。
4. **每一项写清为什么要、谁操作、交给哪里。** 本次：见下表与各节。
5. **先确认域名是否已在 Cloudflare 托管，再谈 DNS / Access / 关闭 workers.dev。** 本次：作为单独一项，未托管则不能切自定义域。
6. **Secrets 名称先定死，避免 CI 写错。** 本次：列出 GitHub Secrets / Variables / Environments 的准确名字。
7. **试用 Token 与正式 Token 分开。** 本次：pages-deploy.md 建议试用 Token TTL 7 天且只开 Pages Edit；正式 CI Token 另行创建。
8. **缺一项就标阻塞，不拿个人账号顶上。** 本次：未提供前只维持本地骨架与（如有）试用脚本，不登录、不花钱。

## 总表

| # | 要什么 | 为什么需要 | 谁操作 | 交给哪里 | 阻塞？ |
|---|---|---|---|---|---|
| 1 | Cloudflare 账号（已登录且能开免费 Workers / Pages / D1 / R2 / Access） | 全部云资源都在这个账号里（立项 D2） | Jason 注册或指定已有账号，不授权我们代注册 | 告知 PM「账号已就绪」即可，不必分享密码 | 是 |
| 2 | Account ID（32 位十六进制） | Terraform `account_id`、wrangler、API 路径、`pages-deploy.sh` 都要 | Jason 从 Dashboard 右上角或 Overview 复制 | GitHub Secret `CLOUDFLARE_ACCOUNT_ID`；也可给 PM 明文（非密钥，但仍勿公开发） | 是 |
| 3 | Token A：Terraform 用 | 创建与变更 Pages 项目、D1、R2 生命周期、Access 应用与策略、以及日后可能的路由 | Jason 按 §2.1 创建 | GitHub Secret `CLOUDFLARE_API_TOKEN_TF` | 是（一旦要 apply） |
| 4 | Token B：CI / 试用 Pages 部署用 | 只上传静态资源，不能改 D1 或 Access | Jason 按 §2.2 创建（与试用 Token 权限相同，正式环境建议另开一枚、TTL 更长） | GitHub Secret `CLOUDFLARE_API_TOKEN_PAGES`；box 手动发布仅用 `ops/secrets/cloudflare.env` | 是（一旦要发 Pages） |
| 5 | Token C：后端（Worker / D1 / R2 备份 / Access 只读或编辑）部署用 | `wrangler deploy`、D1 migrations、读写作备份的 R2、必要时读 Access AUD | Jason 按 §2.3 创建 | GitHub Secret `CLOUDFLARE_API_TOKEN_WORKERS` | 是（一旦要发 API） |
| 6 | 域名，以及**是否已托管在 Cloudflare**（Nameserver 已切） | 关闭 `*.workers.dev`、自定义域、HSTS、Access 主机名都依赖它（立项 D8） | Jason 提供 FQDN 并完成托管；DNS 变更由运维出计划、Jason 或运维在 CF 内执行 | 告诉 PM：域名单、托管状态、期望的 App / API 主机（例如 `book.example.com`、`book.example.com/api`） | 自定义域上线前是；在此之前可用 `*.pages.dev` | 
| 7 | Access 放行邮箱（一个或多个精确地址） | Access 策略只放行名单；Worker 的 `ALLOWED_EMAILS` 也依赖它 | Jason 指定（通常是他常用邮箱） | GitHub Secret `ACCESS_ALLOWED_EMAILS`（JSON 数组或逗号分隔，落地时与 Terraform 变量对齐）；不要用可公开猜测的临时邮箱 | 是（开 Access 前） |
| 8 | GitHub 私有仓库（org / 名）以及运维的写入或 Actions 权限 | 代码与 CI（立项 D9）；Secrets 与 Environments 只能建在这个仓 | Jason 建私有仓或授权已有 org，把仓库地址给 PM | 仓库 Settings → Secrets / Variables / Environments | 是（正式 CI 前） |
| 9 | 通知邮箱 | 部署失败、备份失败、额度告警需要落到人 | Jason 指定 | GitHub Environment 通知、或日后 Workers 告警邮件 | 建议，不上线可不阻塞首发 |
| 10 | （可选）HCP Terraform 组织名，若 ADR-0001 改选方案 B | 远程 state 备选 | Jason 开通免费组织 | 告诉 PM 组织与 workspace 名 | 仅在不用 R2 backend 时需要 |
| 11 | （可选）R2 S3 凭证，用于 Terraform state 桶 | 方案 A 的锁与读写 | Jason 在 R2 管里创建**仅限 tfstate 桶**的 Access Key | GitHub Secret `TF_STATE_ACCESS_KEY_ID`、`TF_STATE_SECRET_ACCESS_KEY` | 启用远程 state 时是 |

## 2. 三枚 API Token 的精确权限

Dashboard 路径：头像 → **My Profile** → **API Tokens** → **Create Custom Token**（不要用 Global API Key，不要用过宽模板）。  
Account Resources 一律 **Include → Specific account → 只选这一个账号**。  
名称在 Dashboard 里显示为 **Edit**；部分 API / Terraform 文档写作 **Write**，是同一组权限的不同叫法。创建时以 Dashboard 下拉里的 **Edit** 为准。

### 2.1 Token A — Terraform（`CLOUDFLARE_API_TOKEN_TF`）

建议名称：`jizhang-terraform`。建议 TTL：90 天，轮换见 runbook。

| 范围 | 权限名（Dashboard） | 用途 |
|---|---|---|
| Account | Cloudflare Pages：Edit | 管理 `cloudflare_pages_project` / `cloudflare_pages_domain` |
| Account | D1：Edit | 管理 `cloudflare_d1_database` |
| Account | Workers R2 Storage：Edit | 管理 `cloudflare_r2_bucket` 与 `cloudflare_r2_bucket_lifecycle`（生命周期是桶级写权限） |
| Account | Access: Apps and Policies：Edit | 管理 `cloudflare_zero_trust_access_application` 及内联策略 |
| Account | Workers Scripts：Edit | 为日后用 Terraform 管 Worker 预留；若确定永远只用 wrangler 发 Worker，可省略，改由 Token C 负责 |
| Zone（仅当域名已托管且要在 Terraform 里写 DNS / 路由时再加） | DNS：Edit | 给自定义域加 CNAME。当前模块有意不代管 DNS，未托管域名时不要加 |
| Zone | Workers Routes：Edit | 仅当 API 使用 Zone 级 `workers.dev` 以外的 Route（`api/wrangler.toml` 里注释的 `routes`）时需要 |

不要授予 Billing、Account Settings 的写权限、User 级 API Token 写权限或「全部账号」。

### 2.2 Token B — Pages 部署 / CI（`CLOUDFLARE_API_TOKEN_PAGES`）

建议名称：`jizhang-pages-ci`。正式 CI 建议 TTL 90 天。试用手册里那枚 7 天、仅 Pages Edit 的 Token 可以只留给 box 手动试用，不必复用到 GitHub。

| 范围 | 权限名（Dashboard） | 用途 |
|---|---|---|
| Account | Cloudflare Pages：Edit | `ops/pages-deploy.sh` 查询/创建项目并 `wrangler pages deploy`；Pages 回滚 API 也需要它 |

**不要**给这个 Token 开 D1、R2、Workers Scripts 或 Access 权限。前端发布被盗时，不应有能力删库或改门禁。

### 2.3 Token C — 后端部署（`CLOUDFLARE_API_TOKEN_WORKERS`）

建议名称：`jizhang-workers-ci`。建议 TTL：90 天。

> **重要：** 下列权限是后端同事的当前建议。`docs/08-backend-design.md` 尚未落地，**最终清单以该文档为准**。若后端设计增加 KV、Queues、Observability 写权限或服务令牌，再修订本表与 Secret，不要提前扩大。

| 范围 | 权限名（Dashboard） | 用途 |
|---|---|---|
| Account | Workers Scripts：Edit | `wrangler deploy` 发布 `jizhang-api`、查看与回滚 Worker 版本 |
| Account | D1：Edit | `wrangler d1 migrations apply --remote` 以及故障时的查询 / Time Travel 恢复 |
| Account | Workers R2 Storage：Edit | Cron 备份写入 `jizhang-backups`，恢复时读取对象。若后端可以改用「Bucket Item」更细的权限且经 08 文档确认，再收缩 |
| Account | Access: Apps and Policies：Edit | 若 CI 需要读取或回写 Access 应用 / AUD / 策略。**Worker 校验 JWT 本身只需要公钥与 AUD，不必须有此写权限。** 建议先按同事要求列入，待 08 文档确认后能撤则撤到 Read，或完全去掉 |
| Zone（可选） | Workers Routes：Edit | 仅当启用 `wrangler.toml` 中 Zone 级 `routes`（例如 `jz.example.com/api/*`）时需要。若改用 Workers Custom Domain 且不写 Route，可能不需要此项——以 08 文档为准 |

### 2.4 是否与 Terraform Token 合并

| 取舍 | 做法 | 何时可以 | 代价 |
|---|---|---|---|
| **推荐：保持三枚分离** | A 管 IaC，B 管静态发布，C 管 API | 默认 | 要轮换的 Secret 多三个，但爆炸半径最小 |
| 合并 A + C | CI 里 Worker job 与 Terraform 共用一枚「基础设施工人」Token | 只有 Jason 一人操作、且 GitHub Actions 已开 Environment 审批，想少轮换一枚时 | Worker 流水线被盗即可改 Access、删 D1、改生命周期。必须有审批与审计 |
| 合并 B + 任何一枚 | 不建议 | — | Pages 发布路径不应拥有删库或改门禁能力 |
| 三枚合成一枚 | 不建议 | — | 任一 workflow 泄露即拥有全部权限 |

**结论：** 默认不合并。若 Jason 强烈要求少管一枚 Token，只允许讨论「A 与 C 合并」，并且 **B 必须独立**。任何合并都要在 `docs/08-backend-design.md` 落地后复核一次权限。

## 3. GitHub 仓库需要预先建好的对象

仓库：私有，名称与 org 由 Jason 提供（例如 `jason/<name>`）。本工作区当前是 box 上的根 monorepo（`app/`、`api/`），尚未绑定远端。

**Environments（Settings → Environments）：**

- `production`：部署 Pages 生产、（未来）Worker、Terraform apply prod。开启 Required reviewers（Jason 本人）。
- `preview`：PR 预览。可不设审批。

**Secrets：**

| Name | 内容 |
|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | 32 位 Account ID |
| `CLOUDFLARE_API_TOKEN_TF` | Token A |
| `CLOUDFLARE_API_TOKEN_PAGES` | Token B |
| `CLOUDFLARE_API_TOKEN_WORKERS` | Token C |
| `ACCESS_ALLOWED_EMAILS` | 放行邮箱（落地时与 `TF_VAR_allowed_emails` 格式对齐） |
| `TF_STATE_ACCESS_KEY_ID` | 可选，R2 state 桶 |
| `TF_STATE_SECRET_ACCESS_KEY` | 可选，R2 state 桶 |

**Variables：**

| Name | 建议值 | 用途 |
|---|---|---|
| `PAGES_PROJECT_PROD` | `jizhang` | 生产 Pages 项目，需与 Terraform 及正式域名计划一致。注意试用脚本默认是 `jizhang-trial`，切正式时不要覆盖错项目 |
| `PAGES_PROJECT_PREVIEW` | `jizhang-preview` | 独立预览项目 |
| `ENABLE_PLAYWRIGHT` | 默认不设（开启）；设为 `false` 可跳过冒烟 | `ci.yml` 可选 job |

## 4. 运维拿到材料之后会做的事（仍不代注册）

1. 把 Secret / Variable 写入仓库，不回显。
2. 用 Token A 对 `ops/terraform/envs/preview` 先 plan，经审批后 apply；再处理 prod。
3. 把 Terraform output 的 D1 `database_id`、Access `aud`、R2 桶名交给后端，填进 `api/wrangler.toml`（现在是占位符）。
4. 用 Token B 在 preview 项目跑通 `ops/pages-deploy.sh`（步骤见 pages-deploy.md）。
5. 域名已托管后再绑自定义域、补 DNS、启用 Access URI。
6. 按 runbook 做一次备份恢复演练，才算上线完成。

在此之前：不登录 Jason 的账号、不付费、不执行生产 `terraform apply`。
