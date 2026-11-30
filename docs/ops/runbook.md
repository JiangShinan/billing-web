# 记账 App 运维手册（初稿）

> 日期：2026-11-30（UTC+8）｜ 适用范围：正式环境骨架。试用隧道与 Mac 打包见 `docs/ops/trial-env.md`。  
> Pages 上传与试用回滚的操作细节以 `docs/ops/pages-deploy.md` 为准，本手册只引用，不重复步骤。

## 顶尖 SRE / 平台工程师会怎么做（检查清单）

1. **手册只写「会在凌晨被叫醒时真正执行」的步骤。** 本次：部署、回滚、备份恢复、密钥轮换、额度超限都给出命令、谁来做、证据留存位置。
2. **不复制已有脚本文档。** 本次：Pages 发布 / 回滚指向 `ops/pages-deploy.sh` 与 `docs/ops/pages-deploy.md`。
3. **先数据后计算。** 本次：任何 D1 变更或恢复之前先确认 R2 备份或 Time Travel 点；禁止盲目 down migration。
4. **密钥轮换是常规操作，不是事故。** 本次：两枚 Cloudflare Token（A = Terraform+后端，B = 仅 Pages）与 R2 state 凭证都有「先发新、再切、再废旧」的步骤。
5. **免费层超限要降级，不要开通付费。** 本次：额度表 + 超限现象（如 Workers 1027）+ 处理顺序；不开启 Workers Paid。
6. **生产变更要可审计。** 本次：走 GitHub Actions Environment 审批或本地有 plan 文件再 apply。
7. **时间统一按 Asia/Shanghai（UTC+8）记录。** 备份 Cron 在 wrangler 中为 `0 19 * * *`（UTC），即北京时间 03:00。
8. **离线优先意味着「云挂了用户仍能记账」。** 本次：超限或回滚期间优先保证 PWA 静态资源可用，再修 API。

## 1. 部署

### 1.1 Pages（静态 PWA）

日常应由 GitHub Actions `deploy.yml` 调用 `./ops/pages-deploy.sh`。手动发布（例如 Actions 不可用）时：

```bash
# 在仓库根目录。凭据见 docs/ops/pages-deploy.md（环境变量或 ops/secrets/cloudflare.env）
# 生产项目名以 GitHub vars.PAGES_PROJECT_PROD 为准，不要误用试用默认值 jizhang-trial
cd app && pnpm install --frozen-lockfile && pnpm typecheck && pnpm test && pnpm build && pnpm size && cd ..
CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... PAGES_PROJECT=jizhang \
  ./ops/pages-deploy.sh
```

脚本会校验 Token、按需创建项目、上传 `app/dist`，并 curl 检查首页、manifest、`/sw.js`。当前脚本固定 `--branch=main`，因此 preview 必须使用独立项目（`PAGES_PROJECT=jizhang-preview`），不要对生产项目手工改 branch。

谁操作：运维 bot 或 Jason（经 PM）。证据：脚本末尾的 HTTP 200 记录、Pages Deployments 列表中的 Deployment ID、对应 git SHA。

### 1.1.1 切换时防覆盖（preview / 正式 / jizhang-trial）

三个 Cloudflare Pages 项目必须分开，互不覆盖：

| 用途 | 项目名（`PAGES_PROJECT`） | 谁在用 | 典型 URL |
|---|---|---|---|
| 试用（M3 手感验证） | `jizhang-trial` | `ops/pages-deploy.sh` 的脚本默认值；试用手册 | `https://jizhang-trial.pages.dev` |
| 预览（PR / 手动 preview） | `jizhang-preview`（`vars.PAGES_PROJECT_PREVIEW`） | `deploy.yml` 的 preview job | `https://jizhang-preview.pages.dev` |
| 正式生产 | `jizhang`（`vars.PAGES_PROJECT_PROD`） | `deploy.yml` 的 production job | `https://jizhang.pages.dev` 或自定义域 |

`ops/pages-deploy.sh` 固定 `--branch=main`，并且项目不存在时会创建。因此：**部署前必须先核对项目名、Account ID 和分支，绝不能靠脚本默认值往正式或试用项目上推。**

检查步骤（每次手动发布都做，命令在仓库根目录）：

