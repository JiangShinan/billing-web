# 迭代 1 前端安全评审（只读）

> 评审人：后端 bot（兼安全负责人）｜ 日期：2026-11-30 11:40（UTC+8）｜ 基线：仓库 `main` 上 `app/` 最后一次提交 `b726649`（行号按该提交）。评审期间前端工作区还有未提交改动（`backup.ts` 加了 `normalizeSeed` 等），涉及的地方单独注明。
> 范围：① `app/public/_headers` 的 CSP 与安全头（对照 `docs/ops/pages-deploy.md` §4）；② CSV 公式注入与 JSON 恢复校验（对照 BUG-M3-02）；③ Service Worker / Workbox 的缓存范围和 `/api/` 排除；④ IndexedDB / localStorage 里存了什么；⑤ 密钥泄露与 `dangerouslySetInnerHTML` 扫描。
> 方式：只读代码和构建产物 `app/dist`；验证脚本写在 `/tmp/secrev/sec.test.ts`，直接 import `app/src` 的源码，用 app 自带的 vitest + fake-indexeddb 跑（7 个用例，用来复现，不是回归测试）。**没有修改 `app/`，没有占用端口**。

## 0. 顶尖安全工程师会怎么做（检查清单与本次做法）

| # | 做法 | 本次 |
|---|---|---|
| 1 | 先画数据流和信任边界，再找问题 | 不可信输入只有三处：用户选择的 JSON 恢复文件、迭代 2 的同步响应、用户自己输入的文本；输出面：CSV/JSON 导出、页面渲染、SW 缓存 |
| 2 | 看实际产物，不只看源码 | 检查了 `dist/sw.js` 里实际注册的路由、`dist/index.html` 有没有内联脚本/样式、预缓存清单 |
| 3 | 每条结论都要能复现 | CSV、恢复、原型污染、schema 边界都写了脚本跑出结果，摘录在各条"证据"里 |
| 4 | 按"可利用性 × 影响"定级，不夸大 | P0 = 会阻塞上线或导致数据被他人获取；P1 = 能让数据写坏、或生成对用户有害的文件；P2 = 加固建议 |
| 5 | 修复建议要具体到改哪里 | 每条给出文件:行和建议写法，能复用后端已有校验的就复用（`api/src/schema.ts`） |
| 6 | 把"现在没问题，但迭代 2 会出事"的也列出来 | SW 吞掉 `/api` 导航、恢复写入未来时间戳与同步冲突，都按迭代 2 的影响定级 |
| 7 | 没问题的也写明 | 第 2 节列出已核实无问题的项，避免重复评审 |
| 8 | 不碰真实密钥 | 只按文件名、权限和 git 状态判断 `ops/secrets/minimax.env`，**没有读取其内容** |

## 1. 问题汇总

| 编号 | 级别 | 一句话 |
|---|---|---|
| SEC-01 | **P0**（阻塞迭代 2） | SW 的 NavigationRoute 没排除 `/api/`，重新登录等 `/api` 页面跳转会被替换成缓存的 index.html |
| SEC-02 | **P1** | JSON 恢复几乎不校验（BUG-M3-02 仍在，且范围更大）：非法金额、未来时间戳、系统分类被删、5 MB 备注、schema 为 NaN 都能写入 |
| SEC-03 | **P1** | CSV 的"渠道"和"id"列没有防公式注入，经恶意 JSON 恢复后导出的 CSV 可带 `=HYPERLINK(...)` |
| SEC-04 | P2 | CSV 防护漏了全角 `＝＋－＠`、前导空格 / NBSP / 零宽字符、换行开头 |
| SEC-05 | P2 | 恢复文件没有大小上限，整文件读入后再 `JSON.parse` |
| SEC-06 | P2 | 安全头可以再加固：COOP/CORP、Permissions-Policy 范围、HSTS 策略 |
| SEC-07 | P2 | 两份 CSP（meta 和 `_headers`）需手工同步，容易漂移 |
| SEC-08 | P2 | `/api/*` 由 Worker 响应，`_headers` 管不到，API 需要自带安全头（后端负责）——**已修复** |
| SEC-09 | P2（提示） | `Icon.tsx` 用 `dangerouslySetInnerHTML`，内容是常量，目前安全 |
| SEC-10 | P2（提示） | 本机存储没有令牌或密钥；迭代 2 需守住"不存 JWT"，并注意本地 `raw` 的敏感性 |
| SEC-11 | P2（提示） | dist / 源码 / git 历史里没有密钥；MiniMax key 在 box 的 `ops/secrets`（700/600，git 已忽略），建议加 CI 密钥扫描 |

