# Cloudflare Pages 试用部署说明

> 日期：2026-11-30（Asia/Shanghai，UTC+8）｜ 适用：把 `app/dist` 发布到 `https://<project>.pages.dev` 固定链接  
> 脚本：`ops/pages-deploy.sh`（wrangler 固定 4.169.1）  
> 约束：运维不改 `app/`；`_headers` / `_redirects` 由前端放入 `app/public/` 后重新构建。当前不要用任何账号登录，等 Jason 把 Token 按下面方式交到 box 后再执行脚本。

## 顶尖 SRE 会怎么做（本次对照）

1. **先确认出网与依赖，再碰凭据。** 只做无凭据的连通性检查；本次已确认 `https://api.cloudflare.com`（TLS 通，`GET /user/tokens/verify` 无 Authorization 时返回 400 / Missing Authorization header）和 npm registry 可访问，并在 `ops/` 预装 `wrangler@4.169.1`。
2. **最小权限、短寿命。** Token 只开 Account 级 `Cloudflare Pages: Edit`，Account Resources 仅限 Jason 自己的账号；不设 IP 允许列表（box 出口 IP 不固定）；建议 TTL 7 天，用完可吊销。
3. **凭据不入库、不进日志、不进聊天长期存放。** 脚本禁止 xtrace，输出会脱敏；只读环境变量或 `ops/secrets/cloudflare.env`（目录 700、文件 600，已被 `ops/secrets/.gitignore` 忽略）。
4. **固定工具版本，幂等发布。** 使用钉死的 wrangler；项目已存在则跳过 create；重复执行是覆盖式部署，不是重复建项目。
5. **先校验 Token，再改云上资源。** 用 `GET /user/tokens/verify`（任意有效 User API Token 即可，不额外要 User Details / Memberships）。
6. **发布后用公网 HTTP 自检。** 首页、`index.html` 里引用的 manifest、`/sw.js`、`/version.json` 必须 200；content-type 不符只告警（在前端补上头文件之前可能发生）。自检地址以项目的实际 `subdomain` 为准（项目名被全局占用时可能是 `https://<name>-xxxx.pages.dev`）。
7. **PWA 缓存与安全头是正确性的一部分，不是装饰。** `sw.js` / manifest / `index.html` 必须可被重新验证，否则用户会卡在旧版本；CSP 与试用静态服务保持一致。
8. **先写回滚路径。** Pages 生产回滚走 Dashboard 部署列表或官方 Rollback API；`wrangler rollback` 只适用于 Workers，不能用来回滚 Pages。

## 1. box 侧现状（执行脚本前）

| 项 | 状态（2026-11-30 11:14–11:17，UTC+8） |
|---|---|
| `https://api.cloudflare.com` | 通。对 `/client/v4/` 的 HEAD 返回 HTTP 404（接口根路径本身无资源，说明 TLS 与路由正常）；`GET /user/tokens/verify` 无凭据时 HTTP 400，`Missing "Authorization" header` |
| npm registry（`registry.npmjs.org/wrangler`） | 通，当时 latest = 4.169.1 |
| wrangler | 已预装：`ops/node_modules/.bin/wrangler`，版本 4.169.1；脚本优先用它，否则回退 `npx --yes wrangler@4.169.1` |
| `app/dist/_headers`、`app/dist/_redirects` | 尚不存在。脚本会警告并继续部署；前端补文件后需重新 `pnpm build` |
| 云账号 / Token | **尚未配置。现在不要登录、不要使用任何账号。** |

连通性检查命令（无凭据，可复查）：

```bash
curl -sS -D - -o /dev/null --max-time 15 -I https://api.cloudflare.com/client/v4/
curl -sS --max-time 15 -w "\nhttp_code=%{http_code}\n" https://api.cloudflare.com/client/v4/user/tokens/verify
curl -sS --max-time 15 https://registry.npmjs.org/wrangler/latest
```

## 2. Jason 需要做的步骤