1. 打印将要使用的变量（不打印 Token）：
   ```bash
   echo "ACCOUNT=${CLOUDFLARE_ACCOUNT_ID:0:4}…（只核对角）"
   echo "PAGES_PROJECT=${PAGES_PROJECT:-<unset, 脚本将默认 jizhang-trial>}"
   ```
   若 `PAGES_PROJECT` 为空，**立即停止**，先显式导出正确项目名。默认值是试用项目 `jizhang-trial`，不是生产。
2. 对照上表：本次目标若是正式，必须是 `jizhang`；若是预览，必须是 `jizhang-preview`；只有做 M3 试用才用 `jizhang-trial`。三者不要混用同一条命令。
3. 确认 `app/dist` 是刚为该目标构建的产物（不要把未把门禁的本地改动发到生产）。
4. 再执行脚本：
   ```bash
   # 正式
   PAGES_PROJECT=jizhang ./ops/pages-deploy.sh
   # 预览
   PAGES_PROJECT=jizhang-preview ./ops/pages-deploy.sh
   # 仅试用（保持与 docs/ops/pages-deploy.md 一致）
   PAGES_PROJECT=jizhang-trial ./ops/pages-deploy.sh
   ```
5. 发布后核对脚本打印的 `https://<project>.pages.dev` 是否就是上表中的目标主机，再做首页 / manifest / `sw.js` 的 200 检查。

GitHub Actions 通过 `vars.PAGES_PROJECT_PROD` / `PAGES_PROJECT_PREVIEW` 注入，不要把试用默认值写进仓库 Variables。切正式前如果试用项目还在用，保留 `jizhang-trial`，不要在生产项目上“重跑试用脚本”。

### 1.2 Worker 与 D1 迁移（尚未自动执行）

`api/wrangler.toml` 已存在，但 `deploy.yml` 里的 Worker job 仍是占位，避免对占位 `database_id` 做远程迁移。待 `docs/08-backend-design.md` 确认且 Terraform 已写入真实 `database_id` / `ACCESS_AUD` 后：

```bash
# 先看本地与远程 migration 差异，再 apply
pnpm --dir api test
pnpm --dir api typecheck
# 预览计划（命令以后端设计为准）
wrangler d1 migrations list --config api/wrangler.toml
wrangler d1 migrations apply jizhang --remote --config api/wrangler.toml
wrangler deploy --config api/wrangler.toml
```

谁操作：运维 bot，需 PM 确认。证据：migration 列表、Worker 版本 ID、一次授权请求与一次未授权请求的结果。

### 1.3 Terraform

```bash
cd ops/terraform/envs/prod
terraform init                 # 远程 backend 启用前用 -backend=false 只能 validate，不能当生产
terraform plan -out=tfplan
# 经评审后再：
terraform apply tfplan
```

禁止对生产使用 `-auto-approve`。销毁 D1 / R2 前必须先读 plan，且模块设置了 `prevent_destroy = true`。

## 2. 回滚

### 2.1 Pages

**不要使用 `wrangler rollback`**（那是 Workers 命令，对 Pages 会报错）。按 `docs/ops/pages-deploy.md` 第 3 节：

- 推荐：Dashboard → Workers & Pages → 项目 → Deployments → Rollback to this deployment
- 或调用官方 Rollback API（Token 需要 Pages Edit）

预览部署不能作为生产回滚目标。超过保留期（约 30 天，但会保留最近 100 次和当前生产）的快照无法回滚。回滚后用 Safari 打开一次，确认不会卡在旧 Service Worker（依赖 `sw.js` 的 `no-cache` 头，见 pages-deploy.md）。

### 2.2 Worker

```bash
wrangler versions list --name jizhang-api
wrangler rollback --name jizhang-api --version-id <id>
```

记录回滚前后的 version id。

### 2.3 D1 schema

1. 先停写或把 API 置于只读（若已实现）。
2. 能用 Time Travel 回到迁移前时间点则优先（免费保留 7 天）。
3. 否则从 R2 `backups/` 取最近一份 JSON，按后端恢复流程导入（见第 3 节）。
4. **禁止**在没有备份点的情况下对生产执行 down migration。

### 2.4 Terraform

用 git 将配置回退到已知好的 commit，重新 `plan` 并经审批 `apply`。不要 `terraform state rm` 来「假装回滚」。若 apply 中途失败，保留 plan 输出与 state 备份再诊断。

## 3. 备份与恢复

目标与 PRD 一致：任意时刻能恢复到 24 小时内的状态（3-2-1：设备 IndexedDB + D1 Time Travel + R2 每日 JSON，另加每月手动导出到 Mac）。