合计：P0 × 1、P1 × 2、P2 × 8（其中 3 条是提示）。

## 2. 已核实没有问题的项

- **CSP 基本正确**：`default-src 'self'`，没有 `unsafe-inline` / `unsafe-eval`；`connect-src 'self'` 覆盖同源 `/api`（迭代 2 不用改）；`font-src 'self'` 对应本地 `fonts/jz-serif.woff2`；`img-src 'self' data: blob:` 覆盖本地图标、启动图和 MiniMax 开发期生成的静态图（运行时不请求外部图片，源码里没有外链 URL）；`manifest-src` / `worker-src 'self'` 对应 manifest 与 `sw.js`；`object-src 'none'`、`base-uri 'none'`、`form-action 'none'`、`frame-ancestors 'none'` + `X-Frame-Options: DENY` 防点击劫持。`dist/index.html` 只有一个外链 `<script type="module" src="/assets/…">`，**没有内联脚本或样式**，与 CSP 一致。
- **缓存头**：`index.html`、`/`、`sw.js`、`manifest.webmanifest` 为 `no-cache`，`/assets/*` 带哈希可 immutable，与 pages-deploy §4 一致；`sw.js` 的 Content-Type 已显式设为 JS。
- **SW 不会缓存 API 响应**：`dist/sw.js` 里的路由只有 precache、NavigationRoute 和 `/\/splash\/.*\.png$/`（CacheFirst）。`fetch('/api/…')` 不会命中任何缓存路由，直接走网络。预缓存清单只有 index.html、JS/CSS、字体、图标、manifest。
- **CSV 已有的防护有效**：文本列（分类名、备注）以 `= + - @ \t \r` 开头时会加 `'`；负数金额输出为 `-12.50`（纯数字，Excel 当数字计算，不是公式），而且只由 number 经 `formatYuan` 生成，字符串金额会变成 `NaN.NaN`，注入不了。
- **原型污染**：`JSON.parse` 遇到 `__proto__` 只生成普通的自有属性，`restoreBackup` 也不做深合并。实测 `({}).polluted` 等为 `undefined`，**全局没有被污染**（自有 `__proto__` 键会被原样存进 IndexedDB，见 SEC-02）。
- **存储**：没有 localStorage / sessionStorage / document.cookie；IndexedDB 只有业务表、`settings`（`device_id`、`last_channel`）和 `budget_alerts`。
- **XSS 面**：没有 `innerHTML`、`eval`、`new Function`、`window.open`、`postMessage`；用户文本都经 React 文本节点转义渲染。

## 3. 详细问题

### SEC-01 SW 把 `/api/*` 导航替换成 index.html【P0，阻塞迭代 2】
- **位置**：`app/vite.config.ts:40`（`navigateFallback: '/index.html'`，没有 `navigateFallbackDenylist`）；产物 `app/dist/sw.js`。
- **问题**：Workbox 的 NavigationRoute 会拦截同源下**所有**页面导航。迭代 2 中会话过期后，前端用 `location.assign('/api/v1/auth/login?return=/')` 整页跳转去 Access 登录（08 文档 6.2、ADR-0014），这个请求会被 SW 直接返回缓存的 index.html，永远到不了 Access 登录页，登录恢复不了。用户在地址栏打开 `/api/v1/health` 排障也会看到 App 页面，造成误判。
- **证据**：`dist/sw.js` 里注册的是 `registerRoute(new e.NavigationRoute(e.createHandlerBoundToURL("/index.html")))`，没有 `denylist` 参数。
- **修复建议**：在 `workbox` 配置里加 `navigateFallbackDenylist: [/^\/api\//]`；以后新增 `runtimeCaching` 规则时，URL 匹配一律排除 `/api/`（例如 `({url}) => url.origin === self.location.origin && !url.pathname.startsWith('/api/') && …`）；补一条 E2E：SW 激活后整页导航 `/api/v1/health` 应收到网络响应而不是 App 页面。迭代 2 联调前必须修复（同 08 文档 F2）。

