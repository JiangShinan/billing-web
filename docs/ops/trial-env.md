# 试用环境说明（box 静态服务 + 公网发布）

> 日期：2026-11-30（Asia/Shanghai，UTC+8）  
> 范围：M3 试用版（`app/dist` PWA 静态站）如何在 box 上运行、为什么公网隧道不可用、以及改走 Cloudflare Pages 的入口。

## 顶尖 SRE 会怎么做（本次对照）

1. **先盘点再动手。** 看已有脚本、二进制、日志和进程，能复用就复用，不重复拉起服务。本次复用已在跑的 `127.0.0.1:4321` 静态服务（pid 250376，`node scripts/serve.mjs`），没有再起一份。
2. **静态服务只绑回环地址。** 公网入口必须另有明确的发布层；本机只监听 `127.0.0.1`，避免把未加固端口直接暴露在 box 网卡上。
3. **PWA 要有对的 MIME 与缓存头。** `.webmanifest` → `application/manifest+json`；`sw.js` / `index.html` / manifest 用 `Cache-Control: no-cache`；带哈希的 `/assets/*` 才可以 immutable。现有 `app/scripts/serve.mjs` 已覆盖本地这一层。
4. **SPA 回退与路径安全。** 未命中的路径回退到 `index.html`，并拒绝目录穿越。本地服务已做；Pages 上靠平台默认回退（不要写会打穿静态文件的万能 `_redirects`，见 `docs/ops/pages-deploy.md`）。
5. **不把临时隧道当成数据面。** quick tunnel 重启换域名，PWA 的 IndexedDB 按源隔离，链接一变用户就“丢数据”。试用若要连续 3 天，必须用固定源（`*.pages.dev` 或自定义域）。
6. **失败时停手，不绕过出网策略。** box 只放行 HTTP(S)（含 8791 代理）。cloudflared 需要的 7844（QUIC / HTTP2）、tunnelmole 的 8083、localhost.run 的 SSH 22 都已被拦。不再尝试、不改代理、不扫描其他端口。
7. **进程要可重启、有日志、有健康检查。** 本地服务日志在 `ops/logs/serve.log`。不要重跑 `ops/m3-up.sh`（它会先杀掉 4321 再去拉 cloudflared）。
8. **密钥与付费零触碰。** 不注册账号、不付费；正式公网改走 Jason 自己的 Cloudflare Pages Token（见 `docs/ops/pages-deploy.md`），Token 不进仓库、不进日志。

## 1. 当前结论（请先看这里）

**在 box 上无法提供稳定的公网 HTTPS 试用链接。** 不是脚本没写好，是出网策略不允许隧道协议。

| 路径 | 结果 |
|---|---|
| `cloudflared tunnel --url`（trycloudflare，端口 7844 QUIC / HTTP2） | 2026-11-30 03:08–03:09 UTC 已失败：申请到临时域名后，与边缘节点 TLS 握手 EOF；连通性预检 UDP/TCP 7844 均为 FAIL。随后进程被终止。API `api.cloudflare.com:443` 本身是通的。日志：`ops/logs/tunnel.log` |
| tunnelmole（`service.tunnelmole.com:8083`） | TLS 连接在建立前被重置（`ECONNRESET`）。日志：`ops/logs/tmole.log` |
| localhost.run（SSH 22） | 同样被拦（见 `docs/05-m3-trial-guide.md`） |
| 本地静态服务 | **可用**，见下一节 |
| Cloudflare Pages `*.pages.dev` | **推荐的固定链接方案**，等 Jason 按 `docs/ops/pages-deploy.md` 提供专用 Token 后再部署。不付费、不由运维代注册 |

`ops/logs/url.txt` 里残留的 `https://organized-council-champion-card.trycloudflare.com` **无效**（隧道从未真正连上边缘，进程已不在）。不要把它发给试用者。

本次没有新写 `ops/trial-up.sh`：原先设想的 quick tunnel 在 box 上不可用，再提供一个会拉隧道的脚本只会重复失败。需要本地重启时用下面的命令即可。

## 2. 本地静态服务（请保留，不要杀错进程）

- 根目录：`/workspace/jizhang/app/dist`
- 监听：`http://127.0.0.1:4321`（只绑回环）
- 进程：`/usr/local/lib/nodejs/node scripts/serve.mjs 4321`（2026-11-30 11:08 UTC+8 由 `bash ./ops/m3-up.sh` 拉起，pid 当时为 250376）
- 日志：`ops/logs/serve.log`
- 能力：SPA 回退、`.webmanifest` MIME、`sw.js` 等非 hashed 资源 `Cache-Control: no-cache`、目录穿越拒绝、基础安全头。实现：`app/scripts/serve.mjs`（Mac 包内有副本 `ops/m3-mac/serve.mjs`）