### 2.1 创建专用 API Token（Dashboard）

1. 用自己的 Cloudflare 账号打开 [Dashboard](https://dash.cloudflare.com/)。
2. 右上角头像 → **My Profile** → **API Tokens**。
3. **Create Token** → 找到 **Create Custom Token** → **Get started**（不要用 Global API Key，也不要选过宽的模板）。
4. Token name 建议：`jizhang-trial-pages-deploy`。
5. **Permissions** 只加这一条（必选）：
   - 第一列选 **Account**
   - 第二列选 **Cloudflare Pages**
   - 第三列选 **Edit**
6. **Account Resources**：选 **Include** → **Specific account** → 只勾选自己的那个账号。不要选 All accounts。
7. **Zone Resources**：不需要，留空或保持默认即可（本任务只发到 `*.pages.dev`）。
8. **Client IP Address Filtering**：**不要填**。box 出网走代理，出口 IP 不固定，加上会让部署随机失败。
9. **TTL（过期时间）**：建议 7 天（这次只是把试用版发出去；以后若进入 CI，再另做一枚写入 GitHub Secrets 的 Token）。最长不建议超过 30 天。
10. Continue to summary → 核对权限后 **Create Token**。Token **只显示一次**，请立刻按 2.3 保存，不要贴到群聊、工单或仓库里。
11. 试用链接验证通过后，回到 API Tokens 列表，对该 Token 选 **Revoke** 即可吊销。需要再发版时再签一枚新的。

### 2.2 可选权限：要不要加 User Details / Memberships？

**部署本身不需要。建议不要加。** 依据如下（查官方文档 + wrangler 4.x 源码 `packages/wrangler/src/user/whoami.ts`、`fetch-accounts.ts`，不是在 Jason 账号上实测）：

| 动作 | 需要的权限 | 说明 |
|---|---|---|
| `GET /client/v4/user/tokens/verify`（脚本默认用这个校验） | 无额外权限，有效的 User API Token 即可 | [Verify Token](https://developers.cloudflare.com/fundamentals/api/get-started/token-formats/) |
| `wrangler pages project create` / `pages deploy` | Account 级 **Cloudflare Pages: Edit** | [Pages API](https://developers.cloudflare.com/pages/configuration/api/) |
| `wrangler whoami` 显示邮箱 | User 级 **User Details: Read**（`GET /user`） | 没有时 whoami 仍会继续，并提示 *Unable to retrieve email… Are you missing the `User->User Details->Read` permission?*，不会因此必须失败 |
| `wrangler whoami` 打印某账号的 membership roles | User 级 **Memberships: Read** | 仅在带了 account filter 时才会去拉；缺失时 whoami 打印警告并跳过。列出可访问账号走 `GET /accounts`，有 Pages:Edit 这类账号级权限通常就够；`GET /memberships` 失败时 wrangler 会回退到 `/accounts` |

结论：为试用部署签发的 Token，**最小权限就是 Account → Cloudflare Pages → Edit，且仅限这一个 Account**。不要为了 whoami 好看去加 User 权限。User API Token 用 `/user/tokens/verify` 校验；Account API Token 该接口会 401，脚本再改用 Pages 项目列表校验。`wrangler whoami` 在 Account API Token 下通常也能列出账号，但不是脚本的校验路径。

### 2.3 查找 Account ID

任选一种：

- Dashboard 首页 / 账号 Overview，右侧 **Account ID**，点复制。
- 浏览器地址栏：`https://dash.cloudflare.com/<Account ID>/...` 这一段 32 位十六进制就是。
- Workers & Pages 的项目页 URL 里同样包含它。

Account ID 不是密钥，但也不必公开发。交给运维时和 Token 放在同一个 600 文件里即可。

### 2.4 如何安全把 Token 交给运维（不要进仓库、不要进日志）

在共享 box 上由 Jason 本人（或经 Jason 明确授权的 PM）执行：

```bash
install -m 700 -d /workspace/jizhang/ops/secrets
umask 077
cat > /workspace/jizhang/ops/secrets/cloudflare.env << 'EOF'
CLOUDFLARE_API_TOKEN=粘贴你的token
CLOUDFLARE_ACCOUNT_ID=粘贴32位AccountID
# 可选，默认 jizhang-trial
# PAGES_PROJECT=jizhang-trial
EOF
chmod 600 /workspace/jizhang/ops/secrets/cloudflare.env
ls -l /workspace/jizhang/ops/secrets/cloudflare.env
```

然后只告知运维「文件已就位，请执行 `ops/pages-deploy.sh`」，**不要在聊天里再贴一遍 Token**。

注意：

- `ops/secrets/.gitignore` 已忽略该目录下除 `.gitignore` 外的所有文件，防止以后初始化仓库时误提交。
- 不要把 Token 写进 `docs/`、`ops/logs/`、GitHub Issue、PR 或普通环境变量导出到屏幕。
- 也可以不建文件，改为在一次性的 shell 里 `export` 这两个变量再跑脚本；不要 `echo $CLOUDFLARE_API_TOKEN` 或 `set -x`。

### 2.5 Token 就位后运维执行

```bash
/workspace/jizhang/ops/pages-deploy.sh
```

成功时打印实际生产地址（来自项目的 `subdomain` 字段）。若改了 `PAGES_PROJECT`，地址通常是 `https://<project>.pages.dev`；若该子域已被别人占用，创建项目仍会成功，Cloudflare 会分配带后缀的地址（例如 `https://jizhang-a8a.pages.dev`），不要假定一定等于项目名。只有创建项目本身失败时才需要换名。

## 3. 回滚方法

Pages 的每次生产部署都是不可变快照，回滚是把生产别名指回旧快照，不必重新构建。预览部署不能作为回滚目标。超过保留期被删除的部署也无法回滚（官方：超过 30 天的部署可能被删，但会保留最近 100 次以及当前生产部署）。见 [Rollbacks](https://developers.cloudflare.com/pages/configuration/rollbacks/)。

**推荐（Dashboard）：**

1. Cloudflare Dashboard → **Workers & Pages** → 打开项目（默认 `jizhang-trial`）。
2. 打开 **Deployments**。
3. 在 All deployments 里找到要恢复的那一次，点右侧三点菜单 → **Rollback to this deployment**。
4. 确认。`https://<project>.pages.dev` 会立即指向该版本。

**也可用 API**（Token 仍需 Pages Edit；不要把 Token 写进历史记录，注意 shell 历史）：

```bash
# 先列出部署 ID（把敏感输出自己看着处理）
# wrangler pages deployment list --project-name jizhang-trial
curl -sS -X POST \
  "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/pages/projects/${PAGES_PROJECT:-jizhang-trial}/deployments/$DEPLOYMENT_ID/rollback" \
  -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN"
```

注意：`wrangler rollback` 只对 Workers 有效，对 Pages 项目会报错，不要用。

## 4. 前端照抄：`app/public/_headers` 与 `app/public/_redirects`

运维**不会**修改 `app/public` 或 `app/` 下任何代码。请前端把下面两个文件原样放到 `app/public/`，然后在 `app/` 目录执行 `pnpm build`，让 Vite 把它们复制进 `app/dist/`。不要只手改 `dist/`（下次构建会被覆盖）。

说明（写文件前请读）：

- Cloudflare Pages **默认**就会给可缓存资源加 `Cache-Control: public, max-age=0, must-revalidate`，并在找不到静态文件且没有顶层 `404.html` 时，回退到根 `index.html`（[Serving Pages](https://developers.cloudflare.com/pages/configuration/serving-pages/)）。所以 SPA 回退**不必**再写 `/* /index.html 200`。
- **不要**在 Cloudflare Pages 里加这条万能重写：`_redirects` 的规则会**无条件执行**，即使磁盘上已有同名静态文件（[Redirects](https://developers.cloudflare.com/pages/configuration/redirects/)）。写成 `/* /index.html 200` 会把 `/sw.js`、`/manifest.webmanifest`、JS/CSS 全部重写成首页。
- 下面的 `_headers` 与现有 `app/dist/index.html` 里的 CSP meta、以及 box 上试用静态服务（`app/scripts/serve.mjs`）对齐，并补上 `frame-ancestors 'none'`。`/assets/*` 带内容哈希，可以长期 immutable；`sw.js`、manifest、`index.html` 必须每次再验证，否则用户会卡在旧 Service Worker 上。
- CSP 若以后引入内联脚本、分析像素或远程字体，需要同步改 meta 和这份 `_headers`，否则页面会被浏览器拦住。

### 4.1 `app/public/_headers`（完整文件）

```
# Cloudflare Pages 响应头（放在 app/public/，构建时复制到 dist 根目录）
# 规则按出现顺序应用；不要对同一路径重复写 Cache-Control（会被逗号拼接，行为难预期）。

/*
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Frame-Options: DENY
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Strict-Transport-Security: max-age=31536000
  X-DNS-Prefetch-Control: off

/index.html
  Cache-Control: no-cache

/
  Cache-Control: no-cache

/sw.js
  Cache-Control: no-cache
  Content-Type: text/javascript; charset=utf-8

/manifest.webmanifest
  Cache-Control: no-cache
  Content-Type: application/manifest+json

/version.json
  Cache-Control: no-cache
  Content-Type: application/json

/assets/*
  Cache-Control: public, max-age=31536000, immutable
```

### 4.2 `app/public/_redirects`（完整文件）

```
# Cloudflare Pages 会先找静态文件；找不到且没有顶层 404.html 时，自动回退到 /index.html。
# 本文件有意不写「/* /index.html 200」：在 Pages 上这条规则会无条件生效，打穿真实的 JS/CSS/SW/manifest。
# 也不要在 dist 根目录放 404.html，否则会关掉上述 SPA 回退。
# 本文件保留为空规则，只是让构建产物里有 _redirects，部署脚本的存在性检查可以通过。
```

## 5. 脚本行为摘要

- 必需环境变量：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`。缺一则报错退出，不打印变量值。
- 可选：`PAGES_PROJECT`（默认 `jizhang-trial`）。
- 若环境变量缺失，会尝试从 `ops/secrets/cloudflare.env` 读取上述三个键（只解析这几个键，不 `source` 整文件）。
- 校验：先 `GET /user/tokens/verify`。User API Token 会显示 active；Account API Token 通常返回 401 Invalid API Token，这不是失败，脚本改为 `GET /accounts/<id>/pages/projects`，能列出即可继续。不要为了 whoami 去加 User 权限。
- 为避免本机根目录不可写的 `/node_modules` 被 wrangler 当成缓存目录，脚本会设置 `WRANGLER_CACHE_DIR`（默认 `~/.cache/wrangler`）。
- 查询项目：`GET /accounts/<id>/pages/projects/<name>`；404 则执行 `wrangler pages project create <name> --production-branch main`；已存在则跳过。
- 部署：`wrangler pages deploy app/dist --project-name <name> --branch main --commit-dirty=true`。
- 若 `app/dist` 缺少 `_headers` 或 `_redirects`，打印警告后继续。若缺少 `version.json`（普通 `pnpm build` 不会写它），按当前 git HEAD 生成后再部署。
- 最后从项目 API 读取实际 `subdomain`，`curl` 检查首页、manifest（从 `app/dist/index.html` 解析，当前为 `/manifest.webmanifest`）、`/sw.js`、`/version.json`。
- 任何输出都会去掉 Token 原文。

## 6. 假 Token 负向测试（已做）

在未提供真实凭据的前提下，用缺失参数和明显假 Token 跑过脚本，确认会失败且输出中不出现 Token 字符串。证据见运维向 PM 的回报。Token 到手之前**不会**对 Cloudflare 做任何写操作。