### SEC-02 JSON 恢复几乎不校验字段【P1】
- **位置**：`app/src/backup.ts:110–111`（schema 判断）、`:124`（未过滤就 `rows.map(r => r.id)`）、`:128`（只检查 `id` 是字符串、`updated_at` 是数字）、`:144`（`bulkPut` 原样写入）；入口 `app/src/pages/MePage.tsx:56`。工作区未提交版本在 `:133` 新增 `Object.assign(r, normalizeSeed(r))`，问题依旧。
- **问题**：BUG-M3-02（字符串/小数金额让合计算错）**到 `b726649` 仍未修复**，而且影响更大：
  1. `updated_at = 9e15` 的记录会在 LWW 里永远胜出；迭代 2 中服务端会以 `CLOCK_SKEW` 拒绝它，这条记录会永远卡在"待同步"。
  2. 可以用更新的时间戳覆盖系统分类（`cat_exp_uncategorized`），改成 `is_system: 0`、`deleted_at` 非空、名字为 `=cmd`，相当于"待分类"兜底分类被删掉。
  3. `type: 'hack'`、5,000,000 字的备注、任意多余字段（包括自有的 `__proto__`、`constructor` 键）都会写进 IndexedDB。
  4. `schema` 为 `NaN`、`-1`、`1.5`、`0` 都能通过：`NaN > 2` 为 false。
- **证据**（`/tmp/secrev/sec.test.ts` 输出摘录）：
  - `BADFIELDS {"added":4,"updated":1,"skipped":0} B4 note length 5000000 sys cat {"id":"cat_exp_uncategorized","updated_at":2796009988665,"name":"=cmd","is_system":0,"deleted_at":1}`
  - `SCHEMA NaN accepted` / `SCHEMA -1 accepted` / `SCHEMA 1.5 accepted` / `SCHEMA 0 accepted`
  - `PROTO … row own keys: [ 'id', 'updated_at', '__proto__', 'constructor' ]`
- **影响**：要触发，用户得导入被篡改的文件（例如别人发来的"备份"，或手改过的文件）。后果是本地账目被写坏，迭代 2 还会同步失败；不会泄露数据。试用期每天都在导出和恢复，所以定 P1。
- **修复建议**：
  - 按表做白名单校验，规则与 `api/src/schema.ts` 一致（建议抽到 `packages/core` 前后端共用）：`id` 匹配 `^[0-9A-Za-z_-]{1,64}$`；金额为非 0 整数且 `|x| ≤ 999,999,999`，负数只允许支出；`type`、`channel`、`source` 为枚举；`note ≤ 200`；时间为非负整数且 `updated_at ≤ now + 5 分钟`。
  - 只保留已知字段（顺带去掉 `__proto__` / `constructor`），坏行跳过并按原因计数提示（同时解决 BUG-M3-03）。
  - `schema` 必须是 `Number.isInteger(schema) && schema >= 1 && schema <= BACKUP_SCHEMA`。
  - 系统分类（`is_system = 1` 的种子）不允许被恢复成删除状态或非系统分类。
  - 用 `normalizeSeed` 返回的新对象替换 `r`，不要用 `Object.assign(r, …)` 原地改。

### SEC-03 CSV 的"渠道"和"id"列没有防公式注入【P1】
- **位置**：`app/src/core/csv.ts:47`（`rawCell(t.channel ? (CHANNEL[t.channel] ?? t.channel) : '')`）、`:49`（`rawCell(t.id)`）。
- **问题**：这两列被当成"系统生成值"走 `rawCell`，不加防护。但它们的值可以经 SEC-02 的恢复路径变成任意字符串：`CHANNEL` 查不到时会原样输出 `t.channel`。用户导出 CSV 用 Excel / Numbers 打开时，公式会被执行，例如 `HYPERLINK` 诱导点击、DDE。
- **证据**：
  - `CHANNEL … 1.00,,"=HYPERLINK(""http://evil"",""x"")",,T1`
  - `ID … 1.00,,,,=1+1`
  - 对照：分类名列已被防护，`'=cmd`。