自检（仅本机，无公网）：

```bash
curl -sS -D - -o /dev/null http://127.0.0.1:4321/
curl -sS -D - -o /dev/null http://127.0.0.1:4321/manifest.webmanifest
curl -sS -D - -o /dev/null http://127.0.0.1:4321/sw.js
```

### 重启方法（服务挂了才做）

**不要**在 box 上重跑 `ops/m3-up.sh`：它会 `pkill` 掉 4321 上的服务，并再次启动会失败的 cloudflared。

若确认 4321 已经没有进程，再执行：

```bash
cd /workspace/jizhang
mkdir -p ops/logs
setsid nohup node app/scripts/serve.mjs 4321 > ops/logs/serve.log 2>&1 < /dev/null &
# 或：在 app/ 目录下  node scripts/serve.mjs 4321
# 默认只绑 127.0.0.1。局域网访问：node scripts/serve.mjs --host 0.0.0.0 4321
ss -tlnp | grep 4321
curl -sS -o /dev/null -w "%{http_code}\n" http://127.0.0.1:4321/
```

已在跑则不要再起一份。

## 3. Mac 上的临时方案（免 Cloudflare 账号，链接会变）

日常更新请走一键脚本，不要再手工覆盖解压目录。操作步骤见 **`docs/ops/mac-trial-update.md`**，决策见 ADR-0017：把新包交给 `m3-update.sh`，它会校验 sha256、切换到 `releases/<版本>`，健康检查失败则自动回滚。回滚用 `m3-rollback.sh`。最终交付包等 PM 通知后再打，现有 `ops/m3-mac.tar.gz` 仍是旧式扁平包。

若只用 quick tunnel 看一眼：

- 旧归档：`ops/m3-mac.tar.gz`（已被 gitignore；新版本改走上面的一键更新）
- 用法见 `docs/05-m3-trial-guide.md` 方案 A。新的试用根目录下用 `./m3-up-mac.sh --tunnel`，并用 `caffeinate -dims` 避免 Mac 睡眠。
- 风险：每次重启 quick tunnel **域名都会变**；手机上的记录按域名隔离，换链接前必须在「我的」里导出 JSON。trycloudflare **没有 SLA**，大陆网络可达性不稳定、未在此保证。

这只适合运维自己调试，不适合 3 天试用。需要固定链接时仍走第 4 节的 Cloudflare Pages。

## 4. 推荐：Cloudflare Pages 固定链接

手续和脚本见 **`docs/ops/pages-deploy.md`**。部署脚本：`ops/pages-deploy.sh`。Token 到手后一键发布到 `https://<project>.pages.dev`，源不变，试用数据就不会因为换链接而「消失」。

## 5. 其他免费免注册 HTTPS 预览方式（仅调研，未再试、不绕过）

下列方案都**没有在本次重新尝试**（项目经理已确认同类隧道被拦，要求立即停止）。大陆可达性未测，如实记为未知。均不得付费、不得代注册。

| 方案 | 大致做法 | 时长 / 域名 | 在本 box 上 | 其他限制 |
|---|---|---|---|---|
| Cloudflare quick tunnel（trycloudflare） | `cloudflared tunnel --url http://127.0.0.1:4321` | 进程在就有效；**每次重启换 `*.trycloudflare.com` 域名**；无 SLA | **已验证不可用**（7844 被拦） | 大陆常不稳定；PWA 源隔离问题见上 |
| tunnelmole | 把本地端口映射到 `*.tunnelmole.net` 一类域名 | 免费域名通常不固定；自定义域名要账号（不做） | **已验证不可用**（8083 TLS 被重置） | 大陆可达性未知 |
| localhost.run | `ssh -R 80:127.0.0.1:4321 localhost.run` | 会话级；断线或重连常换域名 | **已验证不可用**（SSH 22 被拦） | 免费层可能有连接数/时长限制；大陆可达性未知 |
| serveo.net | 同样走 SSH 反向转发 | 历史上有过服务中断；域名不一定稳定 | 未再试，预期同样需要 SSH 出站，会被拦 | 大陆可达性未知 |
| Pinggy 免费版 | 常见用法也是 SSH 到 `a.pinggy.io` | 免费档通常有**时长上限**（常见约 60 分钟量级，以官方当时说明为准）、链接易变，有的会插提示页 | 未再试；同样依赖 SSH/非 443 隧道，本 box 很大概率不通 | 更高档要付费或注册，不做；大陆可达性未知 |

**结论：** 在这台 box 上，免费免注册的“临时 HTTPS 隧道”都不成立。要给试用者一个能用 3 天的地址，只能用 Jason 账号下的 Cloudflare Pages（免费层，固定 `*.pages.dev`）。在 Jason 个人 Mac 上跑 quick tunnel 只能应急，不能替代固定域名。