| 层 | 位置 | 保留 | 用途 |
|---|---|---|---|
| 设备 | Safari IndexedDB | 取决于设备 | 离线记账；用户可在「我的」导出 JSON |
| D1 Time Travel | Cloudflare | 免费 7 天 | 误迁移、误删表的短窗口恢复 |
| R2 每日 JSON | 桶 `jizhang-backups`，前缀 `backups/` | 生命周期 30 天（`max_age` 以秒配置） | 主备份 |
| 手动 / 季度 | `manual/` 前缀或 Mac 本地 | 不自动删除 | 长期归档 |

Cron：`api/wrangler.toml` 中 `0 19 * * *`（UTC）= 每天 03:00（UTC+8）。若备份失败，应通知 `launch-prereqs.md` 里的邮箱。

### 3.1 从 R2 恢复（概要）

具体导入格式以后端实现为准（`api` 已有 restore 相关脚本，勿与本手册抢定义）。运维步骤：

1. 列出对象：`wrangler r2 object list jizhang-backups --prefix backups/`（或 S3 API）。
2. 下载目标日期的 JSON 到本地，校验大小与 schema 版本，**不要**把真实账单提交进仓库。
3. 按后端 runbook / 脚本恢复到 D1（覆盖或合并必须显式选择）。
4. 用只读查询抽查笔数与最近一笔时间（Asia/Shanghai）。
5. 让 Jason 在一只设备上导出 CSV 对一下总数。

### 3.2 D1 Time Travel（概要）

```bash
# 列出可恢复点、恢复到新库或按官方文档执行 restore（以当时 D1 文档为准）
wrangler d1 time-travel info jizhang --config api/wrangler.toml
```

免费层 Time Travel 只有 7 天，恢复操作本身也有频率限制（每 10 分钟约 10 次）。恢复前把当前库导出一份到 R2 `manual/`，以防选错时间点。

### 3.3 演练

上线前做一次，之后每季度一次。演练用 preview 库或脱敏副本，记录：备份对象 key、恢复耗时、对账结果、参与人。把记录追加到 `docs/ops/` 或当次迭代报告，不要贴真实流水。

## 4. 密钥轮换

涉及的密钥：

| 密钥 | 存在哪 | 轮换周期（建议） |
|---|---|---|
| `CLOUDFLARE_API_TOKEN_PAGES` | GitHub Secret；box 上若有，仅 `ops/secrets/cloudflare.env`（已 gitignore） | 90 天，或人员/设备变更时立即 |
| `CLOUDFLARE_API_TOKEN_TF`（Token A，Terraform + 后端） | GitHub Secret | 90 天 |
| R2 state 用 Access Key | GitHub Secret `TF_STATE_*` | 90 天 |
| Access 会话 | Cloudflare Access | 怀疑泄露时撤销 |

步骤（所有 Token 通用）：

1. Jason 在 Dashboard 创建**新** Token（权限与旧的相同，见 `docs/ops/launch-prereqs.md`），不要先删旧的。
2. 由 PM 把新值交给运维，写入 GitHub Secrets（及必要时更新 `ops/secrets/cloudflare.env`，权限 600）。
3. 跑一次只读验证：Token B（Pages）用 `GET /user/tokens/verify` 再把 preview 项目跑一次 `pages-deploy`；Token A 跑 `terraform plan`（凭证允许时）以及 `wrangler whoami` 或一次 Worker 预览发布。
4. 确认成功后，Jason 删除或过期旧 Token。
5. 在手册或变更记录里写下轮换日期（UTC+8），**不要**写下 Token 值。

若 Token 已泄露：先吊销旧 Token，再发新的；检查 Cloudflare 审计日志与 Git 历史（若误提交，视为泄露，立即吊销，并考虑 `git filter` 之外更现实的做法：既然是私有仓也必须假设已扩散）。

## 5. 免费额度超限处理

原则：**超限就降级或报错，绝不开通付费计划、不绑卡升级 Workers Paid**（立项目标 ¥0）。PWA 离线记账应继续可用。

处理顺序：

1. 确认是哪一项撞线（Dashboard 的 Workers / D1 / R2 用量，或错误码）。
2. 对用户可见的影响：API 同步失败应有明确错误，不能静默丢数据。本地记录已在设备上。
3. 临时措施：停止非必要 preview 部署与扫描；关掉会打 Worker 的调试流量；备份 Cron 若本身导致写爆，先暂停并改为手动导出。
4. 通知 Jason（通知邮箱见 launch-prereqs），说明是否需要等待 UTC 0 点（Workers / D1 日额度重置）或本月重置（R2 操作次数）。
5. 事后看是否有循环请求、错误重试风暴或误把静态资源打到 Worker。