- **修复建议**：只有金额、日期、时间这些**由数字生成**的列可以不加防护，其余所有来自记录的字符串列（渠道、id、以后的交易对方等）都走 `textCell`；渠道查不到映射时输出空或"其他"，不回显原值。SEC-02 修好后这个风险会降低，但输出端防护仍应独立做好（纵深防御）。

### SEC-04 CSV 防护的字符集不全【P2】
- **位置**：`app/src/core/csv.ts:12`（`/^[=+\-@\t\r]/`）。
- **问题**：漏了：全角 `＝ ＋ － ＠`；前导空格、NBSP（U+00A0）、零宽字符（U+200B）、BOM（U+FEFF）后跟 `=`；以换行开头。主流 Excel 不会把全角或前导空格当公式，但 LibreOffice / WPS 的自动更正和部分导入设置可能会，而且防护成本很低。
- **证据**：`VARIANT "＝1+1" -> "＝1+1"`、`" =1+1" -> " =1+1"`、`"\u200b=1+1"` 原样输出、`"\n=1+1"` 只加了引号。
- **修复建议**：`const NEEDS_GUARD = /^[\s\u00a0\u200b\ufeff]*[=+\-@＝＋－＠]|^[\t\r\n]/;`，并为每种变体补单测。负数金额保持现状，不加防护（见第 2 节）。

### SEC-05 恢复文件没有大小上限【P2】
- **位置**：`app/src/pages/MePage.tsx:56`（`JSON.parse(await file.text())`）。
- **问题**：选到几百 MB 的文件时整份读进内存再解析，iPhone 上可能直接卡死或崩溃；单个字段也没有长度上限（见 SEC-02 第 3 点）。
- **修复建议**：读取前检查 `file.size`。按 1 万条约 3 MB 估算，可设上限 20 MB，超过就提示"文件过大，不是本 App 的备份？"。字段长度在 SEC-02 的校验里一并限制。

### SEC-06 安全头可以再加固【P2】
- **位置**：`app/public/_headers:9`（Permissions-Policy）、`:10`（HSTS），以及缺少的跨源隔离头。
- **建议**：
  1. 加 `Cross-Origin-Opener-Policy: same-origin`、`Cross-Origin-Resource-Policy: same-origin`，防跨窗口引用和资源被别的站点嵌入读取（对单页 PWA 没有副作用）。
  2. 扩大 Permissions-Policy：`camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), hid=(), display-capture=(), browsing-topics=()`。
  3. HSTS：域名定了以后，如果整个域名都只走 HTTPS，可加 `includeSubDomains`；`preload` 是不可逆的承诺，需要 Jason 决定。
  4. 可选：`require-trusted-types-for 'script'`。WebKit 的支持情况需要实测；启用前 SEC-09 的 `dangerouslySetInnerHTML` 要改掉。

### SEC-07 两份 CSP 需要手工同步【P2】
- **位置**：`app/index.html:7`（meta CSP）与 `app/public/_headers:5`。
- **问题**：浏览器会**同时执行**两份策略、取交集。以后只改其中一份（例如允许新的图片来源）会出现"本地预览正常、线上被拦"或相反的情况。meta 不支持 `frame-ancestors`，这条只在 header 里，属正常。
- **修复建议**：加一个构建期或单测检查：解析两份 CSP，除 `frame-ancestors` 外指令必须完全一致；或者在部署环境只保留 header，meta 只给本地静态服务用（在注释里写清楚）。

