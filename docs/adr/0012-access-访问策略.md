# ADR-0012：Access 访问策略

## 顶尖 SRE / 平台工程师会怎么做（检查清单）

1. **默认拒绝，只放行具名身份。** 本次：Access 应用内联一条 `allow` 策略，`include` 仅为 `allowed_emails`（精确邮箱，不做域放行）。
2. **先保护数据面，再考虑把整个 PWA 藏起来。** 本次：默认保护 API URI（如 `api.example.com` 或 `example.com/api`），避免 iOS 主屏 PWA 被 Access 登录页卡住（PRD 已标风险）。
3. **默认域名不能成为后门。** 本次：`protected_uris` 必须同时覆盖 `*.pages.dev` / API 默认主机，不只写自定义域。
4. **会话时长与产品需求一致。** 本次：默认 `720h`（30 天，PRD FR-9.1），Cookie `HttpOnly`，`SameSite=Lax`（登录跳转需要）。
5. **不自研账号系统。** 本次：用 Cloudflare Access 一次性验证码（OTP）IdP；Worker 再校验 `Cf-Access-Jwt-Assertion`（纵深防御，AUD 由 Terraform output 提供）。
6. **策略即代码，且符合 provider v5 模型。** 本次：策略写在 `cloudflare_zero_trust_access_application.policies`，不用带 `application_id` 的独立 policy 资源。
7. **预览与生产同一套邮箱名单，资源分开。** 本次：preview 单独一个 Access 应用，避免改生产策略时误伤。
8. **最小权限运维。** 本次：改 Access 策略用 Terraform Token，不把该权限发给 Pages 部署 Token。

- 状态：已接受（2026-11-30 PM 验收；本版修订编号为 0012；保护范围仍可由 Jason 确认）
- 日期：2026-11-30（UTC+8）
- 决策人：运维 bot，PM 复核；保护范围（仅 API vs 整站）和放行邮箱需 Jason 确认
- 关联：PRD FR-9.1 / FR-9.2，立项 D2，playbook §3.4，`api/wrangler.toml` 中 `ACCESS_AUD` / `ACCESS_TEAM_DOMAIN`，`ops/terraform/modules/access`

## 背景

产品是单用户、本地优先的 PWA。同步 API 与管理入口必须只让 Jason 进入。Cloudflare Access 免费层支持小团队与一次性验证码，省掉自建登录。约束：

- iOS 把 PWA 加到主屏后（standalone），跳转 Access 登录页的体验可能失败或让人以为 App 坏了。
- `*.pages.dev` 与自定义域是不同主机，只保护自定义域会留下公开入口。
- `api/wrangler.toml` 已预留 `ACCESS_TEAM_DOMAIN` 与 `ACCESS_AUD`，并关闭 `workers_dev`。

规范仍把 ADR-0003 预留给「认证方式」总述，本文件只覆盖 Access 资源与邮箱策略（运维）。Worker 侧 JWT 校验与 iOS 主屏登录体验见后端 ADR-0014（对应原规划 0003），不再另建 ADR-0003 文件。索引见 `docs/adr/README.md`。

## 备选方案

| 方案 | 优点 | 缺点 | 成本 | 风险 |
|---|---|---|---|---|
| A. Access 只保护 API（及 `/api/*`），静态 PWA 公开；策略仅精确邮箱 | iOS 主屏可直接打开离线记账；实现简单 | 应用壳公开（无账本数据，数据在 IndexedDB 与 API） | ¥0 | 有人发现 URL 只能看到空壳；API 若漏配域名会暴露 |
| B. Access 保护整站（自定义域 + pages.dev） | URL 对外不可用 | standalone PWA 登录体验未验证；会话过期可能要回 Safari 登录 | ¥0 | M3/M4 验收风险，可能被迫改回方案 A |
| C. 自研登录（邮箱魔法链接 / Passkey） | 体验可完全自控 | 明显超出范围；要自己管密钥与会话；免费层与工期不划算 | 开发成本高 | 安全与维护负担 |

身份源：Access One-time PIN（默认推荐） vs 接入 Google / GitHub IdP（多一个账号绑定，非必须）。

## 决策

采用方案 A 作为默认，并在 Terraform 中把保护 URI 做成变量，以便 Jason 若坚持整站私密可改为方案 B 而不改模块结构。

默认配置要点：

- 应用类型：`self_hosted`
- 放行：`allowed_emails` 精确匹配，当前预计只有 Jason 的邮箱
- 会话：`720h`
- 登录：Cloudflare 自带 One-time PIN（Dashboard 启用；模块暂不管理 IdP 资源，以免在未登录账号时引入额外必填项）
- Worker：校验 `Cf-Access-Jwt-Assertion`，audience 使用 Terraform output `access_aud`
- 必须把 API 的 pages.dev 或其他默认主机一并列入 `protected_uris`

## 理由

- PRD 已把「静态页面公开、只保护 `/api/*`」列为 iOS 风险的备选，且记账数据的权威云副本在 API / D1，不在静态资源里。
- 精确邮箱比邮箱域名放行更安全（防止同域其他地址误入）。
- v5 内联策略是唯一不会在 apply 时丢掉应用级规则的写法。

## 后果

- 正面：无自研账号系统；策略可 review；AUD 可注入 Worker。
- 负面 / 技术债：OTP IdP 仍需在账号开通后于 Dashboard 确认；iOS standalone 若 Jason 要求整站私密，需要一次实机演练后再切方案 B；Access 会话 cookie 在 PWA 与 Safari 之间的共享行为要在真机验证。
- 需要的后续动作：Jason 提供放行邮箱、最终主机名；后端在 Worker 中落地 JWT 校验；QA 做未授权访问被拒与（若启用 B）主屏登录测试。

## 回滚 / 退出策略

- 切回整站公开：把 Access 应用改为 `bypass` 或销毁应用（需审批），静态与 API 会立即失去门禁，只作为紧急排障，随后必须恢复。
- 从 A 切到 B：扩展 `protected_uris` 后 `terraform apply`，并安排 iOS 实机回归。
- 退出 Access 改自研登录：属于产品级变更，需新 ADR；现有 JWT 校验逻辑要替换。
