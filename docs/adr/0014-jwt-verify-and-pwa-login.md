# ADR-0014：Worker 端 Access JWT 校验与 iOS 主屏 PWA 登录体验（对应 PRD/规范原编号 ADR-0003）

- 状态：提议（需 M4 iPhone 实机验证；涉及平台与登录方式，需 Jason 确认）
- 日期：2026-11-30（UTC+8）
- 决策人：后端 bot（兼安全负责人），PM 复核
- 关联：**运维的 Access 访问策略 ADR（原 0003，正改号为 0010–0012 之一；方案 A：只保护 API）**——本 ADR 不重复策略配置，只定 Worker 侧校验与 PWA 会话过期/重新登录方案；PRD 7.9（FR-9.1/9.2）、11（风险"iOS standalone PWA 与 Access 登录跳转"）；立项书 D2；`docs/08-backend-design.md` 第 6 节

## 背景
> 编号说明：0001–0003 属运维（正改号为 0010–0012），0007–0009 属前端；后端 ADR 统一从 0013 起编。 PRD 7.9 / 第 11 节与团队规范所说的「**ADR-0003** 认证方式（Access + JWT；iOS standalone PWA 登录风险）」的后端方案即本 ADR。运维的 Access 访问策略 ADR 结论与本 ADR 一致（静态壳公开、只保护 `/api/*`、会话 720h、OTP），本 ADR 承接其"Worker 落地 JWT 校验"与"iOS standalone 实机验证"两项后续动作。

不自研账号系统，用 Cloudflare Access（Zero Trust 免费版）只放行 Jason。风险：iOS 主屏 PWA（standalone）里跳转 Access 登录页体验未知；Access 会话过期时 `fetch` 拿到的是 302 而不是 401；PWA 与 Safari 不共享 Cookie；Access 若保护整站，会破坏离线启动。

## 备选方案
| 方案 | 优点 | 缺点 | 成本 | 风险 |
|---|---|---|---|---|
| A. Access 保护整个域名 | 配置最简单，静态资源也受保护 | 冷启动 / SW 更新会被重定向到登录页，离线优先失效；standalone 跨域跳转体验差 | ¥0 | 高 |
| B. **同源部署，Access 只保护 `/api/*`；App Shell 公开（不含数据）；Worker 校验 `Cf-Access-Jwt-Assertion`；会话过期时顶层导航到受保护的 `/api/v1/auth/login` 完成登录后 302 回 App** | 安装/启动/记账完全不依赖登录；无 CORS；登录在 PWA 自己的窗口和 Cookie 罐里完成；纵深防御 | App Shell 公开可下载（不含数据，可接受）；需前端识别 opaqueredirect/401 | ¥0 | 中（待实机验证） |
| C. Worker 自签会话 Cookie（Access 只保护登录端点） | 不受 Access 会话/跳转行为影响 | 认证降为自管会话，需自己做吊销、轮换、密钥管理 | ¥0 | 中：安全面变大 |
| D. 自研账号 / Passkey | 体验可控 | 违背"认证不自己写"，工作量大 | ¥0 | 高 |

## 决策
采用 B；C 作为仅在 M4 实机验证失败时启用的退路（需 Jason 批准）。

## 理由
1. 离线优先是核心体验（5 秒记一笔），登录过期只能影响同步，不能影响记账。
2. 同源让 Access Cookie 自然随请求发送，CSP 只需 `connect-src 'self'`，没有 CORS 预检。
3. Worker 只信任 Access 注入的请求头（不读 Cookie），并校验 RS256 签名、iss、aud、exp、sub；配置缺失失败即关闭——即使 Access 被误配或 Worker 被直连也不会泄露数据。已有 14 个认证相关自动化测试。
4. 顶层导航（而非 fetch / 弹窗）是浏览器里唯一能可靠走完跨域登录并把 Cookie 写进 PWA 自身存储的方式。

## 后果
- 正面：免费、零自研账号；纵深防御；登录频率低（会话 30 天）。
- 负面 / 技术债：iPhone 上取一次性验证码需切到邮件 App；standalone 下跨域登录页的实际表现需实机确认。
- 需要的后续动作：前端 SW 加 `navigateFallbackDenylist: [/^\/api\//]`；`fetch` 用 `redirect: 'manual'` 识别过期；"重新登录"按钮走 `location.assign('/api/v1/auth/login?return=…')`；运维按其 Access 访问策略 ADR 建 Access 应用（`protected_uris` 用与 PWA 同源的 `jz.<域名>/api/*`，推荐同源而非独立 `api.` 子域，以免 CORS 与第三方 Cookie 问题；会话 720h；精确邮箱；可选加 GitHub/Google IdP）；M4 按设计文档 6.2 的 5 项清单实机验证。

## 回滚 / 退出策略
若 B 在实机失败：切到 C（Worker 增加 `/api/v1/auth/session` 签发 HttpOnly/SameSite=Strict/Path=/api 的会话 Cookie，Access 只保护登录端点），约 1 人日；或退回 A 并接受"登录后才能打开 App"。所有切换只改 Access 路径配置与 Worker 中间件，不涉及数据迁移。
