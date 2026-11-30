# 上线前需要 Jason 提供的清单

> 日期：2026-11-30（UTC+8）｜ 谁收集：PM 向 Jason 申请；谁使用：运维 bot 写入 GitHub Secrets / Terraform 变量。  
> 约束：不要把真实 Token、账单或密码写进仓库、聊天记录或运行日志。试用 Pages Token 的点击级步骤已写在 `docs/ops/pages-deploy.md`，本清单覆盖正式上线（Terraform + CI + API），不重复截图式教程。Jason 已决定先本地完善再上 Cloudflare，上线操作全部暂停；本文件仍先把清单定稿，拿到材料前不要登录、不要 apply。

## 顶尖 SRE / 平台工程师会怎么做（检查清单）

1. **只向出资人要「只有他能给」的东西。** 本次：账号、Token、域名、放行邮箱、仓库与通知邮箱；不代注册、不代付费。
2. **Token 按职责拆分，权限写到 Dashboard 上能看到的名称。** 本次：两枚 Token——A（Terraform + 后端部署合并）、B（CI 只用 Pages Edit，必须独立）。
3. **最终以后端设计为准。** 本次：`docs/08-backend-design.md` 定稿后，把它列出的额外权限合进 Token A，不另开第三枚。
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
| 3 | Token A：Terraform + 后端部署（合并） | 创建与变更 Pages / D1 / R2 / Access，以及 `wrangler deploy`、D1 migrations、备份读写 | Jason 按 §2.1 创建 | GitHub Secret `CLOUDFLARE_API_TOKEN_TF` | 是（一旦要 apply 或发 API） |
| 4 | Token B：CI / Pages 部署用（必须独立） | 只上传静态资源，不能改 D1 或 Access | Jason 按 §2.2 创建（与试用 Token 权限相同，正式环境建议另开一枚、TTL 更长） | GitHub Secret `CLOUDFLARE_API_TOKEN_PAGES`；box 手动发布仅用 `ops/secrets/cloudflare.env` | 是（一旦要发 Pages） |
| 5 | 域名，以及**是否已托管在 Cloudflare**（Nameserver 已切） | 关闭 `*.workers.dev`、自定义域、HSTS、Access 主机名都依赖它（立项 D8） | Jason 提供 FQDN 并完成托管；DNS 变更由运维出计划、Jason 或运维在 CF 内执行 | 告诉 PM：域名单、托管状态、期望的 App / API 主机（例如 `book.example.com`、`book.example.com/api`） | 自定义域上线前是；在此之前可用 `*.pages.dev` | 
| 6 | Access 放行邮箱（一个或多个精确地址） | Access 策略只放行名单；Worker 的 `ALLOWED_EMAILS` 也依赖它 | Jason 指定（通常是他常用邮箱） | GitHub Secret `ACCESS_ALLOWED_EMAILS`（JSON 数组或逗号分隔，落地时与 Terraform 变量对齐）；不要用可公开猜测的临时邮箱 | 是（开 Access 前） |
| 7 | GitHub 私有仓库（org / 名）以及运维的写入或 Actions 权限 | 代码与 CI（立项 D9）；Secrets 与 Environments 只能建在这个仓 | Jason 建私有仓或授权已有 org，把仓库地址给 PM | 仓库 Settings → Secrets / Variables / Environments | 是（正式 CI 前） |
| 8 | 通知邮箱 | 部署失败、备份失败、额度告警需要落到人 | Jason 指定 | GitHub Environment 通知、或日后 Workers 告警邮件 | 建议，不上线可不阻塞首发 |
| 9 | （可选）HCP Terraform 组织名，若 ADR-0010 改选方案 B | 远程 state 备选 | Jason 开通免费组织 | 告诉 PM 组织与 workspace 名 | 仅在不用 R2 backend 时需要 |
| 10 | （可选）R2 S3 凭证，用于 Terraform state 桶 | 方案 A 的锁与读写 | Jason 在 R2 管里创建**仅限 tfstate 桶**的 Access Key | GitHub Secret `TF_STATE_ACCESS_KEY_ID`、`TF_STATE_SECRET_ACCESS_KEY` | 启用远程 state 时是 |

