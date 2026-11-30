# 记账 App — Terraform 骨架（Cloudflare）

> 状态：本地骨架，尚未对接真实账号（上线已暂停）｜ 日期：2026-11-30（UTC+8）｜ 路径：`ops/terraform/`（playbook 已同步）。决策见 ADR-0010。
> 不要改动同目录下试用环境文件（`ops/m3-up.sh`、`ops/pages-deploy.sh`、隧道脚本等）。

## 顶尖 SRE / 平台工程师会怎么做（检查清单）

1. **一切即代码，状态不入库。** 做法：Pages / D1 / R2（含生命周期）/ Access 全部模块化；`backend` 先写成可切换注释（R2 S3 或 HCP Terraform）；`.gitignore` 排除 `*.tfstate*`、`*.tfplan`、`.terraform/`、`*.tfvars`。
2. **先选对 provider 再写资源。** 做法：绿场直接用当前稳定的 Cloudflare provider v5（`~> 5.29.0`），在 ADR-0010 写明相对 v4 的资源改名与字段变化；以 `terraform validate` 实测为准。
3. **环境隔离，缩小爆炸半径。** 做法：`envs/prod` 与 `envs/preview` 分目录、分 state key；preview 用独立 Pages / D1 / R2 / Access，禁止共享生产数据库。
4. **变量有类型、说明、校验，密钥标记 sensitive。** 做法：全部 variable 带 `description` + `type` + 必要 `validation`；`cloudflare_api_token` 为 `sensitive` 且默认 `null`，运行时走环境变量。
5. **锁版本，校验可复现。** 做法：`versions.tf` 锁定 Terraform `>= 1.10.0, < 2.0.0` 与 provider v5；box 与 CI 使用 1.17.2；各 env 执行 `init -backend=false && fmt -check && validate`，并提交 `.terraform.lock.hcl`。远程 state 配置见 `envs/*/backend.r2.hcl.example`，凭证到位前保持本地 state。
6. **数据面销毁要有护栏。** 做法：D1 / R2 设置字面量 `lifecycle.prevent_destroy = true`（Terraform 不允许用变量）；模块注释说明若销毁 preview 须单独 PR 改字面量。
7. **备份保留用生命周期规则，单位要正确。** 做法：`cloudflare_r2_bucket_lifecycle` 的 `max_age` 按**秒**写入（30 天 = 2,592,000）；只对 `backups/` 前缀过期，预留 `manual/` 不被自动删。
8. **最小权限、Access 默认拒绝。** 做法：Access 应用只放行 `allowed_emails`；策略在 v5 中内联，避免独立 policy 被摘掉；`*.pages.dev` 也要列入 `protected_uris`，防止默认域名成为后门。
9. **State 后端要有锁，且与业务栈解耦。** 做法：R2 后端启用 `use_lockfile`（需 Terraform >= 1.10）；tfstate 桶用一次性引导创建，不放进本 stack。
10. **变更可计划、可审批、可回滚。** 做法：CI 在 PR 上 `fmt/validate/plan`，apply 走手工批准并复用 plan 产物；回滚见 ADR-0011 与 `docs/ops/runbook.md`。

## 布局

```
ops/terraform/
  modules/pages     Pages 项目（直接上传，不配 Git source）+ 可选自定义域
  modules/d1        D1 数据库
  modules/r2        R2 桶 + 生命周期（备份保留、中止未完成分片）
  modules/access    Zero Trust Access 应用 + 内联邮箱 allow 策略
  envs/prod         生产组合
  envs/preview      预览组合（独立资源，备份默认保留 7 天）
```

## 本机校验（无需账号）

```bash
cd ops/terraform/envs/prod
terraform init -backend=false
terraform fmt -check -recursive ../..
terraform validate

cd ../preview
terraform init -backend=false
terraform validate
```

需要真实账号后的 plan（仍不会 apply）：

```bash
export CLOUDFLARE_API_TOKEN=...   # 使用 Terraform 专用 token，见 docs/ops/launch-prereqs.md
cp terraform.tfvars.example terraform.tfvars   # 填入真实 account_id / 邮箱 / 域名
terraform plan -out=tfplan
```

## Provider 选择（摘要）

| 项 | 决定 |
|---|---|
| Provider | `cloudflare/cloudflare` **v5**（约束 `~> 5.29.0`，2026-11-30 最新稳定是 5.29.0） |
| 不用 v4 的原因 | 绿场无历史 state；v5 才是当前文档与新资源所在；Access / Zero Trust 资源已改名 |
| 关键 v5 差异 | `cloudflare_access_application` → `cloudflare_zero_trust_access_application`；应用级 policy 必须写在 `policies` 内联字段；R2 lifecycle 的 `max_age` 单位是秒 |

## 上线前还不能做的事

- 未启用远程 backend 之前，不要对生产执行 `apply`。
- 不要把业务数据与 Terraform state 放进同一个 R2 桶。
- 自定义域名的 DNS 记录需在域名已托管到 Cloudflare 后再加，本模块有意不代管 DNS。