### SEC-08 `/api/*` 的响应不受 `_headers` 保护【P2，后端负责】
- **位置**：`app/public/_headers:4` 的 `/*` 只作用于 Pages 返回的静态资源；同源 `/api/*` 由 Worker 路由接管（08 文档第 1 节）。
- **现状**：`api/src/index.ts` 已对所有 API 响应加了 `Cache-Control: no-store`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`。
- **修复建议（后端自己跟进）**：再加 `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` 和 `X-Frame-Options: DENY`。即使 JSON 被当成文档直接打开，也不能执行或被嵌入。
- **状态：已修复（2026-11-30，后端）**。新增 `api/src/security-headers.ts`，在 Worker 的 `fetch` 出口对**每个**响应统一加：`Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`、`X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`Cache-Control: no-store`、`Cross-Origin-Resource-Policy: same-origin`、`Cross-Origin-Opener-Policy: same-origin`、`Permissions-Policy`、`X-Permitted-Cross-Domain-Policies: none`。路由外抛出的异常也兜底成 500 再加头。
- **验证**：`api/test/headers.test.ts` 覆盖 200（health、/me）、302（`/auth/login` 正常与开放重定向被拦截两种）、401、403（跨站）、404（API 内与 basePath 外）、400、415、500（配置缺失）；`pnpm test` 43/43 通过。HSTS 仍按 SEC-06 在域名级决定。

### SEC-09 `dangerouslySetInnerHTML`【P2，提示】
- **位置**：`app/src/components/Icon.tsx:20`。
- **结论**：`__html` 只来自同文件里的常量 `PATHS[name]`，`name` 的类型限定为常量的键，没有用户输入，**目前安全**。
- **建议**：把 SVG path 改写成 JSX（`<path d="…"/>`），彻底去掉这个 API，方便以后启用 Trusted Types；并在 ESLint 开启 `react/no-danger`，防止有人把用户数据接进来。

### SEC-10 本机存储【P2，提示】
- **现状**：IndexedDB 里是业务数据、`settings`（`device_id`、`last_channel`）和 `budget_alerts`；没有令牌、密钥或日志；没有 localStorage / sessionStorage / Cookie 写入。
- **迭代 2 要守住的**：
  1. 不要把 Access JWT 或 `CF_Authorization` 读出来存进 IndexedDB / localStorage（也读不到：Cookie 是 HttpOnly，令牌由边缘注入）；`settings` 里只存同步游标、`server_user_id`、上次同步时间和错误码，错误信息里不要带服务器返回的原文。
  2. 按 PM 裁定 B1，`raw`（原始账单行，可能含商品明细和交易对方）只留在本机，并会进入"导出 JSON"和"冲突备份"；导出界面建议注明"含原始账单明细，请妥善保管"。
  3. IndexedDB 没有静态加密，安全性依赖设备锁屏，个人自用可以接受。

### SEC-11 密钥扫描【P2，提示】
- **扫描范围与结果**：
  - `app/dist`、`app/src`、`app/public`、`app/index.html`：匹配 MiniMax / `sk-` / JWT / AWS / GitHub token / 私钥等模式，**无命中**。
  - 仓库全部已跟踪文件（排除技能库）：**无命中**。
  - `git log --all -S MINIMAX`：**无命中**。
  - "MiniMax"一词只出现在 `design/design-system.md` 和 `design/generated/art-direction.md` 的说明文字里，不含密钥。
- **密钥位置**：`ops/secrets/minimax.env` 在 box 上，目录 700、文件 600，被 `ops/secrets/.gitignore` 忽略，从未进入 git 历史。**本次没有读取其内容。**
- **建议**：
  1. CI 加 gitleaks（或同类工具）扫描 PR 和历史。
  2. 这个 key 绝不能放进 `app/public/`，Vite 会原样打包发布；`app/` 里也不要出现 `import.meta.env.VITE_*` 形式的密钥（`VITE_` 前缀的变量会被打进前端包）。
  3. 开发期生图结束后在 MiniMax 后台吊销或轮换这个 key。

## 4. 建议的处理顺序
1. 迭代 2 联调前：SEC-01（一行配置）、SEC-02 + SEC-03（恢复校验与 CSV 输出防护，建议和后端共用校验规则）。
2. 迭代 2 期间：SEC-04、SEC-05、SEC-07（SEC-08 后端已修复）。
3. 上线前：SEC-06、SEC-09、SEC-11 的 CI 扫描与 key 轮换。