## 2. 两枚 API Token 的精确权限

Dashboard 路径：头像 → **My Profile** → **API Tokens** → **Create Custom Token**（不要用 Global API Key，不要用过宽模板）。  
Account Resources 一律 **Include → Specific account → 只选这一个账号**。  
名称在 Dashboard 里显示为 **Edit**；部分 API / Terraform 文档写作 **Write**，是同一组权限的不同叫法。创建时以 Dashboard 下拉里的 **Edit** 为准。

### 2.1 Token A — Terraform + 后端部署（`CLOUDFLARE_API_TOKEN_TF`）

建议名称：`jizhang-terraform`。建议 TTL：90 天，轮换见 runbook。  
这枚 Token 合并了 IaC 与 Worker/D1/R2 备份发布权限。`docs/08-backend-design.md` 定稿后，把它列出的额外权限（例如 KV、Queues、更细的 R2 对象权限）**合进 A**，不要再开第三枚。

| 范围 | 权限名（Dashboard） | 用途 |
|---|---|---|
| Account | Cloudflare Pages：Edit | Terraform 管理 Pages 项目 / 自定义域（CI 上传仍走 Token B） |
| Account | D1：Edit | Terraform 管理数据库；`wrangler d1 migrations apply --remote`；故障时查询 / Time Travel |
| Account | Workers R2 Storage：Edit | Terraform 管理桶与生命周期；Cron 备份读写。若 08 文档确认可收缩为 Bucket Item 权限，再改本表 |
| Account | Access: Apps and Policies：Edit | Terraform 管理 Access 应用及内联策略。Worker 校验 JWT 本身只需要公钥与 AUD，不必须有写权限；先列入，08 定稿后能降到 Read 再降 |
| Account | Workers Scripts：Edit | `wrangler deploy` 发布 `jizhang-api`、查看与回滚 Worker 版本；日后若用 Terraform 管 Worker 也用同一权限 |
| Zone（仅当域名已托管且要写 DNS / 路由时再加） | DNS：Edit | 给自定义域加 CNAME。当前模块有意不代管 DNS，未托管时不要加 |
| Zone（可选） | Workers Routes：Edit | 仅当启用 `api/wrangler.toml` 中 Zone 级 `routes` 时需要 |

不要授予 Billing、Account Settings 的写权限、User 级 API Token 写权限或「全部账号」。

### 2.2 Token B — Pages 部署 / CI（`CLOUDFLARE_API_TOKEN_PAGES`，必须独立）

建议名称：`jizhang-pages-ci`。正式 CI 建议 TTL 90 天。试用手册里那枚 7 天、仅 Pages Edit 的 Token 可以只留给 box 手动试用，不必复用到 GitHub。

| 范围 | 权限名（Dashboard） | 用途 |
|---|---|---|
| Account | Cloudflare Pages：Edit | `ops/pages-deploy.sh` 查询/创建项目并 `wrangler pages deploy`；Pages 回滚 API 也需要它 |

**不要**给 Token B 开 D1、R2、Workers Scripts 或 Access 权限，也不要与 Token A 合并。前端发布被盗时，不应有能力删库或改门禁。

## 3. GitHub 仓库需要预先建好的对象

仓库：私有，名称与 org 由 Jason 提供（例如 `jason/<name>`）。本工作区当前是 box 上的根 monorepo（`app/`、`api/`），尚未绑定远端。

**Environments（Settings → Environments）：**

- `production`：部署 Pages 生产、（未来）Worker、Terraform apply prod。开启 Required reviewers（Jason 本人）。
- `preview`：PR 预览。可不设审批。

**Secrets：**

| Name | 内容 |
|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | 32 位 Account ID |
| `CLOUDFLARE_API_TOKEN_TF` | Token A（Terraform + 后端） |
| `CLOUDFLARE_API_TOKEN_PAGES` | Token B（仅 Pages，必须独立） |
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