常见现象：

- Workers / Pages Functions 日请求超 100,000：HTTP **1027**，到次日 00:00 UTC 重置。
- D1 日读写超限：查询失败；应停止批量导入/恢复，改在重置后分批。
- R2 免费存储或 Class A/B 超限：若账号未开通付费，操作会失败而不是自动扣费；仍要立即停写入并清理过期对象（生命周期规则应已处理 `backups/`）。
- Pages 构建 500 次/月：改为直接上传（现有脚本已是这条路径），勿再对同一项目叠 Git 构建。

## 6. 免费额度表

数值来自 2026-11-30 查阅的 Cloudflare 官方 Limits / Pricing 文档，上线前请再核对一次 Dashboard 当前套餐。账号必须保持在 **Workers Free + Pages Free + Zero Trust Free**，不要点升级。

| 产品 | 免费额度（关键项） | 本项目用量特征 | 如何检查 | 超限表现 |
|---|---|---|---|---|
| Pages 静态请求 | 不限带宽与请求（不触发 Functions） | PWA 静态资源为主 | Dashboard → Pages 分析 | 一般不会因请求撞线 |
| Pages 构建 | 500 次/月，同时 1 个构建 | 我们用直接上传，几乎不占构建 | 构建记录 | 无法 Git 构建 |
| Pages 文件 / 单文件 | 20,000 文件/站；单文件 25 MiB | 远小于上限 | 构建产物计数 | 上传失败 |
| Pages 部署保留 | 30 天；另保留最近 100 次 + 当前生产 | 回滚窗口 | Deployments 列表 | 旧快照消失，无法回滚 |
| Workers 请求 | 100,000 次/天（与 Pages Functions 共享） | 同步 API + 每日 Cron | Workers 用量；错误 1027 | 1027，次日 UTC 0 点重置 |
| Workers CPU | 10 ms / 次（含 Cron） | 备份导出可能偏紧 | 日志 / CPU 指标 | 超限中断，需优化或拆分 |
| Workers 数量 / Cron | 100 个 Worker；5 个 Cron / 账号 | 1 个 Worker、1 个 Cron | wrangler 列表 | 无法再加触发器 |
| `workers.dev` | 可用，但本项目关闭 | `workers_dev = false` | wrangler.toml | 只走自定义域 |
| D1 读取 | 500 万行/天 | 单用户远低于此 | D1 用量 | 查询失败 |
| D1 写入 | 10 万行/天 | 账单导入需避免重试放大 | D1 用量 | 写入失败 |
| D1 存储 | 单库 500 MB，账号合计 5 GB；10 个库 | 十年流水仍很小 | 库体积 | 写入失败 |
| D1 Time Travel | 7 天 | 短窗口恢复 | time-travel info | 超过 7 天无法 PITR |
| R2 存储 | 10 GB-月 | 30 天 JSON 备份可忽略不计 | R2 用量 | 写入失败（未付费时） |
| R2 操作 | Class A 100 万/月；Class B 1000 万/月 | 备份与恢复 | R2 用量 | 操作失败 |
| Access / Zero Trust | 免费小团队（约 50 用户）+ OTP | 1 个用户 | Access 应用 | 登录失败或无法加用户 |
| GitHub Actions | 私有仓有月度分钟免费额度 | CI + 可选 Playwright 较贵 | Settings → Billing | 作业排队失败 |

建议运维每周看一次 D1 与 Workers 用量（playbook 要求），在用量接近 50% 时提前告知 PM，而不是等到 100%。

## 7. 相关路径

| 用途 | 路径 |
|---|---|
| Terraform | `ops/terraform/` |
| Pages 脚本与说明 | `ops/pages-deploy.sh`、`docs/ops/pages-deploy.md` |
| 试用环境 | `docs/ops/trial-env.md`（不要与正式发布混用） |
| 上线前置 | `docs/ops/launch-prereqs.md` |
| ADR | 索引 `docs/adr/README.md`；运维：`0010-terraform-state-存放.md`、`0011-部署与回滚策略.md`、`0012-access-访问策略.md` |
| Worker 配置 | `api/wrangler.toml` |
